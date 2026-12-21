"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  Copy,
  GitBranch,
  Link2,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  buildZaloPaymentMessage,
  getGateMeta,
} from "@/lib/pipeline/pipelineEngine";
import { PipelineDetailModal } from "@/components/pipeline/PipelineDetailModal";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import {
  formatDateVN,
  formatVnd,
  type ProjectPipeline,
} from "@/lib/types";

export function SaleMobileView() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory } = useWorkspace();
  const { showToast } = useToast();

  const [tab, setTab] = useState<"DEALS" | "STOCK_CHECK">("DEALS");
  const [projects, setProjects] = useState<ProjectPipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [stockSearch, setStockSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState<ProjectPipeline | null>(
    null
  );

  const loadPipelines = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("project_pipelines")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(120);
      if (!error && data) {
        setProjects(data as ProjectPipeline[]);
      }
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadPipelines();
  }, [loadPipelines]);

  useEffect(() => {
    const ch = supabase
      .channel("sale-mobile-pipelines")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_pipelines" },
        () => {
          void loadPipelines();
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, loadPipelines]);

  const waitingDepositCount = projects.filter(
    (p) => p.current_gate === "DEPOSIT_LOCK" && !p.deposit_confirmed
  ).length;

  const waitingArCount = projects.filter(
    (p) =>
      (p.current_gate === "INSTALLED_ACCEPTED" ||
        p.current_gate === "AR_COLLECTION") &&
      Number(p.contract_value_after_vat || 0) > Number(p.paid_amount_vnd || 0)
  ).length;

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (!q) return true;
      return (
        p.project_code.toLowerCase().includes(q) ||
        p.project_name.toLowerCase().includes(q) ||
        p.customer_name.toLowerCase().includes(q) ||
        p.customer_phone.toLowerCase().includes(q)
      );
    });
  }, [projects, search]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return inventory.filter((i) => {
      if (!q) return true;
      return (
        i.pet_code.toLowerCase().includes(q) ||
        i.color_name.toLowerCase().includes(q) ||
        String(i.thickness_mm).includes(q)
      );
    });
  }, [inventory, stockSearch]);

  const copyZaloMsg = async (p: ProjectPipeline, phase: "DEPOSIT" | "FINAL") => {
    try {
      await navigator.clipboard.writeText(buildZaloPaymentMessage(p, phase));
      showToast({
        type: "success",
        title:
          phase === "DEPOSIT"
            ? `Đã copy tin mời cọc + STK MB Bank (${p.project_code})`
            : `Đã copy tin ĐNTT quyết toán (${p.project_code})`,
      });
    } catch {
      showToast({ type: "warning", title: "Trình duyệt chặn copy tự động" });
    }
  };

  const copyTrackLink = async (p: ProjectPipeline) => {
    const url = `${window.location.origin}/track/${encodeURIComponent(
      p.project_code
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast({
        type: "success",
        title: "Đã copy Link Khách theo dõi tiến độ & VietQR!",
        description: url,
      });
    } catch {
      showToast({ type: "info", title: "Link Khách", description: url });
    }
  };

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Header */}
      <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 border border-rose-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-200">
              <Sparkles className="h-3.5 w-3.5" />
              App Mobile Kinh Doanh (Sale)
            </div>
            <h1 className="text-lg sm:text-xl font-black mt-1">
              Xin chào, {currentProfile.full_name}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => void loadPipelines()}
            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white/10 p-2.5">
            <div className="text-xl font-black text-white tabular-nums">
              {projects.filter((p) => p.current_gate !== "CLOSED_PAID").length}
            </div>
            <div className="text-[10px] font-bold text-slate-300">
              Đơn đang chạy
            </div>
          </div>
          <div className="rounded-xl bg-amber-500/20 border border-amber-400/30 p-2.5">
            <div className="text-xl font-black text-amber-300 tabular-nums">
              {waitingDepositCount}
            </div>
            <div className="text-[10px] font-bold text-amber-200">
              Chờ khách cọc
            </div>
          </div>
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/30 p-2.5">
            <div className="text-xl font-black text-rose-300 tabular-nums">
              {waitingArCount}
            </div>
            <div className="text-[10px] font-bold text-rose-200">
              Cần thu nợ
            </div>
          </div>
        </div>

        <Link
          href="/pipeline"
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow-sm transition-colors"
        >
          <Plus className="h-5 w-5" />
          Tiếp nhận Đơn mới (Dán tin Zalo AI điền)
        </Link>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* Mobile Tabs */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab("DEALS")}
          className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
            tab === "DEALS"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          <GitBranch className="h-4 w-4" />
          Đơn hàng ({projects.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("STOCK_CHECK")}
          className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
            tab === "STOCK_CHECK"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          <Boxes className="h-4 w-4" />
          Tra nhanh tồn PET ({inventory.length})
        </button>
      </div>

      {/* TAB 1: DEALS LIST */}
      {tab === "DEALS" && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, SĐT..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 py-3 text-sm font-semibold focus:border-slate-900 focus:outline-none"
            />
          </div>

          {filteredDeals.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Chưa có đơn hàng nào. Bấm nút vàng ở trên để tạo đơn đầu tiên!
            </div>
          ) : (
            filteredDeals.map((p) => {
              const meta = getGateMeta(p.current_gate);
              const rem = Math.max(
                0,
                Number(p.contract_value_after_vat || 0) -
                  Number(p.paid_amount_vnd || 0)
              );
              const phase: "DEPOSIT" | "FINAL" = !p.deposit_confirmed
                ? "DEPOSIT"
                : "FINAL";

              return (
                <div
                  key={p.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProject(p)}
                    className="w-full text-left space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-lg bg-slate-900 text-amber-400 px-2 py-0.5 text-xs font-mono font-black">
                        {p.project_code}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${meta.badgeClass}`}
                      >
                        B{meta.step}: {meta.shortLabel}
                      </span>
                    </div>
                    <div className="text-base font-extrabold text-slate-900">
                      {p.project_name}
                    </div>
                    <div className="text-xs text-slate-600">
                      Khách: <strong>{p.customer_name}</strong> • Hạn:{" "}
                      <strong>{formatDateVN(p.target_delivery_date)}</strong>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="text-slate-500">
                        HĐ: <strong>{formatVnd(p.contract_value_after_vat)}</strong>
                      </span>
                      <span
                        className={`font-black tabular-nums ${
                          rem > 0 ? "text-rose-700" : "text-emerald-700"
                        }`}
                      >
                        {rem > 0 ? `Còn thu: ${formatVnd(rem)}` : "✓ Thu đủ 100%"}
                      </span>
                    </div>
                  </button>

                  {/* 1-Tap Mobile Action Bar */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => void copyZaloMsg(p, phase)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 text-[11px] font-extrabold text-indigo-800"
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      {phase === "DEPOSIT" ? "Tin Cọc QR" : "Tin Đòi Nợ"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyTrackLink(p)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl bg-slate-100 hover:bg-slate-200 px-2 text-[11px] font-extrabold text-slate-800"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      Link Khách
                    </button>
                    {p.customer_phone ? (
                      <a
                        href={`tel:${p.customer_phone.replace(/\s+/g, "")}`}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 text-[11px] font-extrabold text-emerald-800"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        Gọi khách
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedProject(p)}
                        className="min-h-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 px-2 text-[11px] font-bold text-slate-600"
                      >
                        Chi tiết
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: READ-ONLY QUICK STOCK LOOKUP */}
      {tab === "STOCK_CHECK" && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              placeholder="Gõ mã PET (BS010, CVBP01) hoặc tên màu..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 py-3 text-sm font-semibold focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            {filteredStock.map((item) => {
              const isLow = item.stock_sheets <= item.min_stock_sheets;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-slate-900">
                        {item.pet_code}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {item.thickness_mm}mm
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {item.color_name || "—"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-base font-black tabular-nums ${
                        isLow ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {item.stock_sheets} tấm
                    </div>
                    <div className="text-[10px] font-bold text-slate-400">
                      ≈ {(item.stock_sheets * 2.9768).toFixed(1)} m²
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <PipelineDetailModal
        project={selectedProject}
        onUpdated={(updated) => {
          setSelectedProject(updated);
          setProjects((prev) =>
            prev.map((x) => (x.id === updated.id ? updated : x))
          );
        }}
        onClose={() => setSelectedProject(null)}
      />
    </div>
  );
}
