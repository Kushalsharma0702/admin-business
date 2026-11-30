-- 023: additive only.
-- app_settings: small values a superadmin edits in Settings (the general-documents quick-add list).
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT        PRIMARY KEY,
  value      JSONB       NOT NULL,
  updated_by UUID        REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- client_attachments: documents staff upload against a client (Client Take-On). Never shown to the client.
CREATE TABLE IF NOT EXISTS client_attachments (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              TEXT        NOT NULL,
  original_filename TEXT        NOT NULL,
  file_type         TEXT,
  file_size         BIGINT      NOT NULL DEFAULT 0,
  s3_key            TEXT        NOT NULL,
  s3_bucket         TEXT,
  uploaded_by       UUID        REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_client_attachments_client ON client_attachments(client_id);
