"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { generateQrMatrix } from "@/lib/qr/qrSvg";
import { Modal } from "@/components/ui/Modal";
import { formatVnd, type WarehouseInventory } from "@/lib/types";

const SHEET_VALUE_VND: Record<number, number> = {
  9: 340_000,
  12: 460_000,
  18: 780_000,
  27: 1_150_000,
};

export function StocktakeAndQrTab() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory, refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const canCommitAudit = ["MANAGER", "ACCOUNTANT"].includes(currentProfile.role);

  const [search, setSearch] = useState("");
  const [onlyDiscrepancy, setOnlyDiscrepancy] = useState(false);
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});
  const [auditReason, setAuditReason] = useState("Kiểm kê định kỳ kho tấm PET");
  const [committing, setCommitting] = useState(false);
  const [qrPrintModalOpen, setQrPrintModalOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter((item) => {
      const hasCount = Object.prototype.hasOwnProperty.call(countedMap, item.id);
      const diff = hasCount ? countedMap[item.id] - item.stock_sheets : 0;
      if (onlyDiscrepancy && (!hasCount || diff === 0)) return false;
      if (!q) return true;
      return (
        item.pet_code.toLowerCase().includes(q) ||
        (item.color_name || "").toLowerCase().includes(q) ||
        (item.rack_location || "").toLowerCase().includes(q) ||
        (item.batch_lot || "").toLowerCase().includes(q)
      );
    });
  }, [inventory, search, onlyDiscrepancy, countedMap]);

  const auditSummary = useMemo(() => {
    let countedItems = 0;
    let discrepancyItems = 0;
    let netDiffSheets = 0;
    let netDiffVnd = 0;
    const diffs: Array<{
      item: WarehouseInventory;
      actual: number;
      diff: number;
      valueDiff: number;
    }> = [];

    for (const item of inventory) {
      if (!Object.prototype.hasOwnProperty.call(countedMap, item.id)) continue;
      countedItems += 1;
      const actual = Math.max(0, Math.round(countedMap[item.id]));
      const diff = actual - item.stock_sheets;
      if (diff !== 0) {
        const unitCost = SHEET_VALUE_VND[item.thickness_mm] ?? 380_000;
        const valueDiff = diff * unitCost;
        discrepancyItems += 1;
        netDiffSheets += diff;
        netDiffVnd += valueDiff;
        diffs.push({ item, actual, diff, valueDiff });
      }
    }
    return { countedItems, discrepancyItems, netDiffSheets, netDiffVnd, diffs };
  }, [inventory, countedMap]);

  const setCount = (item: WarehouseInventory, nextVal: number) => {
    setCountedMap((prev) => ({
      ...prev,
      [item.id]: Math.max(0, Math.round(nextVal)),
    }));
  };

  const handleMarkAllMatch = () => {
    const next: Record<string, number> = { ...countedMap };
    for (const item of filtered) {
      if (!Object.prototype.hasOwnProperty.call(next, item.id)) {
        next[item.id] = item.stock_sheets;
      }
    }
    setCountedMap(next);
    showToast({
      type: "info",
      title: `Đã xác nhận khớp tồn sổ sách cho ${filtered.length} mã`,
      description: "Chỉ cần sửa lại những mã có số tấm thực tế khác sổ sách.",
    });
  };

  const handleCommitStocktake = async () => {
    if (auditSummary.diffs.length === 0) {
      showToast({
        type: "success",
        title: "Kho khớp 100% sổ sách!",
        description: "Không có chênh lệch nào cần cân đối.",
      });
      return;
    }
    if (!auditReason.trim()) {
      showToast({
        type: "warning",
        title: "Nhập lý do / ghi chú đợt kiểm kê trước khi chốt",
      });
      return;
    }

    setCommitting(true);
    let ok = 0;
    try {
      for (const d of auditSummary.diffs) {
        // Quy ước RPC adjust_pet_stock: p_delta_sheets < 0 => CỘNG kho | > 0 => TRỪ kho
        const signedDelta = -d.diff;
        const { error } = await supabase.rpc("adjust_pet_stock", {
          p_pet_code: d.item.pet_code,
          p_thickness_mm: d.item.thickness_mm,
          p_delta_sheets: signedDelta,
          p_tx_type: "MANUAL_ADJUST",
          p_note: `[KIỂM KÊ SỐ HÓA] ${auditReason.trim()} (Sổ: ${d.item.stock_sheets}t → Thực tế: ${d.actual}t, lệch ${d.diff > 0 ? `+${d.diff}` : d.diff}t)`,
          p_order_id: null,
          p_order_code: null,
          p_color_name: d.item.color_name || null,
        });
        if (error) throw error;
        ok += 1;
      }

      await refreshAll();
      setCountedMap({});
      showToast({
        type: "success",
        title: `Đã chốt kiểm kê & cân kho tự động ${ok} mã PET!`,
        description: "Toàn bộ chênh lệch đã được ghi vào Sổ cái truy vết.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: `Mới cân được ${ok}/${auditSummary.diffs.length} mã`,
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Control Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700">
              <ClipboardCheck className="h-3.5 w-3.5" />
              Kiểm kê Kho Nguyên Tấm Số Hóa & In Tem QR Dán Kệ
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
              Đối chiếu Tồn sổ sách vs Đếm thực tế → Tự cân kho & Truy vết thất thoát
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setQrPrintModalOpen(true)}
              disabled={inventory.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3.5 py-2 text-xs font-extrabold text-indigo-900 disabled:opacity-50"
            >
              <QrCode className="h-4 w-4 text-indigo-600" />
              In bộ Tem QR dán Kệ & Lô ({inventory.length})
            </button>
            <button
              type="button"
              onClick={handleMarkAllMatch}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Đánh dấu tất cả khớp sổ
            </button>
            {Object.keys(countedMap).length > 0 && (
              <button
                type="button"
                onClick={() => setCountedMap({})}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500 hover:text-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa nháp
              </button>
            )}
          </div>
        </div>

        {/* Live Audit Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-[11px] font-bold text-slate-500">
              Tiến độ đếm kiểm kê
            </div>
            <div className="text-lg font-black text-slate-900 tabular-nums mt-0.5">
              {auditSummary.countedItems}/{inventory.length} mã
            </div>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
            <div className="text-[11px] font-bold text-amber-800">
              Số mã phát hiện lệch
            </div>
            <div className="text-lg font-black text-amber-900 tabular-nums mt-0.5">
              {auditSummary.discrepancyItems} mã
            </div>
          </div>
          <div
            className={`rounded-xl border p-3 ${
              auditSummary.netDiffSheets < 0
                ? "bg-rose-50 border-rose-200"
                : auditSummary.netDiffSheets > 0
                ? "bg-emerald-50 border-emerald-200"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="text-[11px] font-bold text-slate-600">
              Chênh lệch ròng (tấm)
            </div>
            <div
              className={`text-lg font-black tabular-nums mt-0.5 ${
                auditSummary.netDiffSheets < 0
                  ? "text-rose-700"
                  : auditSummary.netDiffSheets > 0
                  ? "text-emerald-700"
                  : "text-slate-900"
              }`}
            >
              {auditSummary.netDiffSheets > 0
                ? `+${auditSummary.netDiffSheets}`
                : auditSummary.netDiffSheets}{" "}
              tấm
            </div>
          </div>
          <div className="rounded-xl bg-slate-900 text-white p-3">
            <div className="text-[11px] font-bold text-slate-300">
              Giá trị lệch ước tính
            </div>
            <div
              className={`text-lg font-black tabular-nums mt-0.5 ${
                auditSummary.netDiffVnd < 0
                  ? "text-rose-400"
                  : auditSummary.netDiffVnd > 0
                  ? "text-emerald-400"
                  : "text-amber-400"
              }`}
            >
              {auditSummary.netDiffVnd > 0 ? "+" : ""}
              {formatVnd(auditSummary.netDiffVnd)}
            </div>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã PET, màu, vị trí kệ (C1, H2...), mã lô..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs font-semibold focus:bg-white focus:border-slate-900 focus:outline-none"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyDiscrepancy}
              onChange={(e) => setOnlyDiscrepancy(e.target.checked)}
              className="rounded border-slate-300"
            />
            Chỉ hiện mã đang lệch ({auditSummary.discrepancyItems})
          </label>
        </div>
      </div>

      {/* Audit List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Chưa có mã tấm PET nào trong danh sách kiểm kê.
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Mã PET / Kệ & Lô</th>
                  <th className="px-3 py-3 text-right">Tồn sổ sách</th>
                  <th className="px-3 py-3 text-center">Thực tế đếm được</th>
                  <th className="px-3 py-3 text-right">Chênh lệch</th>
                  <th className="px-4 py-3 text-right">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const hasCount = Object.prototype.hasOwnProperty.call(
                    countedMap,
                    item.id
                  );
                  const actual = hasCount ? countedMap[item.id] : item.stock_sheets;
                  const diff = hasCount ? actual - item.stock_sheets : 0;

                  return (
                    <tr
                      key={item.id}
                      className={
                        diff < 0
                          ? "bg-rose-50/50"
                          : diff > 0
                          ? "bg-emerald-50/40"
                          : "hover:bg-slate-50/60"
                      }
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-black text-slate-900">
                            {item.pet_code}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {item.thickness_mm}mm
                          </span>
                          {item.color_name && (
                            <span className="text-slate-500 truncate max-w-[140px]">
                              {item.color_name}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                          {item.rack_location ? (
                            <span className="inline-flex items-center gap-0.5 font-bold text-indigo-700">
                              <MapPin className="h-3 w-3" />
                              {item.rack_location}
                            </span>
                          ) : (
                            <span className="text-amber-700 font-semibold">
                              ⚠ Chưa gắn kệ CAD
                            </span>
                          )}
                          {item.batch_lot && (
                            <span className="font-mono text-slate-500">
                              Lô: {item.batch_lot}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-black text-slate-800 text-sm tabular-nums">
                        {item.stock_sheets}t
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCount(item, actual - 1)}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 font-black text-slate-700"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            value={hasCount ? countedMap[item.id] : ""}
                            placeholder={String(item.stock_sheets)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === "") {
                                setCountedMap((prev) => {
                                  const next = { ...prev };
                                  delete next[item.id];
                                  return next;
                                });
                              } else {
                                setCount(item, Number(raw) || 0);
                              }
                            }}
                            className="w-16 h-8 rounded-lg border border-slate-300 bg-white text-center font-black text-sm tabular-nums focus:border-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setCount(item, actual + 1)}
                            className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 font-black text-slate-700"
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-black text-sm tabular-nums">
                        {!hasCount ? (
                          <span className="text-slate-300">—</span>
                        ) : diff === 0 ? (
                          <span className="text-emerald-600">0</span>
                        ) : diff < 0 ? (
                          <span className="text-rose-600">{diff}t</span>
                        ) : (
                          <span className="text-emerald-700">+{diff}t</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {!hasCount ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                            Chưa đếm
                          </span>
                        ) : diff === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Khớp 100%
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            <AlertTriangle className="h-3 w-3" />
                            {diff < 0 ? "Thiếu thực tế" : "Dư thực tế"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Commit Bar */}
      {canCommitAudit && auditSummary.diffs.length > 0 && (
        <div className="rounded-2xl border-2 border-slate-900 bg-slate-900 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 space-y-1">
            <div className="text-xs font-extrabold text-amber-400">
              Sẵn sàng chốt kiểm kê & cân kho cho {auditSummary.diffs.length} mã bị lệch:
            </div>
            <input
              type="text"
              value={auditReason}
              onChange={(e) => setAuditReason(e.target.value)}
              placeholder="Ghi chú biên bản kiểm kê (VD: Kiểm kê cuối tuần 22/12)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={committing}
            onClick={() => void handleCommitStocktake()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-5 py-3 text-xs sm:text-sm font-black shrink-0 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {committing
              ? "Đang cân kho..."
              : `Chốt Kiểm Kê & Cân Kho (${auditSummary.diffs.length} mã)`}
          </button>
        </div>
      )}

      {/* Batch Print Rack & PET Lot QR Labels Modal */}
      <Modal
        open={qrPrintModalOpen}
        onClose={() => setQrPrintModalOpen(false)}
        ariaLabel="In bộ Tem QR dán kệ & mã lô PET"
      >
        <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
          <div className="no-print flex items-center justify-between px-5 py-3.5 bg-slate-900 text-white shrink-0">
            <div>
              <div className="text-sm font-extrabold">
                In bộ Tem QR dán trực tiếp lên từng Kệ & Tầng PET ({inventory.length} tem)
              </div>
              <div className="text-[11px] text-slate-300">
                Dán lên mặt kệ H1/H2/H3 — Thủ kho & Thợ CNC giơ điện thoại quét QR là sáng đèn đúng vị trí & hiện tồn kho ngay!
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2 text-xs font-black"
              >
                <Printer className="h-4 w-4" />
                In tất cả Tem QR
              </button>
              <button
                type="button"
                onClick={() => setQrPrintModalOpen(false)}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-50">
            {inventory.map((item) => {
              const qrPayload = item.rack_location || item.pet_code;
              const matrix = generateQrMatrix(qrPayload);
              const size = matrix.length;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border-2 border-slate-900 bg-white p-3 flex items-center gap-3 break-inside-avoid"
                >
                  <svg
                    viewBox={`0 0 ${size} ${size}`}
                    className="w-16 h-16 shrink-0"
                    shapeRendering="crispEdges"
                  >
                    <rect width={size} height={size} fill="#ffffff" />
                    {matrix.map((row, r) =>
                      row.map((cell, c) =>
                        cell ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c}
                            y={r}
                            width={1}
                            height={1}
                            fill="#0f172a"
                          />
                        ) : null
                      )
                    )}
                  </svg>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      CVN ACOUSTICS • PET
                    </div>
                    <div className="text-base font-black text-slate-900 leading-tight">
                      {item.pet_code} • {item.thickness_mm}mm
                    </div>
                    <div className="text-[11px] font-bold text-slate-600 truncate">
                      {item.color_name || "—"}
                    </div>
                    <div className="text-[11px] font-extrabold text-indigo-800">
                      📍 {item.rack_location || "Chưa gắn kệ"}
                    </div>
                    {item.batch_lot && (
                      <div className="text-[10px] font-mono font-bold text-slate-500">
                        Lô: {item.batch_lot}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
