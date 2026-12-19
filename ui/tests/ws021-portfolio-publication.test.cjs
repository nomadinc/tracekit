const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');
const authorization = require('../lib/mission-control/persistent-context.ts');
const { summarizeOrderEvidence } = require('../lib/mission-control/order-evidence-summary.ts');
const { createScopedCoreProxy } = require('../lib/identity/scoped-core-runtime.ts');

function fixture(handler, change, selected = false) {
  const organization = { id: 'stem', accountId: 'account' };
  const context = { id: 'context', organizationId: 'stem' };
  const initial = {
    user: { id: 'actor', status: 'active' }, externalWorkosUserId: 'workos-actor',
    membership: { id: 'membership', accountId: 'account', organizationId: 'stem', role: 'client-read-only', status: 'active' },
    activeAccount: { id: 'account' }, activeOrganization: organization, availableOrganizations: [organization],
    accessibleBusinessContexts: [context], activeBusinessContextId: context.id, permissionOverrides: [],
    effectivePermissions: ['organizations.view', 'orders.view', 'financials.view', 'orders.view_financials'],
  };
  let session = initial;
  let rows = [{ id: 'context', organization_id: 'stem', status: 'active' }];
  let calls = 0, contextReads = 0, financialReads = 0;
  const resolve = async () => {
    calls++;
    return { kind: 'authenticated', session, legacySession: {} };
  };
  const persistence = {
    count: async () => rows.length,
    request: async () => {
      contextReads++;
      if (financialReads && change === 'failure') throw Error('Context verification unavailable');
      return rows;
    },
  };
  function completeRead() {
    financialReads++;
    if (change === 'context') rows = [{ ...rows[0], id: 'replacement-context' }];
    if (change === 'access') session = { ...initial, accessibleBusinessContexts: [] };
    if (change === 'permission') session = { ...initial, effectivePermissions: initial.effectivePermissions.slice(0, -1) };
  }
  const { scopedCoreGet } = createScopedCoreProxy({
    resolveSession: resolve, apiBaseUrl: () => 'https://core.invalid', adminSecret: () => 'fixture',
    fetch: async () => {
      completeRead();
      return Response.json({ orders: [{ order: { gross_amount: '25', currency: 'USD' } }] });
    },
  });
  const deps = {
    'server-only': {},
    '@/lib/identity/application-session': { resolveApplicationSession: resolve },
    '@/lib/identity/scoped-core-proxy': { scopedCoreGet },
    '@/lib/product-costs/profitability-owner': { profitabilityOwnerKey: () => 'owner' },
    '@/lib/commerce/supabase-control-repository': { commercePersistenceRequest: persistence.request, commercePersistenceCount: persistence.count },
    '@/lib/mission-control/persistent-context': authorization,
    '@/lib/mission-control/aggregate-window': {},
    '@/lib/mission-control/order-evidence-summary': { summarizeOrderEvidence },
    '@/lib/mission-control/financial-series': {
      readFinancialSeries: async (original, options, db) => {
        if (!selected) await authorization.requireMissionControlPortfolio(original, 'stem', db);
        assert.equal(options.mode, selected ? 'business_context' : 'authorized_organization_portfolio');
        completeRead();
        return { totals: { USD: { observed_order_value: { value: '25' } } } };
      },
    },
  };
  const source = fs.readFileSync(`app/api/mission-control/${handler}/route.ts`, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext('(function(require,module,exports){' + compiled + '\n})', { URL, URLSearchParams, Response })(
    id => { assert.ok(id in deps, id); return deps[id]; }, module, module.exports,
  );
  const query = handler === 'order-value' ? 'workspace_id=stem&context=context' :
    `from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z&mode=${selected ? 'business_context' : 'authorized_organization_portfolio'}&granularity=day&platform=next29&request_id=00000000-0000-4000-8000-000000000001`;
  return {
    run: () => module.exports.GET(new Request(`https://preview.invalid/?${query}`)),
    stats: () => ({ calls, contextReads, financialReads }),
  };
}

for (const handler of ['financial-series', 'order-value']) {
  for (const change of ['context', 'access', 'permission', 'failure', 'unchanged']) {
    test(`${handler} portfolio publication with ${change}`, async () => {
      const { run, stats } = fixture(handler, change);
      const response = await run();
      const body = await response.text();
      assert.equal(response.status, change === 'unchanged' ? 200 : 404);
      assert.equal(body.includes('25'), change === 'unchanged');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(stats(), { calls: 2, contextReads: ['access', 'permission'].includes(change) ? 1 : 2, financialReads: 1 });
    });
  }
}

test('selected context uses the existing single-scope read path', async () => {
  const { run, stats } = fixture('financial-series', 'unchanged', true);
  assert.equal((await run()).status, 200);
  assert.deepEqual(stats(), { calls: 1, contextReads: 0, financialReads: 1 });
});
