import { addAmounts } from './product-cost-profitability';
export type MerchantScope={organizationId:string;connectionId:string;providerAccountId:string;merchantId:string;currency:'USD'|'GBP'|'EUR'};
export type FeeSchedule=MerchantScope & {id:string;revision:string;effectiveFrom:string;effectiveTo:string|null;percent:string;transaction:string;gateway:string;authorization:string;refund:string;chargeback:string;monthly:string;monthlyMinimum:string;additional:Array<{id:string;amount:string;occurredAt:string}>};
export type FeeOperation=MerchantScope & {id:string;kind:'capture'|'authorization'|'refund'|'chargeback';amount:string;occurredAt:string};
export type FeeObservation=MerchantScope & {id:string;operationId:string|null;category:string;amount:string;occurredAt:string;evidenceId:string;movement:'expense'|'reserve'|'reserve_release'|'transfer';period:string|null};
export type FeeLine=MerchantScope & {key:string;period:string;operationId:string|null;category:string;amount:string|null;state:'actual'|'forecasted'|'reconciled'|'unavailable';forecast:string|null;adjustment:string|null;sourceIds:string[]};
const valid=(s:unknown):s is string=>typeof s==='string'&&/^\d{1,24}(?:\.\d{1,18})?$/.test(s);
function parsed(s:string){if(!valid(s))throw Error('Invalid fee evidence');const [w,f='']=s.split('.');return {n:BigInt(w+f),scale:BigInt('1'+'0'.repeat(f.length))};}
function cents(n:bigint){return `${n/BigInt(100)}.${(n%BigInt(100)).toString().padStart(2,'0')}`;}
function round(amount:string){const p=parsed(amount);return cents((p.n*BigInt(100)+p.scale/BigInt(2))/p.scale);}
function percent(amount:string,rate:string){const a=parsed(amount),r=parsed(rate),d=a.scale*r.scale*BigInt(100);return cents((a.n*r.n*BigInt(100)+d/BigInt(2))/d);}
const scopeKey=(s:MerchantScope)=>JSON.stringify([s.organizationId,s.connectionId,s.providerAccountId,s.merchantId,s.currency]);
const same=(a:MerchantScope,b:MerchantScope)=>scopeKey(a)===scopeKey(b);
export function forecastMerchantFees(scope:MerchantScope,schedules:FeeSchedule[],operations:FeeOperation[],window:{from:string;to:string;operationsComplete?:boolean}):FeeLine[]{
  const from=Date.parse(window.from),to=Date.parse(window.to);
  if(!scope.organizationId||!scope.connectionId||!scope.providerAccountId||!scope.merchantId||!['USD','GBP','EUR'].includes(scope.currency)||!Number.isFinite(from)||!Number.isFinite(to)||from>=to)throw Error('Invalid merchant scope');
  const active=schedules.filter(s=>same(scope,s));
  for(const s of active){if(!s.id||!s.revision||!Number.isFinite(Date.parse(s.effectiveFrom))||s.effectiveTo!==null&&(!Number.isFinite(Date.parse(s.effectiveTo))||Date.parse(s.effectiveTo)<=Date.parse(s.effectiveFrom)))throw Error('Invalid schedule');for(const k of ['percent','transaction','gateway','authorization','refund','chargeback','monthly','monthlyMinimum'] as const)parsed(s[k]);}
  const result:FeeLine[]=[];const seen=new Map<string,string>();
  function put(key:string,operationId:string|null,category:string,amount:string|null,s:FeeSchedule|null){const occurredAt=operationId?operations.find(o=>o.id===operationId)!.occurredAt:window.from;result.push({...scope,key,period:new Date(occurredAt).toISOString().slice(0,7),operationId,category,amount,state:amount===null?'unavailable':'forecasted',forecast:amount,adjustment:null,sourceIds:s?[s.id,s.revision]:[]});}
  for(const op of operations){if(!same(scope,op))throw Error('Foreign merchant operation');if(!op.id||!valid(op.amount)||!Number.isFinite(Date.parse(op.occurredAt)))throw Error('Invalid operation');
    if(Date.parse(op.occurredAt)<from||Date.parse(op.occurredAt)>=to)continue;
    const signature=JSON.stringify([op.kind,op.amount,op.occurredAt]);if(seen.has(op.id)){if(seen.get(op.id)!==signature)throw Error('Contradictory operation');continue;}seen.set(op.id,signature);
    const selected=active.filter(s=>Date.parse(s.effectiveFrom)<=Date.parse(op.occurredAt)&&(s.effectiveTo===null||Date.parse(op.occurredAt)<Date.parse(s.effectiveTo)));
    if(selected.length!==1){put(`${op.id}:unavailable`,op.id,'unavailable',null,null);continue;}
    const s=selected[0];
    if(op.kind==='capture'){put(`${op.id}:processing`,op.id,'processing',percent(op.amount,s.percent),s);put(`${op.id}:transaction`,op.id,'transaction',round(s.transaction),s);put(`${op.id}:gateway`,op.id,'gateway',round(s.gateway),s);}
    else if(op.kind==='authorization')put(`${op.id}:authorization`,op.id,'authorization',round(s.authorization),s);
    else if(op.kind==='refund')put(`${op.id}:refund`,op.id,'refund',round(s.refund),s);
    else if(op.kind==='chargeback')put(`${op.id}:chargeback`,op.id,'chargeback',round(s.chargeback),s);
    else throw Error('Unsupported operation');
  }
  const start=new Date(from),monthEnd=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,1)).getTime();
  const fullMonth=start.getUTCDate()===1&&start.getUTCHours()===0&&start.getUTCMinutes()===0&&start.getUTCSeconds()===0&&start.getUTCMilliseconds()===0&&to===monthEnd;
  if(fullMonth){const s=active.filter(s=>Date.parse(s.effectiveFrom)<=from&&(s.effectiveTo===null||Date.parse(s.effectiveTo)>=to));
    if(s.length!==1||active.some(x=>x!==s[0]&&Date.parse(x.effectiveFrom)<to&&(x.effectiveTo===null||Date.parse(x.effectiveTo)>from)))put(`${window.from}:monthly`,null,'monthly',null,null);
    else{const schedule=s[0];put(`${window.from}:monthly`,null,'monthly',round(schedule.monthly),schedule);
      const processing=result.filter(r=>['processing','transaction','gateway'].includes(r.category));
      const total=addAmounts(processing.map(r=>r.amount!))!;const a=parsed(total),m=parsed(schedule.monthlyMinimum),d=a.scale*m.scale;
      const diff=m.n*a.scale-a.n*m.scale;
      put(`${window.from}:minimum`,null,'minimum',window.operationsComplete!==true||result.some(r=>r.amount===null)?null:cents(diff>BigInt(0)?(diff*BigInt(100)+d/BigInt(2))/d:BigInt(0)),schedule);
      const ids=new Set<string>();for(const e of schedule.additional){if(!e.id||ids.has(e.id)||!valid(e.amount)||!Number.isFinite(Date.parse(e.occurredAt)))throw Error('Invalid additional expense');ids.add(e.id);if(Date.parse(e.occurredAt)>=from&&Date.parse(e.occurredAt)<to)put(`${window.from}:additional:${e.id}`,null,`additional:${e.id}`,round(e.amount),schedule);}
    }
  }else put(`${window.from}:monthly`,null,'monthly',null,null); // Never invent partial-month allocation.
  return result;
}
/** Pure reconciliation only. Caller must independently validate statement custody and exact period.
 * Actual lines replace forecasts only for the same merchant/operation/category/period.
 * Reserves and transfers remain non-expenses. Originals remain on returned forecast fields.
 */
export function reconcileMerchantFees(scope:MerchantScope,forecasts:FeeLine[],actuals:FeeObservation[],period:string):FeeLine[]{
  if(!/^\d{4}-\d{2}$/.test(period))throw Error('Statement period required');
  const matches=(a:FeeObservation,f:FeeLine)=>a.operationId===f.operationId&&a.category===f.category&&(a.operationId!==null||a.period===period);
  for(const f of forecasts)if(!same(scope,f)||f.period!==period)throw Error('Foreign forecast or period');
  const seen=new Map<string,string>();const expenses:FeeObservation[]=[];
  for(const a of actuals){if(!same(scope,a)||!a.id||!a.evidenceId||!valid(a.amount)||!Number.isFinite(Date.parse(a.occurredAt)))throw Error('Invalid actual fee authority');
    if(!['expense','reserve','reserve_release','transfer'].includes(a.movement))throw Error('Invalid movement');
    const signature=JSON.stringify(a);if(seen.has(a.id)){if(seen.get(a.id)!==signature)throw Error('Contradictory actual');continue;}seen.set(a.id,signature);
    if(a.movement==='expense'){if(a.period!==period)throw Error('Wrong statement period');expenses.push(a);}}
  const used=new Set<string>();const result=forecasts.map(f=>{const found=expenses.filter(a=>matches(a,f));if(found.length>1)throw Error('Ambiguous actual fee');if(!found.length)return {...f};const a=found[0];used.add(a.id);const actual=round(a.amount);return {...f,amount:actual,state:'reconciled' as const,forecast:f.amount,adjustment:f.amount===null?null:addAmounts([actual,'-'+f.amount]),sourceIds:[...f.sourceIds,a.id,a.evidenceId]};});
  for(const a of expenses.filter(x=>!used.has(x.id)))result.push({...scope,key:`actual:${a.id}`,period,operationId:a.operationId,category:a.category,amount:round(a.amount),state:'actual',forecast:null,adjustment:null,sourceIds:[a.id,a.evidenceId]});
  return result;
}

export function summarizeMerchantFees(scope:MerchantScope,lines:FeeLine[],processedVolume:string|null){
  if(lines.some(l=>!same(scope,l)))throw Error('Foreign fee summary');
  const sum=(rows:FeeLine[])=>rows.length&&rows.every(l=>l.amount!==null)?addAmounts(rows.map(l=>l.amount!)):null;
  const actual=sum(lines.filter(l=>l.state==='actual'||l.state==='reconciled'));
  const forecasted=sum(lines.filter(l=>l.state==='forecasted'));
  const total=sum(lines);
  let rate:string|null=null;
  if(total!==null&&processedVolume!==null&&valid(processedVolume)){
    const t=parsed(total),v=parsed(processedVolume);
    if(v.n>BigInt(0)){const d=t.scale*v.n,n=t.n*v.scale*BigInt(1000000),r=(n+d/BigInt(2))/d;rate=(r/BigInt(10000)).toString()+'.'+(r%BigInt(10000)).toString().padStart(4,'0');}
  }
  return {currency:scope.currency,actual,forecasted,total,effectiveRatePercent:rate,state:total===null?'unavailable':lines.some(l=>l.state==='forecasted')?'estimated':lines.every(l=>l.state==='actual'||l.state==='reconciled')?'actual_observed':'unavailable',netProfit:null,qualification:'Fee evidence only; not certified net profitability or complete period coverage.'};
}
