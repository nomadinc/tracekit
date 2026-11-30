import 'server-only';
import { resolveApplicationSession } from '@/lib/identity/application-session';
import { scopedCoreGet } from '@/lib/identity/scoped-core-proxy';
import { commercePersistenceCount, commercePersistenceRequest } from '@/lib/commerce/supabase-control-repository';
import { missionControlPortfolioSnapshot, requireMissionControlFinancialAccess, requireMissionControlPortfolio, revalidateMissionControlPortfolio } from '@/lib/mission-control/persistent-context';
import { summarizeOrderEvidence } from '@/lib/mission-control/order-evidence-summary';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const hidden = () => Response.json({ error: 'Unavailable' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const params = url.searchParams;
  const requestedOrganization = params.get('workspace_id');
  const requestedContext = params.get('context');
  if (!requestedOrganization || !requestedContext || Array.from(params.keys()).length !== 2) return hidden();
  url.search = new URLSearchParams({ workspace_id: requestedOrganization, limit: '100', offset: '0' }).toString();
  try {
    const persistence = { request: commercePersistenceRequest, count: commercePersistenceCount };
    let portfolio: string | undefined;
    const result = await scopedCoreGet('/v1/customer-orders', url.toString(), 'organizations.view', body => {
      if (body.ok === false || !Array.isArray(body.orders) || body.orders.length > 100) throw Error('Unavailable');
      const { revenues, missingMoney } = summarizeOrderEvidence(body.orders);
      return { totals: Array.from(revenues, ([currency, amount]) => ({ currency, amount })), missingMoney };
    }, async session => {
      const access = requireMissionControlFinancialAccess(session, 'authorized_organization_portfolio');
      if (access.context.id !== requestedContext || !access.full) throw Error('Unavailable');
      portfolio = missionControlPortfolioSnapshot(session);
      await requireMissionControlPortfolio(session, access.organization.id, persistence);
    });
    if (result.status !== 200 || portfolio === undefined) return hidden();
    await revalidateMissionControlPortfolio(portfolio, resolveApplicationSession, persistence);
    return Response.json(result.body, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return hidden();
  }
}
