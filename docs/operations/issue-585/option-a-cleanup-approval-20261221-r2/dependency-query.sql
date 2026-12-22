SELECT jsonb_build_object(
'observed_at',clock_timestamp(),
'cli_granted_memberships',(SELECT count(*) FROM pg_auth_members WHERE grantor='cli_login_postgres'::regrole),
'cli_database_settings',(SELECT count(*) FROM pg_db_role_setting WHERE setrole='cli_login_postgres'::regrole),
'cron_jobs_relation',to_regclass('cron.job')::text,
'pg_cron_installed',EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_cron'),
'cli_role_names',(SELECT jsonb_agg(rolname ORDER BY rolname) FROM pg_roles WHERE rolname LIKE 'cli_login_%')
) AS dependency_followup;
SELECT clock_timestamp() AS observed_at, count(*) AS cli_cron_jobs, count(*) FILTER (WHERE active) AS active_cli_cron_jobs FROM cron.job WHERE username='cli_login_postgres';


