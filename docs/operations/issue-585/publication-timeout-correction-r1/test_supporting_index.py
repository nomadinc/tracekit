"""Focused synthetic PG17 index/projection and accepted 475-record kernel tests."""
import sys,time,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[4];sys.path.insert(0,str(ROOT/'scripts/issue585'))
from test_private_operation import NativeOperationTests,uid
import private_operation as k
class SupportingIndexTest(NativeOperationTests):
 def test_supporting_index_publication_and_rollback(self):
  # Exercise a large unrelated population without changing accepted functions/guards.
  self.db.sql("INSERT INTO people(id,organization_id,workspace_id,status) SELECT md5('idx-person-'||n)::uuid,'"+k.ORG+"','"+k.ORG+"','active' FROM generate_series(1,50000) n")
  self.db.sql("INSERT INTO person_source_identities(id,person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) SELECT md5('idx-row-'||n)::uuid,md5('idx-person-'||n)::uuid,'"+k.ORG+"','"+k.CONN+"','"+k.STORE+"','observed','email','idx-'||n FROM generate_series(1,50000) n")
  self.db.sql("CREATE INDEX person_source_identities_commerce_email_candidate_idx ON person_source_identities(organization_id,connection_id,source_type,source_id,person_id)")
  self.db.sql('ANALYZE person_source_identities')
  person=self.guards[0]['customer_associations'][0]['person_id'];query='SELECT id FROM person_source_identities WHERE person_id='+k.literal(person)+'::uuid'
  before=json.loads('\n'.join(self.db.sql('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query)))
  # Exact proposed concurrent DDL, local synthetic relation only.
  self.db.sql((Path(__file__).parent/'supporting-index.sql').read_text())
  after=json.loads('\n'.join(self.db.sql('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query)))
  self.assertIn('person_source_identities_person_id_idx',json.dumps(after))
  self.assertEqual(self.db.value("SELECT jsonb_build_object('valid',indisvalid,'ready',indisready,'predicate',indpred IS NULL,'expression',indexprs IS NULL) FROM pg_index WHERE indexrelid='person_source_identities_person_id_idx'::regclass"),{'valid':True,'ready':True,'predicate':True,'expression':True})
  # Same cross-connection person remains visible; index is never tenant-filtered.
  self.db.sql("INSERT INTO person_source_identities(id,person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) VALUES('"+uid(999999)+"',"+k.literal(person)+",'"+k.ORG+"','"+uid(999998)+"','"+k.STORE+"','verified','email','cross-connection-test')")
  self.assertGreater(self.db.value('SELECT to_jsonb(count(*)) FROM person_source_identities WHERE person_id='+k.literal(person)),1)
  self.db.sql("DELETE FROM person_source_identities WHERE id='"+uid(999999)+"'")
  # Keep the production 10-second statement limit; do not edit accepted kernel.
  original=self.db.sql
  def sql(statement):return original(statement.replace("statement_timeout='15s'","statement_timeout='10s'"))
  self.db.sql=sql
  c=self.custody();started=time.monotonic();r=k.publish(self.db,self.guards,c,mode='candidate-row',commit=True);seconds=time.monotonic()-started
  self.assertEqual(r['records'],475);self.assertEqual(self.state()['publications'],158)
  out=self.custody();rr=k.rollback(self.db,c.path,out,r['receipt_sha256'],mode='candidate-row',commit=True)
  self.assertEqual(self.state(),{'routes':1,'approvals':0,'publications':0,'contexts':0})
  print(json.dumps({'synthetic_only':True,'unrelated_identity_rows':50000,'index_used':True,'before_execution_ms':before[0]['Execution Time'],'after_execution_ms':after[0]['Execution Time'],'publication_seconds':round(seconds,3),'captured_records':475,'rollback_exact':True,'publication_statement_timeout_seconds':10}))
# Do not inherit/run unrelated accepted tests.
if __name__=='__main__':unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite([SupportingIndexTest('test_supporting_index_publication_and_rollback')])).wasSuccessful() or sys.exit(1)
