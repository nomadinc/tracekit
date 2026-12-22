import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleVisibleRecordRefresh } from '../components/records/record-workspace';
test('visible refresh is serial, pauses when hidden and stops before owner disposal',async()=>{
 let tick:()=>void=()=>{},visible=true,cancelled=false,calls=0,finish:()=>void=()=>{};
 const stop=scheduleVisibleRecordRefresh(()=>{calls++;return new Promise<void>(resolve=>finish=resolve)}, {every:fn=>{tick=fn;return 1 as any},cancel:()=>{cancelled=true},visible:()=>visible});
 tick();await Promise.resolve();assert.equal(calls,1);tick();await Promise.resolve();assert.equal(calls,1);
 finish();await new Promise(r=>setImmediate(r));visible=false;tick();await Promise.resolve();assert.equal(calls,1);
 visible=true;tick();await Promise.resolve();assert.equal(calls,2);stop();assert.equal(cancelled,true);finish();await new Promise(r=>setImmediate(r));tick();await Promise.resolve();assert.equal(calls,2);
});
