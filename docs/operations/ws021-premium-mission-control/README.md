# Executive Mission Control — isolated development candidate

Base: f7d710b19298ef615e865d1858e46b4f9afe1419. This branch does not change the accepted Product Costs + COGS release.

## Run locally

Use this branch, the existing locked dependencies (`cd ui && npm ci`), and existing approved local development bindings. `npm run dev` runs the existing authenticated application. Do not copy credentials or enable provider calls for this design work. No database changes or new environment bindings.

## Delivered

Shared dark executive layout inside the existing shell. Eight financial cards; authorized configured COGS and shipping/contribution summaries retain exact decimal strings. Existing client-owned profitability fetch, request IDs, identity validation, generation fencing and authorization remain unchanged. Operational order/customer reads retain their existing endpoints and now clear on session-object replacement as well as scope changes.

Responsive Recharts revenue series uses only authorized loaded order values. Today/yesterday/7/30/90/custom UTC controls, hourly/daily buckets, currency selection, revenue toggle, tooltips and explicit null gaps. Decimal sums use the existing shared exact-decimal adder before bounded visualization conversion. Unsafe/malformed amounts remain gaps. Seven unsupported financial series are disabled. Prior-period selection explicitly reports incomplete coverage rather than comparing biased samples.

Operational counts and recent Orders/Customers/Offers retain direct navigation. Sample coverage warnings and input gaps drive evidence-backed observations. Conversion/risk/acquisition ratios remain unavailable without qualified denominators. Business Context order allocation remains unavailable pending BC-ORD-01; organization operational evidence is not relabeled as context totals.

## WS-001 / Prompt 122 coordination boundary

No Prompt 122 implementation artifact was supplied to this workspace. No backend implementation is invented. Current profitability payload has per-order COGS/contribution but no per-order timestamp/gross field in the result and supplies a fixed current read window. It cannot supply dated COGS, complete profit, fees/payouts/refunds/chargebacks/ad spend, period comparisons, CPA or ROAS.

Required follow-up contract: independently authorized currency-separated dated metric observations, source/coverage/freshness, period bounds and completeness, qualified ratio denominators and stable owner/request identity. Preserve current grants and null-context policy; no BC-ORD-01 decision is made here. Chart controls currently filter the loaded order sample, not a new server aggregation. Cost summary explicitly labels its independent read window. Unsupported metrics and complete-period revenue remain unavailable.

## Verification

27 mounted/presentation/ownership/operational tests; 125 focused Product Costs/profitability/transport/Mission Control tests. One previous server-markup assertion expected all currency groups inline; replaced with selected-currency markup checks plus an actual mounted currency-switch test proving unavailable EUR never becomes zero and GBP amounts disappear. Existing ownership assertions were retained; harness import wiring added only.

Unscoped `tsc --noEmit` includes historical test-type failures; use the repository's application/production TypeScript configurations, which are the release checks. Original unscoped output retained in evidence. Final build and TypeScript logs accompany this candidate. No customer/browser or production acceptance is claimed.

## Offline preview

Mission-Control-Executive-Preview.html is a self-contained interactive layout preview compiled from the actual financial presentation/chart components with empty data. It has no credentials, API requests or financial fixtures. It is separate from the deployed application and is not authentication or runtime acceptance evidence.

## Release boundary

No deployment, SQL, credential, permission, customer-cost or provider operation. Do not promote or merge this candidate into the current release without separate coordination/approval. Existing Product Costs + COGS hosted acceptance continues independently.
