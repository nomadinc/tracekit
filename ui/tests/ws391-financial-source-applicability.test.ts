import test from 'node:test';
import assert from 'node:assert/strict';
import { financialSourceAccounts } from '../lib/mission-control/financial-source-applicability';
import { coversProfitWindow } from '../lib/mission-control/commerce-profit-coverage';

test('configured external emitter with zero events cannot be omitted or qualified without completion proof', () => {
  const connections = [{id:'shop',provider:'shopify'}, {id:'processor',provider:'external_processor'}];
  const accounts = [{id:'shop-account',connection_id:'shop'}, {id:'processor-account',connection_id:'processor'}];
  const applicable = financialSourceAccounts(connections, accounts, ['shopify']);
  assert.deepEqual(applicable.moneySources.map(account => account.id), ['shop-account','processor-account']);
  assert.equal(coversProfitWindow([], {stream:'processing_fees',connectionId:'processor',providerAccountId:'processor-account'},
    'USD', Date.parse('2026-10-30Z'), Date.parse('2026-11-29Z'), Date.parse('2026-11-30Z')), false);
});

test('historical applicability retains every potential expense emitter while sale cohorts remain separate', () => {
  const connections = [{id:'n',provider:'next29',status:'revoked'}, {id:'s',provider:'shopify'},
    {id:'e',provider:'everflow',status:'disabled'}, {id:'x',provider:'unknown'}];
  const accounts = connections.map(connection => ({id:connection.id+'a',connection_id:connection.id}));
  const result = financialSourceAccounts(connections, accounts, ['next29']);
  assert.deepEqual(result.commerce.map(account => account.id), ['na']);
  assert.deepEqual(result.affiliates.map(account => account.id), ['ea']);
  assert.deepEqual(result.moneySources.map(account => account.id), ['na','sa','xa']);
});

test('configured emitter without an account and duplicate account identity are ambiguous', () => {
  assert.equal(financialSourceAccounts([{id:'external',provider:'processor'}], [], ['shopify']).ambiguous, true);
  assert.equal(financialSourceAccounts([{id:'external',provider:'processor'}],
    [{id:'a',connection_id:'external'},{id:'a',connection_id:'external'}], ['shopify']).ambiguous, true);
});
