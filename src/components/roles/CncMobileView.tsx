"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Eye,
  MapPin,
  Minus,
  Play,
  Plus,
  QrCode,
  ShieldCheck,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { RackSpotlightModal } from "@/components/inventory/RackSpotlightModal";
import { OrderQrLabelModal } from "@/components/orders/OrderQrLabelModal";
import { QcPreCutModal } from "@/components/workshop/QcPreCutModal";
import { OverdueBadge } from "@/components/orders/OrderStatusBadge";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { OrderCardSkeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import {
  DEFECT_CATEGORY_LABELS,
  formatDateTimeVN,
  formatDateVN,
  safeExternalUrl,
  type DefectCategory,
  type ProductionOrder,
} from "@/lib/types";

const DEFECT_OPTIONS: DefectCategory[] = [
  "PERSONAL_TECH", // L1
  "PERSONAL_CNC", // L2
  "SYSTEM_MACHINE", // L3
  "MATERIAL_DEFECT", // VT
  "PERSONAL_WAREHOUSE", // KHO
  "OTHER",
];

export function CncMobileView() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const {
    currentProfile,
    profileMap,
    orders,
    inventory,
    loading,
    upsertOrderLocal,
    refreshAll,
  } = useWorkspace();
  const { showToast } = useToast();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [completingOrder, setCompletingOrder] =
    useState<ProductionOrder | null>(null);
  const [actualSheets, setActualSheets] = useState<number>(0);
  const [defectSheets, setDefectSheets] = useState<number>(0);
  const [defectCategory, setDefectCategory] =
    useState<DefectCategory>("PERSONAL_CNC");
  const [defectNote, setDefectNote] = useState("");
  const [defectPhotoFile, setDefectPhotoFile] = useState<File | null>(null);
  // QC-2 Post-Cut 3-check state inside Complete modal
  const [qc2DimOk, setQc2DimOk] = useState(true);
  const [qc2CountLabelOk, setQc2CountLabelOk] = useState(true);
  const [qc2PackedOk, setQc2PackedOk] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [qrOrder, setQrOrder] = useState<ProductionOrder | null>(null);
  const [qcPreCutOrder, setQcPreCutOrder] = useState<ProductionOrder | null>(null);
  const [spotlightTarget, setSpotlightTarget] = useState<{
    rackLocation: string;
    petCode: string;
    thicknessMm: number;
    batchLot: string;
  } | null>(null);

  const pendingCnc = useMemo(
    () => orders.filter((o) => o.status === "PENDING_CNC"),
    [orders]
  );

  const recentCompleted = useMemo(
    () => orders.filter((o) => o.status === "COMPLETED").slice(0, 10),
    [orders]
  );

  const getInventoryMeta = (petCode: string, thickness: number) => {
    const item = inventory.find(
      (i) => i.pet_code === petCode && i.thickness_mm === thickness
    );
    return {
      colorName: item?.color_name || "",
      rackLocation: item?.rack_location || "",
      batchLot: item?.batch_lot || "",
    };
  };

  const handleConfirmReceive = async (order: ProductionOrder) => {
    setBusyId(order.id);
    try {
      const { data, error } = await supabase.rpc("confirm_cnc_receive", {
        p_order_id: order.id,
        p_note: null,
      });

      if (error) throw error;
      if (data) upsertOrderLocal(data as ProductionOrder);

      void notifyTelegram({
        event: "CNC_RECEIVED",
        orderCode: order.order_code,
        projectName: order.project_name,
        petCode: order.pet_code,
        thicknessMm: order.thickness_mm,
        plannedSheets: order.planned_sheets,
        actorName: currentProfile.full_name,
      });

      showToast({
        type: "success",
        title: `Đã xác nhận nhận vật tư ${order.order_code}`,
        description: "Hệ thống đã ghi nhận tên bạn & thời điểm bắt đầu cắt CNC.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thể xác nhận nhận hàng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const openCompleteModal = (order: ProductionOrder) => {
    setCompletingOrder(order);
    setActualSheets(order.planned_sheets);
    setDefectSheets(0);
    setDefectCategory("PERSONAL_CNC");
    setDefectNote("");
    setDefectPhotoFile(null);
    setQc2DimOk(true);
    setQc2CountLabelOk(true);
    setQc2PackedOk(true);
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingOrder) return;

    if (actualSheets < 0) {
      showToast({
        type: "warning",
        title: "Số tấm thực tế không hợp lệ",
      });
      return;
    }

    if (defectSheets < 0 || defectSheets > actualSheets) {
      showToast({
        type: "warning",
        title: "Số tấm lỗi không hợp lệ",
        description: "Số tấm lỗi không được lớn hơn tổng số tấm thực tế đã dùng.",
      });
      return;
    }

    if (defectSheets > 0 && !defectNote.trim()) {
      showToast({
        type: "warning",
        title: "Vui lòng mô tả ngắn nguyên nhân lỗi",
        description: "Dữ liệu này giúp phân biệt lỗi cá nhân / máy móc / vật tư.",
      });
      return;
    }

    setBusyId(completingOrder.id);
    try {
      const finalCategory: DefectCategory =
        defectSheets === 0 ? "NONE" : defectCategory;

      // Upload QC defect photo if attached (non-blocking fallback)
      let defectPhotoUrl: string | null = null;
      if (defectSheets > 0 && defectPhotoFile) {
        try {
          const ext = (defectPhotoFile.name.split(".").pop() || "jpg").replace(
            /[^a-zA-Z0-9]/g,
            ""
          );
          const path = `qc-defects/${completingOrder.order_code}-${Date.now()}.${ext}`;
          const { error: upErr } = await supabase.storage
            .from("handover-photos")
            .upload(path, defectPhotoFile, { upsert: true });
          if (!upErr) {
            const { data: pub } = supabase.storage
              .from("handover-photos")
              .getPublicUrl(path);
            defectPhotoUrl = pub.publicUrl || null;
          }
        } catch {
          // Bỏ qua nếu bucket chưa bật, không chặn chốt lệnh
        }
      }

      const rpcPayload: Record<string, unknown> = {
        p_order_id: completingOrder.id,
        p_actual_sheets: actualSheets,
        p_defect_sheets: defectSheets,
        p_defect_category: finalCategory,
        p_defect_note: defectNote.trim() || null,
      };
      if (defectPhotoUrl) {
        rpcPayload.p_defect_photo_url = defectPhotoUrl;
      }

      let { data, error } = await supabase.rpc("complete_cnc_order", rpcPayload);
      // Fallback if DB hasn't run v3 SQL yet (5-arg signature)
      if (error && defectPhotoUrl && error.message.includes("p_defect_photo_url")) {
        delete rpcPayload.p_defect_photo_url;
        const retry = await supabase.rpc("complete_cnc_order", rpcPayload);
        data = retry.data;
        error = retry.error;
      }

      if (error) throw error;
      let latestOrder = data as ProductionOrder | null;

      // Save QC-2 Post-Cut gate proof (non-blocking if v4 SQL not yet run)
      try {
        const { data: qcData } = await supabase.rpc("save_order_qc_gate", {
          p_order_id: completingOrder.id,
          p_gate: "POST_CUT",
          p_payload: {
            passed: qc2DimOk && qc2CountLabelOk && qc2PackedOk,
            dimension_ok: qc2DimOk,
            count_and_label_ok: qc2CountLabelOk,
            packed_qr_ok: qc2PackedOk,
          },
        });
        if (qcData) latestOrder = qcData as ProductionOrder;
      } catch {
        // non-blocking
      }

      if (latestOrder) upsertOrderLocal(latestOrder);
      void refreshAll();

      void notifyTelegram({
        event: "CNC_COMPLETED",
        orderCode: completingOrder.order_code,
        projectName: completingOrder.project_name,
        petCode: completingOrder.pet_code,
        thicknessMm: completingOrder.thickness_mm,
        plannedSheets: completingOrder.planned_sheets,
        actualSheets,
        defectSheets,
        actorName: currentProfile.full_name,
        note:
          defectSheets > 0
            ? `${DEFECT_CATEGORY_LABELS[finalCategory]}${
                defectNote.trim() ? `: ${defectNote.trim()}` : ""
              }`
            : null,
      });

      // Tự động đồng bộ tiến độ CNC -> Đường ống 8 Cổng (báo xếp xe khi cắt xong 100%)
      void fetch("/api/automation/order-completed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderCode: completingOrder.order_code,
          contractCode: completingOrder.contract_code || "",
          projectName: completingOrder.project_name,
        }),
      }).catch(() => {});

      showToast({
        type: "success",
        title: `Hoàn thành cắt CNC: ${completingOrder.order_code}`,
        description: "Hệ thống đã tự cân đối tồn kho và chốt lệnh COMPLETED.",
      });
      setCompletingOrder(null);
    } catch (err) {
      showToast({
        type: "error",
        title: "Chốt hoàn thành thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const diffPreview = completingOrder
    ? actualSheets - completingOrder.planned_sheets
    : 0;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Clean Minimalist CNC Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
              <Cpu className="h-3.5 w-3.5" />
              Bảng điều hành máy CNC
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1.5 tracking-tight">
              Lệnh cần cắt CNC: {pendingCnc.length} đơn
            </h1>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-sky-50 border border-sky-200/80 text-sky-600 flex items-center justify-center shrink-0">
            <Cpu className="h-6 w-6" />
          </div>
        </div>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* Pending CNC Orders */}
      {loading && orders.length === 0 ? (
        <OrderCardSkeleton count={2} />
      ) : pendingCnc.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
          <div className="text-lg font-extrabold text-slate-800">
            Máy CNC đang trống việc!
          </div>
          <p className="text-sm text-slate-500">
            Khi Thủ kho bấm giao hàng cho CNC, lệnh mới sẽ tự hiện lên ngay tại đây.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingCnc.map((order) => {
            const { colorName, rackLocation, batchLot } = getInventoryMeta(
              order.pet_code,
              order.thickness_mm
            );
            const hasReceived = Boolean(order.cnc_received_at);
            const operatorName = order.cnc_operator_id
              ? profileMap[order.cnc_operator_id]?.full_name || "Thợ CNC"
              : null;
            const isBusy = busyId === order.id;
            const safeCad = safeExternalUrl(order.cad_link);
            const safePhoto = safeExternalUrl(order.warehouse_photo_url);

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-extrabold text-slate-900">
                        {order.order_code}
                      </span>
                      <OverdueBadge order={order} />
                    </div>
                    <p className="text-sm font-bold text-slate-700 mt-0.5 break-words">
                      {order.project_name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hạn giao: {formatDateVN(order.due_date)} • Kho giao lúc:{" "}
                      {formatDateTimeVN(order.warehouse_confirmed_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuditOrder(order)}
                    className="h-12 w-12 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 flex items-center justify-center shrink-0"
                    aria-label={`Xem chi tiết lệnh ${order.order_code}`}
                  >
                    <Eye className="h-5 w-5" />
                  </button>
                </div>

                {/* Spec Banner */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 text-white p-3.5 items-center">
                  <div className="col-span-2 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Vật tư cần cắt
                    </div>
                    <div className="text-lg sm:text-2xl font-extrabold mt-0.5 break-words">
                      {order.pet_code} • {order.thickness_mm}mm
                    </div>
                    {colorName && (
                      <div className="text-xs text-sky-300 font-semibold mt-0.5 truncate">
                        {colorName}
                      </div>
                    )}
                    {(rackLocation || batchLot) && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {rackLocation && (
                          <button
                            type="button"
                            onClick={() =>
                              setSpotlightTarget({
                                rackLocation,
                                petCode: order.pet_code,
                                thicknessMm: order.thickness_mm,
                                batchLot,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-400/25 hover:bg-sky-400/40 border border-sky-400/60 px-2.5 py-1 text-[11px] font-extrabold text-sky-200 transition-colors"
                          >
                            <MapPin className="h-3 w-3 shrink-0" />
                            {rackLocation} • Xem Sơ đồ CAD
                          </button>
                        )}
                        {batchLot && (
                          <span className="inline-flex items-center rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-mono font-bold text-slate-200">
                            Lô: {batchLot}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right border-l border-slate-700 pl-3">
                    <div className="text-[11px] font-semibold uppercase text-slate-400">
                      Số tấm
                    </div>
                    <div className="text-3xl font-extrabold text-sky-400 leading-none mt-1 tabular-nums">
                      {order.planned_sheets}
                    </div>
                    <div className="text-[11px] text-slate-300 font-semibold">
                      tấm
                    </div>
                  </div>
                </div>

                {order.notes && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-950">
                    <strong>Chú thích kỹ thuật:</strong> {order.notes}
                  </div>
                )}

                {safePhoto && (
                  <a
                    href={safePhoto}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={safePhoto}
                      alt={`Ảnh kho giao ${order.order_code}`}
                      className="w-full h-36 object-cover"
                    />
                  </a>
                )}

                {/* QC-1 Pre-Cut Button (AI Vision Color & Surface Check) */}
                <button
                  type="button"
                  onClick={() => setQcPreCutOrder(order)}
                  className={`w-full min-h-[50px] rounded-2xl border-2 px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm font-extrabold transition-colors ${
                    order.qc_pre_cut?.passed
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : order.qc_pre_cut && !order.qc_pre_cut.passed
                      ? "border-rose-300 bg-rose-50 text-rose-800"
                      : "border-indigo-200 bg-indigo-50/70 text-indigo-900 hover:bg-indigo-100/70"
                  }`}
                >
                  <span className="inline-flex items-center gap-2 text-left">
                    <ShieldCheck className="h-5 w-5 shrink-0" />
                    {order.qc_pre_cut?.passed
                      ? "✓ QC-1 Trước cắt: ĐẠT (Đã soi lô màu & bề mặt)"
                      : order.qc_pre_cut && !order.qc_pre_cut.passed
                      ? "⚠ QC-1 Cảnh báo tấm lỗi — Bấm xem / kiểm lại"
                      : "QC-1 Trước cắt: Chụp ảnh để AI soi lệch màu & vết dơ"}
                  </span>
                  <span className="text-[11px] underline shrink-0">
                    {order.qc_pre_cut ? "Xem lại" : "Kiểm ngay"}
                  </span>
                </button>

                {/* CAD Link Button */}
                {safeCad ? (
                  <a
                    href={safeCad}
                    target="_blank"
                    rel="noreferrer"
                    className="touch-btn w-full min-h-[52px] rounded-2xl border-2 border-slate-900 bg-slate-50 hover:bg-slate-100 text-slate-900 font-extrabold text-base flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="h-5 w-5" />
                    MỞ FILE CAD / DXF FINAL
                  </a>
                ) : (
                  <div className="rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-medium text-slate-500 text-center">
                    Chưa gắn link file CAD trên đơn này
                  </div>
                )}

                {/* Stage 1 vs Stage 2 */}
                {!hasReceived ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleConfirmReceive(order)}
                    className="touch-btn w-full min-h-[58px] rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-base shadow-lg shadow-sky-600/20 flex items-center justify-center gap-2.5 disabled:opacity-60"
                  >
                    <Play className="h-5 w-5" />
                    {isBusy
                      ? "ĐANG XÁC NHẬN..."
                      : "XÁC NHẬN NHẬN ĐỦ PET & BẮT ĐẦU CẮT"}
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-800 flex items-center justify-between gap-2">
                      <span>
                        Người đứng máy: <strong>{operatorName}</strong>
                      </span>
                      <span className="text-xs">
                        Nhận lúc {formatDateTimeVN(order.cnc_received_at)}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openCompleteModal(order)}
                      className="touch-btn w-full min-h-[58px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2.5 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-6 w-6" />
                      NHẬP KẾT QUẢ & HOÀN THÀNH CẮT CNC
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible Completed History */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <span>Đã cắt hoàn thành gần đây ({recentCompleted.length})</span>
          {showHistory ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>

        {showHistory && (
          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {recentCompleted.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 text-center">
                Chưa có lệnh nào hoàn thành.
              </p>
            ) : (
              recentCompleted.map((order) => (
                <div
                  key={order.id}
                  className="px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {order.order_code} — Thực dùng: {order.actual_sheets} tấm
                      {order.defect_sheets > 0 && (
                        <span className="text-rose-600 ml-1.5">
                          (Lỗi: {order.defect_sheets})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      Xong lúc: {formatDateTimeVN(order.cnc_completed_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setQrOrder(order)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Tem QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuditOrder(order)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      Xem
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Touch-friendly Completion Modal */}
      <Modal
        open={Boolean(completingOrder)}
        onClose={() => setCompletingOrder(null)}
        disableClose={Boolean(completingOrder && busyId === completingOrder.id)}
        ariaLabel="Chốt kết quả cắt CNC"
      >
        {completingOrder && (
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Chốt kết quả cắt: {completingOrder.order_code}
                </h3>
                <p className="text-xs text-slate-500">
                  {completingOrder.pet_code} ({completingOrder.thickness_mm}mm) — Kế hoạch:{" "}
                  <strong className="text-slate-900">{completingOrder.planned_sheets} tấm</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompletingOrder(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleCompleteSubmit}
              className="p-5 space-y-5 max-h-[82vh] overflow-y-auto"
            >
              {/* Actual Sheets Stepper */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  1. Tổng số tấm PET thực tế đã dùng (gồm cả tấm lỗi nếu có)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(1, actualSheets - 1);
                      setActualSheets(next);
                      setDefectSheets((d) => Math.min(d, next));
                    }}
                    className="h-14 w-14 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-800 active:scale-95"
                    aria-label="Giảm 1 tấm thực tế"
                  >
                    <Minus className="h-6 w-6" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    required
                    value={actualSheets}
                    onChange={(e) => {
                      const next = Math.max(1, Math.round(Number(e.target.value) || 1));
                      setActualSheets(next);
                      setDefectSheets((d) => Math.min(d, next));
                    }}
                    className="flex-1 h-14 rounded-2xl border border-slate-200 text-center text-2xl font-extrabold text-slate-900 focus:border-slate-900 focus:outline-none tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setActualSheets((v) => v + 1)}
                    className="h-14 w-14 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-800 active:scale-95"
                    aria-label="Tăng 1 tấm thực tế"
                  >
                    <Plus className="h-6 w-6" />
                  </button>
                </div>

                {/* Live Stock Reconciliation Preview */}
                <div
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold border ${
                    diffPreview === 0
                      ? "bg-slate-50 text-slate-700 border-slate-200"
                      : diffPreview < 0
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-amber-50 text-amber-900 border-amber-300"
                  }`}
                >
                  {diffPreview === 0 &&
                    "✓ Khớp đúng số tấm kế hoạch — Không thay đổi thêm tồn kho."}
                  {diffPreview < 0 &&
                    `✓ Dùng ít hơn kế hoạch — Hệ thống tự động HOÀN LẠI KHO +${Math.abs(
                      diffPreview
                    )} tấm nguyên.`}
                  {diffPreview > 0 &&
                    `⚠ Dùng nhiều hơn kế hoạch — Hệ thống tự động TRỪ THÊM KHO ${diffPreview} tấm.`}
                </div>
              </div>

              {/* Defect Sheets Stepper */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  2. Số tấm lỗi / hư hỏng (nếu có)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDefectSheets((v) => Math.max(0, v - 1))}
                    className="h-14 w-14 rounded-2xl border-2 border-slate-300 bg-slate-100 flex items-center justify-center text-slate-800 active:scale-95"
                    aria-label="Giảm 1 tấm lỗi"
                  >
                    <Minus className="h-6 w-6" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={actualSheets}
                    value={defectSheets}
                    onChange={(e) =>
                      setDefectSheets(Math.max(0, Number(e.target.value)))
                    }
                    className={`flex-1 h-14 rounded-2xl border-2 text-center text-2xl font-extrabold focus:outline-none ${
                      defectSheets > 0
                        ? "border-rose-400 text-rose-700 bg-rose-50/40"
                        : "border-slate-300 text-slate-900"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDefectSheets((v) => Math.min(actualSheets, v + 1))
                    }
                    className="h-14 w-14 rounded-2xl border-2 border-slate-300 bg-slate-100 flex items-center justify-center text-slate-800 active:scale-95"
                    aria-label="Tăng 1 tấm lỗi"
                  >
                    <Plus className="h-6 w-6" />
                  </button>
                </div>
              </div>

              {/* Defect Attribution (Required when defectSheets > 0) */}
              {defectSheets > 0 && (
                <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-rose-800">
                    <AlertTriangle className="h-4 w-4" />
                    Phân loại nguyên nhân lỗi (để không quy trách nhiệm nhầm)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {DEFECT_OPTIONS.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setDefectCategory(cat)}
                        className={`min-h-[48px] text-left rounded-xl border px-3 py-2.5 text-xs font-bold transition-all ${
                          defectCategory === cat
                            ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                            : "border-rose-200 bg-white text-slate-800 hover:border-rose-400"
                        }`}
                      >
                        {DEFECT_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={2}
                    required
                    value={defectNote}
                    onChange={(e) => setDefectNote(e.target.value)}
                    placeholder="Ghi rõ nguyên nhân (VD: L1 sai kích thước bản vẽ / L2 trượt chân không / L3 báo AL20.3...)"
                    className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-rose-600 focus:outline-none"
                  />

                  <label className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-rose-300 bg-white px-3 py-2.5 cursor-pointer hover:bg-rose-50/40">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-rose-800">
                      <Camera className="h-4 w-4 shrink-0" />
                      {defectPhotoFile
                        ? `Đã chọn ảnh: ${defectPhotoFile.name}`
                        : "Chụp ảnh tấm lỗi QC (tùy chọn, giúp minh bạch trách nhiệm)"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) =>
                        setDefectPhotoFile(e.target.files?.[0] ?? null)
                      }
                    />
                  </label>
                </div>
              )}

              {/* QC-2 Post-Cut Compact 3-Check */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  3. QC-2 Sau cắt CNC (Chặn hàng lỗi/thiếu ra công trình)
                </div>
                {(
                  [
                    [qc2DimOk, setQc2DimOk, "Đo kiểm kích thước đạt ±0,5mm & đúng góc dao V"],
                    [qc2CountLabelOk, setQc2CountLabelOk, "Đủ số lượng chi tiết & đã ghi bút lông mã tấm mặt sau"],
                    [qc2PackedOk, setQc2PackedOk, "Đã xếp kiện chống va đập, sẵn sàng dán Tem QR"],
                  ] as const
                ).map(([checked, setter, label], idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setter(!checked)}
                    className={`w-full min-h-[42px] flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-bold transition-colors ${
                      checked
                        ? "border-emerald-300 bg-white text-emerald-950"
                        : "border-slate-200 bg-white/60 text-slate-600"
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded flex items-center justify-center shrink-0 text-[10px] border ${
                        checked
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "border-slate-300 bg-white"
                      }`}
                    >
                      {checked ? "✓" : ""}
                    </span>
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setCompletingOrder(null)}
                  className="flex-1 h-12 rounded-2xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busyId === completingOrder.id}
                  className="flex-[2] h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm sm:text-base font-extrabold shadow-sm disabled:opacity-60"
                >
                  {busyId === completingOrder.id
                    ? "Đang chốt dữ liệu..."
                    : "Hoàn thành cắt CNC"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      <AuditTrailModal
        order={auditOrder}
        onClose={() => setAuditOrder(null)}
      />

      <RackSpotlightModal
        open={Boolean(spotlightTarget)}
        rackLocation={spotlightTarget?.rackLocation ?? ""}
        petCode={spotlightTarget?.petCode ?? ""}
        thicknessMm={spotlightTarget?.thicknessMm ?? 9}
        batchLot={spotlightTarget?.batchLot ?? ""}
        onClose={() => setSpotlightTarget(null)}
      />

      <OrderQrLabelModal
        order={qrOrder}
        operatorName={
          qrOrder?.cnc_operator_id
            ? profileMap[qrOrder.cnc_operator_id]?.full_name
            : currentProfile.full_name
        }
        onClose={() => setQrOrder(null)}
      />

      {qcPreCutOrder && (
        <QcPreCutModal
          order={qcPreCutOrder}
          rackLocation={
            getInventoryMeta(qcPreCutOrder.pet_code, qcPreCutOrder.thickness_mm)
              .rackLocation
          }
          batchLot={
            getInventoryMeta(qcPreCutOrder.pet_code, qcPreCutOrder.thickness_mm)
              .batchLot
          }
          onSaved={(updated) => upsertOrderLocal(updated)}
          onClose={() => setQcPreCutOrder(null)}
        />
      )}
    </div>
  );
}
