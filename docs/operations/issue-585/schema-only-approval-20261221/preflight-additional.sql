-- Read only; execute each supplied SELECT separately.
SELECT clock_timestamp() AS observed_at, current_database(), current_user, session_user,
       current_setting('server_version_num') AS server_version,
       to_regnamespace('tracekit_issue585_lock') AS private_controller_schema;
SELECT version,name FROM supabase_migrations.schema_migrations
 WHERE version='20261211200000' OR name ILIKE '%business_context_publication%';

