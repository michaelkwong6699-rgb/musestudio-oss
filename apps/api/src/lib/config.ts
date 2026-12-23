import { z } from 'zod';

const bool = (d: boolean) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));
const list = z.string().optional().transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  /**
   * Public demo site: placeholder drawings, SFW only, throw-away accounts. Payments, sign-up with an email
   * address, uploads and age verification are switched off, and real services are refused at start-up.
   */
  DEMO_MODE: bool(false),
  PUBLIC_BASE_URL: z.string().default('http://localhost:3000'),
  API_PUBLIC_URL: z.string().default('http://localhost:3000/api/v1'),
  DATABASE_URL: z.string().default('postgres://muse:muse@localhost:5432/muse'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  SESSION_SECRET: z.string().default('dev-session-secret-change-me-please-32b'),
  /** 32-byte hex/base64 key for AES-256-GCM encryption of provider secrets & TOTP secrets */
  DATA_ENCRYPTION_KEY: z.string().default('dev-data-key-change-me-dev-data-key-change'),
  SESSION_TTL_HOURS: z.coerce.number().default(24 * 14),
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().default(12),

  // Geo: which header carries the visitor's country (Cloudflare: cf-ipcountry). Subdivision header optional.
  GEO_COUNTRY_HEADER: z.string().default('cf-ipcountry'),
  GEO_SUBDIVISION_HEADER: z.string().default('cf-region-code'),
  GEO_DEFAULT_COUNTRY: z.string().default('XX'),
  /** Header with the visitor's IP address, set by the CDN or hosting platform */
  CLIENT_IP_HEADER: z.string().default('cf-connecting-ip'),
  /** In non-production you may simulate a country with ?__country=GB or the dev_country cookie */
  GEO_DEV_OVERRIDE: bool(true),
  /**
   * Proxy trust. The geo headers above and cf-connecting-ip are only believed on requests that carry
   * PROXY_SECRET_HEADER = PROXY_SHARED_SECRET (add it at your CDN / reverse proxy, e.g. a Cloudflare
   * Transform Rule). Anyone can send cf-* headers to an exposed origin, so without this check a client
   * could pick its own country (region rules, age-verification requirements) and IP (rate limits, admin allowlist).
   * Required in production. In development, when unset, the headers are trusted as-is.
   */
  PROXY_SHARED_SECRET: z.string().optional(),
  PROXY_SECRET_HEADER: z.string().default('x-origin-auth'),

  // Admin console hardening
  ADMIN_REQUIRE_2FA: bool(true),
  ADMIN_IP_ALLOWLIST: list, // CIDRs or IPs; empty = allow all (warned at boot)

  // Storage
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./.data/storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_QUARANTINE_BUCKET: z.string().optional(),
  S3_KEY: z.string().optional(),
  S3_SECRET: z.string().optional(),
  SIGNED_URL_TTL_SEC: z.coerce.number().default(600),

  // Mail
  SMTP_URL: z.string().default('smtp://localhost:1025'),
  MAIL_FROM: z.string().default('MuseStudio <no-reply@musestudio.local>'),
  SAFETY_ALERT_EMAIL: z.string().default('safety@musestudio.local'),

  // Payments
  NOWPAYMENTS_MODE: z.enum(['mock', 'sandbox', 'live']).default('mock'),
  NOWPAYMENTS_API_KEY: z.string().optional(),
  NOWPAYMENTS_IPN_SECRET: z.string().default('dev-ipn-secret'),
  NOWPAYMENTS_BASE_URL: z.string().optional(),
  NOWPAYMENTS_IPN_CALLBACK_URL: z.string().optional(),
  PAYMENT_PARTIAL_POLICY: z.enum(['prorata', 'wait']).default('prorata'),
  PAYMENT_DAILY_LIMIT_USD: z.coerce.number().default(1000),

  // Age verification
  AGE_VERIFICATION_VENDOR: z.enum(['mock', 'generic']).default('mock'),
  AGE_VERIFICATION_API_URL: z.string().optional(),
  AGE_VERIFICATION_API_KEY: z.string().optional(),
  AGE_VERIFICATION_WEBHOOK_SECRET: z.string().default('dev-av-webhook-secret'),
  AGE_VERIFICATION_VALID_DAYS: z.coerce.number().default(365),

  // Moderation (gate 1 semantic classifier + gate 3 output models). 'mock' is refused in production.
  MODERATION_DRIVER: z.enum(['mock', 'http']).default('mock'),
  MODERATION_URL: z.string().optional(),
  MODERATION_API_KEY: z.string().optional(),
  OUTPUT_MIN_AGE: z.coerce.number().default(21),
  OUTPUT_MIN_AGE_NSFW: z.coerce.number().default(23),
  FACE_MATCH_THRESHOLD: z.coerce.number().default(0.85),

  // C2PA signing (optional; if absent, an unsigned manifest is embedded + sidecar stored)
  C2PA_TOOL_PATH: z.string().optional(),
  C2PA_SIGN_CERT: z.string().optional(),
  C2PA_SIGN_KEY: z.string().optional(),

  GENERATION_TIMEOUT_MS: z.coerce.number().default(120_000),
  SIGNUP_BONUS_CREDITS: z.coerce.number().default(30),
  CREDIT_EXPIRY_MONTHS: z.coerce.number().default(12),
});

export type Config = z.infer<typeof schema>;
// Empty values (e.g. `SESSION_SECRET=` left blank after copying .env.example) count as unset. Otherwise an
// empty string would replace the dev default and slip past the production checks below, which look for dev-*.
export const config: Config = schema.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')));
export const isProd = config.NODE_ENV === 'production';

/** Fail-closed production checks for things the T&S spec says may never run in "dev mode" in production. */
export function assertProductionSafety() {
  if (!isProd) return;
  const problems: string[] = [];
  if (config.SESSION_SECRET.startsWith('dev-')) problems.push('SESSION_SECRET must be set');
  if (config.DATA_ENCRYPTION_KEY.startsWith('dev-')) problems.push('DATA_ENCRYPTION_KEY must be set');
  if (config.DEMO_MODE) {
    if (config.NOWPAYMENTS_MODE !== 'mock') problems.push('NOWPAYMENTS_MODE must be mock in demo mode');
    if (config.AGE_VERIFICATION_VENDOR !== 'mock') problems.push('AGE_VERIFICATION_VENDOR must be mock in demo mode');
    if (config.MODERATION_DRIVER !== 'mock') problems.push('MODERATION_DRIVER must be mock in demo mode');
  } else {
    if (config.NOWPAYMENTS_MODE === 'mock') problems.push('NOWPAYMENTS_MODE=mock is not allowed in production');
    if (config.AGE_VERIFICATION_VENDOR === 'mock') problems.push('AGE_VERIFICATION_VENDOR=mock is not allowed in production');
    if (config.MODERATION_DRIVER === 'mock') problems.push('MODERATION_DRIVER=mock is not allowed in production');
    if (!config.PROXY_SHARED_SECRET || config.PROXY_SHARED_SECRET.length < 24) problems.push('PROXY_SHARED_SECRET must be set (24+ chars) so geo / client-IP headers cannot be forged');
  }
  if (config.NOWPAYMENTS_IPN_SECRET.startsWith('dev-')) problems.push('NOWPAYMENTS_IPN_SECRET must be set');
  if (config.AGE_VERIFICATION_WEBHOOK_SECRET.startsWith('dev-')) problems.push('AGE_VERIFICATION_WEBHOOK_SECRET must be set');
  if (config.GEO_DEV_OVERRIDE) problems.push('GEO_DEV_OVERRIDE must be false in production');
  if (problems.length) {
    throw new Error('Refusing to start in production:\n - ' + problems.join('\n - '));
  }
}
