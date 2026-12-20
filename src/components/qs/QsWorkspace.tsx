"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Calculator,
  FilePlus2,
  FolderKanban,
  HardHat,
  Search,
  TrendingUp,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { calcProjectFinancials } from "@/lib/qs/calculations";
import { QsProjectDetailModal } from "./QsProjectDetailModal";
import { OrderCardSkeleton } from "@/components/ui/Skeleton";
import {
  QS_STATUS_BADGE_CLASSES,
  QS_STATUS_LABELS,
  formatDateVN,
  formatVnd,
  type QsProject,
  type QsProjectStatus,
} from "@/lib/types";

export function QsWorkspace() {
  const {
    currentProfile,
    qsProjects,
    qsBoqItems,
    qsPayments,
    qsReady,
    orders,
    loading,
  } = useWorkspace();

  const canCreate =
    currentProfile.role === "QS" || currentProfile.role === "MANAGER";

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<QsProjectStatus | "ALL">("ALL");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const selectedProject = useMemo(
    () => qsProjects.find((p) => p.id === selectedProjectId) ?? null,
    [qsProjects, selectedProjectId]
  );

  const enrichedProjects = useMemo(() => {
    return qsProjects.map((project) => {
      const items = qsBoqItems.filter((i) => i.project_id === project.id);
      const linked = orders.filter((o) => o.qs_project_id === project.id);
      const pays = qsPayments.filter((p) => p.project_id === project.id);
      const fin = calcProjectFinancials(project, items, linked, pays);
      return { project, items, linked, pays, fin };
    });
  }, [qsProjects, qsBoqItems, qsPayments, orders]);

  const portfolioKpis = useMemo(() => {
    let totalContract = 0;
    let totalLaborBudget = 0;
    let totalMaterialAndCnc = 0;
    let totalEstimatedSheets = 0;
    let totalRevBeforeVat = 0;
    let totalActualProfit = 0;

    let activeProjectCount = 0;

    for (const row of enrichedProjects) {
      if (row.project.status === "CANCELLED") continue;
      activeProjectCount += 1;
      totalContract += row.fin.revenueAfterVat || row.project.total_revenue_after_vat;
      totalLaborBudget += row.fin.totalLaborCostEstimate;
      totalMaterialAndCnc += row.fin.totalMaterialAndCncCost;
      totalEstimatedSheets += row.fin.estimatedTotalSheets;
      totalRevBeforeVat += row.fin.revenueBeforeVat;
      totalActualProfit += row.fin.actualProfit;
    }

    const avgActualMargin =
      totalRevBeforeVat > 0
        ? Number(((totalActualProfit / totalRevBeforeVat) * 100).toFixed(1))
        : 0;

    return {
      activeProjectCount,
      totalContract,
      totalLaborBudget,
      totalMaterialAndCnc,
      totalEstimatedSheets,
      avgActualMargin,
    };
  }, [enrichedProjects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedProjects.filter(({ project }) => {
      if (statusFilter !== "ALL" && project.status !== statusFilter) return false;
      if (!q) return true;
      return (
        project.quote_code.toLowerCase().includes(q) ||
        project.project_name.toLowerCase().includes(q) ||
        project.customer_name.toLowerCase().includes(q) ||
        (project.contract_code || "").toLowerCase().includes(q)
      );
    });
  }, [enrichedProjects, search, statusFilter]);

  if (!qsReady && !loading) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 space-y-3">
        <div className="flex items-center gap-2 text-base font-extrabold text-amber-900">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          Chưa kích hoạt bảng dữ liệu QS trên Supabase
        </div>
        <p className="text-sm text-amber-900/90 leading-relaxed">
          Để sử dụng mô-đun <strong>QS (Bóc tách BOQ, Báo giá, Phát Lệnh SX 1 chạm, Đối chiếu Lãi/Lỗ & Công nợ)</strong>, hãy mở{" "}
          <strong>Supabase → SQL Editor</strong> và chạy 1 lần file{" "}
          <code className="bg-amber-100 px-1.5 py-0.5 rounded font-bold">
            supabase/qs_migration.sql
          </code>{" "}
          rồi tải lại trang (F5).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Minimalist Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            QS • Dự toán BOQ, Công thợ khoán & Sản xuất
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Quy đổi diện tích m² → tấm PET 1200×2400mm, tính giá công thợ khoán (K × H), xuất Báo giá PDF và phát Lệnh SX 1 chạm.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedProjectId(null);
              setModalOpen(true);
            }}
            className="touch-btn inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-colors"
          >
            <FilePlus2 className="h-4 w-4" />
            Tạo Báo giá / Dự án QS
          </button>
        )}
      </div>

      {/* 4 Minimalist Financial KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Tổng giá trị dự án / HĐ</span>
            <span className="h-7 w-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              <Calculator className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-2 tabular-nums">
            {formatVnd(portfolioKpis.totalContract)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {portfolioKpis.activeProjectCount} hồ sơ đang hoạt động
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Tổng quỹ công thợ khoán</span>
            <span className="h-7 w-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <HardHat className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-amber-700 mt-2 tabular-nums">
            {formatVnd(portfolioKpis.totalLaborBudget)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Theo hệ số độ khó K × chiều cao H
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Vật tư PET & Gia công CNC</span>
            <span className="h-7 w-7 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
              <Boxes className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-slate-900 mt-2 tabular-nums">
            {formatVnd(portfolioKpis.totalMaterialAndCnc)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Dự toán {portfolioKpis.totalEstimatedSheets} tấm PET chuẩn
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Biên lợi nhuận thực tế</span>
            <span className="h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="text-lg sm:text-xl font-extrabold text-indigo-700 mt-2 tabular-nums">
            {portfolioKpis.avgActualMargin}%
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Đã trừ hao hụt thực tế xưởng CNC
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              "ALL",
              "DRAFT",
              "QUOTED",
              "APPROVED",
              "IN_PRODUCTION",
              "SETTLED",
              "CANCELLED",
            ] as const
          ).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                  statusFilter === st
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {st === "ALL" ? `Tất cả (${qsProjects.length})` : QS_STATUS_LABELS[st]}
              </button>
            )
          )}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã báo giá, khách hàng, HĐ..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Projects List */}
      {loading && qsProjects.length === 0 ? (
        <OrderCardSkeleton count={3} />
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
          <FolderKanban className="h-10 w-10 text-slate-300 mx-auto" />
          <div className="text-base font-bold text-slate-800">
            Chưa có hồ sơ dự án QS nào
          </div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Tạo báo giá đầu tiên để bóc tách m² sang số tấm PET chuẩn 1200×2400mm, in PDF gửi khách và phát thẳng lệnh sang xưởng CNC.
          </p>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setSelectedProjectId(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <FilePlus2 className="h-4 w-4" />
              Tạo Báo giá QS đầu tiên
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map(({ project, linked, fin }) => (
            <div
              key={project.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                setSelectedProjectId(project.id);
                setModalOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedProjectId(project.id);
                  setModalOpen(true);
                }
              }}
              className="group cursor-pointer rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-400 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-slate-900/20 transition-all"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900">
                      {project.quote_code}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${QS_STATUS_BADGE_CLASSES[project.status]}`}
                    >
                      {QS_STATUS_LABELS[project.status]}
                    </span>
                    {project.contract_code && (
                      <span className="text-xs font-semibold text-slate-500">
                        HĐ: {project.contract_code}
                      </span>
                    )}
                  </div>

                  <div className="text-base font-bold text-slate-900 truncate">
                    {project.project_name}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>
                      Khách hàng:{" "}
                      <strong className="text-slate-800">
                        {project.customer_name}
                      </strong>
                    </span>
                    <span>
                      Dự toán:{" "}
                      <strong className="text-indigo-700">
                        {fin.estimatedTotalSheets} tấm
                      </strong>
                    </span>
                    <span>
                      Xưởng CNC:{" "}
                      <strong className="text-slate-900">
                        {linked.length} lệnh ({fin.workshopTotalSheets} tấm)
                      </strong>
                    </span>
                    {project.expected_delivery_date && (
                      <span>
                        Giao dự kiến: {formatDateVN(project.expected_delivery_date)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 shrink-0">
                  <div className="text-left lg:text-right">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">
                      Giá trị HĐ / Công thợ khoán
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatVnd(fin.revenueAfterVat || project.total_revenue_after_vat)}
                    </div>
                    <div className="text-xs text-amber-700 font-semibold tabular-nums">
                      Công thợ: {formatVnd(fin.totalLaborCostEstimate)}
                    </div>
                  </div>

                  <div className="text-left lg:text-right">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">
                      Biên LN thực tế
                    </div>
                    <div
                      className={`text-sm font-extrabold tabular-nums ${
                        fin.actualMarginPct >= 20
                          ? "text-emerald-700"
                          : fin.actualMarginPct > 0
                          ? "text-amber-700"
                          : "text-rose-600"
                      }`}
                    >
                      {fin.actualMarginPct}%
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {formatVnd(fin.actualProfit)}
                    </div>
                  </div>

                  <div className="h-9 w-9 rounded-xl bg-slate-100 group-hover:bg-slate-900 group-hover:text-white text-slate-600 flex items-center justify-center transition-colors">
                    <ArrowUpRight className="h-4 w-4" />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <QsProjectDetailModal
          project={selectedProject}
          onClose={() => {
            setModalOpen(false);
            setSelectedProjectId(null);
          }}
        />
      )}
    </div>
  );
}
