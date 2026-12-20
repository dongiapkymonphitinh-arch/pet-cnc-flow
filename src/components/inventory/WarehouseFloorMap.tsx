"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  CVN_WAREHOUSE_ZONES,
  matchZoneIdFromLocation,
  type WarehouseMapZone,
} from "@/lib/inventory/warehouseMapData";
import type { WarehouseInventory } from "@/lib/types";

export function WarehouseFloorMap() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory, refreshAll } = useWorkspace();
  const { showToast } = useToast();

  const canAssign = ["MANAGER", "WAREHOUSE", "ACCOUNTANT"].includes(
    currentProfile.role
  );

  const [search, setSearch] = useState("");
  const [selectedZoneId, setSelectedZoneId] = useState<string>("C1");
  const [assignPetId, setAssignPetId] = useState<string>("");
  const [assignTier, setAssignTier] = useState<string>("H1");
  const [assignBatch, setAssignBatch] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // Map inventory items onto exact CVN CAD zones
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
      inventory.filter((item) => !matchZoneIdFromLocation(item.rack_location).zoneId),
    [inventory]
  );

  // Search matching zones (by PET code, color, batch, or zone name)
  const matchedZoneIds = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return new Set<string>();
    const set = new Set<string>();
    for (const z of CVN_WAREHOUSE_ZONES) {
      if (
        z.id.toLowerCase().includes(q) ||
        z.label.toLowerCase().includes(q) ||
        z.shortLabel.toLowerCase().includes(q)
      ) {
        set.add(z.id);
      }
    }
    for (const [zId, entries] of Object.entries(zoneInventoryMap)) {
      if (
        entries.some(
          (e) =>
            e.item.pet_code.toLowerCase().includes(q) ||
            e.item.color_name.toLowerCase().includes(q) ||
            (e.item.batch_lot || "").toLowerCase().includes(q)
        )
      ) {
        set.add(zId);
      }
    }
    return set;
  }, [search, zoneInventoryMap]);

  const selectedZone: WarehouseMapZone =
    CVN_WAREHOUSE_ZONES.find((z) => z.id === selectedZoneId) ??
    CVN_WAREHOUSE_ZONES[0];

  const selectedEntries = zoneInventoryMap[selectedZone.id] ?? [];

  const handleAssignToSelectedZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignPetId) {
      showToast({ type: "warning", title: "Chọn 1 mã tấm PET để gắn vào kệ này" });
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
        p_batch_lot: assignBatch.trim().toUpperCase() || targetItem?.batch_lot || "",
        p_rack_photo_url: null,
      });
      if (error) throw error;

      showToast({
        type: "success",
        title: `Đã xếp ${targetItem?.pet_code || "tấm PET"} vào ${locLabel}`,
        description: "Thủ kho & CNC giờ nhìn thấy ngay vị trí này trên điện thoại!",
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

  const getZoneColors = (z: WarehouseMapZone) => {
    const entries = zoneInventoryMap[z.id] ?? [];
    const isSelected = z.id === selectedZone.id;
    const isMatched = matchedZoneIds.has(z.id);
    const hasLow = entries.some(
      (e) => e.item.stock_sheets <= e.item.min_stock_sheets
    );

    if (isMatched) {
      return {
        fill: "#fef08a",
        stroke: "#ca8a04",
        strokeWidth: 2.8,
        text: "#713f12",
      };
    }
    if (isSelected) {
      return {
        fill: "#e0e7ff",
        stroke: "#4338ca",
        strokeWidth: 2.5,
        text: "#1e1b4b",
      };
    }
    if (z.kind === "RACK_3TIER" || z.kind === "MEZZANINE") {
      if (hasLow) {
        return { fill: "#ffe4e6", stroke: "#e11d48", strokeWidth: 1.5, text: "#881337" };
      }
      if (entries.length > 0) {
        return { fill: "#dbeafe", stroke: "#2563eb", strokeWidth: 1.5, text: "#1e3a8a" };
      }
      return { fill: "#ffffff", stroke: "#94a3b8", strokeWidth: 1.1, text: "#475569" };
    }
    if (z.kind === "OFFCUT_ZONE") {
      return { fill: "#fef3c7", stroke: "#d97706", strokeWidth: 1.2, text: "#92400e" };
    }
    if (z.kind === "TOOL_ROOM") {
      return { fill: "#ede9fe", stroke: "#7c3aed", strokeWidth: 1.3, text: "#4c1d95" };
    }
    if (z.kind === "MACHINE") {
      return { fill: "#e2e8f0", stroke: "#475569", strokeWidth: 1.2, text: "#0f172a" };
    }
    return { fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 1.1, text: "#64748b" };
  };

  const assignedCount = inventory.length - unassignedItems.length;

  return (
    <div className="space-y-4">
      {/* Top Search & Legend Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              <MapPin className="h-3.5 w-3.5" />
              Bản đồ Kho 2D Thực Tế CVN (Cập nhật từ bản vẽ 19/11/2026)
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
              Tìm mã PET là sáng đèn đúng Kệ & Tầng (H1 / H2 / H3)
            </h2>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Gõ mã PET (VD: BS010, CVBP01) hoặc Kệ C2..."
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

        {/* Legend & Stats */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-blue-100 border border-blue-600" />
              Kệ đang có PET ({assignedCount}/{inventory.length} mã đã gắn)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-rose-100 border border-rose-600" />
              Sắp hết hàng
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-amber-100 border border-amber-600" />
              Khu Hàng Lẻ / Phôi dư
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-violet-100 border border-violet-600" />
              Kho kín (Công cụ / VT phụ)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded bg-yellow-200 border-2 border-yellow-600" />
              Đang tìm thấy
            </span>
          </div>

          {unassignedItems.length > 0 && (
            <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-bold text-amber-800">
              Còn {unassignedItems.length} mã PET chưa gắn lên sơ đồ
            </span>
          )}
        </div>
      </div>

      {/* Main Split: Interactive CAD SVG Map (left) + Selected Rack Inspector (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Interactive SVG Canvas */}
        <div className="xl:col-span-8 rounded-2xl border border-slate-200/90 bg-white p-3 sm:p-4 shadow-sm overflow-x-auto">
          <div className="min-w-[760px]">
            <svg
              viewBox="0 0 1000 540"
              className="w-full h-auto select-none"
              role="img"
              aria-label="Sơ đồ kho xưởng CVN Acoustics 19/11/2026"
            >
              {/* Factory Outer Shell */}
              <rect
                x={36}
                y={36}
                width={928}
                height={484}
                rx={8}
                fill="#f8fafc"
                stroke="#334155"
                strokeWidth={2.5}
              />

              {/* Entrance Arrows (exact CAD positions) */}
              <polygon points="14,270 30,282 14,294" fill="#0f172a" />
              <text x="10" y="308" fontSize="8" fontWeight="700" fill="#475569">
                CỬA
              </text>
              <polygon points="986,342 970,354 986,366" fill="#0f172a" />

              {/* Stairs beside Mezzanine */}
              <rect
                x={348}
                y={44}
                width={24}
                height={102}
                fill="#f1f5f9"
                stroke="#94a3b8"
                strokeWidth={1}
              />
              {Array.from({ length: 10 }).map((_, i) => (
                <line
                  key={i}
                  x1={348}
                  y1={52 + i * 9}
                  x2={372}
                  y2={52 + i * 9}
                  stroke="#94a3b8"
                  strokeWidth={0.8}
                />
              ))}

              {/* WC & Water Tank landmarks */}
              <rect
                x={438}
                y={44}
                width={42}
                height={42}
                rx={3}
                fill="#f1f5f9"
                stroke="#cbd5e1"
              />
              <text
                x={459}
                y={68}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="#64748b"
              >
                WC
              </text>

              <circle
                cx={936}
                cy={62}
                r={18}
                fill="#e0f2fe"
                stroke="#0284c7"
                strokeWidth={1.2}
              />
              <text
                x={936}
                y={60}
                textAnchor="middle"
                fontSize="7"
                fontWeight="700"
                fill="#0369a1"
              >
                BỒN
              </text>
              <text
                x={936}
                y={69}
                textAnchor="middle"
                fontSize="7"
                fontWeight="700"
                fill="#0369a1"
              >
                NƯỚC
              </text>

              {/* Soft Temporary Buffer Zones (dashed, matching CAD clouds) */}
              {[
                { x: 44, y: 204, w: 60, h: 146 },
                { x: 118, y: 278, w: 30, h: 72 },
                { x: 44, y: 404, w: 94, h: 108 },
                { x: 506, y: 314, w: 110, h: 28 },
                { x: 662, y: 280, w: 78, h: 52 },
                { x: 894, y: 308, w: 34, h: 66 },
                { x: 716, y: 416, w: 72, h: 44 },
                { x: 874, y: 416, w: 82, h: 40 },
              ].map((t, i) => (
                <g key={`tmp-${i}`}>
                  <rect
                    x={t.x}
                    y={t.y}
                    width={t.w}
                    height={t.h}
                    rx={6}
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={t.x + t.w / 2}
                    y={t.y + t.h / 2 + 3}
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight="600"
                    fill="#94a3b8"
                  >
                    TẠM THỜI
                  </text>
                </g>
              ))}

              {/* Interactive Zones (Racks, Mezzanine, Offcuts, Machines, Offices) */}
              {CVN_WAREHOUSE_ZONES.map((z) => {
                const c = getZoneColors(z);
                const entries = zoneInventoryMap[z.id] ?? [];
                const totalSheetsHere = entries.reduce(
                  (sum, e) => sum + e.item.stock_sheets,
                  0
                );
                const isMatched = matchedZoneIds.has(z.id);

                return (
                  <g
                    key={z.id}
                    onClick={() => setSelectedZoneId(z.id)}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                  >
                    <rect
                      x={z.x}
                      y={z.y}
                      width={z.w}
                      height={z.h}
                      rx={4}
                      fill={c.fill}
                      stroke={c.stroke}
                      strokeWidth={c.strokeWidth}
                    />

                    {/* Subtle 3-tier divider lines (H1 / H2 / H3) */}
                    {z.kind === "RACK_3TIER" && !z.horizontalTiers && (
                      <>
                        <line
                          x1={z.x}
                          y1={z.y + z.h / 3}
                          x2={z.x + z.w}
                          y2={z.y + z.h / 3}
                          stroke={c.stroke}
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                        <line
                          x1={z.x}
                          y1={z.y + (z.h * 2) / 3}
                          x2={z.x + z.w}
                          y2={z.y + (z.h * 2) / 3}
                          stroke={c.stroke}
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                        <text
                          x={z.x + z.w / 2}
                          y={z.y + 15}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill={c.text}
                        >
                          {z.shortLabel}
                        </text>
                        <text
                          x={z.x + z.w / 2}
                          y={z.y + z.h / 2 + 3}
                          textAnchor="middle"
                          fontSize="7"
                          fontWeight="600"
                          fill={c.text}
                          opacity={0.75}
                        >
                          {entries.length > 0 ? `${entries.length} mã` : "H1–H3"}
                        </text>
                        {totalSheetsHere > 0 && (
                          <text
                            x={z.x + z.w / 2}
                            y={z.y + z.h - 7}
                            textAnchor="middle"
                            fontSize="7.5"
                            fontWeight="800"
                            fill={c.text}
                          >
                            {totalSheetsHere}t
                          </text>
                        )}
                      </>
                    )}

                    {/* Horizontal 3-tier rack (F0) */}
                    {z.kind === "RACK_3TIER" && z.horizontalTiers && (
                      <>
                        <line
                          x1={z.x + z.w / 3}
                          y1={z.y}
                          x2={z.x + z.w / 3}
                          y2={z.y + z.h}
                          stroke={c.stroke}
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                        <line
                          x1={z.x + (z.w * 2) / 3}
                          y1={z.y}
                          x2={z.x + (z.w * 2) / 3}
                          y2={z.y + z.h}
                          stroke={c.stroke}
                          strokeOpacity={0.35}
                          strokeWidth={0.8}
                        />
                        <text
                          x={z.x + z.w / 2}
                          y={z.y + z.h / 2 + 3}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill={c.text}
                        >
                          {z.shortLabel}
                        </text>
                      </>
                    )}

                    {/* Non-rack landmark labels */}
                    {z.kind !== "RACK_3TIER" && (
                      <text
                        x={z.x + z.w / 2}
                        y={z.y + z.h / 2 + 3}
                        textAnchor="middle"
                        fontSize={z.w < 45 ? "7" : "8.5"}
                        fontWeight="800"
                        fill={c.text}
                      >
                        {z.shortLabel}
                      </text>
                    )}

                    {/* Pulsing Ping Dot when matched by search */}
                    {isMatched && (
                      <circle
                        cx={z.x + z.w - 4}
                        cy={z.y + 4}
                        r={5}
                        fill="#eab308"
                        stroke="#ffffff"
                        strokeWidth={1.5}
                      />
                    )}
                  </g>
                );
              })}

              {/* Footer caption inside SVG */}
              <text
                x={42}
                y={534}
                fontSize="9"
                fontWeight="600"
                fill="#64748b"
              >
                SƠ ĐỒ KHO XƯỞNG CVN ACOUSTICS (251 HOÀNG HỮU NAM) • BẤM VÀO BẤT KỲ KỆ NÀO ĐỂ XEM & GẮN MÃ TẤM PET
              </text>
            </svg>
          </div>
        </div>

        {/* Right Side: Selected Rack Inspector & 1-Tap Assign */}
        <div className="xl:col-span-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                {selectedZone.areaGroup}
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 mt-1">
                {selectedZone.label}
              </h3>
              {selectedZone.description && (
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedZone.description}
                </p>
              )}
              {selectedZone.tiers && (
                <div className="flex items-center gap-1.5 mt-2">
                  {selectedZone.tiers.map((t) => (
                    <span
                      key={t}
                      className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800"
                    >
                      Tầng {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center shrink-0">
              {selectedZone.shortLabel.slice(0, 4)}
            </div>
          </div>

          {/* Items currently stored in this Rack */}
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase text-slate-500 flex items-center justify-between">
              <span>Hàng đang nằm tại đây ({selectedEntries.length})</span>
            </div>

            {selectedEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center space-y-1">
                <Boxes className="h-7 w-7 text-slate-300 mx-auto" />
                <div className="text-xs font-bold text-slate-600">
                  Kệ này hiện đang trống (chưa gắn mã PET)
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {selectedEntries.map(({ item, tier }) => {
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

          {/* 1-Tap Assign PET Code to this Rack */}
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
                  Gắn nhanh 1 mã PET vào {selectedZone.label}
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
                      {i.rack_location ? ` [${i.rack_location}]` : " [Chưa gắn kệ]"}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  {selectedZone.kind === "RACK_3TIER" && (
                    <select
                      value={assignTier}
                      onChange={(e) => setAssignTier(e.target.value)}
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
                  {saving ? "Đang lưu vị trí..." : `Xếp vào ${selectedZone.label}`}
                </button>
              </form>
            )}
        </div>
      </div>
    </div>
  );
}
