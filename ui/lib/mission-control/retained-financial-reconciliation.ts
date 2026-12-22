import { createHash } from 'node:crypto';
import { addAmounts } from '../../../shared/product-cost-profitability';
import { sourceWindow, verifyPrincipalHistory, type PrincipalRow, type SourceWindow } from './commerce-profit-coverage';

type Row = Record<string, any>;
export const reconciliationType = 'financial_reconciliation_v1';
export const sealedSyntheticSchema = 'financial_reconciliation_v2';
export const sealedSyntheticPolicy = 'sealed_synthetic_demo_30d_v1';
export const maximumSyntheticValidityMs = 30 * 86400000;
export const calculationConfigurationTables = ['commerce_order_lines','commerce_provider_products','tracekit_product_cost_rules'] as const;
export type CalculationConfigurationCommitment = Record<typeof calculationConfigurationTables[number], {count:number;sha256:string}>;
/** Supplied only by trusted server release configuration, never by retained bytes or request input. */
export type SyntheticFinancialAuthority = {
  schema:'synthetic_financial_authority_v1';authorityId:string;datasetId:string;datasetKind:'synthetic';state:'approved';
  scope:{organizationId:string;accountId:string;connectionId:string;providerAccountId:string};
  policyId:string;authorizedAt:string;notBefore:string;notAfter:string;
  sourceInventorySha256:string;configurationSha256:string;
  provisioning:{runUuid:string;receiptSha256:string;nativeRowsSha256:string;storageManifestSha256:string};
  reviewReceiptSha256:string;verificationReceiptSha256:string;ownerAuthorizationSha256:string;
};
export const financialCommitment = (value:unknown) => createHash('sha256').update(stableFinancialJSON(value)).digest('hex');
function validAuthority(record:SyntheticFinancialAuthority) {
  const digest=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
  const identity=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
  return record?.schema==='synthetic_financial_authority_v1' && record.state==='approved' && record.datasetKind==='synthetic' &&
    identity(record.authorityId)&&identity(record.datasetId)&&record.scope && Object.values(record.scope).length===4&&
    ['organizationId','accountId','connectionId','providerAccountId'].every(key=>identity(record.scope[key as keyof typeof record.scope])) &&
    record.policyId===sealedSyntheticPolicy && [record.authorizedAt,record.notBefore,record.notAfter].every(date=>Number.isFinite(Date.parse(date))) &&
    Date.parse(record.authorizedAt)<=Date.parse(record.notBefore)&&Date.parse(record.notBefore)<Date.parse(record.notAfter)&&
    identity(record.provisioning?.runUuid)&&[record.sourceInventorySha256,record.configurationSha256,record.reviewReceiptSha256,
      record.verificationReceiptSha256,record.ownerAuthorizationSha256,record.provisioning?.receiptSha256,
      record.provisioning?.nativeRowsSha256,record.provisioning?.storageManifestSha256].every(digest);
}
/** Integrity pin for the existing private release-configuration trust boundary; not a signature. */
export function configuredSyntheticFinancialAuthority(raw:string|undefined,sha256:string|undefined):readonly SyntheticFinancialAuthority[] {
  if(!raw||raw.length>256000||createHash('sha256').update(raw).digest('hex')!==sha256)return [];
  try {
    const records=JSON.parse(raw);
    if(!Array.isArray(records)||records.length>64||records.some(record=>!validAuthority(record))||new Set(records.map(record=>record.authorityId)).size!==records.length)return [];
    return records;
  }catch{return [];}
}
export function requireSyntheticAuthority(body:Row,records:readonly SyntheticFinancialAuthority[]|undefined) {
  const matches=(records??[]).filter(record=>record.authorityId===body.provenance?.authorityId);
  const record=matches[0],provenance=body.provenance;
  if(matches.length!==1||!validAuthority(record)||stableFinancialJSON(record.scope)!==stableFinancialJSON(body.scope)||
    record.datasetId!==provenance.datasetId||record.policyId!==body.policy.id||
    record.sourceInventorySha256!==financialCommitment(body.inventory)||record.configurationSha256!==financialCommitment(body.configuration)||
    record.provisioning.runUuid!==provenance.provisioningRunUuid||record.provisioning.receiptSha256!==provenance.provisioningReceiptSha256||
    record.provisioning.nativeRowsSha256!==provenance.sealedNativeRowsSha256||record.provisioning.storageManifestSha256!==provenance.sealedStorageManifestSha256||
    Date.parse(body.authoredAt)<Date.parse(record.notBefore)||Date.parse(body.policy.expiresAt)>Date.parse(record.notAfter))throw Error('Independent synthetic authority unavailable or inconsistent');
}
// These are qualification inputs, not evidence-supplied queries. No credentials
// or permission grants are read. Permissions remain enforced by the caller.
export const syntheticConfigurationInventory = {
  tracekit_organizations:'id,owning_account_id',
  tracekit_business_contexts:'id,organization_id,account_id,status,fulfillment_type,metadata',
  commerce_provider_connections:'id,organization_id,account_id,provider,environment,status,external_account_id,capabilities,metadata',
  commerce_provider_accounts:'id,organization_id,connection_id,provider_account_external_id,status,metadata',
  commerce_order_lines:'id,organization_id,canonical_order_id,connection_id,provider_account_id,provider_product_id,evidence_id,source_line_key,quantity::text,currency,metadata',
  commerce_provider_products:'id,organization_id,connection_id,provider_account_id,provider_product_id,title,evidence_id,metadata',
  tracekit_product_cost_rules:'id::text,organization_id,platform,sku,product_name,package_quantity::text,package_cost::text,shipping_cost::text,shipping_basis,currency,is_active,allow_unit_fallback',
  commerce_sync_runs:'id,organization_id,connection_id,provider_account_id,status,records_failed,completed_at,metadata',
} as const;
export function syntheticConfigurationPath(table:keyof typeof syntheticConfigurationInventory, organizationId:string) {
  return `${table}?${table==='tracekit_organizations'?'id':'organization_id'}=eq.${encodeURIComponent(organizationId)}&select=${syntheticConfigurationInventory[table]}`;
}
export async function readSyntheticConfiguration(organizationId:string, all:(path:string)=>Promise<Row[]>) {
  const entries=await Promise.all(Object.keys(syntheticConfigurationInventory).map(async name=>{
    const table=name as keyof typeof syntheticConfigurationInventory;
    return [table,await all(syntheticConfigurationPath(table,organizationId))] as const;
  }));
  return Object.fromEntries(entries) as Record<keyof typeof syntheticConfigurationInventory,Row[]>;
}
export function syntheticConfigurationSeal(configuration:Record<string,Row[]>) {
  return Object.fromEntries(Object.entries(configuration).map(([table,rows])=>[table,{count:rows.length,sha256:financialInventoryDigest(rows)}]));
}
// Fixed projections: no evidence-supplied query, SQL, or financial calculation.
export const reconciliationInventory = {
  platform_orders:'id,organization_id,account_id,business_context_id,connection_id,provider_account_id,canonical_order_id,platform,provider_order_id,order_ts,gross_amount::text,currency,status,evidence_id,source_mapping_id,raw_json,raw,everflow_transaction_id',
  commerce_refund_events:'id,organization_id,connection_id,provider_account_id,canonical_order_id,provider_refund_id,provider_payment_id,amount::text,currency,occurred_at,evidence_id,source_mapping_id',
  conversions:'id,organization_id,connection_id,provider_account_id,canonical_order_id,source_event_id,parent_transaction_id,ledger_type,amount::text,currency,occurred_at,evidence_id,source_mapping_id,reconciliation_state,data_quality_state,idempotency_key,fee_type,event_source,meta',
  everflow_conversion_events:'id,organization_id,account_id,connection_id,provider_account_id,source_identity,conversion_id,order_id,offer_id,transaction_id,conversion_at,payout::text,currency,status,payload_hash,evidence_id',
  commerce_source_mappings:'id,organization_id,connection_id,provider_account_id,canonical_object_id,canonical_object_type,source_object_id,source_object_type,state,payload_hash',
  commerce_evidence_records:'id,organization_id,connection_id,provider_account_id,source_object_type,storage_reference,payload_hash,byte_size::text,deleted_at',
} as const;
export function stableFinancialJSON(value: any): string {
  if (Array.isArray(value)) return '['+value.map(stableFinancialJSON).join(',')+']';
  if (value && typeof value === 'object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stableFinancialJSON(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
export const financialInventoryDigest = (rows: readonly Row[]) => createHash('sha256')
  .update(stableFinancialJSON([...rows].sort((a,b)=>String(a.id).localeCompare(String(b.id))))).digest('hex');
export function financialInventoryPath(table: keyof typeof reconciliationInventory, scope: Row) {
  return `${table}?organization_id=eq.${encodeURIComponent(scope.organizationId)}&connection_id=eq.${encodeURIComponent(scope.connectionId)}`+
    `&provider_account_id=eq.${encodeURIComponent(scope.providerAccountId)}`+
    (table==='commerce_evidence_records'?`&source_object_type=neq.${reconciliationType}`:'')+
    `&select=${reconciliationInventory[table]}`;
}

/** Supplement immutable native adjustments only; never override a native parent. */
export function linkedPrincipalHistory(native: readonly PrincipalRow[], supplement: readonly PrincipalRow[]): PrincipalRow[] | null {
  if (!supplement.length) return [...native];
  const result: PrincipalRow[] = [];
  for (const row of native) {
    const matches = supplement.filter(link=>link.operation===row.operation && link.kind===row.kind &&
      link.canonical_order_id===row.canonical_order_id && link.connection_id===row.connection_id &&
      link.provider_account_id===row.provider_account_id && link.currency===row.currency);
    if (matches.length!==1 || addAmounts([matches[0].amount])!==addAmounts([row.amount]) ||
      Date.parse(matches[0].occurred_at)!==Date.parse(row.occurred_at) || row.parent && row.parent!==matches[0].parent) return null;
    result.push({...row,parent:row.parent ?? matches[0].parent});
  }
  // Supplemental captures are principal allocation evidence, never extra sales.
  result.push(...supplement.filter(row=>row.kind==='capture' && !native.some(item=>item.operation===row.operation)));
  if (supplement.some(row=>row.kind!=='capture' && !native.some(item=>item.operation===row.operation && item.kind===row.kind))) return null;
  return verifyPrincipalHistory(result)===null ? null : result;
}

export async function readRetainedFinancialReconciliation(input: {
  organizationId:string;accountId:string;connections:readonly Row[];accounts:readonly Row[];
  all:(path:string)=>Promise<Row[]>;store?:{getAuthorized:(input:{organizationId:string;storageReference:string})=>Promise<Uint8Array|null>};now:number;
  calculationConfiguration?:CalculationConfigurationCommitment;
  syntheticAuthority?:readonly SyntheticFinancialAuthority[];
}) {
  const windows:SourceWindow[]=[];
  const histories=new Map<string,PrincipalRow[]>();
  const checks:Array<()=>Promise<void>>=[];
  let sealedConfiguration:ReturnType<typeof readSyntheticConfiguration>|undefined;
  let configurationRecheckRegistered=false;
  const connectionFields=['id','organization_id','account_id','provider','environment'];
  const accountFields=['id','organization_id','connection_id'];
  const project=(rows:readonly Row[],fields:readonly string[])=>rows.map(row=>Object.fromEntries(fields.map(field=>[field,row[field] ?? null])));
  const connectionDigest=financialInventoryDigest(project(input.connections,connectionFields));
  const accountDigest=financialInventoryDigest(project(input.accounts,accountFields));
  const evidencePath=`commerce_evidence_records?organization_id=eq.${encodeURIComponent(input.organizationId)}`+
    `&source_object_type=eq.${reconciliationType}&deleted_at=is.null&select=id,organization_id,connection_id,provider_account_id,source_object_type,payload_hash,byte_size::text,storage_reference,observed_at,deleted_at`;
  const rows=await input.all(evidencePath);
  const scoped = rows.filter(row=>input.connections.some(connection=>connection.id===row.connection_id));
  if(scoped.length>64 || scoped.length>input.accounts.length || scoped.length && !input.store)throw Error('Reconciliation evidence unavailable');
  const seen=new Set<string>();
  for(const row of scoped) {
    const connection=input.connections.find(connection=>connection.id===row.connection_id);
    const account=input.accounts.find(account=>account.id===row.provider_account_id && account.connection_id===row.connection_id);
    const key=JSON.stringify([row.connection_id,row.provider_account_id]);
    if(row.organization_id!==input.organizationId || row.source_object_type!==reconciliationType || row.deleted_at!==null ||
      !account || seen.has(key) || connection?.environment!=='sandbox' || !/^[a-f0-9]{64}$/.test(row.payload_hash) ||
      row.storage_reference!==`commerce-evidence/${input.organizationId}/${row.connection_id}/${row.provider_account_id}/${reconciliationType}/${row.payload_hash}` ||
      !Number.isSafeInteger(Number(row.byte_size)) || Number(row.byte_size)<1 || Number(row.byte_size)>2_000_000)throw Error('Ambiguous reconciliation scope');
    seen.add(key);
    const bytes=await input.store!.getAuthorized({organizationId:input.organizationId,storageReference:row.storage_reference});
    if(!bytes || bytes.byteLength!==Number(row.byte_size) || createHash('sha256').update(bytes).digest('hex')!==row.payload_hash)throw Error('Retained reconciliation bytes changed');
    const body=JSON.parse(new TextDecoder().decode(bytes));
    const scope={organizationId:input.organizationId,accountId:input.accountId,connectionId:row.connection_id,providerAccountId:row.provider_account_id};
    if(![reconciliationType,sealedSyntheticSchema].includes(body.schema) || stableFinancialJSON(body.scope)!==stableFinancialJSON(scope) ||
      body.provenance?.kind!=='newly_authored_synthetic' || body.provenance?.historicalProviderRun!==false ||
      !/^[a-f0-9]{64}$/.test(body.provenance?.sealedNativeRowsSha256 ?? '') ||
      !/^[a-f0-9]{64}$/.test(body.provenance?.sealedStorageManifestSha256 ?? '') ||
      !Number.isFinite(Date.parse(body.authoredAt)) || Date.parse(body.authoredAt)>input.now ||
      Date.parse(body.authoredAt)!==Date.parse(row.observed_at) || body.inventoryVersion!==1 ||
      body.terminalInventory!==true || body.unresolvedWork!==0 || !Array.isArray(body.windows) || !Array.isArray(body.operations))throw Error('Invalid reconciliation provenance');
    if(body.schema===sealedSyntheticSchema) {
      const authored=Date.parse(body.authoredAt),expires=Date.parse(body.policy?.expiresAt);
      if(body.policy?.id!==sealedSyntheticPolicy || !Number.isFinite(expires) || expires<=authored ||
        expires-authored>maximumSyntheticValidityMs || input.now>=expires ||
        body.windows.some((marker:Row)=>Date.parse(marker.freshUntil)!==expires))throw Error('Invalid sealed synthetic validity');
      requireSyntheticAuthority(body,input.syntheticAuthority);
      if(!input.calculationConfiguration || calculationConfigurationTables.some(table=>
        stableFinancialJSON(input.calculationConfiguration![table])!==stableFinancialJSON(body.configuration?.[table])))throw Error('Calculation inputs do not match sealed configuration');
      const checkConfiguration=async(configuration:Awaited<ReturnType<typeof readSyntheticConfiguration>>)=>{
        if(stableFinancialJSON(syntheticConfigurationSeal(configuration))!==stableFinancialJSON(body.configuration))throw Error('Sealed synthetic configuration changed');
        const ownedConnections=configuration.commerce_provider_connections,ownedAccounts=configuration.commerce_provider_accounts;
        if(configuration.tracekit_organizations.length!==1 || configuration.tracekit_organizations[0].id!==input.organizationId ||
          configuration.tracekit_organizations[0].owning_account_id!==input.accountId ||
          Object.entries(configuration).some(([table,items])=>table!=='tracekit_organizations' && items.some(item=>item.organization_id!==input.organizationId)) ||
          ownedConnections.some(item=>item.account_id!==input.accountId || item.environment!=='sandbox' || !['disabled','revoked'].includes(item.status)) ||
          ownedAccounts.some(item=>item.status!=='disabled' || !ownedConnections.some(connection=>connection.id===item.connection_id)) ||
          financialInventoryDigest(project(ownedConnections,connectionFields))!==connectionDigest ||
          financialInventoryDigest(project(ownedAccounts,accountFields))!==accountDigest ||
          configuration.tracekit_business_contexts.some(item=>item.account_id!==input.accountId))throw Error('Sealed synthetic ownership or isolation changed');
      };
      // Share the initial inventory within this read only. Every v2 body must
      // match it, and revalidation always performs a new authoritative read.
      sealedConfiguration??=readSyntheticConfiguration(input.organizationId,input.all);
      await checkConfiguration(await sealedConfiguration);
      if(!configurationRecheckRegistered) {
        checks.push(async()=>checkConfiguration(await readSyntheticConfiguration(input.organizationId,input.all)));
        configurationRecheckRegistered=true;
      }
    }
    const inventory:Record<string,Row[]>={};
    const check=async()=>{
      const results=await Promise.allSettled((Object.keys(reconciliationInventory) as Array<keyof typeof reconciliationInventory>).map(async table=>{
        const actual=await input.all(financialInventoryPath(table,scope));
        if(actual.some(item=>item.organization_id!==scope.organizationId || item.connection_id!==scope.connectionId ||
          item.provider_account_id!==scope.providerAccountId || Object.hasOwn(item,'account_id') && item.account_id!==scope.accountId) || actual.length!==body.inventory?.[table]?.count ||
          financialInventoryDigest(actual)!==body.inventory[table].sha256)throw Error('Reconciliation inventory changed');
        inventory[table]=actual;
      }));
      for(const result of results)if(result.status==='rejected')throw result.reason;
    };
    await check();checks.push(check);
    const streams=new Set<string>();
    const supported=connection.provider==='everflow'?['affiliate_obligations']:['sales','refunds','disputes','processing_fees'];
    for(const marker of body.windows) {
      if(!supported.includes(marker.stream) || streams.has(marker.stream))throw Error('Ambiguous reconciliation stream');
      streams.add(marker.stream);
      // A sealed, completely enumerated authored inventory is a terminal source,
      // not a fabricated provider ingestion run or an updated-at cursor.
      const window=sourceWindow({status:'completed',records_failed:0,completed_at:body.authoredAt,
        connection_id:scope.connectionId,provider_account_id:scope.providerAccountId,
        metadata:{financial_source_window_v1:{...marker,terminalPaging:body.terminalInventory,persistenceComplete:true,unresolvedWork:0}}});
      if(!window)throw Error('Invalid reconciliation recognition window');
      windows.push(window);
    }
    if(streams.size!==supported.length)throw Error('Incomplete reconciliation streams');
    const nativeAdjustments=[...inventory.commerce_refund_events.map(event=>({event,kind:'refund',operation:event.provider_refund_id,parent:event.provider_payment_id})),
      ...inventory.conversions.filter(event=>['chargeback','chargeback_reversal'].includes(event.ledger_type)).map(event=>({event,
        kind:event.ledger_type==='chargeback'?'dispute':'reversal',operation:event.source_event_id,parent:event.parent_transaction_id}))];
    const operationKeys=new Set<string>();
    for(const operation of body.operations) {
      if(operationKeys.has(operation.operation) || operation.connection_id!==scope.connectionId || operation.provider_account_id!==scope.providerAccountId ||
        !operation.operation || !operation.canonical_order_id || !['capture','refund','dispute','reversal'].includes(operation.kind))throw Error('Ambiguous operation link');
      operationKeys.add(operation.operation);
      if(operation.kind==='capture') {
        const orders=inventory.platform_orders.filter(order=>order.canonical_order_id===operation.canonical_order_id);
        if(orders.length!==1 || orders[0].currency!==operation.currency || addAmounts([orders[0].gross_amount])!==addAmounts([operation.amount]) ||
          Date.parse(orders[0].order_ts)!==Date.parse(operation.occurred_at) || operation.parent ||
          orders[0].raw_json?.is_test===true || orders[0].raw_json?.test===true || /cancel|void/i.test(orders[0].status ?? ''))throw Error('Capture design does not match owned sale');
      } else {
        const matches=nativeAdjustments.filter(item=>item.event.id===operation.nativeEventId && item.kind===operation.kind && item.operation===operation.operation);
        const event=matches[0]?.event;
        if(matches.length!==1 || event.canonical_order_id!==operation.canonical_order_id || event.currency!==operation.currency ||
          Date.parse(event.occurred_at)!==Date.parse(operation.occurred_at) || addAmounts([String(event.amount).replace(/^-/,'')])!==addAmounts([operation.amount]) ||
          matches[0].parent && matches[0].parent!==operation.parent)throw Error('Immutable adjustment disagrees with operation link');
      }
      const history=histories.get(operation.canonical_order_id) ?? [];
      history.push(operation);histories.set(operation.canonical_order_id,history);
    }
    if(nativeAdjustments.some(item=>body.operations.filter((operation:Row)=>operation.kind===item.kind && operation.nativeEventId===item.event.id).length!==1))throw Error('Unallocated native principal');
  }
  for(const history of histories.values())if(history.filter(row=>row.kind==='capture').length!==1 || verifyPrincipalHistory(history)===null)throw Error('Overlapping or unlinked principal');
  return {windows,histories,revalidate:async()=>{
    if(scoped.length) {
      const configuration=await Promise.allSettled([
        input.all(`commerce_provider_connections?organization_id=eq.${encodeURIComponent(input.organizationId)}&account_id=eq.${encodeURIComponent(input.accountId)}&select=${connectionFields.join(',')}`),
        input.all(`commerce_provider_accounts?organization_id=eq.${encodeURIComponent(input.organizationId)}&select=${accountFields.join(',')}`),
      ]);
      for(const result of configuration)if(result.status==='rejected')throw result.reason;
      const [connections,accounts]=configuration as [PromiseFulfilledResult<Row[]>,PromiseFulfilledResult<Row[]>];
      if(financialInventoryDigest(project(connections.value,connectionFields))!==connectionDigest ||
        financialInventoryDigest(project(accounts.value,accountFields))!==accountDigest)throw Error('Configured financial emitters changed');
    }
    const current=(await input.all(evidencePath)).filter(row=>input.connections.some(connection=>connection.id===row.connection_id));
    if(financialInventoryDigest(current)!==financialInventoryDigest(scoped))throw Error('Reconciliation evidence superseded');
    for(let offset=0;offset<scoped.length;offset+=4) {
      const results=await Promise.allSettled(scoped.slice(offset,offset+4).map(async row=>{
        const bytes=await input.store!.getAuthorized({organizationId:input.organizationId,storageReference:row.storage_reference});
        if(!bytes || bytes.byteLength!==Number(row.byte_size) || createHash('sha256').update(bytes).digest('hex')!==row.payload_hash)throw Error('Reconciliation bytes changed');
      }));
      for(const result of results)if(result.status==='rejected')throw result.reason;
    }
    for(let offset=0;offset<checks.length;offset+=4) {
      const results=await Promise.allSettled(checks.slice(offset,offset+4).map(check=>check()));
      for(const result of results)if(result.status==='rejected')throw result.reason;
    }
  }};
}
