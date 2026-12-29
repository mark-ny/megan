-- Apply on a dedicated accounts database after Neon Auth is enabled.
-- Administrator separately creates a restricted LOGIN role `megan_vault_runtime`.
CREATE SCHEMA IF NOT EXISTS megan_private;
REVOKE ALL ON SCHEMA megan_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS megan_private.provider_keys (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('openrouter', 'google')),
  ciphertext TEXT NOT NULL CHECK(length(ciphertext)<=1024),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,provider)
);
REVOKE ALL ON TABLE megan_private.provider_keys FROM PUBLIC;
ALTER TABLE megan_private.provider_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.provider_keys FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA megan_private TO megan_vault_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON megan_private.provider_keys TO megan_vault_runtime;
CREATE POLICY account_isolation ON megan_private.provider_keys FOR ALL TO megan_vault_runtime
  USING (account_id::text=current_setting('megan.account_id',true))
  WITH CHECK (account_id::text=current_setting('megan.account_id',true));
