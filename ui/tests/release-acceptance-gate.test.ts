import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAcceptance } from '../../scripts/release/validate-acceptance.mjs';
const source='a'.repeat(40),hash='b'.repeat(64),now=Date.parse('2026-12-22T16:00:00Z');
const selection={from:'2026-11-22T00:00:00Z',to:'2026-12-22T00:00:00Z',currency:'USD',provider:'next29',mode:'business_context'};
function receipt(){return {version:1,phase:'pre',source,disposition:'PASS',externalServices:'AVAILABLE',observedAt:'2026-12-22T15:59:00Z',independentReviewReceiptSha256:hash,targets:{ui:'immutable-ui',core:'immutable-core'},selection,accounts:['existing','new'].map(organizationId=>({organizationId,businessContextId:organizationId+'-context',sessionKind:'actual_client',qualifiedMetricCount:1,selection,checks:Object.fromEntries(['missionControlQualifiedData','customersList','customerDetails','ordersList','orderDetails','navigation','financialScopeReconciled','explicitDenialsPreserved','tenantIsolation','ingestionCompatible'].map(k=>[k,true])),clientSessionReceiptSha256:hash,reportResponseReceiptSha256:hash,inventoryReceiptSha256:hash,permissionReceiptSha256:hash}))};}
test('release acceptance accepts two scoped client controls and exact targets',()=>assert.equal(validateAcceptance(receipt(),{phase:'pre',source,now}).disposition,'PASS'));
for(const kind of ['outage','shell','admin','stale','tenant','denial','filter','source','evidence'])test(`release acceptance rejects ${kind}`,()=>{
 const r=receipt();
 if(kind==='outage')r.externalServices='UNAVAILABLE';if(kind==='shell')r.accounts[0].qualifiedMetricCount=0;if(kind==='admin')r.accounts[0].sessionKind='admin_support';
 if(kind==='stale')r.observedAt='2026-12-21T00:00:00Z';if(kind==='tenant')r.accounts[1].organizationId=r.accounts[0].organizationId;
 if(kind==='denial')r.accounts[0].checks.explicitDenialsPreserved=false;if(kind==='filter')r.accounts[0].selection={...selection,currency:'GBP'};if(kind==='source')r.source='c'.repeat(40);if(kind==='evidence')r.accounts[0].reportResponseReceiptSha256='';
 assert.throws(()=>validateAcceptance(r,{phase:'pre',source,now}));
});
test('post-promotion requires exact candidate, matching account selection, reconciliation and natural ingestion',()=>{
 const pre=receipt(),post={...structuredClone(pre),phase:'post',observedAt:'2026-12-22T16:00:00Z',promotedAt:'2026-12-22T15:59:30Z',normalIngestion:'PASS',naturalIngestionReceiptSha256:hash};
 for(const a of post.accounts)a.comparison={disposition:'EXPLAINED_DATA_ADVANCE',evidenceSha256:hash};
 assert.equal(validateAcceptance(post,{phase:'post',source,now,pre}).disposition,'PASS');
 for(const bad of [{...post,targets:{ui:'different'}},{...post,normalIngestion:'FAILED'},{...post,promotedAt:'2026-12-22T16:01:00Z'}])assert.throws(()=>validateAcceptance(bad,{phase:'post',source,now,pre}));
});

test('release receipt CLI exits nonzero on missing evidence and zero on a valid synthetic receipt',()=>{
 const script=fileURLToPath(new URL('../../scripts/release/validate-acceptance.mjs',import.meta.url));
 for(const valid of [false,true]){const r=receipt();r.observedAt=new Date().toISOString();const child=spawnSync(process.execPath,[script,'--phase','pre','--source',source],{encoding:'utf8',env:{TRACEKIT_RELEASE_ACCEPTANCE:valid?JSON.stringify(r):'null'}});assert.equal(child.status,valid?0:1);assert.match(valid?child.stdout:child.stderr,valid?/PASS/:/BLOCKED/);}
});
