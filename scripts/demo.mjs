/**
 * Runs the whole demo site in one container: Postgres, Redis, API, worker and web.
 *   node scripts/demo.mjs prepare   build step: create and fill the database in DEMO_DATA_DIR
 *   node scripts/demo.mjs           start: copy that database to DEMO_RUN_DIR and run everything
 * Nothing is kept. Every new container starts again from the prepared copy.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chownSync, cpSync, existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { DEMO_DATA_DIR = join(root, 'demo-data'), DEMO_RUN_DIR = '/tmp/musestudio', PG_BIN = '/usr/lib/postgresql/15/bin', REDIS_BIN = 'redis-server', PORT = '80' } = process.env;
const PG_PORT = process.env.DEMO_PG_PORT ?? '5432', REDIS_PORT = process.env.DEMO_REDIS_PORT ?? '6379', API_PORT = process.env.DEMO_API_PORT ?? '4000';
const prepare = process.argv[2] === 'prepare';
const dir = prepare ? DEMO_DATA_DIR : DEMO_RUN_DIR;
// Postgres refuses to run as root, and nothing else needs it either.
const asRoot = process.getuid() === 0;
const user = asRoot ? { uid: 1000, gid: 1000 } : {};
const secret = () => randomBytes(32).toString('hex');

const env = {
  ...process.env,
  NODE_ENV: 'production', DEMO_MODE: '1', GEO_DEV_OVERRIDE: 'false', HOME: dir,
  DATABASE_URL: `postgres://muse@127.0.0.1:${PG_PORT}/postgres`, REDIS_URL: `redis://127.0.0.1:${REDIS_PORT}`,
  API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
  STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: join(dir, 'storage'),
  GEO_COUNTRY_HEADER: 'x-vercel-ip-country', GEO_SUBDIVISION_HEADER: 'x-vercel-ip-country-region', CLIENT_IP_HEADER: 'x-vercel-forwarded-for',
};
// Every copy of the image shares one set of random secrets, made at build time: a picture link signed by one copy opens in the others.
// Next to the data, not in it: the data is copied by an ordinary user, and only root may read this file.
const SECRETS = `${DEMO_DATA_DIR}-secrets.json`;
const shared = !prepare && existsSync(SECRETS) ? JSON.parse(readFileSync(SECRETS, 'utf8')) : {};
for (const k of ['SESSION_SECRET', 'DATA_ENCRYPTION_KEY', 'NOWPAYMENTS_IPN_SECRET', 'AGE_VERIFICATION_WEBHOOK_SECRET']) env[k] ||= shared[k] ??= secret();
const site = env.PUBLIC_BASE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${PORT}`);
Object.assign(env, { PUBLIC_BASE_URL: site, API_PUBLIC_URL: `${site}/api/v1` });

const running = [];
let stopping = false;
/** Start a long-running part. If any part stops, the container stops, so the platform starts a fresh one. */
function start(name, cmd, args, opts = {}) {
  const p = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], env, ...user, ...opts });
  p.name = name;
  p.on('error', (e) => { console.error(`[demo] ${name}: ${e.message}`); stop(1); });
  p.on('exit', (code, sig) => { p.done = true; if (!stopping) { console.error(`[demo] ${name} stopped (${sig ?? code})`); stop(1); } });
  running.push(p);
}
async function stop(code) {
  if (stopping) return;
  stopping = true;
  // The web server and API first, the database last. SIGINT is Postgres' fast, clean shutdown.
  for (const p of [...running].reverse()) {
    if (p.done || !p.pid) continue;
    p.kill(p.name === 'postgres' ? 'SIGINT' : 'SIGTERM');
    const late = setTimeout(() => p.kill('SIGKILL'), 6000);
    await new Promise((r) => (p.done ? r() : p.once('exit', r)));
    clearTimeout(late);
  }
  process.exit(code);
}
process.on('SIGTERM', () => stop(0)); process.on('SIGINT', () => stop(0));

function run(name, cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env, ...user });
  if (r.status !== 0) throw new Error(`${name} failed (${r.error?.message ?? r.signal ?? r.status})`);
}
async function port(p, name) {
  for (const end = Date.now() + 60_000; Date.now() < end && !stopping;) {
    const ok = await new Promise((r) => { const s = connect(Number(p), '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${name} did not start`);
}

try {
  const t0 = Date.now();
  rmSync(dir, { recursive: true, force: true });
  if (prepare) {
    mkdirSync(join(dir, 'storage'), { recursive: true });
    if (asRoot) for (const d of [dir, join(dir, 'storage')]) chownSync(d, user.uid, user.gid);
    run('initdb', join(PG_BIN, 'initdb'), ['-D', join(dir, 'pg'), '-U', 'muse', '--auth=trust', '-E', 'UTF8', '--locale=C']);
  } else {
    if (!existsSync(join(DEMO_DATA_DIR, 'pg'))) throw new Error(`${DEMO_DATA_DIR} is missing; run "prepare" first`);
    if (asRoot) { mkdirSync(dir); chownSync(dir, user.uid, user.gid); run('copy', 'cp', ['-R', `${DEMO_DATA_DIR}/.`, dir]); }
    else cpSync(DEMO_DATA_DIR, dir, { recursive: true });
  }
  start('postgres', join(PG_BIN, 'postgres'), ['-D', join(dir, 'pg'), '-p', PG_PORT, '-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=',
    '-c', 'shared_buffers=32MB', '-c', 'dynamic_shared_memory_type=mmap', '-c', 'max_connections=60', '-c', `fsync=${prepare ? 'on' : 'off'}`]);
  start('redis', REDIS_BIN, ['--port', REDIS_PORT, '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--dir', dir, '--loglevel', 'warning']);
  await port(PG_PORT, 'postgres'); await port(REDIS_PORT, 'redis');
  if (prepare || env.SEED_ADMIN_EMAIL) {
    try { run('seed', process.execPath, ['apps/api/dist/db/seed.js']); } catch (e) { if (prepare) throw e; console.error(`[demo] owner account not created: ${e.message}`); }
  }
  if (prepare) { writeFileSync(SECRETS, JSON.stringify(shared), { mode: 0o600 }); console.log('[demo] prepared'); await stop(0); }
  start('api', process.execPath, ['apps/api/dist/server.js'], { env: { ...env, HOST: '127.0.0.1', PORT: API_PORT, AUTO_MIGRATE: 'false' } });
  start('worker', process.execPath, ['apps/api/dist/worker.js'], { env: { ...env, WORKER_CONCURRENCY: '2' } });
  await port(API_PORT, 'api');
  // Only root may open ports below 1024 on some hosts.
  start('web', process.execPath, ['apps/web/server.js'], { env: { ...env, HOSTNAME: '0.0.0.0', PORT }, ...(asRoot && Number(PORT) < 1024 ? { uid: 0, gid: 0 } : {}) });
  await port(PORT, 'web');
  console.log(`[demo] ready after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} catch (e) {
  console.error(`[demo] ${e.message}`);
  await stop(1);
}
