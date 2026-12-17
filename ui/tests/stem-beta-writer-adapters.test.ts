import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { publishCompletedNext29Order } from '../lib/commerce/next29-order-publication';

for (const [file,factory] of [
  ['next29-runtime-persistence','createNext29RuntimePersistence'],
  ['next29-live-validation','createPersistence'],
  ['next29-webhook-canary','createOrderPersistence'],
]) test(`actual ${file} completes through the guarded publication RPC`,async()=>{
  let captured:any,publicationMode:unknown,customerWrites=0;
  const requests:any[]=[];
  const request=async(path:string,init?:RequestInit)=>{requests.push({path,init});return [];};
  const source=readFileSync(new URL(`../lib/commerce/${file}.ts`,import.meta.url),'utf8')+`\nexport {${factory} as testFactory};`;
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports:any={};
  new Function('require','exports',code)((name:string):any=>{
    if(name==='./next29-order-publication')return {publishCompletedNext29Order};
    if(name==='./next29-customer-identity')return {persistNext29CustomerIdentity:async()=>{customerWrites++;}};
    if(name==='./next29-financial-persistence')return {persistNext29Order:async(_request:any,_row:any,mode:unknown)=>{publicationMode=mode;}};
    if(name==='./supabase-control-repository')return {commercePersistenceRequest:request};
    if(name.endsWith('/repository.ts'))return {createNext29HistoricalPersistence:(client:any)=>{captured=client;return client;},next29PlatformOrderRow:(input:any)=>input};
    if(name.endsWith('/subscription-repository.ts'))return {createNext29SubscriptionPersistence:()=>({})};
    if(name.endsWith('/dispute-repository.ts'))return {createNext29DisputePersistence:()=>({})};
    return {};
  },exports);
  const scope={organizationId:'org',accountId:'account',connectionId:'connection',providerAccountId:'store'};
  exports.testFactory({...scope,environment:'staging',client:{}});
  assert.equal(typeof captured.publishOrder,'function');
  const input={...scope,canonicalOrderId:'canonical',evidenceId:'proof',sourceMappingId:'mapping',normalized:{attribution:{}},rawOrder:{},expansion:{},publicationEligible:true};
  await captured.upsertPlatformOrder(input);assert.equal(publicationMode,true);
  await captured.upsertCustomerIdentity(input);assert.equal(customerWrites,1);
  for(const publicationEligible of [false,undefined])await captured.publishOrder({...input,publicationEligible});
  assert.equal(requests.length,0);
  await captured.publishOrder(input);
  assert.equal(requests.length,1);assert.equal(requests[0].path,'rpc/tracekit_publish_commerce_order');
  assert.deepEqual(JSON.parse(requests[0].init.body),{p_organization:'org',p_connection:'connection',p_provider_account:'store',p_canonical_order:'canonical',p_evidence:'proof'});
});
