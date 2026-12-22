import test from 'node:test';
import assert from 'node:assert/strict';
import {next29ProductionWebhookReady} from '../lib/commerce/next29-webhook-readiness.ts';
const revision='a'.repeat(40),row={singleton:true,revision,enabled:true,allow_scheduler_controls:true};
test('production webhook activates only with the exact existing approved runtime latch',async()=>{
 assert.equal(await next29ProductionWebhookReady(async path=>{assert.match(path,/singleton=eq.true/);assert.match(path,/enabled=eq.true/);assert.ok(!path.startsWith('rpc/'));return [row];},'true',revision),true);
});
for(const [name,rows] of [['empty',[]],['ambiguous',[row,row]],['disabled',[{...row,enabled:false}]],['wrong revision',[{...row,revision:'b'.repeat(40)}]],['scheduler hold',[{...row,allow_scheduler_controls:false}]]] as const)
 test(`production webhook stays inert for ${name}`,async()=>{assert.equal(await next29ProductionWebhookReady(async()=>[...rows],'true',revision),false);});
test('missing config performs no query; unavailable storage fails closed',async()=>{
 let reads=0;const read=async()=>{reads++;return [row];};assert.equal(await next29ProductionWebhookReady(read,'false',revision),false);assert.equal(await next29ProductionWebhookReady(read,'true','invalid'),false);assert.equal(reads,0);assert.equal(await next29ProductionWebhookReady(async()=>{throw Error('unavailable');},'true',revision),false);
});
