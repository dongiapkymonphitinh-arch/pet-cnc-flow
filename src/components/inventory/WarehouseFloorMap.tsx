"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  CVN_MAP_IMAGE,
  CVN_MAP_VIEWBOX,
  CVN_WAREHOUSE_ZONES,
  GENERATED_RACKS,
  GENERATED_ZONES,
  matchZoneIdFromLocation,
  type WarehouseMapZone,
} from "@/lib/inventory/warehouseMapData";
import type { WarehouseInventory } from "@/lib/types";

type TierKey = "H1" | "H2" | "H3";

export function WarehouseFloorMap() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory, refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const canAssign = ["MANAGER", "WAREHOUSE", "ACCOUNTANT"].includes(
    currentProfile.role
  );

  const [search, setSearch] = useState("");
  const [selectedZoneId, setSelectedZoneId] = useState<string>("C1");
  const [selectedTier, setSelectedTier] = useState<TierKey | "ALL">("ALL");
  const [assignPetId, setAssignPetId] = useState<string>("");
  const [assignTier, setAssignTier] = useState<TierKey>("H1");
  const [assignBatch, setAssignBatch] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const [showRackBadges, setShowRackBadges] = useState<boolean>(true);

  // Map inventory items onto exact CVN CAD zones & individual tier cells
  const zoneInventoryMap = useMemo(() => {
    const map: Record<
      string,
      Array<{ item: WarehouseInventory; tier: string | null }>
    > = {};
    for (const item of inventory) {
      const { zoneId, tier } = matchZoneIdFromLocation(item.rack_location);
      if (zoneId) {
        if (!map[zoneId]) map[zoneId] = [];
        map[zoneId].push({ item, tier });
      }
    }
    return map;
  }, [inventory]);

  const unassignedItems = useMemo(
    () =>
      inventory.filter(
        (item) => !matchZoneIdFromLocation(item.rack_location).zoneId
      ),
    [inventory]
  );

  // Search matching zones & exact tier cells (by PET code, color, batch, or zone name)
  const { matchedZoneIds, matchedCellKeys } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const zSet = new Set<string>();
    const cSet = new Set<string>();
    if (!q) return { matchedZoneIds: zSet, matchedCellKeys: cSet };

    for (const z of CVN_WAREHOUSE_ZONES) {
      if (
        z.id.toLowerCase().includes(q) ||
        z.label.toLowerCase().includes(q) ||
        z.shortLabel.toLowerCase().includes(q)
      ) {
        zSet.add(z.id);
        if (z.cells) {
          for (const c of z.cells) cSet.add(`${z.id}:${c.tier}`);
        }
      }
    }

    for (const [zId, entries] of Object.entries(zoneInventoryMap)) {
      for (const e of entries) {
        const hit =
          e.item.pet_code.toLowerCase().includes(q) ||
          e.item.color_name.toLowerCase().includes(q) ||
          (e.item.batch_lot || "").toLowerCase().includes(q);
        if (hit) {
          zSet.add(zId);
          if (e.tier && ["H1", "H2", "H3"].includes(e.tier)) {
            cSet.add(`${zId}:${e.tier}`);
          } else {
            // Item assigned to rack without explicit tier -> highlight all 3 tiers
            cSet.add(`${zId}:H1`);
            cSet.add(`${zId}:H2`);
            cSet.add(`${zId}:H3`);
          }
        }
      }
    }

    return { matchedZoneIds: zSet, matchedCellKeys: cSet };
  }, [search, zoneInventoryMap]);

  const selectedZone: WarehouseMapZone =
    CVN_WAREHOUSE_ZONES.find((z) => z.id === selectedZoneId) ??
    CVN_WAREHOUSE_ZONES[0];

  const allSelectedEntries = zoneInventoryMap[selectedZone.id] ?? [];
  const filteredSelectedEntries = useMemo(() => {
    if (selectedZone.kind !== "RACK_3TIER" || selectedTier === "ALL") {
      return allSelectedEntries;
    }
    return allSelectedEntries.filter(
      (e) => e.tier === selectedTier || !e.tier
    );
  }, [allSelectedEntries, selectedZone.kind, selectedTier]);

  const handleSelectCell = (rackId: string, tier: TierKey) => {
    setSelectedZoneId(rackId);
    setSelectedTier(tier);
    setAssignTier(tier);
  };

  const handleSelectZone = (zoneId: string) => {
    setSelectedZoneId(zoneId);
    setSelectedTier("ALL");
  };

  const handleAssignToSelectedZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignPetId) {
      showToast({
        type: "warning",
        title: "Chọn 1 mã tấm PET để gắn vào vị trí này",
      });
      return;
    }
    setSaving(true);
    try {
      const locLabel =
        selectedZone.kind === "RACK_3TIER"
          ? `Kệ ${selectedZone.id} - Tầng ${assignTier}`
          : selectedZone.label;

      const targetItem = inventory.find((i) => i.id === assignPetId);
      const { error } = await supabase.rpc("update_pet_location", {
        p_inventory_id: assignPetId,
        p_rack_location: locLabel,
        p_batch_lot:
          assignBatch.trim().toUpperCase() || targetItem?.batch_lot || "",
        p_rack_photo_url: null,
      });
      if (error) throw error;

      showToast({
        type: "success",
        title: `Đã xếp ${targetItem?.pet_code || "tấm PET"} vào ${locLabel}`,
        description:
          "Thủ kho & CNC giờ nhìn thấy ngay vị trí này trên bản vẽ CAD & điện thoại!",
      });
      setAssignPetId("");
      setAssignBatch("");
      await refreshAll();
    } catch (err) {
      showToast({
        type: "error",
        title: "Chưa gắn được vị trí kệ",
        description:
          err instanceof Error
            ? err.message
            : "Hãy chạy file SQL RUN_ALL_V3_V4_UPGRADES.sql trên Supabase trước.",
      });
    } finally {
      setSaving(false);
    }
  };

  const assignedCount = inventory.length - unassignedItems.length;
  const totalCells = GENERATED_RACKS.reduce((s, r) => s + r.cells.length, 0);

  return (
    <div className="space-y-4">
      {/* Top Search & Legend Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              <MapPin className="h-3.5 w-3.5" />
              Bản vẽ CAD Gốc 100% — Sơ đồ Kho CVN (19/11/2026) • {GENERATED_RACKS.length} kệ / {totalCells} ô tầng
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
              Tìm mã PET là sáng đèn chính xác từng ô tầng H1 / H2 / H3 trên bản vẽ thật
            </h2>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Gõ mã PET (VD: BS010, CVBP01) hoặc Kệ C2, I4..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-8 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Legend, Zoom & Stats */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-blue-500/30 border border-blue-600" />
              Ô đang có PET ({assignedCount}/{inventory.length} mã đã gắn)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-rose-500/35 border border-rose-600" />
              Sắp hết hàng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-amber-400/35 border border-amber-600" />
              Khu Hàng Lẻ / Phôi dư
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-yellow-300/75 border-2 border-yellow-600" />
              Đang tìm thấy
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unassignedItems.length > 0 && (
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-bold text-amber-800">
                Còn {unassignedItems.length} mã chưa gắn kệ
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowRackBadges((v) => !v)}
              className={`rounded-lg border px-2 py-1 font-bold transition-colors ${
                showRackBadges
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
              title="Hiện / Ẩn nhãn mã kệ A1..J3"
            >
              Nhãn kệ
            </button>
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                disabled={zoom <= 1}
                className="p-1 text-slate-600 hover:text-slate-900 disabled:opacity-30"
                title="Thu nhỏ"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 text-[10px] font-extrabold text-slate-700 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
                disabled={zoom >= 2}
                className="p-1 text-slate-600 hover:text-slate-900 disabled:opacity-30"
                title="Phóng to bản vẽ"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="p-1 text-slate-500 hover:text-slate-900 border-l border-slate-200 ml-0.5"
                  title="Đặt lại 100%"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Vector CAD SVG Map (left) + Selected Rack Inspector (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Interactive CAD SVG Canvas */}
        <div className="xl:col-span-8 rounded-2xl border border-slate-200/90 bg-white p-2.5 sm:p-3.5 shadow-sm overflow-auto max-h-[75vh]">
          <div
            style={{
              width: `${Math.round(zoom * 100)}%`,
              minWidth: `${Math.round(780 * zoom)}px`,
            }}
            className="transition-all duration-150"
          >
            <svg
              viewBox={`${CVN_MAP_VIEWBOX.x} ${CVN_MAP_VIEWBOX.y} ${CVN_MAP_VIEWBOX.w} ${CVN_MAP_VIEWBOX.h}`}
              className="w-full h-auto select-none block rounded-xl bg-white"
              role="img"
              aria-label="Sơ đồ kho xưởng CVN Acoustics 19/11/2026 (bản vẽ CAD vector)"
            >
              {/* Layer 1: Exact Vector CAD Floorplan Background */}
              <image
                href={CVN_MAP_IMAGE}
                x={CVN_MAP_VIEWBOX.x}
                y={CVN_MAP_VIEWBOX.y}
                width={CVN_MAP_VIEWBOX.w}
                height={CVN_MAP_VIEWBOX.h}
                preserveAspectRatio="xMidYMid meet"
                style={{ pointerEvents: "none" }}
              />

              {/* Layer 2: Interactive Functional Zones (Kho kín, Hàng lẻ, Gác trên, Máy CNC, VP) */}
              {GENERATED_ZONES.map((z) => {
                const entries = zoneInventoryMap[z.id] ?? [];
                const isSelected = z.id === selectedZone.id;
                const isMatched = matchedZoneIds.has(z.id);
                const hasLow = entries.some(
                  (e) => e.item.stock_sheets <= e.item.min_stock_sheets
                );

                let fill = "rgba(15, 23, 42, 0.01)";
                let stroke = "transparent";
                let strokeWidth = 1;

                if (isMatched) {
                  fill = "rgba(250, 204, 21, 0.45)";
                  stroke = "#ca8a04";
                  strokeWidth = 2.6;
                } else if (isSelected) {
                  fill = "rgba(79, 70, 229, 0.24)";
                  stroke = "#4338ca";
                  strokeWidth = 2.4;
                } else if (hasLow) {
                  fill = "rgba(244, 63, 94, 0.28)";
                  stroke = "#e11d48";
                  strokeWidth = 1.6;
                } else if (entries.length > 0) {
                  fill = "rgba(37, 99, 235, 0.22)";
                  stroke = "#2563eb";
                  strokeWidth = 1.5;
                } else if (z.kind === "OFFCUT_ZONE") {
                  fill = "rgba(245, 158, 11, 0.14)";
                  stroke = "rgba(217, 119, 6, 0.45)";
                  strokeWidth = 1;
                } else if (z.kind === "TOOL_ROOM") {
                  fill = "rgba(124, 58, 237, 0.12)";
                  stroke = "rgba(124, 58, 237, 0.45)";
                  strokeWidth = 1;
                } else if (z.kind === "MEZZANINE") {
                  fill = "rgba(14, 165, 233, 0.18)";
                  stroke = "rgba(2, 132, 199, 0.6)";
                  strokeWidth = 1.2;
                }

                const totalSheetsHere = entries.reduce(
                  (sum, e) => sum + e.item.stock_sheets,
                  0
                );

                return (
                  <g
                    key={z.id}
                    onClick={() => handleSelectZone(z.id)}
                    className="cursor-pointer group"
                  >
                    <title>
                      {z.label}
                      {entries.length > 0
                        ? ` — ${entries.length} mã (${totalSheetsHere} tấm)`
                        : ""}
                    </title>
                    <rect
                      x={z.x}
                      y={z.y}
                      width={z.w}
                      height={z.h}
                      rx={2}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="transition-colors hover:fill-indigo-500/20 hover:stroke-indigo-600"
                    />
                    {entries.length > 0 && (
                      <g style={{ pointerEvents: "none" }}>
                        <rect
                          x={z.x + z.w - 30}
                          y={z.y + 2}
                          width={28}
                          height={12}
                          rx={3}
                          fill={hasLow ? "#e11d48" : "#1d4ed8"}
                        />
                        <text
                          x={z.x + z.w - 16}
                          y={z.y + 10.5}
                          textAnchor="middle"
                          fontSize="7.5"
                          fontWeight="800"
                          fill="#ffffff"
                        >
                          {totalSheetsHere}t
                        </text>
                      </g>
                    )}
                    {isMatched && (
                      <circle
                        cx={z.x + z.w - 3}
                        cy={z.y + 3}
                        r={5}
                        fill="#eab308"
                        stroke="#ffffff"
                        strokeWidth={1.5}
                      />
                    )}
                  </g>
                );
              })}

              {/* Layer 3: Interactive 36 Racks & 108 Exact Tier Cells (H1 / H2 / H3) */}
              {GENERATED_RACKS.map((rack) => {
                const rackEntries = zoneInventoryMap[rack.id] ?? [];
                const isRackSelected = rack.id === selectedZone.id;
                const isRackMatched = matchedZoneIds.has(rack.id);

                return (
                  <g key={rack.id}>
                    {/* Outer frame highlight when rack is selected */}
                    {isRackSelected && (
                      <rect
                        x={rack.x - 1.5}
                        y={rack.y - 1.5}
                        width={rack.w + 3}
                        height={rack.h + 3}
                        rx={2.5}
                        fill="none"
                        stroke="#4338ca"
                        strokeWidth={2.2}
                        style={{ pointerEvents: "none" }}
                      />
                    )}

                    {/* Individual Tier Cells H1 / H2 / H3 */}
                    {rack.cells.map((cell) => {
                      const cellEntries = rackEntries.filter(
                        (e) => e.tier === cell.tier || (!e.tier && cell.tier === "H1")
                      );
                      const cellSheets = cellEntries.reduce(
                        (sum, e) => sum + e.item.stock_sheets,
                        0
                      );
                      const cellHasLow = cellEntries.some(
                        (e) => e.item.stock_sheets <= e.item.min_stock_sheets
                      );
                      const isCellSelected =
                        isRackSelected && selectedTier === cell.tier;
                      const isCellMatched = matchedCellKeys.has(
                        `${rack.id}:${cell.tier}`
                      );

                      let fill = "rgba(255, 255, 255, 0.01)";
                      let stroke = "transparent";
                      let strokeWidth = 0.8;

                      if (isCellMatched) {
                        fill = "rgba(250, 204, 21, 0.58)";
                        stroke = "#ca8a04";
                        strokeWidth = 2.2;
                      } else if (isCellSelected) {
                        fill = "rgba(79, 70, 229, 0.34)";
                        stroke = "#4338ca";
                        strokeWidth = 2;
                      } else if (cellHasLow) {
                        fill = "rgba(244, 63, 94, 0.36)";
                        stroke = "#e11d48";
                        strokeWidth = 1.4;
                      } else if (cellEntries.length > 0) {
                        fill = "rgba(37, 99, 235, 0.28)";
                        stroke = "#2563eb";
                        strokeWidth = 1.3;
                      } else if (isRackSelected) {
                        fill = "rgba(99, 102, 241, 0.1)";
                      }

                      return (
                        <g
                          key={`${rack.id}-${cell.tier}`}
                          onClick={() => handleSelectCell(rack.id, cell.tier)}
                          className="cursor-pointer"
                        >
                          <title>
                            {`Kệ ${rack.id} - Tầng ${cell.tier}`}
                            {cellEntries.length > 0
                              ? `: ${cellEntries
                                  .map(
                                    (e) =>
                                      `${e.item.pet_code} (${e.item.stock_sheets} tấm)`
                                  )
                                  .join(", ")}`
                              : " (Trống)"}
                          </title>
                          <rect
                            x={cell.x}
                            y={cell.y}
                            width={cell.w}
                            height={cell.h}
                            fill={fill}
                            stroke={stroke}
                            strokeWidth={strokeWidth}
                            className="transition-colors hover:fill-indigo-500/25 hover:stroke-indigo-600"
                          />

                          {/* Compact sheet count badge inside occupied tier cell */}
                          {cellEntries.length > 0 && (
                            <g style={{ pointerEvents: "none" }}>
                              <rect
                                x={cell.x + cell.w - (rack.horizontal ? 21 : 23)}
                                y={cell.y + cell.h - 11.5}
                                width={rack.horizontal ? 20 : 22}
                                height={10.5}
                                rx={2.5}
                                fill={cellHasLow ? "#e11d48" : "#1d4ed8"}
                                fillOpacity={0.92}
                              />
                              <text
                                x={cell.x + cell.w - (rack.horizontal ? 11 : 12)}
                                y={cell.y + cell.h - 3.6}
                                textAnchor="middle"
                                fontSize="6.8"
                                fontWeight="800"
                                fill="#ffffff"
                              >
                                {cellSheets}t
                              </text>
                            </g>
                          )}

                          {/* Ping dot on matched tier cell */}
                          {isCellMatched && (
                            <circle
                              cx={cell.x + cell.w - 3.5}
                              cy={cell.y + 3.5}
                              r={4}
                              fill="#eab308"
                              stroke="#ffffff"
                              strokeWidth={1.3}
                              style={{ pointerEvents: "none" }}
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Compact Rack ID pill (A1..J3) on top-right corner of rack */}
                    {showRackBadges && (
                      <g
                        onClick={() => handleSelectZone(rack.id)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={rack.x + rack.w - 17}
                          y={rack.y - 5}
                          width={17}
                          height={10.5}
                          rx={2.5}
                          fill={
                            isRackMatched
                              ? "#ca8a04"
                              : isRackSelected
                              ? "#4338ca"
                              : rackEntries.length > 0
                              ? "#0f172a"
                              : "#475569"
                          }
                          fillOpacity={0.9}
                        />
                        <text
                          x={rack.x + rack.w - 8.5}
                          y={rack.y + 2.7}
                          textAnchor="middle"
                          fontSize="6.8"
                          fontWeight="800"
                          fill="#ffffff"
                        >
                          {rack.id}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500 font-medium">
            <span>
              Mẹo: Bấm trực tiếp vào từng ô <strong className="text-slate-700">H1 / H2 / H3</strong> trên bản vẽ CAD để xem & gắn nhanh mã PET đúng tầng.
            </span>
            <span className="font-semibold text-slate-600">
              Bản vẽ gốc 19/11/2026 • 251 Hoàng Hữu Nam
            </span>
          </div>
        </div>

        {/* Right Side: Selected Rack / Tier Inspector & 1-Tap Assign */}
        <div className="xl:col-span-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                {selectedZone.areaGroup}
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 mt-1">
                {selectedZone.label}
                {selectedZone.kind === "RACK_3TIER" && selectedTier !== "ALL" && (
                  <span className="ml-2 inline-flex items-center rounded-lg bg-indigo-600 px-2 py-0.5 text-xs font-black text-white align-middle">
                    Tầng {selectedTier}
                  </span>
                )}
              </h3>
              {selectedZone.description && (
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedZone.description}
                </p>
              )}

              {/* Tier Filter Pills for 3-Tier Racks */}
              {selectedZone.kind === "RACK_3TIER" && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTier("ALL")}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                      selectedTier === "ALL"
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Cả kệ ({allSelectedEntries.length})
                  </button>
                  {(["H1", "H2", "H3"] as const).map((t) => {
                    const count = allSelectedEntries.filter(
                      (e) => e.tier === t || (!e.tier && t === "H1")
                    ).length;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setSelectedTier(t);
                          setAssignTier(t);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                          selectedTier === t
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : count > 0
                            ? "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {t} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center shrink-0">
              {selectedZone.shortLabel.slice(0, 4)}
            </div>
          </div>

          {/* Items currently stored in this Rack / Tier */}
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-500 flex items-center justify-between">
              <span>
                Hàng đang nằm tại đây ({filteredSelectedEntries.length})
              </span>
            </div>

            {filteredSelectedEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center space-y-1">
                <Boxes className="h-7 w-7 text-slate-300 mx-auto" />
                <div className="text-xs font-bold text-slate-600">
                  {selectedZone.kind === "RACK_3TIER" && selectedTier !== "ALL"
                    ? `Ô ${selectedZone.id} - Tầng ${selectedTier} đang trống`
                    : "Vị trí này hiện đang trống (chưa gắn mã PET)"}
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {filteredSelectedEntries.map(({ item, tier }) => {
                  const isLow = item.stock_sheets <= item.min_stock_sheets;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                        isLow
                          ? "border-rose-200 bg-rose-50/60"
                          : "border-slate-200 bg-slate-50/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-extrabold text-slate-900">
                            {item.pet_code}
                          </span>
                          <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {item.thickness_mm}mm
                          </span>
                          {tier && (
                            <span className="rounded bg-indigo-600 text-white px-1.5 py-0.5 text-[10px] font-extrabold">
                              {tier}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {item.color_name || "—"}
                          {item.batch_lot ? ` • Lô ${item.batch_lot}` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-base font-black tabular-nums ${
                            isLow ? "text-rose-600" : "text-slate-900"
                          }`}
                        >
                          {item.stock_sheets} tấm
                        </div>
                        <div className="text-[10px] font-bold flex items-center justify-end gap-0.5">
                          {isLow ? (
                            <span className="text-rose-600 inline-flex items-center gap-0.5">
                              <AlertTriangle className="h-3 w-3" /> Thấp
                            </span>
                          ) : (
                            <span className="text-emerald-600 inline-flex items-center gap-0.5">
                              <CheckCircle2 className="h-3 w-3" /> Đủ
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 1-Tap Assign PET Code to this Rack / Tier */}
          {canAssign &&
            (selectedZone.kind === "RACK_3TIER" ||
              selectedZone.kind === "MEZZANINE" ||
              selectedZone.kind === "OFFCUT_ZONE") && (
              <form
                onSubmit={handleAssignToSelectedZone}
                className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5"
              >
                <div className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  Gắn nhanh 1 mã PET vào{" "}
                  {selectedZone.kind === "RACK_3TIER"
                    ? `${selectedZone.label} - ${assignTier}`
                    : selectedZone.label}
                </div>

                <select
                  value={assignPetId}
                  onChange={(e) => setAssignPetId(e.target.value)}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">-- Chọn mã tấm PET trong kho --</option>
                  {inventory.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.pet_code} ({i.thickness_mm}mm) — {i.stock_sheets} tấm
                      {i.rack_location
                        ? ` [${i.rack_location}]`
                        : " [Chưa gắn kệ]"}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  {selectedZone.kind === "RACK_3TIER" && (
                    <select
                      value={assignTier}
                      onChange={(e) => {
                        const t = e.target.value as TierKey;
                        setAssignTier(t);
                        setSelectedTier(t);
                      }}
                      className="rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                    >
                      <option value="H1">Tầng H1 (Dưới)</option>
                      <option value="H2">Tầng H2 (Giữa)</option>
                      <option value="H3">Tầng H3 (Trên)</option>
                    </select>
                  )}
                  <input
                    type="text"
                    value={assignBatch}
                    onChange={(e) => setAssignBatch(e.target.value)}
                    placeholder="Mã lô (VD: LOT-2612)"
                    className={`rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-xs font-mono uppercase ${
                      selectedZone.kind === "RACK_3TIER" ? "" : "col-span-2"
                    }`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || !assignPetId}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {saving
                    ? "Đang lưu vị trí..."
                    : selectedZone.kind === "RACK_3TIER"
                    ? `Xếp vào ${selectedZone.label} - ${assignTier}`
                    : `Xếp vào ${selectedZone.label}`}
                </button>
              </form>
            )}
        </div>
      </div>
    </div>
  );
}
