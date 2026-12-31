-- LOCAL DISPOSABLE POSTGRES ONLY. Example:
-- createdb megan_image_rls_fixture && psql -X -v ON_ERROR_STOP=1 -d megan_image_rls_fixture -f tests/generated-images-rls.sql
-- Run on an empty local database and isolated Postgres instance; do not use a real Neon project.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'megan_image_rls_fixture'
 OR (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet,'::1'::inet))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='megan_vault_runtime')
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('megan_private','neon_auth')) THEN
  RAISE EXCEPTION 'This fixture requires a fresh, disposable local PostgreSQL database and isolated cluster';
 END IF;
END $$;
CREATE ROLE megan_vault_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA megan_private;
CREATE SCHEMA neon_auth;
CREATE TABLE neon_auth."user"(id UUID PRIMARY KEY);
INSERT INTO neon_auth."user"(id) VALUES ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
GRANT USAGE ON SCHEMA megan_private TO megan_vault_runtime;
\ir ../migrations/017_account_generated_images.sql
-- Reapply: policy recreation in the same transaction must leave the table intact.
\ir ../migrations/017_account_generated_images.sql
SET ROLE megan_vault_runtime;
BEGIN;
SELECT set_config('megan.account_id','00000000-0000-0000-0000-000000000001',true);
INSERT INTO megan_private.generated_images(account_id,id,metadata_ciphertext,image_ciphertext,size_bytes)
 VALUES('00000000-0000-0000-0000-000000000001','img-fixture','fixture-meta','fixture-bytes',13);
DO $$ BEGIN
 IF (SELECT count(*) FROM megan_private.generated_images)<>1 THEN RAISE EXCEPTION 'owner cannot see own image'; END IF;
 BEGIN
  INSERT INTO megan_private.generated_images(account_id,id,metadata_ciphertext,image_ciphertext,size_bytes)
    VALUES('00000000-0000-0000-0000-000000000002','img-forbidden','fixture-meta','fixture-bytes',13);
  RAISE EXCEPTION 'unexpected cross-account insert';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_table_privilege(current_user,'megan_private.generated_images','UPDATE') THEN RAISE EXCEPTION 'image bytes unexpectedly mutable'; END IF;
END $$;
COMMIT;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM megan_private.generated_images) THEN RAISE EXCEPTION 'transaction-owned account setting leaked'; END IF; END $$;
BEGIN;
SELECT set_config('megan.account_id','00000000-0000-0000-0000-000000000002',true);
DO $$ DECLARE removed INTEGER; BEGIN
 IF EXISTS(SELECT 1 FROM megan_private.generated_images) THEN RAISE EXCEPTION 'cross-account read leaked'; END IF;
 DELETE FROM megan_private.generated_images WHERE id='img-fixture';
 GET DIAGNOSTICS removed = ROW_COUNT;
 IF removed<>0 THEN RAISE EXCEPTION 'cross-account deletion succeeded'; END IF;
END $$;
INSERT INTO megan_private.generated_images(account_id,id,metadata_ciphertext,image_ciphertext,size_bytes)
 VALUES('00000000-0000-0000-0000-000000000002','img-fixture','second-meta','second-bytes',12);
COMMIT;
BEGIN;
SELECT set_config('megan.account_id','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM megan_private.generated_images)<>1 OR
    (SELECT image_ciphertext FROM megan_private.generated_images WHERE id='img-fixture')<>'fixture-bytes'
 THEN RAISE EXCEPTION 'owner image damaged by other account'; END IF;
END $$;
DELETE FROM megan_private.generated_images WHERE id='img-fixture';
COMMIT;
RESET ROLE;
-- Leave no fixture role or schema contents in this disposable cluster.
DROP SCHEMA megan_private CASCADE;
DROP SCHEMA neon_auth CASCADE;
DROP ROLE megan_vault_runtime;
\echo 'Generated image database RLS fixture passed.'
