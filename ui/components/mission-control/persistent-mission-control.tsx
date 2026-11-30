import type { BusinessContext, Organization } from "@/lib/identity/types";
import { MissionControlData } from "./mission-control-data";
import { Suspense } from "react";
import { MissionControlConnections } from "./mission-control-connections";

export function PersistentMissionControl({ organization, context, portfolioOwnerKey }: { organization: Organization; context: BusinessContext; portfolioOwnerKey?:string|null }) {
  return <div className="mx-auto max-w-[1600px] space-y-7 p-4 text-slate-200 sm:p-8">
    <header>
      <p className="text-xs font-medium text-sky-300">{organization.name} / Mission Control</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Business Overview</h2>
      <p className="mt-2 text-sm text-slate-400">{context.name}</p>
    </header>
    <MissionControlData organizationId={organization.id} businessContextId={context.id} portfolioOwnerKey={portfolioOwnerKey} />
    <details className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5">
      <summary className="cursor-pointer text-sm font-medium text-slate-300">Connector diagnostics</summary>
      <div className="mt-4"><Suspense fallback={<p role="status">Loading connector status…</p>}><MissionControlConnections /></Suspense></div>
    </details>
  </div>;
}
