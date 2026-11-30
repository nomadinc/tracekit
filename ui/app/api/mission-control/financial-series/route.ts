import 'server-only';
import { resolveApplicationSession } from '@/lib/identity/application-session';
import { profitabilityOwnerKey } from '@/lib/product-costs/profitability-owner';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { readFinancialSeries } from '@/lib/mission-control/financial-series';
import { missionControlPortfolioSnapshot, requireMissionControlFinancialAccess, revalidateMissionControlPortfolio } from '@/lib/mission-control/persistent-context';
import { missionControlAggregateWindow } from '@/lib/mission-control/aggregate-window';

export async function GET(request:Request){
  const hidden=()=>Response.json({error:'The requested resource is unavailable.'},{status:404,headers:{'Cache-Control':'no-store'}});
  const url=new URL(request.url),p=url.searchParams;
  const keys=['from','to','mode','granularity','platform','request_id'];
  if(Array.from(p.keys()).some(k=>!keys.includes(k))||keys.some(k=>p.getAll(k).length!==1)||!keys.every(k=>p.get(k))||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.get('request_id')!))return hidden();
  const mode=p.get('mode'),granularity=p.get('granularity');
  const platform=p.get('platform');
  if((mode!=='business_context'&&mode!=='authorized_organization_portfolio')||(granularity!=='day'&&granularity!=='hour')||(platform!=='next29'&&platform!=='shopify'&&platform!=='all'))return hidden();
  try{
    const resolved=await resolveApplicationSession();if(resolved.kind!=='authenticated')return hidden();
    const ownerKey=profitabilityOwnerKey(resolved.legacySession);if(!ownerKey)return hidden();
    if(!requireMissionControlFinancialAccess(resolved.session,mode).full){
      const now=Date.now(), end=Date.parse(p.get('to')!);
      if(!Number.isFinite(end) || end>now || now-end>=3605000)return hidden();
      if(![1,7,30,90].some(days=>{
        const window=missionControlAggregateWindow(new Date(end),days);
        return window.from===p.get('from') && window.to===p.get('to') && granularity===(days===1?'hour':'day');
      }))return hidden();
    }
    const persistence={request:commercePersistenceRequest,count:commercePersistenceCount};
    const portfolio=mode==='authorized_organization_portfolio' ? missionControlPortfolioSnapshot(resolved.session) : null;
    const result=await readFinancialSeries(resolved.session,{from:p.get('from')!,to:p.get('to')!,mode,granularity,platform,canonicalReporting:true},persistence);
    if(portfolio!==null)await revalidateMissionControlPortfolio(portfolio,resolveApplicationSession,persistence);
    return Response.json({ok:true,ownerKey,requestId:p.get('request_id'),result},{headers:{'Cache-Control':'no-store'}});
  }catch{return hidden();}
}
