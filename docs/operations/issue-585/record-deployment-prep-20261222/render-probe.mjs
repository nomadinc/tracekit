import {readFileSync,writeFileSync} from 'node:fs';
const raw=readFileSync(new URL('./client-read-check.mjs',import.meta.url),'utf8').replace('export async function clientReadCheck','async function clientReadCheck');
writeFileSync(process.argv[2],raw+'\n// Invoke: await clientReadCheck(EXACT_PRIVATE_ACCOUNT_INPUT);\n',{flag:'wx',mode:0o600});
console.log('Prepared local browser-console probe; no browser, network or production operation executed.');
