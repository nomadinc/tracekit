import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHmac,randomUUID,createHash} from 'node:crypto';
import ts from 'typescript';
import * as signedWebhook from '../../api/src/connectors/next29/webhook.ts';
import {claimNext29WebhookOrderLease} from '../lib/commerce/next29-webhook-schedule-lease.ts';
const nativeRequire=createRequire(import.meta.url);
function fixture(){
 const scope={organizationId:randomUUID(),connectionId:randomUUID(),providerAccountId:randomUUID()},accountId=randomUUID();
 const schedule:any={id:randomUUID(),organization_id:scope.organizationId,connection_id:scope.connectionId,provider_account_id:scope.providerAccountId,resource:'next29_orders',enabled:true,activation_state:'enabled',sync_frequency:'5_minutes',lease_owner:null,lease_expires_at:null,lease_heartbeat_at:null,resume_cursor:'preserved'};
 const receipts:any[]=[];let writes=0,claims=0,providerReads=0,fail=false;
 const request=async(p:string,init:RequestInit={})=>{
  const [table,query='']=p.split('?'),params=new URLSearchParams(query),body=init.body?JSON.parse(String(init.body)):null;
  if(table==='rpc/claim_next29_webhook_order_schedule'){claims++;if(schedule.lease_owner)return [];schedule.lease_owner=body.p_lease_owner;return [{...schedule}];}
  if(table==='commerce_sync_schedules'){if(init.method==='PATCH'){assert.equal(params.get('lease_owner'),'eq.'+schedule.lease_owner);Object.assign(schedule,body);}return [{...schedule}];}
  if(table==='commerce_webhook_receipts'){
   const rows=receipts.filter(r=>Array.from(params).every(([k,v])=>['select','limit'].includes(k)||String(r[k])===v.slice(3)));
   if(init.method==='POST'){const row={id:randomUUID(),...body};receipts.push(row);return [row];}
   if(init.method==='PATCH')rows.forEach(r=>Object.assign(r,body));return rows;
  }
  throw Error('Unexpected synthetic dependency '+table);
 };
 const helper=path.resolve('lib/commerce/next29-webhook-canary.ts');const module={exports:{} as any};
 const mocks:any={
  'server-only':{},
  './next29-webhook-schedule-lease':{claimNext29WebhookOrderLease},
  './supabase-control-repository':{commercePersistenceRequest:request,SupabaseCommerceControlRepository:class{async connectionById(){return {id:scope.connectionId,organizationId:scope.organizationId,accountId,provider:'next29',status:'connected'};}async listProviderAccounts(){return [{id:scope.providerAccountId,status:'active',provisional:false}];}async activeCredential(){return {encrypted:{keyId:'synthetic'},revokedAt:null};}}},
  './credential-crypto':{decodeCommerceCredentialKey:()=>new Uint8Array(32),decryptCommerceCredential:async()=> 'synthetic'},
  './next29-verifier':{parseNext29ConnectionCredential:()=>({store:'synthetic',accessToken:'synthetic',apiVersion:'v1'})},
  '../../../api/src/connectors/next29/client.ts':{Next29Client:class{apiVersion='v1';async getOrder(){providerReads++;return {item:{number:'123',date_placed:'2026-12-22T00:00:00Z',created_at:'2026-12-22T00:00:00Z',status:'completed'}};}}},
  './supabase-evidence-store':{SupabaseCommerceEvidenceStore:class{async putImmutable(i:any){return {storageReference:'synthetic',payloadHash:createHash('sha256').update(i.payload).digest('hex'),byteSize:i.payload.byteLength};}}},
  '../../../api/src/connectors/next29/repository.ts':{createNext29HistoricalPersistence:()=>({beginRun:async()=>({syncRunId:randomUUID()}),persistOrder:async()=>{assert.ok(schedule.lease_owner);if(fail)throw Error('synthetic persistence failure');writes++;},appendCheckpoint:async()=>{},completeRun:async()=>{},failRun:async()=>{}})},
  '../../../api/src/connectors/next29/webhook.ts':signedWebhook,
 };
 const requireMock=(name:string)=>name in mocks?mocks[name]:nativeRequire(name.startsWith('.')?path.resolve(path.dirname(helper),name):name);
 const code=ts.transpileModule(readFileSync(helper,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)(requireMock,module,module.exports);
 const secret='synthetic-signing-secret',body=new TextEncoder().encode(JSON.stringify({object:'order',event_id:'event-one',event_type:'order.created',api_version:'v1',webhook:{id:'synthetic'},data:{number:'123'}}));
 const input={connectionId:scope.connectionId,rawBody:body,signingSecret:secret,signature:createHmac('sha256',secret).update(body).digest('hex')};
 return {input,run:module.exports.runNext29ScheduledOrderCreatedWebhook,schedule,receipts,counts:()=>({writes,claims,providerReads}),fail:()=>{fail=true;}};
}
async function configured(run:()=>Promise<void>){const old=process.env.COMMERCE_CREDENTIALS_KEY_ID;process.env.COMMERCE_CREDENTIALS_KEY_ID='synthetic';try{await run();}finally{if(old===undefined)delete process.env.COMMERCE_CREDENTIALS_KEY_ID;else process.env.COMMERCE_CREDENTIALS_KEY_ID=old;}}
test('signed production dispatch works with enabled schedule and duplicate avoids source writes',async()=>configured(async()=>{
 const f=fixture();const r=await f.run(f.input);assert.equal(r.duplicate,false);assert.equal(f.receipts[0].status,'completed');assert.equal(f.schedule.lease_owner,null);assert.equal(f.schedule.resume_cursor,'preserved');const before=f.counts();assert.equal((await f.run(f.input)).duplicate,true);assert.deepEqual(f.counts(),before);
}));
test('invalid signature cannot claim a lease or reserve a receipt',async()=>{
 const f=fixture();await assert.rejects(()=>f.run({...f.input,signature:'0'.repeat(64)}),/signature verification/);assert.deepEqual(f.counts(),{writes:0,claims:0,providerReads:0});assert.equal(f.receipts.length,0);
});
test('scheduler-owned lease rejects webhook without canonical write',async()=>configured(async()=>{
 const f=fixture();f.schedule.lease_owner='scheduler:active';await assert.rejects(()=>f.run(f.input),/busy or unavailable/);assert.equal(f.receipts.length,0);assert.equal(f.counts().writes,0);assert.equal(f.schedule.lease_owner,'scheduler:active');
}));
test('failed ingestion records failure and releases its own lease',async()=>configured(async()=>{
 const f=fixture();f.fail();await assert.rejects(()=>f.run(f.input),/synthetic persistence failure/);assert.equal(f.receipts[0].status,'failed');assert.equal(f.schedule.lease_owner,null);assert.equal(f.schedule.resume_cursor,'preserved');
}));
