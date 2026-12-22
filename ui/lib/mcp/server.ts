import type { FinancialPublicationIdentity } from './financial-publication-snapshot';
import { createFinancialBatchPublication, createMcpFinancialSeries, type FinancialBatchPublication, type ResolveFinancialCaller } from './financial-series';
import { readFinancialSeries } from '@/lib/mission-control/financial-series';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { SupabaseCommerceEvidenceStore } from '@/lib/commerce/supabase-evidence-store-core';
import { syntheticFinancialAuthorityFromRelease } from '@/lib/mission-control/synthetic-financial-authority.server';
import { SupabaseIdentityTenancyRepository } from "@/lib/identity/supabase-identity-repository";
import { mcpCustomerRepository } from "./customer-repository";
import { mcpOrderRepository } from "./order-repository";
import { mcpJourneyRepository } from "./journey-repository";
import type { TraceKitSessionContext } from "@/lib/identity/persistent-types";
import { TraceKitMcpReadService } from "./read-service";
import { TraceKitMcpActionService } from "./action-service";

type RuntimeContext = {appOrigin?:string;resolveFinancialCaller?:ResolveFinancialCaller;batch?:FinancialBatchPublication};

export function createTraceKitMcpReadService(session:TraceKitSessionContext,runtimeContext:RuntimeContext={}) {
  const financialSeries = runtimeContext.resolveFinancialCaller && createMcpFinancialSeries(session,
    runtimeContext.resolveFinancialCaller,readFinancialSeries,{
      syntheticAuthority:syntheticFinancialAuthorityFromRelease(),
      request:commercePersistenceRequest,count:commercePersistenceCount,evidenceStore:new SupabaseCommerceEvidenceStore(),
    },Date.now,runtimeContext.batch);
  return new TraceKitMcpReadService(session,{
    customers:mcpCustomerRepository,
    orders:mcpOrderRepository,
    journey:mcpJourneyRepository,
    audit:new SupabaseIdentityTenancyRepository(),
  },{...runtimeContext,financialSeries});
}

export function createTraceKitMcpServices(session:TraceKitSessionContext,runtimeContext:RuntimeContext={}){return{read:createTraceKitMcpReadService(session,runtimeContext),action:new TraceKitMcpActionService(session,runtimeContext)};}

export function createTraceKitMcpBatchServices(session: TraceKitSessionContext,
  runtimeContext: RuntimeContext & {resolveFinancialCaller:ResolveFinancialCaller;publicationIdentity:FinancialPublicationIdentity}) {
  const batch = createFinancialBatchPublication(runtimeContext.publicationIdentity);
  const services = createTraceKitMcpServices(session,{...runtimeContext,batch});
  return {...services, deniedFinancialResults: () => batch.denied(runtimeContext.resolveFinancialCaller,{
    request:commercePersistenceRequest,count:commercePersistenceCount,
  })};
}
