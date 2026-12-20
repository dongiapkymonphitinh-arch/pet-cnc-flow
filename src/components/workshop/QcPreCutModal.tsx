"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import type { ProductionOrder, QcPreCutData } from "@/lib/types";

interface QcPreCutModalProps {
  order: ProductionOrder | null;
  batchLot?: string;
  rackLocation?: string;
  onSaved: (updated: ProductionOrder) => void;
  onClose: () => void;
}

/**
 * Nén ảnh trực tiếp trên điện thoại (< 1200px, JPEG 0.78) để upload 4G và gọi AI Vision trong ~2 giây
 */
async function compressImageToBase64(file: File): Promise<{
  base64: string;
  dataUrl: string;
  blob: Blob;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được ảnh chụp."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Ảnh không hợp lệ."));
      img.onload = () => {
        const maxSide = 1200;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Trình duyệt không hỗ trợ nén ảnh."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
        const base64 = dataUrl.split(",")[1] || "";
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Lỗi chuyển đổi ảnh."));
              return;
            }
            resolve({ base64, dataUrl, blob });
          },
          "image/jpeg",
          0.78
        );
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export function QcPreCutModal({
  order,
  batchLot,
  rackLocation,
  onSaved,
  onClose,
}: QcPreCutModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { showToast } = useToast();

  const existing = order?.qc_pre_cut ?? null;
  const [sameBatch, setSameBatch] = useState(existing?.same_batch ?? true);
  const [surfaceClean, setSurfaceClean] = useState(existing?.surface_clean ?? true);
  const [thicknessGrainOk, setThicknessGrainOk] = useState(
    existing?.thickness_grain_ok ?? true
  );
  const [note, setNote] = useState(existing?.note ?? "");

  const [photoPreview, setPhotoPreview] = useState<string | null>(
    existing?.photo_url ?? null
  );
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    risk: "OK" | "WARN" | "REJECT";
    summary: string;
    findings: string[];
    recommendation: string;
  } | null>(
    existing?.ai_verdict
      ? {
          risk: existing.ai_risk ?? "OK",
          summary: existing.ai_verdict,
          findings: existing.ai_findings ?? [],
          recommendation: "",
        }
      : null
  );
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  const handleCaptureAndAnalyze = async (file: File | null) => {
    if (!file) return;
    setAiLoading(true);
    try {
      const { base64, dataUrl, blob } = await compressImageToBase64(file);
      setPhotoPreview(dataUrl);
      setCompressedBlob(blob);

      const res = await fetch("/api/ai/qc-inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: "image/jpeg",
          petCode: order.pet_code,
          thicknessMm: order.thickness_mm,
          gate: "PRE_CUT",
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          risk: "OK" | "WARN" | "REJECT";
          summary: string;
          findings: string[];
          recommendation: string;
        };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "AI không phân tích được ảnh lúc này.");
      }
      setAiResult(json.data);
      if (json.data.risk === "REJECT") {
        setSurfaceClean(false);
      }
      showToast({
        type:
          json.data.risk === "OK"
            ? "success"
            : json.data.risk === "REJECT"
            ? "error"
            : "warning",
        title:
          json.data.risk === "OK"
            ? "AI QC: Tấm đồng màu & sạch, đạt chuẩn cắt!"
            : json.data.risk === "REJECT"
            ? "AI QC PHÁT HIỆN LỖI — Dừng cắt & kiểm tra tấm ngay!"
            : "AI QC: Cần thợ soi kỹ lại dưới đèn xưởng",
      });
    } catch (err) {
      showToast({
        type: "warning",
        title: "Chưa gọi được AI soi ảnh (vẫn lưu ảnh QC bình thường)",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveQc = async (passed: boolean) => {
    setSaving(true);
    try {
      let uploadedUrl: string | null = existing?.photo_url ?? null;
      if (compressedBlob) {
        try {
          const path = `qc-precut/${order.order_code}-${Date.now()}.jpg`;
          const { error: upErr } = await supabase.storage
            .from("handover-photos")
            .upload(path, compressedBlob, {
              contentType: "image/jpeg",
              upsert: true,
            });
          if (!upErr) {
            const { data: pub } = supabase.storage
              .from("handover-photos")
              .getPublicUrl(path);
            uploadedUrl = pub.publicUrl || null;
          }
        } catch {
          // non-blocking
        }
      }

      const payload: QcPreCutData = {
        passed,
        same_batch: sameBatch,
        surface_clean: surfaceClean,
        thickness_grain_ok: thicknessGrainOk,
        photo_url: uploadedUrl,
        ai_risk: aiResult?.risk ?? null,
        ai_verdict: aiResult?.summary ?? null,
        ai_findings: aiResult?.findings ?? [],
        note: note.trim() || null,
      };

      const { data, error } = await supabase.rpc("save_order_qc_gate", {
        p_order_id: order.id,
        p_gate: "PRE_CUT",
        p_payload: payload,
      });
      if (error) throw error;

      if (data) onSaved(data as ProductionOrder);
      showToast({
        type: passed ? "success" : "warning",
        title: passed
          ? `QC-1 ĐẠT cho ${order.order_code} — Sẵn sàng cắt CNC!`
          : `Đã ghi cảnh báo QC-1 tấm lỗi cho ${order.order_code}`,
        description: passed
          ? "Đã lưu dấu vết kiểm màu & bề mặt trước khi hạ dao."
          : "Hãy báo Thủ kho đổi tấm nguyên lành trước khi đưa lên bàn máy Amor.",
      });
      onClose();
    } catch (err) {
      showToast({
        type: "error",
        title: "Chưa lưu được QC-1",
        description:
          err instanceof Error
            ? err.message
            : "Hãy chạy file SQL v4_smart_warehouse_and_qc.sql trên Supabase.",
      });
    } finally {
      setSaving(false);
    }
  };

  const allChecked = sameBatch && surfaceClean && thicknessGrainOk;

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      disableClose={saving || aiLoading}
      ariaLabel={`Kiểm QC-1 trước cắt ${order.order_code}`}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase text-indigo-700">
              <ShieldCheck className="h-4 w-4" />
              Cổng QC-1 Trước Cắt (Chặn cắt nhầm tấm lệch màu / dơ)
            </div>
            <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
              {order.order_code} — {order.pet_code} ({order.thickness_mm}mm ×{" "}
              {order.planned_sheets} tấm)
            </h3>
            {(rackLocation || batchLot) && (
              <p className="text-[11px] text-slate-600 mt-0.5">
                {rackLocation ? `📍 ${rackLocation}` : ""}{" "}
                {batchLot ? `• 🏷️ Lô chuẩn: ${batchLot}` : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* 1-tap Camera + AI Vision */}
          <div className="space-y-2.5">
            <label className="flex items-center justify-center gap-2 w-full min-h-[54px] rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100/70 text-indigo-900 font-extrabold text-sm cursor-pointer px-4 transition-colors">
              {aiLoading ? (
                <>
                  <Sparkles className="h-5 w-5 animate-pulse text-indigo-600" />
                  AI đang soi màu & bề mặt tấm (2 giây)...
                </>
              ) : (
                <>
                  <Camera className="h-5 w-5 text-indigo-600" />
                  📸 Chụp ảnh xếp các tấm cạnh nhau → AI soi lệch màu/vết dơ
                </>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={aiLoading}
                className="hidden"
                onChange={(e) => {
                  void handleCaptureAndAnalyze(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>

            {photoPreview && (
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={photoPreview}
                  alt="Ảnh QC-1 trước cắt"
                  className="w-full max-h-48 object-cover"
                />
              </div>
            )}

            {aiResult && (
              <div
                className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                  aiResult.risk === "OK"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                    : aiResult.risk === "REJECT"
                    ? "border-rose-300 bg-rose-50 text-rose-950"
                    : "border-amber-300 bg-amber-50 text-amber-950"
                }`}
              >
                <div className="flex items-center gap-1.5 font-extrabold">
                  {aiResult.risk === "OK" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  )}
                  <span>AI Vision: {aiResult.summary}</span>
                </div>
                {aiResult.findings.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 opacity-90">
                    {aiResult.findings.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                )}
                {aiResult.recommendation && (
                  <div className="font-bold pt-0.5">
                    → {aiResult.recommendation}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3 Glove-Friendly Checkboxes */}
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-600">
              Checklist 3 chạm trước khi hạ dao:
            </div>
            {(
              [
                [
                  sameBatch,
                  setSameBatch,
                  "1. Cùng 1 Mã Lô & so màu dưới đèn xưởng KHÔNG bị lệch sắc",
                ],
                [
                  surfaceClean,
                  setSurfaceClean,
                  "2. Bề mặt sạch, không ố bẩn / vết dầu / rách / móp cạnh",
                ],
                [
                  thicknessGrainOk,
                  setThicknessGrainOk,
                  `3. Đúng độ dày ${order.thickness_mm}mm & đúng chiều vân (nếu mã CVLK / Veneer)`,
                ],
              ] as const
            ).map(([checked, setter, label], idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setter(!checked)}
                className={`w-full min-h-[48px] flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-sm font-bold transition-colors ${
                  checked
                    ? "border-emerald-300 bg-emerald-50/70 text-emerald-950"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <span
                  className={`h-5 w-5 rounded-md flex items-center justify-center shrink-0 border ${
                    checked
                      ? "bg-emerald-600 border-emerald-600 text-white"
                      : "border-slate-300 bg-white"
                  }`}
                >
                  {checked ? "✓" : ""}
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ghi chú thêm (VD: Đã đổi 1 tấm bị móp góc lấy từ kệ A2...)"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs sm:text-sm"
          />

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              disabled={saving || aiLoading}
              onClick={() => void handleSaveQc(false)}
              className="flex-1 h-12 rounded-2xl border-2 border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs sm:text-sm font-extrabold disabled:opacity-50"
            >
              ⚠ Báo Tấm Lỗi (Đổi tấm trước cắt)
            </button>
            <button
              type="button"
              disabled={saving || aiLoading || !allChecked}
              onClick={() => void handleSaveQc(true)}
              className="flex-[1.5] h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm disabled:opacity-50"
            >
              {saving ? "Đang lưu..." : "✓ QC-1 Đạt — Cho phép cắt CNC"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
