"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  MapPin,
  PackageCheck,
  Trash2,
  Truck,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { RackSpotlightModal } from "@/components/inventory/RackSpotlightModal";
import { OverdueBadge } from "@/components/orders/OrderStatusBadge";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { OrderCardSkeleton } from "@/components/ui/Skeleton";
import { formatDateTimeVN, formatDateVN, type ProductionOrder } from "@/lib/types";

export function WarehouseMobileView() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders, inventory, loading, upsertOrderLocal } =
    useWorkspace();
  const { showToast } = useToast();

  const [photoFiles, setPhotoFiles] = useState<Record<string, File | null>>({});
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmHandoverId, setConfirmHandoverId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [spotlightTarget, setSpotlightTarget] = useState<{
    rackLocation: string;
    petCode: string;
    thicknessMm: number;
    batchLot: string;
  } | null>(null);

  const previewsRef = useRef<Record<string, string>>({});
  previewsRef.current = photoPreviews;

  // Thu hồi ObjectURL khi unmount để tránh rò rỉ bộ nhớ trên điện thoại
  useEffect(() => {
    return () => {
      Object.values(previewsRef.current).forEach((url) =>
        URL.revokeObjectURL(url)
      );
    };
  }, []);

  const pendingWarehouse = useMemo(
    () => orders.filter((o) => o.status === "PENDING_WAREHOUSE"),
    [orders]
  );

  const recentHandedOver = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            (o.status === "PENDING_CNC" || o.status === "COMPLETED") &&
            o.warehouse_confirmed_at
        )
        .slice(0, 10),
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

  const handleSelectPhoto = (orderId: string, file: File | null) => {
    setPhotoFiles((prev) => ({ ...prev, [orderId]: file }));
    setPhotoPreviews((prev) => {
      const oldUrl = prev[orderId];
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      const next = { ...prev };
      if (file) {
        next[orderId] = URL.createObjectURL(file);
      } else {
        delete next[orderId];
      }
      return next;
    });
  };

  const handleHandover = async (order: ProductionOrder) => {
    setBusyId(order.id);
    setConfirmHandoverId(null);
    try {
      let uploadedPhotoUrl: string | null = null;
      const file = photoFiles[order.id];

      if (file) {
        const ext = file.name.split(".").pop() || "jpg";
        const filePath = `${order.order_code}/${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from("handover-photos")
          .upload(filePath, file, { upsert: true });

        if (uploadErr) {
          showToast({
            type: "warning",
            title: "Không tải được ảnh bàn giao",
            description: "Hệ thống vẫn ghi nhận bàn giao vật tư bình thường.",
          });
        } else {
          const { data: pubData } = supabase.storage
            .from("handover-photos")
            .getPublicUrl(filePath);
          uploadedPhotoUrl = pubData.publicUrl;
        }
      }

      const handoverNote = (notes[order.id] || "").trim() || null;

      const { data, error } = await supabase.rpc("confirm_warehouse_handover", {
        p_order_id: order.id,
        p_photo_url: uploadedPhotoUrl,
        p_note: handoverNote,
      });

      if (error) throw error;
      if (data) upsertOrderLocal(data as ProductionOrder);

      handleSelectPhoto(order.id, null);

      void notifyTelegram({
        event: "WAREHOUSE_HANDOVER",
        orderCode: order.order_code,
        projectName: order.project_name,
        petCode: order.pet_code,
        thicknessMm: order.thickness_mm,
        plannedSheets: order.planned_sheets,
        actorName: currentProfile.full_name,
        note: handoverNote,
      });

      showToast({
        type: "success",
        title: `Đã bàn giao ${order.order_code} cho CNC`,
        description: `${order.planned_sheets} tấm ${order.pet_code} đã chuyển sang máy CNC.`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Xác nhận giao hàng thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Clean Minimalist Workshop Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
              <Truck className="h-3.5 w-3.5" />
              Không gian Thủ kho
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1.5 tracking-tight">
              Cần soạn giao CNC: {pendingWarehouse.length} đơn
            </h1>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center shrink-0">
            <Truck className="h-6 w-6" />
          </div>
        </div>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* Pending Cards */}
      {loading && orders.length === 0 ? (
        <OrderCardSkeleton count={2} />
      ) : pendingWarehouse.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <PackageCheck className="h-12 w-12 text-emerald-500 mx-auto" />
          <div className="text-lg font-extrabold text-slate-800">
            Kho đã giao hết đơn!
          </div>
          <p className="text-sm text-slate-500">
            Khi Kế toán bấm duyệt xuất kho, đơn mới sẽ tự nhảy lên đây ngay lập tức.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingWarehouse.map((order) => {
            const { colorName, rackLocation, batchLot } = getInventoryMeta(
              order.pet_code,
              order.thickness_mm
            );
            const previewUrl = photoPreviews[order.id];
            const isBusy = busyId === order.id;
            const isConfirming = confirmHandoverId === order.id;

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
                      Hạn giao: {formatDateVN(order.due_date)}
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

                {/* Big High-Contrast Material Spec Box */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 text-white p-3.5 items-center">
                  <div className="col-span-2 min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Mã tấm PET & Độ dày
                    </div>
                    <div className="text-lg sm:text-2xl font-extrabold tracking-tight mt-0.5 break-words">
                      {order.pet_code} • {order.thickness_mm}mm
                    </div>
                    {colorName && (
                      <div className="text-xs text-amber-300 font-semibold mt-0.5 truncate">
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
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-400/25 hover:bg-amber-400/40 border border-amber-400/60 px-2.5 py-1 text-[11px] font-extrabold text-amber-200 transition-colors"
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
                      Cần lấy
                    </div>
                    <div className="text-3xl font-extrabold text-amber-400 leading-none mt-1 tabular-nums">
                      {order.planned_sheets}
                    </div>
                    <div className="text-[11px] text-slate-300 font-semibold">
                      tấm
                    </div>
                  </div>
                </div>

                {order.notes && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-950">
                    <strong>Lưu ý kỹ thuật:</strong> {order.notes}
                  </div>
                )}

                {/* Optional Photo + Note (Glove-friendly >=48px targets) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-800 cursor-pointer hover:bg-slate-100">
                      <Camera className="h-4 w-4 text-slate-700" />
                      {previewUrl
                        ? "Chụp lại ảnh bàn giao"
                        : "Chụp ảnh bàn giao (tùy chọn)"}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                          handleSelectPhoto(
                            order.id,
                            e.target.files?.[0] ?? null
                          );
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {previewUrl && (
                      <button
                        type="button"
                        onClick={() => handleSelectPhoto(order.id, null)}
                        className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-4 w-4" />
                        Xóa ảnh
                      </button>
                    )}
                  </div>

                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="Xem trước ảnh bàn giao"
                      className="h-36 w-full object-cover rounded-xl border border-slate-200"
                    />
                  )}

                  <input
                    type="text"
                    value={notes[order.id] || ""}
                    onChange={(e) =>
                      setNotes((prev) => ({
                        ...prev,
                        [order.id]: e.target.value,
                      }))
                    }
                    placeholder="Ghi chú bàn giao (tùy chọn, VD: Giao đủ 2 kiện ở máy CNC 1)"
                    className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                {/* Safe 2-Tap Confirmation to Prevent Accidental Glove Trigger */}
                {isConfirming ? (
                  <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 space-y-2.5">
                    <div className="text-xs sm:text-sm font-bold text-emerald-950">
                      Xác nhận đã soạn đủ{" "}
                      <span className="underline">
                        {order.planned_sheets} tấm {order.pet_code} ({order.thickness_mm}mm)
                      </span>{" "}
                      giao ra máy CNC?
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setConfirmHandoverId(null)}
                        className="touch-btn rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Quay lại
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleHandover(order)}
                        className="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-extrabold text-white shadow-sm disabled:opacity-60"
                      >
                        {isBusy ? "Đang gửi..." : "Đúng, xác nhận giao"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmHandoverId(order.id)}
                    className="touch-btn w-full min-h-[56px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base sm:text-lg shadow-sm flex items-center justify-center gap-2.5 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-6 w-6" />
                    {isBusy ? "ĐANG XÁC NHẬN..." : "ĐÃ GIAO HÀNG CHO CNC"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible Recent Handovers */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="w-full min-h-[48px] flex items-center justify-between px-4 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
        >
          <span>Đã bàn giao gần đây ({recentHandedOver.length})</span>
          {showHistory ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>

        {showHistory && (
          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {recentHandedOver.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 text-center">
                Chưa có lịch sử bàn giao nào.
              </p>
            ) : (
              recentHandedOver.map((order) => (
                <div
                  key={order.id}
                  className="px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {order.order_code} — {order.pet_code} ({order.planned_sheets}{" "}
                      tấm)
                    </div>
                    <div className="text-xs text-slate-500">
                      Giao lúc: {formatDateTimeVN(order.warehouse_confirmed_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuditOrder(order)}
                    className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Xem
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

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
    </div>
  );
}
