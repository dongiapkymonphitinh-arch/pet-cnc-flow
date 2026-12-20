"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import {
  calcBoqLineTotals,
  type ProjectFinancialSummary,
} from "@/lib/qs/calculations";
import {
  formatDateVN,
  formatVnd,
  type QsBoqItem,
  type QsProject,
} from "@/lib/types";
import { CVN_COMMERCIAL_TERMS } from "@/lib/ai/cvnKnowledgeBase";

interface QsPrintableQuoteModalProps {
  project: QsProject;
  items: QsBoqItem[];
  financials: ProjectFinancialSummary;
  onClose: () => void;
}

export function QsPrintableQuoteModal({
  project,
  items,
  financials,
  onClose,
}: QsPrintableQuoteModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.classList.add("printing-qs-quote");

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove("printing-qs-quote");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  if (!mounted) return null;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Báo giá ${project.quote_code}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="qs-print-portal fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-sm overflow-y-auto p-3 sm:p-6"
    >
      <div className="qs-print-sheet mx-auto max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="text-sm font-bold text-slate-800 truncate pr-3">
            Xem trước Báo Giá / Bảng Khối Lượng BOQ — {project.quote_code}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" />
              In / Lưu PDF Báo Giá
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-200"
              aria-label="Đóng xem trước báo giá"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="p-6 sm:p-10 print:p-0 space-y-6 text-slate-900">
          {/* Header CVN Acoustics */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-slate-900">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-slate-900 text-amber-400 font-black text-base flex items-center justify-center shrink-0">
                CVN
              </div>
              <div>
                <div className="text-lg font-black tracking-tight text-slate-900">
                  CVN ACOUSTICS
                </div>
                <div className="text-xs font-semibold text-amber-600">
                  The Value of Silence!
                </div>
              </div>
            </div>
            <div className="text-xs text-slate-600 sm:text-right leading-relaxed">
              <div className="font-bold text-slate-900">
                CÔNG TY TNHH VIỆT NAM LÂU ĐÀI
              </div>
              <div>VP: 30 Đường 218 Cao Lỗ, P. Chánh Hưng, TP.HCM</div>
              <div>Xưởng: 251 Hoàng Hữu Nam, P. Tăng Nhơn Phú, TP.HCM</div>
              <div>Hotline: 0989 50 51 54 • tieuamcacham.com • MST: 0309759441</div>
            </div>
          </div>

          {/* Document Title */}
          <div className="text-center space-y-1">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight uppercase">
              BẢNG BÁO GIÁ & BÓC TÁCH KHỐI LƯỢNG (BOQ)
            </h1>
            <div className="text-xs text-slate-500 font-medium">
              Số báo giá:{" "}
              <strong className="text-slate-900">{project.quote_code}</strong> •
              Ngày lập:{" "}
              <strong className="text-slate-900">
                {formatDateVN(project.created_at)}
              </strong>
              {project.contract_code ? (
                <>
                  {" "}
                  • Số HĐ:{" "}
                  <strong className="text-slate-900">
                    {project.contract_code}
                  </strong>
                </>
              ) : null}
            </div>
          </div>

          {/* Customer Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs sm:text-sm">
            <div>
              <span className="text-slate-500">Khách hàng: </span>
              <strong className="text-slate-900">{project.customer_name}</strong>
            </div>
            <div>
              <span className="text-slate-500">Công trình / Dự án: </span>
              <strong className="text-slate-900">{project.project_name}</strong>
            </div>
            {project.customer_phone && (
              <div>
                <span className="text-slate-500">Điện thoại: </span>
                <strong className="text-slate-900">
                  {project.customer_phone}
                </strong>
              </div>
            )}
            {project.site_address && (
              <div>
                <span className="text-slate-500">Địa điểm: </span>
                <strong className="text-slate-900">{project.site_address}</strong>
              </div>
            )}
          </div>

          {/* BOQ Table */}
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-900 text-white text-left">
                  <th className="px-3 py-2.5 font-bold w-10 text-center">STT</th>
                  <th className="px-3 py-2.5 font-bold">Hạng mục / Quy cách</th>
                  <th className="px-3 py-2.5 font-bold text-center">Mã PET</th>
                  <th className="px-3 py-2.5 font-bold text-center">ĐVT</th>
                  <th className="px-3 py-2.5 font-bold text-right">KL / SL</th>
                  <th className="px-3 py-2.5 font-bold text-right">Đơn giá</th>
                  <th className="px-3 py-2.5 font-bold text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 border-b border-slate-300">
                {items.map((item, idx) => {
                  const { linePrice } = calcBoqLineTotals(item);
                  const cleanColor =
                    item.color_name && !/^MAT-[ABC]$/i.test(item.color_name.trim())
                      ? item.color_name.trim()
                      : "";
                  const cleanNote = (item.note || "")
                    .replace(/\bMAT-[ABC]\b\s*•?\s*/gi, "")
                    .trim();

                  return (
                    <tr key={item.id || idx}>
                      <td className="px-3 py-2.5 text-center text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {item.item_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.category === "PET_PANEL" && (
                            <span>
                              Dày {item.thickness_mm || 9}mm
                              {item.area_m2 > 0 ? ` • DT: ${item.area_m2}m²` : ""}
                              {cleanColor ? ` • ${cleanColor}` : ""}
                            </span>
                          )}
                          {cleanNote ? ` ${cleanNote}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-slate-700">
                        {item.pet_code || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center">{item.unit}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatVnd(item.unit_price)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900">
                        {formatVnd(linePrice)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="print-keep-together flex justify-end">
            <div className="w-full sm:w-80 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Cộng trước chiết khấu:</span>
                <span className="tabular-nums font-semibold text-slate-900">
                  {formatVnd(financials.subtotalBeforeDiscount)}
                </span>
              </div>
              {financials.discountAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Chiết khấu:</span>
                  <span className="tabular-nums font-semibold text-rose-600">
                    -{formatVnd(financials.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Thuế GTGT ({project.vat_pct}%):</span>
                <span className="tabular-nums font-semibold text-slate-900">
                  {formatVnd(financials.vatAmount)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t-2 border-slate-900 text-base font-black text-slate-900">
                <span>TỔNG THANH TOÁN:</span>
                <span className="tabular-nums">
                  {formatVnd(financials.revenueAfterVat)}
                </span>
              </div>
            </div>
          </div>

          {project.notes && (
            <div className="print-keep-together rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700">
              <span className="font-bold text-slate-900">
                Ghi chú riêng cho dự án:{" "}
              </span>
              {project.notes}
            </div>
          )}

          {/* Official CVN Commercial & Payment Terms (Verified 13/11/2026) */}
          <div className="print-keep-together grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[11px] leading-relaxed text-slate-700">
            <div className="space-y-1">
              <div className="font-extrabold uppercase text-slate-900 tracking-wide">
                Điều khoản thương mại & Bảo hành
              </div>
              <div>
                • <strong>Hiệu lực báo giá:</strong> {CVN_COMMERCIAL_TERMS.quoteValidityDays} ngày kể từ ngày lập.
              </div>
              <div>
                • <strong>Vận chuyển:</strong> {CVN_COMMERCIAL_TERMS.freeShippingText}
              </div>
              <div>
                • <strong>Bảo hành:</strong> {CVN_COMMERCIAL_TERMS.warrantyMonths} tháng (phản hồi kỹ thuật trong {CVN_COMMERCIAL_TERMS.warrantyResponseHours} giờ).
              </div>
              <div>
                • <strong>Lưu ý:</strong> {CVN_COMMERCIAL_TERMS.cancellationPolicy}
              </div>
            </div>

            <div className="space-y-1 sm:border-l sm:border-slate-200 sm:pl-4">
              <div className="font-extrabold uppercase text-slate-900 tracking-wide">
                Thanh toán & Tài khoản thụ hưởng
              </div>
              <div>• {CVN_COMMERCIAL_TERMS.paymentMaterialOnly}</div>
              <div>• {CVN_COMMERCIAL_TERMS.paymentSupplyInstall}</div>
              <div className="mt-1.5 rounded-lg bg-white border border-slate-200 px-2.5 py-2 text-slate-900">
                <div>
                  <strong>Chủ TK:</strong> {CVN_COMMERCIAL_TERMS.bankOwner}
                </div>
                <div>
                  <strong>Số TK:</strong>{" "}
                  <span className="font-black tracking-wide">
                    {CVN_COMMERCIAL_TERMS.bankAccount}
                  </span>
                </div>
                <div>
                  <strong>Ngân hàng:</strong> {CVN_COMMERCIAL_TERMS.bankName}
                </div>
              </div>
            </div>
          </div>

          {/* Signatures */}
          <div className="print-keep-together grid grid-cols-2 gap-8 pt-6 text-center text-xs">
            <div>
              <div className="font-bold uppercase text-slate-900">
                ĐẠI DIỆN KHÁCH HÀNG
              </div>
              <div className="text-slate-500 mt-0.5">(Ký, ghi rõ họ tên)</div>
              <div className="h-16" />
            </div>
            <div>
              <div className="font-bold uppercase text-slate-900">
                CÔNG TY TNHH VIỆT NAM LÂU ĐÀI
              </div>
              <div className="text-slate-500 mt-0.5">
                (Bộ phận QS / Kinh doanh)
              </div>
              <div className="h-16" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
