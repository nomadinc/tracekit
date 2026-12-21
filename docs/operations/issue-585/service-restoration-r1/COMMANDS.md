# Restoration only — inactive until exact owner approval

No new build, schema operation, readiness activation or historical publication. Existing schema remains. Old serving code restores normal ingestion while publication correction is prepared separately. Mitch beta is not declared complete.

Verify private captured schedule SHA and obtain a separate owner signature over this exact restoration request (it binds that capture), using the existing key/fingerprint and `tracekit-issue585-admin-release` namespace. Preserve signature locally; do not replace the failed publication grant or receipt. This explicitly authorizes control restoration without historical acceptance.

Existing CLI / operator; commands execute only after approval and fresh prechecks:

```sh
/Users/nomadm/.npm/_npx/fc23813621ce8aaa/node_modules/node/bin/node /private/tmp/issue585-grantd-vercel-cli/node_modules/vercel/dist/vc.js rollback dpl_FWCkRWM6LihXNjEK2zzU1hQ8uYbE --scope tracekit --yes --json
```

Verify Current, app.trace-kit.io, tracekit-eta.vercel.app and original five cron targets against sealed preimages; preserve preview. Read-only unauthorized webhook probes must return the original authentication rejection, rather than candidate runtime-disabled 404; no synthetic order is submitted.

Cloudflare: one POST to `https://api.cloudflare.com/client/v4/accounts/d1517c73e346286969b2ca57d7af7abf/workers/scripts/tracekit-api/deployments` using exact `core.body` in request.json, existing private OAuth. Verify exact old immutable version metadata SHA `20690e638cf931fed585640d284d6e0b11845366b749763c92ce3e449bf9c4e2`, traffic 100%, prior bindings and unchanged continuous-runtime before/after. No new version upload.

Then stage only the approved firewall removal:

```sh
/Users/nomadm/.npm/_npx/fc23813621ce8aaa/node_modules/node/bin/node /private/tmp/issue585-grantd-vercel-cli/node_modules/vercel/dist/vc.js firewall rules remove rule_issue585_fixed_release_next29_webhook_hold_vFumYC --confirm-name rule_issue585_fixed_release_next29_webhook_hold_vFumYC --project prj_vHEklwWR4NABtKnmlasXrDNbudfH --scope tracekit
```

**Owner publication checkpoint:** after the exact removal-only draft is staged, the operator supplies its actual effects digest and a short owner command. Owner publishes once with `firewall publish --confirm-name tracekit --effects-digest ACTUAL_INSPECTED_DIGEST --project prj_vHEklwWR4NABtKnmlasXrDNbudfH --scope tracekit`. A digest cannot truthfully exist before staging; never substitute the old add-rule digest. No unrelated drafts may be included. Active config must equal prior config apart from the removed rule.

Finally trusted administrator opens one transaction, verifies current schema/trigger, zero publication state and capture SHA, loads exactly three private capture records into temporary issue585_restore, and executes schedule-resume-body.sql. Capture returned 3 full pre/postimages to new private 0600 receipt, fsync/checksum/readback BEFORE one COMMIT. Never run this SQL through autocommit or a generic SQL plugin. No direct schedule_version assignment, cursor/lease resets or generic enabled=true UPDATE. Use previously tested trigger-aware restoration contract (6/6 native tests); stale rows stop restoration.

Unknown provider/COMMIT outcome => stop and read-only reconcile, never re-dispatch. Preserve STOP, all private evidence, schema, credentials, account access and business records.
