import 'server-only';
import { adminSupportReadKey, adminSupportReadStillCurrent } from '@/lib/identity/admin-support-read';
import { resolveApplicationSession } from '@/lib/identity/application-session';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { readOrderProfitability } from '@/lib/product-costs/order-profitability';

/** Canonical UUID only. Never resolve a bare provider order number across accounts. */
export async function GET(request: Request, { params }: { params: Promise<{id:string}> }) {
  const hidden = () => Response.json({error:'The requested resource is unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const {id} = await params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return hidden();
  const url = new URL(request.url);
  if (Array.from(url.searchParams.keys()).some(k=>k!=='from'&&k!=='to') || url.searchParams.getAll('from').length!==1 || url.searchParams.getAll('to').length!==1) return hidden();
  try {
    const resolution = await resolveApplicationSession();
    if(resolution.kind!=='authenticated' || !resolution.session) return hidden();
    const supportKey = adminSupportReadKey(resolution.session);
    const result = await readOrderProfitability(resolution.session,url.searchParams.get('from')!,url.searchParams.get('to')!,{request:commercePersistenceRequest,count:commercePersistenceCount});
    if(result.status!=='available') return hidden();
    const orders = result.orders.filter(o=>o.orderId===id);
    if(orders.length!==1) return hidden();
    if(supportKey && !(await adminSupportReadStillCurrent(supportKey,resolveApplicationSession))) return hidden();
    return Response.json({ok:true,scope:result.scope,order:orders[0],coverage:result.coverage},{headers:{'Cache-Control':'no-store'}});
  } catch { return hidden(); }
}
