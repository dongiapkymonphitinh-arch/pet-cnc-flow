"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Clock,
  Cpu,
  Layers,
  MapPin,
  Recycle,
  Sparkles,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import {
  computeMaterialAtp,
  computeSmartCncBatches,
  type OffcutLite,
} from "@/lib/ai/smartFactoryBrain";
import { formatDateVN } from "@/lib/types";

export function SmartFactoryBrainPanel() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { orders, inventory } = useWorkspace();
  const [offcuts, setOffcuts] = useState<OffcutLite[]>([]);
  const [tab, setTab] = useState<"ATP" | "CNC_BATCH">("ATP");

  useEffect(() => {
    let active = true;
    supabase
      .from("warehouse_offcuts")
      .select("id, pet_code, thickness_mm, width_mm, height_mm, quantity, location_note, status")
      .eq("status", "AVAILABLE")
      .limit(200)
      .then(({ data, error }) => {
        if (active && !error && data) {
          setOffcuts(data as OffcutLite[]);
        }
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  const atpRows = useMemo(
    () => computeMaterialAtp(orders, inventory, offcuts),
    [orders, inventory, offcuts]
  );

  const cncPlan = useMemo(
    () => computeSmartCncBatches(orders, inventory),
    [orders, inventory]
  );

  const shortageCount = atpRows.filter((r) => r.severity === "SHORTAGE").length;
  const reusableOffcutHits = atpRows.filter(
    (r) => r.matchingOffcutsCount > 0
  ).length;

  if (atpRows.length === 0 && cncPlan.batches.length === 0) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-indigo-200/90 bg-gradient-to-br from-white via-indigo-50/30 to-slate-50 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 text-amber-400 px-2.5 py-0.5 text-[11px] font-extrabold">
            <Sparkles className="h-3.5 w-3.5" />
            Bộ Não Điều Độ Thông Minh CVN (ATP & Gom Ca CNC)
          </div>
          <h2 className="text-base font-extrabold text-slate-900 mt-1">
            Cảnh báo thiếu tấm TRƯỚC KHI CẮT • Tận dụng Phôi dư • Lịch gom ca máy Amor CNC
          </h2>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 self-start">
          <button
            type="button"
            onClick={() => setTab("ATP")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
              tab === "ATP"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Vật tư & Phôi dư
            {shortageCount > 0 && (
              <span className="rounded-full bg-rose-500 text-white px-1.5 py-0.2 text-[10px]">
                {shortageCount} thiếu
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("CNC_BATCH")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
              tab === "CNC_BATCH"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Lịch gom ca CNC ({cncPlan.batches.length} ca • ~
            {(cncPlan.totalMinutes / 60).toFixed(1)}h)
          </button>
        </div>
      </div>

      {/* TAB 1: MATERIAL ATP + ANTI-WASTE OFFCUT MATCHER */}
      {tab === "ATP" && (
        <div className="space-y-2.5">
          {reusableOffcutHits > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs font-bold text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Recycle className="h-4 w-4 text-emerald-600 shrink-0" />
                Phát hiện {reusableOffcutHits} mã PET đang có <strong>Phôi dư sẵn trong kho</strong> trùng đúng mã & độ dày — ưu tiên tận dụng để giữ hao hụt &lt;3%!
              </span>
              <Link
                href="/inventory"
                className="text-emerald-800 underline font-extrabold"
              >
                Mở kho Phôi dư →
              </Link>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {atpRows.slice(0, 6).map((row) => (
              <div
                key={row.key}
                className={`rounded-xl border p-3 bg-white space-y-2 ${
                  row.severity === "SHORTAGE"
                    ? "border-rose-300 ring-1 ring-rose-200"
                    : row.severity === "TIGHT"
                    ? "border-amber-300"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-slate-900">
                        {row.petCode}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {row.thicknessMm}mm
                      </span>
                    </div>
                    {row.rackLocation && (
                      <div className="text-[11px] font-semibold text-indigo-700 flex items-center gap-1 mt-0.5">
                        <MapPin className="h-3 w-3" />
                        {row.rackLocation}
                        {row.batchLot ? ` • Lô ${row.batchLot}` : ""}
                      </div>
                    )}
                  </div>
                  {row.severity === "SHORTAGE" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 text-white px-2 py-0.5 text-[10px] font-black">
                      <AlertTriangle className="h-3 w-3" />
                      THIẾU {row.shortageSheets} TẤM
                    </span>
                  ) : row.severity === "TIGHT" ? (
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[10px] font-extrabold">
                      Sát đáy ({row.projectedStockAfterQueue}t)
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold">
                      Đủ (còn {row.projectedStockAfterQueue}t)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] rounded-lg bg-slate-50 p-2">
                  <div>
                    <div className="text-slate-500">Tồn kho</div>
                    <div className="font-black text-slate-900 tabular-nums">
                      {row.currentStockSheets}t
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Chờ duyệt</div>
                    <div className="font-black text-violet-700 tabular-nums">
                      {row.pendingDeductionSheets}t
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Đang xưởng</div>
                    <div className="font-black text-sky-700 tabular-nums">
                      {row.inWorkshopSheets}t
                    </div>
                  </div>
                </div>

                {row.matchingOffcutsCount > 0 && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 flex items-center gap-1.5">
                    <Recycle className="h-3.5 w-3.5 shrink-0" />
                    Có {row.matchingOffcutsCount} mảnh phôi dư ({row.matchingOffcutsAreaM2}m²)
                    {row.offcutLocations[0] ? ` tại ${row.offcutLocations[0]}` : ""}
                  </div>
                )}

                <div className="text-[10px] text-slate-500 truncate">
                  Đơn: {row.orderCodes.join(", ")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: SMART CNC BATCHING SCHEDULE */}
      {tab === "CNC_BATCH" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-bold">
              <Clock className="h-4 w-4 text-amber-400" />
              Tổng tải máy Amor CNC hiện tại:{" "}
              <strong className="text-amber-400">
                {cncPlan.totalSheets} tấm ≈ {(cncPlan.totalMinutes / 60).toFixed(1)} giờ
              </strong>{" "}
              ({cncPlan.estimatedShiftDays} ngày công 8h)
            </div>
            {cncPlan.estimatedShiftDays > 1.2 && (
              <span className="rounded-full bg-rose-500/20 border border-rose-400/50 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-300">
                ⚠ Bàn máy đang vượt 1 ca/ngày — cân nhắc tăng ca hoặc gom cắt liên tục
              </span>
            )}
          </div>

          {cncPlan.batches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs font-bold text-slate-500">
              Không có lệnh nào đang chờ cắt trên bàn máy CNC.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {cncPlan.batches.map((b, idx) => (
                <div
                  key={b.batchKey}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-slate-900 text-amber-400 px-1.5 py-0.5 text-[10px] font-black">
                          CA #{idx + 1}
                        </span>
                        <span className="text-sm font-black text-slate-900">
                          {b.petCode} • {b.thicknessMm}mm
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Hạn sớm nhất:{" "}
                        <strong className="text-slate-800">
                          {formatDateVN(b.earliestDueDate)}
                        </strong>
                        {b.rackLocation ? ` • ${b.rackLocation}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-black text-indigo-700 tabular-nums">
                        {b.totalSheets} tấm
                      </div>
                      <div className="text-[10px] font-bold text-slate-500">
                        ~{b.estimatedMinutes} phút
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1 pt-1.5 border-t border-slate-100">
                    {b.orders.map((o) => (
                      <span
                        key={o.id}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          o.status === "PENDING_CNC"
                            ? "bg-sky-50 text-sky-800 border border-sky-200"
                            : "bg-amber-50 text-amber-900 border border-amber-200"
                        }`}
                      >
                        <Layers className="h-2.5 w-2.5" />
                        {o.order_code} ({o.planned_sheets}t)
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
