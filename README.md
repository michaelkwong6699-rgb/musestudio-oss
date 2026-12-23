# MuseStudio

AI image studio for adult (21+ depicted) characters: recipe builder → pluggable generation providers → three safety gates → credit ledger → crypto top-up (NOWPayments). Includes the public site, the admin console and a CRM.

Built from an internal spec (PRD, developer guide, Trust & Safety; not part of this repo). **Every T&S rule is implemented in code, not stubbed**: see "Safety map" below.

> **Content notice.** This software can generate sexually explicit images of fictional adults. Running it is your responsibility: check the law where you operate and where your users are, sign up with a real age-verification vendor and moderation service, and complete the production checklist below before taking real users or payments.

```
apps/api   Fastify 5 · Postgres · Redis/BullMQ · sharp      (API :4000 + worker)
apps/web   Next.js 15 App Router · React 19 · Tailwind 4    (site + /admin :3000)
```

## Run it

### Docker (everything)
```bash
docker compose up --build
docker compose logs seed     # staff TOTP secrets are printed here ONCE
```
Site http://localhost:3000 · Admin http://localhost:3000/admin · Mailpit (all outgoing mail) http://localhost:8025

### Without Docker
Needs Node 22, Postgres 16, Redis 7 (and optionally Mailpit on :1025).
```bash
npm install
cp .env.example apps/api/.env          # defaults work for local dev
npm run migrate && npm run seed         # note the TOTP secrets it prints
npm run dev:api      # :4000
npm run dev:worker
npm run dev:web      # :3000
```

### Dev logins
Password for every seeded account: `ChangeMe-Dev-2026!`

| Account | Role | Notes |
|---|---|---|
| owner@musestudio.local | superadmin | all permissions incl. provider secrets & roles |
| admin@musestudio.local | admin | |
| mod@musestudio.local | moderator | queue, images, legal holds, blocklist |
| support@musestudio.local | support | CRM, tickets, request credit adjustments |
| finance@musestudio.local | finance | orders, pricing, approve adjustments |
| alice / kenji / mei / tom / lucia / minji @example.com | user | BR, JP, TW, GB, AR, KR demo users |

Staff accounts have 2FA on. Get a code with `npm -w apps/api run totp -- <secret>` (or add the secret to any authenticator app).

Simulate a country in dev: `?__country=GB` on any page (or the `dev_country` cookie / `x-dev-country` header on the API). `?__country=CN` shows the 451 page.

Everything external runs in **mock mode**: the mock provider draws placeholder figures, mock checkout pages simulate NOWPayments (with a real signed IPN going through the real verification path) and the age-verification vendor.

### Tests
```bash
npm test                 # unit tests only (fast)
TEST_DATABASE_URL=postgres://… REDIS_URL=redis://…/9 npm test   # also money, job and permission rules; use an EMPTY throw-away database
scripts/test-all.sh      # everything, on a FRESH database (drops and re-seeds DATABASE_URL!)
```
`test-all.sh` runs typecheck, unit tests, then starts API + worker + web and runs:
- `scripts/smoke.mjs`: core API journey (register, credits, generation, payments/IPN, age verification, reports, quarantine)
- `scripts/full-test.mjs`: regions, user features, support, every admin/CRM endpoint, RBAC, maker-checker
- `scripts/web-smoke.mjs`: every public and admin page in a real browser, failing on any page error or API 5xx
- `scripts/web-flows.mjs`: click-through journeys (register → verify → generate → pay → ticket; admin note/tag/reply/sync)

## Demo site (Vercel container)

`Dockerfile.vercel` builds one image with everything inside: Postgres, Redis, API, worker and web, started by `scripts/demo.mjs`.
It runs with `DEMO_MODE=1`:

- placeholder drawings only, SFW everywhere; blocked regions stay blocked
- visitors get a throw-away account with one click; email sign-up, payments, uploads, reports and age verification answer 403
- the API refuses to start if a real payment, age-verification or moderation service is configured
- data is temporary: a restart, a new deployment or a second instance starts from the prepared demo data

Optional project settings: `SEED_ADMIN_EMAIL` and `SEED_PASSWORD` (16+ characters) create an owner account; 2FA is set up at the first sign-in.

## Plugging in real services

| What | How |
|---|---|
| **Generation providers** | Admin → Provider 与路由. Adapters: `openai-image`, `gemini-image` (both hard-locked to SFW by their policies), `replicate`, `fal`, `comfy-selfhost`. Paste the key under 密钥 (encrypted with `DATA_ENCRYPTION_KEY`, never readable again), record the AUP review, enable. Then add routing rules (by ethnicity / style / rating) and check them in the simulator. A request a provider rejects is never retried on another provider. Real providers cannot be enabled while `MODERATION_DRIVER=mock`. New adapter: implement `ImageProvider` in `apps/api/src/providers/types.ts` and register it in `registry.ts`. |
| **NOWPayments** | Set `NOWPAYMENTS_MODE=sandbox` (then `live`), `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET`, and point the IPN callback to `https://<domain>/api/v1/webhooks/nowpayments`. Enable coins under 套餐与币种. |
| **Age verification** | `AGE_VERIFICATION_VENDOR=generic` + URL/key/webhook secret. The adapter is in `apps/api/src/domain/ageVerification.ts`; adjust the request/response mapping to the vendor you sign with (Yoti, Veriff, VerifyMy, …). Webhook: `/api/v1/webhooks/age-verification/generic`. |
| **Output moderation** | `MODERATION_DRIVER=http` + `MODERATION_URL`. Contract in `apps/api/src/safety/moderation.ts`: returns NSFW rating, minimum age estimate, face-match score against `likeness_blocks`, CSAM hash match. |
| **Storage** | `STORAGE_DRIVER=s3` with a public-nothing main bucket and a separate quarantine bucket. All image URLs are short-lived signed URLs. |
| **C2PA** | Install `c2patool`, set `C2PA_TOOL_PATH`, cert and key. |
| **Legal entity** | Admin → 站点与主体设置. Company name, jurisdiction, address, registration no. and DMCA agent feed every legal page and the footer. Turn off the DRAFT banner once counsel has signed off. |

## Production checklist
The API **refuses to start** with `NODE_ENV=production` while any of these are true: dev session/encryption secrets, `NOWPAYMENTS_MODE=mock`, dev IPN secret, mock age verification, dev AV webhook secret, mock moderation, `GEO_DEV_OVERRIDE=true`, no `PROXY_SHARED_SECRET`.

`npm run seed` with `NODE_ENV=production` creates only reference data and one superadmin from `SEED_ADMIN_EMAIL` / `SEED_PASSWORD` (it refuses to run without them). It prints that account's TOTP secret once: add it to an authenticator app, then clear the log.

Also before launch:
- Put the site behind Cloudflare (or set `GEO_COUNTRY_HEADER` to your CDN's header): region rules depend on it.
- Make the proxy add the shared secret to every request it forwards (Cloudflare: Rules → Transform Rules → Modify Request Header, `x-origin-auth` = `PROXY_SHARED_SECRET`). Country and client-IP headers are only believed on requests that carry it; anything else is treated as country `GEO_DEFAULT_COUNTRY` (SFW only by default). Firewall the origin to your proxy's IP ranges as well.
- Set `ADMIN_IP_ALLOWLIST`.
- Legal review of Terms / Privacy / AUP / 2257-style content statement, then turn off `legal_pages_draft`.
- Register with NCMEC (or the INHOPE hotline for the entity's jurisdiction) for CSAM reporting; set `SAFETY_ALERT_EMAIL` to a monitored inbox.
- Get the zh-TW strings reviewed by a native speaker (machine-converted from zh-CN).

## Safety map (T&S doc 03 → code)
| Rule | Where |
|---|---|
| 18+ gate before any page, crawlers included | `apps/web/middleware.ts`, `/age-gate` |
| Mainland China blocked (451, cannot be changed in admin) | `region_policies`, `routes/admin/config.ts` |
| AV required for NSFW in UK/EU/AV-law US states/CA/JP/BR; KR & SG SFW-only; JP forced mosaic; TW/HK warning label | seed `REGIONS`, `domain/policy.ts` (strictest of IP & declared country) |
| Depicted age 21+ only (23+ estimated for NSFW output) | `domain/taxonomy.ts`, `domain/recipe.ts`, gate 3 |
| No real people / no face uploads; pose uploads must be line art with no face | `safety/upload.ts`, `likeness_blocks`, gate 3 face match |
| Prompt filter: multilingual blocklist + under-age numbers + classifier hook | `safety/normalize.ts`, `safety/blocklist.ts`, `safety/gates.ts`; base terms in `db/seedData.ts`, deployment terms in `apps/api/private/blocklist.json` (gitignored) |
| Output moderation, quarantine, risk scoring, auto-suspend | `safety/gates.ts`, `domain/generation.ts` |
| Suspected CSAM → freeze account, legal hold, alert, never viewable in admin | `safety/gates.ts`, `routes/admin/safety.ts` |
| Reporting (incl. anonymous likeness claims), severity SLA queue | `routes/public.ts`, `/report-likeness`, Admin → 审核队列 |
| Provenance: invisible watermark + C2PA manifest | `storage/provenance.ts` |
| Promo credits SFW-only | `domain/ledger.ts` |
| Admin: RBAC, mandatory 2FA, IP allowlist, append-only audit log, maker-checker credit adjustments | `routes/admin/guard.ts`, `audit_logs` trigger, `credit_adjustments` |

## Blocklist terms
The repo ships a base list of obvious category words (`BLOCKLIST` in `apps/api/src/db/seedData.ts`). Put your own terms (specific real-person names, spelling variants, slang) in `apps/api/private/blocklist.json`, which is gitignored and merged in by `npm run seed` (also inside the Docker image), or set `BLOCKLIST_FILE`. Format: `[["term", "category", "contains" | "word" | "regex"], ...]`. Terms can also be managed live in Admin → Blocklist. Do not publish Docker images built with a private file in place.

## Not in v1
Upscale and inpaint (P1 in the PRD) — pricing keys exist, endpoints do not.

## License
Copyright (C) 2026 michaelkwong6699-rgb

GNU Affero General Public License v3.0 only (`AGPL-3.0-only`), see [LICENSE](LICENSE).

In short: you may use, modify and redistribute this code, but anything you build from it must be released under the same license with its source. That includes running a modified version as a network service: AGPL section 13 requires you to offer its users the complete corresponding source code, for example through a link in the site footer.
