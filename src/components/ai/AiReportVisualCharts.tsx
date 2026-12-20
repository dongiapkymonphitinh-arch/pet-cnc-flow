"use client";

import React, { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock,
  Layers,
  PieChart as PieChartIcon,
} from "lucide-react";
import { computeStageBottlenecks } from "@/lib/ai/factoryAnalytics";
import {
  STATUS_LABELS,
  getTodayDateVN,
  toVietnamDateString,
  type OrderStatus,
  type ProductionOrder,
  type WarehouseInventory,
} from "@/lib/types";

export type ReportPeriod = "WEEK" | "MONTH" | "QUARTER" | "ALL";

const STATUS_COLORS: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "#7c3aed",
  PENDING_WAREHOUSE: "#d97706",
  PENDING_CNC: "#0284c7",
  COMPLETED: "#10b981",
  REJECTED: "#e11d48",
};

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  WEEK: "Tuần này",
  MONTH: "Tháng này",
  QUARTER: "Quý này",
  ALL: "Toàn bộ thời gian",
};

function getPeriodStartVN(period: ReportPeriod): Date | null {
  if (period === "ALL") return null;
  const todayVN = getTodayDateVN();
  const [y, m, d] = todayVN.split("-").map(Number);

  if (period === "WEEK") {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = dt.getUTCDay();
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    dt.setUTCDate(dt.getUTCDate() - diffToMon);
    return new Date(`${dt.toISOString().slice(0, 10)}T00:00:00+07:00`);
  }
  if (period === "MONTH") {
    return new Date(`${y}-${String(m).padStart(2, "0")}-01T00:00:00+07:00`);
  }
  const qMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return new Date(`${y}-${String(qMonth).padStart(2, "0")}-01T00:00:00+07:00`);
}

interface AiReportVisualChartsProps {
  orders: ProductionOrder[];
  inventory: WarehouseInventory[];
  period: ReportPeriod;
}

export function AiReportVisualCharts({
  orders,
  inventory,
  period,
}: AiReportVisualChartsProps) {
  const periodOrders = useMemo(() => {
    const start = getPeriodStartVN(period);
    if (!start) return orders;
    const ms = start.getTime();
    return orders.filter((o) => new Date(o.created_at).getTime() >= ms);
  }, [orders, period]);

  const metrics = useMemo(() => {
    const completed = periodOrders.filter((o) => o.status === "COMPLETED");
    const onTime = completed.filter(
      (o) =>
        o.cnc_completed_at &&
        toVietnamDateString(o.cnc_completed_at) <= o.due_date
    ).length;

    const plannedSheets = periodOrders
      .filter((o) => o.status !== "REJECTED")
      .reduce((s, o) => s + o.planned_sheets, 0);
    const actualSheets = completed.reduce(
      (s, o) => s + (o.actual_sheets ?? o.planned_sheets),
      0
    );
    const defectSheets = completed.reduce(
      (s, o) => s + (o.defect_sheets ?? 0),
      0
    );
    const defectRate =
      actualSheets > 0
        ? Number(((defectSheets / actualSheets) * 100).toFixed(1))
        : 0;
    const otdRate =
      completed.length > 0 ? Math.round((onTime / completed.length) * 100) : null;

    const bottlenecks = computeStageBottlenecks(periodOrders);

    return {
      totalOrders: periodOrders.length,
      completedCount: completed.length,
      plannedSheets,
      actualSheets,
      defectSheets,
      defectRate,
      otdRate,
      bottlenecks,
    };
  }, [periodOrders]);

  // Chart 1: Order status distribution
  const statusPieData = useMemo(() => {
    const map: Record<OrderStatus, number> = {
      PENDING_ACCOUNTANT: 0,
      PENDING_WAREHOUSE: 0,
      PENDING_CNC: 0,
      COMPLETED: 0,
      REJECTED: 0,
    };
    for (const o of periodOrders) map[o.status] += 1;
    return (Object.keys(map) as OrderStatus[])
      .filter((k) => map[k] > 0)
      .map((k) => ({
        name: STATUS_LABELS[k],
        value: map[k],
        color: STATUS_COLORS[k],
      }));
  }, [periodOrders]);

  // Chart 2: Stage Bottlenecks (Hours)
  const bottleneckChartData = useMemo(() => {
    const b = metrics.bottlenecks;
    const rows = [
      { stage: "Kế toán duyệt", hours: b.accountantAvgHours },
      { stage: "Thủ kho giao", hours: b.warehouseAvgHours },
      { stage: "Chờ CNC nhận", hours: b.cncQueueAvgHours },
      { stage: "Thời gian cắt CNC", hours: b.cncCutAvgHours },
    ];
    const maxH = Math.max(...rows.map((r) => r.hours), 0);
    return rows.map((r) => ({
      ...r,
      isSlowest: maxH > 0 && r.hours === maxH,
    }));
  }, [metrics.bottlenecks]);

  // Chart 3: Production volume & defects by PET code
  const petProductionData = useMemo(() => {
    const map: Record<string, { pet: string; dat: number; loi: number; keHoach: number }> = {};
    for (const o of periodOrders) {
      if (o.status === "REJECTED") continue;
      const key = `${o.pet_code} (${o.thickness_mm}mm)`;
      if (!map[key]) {
        map[key] = { pet: key, dat: 0, loi: 0, keHoach: 0 };
      }
      if (o.status === "COMPLETED") {
        const act = o.actual_sheets ?? o.planned_sheets;
        const def = o.defect_sheets ?? 0;
        map[key].dat += Math.max(0, act - def);
        map[key].loi += def;
      } else {
        map[key].keHoach += o.planned_sheets;
      }
    }
    return Object.values(map)
      .sort((a, b) => b.dat + b.loi + b.keHoach - (a.dat + a.loi + a.keHoach))
      .slice(0, 8);
  }, [periodOrders]);

  // Chart 4: Inventory vs Min Stock
  const stockChartData = useMemo(() => {
    return [...inventory]
      .sort((a, b) => a.stock_sheets - a.min_stock_sheets - (b.stock_sheets - b.min_stock_sheets))
      .slice(0, 8)
      .map((i) => ({
        pet: `${i.pet_code} (${i.thickness_mm}mm)`,
        tonKho: i.stock_sheets,
        toiThieu: i.min_stock_sheets,
        isLow: i.stock_sheets <= i.min_stock_sheets,
      }));
  }, [inventory]);

  return (
    <div className="space-y-4">
      {/* 4 Crisp Executive KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Lệnh SX ({PERIOD_LABELS[period]})</span>
            <Layers className="h-4 w-4 text-slate-400" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {metrics.totalOrders}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Hoàn thành: <strong className="text-emerald-700">{metrics.completedCount}</strong> • KH: {metrics.plannedSheets} tấm
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Đúng hạn (OTD)</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">
            {metrics.otdRate !== null ? `${metrics.otdRate}%` : "—"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {metrics.completedCount > 0
              ? "Tính trên các đơn đã cắt xong"
              : "Chưa có đơn hoàn thành kỳ này"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Thực cắt / Tỷ lệ lỗi</span>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {metrics.actualSheets}{" "}
            <span className="text-sm font-bold text-rose-600">
              ({metrics.defectRate}% lỗi)
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Hao hụt: {metrics.defectSheets} tấm lỗi
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Khâu chậm nhất</span>
            <Clock className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-base sm:text-lg font-extrabold text-rose-700 mt-2 truncate">
            {metrics.bottlenecks.bottleneckHours > 0
              ? metrics.bottlenecks.bottleneckStage
              : "Chưa có điểm nghẽn"}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Trung bình: {metrics.bottlenecks.bottleneckHours} giờ/đơn
          </div>
        </div>
      </div>

      {/* Charts Row 1: Order Status Donut + Stage Bottlenecks Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="print-keep-together rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-3">
            <PieChartIcon className="h-4 w-4 text-slate-500" />
            Phân bổ trạng thái Lệnh SX ({PERIOD_LABELS[period]})
          </div>
          {statusPieData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Chưa có lệnh sản xuất nào trong kỳ đã chọn.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {statusPieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: number) => [`${val} lệnh`, "Số lượng"]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="print-keep-together rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-3">
            <Clock className="h-4 w-4 text-slate-500" />
            Thời gian xử lý trung bình từng khâu (giờ)
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bottleneckChartData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 11, fill: "#475569" }}
                />
                <YAxis tick={{ fontSize: 11, fill: "#475569" }} unit="h" />
                <Tooltip formatter={(val: number) => [`${val} giờ`, "Thời gian TB"]} />
                <Bar dataKey="hours" radius={[8, 8, 0, 0]} maxBarSize={48}>
                  {bottleneckChartData.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={entry.isSlowest ? "#e11d48" : "#0f172a"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Production Volume by PET + Inventory vs Min Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="print-keep-together rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-3">
            <Layers className="h-4 w-4 text-slate-500" />
            Sản lượng & Kế hoạch theo mã tấm PET (tấm)
          </div>
          {petProductionData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Chưa có số liệu tấm PET trong kỳ đã chọn.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={petProductionData}
                  margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="pet"
                    tick={{ fontSize: 10, fill: "#475569" }}
                  />
                  <YAxis tick={{ fontSize: 11, fill: "#475569" }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="dat"
                    name="Đã cắt đạt"
                    stackId="a"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={42}
                  />
                  <Bar
                    dataKey="loi"
                    name="Tấm lỗi"
                    stackId="a"
                    fill="#e11d48"
                    maxBarSize={42}
                  />
                  <Bar
                    dataKey="keHoach"
                    name="Đang SX / Chờ duyệt"
                    stackId="a"
                    fill="#3b82f6"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="print-keep-together rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-3">
            <Boxes className="h-4 w-4 text-slate-500" />
            Tồn kho PET hiện tại vs Ngưỡng tối thiểu (tấm)
          </div>
          {stockChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Kho PET hiện chưa có mã vật tư nào.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stockChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis
                    type="category"
                    dataKey="pet"
                    width={95}
                    tick={{ fontSize: 10, fill: "#334155" }}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="tonKho"
                    name="Tồn thực tế"
                    radius={[0, 6, 6, 0]}
                    barSize={14}
                  >
                    {stockChartData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={entry.isLow ? "#e11d48" : "#0f172a"}
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="toiThieu"
                    name="Mức tối thiểu"
                    fill="#f59e0b"
                    radius={[0, 6, 6, 0]}
                    barSize={14}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
