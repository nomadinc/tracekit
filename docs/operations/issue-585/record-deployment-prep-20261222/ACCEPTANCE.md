# Smallest actual-client acceptance session

Coordinate one actual client for Stem Labs (Mitch) and one authorized NH Discounts client. Anthony's administrator support session is supplementary and cannot count. No credentials/MFA, exported cookies, customer screenshots or payloads belong in GitHub. Preparation has not run these live candidate checks; candidate identities do not exist yet.

Use the same named users, exact immutable candidate targets and **identical** period/currency/provider/workspace mode before/after. Default example is the completed UTC30-day window ending2026-12-22T00:00:00Z, USD, next29, Selected Workspace. Confirm both organizations actually have qualified positive-control data for that choice. If not, select another common qualified period/provider before the first capture; do not compare different selections or silently broaden portfolio scope. New ingestion checks additionally inspect the current inventory outside that historical reporting window.

## One short session per client, repeated live

1. Sign in normally on the protected staged production-target UI, with exact callback and sign-out roots already registered under the conditional grant. Confirm ordinary client membership, selected organization/context and no View-as. Privately bind session/role/permission evidence and provider identities to the receipt.
2. Mission Control: exact selected filters; actual qualified/explicitly partial observations with retained evidence, correct scope and no outage/denial replaced by zero. Match authorized report responses and financial calculations to the working baseline using identical selections. Unavailable profit/fees/Offers/attribution remain truthful.
3. Customers: load full scoped inventory, search a known record, choose related history and available products/amounts. Scroll the list while details remain accessible. Choose another record, search, direct link, refresh, browser back/forward; repeat compact mobile layout/list dialog. No need to inspect hundreds of records manually: the read probe paginates the inventory.
4. Orders: choose one recent and one retained historical order, verify customer relationship/products/provider payment observations and unavailable qualified fields; independent scrolling and direct navigation. Confirm chronological dates/timezone and filters. No expectation that customer activity date equals purchase date.
5. Run the supplemental read probe in that signed-in browser. This makes only bounded same-origin GETs, one pass per page and no retry: at most100 Orders pages and100 Customers pages, two linked detail reads, one scoped report read and one foreign-hint denial. A larger dataset is BLOCKED/incomplete, not truncated PASS. No cookies/storage are read, no settings or business data are written. Avoid copying the resulting private organization IDs publicly. Public output can contain only sanitized counts/receipt digests.
6. Review explicit permission-denial evidence using an existing authorized restricted client where applicable, plus existing unchanged negative regressions. The positive client's foreign-hint rejection alone is not proof of every capability denial. Confirm no foreign tenant records appear.
7. After promotion repeat on the exact live build and Core. Observe normal natural ingestion/new eligible order visibility (no manufactured test order or sync-now). Private before/after inventory/financial comparison may be MATCH or explained natural data advance; do not expect fixed historical totals or duplicate Shopify fulfillment revenue.

Executable probe preparation:

```
node docs/operations/issue-585/record-deployment-prep-20261222/render-probe.mjs /private/tmp/tracekit-client-read-probe.js
```

The owner/operator can inspect the generated function and run it in the actual signed-in client browser console with the exact private input from `acceptance-input-template.json` (replace every placeholder). This is an optional operator checkpoint, not a request to export credentials. Existing authorized browser tooling may perform equivalent read-only checks. The function returns **SUPPLEMENTAL_READ_CHECKS_PASS**, explicitly not full release acceptance. It hashes observed response evidence without printing customer data/financial amounts. It cannot independently establish client identity, actual Core version, layout usability or ingestion; separately inspected private evidence is mandatory.

Final gate commands (existing tested source; reuse, do not rerun unchanged suites):

```
node scripts/release/validate-acceptance.mjs --phase pre --source 460a6030eb4cbd13ef1605b84db574bd96ddbc79 --receipt PRIVATE_PRE.json
node scripts/release/validate-acceptance.mjs --phase post --source 460a6030eb4cbd13ef1605b84db574bd96ddbc79 --receipt PRIVATE_POST.json --pre PRIVATE_PRE.json
```

If a transport-only successor is explicitly authorized, substitute its actual reviewed source consistently in all provider/receipt bindings; never relabel it as the reviewed source. Candidate deployment IDs/configuration/protected Core identity, client-session, financial-response, inventory, permission, independent-review and natural-ingestion receipts are mandatory. The structural validator does not authenticate claims. An outage, missing actual client, uncertain candidate routing or inability to observe natural new data is BLOCKED, never a shell/build/login PASS.
