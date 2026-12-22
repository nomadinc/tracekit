import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
const predecessor=process.env.PAYMENT_PREDECESSOR === "1";
const session={user:{id:"actor",status:"active"},activeAccount:{id:"account"},activeOrganization:{id:"org",accountId:"account",name:"Org"},availableOrganizations:[{id:"org",accountId:"account"}],membership:{status:"active"},effectivePermissions:["connectors.view"],accessibleBusinessContexts:[{id:"allowed",organizationId:"org"}],assurance:{impersonated:false}};
const rows=["paypal","stripe","nmi"].flatMap(provider=>["allowed","hidden"].map(context=>({id:`${provider}-${context}`,provider,organization_id:"org",account_id:"account",display_name:`${provider} ${context} SECRET`,metadata:{payment_onboarding_version:1},status:"connected",capabilities:{supported:[],unavailable:[]}})));
let calls:string[]=[];
async function request(path:string){calls.push(path);if(path.startsWith("commerce_provider_connections?"))return rows;
 if(path.startsWith("commerce_provider_accounts?")){const p=new URLSearchParams(path.split("?")[1]);let ids=rows.map(r=>r.id);if(p.get("connection_id")?.startsWith("eq."))ids=[p.get("connection_id")!.slice(3)];return ids.map(id=>({id:`pa-${id}`,connection_id:id,organization_id:"org",metadata:{payment_context_id:id.endsWith("allowed")?"allowed":"hidden"},provider_account_label:`merchant ${id} SECRET`}));}return [];}
async function moduleAt(entry:string){
 (globalThis as any).__paymentContextFixture={session,request};
 const result=await build({entryPoints:[entry],bundle:true,write:false,format:"esm",platform:"node",tsconfig:"tsconfig.json",plugins:[{name:"session-and-persistence-only",setup(b){
 b.onResolve({filter:/^(server-only|@\/lib\/identity\/application-session|.*supabase-control-repository|@\/lib\/commerce\/payment-providers)$/},a=>({path:a.path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path==="server-only"?"":a.path.includes("application-session")?"export async function resolveApplicationSession(){return {kind:'authenticated',session:globalThis.__paymentContextFixture.session}}":a.path.includes("payment-providers")?"export const paymentAdapters={}; export function paymentEncryptionKey(){throw Error('not used')}" :"export async function commercePersistenceRequest(path,init){return globalThis.__paymentContextFixture.request(path,init)}",loader:"js"}));
 }}]});return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}
test("P-A01: actual payment GET excludes same-organization inaccessible contexts for all providers",async()=>{
 calls=[];const route=await moduleAt("app/api/commerce/payment-providers/route.ts");const response=await route.GET();const body=await response.json();assert.equal(body.ok,true);
 assert.deepEqual(body.connections.map((r:any)=>r.id).sort(),(predecessor?rows:rows.filter(r=>r.id.endsWith("allowed"))).map(r=>r.id).sort());
 if(!predecessor)assert.ok(!JSON.stringify(body).includes("hidden"));
});
test("P-A01: actual overview, summaries, direct detail and sync-run loaders exclude hidden payment metadata",async()=>{
 const m=await moduleAt("lib/commerce/integration-experience-server.ts");calls=[];
 for(const load of [m.loadConnectionsOverview,m.loadConnectionExperiences]){calls=[];const result=await load();const list=Array.isArray(result)?result:result.connections;assert.equal(list.length,predecessor?6:3);if(!predecessor){assert.ok(!JSON.stringify(result).includes("hidden"));assert.ok(!calls.some(p=>/^(commerce_provider_credentials|commerce_sync_runs|commerce_evidence_records)\?/.test(p)&&p.includes("hidden")),"must deny before credential/run/evidence hydration");}}
 if(predecessor)assert.equal((await m.loadConnectionExperience("stripe-hidden")).id,"stripe-hidden");else await assert.rejects(m.loadConnectionExperience("stripe-hidden"),/unavailable/);
});
