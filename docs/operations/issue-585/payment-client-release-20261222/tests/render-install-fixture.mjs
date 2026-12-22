// Reuse only the existing minimal payment database fixture. Do not run the
// provider test groups or full-schema rehearsal. No network/database access.
import fs from 'node:fs';import assert from 'node:assert/strict';import path from 'node:path';import {createRequire} from 'node:module';
const source=path.resolve(process.argv[2]),out=process.argv[3],require=createRequire(path.join(source,'ui/package.json')),ts=require('typescript');
const raw=fs.readFileSync(path.join(source,'ui/tests/payment-provider-database.test.ts'),'utf8');
let body=raw.slice(raw.indexOf('function table('),raw.indexOf('async function tenant('));
body=body.replace(/  const db = process\.env\.PAYMENT_TEST_PG_SOCKET[^\n]+\n/,'  const db = __capture;\n').split('\n').filter(x=>!x.includes('await db.exec(file("20261222')).join('\n');
assert(!body.includes('new PGlite')&&!body.includes('await isolatedPaymentPostgres'));
const commands=[];const code=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
const run=new Function('assert','file','__capture',code+';return database();');
await run(assert,name=>fs.readFileSync(path.join(source,'supabase/migrations',name),'utf8'),{exec:async s=>commands.push(s)});
fs.writeFileSync(out,commands.join('\n')+'\nCREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, name text, statements text[]);\n');
console.log(JSON.stringify({fixture:'existing-minimal-payment-schema',statements:commands.length,payment_migrations_applied:0,network:false}));
