#!/usr/bin/env bash
# Full local test pass on a FRESH database. Needs Postgres + Redis running (see README) and Playwright for the browser tests.
# WARNING: drops and recreates the database in DATABASE_URL (default postgres://muse:muse@localhost:5432/muse).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DATABASE_URL:-postgres://muse:muse@localhost:5432/muse}
LOG=${LOG_DIR:-/tmp/musestudio-test}; mkdir -p "$LOG"
# Stops the servers this script started (npx/tsx spawn children, so match by command line).
cleanup() { kill $(jobs -p) 2>/dev/null || true; pkill -f 'apps/api.*src/(server|worker).ts|src/(server|worker).ts|standalone/apps/web/server.js' 2>/dev/null || true; }; trap cleanup EXIT
for port in 3000 4000; do
  if curl -s -o /dev/null "localhost:$port"; then echo "Port $port is already in use. Stop the running dev servers first."; exit 1; fi
done

echo "== typecheck & unit tests"
(cd apps/api && npx tsc --noEmit) && (cd apps/web && npx tsc --noEmit) && npm test --silent

echo "== fresh database"
psql "${DB%/*}/postgres" -qc "DROP DATABASE IF EXISTS ${DB##*/} WITH (FORCE)" -c "CREATE DATABASE ${DB##*/}"
redis-cli flushall >/dev/null; rm -rf apps/api/.data
npm run migrate --silent && npm run seed --silent | tee "$LOG/seed.txt"
secret() { grep "$1@musestudio.local" "$LOG/seed.txt" | awk '{print $NF}'; }

echo "== build web & start stack"
(cd apps/web && npx next build >"$LOG/build.txt" 2>&1)
cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/ && cp -r apps/web/public apps/web/.next/standalone/apps/web/
(cd apps/api && npx tsx src/server.ts >"$LOG/api.txt" 2>&1) &
(cd apps/api && npx tsx src/worker.ts >"$LOG/worker.txt" 2>&1) &
PORT=3000 node apps/web/.next/standalone/apps/web/server.js >"$LOG/web.txt" 2>&1 &
for i in $(seq 30); do curl -sf localhost:4000/api/v1/health >/dev/null && curl -sf -o /dev/null localhost:3000/age-gate && break; sleep 1; done

export NODE_PATH=${NODE_PATH:-$(npm root -g)}
echo "== API end-to-end";  node scripts/smoke.mjs
echo "== API full";        OWNER_TOTP=$(secret owner) ADMIN_TOTP=$(secret admin) MOD_TOTP=$(secret mod) SUPPORT_TOTP=$(secret support) FINANCE_TOTP=$(secret finance) node scripts/full-test.mjs
echo "== browser pages";   node scripts/web-smoke.mjs http://localhost:3000 owner@musestudio.local "$(secret owner)"
echo "== browser flows";   node scripts/web-flows.mjs http://localhost:3000 "$(secret owner)"
! grep -q '"level":50' "$LOG/api.txt" || { echo "API logged server errors:"; grep '"level":50' "$LOG/api.txt" | head; exit 1; }
echo "ALL TEST SUITES PASSED"
