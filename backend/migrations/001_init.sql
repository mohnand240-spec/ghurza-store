-- =====================================================================
-- GHURZA Store v2 — Production PostgreSQL Schema (Migration 001)
-- Covers RBAC, Catalog, Multimedia (Object Storage keys), Inventory,
-- Orders (Idempotent), Payments (Server-verified), Reviews & Audit Log.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Roles, Permissions & Users
CREATE TABLE roles (
  id          SERIAL PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE, -- owner | editor | orders | customer
  name_ar     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE permissions (
  id          SERIAL PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE -- products.write | media.write | orders.read | orders.write | reports.read | staff.manage
);

CREATE TABLE role_permissions (
  role_id        INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id  INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT,                        -- Argon2id hash (NULL if Google OAuth only)
  google_sub      TEXT UNIQUE,                 -- Google OAuth subject identifier
  full_name       TEXT NOT NULL,
  phone           TEXT,
  email_verified  BOOLEAN NOT NULL DEFAULT false,
  mfa_enabled     BOOLEAN NOT NULL DEFAULT false,
  mfa_secret_enc  TEXT,                        -- Encrypted TOTP secret for admin accounts
  role_id         INTEGER NOT NULL REFERENCES roles(id),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_email ON users (lower(email));

-- 2. Categories (Parent + Sub-categories)
CREATE TABLE categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        TEXT NOT NULL UNIQUE,
  name_ar     TEXT NOT NULL,
  name_en     TEXT,
  parent_id   UUID REFERENCES categories(id) ON DELETE SET NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_categories_parent ON categories (parent_id);

-- 3. Products & Inventory
CREATE TABLE products (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku              TEXT UNIQUE,
  slug             TEXT NOT NULL UNIQUE,
  category_id      UUID REFERENCES categories(id) ON DELETE SET NULL,
  name_ar          TEXT NOT NULL,
  name_en          TEXT,
  description_ar   TEXT NOT NULL DEFAULT '',
  description_en   TEXT,
  material         TEXT,
  dimensions       TEXT,
  lining           TEXT,
  craft_hours      TEXT,
  price_cents      INTEGER NOT NULL CHECK (price_cents > 0),
  compare_cents    INTEGER CHECK (compare_cents IS NULL OR compare_cents >= 0),
  cost_cents       INTEGER CHECK (cost_cents IS NULL OR cost_cents >= 0),
  currency         CHAR(3) NOT NULL DEFAULT 'EGP',
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden', 'draft', 'archived')),
  is_new           BOOLEAN NOT NULL DEFAULT false,
  is_featured      BOOLEAN NOT NULL DEFAULT false,
  is_best_seller   BOOLEAN NOT NULL DEFAULT false,
  show_on_home     BOOLEAN NOT NULL DEFAULT true,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  sizes_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
  colors_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_category ON products (category_id, status, sort_order);
CREATE INDEX idx_products_flags ON products (is_featured, is_new, is_best_seller) WHERE status = 'active';
CREATE INDEX idx_products_price ON products (price_cents) WHERE status = 'active';

CREATE TABLE inventory (
  product_id      UUID PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  stock_qty       INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reserved_qty    INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  low_stock_alert INTEGER NOT NULL DEFAULT 2,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Media Files (Object Storage references — never store large blobs in SQL!)
CREATE TABLE media_files (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key     TEXT NOT NULL UNIQUE,   -- e.g. s3/r2 key: products/2026/12/uuid.webp
  public_cdn_url  TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('image', 'video', 'audio')),
  mime_type       TEXT NOT NULL,
  byte_size       BIGINT NOT NULL CHECK (byte_size > 0),
  duration_sec    NUMERIC(10, 2),
  width_px        INTEGER,
  height_px       INTEGER,
  thumb_key       TEXT,
  uploaded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE product_images (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_id    UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  is_primary  BOOLEAN NOT NULL DEFAULT false,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_product_images_prod ON product_images (product_id, sort_order);

CREATE TABLE product_videos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_id        UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  poster_media_id UUID REFERENCES media_files(id) ON DELETE SET NULL,
  title           TEXT,
  sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE product_audio (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_id    UUID NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
  title       TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- 5. Addresses & Coupons
CREATE TABLE addresses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label        TEXT,
  recipient    TEXT NOT NULL,
  phone        TEXT NOT NULL,
  city         TEXT NOT NULL,
  street_line  TEXT NOT NULL,
  is_default   BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_addresses_user ON addresses (user_id);

CREATE TABLE coupons (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code              TEXT NOT NULL UNIQUE,
  percent_off       INTEGER NOT NULL CHECK (percent_off BETWEEN 1 AND 90),
  min_order_cents   INTEGER NOT NULL DEFAULT 0,
  max_uses          INTEGER,
  used_count        INTEGER NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  expires_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Orders (Idempotent), Order Items & Payments (Server-Verified Only)
CREATE TABLE orders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number      TEXT NOT NULL UNIQUE,         -- e.g. GH-2026-000142
  idempotency_key   TEXT NOT NULL UNIQUE,         -- prevents duplicate orders on retries
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_name     TEXT NOT NULL,
  customer_email    TEXT,
  customer_phone    TEXT NOT NULL,
  shipping_city     TEXT NOT NULL,
  shipping_address  TEXT NOT NULL,
  coupon_code       TEXT,
  subtotal_cents    INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents    INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  shipping_cents    INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
  total_cents       INTEGER NOT NULL CHECK (total_cents >= 0),
  status            TEXT NOT NULL DEFAULT 'new'
                    CHECK (status IN ('new', 'processing', 'shipped', 'completed', 'cancelled', 'refunded')),
  payment_status    TEXT NOT NULL DEFAULT 'pending_verification'
                    CHECK (payment_status IN ('pending_verification', 'paid_verified', 'failed', 'refunded')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_user ON orders (user_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders (status, created_at DESC);

CREATE TABLE order_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id      UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name    TEXT NOT NULL,
  selected_color  TEXT,
  selected_size   TEXT,
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_cents      INTEGER NOT NULL CHECK (unit_cents >= 0)
);
CREATE INDEX idx_order_items_order ON order_items (order_id);

CREATE TABLE payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id            UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL,             -- cod | paymob | stripe | instapay
  provider_ref        TEXT UNIQUE,
  amount_cents        INTEGER NOT NULL CHECK (amount_cents >= 0),
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'refunded')),
  webhook_verified_at TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Reviews & Admin Audit Logs
CREATE TABLE reviews (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  city        TEXT,
  rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body        TEXT NOT NULL,
  is_approved BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reviews_product ON reviews (product_id, created_at DESC);

CREATE TABLE audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  meta_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON audit_logs (created_at DESC);

-- 8. Atomic Inventory Guard (Prevents Overselling Last Item under Concurrency)
CREATE OR REPLACE FUNCTION reserve_inventory_atomic(p_product_id UUID, p_qty INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF p_qty <= 0 THEN RETURN FALSE; END IF;
  UPDATE inventory
     SET stock_qty = stock_qty - p_qty,
         updated_at = now()
   WHERE product_id = p_product_id
     AND stock_qty >= p_qty;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;
