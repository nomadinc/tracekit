export type ProfitLedgerType =
  | "sale"
  | "refund"
  | "chargeback"
  | "chargeback_fee"
  | "chargeback_reversal"
  | "chargeback_fee_reversal"
  | "processor_fee"
  | "bank_fee"
  | "shipping_cost"
  | "tax"
  | "cogs"
  | "affiliate_payout"
  | "ad_spend"
  | "reversal"
  | "adjustment";

export type ProfitConversionRow = {
  id?: string | null;
  workspace_id?: string | null;
  order_id?: string | null;
  connector_id?: string | null;
  currency?: string | null;
  platform?: string | null;
  event_source?: string | null;
  ledger_type?: string | null;
  amount?: number | string | null;
  occurred_at?: string | null;
  transaction_id?: string | null;
  parent_transaction_id?: string | null;
  source_event_id?: string | null;
  status?: string | null;
  reason?: string | null;
  raw?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
};

export type AffiliateCommissionPerformanceRow = {
  id?: string | null;
  commission_event_id?: string | null;
  conversion_event_id?: string | null;
  conversion_event_time?: string | null;
  affiliate_id?: string | null;
  publisher_id?: string | null;
  offer_id?: string | null;
  campaign_id?: string | null;
  touchpoint_source?: string | null;
  status?: string | null;
  attributed_amount?: number | string | null;
  credit_amount?: number | string | null;
  commission_amount?: number | string | null;
  currency?: string | null;
};

export type ProfitOrderKey = {
  workspaceId: string;
  orderId: string;
  connectorId: string;
  currency: string;
};

export type ProfitDailyKey = {
  workspaceId: string;
  day: string;
  connectorId: string;
  currency: string;
};

export type ProfitTotals = {
  gross_revenue: number;
  refunds: number;
  chargebacks: number;
  chargeback_fees: number;
  processor_fees: number;
  bank_fees: number;
  shipping_cost: number;
  tax: number;
  cogs: number;
  affiliate_payout: number;
  ad_spend: number;
  reversals: number;
  adjustments: number;
  net_revenue: number;
  total_costs: number;
  net_profit: number;
  profit_margin_pct: number | null;
};

export type ProfitAggregation = ProfitTotals & {
  platform: string;
  event_source: string;
  event_count: number;
  first_event_at: string | null;
  last_event_at: string | null;
};

export type ProfitDailyAggregation = ProfitAggregation & {
  order_count: number;
};

export type ProfitReportingReadinessAccount = {
  connector: string;
  account_key: string;
  enabled?: boolean | null;
  required?: boolean | null;
  commerce_current?: boolean | null;
  transaction_snapshot_current?: boolean | null;
  financial_ledger_current?: boolean | null;
  financial_mapping_complete?: boolean | null;
  cost_configuration_complete?: boolean | null;
  diagnostic_only?: boolean | null;
  latest_completed_window_to?: string | null;
  last_success_at?: string | null;
  failed?: boolean | null;
};

export type ProfitReportingStatus = "live" | "limited" | "snapshot_mode" | "stale" | "unavailable";

export type ProfitReportingReadiness = {
  commerce_current: boolean;
  attribution_current: boolean;
  transaction_snapshots_current: boolean;
  financial_ledger_current: boolean;
  financial_mapping_complete: boolean;
  cost_configuration_complete: boolean;
  profit_reporting_ready: boolean;
  period_reconciled: boolean;
  status: ProfitReportingStatus;
  status_label: string;
  reliable_through: string | null;
  last_successful_financial_sync_at: string | null;
  incomplete_reasons: Array<{
    code: string;
    connector: string;
    account_key: string;
    message: string;
    severity: "info" | "warning" | "critical";
  }>;
  accounts: ProfitReportingReadinessAccount[];
};

export type FinancialIssueKind = "refund" | "chargeback";

export type FinancialIssueLedgerRow = ProfitConversionRow & {
  transaction_id?: string | null;
  status?: string | null;
  raw?: Record<string, unknown> | null;
};

export type FinancialIssueOrderRow = {
  workspace_id?: string | null;
  platform_order_id?: string | null;
  order_id?: string | null;
  platform?: string | null;
  status?: string | null;
  status_norm?: string | null;
  transaction_id?: string | null;
  gross_amount?: number | string | null;
  receipt_total?: number | string | null;
  currency?: string | null;
  order_ts?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  customer_email?: string | null;
  customer_email_normalized?: string | null;
  email?: string | null;
  affiliate_id?: string | null;
  source_id?: string | null;
  sub1?: string | null;
  sub2?: string | null;
  sub3?: string | null;
  sub4?: string | null;
  sub5?: string | null;
  raw_json?: Record<string, unknown> | null;
};

export type FinancialIssueAnalysisFilters = {
  affiliate_id?: string | null;
  source_id?: string | null;
  campaign_id?: string | null;
  brand_id?: string | null;
  offer_id?: string | null;
  product_id?: string | null;
  attribution_status?: string | null;
};

export type FinancialIssueAnalysisOptions = FinancialIssueAnalysisFilters & {
  kind: FinancialIssueKind;
  from?: string | null;
  to?: string | null;
  sort?: string | null;
  direction?: string | null;
  page?: number | null;
  limit?: number | null;
  scanned_all?: boolean;
};

export type FinancialIssueDiagnostics = {
  ledger_records_scanned: number;
  ledger_issue_records: number;
  platform_issue_records_scanned: number;
  platform_issue_records_included: number;
  platform_issue_records_excluded_by_reason: Record<string, number>;
  included_records: number;
  included_records_missing_affiliate: number;
  duplicate_source_events: number;
  excluded_records_by_reason: Record<string, number>;
  unmatched_orders: number;
  missing_amounts: number;
};

const COST_BUCKETS = [
  "chargeback_fees",
  "processor_fees",
  "bank_fees",
  "shipping_cost",
  "tax",
  "cogs",
  "affiliate_payout",
  "ad_spend",
] as const;

function numberFrom(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function readinessDateMs(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const ms = Date.parse(String(value || ""));
  return Number.isFinite(ms) ? ms : 0;
}

function readinessIso(value: unknown) {
  const ms = readinessDateMs(value);
  return ms ? new Date(ms).toISOString() : null;
}

export function buildProfitReportingReadiness(args: {
  accounts: ProfitReportingReadinessAccount[];
  requested_to_iso?: string | null;
  stale_after_ms?: number | null;
  now_iso?: string | null;
}): ProfitReportingReadiness {
  const requestedToMs = readinessDateMs(args.requested_to_iso);
  const nowMs = readinessDateMs(args.now_iso) || Date.now();
  const staleAfterMs = Math.max(1, Number(args.stale_after_ms || 86400000));
  const reasons: ProfitReportingReadiness["incomplete_reasons"] = [];
  const requiredAccounts = args.accounts.filter((account) => account.enabled !== false && account.required !== false);

  for (const account of requiredAccounts) {
    const connector = cleanText(account.connector, "unknown");
    const accountKey = cleanText(account.account_key, connector);
    if (account.failed) {
      reasons.push({
        code: "connector_failed",
        connector,
        account_key: accountKey,
        message: `${connector} has a recent import failure.`,
        severity: "critical",
      });
    }
    if (account.commerce_current === false) {
      reasons.push({
        code: "commerce_stale",
        connector,
        account_key: accountKey,
        message: `${connector} commerce data is not current for the selected reporting window.`,
        severity: "warning",
      });
    }
    if (account.transaction_snapshot_current === false) {
      reasons.push({
        code: "transaction_snapshot_stale",
        connector,
        account_key: accountKey,
        message: `${connector} transaction snapshots are not current for the selected reporting window.`,
        severity: "warning",
      });
    }
    if (account.financial_ledger_current === false) {
      reasons.push({
        code: "financial_ledger_stale",
        connector,
        account_key: accountKey,
        message: `${connector} financial ledger ingestion is not current for the selected reporting window.`,
        severity: "warning",
      });
    }
    if (account.financial_mapping_complete === false) {
      reasons.push({
        code: account.diagnostic_only ? "financial_mapping_diagnostic_only" : "financial_mapping_incomplete",
        connector,
        account_key: accountKey,
        message: account.diagnostic_only
          ? `${connector} is in Snapshot Mode and is not authoritative for complete profit reporting.`
          : `${connector} financial mappings are incomplete for profit reporting.`,
        severity: "warning",
      });
    }
    if (account.cost_configuration_complete === false) {
      reasons.push({
        code: "cost_configuration_missing",
        connector,
        account_key: accountKey,
        message: `${connector} is missing required cost configuration for complete profit reporting.`,
        severity: "warning",
      });
    }
    const completedWindowMs = readinessDateMs(account.latest_completed_window_to);
    if (requestedToMs > 0 && completedWindowMs > 0 && completedWindowMs < requestedToMs) {
      reasons.push({
        code: "window_incomplete",
        connector,
        account_key: accountKey,
        message: `${connector} has not completed an import window through the selected period end.`,
        severity: "warning",
      });
    }
    const lastSuccessMs = readinessDateMs(account.last_success_at);
    if (!lastSuccessMs) {
      reasons.push({
        code: "no_successful_import",
        connector,
        account_key: accountKey,
        message: `${connector} has no successful import recorded.`,
        severity: "warning",
      });
    } else if (nowMs - lastSuccessMs > staleAfterMs) {
      reasons.push({
        code: "connector_stale",
        connector,
        account_key: accountKey,
        message: `${connector} has not completed a successful import within the freshness window.`,
        severity: "warning",
      });
    }
  }

  const commerceCurrent = !reasons.some((reason) => reason.code === "commerce_stale");
  const transactionSnapshotsCurrent = !reasons.some((reason) => reason.code === "transaction_snapshot_stale" || reason.code === "window_incomplete");
  const financialLedgerCurrent = !reasons.some((reason) => reason.code === "financial_ledger_stale");
  const financialMappingComplete = !reasons.some((reason) => reason.code.startsWith("financial_mapping"));
  const costConfigurationComplete = !reasons.some((reason) => reason.code === "cost_configuration_missing");
  const boundaryCandidates = requiredAccounts
    .map((account) => readinessDateMs(account.latest_completed_window_to) || readinessDateMs(account.last_success_at))
    .filter((ms) => ms > 0);
  const rawReliableThroughMs = boundaryCandidates.length ? Math.min(...boundaryCandidates) : 0;
  const reliableThroughMs = requestedToMs > 0 && rawReliableThroughMs > 0 ? Math.min(rawReliableThroughMs, requestedToMs) : rawReliableThroughMs;
  const financialSyncCandidates = requiredAccounts
    .filter((account) => account.financial_ledger_current !== undefined || account.transaction_snapshot_current !== undefined)
    .map((account) => readinessDateMs(account.last_success_at))
    .filter((ms) => ms > 0);
  const lastFinancialSyncMs = financialSyncCandidates.length ? Math.max(...financialSyncCandidates) : 0;
  const hasCritical = reasons.some((reason) => reason.severity === "critical");
  const hasNoSuccessfulImport = reasons.some((reason) => reason.code === "no_successful_import");
  const hasSnapshotMode = reasons.some((reason) => reason.code === "financial_mapping_diagnostic_only");
  const hasStale = reasons.some((reason) => reason.code === "commerce_stale" || reason.code === "connector_stale" || reason.code === "window_incomplete" || reason.code === "transaction_snapshot_stale");
  const status: ProfitReportingStatus =
    hasCritical || hasNoSuccessfulImport
      ? "unavailable"
      : hasSnapshotMode
        ? "snapshot_mode"
        : hasStale
          ? "stale"
          : reasons.length
            ? "limited"
            : "live";
  const statusLabel =
    status === "live"
      ? "Operational Profit — Live"
      : status === "snapshot_mode"
        ? "Operational Profit — Snapshot Mode"
        : status === "stale"
          ? "Operational Profit — Stale"
          : status === "limited"
            ? "Operational Profit — Limited"
            : "Profit Unavailable";

  return {
    commerce_current: commerceCurrent,
    attribution_current: true,
    transaction_snapshots_current: transactionSnapshotsCurrent,
    financial_ledger_current: financialLedgerCurrent,
    financial_mapping_complete: financialMappingComplete,
    cost_configuration_complete: costConfigurationComplete,
    profit_reporting_ready: reasons.length === 0,
    period_reconciled: false,
    status,
    status_label: statusLabel,
    reliable_through: readinessIso(reliableThroughMs),
    last_successful_financial_sync_at: readinessIso(lastFinancialSyncMs),
    incomplete_reasons: reasons,
    accounts: args.accounts,
  };
}

function cleanText(value: unknown, fallback: string) {
  const s = String(value ?? "").trim();
  return s || fallback;
}

export function normalizeProfitWorkspace(value: unknown) {
  return cleanText(value, "default");
}

export function normalizeProfitConnector(value: unknown) {
  return cleanText(value, "unknown");
}

export function normalizeProfitCurrency(value: unknown) {
  return cleanText(value, "USD").toUpperCase();
}

export function dayFromOccurredAt(value: unknown): string | null {
  const dt = new Date(String(value ?? ""));
  if (!Number.isFinite(dt.getTime())) return null;
  return dt.toISOString().slice(0, 10);
}

export function profitOrderKeyFromConversion(row: ProfitConversionRow): ProfitOrderKey | null {
  const orderId = cleanText(row.order_id, "");
  if (!orderId) return null;

  return {
    workspaceId: normalizeProfitWorkspace(row.workspace_id),
    orderId,
    connectorId: normalizeProfitConnector(row.connector_id),
    currency: normalizeProfitCurrency(row.currency),
  };
}

export function profitDailyKeyFromConversion(row: ProfitConversionRow): ProfitDailyKey | null {
  const orderKey = profitOrderKeyFromConversion(row);
  const day = dayFromOccurredAt(row.occurred_at);
  if (!orderKey || !day) return null;

  return {
    workspaceId: orderKey.workspaceId,
    day,
    connectorId: orderKey.connectorId,
    currency: orderKey.currency,
  };
}

export function profitOrderKeyId(key: ProfitOrderKey) {
  return `${key.workspaceId}\u001f${key.orderId}\u001f${key.connectorId}\u001f${key.currency}`;
}

export function profitDailyKeyId(key: ProfitDailyKey) {
  return `${key.workspaceId}\u001f${key.day}\u001f${key.connectorId}\u001f${key.currency}`;
}

export function conversionMatchesOrderKey(row: ProfitConversionRow, key: ProfitOrderKey) {
  const rowKey = profitOrderKeyFromConversion(row);
  return Boolean(rowKey && profitOrderKeyId(rowKey) === profitOrderKeyId(key));
}

export function conversionMatchesDailyKey(row: ProfitConversionRow, key: ProfitDailyKey) {
  const rowKey = profitDailyKeyFromConversion(row);
  return Boolean(rowKey && profitDailyKeyId(rowKey) === profitDailyKeyId(key));
}

function singleOrMixed(values: Set<string>) {
  if (values.size === 0) return "unknown";
  if (values.size === 1) return Array.from(values)[0];
  return "mixed";
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundRatio(value: number | null) {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function normalizeExecutiveDashboardTimezone(value: unknown) {
  const candidate = cleanText(value, "UTC");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return "UTC";
  }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(byType.get("year")),
    month: Number(byType.get("month")),
    day: Number(byType.get("day")),
    hour: Number(byType.get("hour")),
    minute: Number(byType.get("minute")),
    second: Number(byType.get("second")),
  };
}

function timeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = zonedParts(date, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - date.getTime();
}

function zonedInstantForLocalDateTime(day: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const guess = new Date(Date.UTC(year, month - 1, date, 0, 0, 0, 0));
  const first = new Date(guess.getTime() - timeZoneOffsetMs(guess, timeZone));
  return new Date(guess.getTime() - timeZoneOffsetMs(first, timeZone));
}

function addDaysToYmd(day: string, days: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days, 0, 0, 0, 0));
  return date.toISOString().slice(0, 10);
}

export function executiveDashboardRangeBounds(from: string, to: string, timeZoneInput: unknown) {
  const timeZone = normalizeExecutiveDashboardTimezone(timeZoneInput);
  const start = zonedInstantForLocalDateTime(from, timeZone);
  const nextEnd = zonedInstantForLocalDateTime(addDaysToYmd(to, 1), timeZone);
  if (!start || !nextEnd || nextEnd.getTime() <= start.getTime()) {
    return null;
  }
  return {
    timeZone,
    from,
    to,
    from_iso: start.toISOString(),
    to_iso: nextEnd.toISOString(),
    elapsed_ms: nextEnd.getTime() - start.getTime(),
  };
}

export function executivePreviousRangeBounds(current: { from_iso: string; to_iso: string; elapsed_ms: number }) {
  const currentStart = new Date(current.from_iso).getTime();
  const previousEnd = new Date(current.to_iso).getTime() - current.elapsed_ms;
  const previousStart = currentStart - current.elapsed_ms;
  return {
    from_iso: new Date(previousStart).toISOString(),
    to_iso: new Date(previousEnd).toISOString(),
  };
}

export function executiveBucketKey(value: unknown, timeZoneInput: unknown, granularity: "hour" | "day") {
  const dt = new Date(String(value || ""));
  if (!Number.isFinite(dt.getTime())) return null;
  const timeZone = normalizeExecutiveDashboardTimezone(timeZoneInput);
  const parts = zonedParts(dt, timeZone);
  const day = [
    String(parts.year).padStart(4, "0"),
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
  if (granularity === "day") return day;
  return `${day} ${String(parts.hour).padStart(2, "0")}:00`;
}

const EXECUTIVE_SALE_EXCLUDED_STATUS_PARTS = [
  "refund",
  "refunded",
  "chargeback",
  "cancel",
  "cancelled",
  "canceled",
  "void",
  "failed",
  "declined",
  "test",
];

export function isExecutiveSaleConversion(row: ProfitConversionRow) {
  if (String(row.ledger_type || "") !== "sale") return false;
  if (numberFrom(row.amount) <= 0) return false;
  const status = String(row.status || "").trim().toLowerCase();
  if (status && EXECUTIVE_SALE_EXCLUDED_STATUS_PARTS.some((part) => status.includes(part))) return false;
  return true;
}

export function executiveSaleKey(row: ProfitConversionRow, fallbackIndex = 0) {
  const workspaceId = normalizeProfitWorkspace(row.workspace_id);
  const currency = normalizeProfitCurrency(row.currency);
  const platform = cleanText(row.platform, "unknown");
  const connector = normalizeProfitConnector(row.connector_id);
  const orderId = cleanText(row.order_id, "");
  if (orderId) return `${workspaceId}\u001f${currency}\u001forder\u001f${connector}\u001f${orderId}`;
  const transactionId = cleanText(row.transaction_id, "");
  if (transactionId) return `${workspaceId}\u001f${currency}\u001ftxn\u001f${platform}\u001f${transactionId}`;
  const sourceEventId = cleanText(row.source_event_id, "");
  if (sourceEventId) return `${workspaceId}\u001f${currency}\u001fsource\u001f${platform}\u001f${sourceEventId}`;
  const id = cleanText(row.id, "");
  if (id) return `${workspaceId}\u001f${currency}\u001fid\u001f${id}`;
  return `${workspaceId}\u001f${currency}\u001ffallback\u001f${cleanText(row.occurred_at, "unknown")}\u001f${numberFrom(row.amount)}\u001f${fallbackIndex}`;
}

export function summarizeExecutiveSales(rows: ProfitConversionRow[]) {
  const seen = new Set<string>();
  let grossRevenue = 0;

  rows.forEach((row, index) => {
    if (!isExecutiveSaleConversion(row)) return;
    const key = executiveSaleKey(row, index);
    if (seen.has(key)) return;
    seen.add(key);
    grossRevenue += numberFrom(row.amount);
  });

  return {
    sales_count: seen.size,
    gross_revenue: roundMoney(grossRevenue),
  };
}

export function isActiveAffiliateCommission(row: AffiliateCommissionPerformanceRow) {
  const status = String(row.status || "").trim().toLowerCase();
  return status !== "voided" && status !== "reversed";
}

export function summarizeAffiliateCommissions(rows: AffiliateCommissionPerformanceRow[]) {
  let commissionAmount = 0;
  let attributedAmount = 0;
  let count = 0;

  for (const row of rows) {
    if (!isActiveAffiliateCommission(row)) continue;
    count += 1;
    commissionAmount += numberFrom(row.commission_amount);
    attributedAmount += numberFrom(row.attributed_amount ?? row.credit_amount);
  }

  return {
    commission_count: count,
    commission_amount: roundMoney(commissionAmount),
    attributed_amount: roundMoney(attributedAmount),
    available: count > 0,
  };
}

export type ExecutiveCommerceOrderRow = FinancialIssueOrderRow & {
  person_id?: string | null;
  platform_store_id?: string | null;
  everflow_offer_id?: string | null;
};

export type ExecutiveCommerceSummary = {
  sales_count: number;
  order_count: number;
  units_sold: number;
  sales_revenue_by_currency: Array<{ currency: string; amount: number }>;
  order_revenue_by_currency: Array<{ currency: string; amount: number }>;
  average_order_value_by_currency: Array<{ currency: string; amount: number }>;
  currencies: string[];
};

export const EXECUTIVE_COMMERCE_ORDER_TYPES = [
  "Regular Order",
  "Upsell Order",
  "Mini Upsell Order",
] as const;

export const EXECUTIVE_COMMERCE_EXCLUDED_STATUS_PARTS = [
  "refund",
  "chargeback",
  "dispute",
  "cancel",
  "cancelled",
  "canceled",
  "void",
  "failed",
  "declined",
  "abandon",
  "abort",
  "test",
];

export function executiveCommerceOrderType(row: ExecutiveCommerceOrderRow) {
  return rawText(row.raw_json, [
    "Order Type",
    "orderType",
    "order_type",
  ]) || "";
}

export function executiveCommerceSourceBrand(row: ExecutiveCommerceOrderRow) {
  const brand = rawText(row.raw_json, ["Brand", "brand"]);
  return brand || "Unknown brand";
}

export function executiveCommerceUnitsSold(row: ExecutiveCommerceOrderRow) {
  const raw = row.raw_json;
  const source =
    rawText(raw, ["Order Quantity (Units Sold)", "Units Sold", "units_sold"]) ||
    rawText(raw, ["quantity", "qty", "currentQty"]);
  const units = Number(String(source || "").replace(/,/g, ""));
  return Number.isFinite(units) && units > 0 ? units : 1;
}

function executiveCommerceStatusText(row: ExecutiveCommerceOrderRow) {
  return [
    row.status_norm,
    row.status,
    rawText(row.raw_json, ["Order Status Name", "OrderStatus", "orderStatus", "status"]),
    rawText(row.raw_json, ["Receipt Status Name", "PaymentStatus", "paymentStatus"]),
    rawText(row.raw_json, ["Order Behavior Name", "orderBehaviorName"]),
  ].map((value) => String(value || "").trim()).filter(Boolean).join(" | ").toLowerCase();
}

export function isExecutiveCommerceOrder(row: ExecutiveCommerceOrderRow) {
  if (numberFrom(row.gross_amount) <= 0) return false;
  const orderType = executiveCommerceOrderType(row);
  if (!EXECUTIVE_COMMERCE_ORDER_TYPES.includes(orderType as any)) return false;
  const status = executiveCommerceStatusText(row);
  if (status && EXECUTIVE_COMMERCE_EXCLUDED_STATUS_PARTS.some((part) => status.includes(part))) return false;
  return true;
}

export function isExecutiveCommerceSale(row: ExecutiveCommerceOrderRow) {
  return isExecutiveCommerceOrder(row) && executiveCommerceOrderType(row) === "Regular Order";
}

export function executiveCommerceRowKey(row: ExecutiveCommerceOrderRow, fallbackIndex = 0) {
  const workspaceId = normalizeProfitWorkspace(row.workspace_id);
  const platform = cleanText(row.platform, "unknown");
  const platformOrderId = cleanText(row.platform_order_id, "");
  if (platformOrderId) return `${workspaceId}\u001f${platform}\u001fplatform_order\u001f${platformOrderId}`;

  const orderId = cleanText(row.order_id, "");
  const brand = executiveCommerceSourceBrand(row);
  const currency = normalizeProfitCurrency(row.currency);
  if (orderId) return `${workspaceId}\u001f${platform}\u001forder\u001f${orderId}\u001f${brand}\u001f${currency}`;

  return `${workspaceId}\u001f${platform}\u001ffallback\u001f${cleanText(row.order_ts, "unknown")}\u001f${numberFrom(row.gross_amount)}\u001f${fallbackIndex}`;
}

function addCurrencyAmount(map: Map<string, number>, currency: unknown, amount: unknown) {
  const key = normalizeProfitCurrency(currency);
  map.set(key, (map.get(key) || 0) + numberFrom(amount));
}

function currencyAmountRows(map: Map<string, number>) {
  return Array.from(map.entries())
    .map(([currency, amount]) => ({ currency, amount: roundMoney(amount) }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function summarizeExecutiveCommerceOrders(
  rows: ExecutiveCommerceOrderRow[],
  options: { brand?: string | null } = {},
): ExecutiveCommerceSummary {
  const selectedBrand = firstText(options.brand);
  const deduped = new Map<string, ExecutiveCommerceOrderRow>();

  rows.forEach((row, index) => {
    if (!isExecutiveCommerceOrder(row)) return;
    if (selectedBrand && executiveCommerceSourceBrand(row) !== selectedBrand) return;
    deduped.set(executiveCommerceRowKey(row, index), row);
  });

  const orderRevenueByCurrency = new Map<string, number>();
  const salesRevenueByCurrency = new Map<string, number>();
  const orderCountByCurrency = new Map<string, number>();
  let salesCount = 0;
  let unitsSold = 0;

  for (const row of deduped.values()) {
    const currency = normalizeProfitCurrency(row.currency);
    addCurrencyAmount(orderRevenueByCurrency, currency, row.gross_amount);
    orderCountByCurrency.set(currency, (orderCountByCurrency.get(currency) || 0) + 1);
    unitsSold += executiveCommerceUnitsSold(row);

    if (isExecutiveCommerceSale(row)) {
      salesCount += 1;
      addCurrencyAmount(salesRevenueByCurrency, currency, row.gross_amount);
    }
  }

  const averageOrderValueByCurrency = Array.from(orderRevenueByCurrency.entries())
    .map(([currency, amount]) => {
      const count = orderCountByCurrency.get(currency) || 0;
      return {
        currency,
        amount: count > 0 ? roundMoney(amount / count) : 0,
      };
    })
    .sort((a, b) => a.currency.localeCompare(b.currency));

  const currencies = Array.from(new Set([
    ...Array.from(orderRevenueByCurrency.keys()),
    ...Array.from(salesRevenueByCurrency.keys()),
  ])).sort();

  return {
    sales_count: salesCount,
    order_count: deduped.size,
    units_sold: unitsSold,
    sales_revenue_by_currency: currencyAmountRows(salesRevenueByCurrency),
    order_revenue_by_currency: currencyAmountRows(orderRevenueByCurrency),
    average_order_value_by_currency: averageOrderValueByCurrency,
    currencies,
  };
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

function rawText(raw: Record<string, unknown> | null | undefined, keys: string[]) {
  if (!raw || typeof raw !== "object") return "";
  for (const key of keys) {
    const direct = firstText(raw[key]);
    if (direct) return direct;
  }
  const normalized = new Map<string, unknown>();
  for (const [key, value] of Object.entries(raw)) {
    normalized.set(key.toLowerCase().replace(/[^a-z0-9]/g, ""), value);
  }
  for (const key of keys) {
    const value = normalized.get(key.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const text = firstText(value);
    if (text) return text;
  }
  return "";
}

function canonicalOrderId(row: { order_id?: string | null }) {
  return firstText(row.order_id);
}

function incrementReason(reasons: Record<string, number>, reason: string) {
  reasons[reason] = (reasons[reason] || 0) + 1;
}

function safeLimit(value: number | null | undefined) {
  const n = Math.trunc(Number(value || 25));
  if (!Number.isFinite(n) || n <= 0) return 25;
  return Math.min(100, Math.max(1, n));
}

function parseFinancialIssueDate(value: unknown) {
  const text = firstText(value);
  if (!text) return "";

  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (us) {
    return new Date(Date.UTC(
      Number(us[3]),
      Number(us[1]) - 1,
      Number(us[2]),
      Number(us[4] || 0),
      Number(us[5] || 0),
      Number(us[6] || 0),
    )).toISOString();
  }

  const direct = new Date(text);
  if (!Number.isNaN(direct.getTime())) return direct.toISOString();

  const normalized = new Date(text.replace(" ", "T") + (text.includes("Z") ? "" : "Z"));
  if (!Number.isNaN(normalized.getTime())) return normalized.toISOString();

  return "";
}

function rawMoney(raw: Record<string, unknown> | null | undefined, keys: string[]) {
  for (const key of keys) {
    const text = rawText(raw, [key]).replace(/[$,]/g, "");
    if (!text) continue;
    const amount = Number(text);
    if (Number.isFinite(amount)) return amount;
  }
  return null;
}

function platformIssueStatusText(row: FinancialIssueOrderRow) {
  const raw = row.raw_json;
  return [
    row.status_norm,
    row.status,
    rawText(raw, ["Order Status Name", "Order Status", "order_status", "status"]),
    rawText(raw, ["Receipt Status Name", "Receipt Status", "Payment Status", "payment_status"]),
    rawText(raw, ["Transaction Type", "Event Type", "type"]),
  ].map((value) => String(value || "").trim()).filter(Boolean).join(" | ");
}

export function financialIssueOccurredAtFromPlatformOrder(row: FinancialIssueOrderRow, kind: FinancialIssueKind) {
  const raw = row.raw_json;
  if (kind === "refund") {
    return parseFinancialIssueDate(rawText(raw, [
      "Refund Date",
      "Refund Created Date",
      "Refund Create Date",
      "Refund Completed Date",
      "Updated Date",
      "Order Update Date",
    ]) || row.updated_at || row.order_ts || row.created_at);
  }

  return parseFinancialIssueDate(rawText(raw, [
    "Chargeback Date",
    "Dispute Date",
    "Updated Date",
    "Order Update Date",
  ]) || row.updated_at || row.order_ts || row.created_at);
}

function platformIssueAmount(row: FinancialIssueOrderRow, kind: FinancialIssueKind) {
  const raw = row.raw_json;
  const sourceAmount = kind === "refund"
    ? rawMoney(raw, [
        "Refund Amount",
        "Refunded Amount",
        "Return Amount",
        "Order Price USD",
        "Order Price",
        "Amount USD",
        "Amount",
      ])
    : rawMoney(raw, [
        "Chargeback Amount",
        "Dispute Amount",
        "Order Price USD",
        "Order Price",
        "Amount USD",
        "Amount",
      ]);

  const amount = sourceAmount ?? (numberFrom(row.gross_amount) || numberFrom(row.receipt_total));
  return Math.abs(amount);
}

function platformOrderMatchesFinancialIssue(row: FinancialIssueOrderRow, kind: FinancialIssueKind) {
  const statusText = platformIssueStatusText(row).toLowerCase();
  if (kind === "chargeback") return /chargeback|dispute|chargedback/.test(statusText);
  if (/chargeback|dispute|chargedback/.test(statusText)) return false;
  return /refund|refunded|partial refund|partially refunded|return|void|reversal/.test(statusText);
}

export function financialIssueLedgerRowFromPlatformOrder(
  row: FinancialIssueOrderRow,
  kind: FinancialIssueKind,
): FinancialIssueLedgerRow | null {
  if (!platformOrderMatchesFinancialIssue(row, kind)) return null;

  const orderId = canonicalOrderId(row);
  const platformOrderId = firstText(row.platform_order_id);
  const occurredAt = financialIssueOccurredAtFromPlatformOrder(row, kind);
  const amount = platformIssueAmount(row, kind);
  if (!orderId || !occurredAt || amount <= 0) return null;

  const eventKey = [
    firstText(row.platform, "platform_order"),
    platformOrderId || orderId,
    kind,
    occurredAt,
    amount.toFixed(2),
  ].join(":");

  return {
    workspace_id: normalizeProfitWorkspace(row.workspace_id),
    order_id: orderId,
    connector_id: firstText(row.platform, "platform_order"),
    currency: firstText(row.currency, "USD").toUpperCase(),
    platform: firstText(row.platform, "platform_order"),
    event_source: firstText(row.platform, "platform_order"),
    ledger_type: kind,
    amount: -Math.abs(amount),
    occurred_at: occurredAt,
    transaction_id: eventKey,
    status: firstText(row.status_norm, row.status, kind),
    raw: {
      source: "platform_orders",
      platform_order_id: platformOrderId || null,
      raw_status: platformIssueStatusText(row),
    },
  };
}

export function financialIssuePlatformFallbackDecision(
  row: FinancialIssueOrderRow,
  kind: FinancialIssueKind,
  normalizedIssueOrderIds: ReadonlySet<string>,
) {
  const issueRow = financialIssueLedgerRowFromPlatformOrder(row, kind);
  if (!issueRow) {
    return {
      include: false,
      reason: "not_financial_issue" as const,
      row: null,
    };
  }

  if (normalizedIssueOrderIds.has(String(issueRow.order_id || "").trim())) {
    return {
      include: false,
      reason: "existing_ledger_issue" as const,
      row: issueRow,
    };
  }

  return {
    include: true,
    reason: "legacy_fallback" as const,
    row: issueRow,
  };
}

export function saleLedgerRowFromPlatformOrder(row: FinancialIssueOrderRow): FinancialIssueLedgerRow | null {
  const orderId = canonicalOrderId(row);
  const amount = numberFrom(row.gross_amount);
  const statusText = platformIssueStatusText(row).toLowerCase();
  if (!orderId || amount <= 0) return null;
  if (/refund|chargeback|dispute|void|reversal|cancel|declin|reject|abandon|abort|failed|error/.test(statusText)) return null;

  return {
    workspace_id: normalizeProfitWorkspace(row.workspace_id),
    order_id: orderId,
    connector_id: firstText(row.platform, "platform_order"),
    currency: firstText(row.currency, "USD").toUpperCase(),
    platform: firstText(row.platform, "platform_order"),
    event_source: firstText(row.platform, "platform_order"),
    ledger_type: "sale",
    amount,
    occurred_at: parseFinancialIssueDate(row.order_ts || row.created_at) || null,
    transaction_id: `${firstText(row.platform, "platform_order")}:${firstText(row.platform_order_id, orderId)}:sale`,
    status: firstText(row.status_norm, row.status, "sale"),
  };
}

export function buildFinancialIssueAnalysis(
  ledgerRows: FinancialIssueLedgerRow[],
  platformOrders: FinancialIssueOrderRow[],
  options: FinancialIssueAnalysisOptions,
) {
  const kind = options.kind;
  const limit = Math.min(5, safeLimit(options.limit ?? 5));
  const affiliateFilter = firstText(options.affiliate_id);
  const ordersById = new Map<string, FinancialIssueOrderRow>();

  for (const order of platformOrders) {
    const orderId = canonicalOrderId(order);
    if (orderId && !ordersById.has(orderId)) ordersById.set(orderId, order);
  }

  const affiliateRows = new Map<string, {
    affiliate_id: string;
    affiliate_name: string;
    total_orders: Set<string>;
    affected_orders: Set<string>;
    event_count: number;
    amount: number;
  }>();
  const saleOrderIds = new Set<string>();
  const issueOrderIds = new Set<string>();
  const warnings: string[] = [];
  const diagnostics: FinancialIssueDiagnostics = {
    ledger_records_scanned: ledgerRows.length,
    ledger_issue_records: ledgerRows.filter((row) => String(row.ledger_type || "") === kind).length,
    platform_issue_records_scanned: 0,
    platform_issue_records_included: 0,
    platform_issue_records_excluded_by_reason: {},
    included_records: 0,
    included_records_missing_affiliate: 0,
    duplicate_source_events: 0,
    excluded_records_by_reason: {},
    unmatched_orders: 0,
    missing_amounts: 0,
  };
  let issueAmount = 0;
  let issueEventCount = 0;
  const issueEventKeys = new Set<string>();

  function affiliateForOrder(orderId: string) {
    const order = ordersById.get(orderId);
    return firstText(order?.affiliate_id, rawText(order?.raw_json, ["affiliate_id", "affiliateId", "Affiliate ID"]));
  }

  function entryFor(affiliateId: string) {
    const existing = affiliateRows.get(affiliateId);
    if (existing) return existing;
    const entry = {
      affiliate_id: affiliateId,
      affiliate_name: `Affiliate ${affiliateId}`,
      total_orders: new Set<string>(),
      affected_orders: new Set<string>(),
      event_count: 0,
      amount: 0,
    };
    affiliateRows.set(affiliateId, entry);
    return entry;
  }

  const sourceRows = new Map<string, {
    group_key: string;
    group_type: string;
    source_name: string;
    source_id?: string | null;
    sub_id_key?: string | null;
    sub_id_value?: string | null;
    total_orders: Set<string>;
    affected_orders: Set<string>;
    event_count: number;
    amount: number;
  }>();

  function sourceForOrder(orderId: string) {
    const order = ordersById.get(orderId);
    const raw = order?.raw_json;
    const sourceId = firstText(order?.source_id, rawText(raw, ["source_id", "sourceId", "Source ID", "SourceId"]));
    if (sourceId) {
      return {
        group_key: `source_id:${sourceId}`,
        group_type: "traffic_source",
        source_name: `Source ${sourceId}`,
        source_id: sourceId,
      };
    }

    for (const key of ["sub1", "sub2", "sub3", "sub4", "sub5"] as const) {
      const value = firstText(
        order?.[key],
        rawText(raw, [key, key.toUpperCase(), key.replace("sub", "Sub"), key.replace("sub", "S"), key.replace("sub", "s")]),
      );
      if (value) {
        return {
          group_key: `${key}:${value}`,
          group_type: "sub_id",
          source_name: `${key.toUpperCase()} ${value}`,
          sub_id_key: key,
          sub_id_value: value,
        };
      }
    }

    return null;
  }

  function sourceEntryFor(source: NonNullable<ReturnType<typeof sourceForOrder>>) {
    const existing = sourceRows.get(source.group_key);
    if (existing) return existing;
    const entry = {
      group_key: source.group_key,
      group_type: source.group_type,
      source_name: source.source_name,
      source_id: source.source_id || null,
      sub_id_key: source.sub_id_key || null,
      sub_id_value: source.sub_id_value || null,
      total_orders: new Set<string>(),
      affected_orders: new Set<string>(),
      event_count: 0,
      amount: 0,
    };
    sourceRows.set(source.group_key, entry);
    return entry;
  }

  function issueEventKey(row: FinancialIssueLedgerRow, orderId: string, ledgerType: string, amount: number) {
    const transactionId = firstText(row.transaction_id);
    const platform = firstText(row.platform, row.event_source, "unknown");
    if (transactionId) return `${platform}\u001f${ledgerType}\u001f${transactionId}`;
    return [
      platform,
      ledgerType,
      orderId,
      firstText(row.occurred_at),
      Math.abs(amount).toFixed(2),
      firstText(row.status),
    ].join("\u001f");
  }

  for (const row of ledgerRows) {
    const orderId = canonicalOrderId(row);
    const ledgerType = String(row.ledger_type || "");
    const amount = numberFrom(row.amount);

    if (!orderId) {
      if (ledgerType === kind) incrementReason(diagnostics.excluded_records_by_reason, "missing_order_id");
      continue;
    }

    const affiliateId = affiliateForOrder(orderId);
    if (affiliateFilter && affiliateId !== affiliateFilter) {
      if (ledgerType === kind) incrementReason(diagnostics.excluded_records_by_reason, "affiliate_filter");
      continue;
    }

    if (ledgerType === "sale" && amount > 0) {
      if (ordersById.has(orderId)) saleOrderIds.add(orderId);
      if (affiliateId) entryFor(affiliateId).total_orders.add(orderId);
      const source = sourceForOrder(orderId);
      if (source) sourceEntryFor(source).total_orders.add(orderId);
    }

    if (ledgerType === kind) {
      if (amount === 0) {
        diagnostics.missing_amounts += 1;
        incrementReason(diagnostics.excluded_records_by_reason, "missing_amount");
        continue;
      }
      if (!ordersById.has(orderId)) {
        diagnostics.unmatched_orders += 1;
        incrementReason(diagnostics.excluded_records_by_reason, "unmatched_order");
        continue;
      }
      const sourceEventKey = issueEventKey(row, orderId, ledgerType, amount);
      if (issueEventKeys.has(sourceEventKey)) {
        diagnostics.duplicate_source_events += 1;
        incrementReason(diagnostics.excluded_records_by_reason, "duplicate_source_event");
        continue;
      }
      issueEventKeys.add(sourceEventKey);

      const absoluteAmount = Math.abs(amount);
      issueAmount += absoluteAmount;
      issueEventCount += 1;
      diagnostics.included_records += 1;
      issueOrderIds.add(orderId);
      if (affiliateId) {
        const entry = entryFor(affiliateId);
        entry.affected_orders.add(orderId);
        entry.event_count += 1;
        entry.amount += absoluteAmount;
      } else {
        diagnostics.included_records_missing_affiliate += 1;
        incrementReason(diagnostics.excluded_records_by_reason, "missing_affiliate");
      }
      const source = sourceForOrder(orderId);
      if (source) {
        const entry = sourceEntryFor(source);
        entry.affected_orders.add(orderId);
        entry.event_count += 1;
        entry.amount += absoluteAmount;
      }
    }
  }

  function rankedRows<T extends {
    total_orders: Set<string>;
    affected_orders: Set<string>;
    event_count: number;
    amount: number;
  }>(entries: T[], mapEntry: (entry: T) => any) {
    return entries
      .filter((entry) => entry.event_count > 0 || entry.affected_orders.size > 0)
      .map(mapEntry)
      .sort((a, b) =>
        b.affected_orders - a.affected_orders ||
        Number(b.rate_by_orders ?? -1) - Number(a.rate_by_orders ?? -1) ||
        b.event_count - a.event_count ||
        Math.abs(b.amount) - Math.abs(a.amount) ||
        String(a.group_key).localeCompare(String(b.group_key))
      )
      .slice(0, limit);
  }

  const sortedAffiliates = rankedRows(Array.from(affiliateRows.values()), (entry) => {
    const totalOrders = entry.total_orders.size;
    const affectedOrders = entry.affected_orders.size;
    const amountForSource = roundMoney(entry.amount);
    const rateByOrders = totalOrders > 0 ? affectedOrders / totalOrders : null;

    if (affectedOrders > 0 && totalOrders <= 0) warnings.push(`${entry.affiliate_name} has affected orders but no sale-order denominator.`);

    return {
      group_key: `affiliate:${entry.affiliate_id}`,
      group_type: "affiliate",
      source_name: entry.affiliate_name,
      affiliate_id: entry.affiliate_id,
      affiliate_name: entry.affiliate_name,
      total_orders: totalOrders,
      event_count: entry.event_count,
      affected_orders: affectedOrders,
      amount: amountForSource,
      rate_by_orders: roundRatio(rateByOrders),
      total_revenue: 0,
      rate_by_revenue: null,
      average_affected_order_value: null,
    };
  });

  const sortedSources = rankedRows(Array.from(sourceRows.values()), (entry) => {
    const totalOrders = entry.total_orders.size;
    const affectedOrders = entry.affected_orders.size;
    const amountForSource = roundMoney(entry.amount);
    const rateByOrders = totalOrders > 0 ? affectedOrders / totalOrders : null;

    if (affectedOrders > 0 && totalOrders <= 0) warnings.push(`${entry.source_name} has affected orders but no sale-order denominator.`);

    return {
      group_key: entry.group_key,
      group_type: entry.group_type,
      source_name: entry.source_name,
      source_id: entry.source_id || null,
      sub_id_key: entry.sub_id_key || null,
      sub_id_value: entry.sub_id_value || null,
      total_orders: totalOrders,
      event_count: entry.event_count,
      affected_orders: affectedOrders,
      amount: amountForSource,
      rate_by_orders: roundRatio(rateByOrders),
      total_revenue: 0,
      rate_by_revenue: null,
      average_affected_order_value: null,
    };
  });

  if (!options.scanned_all) warnings.push("Analysis is based on a bounded ledger scan; narrow the date range for complete source ranking.");
  if (!platformOrders.length && ledgerRows.some((row) => canonicalOrderId(row))) {
    warnings.push("Ledger data is available, but matching platform order affiliate fields are unavailable.");
  }
  if (diagnostics.included_records_missing_affiliate > 0) {
    warnings.push(`${diagnostics.included_records_missing_affiliate} ${kind} event(s) are included in totals but omitted from affiliate/source ranking because affiliate evidence is unavailable.`);
  }

  const uniqueWarnings = Array.from(new Set(warnings));

  return {
    summary: {
      amount: roundMoney(issueAmount),
      event_count: issueEventCount,
      affected_orders: issueOrderIds.size,
      rate_by_orders: saleOrderIds.size > 0 ? roundRatio(issueOrderIds.size / saleOrderIds.size) : null,
      total_orders: saleOrderIds.size,
    },
    affiliates: sortedAffiliates,
    sources: sortedSources,
    trend: [],
    affected_orders: [],
    pagination: { page: 1, limit, total: sortedAffiliates.length, total_pages: 1 },
    data_quality: {
      partial_scan: !options.scanned_all,
      attributed_order_coverage: null,
      missing_denominators: [],
      warnings: uniqueWarnings,
      diagnostics,
    },
  };
}

function emptyTotals(): ProfitTotals {
  return {
    gross_revenue: 0,
    refunds: 0,
    chargebacks: 0,
    chargeback_fees: 0,
    processor_fees: 0,
    bank_fees: 0,
    shipping_cost: 0,
    tax: 0,
    cogs: 0,
    affiliate_payout: 0,
    ad_spend: 0,
    reversals: 0,
    adjustments: 0,
    net_revenue: 0,
    total_costs: 0,
    net_profit: 0,
    profit_margin_pct: null,
  };
}

export function aggregateProfitConversions(rows: ProfitConversionRow[]): ProfitAggregation {
  const totals = emptyTotals();
  const platforms = new Set<string>();
  const eventSources = new Set<string>();
  let firstEventAt: string | null = null;
  let lastEventAt: string | null = null;

  for (const row of rows) {
    const amount = numberFrom(row.amount);
    const ledgerType = String(row.ledger_type || "") as ProfitLedgerType;
    const platform = cleanText(row.platform, "");
    const eventSource = cleanText(row.event_source, "");

    if (platform) platforms.add(platform);
    if (eventSource) eventSources.add(eventSource);

    switch (ledgerType) {
      case "sale":
        totals.gross_revenue += amount;
        break;
      case "refund":
        totals.refunds += amount;
        break;
      case "chargeback":
        totals.chargebacks += amount;
        break;
      case "chargeback_fee":
        totals.chargeback_fees += amount;
        break;
      case "chargeback_reversal":
        totals.reversals += amount;
        break;
      case "chargeback_fee_reversal":
        totals.adjustments += amount;
        break;
      case "processor_fee":
        totals.processor_fees += amount;
        break;
      case "bank_fee":
        totals.bank_fees += amount;
        break;
      case "shipping_cost":
        totals.shipping_cost += amount;
        break;
      case "tax":
        totals.tax += amount;
        break;
      case "cogs":
        totals.cogs += amount;
        break;
      case "affiliate_payout":
        totals.affiliate_payout += amount;
        break;
      case "ad_spend":
        totals.ad_spend += amount;
        break;
      case "reversal":
        totals.reversals += amount;
        break;
      case "adjustment":
        totals.adjustments += amount;
        break;
    }

    totals.net_profit += amount;

    const eventAt = String(row.occurred_at || "").trim();
    if (eventAt) {
      if (!firstEventAt || eventAt < firstEventAt) firstEventAt = eventAt;
      if (!lastEventAt || eventAt > lastEventAt) lastEventAt = eventAt;
    }
  }

  totals.net_revenue = totals.gross_revenue + totals.refunds + totals.chargebacks + totals.reversals;
  totals.total_costs = COST_BUCKETS.reduce((sum, field) => sum + totals[field], 0);
  totals.profit_margin_pct =
    totals.gross_revenue !== 0 ? (totals.net_profit / totals.gross_revenue) * 100 : null;

  for (const key of Object.keys(totals) as (keyof ProfitTotals)[]) {
    if (typeof totals[key] === "number") {
      (totals as any)[key] = roundMoney(totals[key] as number);
    }
  }

  if (totals.profit_margin_pct != null) {
    totals.profit_margin_pct = Math.round((totals.profit_margin_pct + Number.EPSILON) * 10000) / 10000;
  }

  return {
    ...totals,
    platform: singleOrMixed(platforms),
    event_source: singleOrMixed(eventSources),
    event_count: rows.length,
    first_event_at: firstEventAt,
    last_event_at: lastEventAt,
  };
}

export function aggregateDailyProfitConversions(rows: ProfitConversionRow[]): ProfitDailyAggregation {
  const aggregate = aggregateProfitConversions(rows);
  const orderIds = new Set<string>();

  for (const row of rows) {
    const orderId = cleanText(row.order_id, "");
    if (orderId) orderIds.add(orderId);
  }

  return {
    ...aggregate,
    order_count: orderIds.size,
  };
}

export function toProfitOrderRollupRow(key: ProfitOrderKey, aggregate: ProfitAggregation) {
  return {
    workspace_id: key.workspaceId,
    order_id: key.orderId,
    platform: aggregate.platform,
    event_source: aggregate.event_source,
    connector_id: key.connectorId,
    currency: key.currency,
    gross_revenue: aggregate.gross_revenue,
    refunds: aggregate.refunds,
    chargebacks: aggregate.chargebacks,
    chargeback_fees: aggregate.chargeback_fees,
    processor_fees: aggregate.processor_fees,
    bank_fees: aggregate.bank_fees,
    shipping_cost: aggregate.shipping_cost,
    tax: aggregate.tax,
    cogs: aggregate.cogs,
    affiliate_payout: aggregate.affiliate_payout,
    ad_spend: aggregate.ad_spend,
    reversals: aggregate.reversals,
    adjustments: aggregate.adjustments,
    net_revenue: aggregate.net_revenue,
    total_costs: aggregate.total_costs,
    net_profit: aggregate.net_profit,
    profit_margin_pct: aggregate.profit_margin_pct,
    event_count: aggregate.event_count,
    first_event_at: aggregate.first_event_at,
    last_event_at: aggregate.last_event_at,
    updated_at: new Date().toISOString(),
  };
}

export function toProfitDailyRollupRow(key: ProfitDailyKey, aggregate: ProfitDailyAggregation) {
  return {
    workspace_id: key.workspaceId,
    day: key.day,
    platform: aggregate.platform,
    event_source: aggregate.event_source,
    connector_id: key.connectorId,
    currency: key.currency,
    gross_revenue: aggregate.gross_revenue,
    refunds: aggregate.refunds,
    chargebacks: aggregate.chargebacks,
    chargeback_fees: aggregate.chargeback_fees,
    processor_fees: aggregate.processor_fees,
    bank_fees: aggregate.bank_fees,
    shipping_cost: aggregate.shipping_cost,
    tax: aggregate.tax,
    cogs: aggregate.cogs,
    affiliate_payout: aggregate.affiliate_payout,
    ad_spend: aggregate.ad_spend,
    reversals: aggregate.reversals,
    adjustments: aggregate.adjustments,
    net_revenue: aggregate.net_revenue,
    total_costs: aggregate.total_costs,
    net_profit: aggregate.net_profit,
    profit_margin_pct: aggregate.profit_margin_pct,
    order_count: aggregate.order_count,
    event_count: aggregate.event_count,
    updated_at: new Date().toISOString(),
  };
}

export function sumProfitTotals(rows: Array<Partial<ProfitTotals> & { order_count?: number; event_count?: number }>) {
  const totals = emptyTotals();
  let orderCount = 0;
  let eventCount = 0;

  for (const row of rows) {
    for (const field of Object.keys(totals) as (keyof ProfitTotals)[]) {
      if (field === "profit_margin_pct") continue;
      totals[field] = roundMoney((totals[field] as number) + numberFrom(row[field]));
    }
    orderCount += Math.max(0, Math.trunc(numberFrom(row.order_count)));
    eventCount += Math.max(0, Math.trunc(numberFrom(row.event_count)));
  }

  totals.net_revenue = roundMoney(totals.gross_revenue + totals.refunds + totals.chargebacks + totals.reversals);
  totals.total_costs = roundMoney(COST_BUCKETS.reduce((sum, field) => sum + totals[field], 0));
  totals.net_profit = roundMoney(totals.net_profit);
  totals.profit_margin_pct =
    totals.gross_revenue !== 0 ? Math.round(((totals.net_profit / totals.gross_revenue) * 100 + Number.EPSILON) * 10000) / 10000 : null;

  return {
    ...totals,
    order_count: orderCount,
    event_count: eventCount,
  };
}

// Read-time configured-cost projection; never appended as duplicate ledger COGS.
export { projectOrderCosts, summarizeOrderCosts } from "../../shared/product-cost-profitability";
