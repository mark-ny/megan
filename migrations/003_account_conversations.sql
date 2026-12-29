-- Additive: dedicated Megan accounts database only, after 001 and 002.
-- Encrypts all user-visible content in the app, including sidebar titles/model IDs.
-- Tombstones retain only technical metadata and prevent stale-client resurrection.
CREATE TABLE IF NOT EXISTS megan_private.conversations (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 100 AND id ~ '^[A-Za-z0-9_-]+$'),
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
  summary_ciphertext TEXT,
  snapshot_ciphertext TEXT,
  storage_bytes INTEGER NOT NULL CHECK(storage_bytes BETWEEN 0 AND 1500000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY(account_id,id),
  CHECK (
    (deleted_at IS NULL AND summary_ciphertext IS NOT NULL AND length(summary_ciphertext)<=5000
     AND snapshot_ciphertext IS NOT NULL AND length(snapshot_ciphertext)<=2000100 AND storage_bytes>0)
    OR
    (deleted_at IS NOT NULL AND summary_ciphertext IS NULL AND snapshot_ciphertext IS NULL AND storage_bytes=0)
  )
);
CREATE INDEX IF NOT EXISTS conversations_active_recent ON megan_private.conversations(account_id,updated_at DESC,id) WHERE deleted_at IS NULL;
REVOKE ALL ON TABLE megan_private.conversations FROM PUBLIC, megan_vault_runtime;
ALTER TABLE megan_private.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.conversations FORCE ROW LEVEL SECURITY;
-- No hard DELETE: only tombstones; the managed-user FK still cascades account removal.
GRANT SELECT, INSERT, UPDATE ON megan_private.conversations TO megan_vault_runtime;
CREATE POLICY conversation_account_isolation ON megan_private.conversations FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
