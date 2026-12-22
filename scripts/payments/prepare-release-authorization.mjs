#!/usr/bin/env node
// Emits a reviewable proposal only. No network, credentials or execution tools.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function prepareReleaseAuthorization({ sourceSha, deploymentId = null, uiOrigin = null, existingRedirects = null, workosClientId, projectId }) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha) || !/^client_[A-Za-z0-9]+$/.test(workosClientId) || !/^prj_[A-Za-z0-9]+$/.test(projectId)) throw new Error('exact_release_identity_required');
  if (deploymentId !== null && !/^dpl_[A-Za-z0-9]+$/.test(deploymentId)) throw new Error('invalid_deployment_identity');
  if (existingRedirects !== null && (!Array.isArray(existingRedirects) || !existingRedirects.every(value => typeof value === 'string'))) throw new Error('redirect_snapshot_required');
  let callback = null;
  if (uiOrigin !== null) {
    const origin = new URL(uiOrigin);
    if (origin.protocol !== 'https:' || !/^tracekit-[a-z0-9]+-tracekit\.vercel\.app$/.test(origin.hostname) || origin.origin !== uiOrigin || origin.username || origin.password) throw new Error('exact_tracekit_deployment_origin_required');
    callback = `${origin.origin}/auth/callback`;
  }
  const resolved = Boolean(deploymentId && callback && existingRedirects !== null);
  const alreadyRegistered = resolved && existingRedirects.includes(callback);
  return {
    authorized: false, executionIncluded: false, sourceSha, projectId, deploymentId,
    state: resolved ? 'EXACT_CALLBACK_PROPOSAL_REQUIRES_OWNER_AUTHORIZATION' : 'PENDING_NEW_DEPLOYMENT_ID_ORIGIN_AND_REGISTRY_SNAPSHOT',
    workos: { clientId: workosClientId, callback, existingCount: existingRedirects?.length ?? null,
      registrySnapshotSha256: existingRedirects === null ? null : createHash('sha256').update(JSON.stringify(existingRedirects)).digest('hex'),
      proposedAction: !resolved ? 'none_pending_exact_identity' : alreadyRegistered ? 'none_already_registered' : 'add_exact_redirect_uri',
      proposedBody: resolved && !alreadyRegistered ? { uri: callback, default: false } : null,
      preserveExistingRedirects: true, preserveDefaultRedirect: true, preserveClientAndEnvironment: true, wildcards: false },
    deploymentControls: { productionAliasChange: false, stopChanges: false, credentialActivation: false, liveImports: false,
      ignoredBuildStep: 'Preserve project default. A per-deployment override, if needed, requires an exact separate authorization; no retry or global change.' },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => i % 2 ? pairs : [...pairs, [value, all[i + 1]]], []));
  const proposal = prepareReleaseAuthorization({ sourceSha: args['--source-sha'], projectId: args['--project-id'], workosClientId: args['--workos-client-id'],
    deploymentId: args['--deployment-id'] ?? null, uiOrigin: args['--ui-origin'] ?? null,
    existingRedirects: args['--existing-redirects'] ? JSON.parse(readFileSync(args['--existing-redirects'], 'utf8')) : null });
  process.stdout.write(JSON.stringify(proposal, null, 2) + '\n');
}
