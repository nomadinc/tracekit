/** Offline source-preservation check; never merges, deploys or activates. */
import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
const contract=JSON.parse(readFileSync(new URL('./payment-integration-contract.json',import.meta.url),'utf8'));
const ref=process.argv[2];if(!/^[a-f0-9]{40}$/.test(ref||''))throw Error('Exact candidate commit required');
execFileSync('git',['merge-base','--is-ancestor',contract.required_ancestor,ref]);
for(const [path,expected] of Object.entries(contract.preserve_exact_files)){const raw=execFileSync('git',['show',`${ref}:${path}`]);if(createHash('sha256').update(raw).digest('hex')!==expected)throw Error('Required correction/gate changed: '+path)}
const index=execFileSync('git',['show',`${ref}:api/src/index.ts`],{encoding:'utf8'});for(const statement of contract.preserve_index_statements||[])if(!index.includes(statement))throw Error('Required exact-order Core dispatch changed');
const pkg=JSON.parse(execFileSync('git',['show',`${ref}:ui/package.json`],{encoding:'utf8'}));if(!pkg.scripts['test:release-client'].includes(contract.required_test_command_member))throw Error('Core-client regression gate omitted');
console.log(JSON.stringify({status:'REQUIRED_CUSTOMER_ORDER_SOURCE_PRESERVED',candidate:ref,providerCompatibilityProven:false,productionAuthorized:false}));
