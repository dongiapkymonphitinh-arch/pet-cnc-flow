"use client";

import React, { useMemo, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  PackageCheck,
  Truck,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { OverdueBadge } from "@/components/orders/OrderStatusBadge";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { formatDateTimeVN, formatDateVN, type ProductionOrder } from "@/lib/types";

export function WarehouseMobileView() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders, inventory, upsertOrderLocal } = useWorkspace();
  const { showToast } = useToast();

  const [photoFiles, setPhotoFiles] = useState<Record<string, File | null>>({});
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);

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

  const getColorName = (petCode: string, thickness: number): string => {
    const item = inventory.find(
      (i) => i.pet_code === petCode && i.thickness_mm === thickness
    );
    return item?.color_name || "";
  };

  const handleSelectPhoto = (orderId: string, file: File | null) => {
    setPhotoFiles((prev) => ({ ...prev, [orderId]: file }));
    if (file) {
      const previewUrl = URL.createObjectURL(file);
      setPhotoPreviews((prev) => ({ ...prev, [orderId]: previewUrl }));
    } else {
      setPhotoPreviews((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    }
  };

  const handleHandover = async (order: ProductionOrder) => {
    setBusyId(order.id);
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
      {/* Header Mobile-first */}
      <div className="rounded-2xl bg-amber-500 text-slate-950 p-4 sm:p-5 shadow-md">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider opacity-80">
              Giao diện Thủ kho (1 chạm)
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold mt-0.5">
              Cần soạn giao CNC: {pendingWarehouse.length} đơn
            </h1>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-slate-950/10 flex items-center justify-center shrink-0">
            <Truck className="h-7 w-7" />
          </div>
        </div>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* Pending Cards */}
      {pendingWarehouse.length === 0 ? (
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
            const colorName = getColorName(order.pet_code, order.thickness_mm);
            const previewUrl = photoPreviews[order.id];
            const isBusy = busyId === order.id;

            return (
              <div
                key={order.id}
                className="rounded-3xl border-2 border-amber-300 bg-white p-4 sm:p-5 shadow-md space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-extrabold text-slate-900">
                        {order.order_code}
                      </span>
                      <OverdueBadge order={order} />
                    </div>
                    <p className="text-sm font-bold text-slate-700 mt-0.5">
                      {order.project_name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hạn giao: {formatDateVN(order.due_date)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuditOrder(order)}
                    className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
                    aria-label="Xem chi tiết lệnh"
                  >
                    <Eye className="h-5 w-5" />
                  </button>
                </div>

                {/* Big High-Contrast Material Spec Box */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 text-white p-3.5 items-center">
                  <div className="col-span-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Mã tấm PET & Độ dày
                    </div>
                    <div className="text-xl sm:text-2xl font-extrabold tracking-tight mt-0.5">
                      {order.pet_code} • {order.thickness_mm}mm
                    </div>
                    {colorName && (
                      <div className="text-xs text-amber-300 font-semibold mt-0.5">
                        {colorName}
                      </div>
                    )}
                  </div>
                  <div className="text-right border-l border-slate-700 pl-3">
                    <div className="text-[11px] font-semibold uppercase text-slate-400">
                      Cần lấy
                    </div>
                    <div className="text-3xl font-extrabold text-amber-400 leading-none mt-1">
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

                {/* Optional Photo + Note */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-800 cursor-pointer hover:bg-slate-100">
                      <Camera className="h-4 w-4 text-blue-600" />
                      {previewUrl ? "Chụp lại ảnh bàn giao" : "Chụp ảnh bàn giao (tùy chọn)"}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) =>
                          handleSelectPhoto(
                            order.id,
                            e.target.files?.[0] ?? null
                          )
                        }
                      />
                    </label>
                    {previewUrl && (
                      <button
                        type="button"
                        onClick={() => handleSelectPhoto(order.id, null)}
                        className="text-xs font-semibold text-rose-600 hover:underline"
                      >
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
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                  />
                </div>

                {/* Giant 1-tap Action Button */}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleHandover(order)}
                  className="touch-btn w-full min-h-[58px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base sm:text-lg shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-6 w-6" />
                  {isBusy ? "ĐANG XÁC NHẬN..." : "ĐÃ GIAO HÀNG CHO CNC"}
                </button>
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
          className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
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
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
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
    </div>
  );
}
