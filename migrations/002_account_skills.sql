-- Additive account-scoped skill library. Apply only on the Megan accounts database.
CREATE TABLE IF NOT EXISTS megan_private.skills (
 account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 slug TEXT NOT NULL CHECK(length(slug) BETWEEN 1 AND 64 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 description TEXT NOT NULL CHECK(length(description)<=500),
 format TEXT NOT NULL CHECK(format IN ('md','json')),
 ciphertext TEXT NOT NULL CHECK(length(ciphertext)<=140000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,slug)
);
REVOKE ALL ON TABLE megan_private.skills FROM PUBLIC;
ALTER TABLE megan_private.skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.skills FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON megan_private.skills TO megan_vault_runtime;
CREATE POLICY skills_account_isolation ON megan_private.skills FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
