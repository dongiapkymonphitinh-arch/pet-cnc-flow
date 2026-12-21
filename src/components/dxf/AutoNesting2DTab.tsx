"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Grid2x2,
  Plus,
  Printer,
  Recycle,
  RotateCw,
  Trash2,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  runGuillotineNesting2D,
  type NestingPartInput,
} from "@/lib/dxf/nesting2d";

const PART_COLORS = [
  { fill: "#dbeafe", stroke: "#2563eb", text: "#1e3a8a" },
  { fill: "#fef3c7", stroke: "#d97706", text: "#78350f" },
  { fill: "#ede9fe", stroke: "#7c3aed", text: "#4c1d95" },
  { fill: "#fce7f3", stroke: "#db2777", text: "#831843" },
  { fill: "#cffafe", stroke: "#0891b2", text: "#164e63" },
  { fill: "#ffedd5", stroke: "#ea580c", text: "#7c2d12" },
];

export function AutoNesting2DTab() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory } = useWorkspace();
  const { showToast } = useToast();

  const [petCode, setPetCode] = useState(
    () => inventory[0]?.pet_code || "BS010"
  );
  const [thicknessMm, setThicknessMm] = useState<number>(9);
  const [sourceOrderCode, setSourceOrderCode] = useState("");
  const [offcutLocation, setOffcutLocation] = useState("Khu Hàng Lẻ 1");
  const [kerfMm, setKerfMm] = useState<number>(4);
  const [marginMm, setMarginMm] = useState<number>(5);
  const [allowRotation, setAllowRotation] = useState<boolean>(true);
  const [savingOffcuts, setSavingOffcuts] = useState(false);

  const [parts, setParts] = useState<NestingPartInput[]>([
    { id: "p-1", label: "Vách lớn", widthMm: 600, heightMm: 2400, qty: 5 },
    { id: "p-2", label: "Tấm lửng", widthMm: 600, heightMm: 1200, qty: 4 },
    { id: "p-3", label: "Lam Baffle", widthMm: 200, heightMm: 2400, qty: 6 },
  ]);

  const result = useMemo(
    () =>
      runGuillotineNesting2D(parts, {
        sheetWidthMm: 1220,
        sheetHeightMm: 2440,
        kerfMm,
        marginMm,
        allowRotation,
        minOffcutMm: 300,
      }),
    [parts, kerfMm, marginMm, allowRotation]
  );

  const handleAddPart = () => {
    setParts((prev) => [
      ...prev,
      {
        id: `p-${Date.now()}`,
        label: `Chi tiết ${prev.length + 1}`,
        widthMm: 600,
        heightMm: 1200,
        qty: 2,
      },
    ]);
  };

  const handleUpdatePart = (
    id: string,
    patch: Partial<NestingPartInput>
  ) => {
    setParts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
    );
  };

  const handleRemovePart = (id: string) => {
    setParts((prev) => prev.filter((p) => p.id !== id));
  };

  const handlePushOffcutsToWarehouse = async () => {
    if (result.aggregatedOffcuts.length === 0) return;
    const normPet = petCode.trim().toUpperCase();
    if (!normPet) {
      showToast({
        type: "warning",
        title: "Nhập mã PET trước khi lưu phôi dư vào kho",
      });
      return;
    }

    setSavingOffcuts(true);
    try {
      const invMatch = inventory.find(
        (i) =>
          i.pet_code.toUpperCase() === normPet &&
          i.thickness_mm === thicknessMm
      );

      const rows = result.aggregatedOffcuts.map((oc) => ({
        pet_code: normPet,
        color_name: invMatch?.color_name || "",
        thickness_mm: thicknessMm,
        width_mm: oc.widthMm,
        height_mm: oc.heightMm,
        quantity: oc.qty,
        source_order_code: sourceOrderCode.trim().toUpperCase() || null,
        location_note: offcutLocation,
        status: "AVAILABLE",
        created_by: currentProfile.id,
      }));

      const { error } = await supabase.from("warehouse_offcuts").insert(rows);
      if (error) throw error;

      showToast({
        type: "success",
        title: `Đã đẩy ${rows.length} nhóm phôi dư (${result.usableOffcutsAreaM2}m²) vào kho!`,
        description: `Vị trí: ${offcutLocation} • Mã ${normPet} (${thicknessMm}mm)`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Chưa lưu được phôi dư",
        description:
          err instanceof Error
            ? err.message
            : "Kiểm tra lại quyền bảng warehouse_offcuts trên Supabase.",
      });
    } finally {
      setSavingOffcuts(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Config & Input Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Cut List Editor */}
        <div className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Grid2x2 className="h-4 w-4 text-indigo-600" />
                Bảng kích thước cắt (Khổ tấm 1220 × 2440mm)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Nhập kích thước từng chi tiết (mm) — hệ thống tự xếp tối ưu & tính phôi dư ≥300×300mm.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddPart}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-extrabold text-white shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm dòng
            </button>
          </div>

          {/* Sheet & Material Params */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                Mã PET
              </label>
              <input
                type="text"
                list="nesting-pet-codes"
                value={petCode}
                onChange={(e) => setPetCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono uppercase font-bold"
              />
              <datalist id="nesting-pet-codes">
                {Array.from(new Set(inventory.map((i) => i.pet_code))).map(
                  (c) => (
                    <option key={c} value={c} />
                  )
                )}
              </datalist>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                Độ dày
              </label>
              <select
                value={thicknessMm}
                onChange={(e) => setThicknessMm(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
              >
                <option value={9}>9 mm</option>
                <option value={12}>12 mm</option>
                <option value={18}>18 mm</option>
                <option value={27}>27 mm</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                Mạch dao (mm)
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={kerfMm}
                onChange={(e) => setKerfMm(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                Gọt mép (mm)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={marginMm}
                onChange={(e) => setMarginMm(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowRotation}
              onChange={(e) => setAllowRotation(e.target.checked)}
              className="rounded border-slate-300"
            />
            <RotateCw className="h-3.5 w-3.5 text-indigo-600" />
            Cho phép xoay 90° để tiết kiệm tấm (tắt nếu cần giữ chiều vân)
          </label>

          {/* Parts Table */}
          <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-1">
            {parts.map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-12 gap-1.5 items-center rounded-xl border border-slate-200 bg-slate-50/70 p-2"
              >
                <input
                  type="text"
                  value={p.label}
                  onChange={(e) =>
                    handleUpdatePart(p.id, { label: e.target.value })
                  }
                  placeholder="Tên chi tiết"
                  className="col-span-4 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
                />
                <input
                  type="number"
                  min={50}
                  max={2440}
                  value={p.widthMm}
                  onChange={(e) =>
                    handleUpdatePart(p.id, { widthMm: Number(e.target.value) })
                  }
                  title="Rộng (mm)"
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold tabular-nums"
                />
                <input
                  type="number"
                  min={50}
                  max={2440}
                  value={p.heightMm}
                  onChange={(e) =>
                    handleUpdatePart(p.id, { heightMm: Number(e.target.value) })
                  }
                  title="Cao / Dài (mm)"
                  className="col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold tabular-nums"
                />
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={p.qty}
                  onChange={(e) =>
                    handleUpdatePart(p.id, { qty: Number(e.target.value) })
                  }
                  title="Số lượng"
                  className="col-span-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-xs font-black text-center tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => handleRemovePart(p.id)}
                  className="col-span-1 flex justify-center text-slate-400 hover:text-rose-600"
                  title="Xóa dòng"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {result.unplacedParts.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 space-y-1">
              <div className="font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                Có chi tiết vượt khổ tấm 1220×2440mm:
              </div>
              {result.unplacedParts.map((u, idx) => (
                <div key={idx}>
                  • {u.label} ({u.widthMm}×{u.heightMm}mm): {u.reason}
                </div>
              ))}
            </div>
          )}

          {/* 1-Click Push Offcuts to Warehouse */}
          {result.aggregatedOffcuts.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
              <div className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Recycle className="h-4 w-4 text-emerald-600" />
                Thu hồi được {result.aggregatedOffcuts.length} nhóm Phôi dư ≥300×300mm ({result.usableOffcutsAreaM2}m²):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.aggregatedOffcuts.map((oc) => (
                  <span
                    key={`${oc.widthMm}x${oc.heightMm}`}
                    className="rounded-lg bg-white border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-900 tabular-nums"
                  >
                    {oc.widthMm}×{oc.heightMm}mm × {oc.qty} mảnh
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={sourceOrderCode}
                  onChange={(e) => setSourceOrderCode(e.target.value)}
                  placeholder="Mã LSX nguồn (tùy chọn)"
                  className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-mono uppercase"
                />
                <select
                  value={offcutLocation}
                  onChange={(e) => setOffcutLocation(e.target.value)}
                  className="rounded-lg border border-emerald-200 bg-white px-2 py-1.5 text-xs font-bold"
                >
                  <option value="Khu Hàng Lẻ 1">Khu Hàng Lẻ 1</option>
                  <option value="Khu Hàng Lẻ 2">Khu Hàng Lẻ 2</option>
                  <option value="Khu Hàng Lẻ 3">Khu Hàng Lẻ 3</option>
                  <option value="Kệ Lẻ (sát tường phải)">Kệ Lẻ</option>
                </select>
              </div>
              <button
                type="button"
                disabled={savingOffcuts}
                onClick={() => void handlePushOffcutsToWarehouse()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                <Recycle className="h-3.5 w-3.5" />
                {savingOffcuts
                  ? "Đang lưu vào kho phôi dư..."
                  : "♻️ Đẩy toàn bộ Phôi dư này vào Kho Phôi Dư"}
              </button>
            </div>
          )}
        </div>

        {/* Right: KPI Summary + Visual SVG Cutting Layouts */}
        <div className="xl:col-span-7 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="text-[11px] font-bold text-slate-500">
                Số tấm nguyên cần xuất
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {result.totalSheets} tấm
              </div>
              <div className="text-[10px] text-slate-400">
                {result.totalSheetAreaM2}m² (1220×2440)
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="text-[11px] font-bold text-slate-500">
                Tổng chi tiết đã xếp
              </div>
              <div className="text-2xl font-black text-indigo-700 mt-1 tabular-nums">
                {result.totalPartsPlaced}
              </div>
              <div className="text-[10px] text-slate-400">
                DT cắt: {result.totalPartsAreaM2}m²
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-sm">
              <div className="text-[11px] font-bold text-emerald-700">
                Phôi dư thu hồi
              </div>
              <div className="text-2xl font-black text-emerald-800 mt-1 tabular-nums">
                {result.usableOffcutsAreaM2} m²
              </div>
              <div className="text-[10px] text-emerald-700">
                Mảnh ≥ 300×300mm
              </div>
            </div>
            <div
              className={`rounded-2xl border p-3.5 shadow-sm ${
                result.netWastePct <= 3
                  ? "border-emerald-300 bg-emerald-50"
                  : result.netWastePct <= 15
                  ? "border-amber-200 bg-amber-50/60"
                  : "border-rose-200 bg-rose-50/60"
              }`}
            >
              <div className="text-[11px] font-bold text-slate-600">
                Hao hụt ròng (thật)
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums flex items-center gap-1">
                {result.netWastePct}%
                {result.netWastePct <= 3 && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
              </div>
              <div className="text-[10px] text-slate-500">
                Gộp: {result.grossWastePct}% • KPI CVN &lt;3%
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900">
              Sơ đồ cắt 2D chi tiết từng tấm ({result.sheets.length} tấm)
            </h3>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              <Printer className="h-3.5 w-3.5" />
              In sơ đồ cắt cho thợ CNC
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {result.sheets.map((sheet) => (
              <div
                key={sheet.sheetIndex}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-slate-900">
                    Tấm #{sheet.sheetIndex} ({petCode.toUpperCase()} {thicknessMm}mm)
                  </span>
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 font-extrabold text-indigo-800 tabular-nums">
                    Dùng {sheet.utilizationPct}% ({sheet.parts.length} chi tiết)
                  </span>
                </div>

                <svg
                  viewBox={`0 0 ${sheet.widthMm} ${sheet.heightMm}`}
                  className="w-full max-h-[380px] h-auto rounded-xl border border-slate-300 bg-slate-100 select-none"
                >
                  {/* Full sheet */}
                  <rect
                    x={0}
                    y={0}
                    width={sheet.widthMm}
                    height={sheet.heightMm}
                    fill="#f8fafc"
                    stroke="#334155"
                    strokeWidth={8}
                  />

                  {/* Reusable offcuts (>=300x300) */}
                  {sheet.usableOffcuts.map((oc, idx) => (
                    <g key={`oc-${idx}`}>
                      <rect
                        x={oc.x}
                        y={oc.y}
                        width={oc.w}
                        height={oc.h}
                        fill="#ecfdf5"
                        stroke="#10b981"
                        strokeWidth={6}
                        strokeDasharray="24 14"
                      />
                      <text
                        x={oc.x + oc.w / 2}
                        y={oc.y + oc.h / 2 - 14}
                        textAnchor="middle"
                        fontSize={Math.min(48, Math.max(26, oc.w / 10))}
                        fontWeight="800"
                        fill="#047857"
                      >
                        PHÔI DƯ
                      </text>
                      <text
                        x={oc.x + oc.w / 2}
                        y={oc.y + oc.h / 2 + 34}
                        textAnchor="middle"
                        fontSize={Math.min(44, Math.max(24, oc.w / 11))}
                        fontWeight="700"
                        fill="#065f46"
                      >
                        {oc.w}×{oc.h}
                      </text>
                    </g>
                  ))}

                  {/* Placed cut parts */}
                  {sheet.parts.map((pt, idx) => {
                    const col = PART_COLORS[pt.colorIndex % PART_COLORS.length];
                    const fontSize = Math.min(54, Math.max(24, Math.min(pt.w, pt.h) / 6));
                    return (
                      <g key={`pt-${idx}`}>
                        <rect
                          x={pt.x}
                          y={pt.y}
                          width={pt.w}
                          height={pt.h}
                          fill={col.fill}
                          stroke={col.stroke}
                          strokeWidth={6}
                        />
                        <text
                          x={pt.x + pt.w / 2}
                          y={pt.y + pt.h / 2 - fontSize * 0.25}
                          textAnchor="middle"
                          fontSize={fontSize}
                          fontWeight="800"
                          fill={col.text}
                        >
                          {pt.label}
                          {pt.rotated ? " ↻" : ""}
                        </text>
                        <text
                          x={pt.x + pt.w / 2}
                          y={pt.y + pt.h / 2 + fontSize * 0.9}
                          textAnchor="middle"
                          fontSize={fontSize * 0.82}
                          fontWeight="700"
                          fill={col.text}
                        >
                          {pt.w}×{pt.h}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
