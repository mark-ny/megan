-- Separate per-file create permission. Keep the existing credentials, grants and forced RLS.
BEGIN;
ALTER TABLE megan_private.account_connectors DROP CONSTRAINT IF EXISTS account_connectors_connector_check;
ALTER TABLE megan_private.account_connectors ADD CONSTRAINT account_connectors_connector_check
 CHECK(connector IN ('google-drive','google-drive-save','gmail','google-calendar','github'));
COMMIT;
