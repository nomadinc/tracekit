import {authorizePaymentContext,type PaymentRequest} from './payment-service';
import type {TraceKitSessionContext} from '../identity/persistent-types';
type Row=Record<string,unknown>;
/** Filter shared payment connections before disclosing labels/status or reading
 * dependent credentials, evidence and summary rows. Legacy connector behavior
 * is unchanged; shared payment accounts have one exact context binding. */
export async function scopedPaymentConnections(session:TraceKitSessionContext,rows:Row[],request:PaymentRequest):Promise<Row[]> {
 const result:Row[]=[];
 for(const row of rows){
  const metadata=row.metadata as Record<string,unknown>|undefined;
  if(String(metadata?.payment_onboarding_version)!=="1"){result.push(row);continue}
  if(!session.activeOrganization||row.organization_id!==session.activeOrganization.id||row.account_id!==session.activeAccount.id)continue;
  const accounts=await request(`commerce_provider_accounts?organization_id=eq.${encodeURIComponent(session.activeOrganization.id)}&connection_id=eq.${encodeURIComponent(String(row.id))}&select=id,organization_id,connection_id,metadata&limit=2`);
  if(accounts.length!==1||accounts[0].organization_id!==row.organization_id||accounts[0].connection_id!==row.id)continue;
  const context=(accounts[0].metadata as Record<string,unknown>|undefined)?.payment_context_id;
  if(typeof context!=='string'||!context)continue;
  try{const scope=authorizePaymentContext(session,context);if(scope.accountId!==row.account_id)continue}catch{continue}
  result.push(row);
 }
 return result;
}
