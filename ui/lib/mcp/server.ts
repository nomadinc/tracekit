import { createMcpFinancialSeries, type ResolveFinancialCaller } from './financial-series';
import { readFinancialSeries } from '@/lib/mission-control/financial-series';
import { commercePersistenceRequest, commercePersistenceCount } from '@/lib/commerce/supabase-control-repository';
import { SupabaseCommerceEvidenceStore } from '@/lib/commerce/supabase-evidence-store-core';
import { SupabaseIdentityTenancyRepository } from "@/lib/identity/supabase-identity-repository";
import { mcpCustomerRepository } from "./customer-repository";
import { mcpOrderRepository } from "./order-repository";
import { mcpJourneyRepository } from "./journey-repository";
import type { TraceKitSessionContext } from "@/lib/identity/persistent-types";
import { TraceKitMcpReadService } from "./read-service";
import { TraceKitMcpActionService } from "./action-service";

type RuntimeContext = {appOrigin?:string;resolveFinancialCaller?:ResolveFinancialCaller};

export function createTraceKitMcpReadService(session:TraceKitSessionContext,runtimeContext:RuntimeContext={}) {
  const financialSeries = runtimeContext.resolveFinancialCaller && createMcpFinancialSeries(session,
    runtimeContext.resolveFinancialCaller,readFinancialSeries,{
      request:commercePersistenceRequest,count:commercePersistenceCount,evidenceStore:new SupabaseCommerceEvidenceStore(),
    });
  return new TraceKitMcpReadService(session,{
    customers:mcpCustomerRepository,
    orders:mcpOrderRepository,
    journey:mcpJourneyRepository,
    audit:new SupabaseIdentityTenancyRepository(),
  },{...runtimeContext,financialSeries});
}

export function createTraceKitMcpServices(session:TraceKitSessionContext,runtimeContext:RuntimeContext={}){return{read:createTraceKitMcpReadService(session,runtimeContext),action:new TraceKitMcpActionService(session,runtimeContext)};}
