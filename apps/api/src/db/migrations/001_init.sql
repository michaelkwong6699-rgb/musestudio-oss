-- MuseStudio initial schema (follows developer guide §3)
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$ LANGUAGE plpgsql;

-- ───────────── Users & auth ─────────────
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT UNIQUE NOT NULL,
  password_hash TEXT,
  email_verified_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','limited','suspended','banned','deleted')),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','moderator','finance','support','admin','superadmin')),
  display_name TEXT,
  country_code CHAR(2),            -- user-declared country
  last_ip_country CHAR(2),
  last_ip_subdivision TEXT,
  locale TEXT NOT NULL DEFAULT 'en',
  birth_year INT,                  -- L1 self declaration (year only, not full DOB)
  age_gate_confirmed_at TIMESTAMPTZ,
  terms_accepted_at TIMESTAMPTZ,
  nsfw_enabled BOOLEAN NOT NULL DEFAULT false,
  risk_score INT NOT NULL DEFAULT 0,
  totp_secret TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT false,
  last_login_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mfa_passed BOOLEAN NOT NULL DEFAULT false,
  ip TEXT, user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE email_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify','magic_login','reset')),
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE age_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor TEXT NOT NULL,
  vendor_ref TEXT,
  method TEXT NOT NULL CHECK (method IN ('age_estimation','id_doc_liveness','credit_check','other')),
  level TEXT NOT NULL CHECK (level IN ('L2','L3')),
  result TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','passed','failed','expired')),
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  -- intentionally no document images, no DOB (T&S §2.2)
);
CREATE INDEX age_ver_user ON age_verifications(user_id);
CREATE UNIQUE INDEX age_ver_vendor_ref ON age_verifications(vendor, vendor_ref) WHERE vendor_ref IS NOT NULL;
CREATE TRIGGER agever_touch BEFORE UPDATE ON age_verifications FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ───────────── Region policies ─────────────
CREATE TABLE region_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL,
  subdivision TEXT NOT NULL DEFAULT '',        -- e.g. 'TX' for US-TX; '' = whole country
  mode TEXT NOT NULL CHECK (mode IN ('blocked','sfw_only','nsfw_with_av','nsfw_self_declared')),
  min_age INT NOT NULL DEFAULT 18,
  av_required BOOLEAN NOT NULL DEFAULT false,  -- strong AV (L2/L3) before ANY adult content (suggestive+nsfw)
  nsfw_min_level TEXT NOT NULL DEFAULT 'L2' CHECK (nsfw_min_level IN ('L2','L3')),
  force_censor BOOLEAN NOT NULL DEFAULT false,
  warning_label TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (country_code, subdivision)
);
CREATE TRIGGER region_touch BEFORE UPDATE ON region_policies FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ───────────── Catalog ─────────────
CREATE TABLE assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('pose','outfit','hair','makeup','scene')),
  code TEXT UNIQUE NOT NULL,
  title JSONB NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  ethnicity_hint TEXT[] NOT NULL DEFAULT '{}',
  outfit_system TEXT,
  prompt_fragment TEXT NOT NULL,              -- English description used by the prompt compiler
  rating TEXT NOT NULL DEFAULT 'sfw' CHECK (rating IN ('sfw','suggestive','nsfw')),
  source TEXT NOT NULL DEFAULT 'own',
  license TEXT NOT NULL DEFAULT 'own',
  storage_key TEXT,
  skeleton_key TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER assets_touch BEFORE UPDATE ON assets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  recipe JSONB NOT NULL,
  reference_image_id UUID,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER characters_touch BEFORE UPDATE ON characters FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('pose_skeleton')),
  storage_key TEXT NOT NULL,
  check_report JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────────── Credits ledger (double entry, §6) ─────────────
CREATE TABLE credit_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('user','system')),
  owner_id UUID,
  kind TEXT NOT NULL,              -- available | held | issuance | revenue | promo | expired | adjustment
  balance BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (owner_type = 'system' OR balance >= 0)
);
CREATE UNIQUE INDEX credit_accounts_user ON credit_accounts(owner_id, kind) WHERE owner_type = 'user';
CREATE UNIQUE INDEX credit_accounts_sys ON credit_accounts(kind) WHERE owner_type = 'system';

CREATE TABLE credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL,              -- topup | hold | settle | release | adjust | promo | expire | refund_clawback
  ref_type TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  memo TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ref_type, ref_id, type)
);

CREATE TABLE credit_entries (
  id BIGSERIAL PRIMARY KEY,
  txn_id UUID NOT NULL REFERENCES credit_transactions(id),
  account_id UUID NOT NULL REFERENCES credit_accounts(id),
  amount BIGINT NOT NULL CHECK (amount <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX credit_entries_acct ON credit_entries(account_id, id DESC);
CREATE INDEX credit_entries_txn ON credit_entries(txn_id);

-- Every transaction's entries must sum to zero (checked at COMMIT).
CREATE OR REPLACE FUNCTION assert_txn_balanced() RETURNS trigger AS $$
DECLARE s BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount),0) INTO s FROM credit_entries WHERE txn_id = NEW.txn_id;
  IF s <> 0 THEN RAISE EXCEPTION 'credit transaction % unbalanced (sum=%)', NEW.txn_id, s; END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER credit_entries_balanced AFTER INSERT ON credit_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_txn_balanced();

-- Ledger is append-only
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER credit_entries_immutable BEFORE UPDATE OR DELETE ON credit_entries FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TABLE credit_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  source_txn UUID NOT NULL REFERENCES credit_transactions(id),
  source_kind TEXT NOT NULL DEFAULT 'paid' CHECK (source_kind IN ('paid','promo','adjust')),
  amount BIGINT NOT NULL,
  remaining BIGINT NOT NULL CHECK (remaining >= 0),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX credit_lots_user ON credit_lots(user_id, expires_at) WHERE remaining > 0;

-- Two-person credit adjustments (maker-checker)
CREATE TABLE credit_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  amount BIGINT NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by UUID NOT NULL REFERENCES users(id),
  reviewed_by UUID REFERENCES users(id),
  txn_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by)
);

-- ───────────── Generation ─────────────
CREATE TABLE providers (
  key TEXT PRIMARY KEY,
  adapter TEXT NOT NULL,
  display_name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  config JSONB NOT NULL DEFAULT '{}',          -- non-secret config (model, endpoint)
  secret_enc TEXT,                             -- AES-GCM encrypted credentials JSON
  capabilities JSONB NOT NULL,
  cost_per_image_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  markup NUMERIC(6,2) NOT NULL DEFAULT 1,
  priority INT NOT NULL DEFAULT 100,
  aup_reviewed_at TIMESTAMPTZ,                  -- T&S §9: AUP review record
  aup_note TEXT,
  health_ok BOOLEAN NOT NULL DEFAULT true,
  health_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER providers_touch BEFORE UPDATE ON providers FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE routing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  priority INT NOT NULL DEFAULT 100,
  match JSONB NOT NULL DEFAULT '{}',
  provider_key TEXT NOT NULL REFERENCES providers(key),
  fallback_keys TEXT[] NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE generation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  character_id UUID REFERENCES characters(id) ON DELETE SET NULL,
  parent_image_id UUID,
  kind TEXT NOT NULL DEFAULT 'generate' CHECK (kind IN ('generate','upscale','variation','multiview')),
  recipe JSONB NOT NULL,
  compiled_prompt TEXT,
  negative_prompt TEXT,
  rating TEXT NOT NULL CHECK (rating IN ('sfw','suggestive','nsfw')),
  provider_key TEXT,
  provider_job_ref TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','blocked_input','running','blocked_output','succeeded','partial','failed','refunded')),
  credits_cost BIGINT NOT NULL,
  credits_per_image BIGINT NOT NULL,
  image_count INT NOT NULL,
  hold_txn_id UUID,
  safety_report JSONB NOT NULL DEFAULT '{}',
  error TEXT,
  attempts INT NOT NULL DEFAULT 0,
  idempotency_key TEXT,
  region_country CHAR(2),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX gen_jobs_user ON generation_jobs(user_id, created_at DESC);
CREATE INDEX gen_jobs_status ON generation_jobs(status);
CREATE TRIGGER gen_jobs_touch BEFORE UPDATE ON generation_jobs FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES generation_jobs(id),
  user_id UUID REFERENCES users(id),
  storage_key TEXT NOT NULL,
  censored_key TEXT,                 -- mosaic variant for force_censor regions (JP)
  thumb_key TEXT,
  width INT, height INT,
  rating TEXT NOT NULL CHECK (rating IN ('sfw','suggestive','nsfw')),
  recipe JSONB,
  age_estimate_min NUMERIC,
  face_match_flag BOOLEAN NOT NULL DEFAULT false,
  safety_scores JSONB NOT NULL DEFAULT '{}',
  c2pa_manifest_id TEXT,
  watermark_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public','gallery')),
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','quarantined','removed')),
  is_featured BOOLEAN NOT NULL DEFAULT false,
  view TEXT, style TEXT, ethnicity TEXT[], outfit_system TEXT, pose_code TEXT, scene_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX images_gallery ON images(visibility, status, created_at DESC);
CREATE INDEX images_user ON images(user_id, created_at DESC);
CREATE TRIGGER images_touch BEFORE UPDATE ON images FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE favorites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_id UUID NOT NULL REFERENCES images(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, image_id)
);

-- ───────────── Payments ─────────────
CREATE TABLE credit_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  price_usd NUMERIC(18,2) NOT NULL,
  credits BIGINT NOT NULL,
  bonus BIGINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pay_currencies (
  code TEXT PRIMARY KEY,           -- NOWPayments ticker, e.g. usdttrc20
  label TEXT NOT NULL,
  network TEXT NOT NULL,
  address_hint TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  featured BOOLEAN NOT NULL DEFAULT false,
  sort INT NOT NULL DEFAULT 0
);

CREATE TABLE payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  package_id UUID NOT NULL REFERENCES credit_packages(id),
  credits_planned BIGINT NOT NULL,
  price_amount NUMERIC(18,2) NOT NULL,
  price_currency TEXT NOT NULL DEFAULT 'usd',
  pay_currency TEXT,
  mode TEXT NOT NULL DEFAULT 'invoice' CHECK (mode IN ('invoice','direct')),
  np_invoice_id TEXT,
  np_payment_id TEXT,
  np_status TEXT,
  invoice_url TEXT,
  pay_address TEXT,
  pay_amount NUMERIC(36,18),
  actually_paid NUMERIC(36,18),
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending','paid','partial','expired','failed','refunded','review')),
  credits_granted BIGINT NOT NULL DEFAULT 0,
  credited_txn_id UUID,
  idempotency_key TEXT,
  expires_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX payment_orders_user ON payment_orders(user_id, created_at DESC);
CREATE INDEX payment_orders_status ON payment_orders(status, updated_at);
CREATE UNIQUE INDEX payment_orders_np_payment ON payment_orders(np_payment_id) WHERE np_payment_id IS NOT NULL;
CREATE TRIGGER payment_orders_touch BEFORE UPDATE ON payment_orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE payment_events (
  id BIGSERIAL PRIMARY KEY,
  order_id UUID,
  source TEXT NOT NULL,           -- ipn | poll | manual | mock
  payload JSONB NOT NULL,
  signature_ok BOOLEAN NOT NULL,
  np_status TEXT,
  np_payment_id TEXT,
  processed BOOLEAN NOT NULL DEFAULT false,
  process_note TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_order ON payment_events(order_id);

-- ───────────── Trust & Safety ─────────────
CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES users(id),
  reporter_email TEXT,
  target_type TEXT NOT NULL CHECK (target_type IN ('image','character','user','likeness')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('minor','real_person','non_consensual','illegal','likeness_claim','other')),
  detail TEXT,
  severity INT NOT NULL,           -- 1 = most severe
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','actioned','dismissed','escalated')),
  sla_due_at TIMESTAMPTZ NOT NULL,
  handled_by UUID REFERENCES users(id),
  resolution TEXT,
  handled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reports_open ON reports(status, severity, created_at);
CREATE TRIGGER reports_touch BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE moderation_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  job_id UUID,
  image_id UUID,
  gate TEXT NOT NULL CHECK (gate IN ('input','output','upload','report')),
  category TEXT NOT NULL,          -- minor | real_person | non_consensual | illegal | rating_mismatch | provider_rejected | csam_suspect ...
  detail JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX moderation_events_user ON moderation_events(user_id, created_at DESC);

CREATE TABLE moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),     -- NULL = system automation
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('hide','unhide','remove','quarantine','warn','limit','suspend','ban','restore','escalate_legal','dismiss')),
  reason TEXT,
  report_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE legal_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  image_id UUID,
  category TEXT NOT NULL,
  evidence JSONB NOT NULL,           -- prompt, account, ip, payment refs (no image bytes copied)
  reported_to TEXT,                  -- NCMEC / INHOPE hotline / police ref
  reported_ref TEXT,
  reported_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reported','closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE blocklist_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'any',
  category TEXT NOT NULL CHECK (category IN ('minor','real_person','non_consensual','illegal','violence','bestiality','incest','other')),
  match_mode TEXT NOT NULL DEFAULT 'contains' CHECK (match_mode IN ('contains','word','regex')),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (term, category)
);

-- Likeness "do not generate" registry (victim self-submissions; perceptual hash / embedding refs only)
CREATE TABLE likeness_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  face_hash TEXT,
  source TEXT NOT NULL DEFAULT 'claim',
  report_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID,
  action TEXT NOT NULL,
  target TEXT,
  diff JSONB,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created ON audit_logs(created_at DESC);
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ───────────── CRM ─────────────
CREATE TABLE crm_tags (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tag)
);

CREATE TABLE crm_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number BIGSERIAL UNIQUE,
  user_id UUID REFERENCES users(id),
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general','payment','credits','account','age_verification','content','privacy','likeness')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending_user','pending_internal','resolved','closed')),
  assignee_id UUID REFERENCES users(id),
  related_order_id UUID,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER tickets_touch BEFORE UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_id UUID REFERENCES users(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('user','staff','system')),
  body TEXT NOT NULL,
  internal BOOLEAN NOT NULL DEFAULT false,     -- internal staff note, hidden from user
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

