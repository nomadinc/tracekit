"""Offline installer/provenance amendment; executable security bodies unchanged."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
BASE=ROOT/'docs/operations/issue-585/installation'
# Accept only provider-created ADMIN-only postgres edges, and the exact existing
# permit_operator -> permit_writer SET-only edge. All other paths fail closed.
BOUNDARY="""NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE
 (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
  OR m.member IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')))
 AND NOT(
  (m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))
   AND m.member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND m.grantor=10 AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  OR(m.roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND m.member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator')
   AND m.grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option)))
 AND (SELECT count(*)=4 FROM pg_auth_members WHERE roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator')) AND member=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND grantor=10 AND admin_option AND NOT inherit_option AND NOT set_option)
 AND (SELECT count(*)=1 FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_writer') AND member=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_permit_operator') AND grantor=(SELECT oid FROM pg_roles WHERE rolname='postgres') AND NOT admin_option AND NOT inherit_option AND set_option)
 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 AND NOT pg_has_role('tracekit_issue585_release','postgres','MEMBER')
 AND NOT pg_has_role('tracekit_issue585_permit_operator','postgres','MEMBER')
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('tracekit_issue585_lock_owner','tracekit_issue585_permit_writer') AND rolcanlogin)"""
def ordinary_check():
 return "DO $$ BEGIN IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls) OR current_setting('server_version_num')::int/10000<>17 THEN RAISE EXCEPTION 'Exact trusted ordinary postgres installer required'; END IF; IF NOT ("+BOUNDARY+") THEN RAISE EXCEPTION 'Unexpected role boundary'; END IF; END $$;"
def main():
 # Add only metadata/provenance predicate changes to runtime catalogs.
 import subprocess
 def old(path):return subprocess.check_output(['git','show','08e688fa28f795b6fbdd8d5c459e50ba8e1cecab:'+path]).decode()
 lock=old('scripts/issue585/production/lock-broker-catalog.sql').replace('NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=f.proowner OR roleid=f.proowner)','('+BOUNDARY+')')
 # Bind role-boundary rows to the signed fingerprint as well as structural gate.
 lock=lock.replace("jsonb_build_object('function'", "jsonb_build_object('installation_memberships',(SELECT jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor) FROM pg_auth_members m WHERE m.roleid IN(SELECT oid FROM pg_roles WHERE rolname IN('postgres','tracekit_issue585_lock_owner','tracekit_issue585_release','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator'))),'function'")
 (ROOT/'scripts/issue585/production/lock-broker-catalog.sql').write_text(lock)
 cat=old('scripts/issue585/controller/catalog.sql').replace("proowner=10", "proowner=(SELECT oid FROM pg_roles WHERE rolname='postgres')")
 cat=cat.replace("AND (SELECT count(*)=4", "AND ("+BOUNDARY+")\n AND (SELECT count(*)=4",1)
 for p in ['scripts/issue585/controller/catalog.sql','docs/operations/issue-585/controller/catalog.sql']:(ROOT/p).write_text(cat)
 broker=old('scripts/issue585/production/lock-broker.sql')
 execute='GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() TO tracekit_issue585_release;'
 broker=broker.replace(execute,'').replace('ALTER FUNCTION tracekit_issue585_lock.acquire() OWNER TO tracekit_issue585_lock_owner;',execute+'\nALTER FUNCTION tracekit_issue585_lock.acquire() OWNER TO tracekit_issue585_lock_owner;')
 guard=old('docs/operations/issue-585/controller/install.sql')
 start=guard.index('CREATE TABLE tracekit_issue585_lock.mutation_plans');guard=guard[start:guard.rindex('COMMIT;')]
 obs=old('docs/operations/issue-585/grant1/grant2-permit-observer-proposal.sql');start=obs.index('CREATE FUNCTION');obs=obs[start:obs.rindex('COMMIT;')]
 sql="-- OFFLINE ONLY. Fresh unseeded install as existing trusted postgres.\n-- No credentials/role creation/publication. Managed bootstrap edge is retained.\n\\set ON_ERROR_STOP on\nBEGIN;\nSET LOCAL lock_timeout='2s';\n"+ordinary_check()+"\nDO $$ BEGIN IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes) OR EXISTS(SELECT 1 FROM public.tracekit_published_orders) OR EXISTS(SELECT 1 FROM public.tracekit_historical_publication_approvals) THEN RAISE EXCEPTION 'Unseeded migration required'; END IF; END $$;\nGRANT tracekit_issue585_lock_owner TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;\n"+broker+"\nREVOKE tracekit_issue585_lock_owner FROM postgres GRANTED BY postgres;\n"+ordinary_check()+'\n'+guard+'\n'+obs+'\n'+ordinary_check()+"\nDO $$ BEGIN IF pg_has_role('postgres','tracekit_issue585_lock_owner','SET') OR pg_has_role('postgres','tracekit_issue585_lock_owner','USAGE') THEN RAISE EXCEPTION 'Temporary assumption authority remains'; END IF; END $$;\nCOMMIT;\n"
 (BASE/'install-postgres.sql').write_text(sql)
if __name__=='__main__':main()
