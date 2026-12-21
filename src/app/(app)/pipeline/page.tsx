"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  BellRing,
  CheckCircle2,
  Columns3,
  GitBranch,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  auditSaleInputByCvnRules,
  detectPipelineBottlenecks,
  getGateMeta,
  PIPELINE_GATES,
} from "@/lib/pipeline/pipelineEngine";
import { PipelineDetailModal } from "@/components/pipeline/PipelineDetailModal";
import { MbBankReconcileModal } from "@/components/pipeline/MbBankReconcileModal";
import { Modal } from "@/components/ui/Modal";
import {
  formatDateVN,
  formatVnd,
  toVietnamDateString,
  type PipelineGate,
  type ProjectPipeline,
} from "@/lib/types";

function generateDealCode(): string {
  const yy = String(new Date().getFullYear()).slice(-2);
  const rand = String(Math.floor(100 + Math.random() * 900));
  return `DH-${yy}-${rand}`;
}

export default function PipelinePage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders } = useWorkspace();
  const { showToast } = useToast();

  const canCreate = !["GM", "SITE_SUPERVISOR"].includes(currentProfile.role);
  const hideMoney = currentProfile.role === "SITE_SUPERVISOR";

  const [projects, setProjects] = useState<ProjectPipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [permissionMissing, setPermissionMissing] = useState(false);
  const [viewMode, setViewMode] = useState<"KANBAN" | "GRID">("KANBAN");

  const [gateFilter, setGateFilter] = useState<"ALL" | PipelineGate>("ALL");
  const [search, setSearch] = useState("");
  const [selectedProject, setSelectedProject] = useState<ProjectPipeline | null>(
    null
  );
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [nudgingId, setNudgingId] = useState<string | null>(null);

  // Create Sale Intake Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [dealCode, setDealCode] = useState(generateDealCode);
  const [projectName, setProjectName] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [itemSummary, setItemSummary] = useState("");
  const [petCodeHint, setPetCodeHint] = useState("");
  const [thicknessMm, setThicknessMm] = useState(9);
  const [areaM2, setAreaM2] = useState(25);
  const [valueBeforeVat, setValueBeforeVat] = useState(20_000_000);
  const [vatPct, setVatPct] = useState(8);
  const [targetDate, setTargetDate] = useState(() =>
    toVietnamDateString(new Date(Date.now() + 7 * 86_400_000))
  );
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // AI Zalo Message Parser for Gate 1
  const [zaloRawText, setZaloRawText] = useState("");
  const [parsingZalo, setParsingZalo] = useState(false);
  const [aiMissingHints, setAiMissingHints] = useState<string[]>([]);

  const handleParseZalo = async () => {
    const raw = zaloRawText.trim();
    if (raw.length < 8) {
      showToast({
        type: "warning",
        title: "Hãy dán nội dung tin nhắn Zalo khách gửi (ít nhất 8 ký tự)",
      });
      return;
    }
    setParsingZalo(true);
    try {
      const res = await fetch("/api/ai/parse-pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: raw }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        engineLabel?: string;
        data?: {
          projectName?: string;
          customerName?: string;
          customerPhone?: string;
          siteAddress?: string;
          petCodeHint?: string;
          thicknessMm?: number;
          areaM2?: number;
          valueBeforeVat?: number;
          targetDate?: string;
          itemSummary?: string;
          missingHints?: string[];
        };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "AI không tách được tin nhắn.");
      }

      const d = json.data;
      if (d.projectName) setProjectName(d.projectName);
      if (d.customerName) setCustomerName(d.customerName);
      if (d.customerPhone) setCustomerPhone(d.customerPhone);
      if (d.siteAddress) setSiteAddress(d.siteAddress);
      if (d.petCodeHint) setPetCodeHint(d.petCodeHint);
      if (d.thicknessMm) setThicknessMm(d.thicknessMm);
      if (d.areaM2 && d.areaM2 > 0) setAreaM2(d.areaM2);
      if (d.valueBeforeVat && d.valueBeforeVat > 0) {
        setValueBeforeVat(d.valueBeforeVat);
      }
      if (d.targetDate) setTargetDate(d.targetDate);
      if (d.itemSummary) setItemSummary(d.itemSummary);
      setAiMissingHints(d.missingHints ?? []);

      showToast({
        type: "success",
        title: `AI đã điền tự động form Cổng 1!`,
        description: json.engineLabel || "Kiểm tra lại rồi bấm Tạo Đơn.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "AI chưa tách được tin nhắn",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setParsingZalo(false);
    }
  };

  const loadPipelines = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("project_pipelines")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(200);

      if (error) {
        if (error.code === "42501") {
          setPermissionMissing(true);
          setSchemaMissing(false);
          setProjects([]);
          return;
        }
        if (
          error.code === "42P01" ||
          error.message.includes("does not exist") ||
          error.message.includes("schema cache")
        ) {
          setSchemaMissing(true);
          setPermissionMissing(false);
          setProjects([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      setPermissionMissing(false);
      setProjects((data ?? []) as ProjectPipeline[]);
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tải được Bảng Điều phối 8 Cổng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    void loadPipelines();
  }, [loadPipelines]);

  // Supabase Realtime sync for project_pipelines
  useEffect(() => {
    const channel = supabase
      .channel("cvn-pipelines-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_pipelines" },
        () => {
          void loadPipelines();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, loadPipelines]);

  // Live CVN Technical Sale Guard warnings while typing
  const liveSaleWarnings = useMemo(
    () =>
      auditSaleInputByCvnRules({
        projectName,
        customerPhone,
        siteAddress,
        itemSummary,
        thicknessMm,
        estimatedAreaM2: areaM2,
        contractValueBeforeVat: valueBeforeVat,
        targetDeliveryDate: targetDate,
        notes,
      }),
    [
      projectName,
      customerPhone,
      siteAddress,
      itemSummary,
      thicknessMm,
      areaM2,
      valueBeforeVat,
      targetDate,
      notes,
    ]
  );

  const hasBlocker = liveSaleWarnings.some((w) => w.severity === "BLOCKER");

  const bottlenecks = useMemo(
    () => detectPipelineBottlenecks(projects, orders),
    [projects, orders]
  );

  const totalUnpaidAcceptedDebt = useMemo(
    () =>
      projects
        .filter(
          (p) =>
            p.current_gate === "INSTALLED_ACCEPTED" ||
            p.current_gate === "AR_COLLECTION"
        )
        .reduce(
          (sum, p) =>
            sum +
            Math.max(
              0,
              Number(p.contract_value_after_vat || 0) -
                Number(p.paid_amount_vnd || 0)
            ),
          0
        ),
    [projects]
  );

  const gateCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of projects) {
      map[p.current_gate] = (map[p.current_gate] || 0) + 1;
    }
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (gateFilter !== "ALL" && p.current_gate !== gateFilter) return false;
      if (!q) return true;
      return (
        p.project_code.toLowerCase().includes(q) ||
        p.project_name.toLowerCase().includes(q) ||
        p.customer_name.toLowerCase().includes(q) ||
        p.site_address.toLowerCase().includes(q) ||
        p.linked_order_codes.toLowerCase().includes(q)
      );
    });
  }, [projects, gateFilter, search]);

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasBlocker) {
      showToast({
        type: "error",
        title: "AI Kỹ thuật chặn tạo đơn sai quy chuẩn CVN!",
        description: "Vui lòng sửa các lỗi [BLOCKER] màu đỏ trước khi chốt đơn.",
      });
      return;
    }
    setSaving(true);
    try {
      const code = dealCode.trim().toUpperCase();
      const afterVat = Math.round(valueBeforeVat * (1 + vatPct / 100));
      const depositReq = Math.round(valueBeforeVat * 0.5);

      const { data, error } = await supabase
        .from("project_pipelines")
        .insert({
          project_code: code,
          project_name: projectName.trim(),
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          site_address: siteAddress.trim(),
          sale_owner_name: currentProfile.full_name,
          item_summary: itemSummary.trim(),
          pet_code_hint: petCodeHint.trim().toUpperCase(),
          thickness_mm: thicknessMm,
          estimated_area_m2: Math.max(0, Number(areaM2)),
          target_delivery_date: targetDate || null,
          contract_value_before_vat: Math.max(0, Math.round(valueBeforeVat)),
          vat_pct: vatPct,
          contract_value_after_vat: afterVat,
          deposit_required_vnd: depositReq,
          paid_amount_vnd: 0,
          current_gate: "SITE_SURVEY",
          sale_ai_warnings: liveSaleWarnings,
          timeline_logs: [
            {
              gate: "SALE_INTAKE",
              actor_name: currentProfile.full_name,
              actor_role: currentProfile.role,
              action: "Sale tạo hồ sơ đơn hàng chuẩn → Chuyển Khảo sát đo đạc",
              note: itemSummary.trim() || undefined,
              at: new Date().toISOString(),
            },
          ],
          notes: notes.trim(),
          created_by: currentProfile.id,
        })
        .select("*")
        .single();

      if (error) throw error;

      // Notify Tech / Manager right away
      void fetch("/api/pipeline/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetRoles: ["MANAGER", "QS"],
          title: `Đơn mới cần đo đạc: ${code}`,
          message: `${projectName.trim()} (${customerName.trim()}) — ${areaM2}m² PET ${thicknessMm}mm`,
          url: "/pipeline",
        }),
      });

      setProjects((prev) => [data as ProjectPipeline, ...prev]);
      setCreateOpen(false);
      setDealCode(generateDealCode());
      setProjectName("");
      setCustomerName("");
      setCustomerPhone("");
      setSiteAddress("");
      setItemSummary("");
      setPetCodeHint("");
      setNotes("");

      showToast({
        type: "success",
        title: `Đã tạo hồ sơ ${code} & chuyển sang Khảo sát đo đạc!`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tạo được hồ sơ đơn hàng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleNudgeAlert = async (alert: (typeof bottlenecks)[number]) => {
    setNudgingId(alert.id);
    try {
      const res = await fetch("/api/pipeline/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetRoles: alert.targetRoles,
          title: `🔔 Nhắc xử lý gấp: ${alert.projectCode}`,
          message: `${alert.projectName} — ${alert.title}`,
          url: "/pipeline",
        }),
      });
      if (!res.ok) throw new Error("Gửi nhắc thất bại.");
      showToast({
        type: "success",
        title: `Đã bắn chuông nhắc ${alert.ownerLabel}!`,
        description: `${alert.projectCode} — ${alert.title}`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không gửi được chuông nhắc",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setNudgingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
            <GitBranch className="h-3.5 w-3.5" />
            CVN OS v4 • 1 Đơn hàng = 1 Đường ống 8 Cổng (Xóa hỗn loạn Zalo)
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 tracking-tight">
            Điều phối Toàn Công Ty & Radar Đòi Công Nợ
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Sale (AI soát kỹ thuật) → Phiếu Đo Chuẩn → Cọc VietQR MB Bank → SX/CNC → Xuất xưởng → Nghiệm thu → Tự động nhắc Thu hồi công nợ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!hideMoney && totalUnpaidAcceptedDebt > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-right">
              <div className="text-[10px] font-extrabold uppercase text-rose-700">
                Công nợ đã nghiệm thu chưa thu
              </div>
              <div className="text-sm font-black text-rose-800 tabular-nums">
                {formatVnd(totalUnpaidAcceptedDebt)}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void loadPipelines()}
            className="rounded-xl border border-slate-200 p-2.5 text-slate-500 hover:bg-slate-50"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          {canCreate && !schemaMissing && !permissionMissing && (
            <>
              {["ACCOUNTANT", "MANAGER"].includes(currentProfile.role) && (
                <button
                  type="button"
                  onClick={() => setReconcileOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-900"
                >
                  <Banknote className="h-4 w-4 text-emerald-700" />
                  Đối soát MB Bank
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Tiếp nhận Đơn mới (Sale)
              </button>
            </>
          )}
        </div>
      </div>

      {permissionMissing ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900 space-y-2">
          <div className="font-extrabold">
            Bảng <code>project_pipelines</code> đã tạo nhưng chưa cấp quyền GRANT cho role authenticated (lỗi 42501)
          </div>
          <p className="text-xs">
            Chạy dòng SQL sau trong Supabase SQL Editor rồi bấm F5:
          </p>
          <pre className="rounded-xl bg-slate-900 text-amber-300 p-3 text-xs overflow-x-auto">
{`GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_pipelines TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';`}
          </pre>
        </div>
      ) : schemaMissing ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 space-y-2">
          <div className="font-extrabold">
            Cần chạy 1 lần file SQL Đợt 2 để mở Đường ống Điều phối 8 Cổng
          </div>
          <p className="text-xs">
            Mở file{" "}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
              supabase/v4_phase2_pipeline_8gates.sql
            </code>{" "}
            → dán vào Supabase SQL Editor → bấm Run, sau đó tải lại trang.
          </p>
        </div>
      ) : (
        <>
          {/* COMPANY BOTTLENECK RADAR */}
          {bottlenecks.length > 0 && (
            <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-extrabold text-rose-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  RADAR ĐIỂM NGHẼN TOÀN CÔNG TY ({bottlenecks.length} việc đang kẹt cần xử lý ngay)
                </h2>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {bottlenecks.slice(0, 6).map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl border border-rose-200 bg-white p-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                            b.severity === "CRITICAL"
                              ? "bg-rose-600 text-white"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {b.projectCode}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900 truncate">
                          {b.projectName}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-rose-700">
                        {b.title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Đang kẹt tại: <strong>{b.ownerLabel}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={nudgingId === b.id}
                      onClick={() => void handleNudgeAlert(b)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 shrink-0 disabled:opacity-50"
                    >
                      <BellRing className="h-3.5 w-3.5 text-amber-400" />
                      {nudgingId === b.id ? "Đang gửi..." : "Nhắc chuông"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 8-Gate Filter Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setGateFilter("ALL")}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                  gateFilter === "ALL"
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Tất cả ({projects.length})
              </button>
              {PIPELINE_GATES.map((g) => (
                <button
                  key={g.gate}
                  type="button"
                  onClick={() => setGateFilter(g.gate)}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                    gateFilter === g.gate
                      ? "bg-slate-900 text-white"
                      : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {g.shortLabel} ({gateCounts[g.gate] || 0})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode("KANBAN")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    viewMode === "KANBAN"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Kanban 8 Cổng
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("GRID")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    viewMode === "GRID"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Dạng lưới
                </button>
              </div>
              <div className="relative flex-1 sm:w-56">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm mã đơn, công trình, khách..."
                  className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Pipeline Board (Kanban 8 Columns OR Card Grid) */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
              <CheckCircle2 className="h-10 w-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">
                Chưa có hồ sơ đơn hàng nào trong danh mục này
              </div>
              <p className="text-xs text-slate-500">
                Bấm “Tiếp nhận Đơn mới (Sale)” để tạo đơn đầu tiên chạy xuyên suốt 8 cổng — AI tự soát lỗi kỹ thuật ngay khi nhập!
              </p>
            </div>
          ) : viewMode === "KANBAN" ? (
            <div className="overflow-x-auto pb-3">
              <div className="flex gap-3 min-w-max items-start">
                {PIPELINE_GATES.filter(
                  (g) => gateFilter === "ALL" || gateFilter === g.gate
                ).map((g) => {
                  const colItems = filtered.filter(
                    (p) => p.current_gate === g.gate
                  );
                  const colTotalValue = colItems.reduce(
                    (sum, p) => sum + Number(p.contract_value_after_vat || 0),
                    0
                  );
                  return (
                    <div
                      key={g.gate}
                      className="w-[290px] shrink-0 rounded-2xl border border-slate-200/90 bg-slate-50/80 p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-black ${g.badgeClass}`}
                            >
                              B{g.step}
                            </span>
                            <span className="text-xs font-extrabold text-slate-900 truncate">
                              {g.shortLabel}
                            </span>
                          </div>
                          {!hideMoney && colTotalValue > 0 && (
                            <div className="text-[10px] font-bold text-slate-500 mt-0.5 tabular-nums">
                              {formatVnd(colTotalValue)}
                            </div>
                          )}
                        </div>
                        <span className="h-6 min-w-[24px] rounded-full bg-slate-900 text-white px-1.5 text-[11px] font-black flex items-center justify-center tabular-nums">
                          {colItems.length}
                        </span>
                      </div>

                      {colItems.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-white/60 py-6 text-center text-[11px] font-medium text-slate-400">
                          Trống
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-0.5">
                          {colItems.map((p) => {
                            const rem = Math.max(
                              0,
                              Number(p.contract_value_after_vat || 0) -
                                Number(p.paid_amount_vnd || 0)
                            );
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setSelectedProject(p)}
                                className="w-full text-left rounded-xl border border-slate-200 bg-white p-3 hover:border-slate-900 hover:shadow-sm transition-all space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="rounded bg-slate-900 text-amber-400 px-1.5 py-0.5 text-[10px] font-mono font-black">
                                    {p.project_code}
                                  </span>
                                  {p.deposit_confirmed && (
                                    <span className="text-[10px] font-extrabold text-emerald-700">
                                      ✓ Cọc
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-extrabold text-slate-900 line-clamp-2">
                                  {p.project_name}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {p.customer_name}
                                  {p.pet_code_hint ? ` • ${p.pet_code_hint}` : ""}
                                </div>
                                <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px]">
                                  <span className="text-slate-400">
                                    {formatDateVN(p.target_delivery_date)}
                                  </span>
                                  {!hideMoney ? (
                                    <span
                                      className={`font-extrabold tabular-nums ${
                                        rem > 0
                                          ? "text-rose-700"
                                          : "text-emerald-700"
                                      }`}
                                    >
                                      {rem > 0 ? formatVnd(rem) : "✓ Đủ tiền"}
                                    </span>
                                  ) : (
                                    <span className="font-bold text-teal-700">
                                      {p.estimated_area_m2}m²
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((p) => {
                const meta = getGateMeta(p.current_gate);
                const rem = Math.max(
                  0,
                  Number(p.contract_value_after_vat || 0) -
                    Number(p.paid_amount_vnd || 0)
                );
                const pct = Math.round((meta.step / 8) * 100);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProject(p)}
                    className="text-left rounded-2xl border border-slate-200 bg-white hover:border-slate-400 hover:shadow-md transition-all p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-slate-900 text-amber-400 px-2 py-0.5 text-[10px] font-mono font-black">
                            {p.project_code}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <h3 className="text-sm font-extrabold text-slate-900 mt-1.5 line-clamp-1">
                          {p.project_name}
                        </h3>
                        <p className="text-xs text-slate-500 truncate">
                          {p.customer_name} • {p.estimated_area_m2}m² PET{" "}
                          {p.thickness_mm}mm
                        </p>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-slate-500">
                        <span>Đang ở: {meta.ownerLabel}</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            p.current_gate === "CLOSED_PAID"
                              ? "bg-emerald-500"
                              : p.current_gate === "AR_COLLECTION"
                              ? "bg-rose-500"
                              : "bg-slate-900"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span className="text-slate-500">
                        Hạn: <strong>{formatDateVN(p.target_delivery_date)}</strong>
                      </span>
                      {!hideMoney ? (
                        <span
                          className={`font-extrabold tabular-nums ${
                            rem > 0 ? "text-rose-700" : "text-emerald-700"
                          }`}
                        >
                          {rem > 0 ? `Còn thu ${formatVnd(rem)}` : "✓ Đã thu đủ"}
                        </span>
                      ) : (
                        <span className="font-bold text-teal-700">
                          {p.estimated_area_m2}m²
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal: Sale Intake with Real-Time CVN Technical AI Guard */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ariaLabel="Tiếp nhận đơn hàng mới từ Sale"
      >
        <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Cổng 1: Sale Tiếp Nhận Đơn Mới (AI Tự Động Soát Lỗi Kỹ Thuật)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Bắt buộc đủ thông tin đầu vào để Giám sát đi đo đạc và Kế toán khớp mã VietQR — AI tự chặn chốt sai quy chuẩn CVN.
            </p>
          </div>
          <form
            onSubmit={handleCreateDeal}
            className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto"
          >
            {/* AI Zalo Quick-Fill Box */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  Dán tin nhắn Zalo khách gửi → AI tự điền form (0đ)
                </span>
                <button
                  type="button"
                  disabled={parsingZalo || zaloRawText.trim().length < 8}
                  onClick={() => void handleParseZalo()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3" />
                  {parsingZalo ? "AI đang đọc..." : "AI Bóc tách & Điền form"}
                </button>
              </div>
              <textarea
                rows={2}
                value={zaloRawText}
                onChange={(e) => setZaloRawText(e.target.value)}
                placeholder="VD: Anh Minh 0909123456 làm vách phòng họp 35m2 ở 120 Nguyễn Huệ Q1, tấm BS010 9mm xẻ rãnh V, báo giá 28tr, cần xong 28/12..."
                className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              {aiMissingHints.length > 0 && (
                <div className="rounded-lg bg-white/90 border border-indigo-200 px-3 py-2 text-[11px] text-indigo-900 space-y-0.5">
                  <div className="font-extrabold">AI nhắc Sale hỏi thêm khách:</div>
                  {aiMissingHints.map((h, i) => (
                    <div key={i}>• {h}</div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã đơn hàng *
                </label>
                <input
                  type="text"
                  required
                  value={dealCode}
                  onChange={(e) => setDealCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase font-black"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tên công trình / dự án *
                </label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="VD: Phòng họp Văn phòng Q1 — Vách PET rãnh V"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tên khách hàng *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Anh/Chị / Công ty..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  SĐT liên hệ khảo sát *
                </label>
                <input
                  type="text"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="09xx..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ngày khách cần xong
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Địa chỉ công trình (để Giám sát thi công đi đo) *
              </label>
              <input
                type="text"
                required
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                placeholder="Số nhà, đường, quận/tỉnh..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã PET dự kiến
                </label>
                <input
                  type="text"
                  value={petCodeHint}
                  onChange={(e) => setPetCodeHint(e.target.value)}
                  placeholder="BS010, CVBP01"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono uppercase font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Độ dày (mm)
                </label>
                <select
                  value={thicknessMm}
                  onChange={(e) => setThicknessMm(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                >
                  <option value={9}>9 mm</option>
                  <option value={12}>12 mm</option>
                  <option value={18}>18 mm (ép 2 lớp)</option>
                  <option value={27}>27 mm (ép 3 lớp)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  DT sơ bộ (m²)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={areaM2}
                  onChange={(e) => setAreaM2(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Giá trị trước VAT (đ)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={valueBeforeVat}
                  onChange={(e) => setValueBeforeVat(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mô tả hạng mục / Cam kết với khách
              </label>
              <textarea
                rows={2}
                value={itemSummary}
                onChange={(e) => setItemSummary(e.target.value)}
                placeholder="VD: Vách phẳng xẻ rãnh V phối 2 màu + trần lam Baffle Thanh C 41x41..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            {/* Real-time AI Technical Audit Box */}
            {liveSaleWarnings.length > 0 && (
              <div
                className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                  hasBlocker
                    ? "border-rose-300 bg-rose-50 text-rose-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  AI Kỹ thuật CVN kiểm tra tự động:
                </div>
                {liveSaleWarnings.map((w, i) => (
                  <div key={i}>
                    • <strong>[{w.severity}]</strong> {w.message}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving || hasBlocker}
                className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving
                  ? "Đang lưu..."
                  : hasBlocker
                  ? "Sửa lỗi BLOCKER để tiếp tục"
                  : "Tạo Đơn & Báo Giám sát đi Đo"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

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

      <MbBankReconcileModal
        open={reconcileOpen}
        projects={projects}
        onReconciled={(updated) => {
          setProjects((prev) =>
            prev.map((x) => (x.id === updated.id ? updated : x))
          );
        }}
        onClose={() => setReconcileOpen(false)}
      />
    </div>
  );
}
