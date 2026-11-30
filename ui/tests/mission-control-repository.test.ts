import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { MockMissionControlRepository, MissionControlDataUnavailableError, scopeMissionControlSnapshot } from "../lib/mission-control/mock-repository";

test("unobserved Mission Control has no fabricated health, financial totals or trends", async () => {
  const repository = new MockMissionControlRepository();
  await assert.rejects(repository.getMissionControl(), MissionControlDataUnavailableError);
  await assert.rejects(repository.getMissionControl(), /No observed reporting snapshot/);
});
test("Mission Control scope still rejects unauthenticated input before exposing a snapshot", () => {
  assert.equal(scopeMissionControlSnapshot({} as never, { authenticated: false } as never), null);
});
test("Mission Control renders explicit unavailable state and preserves the persistent real-data path", () => {
  const source = readFileSync(new URL("../components/mission-control/authenticated-mission-control.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!snapshot\) return.*role="status".*Mission Control data unavailable/);
  assert.match(source, /authorizedMissionControlContext\(resolution.session\)/);
  assert.match(source, /scope \? <PersistentMissionControl organization=\{scope.organization\} context=\{scope.context\}/);
  const persistent = readFileSync(new URL("../components/mission-control/persistent-mission-control.tsx", import.meta.url), "utf8");
  assert.match(persistent, /<MissionControlData organizationId=\{organization.id\}/);
  assert.doesNotMatch(persistent, /<MissionControlProfitability/);
  const data = readFileSync(new URL("../components/mission-control/mission-control-data.tsx", import.meta.url), "utf8");
  assert.match(data, /result\?\.scope === scope \? result : null/);
  assert.match(data, /<FinancialPeriodDashboard operations=\{operations\} activity=\{activity\}/);
  assert.doesNotMatch(data, /api\/mission-control\/order-value/);
});
