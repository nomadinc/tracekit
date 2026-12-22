import { assertExplorerReadBody, type ExplorerReadMode } from "../../shared/explorer-read-scope.ts";
import { resolveEffectivePermissions } from "../../ui/lib/identity/persistent-authorization.ts";
import type { Permission } from "../../ui/lib/identity/permissions.ts";
export type ExplorerCoreScope = { organization_id: string; business_context_id: string | null; workspace_id: string; scope_mode?: ExplorerReadMode };
const denied=()=>Error("Explorer scope unavailable");
export async function resolveExplorerCoreScope(db:any, params:URLSearchParams, permission:Permission="customers.view"):Promise<ExplorerCoreScope> {
  for(const key of ["organization_id","workspace_id"])if(params.getAll(key).length!==1)throw denied();
  if(params.getAll("scope_mode").length>1)throw denied();
  const organization_id=params.get("organization_id")||"",mode=params.get("scope_mode")||"business_context";
  if(!organization_id)throw denied();
  if(mode==="legacy_organization") {
    if(params.get("workspace_id")!==organization_id || params.has("business_context_id") || params.getAll("scope_membership_id").length!==1 || params.getAll("scope_user_id").length!==1)throw denied();
    const memberId=params.get("scope_membership_id"),userId=params.get("scope_user_id");
    const m=await db.from("tracekit_memberships").select("id,user_id,organization_id,account_id,role_id,status,effective_from,effective_until").eq("id",memberId).eq("user_id",userId).eq("organization_id",organization_id).limit(2);
    if(m.error||m.data?.length!==1)throw denied();const member=m.data[0];
    if(member.id!==memberId||member.user_id!==userId||member.organization_id!==organization_id)throw denied();
    const [users,roles,overrides,orgs]=await Promise.all([
      db.from("tracekit_users").select("id,status").eq("id",userId).eq("status","active").limit(2),
      db.from("tracekit_roles").select("id,role_key").eq("id",member.role_id).limit(2),
      db.from("tracekit_permission_overrides").select("capability,effect,organization_id,resource_type,resource_id").eq("membership_id",memberId),
      db.from("tracekit_organizations").select("id,status").eq("id",organization_id).eq("status","active").limit(2)
    ]);
    if(users.error||users.data?.length!==1||roles.error||roles.data?.length!==1||overrides.error||!Array.isArray(overrides.data)||orgs.error||orgs.data?.length!==1)throw denied();
    if(users.data[0].id!==userId||users.data[0].status!=="active"||roles.data[0].id!==member.role_id||orgs.data[0].id!==organization_id||orgs.data[0].status!=="active")throw denied();
    const applicable=overrides.data.filter((o:any)=>o.organization_id==null||o.organization_id===organization_id);
    if(applicable.some((o:any)=>o.capability===permission&&(o.effect==="deny"||o.resource_type!=null||o.resource_id!=null)))throw denied();
    const permissions=resolveEffectivePermissions({id:member.id,userId:member.user_id,organizationId:member.organization_id,accountId:member.account_id,role:roles.data[0].role_key,status:member.status,effectiveFrom:member.effective_from,effectiveUntil:member.effective_until},applicable.map((o:any)=>({...o,organizationId:o.organization_id,resourceType:o.resource_type,resourceId:o.resource_id})));
    if(!permissions.has(permission))throw denied();
    return {organization_id,workspace_id:organization_id,business_context_id:null,scope_mode:"legacy_organization"};
  }
  if(mode!=="business_context"||params.getAll("business_context_id").length!==1||params.has("scope_membership_id")||params.has("scope_user_id"))throw denied();
  const business_context_id=params.get("business_context_id")||"";
  if(!business_context_id||params.get("workspace_id")!==business_context_id)throw denied();
  const {data,error}=await db.from("tracekit_business_contexts").select("id,organization_id,status").eq("id",business_context_id).eq("organization_id",organization_id).eq("status","active").limit(2);
  if(error||data?.length!==1||data[0].id!==business_context_id||data[0].organization_id!==organization_id||data[0].status!=="active")throw denied();
  return {organization_id,business_context_id,workspace_id:business_context_id};
}
export function assertExplorerCoreResult(body:any,scope:ExplorerCoreScope) {
 return assertExplorerReadBody(body,{organizationId:scope.organization_id,businessContextId:scope.business_context_id,mode:scope.scope_mode});
}
