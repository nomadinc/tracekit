// Read-only browser-console acceptance harness. Oracle is supplied from the
// unchanged accepted financial-oracle.json, never from application calculations.
async function ws391NativeCheck(oracle) {
  if (location.origin !== 'http://localhost:3000') throw Error('Unexpected local application origin');
  const identity = {user:'46c7a97e-4316-4f65-be3a-dbb8df321213',membership:'8f522e27-7db1-555a-9f0f-cf0dff25b658',
    account:'d753499e-2827-51db-8dbc-205749b40429',organization:'7814a3f6-2e02-53cc-b685-202f79804c21',
    workspace:'4c0e0cbb-5fc5-5ccd-ba52-5c9ba861f665'};
  const from='2026-10-30T00:00:00.000Z',to='2026-11-29T00:00:00.000Z',prior='2026-09-30T00:00:00.000Z';
  const exact = (value,places) => {
    if(typeof value!=='string'||!/^[-]?\d+(?:\.\d+)?$/.test(value))throw Error('Nondecimal transport');
    const negative=value.startsWith('-'),[whole,fraction='']=value.replace(/^-/,'').split('.');
    if(fraction.length>places && /[1-9]/.test(fraction.slice(places)))throw Error('Inexact decimal scale');
    return (negative?-1n:1n)*BigInt(whole+fraction.slice(0,places).padEnd(places,'0'));
  };
  const receipt={origin:location.origin,identity,generatedAt:new Date().toISOString(),requests:[],comparisons:[]};
  for(const platform of ['all','next29','shopify']) {
    const params=new URLSearchParams({from,to,platform,mode:'authorized_organization_portfolio',granularity:'day',request_id:crypto.randomUUID()});
    const started=performance.now();
    const response=await fetch('/api/mission-control/financial-series?'+params,{credentials:'same-origin',cache:'no-store'});
    const body=await response.json();
    if(!response.ok||body.requestId!==params.get('request_id')||!body.ok)throw Error('Authenticated route failed: '+response.status);
    const owner=JSON.parse(body.ownerKey);
    if(owner[0]!==identity.user||owner[1]!==identity.membership||owner[2]!==identity.account||owner[3]!==identity.organization||
      owner[4]!==identity.workspace||owner[5]!==false||owner[6]!=='client-read-only')throw Error('Unexpected authenticated identity/scope');
    const result=body.result;
    if(result.scope.organizationId!==identity.organization||result.scope.mode!=='authorized_organization_portfolio'||
      result.scope.businessContextId!==null||result.scope.from!==from||result.scope.to!==to||result.timezone!=='UTC'||
      result.sourcePlatform!==platform||result.previous.from!==prior||result.previous.to!==from||!result.currencies.includes('USD'))throw Error('Returned reporting scope mismatch');
    receipt.requests.push({platform,http:response.status,elapsedMilliseconds:Math.round(performance.now()-started),serverTiming:response.headers.get('server-timing'),ownerKey:owner,result});
    for(const [period,state] of [['current',result],['previous',result.previous]]) {
      const reference=oracle[period][platform],profit=state.totals.USD.commerce_profit,margin=state.totals.USD.commerce_profit_margin;
      for(const key of ['sales','reference_after_fixture_expenses'])if(!Number.isSafeInteger(reference[key]))throw Error('Noninteger oracle cents');
      const cents=BigInt(reference.reference_after_fixture_expenses),sales=BigInt(reference.sales);
      const expectedMargin6=(cents*100000000n+sales/2n)/sales;
      const qualified=profit.state==='qualified'&&margin.state==='qualified'&&
        profit.qualification==='reconciled_commerce_scope'&&margin.qualification==='reconciled_commerce_scope';
      const pass=qualified&&exact(profit.value,2)===cents&&exact(margin.value,6)===expectedMargin6;
      receipt.comparisons.push({platform,period,profit:profit.value,margin:margin.value,reasons:profit.reasons,
        expectedProfitCents:cents.toString(),expectedMargin6:expectedMargin6.toString(),pass});
    }
  }
  receipt.disposition=receipt.comparisons.every(row=>row.pass)?'PASS':'HOLD';
  const link=document.createElement('a');link.download='WS391-NATIVE-FINANCIAL-RESULTS.json';
  const url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));link.href=url;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  console.log('WS391_NATIVE_RESULT',JSON.stringify({disposition:receipt.disposition,comparisons:receipt.comparisons}));
  return receipt;
}
