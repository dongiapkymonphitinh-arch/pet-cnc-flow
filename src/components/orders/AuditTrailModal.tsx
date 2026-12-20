"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Image as ImageIcon,
  Lock,
  QrCode,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  DEFECT_CATEGORY_LABELS,
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  formatDateTimeVN,
  formatDateVN,
  safeExternalUrl,
  type ProductionOrder,
  type UserRole,
} from "@/lib/types";
import { Modal } from "@/components/ui/Modal";
import { OrderQrLabelModal } from "./OrderQrLabelModal";
import {
  OrderStatusBadge,
  OverdueBadge,
  PaymentStatusBadge,
} from "./OrderStatusBadge";

interface AuditTrailModalProps {
  order: ProductionOrder | null;
  onClose: () => void;
}

export function AuditTrailModal({ order, onClose }: AuditTrailModalProps) {
  const [qrOpen, setQrOpen] = useState(false);

  if (!order) return null;

  const logs = Array.isArray(order.audit_logs) ? order.audit_logs : [];
  const safeCad = safeExternalUrl(order.cad_link);
  const safePhoto = safeExternalUrl(order.warehouse_photo_url);
  const safeDefectPhoto = safeExternalUrl(order.defect_photo_url);

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      ariaLabel={`Dấu vết điện tử lệnh ${order.order_code}`}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900">
                {order.order_code}
              </h2>
              <OrderStatusBadge status={order.status} />
              <OverdueBadge order={order} />
            </div>
            <p className="text-sm font-medium text-slate-600 mt-0.5">
              {order.project_name}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              title="In tem QR dán kiện hàng"
            >
              <QrCode className="h-4 w-4" />
              Tem QR
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {order.status === "COMPLETED" && (
            <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-800">
              <Lock className="h-4 w-4 shrink-0" />
              Lệnh đã hoàn thành & khóa vĩnh viễn trên hệ thống — không thể sửa hoặc xóa dữ liệu.
            </div>
          )}

          {order.status === "REJECTED" && order.reject_reason && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-800">
              <span className="font-bold">Lý do bị từ chối: </span>
              {order.reject_reason}
            </div>
          )}

          {/* Specs Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">
                Vật tư PET
              </div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                {order.pet_code} ({order.thickness_mm}mm)
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">
                Kế hoạch / Thực dùng
              </div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                {order.planned_sheets} /{" "}
                {order.actual_sheets !== null ? order.actual_sheets : "—"} tấm
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">
                Lỗi / Hao hụt
              </div>
              <div
                className={`text-sm font-extrabold mt-0.5 ${
                  order.defect_sheets > 0 ? "text-rose-600" : "text-emerald-700"
                }`}
              >
                {order.defect_sheets} tấm
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 bg-slate-50">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">
                Hạn giao
              </div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                {formatDateVN(order.due_date)}
              </div>
            </div>
          </div>

          {/* Contract & CAD */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-slate-500" />
                <span className="text-slate-600">Hợp đồng:</span>
                <span className="font-bold text-slate-900">
                  {order.contract_code || "Chưa nhập"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <PaymentStatusBadge status={order.payment_status} />
                {order.contract_verified && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    KT đã đối chiếu
                  </span>
                )}
              </div>
            </div>

            {safeCad && (
              <div className="pt-1">
                <a
                  href={safeCad}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 underline underline-offset-2 hover:text-blue-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở File CAD / DXF FINAL
                </a>
              </div>
            )}

            {order.notes && (
              <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                <span className="font-semibold text-slate-700">Ghi chú kỹ thuật: </span>
                {order.notes}
              </p>
            )}

            {order.defect_sheets > 0 && order.defect_category && (
              <div className="text-xs text-rose-800 bg-rose-50 rounded-lg p-2.5 border border-rose-200">
                <span className="font-bold">Phân loại lỗi: </span>
                {DEFECT_CATEGORY_LABELS[order.defect_category]}
                {order.defect_note ? ` — ${order.defect_note}` : ""}
              </div>
            )}
          </div>

          {/* Warehouse Handover Photo */}
          {safePhoto && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                <ImageIcon className="h-4 w-4 text-amber-600" />
                Ảnh chụp bàn giao vật tư từ Thủ kho
              </div>
              <a
                href={safePhoto}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl overflow-hidden border border-slate-200 max-h-60 bg-slate-100"
              >
                <img
                  src={safePhoto}
                  alt={`Ảnh bàn giao lệnh ${order.order_code}`}
                  className="w-full max-h-60 object-contain"
                />
              </a>
            </div>
          )}

          {/* QC-1 Pre-Cut & QC-2 Post-Cut Proof */}
          {(order.qc_pre_cut || order.qc_post_cut) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {order.qc_pre_cut && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    order.qc_pre_cut.passed
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                      : "border-rose-200 bg-rose-50 text-rose-950"
                  }`}
                >
                  <div className="font-extrabold">
                    QC-1 Trước cắt:{" "}
                    {order.qc_pre_cut.passed ? "✓ ĐẠT" : "⚠ CẢNH BÁO"}
                  </div>
                  {order.qc_pre_cut.ai_verdict && (
                    <div className="text-[11px] font-semibold">
                      AI Vision: {order.qc_pre_cut.ai_verdict}
                    </div>
                  )}
                  <div className="text-[10px] opacity-80">
                    {order.qc_pre_cut.checked_by} •{" "}
                    {formatDateTimeVN(order.qc_pre_cut.checked_at)}
                  </div>
                  {safeExternalUrl(order.qc_pre_cut.photo_url) && (
                    <a
                      href={safeExternalUrl(order.qc_pre_cut.photo_url) || "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-lg overflow-hidden border border-black/10 mt-1"
                    >
                      <img
                        src={safeExternalUrl(order.qc_pre_cut.photo_url) || ""}
                        alt="Ảnh QC-1 trước cắt"
                        className="w-full h-28 object-cover"
                      />
                    </a>
                  )}
                </div>
              )}

              {order.qc_post_cut && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                    order.qc_post_cut.passed
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                      : "border-amber-200 bg-amber-50 text-amber-950"
                  }`}
                >
                  <div className="font-extrabold">
                    QC-2 Sau cắt:{" "}
                    {order.qc_post_cut.passed ? "✓ ĐẠT" : "⚠ CHƯA ĐẠT ĐỦ"}
                  </div>
                  <div className="text-[11px] space-y-0.5">
                    <div>
                      {order.qc_post_cut.dimension_ok ? "✓" : "✗"} Kích thước ±0,5mm & góc V
                    </div>
                    <div>
                      {order.qc_post_cut.count_and_label_ok ? "✓" : "✗"} Đủ món & ghi mã mặt sau
                    </div>
                    <div>
                      {order.qc_post_cut.packed_qr_ok ? "✓" : "✗"} Đóng kiện & dán Tem QR
                    </div>
                  </div>
                  <div className="text-[10px] opacity-80">
                    {order.qc_post_cut.checked_by} •{" "}
                    {formatDateTimeVN(order.qc_post_cut.checked_at)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* QC Defect Photo */}
          {safeDefectPhoto && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 uppercase tracking-wider">
                <ImageIcon className="h-4 w-4 text-rose-600" />
                Ảnh chụp lỗi QC tại máy CNC
              </div>
              <a
                href={safeDefectPhoto}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl overflow-hidden border border-rose-200 max-h-60 bg-rose-50/40"
              >
                <img
                  src={safeDefectPhoto}
                  alt={`Ảnh lỗi QC lệnh ${order.order_code}`}
                  className="w-full max-h-60 object-contain"
                />
              </a>
            </div>
          )}

          {/* Electronic Audit Trail Timeline */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Dấu vết điện tử thay chữ ký tay ({logs.length} bước)
            </div>

            {logs.length === 0 ? (
              <p className="text-sm text-slate-500 italic">Chưa có lịch sử thao tác.</p>
            ) : (
              <ol className="relative border-l-2 border-slate-200 ml-3 space-y-4">
                {logs.map((log, idx) => {
                  const roleKey = log.actor_role as UserRole;
                  const roleLabel = ROLE_LABELS[roleKey] ?? log.actor_role;
                  const roleBadge =
                    ROLE_BADGE_CLASSES[roleKey] ??
                    "bg-slate-100 text-slate-700 border-slate-200";
                  return (
                    <li key={`${log.at}-${idx}`} className="ml-5 relative">
                      <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full bg-blue-600 ring-4 ring-white" />
                      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {log.actor_name}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${roleBadge}`}
                            >
                              {roleLabel}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatDateTimeVN(log.at)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-800 mt-1">
                          {log.action}
                        </p>
                        {log.note && (
                          <p className="text-xs text-slate-600 mt-1 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                            Ghi chú: {log.note}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </div>

      {qrOpen && (
        <OrderQrLabelModal
          order={order}
          onClose={() => setQrOpen(false)}
        />
      )}
    </Modal>
  );
}
