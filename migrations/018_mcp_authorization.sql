-- Server-side encrypted MCP bearer/OAuth credentials and one-time PKCE callback state.
BEGIN;
CREATE TABLE IF NOT EXISTS megan_private.mcp_credentials (
 account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 plugin_id TEXT NOT NULL CHECK(plugin_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
 server_id TEXT NOT NULL CHECK(server_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
 ciphertext TEXT CHECK(length(ciphertext)<=30000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id, plugin_id, server_id)
);
CREATE TABLE IF NOT EXISTS megan_private.mcp_oauth_pending (
 account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 state_hash TEXT NOT NULL CHECK(state_hash ~ '^[a-f0-9]{64}$'),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext)<=30000),
 expires_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE megan_private.mcp_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.mcp_credentials FORCE ROW LEVEL SECURITY;
ALTER TABLE megan_private.mcp_oauth_pending ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.mcp_oauth_pending FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE megan_private.mcp_credentials,megan_private.mcp_oauth_pending FROM PUBLIC,megan_vault_runtime;
GRANT SELECT,INSERT,UPDATE ON TABLE megan_private.mcp_credentials TO megan_vault_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE megan_private.mcp_oauth_pending TO megan_vault_runtime;
CREATE POLICY mcp_credentials_account_policy ON megan_private.mcp_credentials FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
CREATE POLICY mcp_oauth_pending_account_policy ON megan_private.mcp_oauth_pending FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
COMMIT;
