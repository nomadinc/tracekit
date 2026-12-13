import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Synthetic/local only. No env files, provider calls, deployments or SQL clients.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
if(process.versions.node!=='24.24.0') throw Error('Use Node 24.24.0 (see .node-version).');
for(const [name,version] of [['@electric-sql/pglite','0.3.14'],['tsx','4.23.1']]) {
  if(JSON.parse(readFileSync(resolve(root,'ui/node_modules',name,'package.json'))).version!==version) throw Error(`Install the UI lockfile: ${name} must be ${version}`);
}
const out=resolve(process.argv[2]||'/private/tmp/tracekit-585-run');mkdirSync(out,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const migration='supabase/migrations/20261211200000_business_context_publication.sql';
if(sha(readFileSync(resolve(root,migration)))!=='7349a4aa5d46f4f96ca38fe1af3e349b2797d26fac968ab11d6516da743ae1fd') throw Error('Frozen Amendment 2 migration changed.');
const git=(...args)=>spawnSync('git',args,{cwd:root,encoding:'utf8'}).stdout.trim();
const sourceFiles=git('ls-files','--cached','--others','--exclude-standard').split('\n').filter(p=>/^(api\/src\/|ui\/(app|components|lib|tests|scripts)\/|ui\/(package.*json|.*config.*)|scripts\/test-stem-beta.mjs|supabase\/migrations\/20261211200000)/.test(p));
const sourceDigest=sha(sourceFiles.map(p=>`${p}\0${sha(readFileSync(resolve(root,p)))}`).join('\n'));
const receipt={node:process.version,pglite:'0.3.14',tsx:'4.23.1',commit:git('rev-parse','HEAD'),source_sha256:sourceDigest,lock_sha256:sha(readFileSync(resolve(root,'ui/package-lock.json'))),migration_sha256:sha(readFileSync(resolve(root,migration))),custody:'developer; independent reviewer replay still required',database:'serial synthetic PGlite; no hosted PostgREST/concurrent PostgreSQL',started_at:new Date().toISOString(),results:[],release_ready:false};
const stages=[
 ['native',['ui','scripts/run-tests.mjs','context-publication.test.ts']],
 ['forward',['ui','scripts/run-tests.mjs','stem-beta-forward-ingestion.test.ts']],
 ['writers',['ui','scripts/run-tests.mjs','stem-beta-writer-adapters.test.ts','next29-financial-persistence.test.ts','next29-m14-webhook-runtime-ui.test.ts']],
 ['readers',['ui','scripts/run-tests.mjs','stem-labs-next29-routing.test.ts','customer-repository.test.ts','order-repository.test.ts','mission-control-repository.test.ts','mission-control-portfolio.test.ts','ws001-financial-series.test.ts','ws001-product-cost-profitability.test.ts','mcp-journey-scope-regression.test.ts']],
 ['core',['.','--import','./ui/node_modules/tsx/dist/loader.mjs','--test','api/src/customer-explorer.test.ts','api/src/ws020-customer-orders.test.ts','api/src/ws021-explorer-native-scope.test.ts']],
 ['mounted',['ui','--test','tests/explorer-cross-page.mounted.test.cjs']],
 ['canonical',['ui','scripts/run-tests.mjs','canonical-mirror-cogs.test.ts','canonical-reporting-integration.test.ts']],
 ['build',['ui','scripts/next-lifecycle.mjs','build']],
];
let unexpected=false;
for(const [name,[cwd,...args]] of stages) {
  const r=spawnSync(process.execPath,args,{cwd:resolve(root,cwd),encoding:'utf8',maxBuffer:32*1024*1024,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'}});
  const log=(r.stdout||'')+(r.stderr||'');writeFileSync(resolve(out,`${name}.log`),log);
  const known=[
    'explicit selected context does not consume NULL-owned historical sources',
    'AMEND C 600 unrelated historical Shopify Orders cannot exhaust proof budget',
    'AMEND E canceled Shopify financial mirror may require canceled Next29 parent without recognizing either sale',
    'AMEND E canceled Shopify rows without financial events do not require proof reads',
  ];
  const knownOnly=name==='canonical'&&r.status===1&&known.every(n=>log.includes(`✖ ${n}`))&&/fail 4\b/.test(log);
  const status=r.status===0?'PASS':knownOnly?'KNOWN_BASELINE_FAILURES':'FAIL';
  receipt.results.push({name,status,exit_code:r.status,log_sha256:sha(log)});
  console.log(`${name}: ${status}`);if(r.status!==0&&!knownOnly)unexpected=true;
}
receipt.finished_at=new Date().toISOString();receipt.engineering_checks_pass=!unexpected;
writeFileSync(resolve(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
// A known financial failure is still a release gate, not a green release.
process.exitCode=receipt.results.every(r=>r.status==='PASS')?0:1;
