import test from 'node:test';
import assert from 'node:assert/strict';
import { queryCustomerPeople, normalizeCustomerListParams } from './customer-explorer.ts';
test('profile search uses the paginated people predicate, not a capped first-50 ID list',async()=>{
 const calls:any[]=[];const chain:any={select(){return chain},eq(k:string,v:any){calls.push(['eq',k,v]);return chain},in(k:string,v:any){calls.push(['in',k,v]);return chain},or(v:string){calls.push(['or',v]);return chain},order(k:string,v:any){calls.push(['order',k,v]);return chain},limit(v:number){calls.push(['limit',v]);return Promise.resolve({data:[{id:'after-first-50'}],error:null})}};
 const params=normalizeCustomerListParams({workspace_id:'context',organization_id:'tenant',search:'Synthetic',limit:25});
 const rows=await queryCustomerPeople({from:()=>chain},params,null,{}, {like:'%Synthetic%',ids:[]});
 assert.equal(rows[0].id,'after-first-50');assert.ok(calls.some(c=>c[0]==='or'&&c[1].includes('display_name.ilike.%Synthetic%')));assert.ok(!calls.some(c=>c[0]==='in'));assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='organization_id'&&c[2]==='tenant'));
 assert.deepEqual(calls.filter(c=>c[0]==='order').map(c=>c[1]),['updated_at','id']);
});
test('search and cursor are one AND predicate; no launch priority can reorder the cursor page',async()=>{
 const calls:any[]=[];const chain:any={select(){return chain},eq(){return chain},or(v:string){calls.push(v);return chain},order(){return chain},limit(){return Promise.resolve({data:[{id:'newest'},{id:'older'}],error:null})}};
 const params={...normalizeCustomerListParams({workspace_id:'context',organization_id:'tenant',search:'Synthetic'}),cursor:{updated_at:'2026-12-22T00:00:00Z',id:'person'}};
 const rows=await queryCustomerPeople({from:(table:string)=>{assert.equal(table,'people');return chain}},params,null,{}, {like:'%Synthetic%',ids:['matched-id']});
 assert.equal(calls.length,1);assert.match(calls[0],/^and\(or\(/);assert.match(calls[0],/id.in.\(matched-id\)/);assert.match(calls[0],/updated_at.lt/);assert.deepEqual(rows.map(r=>r.id),['newest','older']);
});
