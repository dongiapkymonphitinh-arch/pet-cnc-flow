"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Camera,
  CheckCircle2,
  Copy,
  Factory,
  FileCheck2,
  Link2,
  Plus,
  Ruler,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  buildMbBankVietQrUrl,
  buildZaloPaymentMessage,
  getGateMeta,
  PIPELINE_GATES,
} from "@/lib/pipeline/pipelineEngine";
import { OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { AcceptanceDocumentModal } from "@/components/pipeline/AcceptanceDocumentModal";
import { Modal } from "@/components/ui/Modal";
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  safeExternalUrl,
  toVietnamDateString,
  type AuditLogEntry,
  type PipelineGate,
  type PipelineTimelineEntry,
  type ProductionOrder,
  type ProjectPipeline,
  type SurveyMeasurementZone,
  type UserRole,
} from "@/lib/types";

interface PipelineDetailModalProps {
  project: ProjectPipeline | null;
  onUpdated: (next: ProjectPipeline) => void;
  onClose: () => void;
}

export function PipelineDetailModal({
  project,
  onUpdated,
  onClose,
}: PipelineDetailModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders, inventory, upsertOrderLocal } = useWorkspace();
  const { showToast } = useToast();

  const isReadOnly = currentProfile.role === "GM";
  const hideMoney = currentProfile.role === "SITE_SUPERVISOR";
  const canConfirmFinance = ["ACCOUNTANT", "MANAGER"].includes(
    currentProfile.role
  );
  const canCreateOrder = ["MANAGER", "QS"].includes(currentProfile.role);

  const [busy, setBusy] = useState(false);
  const [docModalOpen, setDocModalOpen] = useState(false);

  // Gate 4: 1-Click Create Production Order from Pipeline
  const [showQuickOrderForm, setShowQuickOrderForm] = useState(false);
  const [quickOrderCode, setQuickOrderCode] = useState(() => {
    const base = (project?.project_code ?? "CVN").replace(/^DH-/i, "");
    const existingCount = (project?.linked_order_codes ?? "")
      .split(/[\s,;]+/)
      .filter(Boolean).length;
    return `LSX-${base}-${existingCount + 1}`;
  });
  const [quickPetCode, setQuickPetCode] = useState(
    () => project?.pet_code_hint?.trim().toUpperCase() || inventory[0]?.pet_code || "BS010"
  );
  const [quickThickness, setQuickThickness] = useState<number>(
    project?.thickness_mm || 9
  );
  const [quickSheets, setQuickSheets] = useState<number>(() => {
    const area = Number(project?.estimated_area_m2 || 0);
    if (area > 0) return Math.max(1, Math.ceil((area / 2.9768) * 1.15));
    return 10;
  });
  const [quickDueDate, setQuickDueDate] = useState<string>(
    () =>
      project?.target_delivery_date ||
      toVietnamDateString(new Date(Date.now() + 3 * 24 * 3600000))
  );
  const [quickCadLink, setQuickCadLink] = useState("");
  const [creatingOrder, setCreatingOrder] = useState(false);

  // Gate 2: Standardized Site Survey
  const [zones, setZones] = useState<SurveyMeasurementZone[]>(() => {
    const existing = project?.survey_data?.zones;
    if (Array.isArray(existing) && existing.length > 0) return existing;
    return [
      {
        zoneName: "Vách chính phòng họp",
        widthMm: 4000,
        heightMmWithSkirting: 2800,
        wallFlatness: "OK",
        installHeightM: 2.8,
        obstacles: "2 ổ điện, không trừ lỗ theo quy chuẩn CVN",
      },
    ];
  });
  const [surveyNotes, setSurveyNotes] = useState(
    project?.survey_data?.siteNotes ?? ""
  );
  const [surveyPhotos, setSurveyPhotos] = useState<string[]>(
    project?.survey_data?.photoUrls ?? []
  );

  // Gate 3: Deposit
  const [depositInput, setDepositInput] = useState<number>(
    project?.deposit_required_vnd ||
      Math.round((project?.contract_value_before_vat || 0) * 0.5)
  );
  const [depositTxRef, setDepositTxRef] = useState(project?.deposit_tx_ref ?? "");

  // Gate 4: Linked Order Codes
  const [linkedCodesInput, setLinkedCodesInput] = useState(
    project?.linked_order_codes ?? ""
  );

  // Gate 5: Shipping
  const [shippingNote, setShippingNote] = useState(project?.shipping_note ?? "");
  const [shippingPhotoUrl, setShippingPhotoUrl] = useState<string | null>(
    project?.shipping_photo_url ?? null
  );

  // Gate 6: Acceptance
  const [acceptanceNote, setAcceptanceNote] = useState(
    project?.acceptance_note ?? ""
  );
  const [acceptancePhotoUrl, setAcceptancePhotoUrl] = useState<string | null>(
    project?.acceptance_photo_url ?? null
  );

  // Gate 7: Collect AR
  const remainingDebt = project
    ? Math.max(
        0,
        Number(project.contract_value_after_vat || 0) -
          Number(project.paid_amount_vnd || 0)
      )
    : 0;
  const [collectAmount, setCollectAmount] = useState<number>(remainingDebt);

  if (!project) return null;

  const currentMeta = getGateMeta(project.current_gate);

  const linkedOrderList = (() => {
    const codes = (linkedCodesInput || project.linked_order_codes)
      .split(/[\s,;]+/)
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    return orders.filter((o) => codes.includes(o.order_code.toUpperCase()));
  })();

  const uploadPhoto = async (
    file: File,
    folder: string
  ): Promise<string | null> => {
    try {
      const ext = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
      const path = `${folder}/${project.project_code}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("handover-photos")
        .upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage
        .from("handover-photos")
        .getPublicUrl(path);
      return data.publicUrl || null;
    } catch {
      showToast({
        type: "warning",
        title: "Không tải được ảnh lên kho lưu trữ",
        description: "Hệ thống vẫn cho phép cập nhật tiến độ bình thường.",
      });
      return null;
    }
  };

  const firePush = async (
    targetRoles: UserRole[],
    title: string,
    message: string
  ) => {
    try {
      await fetch("/api/pipeline/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRoles, title, message, url: "/pipeline" }),
      });
    } catch {
      // non-blocking
    }
  };

  const updateProjectRow = async (
    patch: Partial<ProjectPipeline>,
    actionLabel: string,
    logNote: string,
    nextGate: PipelineGate,
    notifyRoles: UserRole[],
    notifyTitle: string,
    notifyBody: string
  ) => {
    setBusy(true);
    try {
      const nextLog: PipelineTimelineEntry = {
        gate: nextGate,
        actor_name: currentProfile.full_name,
        actor_role: currentProfile.role,
        action: actionLabel,
        note: logNote || undefined,
        at: new Date().toISOString(),
      };
      const prevLogs = Array.isArray(project.timeline_logs)
        ? project.timeline_logs
        : [];

      const { data, error } = await supabase
        .from("project_pipelines")
        .update({
          ...patch,
          current_gate: nextGate,
          timeline_logs: [...prevLogs, nextLog],
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id)
        .select("*")
        .single();

      if (error) throw error;
      const updated = data as ProjectPipeline;
      onUpdated(updated);

      if (notifyRoles.length > 0) {
        void firePush(notifyRoles, notifyTitle, notifyBody);
      }

      showToast({
        type: "success",
        title: actionLabel,
        description: `Đã bắn chuông báo cho bộ phận tiếp theo.`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Cập nhật thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyZalo = async (phase: "DEPOSIT" | "FINAL") => {
    const msg = buildZaloPaymentMessage(project, phase);
    try {
      await navigator.clipboard.writeText(msg);
      showToast({
        type: "success",
        title:
          phase === "DEPOSIT"
            ? "Đã copy tin nhắn đề nghị tạm ứng (kèm STK MB Bank)"
            : "Đã copy tin nhắn ĐNTT quyết toán gửi Zalo khách!",
      });
    } catch {
      showToast({ type: "warning", title: "Không copy được tự động" });
    }
  };

  const handleCopyCustomerTrackLink = async () => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/track/${encodeURIComponent(project.project_code)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast({
        type: "success",
        title: "Đã copy link theo dõi cho Khách hàng!",
        description: `Gửi link ${url} qua Zalo để khách xem tiến độ & mã VietQR.`,
      });
    } catch {
      showToast({
        type: "info",
        title: "Link theo dõi khách hàng",
        description: url,
      });
    }
  };

  const matchedQuickStock = inventory.find(
    (i) =>
      i.pet_code.toUpperCase() === quickPetCode.trim().toUpperCase() &&
      i.thickness_mm === quickThickness
  );

  const handleCreateOrderFromPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    const normCode = quickOrderCode.trim().toUpperCase();
    const normPet = quickPetCode.trim().toUpperCase();
    if (!normCode || !normPet || quickSheets <= 0) {
      showToast({
        type: "warning",
        title: "Nhập đủ mã lệnh, mã PET và số tấm > 0",
      });
      return;
    }

    setCreatingOrder(true);
    try {
      const initialLog: AuditLogEntry = {
        actor_id: currentProfile.id,
        actor_name: currentProfile.full_name,
        actor_role: currentProfile.role,
        action: "CREATE_ORDER_FROM_PIPELINE",
        note: `Khởi tạo tự động từ Đường ống ${project.project_code} (${project.customer_name})`,
        at: new Date().toISOString(),
      };

      const { data: createdOrder, error: orderErr } = await supabase
        .from("production_orders")
        .insert({
          order_code: normCode,
          project_name: project.project_name,
          contract_code: project.project_code,
          payment_status: project.deposit_confirmed ? "DEPOSIT_PAID" : "UNPAID",
          pet_code: normPet,
          thickness_mm: quickThickness,
          planned_sheets: quickSheets,
          due_date: quickDueDate || null,
          cad_link: quickCadLink.trim() || null,
          notes: `Từ Pipeline ${project.project_code} • ${project.item_summary || ""}`.trim(),
          status: "PENDING_ACCOUNTANT",
          created_by: currentProfile.id,
          audit_logs: [initialLog],
        })
        .select("*")
        .single();

      if (orderErr) throw orderErr;

      if (createdOrder) {
        upsertOrderLocal(createdOrder as ProductionOrder);
      }

      const existingCodes = (linkedCodesInput || project.linked_order_codes || "")
        .split(/[\s,;]+/)
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      const mergedCodes = Array.from(new Set([...existingCodes, normCode])).join(
        ", "
      );
      setLinkedCodesInput(mergedCodes);

      await updateProjectRow(
        { linked_order_codes: mergedCodes },
        `Tạo & liên kết Lệnh SX ${normCode} (${normPet} ${quickThickness}mm × ${quickSheets} tấm)`,
        `Đã tự đẩy sang Kế toán duyệt xuất kho`,
        "DESIGN_PRODUCTION",
        ["ACCOUNTANT"],
        `📋 Lệnh SX mới từ Pipeline: ${normCode}`,
        `${project.project_name} (${project.project_code}) — ${normPet} ${quickThickness}mm × ${quickSheets} tấm. Kế toán kiểm tra & duyệt xuất kho!`
      );

      setShowQuickOrderForm(false);
      const nextIdx = existingCodes.length + 2;
      const base = project.project_code.replace(/^DH-/i, "");
      setQuickOrderCode(`LSX-${base}-${nextIdx}`);
    } catch (err) {
      showToast({
        type: "error",
        title: "Chưa tạo được Lệnh SX",
        description:
          err instanceof Error
            ? err.message
            : "Kiểm tra lại xem mã Lệnh SX có bị trùng không.",
      });
    } finally {
      setCreatingOrder(false);
    }
  };

  const depositMemo = `CVN ${project.project_code} COC`;
  const finalMemo = `CVN ${project.project_code} QUYET TOAN`;

  const daysSinceAccept = project.accepted_at
    ? Math.max(
        0,
        Math.floor((Date.now() - new Date(project.accepted_at).getTime()) / 86_400_000)
      )
    : 0;

  return (
    <Modal
      open={Boolean(project)}
      onClose={onClose}
      disableClose={busy}
      ariaLabel={`Điều phối 8 Cổng ${project.project_code}`}
    >
      <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-900 text-amber-400 px-2.5 py-0.5 text-xs font-mono font-black">
                {project.project_code}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${currentMeta.badgeClass}`}
              >
                {currentMeta.label}
              </span>
              {project.deposit_confirmed && (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  ✓ Đã nhận cọc
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1 truncate">
              {project.project_name} — {project.customer_name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {project.site_address || "Chưa có địa chỉ"} • SĐT:{" "}
              {project.customer_phone || "—"} • Hạn giao:{" "}
              {formatDateVN(project.target_delivery_date)}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setDocModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-800 transition-colors"
              title="Mở Biên bản Giao nhận / Nghiệm thu & Ký tay cảm ứng"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Biên bản & Ký tay</span>
            </button>
            {!hideMoney && (
              <button
                type="button"
                onClick={() => void handleCopyCustomerTrackLink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 text-[11px] font-extrabold text-indigo-800 transition-colors"
                title="Copy link theo dõi tiến độ & VietQR gửi Zalo khách hàng"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Link Khách</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:bg-slate-200"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 8-Gate Visual Stepper (Manager/QS/Accountant can click any gate to fast-jump for small/non-survey orders) */}
        <div className="px-5 py-3 border-b border-slate-200 bg-white overflow-x-auto shrink-0 space-y-1.5">
          <div className="flex items-center gap-1.5 min-w-max">
            {PIPELINE_GATES.map((g) => {
              const done = g.step < currentMeta.step || project.current_gate === "CLOSED_PAID";
              const active = g.gate === project.current_gate && project.current_gate !== "CLOSED_PAID";
              const canJump =
                ["MANAGER", "QS", "ACCOUNTANT"].includes(currentProfile.role) &&
                g.gate !== project.current_gate;
              return (
                <button
                  key={g.gate}
                  type="button"
                  disabled={!canJump || busy}
                  onClick={() => {
                    if (!canJump) return;
                    void updateProjectRow(
                      {},
                      `Chuyển nhanh sang ${g.label} (bỏ qua bước không cần thiết)`,
                      `Đơn nhanh / không cần đo đạc — chuyển bởi ${currentProfile.full_name}`,
                      g.gate,
                      [],
                      "",
                      ""
                    );
                  }}
                  title={
                    canJump
                      ? `Bấm để nhảy nhanh sang ${g.label} (dùng cho đơn cắt lẻ / không cần đo)`
                      : g.label
                  }
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold border transition-all ${
                    done
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : active
                      ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  } ${canJump ? "cursor-pointer hover:border-slate-900 hover:text-slate-900" : "cursor-default"}`}
                >
                  {done ? "✓ " : ""}
                  {g.shortLabel}
                </button>
              );
            })}
          </div>
          {["MANAGER", "QS", "ACCOUNTANT"].includes(currentProfile.role) && (
            <div className="text-[10px] font-semibold text-slate-400">
              Mẹo đơn nhỏ / cắt gia công: Quản lý có thể bấm trực tiếp vào bất kỳ Cổng nào ở trên để nhảy nhanh (bỏ qua bước đo đạc hoặc thi công nếu không cần).
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Financial Summary Strip (hidden for SITE_SUPERVISOR) */}
          {!hideMoney ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">
                Giá trị HĐ (có VAT)
              </div>
              <div className="text-sm font-black text-slate-900 tabular-nums mt-0.5">
                {formatVnd(project.contract_value_after_vat)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">
                Đã thu tiền
              </div>
              <div className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">
                {formatVnd(project.paid_amount_vnd)}
              </div>
            </div>
            <div
              className={`rounded-xl border p-3 ${
                remainingDebt > 0 &&
                (project.current_gate === "INSTALLED_ACCEPTED" ||
                  project.current_gate === "AR_COLLECTION")
                  ? "border-rose-300 bg-rose-50"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-500">
                Công nợ còn phải thu
              </div>
              <div
                className={`text-sm font-black tabular-nums mt-0.5 ${
                  remainingDebt > 0 ? "text-rose-700" : "text-emerald-700"
                }`}
              >
                {formatVnd(remainingDebt)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">
                Quy cách sơ bộ
              </div>
              <div className="text-xs font-extrabold text-slate-900 mt-0.5 truncate">
                {project.pet_code_hint || "PET"} {project.thickness_mm}mm •{" "}
                {project.estimated_area_m2}m²
              </div>
            </div>
          </div>
          ) : (
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-teal-900">Quy cách kỹ thuật: </span>
                <strong className="text-slate-900">
                  {project.pet_code_hint || "PET"} {project.thickness_mm}mm •{" "}
                  {project.estimated_area_m2}m²
                </strong>
              </div>
              <span className="rounded-full bg-white border border-teal-200 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                Chế độ Giám sát thi công (Ẩn thông tin tài chính)
              </span>
            </div>
          )}

          {/* Sale AI Warnings (if any) */}
          {Array.isArray(project.sale_ai_warnings) &&
            project.sale_ai_warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-1">
                <div className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Cảnh báo AI Kỹ thuật khi Sale nhập đơn:
                </div>
                {project.sale_ai_warnings.map((w, i) => (
                  <div key={i} className="text-xs text-amber-950">
                    • <strong>[{w.severity}]</strong> {w.message}
                  </div>
                ))}
              </div>
            )}

          {/* CONTEXTUAL ACTIVE GATE PANEL */}
          {!isReadOnly && project.current_gate === "SALE_INTAKE" && (
            <div className="rounded-2xl border-2 border-slate-900 bg-slate-50 p-4 space-y-3">
              <div className="text-sm font-extrabold text-slate-900">
                Cổng 1 → Cổng 2: Điều Giám sát đi Khảo sát đo đạc thực tế
              </div>
              <p className="text-xs text-slate-600">
                Hạng mục: <strong>{project.item_summary || project.project_name}</strong>. Bấm nút bên dưới để chuyển ngay sang bộ phận Thi công đi đo thực tế bằng Phiếu Đo Số chuẩn CVN.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void updateProjectRow(
                    {},
                    "Chuyển đơn sang Khảo sát đo đạc thực tế",
                    "Sale đã chốt đầu vào — yêu cầu đo thực tế công trình",
                    "SITE_SURVEY",
                    ["MANAGER", "QS"],
                    `Cần khảo sát đo đạc: ${project.project_code}`,
                    `${project.project_name} (${project.site_address || "xem địa chỉ"}) — mở Phiếu Đo Số ngay.`
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800"
              >
                <Ruler className="h-4 w-4" />
                Chuyển sang Khảo sát Đo Đạc
              </button>
            </div>
          )}

          {/* GATE 2: STANDARDIZED SITE SURVEY (1 NGÔN NGỮ THI CÔNG <-> KỸ THUẬT) */}
          {!isReadOnly && project.current_gate === "SITE_SURVEY" && (
            <div className="rounded-2xl border-2 border-sky-300 bg-sky-50/40 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-sky-950 flex items-center gap-1.5">
                    <Ruler className="h-4 w-4 text-sky-700" />
                    Cổng 2: Phiếu Khảo Sát Đo Đạc Chuẩn Ngôn Ngữ CVN (Thi công ↔ Kỹ thuật)
                  </div>
                  <p className="text-[11px] text-sky-800">
                    Quy tắc bắt buộc (R11): Chiều cao ĐÃ TÍNH CẢ LEN CHÂN; ghi rõ độ phẳng tường & vướng ổ điện/nẹp inox 8mm để Kỹ thuật vẽ đúng 100%.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setZones((prev) => [
                      ...prev,
                      {
                        zoneName: `Mảng ${prev.length + 1}`,
                        widthMm: 3000,
                        heightMmWithSkirting: 2800,
                        wallFlatness: "OK",
                        installHeightM: 2.8,
                        obstacles: "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-sky-200 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm mảng đo
                </button>
              </div>

              <div className="space-y-2.5">
                {zones.map((z, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-sky-200 bg-white p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs items-end"
                  >
                    <div className="col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500">
                        Tên mảng / phòng
                      </label>
                      <input
                        type="text"
                        value={z.zoneName}
                        onChange={(e) =>
                          setZones((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, zoneName: e.target.value } : x
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Rộng (mm)
                      </label>
                      <input
                        type="number"
                        value={z.widthMm}
                        onChange={(e) =>
                          setZones((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? { ...x, widthMm: Number(e.target.value) }
                                : x
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Cao gồm len (mm)
                      </label>
                      <input
                        type="number"
                        value={z.heightMmWithSkirting}
                        onChange={(e) =>
                          setZones((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    heightMmWithSkirting: Number(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">
                        Tường phẳng?
                      </label>
                      <select
                        value={z.wallFlatness}
                        onChange={(e) =>
                          setZones((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    wallFlatness: e.target.value as "OK" | "UNEVEN",
                                  }
                                : x
                            )
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-bold"
                      >
                        <option value="OK">Đạt (≤2mm/2m)</option>
                        <option value="UNEVEN">Lồi lõm!</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="flex-1">
                        <label className="block text-[10px] font-bold text-slate-500">
                          Cao độ (m)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={z.installHeightM}
                          onChange={(e) =>
                            setZones((p) =>
                              p.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      installHeightM: Number(e.target.value),
                                    }
                                  : x
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-bold tabular-nums"
                        />
                      </div>
                      {zones.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setZones((p) => p.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="col-span-2 sm:col-span-6">
                      <input
                        type="text"
                        value={z.obstacles}
                        onChange={(e) =>
                          setZones((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, obstacles: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Vướng ổ điện, nẹp inox 8mm, hốc TV, đèn, ghi chú giàn giáo..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3 py-2 text-xs font-bold text-sky-900 cursor-pointer hover:bg-sky-50">
                  <Camera className="h-4 w-4" />
                  Chụp ảnh hiện trường ({surveyPhotos.length} ảnh)
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      const url = await uploadPhoto(f, "site-survey");
                      if (url) setSurveyPhotos((prev) => [...prev, url]);
                    }}
                  />
                </label>
                <input
                  type="text"
                  value={surveyNotes}
                  onChange={(e) => setSurveyNotes(e.target.value)}
                  placeholder="Ghi chú chung gửi Kỹ thuật vẽ shop..."
                  className="flex-1 min-w-[200px] rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs"
                />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void updateProjectRow(
                    {
                      survey_data: {
                        zones,
                        photoUrls: surveyPhotos,
                        siteNotes: surveyNotes.trim(),
                      },
                      survey_completed_by: currentProfile.full_name,
                      survey_completed_at: new Date().toISOString(),
                    },
                    `Hoàn tất Khảo sát đo đạc (${zones.length} mảng)`,
                    surveyNotes.trim() || "Đã gửi kích thước chuẩn (gồm len chân) cho Kỹ thuật",
                    project.deposit_confirmed ? "DESIGN_PRODUCTION" : "DEPOSIT_LOCK",
                    project.deposit_confirmed
                      ? ["MANAGER", "QS"]
                      : ["ACCOUNTANT", "MANAGER"],
                    `Đã đo thực tế xong: ${project.project_code}`,
                    `${project.project_name} đã có kích thước chuẩn (${zones.length} mảng). ${
                      project.deposit_confirmed
                        ? "Đã có cọc — Kỹ thuật vẽ shop & cắt ngay!"
                        : "Kế toán xác nhận cọc để mở khóa SX."
                    }`
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-sky-700 hover:bg-sky-800 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                Chốt Phiếu Đo → Chuyển sang Cổng Cọc / Vẽ Shop
              </button>
            </div>
          )}

          {/* GATE 3: DEPOSIT LOCK + VIETQR MB BANK 5531686868 */}
          {project.current_gate === "DEPOSIT_LOCK" && (
            <div className="rounded-2xl border-2 border-violet-300 bg-violet-50/50 p-4 space-y-4">
              <div className="flex flex-col md:flex-row gap-4 items-start">
                <div className="shrink-0 bg-white p-2 rounded-xl border border-violet-200 text-center">
                  <img
                    src={buildMbBankVietQrUrl(depositInput, depositMemo)}
                    alt="VietQR MB Bank tạm ứng"
                    className="w-40 h-40 object-contain mx-auto"
                  />
                  <div className="text-[10px] font-mono font-bold text-violet-900 mt-1">
                    ND: {depositMemo}
                  </div>
                </div>

                <div className="flex-1 space-y-2.5 text-xs">
                  <div className="text-sm font-extrabold text-violet-950 flex items-center gap-1.5">
                    <Banknote className="h-4 w-4 text-violet-700" />
                    Cổng 3: Chốt Cọc bằng VietQR MB Bank (Khớp đúng mã đơn → Mở khóa SX!)
                  </div>
                  <p className="text-violet-900">
                    Gửi mã QR hoặc tin nhắn bên dưới cho khách để tiền về tài khoản <strong>MB Bank 5531686868</strong> hiện đúng mã{" "}
                    <code className="font-mono font-bold bg-white px-1 rounded">
                      {depositMemo}
                    </code>
                    . Kế toán xác nhận xong → chuông tự nổ thẳng sang máy Quản lý SX!
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-violet-800 mb-1">
                        Số tiền cọc thực nhận (VNĐ)
                      </label>
                      <input
                        type="number"
                        step={100000}
                        disabled={!canConfirmFinance}
                        value={depositInput}
                        onChange={(e) => setDepositInput(Number(e.target.value))}
                        className="w-full rounded-xl border border-violet-200 bg-white px-3 py-2 text-sm font-black tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-violet-800 mb-1">
                        Mã GD ngân hàng / Ghi chú Kế toán
                      </label>
                      <input
                        type="text"
                        disabled={!canConfirmFinance}
                        value={depositTxRef}
                        onChange={(e) => setDepositTxRef(e.target.value)}
                        placeholder="VD: FT26354... đã nổi tiền MB"
                        className="w-full rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyZalo("DEPOSIT")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-white px-3.5 py-2 text-xs font-bold text-violet-900 hover:bg-violet-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy gửi Zalo khách
                    </button>

                    {canConfirmFinance && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void updateProjectRow(
                            {
                              deposit_confirmed: true,
                              deposit_confirmed_by: currentProfile.full_name,
                              deposit_confirmed_at: new Date().toISOString(),
                              deposit_tx_ref: depositTxRef.trim() || depositMemo,
                              paid_amount_vnd:
                                Number(project.paid_amount_vnd || 0) +
                                Math.max(0, Math.round(depositInput)),
                            },
                            `Kế toán xác nhận nhận cọc ${formatVnd(
                              depositInput
                            )} → MỞ KHÓA SẢN XUẤT`,
                            depositTxRef.trim() || `Khớp mã CK ${depositMemo}`,
                            "DESIGN_PRODUCTION",
                            ["MANAGER", "QS", "WAREHOUSE"],
                            `💰 Đã nhận cọc — MỞ KHÓA SX: ${project.project_code}`,
                            `KT ${currentProfile.full_name} xác nhận nhận ${formatVnd(
                              depositInput
                            )} cho ${project.project_name}. Kỹ thuật triển khai cắt CNC ngay!`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        ✓ Xác nhận ĐÃ NHẬN CỌC → Mở khóa Sản xuất!
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* GATE 4: DESIGN & PRODUCTION -> SHIPPED TO SITE */}
          {!isReadOnly && project.current_gate === "DESIGN_PRODUCTION" && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/50 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                  <Factory className="h-4 w-4 text-amber-700" />
                  Cổng 4: Liên kết Lệnh SX CNC & Xuất xưởng đi công trình
                </div>
                {canCreateOrder && (
                  <button
                    type="button"
                    onClick={() => setShowQuickOrderForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    {showQuickOrderForm
                      ? "Ẩn form tạo lệnh"
                      : "⚡ Tạo Lệnh SX ngay từ đơn này"}
                  </button>
                )}
              </div>

              {canCreateOrder && showQuickOrderForm && (
                <form
                  onSubmit={handleCreateOrderFromPipeline}
                  className="rounded-xl border border-indigo-200 bg-white p-3.5 space-y-3 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-indigo-950">
                      Tạo nhanh Lệnh Sản Xuất (tự nối vào {project.project_code} & đẩy Kế toán duyệt kho)
                    </div>
                    {matchedQuickStock ? (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          matchedQuickStock.stock_sheets >= quickSheets
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                        }`}
                      >
                        Tồn kho: {matchedQuickStock.stock_sheets} tấm
                        {matchedQuickStock.rack_location
                          ? ` • ${matchedQuickStock.rack_location}`
                          : ""}
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        Chưa thấy mã này trong tồn kho
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Mã Lệnh SX *
                      </label>
                      <input
                        type="text"
                        required
                        value={quickOrderCode}
                        onChange={(e) => setQuickOrderCode(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono uppercase font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Mã tấm PET *
                      </label>
                      <input
                        type="text"
                        required
                        list="pipeline-pet-codes"
                        value={quickPetCode}
                        onChange={(e) => setQuickPetCode(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono uppercase font-bold"
                      />
                      <datalist id="pipeline-pet-codes">
                        {Array.from(new Set(inventory.map((i) => i.pet_code))).map(
                          (code) => (
                            <option key={code} value={code} />
                          )
                        )}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Độ dày (mm)
                      </label>
                      <select
                        value={quickThickness}
                        onChange={(e) => setQuickThickness(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-bold"
                      >
                        <option value={9}>9 mm</option>
                        <option value={12}>12 mm</option>
                        <option value={18}>18 mm</option>
                        <option value={27}>27 mm</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Số tấm *
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={quickSheets}
                        onChange={(e) => setQuickSheets(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Hạn giao CNC
                      </label>
                      <input
                        type="date"
                        value={quickDueDate}
                        onChange={(e) => setQuickDueDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={quickCadLink}
                      onChange={(e) => setQuickCadLink(e.target.value)}
                      placeholder="Link bản vẽ CAD / DXF (tùy chọn)..."
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={creatingOrder || busy}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-4 py-1.5 text-xs font-extrabold text-white disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {creatingOrder ? "Đang tạo lệnh..." : "Tạo & Đẩy sang Kế toán"}
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={linkedCodesInput}
                  onChange={(e) => setLinkedCodesInput(e.target.value)}
                  placeholder="Nhập mã Lệnh SX liên kết (VD: LSX-1033, LSX-1034)..."
                  className="flex-1 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-mono uppercase font-bold"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void updateProjectRow(
                      { linked_order_codes: linkedCodesInput.trim().toUpperCase() },
                      "Gắn mã Lệnh SX vào hồ sơ điều phối",
                      linkedCodesInput.trim().toUpperCase(),
                      "DESIGN_PRODUCTION",
                      [],
                      "",
                      ""
                    )
                  }
                  className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  Lưu mã LSX
                </button>
              </div>

              {linkedOrderList.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white divide-y divide-slate-100">
                  {linkedOrderList.map((o) => (
                    <div
                      key={o.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-extrabold text-slate-900">
                          {o.order_code}
                        </span>{" "}
                        • {o.pet_code} ({o.thickness_mm}mm) × {o.planned_sheets} tấm
                      </div>
                      <OrderStatusBadge status={o.status} />
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-amber-200 space-y-2.5">
                <div className="text-xs font-bold text-amber-950">
                  Khi xưởng cắt CNC xong & lên xe giao công trình:
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={shippingNote}
                    onChange={(e) => setShippingNote(e.target.value)}
                    placeholder="Ghi chú xe giao / tài xế / số kiện hàng..."
                    className="flex-1 min-w-[200px] rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs"
                  />
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 cursor-pointer">
                    <Camera className="h-4 w-4" />
                    {shippingPhotoUrl ? "Đã có ảnh giao" : "Ảnh xếp xe"}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        const url = await uploadPhoto(f, "shipping");
                        if (url) setShippingPhotoUrl(url);
                      }}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void updateProjectRow(
                      {
                        linked_order_codes: linkedCodesInput.trim().toUpperCase(),
                        shipped_by: currentProfile.full_name,
                        shipped_at: new Date().toISOString(),
                        shipping_note: shippingNote.trim(),
                        shipping_photo_url: shippingPhotoUrl,
                      },
                      "Đã xuất xưởng giao hàng lên công trình",
                      shippingNote.trim() || "Đã giao đủ kiện hàng lên công trình",
                      "SHIPPED_TO_SITE",
                      ["ACCOUNTANT", "MANAGER"],
                      `🚚 Đã xuất xưởng giao CT: ${project.project_code}`,
                      `${project.project_name} đã lên xe giao công trình. Kế toán ghi sổ & Thi công điều đội lắp!`
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white"
                >
                  <Truck className="h-4 w-4" />
                  Xác nhận Đã Xuất Xưởng đi Công trình (Báo KT & Thi công)
                </button>
              </div>
            </div>
          )}

          {/* GATE 5: SHIPPED -> INSTALLED & ACCEPTED (TRIGGERS DEBT COLLECTION BELL!) */}
          {!isReadOnly && project.current_gate === "SHIPPED_TO_SITE" && (
            <div className="rounded-2xl border-2 border-teal-300 bg-teal-50/50 p-4 space-y-3">
              <div className="text-sm font-extrabold text-teal-950">
                Cổng 5 → Cổng 6: Xác nhận Hoàn tất Thi công & Nghiệm thu Công trình
              </div>
              <p className="text-xs text-teal-900">
                Ngay khi bấm nút bên dưới, chuông sẽ tự nổ thẳng lên điện thoại <strong>Kế toán, Sale & Giám đốc</strong> để xuất hóa đơn & thu tiền đợt cuối (không bao giờ bị quên công nợ!).
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={acceptanceNote}
                  onChange={(e) => setAcceptanceNote(e.target.value)}
                  placeholder="Ghi chú nghiệm thu (VD: Khách đã ký BB nghiệm thu, không phát sinh lỗi)..."
                  className="flex-1 min-w-[200px] rounded-xl border border-teal-200 bg-white px-3 py-2 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-teal-900 cursor-pointer">
                  <Camera className="h-4 w-4" />
                  {acceptancePhotoUrl ? "✓ Đã có ảnh nghiệm thu" : "Chụp ảnh nghiệm thu / BB ký"}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      const url = await uploadPhoto(f, "acceptance");
                      if (url) setAcceptancePhotoUrl(url);
                    }}
                  />
                </label>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void updateProjectRow(
                    {
                      accepted_by: currentProfile.full_name,
                      accepted_at: new Date().toISOString(),
                      acceptance_note: acceptanceNote.trim(),
                      acceptance_photo_url: acceptancePhotoUrl,
                    },
                    "Hoàn tất thi công & Nghiệm thu công trình",
                    acceptanceNote.trim() || "Đã nghiệm thu — kích hoạt đồng hồ thu hồi công nợ!",
                    remainingDebt > 0 ? "AR_COLLECTION" : "CLOSED_PAID",
                    ["ACCOUNTANT", "MANAGER", "GM"],
                    `🔔 ĐÃ NGHIỆM THU — CẦN THU TIỀN: ${project.project_code}`,
                    `${project.project_name} đã thi công xong! Công nợ cần thu: ${formatVnd(
                      remainingDebt
                    )}. Kế toán & Sale gửi ĐNTT ngay!`
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                ✓ Hoàn tất Thi công & Nghiệm thu → Bật Chuông Thu Nợ!
              </button>
            </div>
          )}

          {/* GATE 6 & 7: AR COLLECTION CENTER (ANTI-FORGOTTEN DEBT) */}
          {(project.current_gate === "INSTALLED_ACCEPTED" ||
            project.current_gate === "AR_COLLECTION") && (
            <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/50 p-4 space-y-4">
              <div className="flex flex-col md:flex-row gap-4 items-start">
                <div className="shrink-0 bg-white p-2 rounded-xl border border-rose-200 text-center">
                  <img
                    src={buildMbBankVietQrUrl(remainingDebt, finalMemo)}
                    alt="VietQR MB Bank quyết toán"
                    className="w-40 h-40 object-contain mx-auto"
                  />
                  <div className="text-[10px] font-mono font-bold text-rose-900 mt-1">
                    ND: {finalMemo}
                  </div>
                </div>

                <div className="flex-1 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-extrabold text-rose-950 flex items-center gap-1.5">
                      <Banknote className="h-4 w-4 text-rose-600" />
                      Cổng 7: Thu Hồi Công Nợ Đợt Cuối (Đã nghiệm thu {daysSinceAccept} ngày)
                    </div>
                    <span className="rounded-full bg-rose-600 text-white px-2.5 py-0.5 text-[11px] font-extrabold">
                      Còn thu: {formatVnd(remainingDebt)}
                    </span>
                  </div>

                  <p className="text-rose-900">
                    Copy tin nhắn ĐNTT chuẩn kèm mã VietQR gửi ngay cho khách. Khi tiền về tài khoản <strong>MB Bank 5531686868</strong>, Kế toán bấm ghi nhận để đóng hồ sơ!
                  </p>

                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-48">
                      <label className="block text-[10px] font-bold text-rose-800 mb-1">
                        Số tiền mới thu thêm (VNĐ)
                      </label>
                      <input
                        type="number"
                        step={100000}
                        disabled={!canConfirmFinance}
                        value={collectAmount}
                        onChange={(e) => setCollectAmount(Number(e.target.value))}
                        className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-black tabular-nums"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyZalo("FINAL")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2.5 text-xs font-bold text-rose-900 hover:bg-rose-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy ĐNTT gửi Zalo khách
                    </button>

                    {canConfirmFinance && (
                      <button
                        type="button"
                        disabled={busy || collectAmount <= 0}
                        onClick={() => {
                          const newPaid =
                            Number(project.paid_amount_vnd || 0) +
                            Math.max(0, Math.round(collectAmount));
                          const isFullyPaid =
                            newPaid >= Number(project.contract_value_after_vat || 0);
                          void updateProjectRow(
                            {
                              paid_amount_vnd: newPaid,
                              closed_at: isFullyPaid ? new Date().toISOString() : null,
                            },
                            isFullyPaid
                              ? `Đã thu đủ ${formatVnd(collectAmount)} — ĐÓNG HỒ SƠ QUYẾT TOÁN`
                              : `Ghi nhận thu thêm ${formatVnd(collectAmount)}`,
                            `Tổng đã thu: ${formatVnd(newPaid)} / ${formatVnd(
                              project.contract_value_after_vat
                            )}`,
                            isFullyPaid ? "CLOSED_PAID" : "AR_COLLECTION",
                            isFullyPaid ? ["GM", "MANAGER"] : [],
                            `✅ Đã thu đủ công nợ: ${project.project_code}`,
                            `${project.project_name} đã quyết toán & thu đủ ${formatVnd(
                              newPaid
                            )}.`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Ghi nhận đã thu tiền
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Recorded Survey Summary (Always visible to Tech/Install once surveyed) */}
          {Array.isArray(project.survey_data?.zones) &&
            project.survey_data.zones.length > 0 &&
            project.current_gate !== "SITE_SURVEY" && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <div className="font-extrabold text-slate-900">
                  📐 Phiếu Đo Thực Tế ({project.survey_completed_by || "Thi công"} •{" "}
                  {formatDateTimeVN(project.survey_completed_at)})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {project.survey_data.zones.map((z, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-white border border-slate-200 p-2.5"
                    >
                      <div className="font-bold text-slate-900">
                        {z.zoneName}: {z.widthMm} × {z.heightMmWithSkirting} mm (gồm len)
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Cao độ: {z.installHeightM}m • Tường:{" "}
                        {z.wallFlatness === "OK" ? "Phẳng đạt" : "⚠ Lồi lõm"}
                        {z.obstacles ? ` • ${z.obstacles}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
                {Array.isArray(project.survey_data.photoUrls) &&
                  project.survey_data.photoUrls.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {project.survey_data.photoUrls.map((url, idx) => {
                        const safe = safeExternalUrl(url);
                        if (!safe) return null;
                        return (
                          <a key={idx} href={safe} target="_blank" rel="noreferrer">
                            <img
                              src={safe}
                              alt={`Ảnh khảo sát ${idx + 1}`}
                              className="h-16 w-24 object-cover rounded-lg border border-slate-200"
                            />
                          </a>
                        );
                      })}
                    </div>
                  )}
              </div>
            )}

          {/* Timeline Logs */}
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-500">
              Nhật ký chuyển cổng điện tử (Không còn cãi nhau trên Zalo)
            </div>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
              {(Array.isArray(project.timeline_logs)
                ? project.timeline_logs
                : []
              ).map((log, i) => (
                <div
                  key={i}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                >
                  <div>
                    <span className="font-extrabold text-slate-900">
                      {log.action}
                    </span>
                    {log.note && (
                      <span className="text-slate-500"> — {log.note}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 shrink-0">
                    {log.actor_name} • {formatDateTimeVN(log.at)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <AcceptanceDocumentModal
        open={docModalOpen}
        project={project}
        docType={
          project.current_gate === "SHIPPED_TO_SITE" ||
          project.current_gate === "INSTALLED_ACCEPTED" ||
          project.current_gate === "AR_COLLECTION" ||
          project.current_gate === "CLOSED_PAID"
            ? "ACCEPTANCE"
            : "DELIVERY"
        }
        existingSignatureUrl={
          (project.survey_data as Record<string, unknown> | undefined)
            ?.acceptanceSignatureUrl as string | undefined
        }
        signerNameDefault={
          ((project.survey_data as Record<string, unknown> | undefined)
            ?.acceptanceSignerName as string | undefined) || project.customer_name
        }
        onSaveSignature={
          !isReadOnly
            ? async (signatureDataUrl, signerName) => {
                const nextSurveyData = {
                  ...(project.survey_data ?? {}),
                  acceptanceSignatureUrl: signatureDataUrl,
                  acceptanceSignerName: signerName,
                  acceptanceSignedAt: new Date().toISOString(),
                };
                await updateProjectRow(
                  { survey_data: nextSurveyData },
                  `Khách hàng ${signerName} đã ký tay điện tử Biên bản Nghiệm thu`,
                  "Đã lưu chữ ký điện tử vào hồ sơ",
                  project.current_gate,
                  ["ACCOUNTANT", "MANAGER"],
                  `✍️ Đã ký Biên bản Nghiệm thu: ${project.project_code}`,
                  `${signerName} vừa ký xác nhận biên bản công trình ${project.project_name}.`
                );
              }
            : undefined
        }
        onClose={() => setDocModalOpen(false)}
      />
    </Modal>
  );
}
