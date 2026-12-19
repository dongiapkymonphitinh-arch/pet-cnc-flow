"use client";

import React from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { ManagerWorkspace } from "@/components/roles/ManagerWorkspace";
import { AccountantWorkspace } from "@/components/roles/AccountantWorkspace";
import { WarehouseMobileView } from "@/components/roles/WarehouseMobileView";
import { CncMobileView } from "@/components/roles/CncMobileView";
import { GmDashboardView } from "@/components/roles/GmDashboardView";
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
    case "GM":
      return <GmDashboardView />;
    default:
      return <GmDashboardView />;
  }
}
