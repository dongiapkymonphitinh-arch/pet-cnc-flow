"use client";

import React, { useMemo, useState } from "react";
import {
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  History,
  Table2,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  MISA_COLUMNS,
  downloadMisaTemplateCsv,
  exportAiDatasetJson,
  exportOrdersToMisaCsv,
} from "@/lib/misaColumns";
import { OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  TX_TYPE_LABELS,
  formatDateTimeVN,
  getTodayDateVN,
  getVietnamMonthStart,
  toVietnamDateString,
} from "@/lib/types";

type ExportScope = "COMPLETED" | "EXPORTED_ALL" | "ALL";

export default function MisaExportPage() {
  const { currentProfile, orders, profileMap, transactions, loading } =
    useWorkspace();
  const { showToast } = useToast();

  const [tab, setTab] = useState<"MISA" | "OUTBOUND_HISTORY">("MISA");
  const [scope, setScope] = useState<ExportScope>("COMPLETED");
  const [fromDate, setFromDate] = useState(() => getVietnamMonthStart());
  const [toDate, setToDate] = useState(() => getTodayDateVN());

  const exportableOrders = useMemo(() => {
    return orders.filter((o) => {
      if (scope === "COMPLETED" && o.status !== "COMPLETED") return false;
      if (
        scope === "EXPORTED_ALL" &&
        !["PENDING_WAREHOUSE", "PENDING_CNC", "COMPLETED"].includes(o.status)
      ) {
        return false;
      }

      const refDate = toVietnamDateString(
        o.cnc_completed_at || o.accountant_approved_at || o.created_at
      );

      if (fromDate && refDate < fromDate) return false;
      if (toDate && refDate > toDate) return false;
      return true;
    });
  }, [orders, scope, fromDate, toDate]);

  const outboundTransactions = useMemo(
    () =>
      transactions.filter((t) => {
        if (t.tx_type !== "ORDER_APPROVE" && t.tx_type !== "CNC_RECONCILE") {
          return false;
        }
        const txDate = toVietnamDateString(t.created_at);
        if (fromDate && txDate < fromDate) return false;
        if (toDate && txDate > toDate) return false;
        return true;
      }),
    [transactions, fromDate, toDate]
  );

  const handleExportMisa = () => {
    if (exportableOrders.length === 0) {
      showToast({
        type: "warning",
        title: "Không có dữ liệu để xuất",
        description: "Vui lòng nới rộng khoảng ngày hoặc chọn trạng thái khác.",
      });
      return;
    }
    exportOrdersToMisaCsv(exportableOrders, profileMap);
    showToast({
      type: "success",
      title: `Đã xuất ${exportableOrders.length} dòng chuẩn MISA`,
      description: "File CSV (UTF-8 BOM) mở trực tiếp bằng Excel không bị lỗi font tiếng Việt.",
    });
  };

  if (!["ACCOUNTANT", "MANAGER", "GM"].includes(currentProfile.role)) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Trang xuất file MISA chỉ dành cho Kế toán, Quản lý và Ban Giám Đốc.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2 tracking-tight">
            <FileSpreadsheet className="h-6 w-6 text-emerald-600" />
            Xuất Dữ Liệu Nhập Khẩu MISA & Lịch Sử Xuất Kho
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Chuẩn hóa cột phiếu xuất kho MISA (UTF-8 BOM), mở trực tiếp bằng Excel không lỗi font tiếng Việt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadMisaTemplateCsv();
              showToast({
                type: "info",
                title: "Đã tải file mẫu cột MISA",
                description: "Kế toán có thể mở xem trước để đối chiếu thứ tự cột.",
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            <FileDown className="h-4 w-4 text-slate-600" />
            Tải file mẫu cột MISA
          </button>

          <button
            type="button"
            onClick={() => {
              const ok = exportAiDatasetJson(exportableOrders, profileMap);
              showToast(
                ok
                  ? {
                      type: "success",
                      title: `Đã xuất ${exportableOrders.length} dòng dữ liệu AI JSON`,
                    }
                  : {
                      type: "warning",
                      title: "Không có dữ liệu để xuất",
                    }
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            <Database className="h-4 w-4 text-indigo-600" />
            Xuất AI JSON
          </button>

          <button
            type="button"
            onClick={handleExportMisa}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            Xuất CSV chuẩn MISA ({exportableOrders.length})
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto whitespace-nowrap">
        <button
          type="button"
          onClick={() => setTab("MISA")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${
            tab === "MISA"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Table2 className="h-4 w-4" />
          Xem trước dữ liệu xuất MISA ({exportableOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("OUTBOUND_HISTORY")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${
            tab === "OUTBOUND_HISTORY"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <History className="h-4 w-4" />
          Lịch sử xuất/cân đối kho ({outboundTransactions.length})
        </button>
      </div>

      {tab === "MISA" ? (
        <>
          {/* Filter Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-4 rounded-2xl border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Phạm vi lệnh xuất MISA
              </label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ExportScope)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white"
              >
                <option value="COMPLETED">Chỉ lệnh đã hoàn thành (Khuyên dùng)</option>
                <option value="EXPORTED_ALL">
                  Tất cả lệnh Kế toán đã duyệt xuất kho
                </option>
                <option value="ALL">Toàn bộ lệnh (gồm cả chờ duyệt/từ chối)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Từ ngày
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                Đến ngày
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          {/* Preview Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
              <thead className="bg-slate-50 text-left text-xs font-bold text-slate-600">
                <tr>
                  {MISA_COLUMNS.map((col) => (
                    <th key={col.key} className="px-3.5 py-3 whitespace-nowrap">
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exportableOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50">
                    {MISA_COLUMNS.map((col) => (
                      <td
                        key={col.key}
                        className="px-3.5 py-3 whitespace-nowrap text-slate-800"
                      >
                        {col.key === "order_status" ? (
                          <OrderStatusBadge status={order.status} />
                        ) : (
                          col.getValue(order, profileMap)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={MISA_COLUMNS.length} className="p-4">
                      <TableSkeleton rows={4} />
                    </td>
                  </tr>
                ) : exportableOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={MISA_COLUMNS.length}
                      className="px-4 py-8 text-center text-sm text-slate-500"
                    >
                      Không có lệnh nào trong khoảng thời gian đã chọn.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3">Số chứng từ (LSX)</th>
                <th className="px-4 py-3">Loại nghiệp vụ</th>
                <th className="px-4 py-3">Mã PET</th>
                <th className="px-4 py-3 text-right">Số lượng biến động</th>
                <th className="px-4 py-3 text-right">Tồn sau GD</th>
                <th className="px-4 py-3">Người thao tác</th>
                <th className="px-4 py-3">Diễn giải</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {outboundTransactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                    {formatDateTimeVN(tx.created_at)}
                  </td>
                  <td className="px-4 py-3 font-bold text-blue-700 whitespace-nowrap">
                    {tx.order_code || "—"}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                    {TX_TYPE_LABELS[tx.tx_type]}
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                    {tx.pet_code} ({tx.thickness_mm}mm)
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-extrabold whitespace-nowrap ${
                      tx.delta_sheets > 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {tx.delta_sheets > 0
                      ? `+${tx.delta_sheets}`
                      : tx.delta_sheets}{" "}
                    tấm
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                    {tx.balance_after} tấm
                  </td>
                  <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                    {tx.actor_name || "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                    {tx.note || "—"}
                  </td>
                </tr>
              ))}
              {outboundTransactions.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Chưa có lịch sử xuất kho nào.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
