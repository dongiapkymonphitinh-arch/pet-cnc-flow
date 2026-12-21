"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  Banknote,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Eye,
  GitBranch,
  Lock,
  Monitor,
  Sparkles,
  TrendingDown,
} from "lucide-react";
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
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { exportAiDatasetCsv, exportAiDatasetJson } from "@/lib/misaColumns";
import { calcProjectFinancials } from "@/lib/qs/calculations";
import { PIPELINE_GATES } from "@/lib/pipeline/pipelineEngine";
import {
  computeJobPnlRows,
  type SupplyLogCostLite,
} from "@/lib/ai/jobCostingEngine";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { SmartFactoryBrainPanel } from "@/components/workshop/SmartFactoryBrainPanel";
import { KpiGridSkeleton } from "@/components/ui/Skeleton";
import {
  DEFECT_GROUP_MAP,
  STATUS_LABELS,
  formatVnd,
  toVietnamDateString,
  type OrderStatus,
  type ProductionOrder,
  type ProjectPipeline,
} from "@/lib/types";

type PeriodFilter = "WEEK" | "MONTH" | "QUARTER" | "ALL";

const STATUS_COLORS: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "#7c3aed",
  PENDING_WAREHOUSE: "#d97706",
  PENDING_CNC: "#0284c7",
  COMPLETED: "#059669",
  REJECTED: "#e11d48",
};

const DEFECT_PIE_COLORS = ["#e11d48", "#f59e0b", "#0284c7", "#64748b"];

function getPeriodStart(period: PeriodFilter): Date | null {
  if (period === "ALL") return null;
  const now = new Date();
  if (period === "WEEK") {
    const day = now.getDay();
    const diffToMon = day === 0 ? 6 : day - 1;
    const start = new Date(now);
    start.setDate(now.getDate() - diffToMon);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === "MONTH") {
    return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  }
  const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
  return new Date(now.getFullYear(), quarterMonth, 1, 0, 0, 0, 0);
}

export function GmDashboardView() {
  const {
    currentProfile,
    orders,
    inventory,
    profileMap,
    qsProjects,
    qsBoqItems,
    qsPayments,
    loading,
  } = useWorkspace();
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { showToast } = useToast();
  const [period, setPeriod] = useState<PeriodFilter>("MONTH");
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [pipelines, setPipelines] = useState<ProjectPipeline[]>([]);
  const [supplyLogs, setSupplyLogs] = useState<SupplyLogCostLite[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase
        .from("project_pipelines")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(200),
      supabase
        .from("tool_supply_logs")
        .select("project_name, qty, action, item_name")
        .eq("action", "USE_CONSUMABLE")
        .limit(400),
    ]).then(([pRes, sRes]) => {
      if (!active) return;
      if (!pRes.error && pRes.data) {
        setPipelines(pRes.data as ProjectPipeline[]);
      }
      if (!sRes.error && sRes.data) {
        setSupplyLogs(sRes.data as SupplyLogCostLite[]);
      }
    });
    return () => {
      active = false;
    };
  }, [supabase]);

  const jobPnl = useMemo(
    () => computeJobPnlRows(pipelines, orders, supplyLogs),
    [pipelines, orders, supplyLogs]
  );

  const pipelineCashflow = useMemo(() => {
    let totalContract = 0;
    let totalPaid = 0;
    let acceptedUnpaid = 0;
    let awaitingDepositCount = 0;
    const byGate: Record<string, number> = {};

    for (const p of pipelines) {
      const val = Number(p.contract_value_after_vat || 0);
      const paid = Number(p.paid_amount_vnd || 0);
      const rem = Math.max(0, val - paid);
      totalContract += val;
      totalPaid += paid;
      byGate[p.current_gate] = (byGate[p.current_gate] || 0) + 1;
      if (
        (p.current_gate === "INSTALLED_ACCEPTED" ||
          p.current_gate === "AR_COLLECTION") &&
        rem > 0
      ) {
        acceptedUnpaid += rem;
      }
      if (p.current_gate === "DEPOSIT_LOCK" && !p.deposit_confirmed) {
        awaitingDepositCount += 1;
      }
    }

    const collectionPct =
      totalContract > 0
        ? Math.min(100, Math.round((totalPaid / totalContract) * 100))
        : 0;

    return {
      count: pipelines.length,
      totalContract,
      totalPaid,
      totalRemaining: Math.max(0, totalContract - totalPaid),
      acceptedUnpaid,
      awaitingDepositCount,
      collectionPct,
      byGate,
    };
  }, [pipelines]);

  const qsFinancialSummary = useMemo(() => {
    let totalContract = 0;
    let totalLaborBudget = 0;
    let totalMaterialAndCnc = 0;
    let totalRevBeforeVat = 0;
    let totalActualProfit = 0;
    let activeCount = 0;

    for (const p of qsProjects) {
      if (p.status === "CANCELLED") continue;
      activeCount += 1;
      const items = qsBoqItems.filter((i) => i.project_id === p.id);
      const linked = orders.filter((o) => o.qs_project_id === p.id);
      const pays = qsPayments.filter((x) => x.project_id === p.id);
      const fin = calcProjectFinancials(p, items, linked, pays);
      totalContract += fin.revenueAfterVat || p.total_revenue_after_vat;
      totalLaborBudget += fin.totalLaborCostEstimate;
      totalMaterialAndCnc += fin.totalMaterialAndCncCost;
      totalRevBeforeVat += fin.revenueBeforeVat;
      totalActualProfit += fin.actualProfit;
    }

    const avgMargin =
      totalRevBeforeVat > 0
        ? Number(((totalActualProfit / totalRevBeforeVat) * 100).toFixed(1))
        : 0;

    return {
      projectCount: activeCount,
      totalContract,
      totalLaborBudget,
      totalMaterialAndCnc,
      totalActualProfit,
      avgMargin,
    };
  }, [qsProjects, qsBoqItems, qsPayments, orders]);

  const filteredOrders = useMemo(() => {
    const start = getPeriodStart(period);
    if (!start) return orders;
    const startMs = start.getTime();
    return orders.filter((o) => new Date(o.created_at).getTime() >= startMs);
  }, [orders, period]);

  const kpis = useMemo(() => {
    const totalOrders = filteredOrders.length;
    const completedOrders = filteredOrders.filter(
      (o) => o.status === "COMPLETED"
    );
    const onTimeCount = completedOrders.filter((o) => {
      if (!o.cnc_completed_at) return false;
      return toVietnamDateString(o.cnc_completed_at) <= o.due_date;
    }).length;

    const otdRate =
      completedOrders.length > 0
        ? Math.round((onTimeCount / completedOrders.length) * 100)
        : 0;

    const totalActualSheets = completedOrders.reduce(
      (sum, o) => sum + (o.actual_sheets ?? o.planned_sheets),
      0
    );
    const totalDefectSheets = completedOrders.reduce(
      (sum, o) => sum + (o.defect_sheets ?? 0),
      0
    );
    const defectRate =
      totalActualSheets > 0
        ? Number(((totalDefectSheets / totalActualSheets) * 100).toFixed(1))
        : 0;

    const lowStockItems = inventory.filter(
      (i) => i.stock_sheets <= i.min_stock_sheets
    );

    return {
      totalOrders,
      completedCount: completedOrders.length,
      otdRate,
      totalActualSheets,
      totalDefectSheets,
      defectRate,
      lowStockItems,
    };
  }, [filteredOrders, inventory]);

  // BarChart: Sản lượng theo mã tấm PET
  const petProductionData = useMemo(() => {
    const map: Record<
      string,
      { pet: string; dat: number; loi: number }
    > = {};

    for (const o of filteredOrders) {
      if (o.status === "REJECTED") continue;
      const key = `${o.pet_code} (${o.thickness_mm}mm)`;
      if (!map[key]) {
        map[key] = { pet: key, dat: 0, loi: 0 };
      }
      if (o.status === "COMPLETED") {
        const actual = o.actual_sheets ?? o.planned_sheets;
        const defect = o.defect_sheets ?? 0;
        map[key].dat += Math.max(actual - defect, 0);
        map[key].loi += defect;
      } else if (o.status === "PENDING_WAREHOUSE" || o.status === "PENDING_CNC") {
        map[key].dat += o.planned_sheets;
      }
    }

    return Object.values(map).sort((a, b) => b.dat + b.loi - (a.dat + a.loi));
  }, [filteredOrders]);

  // PieChart 1: Trạng thái lệnh
  const statusChartData = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      PENDING_ACCOUNTANT: 0,
      PENDING_WAREHOUSE: 0,
      PENDING_CNC: 0,
      COMPLETED: 0,
      REJECTED: 0,
    };
    for (const o of filteredOrders) {
      counts[o.status] += 1;
    }
    return (Object.keys(counts) as OrderStatus[])
      .filter((k) => counts[k] > 0)
      .map((k) => ({
        name: STATUS_LABELS[k],
        value: counts[k],
        color: STATUS_COLORS[k],
      }));
  }, [filteredOrders]);

  // PieChart 2: Phân tích nhóm nguyên nhân lỗi (Cá nhân vs Hệ thống vs Vật tư)
  const defectGroupData = useMemo(() => {
    const groupCounts: Record<string, number> = {};
    for (const o of filteredOrders) {
      if (o.defect_sheets > 0 && o.defect_category && o.defect_category !== "NONE") {
        const label = DEFECT_GROUP_MAP[o.defect_category] || "Khác";
        groupCounts[label] = (groupCounts[label] || 0) + o.defect_sheets;
      }
    }
    return Object.entries(groupCounts).map(([name, value]) => ({
      name,
      value,
    }));
  }, [filteredOrders]);

  // Bảng hiệu suất theo nhân sự CNC (căn cứ đánh giá thưởng/lương)
  const operatorStats = useMemo(() => {
    const map: Record<
      string,
      {
        id: string;
        name: string;
        orders: number;
        totalSheets: number;
        defectSheets: number;
        totalMinutes: number;
        timedOrders: number;
      }
    > = {};

    for (const o of filteredOrders) {
      if (o.status !== "COMPLETED" || !o.cnc_operator_id) continue;
      const opId = o.cnc_operator_id;
      if (!map[opId]) {
        map[opId] = {
          id: opId,
          name: profileMap[opId]?.full_name || "Nhân sự CNC",
          orders: 0,
          totalSheets: 0,
          defectSheets: 0,
          totalMinutes: 0,
          timedOrders: 0,
        };
      }
      map[opId].orders += 1;
      map[opId].totalSheets += o.actual_sheets ?? o.planned_sheets;
      map[opId].defectSheets += o.defect_sheets ?? 0;

      if (o.cnc_received_at && o.cnc_completed_at) {
        const mins = Math.max(
          0,
          Math.round(
            (new Date(o.cnc_completed_at).getTime() -
              new Date(o.cnc_received_at).getTime()) /
              60000
          )
        );
        map[opId].totalMinutes += mins;
        map[opId].timedOrders += 1;
      }
    }

    return Object.values(map).sort((a, b) => b.totalSheets - a.totalSheets);
  }, [filteredOrders, profileMap]);

  return (
    <div className="space-y-6">
      {currentProfile.role === "GM" && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs sm:text-sm font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 text-white px-2.5 py-0.5 text-[11px] font-bold shrink-0">
            <Lock className="h-3 w-3 text-amber-400" />
            Read-only
          </span>
          <span>
            Chế độ Ban Giám Đốc (Chỉ xem): Toàn bộ số liệu được tổng hợp tự động theo thời gian thực từ xưởng và QS.
          </span>
        </div>
      )}

      {/* Live 8-Gate Pipeline Cashflow & AR Collection Radar */}
      {pipelineCashflow.count > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700">
                <Banknote className="h-3.5 w-3.5" />
                Dòng tiền & Công nợ 8 Cổng Thời gian thực ({pipelineCashflow.count} hồ sơ)
              </div>
              <h2 className="text-base font-extrabold text-slate-900 mt-1">
                Tổng quan Tiền về MB Bank & Phễu Điều phối Toàn Công Ty
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/tv"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800"
              >
                <Monitor className="h-3.5 w-3.5 text-indigo-600" />
                Màn hình TV Xưởng
              </Link>
              <Link
                href="/pipeline"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-bold text-white"
              >
                <GitBranch className="h-3.5 w-3.5 text-amber-400" />
                Mở Kanban 8 Cổng
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11px] font-bold text-slate-500">
                Tổng giá trị HĐ (gồm VAT)
              </div>
              <div className="text-lg sm:text-xl font-black text-slate-900 mt-1 tabular-nums">
                {formatVnd(pipelineCashflow.totalContract)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <div className="text-[11px] font-bold text-emerald-700">
                Đã thu về ({pipelineCashflow.collectionPct}%)
              </div>
              <div className="text-lg sm:text-xl font-black text-emerald-800 mt-1 tabular-nums">
                {formatVnd(pipelineCashflow.totalPaid)}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <div className="text-[11px] font-bold text-rose-700">
                Đã nghiệm thu — Chưa thu nợ
              </div>
              <div className="text-lg sm:text-xl font-black text-rose-800 mt-1 tabular-nums">
                {formatVnd(pipelineCashflow.acceptedUnpaid)}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <div className="text-[11px] font-bold text-amber-800">
                Đang chờ cọc mở khóa SX
              </div>
              <div className="text-lg sm:text-xl font-black text-amber-900 mt-1 tabular-nums">
                {pipelineCashflow.awaitingDepositCount} đơn
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            {PIPELINE_GATES.map((g) => (
              <span
                key={g.gate}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${g.badgeClass}`}
              >
                B{g.step} {g.shortLabel}:{" "}
                <strong className="tabular-nums">
                  {pipelineCashflow.byGate[g.gate] || 0}
                </strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Real Job Costing P&L per Project */}
      {jobPnl.rows.length > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700">
                📊 Phân tích Lãi / Lỗ Thật Từng Công Trình (Job Costing P&L)
              </div>
              <h2 className="text-base font-extrabold text-slate-900 mt-1">
                Biên lợi nhuận gộp bình quân:{" "}
                <span
                  className={
                    jobPnl.avgMarginPct >= 40
                      ? "text-emerald-700"
                      : jobPnl.avgMarginPct >= 25
                      ? "text-amber-700"
                      : "text-rose-700"
                  }
                >
                  {jobPnl.avgMarginPct}%
                </span>{" "}
                ({formatVnd(jobPnl.totalGrossProfitVnd)})
              </h2>
            </div>
            {jobPnl.atRiskCount > 0 && (
              <span className="rounded-full bg-rose-50 border border-rose-200 px-3 py-1 text-xs font-extrabold text-rose-700">
                ⚠ {jobPnl.atRiskCount} công trình biên lãi &lt;25% cần soi ngay
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] font-extrabold uppercase text-slate-500">
                  <th className="py-2 pr-3">Công trình</th>
                  <th className="py-2 px-2 text-right">Doanh thu (trước VAT)</th>
                  <th className="py-2 px-2 text-right">Tấm PET + CNC</th>
                  <th className="py-2 px-2 text-right">Hỏng/Lỗi</th>
                  <th className="py-2 px-2 text-right">VT phụ</th>
                  <th className="py-2 px-2 text-right">Lãi gộp thật</th>
                  <th className="py-2 pl-2 text-right">Biên lãi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobPnl.rows.slice(0, 10).map((r) => (
                  <tr key={r.projectId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="font-extrabold text-slate-900">
                        <span className="font-mono text-indigo-700 mr-1.5">
                          {r.projectCode}
                        </span>
                        {r.projectName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.customerName} • {r.actualSheetsUsed} tấm
                        {r.linkedOrdersCount === 0 ? " (ước tính)" : ` (${r.linkedOrdersCount} LSX)`}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold tabular-nums">
                      {formatVnd(r.revenueBeforeVat)}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-700 tabular-nums">
                      {formatVnd(r.materialAndCncCostVnd)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {r.defectSheets > 0 ? (
                        <span className="font-bold text-rose-600">
                          {r.defectSheets}t ({formatVnd(r.defectLossVnd)})
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums">
                      {r.suppliesCostVnd > 0 ? formatVnd(r.suppliesCostVnd) : "—"}
                    </td>
                    <td className="py-2.5 px-2 text-right font-black tabular-nums text-slate-900">
                      {formatVnd(r.estimatedGrossProfitVnd)}
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums ${
                          r.health === "HEALTHY"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : r.health === "WATCH"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-rose-600 text-white"
                        }`}
                      >
                        {r.grossMarginPct}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Smart Factory Brain: Material ATP + Offcut Reuse + Smart CNC Batching */}
      <SmartFactoryBrainPanel />

      {/* Header + Period Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2 tracking-tight">
            <BarChart3 className="h-6 w-6 text-slate-900" />
            Báo cáo Điều hành & Hiệu suất Xưởng PET
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Theo dõi năng suất, tỷ lệ giao đúng hạn (OTD), kiểm soát lỗi/hao hụt và cảnh báo tồn kho.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            {(
              [
                ["WEEK", "Tuần này"],
                ["MONTH", "Tháng này"],
                ["QUARTER", "Quý này"],
                ["ALL", "Tất cả"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPeriod(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  period === val
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const ok = exportAiDatasetJson(filteredOrders, profileMap);
              showToast(
                ok
                  ? {
                      type: "success",
                      title: `Đã xuất ${filteredOrders.length} lệnh dạng JSON`,
                    }
                  : {
                      type: "warning",
                      title: "Chưa có dữ liệu lệnh trong kỳ đã chọn",
                    }
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Database className="h-3.5 w-3.5 text-slate-600" />
            Xuất AI JSON
          </button>
          <button
            type="button"
            onClick={() => {
              const ok = exportAiDatasetCsv(filteredOrders, profileMap);
              showToast(
                ok
                  ? {
                      type: "success",
                      title: `Đã xuất ${filteredOrders.length} lệnh dạng CSV`,
                    }
                  : {
                      type: "warning",
                      title: "Chưa có dữ liệu lệnh trong kỳ đã chọn",
                    }
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Database className="h-3.5 w-3.5 text-emerald-600" />
            Xuất AI CSV
          </button>

          <Link
            href="/ai-assistant"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-slate-800 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Trợ lý AI & Báo cáo
          </Link>
        </div>
      </div>

      {loading && orders.length === 0 && <KpiGridSkeleton count={4} />}

      {/* QS & Tài chính Dự án Strip (Hiển thị khi có hồ sơ QS) */}
      {qsFinancialSummary.projectCount > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            href="/qs"
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 transition-colors"
          >
            <div className="text-[11px] font-semibold text-slate-500">
              Tổng HĐ & Dự toán QS ({qsFinancialSummary.projectCount})
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {formatVnd(qsFinancialSummary.totalContract)}
            </div>
          </Link>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-[11px] font-semibold text-slate-500">
              Tổng quỹ công thợ khoán
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-amber-700 mt-1.5 tabular-nums">
              {formatVnd(qsFinancialSummary.totalLaborBudget)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-[11px] font-semibold text-slate-500">
              Vật tư PET & Gia công CNC
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {formatVnd(qsFinancialSummary.totalMaterialAndCnc)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="text-[11px] font-semibold text-slate-500">
              Lợi nhuận thực tế sau CNC
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-indigo-700 mt-1.5 tabular-nums">
              {formatVnd(qsFinancialSummary.totalActualProfit)} ({qsFinancialSummary.avgMargin}%)
            </div>
          </div>
        </div>
      )}

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Tổng lệnh SX</span>
            <ClipboardCheck className="h-4 w-4 text-blue-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">
            {kpis.totalOrders}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Đã xong: <strong>{kpis.completedCount}</strong> lệnh
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Đúng hạn (OTD)</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 mt-2">
            {kpis.otdRate}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Tính trên lệnh đã hoàn thành
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Tấm PET thực cắt</span>
            <Boxes className="h-4 w-4 text-sky-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">
            {kpis.totalActualSheets}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Đạt chuẩn: <strong>{Math.max(kpis.totalActualSheets - kpis.totalDefectSheets, 0)}</strong> tấm
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Tỷ lệ lỗi / hao hụt</span>
            <TrendingDown className="h-4 w-4 text-rose-600" />
          </div>
          <div
            className={`text-2xl sm:text-3xl font-extrabold mt-2 ${
              kpis.defectRate > 3 ? "text-rose-600" : "text-slate-900"
            }`}
          >
            {kpis.defectRate}%
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Tổng lỗi: <strong>{kpis.totalDefectSheets}</strong> tấm
          </div>
        </div>

        <div
          className={`col-span-2 lg:col-span-1 rounded-2xl border p-4 shadow-sm ${
            kpis.lowStockItems.length > 0
              ? "border-rose-300 bg-rose-50"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-600 uppercase">
            <span>Cảnh báo tồn thấp</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                kpis.lowStockItems.length > 0
                  ? "text-rose-600"
                  : "text-emerald-600"
              }`}
            />
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">
            {kpis.lowStockItems.length} mã
          </div>
          <div className="text-xs text-slate-600 mt-1">
            {kpis.lowStockItems.length > 0
              ? "Cần nhập thêm vật tư PET"
              : "Tồn kho đang ở mức an toàn"}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* BarChart */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider mb-4">
            Sản lượng tấm PET theo mã màu (Tấm đạt vs Tấm lỗi)
          </h2>
          {petProductionData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400">
              Chưa có dữ liệu sản lượng trong khoảng thời gian này.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={petProductionData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="pet" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="dat"
                    name="Tấm đạt / đang SX"
                    stackId="a"
                    fill="#2563eb"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="loi"
                    name="Tấm lỗi / hao hụt"
                    stackId="a"
                    fill="#e11d48"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Status PieChart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider mb-4">
            Tỷ lệ trạng thái lệnh SX
          </h2>
          {statusChartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400">
              Chưa có lệnh sản xuất.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="45%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {statusChartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Defect Attribution + CNC Operator KPI Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider mb-4">
            Phân tích nguyên nhân lỗi (tấm)
          </h2>
          {defectGroupData.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center text-sm text-emerald-700 bg-emerald-50/50 rounded-xl">
              <CheckCircle2 className="h-8 w-8 mb-1.5" />
              Không phát sinh tấm lỗi nào trong kỳ!
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={defectGroupData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="45%"
                    outerRadius={75}
                  >
                    {defectGroupData.map((_, idx) => (
                      <Cell
                        key={idx}
                        fill={DEFECT_PIE_COLORS[idx % DEFECT_PIE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* CNC Operator Performance */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-500" />
              Bảng năng suất Vận hành CNC (Căn cứ khen thưởng / tăng lương)
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Nhân sự vận hành</th>
                  <th className="px-3 py-2.5 text-right">Số lệnh</th>
                  <th className="px-3 py-2.5 text-right">Tổng tấm cắt</th>
                  <th className="px-3 py-2.5 text-right">Tấm lỗi</th>
                  <th className="px-3 py-2.5 text-right">Tỷ lệ lỗi</th>
                  <th className="px-3 py-2.5 text-right">TG cắt TB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {operatorStats.map((op) => {
                  const errPct =
                    op.totalSheets > 0
                      ? ((op.defectSheets / op.totalSheets) * 100).toFixed(1)
                      : "0.0";
                  const avgMins =
                    op.timedOrders > 0
                      ? Math.round(op.totalMinutes / op.timedOrders)
                      : 0;
                  return (
                    <tr key={op.id}>
                      <td className="px-3 py-2.5 font-bold text-slate-900">
                        {op.name}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {op.orders}
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-blue-700">
                        {op.totalSheets}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-rose-600">
                        {op.defectSheets}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {errPct}%
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {avgMins > 0 ? `${avgMins} phút` : "—"}
                      </td>
                    </tr>
                  );
                })}
                {operatorStats.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-6 text-center text-sm text-slate-500"
                    >
                      Chưa có lệnh hoàn thành CNC trong kỳ để tổng hợp.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Low Stock Alert + Recent Completed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
            Cảnh báo tồn kho PET mức thấp
          </h2>
          {kpis.lowStockItems.length === 0 ? (
            <p className="text-sm text-emerald-700 font-medium">
              Tất cả mã tấm PET hiện đều cao hơn mức tối thiểu.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {kpis.lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between text-sm"
                >
                  <div>
                    <span className="font-bold text-slate-900">
                      {item.pet_code} ({item.thickness_mm}mm)
                    </span>
                    {item.color_name && (
                      <span className="text-slate-500 ml-1.5">
                        — {item.color_name}
                      </span>
                    )}
                  </div>
                  <span className="rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 text-xs font-extrabold">
                    Còn {item.stock_sheets} / Tối thiểu {item.min_stock_sheets}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
            Lệnh vừa hoàn thành (Xem Audit Trail)
          </h2>
          <div className="divide-y divide-slate-100">
            {filteredOrders
              .filter((o) => o.status === "COMPLETED")
              .slice(0, 5)
              .map((o) => (
                <div
                  key={o.id}
                  className="py-2.5 flex items-center justify-between gap-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {o.order_code} — {o.project_name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {o.pet_code} • Thực cắt: {o.actual_sheets} tấm • Lỗi:{" "}
                      {o.defect_sheets}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuditOrder(o)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Dấu vết
                  </button>
                </div>
              ))}
            {filteredOrders.filter((o) => o.status === "COMPLETED").length ===
              0 && (
              <p className="text-sm text-slate-500">
                Chưa có lệnh hoàn thành trong kỳ.
              </p>
            )}
          </div>
        </div>
      </div>

      <AuditTrailModal
        order={auditOrder}
        onClose={() => setAuditOrder(null)}
      />
    </div>
  );
}
