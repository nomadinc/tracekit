'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { displayDate, displayMoney, displayObservedCoverage } from './display-format';
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Banknote, CircleDollarSign, HandCoins, Receipt, RotateCcw } from 'lucide-react';
import { useIdentity } from '@/components/identity/identity-provider';
import { profitabilityOwnerKey } from '@/lib/product-costs/profitability-owner';
import { financialReportingWindow } from '@/lib/mission-control/reporting-window';
import type { FinancialSeries, MetricId } from '@/lib/mission-control/financial-series';
type MetricDisplay = [MetricId, string, string];
const sales: MetricDisplay = ['observed_order_value', 'Sales', '#60a5fa'];
const profit: MetricDisplay = ['net_profit', 'Net Profit', '#4ade80'];
const fees: MetricDisplay = ['merchant_fees', 'Merchant Fees', '#38bdf8'];
const refunds: MetricDisplay = ['refund_amount', 'Refunds', '#fb7185'];
const affiliates: MetricDisplay = ['affiliate_commission_obligations', 'Affiliate Costs', '#fbbf24'];
const cogs: MetricDisplay = ['product_cogs', 'COGS', '#a78bfa'];
const chargebacks: MetricDisplay = ['chargeback_amount', 'Chargebacks', '#fb923c'];
const contribution: MetricDisplay = ['gross_contribution', 'Gross Contribution', '#2dd4bf'];
const shipping: MetricDisplay = ['shipping_costs', 'Outbound Shipping', '#cbd5e1'];
const average: MetricDisplay = ['average_order_value', 'AOV', '#93c5fd'];
const headlineCards = [sales, profit, fees, refunds, affiliates];
const secondaryCards: MetricDisplay[] = [['order_count', 'Orders', '#e2e8f0'], average, cogs, chargebacks, contribution];
const margin: MetricDisplay = ['contribution_margin', 'Contribution Margin', '#2dd4bf'];
const cashPaid: MetricDisplay = ['affiliate_cash_paid', 'Affiliate Cash Paid', '#fbbf24'];
const chartMetrics = [...headlineCards, cogs, chargebacks, contribution, shipping, average];
const headlineIcons = [Banknote, CircleDollarSign, Receipt, RotateCcw, HandCoins];
const defaultSeries: MetricId[] = ['observed_order_value', 'product_cogs', 'refund_amount', 'affiliate_commission_obligations', 'merchant_fees'];
const descriptions: Partial<Record<MetricId, string>> = {
  observed_order_value: 'Partial coverage. Order value from qualified retained records; certified gross revenue is unavailable.',
  affiliate_commission_obligations: 'Accrued affiliate commission obligations, shown as signed expenses. Cash payouts are separate.',
  merchant_fees: 'Qualified actual bank and processing fees. Forecasts and reconciled amounts are separate.',
};
const filterClass = 'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400';
const panel = 'min-w-0 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:p-6';
const commerceProfitCards = [
  { id: 'commerce_profit', label: 'Commerce Profit', description: 'Qualified profit for the commerce reporting scope. Full accounting Net Profit is reported separately.' },
  { id: 'commerce_profit_margin', label: 'Profit Margin', description: 'Commerce Profit as a share of qualified sales for the same reporting scope.' },
] as const;
type CommerceProfitId = typeof commerceProfitCards[number]['id'];
type CommerceProfitMetric = { value: string | null; state: string; reasons?: readonly string[] };
type PeriodTotals = NonNullable<FinancialSeries['totals'][string]> & Partial<Record<CommerceProfitId, CommerceProfitMetric>>;

function commerceProfitExplanation(metric?: CommerceProfitMetric) {
  if (metric?.state === 'restricted' || metric?.reasons?.includes('aggregate_disclosure_unverified')) {
    return 'Financial access or disclosure requirements are not met for this selection.';
  }
  if (metric?.reasons?.includes('zero_or_unavailable_gross_sales')) {
    return 'Profit Margin requires qualified, nonzero sales.';
  }
  return 'Qualified commerce profit evidence is required for this selection.';
}

function commerceProfitValue(id: CommerceProfitId, metric: CommerceProfitMetric | undefined, currency: string) {
  if (metric?.state !== 'qualified' || metric.value == null) return '—';
  if (id === 'commerce_profit') return displayMoney(metric.value, currency);
  const decimal = displayMoney(metric.value, '').replace(/ /g, '');
  return decimal === '—' ? decimal : `${decimal}%`;
}

export function FinancialPeriodDashboard({ operations, activity, shellOrganizationId, shellBusinessContextId, portfolioOwnerKey }: { operations?: ReactNode; activity?: ReactNode; shellOrganizationId?: string; shellBusinessContextId?: string; portfolioOwnerKey?:string|null }){
  const {session}=useIdentity(),key=profitabilityOwnerKey(session);
  const shellMatches = (!shellOrganizationId || shellOrganizationId === session.activeOrganizationId) &&
    (!shellBusinessContextId || shellBusinessContextId === session.activeBusinessContextId);
  const [scopeDenial,setScopeDenial]=useState<{key:string;workspace:boolean;portfolio:boolean}|null>(null);
  const decision=scopeDenial?.key===key?scopeDenial:null;
  const portfolioAllowed=!!key&&shellMatches&&portfolioOwnerKey===key&&decision?.portfolio!==false;
  const accessDenied=decision?.workspace===false;
  const [days,setDays]=useState('30'),[currency,setCurrency]=useState('USD');
  const [endDate,setEndDate]=useState('');
  const [scopeChoice,setScopeChoice]=useState<{key:string|null;mode:'business_context'|'authorized_organization_portfolio'}|null>(null);
  const mode=scopeChoice?.key===key&&(scopeChoice.mode==='business_context'||portfolioAllowed)?scopeChoice.mode:portfolioAllowed?'authorized_organization_portfolio':'business_context';
  const setMode=(mode:'business_context'|'authorized_organization_portfolio')=>setScopeChoice({key,mode});
  const [retry,setRetry]=useState(0);
  const [failure,setFailure]=useState<{selection:string;kind:'failed'|'canceled'}|null>(null);
  const [enabled,setEnabled]=useState<MetricId[] | null>(null);
  const salesGradient = useId();
  const [platform,setPlatform]=useState<FinancialSeries['sourcePlatform']>('next29');
  const [owner,setOwner]=useState({session,key,shellMatches,generation:0});
  const changed=owner.session!==session||owner.key!==key||owner.shellMatches!==shellMatches;if(changed)setOwner({session,key,shellMatches,generation:owner.generation+1});
  const selection=JSON.stringify([key,owner.generation,days,endDate,mode,platform,retry,decision]);
  const [snapshot,setSnapshot]=useState<{selection:string;requestId:string;result:FinancialSeries}|null>(null);
  const current=useRef<string|null>(null);
  useEffect(()=>{
    if(changed||!key||!shellMatches||accessDenied)return;
    const controller=new AbortController(),requestId=crypto.randomUUID();let active=true;current.current=requestId;
    let window:{from:string;to:string};
    try{window=financialReportingWindow(new Date(),Number(days),endDate);}catch{setFailure({selection,kind:'failed'});return;}
    const {from,to}=window;
    const params=new URLSearchParams({from,to,mode,platform,granularity:Number(days)<=2?'hour':'day',request_id:requestId});
    const timer=setTimeout(()=>controller.abort(),20000);
    void fetch(`/api/mission-control/financial-series?${params}`,{cache:'no-store',signal:controller.signal}).then(async r=>{
      if(r.status===403){
        const body=await r.json();
        if(body.code!=='financial_scope_denied'||body.ownerKey!==key||body.requestId!==requestId||typeof body.authorization?.workspace!=='boolean'||typeof body.authorization?.portfolio!=='boolean'||body.authorization[mode==='business_context'?'workspace':'portfolio']!==false)throw Error('Unavailable');
        if(active&&!controller.signal.aborted&&current.current===requestId){
          current.current=null;setSnapshot(null);
          setScopeDenial({key,workspace:body.authorization.workspace,portfolio:body.authorization.portfolio});
        }
        return;
      }
      if(!r.ok)throw Error('Unavailable');const body=await r.json();
      if(!body.ok||body.ownerKey!==key||body.requestId!==requestId||body.result?.sourcePlatform!==platform||body.result?.scope?.from!==from||body.result?.scope?.to!==to||body.result?.scope?.organizationId!==session.activeOrganizationId||body.result?.scope?.mode!==mode||mode==='business_context'&&body.result?.scope?.businessContextId!==session.activeBusinessContextId||!Array.isArray(body.result?.points)||!body.result?.totals)throw Error('Ownership mismatch');
      if(active&&!controller.signal.aborted&&current.current===requestId)setSnapshot({selection,requestId,result:body.result});
    }).catch(()=>{if(active&&current.current===requestId){setSnapshot(null);setFailure({selection,kind:controller.signal.aborted?'canceled':'failed'});}}).finally(()=>clearTimeout(timer));
    return()=>{active=false;controller.abort();clearTimeout(timer);if(current.current===requestId)current.current=null;};
  },[key,owner.generation,changed,session,days,endDate,mode,platform,selection,shellMatches,accessDenied]);
  const result=!changed&&!accessDenied&&shellMatches&&key&&snapshot?.selection===selection&&snapshot.requestId===current.current?snapshot.result:null;
  const requestFailure=!changed&&shellMatches&&failure?.selection===selection?failure.kind:null;
  const emptyWorkspace=result&&mode==='business_context'&&Array.isArray(result.sourceCoverage)&&result.sourceCoverage.length>0&&result.sourceCoverage.every(source=>source.canonicalOrders===0&&source.unqualifiedOrders===0);
  const totals: PeriodTotals | undefined = result?.totals[currency];
  const previousTotals: PeriodTotals | undefined = result?.previous?.totals[currency];
  const rows: Array<{ date: string; exact: FinancialSeries['points'][number]['metrics'] } & Partial<Record<MetricId, number | null>>> = result?.points.filter(p=>p.currency===currency).map(p=>({date:p.date,exact:p.metrics,...Object.fromEntries(chartMetrics.map(([id])=>{const v=p.metrics[id]?.value;const n=v==null?NaN:Number(v);return [id,Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER?n:null];}))}))||[];
  const format = (id: MetricId, amount: string | null | undefined) =>
    id === 'order_count' ? amount ?? '—' : id === 'contribution_margin' ? (amount == null ? '—' : `${displayMoney(amount, '').replace(/ /g, '')}%`) : displayMoney(amount, currency);
  const hourly = Number(days) === 1;
  const selectedSeries = enabled ?? defaultSeries.filter(id => rows.some(row => row[id] != null));
  const activeMetrics = chartMetrics.filter(([id]) => selectedSeries.includes(id));
  const currencySymbol = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : '$';
  const axisFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  const moneyCell = (id: MetricId, amount: string | null | undefined, label: string) =>
    amount == null ? <span className="text-slate-500" title="Qualified evidence required for this selection"><span aria-hidden>—</span><span className="sr-only">{`${label} unavailable: qualified evidence required`}</span></span> : format(id, amount);
  return <section aria-label="Server financial period" className="space-y-5">
    <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 lg:grid-cols-4">
      <label className="space-y-1.5 text-xs text-slate-400">Date range<select className={filterClass} aria-label="Financial period" value={days} onChange={e=>setDays(e.target.value)}>{[['1','Today'],['7','7 days'],['30','30 days'],['90','90 days']].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      <label className="space-y-1.5 text-xs text-slate-400">Period end (exclusive, UTC)<input type="date" aria-label="Financial period end UTC" className={filterClass} value={endDate} max={new Date().toISOString().slice(0,10)} onChange={e=>setEndDate(e.target.value)} /><span className="block">Leave empty for the current period.</span></label>
      <label className="space-y-1.5 text-xs text-slate-400">Currency<select className={filterClass} aria-label="Financial currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{['USD','GBP','EUR'].map(c=><option key={c}>{c}</option>)}</select></label>
      <label className="space-y-1.5 text-xs text-slate-400">Platform<select className={filterClass} aria-label="Commerce source" value={platform} onChange={e=>setPlatform(e.target.value as typeof platform)}><option value="next29">29Next</option><option value="shopify">Shopify</option><option value="all">All Platforms</option></select></label>
      <label className="space-y-1.5 text-xs text-slate-400">Reporting scope<select className={filterClass} aria-label="Financial reporting scope" value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="business_context">Selected Workspace</option>{portfolioAllowed&&<option value="authorized_organization_portfolio">Entire Business</option>}</select></label>
    </div>

    <div aria-label="Commerce profitability KPIs" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
      {commerceProfitCards.map(({ id, label, description }) => {
        const metric = totals?.[id];
        const previous = previousTotals?.[id];
        const value = commerceProfitValue(id, metric, currency);
        const priorValue = commerceProfitValue(id, previous, currency);
        return <article key={id} className="min-w-0 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-950 p-4 2xl:p-5">
          <h3 className="text-xs font-medium text-slate-400">{label}</h3>
          <p className="mt-2 break-words text-[clamp(1.4rem,1.9vw,2.35rem)] font-semibold tracking-tight tabular-nums text-teal-300">
            {value === '—' ? <span className="text-slate-500"><span aria-hidden>—</span><span className="sr-only">{label} unavailable</span></span> : value}
          </p>
          <p className="mt-1 text-xs text-slate-400">{value === '—' && result ? commerceProfitExplanation(metric) : description}</p>
          <p className="mt-2 text-[11px] text-slate-400">Prior period <span className="ml-1 text-slate-300" title={priorValue === '—' && result ? commerceProfitExplanation(previous) : undefined}>
            {priorValue === '—' ? <><span aria-hidden>—</span><span className="sr-only">Prior-period {label} unavailable{result ? `: ${commerceProfitExplanation(previous)}` : ''}</span></> : priorValue}
          </span></p>
        </article>;
      })}
    </div>

    {[headlineCards, secondaryCards].map((group, index) => <div key={index} aria-label={index === 0 ? 'Headline financial KPIs' : 'Additional period KPIs'} className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {group.map(([id, label, color], position) => {
        const metric = totals?.[id];
        const previous = result?.previous?.totals[currency]?.[id]?.value;
        const Icon = index === 0 ? headlineIcons[position] : null;
        const hasTrend = index === 0 && rows.filter(row => row[id] != null).length >= 2;
        return <article key={id} className={`relative min-w-0 overflow-hidden rounded-2xl border border-slate-800 ${index === 0 ? 'bg-gradient-to-br from-slate-900 via-slate-950 to-slate-950 p-4 2xl:p-5' : 'bg-slate-950/60 px-4 py-3'}`}>
          <div className="flex min-h-7 items-center justify-between gap-2">
            <h3 title={descriptions[id]} className="text-xs font-medium text-slate-400">{label}</h3>
            {Icon && <span className="grid size-7 shrink-0 place-items-center rounded-lg border" style={{color, borderColor:`${color}30`, backgroundColor:`${color}10`}}><Icon aria-hidden size={14}/></span>}
          </div>
          <p style={{color}} className={`mt-2 break-words font-semibold tracking-tight tabular-nums ${index === 0 ? 'text-[clamp(1.4rem,1.9vw,2.35rem)]' : 'text-xl'}`}>{moneyCell(id, metric?.value, label)}</p>
          {id === 'observed_order_value' && <p className="mt-1 text-[11px] text-sky-300/80" title={descriptions[id]}>Observed sales · partial coverage</p>}
          {id === 'affiliate_commission_obligations' && <p className="mt-1 text-[11px] text-amber-200/80" title={descriptions[id]}>Accrued commissions</p>}
          <p className="mt-2 text-[11px] text-slate-400">Prior period <span className="ml-1 text-slate-300">{moneyCell(id, previous, `Prior-period ${label}`)}</span></p>
          {hasTrend && <div className="mt-2 h-7" role="img" aria-label={`${label} trend for selected period`}>
            <ResponsiveContainer width="100%" height="100%"><LineChart data={rows} accessibilityLayer={false}><Line dataKey={id} stroke={color} strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>
          </div>}
        </article>;
      })}
    </div>)}

    <section className={panel} aria-label="Financial Performance">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-white">Financial Performance</h3>
        <span title="Retained records with qualified evidence. Observed order value is not certified revenue." className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400">Observed subset · {currency} · UTC</span>
      </div>
      <div className="mb-5 flex flex-wrap gap-2 text-xs" role="group" aria-label="Financial series">
        {chartMetrics.map(([id, label, color]) => {
          const selected = selectedSeries.includes(id);
          const available = rows.some(row => row[id] != null);
          return <button type="button" key={id} aria-pressed={selected} title={available ? descriptions[id] : 'No qualified values in this period'} onClick={() => setEnabled(selection => {
            const currentSelection = selection ?? selectedSeries;
            return currentSelection.includes(id) ? currentSelection.filter(metric => metric !== id) : [...currentSelection, id];
          })} className={`flex items-center gap-2 rounded-full border px-3 py-1.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ${selected ? 'border-slate-600 bg-slate-800 text-white' : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'}`}>
            <span aria-hidden className="size-2 rounded-full" style={{backgroundColor: color, opacity: selected ? 1 : 0.55}} />{label}
          </button>;
        })}
      </div>
      <div className="h-64 min-w-0 sm:h-80">
        {!result ? accessDenied ? <p role="alert" className="grid h-full place-items-center text-center text-sm text-slate-400">Financial reporting access is no longer available for this workspace.</p> : requestFailure ? <div role="alert" className="grid h-full place-content-center gap-3 text-center text-sm text-slate-400"><p>{requestFailure==='canceled'?'The financial request timed out or was canceled.':'The financial request failed.'} No financial result was loaded.</p><button type="button" className={filterClass} onClick={()=>setRetry(value=>value+1)}>Retry financial report</button></div> : <p role="status" className="grid h-full place-items-center text-center text-sm text-slate-400">Loading financial evidence…</p> :
         emptyWorkspace ? <div role="status" className="grid h-full place-content-center gap-3 text-center text-sm text-slate-400"><p>No canonical orders are assigned to this workspace. Unassigned orders are excluded.</p>{portfolioAllowed?<button type="button" className={filterClass} onClick={()=>setMode('authorized_organization_portfolio')}>View Entire Business</button>:<p>Ask your administrator about workspace reporting access.</p>}</div> :
         !rows.some(row => activeMetrics.some(([id]) => row[id] != null)) ? <p role="status" className="grid h-full place-items-center text-center text-sm text-slate-400">{!rows.some(row=>chartMetrics.some(([id])=>row[id]!=null)) ? 'Financial metrics are unavailable for this selection. Review financial coverage and methodology below.' : activeMetrics.length ? 'No qualified values for the selected series.' : 'Select a series to display.'}</p> :
          <ResponsiveContainer width="100%" height="100%"><ComposedChart data={rows} margin={{top:12,right:18,bottom:8,left:0}}>
            <defs><linearGradient id={salesGradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={sales[2]} stopOpacity={0.22}/><stop offset="100%" stopColor={sales[2]} stopOpacity={0.02}/></linearGradient></defs>
            <CartesianGrid stroke="#233044" vertical={false}/>
            <XAxis dataKey="date" tickFormatter={value=>displayDate(value,hourly)} minTickGap={20} tick={{fill:'#94a3b8',fontSize:11}} axisLine={false} tickLine={false}/>
            <YAxis width={66} tickFormatter={value=>`${Number(value) < 0 ? '−' : ''}${currencySymbol}${axisFormat.format(Math.abs(Number(value)))}`} tick={{fill:'#94a3b8',fontSize:11}} axisLine={false} tickLine={false}/>
            <Tooltip content={({active,payload})=>active&&payload?.[0]?<div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs shadow-xl"><p className="mb-2 text-slate-400">{displayDate(payload[0].payload.date,hourly)} UTC · {currency}</p>{activeMetrics.map(([id,label,color])=><p key={id} style={{color}}>{label}: {moneyCell(id,payload[0].payload.exact[id]?.value,label)}</p>)}</div>:null}/>
            {activeMetrics.map(([id,label,color])=>id === 'observed_order_value'
              ? <Area key={id} name={label} dataKey={id} stroke={color} strokeWidth={2} baseValue={0} fill={`url(#${salesGradient})`} connectNulls={false} isAnimationActive={false}/>
              : <Line key={id} name={label} dataKey={id} stroke={color} strokeWidth={2} connectNulls={false} dot={false} isAnimationActive={false}/>)}
          </ComposedChart></ResponsiveContainer>}
      </div>
    </section>

    {operations}

    <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
      <section className={panel} aria-label="Financial breakdown">
        <h3 className="text-lg font-semibold text-white">Financial breakdown</h3>
        <p className="mt-1 text-xs text-slate-400">Selected period · {currency} · {platform === 'all' ? 'All Platforms' : platform === 'next29' ? '29Next' : 'Shopify'}</p>
        <dl className="mt-4 divide-y divide-slate-800 text-sm">
          {[sales, cogs, contribution, margin, refunds, affiliates, cashPaid, chargebacks, fees, shipping, profit].map(([id,label,color])=>{
            const metric = totals?.[id as MetricId];
            return <div className="flex items-baseline justify-between gap-4 py-2.5" key={id}><dt className="text-slate-400">{label}</dt><dd style={{color}} className="text-right font-medium tabular-nums">{moneyCell(id, metric?.value, label)}
              {metric?.observedValue != null && <span title="Qualified subset only" className="ml-2 text-xs text-slate-400">{displayObservedCoverage(format(id, metric.observedValue), metric.qualifiedRecords, metric.eligibleRecords)}</span>}</dd></div>;
          })}
        </dl>
      </section>
      <section className={panel} aria-label="Performance insights">
        <h3 className="text-lg font-semibold text-white">Performance insights</h3>
        <dl className="mt-4 space-y-4 text-sm">
          <div><dt className="font-medium text-slate-200">Period comparison</dt><dd className="mt-1 text-slate-400">{result?.comparison.reason ?? 'Select a scope with qualified observations to compare periods.'}</dd></div>
          <div><dt className="font-medium text-slate-200">Merchant fee forecast</dt><dd className="mt-1 text-slate-400">Requires a verified rate schedule and qualified operations.</dd></div>
        </dl>
      </section>
    </div>

    {activity}

    <details className={panel}><summary className="cursor-pointer text-sm font-medium text-slate-300">Financial coverage and methodology</summary><div className="mt-3 space-y-2 text-sm text-slate-400">
      {result?.previous.from && <p>Previous equivalent window: {displayDate(result.previous.from)} – {displayDate(result.previous.to)} UTC.</p>}
      <p>Figures cover qualified observations from retained records. An em dash means the metric is unavailable for this selection.</p>
      <p>Configured costs reflect current rules. Selected Workspace reporting excludes unassigned orders.</p>
    </div></details>
  </section>;
}
