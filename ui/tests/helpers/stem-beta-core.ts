import { publishedExplorerRepository } from '../../../api/src/context-publication.ts';
import { listCustomers, getCustomerDetail, listCustomerOrders, normalizeCustomerListParams } from '../../../api/src/customer-explorer.ts';
import { resolveExplorerCoreScope } from '../../../api/src/customer-explorer-scope.ts';
import { createScopedCoreProxy } from '../../lib/identity/scoped-core-runtime';
import { projectCoreCustomerRead } from '../../lib/identity/core-read-projection';
import { createStemBetaFixture } from './stem-beta-native';

// Test transport only. Rows come from native publication views; this adapter
// substitutes Supabase HTTP, not the Core readers or application repositories.
function query(rows:Record<string,any>[]) {
  let filters:((r:any)=>boolean)[]=[], sorts:any[]=[], offset=0,limit=10000,single=false;
  const q:any={
    select(){return q;},eq(k:string,v:any){filters.push(r=>r[k]===v);return q;},
    is(k:string,v:any){filters.push(r=>(r[k]??null)===v);return q;},
    in(k:string,v:any[]){filters.push(r=>v.includes(r[k]));return q;},
    not(k:string,op:string,v:any){if(op!=='is')throw Error('Unsupported fixture operator');filters.push(r=>(r[k]??null)!==v);return q;},
    gte(k:string,v:any){filters.push(r=>r[k]>=v);return q;},lt(k:string,v:any){filters.push(r=>r[k]<v);return q;},
    order(k:string,o:any){sorts.push([k,o?.ascending!==false]);return q;},
    limit(n:number){limit=n;return q;},range(a:number,b:number){offset=a;limit=b-a+1;return q;},
    maybeSingle(){single=true;return q;},
    then(resolve:any,reject:any){try{let data=rows.filter(r=>filters.every(f=>f(r)));data.sort((a,b)=>{for(const [k,ascending] of sorts){const d=String(a[k]??'').localeCompare(String(b[k]??''));if(d)return ascending?d:-d;}return 0;});data=data.slice(offset,offset+limit);return Promise.resolve({data:single?(data[0]??null):data,error:null}).then(resolve,reject);}catch(e){return Promise.reject(e).then(resolve,reject);}},
  };return q;
}
export async function createStemBetaCoreFixture() {
  const native=await createStemBetaFixture();
  await native.ingest('beta-101','Synthetic Alice');await native.ingest('beta-102','Synthetic Bob');await native.ingest('beta-103','Synthetic Alice');
  const {db,org,account}=native;
  const relations=['tracekit_context_publication_routes','tracekit_explorer_published_people','tracekit_explorer_published_orders','tracekit_explorer_published_journeys','tracekit_explorer_published_journey_events','tracekit_business_contexts'];
  const session:any={user:{id:'actor',status:'active'},externalWorkosUserId:'synthetic-subject',membership:{id:'membership',status:'active',role:'client-read-only',accountId:account,organizationId:org},activeAccount:{id:account},activeOrganization:{id:org,accountId:account},availableOrganizations:[{id:org,accountId:account}],activeBusinessContextId:'workspace',accessibleBusinessContexts:[{id:'workspace',organizationId:org}],effectivePermissions:['organizations.view','orders.view','customers.view'],permissionOverrides:[],assurance:{impersonated:false}};
  const proxyFor=(profile:string)=>createScopedCoreProxy({resolveSession:async()=>({kind:'authenticated',session:{...session,effectivePermissions:profile==='orders-only'?['organizations.view','orders.view']:session.effectivePermissions}}),apiBaseUrl:()=> 'https://isolated-core.invalid',adminSecret:()=> 'synthetic-only',fetch:async input=>{
    const url=new URL(String(input));const snapshots=new Map<string,any[]>();
    for(const name of relations)snapshots.set(name,(await db.query(`select * from ${name}`)).rows);
    const repository={from:(table:string)=>query(snapshots.get(table)??[])};
    try{
      const scope=await resolveExplorerCoreScope(repository,url.searchParams,url.pathname==='/v1/customer-orders'?'orders.view':'customers.view');
      const scoped=await publishedExplorerRepository(repository,scope);
      let body:any;
      if(url.pathname==='/v1/customers')body=await listCustomers(scoped,normalizeCustomerListParams(Object.fromEntries(url.searchParams)));
      else if(url.pathname==='/v1/customer-orders')body=await listCustomerOrders(scoped,{...scope,offset:Number(url.searchParams.get('offset')||0),limit:Number(url.searchParams.get('limit')||50),order_id:url.searchParams.get('order_id')||undefined,person_id:url.searchParams.get('person_id')||undefined});
      else if(/^\/v1\/customers\/[^/]+$/.test(url.pathname))body=await getCustomerDetail(scoped,{...scope,person_id:decodeURIComponent(url.pathname.split('/').pop()!)});
      else return Response.json({ok:false},{status:404});
      return Response.json(body);
    }catch(error:any){return Response.json({ok:false,message:'Fixture Core read failed: '+error.message},{status:error.status||503});}
  }});
  async function api(path:string,viewer='client') {
    const proxy=proxyFor(viewer);
    const url=new URL(path,'http://127.0.0.1');
    if(url.pathname==='/api/offers')return Response.json({offers:[]});
    const orders=url.pathname==='/api/customer-orders';
    const upstream=orders?'/v1/customer-orders':url.pathname.replace('/api/customers','/v1/customers');
    const result=await proxy.scopedCoreGet(upstream,url.href,orders?'orders.view':'customers.view',projectCoreCustomerRead);
    return Response.json(result.body,{status:result.status});
  }
  return {...native,api,session};
}
