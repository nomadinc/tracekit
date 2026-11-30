"use client";
import { useIdentity } from "@/components/identity/identity-provider";
import { AccessBoundary } from "@/components/identity/access-control";
import { authorize } from "@/lib/identity/authorization";
import { profitabilityOwnerKey } from "@/lib/product-costs/profitability-owner";
import { MerchantFeesSettings } from "@/components/merchant-fees/merchant-fees-settings";
export default function MerchantFeesPage() {
  const { session } = useIdentity();
  const organizationId = session.activeOrganizationId;
  return <AccessBoundary permission={["financials.view", "orders.view_financials"]} variants={["client", "agency"]}>{organizationId ? <MerchantFeesSettings key={profitabilityOwnerKey(session) || organizationId} organizationId={organizationId} canReconcile={authorize(session.identity,"financials.reconcile",organizationId).allowed} /> : <p>Select an Organization to review merchant fees.</p>}</AccessBoundary>;
}
