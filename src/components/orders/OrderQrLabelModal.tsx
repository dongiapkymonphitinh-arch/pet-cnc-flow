"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, QrCode, X } from "lucide-react";
import { generateQrMatrix } from "@/lib/qr/qrSvg";
import { formatDateVN, type ProductionOrder } from "@/lib/types";

interface OrderQrLabelModalProps {
  order: ProductionOrder | null;
  operatorName?: string;
  onClose: () => void;
}

export function OrderQrLabelModal({
  order,
  operatorName,
  onClose,
}: OrderQrLabelModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (!order) return;
    document.body.classList.add("printing-qs-quote");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("printing-qs-quote");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [order, onClose]);

  const qrUrl = useMemo(() => {
    if (!order) return "";
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://pet-cnc-flow.vercel.app";
    return `${origin}/orders?code=${encodeURIComponent(order.order_code)}`;
  }, [order]);

  const matrix = useMemo(() => (qrUrl ? generateQrMatrix(qrUrl) : []), [qrUrl]);

  if (!mounted || !order) return null;

  const size = matrix.length;
  const goodSheets = Math.max(
    0,
    (order.actual_sheets ?? order.planned_sheets) - (order.defect_sheets ?? 0)
  );

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Tem QR kiện hàng ${order.order_code}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="qs-print-portal fixed inset-0 z-[75] bg-slate-900/60 backdrop-blur-sm overflow-y-auto p-4 flex items-center justify-center"
    >
      <div className="qs-print-sheet w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="no-print flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
            <QrCode className="h-4 w-4 text-slate-700" />
            In Tem QR Dán Kiện Hàng — {order.order_code}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              In Tem
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Label Card (fits thermal 100x70mm or A6/A4) */}
        <div className="p-5 print:p-2">
          <div className="rounded-xl border-2 border-slate-900 p-4 space-y-3 bg-white">
            <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center">
                  CVN
                </div>
                <div>
                  <div className="text-xs font-black tracking-tight text-slate-900">
                    CVN ACOUSTICS®
                  </div>
                  <div className="text-[10px] font-semibold text-slate-600">
                    TEM KIỆN HÀNG SẢN XUẤT CNC
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-black text-slate-900 leading-none">
                  {order.order_code}
                </div>
                <div className="text-[10px] font-bold text-slate-500 mt-0.5">
                  Hạn: {formatDateVN(order.due_date)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4">
              {/* Pure Offline SVG QR */}
              <div className="shrink-0 p-1.5 border border-slate-300 rounded-lg bg-white">
                <svg
                  width="116"
                  height="116"
                  viewBox={`-2 -2 ${size + 4} ${size + 4}`}
                  shapeRendering="crispEdges"
                  aria-label="Mã QR truy xuất lệnh sản xuất"
                >
                  <rect
                    x={-2}
                    y={-2}
                    width={size + 4}
                    height={size + 4}
                    fill="#ffffff"
                  />
                  {matrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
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
              </div>

              <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    Công trình / Dự án
                  </div>
                  <div className="font-extrabold text-slate-900 leading-snug break-words">
                    {order.project_name}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <div className="rounded-lg bg-slate-100 px-2 py-1.5">
                    <div className="text-[9px] font-bold uppercase text-slate-500">
                      Mã PET
                    </div>
                    <div className="text-xs font-black text-slate-900">
                      {order.pet_code} • {order.thickness_mm}mm
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900 text-white px-2 py-1.5">
                    <div className="text-[9px] font-bold uppercase text-slate-300">
                      Số lượng đạt
                    </div>
                    <div className="text-xs font-black text-amber-400">
                      {goodSheets} tấm
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-[10px] text-slate-600">
              <span>
                Vận hành: <strong>{operatorName || "Xưởng CNC CVN"}</strong>
              </span>
              <span>Quét QR bằng camera để xem dấu vết điện tử</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
