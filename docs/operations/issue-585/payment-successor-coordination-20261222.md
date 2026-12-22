# Payment successor integration checkpoint

Offline coordination only; no source assembly, deployment or production operation.

- Preserve Customers/Orders implementation `7d8b1391bf928df07b802e547632343f9f1ab906` and its exact immutable UI/Core/schema identities and identical pre/post account/context acceptance coverage.
- Independent PayPal/Stripe executable successor: `62204bbe7`, package `d4813e908`, branch `assess/payment-context-release-20261222`. Based on corrected provider source `a8fef17102050080c58ed7236b31222e04ec4bca`; original package `9a6a3f02af01cde40cc4f1a614210e91853a92ab` preserved clean. No new NMI parser or cross-assurance SQL in this independent successor.
- Combined NMI executable successor: `acc104004bd42d4c9b16e7b65797a0109d0943fb`, package `78e8a0ae416e7129c2922d01d31acaeff3c69137`, branch `feature/shared-payment-providers`. This is an overlay source, not the final application tree.
- Verified all 20 artifacts in `docs/connectors/payments/evidence/finding-closure/manifest.json` against recorded bytes and SHA-256. Manifest SHA-256: `cb1a4c9c7d65dbe6e2eab0e325fd4419af19d42e76401c5f703ebcceb067c774`.
- Verified byte-identical PayPal and Stripe adapters across both successors. Single shared scope helper SHA-256: `ab1a5956517e5956c7c1a63de93a5866f7427ea5b8d0d14048f7e76d594e7274`. Numeric and string onboarding markers are scoped; no duplicate helper remains.

## Evidence received and checked

Independent: 22 API, 8 native database groups, 5 actual-loader/context tests pass. Combined: 51 API, 19 acceptance/context/health cases including 10 native database groups; 234-migration schema rehearsal, Node24 build and Worker dry run pass. These are workstream-executed synthetic receipts whose hashes were independently checked here, not live provider/client acceptance or tests newly rerun by Mac release preparation.

Independent default ES5 financial-series/retained-reconciliation diagnostics remain explicit; ES2017 typecheck passes. Do not claim a default-config green independent build or silently waive this for a final production candidate. Preserve the separately classified financial-test exception; neither exception permits fabricated financial reporting.

NMI adds `20261222170849_nmi_cross_assurance_key_guard.sql`, SHA-256 `0253116d80ed19f7b362619c94231603fc2c6d79e0b671b2de08e5a92e40bc15`. Its accepted prior SQL and canonical publication hold remain. No NMI wait is imposed on independently accepted PayPal/Stripe.

## Shortest release path

Obtain bounded independent dispositions, then assemble the chosen overlay onto the accepted Customers/Orders successor before either Core upload or UI build. Freeze standalone versus combined scope once. Preserve the five existing cron definitions; any payment cron and exact additive provider migrations need separate explicit authority and a fresh schema identity. Resolve preview-only protected Core verification and its server-only staging transport prerequisite without public preview exposure. No new candidate is created by this checkpoint.

Run only affected assembled-source regressions and mandatory real client acceptance for Stem Labs and NH Discounts, with identical selections, exact targets and full context coverage. Compatible sequence remains Core first, then the same protected UI build. Provider credential/import/financial activation remains separately controlled; no merge, activation or deployment is authorized by offline acceptance.
