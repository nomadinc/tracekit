import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const targets = value => JSON.stringify(Object.entries(value || {}).sort(([a],[b])=>a.localeCompare(b)));
const coverage = accounts => JSON.stringify(accounts.map(a=>JSON.stringify([a.organizationId,a.businessContextId])).sort());
function immutableTargets(value) {
 return value && Object.keys(value).length===3 &&
  /^dpl_[A-Za-z0-9]{20,64}$/.test(value.ui || '') &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.core || '') &&
  /^sha256:[a-f0-9]{64}$/.test(value.schema || '');
}
const selection = value => JSON.stringify([value?.from,value?.to,value?.currency,value?.provider,value?.mode]);
/** Validates a bounded release receipt. This does not manufacture or authenticate
 * client-session evidence: an independent reviewer must inspect the bound private
 * evidence, and owner/provider approval remains required. */
export function validateAcceptance(receipt, { phase, source, now = Date.now(), pre } = {}) {
 const require = (condition, reason) => { if (!condition) throw Error(reason); };
 require(['pre','post'].includes(phase),'Invalid acceptance phase');
 require(/^[a-f0-9]{40}$/.test(source || ''),'Exact source commit required');
 require(receipt?.version === 1 && receipt.phase === phase && receipt.source === source,'Receipt/source/phase mismatch');
 require(receipt.disposition === 'PASS' && receipt.externalServices === 'AVAILABLE','Release acceptance BLOCKED or failed');
 const observed = Date.parse(receipt.observedAt);
 require(Number.isFinite(observed) && observed <= now + 60000 && now - observed <= 1800000,'Acceptance evidence missing or stale');
 require(digest(receipt.independentReviewReceiptSha256),'Independent review evidence required');
 require(immutableTargets(receipt.targets),'Complete exact immutable UI deployment ID, Core version ID and schema manifest SHA-256 required; aliases are not identities');
 const s=receipt.selection;
 require(s && Date.parse(s.from)<Date.parse(s.to) && /^[A-Z]{3}$/.test(s.currency) && ['next29','shopify','all'].includes(s.provider) && ['business_context','authorized_organization_portfolio'].includes(s.mode),'Exact reporting selection required');
 require(Array.isArray(receipt.accounts) && receipt.accounts.length>=2,'Two actual authorized client accounts required');
 require(new Set(receipt.accounts.map(a=>a.organizationId)).size>=2,'Distinct account controls required');
 require(new Set(receipt.accounts.map(a=>JSON.stringify([a.organizationId,a.businessContextId]))).size===receipt.accounts.length,'Duplicate account/context coverage');
 const checks=['missionControlQualifiedData','customersList','customerDetails','ordersList','orderDetails','navigation','financialScopeReconciled','explicitDenialsPreserved','tenantIsolation','ingestionCompatible'];
 for(const account of receipt.accounts){
  require(account.sessionKind==='actual_client' && account.organizationId && account.businessContextId,'Actual client membership/context required; administrator support is insufficient');
  require(account.qualifiedMetricCount>0,'Page shell or HTTP 200 is insufficient');
  require(selection(account.selection)===selection(s),'Identical reporting selections required');
  require(checks.every(check=>account.checks?.[check]===true),'Client acceptance incomplete');
  require(['clientSessionReceiptSha256','reportResponseReceiptSha256','inventoryReceiptSha256','permissionReceiptSha256'].every(k=>digest(account[k])),'Bound private client evidence required');
 }
 if(phase==='post'){
  require(pre,'Pre-promotion receipt required for comparison');
  validateAcceptance(pre,{phase:'pre',source,now:Date.parse(pre.observedAt)});
  require(selection(receipt.selection)===selection(pre.selection),'Post-promotion filters differ');
  require(targets(receipt.targets)===targets(pre.targets),'Live deployment differs from accepted candidate');
  require(coverage(receipt.accounts)===coverage(pre.accounts),'Post-promotion account/context coverage differs');
  require(observed>=Date.parse(receipt.promotedAt) && Date.parse(receipt.promotedAt)>=Date.parse(pre.observedAt),'Post evidence must follow actual promotion');
  require(receipt.normalIngestion==='PASS' && digest(receipt.naturalIngestionReceiptSha256),'Natural ingestion evidence required');
  for(const account of receipt.accounts){
   const previous=pre.accounts.find(a=>a.organizationId===account.organizationId && a.businessContextId===account.businessContextId);
   require(previous,'Post-promotion account/context differs');
   require(['MATCH','EXPLAINED_DATA_ADVANCE'].includes(account.comparison?.disposition) && digest(account.comparison?.evidenceSha256),'Scoped before/after reconciliation required; natural data advance is not a regression');
  }
 }
 return {disposition:'PASS',phase,source,accounts:receipt.accounts.length,providerActivationAuthorized:false};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=Object.fromEntries(process.argv.slice(2).reduce((a,v,i,all)=>i%2===0?[...a,[v,all[i+1]]]:a,[]));
  const phase=args['--phase'];
  const receipt=args['--receipt']?JSON.parse(readFileSync(args['--receipt'],'utf8')):JSON.parse(process.env.TRACEKIT_RELEASE_ACCEPTANCE || 'null');
  const pre=args['--pre']?JSON.parse(readFileSync(args['--pre'],'utf8')):undefined;
  console.log(JSON.stringify(validateAcceptance(receipt,{phase,source:args['--source'],pre})));
 }catch(error){console.error(JSON.stringify({disposition:'BLOCKED',reason:error.message}));process.exitCode=1;}
}
