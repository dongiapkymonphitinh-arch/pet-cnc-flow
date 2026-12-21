"use client";

import React from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { ManagerWorkspace } from "@/components/roles/ManagerWorkspace";
import { AccountantWorkspace } from "@/components/roles/AccountantWorkspace";
import { WarehouseMobileView } from "@/components/roles/WarehouseMobileView";
import { CncMobileView } from "@/components/roles/CncMobileView";
import { GmDashboardView } from "@/components/roles/GmDashboardView";
import { SaleMobileView } from "@/components/roles/SaleMobileView";
import { SiteSupervisorMobileView } from "@/components/roles/SiteSupervisorMobileView";
import { QsWorkspace } from "@/components/qs/QsWorkspace";

export default function RoleHomePage() {
  const { currentProfile } = useWorkspace();

  switch (currentProfile.role) {
    case "MANAGER":
      return <ManagerWorkspace />;
    case "QS":
      return <QsWorkspace />;
    case "ACCOUNTANT":
      return <AccountantWorkspace />;
    case "WAREHOUSE":
      return <WarehouseMobileView />;
    case "CNC":
      return <CncMobileView />;
    case "SALE":
      return <SaleMobileView />;
    case "SITE_SUPERVISOR":
      return <SiteSupervisorMobileView />;
    case "GM":
      return <GmDashboardView />;
    default:
      return <GmDashboardView />;
  }
}
