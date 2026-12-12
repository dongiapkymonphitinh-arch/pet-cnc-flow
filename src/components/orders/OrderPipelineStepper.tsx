"use client";

import React from "react";
import { Check, X } from "lucide-react";
import type { ProductionOrder } from "@/lib/types";

interface StageDef {
  label: string;
  done: boolean;
  active: boolean;
}

export function OrderPipelineStepper({
  order,
}: {
  order: Pick<
    ProductionOrder,
    | "status"
    | "accountant_approved_at"
    | "warehouse_confirmed_at"
    | "cnc_received_at"
    | "cnc_completed_at"
  >;
}) {
  if (order.status === "REJECTED") {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700">
        <X className="h-3.5 w-3.5" />
        Lệnh bị Kế toán từ chối — Cần Quản lý chỉnh sửa & gửi lại
      </div>
    );
  }

  const stages: StageDef[] = [
    {
      label: "1. Lập lệnh",
      done: true,
      active: false,
    },
    {
      label: "2. Kế toán",
      done: order.status !== "PENDING_ACCOUNTANT",
      active: order.status === "PENDING_ACCOUNTANT",
    },
    {
      label: "3. Thủ kho",
      done: order.status === "PENDING_CNC" || order.status === "COMPLETED",
      active: order.status === "PENDING_WAREHOUSE",
    },
    {
      label: "4. Cắt CNC",
      done: order.status === "COMPLETED",
      active: order.status === "PENDING_CNC",
    },
  ];

  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2 pt-1">
      {stages.map((st, idx) => (
        <div key={idx} className="space-y-1">
          <div
            className={`h-1.5 rounded-full transition-colors ${
              st.done
                ? "bg-emerald-500"
                : st.active
                ? "bg-blue-600 animate-pulse"
                : "bg-slate-200"
            }`}
          />
          <div
            className={`flex items-center gap-1 text-[10px] sm:text-[11px] font-bold truncate ${
              st.done
                ? "text-emerald-700"
                : st.active
                ? "text-blue-700"
                : "text-slate-400"
            }`}
          >
            {st.done && <Check className="h-3 w-3 shrink-0" />}
            <span className="truncate">{st.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
