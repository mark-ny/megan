CREATE TABLE IF NOT EXISTS megan_private.account_connectors (
 account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 connector TEXT NOT NULL CHECK(connector IN ('google-drive','gmail','google-calendar','github')),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 24000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,connector)
);
REVOKE ALL ON megan_private.account_connectors FROM PUBLIC;
ALTER TABLE megan_private.account_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.account_connectors FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON megan_private.account_connectors TO megan_vault_runtime;
CREATE POLICY connector_account_isolation ON megan_private.account_connectors FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
