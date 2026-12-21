"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BellRing,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Edit3,
  ExternalLink,
  Eye,
  FilePlus2,
  LayoutGrid,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { detectSlaBreaches } from "@/lib/ai/factoryAnalytics";
import { OrderFormModal } from "@/components/orders/OrderFormModal";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { DeleteOrderModal } from "@/components/orders/DeleteOrderModal";
import { OrderPipelineStepper } from "@/components/orders/OrderPipelineStepper";
import { SmartFactoryBrainPanel } from "@/components/workshop/SmartFactoryBrainPanel";
import { OrderCardSkeleton, TableSkeleton } from "@/components/ui/Skeleton";
import {
  OrderStatusBadge,
  OverdueBadge,
  PaymentStatusBadge,
} from "@/components/orders/OrderStatusBadge";
import {
  STATUS_LABELS,
  formatDateVN,
  safeExternalUrl,
  type OrderStatus,
  type ProductionOrder,
  type UserRole,
} from "@/lib/types";

export function ManagerWorkspace() {
  const { currentProfile, orders, inventory, loading } = useWorkspace();
  const { showToast } = useToast();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "ALL">("ALL");
  const [viewMode, setViewMode] = useState<"CARDS" | "TABLE">("CARDS");
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<ProductionOrder | null>(null);
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<ProductionOrder | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      PENDING_ACCOUNTANT: 0,
      PENDING_WAREHOUSE: 0,
      PENDING_CNC: 0,
      COMPLETED: 0,
      REJECTED: 0,
    };
    for (const o of orders) {
      counts[o.status] += 1;
    }
    const lowStock = inventory.filter(
      (i) => i.stock_sheets <= i.min_stock_sheets
    ).length;
    return { ...counts, lowStock };
  }, [orders, inventory]);

  const slaBreaches = useMemo(() => detectSlaBreaches(orders), [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.project_name.toLowerCase().includes(q) ||
        o.pet_code.toLowerCase().includes(q) ||
        (o.contract_code || "").toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  const handleOpenCreate = () => {
    setEditingOrder(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (order: ProductionOrder) => {
    setEditingOrder(order);
    setFormOpen(true);
  };

  const handleRemind = async (order: ProductionOrder) => {
    setRemindingId(order.id);
    try {
      const targetMap: Record<OrderStatus, UserRole[]> = {
        PENDING_ACCOUNTANT: ["ACCOUNTANT"],
        PENDING_WAREHOUSE: ["WAREHOUSE"],
        PENDING_CNC: ["CNC"],
        REJECTED: ["MANAGER"],
        COMPLETED: ["GM"],
      };
      await notifyTelegram({
        event: "REMINDER",
        orderCode: order.order_code,
        projectName: order.project_name,
        petCode: order.pet_code,
        thicknessMm: order.thickness_mm,
        plannedSheets: order.planned_sheets,
        actorName: currentProfile.full_name,
        targetRoles: targetMap[order.status],
        note: `Trạng thái hiện tại: ${STATUS_LABELS[order.status]} (Hạn giao: ${formatDateVN(order.due_date)})`,
      });
      showToast({
        type: "success",
        title: `Đã gửi chuông nhắc lệnh ${order.order_code}`,
        description: "Thông báo đã được đẩy tới điện thoại bộ phận phụ trách.",
      });
    } finally {
      setRemindingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Điều phối Lệnh Sản Xuất
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Nạp lệnh từ PDF / Zalo bằng AI, theo dõi tiến độ 4 chặng & kiểm soát tồn kho PET.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/qs"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            QS & Báo giá
          </Link>
          <Link
            href="/inventory"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            <Boxes className="h-4 w-4 text-slate-500" />
            Kho PET
          </Link>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="touch-btn inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-slate-800 transition-colors"
          >
            <FilePlus2 className="h-4 w-4" />
            Tạo Lệnh SX
          </button>
        </div>
      </div>

      {/* SLA Bottleneck Alert Banner */}
      {slaBreaches.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Cảnh báo nghẽn cổ chai (SLA Watchdog):</strong> Đang có{" "}
              <strong className="text-rose-700">{slaBreaches.length} đơn</strong> chậm xử lý hoặc sát hạn giao (ví dụ:{" "}
              <strong>{slaBreaches[0].orderCode}</strong> — {slaBreaches[0].message}).
            </div>
          </div>
          <Link
            href="/ai-assistant"
            className="shrink-0 rounded-xl bg-amber-500 hover:bg-amber-600 px-3.5 py-2 text-xs font-extrabold text-slate-950 text-center"
          >
            Xem & Nhắc Telegram →
          </Link>
        </div>
      )}

      {/* Smart Factory Brain: Material ATP + Offcut Reuse + Smart CNC Batching */}
      <SmartFactoryBrainPanel />

      {/* Minimalist KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() =>
            setStatusFilter((s) =>
              s === "PENDING_ACCOUNTANT" ? "ALL" : "PENDING_ACCOUNTANT"
            )
          }
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            statusFilter === "PENDING_ACCOUNTANT"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-violet-500" />
            Chờ Kế toán
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.PENDING_ACCOUNTANT}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((s) =>
              s === "PENDING_WAREHOUSE" ? "ALL" : "PENDING_WAREHOUSE"
            )
          }
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            statusFilter === "PENDING_WAREHOUSE"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Chờ Thủ kho
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.PENDING_WAREHOUSE}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((s) =>
              s === "PENDING_CNC" ? "ALL" : "PENDING_CNC"
            )
          }
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            statusFilter === "PENDING_CNC"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            Đang cắt CNC
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.PENDING_CNC}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((s) => (s === "COMPLETED" ? "ALL" : "COMPLETED"))
          }
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            statusFilter === "COMPLETED"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Hoàn thành
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.COMPLETED}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((s) => (s === "REJECTED" ? "ALL" : "REJECTED"))
          }
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            statusFilter === "REJECTED"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Bị từ chối
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.REJECTED}
          </div>
        </button>

        <Link
          href="/inventory"
          className={`text-left rounded-2xl border p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
            stats.lowStock > 0
              ? "border-rose-200 bg-rose-50/50 hover:bg-rose-50"
              : "border-slate-200/80 bg-white hover:border-slate-300"
          }`}
        >
          <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            {stats.lowStock > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            )}
            Tồn kho thấp
          </div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {stats.lowStock} mã
          </div>
        </Link>
      </div>

      {/* Filter & View Toggle Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-white p-3 rounded-2xl border border-slate-200/90 shadow-sm">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã đơn, công trình, mã PET, hợp đồng..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-4 py-2 text-sm text-slate-900 focus:bg-white focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 justify-between sm:justify-end">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as OrderStatus | "ALL")}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs sm:text-sm font-bold text-slate-800 bg-white focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">Tất cả trạng thái ({orders.length})</option>
            {(Object.keys(STATUS_LABELS) as OrderStatus[]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st]} ({stats[st]})
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("CARDS")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                viewMode === "CARDS"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }`}
              title="Xem dạng thẻ trực quan"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Thẻ</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("TABLE")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                viewMode === "TABLE"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }`}
              title="Xem dạng bảng gọn"
            >
              <Table2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Bảng</span>
            </button>
          </div>
        </div>
      </div>

      {/* Orders Content */}
      {loading && orders.length === 0 ? (
        viewMode === "CARDS" ? (
          <OrderCardSkeleton count={3} />
        ) : (
          <TableSkeleton rows={5} />
        )
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3 shadow-sm">
          <ClipboardList className="h-11 w-11 text-slate-300 mx-auto" />
          <div className="text-base font-extrabold text-slate-800">
            {orders.length === 0
              ? "Xưởng chưa có lệnh sản xuất nào"
              : "Không tìm thấy lệnh khớp bộ lọc"}
          </div>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            Nạp file PDF từ Grok Bot hoặc dán tin nhắn Zalo để AI tạo đồng loạt chỉ trong 3 giây.
          </p>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-blue-700"
          >
            <Sparkles className="h-4 w-4" />
            + Tạo Lệnh bằng PDF / AI ngay
          </button>
        </div>
      ) : viewMode === "TABLE" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Công trình</th>
                <th className="px-4 py-3">Mã PET</th>
                <th className="px-4 py-3 text-right">KH / Thực</th>
                <th className="px-4 py-3">Hạn giao</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.map((order) => {
                const canEdit = order.status !== "COMPLETED";
                return (
                  <tr key={order.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-extrabold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {order.order_code}
                        <OverdueBadge order={order} />
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate font-medium text-slate-800">
                      {order.project_name}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-slate-700">
                      {order.pet_code} ({order.thickness_mm}mm)
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-bold">
                      <span className="text-blue-700">{order.planned_sheets}</span>
                      {" / "}
                      <span className="text-emerald-700">
                        {order.actual_sheets ?? "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {formatDateVN(order.due_date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(order)}
                            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100"
                          >
                            Sửa
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeletingOrder(order)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          aria-label={`Xóa lệnh ${order.order_code}`}
                          title="Xóa lệnh"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setAuditOrder(order)}
                          className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          Dấu vết
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredOrders.map((order) => {
            const canEdit = order.status !== "COMPLETED";
            return (
              <div
                key={order.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm hover:shadow-md hover:border-blue-300 transition-all space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-slate-900 tracking-tight">
                        {order.order_code}
                      </span>
                      <OrderStatusBadge status={order.status} />
                      <PaymentStatusBadge status={order.payment_status} />
                      <OverdueBadge order={order} />
                    </div>

                    <div className="text-sm sm:text-base font-bold text-slate-800">
                      {order.project_name}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
                      <span>
                        Vật tư:{" "}
                        <strong className="text-slate-900">
                          {order.pet_code} ({order.thickness_mm}mm)
                        </strong>
                      </span>
                      <span>
                        Kế hoạch:{" "}
                        <strong className="text-blue-700">
                          {order.planned_sheets} tấm
                        </strong>
                      </span>
                      {order.actual_sheets !== null && (
                        <span>
                          Thực cắt:{" "}
                          <strong className="text-emerald-700">
                            {order.actual_sheets} tấm
                          </strong>{" "}
                          (Lỗi: {order.defect_sheets})
                        </span>
                      )}
                      <span>
                        Hạn giao:{" "}
                        <strong className="text-slate-900">
                          {formatDateVN(order.due_date)}
                        </strong>
                      </span>
                      {order.contract_code && (
                        <span>
                          HĐ: <strong>{order.contract_code}</strong>
                        </span>
                      )}
                    </div>

                    {order.status === "REJECTED" && order.reject_reason && (
                      <div className="mt-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                        <strong>Kế toán từ chối:</strong> {order.reject_reason}
                      </div>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {safeExternalUrl(order.cad_link) && (
                      <a
                        href={safeExternalUrl(order.cad_link)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        File CAD
                      </a>
                    )}

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {order.status === "REJECTED" ? "Sửa & Gửi lại" : "Điều chỉnh"}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeletingOrder(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa
                    </button>

                    {order.status !== "COMPLETED" && (
                      <button
                        type="button"
                        onClick={() => void handleRemind(order)}
                        disabled={remindingId === order.id}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                      >
                        <BellRing className="h-3.5 w-3.5" />
                        {remindingId === order.id ? "Đang gửi..." : "Nhắc bộ phận"}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setAuditOrder(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Dấu vết ({order.audit_logs?.length || 0})
                    </button>
                  </div>
                </div>

                {/* 4-Stage Visual Pipeline */}
                <OrderPipelineStepper order={order} />
              </div>
            );
          })}
        </div>
      )}

      {formOpen && (
        <OrderFormModal
          isOpen={formOpen}
          editingOrder={editingOrder}
          onClose={() => {
            setFormOpen(false);
            setEditingOrder(null);
          }}
        />
      )}

      <AuditTrailModal
        order={auditOrder}
        onClose={() => setAuditOrder(null)}
      />

      <DeleteOrderModal
        order={deletingOrder}
        onClose={() => setDeletingOrder(null)}
      />
    </div>
  );
}
