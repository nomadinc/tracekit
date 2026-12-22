import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAcceptance } from '../../scripts/release/validate-acceptance.mjs';
const source='a'.repeat(40),hash='b'.repeat(64),now=Date.parse('2026-12-22T16:00:00Z');
const selection={from:'2026-11-22T00:00:00Z',to:'2026-12-22T00:00:00Z',currency:'USD',provider:'next29',mode:'business_context'};
function receipt(){return {version:1,phase:'pre',source,disposition:'PASS',externalServices:'AVAILABLE',observedAt:'2026-12-22T15:59:00Z',independentReviewReceiptSha256:hash,targets:{ui:'dpl_SyntheticImmutableBuild123456',core:'11111111-1111-4111-8111-111111111111',schema:'sha256:'+hash},selection,accounts:['existing','new'].map(organizationId=>({organizationId,businessContextId:organizationId+'-context',sessionKind:'actual_client',qualifiedMetricCount:1,selection,checks:Object.fromEntries(['missionControlQualifiedData','customersList','customerDetails','ordersList','orderDetails','navigation','financialScopeReconciled','explicitDenialsPreserved','tenantIsolation','ingestionCompatible'].map(k=>[k,true])),clientSessionReceiptSha256:hash,reportResponseReceiptSha256:hash,inventoryReceiptSha256:hash,permissionReceiptSha256:hash}))};}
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

for(const [name,target] of Object.entries({
 'UI only':{ui:'dpl_SyntheticImmutableBuild123456'},
 'missing schema':{ui:'dpl_SyntheticImmutableBuild123456',core:'11111111-1111-4111-8111-111111111111'},
 'UI mutable alias':{...receipt().targets,ui:'app.trace-kit.io'},
 'UI version URL instead of ID':{...receipt().targets,ui:'tracekit-abc-tracekit.vercel.app'},
 'Core mutable name':{...receipt().targets,core:'tracekit-api'},
 'schema mutable label':{...receipt().targets,schema:'latest'},
 'schema file path':{...receipt().targets,schema:'supabase/migrations/schema.sql'},
 'unvalidated extra target':{...receipt().targets,other:'mutable-alias'},
}))test(`release rejects incomplete or mutable identity: ${name}`,()=>assert.throws(()=>validateAcceptance({...receipt(),targets:target},{phase:'pre',source,now}),/immutable/));
function postFor(pre:any){return {...structuredClone(pre),phase:'post',observedAt:'2026-12-22T16:00:00Z',promotedAt:'2026-12-22T15:59:30Z',normalIngestion:'PASS',naturalIngestionReceiptSha256:hash,accounts:pre.accounts.map((a:any)=>({...a,comparison:{disposition:'MATCH',evidenceSha256:hash}}))};}
for(const change of ['omit-organization','omit-context','add-context','duplicate-context'])test(`post rejects changed complete coverage: ${change}`,()=>{
 const pre=receipt();pre.accounts.push({...structuredClone(pre.accounts[0]),organizationId:change==='omit-organization'?'third':pre.accounts[0].organizationId,businessContextId:'additional-context'});const post=postFor(pre);
 if(change.startsWith('omit'))post.accounts.pop();if(change==='add-context')post.accounts.push({...structuredClone(post.accounts[0]),businessContextId:'unexpected-context'});if(change==='duplicate-context')post.accounts.push(structuredClone(post.accounts[0]));
 assert.throws(()=>validateAcceptance(post,{phase:'post',source,now,pre}),/coverage/);
});
test('identical full account/context coverage may be reordered',()=>{const pre=receipt();pre.accounts.push({...structuredClone(pre.accounts[0]),businessContextId:'additional-context'});const post=postFor(pre);post.accounts.reverse();assert.equal(validateAcceptance(post,{phase:'post',source,now,pre}).accounts,3)});

test('CLI blocks partial target evidence and omitted post context with nonzero exit',()=>{
 const script=fileURLToPath(new URL('../../scripts/release/validate-acceptance.mjs',import.meta.url));
 const pre=receipt();pre.observedAt=new Date(Date.now()-5000).toISOString();pre.accounts.push({...structuredClone(pre.accounts[0]),businessContextId:'additional-context'});
 const dir=mkdtempSync(path.join(tmpdir(),'tracekit-release-gate-'));const preFile=path.join(dir,'pre.json');writeFileSync(preFile,JSON.stringify(pre),{mode:0o600});
 try{
  const post=postFor(pre);post.observedAt=new Date().toISOString();post.promotedAt=new Date(Date.now()-1000).toISOString();post.accounts.pop();
  for(const [phase,r,args] of [['pre',{...pre,targets:{ui:pre.targets.ui}},[]],['post',post,['--pre',preFile]]] as const){
   const child=spawnSync(process.execPath,[script,'--phase',phase,'--source',source,...args],{encoding:'utf8',env:{TRACEKIT_RELEASE_ACCEPTANCE:JSON.stringify(r)}});assert.equal(child.status,1);assert.match(child.stderr,/BLOCKED/);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});
