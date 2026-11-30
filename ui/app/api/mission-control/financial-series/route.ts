import 'server-only';
import { resolveApplicationSession } from '@/lib/identity/application-session';
import { profitabilityOwnerKey } from '@/lib/product-costs/profitability-owner';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { readFinancialSeries } from '@/lib/mission-control/financial-series';
import { isMissionControlScopeDenied, missionControlPortfolioSnapshot, requireMissionControlFinancialAccess, requireMissionControlPortfolio, revalidateMissionControlPortfolio } from '@/lib/mission-control/persistent-context';
import { missionControlAggregateWindow } from '@/lib/mission-control/aggregate-window';
import { ReportingTiming } from '@/lib/mission-control/reporting-timing';
import { SupabaseCommerceEvidenceStore } from '@/lib/commerce/supabase-evidence-store-core';

export async function GET(request:Request){
  const timing=new ReportingTiming();
  const hidden=()=>Response.json({error:'The requested resource is unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const url=new URL(request.url),p=url.searchParams;
  const keys=['from','to','mode','granularity','platform','request_id'];
  if(Array.from(p.keys()).some(k=>!keys.includes(k))||keys.some(k=>p.getAll(k).length!==1)||!keys.every(k=>p.get(k))||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.get('request_id')!))return hidden();
  const mode=p.get('mode'),granularity=p.get('granularity');
  const platform=p.get('platform');
  if((mode!=='business_context'&&mode!=='authorized_organization_portfolio')||(granularity!=='day'&&granularity!=='hour')||(platform!=='next29'&&platform!=='shopify'&&platform!=='all'))return hidden();
  let boundOwnerKey:string|null=null;
  try{
    const resolved=await timing.measure('session_wall',resolveApplicationSession);if(resolved.kind!=='authenticated')return hidden();
    const ownerKey=profitabilityOwnerKey(resolved.legacySession);if(!ownerKey)return hidden();
    boundOwnerKey=ownerKey;
    if(!requireMissionControlFinancialAccess(resolved.session,mode).full){
      const now=Date.now(), end=Date.parse(p.get('to')!);
      if(!Number.isFinite(end) || end>now || now-end>=3605000)return hidden();
      if(![1,7,30,90].some(days=>{
        const window=missionControlAggregateWindow(new Date(end),days);
        return window.from===p.get('from') && window.to===p.get('to') && granularity===(days===1?'hour':'day');
      }))return hidden();
    }
    const tables=new Set(['tracekit_business_contexts','commerce_provider_connections','commerce_provider_accounts','platform_orders','commerce_refund_events','conversions','commerce_source_mappings','everflow_conversion_events','commerce_evidence_records','commerce_order_lines','commerce_provider_products','tracekit_product_cost_rules']);
    const stage=(path:string)=>{const table=path.split('?')[0];return tables.has(table)?table:'other';};
    const store=new SupabaseCommerceEvidenceStore();
    const persistence={
      request:(path:string,init?:RequestInit)=>timing.measure(`db_${stage(path)}`,()=>commercePersistenceRequest(path,init)),
      count:(path:string)=>timing.measure(`count_${stage(path)}`,()=>commercePersistenceCount(path)),
      evidenceStore:{getAuthorized:(input:Parameters<typeof store.getAuthorized>[0])=>timing.measure('retained_storage_sum',()=>store.getAuthorized(input))},
      measureStage:<T,>(name:string,read:()=>Promise<T>)=>timing.measure(name,read),
    };
    const receiptConfig = process.env.TRACEKIT_COMMERCE_PROFIT_RECEIPTS;
    const financePersistence = receiptConfig ? {
      ...persistence,
      commerceProfitReceipts: (await import('@/lib/mission-control/commerce-profit')).configuredCommerceProfitReceipts(
        receiptConfig, process.env.TRACEKIT_COMMERCE_PROFIT_RECEIPTS_SHA256,
      ),
    } : persistence;
    const portfolio=mode==='authorized_organization_portfolio' ? missionControlPortfolioSnapshot(resolved.session) : null;
    const result=await timing.measure('report_wall',()=>readFinancialSeries(resolved.session,{from:p.get('from')!,to:p.get('to')!,mode,granularity,platform,canonicalReporting:true},financePersistence));
    if(portfolio!==null)await timing.measure('revalidation_wall',()=>revalidateMissionControlPortfolio(portfolio,resolveApplicationSession,persistence));
    return Response.json({ok:true,ownerKey,requestId:p.get('request_id'),result},{headers:{'Cache-Control':'no-store','Server-Timing':timing.header()}});
  }catch(error){
    // Only an explicit denial can revoke a client scope. Transport, incomplete
    // reads and other report failures retain ordinary manual-retry behavior.
    if(!boundOwnerKey||!isMissionControlScopeDenied(error))return hidden();
    try{
      const current=await resolveApplicationSession();
      if(current.kind!=='authenticated'||profitabilityOwnerKey(current.legacySession)!==boundOwnerKey)return hidden();
      let workspace=false,portfolio=false;
      try{requireMissionControlFinancialAccess(current.session,'business_context');workspace=true;}
      catch(denial){if(!isMissionControlScopeDenied(denial))return hidden();}
      try{
        requireMissionControlFinancialAccess(current.session,'authorized_organization_portfolio');
        await requireMissionControlPortfolio(current.session,current.session.activeOrganization!.id,{request:commercePersistenceRequest,count:commercePersistenceCount});
        portfolio=true;
      }catch(denial){if(!isMissionControlScopeDenied(denial))return hidden();}
      if(mode==='business_context'?workspace:portfolio)return hidden();
      return Response.json({ok:false,code:'financial_scope_denied',ownerKey:boundOwnerKey,requestId:p.get('request_id'),authorization:{workspace,portfolio}},{status:403,headers:{'Cache-Control':'no-store'}});
    }catch{return hidden();}
  }
}
