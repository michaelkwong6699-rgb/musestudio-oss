import { buildApp } from './app.js';
import { config, assertProductionSafety } from './lib/config.js';
import { migrate } from './db/migrate.js';

assertProductionSafety();
if (!config.ADMIN_IP_ALLOWLIST.length) console.warn('[security] ADMIN_IP_ALLOWLIST is empty: admin console reachable from any IP (set it in production).');
if (process.env.AUTO_MIGRATE !== 'false') await migrate();
const app = await buildApp();
await app.listen({ port: config.PORT, host: config.HOST });
console.log(`[api] listening on :${config.PORT} (env=${config.NODE_ENV}, payments=${config.NOWPAYMENTS_MODE}, av=${config.AGE_VERIFICATION_VENDOR}, moderation=${config.MODERATION_DRIVER})`);
