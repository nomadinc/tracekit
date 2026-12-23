# TraceKit Product Decision Log

This file records important product decisions and why they were made. It provides durable context for product, design, and engineering work and should be updated when a decision is approved, superseded, or deferred.

## Decision Entry Template

## YYYY-MM-DD — Decision Title

### Decision

What was decided.

### Context

Why the decision was needed.

### Rationale

Why this option was chosen.

### Impact

Affected product areas, architecture, UI, connectors, or workflows.

### Status

Proposed, Approved, Superseded, or Deferred.

---

## 2026-07-30 — Profit Is the Primary Metric

### Decision

Profit is TraceKit's primary metric.

### Context

Clicks, conversions, and revenue do not independently show whether a business is making money.

### Rationale

Leading with profit aligns the product with the operating decisions its customers need to make.

### Impact

Dashboards, reporting, alerts, product language, and prioritization must lead with qualified profit metrics.

### Status

Approved.

## 2026-07-30 — Operational Profit and Reconciled Profit Are Separate

### Decision

Operational Profit and Reconciled Profit are separate financial states and must remain clearly distinguished.

### Context

During-day operational data and fully reconciled financial data differ in timing, completeness, and authority.

### Rationale

Separating the states lets users act on current information without representing provisional values as final.

### Impact

Profit calculations, labels, dashboards, data freshness indicators, reconciliation workflows, and documentation must preserve the distinction.

### Status

Approved.

## 2026-07-30 — First-Touch Attribution Is Permanently Preserved

### Decision

The first touch that introduced a customer to the business must be permanently preserved.

### Context

Later visits and conversions can overwrite or obscure the original source in systems that retain only the latest attribution.

### Rationale

Permanent first-touch attribution protects the origin story of the customer relationship while subsequent touchpoints preserve the complete journey.

### Impact

Identity, attribution, event storage, imports, customer journeys, and reporting must not overwrite first-touch provenance.

### Status

Approved.

## 2026-07-30 — Snapshot Mode Is the Customer-Facing Term

### Decision

Snapshot Mode is the approved customer-facing term; diagnostic-only is not customer-facing language.

### Context

Internal diagnostic terminology does not clearly describe the experience or limitations to customers.

### Rationale

Snapshot Mode is concise and communicates a bounded view without exposing implementation language.

### Impact

Customer-facing UI, onboarding, help content, alerts, and product documentation must use Snapshot Mode.

### Status

Approved.

## 2026-07-30 — Connector Onboarding Has Four Completion Gates

### Decision

Connector onboarding ends only when all four lifecycle states are complete:

- Connected
- Initial Import Complete
- Automatic Sync Enabled
- Dashboard Ready

### Context

A valid credential or successful connection does not guarantee that data is imported, kept current, or usable in the dashboard.

### Rationale

The four gates define completion in terms of customer value and ongoing reliability.

### Impact

Connector onboarding, status models, UI, operational alerts, and acceptance criteria must represent the full lifecycle.

### Status

Approved.

## 2026-07-30 — WowBoost Follow-Up Is Deferred

### Decision

WowBoost-specific follow-up is deferred behind Shopify, Commas, and Next29.

### Context

WowBoost has source-specific edge cases but is not widely used enough to remain launch-critical.

### Rationale

Launch effort should prioritize connectors with greater immediate customer and commercial relevance while preserving existing WowBoost compatibility.

### Impact

Connector planning and launch sequencing prioritize Shopify, Commas, and Next29. WowBoost investigation remains deferred.

### Status

Approved.

## 2026-07-30 — Initial Commercial Goal Is 25 Paying Customers

### Decision

The initial commercial goal is 25 paying customers within six months of launch.

### Context

TraceKit needs a concrete early validation target tied to real operational reliance.

### Rationale

Paying customers who trust TraceKit for operational decisions demonstrate stronger product validation than registrations or trials.

### Impact

Launch planning, onboarding, customer success, and product measurement should evaluate progress against this goal.

### Status

Approved.

## 2026-07-30 — Product Blueprint Governs Product Intent

### Decision

The [TraceKit Product Blueprint](TRACEKIT_PRODUCT_BLUEPRINT.md) is the source of truth for product intent.

### Context

Product intent and implementation architecture need clear, complementary authorities.

### Rationale

A single product authority prevents implementation details or isolated documents from unintentionally redefining the product.

### Impact

Product, design, architecture, and implementation work must surface conflicts with approved Blueprint decisions before proceeding.

### Status

Approved.

## 2026-07-30 — Financial Accuracy Precedes Dashboard Completeness

### Decision

Financial accuracy takes precedence over dashboard completeness.

### Context

Missing or delayed financial data can create pressure to fill dashboard gaps with estimates or misleading certainty.

### Rationale

Clearly showing a limitation protects trust and supports informed action better than presenting an unsupported number.

### Impact

Dashboards, calculations, partial-data states, alerts, and connector behavior must disclose financial limitations rather than conceal or silently estimate them.

### Status

Approved.

## 2026-07-30 — Universal Forensic Analysis Is Pillar #3

### Decision

Universal Forensic Analysis is Pillar #3 of the TraceKit workspace philosophy.

### Context

Users need to move from business conclusions to supporting evidence without leaving the question or context they are investigating.

### Rationale

Making forensic analysis a platform-wide pillar ensures that evidence, diagnostics, relationships, and explanations are consistently available across workspaces.

### Impact

Every workspace must support evidence inspection and explanation without requiring a separate Investigation page.

### Status

Approved.

## 2026-07-30 — Universal Search Accepts Any Identifier

### Decision

Universal Search accepts any supported identifier without requiring the user to select a search type first.

### Context

Users often begin with the evidence they have, such as an email, phone number, order ID, click ID, transaction ID, session ID, payment ID, or journey ID.

### Rationale

TraceKit should identify the likely meaning of evidence instead of making the user understand which internal system owns it.

### Impact

Universal Search must detect likely identifier types and return related objects in understandable business language.

### Status

Approved.

## 2026-07-30 — Search Deep-Links Into the Appropriate Workspace

### Decision

Selecting a Universal Search result deep-links into the appropriate workspace and restores the relevant permanent and temporary context.

### Context

A search result is useful only when it leads directly to the story and evidence the user needs.

### Rationale

Deep-linking preserves the user's thought process and prevents search from becoming another disconnected destination.

### Impact

Search results must select the correct permanent context, focus matching evidence, and open the appropriate inspection experience.

### Status

Approved.

## 2026-07-30 — Customer Is the Permanent Context

### Decision

The customer is the permanent context of the Customer Workspace.

### Context

Orders, events, payments, and attribution records are parts of a customer's story rather than isolated destinations.

### Rationale

Keeping the customer stable allows users to investigate related objects without losing the complete journey.

### Impact

Customer Workspace navigation and information hierarchy must preserve customer context throughout inspection.

### Status

Approved.

## 2026-07-30 — Temporary Inspection Occurs Through Drawers

### Decision

Temporary inspection of related objects occurs through drawers while the workspace's permanent context remains visible.

### Context

Navigating away to inspect an event or order interrupts the user's reasoning and fragments the story.

### Rationale

Drawers provide forensic depth while preserving place, context, and a clear return path.

### Impact

Events, orders, payments, and other temporary contexts should use a shared inspection pattern where practical.

### Status

Approved.

## 2026-07-30 — Internal Architectural Terms Remain Internal

### Decision

Internal architectural terms remain internal and are translated into customer-facing business language.

### Context

Terms describing databases, APIs, queues, import jobs, canonical models, and reconciliation machinery do not answer the user's business question.

### Rationale

The product should absorb implementation complexity while still making evidence, confidence, and limitations transparent.

### Impact

Customer-facing navigation, statuses, explanations, and alerts must use the Translation Layer.

### Status

Approved.

## 2026-07-30 — Estimated and Reconciled Are the UI Financial Badges

### Decision

Estimated and Reconciled badges replace Operational Profit terminology in customer-facing UI.

### Context

The internal distinction between Operational Profit and Reconciled Profit is essential, but Operational Profit is not the clearest customer-facing confidence label.

### Rationale

Estimated and Reconciled communicate the state of a financial value in direct language while preserving the underlying financial distinction.

### Impact

Customer-facing profit displays must use Estimated or Reconciled qualification. Internal calculations and audit records may retain Operational Profit terminology.

### Status

Approved.

## 2026-07-30 — Critical Information Never Relies on Color Alone

### Decision

Critical information must never rely on color alone.

### Context

Color-only status communication is inaccessible and can obscure meaning under different displays, environments, or visual abilities.

### Rationale

Icons, labels, shape, and contrast create redundant signals that preserve meaning.

### Impact

Statuses, alerts, charts, tracking health, and financial confidence indicators must communicate meaning without color dependence.

### Status

Approved.

## 2026-07-30 — Alternate Appearance Palettes Will Be Supported

### Decision

TraceKit will support alternate appearance palettes, including a Color Vision Optimized palette.

### Context

A single color treatment cannot serve every visual need or viewing condition.

### Rationale

Alternate palettes improve accessibility while preserving a coherent information hierarchy and product identity.

### Impact

The design language must allow status, charts, and emphasis to remain legible and consistent across supported palettes.

### Status

Approved.

## 2026-07-30 — Every Important Conclusion Supports Explain

### Decision

Every important conclusion in TraceKit supports Explain.

### Context

Users cannot trust or act on a conclusion if they cannot understand how TraceKit reached it.

### Rationale

Explain connects conclusions to reasoning, evidence, confidence, limitations, and raw values.

### Impact

Important classifications, attribution decisions, financial states, diagnostics, and recommendations must provide an explanation path.

### Status

Approved.

## 2026-07-30 — Replay Journey Remains in the Product Vision

### Decision

Replay Journey remains part of the TraceKit product vision.

### Context

Complex customer journeys can be difficult to understand as a static sequence of records.

### Rationale

Replay helps users observe how a story and its evidence develop over time while retaining the ability to inspect each event.

### Impact

Future Customer Workspace design should preserve a sequential replay interaction without making it a separate navigation destination.

### Status

Approved.

## 2026-07-31 — Offer Is a First-Class Strategic Object

### Decision

- Offer is a first-class TraceKit business Object.
- Storyboard 003 is Offer Workspace, not Campaign Workspace.
- Offer is strategic.
- Campaign is tactical and subordinate to Offer.
- The Business Context selector establishes the active Offer or business context.
- Changing Business Context is not the same as filtering a report.
- Business Context uses a logo, text name, and clear selected state.
- Compare Mode is an approved Offer Workspace capability.
- Compare Mode is part of the Core product direction.
- TraceKit Intelligence may interpret comparisons and recommend actions, but Intelligence remains a separate future add-on.
- MCP Chat remains part of Core and is reactive.

### Context

Storyboard 003 established the Offer Workspace as the strategic decision environment for understanding profitability, performance, Customer quality, Traffic contribution, and investment potential. The governing Object Model, Lexicon, and storyboard library did not yet reflect that approved direction.

### Rationale

TraceKit should reflect how performance marketers and business owners operate: they manage Offers and allocate Traffic through Campaigns, channels, Affiliates, and Creatives.

### Impact

- Offer becomes part of the Object Model and TraceKit Lexicon.
- Campaign remains available as a tactical Object and possible child Workspace.
- The storyboard library uses Storyboard 003 for Offer Workspace.
- Future production architecture and navigation must preserve Offer context.

### Status

Approved.

## 2026-12-22 — Universal Account Acceptance Is Mandatory

### Decision

All current and future TraceKit workstreams must apply the [Universal Account Acceptance Standard (UAAS)](../workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md). Fix customer incidents at the shared platform root cause and verify supported new and existing account configurations rather than implementing account-specific fixes.

### Context

Successful connection, ingestion or offline source review alone does not establish usable client data, correct Business Context binding or reliable ongoing ingestion for every eligible account.

### Rationale

TraceKit is a multi-tenant product. Shared configuration, automated onboarding, tenant isolation, truthful financial reporting, scalable health checks and proportional multi-tenant regression evidence are necessary to deliver its connect-once/sync-continuously promise.

### Impact

The Blueprint, architecture, Codex Playbook, storyboard/review templates, Development Master, implementation, independent review and release handoffs must reference UAAS and record applicable gates. Previously accepted evidence may be reused; no production authority or unsupported capability is granted.

### Status

Approved by the TraceKit owner, 2026-12-22.

## 2026-12-22 — Five-Day Connector Delivery Is a Product Standard

### Decision

Adopt the [Five-Day Connector Delivery Standard (FDCS)](../workstreams/FIVE_DAY_CONNECTOR_STANDARD.md) for all eligible new API-based source integrations. Target functional production readiness within five elapsed calendar days of qualified intake; deliver sooner when ready. Use Stripe as the first measured benchmark.

### Context

Performance-marketing customers use diverse CRMs, payment gateways, networks, advertising platforms and fulfillment systems. New integrations cannot routinely require lengthy bespoke development.

### Rationale

A shared provider adapter contract, reusable services, tenant-scoped onboarding, measured milestones and focused acceptance make integrations repeatable and scalable without compromising financial trust.

### Impact

All relevant workstreams must include the pinned standard, milestones, reusable architecture, UAAS dispositions, internal delays vs genuine provider exceptions and actual readiness evidence in their assignments and handoffs. This is a target, not a guarantee or production authorization.

### Status

Approved by the TraceKit owner, 2026-12-22.

## 2026-12-22 — Commerce Hierarchy and Campaign-Level Mission Control

### Decision

Plan [Universal Commerce Hierarchy and Campaign Performance](../architecture/COMMERCE_HIERARCHY_CAMPAIGN_REPORTING.md) with 29Next as the first provider. Client Mission Control must show each authorized campaign's sales revenue, refunds, chargebacks, actual affiliate payouts, COGS and net revenue, with order-incidence and amount-based refund/chargeback percentages and qualified contribution profit/margin comparisons as comparable summaries and trend graphs; drill from an authorized entire business through connected account, store and commerce campaign.

### Context and rationale

One account can cover several stores/campaigns. Discover and retain verified dimensions using shared ingestion, distinguish commerce from acquisition campaigns, map to business/Offer scope separately, and reconcile canonical financial totals without duplicates. Never infer payouts from commission accrual or unknown mappings. Equivalent provider capabilities should use the same reusable reporting dimensions.

### Impact and status

Owner-directed **planned / deferred** initiative, tracked in [TraceKit #588](https://github.com/nomadinc/tracekit/issues/588). No implementation, deployment or historical replay authorization. Begin only after the current Customers/Orders/Mission Control and PayPal/NMI/Stripe tasks are complete or explicitly reprioritized. Preserve UAAS, FDCS and mandatory applicable release acceptance.

## 2026-12-23 — Traffic-source and sub-ID profitability, Intelligence and consent-aware attribution

### Decision

Add [the traffic-source and sub-ID economics specification](../architecture/TRAFFIC_SOURCE_SUBID_CONSENT_REPORTING.md) to the deferred #588 initiative. Within authorized Mission Control scope, clients filter by traffic source/network, affiliate or equivalent ID, and sub-ID slot/value; compare AOV, qualified financial metrics and chargeback/refund rates, and request equivalent Intelligence charts. Maintain shared canonical data, tenant/context isolation, freshness and cohort/coverage caveats. Preserve authorized operational commerce reporting when optional behavioral journeys cannot be collected. No consent bypass, invented attribution, automatic traffic shutdown or premature live tracking. Obtain policy/compliance review and verify actual CMP/SDK/edge/backend/outbound enforcement before activation.

### Status

Owner-directed planned functionality; deferred. Prioritize current releases; no production authorization.

## 2026-12-23 — Provider-level attribution without browser Journey dependency

Owner-directed clarification to [traffic-source economics and consent-aware attribution](../architecture/TRAFFIC_SOURCE_SUBID_CONSENT_REPORTING.md): Mandatory 29Next/Everflow order/conversion-level attribution whenever independently verified and permitted, independent of browser Journeys; accepted/declined/no-decision/withdrawn CMP test matrix in authorized isolated environment, actual provider field population and no optional consent bypass; retain authorized financial totals and truthful unknown attribution. Preserve the existing shared ledger, source authority, exact joins and tenant/context permissions. No live test or production mutation is authorized by this decision. Deferred under #588.

## 2026-12-23 — Mandatory scalable reporting performance

### Decision

Adopt [Reporting Performance Acceptance Standard (RPAS v1.0)](../workstreams/REPORTING_PERFORMANCE_ACCEPTANCE.md) as mandatory under UAAS v1.1 for current and future workstreams/releases. Ordinary reporting p95 <=5 seconds; no ordinary report may hit the existing 20-second financial UI deadline. Require representative small, growth and large workloads and actual client pre/post qualified results, including financial correctness, isolation and uninterrupted normal ingestion.

### Context and rationale

Issue #585's accepted HEAD correction eliminated unnecessary payload rows, but an actual Stem Labs report exceeded the client deadline (server 25.238s). The observed published-order/evidence reads and sequential reporting retrieval need scoped diagnostics; response timing alone does not prove root cause. Shared measured scalability must replace repeated speculative deployments and customer-specific fixes.

### Status

Approved owner documentation directive. Technical enforcement, remediation and production execution are not authorized by this decision alone.

## 2026-12-23 — Automated Historical Onboarding for All Eligible Accounts

### Decision

Mandatory [Automated Historical Onboarding Standard (AHOS v1.0)](../workstreams/AUTOMATED_HISTORICAL_ONBOARDING.md) under UAAS v1.2. Existing eligible accounts and future authorized connections use one shared, automatic historical import, reconciliation, qualified publication and continuously synchronized lifecycle. Detect missing/partial legacy onboarding; preserve complete and paused configurations. Clients must not need a routine engineering project or per-account database repair.

### Context and impact

Stem Labs demonstrated the cost of special-case publication. NH Discounts is the immediate existing-account validation; its history must be qualified rather than assumed eligible. All connectors, Core/data, UI, release, review and automation instructions inherit AHOS, with bounded history, durable recovery, accurate status, financial authority and RPAS preservation. Adoption starts at the next handoff; no implementation or production execution is implied.

### Status

Approved product requirement; runtime implementation and live acceptance pending.
