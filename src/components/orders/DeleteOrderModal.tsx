"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { STATUS_LABELS, type ProductionOrder } from "@/lib/types";

interface DeleteOrderModalProps {
  order: ProductionOrder | null;
  onClose: () => void;
}

export function DeleteOrderModal({ order, onClose }: DeleteOrderModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const [reason, setReason] = useState("");
  const [deleting, setDeleting] = useState(false);

  const refundSheets = useMemo(() => {
    if (!order) return 0;
    if (order.status === "PENDING_WAREHOUSE" || order.status === "PENDING_CNC") {
      return order.planned_sheets;
    }
    if (order.status === "COMPLETED") {
      return order.actual_sheets ?? order.planned_sheets;
    }
    return 0;
  }, [order]);

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || deleting) return;
    setDeleting(true);
    try {
      const { error } = await supabase.rpc("manager_delete_order", {
        p_order_id: order.id,
        p_reason: reason.trim() || null,
      });

      if (error) {
        if (
          error.code === "PGRST202" ||
          error.code === "42883" ||
          error.message.toLowerCase().includes("manager_delete_order")
        ) {
          throw new Error(
            "Vui lòng chạy file supabase/manager_order_controls.sql trong Supabase SQL Editor 1 lần để kích hoạt quyền Xóa lệnh & tự hoàn kho."
          );
        }
        throw error;
      }

      await refreshAll();
      showToast({
        type: "success",
        title: `Đã xóa lệnh ${order.order_code}`,
        description:
          refundSheets > 0
            ? `Hệ thống đã tự động hoàn lại +${refundSheets} tấm ${order.pet_code} (${order.thickness_mm}mm) vào tồn kho.`
            : "Lệnh đã được xóa khỏi hệ thống.",
      });
      setReason("");
      onClose();
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thể xóa lệnh sản xuất",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      disableClose={deleting}
      ariaLabel="Xác nhận xóa lệnh sản xuất"
    >
      {order && (
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 bg-rose-50 border-b border-rose-200">
            <div className="flex items-center gap-2 text-rose-900">
              <Trash2 className="h-5 w-5 text-rose-600" />
              <h3 className="text-base font-extrabold">
                Xóa lệnh {order.order_code}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-100"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleConfirmDelete} className="p-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm space-y-1">
              <div className="font-bold text-slate-900">{order.project_name}</div>
              <div className="text-xs text-slate-600">
                Vật tư: <strong>{order.pet_code} ({order.thickness_mm}mm)</strong> • SL:{" "}
                <strong>{order.planned_sheets} tấm</strong> • Trạng thái:{" "}
                <strong>{STATUS_LABELS[order.status]}</strong>
              </div>
            </div>

            {refundSheets > 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  Đơn này đã trừ tồn kho trước đó. Khi xóa, hệ thống sẽ{" "}
                  <strong>
                    tự động hoàn lại +{refundSheets} tấm {order.pet_code} (
                    {order.thickness_mm}mm)
                  </strong>{" "}
                  vào kho và ghi rõ vào sổ cái kiểm kê.
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Thao tác xóa sẽ gỡ vĩnh viễn lệnh này khỏi hệ thống (đơn chưa trừ kho nên không ảnh hưởng tồn kho).
              </div>
            )}

            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Lý do xóa (tùy chọn)
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="VD: Tạo nhầm đơn / Khách đổi quy cách / Đơn thử nghiệm..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? "Đang xóa..." : "Xác nhận Xóa lệnh"}
              </button>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
}
