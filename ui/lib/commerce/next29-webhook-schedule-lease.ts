import { randomUUID } from "node:crypto";

type Row = Record<string, unknown>;
type Request = (path:string,init?:RequestInit)=>Promise<Row[]>;
type Scope = {organizationId:string;connectionId:string;providerAccountId:string};
const leaseFields = ["lease_owner","lease_expires_at","lease_heartbeat_at"] as const;
/** Share the existing Orders schedule lease; never advance its import cursor. */
export async function claimNext29WebhookOrderLease(request:Request,scope:Scope) {
  const filter=`organization_id=eq.${encodeURIComponent(scope.organizationId)}&connection_id=eq.${encodeURIComponent(scope.connectionId)}&provider_account_id=eq.${encodeURIComponent(scope.providerAccountId)}`;
  const rows=await request(`commerce_sync_schedules?${filter}&resource=eq.next29_orders&select=id,enabled,activation_state,sync_frequency&limit=2`);
  if(rows.length!==1 || rows[0].enabled!==true || rows[0].activation_state!=="enabled" || rows[0].sync_frequency==="manual") throw new Error("29Next webhook order schedule is unavailable.");
  const id=String(rows[0].id),owner=`next29-webhook:${randomUUID()}`;
  const claimed=await request("rpc/claim_next29_webhook_order_schedule",{method:"POST",body:JSON.stringify({p_schedule_id:id,p_organization_id:scope.organizationId,p_connection_id:scope.connectionId,p_provider_account_id:scope.providerAccountId,p_lease_owner:owner})});
  if(claimed.length!==1)throw new Error("29Next webhook order schedule is busy or unavailable.");
  const row=claimed[0];
  if(row.id!==id || row.organization_id!==scope.organizationId || row.connection_id!==scope.connectionId || row.provider_account_id!==scope.providerAccountId || row.resource!=="next29_orders" || row.enabled!==true || row.activation_state!=="enabled" || row.lease_owner!==owner)throw new Error("29Next webhook order schedule identity mismatch.");
  return async()=>{
    const released=await request(`commerce_sync_schedules?${filter}&id=eq.${encodeURIComponent(id)}&lease_owner=eq.${encodeURIComponent(owner)}&select=id,lease_owner,lease_expires_at,lease_heartbeat_at`,{method:"PATCH",body:JSON.stringify(Object.fromEntries(leaseFields.map(k=>[k,null])))});
    if(released.length!==1 || released[0].id!==id || leaseFields.some(k=>released[0][k]!==null))throw new Error("29Next webhook order schedule release was not confirmed.");
  };
}
