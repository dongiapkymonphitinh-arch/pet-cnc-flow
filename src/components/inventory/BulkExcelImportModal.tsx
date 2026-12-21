"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  GENERATED_RACKS,
  matchZoneIdFromLocation,
} from "@/lib/inventory/warehouseMapData";
import { Modal } from "@/components/ui/Modal";
import { getTodayDateVN } from "@/lib/types";

interface BulkPetRow {
  petCode: string;
  colorName: string;
  thicknessMm: number;
  sheets: number;
  batchLot: string;
  rackLocation: string;
}

interface BulkExcelImportModalProps {
  open: boolean;
  onClose: () => void;
}

const SAMPLE_CVN_TSV = `BS010\tXám nhạt tiêu chuẩn\t9\t45\tLOT-2612\tKệ C1 - Tầng H1
BS012\tXám đậm xi măng\t9\t38\tLOT-2612\tKệ C1 - Tầng H2
BS001\tTrắng kem\t9\t30\tLOT-2612\tKệ C1 - Tầng H3
BS025\tXanh navy\t9\t24\tLOT-2612\tKệ C2 - Tầng H1
BS033\tĐen tuyền\t9\t28\tLOT-2612\tKệ C2 - Tầng H2
BS010\tXám nhạt tiêu chuẩn\t12\t22\tLOT-2612\tKệ D1 - Tầng H1
BS012\tXám đậm xi măng\t12\t18\tLOT-2612\tKệ D1 - Tầng H2
CVBP01\tVân gỗ sồi sáng\t9\t20\tLOT-2612\tKệ H1 - Tầng H1`;

export function BulkExcelImportModal({
  open,
  onClose,
}: BulkExcelImportModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { inventory, refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const [rawText, setRawText] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  const emptyCadSlots = useMemo(() => {
    const occupied = new Set<string>();
    for (const inv of inventory) {
      const { zoneId, tier } = matchZoneIdFromLocation(inv.rack_location);
      if (zoneId && tier) occupied.add(`${zoneId}:${tier}`);
      else if (zoneId) occupied.add(`${zoneId}:H1`);
    }
    const slots: string[] = [];
    for (const r of GENERATED_RACKS) {
      for (const c of r.cells) {
        if (!occupied.has(`${r.id}:${c.tier}`)) {
          slots.push(`Kệ ${r.id} - Tầng ${c.tier}`);
        }
      }
    }
    return slots;
  }, [inventory]);

  const parsedRows = useMemo<BulkPetRow[]>(() => {
    const defaultLot = `LOT-${getTodayDateVN().replace(/-/g, "").slice(2)}`;
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const out: BulkPetRow[] = [];
    let slotIdx = 0;

    for (const line of lines) {
      // Hỗ trợ dán từ Excel (Tab), CSV (phẩy) hoặc dấu chấm phẩy
      const cols = line.includes("\t")
        ? line.split("\t").map((c) => c.trim())
        : line.split(/[,;]/).map((c) => c.trim().replace(/^"|"$/g, ""));

      if (cols.length < 2) continue;
      const firstUpper = cols[0].toUpperCase();
      // Bỏ qua dòng tiêu đề Excel
      if (
        firstUpper.includes("MÃ") ||
        firstUpper === "PET_CODE" ||
        firstUpper === "CODE" ||
        firstUpper === "STT"
      ) {
        continue;
      }

      const petCode = firstUpper.replace(/\s+/g, "");
      if (!petCode) continue;

      let colorName = "";
      let thicknessMm = 9;
      let sheets = 0;
      let batchLot = defaultLot;
      let rackLocation = "";

      if (cols.length === 2) {
        // Dạng siêu gọn: Mã PET | Số tấm
        sheets = Math.round(Number(cols[1]) || 0);
      } else if (cols.length === 3) {
        // Mã PET | Độ dày | Số tấm  HOẶC  Mã PET | Tên màu | Số tấm
        const c1Num = Number(cols[1]);
        if ([9, 12, 18, 27].includes(c1Num)) {
          thicknessMm = c1Num;
          sheets = Math.round(Number(cols[2]) || 0);
        } else {
          colorName = cols[1];
          sheets = Math.round(Number(cols[2]) || 0);
        }
      } else {
        // Đủ cột: Mã PET | Tên màu | Độ dày | Số tấm | [Mã lô] | [Vị trí kệ]
        colorName = cols[1] || "";
        const rawT = Number(cols[2]);
        thicknessMm = [9, 12, 18, 27].includes(rawT) ? rawT : 9;
        sheets = Math.round(Number(cols[3]) || 0);
        if (cols[4]) batchLot = cols[4].toUpperCase();
        if (cols[5]) rackLocation = cols[5];
      }

      if (sheets <= 0) continue;
      if (!rackLocation && slotIdx < emptyCadSlots.length) {
        rackLocation = emptyCadSlots[slotIdx++];
      }

      out.push({
        petCode,
        colorName,
        thicknessMm,
        sheets,
        batchLot,
        rackLocation,
      });
    }

    return out;
  }, [rawText, emptyCadSlots]);

  const handleUploadCsv = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ""));
    };
    reader.readAsText(file, "utf-8");
  };

  const handleBulkImport = async () => {
    if (parsedRows.length === 0) return;
    setImporting(true);
    setProgress({ done: 0, total: parsedRows.length });

    let okCount = 0;
    try {
      for (let i = 0; i < parsedRows.length; i++) {
        const r = parsedRows[i];
        const { error: stockErr } = await supabase.rpc("adjust_pet_stock", {
          p_pet_code: r.petCode,
          p_thickness_mm: r.thicknessMm,
          p_delta_sheets: -Math.abs(r.sheets),
          p_tx_type: "IMPORT",
          p_note: "Nhập kho hàng loạt từ Excel / Bảng kiểm kê",
          p_order_id: null,
          p_order_code: null,
          p_color_name: r.colorName || null,
        });
        if (stockErr) throw stockErr;

        if (r.rackLocation || r.batchLot) {
          const { data: invRow } = await supabase
            .from("warehouse_inventory")
            .select("id")
            .eq("pet_code", r.petCode)
            .eq("thickness_mm", r.thicknessMm)
            .maybeSingle();

          if (invRow?.id) {
            await supabase.rpc("update_pet_location", {
              p_inventory_id: invRow.id,
              p_rack_location: r.rackLocation,
              p_batch_lot: r.batchLot,
              p_rack_photo_url: null,
            });
          }
        }
        okCount += 1;
        setProgress({ done: okCount, total: parsedRows.length });
      }

      await refreshAll();
      showToast({
        type: "success",
        title: `Đã nhập kho hàng loạt thành công ${okCount} mã tấm PET!`,
        description: "Toàn bộ tồn kho & vị trí kệ trên Sơ đồ CAD 2D đã tự sáng đèn.",
      });
      setRawText("");
      onClose();
    } catch (err) {
      showToast({
        type: "error",
        title: `Mới nhập được ${okCount}/${parsedRows.length} mã`,
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={importing}
      ariaLabel="Nhập nhanh tồn kho PET từ Excel / CSV"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-900 text-white shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-300">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Nạp hàng loạt 10–100 mã PET trong 5 giây
            </div>
            <h3 className="text-base sm:text-lg font-extrabold mt-1">
              Dán thẳng bảng từ Excel / Google Sheets hoặc tải file CSV
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Cột chuẩn: <code className="text-amber-300">Mã PET | Tên màu | Độ dày (9/12/18/27) | Số tấm | Mã Lô | Kệ CAD</code> (cột trống hệ thống tự gợi ý kệ CAD!).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-extrabold text-slate-800 cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-indigo-600" />
              Chọn file .CSV / .TSV
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => {
                  handleUploadCsv(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>

            <button
              type="button"
              onClick={() => setRawText(SAMPLE_CVN_TSV)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 text-xs font-extrabold text-indigo-800"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Điền thử 8 mã PET chuẩn CVN
            </button>
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Copy các dòng trong Excel rồi Ctrl+V vào đây...\nVD:\nBS010\tXám nhạt\t9\t45\tLOT-2612\tKệ C1 - Tầng H1`}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-mono focus:bg-white focus:border-slate-900 focus:outline-none"
          />

          {parsedRows.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-100 px-3 py-2 text-xs font-extrabold text-slate-700">
                Xem trước {parsedRows.length} mã PET sẵn sàng nhập kho:
              </div>
              <div className="max-h-52 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-1.5 text-left">Mã PET</th>
                      <th className="px-2 py-1.5 text-left">Tên màu</th>
                      <th className="px-2 py-1.5 text-center">Dày</th>
                      <th className="px-2 py-1.5 text-right">Số tấm</th>
                      <th className="px-2 py-1.5 text-left">Mã Lô</th>
                      <th className="px-3 py-1.5 text-left">Kệ CAD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 font-mono font-black text-slate-900">
                          {r.petCode}
                        </td>
                        <td className="px-2 py-1.5 text-slate-600">
                          {r.colorName || "—"}
                        </td>
                        <td className="px-2 py-1.5 text-center font-bold">
                          {r.thicknessMm}mm
                        </td>
                        <td className="px-2 py-1.5 text-right font-black text-emerald-700 tabular-nums">
                          +{r.sheets}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[11px]">
                          {r.batchLot}
                        </td>
                        <td className="px-3 py-1.5 font-bold text-indigo-700">
                          {r.rackLocation || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={importing || parsedRows.length === 0}
            onClick={() => void handleBulkImport()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs sm:text-sm font-extrabold text-white disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {importing
              ? `Đang nạp ${progress.done}/${progress.total}...`
              : `Nhập hàng loạt (${parsedRows.length} mã PET)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
