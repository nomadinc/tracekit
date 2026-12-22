import test from 'node:test';
import assert from 'node:assert/strict';
import { commercePersistenceCount } from '../lib/commerce/supabase-control-repository';
const previousFetch=globalThis.fetch;
const previousUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
const previousKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
async function check(key:string,range:string|null,status=200) {
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://synthetic.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY=key;
 let captured: RequestInit|undefined;
 globalThis.fetch=async (input,init)=>{assert.equal(String(input),'https://synthetic.invalid/rest/v1/tracekit_product_cost_rules?organization_id=eq.synthetic');captured=init;return new Response('[]',{status,headers:range===null?{}:{'content-range':range}});};
 try{return {value:await commercePersistenceCount('tracekit_product_cost_rules?organization_id=eq.synthetic'),headers:new Headers(captured?.headers),method:captured?.method};}
 finally{globalThis.fetch=previousFetch;if(previousUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=previousUrl;if(previousKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=previousKey;}
}
test('Modern Secret Key count uses apikey without an invalid Bearer header',async()=>{const result=await check('sb_secret_synthetic','0-0/1');assert.equal(result.value,1);assert.equal(result.headers.get('authorization'),null);assert.equal(result.headers.get('apikey'),'sb_secret_synthetic');assert.equal(result.method,'GET');});
test('Existing legacy JWT transport is preserved',async()=>{const result=await check('synthetic.legacy.jwt','0-0/1');assert.equal(result.headers.get('authorization'),'Bearer synthetic.legacy.jwt');});
for(const range of [null,'','0-0/*','*/NaN','0-0/9007199254740992'])test('Count rejects unavailable/unsafe acknowledgment '+range,async()=>assert.rejects(check('sb_secret_synthetic',range)));
test('Authoritative empty count remains exactly zero',async()=>assert.equal((await check('sb_secret_synthetic','*/0')).value,0));
test('Count authorization failure is not empty success',async()=>assert.rejects(check('sb_secret_synthetic','*/0',403)));
