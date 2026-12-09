-- Padisite schema. Money uses integer minor units; timestamps are ISO-8601 UTC text.
-- Changes to this baseline require resetting the database.

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  name TEXT,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','staff','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  email_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE auth_tokens (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_reset','email_verify','account_activate')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_auth_tokens_user ON auth_tokens(user_id, purpose);

CREATE TABLE email_changes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_email TEXT NOT NULL COLLATE NOCASE,
  new_email TEXT NOT NULL COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','superseded')),
  expires_at TEXT NOT NULL,
  confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_email_changes_user ON email_changes(user_id, status);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  image_path TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE templates (
  id INTEGER PRIMARY KEY,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  short_description TEXT,
  description TEXT,
  demo_url TEXT,
  features TEXT NOT NULL DEFAULT '[]',
  whats_included TEXT NOT NULL DEFAULT '[]',
  requirements TEXT,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_popular INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  sales_count INTEGER NOT NULL DEFAULT 0,
  default_hosting_plan_id INTEGER REFERENCES hosting_plans(id) ON DELETE SET NULL,
  hosted_setup_price INTEGER NOT NULL DEFAULT 0 CHECK (hosted_setup_price >= 0),
  discount_percent INTEGER CHECK (discount_percent IS NULL OR discount_percent BETWEEN 0 AND 100),
  discount_type TEXT CHECK (discount_type IS NULL OR discount_type IN ('percent','fixed')),
  discount_amount INTEGER CHECK (discount_amount IS NULL OR discount_amount >= 0),
  domain_enabled INTEGER NOT NULL DEFAULT 0,
  domain_price INTEGER NOT NULL DEFAULT 0 CHECK (domain_price >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_templates_listing ON templates(status, category_id);

CREATE TABLE template_images (
  id INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'screenshot' CHECK (kind IN ('thumbnail','screenshot')),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_template_images_tpl ON template_images(template_id);

CREATE TABLE services (
  id INTEGER PRIMARY KEY,
  template_id INTEGER REFERENCES templates(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'setup' CHECK (type IN ('setup','customization','other')),
  name TEXT NOT NULL,
  description TEXT,
  price INTEGER NOT NULL CHECK (price >= 0),
  billing_type TEXT NOT NULL DEFAULT 'one_time' CHECK (billing_type IN ('one_time')),
  is_required INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE hosting_plans (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  features TEXT NOT NULL DEFAULT '[]',
  price INTEGER NOT NULL CHECK (price >= 0),
  period_days INTEGER NOT NULL CHECK (period_days > 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE domain_plans (
  id INTEGER PRIMARY KEY,
  tld TEXT NOT NULL UNIQUE COLLATE NOCASE,
  price INTEGER NOT NULL CHECK (price >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE coupons (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value INTEGER NOT NULL CHECK (value > 0),
  min_amount INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  per_user_limit INTEGER,
  starts_at TEXT,
  expires_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE development_requests (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('website','custom')),
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  phone TEXT,
  project_name TEXT NOT NULL,
  project_type TEXT NOT NULL DEFAULT 'Website development',
  description TEXT NOT NULL DEFAULT '',
  reference_urls TEXT,
  budget TEXT,
  timeline TEXT,
  website_title TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  currency TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  discount_total INTEGER NOT NULL DEFAULT 0,
  tax_total INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  coupon_code TEXT,
  quoted_amount INTEGER,
  development_amount INTEGER,
  quote_revision INTEGER NOT NULL DEFAULT 0,
  payment_plan TEXT NOT NULL DEFAULT 'full' CHECK (payment_plan IN ('split','full')),
  deposit_amount INTEGER,
  deposit_mode TEXT NOT NULL DEFAULT 'fixed' CHECK (deposit_mode IN ('fixed','percent')),
  deposit_percent INTEGER,
  final_amount INTEGER,
  initial_payment_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (initial_payment_confirmed IN (0,1)),
  final_payment_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (final_payment_confirmed IN (0,1)),
  full_payment_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (full_payment_confirmed IN (0,1)),
  payment_confirmation_required INTEGER NOT NULL DEFAULT 0 CHECK (payment_confirmation_required IN (0,1)),
  initial_payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (initial_payment_status IN ('pending','paid','not_paid')),
  final_payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (final_payment_status IN ('pending','paid','not_paid')),
  initial_paid_amount INTEGER NOT NULL DEFAULT 0,
  final_paid_amount INTEGER NOT NULL DEFAULT 0,
  hosting_plan_id INTEGER,
  hosting_name_snapshot TEXT,
  hosting_amount INTEGER NOT NULL DEFAULT 0,
  domain_plan_id INTEGER,
  domain_plan_name_snapshot TEXT,
  domain_amount INTEGER NOT NULL DEFAULT 0,
  domain_name TEXT,
  deposit_url TEXT,
  final_url TEXT,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  admin_notes TEXT,
  customer_access_info_encrypted TEXT,
  status_before_cancel TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','reviewing','quoted','awaiting_payment','pending','confirm_payment','paid','failed','expired','in_progress','awaiting_customer_feedback','completed','cancelled','refunded')),
  customer_access INTEGER NOT NULL DEFAULT 0 CHECK (customer_access IN (0,1)),
  paid_email_sent_at TEXT,
  failed_email_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  paid_at TEXT
);
CREATE INDEX idx_development_requests_email ON development_requests(email);
CREATE INDEX idx_development_requests_user ON development_requests(user_id, created_at);
CREATE INDEX idx_development_requests_status ON development_requests(status, created_at);
CREATE INDEX idx_development_requests_source ON development_requests(source, created_at);

CREATE TABLE development_request_tokens (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES development_requests(id) ON DELETE CASCADE,
  stage TEXT CHECK (stage IS NULL OR stage IN ('initial','final','full')),
  quote_revision INTEGER NOT NULL DEFAULT 0,
  payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES development_requests(id) ON DELETE CASCADE,
  payment_stage TEXT CHECK (payment_stage IS NULL OR payment_stage IN ('initial','final','full')),
  is_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (is_confirmed IN (0,1)),
  quote_revision INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL CHECK (provider IN ('flutterwave','manual_crypto')),
  provider_reference TEXT,
  tx_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','confirmed','failed','expired','refunded','partially_refunded')),
  amount_expected INTEGER NOT NULL,
  amount_received INTEGER,
  currency TEXT NOT NULL,
  charged_amount INTEGER,
  charged_currency TEXT,
  rate_used REAL,
  raw_response TEXT,
  verified_at TEXT,
  flag TEXT,
  pay_url TEXT,
  pay_address TEXT,
  pay_amount TEXT,
  pay_currency TEXT,
  pay_expires_at TEXT,
  checkout_payment_id INTEGER REFERENCES checkout_payments(id) ON DELETE SET NULL,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX idx_payments_provider_ref ON payments(provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE INDEX idx_payments_request ON payments(request_id);
CREATE INDEX idx_payments_request_stage ON payments(request_id, payment_stage, status);

CREATE TABLE request_refunds (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES development_requests(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  keep_access INTEGER NOT NULL CHECK (keep_access IN (0,1)),
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reversed_at TEXT,
  reversed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  -- What this refund changed, so reversing it restores exactly that (NULL = left unchanged).
  status_before TEXT,
  access_before INTEGER CHECK (access_before IN (0,1))
);
CREATE INDEX idx_request_refunds_request ON request_refunds(request_id, created_at);

-- Refunds of standalone invoices (hosting / domain / custom). Bookkeeping only: a refund paid out
-- manually is recorded here; no provider refund call is made and invoice/payment rows are not changed.
CREATE TABLE invoice_refunds (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reversed_at TEXT,
  reversed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_invoice_refunds_invoice ON invoice_refunds(invoice_id, created_at);

CREATE TABLE coupon_redemptions (
  id INTEGER PRIMARY KEY,
  coupon_id INTEGER REFERENCES coupons(id) ON DELETE SET NULL,
  checkout_id INTEGER NOT NULL UNIQUE REFERENCES checkouts(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_redemptions_coupon ON coupon_redemptions(coupon_id, email);

CREATE TABLE webhook_events (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL,
  event_key TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (provider, event_key)
);

CREATE TABLE visitor_alerts (
  visitor_hash TEXT PRIMARY KEY,
  first_seen_at TEXT NOT NULL
);

CREATE TABLE request_updates (
  id INTEGER PRIMARY KEY,
  development_request_id INTEGER NOT NULL REFERENCES development_requests(id) ON DELETE CASCADE,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0 CHECK (is_internal IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TRIGGER payments_confirmation_insert
AFTER INSERT ON payments
BEGIN
  UPDATE payments SET is_confirmed = CASE WHEN NEW.status IN ('confirmed','partially_refunded') THEN 1 ELSE 0 END
  WHERE id = NEW.id;
  UPDATE development_requests SET
    initial_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'initial' AND is_confirmed = 1),
    final_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'final' AND is_confirmed = 1),
    full_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'full' AND is_confirmed = 1),
    initial_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage IN ('initial','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    final_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage IN ('final','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id = NEW.request_id;
END;

CREATE TRIGGER payments_confirmation_update
AFTER UPDATE OF status, payment_stage ON payments
BEGIN
  UPDATE payments SET is_confirmed = CASE WHEN NEW.status IN ('confirmed','partially_refunded') THEN 1 ELSE 0 END
  WHERE id = NEW.id;
  UPDATE development_requests SET
    initial_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'initial' AND is_confirmed = 1),
    final_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'final' AND is_confirmed = 1),
    full_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage = 'full' AND is_confirmed = 1),
    initial_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage IN ('initial','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    final_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = NEW.request_id AND payment_stage IN ('final','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id = NEW.request_id;
END;

CREATE TRIGGER payments_confirmation_delete
AFTER DELETE ON payments
BEGIN
  UPDATE development_requests SET
    initial_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = OLD.request_id AND payment_stage = 'initial' AND is_confirmed = 1),
    final_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = OLD.request_id AND payment_stage = 'final' AND is_confirmed = 1),
    full_payment_confirmed = EXISTS (SELECT 1 FROM payments WHERE request_id = OLD.request_id AND payment_stage = 'full' AND is_confirmed = 1),
    initial_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = OLD.request_id AND payment_stage IN ('initial','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    final_payment_status = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE request_id = OLD.request_id AND payment_stage IN ('final','full') AND is_confirmed = 1) THEN 'paid' ELSE 'not_paid' END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id = OLD.request_id;
END;

CREATE TABLE hosting_subscriptions (
  id INTEGER PRIMARY KEY,
  development_request_id INTEGER REFERENCES development_requests(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  hosting_plan_id INTEGER REFERENCES hosting_plans(id) ON DELETE SET NULL,
  plan_name_snapshot TEXT NOT NULL,
  site_name TEXT,
  domain TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','expired','cancelled')),
  starts_at TEXT,
  expires_at TEXT,
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_hosting_expiry ON hosting_subscriptions(status, expires_at);
CREATE INDEX idx_hosting_invoice ON hosting_subscriptions(invoice_id);

CREATE TABLE domain_subscriptions (
  id INTEGER PRIMARY KEY,
  development_request_id INTEGER REFERENCES development_requests(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  domain_plan_id INTEGER REFERENCES domain_plans(id) ON DELETE SET NULL,
  tld_snapshot TEXT NOT NULL,
  domain_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','expired','cancelled')),
  starts_at TEXT,
  expires_at TEXT,
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_domains_expiry ON domain_subscriptions(status, expires_at);
CREATE INDEX idx_domains_invoice ON domain_subscriptions(invoice_id);

CREATE TABLE invoices (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  phone TEXT,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  lines_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','confirm_payment','paid','failed','expired','cancelled')),
  paid_at TEXT,
  description TEXT NOT NULL DEFAULT 'Payment invoice',
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  template_name_snapshot TEXT,
  service_name_snapshot TEXT,
  hosting_plan_id INTEGER REFERENCES hosting_plans(id) ON DELETE SET NULL,
  hosting_name_snapshot TEXT,
  domain_name TEXT,
  domain_plan_id INTEGER REFERENCES domain_plans(id) ON DELETE SET NULL,
  domain_tld_snapshot TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_invoices_customer ON invoices(user_id, created_at);
CREATE INDEX idx_invoices_status ON invoices(status, created_at);

CREATE TABLE invoice_payments (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  is_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (is_confirmed IN (0,1)),
  provider TEXT NOT NULL CHECK (provider IN ('flutterwave','manual_crypto')),
  provider_reference TEXT,
  tx_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','confirmed','failed','expired','refunded','partially_refunded')),
  amount_expected INTEGER NOT NULL,
  amount_received INTEGER,
  currency TEXT NOT NULL,
  charged_amount INTEGER,
  charged_currency TEXT,
  rate_used REAL,
  raw_response TEXT,
  verified_at TEXT,
  flag TEXT,
  pay_url TEXT,
  pay_address TEXT,
  pay_amount TEXT,
  pay_currency TEXT,
  pay_expires_at TEXT,
  checkout_payment_id INTEGER REFERENCES checkout_payments(id) ON DELETE SET NULL,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX idx_invoice_payments_provider_ref
  ON invoice_payments(provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE INDEX idx_invoice_payments_invoice ON invoice_payments(invoice_id, status);

CREATE TABLE invoice_tokens (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  payment_id INTEGER REFERENCES invoice_payments(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------------------------------------------------------------------------
-- Multi-item checkout. A cart is paid once (one charge / one crypto transfer) but every website
-- becomes its own development request and every standalone hosting/domain its own invoice.
--   checkouts          the cart (totals, coupon, overall status)
--   checkout_items     which request/invoice belongs to the cart and how much of the charge it carries
--   checkout_payments  the single real transaction with the provider
--   payments / invoice_payments rows with checkout_payment_id set are the per-item shares of that
--   transaction, so refunds, reviews and receipts stay per item.
-- ---------------------------------------------------------------------------
CREATE TABLE checkouts (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  currency TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal > 0),
  discount_total INTEGER NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  total INTEGER NOT NULL CHECK (total > 0),
  payment_amount INTEGER NOT NULL CHECK (payment_amount > 0),
  coupon_id INTEGER REFERENCES coupons(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','confirm_payment','paid','failed','expired')),
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE checkout_items (
  id INTEGER PRIMARY KEY,
  checkout_id INTEGER NOT NULL REFERENCES checkouts(id) ON DELETE CASCADE,
  request_id INTEGER UNIQUE REFERENCES development_requests(id) ON DELETE CASCADE,
  invoice_id INTEGER UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_stage TEXT NOT NULL CHECK (payment_stage IN ('initial','full')),
  payment_amount INTEGER NOT NULL CHECK (payment_amount > 0),
  CHECK ((request_id IS NOT NULL) <> (invoice_id IS NOT NULL))
);
CREATE INDEX idx_checkout_items_checkout ON checkout_items(checkout_id);

CREATE TABLE checkout_tokens (
  id INTEGER PRIMARY KEY,
  checkout_id INTEGER NOT NULL REFERENCES checkouts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE checkout_payments (
  id INTEGER PRIMARY KEY,
  checkout_id INTEGER NOT NULL REFERENCES checkouts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('flutterwave','manual_crypto')),
  provider_reference TEXT,
  tx_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','confirmed','failed','expired')),
  amount_expected INTEGER NOT NULL CHECK (amount_expected > 0),
  amount_received INTEGER,
  currency TEXT NOT NULL,
  charged_amount INTEGER,
  charged_currency TEXT,
  rate_used REAL,
  raw_response TEXT,
  verified_at TEXT,
  flag TEXT,
  pay_url TEXT,
  pay_address TEXT,
  pay_amount TEXT,
  pay_currency TEXT,
  pay_expires_at TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_checkout_payments_checkout ON checkout_payments(checkout_id, status);
CREATE UNIQUE INDEX idx_checkout_payments_provider_ref
  ON checkout_payments(provider, provider_reference) WHERE provider_reference IS NOT NULL;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  is_secret INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE email_logs (
  id INTEGER PRIMARY KEY,
  to_email TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT,
  html_body TEXT,
  text_body TEXT,
  status TEXT NOT NULL CHECK (status IN ('sending','sent','failed')),
  error TEXT,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  development_request_id INTEGER REFERENCES development_requests(id) ON DELETE SET NULL,
  resend_of INTEGER REFERENCES email_logs(id) ON DELETE SET NULL,
  reminder_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_email_logs_created ON email_logs(created_at DESC);
CREATE INDEX idx_email_logs_status ON email_logs(status, created_at DESC);
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_audit_entity ON audit_logs(entity, entity_id);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (template_id, user_id)
);
CREATE TABLE testimonials (
  id INTEGER PRIMARY KEY,
  author_name TEXT NOT NULL,
  author_title TEXT,
  body TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE faqs (
  id INTEGER PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE pages (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------------------------------------------------------------------------
-- Indexes backing foreign keys and hot lookups (schema v3).
-- SQLite does not index the child side of a foreign key. Without one, every cascade / SET NULL on
-- a parent delete scans the whole child table, and joins from the parent are unindexed. These cover
-- the columns the application actually filters or joins on. Remaining unindexed FK columns are
-- listed, with reasons, in test/db-integrity.test.js (UNINDEXED_FK_ALLOWLIST).
-- ---------------------------------------------------------------------------
CREATE INDEX idx_templates_category ON templates(category_id);
CREATE INDEX idx_services_template ON services(template_id);
CREATE INDEX idx_reviews_user ON reviews(user_id);
CREATE INDEX idx_request_updates_request ON request_updates(development_request_id, created_at);
CREATE INDEX idx_request_tokens_request ON development_request_tokens(request_id);
CREATE INDEX idx_invoice_tokens_invoice ON invoice_tokens(invoice_id);
CREATE INDEX idx_checkout_tokens_checkout ON checkout_tokens(checkout_id);
-- Per-item shares of one provider transaction are looked up by the checkout payment.
CREATE INDEX idx_payments_checkout_payment ON payments(checkout_payment_id);
CREATE INDEX idx_invoice_payments_checkout_payment ON invoice_payments(checkout_payment_id);
-- Customer/admin listings filter subscriptions by `user_id = ? OR email = ?` and join by request.
CREATE INDEX idx_hosting_user ON hosting_subscriptions(user_id);
CREATE INDEX idx_hosting_email ON hosting_subscriptions(email);
CREATE INDEX idx_hosting_request ON hosting_subscriptions(development_request_id);
CREATE INDEX idx_domains_user ON domain_subscriptions(user_id);
CREATE INDEX idx_domains_email ON domain_subscriptions(email);
CREATE INDEX idx_domains_request ON domain_subscriptions(development_request_id);
CREATE INDEX idx_email_logs_request ON email_logs(development_request_id);
CREATE INDEX idx_audit_actor ON audit_logs(actor_id);
