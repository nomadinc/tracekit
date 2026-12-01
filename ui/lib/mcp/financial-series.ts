import type { TraceKitSessionContext } from '../identity/persistent-types';
import { financialSeriesWindowAllowed } from '../mission-control/aggregate-window';
import { missionControlPortfolioSnapshot, requireMissionControlFinancialAccess, requireMissionControlPortfolio, revalidateMissionControlPortfolio } from '../mission-control/persistent-context';
import type { readFinancialSeries } from '../mission-control/financial-series';

type Query = Parameters<typeof readFinancialSeries>[1];
type Read = typeof readFinancialSeries;
type Persistence = Parameters<Read>[2];
export type McpFinancialSeries = (args: Record<string, unknown>) => Promise<Awaited<ReturnType<Read>> & { currency: string }>;
export type ResolveFinancialCaller = () => Promise<TraceKitSessionContext | null>;

const keys = ['from','to','mode','granularity','platform','currency'];
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === (value.length === 20 ? value.slice(0,-1) + '.000Z' : value);
function parse(args: Record<string, unknown>): Query & {currency: string} {
  const {from,to,mode,granularity,platform,currency} = args;
  if (Object.keys(args).some(key => !keys.includes(key)) || !date(from) || !date(to) ||
      Date.parse(to as string) <= Date.parse(from as string) ||
      (mode !== 'business_context' && mode !== 'authorized_organization_portfolio') ||
      (granularity !== 'day' && granularity !== 'hour') ||
      (platform !== 'all' && platform !== 'shopify' && platform !== 'next29') ||
      typeof currency !== 'string' || !['USD','GBP','EUR'].includes(currency)) throw Error('invalid_arguments');
  return {from:from as string,to:to as string,mode,granularity,platform,currency,canonicalReporting:true};
}

type PublicationCheck = {canPublish(caller: TraceKitSessionContext): boolean; portfolio: boolean};

export function createFinancialBatchPublication() {
  const checks = new Map<object, PublicationCheck>();
  return {
    track(value: object, check: PublicationCheck) { checks.set(value, check); },
    async denied(session: TraceKitSessionContext, resolve: ResolveFinancialCaller, persistence: Persistence) {
      const denied = new Set<object>();
      if (!checks.size) return denied;
      let portfolioAllowed = true;
      if (Array.from(checks.values()).some(check => check.portfolio)) {
        try { await requireMissionControlPortfolio(session, session.activeOrganization!.id, persistence); }
        catch { portfolioAllowed = false; }
      }
      // One final identity read for the entire batch. All subsequent decisions
      // are synchronous, including the comparison to the portfolio just read.
      let caller: TraceKitSessionContext | null = null;
      try { caller = await resolve(); } catch { /* Unavailable caller denies every financial result. */ }
      for (const [value, check] of Array.from(checks)) {
        try {
          if (caller && (!check.portfolio || portfolioAllowed) && check.canPublish(caller)) continue;
        } catch { /* The existing scope gates deny publication. */ }
        denied.add(value);
      }
      return denied;
    },
  };
}
export type FinancialBatchPublication = ReturnType<typeof createFinancialBatchPublication>;

export function createMcpFinancialSeries(session: TraceKitSessionContext, resolve: ResolveFinancialCaller,
  read: Read, persistence: Persistence, clock = Date.now, batch?: FinancialBatchPublication): McpFinancialSeries {
  return async args => {
    const {currency,...query} = parse(args);
    const authorized = (caller: TraceKitSessionContext) => {
      if (caller.assurance?.impersonated || !caller.membership.organizationId ||
          caller.membership.organizationId !== caller.activeOrganization?.id || caller.role.startsWith('platform-'))
        throw Error('financial_scope_unavailable');
      const {organization,context,full} = requireMissionControlFinancialAccess(caller,query.mode);
      if (!financialSeriesWindowAllowed(full,query,clock())) throw Error('financial_scope_unavailable');
      return JSON.stringify([caller.externalWorkosUserId,caller.user.id,caller.membership.id,caller.role,
        caller.activeAccount.id,organization.id,context.id,full,[...caller.effectivePermissions].sort()]);
    };
    const initial = authorized(session);
    const portfolio = query.mode === 'authorized_organization_portfolio' ? missionControlPortfolioSnapshot(session) : null;
    const result = await read(session,query,persistence,clock());
    const current = await resolve();
    if (!current || authorized(current) !== initial || !result.currencies.includes(currency))
      throw Error('financial_scope_unavailable');
    if (portfolio !== null)
      await revalidateMissionControlPortfolio(portfolio,async () => ({kind:'authenticated',session:current}),persistence);
    const value = {...result,currency};
    batch?.track(value, {
      portfolio: portfolio !== null,
      canPublish: caller => authorized(caller) === initial &&
        (portfolio === null || missionControlPortfolioSnapshot(caller) === portfolio),
    });
    return value;
  };
}
