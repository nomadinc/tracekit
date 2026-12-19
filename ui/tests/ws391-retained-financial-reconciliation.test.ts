import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { financialInventoryDigest, reconciliationInventory, readRetainedFinancialReconciliation, linkedPrincipalHistory } from '../lib/mission-control/retained-financial-reconciliation';

export function fixture() {
  const scope={organizationId:'org',accountId:'account',connectionId:'connection',providerAccountId:'merchant'};
  const base={organization_id:'org',connection_id:'connection',provider_account_id:'merchant'};
  const facts={canonical_order_id:'order',connection_id:'connection',provider_account_id:'merchant',currency:'USD'};
  const capture={...facts,kind:'capture',operation:'authored-capture',amount:'100',occurred_at:'2026-10-01T00:00:00Z'};
  const refund={...facts,kind:'refund',operation:'refund',nativeEventId:'refund-row',parent:'authored-capture',amount:'20',occurred_at:'2026-10-02T00:00:00Z'};
  const data:Record<string,any[]>=Object.fromEntries(Object.keys(reconciliationInventory).map(table=>[table,[]]));
  data.platform_orders=[{id:'sale',...base,...facts,gross_amount:'100',order_ts:capture.occurred_at,status:'paid',raw_json:{}}];
  data.commerce_refund_events=[{id:'refund-row',...base,...facts,provider_refund_id:'refund',provider_payment_id:null,amount:'20',occurred_at:refund.occurred_at}];
  const body:any={schema:'financial_reconciliation_v1',scope,authoredAt:'2026-11-30T00:00:00Z',
    provenance:{kind:'newly_authored_synthetic',historicalProviderRun:false,sealedNativeRowsSha256:'a'.repeat(64),sealedStorageManifestSha256:'b'.repeat(64)},
    inventoryVersion:1,terminalInventory:true,unresolvedWork:0,operations:[capture,refund],
    inventory:Object.fromEntries(Object.entries(data).map(([table,rows])=>[table,{count:rows.length,sha256:financialInventoryDigest(rows)}])),
    windows:Object.entries({sales:'gross_before_adjustments',refunds:'recognized_refund_principal',disputes:'signed_dispute_principal',processing_fees:'reconciled_actual'})
      .map(([stream,basis])=>({stream,basis,currency:'USD',complete:true,from:'2026-09-30T00:00:00Z',to:'2026-11-29T00:00:00Z',freshUntil:'2026-12-02T00:00:00Z',principalHistoryFrom:'2026-09-30T00:00:00Z'}))};
  let badBytes=false,duplicate=false;
  const evidence=()=>{const bytes=Buffer.from(JSON.stringify(body)),digest=createHash('sha256').update(bytes).digest('hex');return {bytes,row:{id:'supplement',...base,source_object_type:'financial_reconciliation_v1',payload_hash:digest,byte_size:String(bytes.length),storage_reference:`commerce-evidence/org/connection/merchant/financial_reconciliation_v1/${digest}`,observed_at:body.authoredAt,deleted_at:null}};};
  const input={organizationId:'org',accountId:'account',connections:[{id:'connection',provider:'shopify',environment:'sandbox'}],accounts:[{id:'merchant',connection_id:'connection'}],now:Date.parse('2026-12-01T00:00:00Z'),
    all:async(path:string)=>path.startsWith('commerce_provider_connections?')?input.connections:path.startsWith('commerce_provider_accounts?')?input.accounts:path.includes('source_object_type=eq.financial_reconciliation_v1') ? duplicate?[evidence().row,evidence().row]:[evidence().row] : data[path.split('?')[0]],
    store:{getAuthorized:async()=>badBytes?Buffer.from('tampered'):evidence().bytes}};
  return {body,data,input,capture,refund,run:()=>readRetainedFinancialReconciliation(input),tamper:()=>{badBytes=true;},duplicate:()=>{duplicate=true;}};
}
test('private retained authored inventory qualifies source windows and immutable missing-parent links',async()=>{
  const f=fixture(),result=await f.run();assert.equal(result.windows.length,4);await result.revalidate();
  const native={...f.refund,parent:null};
  assert.equal(linkedPrincipalHistory([native],result.histories.get('order')!)?.find(row=>row.kind==='refund')?.parent,'authored-capture');
  assert.equal(linkedPrincipalHistory([{...native,parent:'different'}],result.histories.get('order')!),null);
});
for(const failure of ['real_context','wrong_scope','historical_claim','unresolved','partial_inventory','wrong_capture','wrong_parent','double_capture','unallocated','duplicate','tampered'] as const)
test(`retained reconciliation rejects ${failure}`,async()=>{
 const f=fixture();
 if(failure==='real_context')f.input.connections[0].environment='production';
 if(failure==='wrong_scope')f.body.scope.accountId='foreign';
 if(failure==='historical_claim')f.body.provenance.historicalProviderRun=true;
 if(failure==='unresolved')f.body.unresolvedWork=1;
 if(failure==='partial_inventory')f.body.terminalInventory=false;
 if(failure==='wrong_capture')f.body.operations[0].amount='200';
 if(failure==='wrong_parent')f.body.operations[1].parent='missing';
 if(failure==='double_capture')f.body.operations.push({...f.body.operations[0],operation:'extra-capture'});
 if(failure==='unallocated')f.body.operations.pop();
 if(failure==='duplicate')f.duplicate();
 if(failure==='tampered')f.tamper();
 await assert.rejects(f.run);
});
test('late events, changed native values, deleted evidence and same-count drift invalidate completeness',async()=>{
 for(const mutation of ['late','amount','evidence']) {
  const f=fixture(),proof=await f.run();
  if(mutation==='late')f.data.conversions.push({id:'late',organization_id:'org',connection_id:'connection',provider_account_id:'merchant',amount:'-1'});
  if(mutation==='amount')f.data.commerce_refund_events[0].amount='21';
  if(mutation==='evidence')f.data.commerce_evidence_records.push({id:'deleted-proof',deleted_at:'2026-12-01Z'});
  await assert.rejects(proof.revalidate);
 }
});
test('a newly configured emitter invalidates an already read completeness proof even with no events',async()=>{
 const f=fixture(),proof=await f.run();
 f.input.connections.push({id:'new',provider:'processor',environment:'sandbox'});
 await assert.rejects(proof.revalidate);
});
