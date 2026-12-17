"""Real PostgreSQL, synthetic-only tests. Raw SQL/error/rollback files stay private."""
import concurrent.futures
import json
import os
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from private_operation import *

ROOT=HERE.parents[1]
BASE=Path('/private/tmp/tracekit-585/op01-native')
SOCKET=BASE/'socket'

def uid(n):return str(uuid.UUID(int=n))

class NativeOperationTests(unittest.TestCase):
    measurements={}
    @classmethod
    def setUpClass(cls):
        cls.work=Path(tempfile.mkdtemp(prefix='private-',dir=BASE));os.chmod(cls.work,0o700)
    def session(self):
        s=LocalSession(SOCKET,'issue585_ops',self.work/(uuid.uuid4().hex+'.private-stderr'));self.sessions.append(s);return s
    def setUp(self):
        self.sessions=[];self.db=self.session()
        self.db.sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
        helper=(ROOT/'ui/tests/helpers/stem-beta-native.ts').read_text()
        schema=helper.split('await db.exec(`',1)[1].split('    insert into tracekit_business_contexts',1)[0]
        schema=schema[schema.index('    create table'):]
        self.db.sql(schema)
        self.db.sql("""ALTER TABLE people ADD CONSTRAINT people_org_id UNIQUE(organization_id,id),ADD COLUMN display_name text;
          ALTER TABLE platform_orders ADD CONSTRAINT platform_orders_canonical_order_id_key UNIQUE(canonical_order_id);
          CREATE UNIQUE INDEX platform_orders_provider_source_conflict_uidx ON platform_orders(connection_id,provider_account_id,provider_order_id);
          ALTER TABLE person_source_identities ADD COLUMN id uuid DEFAULT gen_random_uuid() PRIMARY KEY;
          ALTER TABLE person_source_identities ADD CONSTRAINT person_source_identities_person_fk FOREIGN KEY(organization_id,person_id) REFERENCES people(organization_id,id);
          CREATE UNIQUE INDEX person_source_identities_provider_customer_uidx ON person_source_identities(connection_id,provider_account_id,source_type,source_id) WHERE source_type='provider_customer_id';
          ALTER TABLE commerce_evidence_records ADD COLUMN sync_run_id uuid,ADD COLUMN storage_reference text,ADD COLUMN byte_size integer;
          CREATE TABLE commerce_sync_runs(id uuid PRIMARY KEY,organization_id uuid,connection_id uuid,provider_account_id uuid,status text);
          CREATE TABLE commerce_sync_schedules(id uuid PRIMARY KEY,connection_id uuid,enabled boolean,lease_owner text,lease_expires_at timestamptz);
        """)
        self.db.sql((ROOT/'supabase/migrations/20261211200000_business_context_publication.sql').read_text())
        self.db.sql("INSERT INTO tracekit_business_contexts VALUES('stem-labs-8f6bb14b',"+literal(ORG)+",'4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d','active'); INSERT INTO commerce_provider_connections VALUES("+literal(CONN)+','+literal(ORG)+",'4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d','next29','connected'); INSERT INTO commerce_provider_accounts VALUES("+literal(STORE)+','+literal(ORG)+','+literal(CONN)+",'active'); INSERT INTO commerce_sync_runs VALUES('"+uid(60000)+"',"+literal(ORG)+','+literal(CONN)+','+literal(STORE)+",'completed')")
        ids=json.loads((ROOT/'docs/operations/issue-585/evidence/historical-current/current-cohort.json').read_text())['verified']
        self.ids=sorted(v['order_id'] for v in ids)
        stmts=[]
        for k in range(155):
            stmts.append("INSERT INTO people VALUES("+literal(uid(10000+k))+','+literal(ORG)+','+literal(ORG)+",'active','SYNTHETIC_PRIVATE_CUSTOMER_"+str(k)+"')")
        for i,id in enumerate(self.ids):
            k=i%155;source=str(900000+i);raw=literal(json.dumps({'user':{'id':'synthetic-user-'+str(k)}}))
            stmts.append("INSERT INTO commerce_source_mappings VALUES("+','.join(literal(v) for v in [uid(30000+i),ORG,CONN,STORE,'order',uid(40000+i),'next29_order',source,'active','a'*64])+")")
            stmts.append("INSERT INTO commerce_evidence_records VALUES("+','.join(literal(v) for v in [uid(50000+i),ORG,CONN,STORE,'next29_order',source,'a'*64])+",NULL,"+literal(uid(60000))+','+literal('commerce-evidence/'+ORG+'/'+CONN+'/'+STORE+'/next29_order/'+'a'*64)+",12)")
            stmts.append("INSERT INTO platform_orders(id,organization_id,account_id,workspace_id,connection_id,provider_account_id,canonical_order_id,source_mapping_id,evidence_id,platform,provider_order_id,platform_order_id,raw_json,created_at,order_ts,status,status_norm) VALUES("+str(id)+','+','.join(literal(v) for v in [ORG,'4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d',ORG,CONN,STORE,uid(40000+i),uid(30000+i),uid(50000+i),'next29',source,source])+','+raw+"::jsonb,'2026-12-10','2026-12-10','open','completed')")
            if i<155:stmts.append("INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id,evidence_id,id) VALUES("+','.join(literal(v) for v in [uid(10000+k),ORG,CONN,STORE,'observed','provider_customer_id','synthetic-user-'+str(k),uid(50000+i),uid(20000+k)])+")")
        for id in ['25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff']:stmts.append('INSERT INTO commerce_sync_schedules VALUES('+literal(id)+','+literal(CONN)+',false,NULL,NULL)')
        self.db.sql(';'.join(stmts))
        self.db.sql("UPDATE platform_orders SET gross_amount=123456789.123456789123456789,raw_json=jsonb_set(raw_json,'{precise}','123456789.123456789123456789'::jsonb) WHERE id="+str(self.ids[0]))
        self.guards=self.db.value((ROOT/'docs/operations/issue-585/historical-batch-metadata.sql').read_text().rstrip(';'))['rows']
        self.assertEqual(len(self.guards),158)
    def tearDown(self):
        for s in self.sessions:s.close()
    def custody(self):return PrivateCustody(self.work/uuid.uuid4().hex)
    def state(self):return self.db.value("SELECT jsonb_build_object('routes',(SELECT count(*) FROM tracekit_context_publication_routes),'approvals',(SELECT count(*) FROM tracekit_historical_publication_approvals),'publications',(SELECT count(*) FROM tracekit_published_orders),'contexts',(SELECT count(*) FROM platform_orders WHERE business_context_id IS NOT NULL))")
    def empty(self):self.assertEqual(self.state(),{'routes':0,'approvals':0,'publications':0,'contexts':0})
    def test_01_dry_run_captures_475_without_committing(self):
        c=self.custody();r=publish(self.db,self.guards,c);self.assertEqual(r['records'],475);self.empty()
        data=json.loads((c.path/'private-records.json').read_bytes());self.assertEqual(len(data['records']),475);self.assertEqual(stat.S_IMODE((c.path/'private-records.json').stat().st_mode),0o600)
    def test_02_commit_then_exact_rollback(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True);self.assertEqual(self.state()['publications'],158)
        restored=self.custody();rollback(self.db,c.path,restored,r['receipt_sha256'],commit=True)
        self.assertEqual(self.state(),{'routes':1,'approvals':0,'publications':0,'contexts':0})
        self.assertEqual(self.db.value('SELECT to_jsonb(enabled) FROM tracekit_context_publication_routes'),False)
        self.assertEqual(self.db.value('SELECT to_jsonb(gross_amount::text) FROM platform_orders WHERE id='+str(self.ids[0])),'123456789.123456789123456789')
    def test_03_disk_failure_before_commit_aborts(self):
        c=self.custody()
        with patch.object(c,'write',side_effect=OSError('synthetic_disk_failure')):
            with self.assertRaises(OSError):publish(self.db,self.guards,c,commit=True)
        self.empty()
    def test_04_missing_capture_record_aborts(self):
        real=capture
        with patch('private_operation.capture',side_effect=lambda db:real(db)[:-1]):
            with self.assertRaises(OperationError):publish(self.db,self.guards,self.custody(),commit=True)
        self.empty()
    def test_05_changed_source_aborts(self):
        self.db.sql('UPDATE platform_orders SET status=\'cancelled\' WHERE id='+str(self.ids[0]))
        with self.assertRaises(OperationError):publish(self.db,self.guards,self.custody(),commit=True)
        self.db.close();self.db=self.session();self.empty()
    def test_06_postimage_cas_rejects_intervening_change_atomically(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True)
        self.db.sql('UPDATE platform_orders SET status=\'changed\' WHERE id='+str(self.ids[0]))
        with self.assertRaises(OperationError):rollback(self.db,c.path,self.custody(),r['receipt_sha256'],commit=True)
        self.db.close();self.db=self.session();self.assertEqual(self.state()['publications'],158);self.assertEqual(self.state()['contexts'],158)
    def test_07_corrupt_receipt_aborts_before_transaction(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True);p=c.path/'private-records.json';p.write_bytes(p.read_bytes()+b' ')
        with self.assertRaises(OperationError):rollback(self.db,c.path,self.custody(),r['receipt_sha256'],commit=True)
        self.assertEqual(self.state()['publications'],158)
    def test_08_narrow_candidate_round_trip(self):
        c=self.custody();r=publish(self.db,self.guards,c,mode='candidate-row',commit=True)
        rollback(self.db,c.path,self.custody(),r['receipt_sha256'],mode='candidate-row',commit=True);self.assertEqual(self.state()['contexts'],0)
    def test_09_narrow_allows_unrelated_tenant_writes(self):
        other=self.session()
        def concurrent():
            start=time.monotonic()
            other.sql("SET lock_timeout='250ms'; INSERT INTO platform_orders(id,organization_id,canonical_order_id,status) VALUES(9999999,'"+uid(999999)+"','"+uid(999998)+"','unrelated'),(9999998,'"+uid(999999)+"','"+uid(999997)+"','unrelated'); UPDATE platform_orders SET status='unrelated-updated' WHERE id=9999999; DELETE FROM platform_orders WHERE id=9999998")
            self.measurements['unrelated_insert_ms']=round((time.monotonic()-start)*1000,3)
        publish(self.db,self.guards,self.custody(),mode='candidate-row',after_lock=concurrent)
        self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM platform_orders WHERE id=9999999'),1)
    def test_10_narrow_blocks_membership_phantom(self):
        other=self.session();person=self.guards[0]['customer_associations'][0]['person_id']
        statement="INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) VALUES("+','.join(literal(v) for v in [person,ORG,CONN,STORE,'observed','email','synthetic-new-membership'])+")"
        def concurrent():
            with self.assertRaises(OperationError):other.sql("SET lock_timeout='200ms'; "+statement)
            self.assertIn('55P03',other.error_path.read_text())
        publish(self.db,self.guards,self.custody(),mode='candidate-row',after_lock=concurrent);self.empty()
    def test_11_narrow_blocks_person_and_order_changes(self):
        a=self.session();b=self.session();person=self.guards[0]['customer_associations'][0]['person_id']
        def concurrent():
            for db,sql in [(a,'UPDATE people SET display_name=\'blocked\' WHERE id='+literal(person)),(b,'UPDATE platform_orders SET status=\'cancelled\' WHERE id='+str(self.ids[0]))]:
                with self.assertRaises(OperationError):db.sql("SET lock_timeout='200ms'; "+sql)
                self.assertIn('55P03',db.error_path.read_text())
        publish(self.db,self.guards,self.custody(),mode='candidate-row',after_lock=concurrent);self.empty()
    def test_12_narrow_rejects_absent_catalog_protection(self):
        self.db.sql('DROP INDEX platform_orders_provider_source_conflict_uidx')
        with self.assertRaisesRegex(OperationError,'catalog_precondition'):publish(self.db,self.guards,self.custody(),mode='candidate-row',commit=True)
        self.empty()
    def test_13_share_person_lock_alone_does_not_stop_phantom(self):
        other=self.session();person=self.guards[0]['customer_associations'][0]['person_id']
        self.db.sql('BEGIN; SELECT id FROM people WHERE id='+literal(person)+' FOR SHARE')
        other.sql("SET lock_timeout='200ms'; INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) VALUES("+','.join(literal(v) for v in [person,ORG,CONN,STORE,'observed','email','synthetic-phantom'])+")")
        self.db.sql('ROLLBACK')
        self.assertEqual(self.db.value("SELECT to_jsonb(count(*)) FROM person_source_identities WHERE source_id='synthetic-phantom'"),1)
    def test_14_global_fallback_blocks_unrelated_writer(self):
        other=self.session()
        def concurrent():
            start=time.monotonic()
            with self.assertRaises(OperationError):other.sql("SET lock_timeout='200ms'; INSERT INTO platform_orders(id,status) VALUES(9999999,'unrelated')")
            self.assertIn('55P03',other.error_path.read_text())
            self.measurements['global_unrelated_timeout_ms']=round((time.monotonic()-start)*1000,3)
        publish(self.db,self.guards,self.custody(),mode='global',after_lock=concurrent);self.empty()
    def test_15_receipt_missing_after_seal_aborts(self):
        c=self.custody();seal=c.seal
        def remove_after_seal(*args):
            result=seal(*args);(c.path/'private-records.json').unlink();return result
        with patch.object(c,'seal',side_effect=remove_after_seal):
            with self.assertRaises(FileNotFoundError):publish(self.db,self.guards,c,commit=True)
        self.empty()
    def test_16_late_order_change_cannot_be_sealed(self):
        with self.assertRaises(OperationError):publish(self.db,self.guards,self.custody(),commit=True,after_apply=lambda:self.db.sql('UPDATE platform_orders SET status=\'late-change\' WHERE id='+str(self.ids[0])))
        self.empty()
    def test_17_unconfirmed_commit_is_not_silently_retried(self):
        c=self.custody();write=c.write
        def fail_outcome(name,data):
            if name=='outcome.json':raise OSError('synthetic_outcome_failure')
            return write(name,data)
        with patch.object(c,'write',side_effect=fail_outcome):
            with self.assertRaisesRegex(OperationError,'unknown_reconcile_no_retry'):publish(self.db,self.guards,c,commit=True)
        self.assertEqual(self.state()['publications'],158)
        with self.assertRaises(FileNotFoundError):load_custody(c.path,digest((c.path/'private-records.json').read_bytes()))
        checksum=digest((c.path/'private-records.json').read_bytes())
        self.assertEqual(reconcile_commit(self.db,c.path,checksum)['records'],475)
        rollback(self.db,c.path,self.custody(),checksum,commit=True);self.assertEqual(self.state()['contexts'],0)
    def test_18_rollback_evidence_failure_aborts_restoration(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True);target=self.custody()
        with patch.object(target,'write',side_effect=OSError('synthetic_rollback_disk_failure')):
            with self.assertRaises(OSError):rollback(self.db,c.path,target,r['receipt_sha256'],commit=True)
        self.assertEqual(self.state()['contexts'],158);self.assertEqual(self.state()['publications'],158)
    def test_19_every_publication_relation_has_postimage_cas(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True)
        for table in ['tracekit_historical_publication_approvals','tracekit_published_orders','tracekit_context_publication_routes']:
            with self.subTest(table=table):
                self.db.sql('UPDATE '+table+' SET authority_sha256='+literal('b'*64))
                with self.assertRaises(OperationError):rollback(self.db,c.path,self.custody(),r['receipt_sha256'],commit=True)
                self.db.close();self.db=self.session();self.assertEqual(self.state()['publications'],158);self.assertEqual(self.state()['contexts'],158)
                self.db.sql('UPDATE '+table+' SET authority_sha256='+literal('a'*64))
    def test_20_narrow_blocks_index_ddl(self):
        other=self.session()
        def concurrent():
            with self.assertRaises(OperationError):other.sql("SET lock_timeout='200ms'; DROP INDEX CONCURRENTLY platform_orders_provider_source_conflict_uidx")
            self.assertIn('55P03',other.error_path.read_text())
        publish(self.db,self.guards,self.custody(),mode='candidate-row',after_lock=concurrent);self.empty()
    def test_21_provider_and_canonical_duplicates_are_rejected(self):
        a=self.session();b=self.session();g=self.guards[0]
        def concurrent():
            with self.assertRaises(OperationError):a.sql('INSERT INTO platform_orders(id,canonical_order_id) VALUES(9999999,'+literal(g['canonical_order_id'])+')')
            self.assertIn('23505',a.error_path.read_text())
            with self.assertRaises(OperationError):b.sql('INSERT INTO platform_orders(id,connection_id,provider_account_id,provider_order_id) VALUES(9999998,'+','.join(literal(v) for v in [CONN,STORE,g['provider_order_id']])+')')
            self.assertIn('23505',b.error_path.read_text())
        publish(self.db,self.guards,self.custody(),mode='candidate-row',after_lock=concurrent);self.empty()
    def test_22_uncaptured_new_route_publication_stops_rollback(self):
        c=self.custody();r=publish(self.db,self.guards,c,commit=True)
        self.db.sql("INSERT INTO platform_orders(id) VALUES(9999999); INSERT INTO tracekit_published_orders SELECT (jsonb_populate_record(NULL::tracekit_published_orders,to_jsonb(p)||'{\"order_id\":9999999}'::jsonb)).* FROM tracekit_published_orders p LIMIT 1")
        with self.assertRaises(OperationError):rollback(self.db,c.path,self.custody(),r['receipt_sha256'],commit=True)
        self.db.close();self.db=self.session();self.assertEqual(self.state()['publications'],159);self.assertEqual(self.state()['contexts'],158)
    def test_23_production_adapter_is_not_supplied(self):
        with self.assertRaisesRegex(OperationError,'private_local_cluster_required'):LocalSession(SOCKET,'production',self.work/'forbidden.log')
        with self.assertRaisesRegex(OperationError,'nonproduction_adapter_required'):publish(object(),self.guards,self.custody(),commit=True)
    def test_24_disabled_fk_triggers_reject_narrow_candidate(self):
        self.db.sql('ALTER TABLE person_source_identities DISABLE TRIGGER ALL')
        with self.assertRaisesRegex(OperationError,'catalog_precondition'):publish(self.db,self.guards,self.custody(),mode='candidate-row',commit=True)
        self.empty()
    def test_25_replication_bypass_is_rejected(self):
        self.db.sql("SET session_replication_role='replica'")
        with self.assertRaisesRegex(OperationError,'replication_bypass_forbidden'):publish(self.db,self.guards,self.custody(),mode='candidate-row',commit=True)
        self.db.sql("SET session_replication_role='origin'");self.empty()

if __name__=='__main__':
    program=unittest.main(verbosity=2,exit=False)
    summary={'tests':program.result.testsRun,'errors':len(program.result.errors),'failures':len(program.result.failures),'postgres':subprocess.check_output(['postgres','--version'],text=True).strip(),'database':'disposable local Unix socket; synthetic only','private_capture_records_per_operation':475,'measurements':NativeOperationTests.measurements,'raw_capture_published':False,'production_operations':0}
    (BASE/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    raise SystemExit(0 if program.result.wasSuccessful() else 1)
