"use client";

import React from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { QsWorkspace } from "@/components/qs/QsWorkspace";

export default function QsPage() {
  const { currentProfile } = useWorkspace();

  if (
    !["QS", "MANAGER", "ACCOUNTANT", "GM"].includes(currentProfile.role)
  ) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Phân hệ QS & Báo giá chỉ dành cho Kỹ sư QS, Quản lý, Kế toán và Ban Giám Đốc.
      </div>
    );
  }

  return <QsWorkspace />;
}
