"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Eraser,
  FileCheck2,
  Printer,
  Save,
  X,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import {
  formatDateTimeVN,
  formatDateVN,
  safeExternalUrl,
  type ProjectPipeline,
} from "@/lib/types";

interface AcceptanceDocumentModalProps {
  open: boolean;
  project: ProjectPipeline | null;
  docType: "DELIVERY" | "ACCEPTANCE";
  existingSignatureUrl?: string | null;
  signerNameDefault?: string;
  onSaveSignature?: (signatureDataUrl: string, signerName: string) => Promise<void>;
  onClose: () => void;
}

export function AcceptanceDocumentModal({
  open,
  project,
  docType,
  existingSignatureUrl,
  signerNameDefault,
  onSaveSignature,
  onClose,
}: AcceptanceDocumentModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [signerName, setSignerName] = useState(
    signerNameDefault || project?.customer_name || ""
  );
  const [saving, setSaving] = useState(false);
  const [savedSignature, setSavedSignature] = useState<string | null>(
    existingSignatureUrl ?? null
  );

  useEffect(() => {
    setSavedSignature(existingSignatureUrl ?? null);
    setSignerName(signerNameDefault || project?.customer_name || "");
    setHasStroke(false);
  }, [existingSignatureUrl, signerNameDefault, project?.customer_name, open]);

  if (!project) return null;

  const getPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e, canvas);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setDrawing(true);
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e, canvas);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setDrawing(false);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    setSavedSignature(null);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke || !onSaveSignature) return;
    setSaving(true);
    try {
      const dataUrl = canvas.toDataURL("image/png");
      await onSaveSignature(dataUrl, signerName.trim() || project.customer_name);
      setSavedSignature(dataUrl);
    } finally {
      setSaving(false);
    }
  };

  const shippingImg = safeExternalUrl(project.shipping_photo_url);
  const acceptanceImg = safeExternalUrl(project.acceptance_photo_url);
  const surveyZones = Array.isArray(project.survey_data?.zones)
    ? project.survey_data.zones
    : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel="Biên bản Giao nhận & Nghiệm thu điện tử"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[94vh]">
        {/* Toolbar (hidden when printing) */}
        <div className="no-print flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-amber-400" />
            <div>
              <div className="text-sm font-extrabold">
                {docType === "DELIVERY"
                  ? "Biên Bản Giao Nhận Hàng Hóa (B5)"
                  : "Biên Bản Nghiệm Thu Công Trình Điện Tử (B6)"}
              </div>
              <div className="text-[11px] text-slate-300">
                Khách ký tay cảm ứng ngay trên điện thoại → Lưu hồ sơ & In PDF 1 chạm
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2 text-xs font-black"
            >
              <Printer className="h-4 w-4" />
              In / Lưu PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable A4 Document Area */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-5 text-slate-900 bg-white">
          {/* Official Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b-2 border-slate-900 pb-4">
            <div>
              <div className="text-base font-black tracking-tight text-slate-900">
                CÔNG TY TNHH CVN ACOUSTICS VIỆT NAM
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                Xưởng sản xuất: 251 Hoàng Hữu Nam, P. Long Thạnh Mỹ, TP. Thủ Đức, TP.HCM
              </div>
              <div className="text-xs text-slate-600">
                Hotline kỹ thuật & bảo hành • Hệ thống quản lý CVN Flow
              </div>
            </div>
            <div className="text-left sm:text-right text-xs">
              <div className="font-mono font-black text-sm text-slate-900">
                SỐ: {project.project_code}
              </div>
              <div className="text-slate-500">
                Ngày lập: {formatDateVN(new Date().toISOString())}
              </div>
            </div>
          </div>

          <div className="text-center space-y-1">
            <h2 className="text-lg sm:text-xl font-black uppercase tracking-wide">
              {docType === "DELIVERY"
                ? "BIÊN BẢN GIAO NHẬN VẬT TƯ TIÊU ÂM PET"
                : "BIÊN BẢN NGHIỆM THU HOÀN THÀNH LẮP ĐẶT"}
            </h2>
            <p className="text-xs text-slate-500 italic">
              (Xác nhận khối lượng, quy cách kỹ thuật và hiện trạng bàn giao công trình)
            </p>
          </div>

          {/* Parties & Project Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-0">
            <div className="space-y-1">
              <div>
                <strong>Công trình:</strong> {project.project_name}
              </div>
              <div>
                <strong>Chủ đầu tư / Khách hàng:</strong> {project.customer_name}
              </div>
              <div>
                <strong>SĐT liên hệ:</strong> {project.customer_phone || "—"}
              </div>
            </div>
            <div className="space-y-1">
              <div>
                <strong>Địa chỉ thi công:</strong> {project.site_address || "—"}
              </div>
              <div>
                <strong>Quy cách PET:</strong> {project.pet_code_hint || "Tấm tiêu âm PET"}{" "}
                {project.thickness_mm}mm • ~{project.estimated_area_m2}m²
              </div>
              <div>
                <strong>Lệnh SX liên kết:</strong> {project.linked_order_codes || "—"}
              </div>
            </div>
          </div>

          {/* Installed Scope / Survey Zones Table */}
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-600">
              1. Hạng mục & Khối lượng bàn giao
            </div>
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold">
                  <tr>
                    <th className="px-3 py-2 text-left">STT</th>
                    <th className="px-3 py-2 text-left">Khu vực / Hạng mục</th>
                    <th className="px-3 py-2 text-left">Kích thước / Quy cách</th>
                    <th className="px-3 py-2 text-left">Ghi chú hiện trạng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {surveyZones.length > 0 ? (
                    surveyZones.map((z, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-bold">{idx + 1}</td>
                        <td className="px-3 py-2 font-bold">{z.zoneName}</td>
                        <td className="px-3 py-2 font-mono">
                          {z.widthMm} × {z.heightMmWithSkirting}mm (cao lắp {z.installHeightM}m)
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {z.obstacles || "Đạt chuẩn thẩm mỹ & kỹ thuật CVN"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="px-3 py-2 font-bold">1</td>
                      <td className="px-3 py-2 font-bold">
                        {project.item_summary || project.project_name}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {project.pet_code_hint || "PET"} {project.thickness_mm}mm (~
                        {project.estimated_area_m2}m²)
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {project.acceptance_note ||
                          project.shipping_note ||
                          "Đủ số lượng, đúng mã màu, không cong vênh"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Evidence Photos */}
          {(shippingImg || acceptanceImg) && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase text-slate-600">
                2. Hình ảnh xác thực tại công trình
              </div>
              <div className="grid grid-cols-2 gap-3">
                {shippingImg && (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={shippingImg}
                      alt="Ảnh giao hàng"
                      className="w-full h-36 object-cover"
                    />
                    <div className="px-2.5 py-1 text-[10px] font-bold text-slate-600 bg-slate-50">
                      Ảnh giao hàng ({formatDateTimeVN(project.shipped_at)})
                    </div>
                  </div>
                )}
                {acceptanceImg && (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={acceptanceImg}
                      alt="Ảnh nghiệm thu"
                      className="w-full h-36 object-cover"
                    />
                    <div className="px-2.5 py-1 text-[10px] font-bold text-slate-600 bg-slate-50">
                      Ảnh nghiệm thu ({formatDateTimeVN(project.accepted_at)})
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Signatures Block */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            {/* Representative CVN */}
            <div className="rounded-xl border border-slate-200 p-4 text-center space-y-2">
              <div className="text-xs font-extrabold uppercase text-slate-700">
                ĐẠI DIỆN BÊN GIAO / THI CÔNG (CVN)
              </div>
              <div className="h-28 flex flex-col items-center justify-center rounded-lg bg-emerald-50/50 border border-emerald-200/70">
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                <div className="text-xs font-black text-emerald-900 mt-1">
                  ĐÃ XÁC THỰC ĐIỆN TỬ
                </div>
                <div className="text-[11px] text-emerald-800">
                  {project.accepted_by || project.shipped_by || "CVN Acoustics"}
                </div>
              </div>
            </div>

            {/* Customer Interactive e-Signature Pad */}
            <div className="rounded-xl border border-slate-200 p-4 text-center space-y-2">
              <div className="text-xs font-extrabold uppercase text-slate-700">
                ĐẠI DIỆN KHÁCH HÀNG KÝ XÁC NHẬN
              </div>

              {savedSignature ? (
                <div className="space-y-2">
                  <div className="h-28 rounded-lg border border-indigo-200 bg-indigo-50/30 flex items-center justify-center p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={savedSignature}
                      alt="Chữ ký điện tử khách hàng"
                      className="max-h-24 object-contain"
                    />
                  </div>
                  <div className="text-xs font-extrabold text-slate-900">
                    {signerName || project.customer_name}
                  </div>
                  {onSaveSignature && (
                    <button
                      type="button"
                      onClick={handleClear}
                      className="no-print text-[11px] font-bold text-rose-600 hover:underline"
                    >
                      Ký lại chữ ký mới
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <canvas
                    ref={canvasRef}
                    width={420}
                    height={140}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="w-full h-28 rounded-lg border-2 border-dashed border-indigo-300 bg-indigo-50/20 touch-none cursor-crosshair"
                  />
                  <input
                    type="text"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="Họ tên người ký nhận..."
                    className="no-print w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-center"
                  />
                  {onSaveSignature && (
                    <div className="no-print flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleClear}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        Xóa nét
                      </button>
                      <button
                        type="button"
                        disabled={!hasStroke || saving}
                        onClick={() => void handleSave()}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {saving ? "Đang lưu..." : "Lưu chữ ký vào hồ sơ"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
