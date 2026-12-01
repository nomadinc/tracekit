import { missionControlAggregateWindow } from './aggregate-window';

/** A reporting selection only: source recognition dates are never changed. */
export function financialReportingWindow(now:Date,days:number,endDate='') {
  if(![1,7,30,90].includes(days))throw Error('Unsupported reporting duration');
  if(!endDate)return missionControlAggregateWindow(now,days);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(endDate))throw Error('Invalid UTC reporting end');
  const end=Date.parse(endDate+'T00:00:00.000Z');
  if(!Number.isFinite(end)||new Date(end).toISOString().slice(0,10)!==endDate||end>now.getTime())throw Error('Invalid UTC reporting end');
  return {from:new Date(end-days*86400000).toISOString(),to:new Date(end).toISOString()};
}
