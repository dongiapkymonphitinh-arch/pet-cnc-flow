"use client";

import React from "react";
import { MapPin, X } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import {
  CVN_MAP_IMAGE,
  CVN_MAP_VIEWBOX,
  GENERATED_RACKS,
  GENERATED_ZONES,
  matchZoneIdFromLocation,
} from "@/lib/inventory/warehouseMapData";

interface RackSpotlightModalProps {
  open: boolean;
  rackLocation: string;
  petCode: string;
  thicknessMm: number;
  batchLot?: string;
  onClose: () => void;
}

export function RackSpotlightModal({
  open,
  rackLocation,
  petCode,
  thicknessMm,
  batchLot,
  onClose,
}: RackSpotlightModalProps) {
  const { zoneId, tier } = matchZoneIdFromLocation(rackLocation);

  const targetRack = GENERATED_RACKS.find((r) => r.id === zoneId);
  const targetZone = GENERATED_ZONES.find((z) => z.id === zoneId);
  const targetCell =
    targetRack && tier
      ? targetRack.cells.find((c) => c.tier === tier)
      : undefined;

  const targetRect = targetCell ?? targetRack ?? targetZone ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel={`Vị trí kệ ${rackLocation || petCode}`}
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-900 text-white">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-300">
              <MapPin className="h-3.5 w-3.5" />
              Định vị trên Sơ đồ Kho CAD CVN (19/11/2026)
            </div>
            <h3 className="text-base sm:text-lg font-extrabold mt-1">
              {petCode} ({thicknessMm}mm) —{" "}
              <span className="text-amber-300">
                {rackLocation || "Chưa gắn vị trí kệ"}
              </span>
            </h3>
            {batchLot && (
              <p className="text-xs text-slate-300 font-mono mt-0.5">
                Lấy đúng Lô: {batchLot}
              </p>
            )}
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

        <div className="p-3 sm:p-4 space-y-3 bg-slate-50">
          {!targetRect && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              Chưa khớp được mã kệ chuẩn (VD: Kệ C2 - Tầng H1, Gác trên, Hàng lẻ 1...) từ vị trí{" "}
              <strong>{rackLocation || "(trống)"}</strong>. Hãy gắn vị trí chuẩn trên trang Tồn kho → Sơ đồ Kho 2D.
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-2 overflow-x-auto">
            <div className="min-w-[620px]">
              <svg
                viewBox={`${CVN_MAP_VIEWBOX.x} ${CVN_MAP_VIEWBOX.y} ${CVN_MAP_VIEWBOX.w} ${CVN_MAP_VIEWBOX.h}`}
                className="w-full h-auto block select-none"
                role="img"
                aria-label="Sơ đồ kho CAD định vị kệ"
              >
                <image
                  href={CVN_MAP_IMAGE}
                  x={CVN_MAP_VIEWBOX.x}
                  y={CVN_MAP_VIEWBOX.y}
                  width={CVN_MAP_VIEWBOX.w}
                  height={CVN_MAP_VIEWBOX.h}
                  preserveAspectRatio="xMidYMid meet"
                />

                {/* Dim non-target racks lightly when we have a match */}
                {targetRack && (
                  <rect
                    x={targetRack.x - 3}
                    y={targetRack.y - 3}
                    width={targetRack.w + 6}
                    height={targetRack.h + 6}
                    rx={4}
                    fill="rgba(250, 204, 21, 0.25)"
                    stroke="#d97706"
                    strokeWidth={3}
                  />
                )}

                {targetRect && (
                  <g>
                    <rect
                      x={targetRect.x}
                      y={targetRect.y}
                      width={targetRect.w}
                      height={targetRect.h}
                      rx={3}
                      fill="rgba(250, 204, 21, 0.72)"
                      stroke="#b45309"
                      strokeWidth={3.2}
                    />
                    <circle
                      cx={targetRect.x + targetRect.w / 2}
                      cy={targetRect.y + targetRect.h / 2}
                      r={18}
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth={3}
                      strokeDasharray="6 4"
                    />
                    <rect
                      x={Math.max(
                        CVN_MAP_VIEWBOX.x + 8,
                        Math.min(
                          CVN_MAP_VIEWBOX.x + CVN_MAP_VIEWBOX.w - 115,
                          targetRect.x + targetRect.w / 2 - 55
                        )
                      )}
                      y={Math.max(CVN_MAP_VIEWBOX.y + 6, targetRect.y - 26)}
                      width={110}
                      height={20}
                      rx={5}
                      fill="#0f172a"
                    />
                    <text
                      x={Math.max(
                        CVN_MAP_VIEWBOX.x + 63,
                        Math.min(
                          CVN_MAP_VIEWBOX.x + CVN_MAP_VIEWBOX.w - 60,
                          targetRect.x + targetRect.w / 2
                        )
                      )}
                      y={Math.max(CVN_MAP_VIEWBOX.y + 19, targetRect.y - 13)}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="900"
                      fill="#fbbf24"
                    >
                      {zoneId}
                      {tier ? ` • ${tier}` : ""}
                    </text>
                  </g>
                )}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
