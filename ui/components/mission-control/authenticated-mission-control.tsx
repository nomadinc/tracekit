import Link from "next/link";
import AppShell from "@/components/layout/app-shell";
import FirstAdminBootstrap from "@/components/identity/first-admin-bootstrap";
import { authorizedMissionControlContext, missionControlPortfolioSnapshot, requireMissionControlPortfolio, revalidateMissionControlPortfolio } from "@/lib/mission-control/persistent-context";
import { commercePersistenceRequest, commercePersistenceCount } from "@/lib/commerce/supabase-control-repository";
import { profitabilityOwnerKey } from "@/lib/product-costs/profitability-owner";
import { PersistentMissionControl } from "./persistent-mission-control";
import { MissionControl } from "./mission-control";
import { missionControlRepository } from "@/lib/mission-control/mock-repository";
import { resolveApplicationSession } from "@/lib/identity/application-session";

export async function AuthenticatedMissionControl() {
  const resolution = await resolveApplicationSession();

  if (resolution.kind === "provider-unavailable")
    return <SessionState title="Authentication unavailable" description="WorkOS and persistent identity configuration are required for authenticated TraceKit operation." />;
  if (resolution.kind === "unauthenticated")
    return <SessionState title="Sign in required" description="Authenticate to continue." signIn />;
  if (resolution.kind === "bootstrap") return <FirstAdminBootstrap />;
  if (resolution.kind === "no-membership")
    return <SessionState title="No TraceKit access" description="Your identity is verified, but no active TraceKit account membership is assigned." />;

  if (resolution.kind === "development") {
    const snapshot = await missionControlRepository.getMissionControl().catch(() => null);
    if (!snapshot) return <AppShell><p role="status" className="p-6 text-sm text-slate-500">Mission Control data unavailable. No observed reporting snapshot is available.</p></AppShell>;
    return (
      <AppShell>
        <MissionControl snapshot={snapshot} portfolio={null} />
      </AppShell>
    );
  }

  const scope = authorizedMissionControlContext(resolution.session);
  let portfolioOwnerKey:string|null=null;
  if(scope)try{
    const snapshot=missionControlPortfolioSnapshot(resolution.session);
    const persistence={request:commercePersistenceRequest,count:commercePersistenceCount};
    await requireMissionControlPortfolio(resolution.session,scope.organization.id,persistence);
    await revalidateMissionControlPortfolio(snapshot,resolveApplicationSession,persistence);
    portfolioOwnerKey=profitabilityOwnerKey(resolution.legacySession);
  }catch{/* Scope hint fails closed; the API independently authorizes every read. */}
  return (
    <AppShell
      initialSession={resolution.legacySession}
      organizations={resolution.session.availableOrganizations}
      businessContexts={resolution.session.accessibleBusinessContexts}
    >
      {scope ? <PersistentMissionControl organization={scope.organization} context={scope.context} portfolioOwnerKey={portfolioOwnerKey} />
        : <p className="p-6 text-sm text-slate-500">No accessible Business Context is available for Mission Control.</p>}
    </AppShell>
  );
}

function SessionState({
  title,
  description,
  signIn = false,
}: {
  title: string;
  description: string;
  signIn?: boolean;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">TraceKit identity</p>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-sm text-slate-400">{description}</p>
      {signIn ? (
        <Link className="tk-primary-action rounded-lg px-4 py-2 text-sm" href="/auth/sign-in">
          Sign in
        </Link>
      ) : null}
    </main>
  );
}
