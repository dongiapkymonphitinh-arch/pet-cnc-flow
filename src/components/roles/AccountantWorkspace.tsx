"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { OrderPipelineStepper } from "@/components/orders/OrderPipelineStepper";
import { OrderCardSkeleton } from "@/components/ui/Skeleton";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import {
  OrderStatusBadge,
  OverdueBadge,
  PaymentStatusBadge,
} from "@/components/orders/OrderStatusBadge";
import {
  PAYMENT_LABELS,
  formatDateVN,
  safeExternalUrl,
  type PaymentStatus,
  type ProductionOrder,
} from "@/lib/types";
import { Modal } from "@/components/ui/Modal";

export function AccountantWorkspace() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders, inventory, loading, upsertOrderLocal, refreshAll } =
    useWorkspace();
  const { showToast } = useToast();

  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [approvingOrder, setApprovingOrder] = useState<ProductionOrder | null>(
    null
  );
  const [rejectingOrder, setRejectingOrder] = useState<ProductionOrder | null>(
    null
  );

  // Approval state
  const [paymentStatus, setPaymentStatus] =
    useState<PaymentStatus>("DEPOSIT_PAID");
  const [contractVerified, setContractVerified] = useState(true);
  const [approveNote, setApproveNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === "PENDING_ACCOUNTANT"),
    [orders]
  );

  const recentProcessed = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "PENDING_ACCOUNTANT")
        .slice(0, 12),
    [orders]
  );

  const getStockForOrder = (order: ProductionOrder): number => {
    const item = inventory.find(
      (i) =>
        i.pet_code === order.pet_code &&
        i.thickness_mm === order.thickness_mm
    );
    return item ? item.stock_sheets : 0;
  };

  const openApproveModal = (order: ProductionOrder) => {
    setApprovingOrder(order);
    setPaymentStatus(order.payment_status);
    setContractVerified(true);
    setApproveNote("");
  };

  const openRejectModal = (order: ProductionOrder) => {
    setRejectingOrder(order);
    setRejectReason("");
  };

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingOrder) return;
    if (!contractVerified) {
      showToast({
        type: "warning",
        title: "Chưa xác nhận đối chiếu hợp đồng",
        description:
          "Vui lòng tick xác nhận đã kiểm tra số lượng tấm theo hợp đồng & tạm ứng.",
      });
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("approve_production_order", {
        p_order_id: approvingOrder.id,
        p_payment_status: paymentStatus,
        p_contract_verified: contractVerified,
        p_note: approveNote.trim() || null,
      });

      if (error) throw error;
      if (data) upsertOrderLocal(data as ProductionOrder);
      void refreshAll();

      void notifyTelegram({
        event: "ORDER_APPROVED",
        orderCode: approvingOrder.order_code,
        projectName: approvingOrder.project_name,
        petCode: approvingOrder.pet_code,
        thicknessMm: approvingOrder.thickness_mm,
        plannedSheets: approvingOrder.planned_sheets,
        actorName: currentProfile.full_name,
        note: approveNote.trim() || `Thanh toán: ${PAYMENT_LABELS[paymentStatus]}`,
      });

      showToast({
        type: "success",
        title: `Đã duyệt xuất kho ${approvingOrder.order_code}`,
        description: `Đã tự động trừ ${approvingOrder.planned_sheets} tấm ${approvingOrder.pet_code} & gửi lệnh sang Thủ kho.`,
      });
      setApprovingOrder(null);
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thể duyệt xuất kho",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingOrder) return;
    if (!rejectReason.trim()) {
      showToast({
        type: "warning",
        title: "Thiếu lý do từ chối",
        description: "Kế toán bắt buộc nhập lý do để Quản lý biết hướng xử lý.",
      });
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("reject_production_order", {
        p_order_id: rejectingOrder.id,
        p_reason: rejectReason.trim(),
      });

      if (error) throw error;
      if (data) upsertOrderLocal(data as ProductionOrder);

      void notifyTelegram({
        event: "ORDER_REJECTED",
        orderCode: rejectingOrder.order_code,
        projectName: rejectingOrder.project_name,
        petCode: rejectingOrder.pet_code,
        thicknessMm: rejectingOrder.thickness_mm,
        plannedSheets: rejectingOrder.planned_sheets,
        actorName: currentProfile.full_name,
        note: rejectReason.trim(),
      });

      showToast({
        type: "info",
        title: `Đã từ chối lệnh ${rejectingOrder.order_code}`,
        description: "Quản lý đã nhận thông báo để chỉnh sửa lại lệnh.",
      });
      setRejectingOrder(null);
    } catch (err) {
      showToast({
        type: "error",
        title: "Từ chối lệnh thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Kiểm soát Hợp đồng & Duyệt Xuất Kho (Kế toán)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Đối chiếu số tấm hợp đồng, tình trạng thanh toán/tạm ứng trước khi trừ tồn kho PET & đẩy sang Thủ kho.
          </p>
        </div>

        <Link
          href="/misa-export"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Xuất CSV chuẩn MISA
        </Link>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* Pending Queue */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-violet-600 px-2 text-xs font-bold text-white">
              {pendingOrders.length}
            </span>
            Lệnh đang chờ Kế toán duyệt xuất kho
          </h2>
        </div>

        {loading && orders.length === 0 ? (
          <OrderCardSkeleton count={2} />
        ) : pendingOrders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto mb-2" />
            <p className="text-base font-bold text-slate-800">
              Không còn lệnh nào tồn đọng chờ duyệt!
            </p>
            <p className="text-sm text-slate-500 mt-1">
              Khi Quản lý tạo lệnh mới, đơn sẽ tự động xuất hiện tại đây ngay lập tức.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {pendingOrders.map((order) => {
              const currentStock = getStockForOrder(order);
              const enoughStock = currentStock >= order.planned_sheets;
              const remainingAfter = Math.max(0, currentStock - order.planned_sheets);
              const remainingPct =
                currentStock > 0
                  ? Math.min(100, Math.round((remainingAfter / currentStock) * 100))
                  : 0;
              const safeCad = safeExternalUrl(order.cad_link);
              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-extrabold text-slate-900">
                          {order.order_code}
                        </span>
                        <OrderStatusBadge status={order.status} />
                        <PaymentStatusBadge status={order.payment_status} />
                        <OverdueBadge order={order} />
                      </div>

                      <div className="text-base font-bold text-slate-800">
                        {order.project_name}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                        <span>
                          Hợp đồng:{" "}
                          <strong className="text-slate-900">
                            {order.contract_code || "Chưa ghi số HĐ"}
                          </strong>
                        </span>
                        <span>
                          Mã PET:{" "}
                          <strong className="text-slate-900">
                            {order.pet_code} ({order.thickness_mm}mm)
                          </strong>
                        </span>
                        <span>
                          Cần xuất:{" "}
                          <strong className="text-blue-700 text-base">
                            {order.planned_sheets} tấm
                          </strong>
                        </span>
                        <span>
                          Hạn giao: <strong>{formatDateVN(order.due_date)}</strong>
                        </span>
                      </div>

                      {/* Live Inventory Coverage Bar */}
                      <div className="space-y-1.5 max-w-md">
                        <div
                          className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-bold border ${
                            enoughStock
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-rose-50 text-rose-800 border-rose-300"
                          }`}
                        >
                          {enoughStock ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                          )}
                          Tồn kho hiện tại: {currentStock} tấm{" "}
                          {enoughStock
                            ? `(Sau duyệt còn ${currentStock - order.planned_sheets} tấm)`
                            : `— KHÔNG ĐỦ ĐỂ XUẤT (Thiếu ${
                                order.planned_sheets - currentStock
                              } tấm)!`}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              enoughStock ? "bg-emerald-500" : "bg-rose-600"
                            }`}
                            style={{ width: `${enoughStock ? Math.max(6, remainingPct) : 100}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {safeCad && (
                        <a
                          href={safeCad}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                        >
                          <ExternalLink className="h-4 w-4" />
                          CAD
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setAuditOrder(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="h-4 w-4" />
                        Chi tiết
                      </button>
                      <button
                        type="button"
                        onClick={() => openRejectModal(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-4 w-4" />
                        Từ chối
                      </button>
                      <button
                        type="button"
                        disabled={!enoughStock}
                        onClick={() => openApproveModal(order)}
                        className="touch-btn inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Duyệt xuất kho
                      </button>
                    </div>
                  </div>
                  <OrderPipelineStepper order={order} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Processed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900">
            Lịch sử lệnh đã xử lý gần đây
          </h2>
          <Link
            href="/orders"
            className="text-xs font-bold text-blue-600 hover:underline"
          >
            Xem tất cả →
          </Link>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Công trình</th>
                <th className="px-4 py-3">Vật tư</th>
                <th className="px-4 py-3">KH / Thực dùng</th>
                <th className="px-4 py-3">Thanh toán</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Dấu vết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentProcessed.map((order) => (
                <tr key={order.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                    {order.order_code}
                  </td>
                  <td className="px-4 py-3 text-slate-700 max-w-xs truncate">
                    {order.project_name}
                  </td>
                  <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                    {order.pet_code} ({order.thickness_mm}mm)
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                    {order.planned_sheets} / {order.actual_sheets ?? "—"}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <PaymentStatusBadge status={order.payment_status} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <OrderStatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setAuditOrder(order)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Xem
                    </button>
                  </td>
                </tr>
              ))}
              {recentProcessed.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-sm text-slate-500"
                  >
                    Chưa có lệnh nào đã xử lý.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Approve Modal */}
      <Modal
        open={Boolean(approvingOrder)}
        onClose={() => setApprovingOrder(null)}
        disableClose={busy}
        ariaLabel="Xác nhận duyệt xuất kho"
      >
        {approvingOrder && (
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-emerald-50 border-b border-emerald-200">
              <h3 className="text-base font-extrabold text-emerald-900">
                Xác nhận duyệt xuất kho: {approvingOrder.order_code}
              </h3>
              <button
                type="button"
                onClick={() => setApprovingOrder(null)}
                className="p-1.5 text-emerald-700 hover:bg-emerald-100 rounded-lg"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleApprove} className="p-5 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm space-y-1">
                <div>
                  Công trình: <strong>{approvingOrder.project_name}</strong>
                </div>
                <div>
                  Số lượng trừ kho ngay:{" "}
                  <strong className="text-emerald-700">
                    {approvingOrder.planned_sheets} tấm {approvingOrder.pet_code} (
                    {approvingOrder.thickness_mm}mm)
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Cập nhật tình trạng thanh toán hợp đồng
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-900 bg-white focus:border-slate-900 focus:outline-none"
                >
                  {(Object.keys(PAYMENT_LABELS) as PaymentStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {PAYMENT_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={contractVerified}
                  onChange={(e) => setContractVerified(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span className="text-xs sm:text-sm font-medium text-slate-800">
                  Tôi xác nhận đã đối chiếu đúng số tấm xuất theo hợp đồng & đủ điều kiện tạm ứng/thanh toán để triển khai cắt CNC.
                </span>
              </label>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Ghi chú Kế toán (tùy chọn)
                </label>
                <input
                  type="text"
                  value={approveNote}
                  onChange={(e) => setApproveNote(e.target.value)}
                  placeholder="VD: Đã thu tạm ứng 50% theo UNC ngày 11/12"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setApprovingOrder(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busy ? "Đang trừ kho..." : "Duyệt & Trừ tồn kho"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectingOrder)}
        onClose={() => setRejectingOrder(null)}
        disableClose={busy}
        ariaLabel="Từ chối lệnh sản xuất"
      >
        {rejectingOrder && (
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-rose-50 border-b border-rose-200">
              <h3 className="text-base font-extrabold text-rose-900">
                Từ chối lệnh {rejectingOrder.order_code}
              </h3>
              <button
                type="button"
                onClick={() => setRejectingOrder(null)}
                className="p-1.5 text-rose-700 hover:bg-rose-100 rounded-lg"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleReject} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Lý do từ chối (*)
                </label>
                <textarea
                  rows={3}
                  required
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="VD: Khách chưa chuyển tạm ứng đợt 1 / Sai số lượng tấm so với hợp đồng..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingOrder(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {busy ? "Đang lưu..." : "Xác nhận Từ chối"}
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
    </div>
  );
}
