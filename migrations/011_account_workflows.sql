-- Private recurring tasks; dedicated Megan account database, after 009.
CREATE TABLE IF NOT EXISTS megan_private.agent_workflows (
 account_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 id text NOT NULL CHECK(id ~ '^[A-Za-z0-9_-]{1,100}$'),
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483646),
 ciphertext text NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 180000),
 enabled boolean NOT NULL DEFAULT false,
 next_due timestamptz,
 lease_token text, lease_until timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,id),
 CHECK((lease_token IS NULL)=(lease_until IS NULL))
);
CREATE INDEX IF NOT EXISTS agent_workflows_due_idx ON megan_private.agent_workflows(account_id,next_due) WHERE enabled;
ALTER TABLE megan_private.agent_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE megan_private.agent_workflows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE megan_private.agent_workflows FROM PUBLIC, megan_vault_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE megan_private.agent_workflows TO megan_vault_runtime;
CREATE POLICY workflow_account_isolation ON megan_private.agent_workflows FOR ALL TO megan_vault_runtime
 USING(account_id::text=current_setting('megan.account_id',true)) WITH CHECK(account_id::text=current_setting('megan.account_id',true));

-- Narrow scheduler index: no goals, context, credentials, drafts, or secrets.
-- Do not grant table access to runtime; trigger mirrors opted-in due metadata
-- only after the account-scoped workflow write has passed RLS.
CREATE TABLE IF NOT EXISTS megan_private.agent_workflow_due_index (
 account_id uuid NOT NULL,
 workflow_id text NOT NULL,
 due_at timestamptz NOT NULL,
 PRIMARY KEY(account_id,workflow_id),
 FOREIGN KEY(account_id,workflow_id) REFERENCES megan_private.agent_workflows(account_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workflow_due_at_idx ON megan_private.agent_workflow_due_index(due_at);
REVOKE ALL ON TABLE megan_private.agent_workflow_due_index FROM PUBLIC, megan_vault_runtime;
CREATE OR REPLACE FUNCTION megan_private.sync_agent_workflow_due() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,megan_private AS $$
BEGIN
 IF NEW.enabled AND NEW.next_due IS NOT NULL THEN
  INSERT INTO megan_private.agent_workflow_due_index(account_id,workflow_id,due_at)
  VALUES(NEW.account_id,NEW.id,GREATEST(NEW.next_due,COALESCE(NEW.lease_until,NEW.next_due)))
  ON CONFLICT(account_id,workflow_id) DO UPDATE SET due_at=EXCLUDED.due_at;
 ELSE
  DELETE FROM megan_private.agent_workflow_due_index WHERE account_id=NEW.account_id AND workflow_id=NEW.id;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION megan_private.sync_agent_workflow_due() FROM PUBLIC, megan_vault_runtime;
CREATE TRIGGER sync_agent_workflow_due_after_write AFTER INSERT OR UPDATE
 ON megan_private.agent_workflows FOR EACH ROW EXECUTE FUNCTION megan_private.sync_agent_workflow_due();
CREATE OR REPLACE FUNCTION megan_private.list_due_agent_workflow_ids()
 RETURNS TABLE(account_id uuid,workflow_id text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,megan_private AS $$
 SELECT q.account_id,q.workflow_id FROM (SELECT DISTINCT ON(d.account_id) d.account_id,d.workflow_id,d.due_at FROM megan_private.agent_workflow_due_index d WHERE d.due_at<=pg_catalog.now() ORDER BY d.account_id,d.due_at,d.workflow_id) q ORDER BY q.due_at,q.account_id,q.workflow_id LIMIT 5;
$$;
REVOKE ALL ON FUNCTION megan_private.list_due_agent_workflow_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION megan_private.list_due_agent_workflow_ids() TO megan_vault_runtime;
