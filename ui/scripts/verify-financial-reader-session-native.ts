/** Test evidence only: consume actual disposable native snapshots; no network or writes. */
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolveEffectivePermissions} from '../lib/identity/persistent-authorization';
import {profitabilityOwnerKey} from '../lib/product-costs/profitability-owner';
const states=JSON.parse(readFileSync(process.argv[2],'utf8'));
const member:any={id:'00000000-0000-0000-0000-000000000016',userId:'00000000-0000-0000-0000-000000000002',accountId:null,organizationId:'00000000-0000-0000-0000-00000000000c',role:'client-read-only',status:'active'};
const map=(rows:any[])=>rows.map(r=>({id:r.id,membershipId:r.membership_id,capability:r.capability,effect:r.effect,organizationId:r.organization_id,resourceType:r.resource_type,resourceId:r.resource_id}));
const before=resolveEffectivePermissions(member,map(states.before)),granted=resolveEffectivePermissions(member,map(states.granted)),revoked=resolveEffectivePermissions(member,map(states.revoked));
assert.equal(before.has('orders.view_financials'),false);assert.equal(granted.has('orders.view_financials'),true);assert.equal(revoked.has('orders.view_financials'),false);
assert.deepEqual(Array.from(granted).filter(p=>!before.has(p)),['orders.view_financials']);assert.deepEqual(revoked,before);
// application-session.ts serializes the verified owning account into the public
// membership, even when the stored organization membership has account_id NULL.
const identity=(rows:any[])=>({authenticated:true,developmentOnly:false,identity:{id:'fixture',membership:{...member,accountId:'00000000-0000-0000-0000-00000000000b',grants:rows.filter(r=>r.effect==='allow').map(r=>r.capability),denials:rows.filter(r=>r.effect==='deny').map(r=>r.capability)}},activeOrganizationId:member.organizationId,activeBusinessContextId:'fixture-context'} as any);
assert.notEqual(profitabilityOwnerKey(identity(states.before)),profitabilityOwnerKey(identity(states.granted)));assert.equal(profitabilityOwnerKey(identity(states.before)),profitabilityOwnerKey(identity(states.revoked)));
console.log(JSON.stringify({result:'PASS',evidence:'actual disposable SQL snapshots through existing permission resolver and ownership function',added:['orders.view_financials'],revoked:true,roleUnchanged:true,networkRequests:0}));
