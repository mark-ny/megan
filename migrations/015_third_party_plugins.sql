-- Encrypted declarative packages; no executable code, provider credentials or tool results.
CREATE TABLE IF NOT EXISTS megan_private.third_party_plugins (
 account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext)<=2100000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS megan_private.mcp_daily_allowance (
 account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 use_date DATE NOT NULL,
 uses INTEGER NOT NULL CHECK(uses BETWEEN 1 AND 20)
);
REVOKE ALL ON TABLE megan_private.third_party_plugins,megan_private.mcp_daily_allowance FROM PUBLIC,megan_vault_runtime;
ALTER TABLE megan_private.third_party_plugins ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.third_party_plugins FORCE ROW LEVEL SECURITY;
ALTER TABLE megan_private.mcp_daily_allowance ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.mcp_daily_allowance FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON TABLE megan_private.third_party_plugins,megan_private.mcp_daily_allowance TO megan_vault_runtime;
CREATE POLICY third_party_plugins_account_policy ON megan_private.third_party_plugins FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true))
 WITH CHECK(account_id::text=current_setting('megan.account_id',true));
CREATE POLICY mcp_daily_allowance_account_policy ON megan_private.mcp_daily_allowance FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true))
 WITH CHECK(account_id::text=current_setting('megan.account_id',true));
