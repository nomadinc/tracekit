/** Local-only authenticated native acceptance harness. Never a production service.
 * Financial data/authorization reads go to the existing native local stack.
 * Only uninstalled v2 metadata/bytes are overlaid. Normal QA identity/audit
 * writes are local-only; original financial fixtures and Storage stay unchanged.
 */
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=resolve(process.argv[2]??'');
if(!root.startsWith('/private/tmp/commerce-profit-lifecycle-amend/validation/'))throw Error('Exact local validation root required');
const manifest=JSON.parse(readFileSync(join(root,'candidate-v2/successor-manifest.json'),'utf8'));
const authority=readFileSync(join(root,'local-authority.json'),'utf8');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const container=JSON.parse(execFileSync('docker',['inspect','supabase_storage_tracekit-ws024-pr569-validation'],{encoding:'utf8'}))[0];
if(container.Name!=='/supabase_storage_tracekit-ws024-pr569-validation'||!container.State.Running)throw Error('Exact existing local stack required');
const local=Object.fromEntries(container.Config.Env.map(value=>value.split(/=(.*)/s).slice(0,2))),key=local.SERVICE_KEY??local.SUPABASE_SERVICE_KEY;
if(!key)throw Error('Local credential unavailable');
const org=manifest.organizationId,qaWorkos='user_01M8EXECPTB82Y17N84ZQ070BQ',native='http://127.0.0.1:56721';
const requestLog=[],capture=join(root,'authenticated-http');mkdirSync(capture,{recursive:true});
let partial=false;
const send=(res,status,body,headers={})=>{res.writeHead(status,headers);res.end(body);};
async function body(req){const chunks=[];for await(const chunk of req)chunks.push(chunk);return Buffer.concat(chunks);}
const forwardHeaders=original=>Object.fromEntries(Object.entries(original).filter(([key])=>!['host','connection','content-length','transfer-encoding','accept-encoding'].includes(key)));
const responseHeaders=original=>Object.fromEntries([...original].filter(([key])=>!['connection','content-length','transfer-encoding','content-encoding'].includes(key)));
const datastore=createServer(async(req,res)=>{
  try {
    if(req.headers.apikey!==key)return send(res,403,'{"error":"local server credential required"}');
    const url=new URL(req.url,'http://127.0.0.1:56931'),p=url.searchParams,method=req.method;
    const payload=await body(req);
    if(method==='PATCH'&&url.pathname==='/rest/v1/tracekit_users') {
      // Real WorkOS identity resolution, existing native QA user only.
      // Never invent a user, membership, role or permission.
      const input=JSON.parse(payload.toString());
      if(input.workos_user_id!==qaWorkos||p.get('workos_user_id')!=='eq.'+qaWorkos)return send(res,403,'{"error":"authorized QA identity required"}');
      const upstream=await fetch(native+url.pathname+url.search,{method:'PATCH',headers:forwardHeaders(req.headers),body:payload,redirect:'manual'});
      return send(res,upstream.status,Buffer.from(await upstream.arrayBuffer()),responseHeaders(upstream.headers));
    }
    if(method==='POST'&&url.pathname==='/rest/v1/tracekit_audit_events') {
      const input=JSON.parse(payload.toString());
      if(input.actor_user_id!=='46c7a97e-4316-4f65-be3a-dbb8df321213'||input.authenticated_identity_id!==qaWorkos||!['membership.resolved','authentication.sign_in.succeeded'].includes(input.action))return send(res,403,'{"error":"QA authentication audit only"}');
      const upstream=await fetch(native+url.pathname+url.search,{method:'POST',headers:forwardHeaders(req.headers),body:payload,redirect:'manual'});
      return send(res,upstream.status,Buffer.from(await upstream.arrayBuffer()),responseHeaders(upstream.headers));
    }
    const readRPC=method==='POST'&&url.pathname==='/rest/v1/rpc/tracekit_product_costs_v1'&&JSON.parse(payload.toString()).p_operation==='read';
    if(!['GET','HEAD'].includes(method)&&!readRPC)return send(res,405,'{"error":"writes and provider execution prohibited"}');
    if(url.pathname==='/rest/v1/commerce_evidence_records'&&p.get('source_object_type')==='eq.financial_reconciliation_v1') {
      if(p.get('organization_id')!=='eq.'+org)return send(res,403,'{}');
      let rows=manifest.records.map(record=>record.row);
      const total=rows.length,select=p.get('select');
      if(select&&select!=='*')rows=rows.map(row=>Object.fromEntries(select.split(',').map(column=>{const [field,cast]=column.split('::');return [field,cast==='text'&&row[field]!=null?String(row[field]):row[field]];})));
      const offset=Number(p.get('offset')??0);rows=rows.slice(offset,offset+Number(p.get('limit')??1000));
      return send(res,200,method==='HEAD'?undefined:JSON.stringify(rows),{'content-type':'application/json','content-range':`0-${total-1}/${total}`});
    }
    const record=manifest.records.find(record=>url.pathname==='/storage/v1/object/commerce-evidence/'+record.path);
    if(record) {
      if(partial&&record===manifest.records[0]){requestLog.push({method,path:url.pathname,status:404,testMode:'partial',at:new Date().toISOString()});return send(res,404,'{"error":"uninstalled test object absent"}');}
      const bytes=readFileSync(join(root,'candidate-v2/objects',record.sha256));if(hash(bytes)!==record.sha256||bytes.length!==record.byteCount)throw Error('Candidate byte drift');
      requestLog.push({method,path:url.pathname,status:200,testMode:partial?'partial':'complete',sha256:record.sha256,bytes:bytes.length,at:new Date().toISOString()});return send(res,200,method==='HEAD'?undefined:bytes,{'content-type':'application/json'});
    }
    const start=performance.now(),upstream=await fetch(native+url.pathname+url.search,{method,headers:forwardHeaders(req.headers),body:readRPC?payload:undefined,redirect:'manual',signal:AbortSignal.timeout(30000)});
    requestLog.push({method,path:url.pathname+url.search,status:upstream.status,durationMs:performance.now()-start});
    return send(res,upstream.status,method==='HEAD'?undefined:Buffer.from(await upstream.arrayBuffer()),responseHeaders(upstream.headers));
  }catch(error){send(res,503,JSON.stringify({error:String(error)}),{'content-type':'application/json'});}
});
const page=`<!doctype html><meta charset="utf-8"><title>Authenticated native lifecycle acceptance</title><h1>Local authenticated native financial acceptance</h1><p>Existing native PostgreSQL and real WorkOS QA session. Uninstalled v2 evidence overlay only; no snapshot or constructed session.</p><p><a href="http://localhost:3000/auth/sign-in" target="_blank">Authenticate Anthony Test QA locally</a></p><button id="run">Run six native comparisons</button><button id="partial">Verify partial Storage withholds profit</button><pre id="result">Ready</pre><script>
const expected={all:[['1486.34','47.540061'],['1384.72','45.490145']],next29:[['807.34','50.427233'],['611.37','41.364682']],shopify:[['718.52','44.407911'],['773.35','49.383780']]};
async function read(platform){const p=new URLSearchParams({from:'2026-10-30T00:00:00Z',to:'2026-11-29T00:00:00Z',mode:'authorized_organization_portfolio',granularity:'day',platform,request_id:crypto.randomUUID()});const start=performance.now();const response=await fetch('/api/mission-control/financial-series?'+p,{credentials:'same-origin',cache:'no-store'});return {http:response.status,body:await response.json(),durationMs:performance.now()-start};}
const runNative=async()=>{const out=document.getElementById('result');out.textContent='Running authenticated live native queries...';try{await fetch('/validation/mode',{method:'POST',body:'complete'});const comparisons=[];for(const platform of ['all','next29','shopify']){const r=await read(platform);if(r.http!==200||!r.body.ok||JSON.parse(r.body.ownerKey)[0]!=='46c7a97e-4316-4f65-be3a-dbb8df321213')throw Error('Existing Anthony Test QA session required: HTTP '+r.http);for(const [index,state]of[r.body.result,r.body.result.previous].entries()){const profit=state.totals.USD.commerce_profit,margin=state.totals.USD.commerce_profit_margin;comparisons.push({platform,period:index?'previous':'current',profit:profit.value,margin:margin.value,profitState:profit.state,marginState:margin.state,qualification:profit.qualification,durationMs:r.durationMs,pass:profit.value===expected[platform][index][0]&&margin.value===expected[platform][index][1]&&profit.state==='qualified'&&margin.state==='qualified'&&profit.qualification==='reconciled_commerce_scope'});}}const receipt={status:comparisons.every(row=>row.pass)?'PASS':'FAIL',authenticatedNative:true,snapshotReplay:false,constructedSession:false,actualStorageInstallation:false,method:'Real WorkOS-authenticated application API; live existing local PostgreSQL; uninstalled candidate v2 metadata/byte overlay',comparisons,at:new Date().toISOString()};await fetch('/validation/receipt',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(receipt)});out.textContent=JSON.stringify(receipt,null,2);}catch(error){out.textContent=String(error);}};
const runPartial=async()=>{const out=document.getElementById('result');try{await fetch('/validation/mode',{method:'POST',body:'partial'});const r=await read('all');const result={status:r.http===200&&r.body.result?.totals.USD.commerce_profit.value===null?'PASS':'FAIL',case:'Authenticated reader withholds when one candidate byte object is absent despite candidate metadata',http:r.http,at:new Date().toISOString()};await fetch('/validation/partial-receipt',{method:'POST',body:JSON.stringify(result)});out.textContent=JSON.stringify(result,null,2);}finally{await fetch('/validation/mode',{method:'POST',body:'complete'});}};
let busy=false;async function serial(action){if(busy)return;busy=true;const buttons=[...document.querySelectorAll('button')];buttons.forEach(button=>button.disabled=true);try{await action();}finally{busy=false;buttons.forEach(button=>button.disabled=false);}}document.getElementById('run').onclick=()=>serial(runNative);document.getElementById('partial').onclick=()=>serial(runPartial);
</script>`;
const browser=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost:3017');
    if(url.pathname==='/validation')return send(res,200,page,{'content-type':'text/html'});
    if(url.pathname==='/validation/mode'&&req.method==='POST'){partial=(await body(req)).toString()==='partial';return send(res,200,'{}');}
    if(['/validation/receipt','/validation/partial-receipt'].includes(url.pathname)&&req.method==='POST') {
      const value=JSON.parse((await body(req)).toString());writeFileSync(join(root,url.pathname.endsWith('partial-receipt')?'AUTHENTICATED-PARTIAL-STORAGE.json':'AUTHENTICATED-NATIVE-COMPARISONS.json'),JSON.stringify(value,null,2)+'\n');
      writeFileSync(join(root,'AUTHENTICATED-LIVE-DB-REQUESTS.json'),JSON.stringify(requestLog,null,2)+'\n');return send(res,200,'{}');
    }
    const start=performance.now(),selectedMode=partial?'partial':'complete',payload=await body(req),upstream=await fetch('http://127.0.0.1:3000'+url.pathname+url.search,{method:req.method,headers:forwardHeaders(req.headers),body:['GET','HEAD'].includes(req.method)?undefined:payload,redirect:'manual'}),bytes=Buffer.from(await upstream.arrayBuffer());
    if(url.pathname==='/api/mission-control/financial-series')writeFileSync(join(capture,`${Date.now()}-${url.searchParams.get('platform')}.json`),JSON.stringify({http:upstream.status,testModeAtStart:selectedMode,url:url.pathname+url.search,durationMs:performance.now()-start,serverTiming:upstream.headers.get('server-timing'),body:JSON.parse(bytes.toString())},null,2)+'\n');
    return send(res,upstream.status,bytes,responseHeaders(upstream.headers));
  }catch(error){send(res,503,String(error));}
});
await Promise.all([new Promise((yes,no)=>{datastore.once('error',no);datastore.listen(56931,'127.0.0.1',yes);}),new Promise((yes,no)=>{browser.once('error',no);browser.listen(3017,'127.0.0.1',yes);})]);
const values={};for(const line of readFileSync('/Users/nomadm/Projects/tracekit-ws021-admin-ui/ui/.env.local','utf8').split('\n')){const index=line.indexOf('=');if(index<0)continue;const name=line.slice(0,index).trim().replace(/^export /,'');if(['WORKOS_CLIENT_ID','WORKOS_API_KEY','WORKOS_COOKIE_PASSWORD'].includes(name))values[name]=line.slice(index+1).trim().replace(/^['"]|['"]$/g,'');}
if(!values.WORKOS_API_KEY?.startsWith('sk_test_'))throw Error('Existing staging WorkOS credential only');
const environment=Object.fromEntries(Object.entries(process.env).filter(([name])=>!['WORKOS','SUPABASE','VERCEL','CRON_SECRET','COMMERCE_CREDENTIAL','PROVIDER','NODE_OPTIONS','TK_SECRET','TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY'].some(prefix=>name.includes(prefix))));
Object.assign(environment,values,{NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:56931',SUPABASE_SERVICE_ROLE_KEY:key,WORKOS_REDIRECT_URI:'http://localhost:3000/auth/callback',NEXT_PUBLIC_WORKOS_REDIRECT_URI:'http://localhost:3000/auth/callback',WORKOS_COOKIE_NAME:'ws021-native-test-session',TRACEKIT_IDENTITY_MODE:'workos',TRACEKIT_ENABLE_DEV_IDENTITIES:'false',TRACEKIT_REAL_DATA_ENABLED:'false',TRACEKIT_COMMERCE_SCHEDULER_ENABLED:'false',TRACEKIT_COMMERCE_KILL_SWITCH:'disabled',TRACEKIT_TKID_INGESTION_ENABLED:'false',TRACEKIT_TKID_ERASURE_EXECUTOR_ENABLED:'false',NEXT_TELEMETRY_DISABLED:'1',TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_JSON:authority,TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_SHA256:hash(authority)});
const ui=resolve(import.meta.dirname,'..'),child=spawn(process.execPath,[join(ui,'scripts/next-lifecycle.mjs'),'dev'],{cwd:ui,env:environment,stdio:'inherit'});
console.log('Local native QA harness: http://localhost:3017/validation; actual application: http://localhost:3000; only existing local data; no installs.');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{child.kill(signal);datastore.close();browser.close();});
