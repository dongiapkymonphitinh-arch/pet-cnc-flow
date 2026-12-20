"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Edit3,
  ExternalLink,
  Eye,
  FilePlus2,
  Search,
  Trash2,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { OrderFormModal } from "@/components/orders/OrderFormModal";
import { AuditTrailModal } from "@/components/orders/AuditTrailModal";
import { DeleteOrderModal } from "@/components/orders/DeleteOrderModal";
import { TableSkeleton } from "@/components/ui/Skeleton";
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
} from "@/lib/types";

export default function OrdersPage() {
  const { currentProfile, orders, profileMap, loading } = useWorkspace();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "ALL">("ALL");
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<ProductionOrder | null>(null);
  const [auditOrder, setAuditOrder] = useState<ProductionOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<ProductionOrder | null>(null);
  const qrHandledRef = useRef(false);

  // Tự động tra cứu & mở lệnh khi quét Tem QR (?code=LSX-...)
  useEffect(() => {
    if (qrHandledRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const code = (params.get("code") || "").trim();
    if (!code) return;
    setSearch(code);
    const matched = orders.find(
      (o) => o.order_code.toUpperCase() === code.toUpperCase()
    );
    if (matched) {
      setAuditOrder(matched);
      qrHandledRef.current = true;
    }
  }, [orders]);

  const isManager = currentProfile.role === "MANAGER";
  const canCreateOrders =
    currentProfile.role === "MANAGER" || currentProfile.role === "QS";

  const filtered = useMemo(() => {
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Toàn bộ Lệnh Sản Xuất ({filtered.length})
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Tra cứu nhanh trạng thái, file CAD và Dấu vết điện tử của tất cả đơn hàng.
          </p>
        </div>

        {canCreateOrders && (
          <button
            type="button"
            onClick={() => {
              setEditingOrder(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 transition-colors"
          >
            <FilePlus2 className="h-4 w-4" />
            Tạo Lệnh Sản Xuất
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-3.5 rounded-2xl border border-slate-200/80">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Tìm kiếm lệnh sản xuất"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã đơn, công trình, mã PET, hợp đồng..."
            className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
        <select
          aria-label="Lọc theo trạng thái lệnh"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as OrderStatus | "ALL")}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 bg-white focus:border-slate-900 focus:outline-none"
        >
          <option value="ALL">Tất cả trạng thái</option>
          {(Object.keys(STATUS_LABELS) as OrderStatus[]).map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Mã đơn</th>
              <th className="px-4 py-3">Công trình / HĐ</th>
              <th className="px-4 py-3">Vật tư PET</th>
              <th className="px-4 py-3">KH / Thực / Lỗi</th>
              <th className="px-4 py-3">Hạn giao</th>
              <th className="px-4 py-3">Thợ CNC</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-4">
                  <TableSkeleton rows={5} />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  Không có lệnh nào phù hợp.
                </td>
              </tr>
            ) : (
              filtered.map((o) => {
                const canEdit =
                  (isManager && o.status !== "COMPLETED") ||
                  (currentProfile.role === "QS" &&
                    (o.status === "PENDING_ACCOUNTANT" || o.status === "REJECTED") &&
                    o.created_by === currentProfile.id);
                const safeCad = safeExternalUrl(o.cad_link);
                const cncName = o.cnc_operator_id
                  ? profileMap[o.cnc_operator_id]?.full_name || "—"
                  : "—";

                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-extrabold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {o.order_code}
                        <OverdueBadge order={o} />
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="font-semibold text-slate-900 truncate">
                        {o.project_name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        {o.contract_code && <span>HĐ: {o.contract_code}</span>}
                        <PaymentStatusBadge status={o.payment_status} />
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                      {o.pet_code} ({o.thickness_mm}mm)
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold">
                      <span className="text-blue-700">{o.planned_sheets}</span>
                      {" / "}
                      <span className="text-emerald-700">
                        {o.actual_sheets ?? "—"}
                      </span>
                      {" / "}
                      <span
                        className={
                          o.defect_sheets > 0 ? "text-rose-600" : "text-slate-400"
                        }
                      >
                        {o.defect_sheets}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {formatDateVN(o.due_date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {cncName}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <OrderStatusBadge status={o.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {safeCad && (
                          <a
                            href={safeCad}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Mở file CAD lệnh ${o.order_code}`}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Sửa lệnh ${o.order_code}`}
                            title="Điều chỉnh lệnh"
                            onClick={() => {
                              setEditingOrder(o);
                              setFormOpen(true);
                            }}
                            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isManager && (
                          <button
                            type="button"
                            aria-label={`Xóa lệnh ${o.order_code}`}
                            title="Xóa lệnh"
                            onClick={() => setDeletingOrder(o)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setAuditOrder(o)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Dấu vết
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {canCreateOrders && formOpen && (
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

      {isManager && (
        <DeleteOrderModal
          order={deletingOrder}
          onClose={() => setDeletingOrder(null)}
        />
      )}
    </div>
  );
}
