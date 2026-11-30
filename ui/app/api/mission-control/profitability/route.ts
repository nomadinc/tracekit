import 'server-only';
import { resolveApplicationSession } from '@/lib/identity/application-session';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { readMissionControlProfitability } from '@/lib/product-costs/order-profitability';
import { profitabilityOwnerKey } from '@/lib/product-costs/profitability-owner';

/** Read only. request_id binds the client request, never grants authority. */
export async function GET(request: Request) {
  const hidden = () => Response.json({error:'The requested resource is unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const url = new URL(request.url), ids = url.searchParams.getAll('request_id');
  if(Array.from(url.searchParams.keys()).some(k=>k!=='request_id') || ids.length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ids[0])) return hidden();
  try {
    const resolution = await resolveApplicationSession();
    if(resolution.kind !== 'authenticated') return hidden();
    const ownerKey = profitabilityOwnerKey(resolution.legacySession);
    if(!ownerKey) return hidden();
    const to = new Date(), from = new Date(to);from.setUTCDate(from.getUTCDate()-29);from.setUTCHours(0,0,0,0);
    const result = await readMissionControlProfitability(resolution.session,from.toISOString(),to.toISOString(),{request:commercePersistenceRequest,count:commercePersistenceCount});
    return Response.json({ok:true,ownerKey,requestId:ids[0],result},{headers:{'Cache-Control':'no-store'}});
  } catch { return hidden(); }
}
