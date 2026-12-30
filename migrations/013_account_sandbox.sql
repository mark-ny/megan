-- Durable, pessimistic reservation counters. No source code, output or credentials stored.
CREATE TABLE IF NOT EXISTS megan_private.sandbox_daily_account(
  account_id UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  usage_day DATE NOT NULL,
  reservations INTEGER NOT NULL CHECK(reservations BETWEEN 0 AND 3),
  PRIMARY KEY(account_id,usage_day)
);
CREATE TABLE IF NOT EXISTS megan_private.sandbox_daily_global(
  usage_day DATE PRIMARY KEY,
  reservations INTEGER NOT NULL CHECK(reservations BETWEEN 0 AND 8)
);
ALTER TABLE megan_private.sandbox_daily_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.sandbox_daily_account FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE megan_private.sandbox_daily_account,megan_private.sandbox_daily_global FROM PUBLIC,megan_vault_runtime;
GRANT SELECT,INSERT,UPDATE ON TABLE megan_private.sandbox_daily_account,megan_private.sandbox_daily_global TO megan_vault_runtime;
CREATE POLICY sandbox_account_isolation ON megan_private.sandbox_daily_account FOR ALL TO megan_vault_runtime
  USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));
-- Global aggregate counts contain no user data. Only the server runtime may access them.
