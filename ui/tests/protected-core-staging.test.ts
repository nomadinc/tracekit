import test from 'node:test';
import assert from 'node:assert/strict';
import { protectedCoreReadFetch } from '../lib/identity/protected-core-staging.ts';
const now = Date.parse('2026-12-22T17:00:00Z'), live = 'https://api.trace-kit.io';
const stage = 'https://tracekit-synthetic123-tracekit.vercel.app';
const env = { TRACEKIT_CORE_STAGING_MODE: 'protected-v1', VERCEL_ENV: 'production', VERCEL_URL: new URL(stage).host,
 TRACEKIT_CORE_STAGING_LIVE_ORIGINS: JSON.stringify(['https://app.trace-kit.io', 'https://tracekit-eta.vercel.app']),
 TRACEKIT_CORE_STAGING_VERSION_ID: '12345678-abcd-4000-8000-123456789abc', TRACEKIT_CORE_STAGING_WORKER_HOST: 'tracekit-api.anthony-d15.workers.dev',
 TRACEKIT_CORE_STAGING_ORIGIN: 'https://12345678-tracekit-api.anthony-d15.workers.dev', TRACEKIT_CORE_STAGING_EXPIRES_AT: '2026-12-22T18:00:00Z',
 CF_ACCESS_CLIENT_ID: 'synthetic.access', CF_ACCESS_CLIENT_SECRET: 'synthetic-not-a-real-secret' };
const unexpected: typeof fetch = async () => { throw Error('unexpected transport'); };
test('disabled by default: original fetch and configuration remain untouched', () => assert.equal(protectedCoreReadFetch('http://localhost/path',live,unexpected,{},now),unexpected));
for (const host of ['https://app.trace-kit.io','https://tracekit-eta.vercel.app']) test('live routing survives expiry and missing staging secrets: '+host,()=>assert.equal(protectedCoreReadFetch(host+'/api/customers',live,unexpected,{...env,CF_ACCESS_CLIENT_SECRET:undefined,TRACEKIT_CORE_STAGING_EXPIRES_AT:'2020-01-01'},now),unexpected));
test('exact staged GET retains scope/projection and adds server Access headers only at pinned version',async()=>{
 const calls: any[]=[];const network:typeof fetch=async(input,init)=>{calls.push({input,init});return new Response('{"ok":true}');};
 const read=protectedCoreReadFetch(stage+'/api/customer-orders',live,network,env,now);
 await read(live+'/v1/customer-orders?organization_id=tenant-a&business_context_id=context-a&order_id=order-a',{method:'GET',headers:{'x-tk-secret':'server-fixture','x-tracekit-order-projection':'commerce-v1'}});
 assert.equal(calls.length,1);assert.equal(calls[0].input,env.TRACEKIT_CORE_STAGING_ORIGIN+'/v1/customer-orders?organization_id=tenant-a&business_context_id=context-a&order_id=order-a');
 const h=calls[0].init.headers as Headers;assert.equal(h.get('CF-Access-Client-Secret'),env.CF_ACCESS_CLIENT_SECRET);assert.equal(h.get('x-tracekit-order-projection'),'commerce-v1');assert.equal(h.get('x-tk-secret'),'server-fixture');assert.equal(calls[0].init.redirect,'error');assert.equal(calls[0].init.cache,'no-store');
});
for(const [label,patch] of Object.entries({missingId:{CF_ACCESS_CLIENT_ID:undefined},missingSecret:{CF_ACCESS_CLIENT_SECRET:undefined},expired:{TRACEKIT_CORE_STAGING_EXPIRES_AT:'2026-12-22T16:00:00Z'},excessive:{TRACEKIT_CORE_STAGING_EXPIRES_AT:'2026-12-23T18:00:00Z'},wrongMode:{TRACEKIT_CORE_STAGING_MODE:'true'},wrongVersion:{TRACEKIT_CORE_STAGING_VERSION_ID:'87654321-abcd-4000-8000-123456789abc'},alias:{TRACEKIT_CORE_STAGING_ORIGIN:'https://staging-tracekit-api.anthony-d15.workers.dev'},foreign:{TRACEKIT_CORE_STAGING_ORIGIN:'https://attacker.invalid'},preview:{VERCEL_ENV:'preview'},missingHostname:{VERCEL_URL:undefined},wrongWorker:{TRACEKIT_CORE_STAGING_WORKER_HOST:'other.anthony-d15.workers.dev'},headerInjection:{CF_ACCESS_CLIENT_ID:'bad\r\nheader'},badOrigins:{TRACEKIT_CORE_STAGING_LIVE_ORIGINS:'null'}})) test('fail closed '+label,()=>assert.throws(()=>protectedCoreReadFetch(stage+'/api/customers',live,unexpected,{...env,...patch},now)));
for(const incoming of ['https://other-tracekit.vercel.app/api/customers','https://attacker.invalid/api/customers','http://tracekit-synthetic123-tracekit.vercel.app/api/customers',stage+':444/api/customers']) test('reject unbound incoming host '+incoming,()=>assert.throws(()=>protectedCoreReadFetch(incoming,live,unexpected,env,now)));
for(const [path,init] of [ ['/v1/customer-orders',{method:'POST'}],['/v1/customer-orders',{method:'DELETE'}],['/v1/next29/import',{method:'GET'}],['/v1/customer-orders',{method:'GET',body:'{}'}],['/v1/customer-orders',{method:'GET',headers:{cookie:'private'}}],['/v1/customer-orders',{method:'GET',headers:{'CF-Access-Client-Secret':'forged'}}],['/v1/customers/%2fadmin',{method:'GET'}] ] as const) test('reject forbidden method/path/header '+JSON.stringify([path,init]),async()=>{const read=protectedCoreReadFetch(stage,live,unexpected,env,now);await assert.rejects(read(live+path,init as RequestInit));});
test('no credential forwarding to foreign Core origin',async()=>{const read=protectedCoreReadFetch(stage,live,unexpected,env,now);await assert.rejects(read('https://attacker.invalid/v1/customers',{method:'GET'}));});
test('redirect response cannot escape pinned target',async()=>{const read=protectedCoreReadFetch(stage,live,async()=>new Response(null,{status:302,headers:{location:'https://attacker.invalid'}}),env,now);await assert.rejects(read(live+'/v1/customers',{method:'GET'}));});
test('network denial propagates without retry/fallback',async()=>{let calls=0;const read=protectedCoreReadFetch(stage,live,async()=>{calls++;throw Error('denied')},env,now);await assert.rejects(read(live+'/v1/customers',{method:'GET'}));assert.equal(calls,1);});

test('partial dedicated configuration cannot silently fall back',()=>assert.throws(()=>protectedCoreReadFetch(stage,live,unexpected,{TRACEKIT_CORE_STAGING_ORIGIN:env.TRACEKIT_CORE_STAGING_ORIGIN},now)));
test('staged origin cannot be relabeled as a live origin',()=>assert.throws(()=>protectedCoreReadFetch(stage,live,unexpected,{...env,TRACEKIT_CORE_STAGING_LIVE_ORIGINS:JSON.stringify([stage])},now)));
