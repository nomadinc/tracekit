import type { TraceKitSessionContext } from '../identity/persistent-types';
import { requirePlatformAdmin } from './admin-policy';
type Row=Record<string,unknown>;
export type FinancialReaderState=Array<{id:string;effect:'allow'|'deny';organizationId:string|null;resourceType:string|null;resourceId:string|null;managed:boolean}>;
export type FinancialReaderRequest={action:'order-financial-reader';operation:'inspect'|'grant'|'revoke';accountId:string;organizationId:string;membershipId:string;operationId?:string;expectedCapabilityState?:FinancialReaderState;reason?:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function validateFinancialReaderRequest(body:Row):FinancialReaderRequest{
  const inspect=body.operation==='inspect',allowed=inspect?['action','operation','accountId','organizationId','membershipId','operationId']:['action','operation','accountId','organizationId','membershipId','operationId','expectedCapabilityState','reason'];
  if(body.action!=='order-financial-reader'||!['inspect','grant','revoke'].includes(String(body.operation))||Object.keys(body).some(k=>!allowed.includes(k))||!uuid(body.accountId)||!uuid(body.organizationId)||!uuid(body.membershipId))throw Error('Invalid permission request');
  if(inspect&&body.operationId!==undefined&&!uuid(body.operationId))throw Error('Invalid operation identity');
  if(!inspect){if(!uuid(body.operationId)||typeof body.reason!=='string'||body.reason.trim().length<1||body.reason.trim().length>300||!Array.isArray(body.expectedCapabilityState)||body.expectedCapabilityState.length>100)throw Error('Invalid permission request');
    const seen=new Set<string>();for(const s of body.expectedCapabilityState){if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).sort().join(',')!=='effect,id,managed,organizationId,resourceId,resourceType'||!uuid(s.id)||seen.has(s.id)||!['allow','deny'].includes(s.effect)||typeof s.managed!=='boolean'||s.organizationId!==null&&!uuid(s.organizationId)||s.resourceType!==null&&typeof s.resourceType!=='string'||s.resourceId!==null&&typeof s.resourceId!=='string')throw Error('Invalid state');seen.add(s.id);}}
  return body as FinancialReaderRequest;
}
export async function manageOrderFinancialReader(session:TraceKitSessionContext,body:Row,ports:{assertCurrent:(s:TraceKitSessionContext,p:'users.manage_permissions')=>Promise<void>;request:(path:string,init:RequestInit)=>Promise<Row[]>}){
  requirePlatformAdmin(session,'users.manage_permissions');
  await ports.assertCurrent(session,'users.manage_permissions');
  const input=validateFinancialReaderRequest(body);
  const result=await ports.request('rpc/ws001_set_order_financial_reader',{method:'POST',body:JSON.stringify({p_actor:session.user.id,p_identity:session.externalWorkosUserId,p_correlation:session.correlationId,p_account:input.accountId,p_org:input.organizationId,p_membership:input.membershipId,p_operation:input.operation,p_operation_id:input.operationId??null,p_expected_state:input.expectedCapabilityState??null,p_reason:input.reason?.trim()??null})});
  if(result.length!==1||result[0].ok!==true)throw Error('Permission result not acknowledged');
  const r=result[0];if(input.operation==='inspect'){if(r.accountId!==input.accountId||r.organizationId!==input.organizationId||r.membershipId!==input.membershipId||r.capability!=='orders.view_financials'||!Array.isArray(r.state)||typeof r.grantBlocked!=='boolean')throw Error('Invalid permission state');}
  else if(r.operationId!==input.operationId||!uuid(r.auditId)||typeof r.replayed!=='boolean'||typeof r.changed!=='boolean'||r.affectedRows!==(r.changed?1:0)||!Array.isArray(r.before)||!Array.isArray(r.after)||!Array.isArray(r.currentState))throw Error('Audit receipt not acknowledged');
  return r;
}
