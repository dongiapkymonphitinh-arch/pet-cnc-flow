"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  GENERATED_RACKS,
  matchZoneIdFromLocation,
  RACK_PICKER_OPTIONS,
} from "@/lib/inventory/warehouseMapData";
import { Modal } from "@/components/ui/Modal";
import { getTodayDateVN } from "@/lib/types";

interface DraftInvoiceItem {
  uid: string;
  petCode: string;
  colorName: string;
  thicknessMm: number;
  sheets: number;
  batchLot: string;
  rackLocation: string;
  existingBatchLot: string;
  note: string;
}

interface AiInvoiceStockInModalProps {
  open: boolean;
  onClose: () => void;
}

async function compressImageToBase64(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được file ảnh."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File không phải ảnh hợp lệ."));
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Trình duyệt không hỗ trợ nén ảnh."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        const base64 = dataUrl.split(",")[1] ?? "";
        resolve({ base64, mimeType: "image/jpeg", previewUrl: dataUrl });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AiInvoiceStockInModal({
  open,
  onClose,
}: AiInvoiceStockInModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { inventory, refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [invoiceCode, setInvoiceCode] = useState("");
  const [items, setItems] = useState<DraftInvoiceItem[]>([]);

  // Tìm danh sách các ô kệ CAD (H1/H2/H3) hiện đang trống để tự động gợi ý xếp hàng
  const emptyCadSlots = useMemo(() => {
    const occupied = new Set<string>();
    for (const inv of inventory) {
      const { zoneId, tier } = matchZoneIdFromLocation(inv.rack_location);
      if (zoneId && tier) {
        occupied.add(`${zoneId}:${tier}`);
      } else if (zoneId) {
        occupied.add(`${zoneId}:H1`);
      }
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

  const handleSelectImage = async (file: File | null) => {
    if (!file) return;
    setParsing(true);
    try {
      const { base64, mimeType, previewUrl: url } =
        await compressImageToBase64(file);
      setPreviewUrl(url);

      const res = await fetch("/api/ai/parse-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mimeType }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        supplierName?: string;
        invoiceCode?: string;
        batchLotSuggestion?: string;
        items?: Array<{
          petCode: string;
          colorName: string;
          thicknessMm: number;
          sheets: number;
          note: string;
        }>;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        throw new Error(json.error || "AI không đọc được ảnh phiếu nhập.");
      }

      setSupplierName(json.supplierName || "");
      setInvoiceCode(json.invoiceCode || "");
      const lot =
        json.batchLotSuggestion ||
        `LOT-${getTodayDateVN().replace(/-/g, "").slice(2)}`;

      let emptyIdx = 0;
      const mapped: DraftInvoiceItem[] = (json.items ?? []).map((it, idx) => {
        const existing = inventory.find(
          (inv) =>
            inv.pet_code.toUpperCase() === it.petCode.toUpperCase() &&
            inv.thickness_mm === it.thicknessMm
        );
        let suggestedRack = existing?.rack_location || "";
        if (!suggestedRack && emptyIdx < emptyCadSlots.length) {
          suggestedRack = emptyCadSlots[emptyIdx++];
        }
        return {
          uid: `inv-${Date.now()}-${idx}`,
          petCode: it.petCode,
          colorName: it.colorName || existing?.color_name || "",
          thicknessMm: it.thicknessMm,
          sheets: it.sheets,
          batchLot: lot,
          rackLocation: suggestedRack,
          existingBatchLot: existing?.batch_lot || "",
          note: it.note || "",
        };
      });

      setItems(mapped);
      showToast({
        type: mapped.length > 0 ? "success" : "warning",
        title:
          mapped.length > 0
            ? `AI đọc thành công ${mapped.length} dòng tấm PET từ ảnh phiếu!`
            : "AI chưa thấy dòng tấm PET nào trên ảnh — bạn có thể thêm tay.",
        description: "Đã tự gợi ý vị trí kệ trống trên Sơ đồ CAD 2D.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Lỗi đọc ảnh phiếu nhập",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setParsing(false);
    }
  };

  const handleUpdateItem = (uid: string, patch: Partial<DraftInvoiceItem>) => {
    setItems((prev) =>
      prev.map((x) => (x.uid === uid ? { ...x, ...patch } : x))
    );
  };

  const handleAddManualRow = () => {
    const todayLot = `LOT-${getTodayDateVN().replace(/-/g, "").slice(2)}`;
    setItems((prev) => [
      ...prev,
      {
        uid: `inv-m-${Date.now()}`,
        petCode: "",
        colorName: "",
        thicknessMm: 9,
        sheets: 10,
        batchLot: todayLot,
        rackLocation: emptyCadSlots[prev.length] || "",
        existingBatchLot: "",
        note: "",
      },
    ]);
  };

  const handleCommitStockIn = async () => {
    const validItems = items.filter(
      (x) => x.petCode.trim().length > 0 && x.sheets > 0
    );
    if (validItems.length === 0) {
      showToast({
        type: "warning",
        title: "Chưa có dòng hàng hợp lệ để nhập kho",
      });
      return;
    }

    setCommitting(true);
    let successCount = 0;
    try {
      const notePrefix = [
        "AI Nhập kho từ phiếu NCC",
        supplierName ? `NCC: ${supplierName}` : "",
        invoiceCode ? `Phiếu: ${invoiceCode}` : "",
      ]
        .filter(Boolean)
        .join(" • ");

      for (const row of validItems) {
        const normPet = row.petCode.trim().toUpperCase();
        // 1. Cộng tồn kho bằng RPC adjust_pet_stock (p_delta_sheets < 0 => CỘNG KHO)
        const { error: stockErr } = await supabase.rpc("adjust_pet_stock", {
          p_pet_code: normPet,
          p_thickness_mm: Number(row.thicknessMm),
          p_delta_sheets: -Math.abs(Math.round(row.sheets)),
          p_tx_type: "IMPORT",
          p_note: `${notePrefix}${row.note ? ` (${row.note})` : ""}`,
          p_order_id: null,
          p_order_code: invoiceCode || null,
          p_color_name: row.colorName.trim() || null,
        });
        if (stockErr) throw stockErr;

        // 2. Gắn vị trí kệ & mã lô mới (nếu có)
        if (row.rackLocation.trim() || row.batchLot.trim()) {
          const { data: invRow } = await supabase
            .from("warehouse_inventory")
            .select("id")
            .eq("pet_code", normPet)
            .eq("thickness_mm", Number(row.thicknessMm))
            .maybeSingle();

          if (invRow?.id) {
            await supabase.rpc("update_pet_location", {
              p_inventory_id: invRow.id,
              p_rack_location: row.rackLocation.trim(),
              p_batch_lot: row.batchLot.trim().toUpperCase(),
              p_rack_photo_url: null,
            });
          }
        }
        successCount += 1;
      }

      await refreshAll();
      showToast({
        type: "success",
        title: `Đã nhập kho thành công ${successCount} dòng tấm PET!`,
        description: "Tồn kho, nhật ký nhập & vị trí kệ CAD đã được cập nhật đồng bộ.",
      });
      setItems([]);
      setPreviewUrl(null);
      onClose();
    } catch (err) {
      showToast({
        type: "error",
        title: `Mới nhập được ${successCount}/${validItems.length} dòng`,
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={parsing || committing}
      ariaLabel="AI Chụp ảnh phiếu nhập kho NCC"
    >
      <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-900 text-white shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Gemini Vision • Nhập kho 0đ không cần gõ tay
            </div>
            <h3 className="text-base sm:text-lg font-extrabold mt-1">
              Chụp ảnh Phiếu Giao Hàng / Hóa Đơn NCC → Tự cộng tồn kho & Gợi ý kệ trống CAD
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Hệ thống tự chuẩn hóa mã PET, cảnh báo khác mã lô và gợi ý sẵn ô tầng H1/H2/H3 còn trống trên sơ đồ kho.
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
          {/* Upload / Camera Zone */}
          <div className="flex flex-col sm:flex-row items-center gap-4 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 p-4">
            <label className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-3 text-xs sm:text-sm font-extrabold text-white cursor-pointer shadow-sm shrink-0">
              <Camera className="h-4 w-4" />
              {parsing
                ? "AI đang đọc phiếu..."
                : previewUrl
                ? "Chụp / Chọn ảnh phiếu khác"
                : "Chụp ảnh / Tải phiếu nhập NCC"}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={parsing}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  void handleSelectImage(f);
                }}
              />
            </label>

            <div className="text-xs text-slate-600 flex-1 space-y-1">
              <div className="font-bold text-slate-900">
                Mẹo chụp rõ nét: Đặt phiếu phẳng, đủ sáng, rõ cột Mã màu & Số lượng tấm.
              </div>
              <div>
                Đang còn <strong className="text-indigo-700">{emptyCadSlots.length} ô kệ trống</strong> trên Sơ đồ CAD 108 ô để tự động xếp hàng mới.
              </div>
            </div>

            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="Ảnh phiếu nhập kho"
                className="h-20 w-28 object-cover rounded-xl border border-slate-200 shrink-0"
              />
            )}
          </div>

          {/* Supplier & Invoice Meta */}
          {(items.length > 0 || supplierName || invoiceCode) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Nhà cung cấp
                </label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Tên NCC..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Số phiếu / Hóa đơn NCC
                </label>
                <input
                  type="text"
                  value={invoiceCode}
                  onChange={(e) => setInvoiceCode(e.target.value)}
                  placeholder="VD: PNK-2612-01"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono font-bold uppercase"
                />
              </div>
            </div>
          )}

          {/* Extracted Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold uppercase text-slate-500">
                Danh sách tấm PET chuẩn bị cộng kho ({items.length} dòng)
              </div>
              <button
                type="button"
                onClick={handleAddManualRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm dòng
              </button>
            </div>

            {items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Chụp ảnh phiếu nhập kho ở trên để AI tự bóc tách toàn bộ danh sách tấm PET trong 3 giây.
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((row) => {
                  const lotDiffWarning =
                    row.existingBatchLot &&
                    row.batchLot &&
                    row.existingBatchLot.toUpperCase() !==
                      row.batchLot.toUpperCase();

                  return (
                    <div
                      key={row.uid}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={row.petCode}
                          onChange={(e) =>
                            handleUpdateItem(row.uid, {
                              petCode: e.target.value,
                            })
                          }
                          placeholder="Mã PET"
                          className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono uppercase font-black"
                        />
                        <input
                          type="text"
                          value={row.colorName}
                          onChange={(e) =>
                            handleUpdateItem(row.uid, {
                              colorName: e.target.value,
                            })
                          }
                          placeholder="Tên màu"
                          className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                        />
                        <select
                          value={row.thicknessMm}
                          onChange={(e) =>
                            handleUpdateItem(row.uid, {
                              thicknessMm: Number(e.target.value),
                            })
                          }
                          className="sm:col-span-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-xs font-bold"
                        >
                          <option value={9}>9mm</option>
                          <option value={12}>12mm</option>
                          <option value={18}>18mm</option>
                          <option value={27}>27mm</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={row.sheets}
                          onChange={(e) =>
                            handleUpdateItem(row.uid, {
                              sheets: Number(e.target.value),
                            })
                          }
                          title="Số tấm nhập"
                          className="sm:col-span-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-black text-center tabular-nums"
                        />
                        <input
                          type="text"
                          value={row.batchLot}
                          onChange={(e) =>
                            handleUpdateItem(row.uid, {
                              batchLot: e.target.value,
                            })
                          }
                          placeholder="Mã Lô"
                          className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono uppercase font-bold"
                        />
                        <div className="sm:col-span-3 flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                          <input
                            type="text"
                            list="ai-stockin-racks"
                            value={row.rackLocation}
                            onChange={(e) =>
                              handleUpdateItem(row.uid, {
                                rackLocation: e.target.value,
                              })
                            }
                            placeholder="Vị trí kệ CAD"
                            className="w-full rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs font-bold text-indigo-950"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) =>
                              prev.filter((x) => x.uid !== row.uid)
                            )
                          }
                          className="sm:col-span-1 flex justify-end text-slate-400 hover:text-rose-600"
                          title="Xóa dòng"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {lotDiffWarning && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                          Lưu ý lệch màu: Kho đang có lô cũ{" "}
                          <strong className="font-mono">{row.existingBatchLot}</strong> — cân nhắc xếp sang ô tầng khác để tránh trộn 2 lô!
                        </div>
                      )}
                    </div>
                  );
                })}
                <datalist id="ai-stockin-racks">
                  {emptyCadSlots.slice(0, 30).map((s) => (
                    <option key={s} value={s} />
                  ))}
                  {RACK_PICKER_OPTIONS.map((z) => (
                    <option key={z.id} value={z.label} />
                  ))}
                </datalist>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={committing}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={committing || items.length === 0}
            onClick={() => void handleCommitStockIn()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs sm:text-sm font-extrabold text-white disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {committing
              ? "Đang cộng kho..."
              : `Duyệt & Cộng kho toàn bộ (${items.length} dòng)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
