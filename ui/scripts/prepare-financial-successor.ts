/** Preparation only: no network client, uploader, SQL runner or scheduler. */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reconciliationType, sealedSyntheticSchema, sealedSyntheticPolicy, maximumSyntheticValidityMs,
  stableFinancialJSON, readSyntheticConfiguration, syntheticConfigurationSeal,
  readRetainedFinancialReconciliation, reconciliationInventory, financialInventoryPath, requireSyntheticAuthority,
  type SyntheticFinancialAuthority, type CalculationConfigurationCommitment } from '../lib/mission-control/retained-financial-reconciliation';

type Row=Record<string,any>;
export const successorDigest=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
export function materializeSuccessor(input:{predecessors:Row[];bytes:Map<string,Uint8Array>;validityMs:number;
  configuration?:Record<string,Row[]>;syntheticAuthority?:readonly SyntheticFinancialAuthority[]}) {
  const authoredAt=new Date().toISOString();
  if(input.predecessors.length!==3 || !Number.isSafeInteger(input.validityMs) || input.validityMs<=0 ||
    input.validityMs>(input.configuration?maximumSyntheticValidityMs:86400000))throw Error('Bounded three-object successor required');
  const records:Row[]=[],objects=new Map<string,Uint8Array>(),scopes=new Set<string>();
  for(const predecessor of input.predecessors) {
    const oldBytes=input.bytes.get(predecessor.storage_reference);
    if(predecessor.deleted_at!==null || predecessor.source_object_type!==reconciliationType || !oldBytes ||
      oldBytes.length!==Number(predecessor.byte_size) || successorDigest(oldBytes)!==predecessor.payload_hash)throw Error('Exact active predecessor bytes required');
    const body=JSON.parse(new TextDecoder().decode(oldBytes));
    const scope=body.scope,key=stableFinancialJSON(scope);
    if(scopes.has(key) || body.provenance?.kind!=='newly_authored_synthetic' || body.provenance.historicalProviderRun!==false ||
      scope.organizationId!==predecessor.organization_id || scope.connectionId!==predecessor.connection_id ||
      scope.providerAccountId!==predecessor.provider_account_id || ![reconciliationType,sealedSyntheticSchema].includes(body.schema) ||
      Date.parse(body.authoredAt)>=Date.parse(authoredAt))throw Error('Synthetic scoped predecessor required');
    scopes.add(key);
    const id=randomUUID(),expiresAt=new Date(Date.parse(authoredAt)+input.validityMs).toISOString();
    body.schema=input.configuration?sealedSyntheticSchema:reconciliationType;
    body.authoredAt=authoredAt;body.predecessor={metadataId:predecessor.id,payloadSha256:predecessor.payload_hash};
    for(const marker of body.windows)marker.freshUntil=expiresAt;
    delete body.configuration;delete body.policy;
    if(input.configuration){
      body.configuration=syntheticConfigurationSeal(input.configuration);body.policy={id:sealedSyntheticPolicy,expiresAt};
      const matches=(input.syntheticAuthority??[]).filter(record=>stableFinancialJSON(record.scope)===stableFinancialJSON(scope));
      if(matches.length!==1)throw Error('Separate server-authorized synthetic provenance required');
      const record=matches[0];
      Object.assign(body.provenance,{authorityId:record.authorityId,datasetId:record.datasetId,
        provisioningRunUuid:record.provisioning.runUuid,provisioningReceiptSha256:record.provisioning.receiptSha256});
      requireSyntheticAuthority(body,input.syntheticAuthority);
    }
    const bytes=Buffer.from(stableFinancialJSON(body)),sha256=successorDigest(bytes);
    const path=`${scope.organizationId}/${scope.connectionId}/${scope.providerAccountId}/${reconciliationType}/${sha256}`;
    const row:Row={...predecessor,id,source_object_id:id,payload_hash:sha256,byte_size:bytes.length,observed_at:authoredAt,
      storage_reference:'commerce-evidence/'+path,deleted_at:null,
      metadata:{...predecessor.metadata,predecessor_metadata_id:predecessor.id,predecessor_digest_sha256:predecessor.payload_hash}};
    // Database defaults must record the actual insertion time, not the old row's time.
    delete row.created_at;delete row.updated_at;delete row.ingestion_at;
    records.push({row,path,sha256,byteCount:bytes.length});objects.set(row.storage_reference,bytes);
  }
  return {authoredAt,expiresAt:new Date(Date.parse(authoredAt)+input.validityMs).toISOString(),records,objects};
}

/** Verify against a complete read-only target adapter before writing preparation artifacts. */
export async function prepareFinancialSuccessor(input:{organizationId:string;accountId:string;output:string;
  predecessors:Row[];bytes:Map<string,Uint8Array>;validityMs:number;longLived:boolean;syntheticAuthority?:readonly SyntheticFinancialAuthority[];all:(path:string)=>Promise<Row[]>}) {
  const {organizationId,accountId}=input;
  const configuration=await readSyntheticConfiguration(organizationId,input.all);
  if(configuration.commerce_provider_connections.length!==3 || configuration.commerce_provider_accounts.length!==3 ||
    configuration.commerce_provider_connections.some(row=>row.organization_id!==organizationId || row.account_id!==accountId || row.environment!=='sandbox' || !['disabled','revoked'].includes(row.status)) ||
    configuration.commerce_provider_accounts.some(row=>row.organization_id!==organizationId || row.status!=='disabled'))throw Error('Three execution-isolated synthetic scopes required');
  const prepared=materializeSuccessor({...input,configuration:input.longLived?configuration:undefined});
  const oldIds=new Set(input.predecessors.map(row=>row.id));
  const active=await input.all(`commerce_evidence_records?organization_id=eq.${encodeURIComponent(organizationId)}&source_object_type=eq.${reconciliationType}&deleted_at=is.null&select=*`);
  if(active.length!==3 || active.some(row=>!oldIds.has(row.id)) || stableFinancialJSON([...active].sort((a,b)=>a.id.localeCompare(b.id)))!==stableFinancialJSON([...input.predecessors].sort((a,b)=>a.id.localeCompare(b.id))))throw Error('Active predecessor preimage changed');
  const proof=await readRetainedFinancialReconciliation({organizationId,accountId,
    connections:configuration.commerce_provider_connections,accounts:configuration.commerce_provider_accounts,now:Date.now(),
    syntheticAuthority:input.syntheticAuthority,calculationConfiguration:syntheticConfigurationSeal({commerce_order_lines:configuration.commerce_order_lines,
      commerce_provider_products:configuration.commerce_provider_products,tracekit_product_cost_rules:configuration.tracekit_product_cost_rules}) as CalculationConfigurationCommitment,
    all:async path=>path.includes('source_object_type=eq.'+reconciliationType)?prepared.records.map(record=>record.row):input.all(path),
    store:{getAuthorized:async({storageReference})=>prepared.objects.get(storageReference)??null}});
  await proof.revalidate();
  const sourceGuards:Row[]=[];
  for(const record of prepared.records) {
    const scope={organizationId,connectionId:record.row.connection_id,providerAccountId:record.row.provider_account_id};
    for(const table of Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>)
      sourceGuards.push({scope,table,rows:await input.all(financialInventoryPath(table,scope))});
  }
  await proof.revalidate();
  if(stableFinancialJSON(await readSyntheticConfiguration(organizationId,input.all))!==stableFinancialJSON(configuration))throw Error('Preparation configuration changed');
  mkdirSync(join(input.output,'objects'),{recursive:true});
  for(const record of prepared.records)writeFileSync(join(input.output,'objects',record.sha256),prepared.objects.get(record.row.storage_reference)!,{flag:'wx'});
  const manifest={schema:'financial-successor-preparation-v1',organizationId,accountId,authoredAt:prepared.authoredAt,expiresAt:prepared.expiresAt,
    executionAuthorized:false,productionMutations:0,requiresFreshIndependentPreflight:true,executionFreshnessMs:15*60000,
    predecessors:input.predecessors,configurationSeal:syntheticConfigurationSeal(configuration),configuration,sourceGuards,records:prepared.records};
  writeFileSync(join(input.output,'successor-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(input.output,'successor.sql'),successorSQL(manifest),{flag:'wx'});
  return {...prepared,manifest};
}

const literal=(value:string)=>"'"+value.replaceAll("'","''")+"'";
const json=(value:any)=>literal(JSON.stringify(value))+'::jsonb';
/** A candidate for independent review, never executed by this module. */
export function successorSQL(manifest:Row) {
  const org=literal(manifest.organizationId),type=literal(reconciliationType);
  if(manifest.predecessors.length!==3 || manifest.records.length!==3 || manifest.sourceGuards.length!==18)throw Error('Complete supersession guards required');
  const newRows=manifest.records.map((record:Row)=>record.row),columns=Object.keys(newRows[0]);
  if(columns.some(key=>!Object.hasOwn(manifest.predecessors[0],key)) || columns.some(key=>!/^[a-z_]+$/.test(key)))throw Error('Unexpected metadata shape');
  const projection=(select:string)=>select.split(',').map(column=>{
    if(!/^[a-z_]+(?:::text)?$/.test(column))throw Error('Fixed projection required');
    const [name,cast]=column.split('::');return `t."${name}"${cast?'::text':''} AS "${name}"`;
  }).join(',');
  const compare=(table:string,select:string,where:string,expected:Row[])=>
    `IF (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id::text COLLATE "C"),'[]'::jsonb) FROM (SELECT ${projection(select)} FROM public."${table}" t WHERE ${where}) s) IS DISTINCT FROM ${json([...expected].sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0))} THEN RAISE EXCEPTION 'Qualification drift: ${table}'; END IF;\n`;
  let guards='';
  for(const [table,rows] of Object.entries(manifest.configuration) as Array<[string,Row[]]>) {
    if(!Object.hasOwn(configurationProjections,table))throw Error('Unknown configuration table');
    guards+=compare(table,configurationProjections[table as keyof typeof configurationProjections],`t."${table==='tracekit_organizations'?'id':'organization_id'}"=${org}`,rows);
  }
  for(const guard of manifest.sourceGuards) {
    if(!Object.hasOwn(reconciliationInventory,guard.table) || guard.scope.organizationId!==manifest.organizationId)throw Error('Unknown source guard');
    guards+=compare(guard.table,reconciliationInventory[guard.table as keyof typeof reconciliationInventory],
      `t.organization_id=${org} AND t.connection_id=${literal(guard.scope.connectionId)} AND t.provider_account_id=${literal(guard.scope.providerAccountId)}`+
      (guard.table==='commerce_evidence_records'?` AND t.source_object_type<>${type}`:''),guard.rows);
  }
  return `-- PREPARED ONLY. Separate exact owner authority and fresh WS-024 PASS are mandatory.\nBEGIN ISOLATION LEVEL SERIALIZABLE;\nSET LOCAL statement_timeout='60s';\nSET LOCAL lock_timeout='2s';\nSELECT pg_advisory_xact_lock(hashtextextended('financial-successor:'||${org},0));\nDO $successor$ DECLARE affected integer; BEGIN\n`+
    `IF current_database()<>'postgres' OR clock_timestamp()<${literal(manifest.authoredAt)}::timestamptz OR clock_timestamp()>=${literal(manifest.authoredAt)}::timestamptz+interval '15 minutes' THEN RAISE EXCEPTION 'Execution preparation expired or wrong database'; END IF;\n`+
    `IF NOT EXISTS(SELECT 1 FROM public.tracekit_organizations WHERE id=${org} AND owning_account_id=${literal(manifest.accountId)}) OR NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='commerce-evidence' AND public=false) THEN RAISE EXCEPTION 'Ownership or privacy drift'; END IF;\n`+
    `IF (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb) FROM public.commerce_evidence_records t WHERE organization_id=${org} AND source_object_type=${type} AND deleted_at IS NULL) IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM jsonb_populate_recordset(NULL::public.commerce_evidence_records,${json(manifest.predecessors)}) e) THEN RAISE EXCEPTION 'Predecessor preimage drift'; END IF;\n`+
    guards+
    manifest.records.map((record:Row)=>`IF EXISTS(SELECT 1 FROM public.commerce_evidence_records WHERE id=${literal(record.row.id)}) OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='commerce-evidence' AND name=${literal(record.path)} AND (metadata->>'size')::bigint=${record.byteCount}) THEN RAISE EXCEPTION 'Metadata collision or retained object missing'; END IF;\n`).join('')+
    `UPDATE public.commerce_evidence_records SET deleted_at=clock_timestamp() WHERE organization_id=${org} AND id IN (${manifest.predecessors.map((row:Row)=>literal(row.id)).join(',')}) AND deleted_at IS NULL;\nGET DIAGNOSTICS affected=ROW_COUNT; IF affected<>3 THEN RAISE EXCEPTION 'Retirement mismatch'; END IF;\n`+
    `INSERT INTO public.commerce_evidence_records (${columns.map(key=>'"'+key+'"').join(',')}) SELECT ${columns.map(key=>'e."'+key+'"').join(',')} FROM jsonb_populate_recordset(NULL::public.commerce_evidence_records,${json(newRows)}) e;\nGET DIAGNOSTICS affected=ROW_COUNT; IF affected<>3 THEN RAISE EXCEPTION 'Successor mismatch'; END IF;\nIF clock_timestamp()>=${literal(manifest.authoredAt)}::timestamptz+interval '15 minutes' THEN RAISE EXCEPTION 'Execution preparation expired before commit'; END IF;\nEND $successor$;\nCOMMIT;\n`;
}
import { syntheticConfigurationInventory as configurationProjections } from '../lib/mission-control/retained-financial-reconciliation';
