-- Account plugin selections are data, never executable packages or credentials.
CREATE TABLE IF NOT EXISTS megan_private.account_plugins (
 account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 plugin_id TEXT NOT NULL CHECK (plugin_id IN ('calculator','json-toolkit','web-research','developer-docs','github','google-workspace','data-analysis','code-lab','image-studio','video-studio','workflow-studio')),
 PRIMARY KEY(account_id,plugin_id)
);
REVOKE ALL ON TABLE megan_private.account_plugins FROM PUBLIC, megan_vault_runtime;
ALTER TABLE megan_private.account_plugins ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.account_plugins FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,DELETE ON TABLE megan_private.account_plugins TO megan_vault_runtime;
CREATE POLICY account_plugins_account_isolation ON megan_private.account_plugins FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true))
 WITH CHECK(account_id::text=current_setting('megan.account_id',true));
