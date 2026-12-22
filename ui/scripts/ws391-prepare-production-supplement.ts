/** Read-only production materialization. This script has no upload/DB-write path. */
import { readFileSync,writeFileSync,mkdirSync,existsSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { addAmounts } from '../../shared/product-cost-profitability';
import { supabaseAuthHeaders } from '../lib/commerce/supabase-auth';
import { reconciliationInventory, financialInventoryPath, financialInventoryDigest, stableFinancialJSON, readRetainedFinancialReconciliation, reconciliationType } from '../lib/mission-control/retained-financial-reconciliation';

export const productionProject='uoeosoiegatlqtzemsfv';
export function assertProductionPreparationTarget(url:string,project:string) {
 const parsed=new URL(url);
 if(project!==productionProject || parsed.origin!==`https://${productionProject}.supabase.co` || parsed.pathname!=='/' || parsed.search || parsed.hash || parsed.username || parsed.password)throw Error('Exact production target required');
 return parsed.origin;
}
export function normalizeTargetSource(table:string,rows:readonly Record<string,any>[]) {
 return rows.map(row=>Object.fromEntries(Object.entries({...row,...(table==='platform_orders'?{id:row.canonical_order_id}:{})})
  .map(([key,value])=>[key,['amount','gross_amount','payout'].includes(key)&&typeof value==='string' ? addAmounts([value]):
   ['order_ts','occurred_at','conversion_at','deleted_at'].includes(key)&&typeof value==='string' ? new Date(value).toISOString():value])))
  .sort((a,b)=>String(a.id).localeCompare(String(b.id)));
}
export async function prepareProductionSupplement(args:{templateRoot:string;baselinePath:string;output:string;url:string;project:string;key:string;fetchImpl?:typeof fetch}) {
 const origin=assertProductionPreparationTarget(args.url,args.project);
 if(!args.key || existsSync(join(args.output,'production-supplement-manifest.json')))throw Error('Fresh output and existing approved credentials required');
 const hash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
 const template=JSON.parse(readFileSync(join(args.templateRoot,'supplement-manifest.json'),'utf8'));
 const baseline=JSON.parse(readFileSync(args.baselinePath,'utf8'));
 if(template.runUuid!=='7723eef7-2d79-45fc-9fa6-0fbae45c7b45' || template.localOnly!==true || template.records.length!==3 || baseline.schema!=='ws391-target-source-baseline-v1')throw Error('Validated synthetic template required');
 const fetcher=args.fetchImpl ?? fetch;
 const headers=supabaseAuthHeaders(args.key);
 const get=async(path:string)=>{const response=await fetcher(origin+path,{method:'GET',headers,signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Read-only target preflight failed '+response.status);return response;};
 const all=async(path:string)=>{const response=await get('/rest/v1/'+path+'&order=id.asc&limit=1000'),rows=await response.json();if(!Array.isArray(rows)||rows.length>=1000)throw Error('Incomplete target inventory');return rows;};
 const bucket=await (await get('/storage/v1/bucket/commerce-evidence')).json();if(bucket.public!==false)throw Error('Private evidence bucket required');
 const org=template.organizationId,account=template.accountId;
 const connections=await all(`commerce_provider_connections?organization_id=eq.${org}&account_id=eq.${account}&select=id,organization_id,account_id,provider,environment,status`);
 const accounts=await all(`commerce_provider_accounts?organization_id=eq.${org}&select=id,organization_id,connection_id,status`);
 if(connections.length!==3 || accounts.length!==3 || connections.some(row=>row.environment!=='sandbox'||!['disabled','revoked'].includes(row.status)) || accounts.some(row=>row.status!=='disabled'))throw Error('Synthetic execution-isolated target required');
 if((await all(`commerce_evidence_records?organization_id=eq.${org}&source_object_type=eq.${reconciliationType}&select=id`)).length)throw Error('Prior supplemental metadata exists; reconcile instead of retrying');
 const now=new Date().toISOString(),records:any[]=[],objects=new Map<string,Buffer>();
 for(const source of template.records) {
  const original=readFileSync(join(args.templateRoot,'objects',source.sha256));if(hash(original)!==source.sha256)throw Error('Local template byte drift');
  const body=JSON.parse(original.toString()),expected=baseline.sourceBaselines.find((entry:any)=>stableFinancialJSON(entry.scope)===stableFinancialJSON(body.scope));
  if(!expected || body.provenance.kind!=='newly_authored_synthetic'||body.provenance.historicalProviderRun!==false)throw Error('Explicit synthetic baseline required');
  for(const table of Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>) {
   if(financialInventoryDigest(expected.tables[table])!==body.inventory[table].sha256)throw Error('Validated local source baseline commitment drift');
   const rows=await all(financialInventoryPath(table,body.scope));
   if(stableFinancialJSON(normalizeTargetSource(table,rows))!==stableFinancialJSON(normalizeTargetSource(table,expected.tables[table])))throw Error('Target source differs from validated synthetic design: '+table);
   body.inventory[table]={count:rows.length,sha256:financialInventoryDigest(rows)};
  }
  body.authoredAt=now;for(const window of body.windows)window.freshUntil=new Date(Date.parse(now)+86400000).toISOString();
  const bytes=Buffer.from(stableFinancialJSON(body)),digest=hash(bytes),path=`${org}/${body.scope.connectionId}/${body.scope.providerAccountId}/${reconciliationType}/${digest}`;
  const row={...source.row,payload_hash:digest,storage_reference:'commerce-evidence/'+path,byte_size:bytes.length,observed_at:now,deleted_at:null};
  objects.set(row.storage_reference,bytes);records.push({...source,row,path,sha256:digest,byteCount:bytes.length});
 }
 const preparedRows=records.map(record=>record.row);
 const prepared=await readRetainedFinancialReconciliation({organizationId:org,accountId:account,connections,accounts,now:Date.now(),
  all:async path=>path.includes('source_object_type=eq.'+reconciliationType)?preparedRows:all(path),
  store:{getAuthorized:async({storageReference})=>objects.get(storageReference)??null}});
 await prepared.revalidate();
 const manifest={...template,localOnly:false,projectRef:productionProject,authoredAt:now,preparedReadOnly:true,productionMutations:0,
  validatedLocalManifestSha256:hash(readFileSync(join(args.templateRoot,'supplement-manifest.json'))),validatedSourceBaselineSha256:hash(readFileSync(args.baselinePath)),records};
 const columns=Object.keys(records[0].row),values=JSON.stringify(preparedRows),tag='$ws391_supplement$';if(values.includes(tag))throw Error('Unsafe SQL delimiter');
 const sql=`-- NOT AUTHORIZED TO EXECUTE. Require fresh WS-024 actual-byte PASS and exact release-owner authorization.\nBEGIN ISOLATION LEVEL SERIALIZABLE;\nSET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='2s';\nSELECT pg_advisory_xact_lock(hashtextextended('ws391-synthetic-financial-supplement',0));\nDO $$ BEGIN\nIF current_database()<>'postgres' OR NOT EXISTS(SELECT 1 FROM public.tracekit_organizations WHERE id='${org}' AND owning_account_id='${account}') THEN RAISE EXCEPTION 'Target ownership drift'; END IF;\nIF EXISTS(SELECT 1 FROM public.commerce_evidence_records WHERE organization_id='${org}' AND source_object_type='${reconciliationType}') THEN RAISE EXCEPTION 'Supplement already attempted: reconcile'; END IF;\nIF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='commerce-evidence' AND public=false) THEN RAISE EXCEPTION 'Private bucket required'; END IF;\nIF (SELECT count(*) FROM storage.objects WHERE bucket_id='commerce-evidence' AND name IN (${records.map(row=>"'"+row.path+"'").join(',')}))<>3 THEN RAISE EXCEPTION 'Three retained objects required'; END IF;\nEND $$;\nINSERT INTO public.commerce_evidence_records (${columns.map(key=>'"'+key+'"').join(',')}) SELECT ${columns.map(key=>'s."'+key+'"').join(',')} FROM jsonb_populate_recordset(NULL::public.commerce_evidence_records,${tag}${values}${tag}::jsonb)s;\nCOMMIT;\n`;
 mkdirSync(join(args.output,'objects'),{recursive:true});
 for(const record of records)writeFileSync(join(args.output,'objects',record.sha256),objects.get(record.row.storage_reference)!,{flag:'wx'});
 writeFileSync(join(args.output,'production-supplement-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 writeFileSync(join(args.output,'supplement-evidence.sql'),sql,{flag:'wx'});
 return {status:'READ_ONLY_PREPARATION_ONLY',projectRef:productionProject,objects:3,rows:3,productionMutations:0,manifestSha256:hash(readFileSync(join(args.output,'production-supplement-manifest.json'))),sqlSha256:hash(sql)};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 if(process.argv[2]!=='--prepare-read-only')throw Error('This package does not authorize production installation');
 const [templateRoot,baselinePath,output]=process.argv.slice(3);
 console.log(JSON.stringify(await prepareProductionSupplement({templateRoot,baselinePath,output,url:process.env.NEXT_PUBLIC_SUPABASE_URL??'',project:productionProject,key:process.env.SUPABASE_SERVICE_ROLE_KEY??''})));
}
