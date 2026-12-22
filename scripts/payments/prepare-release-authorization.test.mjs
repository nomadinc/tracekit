import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareReleaseAuthorization } from './prepare-release-authorization.mjs';
const input = { sourceSha:'a'.repeat(40),projectId:'prj_synthetic',workosClientId:'client_synthetic' };
test('no deployment means no invented callback or executable authorization', () => {
 const p=prepareReleaseAuthorization(input); assert.equal(p.authorized,false);assert.equal(p.executionIncluded,false);assert.equal(p.workos.callback,null);assert.equal(p.workos.proposedBody,null);
});
test('exact new deployment callback is additive and preserves default/environment', () => {
 const list=['https://app.trace-kit.io/auth/callback'];const original=JSON.stringify(list);
 const p=prepareReleaseAuthorization({...input,deploymentId:'dpl_synthetic',uiOrigin:'https://tracekit-synthetic-tracekit.vercel.app',existingRedirects:list});
 assert.deepEqual(p.workos.proposedBody,{uri:'https://tracekit-synthetic-tracekit.vercel.app/auth/callback',default:false});assert.equal(p.workos.wildcards,false);assert.equal(JSON.stringify(list),original);assert.equal(p.authorized,false);
});
test('existing callback causes no registry write; incorrect origins fail closed', () => {
 const origin='https://tracekit-synthetic-tracekit.vercel.app';
 assert.equal(prepareReleaseAuthorization({...input,deploymentId:'dpl_synthetic',uiOrigin:origin,existingRedirects:[`${origin}/auth/callback`]}).workos.proposedAction,'none_already_registered');
 for(const uiOrigin of ['http://tracekit-synthetic-tracekit.vercel.app',`${origin}/other`,`${origin}?code=anything`,'https://untrusted.example','https://tracekit-*-tracekit.vercel.app']) assert.throws(()=>prepareReleaseAuthorization({...input,uiOrigin}),/exact_tracekit_deployment_origin_required/);
});
