-- Additive Media Studio credential vault; no change to existing provider keys.
-- Ciphertext contains both provider account identifier and scoped token.
CREATE TABLE IF NOT EXISTS megan_private.cloudflare_keys (
  account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 1024),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE megan_private.cloudflare_keys FROM PUBLIC;
ALTER TABLE megan_private.cloudflare_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.cloudflare_keys FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON megan_private.cloudflare_keys TO megan_vault_runtime;
CREATE POLICY cloudflare_account_isolation ON megan_private.cloudflare_keys FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
