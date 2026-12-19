import test from 'node:test';import assert from 'node:assert/strict';
import { financialReportingWindow } from '../lib/mission-control/reporting-window';
test('fixed UTC end selects the accepted recognition interval without changing source dates',()=>{
 assert.deepEqual(financialReportingWindow(new Date('2026-12-01Z'),30,'2026-11-29'),{from:'2026-10-30T00:00:00.000Z',to:'2026-11-29T00:00:00.000Z'});
});
test('rejects future and malformed UTC reporting dates',()=>{
 for(const end of ['2027-01-01','2026-02-30','11/29/2026'])assert.throws(()=>financialReportingWindow(new Date('2026-12-01Z'),30,end));
});
