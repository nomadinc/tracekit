import { checkNext29OnboardingWebhook } from "@/lib/commerce/next29-onboarding-webhook-check";
import { NextResponse } from "next/server";
import { resolveApplicationSession } from "@/lib/identity/application-session";
import { requirePermission } from "@/lib/identity/authorization-gateway";
import { commercePersistenceRequest } from "@/lib/commerce/supabase-control-repository";
import { publicationOnboardingScope, bindVerifiedPublication } from "@/lib/commerce/publication-onboarding";

async function scoped(params: Promise<{connectionId: string}>) {
  const resolution = await resolveApplicationSession();
  if (resolution.kind !== "authenticated" || !resolution.session.activeOrganization) throw new Error("unavailable");
  const session = resolution.session;
  requirePermission(session, "connectors.manage");
  if (session.assurance.impersonated) throw new Error("unavailable");
  const { connectionId } = await params;
  const rows = await commercePersistenceRequest(`commerce_provider_connections?id=eq.${encodeURIComponent(connectionId)}&organization_id=eq.${encodeURIComponent(session.activeOrganization!.id)}&account_id=eq.${encodeURIComponent(session.activeAccount.id)}&select=id,provider,status&limit=2`);
  if (rows.length !== 1 || !["next29", "shopify"].includes(String(rows[0].provider)) || rows[0].status !== "connected") throw new Error("unavailable");
  return { session, connectionId, provider:String(rows[0].provider) };
}

export async function GET(_request: Request, context: {params: Promise<{connectionId: string}>}) {
  try {
    const {session, connectionId,provider} = await scoped(context.params);
    const accounts = await commercePersistenceRequest(`commerce_provider_accounts?connection_id=eq.${encodeURIComponent(connectionId)}&organization_id=eq.${encodeURIComponent(session.activeOrganization!.id)}&status=eq.active&select=id,provider_account_external_id`);
    return NextResponse.json({ok: true,provider, accounts: accounts.filter(a => !String(a.provider_account_external_id).startsWith("provisional:")),
      contexts: session.accessibleBusinessContexts.filter(c => c.organizationId === session.activeOrganization!.id).map(c => ({id:c.id,name:c.name})),
      enabled: process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED === "true"});
  } catch { return NextResponse.json({ok:false,message:"Connection unavailable."},{status:404}); }
}

export async function POST(request: Request, context: {params: Promise<{connectionId: string}>}) {
  const origin=request.headers.get("origin"), site=request.headers.get("sec-fetch-site");
  if ((origin && origin!==new URL(request.url).origin) || (site && site!=="same-origin")) return NextResponse.json({ok:false},{status:403});
  try {
    if (process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED !== "true") return NextResponse.json({ok:false,message:"Publication onboarding is awaiting release approval."},{status:409});
    const {session,connectionId,provider}=await scoped(context.params);
    const requestId=request.headers.get("idempotency-key") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new Error("invalid_request");
    const body=await request.json();
    if ((provider==="shopify" && body.financialPurpose==="sales") || (provider==="next29" && body.financialPurpose==="fulfillment")) return NextResponse.json({ok:false,code:"unsupported_financial_source",message:"This financial-source configuration has no supported guarded publication path. No workspace or sales authority was changed."},{status:422});
    const scope=publicationOnboardingScope(session,{businessContextId:body.businessContextId,importFrom:body.importFrom,requestId,financialPurpose:body.financialPurpose});
    if (typeof body.providerAccountId!=="string") throw new Error("invalid_request");
    let webhook = null;
    if (provider === "next29") {
      try { webhook = await checkNext29OnboardingWebhook(session,connectionId,body.providerAccountId); }
      catch { return NextResponse.json({ok:false,code:"webhook_destination_unverified",message:"The TraceKit webhook destination could not be verified. Check its connection destination and webhook read access before completing setup."},{status:409}); }
    }
    const publication=await bindVerifiedPublication(commercePersistenceRequest,scope,connectionId,body.providerAccountId,process.env.COMMERCE_PUBLICATION_RUNTIME_REVISION || "");
    return NextResponse.json({ok:true,publication,webhook});
  } catch { return NextResponse.json({ok:false,message:"Workspace setup could not complete. Check the selected workspace, store and import date."},{status:409}); }
}
