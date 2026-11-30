import {
  CircleDollarSign,
  ClipboardList,
  Home,
  Megaphone,
  Plug,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type AppNavigationItem = { href: string; label: string; description: string };
export type AppNavigationGroup = { label: string; href?: string; icon: LucideIcon; description: string; items?: AppNavigationItem[] };

export const APP_NAVIGATION: AppNavigationGroup[] = [
  { label: "Mission Control", href: "/", icon: Home, description: "What requires your attention across the business." },
  { label: "Customers", icon: Users, description: "Understand customer behavior from first visit to purchase.", items: [
    { href: "/journeys", label: "Customer Journeys", description: "Explore how people move from visit to conversion." },
    { href: "/events", label: "Events", description: "Inspect browser and server events." },
    { href: "/customers", label: "Customer Profiles", description: "Review known customers and identities." },
  ]},
  { label: "Marketing", icon: Megaphone, description: "See which channels and campaigns are creating revenue.", items: [
    { href: "/journeys", label: "Attribution", description: "Review credited touchpoints and models." },
    { href: "/reports", label: "Campaigns", description: "Campaign reporting appears as data accumulates." },
    { href: "/reports", label: "Sources", description: "Compare source-level performance." },
  ]},
  { label: "Revenue", icon: CircleDollarSign, description: "Review commissions, payouts, and revenue quality.", items: [
    { href: "/reports", label: "Commissions", description: "Review generated commission records." },
    { href: "/reports", label: "Payouts", description: "Prepare payable commission workflows." },
    { href: "/dashboard/chargebacks", label: "Chargebacks", description: "Review disputes, lifecycle status, match authority, and related commerce evidence." },
    { href: "/dashboard/financial-import-monitor", label: "Financial Imports", description: "Monitor import health for payment, refund, and chargeback connectors." },
    { href: "/dashboard/financial-reconciliation", label: "Financial Health", description: "Review trust, impact, and attention items across financial ledger events." },
    { href: "/orders", label: "Orders", description: "Audit commerce and financial records." },
  ]},
  { label: "Operations", href: "/operations", icon: ClipboardList, description: "Manage actionable Work Items across Health, identity, attribution, commissions, and integrations." },
  { label: "Connections", icon: Plug, description: "Organization-bound providers, sync health, and activation readiness.", items: [
    { href: "/connections", label: "Connections", description: "Manage commerce providers and operational health." },
    { href: "/connections/sync-runs", label: "Sync Runs", description: "Inspect durable provider synchronization state." },
    { href: "/connections/readiness", label: "Readiness", description: "Review Shadow and Live Beta activation gates." },
    { href: "/setup", label: "Setup", description: "Finish workspace onboarding." },
    { href: "/settings", label: "Workspace Settings", description: "Manage workspace preferences." },
    { href: "/settings/product-costs", label: "Product Costs", description: "Maintain cost inputs for profit reporting." },
    { href: "/settings/merchant-fees", label: "Merchant Fees", description: "Merchant fee schedules and statement reconciliation." },
  ]},
];

export const SECONDARY_NAVIGATION: AppNavigationItem[] = [
  { href: "/dashboard", label: "Legacy Dashboard", description: "Existing KPI dashboard." },
  { href: "/notifications", label: "Notifications", description: "Operational inbox powered by workspace health." },
  { href: "/scrubber", label: "Scrubber", description: "Operational cleanup tools." },
  { href: "/settings/integrations/gateway-wizard", label: "Gateway Wizard", description: "Payment gateway setup." },
];

export const GLOBAL_SEARCH_PLACEHOLDER = "Search customers, orders, Work Items, and pages...";
export const WORKSPACE_SUMMARY = { name: "Default Workspace", website: "Primary website", environment: "Production" };

export function pageChromeForPath(pathname: string | null | undefined) {
  const path = String(pathname || "/");
  const shellChrome: Record<string, { title: string; description: string; group: string }> = {
    "/platform": { title: "Control Center", description: "Client health, tenant scope, and operator attention across TraceKit.", group: "Platform" },
    "/offers": { title: "Offers", description: "Strategic Offer Workspaces within the active Business Context.", group: "Workspaces" },
    "/money": { title: "Money", description: "Qualified financial outcomes and reconciliation.", group: "Workspaces" },
    "/clients": { title: "Clients", description: "Assigned Client Organizations within the Agency Account.", group: "Agency" },
    "/team": { title: "Team", description: "Agency membership and permission administration.", group: "Agency" },
    "/branding": { title: "Branding", description: "Accessible Agency identity and white-label configuration.", group: "Agency" },
    "/dashboard/chargebacks": { title: "Chargebacks", description: "Review disputes, lifecycle status, match authority, and related commerce evidence.", group: "Revenue" },
    "/platform/clients": { title: "Clients", description: "Advertiser and Agency account operations.", group: "Platform" },
    "/platform/organizations": { title: "Organizations", description: "Platform tenant operations.", group: "Platform" },
    "/platform/agencies": { title: "Agencies", description: "Agency Account operations.", group: "Platform" },
    "/platform/users": { title: "Users", description: "Platform identity and membership operations.", group: "Platform" },
    "/platform/connectors": { title: "Connectors", description: "Platform Connector operations.", group: "Platform" },
    "/platform/imports": { title: "Imports", description: "Platform import operations.", group: "Platform" },
    "/platform/system-health": { title: "System Health", description: "Platform operational health.", group: "Platform" },
    "/platform/billing": { title: "Billing", description: "Platform billing operations.", group: "Platform" },
    "/platform/audit-logs": { title: "Audit Logs", description: "Platform audit visibility.", group: "Platform" },
    "/platform/feature-access": { title: "Feature Access", description: "Controlled product feature access.", group: "Platform" },
    "/platform/support": { title: "Support", description: "Platform support without silent tenant access.", group: "Platform" },
    "/investigations": { title: "Investigations", description: "Evidence-backed analysis of outcomes, Journeys, controls, and uncertainty.", group: "Product Intelligence" },
  };
  if (shellChrome[path]) return shellChrome[path];
  const candidates: Array<AppNavigationItem & { group?: string }> = [];
  for (const group of APP_NAVIGATION) {
    if (group.href) candidates.push({ href: group.href, label: group.label, description: group.description, group: group.label });
    for (const item of group.items || []) candidates.push({ ...item, group: group.label });
  }
  candidates.push(...SECONDARY_NAVIGATION.map((item) => ({ ...item, group: "Tools" })));
  const exact = candidates.find((item) => item.href === path);
  if (exact) return { title: exact.label, description: exact.description, group: exact.group || exact.label };
  const prefix = [...candidates].sort((a, b) => b.href.length - a.href.length).find((item) => path.startsWith(`${item.href}/`));
  if (prefix) return { title: prefix.label, description: prefix.description, group: prefix.group || prefix.label };
  return { title: "Home", description: "Your marketing command center.", group: "Home" };
}

export type AppBreadcrumb = { label: string; href?: string };
export function breadcrumbsForPath(pathname: string | null | undefined): AppBreadcrumb[] {
  const path = String(pathname || "/");
  if (path === "/") return [];
  if (path.startsWith("/customers/")) return [{ label: "Customers", href: "/customers" }, { label: "Customer" }];
  if (path.startsWith("/journeys/")) return [{ label: "Customers", href: "/customers" }, { label: "Customer Journeys", href: "/journeys" }, { label: "Journey" }];
  if (path.startsWith("/orders/")) return [{ label: "Revenue", href: "/reports" }, { label: "Orders", href: "/orders" }, { label: "Order" }];
  if (path.startsWith("/dashboard/chargebacks")) return [{ label: "Revenue" }, { label: "Chargebacks", href: "/dashboard/chargebacks" }];
  if (path.startsWith("/settings/integrations/")) return [{ label: "Settings", href: "/settings" }, { label: "Integrations", href: "/settings/integrations" }, { label: "Integration" }];
  if (path.startsWith("/connections/commerce/")) return [{ label: "Connections", href: "/connections" }, { label: "Commerce", href: "/connections/commerce" }, { label: "Connection" }];
  if (path.startsWith("/investigations/")) return [{ label: "Investigations", href: "/investigations" }, { label: "Investigation" }];
  if (path.startsWith("/operations")) return [{ label: "Operations", href: "/operations" }];
  if (path.startsWith("/notifications")) return [{ label: "Notifications", href: "/notifications" }];
  const chrome = pageChromeForPath(path);
  return chrome.group && chrome.group !== chrome.title ? [{ label: chrome.group }, { label: chrome.title }] : [{ label: chrome.title }];
}
