'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useIdentity } from '@/components/identity/identity-provider';
import { profitabilityOwnerKey } from '@/lib/product-costs/profitability-owner';
import type { ProfitabilitySummary } from '@/lib/product-costs/order-profitability';
import { ProfitabilityEvidence } from './profitability-evidence';

/** Client-owned read: retained RSC children never carry an initial financial snapshot. */
export function MissionControlProfitability({ organizationId, businessContextId }: { organizationId: string; businessContextId: string }) {
  const { session } = useIdentity();
  const key = profitabilityOwnerKey(session);
  const shellScope = JSON.stringify([organizationId, businessContextId]);
  const scopeMatches = organizationId === session.activeOrganizationId && businessContextId === session.activeBusinessContextId;
  const [owner, setOwner] = useState({ key, session, shellScope, generation: 0 });
  const [snapshot, setSnapshot] = useState<{key: string; generation: number; requestId: string; result: ProfitabilitySummary} | null>(null);
  const request = useRef<string | null>(null);
  const changed = owner.key !== key || owner.session !== session || owner.shellScope !== shellScope;
  // React's render-time derived-state reset hides old money before effects or refresh.
  // The generation changes even for A -> B -> A and same-principal session replacement.
  if (changed) setOwner({ key, session, shellScope, generation: owner.generation + 1 });
  useEffect(() => {
    if (changed || !key || !scopeMatches) return;
    const controller = new AbortController();
    const requestId = crypto.randomUUID();
    request.current = requestId;
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 20000);
    void fetch(`/api/mission-control/profitability?request_id=${requestId}`, {cache:'no-store',signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error('Unavailable');
        const body = await response.json();
        if (!body || body.ok !== true || body.requestId !== requestId || body.ownerKey !== key) throw new Error('Ownership mismatch');
        const result = body.result as ProfitabilitySummary;
        if (!result || !Array.isArray(result.currencies) || result.coverage !== 'observed_records_only' ||
          (result.status !== 'available' && result.status !== 'unavailable') ||
          result.status === 'available' && (result.scope?.organizationId !== session.activeOrganizationId || result.scope?.businessContextId !== session.activeBusinessContextId)) throw new Error('Scope mismatch');
        if (active && !controller.signal.aborted && request.current === requestId) setSnapshot({key,generation:owner.generation,requestId,result});
      }).catch(() => {
        if (active && request.current === requestId) setSnapshot(null);
      }).finally(() => clearTimeout(timeout));
    return () => { active = false; controller.abort(); clearTimeout(timeout); if(request.current === requestId) request.current = null; };
  }, [key, owner.generation, changed, session, scopeMatches]);
  const visible = !changed && scopeMatches && key && snapshot?.key === key && snapshot.generation === owner.generation && snapshot.requestId === request.current ? snapshot.result : null;
  return <ProfitabilityEvidence result={visible || null} />;
}
