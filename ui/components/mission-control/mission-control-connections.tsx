import Link from "next/link";
import { loadConnectionsOverview } from "@/lib/commerce/integration-experience-server";
import { resolveApplicationSession } from "@/lib/identity/application-session";

export async function MissionControlConnections() {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const [resolution, overview] = await Promise.race([
      Promise.all([resolveApplicationSession(), loadConnectionsOverview()]),
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Connector status timed out")), 20000); }),
    ]);
    const canReadImports = resolution.kind === "authenticated" && resolution.session.effectivePermissions.includes("imports.view");
    return <section className="rounded-xl border p-5"><h3>Connector and import status · {overview.organizationName}</h3>
      {!overview.connections.length ? <p>No connectors returned.</p> : <ul className="space-y-4 mt-4">{overview.connections.map(connection => <li key={connection.id}>
        <Link href="/connections">{connection.displayName}</Link> · {connection.status}
        <p>Last verified: {connection.lastVerifiedAt || "Unavailable"}</p>
        {canReadImports ? <p>Latest import: {connection.syncRuns[0]?.status || "No recorded run"} · {connection.lastSyncAt || "Unavailable"}</p> : <p>Import status: Restricted · imports.view required.</p>}
      </li>)}</ul>}
    </section>;
  } catch {
    return <section className="rounded-xl border p-5"><h3>Connector and import status</h3><p role="alert">Unavailable or restricted for this session. Refresh to retry.</p><Link href="/connections">Connections</Link></section>;
  } finally {
    clearTimeout(timeout);
  }
}
