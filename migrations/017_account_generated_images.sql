-- Account-owned original raster image storage. Additive; previous media receipt rows are unchanged.
-- Each image is encrypted with an account + image ID bound AES-GCM envelope.
BEGIN;
CREATE TABLE IF NOT EXISTS megan_private.generated_images (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(id ~ '^img-[A-Za-z0-9_-]{1,70}$'),
  metadata_ciphertext TEXT NOT NULL CHECK(length(metadata_ciphertext) BETWEEN 1 AND 16000),
  image_ciphertext TEXT NOT NULL CHECK(length(image_ciphertext) BETWEEN 1 AND 5333500),
  size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 4000000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,id)
);
CREATE INDEX IF NOT EXISTS generated_images_account_created ON megan_private.generated_images(account_id,created_at DESC,id);
REVOKE ALL ON TABLE megan_private.generated_images FROM PUBLIC,megan_vault_runtime;
ALTER TABLE megan_private.generated_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.generated_images FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,DELETE ON TABLE megan_private.generated_images TO megan_vault_runtime;
DROP POLICY IF EXISTS generated_images_account_isolation ON megan_private.generated_images;
CREATE POLICY generated_images_account_isolation ON megan_private.generated_images FOR ALL TO megan_vault_runtime
  USING (account_id::text=current_setting('megan.account_id',true))
  WITH CHECK (account_id::text=current_setting('megan.account_id',true));
COMMIT;
