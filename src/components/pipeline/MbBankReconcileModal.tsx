"use client";

import React, { useMemo, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  parseMbBankStatements,
  type ParsedBankMatch,
} from "@/lib/ai/smartFactoryBrain";
import { Modal } from "@/components/ui/Modal";
import {
  formatVnd,
  type PipelineGate,
  type PipelineTimelineEntry,
  type ProjectPipeline,
} from "@/lib/types";

interface MbBankReconcileModalProps {
  open: boolean;
  projects: ProjectPipeline[];
  onReconciled: (updated: ProjectPipeline) => void;
  onClose: () => void;
}

export function MbBankReconcileModal({
  open,
  projects,
  onReconciled,
  onClose,
}: MbBankReconcileModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile } = useWorkspace();
  const { showToast } = useToast();

  const [rawText, setRawText] = useState("");
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());

  const matches = useMemo(
    () => parseMbBankStatements(rawText, projects),
    [rawText, projects]
  );

  const handleApplyMatch = async (m: ParsedBankMatch) => {
    if (!m.matchedProject) return;
    const p = m.matchedProject;
    setApplyingId(m.id);

    try {
      const nowIso = new Date().toISOString();
      const newPaid = Number(p.paid_amount_vnd || 0) + m.amountVnd;
      const totalAfterVat = Number(p.contract_value_after_vat || 0);
      const isFullyPaid = totalAfterVat > 0 && newPaid >= totalAfterVat;

      let nextGate: PipelineGate = p.current_gate;
      let actionLabel = `Đối soát tự động MB Bank +${formatVnd(m.amountVnd)}`;
      let notifyRoles: string[] = [];
      let notifyTitle = "";
      let notifyMessage = "";

      if (isFullyPaid && (p.current_gate === "INSTALLED_ACCEPTED" || p.current_gate === "AR_COLLECTION")) {
        nextGate = "CLOSED_PAID";
        actionLabel = `MB Bank tự khớp +${formatVnd(m.amountVnd)} → HOÀN TẤT THU ĐỦ 100%`;
        notifyRoles = ["MANAGER", "GM"];
        notifyTitle = `✅ Đã thu đủ 100% công nợ: ${p.project_code}`;
        notifyMessage = `MB Bank báo có +${formatVnd(m.amountVnd)} (${m.txRef}) cho ${p.project_name}. Hồ sơ đã khép lại!`;
      } else if (
        !p.deposit_confirmed &&
        (p.current_gate === "DEPOSIT_LOCK" ||
          p.current_gate === "SITE_SURVEY" ||
          p.current_gate === "SALE_INTAKE")
      ) {
        nextGate = "DESIGN_PRODUCTION";
        actionLabel = `MB Bank tự khớp cọc +${formatVnd(m.amountVnd)} → MỞ KHÓA SẢN XUẤT`;
        notifyRoles = ["MANAGER", "QS", "WAREHOUSE"];
        notifyTitle = `💰 MB Bank khớp cọc — MỞ KHÓA SX: ${p.project_code}`;
        notifyMessage = `Đã nhận +${formatVnd(m.amountVnd)} (${m.txRef}) cho ${p.project_name}. Kỹ thuật triển khai cắt CNC ngay!`;
      }

      const logEntry: PipelineTimelineEntry = {
        at: nowIso,
        actor_name: currentProfile.full_name,
        actor_role: currentProfile.role,
        gate: nextGate,
        action: actionLabel,
        note: `Mã GD: ${m.txRef} • ${m.memo}`,
      };

      const patch: Record<string, unknown> = {
        paid_amount_vnd: newPaid,
        current_gate: nextGate,
        timeline_logs: [...(p.timeline_logs ?? []), logEntry],
        updated_at: nowIso,
      };

      if (!p.deposit_confirmed) {
        patch.deposit_confirmed = true;
        patch.deposit_confirmed_by = currentProfile.full_name;
        patch.deposit_confirmed_at = nowIso;
        patch.deposit_tx_ref = m.txRef;
      }
      if (nextGate === "CLOSED_PAID") {
        patch.closed_at = nowIso;
      }

      const { data, error } = await supabase
        .from("project_pipelines")
        .update(patch)
        .eq("id", p.id)
        .select("*")
        .single();

      if (error) throw error;

      if (data) {
        onReconciled(data as ProjectPipeline);
      }

      if (notifyRoles.length > 0) {
        void fetch("/api/pipeline/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetRoles: notifyRoles,
            title: notifyTitle,
            message: notifyMessage,
            url: "/pipeline",
          }),
        }).catch(() => {});
      }

      setAppliedIds((prev) => new Set(prev).add(m.id));
      showToast({
        type: "success",
        title: actionLabel,
        description: `Đơn ${p.project_code} đã cập nhật công nợ & bắn chuông thông báo.`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không ghi nhận được giao dịch",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel="AI Đối soát Biến động số dư MB Bank"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-900 text-white shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-300">
              <Banknote className="h-3.5 w-3.5" />
              Đối soát tự động MB Bank 5531686868
            </div>
            <h3 className="text-base sm:text-lg font-extrabold mt-1">
              Dán tin nhắn Biến động số dư MB Bank → Tự khớp cọc & Mở khóa Sản xuất
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Hỗ trợ dán cùng lúc nhiều dòng SMS / thông báo App MB Bank. Hệ thống tự bắt số tiền, mã FT và khớp đúng mã đơn DH-...
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Dán 1 hoặc nhiều dòng thông báo tiền về MB Bank:
            </label>
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`VD:\nTK 5531686868 +15,000,000 VND luc 09:15 ND: CVN DH-26-102 COC FT2635500123\nTK 5531686868 +22,400,000 VND luc 14:20 ND: CVN DH-26-098 QUYET TOAN FT2635500999`}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-mono focus:bg-white focus:border-slate-900 focus:outline-none"
            />
          </div>

          {matches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
              <Sparkles className="h-6 w-6 text-slate-300 mx-auto mb-1.5" />
              Dán tin nhắn có dấu <code className="font-mono font-bold text-slate-700">+số_tiền</code> (VD: <code className="font-mono">+15,000,000 VND</code>) để hệ thống tự bóc tách và khớp đơn ngay lập tức.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs font-extrabold uppercase text-slate-500">
                Phát hiện {matches.length} giao dịch tiền về:
              </div>
              {matches.map((m) => {
                const isApplied = appliedIds.has(m.id);
                return (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isApplied
                        ? "border-emerald-300 bg-emerald-50/60"
                        : m.matchedProject
                        ? "border-indigo-200 bg-indigo-50/40"
                        : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-black text-emerald-700 tabular-nums">
                          +{formatVnd(m.amountVnd)}
                        </span>
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-700">
                          {m.txRef}
                        </span>
                        {m.confidence === "HIGH" && (
                          <span className="rounded-full bg-emerald-600 text-white px-2 py-0.5 text-[10px] font-extrabold">
                            Khớp mã 100%
                          </span>
                        )}
                        {m.confidence === "MEDIUM" && (
                          <span className="rounded-full bg-amber-500 text-white px-2 py-0.5 text-[10px] font-extrabold">
                            Khớp số tiền
                          </span>
                        )}
                      </div>

                      {m.matchedProject ? (
                        <div className="text-xs font-bold text-slate-900">
                          → Đơn{" "}
                          <span className="font-mono text-indigo-700">
                            {m.matchedProject.project_code}
                          </span>{" "}
                          — {m.matchedProject.project_name} ({m.matchedProject.customer_name})
                        </div>
                      ) : (
                        <div className="text-xs font-semibold text-rose-700">
                          {m.matchReason}
                        </div>
                      )}

                      <div className="text-[11px] text-slate-500 truncate">
                        ND: {m.memo}
                      </div>
                    </div>

                    {m.matchedProject && (
                      <div className="shrink-0">
                        {isApplied ? (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-extrabold">
                            <CheckCircle2 className="h-4 w-4" />
                            Đã khớp xong
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={applyingId === m.id}
                            onClick={() => void handleApplyMatch(m)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
                          >
                            <ShieldCheck className="h-4 w-4 text-amber-400" />
                            {applyingId === m.id
                              ? "Đang ghi sổ..."
                              : m.actionPreview === "UNLOCK_PRODUCTION"
                              ? "Khớp & Mở khóa SX"
                              : m.actionPreview === "CLOSE_PAID"
                              ? "Khớp & Thu đủ 100%"
                              : "Ghi nhận thu tiền"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
