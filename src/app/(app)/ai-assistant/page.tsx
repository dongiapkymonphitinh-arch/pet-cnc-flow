"use client";

import React from "react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { AiControlCenter } from "@/components/ai/AiControlCenter";

export default function AiAssistantPage() {
  const { currentProfile } = useWorkspace();

  if (
    currentProfile.role !== "GM" &&
    currentProfile.role !== "MANAGER" &&
    currentProfile.role !== "ACCOUNTANT" &&
    currentProfile.role !== "QS"
  ) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Trung tâm Trợ lý AI chỉ dành cho Ban Giám Đốc, Quản lý, Kỹ sư QS và Kế toán.
      </div>
    );
  }

  return <AiControlCenter />;
}
