import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyNext29WebhookOwnership} from '../lib/commerce/next29-webhook-ownership.ts';
const cid='00000000-0000-0000-0000-000000000001',aid='00000000-0000-0000-0000-000000000002';
const target=`https://app.trace-kit.io/api/next29/webhook/${cid}`;
function fixture(){
 const c:any={id:cid,account_id:'account-a',organization_id:'org-a',provider:'next29',status:'connected'};
 const a:any={id:aid,connection_id:cid,organization_id:'org-a',status:'active',provider_account_external_id:'fixture'};
 let hooks:any[]=[{target,events:['order.created'],active:true,secret_key:'PRIVATE_MUST_NOT_ESCAPE'}];let page:any=null,status=200;const calls:any[]=[];
 const request=async(path:string)=>{calls.push(path);return path.startsWith('commerce_provider_connections?')?[c]:[a];};
 const fetchImpl=async(url:any,init:any)=>{calls.push({url,init});return new Response(JSON.stringify({results:hooks,next:page}),{status});};
 const run=()=>verifyNext29WebhookOwnership({request,scope:{accountId:'account-a',organizationId:'org-a'},connectionId:cid,providerAccountId:aid,credential:{store:'fixture',accessToken:'SYNTHETIC_TOKEN_ONLY',apiVersion:'2024-04-01'},fetchImpl:fetchImpl as any});
 return {c,a,calls,run,hooks,setHooks:(v:any[])=>hooks=v,setPage:(v:any)=>page=v,setStatus:(v:number)=>status=v};
}
test('owned active destination verified read-only; no secret escapes',async()=>{const f=fixture(),r=await f.run();assert.deepEqual(r,{expectedUrl:target,state:'active',registrationVerified:true});assert.ok(!JSON.stringify(r).includes('PRIVATE'));const call=f.calls[2];assert.equal(call.init.method,'GET');assert.equal(call.init.redirect,'error');assert.equal(call.url,'https://fixture.29next.store/api/admin/webhooks/');});
test('inactive remains inactive and never enables provider',async()=>{const f=fixture();f.hooks[0].active=false;assert.equal((await f.run()).state,'inactive');assert.equal(f.calls.length,3);});
test('missing registration is explicit; polling is not webhook readiness',async()=>{const f=fixture();f.setHooks([]);const r=await f.run();assert.equal(r.state,'not_configured');assert.equal(r.registrationVerified,false);});
for(const field of ['account_id','organization_id','status','provider'])test('reject connection '+field,async()=>{const f=fixture();f.c[field]='foreign';await assert.rejects(f.run,/ownership/);assert.equal(f.calls.length,1);});
for(const field of ['connection_id','organization_id','status','provider_account_external_id'])test('reject provider account '+field,async()=>{const f=fixture();f.a[field]='foreign';await assert.rejects(f.run,/ownership/);assert.equal(f.calls.length,2);});
for(const bad of [target.replace(cid,aid),target+'?override=1',target.replace('https:','http:'),target.replace('app.trace-kit.io','tracekit-old-tracekit.vercel.app'),'https://evil.invalid/api/next29/webhook/'+cid])test('reject wrong destination '+bad,async()=>{const f=fixture();f.hooks[0].target=bad;f.hooks[0].active=false;await assert.rejects(f.run,/ownership/);});
test('same store does not permit foreign destination',async()=>{const f=fixture();f.hooks[0].target=target.replace(cid,aid);await assert.rejects(f.run,/ownership/);});
test('duplicates and unsupported event subscriptions rejected',async()=>{for(const hooks of [[{target,events:['order.created'],active:true},{target,events:['order.created'],active:false}],[{target,events:['order.created','order.updated'],active:true}]]){const f=fixture();f.setHooks(hooks);await assert.rejects(f.run,/ownership/);}});
test('unrelated vendor subscriptions preserved',async()=>{const f=fixture();f.hooks.push({target:'https://vendor.invalid/receiver',events:['order.created'],active:true});assert.equal((await f.run()).state,'active');});
for(const next of ['https://evil.invalid/api/admin/webhooks/','https://fixture.29next.store/api/admin/orders/','https://fixture.29next.store/api/admin/webhooks/'])test('no pagination forwarding or loop '+next,async()=>{const f=fixture();f.setPage(next);await assert.rejects(f.run,/ownership/);assert.equal(f.calls.length,3);});
test('provider scope denial fails closed without response leakage',async()=>{const f=fixture();f.setStatus(403);await assert.rejects(f.run,{message:'29Next webhook destination ownership could not be verified.'});});
test('malformed registration fails closed',async()=>{const f=fixture();f.setHooks([{target,active:'true',events:[]}]);await assert.rejects(f.run,/ownership/);});

test('both onboarding handlers stop before authority/schedule binding when destination verification fails',async()=>{
 const ts=await import('typescript'),{readFile}=await import('node:fs/promises');
 const session:any={activeOrganization:{id:'org-a'},activeAccount:{id:'account-a'},assurance:{impersonated:false}};
 for(const file of ['../app/api/next29/connect/route.ts','../app/api/commerce/connections/[connectionId]/publication/route.ts']){
  let writes=0,checks=0;const exports:any={};
  const code=ts.transpileModule(await readFile(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('require','exports',code)((name:string)=>{
   if(name==='node:crypto')return {randomUUID:()=>cid};
   if(name==='next/server')return {NextResponse:{json:(b:any,i:any={})=>new Response(JSON.stringify(b),{status:i.status??200})}};
   if(name.endsWith('/next29-onboarding-webhook-check'))return {checkNext29OnboardingWebhook:async()=>{checks++;throw Error('unverified');}};
   if(name.endsWith('/application-session'))return {resolveApplicationSession:async()=>({kind:'authenticated',session})};
   if(name.endsWith('/authorization-gateway'))return {requirePermission:()=>{}};
   if(name.endsWith('/server-control-plane'))return {createCommerceControlPlane:()=>({createConnection:async()=>({id:cid}),upsertProviderAccount:async()=>({id:aid}),credentialStatus:async()=>({status:'active'}),verifyConnection:async()=>{}})};
   if(name.endsWith('/evidence-store'))return {MemoryCommerceEvidenceStore:class {}};
   if(name.endsWith('/provider-verifier'))return {CommerceProviderConnectionVerifier:class {}};
   if(name.endsWith('/next29-verifier'))return {normalizeNext29Store:()=> 'fixture',serializeNext29ConnectionCredential:()=> 'synthetic'};
   if(name.endsWith('/publication-onboarding'))return {publicationOnboardingScope:()=>({}),bindVerifiedPublication:async()=>{writes++;}};
   if(name.endsWith('/supabase-control-repository'))return {commercePersistenceRequest:async()=>[{provider:'next29',status:'connected'}]};
   throw Error(name);
  },exports);
  const before=process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED;process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED='true';
  try{
   const r=await exports.POST(new Request('https://app.trace-kit.io/api/synthetic',{method:'POST',headers:{'idempotency-key':'00000000-0000-4000-8000-000000000001','content-type':'application/json'},body:JSON.stringify({displayName:'Synthetic',providerAccountId:aid,financialPurpose:'sales'})}),{params:Promise.resolve({connectionId:cid})});
   assert.equal(r.status,409);assert.equal((await r.json()).code,'webhook_destination_unverified');assert.equal(checks,1);assert.equal(writes,0);
  }finally{if(before===undefined)delete process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED;else process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED=before;}
 }
});
