"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Cpu,
  MapPin,
  Maximize2,
  Minimize2,
  Package,
  RefreshCw,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { formatDateVN, getTodayDateVN } from "@/lib/types";

export default function WorkshopTvWallboardPage() {
  const { orders, inventory, profileMap, refreshAll, loading } = useWorkspace();
  const [clock, setClock] = useState<string>("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "Asia/Ho_Chi_Minh",
        })
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if browser blocks fullscreen
    }
  };

  const todayVN = getTodayDateVN();

  const pendingAccountant = useMemo(
    () => orders.filter((o) => o.status === "PENDING_ACCOUNTANT"),
    [orders]
  );

  const pendingWarehouse = useMemo(
    () => orders.filter((o) => o.status === "PENDING_WAREHOUSE"),
    [orders]
  );

  const pendingCnc = useMemo(
    () => orders.filter((o) => o.status === "PENDING_CNC"),
    [orders]
  );

  const completedToday = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === "COMPLETED" &&
          o.cnc_completed_at &&
          o.cnc_completed_at.slice(0, 10) === todayVN
      ),
    [orders, todayVN]
  );

  const urgentOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            o.status !== "COMPLETED" &&
            o.status !== "REJECTED" &&
            o.due_date &&
            o.due_date <= todayVN
        )
        .sort((a, b) => (a.due_date || "").localeCompare(b.due_date || "")),
    [orders, todayVN]
  );

  const lowStockItems = useMemo(
    () =>
      inventory
        .filter((i) => i.stock_sheets <= i.min_stock_sheets)
        .sort((a, b) => a.stock_sheets - b.stock_sheets),
    [inventory]
  );

  const getRackInfo = (petCode: string, thickness: number) => {
    const item = inventory.find(
      (i) => i.pet_code === petCode && i.thickness_mm === thickness
    );
    return {
      rack: item?.rack_location || "",
      lot: item?.batch_lot || "",
      color: item?.color_name || "",
    };
  };

  return (
    <div className="rounded-3xl bg-slate-950 text-white p-4 sm:p-6 space-y-5 shadow-2xl border border-slate-800 min-h-[82vh]">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-amber-400 text-slate-950 font-black text-base flex items-center justify-center">
            CVN
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                LIVE REALTIME
              </span>
              <span className="text-xs font-bold text-slate-400">
                XƯỞNG PET-CNC 251 HOÀNG HỮU NAM
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-0.5">
              BẢNG ĐIỀU ĐỘ SẢN XUẤT TRỰC TIẾP (TV WALLBOARD)
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-2xl sm:text-3xl font-black font-mono text-amber-400 tabular-nums leading-none">
              {clock || "--:--:--"}
            </div>
            <div className="text-[11px] font-bold text-slate-400 mt-0.5">
              {formatDateVN(todayVN)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 p-2.5 text-slate-300"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`h-5 w-5 ${loading ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2.5 text-xs font-black"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-4 w-4" /> Thoát toàn màn hình
              </>
            ) : (
              <>
                <Maximize2 className="h-4 w-4" /> Toàn màn hình TV
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5">
          <div className="text-xs font-bold text-violet-300">Chờ Kế toán duyệt</div>
          <div className="text-3xl font-black text-white mt-1 tabular-nums">
            {pendingAccountant.length}
          </div>
        </div>
        <div className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-3.5">
          <div className="text-xs font-bold text-amber-300">Chờ Kho xuất tấm</div>
          <div className="text-3xl font-black text-amber-400 mt-1 tabular-nums">
            {pendingWarehouse.length}
          </div>
        </div>
        <div className="rounded-2xl bg-sky-500/15 border border-sky-500/40 p-3.5">
          <div className="text-xs font-bold text-sky-300">Đang gia công CNC</div>
          <div className="text-3xl font-black text-sky-400 mt-1 tabular-nums">
            {pendingCnc.length}
          </div>
        </div>
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/40 p-3.5">
          <div className="text-xs font-bold text-emerald-300">Xong hôm nay</div>
          <div className="text-3xl font-black text-emerald-400 mt-1 tabular-nums">
            {completedToday.length}
          </div>
        </div>
        <div className="rounded-2xl bg-rose-500/15 border border-rose-500/40 p-3.5 col-span-2 md:col-span-1">
          <div className="text-xs font-bold text-rose-300">PET tồn thấp</div>
          <div className="text-3xl font-black text-rose-400 mt-1 tabular-nums">
            {lowStockItems.length}
          </div>
        </div>
      </div>

      {/* 3-Column Live Board */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Column 1: Pending Warehouse */}
        <section className="rounded-2xl bg-slate-900/90 border border-amber-500/30 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h2 className="text-sm font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
              <Package className="h-4 w-4" />
              1. Chờ Kho xuất tấm ({pendingWarehouse.length})
            </h2>
          </div>
          {pendingWarehouse.length === 0 ? (
            <div className="py-10 text-center text-sm font-bold text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              Kho đã xuất hết đơn!
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[54vh] overflow-y-auto pr-1">
              {pendingWarehouse.map((o) => {
                const { rack, lot } = getRackInfo(o.pet_code, o.thickness_mm);
                return (
                  <div
                    key={o.id}
                    className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black font-mono text-amber-400">
                          {o.order_code}
                        </span>
                        <span className="text-xs font-bold text-slate-400">
                          Hạn: {formatDateVN(o.due_date)}
                        </span>
                      </div>
                      <div className="text-sm font-extrabold text-white truncate">
                        {o.project_name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded bg-white/10 px-2 py-0.5 font-extrabold text-white">
                          {o.pet_code} • {o.thickness_mm}mm
                        </span>
                        {rack && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 font-extrabold text-amber-300">
                            <MapPin className="h-3 w-3" />
                            {rack}
                          </span>
                        )}
                        {lot && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                            Lô {lot}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 border-l border-slate-800 pl-3">
                      <div className="text-3xl font-black text-amber-400 tabular-nums leading-none">
                        {o.planned_sheets}
                      </div>
                      <div className="text-[11px] font-bold text-slate-400">
                        tấm
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 2: Pending / Running CNC */}
        <section className="rounded-2xl bg-slate-900/90 border border-sky-500/30 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h2 className="text-sm font-black uppercase tracking-wider text-sky-400 flex items-center gap-2">
              <Cpu className="h-4 w-4" />
              2. Bàn máy CNC ({pendingCnc.length})
            </h2>
          </div>
          {pendingCnc.length === 0 ? (
            <div className="py-10 text-center text-sm font-bold text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              Bàn máy CNC đang rảnh!
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[54vh] overflow-y-auto pr-1">
              {pendingCnc.map((o) => {
                const isRunning = Boolean(o.cnc_received_at);
                const op = o.cnc_operator_id
                  ? profileMap[o.cnc_operator_id]?.full_name
                  : null;
                return (
                  <div
                    key={o.id}
                    className={`rounded-xl p-3.5 flex items-center justify-between gap-3 border ${
                      isRunning
                        ? "bg-sky-950/50 border-sky-500/50"
                        : "bg-slate-950 border-slate-800"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black font-mono text-sky-300">
                          {o.order_code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            isRunning
                              ? "bg-sky-500 text-slate-950"
                              : "bg-slate-800 text-slate-300"
                          }`}
                        >
                          {isRunning ? "ĐANG CẮT" : "CHỜ NHẬN PHÔI"}
                        </span>
                      </div>
                      <div className="text-sm font-extrabold text-white truncate">
                        {o.project_name}
                      </div>
                      <div className="text-xs text-slate-300 font-semibold">
                        {o.pet_code} ({o.thickness_mm}mm)
                        {op ? ` • Thợ: ${op}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0 border-l border-slate-800 pl-3">
                      <div className="text-3xl font-black text-sky-400 tabular-nums leading-none">
                        {o.planned_sheets}
                      </div>
                      <div className="text-[11px] font-bold text-slate-400">
                        tấm
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 3: Urgent Due & Critical Low Stock */}
        <section className="rounded-2xl bg-slate-900/90 border border-rose-500/30 p-4 space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h2 className="text-sm font-black uppercase tracking-wider text-rose-400 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                3. Đơn Gấp / Quá hạn ({urgentOrders.length})
              </h2>
            </div>
            {urgentOrders.length === 0 ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-3 text-xs font-bold text-emerald-300">
                ✓ Không có lệnh nào quá hạn giao!
              </div>
            ) : (
              <div className="space-y-2 max-h-[24vh] overflow-y-auto pr-1">
                {urgentOrders.slice(0, 6).map((o) => (
                  <div
                    key={o.id}
                    className="rounded-xl bg-rose-950/40 border border-rose-500/40 px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-rose-300">
                        {o.order_code} • Hạn {formatDateVN(o.due_date)}
                      </div>
                      <div className="text-xs font-bold text-white truncate">
                        {o.project_name}
                      </div>
                    </div>
                    <span className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-black text-white shrink-0">
                      {o.planned_sheets}t
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-300 flex items-center gap-2">
                <Boxes className="h-4 w-4" />
                Tồn kho PET cảnh báo ({lowStockItems.length})
              </h2>
            </div>
            {lowStockItems.length === 0 ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-3 text-xs font-bold text-emerald-300">
                ✓ Tất cả mã PET đều trên mức tồn an toàn.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[24vh] overflow-y-auto pr-1">
                {lowStockItems.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-black text-white">
                        {item.pet_code} ({item.thickness_mm}mm)
                      </span>
                      {item.rack_location && (
                        <span className="ml-2 text-amber-300 font-bold">
                          [{item.rack_location}]
                        </span>
                      )}
                    </div>
                    <span className="font-black text-rose-400 tabular-nums shrink-0">
                      Còn {item.stock_sheets}t
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
