import type { FinancialPublicationIdentity } from "@/lib/mcp/financial-publication-snapshot";
import { NextResponse } from "next/server";
import { resolveApplicationSession } from "@/lib/identity/application-session";
import { SupabaseIdentityTenancyRepository } from "@/lib/identity/supabase-identity-repository";
import { createTraceKitMcpBatchServices, createTraceKitMcpServices } from "@/lib/mcp/server";
import { filterMcpBatchPublication, handleTraceKitMcpMessage, TRACEKIT_MCP_PROTOCOL_VERSION } from "@/lib/mcp/protocol";
import { bearerToken, mcpWwwAuthenticate, verifyMcpBearerToken } from "@/lib/mcp/bearer-auth";
import { resolveMcpExternalSession } from "@/lib/mcp/external-session";
import type { TraceKitSessionContext } from "@/lib/identity/persistent-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200, extraHeaders:Record<string,string>={}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "MCP-Protocol-Version": TRACEKIT_MCP_PROTOCOL_VERSION, ...extraHeaders } });
}
function unauthorized(message="Authentication required") {
  return json({ jsonrpc:"2.0",id:null,error:{code:-32001,message}},401,{"WWW-Authenticate":mcpWwwAuthenticate()});
}
type McpAuthResult = { session: TraceKitSessionContext; publicationIdentity: FinancialPublicationIdentity; diagnostic: "ok" } | { session: null; diagnostic: string };
async function authenticatedSession(request:Request):Promise<McpAuthResult> {
  const authorization=request.headers.get("authorization");
  const scheme=authorization?.trim().split(/\s+/,1)[0]?.toLowerCase() || "none";
  const token=bearerToken(request);
  if(authorization && scheme!=="bearer") return {session:null,diagnostic:"non_bearer_scheme"};
  if(authorization && !token) return {session:null,diagnostic:"bearer_parse_failed"};
  if(token){
    try{
      const identity=await verifyMcpBearerToken(token);
      const session=await resolveMcpExternalSession(identity,new SupabaseIdentityTenancyRepository());
      return session ? {session, publicationIdentity: {method:"oauth_bearer", workosUserId:identity.workosUserId, workosOrganizationId:identity.workosOrganizationId}, diagnostic:"ok"} : {session:null,diagnostic:"identity_resolution_failed"};
    }catch(error:unknown){
      const message=String((error as {message?:unknown}|null)?.message||"invalid_bearer_token");
      const reason=message.startsWith("invalid_bearer_token:") ? message.split(":")[1] : "verification_failed";
      return {session:null,diagnostic:reason};
    }
  }
  const resolution=await resolveApplicationSession();
  return resolution.kind==="authenticated" ? {session:resolution.session,publicationIdentity:{method:"application_session"},diagnostic:"ok"} : {session:null,diagnostic:"no_authorization_header"};
}

export async function POST(request: Request) {
  const auth=await authenticatedSession(request);
  if(!auth.session) return unauthorized();
  const session=auth.session;
  const runtimeContext = {
    publicationIdentity:auth.publicationIdentity,
    appOrigin:new URL(request.url).origin,
    resolveFinancialCaller:async () => (await authenticatedSession(request)).session,
  };
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }

  if (Array.isArray(body)) {
    if (!body.length) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, 400);
    const services = createTraceKitMcpBatchServices(session,runtimeContext);
    const results = (await Promise.all(body.map((item) => handleTraceKitMcpMessage(services.read, item, services.action)))).filter(result => result !== null);
    if (!results.length) return new Response(null, { status: 202 });
    const denied = await services.deniedFinancialResults();
    return json(results.map(result => filterMcpBatchPublication(result,denied)));
  }
  const services=createTraceKitMcpServices(session,runtimeContext);
  const result = await handleTraceKitMcpMessage(services.read, body, services.action);
  return result ? json(result) : new Response(null, { status: 202 });
}
export async function GET() { return unauthorized(); }
export async function DELETE() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
