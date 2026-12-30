-- Additive, dedicated Megan accounts database only (after 001).
CREATE TABLE IF NOT EXISTS megan_private.agent_runs (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(id ~ '^[A-Za-z0-9_-]{1,100}$'),
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 200000),
  mode TEXT NOT NULL CHECK(mode IN ('local','model')),
  status TEXT NOT NULL CHECK(status IN ('ready','running','awaiting-approval','completed','failed','cancelled')),
  due_at TIMESTAMPTZ,
  lease_token TEXT, lease_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,id),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
  CHECK (due_at IS NULL OR mode='local')
);
CREATE INDEX IF NOT EXISTS agent_run_due_idx ON megan_private.agent_runs(account_id,due_at) WHERE due_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS megan_private.agent_daily_usage (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  usage_day DATE NOT NULL,
  model_steps INTEGER NOT NULL CHECK(model_steps BETWEEN 0 AND 24),
  PRIMARY KEY(account_id,usage_day)
);
CREATE TABLE IF NOT EXISTS megan_private.media_library (
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(id ~ '^[A-Za-z0-9_-]{1,100}$'),
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 15000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,id)
);
ALTER TABLE megan_private.agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.agent_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE megan_private.agent_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.agent_daily_usage FORCE ROW LEVEL SECURITY;
ALTER TABLE megan_private.media_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.media_library FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE megan_private.agent_runs, megan_private.agent_daily_usage, megan_private.media_library FROM PUBLIC, megan_vault_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE megan_private.agent_runs, megan_private.agent_daily_usage, megan_private.media_library TO megan_vault_runtime;
CREATE POLICY agent_run_account_isolation ON megan_private.agent_runs FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
CREATE POLICY agent_usage_account_isolation ON megan_private.agent_daily_usage FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
CREATE POLICY media_library_account_isolation ON megan_private.media_library FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
