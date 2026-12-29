-- Additive Tavily credential vault on the existing dedicated accounts database.
-- Existing provider_keys data, schema, grants and policies are unchanged.
CREATE TABLE IF NOT EXISTS megan_private.tavily_keys (
  account_id UUID PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 1024),
  -- User explicitly confirms Researcher/free with pay-as-you-go disabled.
  -- This records their assertion, not an independently verified provider plan.
  free_plan_confirmed BOOLEAN NOT NULL CHECK(free_plan_confirmed IS TRUE),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE megan_private.tavily_keys FROM PUBLIC;
ALTER TABLE megan_private.tavily_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.tavily_keys FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON megan_private.tavily_keys TO megan_vault_runtime;
CREATE POLICY tavily_account_isolation ON megan_private.tavily_keys FOR ALL TO megan_vault_runtime
 USING (account_id::text=current_setting('megan.account_id',true))
 WITH CHECK (account_id::text=current_setting('megan.account_id',true));
