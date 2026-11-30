"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AccessBoundary } from "@/components/identity/access-control";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <AccessBoundary
      permission={path === "/settings/product-costs" ? "product_costs.view" : "organizations.manage"}
      variants={["client", "agency"]}
    >
      {children}
    </AccessBoundary>
  );
}
