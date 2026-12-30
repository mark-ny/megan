-- Optional encrypted account workspace (projects, extracted files, opt-in memory).
CREATE TABLE IF NOT EXISTS megan_private.project_workspace (
 account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext)<=2000100),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE megan_private.project_workspace FROM PUBLIC, megan_vault_runtime;
ALTER TABLE megan_private.project_workspace ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.project_workspace FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON TABLE megan_private.project_workspace TO megan_vault_runtime;
CREATE POLICY project_workspace_account_isolation ON megan_private.project_workspace FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
