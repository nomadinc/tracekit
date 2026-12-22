import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {auditAccountReadiness} from './lib/account-readiness.mts';
const args=process.argv.slice(2),opt:Record<string,string>={};
for(let i=0;i<args.length;i+=2){if(!['--snapshot','--output','--service'].includes(args[i])||!args[i+1])throw Error('Usage: --output NEW_DIRECTORY [--snapshot PRIVATE_JSON | --service EXISTING_PGSERVICE]');opt[args[i]]=args[i+1];}
if(!opt['--output']||!!opt['--snapshot']===!!opt['--service'])throw Error('Choose exactly one read-only source and a new output directory');
let snapshot;
if(opt['--snapshot'])snapshot=JSON.parse(await readFile(opt['--snapshot'],'utf8'));
else{
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(opt['--service']))throw Error('Invalid service name');
 const sql=await readFile(new URL('./sql/account-readiness.sql',import.meta.url),'utf8');
 const coverage=await readFile(new URL('./sql/publication-coverage-health.sql',import.meta.url),'utf8');
 const body=execFileSync('psql',['-XqAt','--no-password','-v','ON_ERROR_STOP=1',`service=${opt['--service']}`,'-c','BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;SET LOCAL plan_cache_mode=force_generic_plan;'+sql+'\n'+coverage+'\nROLLBACK;'],{encoding:'utf8',timeout:30000,maxBuffer:5_000_000,env:{...process.env,PGAPPNAME:'tracekit-readiness-health',PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=10000 -c lock_timeout=2000'}});
 const rows=body.trim().split('\n');
 if(rows.length!==2)throw Error('Incomplete database health response');
 snapshot=JSON.parse(rows[0]);
 const candidates=JSON.parse(rows[1]);
 if(!Array.isArray(candidates))throw Error('Incomplete publication coverage response');
 snapshot.candidates=candidates;
}
const result=auditAccountReadiness(snapshot);await mkdir(opt['--output'],{mode:0o700});await writeFile(resolve(opt['--output'],'health.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify(result));process.exitCode=result.errors?1:0;
