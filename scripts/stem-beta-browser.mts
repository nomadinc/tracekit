import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile,mkdtemp,readdir } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createStemBetaCoreFixture } from '../ui/tests/helpers/stem-beta-core.ts';

// Standalone synthetic browser runner. No application deployment or env loading.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),ui=resolve(root,'ui');
const require=createRequire(resolve(ui,'package.json'));
const {build}=require('esbuild');
const fixture=await createStemBetaCoreFixture();
const output=await mkdtemp(resolve(tmpdir(),'stem-beta-browser-'));
const identity={session:{authenticated:true,identity:{id:'actor',role:'client-read-only'},activeOrganizationId:fixture.org,activeBusinessContextId:'workspace',developmentOnly:false},organizations:[{id:fixture.org,accountId:fixture.account,name:'Synthetic Stem Labs'}],setActiveOrganization:()=>{},setActiveBusinessContext:()=>{}};
const stubs:Record<string,string>={
 'next/link':`import React from 'react';export default function Link({href,children,...rest}){return React.createElement('a',{...rest,href},children);}`,
 'next/navigation':`export const useRouter=()=>({replace:p=>history.replaceState(null,'',p),push:p=>location.assign(p)});export const useSearchParams=()=>new URLSearchParams(location.search);`,
 '@/components/identity/identity-provider':`export const useIdentity=()=>globalThis.betaIdentity;`,
 '@/components/identity/access-control':`export const AccessBoundary=({children})=>children;`,
 '@/components/layout/shell-drawer':`export const useShellDrawer=()=>({closeDrawer(){},openDrawer(){}});`,
 './financial-period-dashboard':`export const FinancialPeriodDashboard=({activity})=>activity;`,
};
await build({stdin:{resolveDir:ui,contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {MissionControlData} from './components/mission-control/mission-control-data';
 import {CustomerWorkspace} from './components/customers/customer-workspace';
 import {OrderWorkspace} from './components/orders/order-workspace';
 globalThis.betaIdentity=${JSON.stringify(identity)};
 const org=${JSON.stringify(fixture.org)};
 const View=location.pathname==='/customers'?CustomerWorkspace:location.pathname==='/orders'?OrderWorkspace:MissionControlData;
 createRoot(document.getElementById('app')).render(React.createElement(View,{organizationId:org,businessContextId:'workspace'}));
 document.getElementById('ingest').onclick=async()=>{const r=await fetch('/fixture/ingest',{method:'POST'});if(r.ok)location.assign('/');};
 `},bundle:true,platform:'browser',format:'esm',jsx:'automatic',outfile:resolve(output,'app.js'),tsconfig:resolve(ui,'tsconfig.json'),define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'isolated-browser-bindings',setup(b:any){b.onResolve({filter:/.*/},(a:any)=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},(a:any)=>({contents:stubs[a.path],resolveDir:ui}));}}]});
let css='body{background:#020617;color:#e2e8f0;font:15px system-ui;margin:24px}nav{display:flex;gap:24px;margin-bottom:24px}button,a{color:#7dd3fc}';
try{for(const name of await readdir(resolve(ui,'.next-build/static/css')))if(name.endsWith('.css'))css+=await readFile(resolve(ui,'.next-build/static/css',name),'utf8');}catch{}
const html=`<!doctype html><html><head><title>Stem beta synthetic integration</title><link rel="stylesheet" href="/app.css"></head><body><aside style="padding:12px;border:1px solid #475569;margin-bottom:20px">SYNTHETIC ISOLATED TEST — native PGlite + actual Core/API/read repositories + actual explorer components. Financial chart/identity/navigation bindings are test adapters. No live customers or production credentials.</aside><nav><a href="/">Home / Mission Control</a><a href="/customers">Customers</a><a href="/orders">Orders</a><button id="ingest">Ingest eligible synthetic order / retry</button></nav><main id="app"></main><script type="module" src="/app.js"></script></body></html>`;
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url||'/','http://127.0.0.1:3586');
 if(url.pathname==='/app.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(await readFile(resolve(output,'app.js')));return;}
 if(url.pathname==='/app.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);return;}
 if(url.pathname==='/overview'){res.writeHead(307,{Location:'/'});res.end();return;}
 if(url.pathname==='/fixture/ingest'&&req.method==='POST'){await fixture.ingest('beta-104','Synthetic Carol');res.writeHead(200);res.end('synthetic order persisted and published');return;}
 if(url.pathname.startsWith('/api/')){const result=await fixture.api(url.pathname+url.search);res.writeHead(result.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(await result.text());return;}
 res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end(html);
 }catch(error:any){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});
server.listen(3586,'127.0.0.1',()=>console.log('Synthetic Stem beta browser ready: http://127.0.0.1:3586 (2 customers, 3 orders).'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>void fixture.db.close().then(()=>process.exit())));
