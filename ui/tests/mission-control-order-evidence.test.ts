import assert from "node:assert/strict";
import test from "node:test";
import { summarizeOrderEvidence } from "../lib/mission-control/order-evidence-summary";

test("loaded order summary preserves currencies, genuine zero, and missing financial coverage", () => {
  const summary = summarizeOrderEvidence([
    { order: { gross_amount: "12.50", currency: "USD", order_ts: "2026-10-01T00:00:00Z" } },
    { order: { gross_amount: 0, currency: "USD", order_ts: "2026-10-01T01:00:00Z" } },
    { order: { gross_amount: 9, currency: "EUR", order_ts: "2026-10-02T00:00:00Z" } },
    { order: { currency: "USD" } },
    { order: { gross_amount: null, currency: "USD" } },
    { order: { gross_amount: "", currency: "USD" } },
    { order: { gross_amount: false, currency: "USD" } },
    { order: { gross_amount: 22 } },
  ]);
  assert.deepEqual(Array.from(summary.revenues), [["USD", 12.5], ["EUR", 9]]);
  assert.equal(summary.missingMoney, 5);
  assert.deepEqual(Array.from(summary.days), [["2026-10-01", 2], ["2026-10-02", 1]]);
});
test("fully redacted amounts stay unavailable rather than producing a financial zero", () => {
  const summary = summarizeOrderEvidence([{ order: { currency: "USD" } }]);
  assert.equal(summary.revenues.size, 0);
  assert.equal(summary.missingMoney, 1);
});
