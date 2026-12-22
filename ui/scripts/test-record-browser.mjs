import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
// Isolated synthetic data, local-only HTTP, no production credentials/profile.
const require=createRequire(import.meta.url),root=process.cwd(),out=mkdtempSync(path.join(tmpdir(),'tracekit-record-browser-'));
const {chromium}=require(process.env.TRACEKIT_PLAYWRIGHT_CORE || 'playwright-core');
const runtime=path.join(root,'tests/fixtures/record-browser-runtime.tsx');
await build({entryPoints:['tests/fixtures/record-workspace-browser.tsx'],outfile:path.join(out,'app.js'),bundle:true,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"test"'},plugins:[{name:'isolated-fixture',setup(b){b.onResolve({filter:/^(next\/navigation|@\/components\/(identity\/(identity-provider|access-control)|layout\/shell-drawer)|@\/lib\/(customers|orders)\/production-repository|\.\/(customer|order)-drawer-content)$/},()=>({path:runtime}));}}]});
const css=spawnSync(process.execPath,['node_modules/tailwindcss/lib/cli.js','-i','app/globals.css','-o',path.join(out,'app.css'),'--content','components/**/*.{ts,tsx},tests/fixtures/*.tsx'],{encoding:'utf8'});assert.equal(css.status,0,css.stderr);
const server=http.createServer((req,res)=>{if(['/app.js','/app.css'].includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('js')?'text/javascript':'text/css');res.end(readFileSync(path.join(out,req.url.slice(1))));}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.TRACEKIT_TEST_CHROME?{executablePath:process.env.TRACEKIT_TEST_CHROME}:{})});
 const results=[];
 for(const kind of ['orders','customers']){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];await page.clock.install();page.on('pageerror',e=>errors.push(e.message));
  const type=kind==='orders'?'order':'customer',name=kind==='orders'?'Order SYN-0':'tenant-a Synthetic customer 0';
  await page.goto(`http://127.0.0.1:${server.address().port}/${kind}?${type}_id=${type}-0`);
  const list=page.getByRole('region',{name:kind==='orders'?'Orders list':'Customers list',exact:true}),details=page.getByRole('main',{name:`Selected ${type} details`});
  await page.getByRole('heading',{name,exact:true}).waitFor();
  const geometry=await page.evaluate(()=>({height:innerHeight,document:document.documentElement.scrollHeight,list:document.querySelector('.record-list-scroll').clientHeight,detail:document.querySelector('.record-detail-scroll').clientHeight}));
  assert.ok(geometry.document<=geometry.height+2,JSON.stringify(geometry));assert.ok(geometry.list>200&&geometry.detail>200);
  await page.evaluate(()=>{window.__recordFixture.delayDetails(5000);window.__recordFixture.addRecord()});await page.clock.fastForward(60010);await page.waitForFunction(()=>document.querySelectorAll('.record-list-scroll button').length===161);assert.ok(await details.isVisible(),'background refresh hid selected details');await page.clock.fastForward(5010);await page.evaluate(()=>window.__recordFixture.delayDetails(0));
  await list.evaluate(el=>el.scrollTop=el.scrollHeight/2);const before=await list.evaluate(el=>el.scrollTop);assert.ok(before>100);assert.equal(await details.evaluate(el=>el.scrollTop),0);assert.equal(await page.evaluate(()=>scrollY),0);
  const selectedName=await list.locator('button').evaluateAll(buttons=>{const b=buttons.find(b=>b.getBoundingClientRect().top>150&&b.getBoundingClientRect().bottom<750);if(!b)throw Error('No visible row');const name=b.querySelector('strong').textContent;b.click();return name});
  await page.waitForFunction(({type,selectedName})=>document.querySelector('.record-detail-scroll h1')?.textContent===(type==='order'?'Order '+selectedName:selectedName),{type,selectedName});await page.waitForSelector('.record-list-scroll');
  assert.ok(Math.abs(await list.evaluate(el=>el.scrollTop)-before)<5,'selection lost list position');assert.equal(await details.evaluate(el=>el.scrollTop),0);
  await details.evaluate(el=>el.scrollTop=300);assert.ok(await details.evaluate(el=>el.scrollTop)>100);assert.equal(await page.evaluate(()=>scrollY),0);
  await page.goBack();await page.getByRole('heading',{name,exact:true}).waitFor();await page.goForward();await page.waitForFunction(()=>!location.search.includes('-0'));
  await page.reload();await page.waitForSelector('.record-detail-scroll');assert.match(await details.innerText(),/Synthetic retained product/);assert.match(await details.innerText(),/Provider-reported/);
  const search=page.getByRole('textbox',{name:kind==='orders'?'Search Orders':'Search Customers'});
  const query=kind==='orders'?'SYN-12':'customer 12';
  await search.fill(query);await page.waitForFunction(()=>document.querySelectorAll('.record-list-scroll button').length<20);
  await list.locator('button').first().click();await page.waitForFunction(()=>document.querySelector('.record-detail-scroll h1')?.textContent.includes('12'));
  assert.equal(await search.inputValue(),query,'selection discarded search filter');assert.ok(await search.isVisible());
  await page.screenshot({path:path.join(out,kind+'-selected-desktop.png')});
  await page.evaluate(()=>window.__recordFixture.setTenant('tenant-b'));await page.waitForFunction(()=>document.querySelector('.record-detail-scroll')?.textContent.includes('tenant-b'));assert.doesNotMatch(await details.innerText(),/tenant-a/);assert.equal(await search.inputValue(),'','tenant switch retained another tenant filter');
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:`Browse ${kind}`}).click();await page.getByRole('dialog').waitFor();assert.ok(await list.isVisible());
  assert.equal(await page.getByRole('textbox',{name:kind==='orders'?'Search Orders':'Search Customers'}).evaluate(el=>el===document.activeElement),true);await page.getByRole('textbox',{name:kind==='orders'?'Search Orders':'Search Customers'}).fill('12');await page.waitForFunction(()=>document.querySelectorAll('.record-list-scroll button').length<20);assert.equal(await page.getByRole('textbox',{name:kind==='orders'?'Search Orders':'Search Customers'}).evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);assert.ok(await details.isVisible());assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(out,kind+'-mobile.png')});await page.setViewportSize({width:390,height:320});await page.waitForFunction(()=>document.documentElement.scrollHeight<=innerHeight+2);assert.ok(await details.isVisible());await page.setViewportSize({width:1440,height:900});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.screenshot({path:path.join(out,kind+'-desktop.png')});
  assert.deepEqual(errors,[]);results.push({kind,automaticReadRefresh:true,detailsRemainDuringRefresh:true,independentScroll:true,selectionPreserved:true,backForwardRefresh:true,commerceWithoutJourney:true,tenantReset:true,searchPreserved:true,mobileDialogKeyboard:true,smallViewport:true,mobile:true,geometry});await page.close();
 }
 const receipt={status:'PASS',syntheticOnly:true,productionRequests:0,results};writeFileSync(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({artifactDirectory:out,...receipt}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
