import test from 'node:test';import assert from 'node:assert/strict';
import { assertProductionPreparationTarget,normalizeTargetSource,productionProject } from '../scripts/ws391-prepare-production-supplement';
import { requireSupplementUploadAuthorization } from '../scripts/ws391-upload-production-supplement';
test('production preparation is bound to exact HTTPS project origin without URL credentials or query',()=>{
 assert.equal(assertProductionPreparationTarget(`https://${productionProject}.supabase.co`,productionProject),`https://${productionProject}.supabase.co`);
 for(const url of ['http://'+productionProject+'.supabase.co','https://different.supabase.co',`https://${productionProject}.supabase.co/?key=unsafe`,
  `https://user:password@${productionProject}.supabase.co`,`https://${productionProject}.supabase.co/extra`])assert.throws(()=>assertProductionPreparationTarget(url,productionProject));
 assert.throws(()=>assertProductionPreparationTarget(`https://${productionProject}.supabase.co`,'different'));
});
test('future production uploader rejects absent, stale, simulated, unbound and wrong-scope approvals',()=>{
 const now=Date.parse('2026-12-01T00:10:00Z'),at='2026-12-01T00:00:00Z';
 const auth={authorized:true,phase:'supplemental_synthetic_financial_evidence_storage_only',runUuid:'7723eef7-2d79-45fc-9fa6-0fbae45c7b45',
  projectRef:productionProject,manifestSha256:'manifest',independentReceiptSha256:'verifier',executorSha256:'executor',authorizedAt:at};
 const proof={verifier:'WS-024',disposition:'PASS',simulated:false,production:true,projectRef:productionProject,runUuid:auth.runUuid,
  manifestSha256:'manifest',fixtureRows:544,typedSuppliedValues:7451,absentObjectPaths:3,privateBucket:true,executionIsolation:true,verifiedAt:at};
 assert.doesNotThrow(()=>requireSupplementUploadAuthorization(auth,proof,'manifest','verifier','executor',now));
 for(const mutation of [{authorized:false},{manifestSha256:'wrong'},{projectRef:'wrong'},{authorizedAt:'2026-11-30T23:00:00Z'}])assert.throws(()=>requireSupplementUploadAuthorization({...auth,...mutation},proof,'manifest','verifier','executor',now));
 for(const mutation of [{simulated:true},{production:false},{verifier:'Codex'},{typedSuppliedValues:7450},{absentObjectPaths:108},{verifiedAt:'2026-11-30T23:00:00Z'}])assert.throws(()=>requireSupplementUploadAuthorization(auth,{...proof,...mutation},'manifest','verifier','executor',now));
});
test('target source comparison permits only physical order IDs and equivalent typed decimal/time formatting',()=>{
 const local={id:1,canonical_order_id:'canonical',amount:'12.50',occurred_at:'2026-10-01T12:00:00+00:00'};
 const target={...local,id:90001,amount:'12.500000',occurred_at:'2026-10-01T12:00:00.000Z'};
 assert.deepEqual(normalizeTargetSource('platform_orders',[local]),normalizeTargetSource('platform_orders',[target]));
 assert.notDeepEqual(normalizeTargetSource('conversions',[local]),normalizeTargetSource('conversions',[target]));
 assert.notDeepEqual(normalizeTargetSource('platform_orders',[local]),normalizeTargetSource('platform_orders',[{...target,amount:'12.51'}]));
 assert.notDeepEqual(normalizeTargetSource('platform_orders',[local]),normalizeTargetSource('platform_orders',[{...target,canonical_order_id:'foreign'}]));
});
