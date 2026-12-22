// Existing CLI only; no new deployment API or service. Disabled without the exact
// request digest argument. That digest binds the command, not proof of approval:
// the trusted operator MUST verify the recorded owner authorization/window first.
// Secret-bearing argv is assigned only inside this process, never OS argv/logs.
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path'; import {pathToFileURL} from 'node:url';
const [file,requestFile,approvalFile,approvedDigest] = process.argv.slice(2);
if (!file || !requestFile || !approvalFile || !/^[a-f0-9]{64}$/.test(approvedDigest||'')) throw Error('Disabled: exact approved request digest and private invocation required');
const real=fs.realpathSync(file),st=fs.lstatSync(file);
if (real!==path.resolve(file)||!st.isFile()||st.uid!==process.getuid()||(st.mode&0o777)!==0o600) throw Error('Private invocation custody mismatch');
const raw=fs.readFileSync(requestFile);if(crypto.createHash('sha256').update(raw).digest('hex')!==approvedDigest)throw Error('Request drift');
const request=JSON.parse(raw),approval=JSON.parse(fs.readFileSync(approvalFile)),v=JSON.parse(fs.readFileSync(file));
if(approval.authorized!==true||approval.requestSha256!==approvedDigest||!approval.ownerApprovalUtc||!approval.ownerApprovalReceiptSha256||!Number.isFinite(Date.parse(approval.ownerApprovalUtc))||Date.now()<Date.parse(approval.ownerApprovalUtc)||Date.now()-Date.parse(approval.ownerApprovalUtc)>7200000)throw Error('Recorded owner approval/window required');
if(v.source!==request.source||v.requestId!==request.id||v.cli!=='/private/tmp/issue585-grantd-vercel-cli/node_modules/vercel/dist/vc.js'||!v.cwd||!Array.isArray(v.argv)||v.argv[0]!=='deploy'||!v.argv.includes('--prod')||!v.argv.includes('--skip-domain')||v.argv.includes('--force'))throw Error('Invocation drift');
// Requiring the explicit approved invocation hash prevents using the wrapper as
// a general argument-forwarding channel. Unknown outcome is never auto-retried.
if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==approval.privateInvocationSha256)throw Error('Private invocation is not bound to approved record');
const marker=file+'.attempted';fs.closeSync(fs.openSync(marker,'wx',0o600));process.chdir(v.cwd);process.argv=[process.execPath,v.cli,...v.argv];
await import(pathToFileURL(v.cli).href);
