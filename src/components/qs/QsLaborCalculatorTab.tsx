"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpToLine,
  CheckCircle2,
  Copy,
  HardHat,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  CVN_CONDITION_OPTIONS,
  CVN_CORE_NORMS,
  CVN_HEIGHT_BANDS,
  CVN_PRICING_CONSTANTS,
  calculateLaborLine,
  evaluateSubcontractorMarginGuard,
  type LaborLineInput,
} from "@/lib/qs/cvnNorms";
import type { ProjectFinancialSummary } from "@/lib/qs/calculations";
import { useToast } from "@/components/providers/ToastProvider";
import { formatVnd, type QsItemCategory } from "@/lib/types";

export interface BoqRowForLabor {
  uid: string;
  item_name: string;
  category: QsItemCategory;
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  area_m2: number;
  waste_pct: number;
  estimated_sheets: number;
  unit: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  note: string;
}

interface QsLaborCalculatorTabProps {
  quoteCode: string;
  projectName: string;
  siteAddress: string;
  boqRows: BoqRowForLabor[];
  financials: ProjectFinancialSummary;
  canEdit: boolean;
  onSyncToBoq: (newInstallRows: Omit<BoqRowForLabor, "uid">[]) => void;
}

function inferNormCodeFromName(name: string): string {
  const match = name.match(/\[(V\d{2}|T\d{2})\]/i);
  if (match) {
    const code = match[1].toUpperCase();
    if (CVN_CORE_NORMS.some((n) => n.code === code)) return code;
  }
  const lower = name.toLowerCase();
  if (lower.includes("baffle")) return "T07";
  if (lower.includes("t-bar") || lower.includes("trần thả")) return "T03";
  if (lower.includes("trần")) return "T01";
  if (lower.includes("3d") || lower.includes("nhiều lớp")) return "V07";
  if (lower.includes("cnc")) return "V05";
  if (lower.includes("nhiều màu") || lower.includes("ghép")) return "V02";
  return "V01";
}

function buildInitialLaborLines(boqRows: BoqRowForLabor[]): LaborLineInput[] {
  // Ưu tiên lấy từ các dòng INSTALLATION có sẵn trong BOQ, nếu chưa có thì lấy từ PET_PANEL
  const installRows = boqRows.filter(
    (r) => r.category === "INSTALLATION" && (r.area_m2 > 0 || r.quantity > 0)
  );
  const sourceRows =
    installRows.length > 0
      ? installRows
      : boqRows.filter((r) => r.category === "PET_PANEL" && r.area_m2 > 0);

  if (sourceRows.length === 0) {
    return [
      {
        uid: `lab-init-1`,
        normCode: "V05",
        customName: "Vách CNC hình học",
        areaM2: 20,
        heightCode: "H01",
        conditionFactor: 1.0,
        extraAllowanceVnd: 0,
        proposedUnitRate: null,
        note: "",
      },
    ];
  }

  return sourceRows.map((r, idx) => {
    const normCode = inferNormCodeFromName(r.item_name);
    const norm =
      CVN_CORE_NORMS.find((n) => n.code === normCode) ?? CVN_CORE_NORMS[0];
    const area =
      r.area_m2 > 0
        ? r.area_m2
        : r.unit.toLowerCase().includes("m")
        ? r.quantity
        : Math.round(r.estimated_sheets * 2.5);
    return {
      uid: `lab-${idx}-${r.uid}`,
      normCode,
      customName: r.item_name || norm.name,
      areaM2: Math.max(1, Number(area || 10)),
      heightCode: "H01",
      conditionFactor: 1.0,
      extraAllowanceVnd: 0,
      proposedUnitRate:
        r.category === "INSTALLATION" && r.unit_cost > 0 ? r.unit_cost : null,
      note: r.note || "",
    };
  });
}

export function QsLaborCalculatorTab({
  quoteCode,
  projectName,
  siteAddress,
  boqRows,
  financials,
  canEdit,
  onSyncToBoq,
}: QsLaborCalculatorTabProps) {
  const { showToast } = useToast();

  const [baseRate, setBaseRate] = useState<number>(
    CVN_PRICING_CONSTANTS.baseSubcontractorRate
  );
  const [internalDayRate, setInternalDayRate] = useState<number>(
    CVN_PRICING_CONSTANTS.internalDayRate
  );
  const [teamName, setTeamName] = useState<string>("");
  const [laborLines, setLaborLines] = useState<LaborLineInput[]>(() =>
    buildInitialLaborLines(boqRows)
  );

  const calculated = useMemo(() => {
    const rows = laborLines.map((line) => ({
      line,
      calc: calculateLaborLine(line, baseRate, internalDayRate),
    }));

    const totalArea = rows.reduce(
      (s, r) => s + Math.max(0, Number(r.line.areaM2 || 0)),
      0
    );
    const totalStandard = rows.reduce((s, r) => s + r.calc.standardTotal, 0);
    const totalFloor = rows.reduce((s, r) => s + r.calc.floorTotal, 0);
    const totalCeiling = rows.reduce((s, r) => s + r.calc.ceilingTotal, 0);
    const totalProposed = rows.reduce((s, r) => s + r.calc.proposedTotal, 0);
    const totalManDays = Number(
      rows.reduce((s, r) => s + r.calc.estimatedManDays, 0).toFixed(1)
    );
    const totalInternalCost = rows.reduce(
      (s, r) => s + r.calc.internalLaborCost,
      0
    );
    const heightWarnings = rows
      .filter((r) => r.calc.heightBand.warning)
      .map(
        (r) =>
          `${r.line.customName || r.calc.norm.name} (${r.calc.heightBand.code}): ${r.calc.heightBand.warning}`
      );

    const guard = evaluateSubcontractorMarginGuard({
      revenueBeforeVat: financials.revenueBeforeVat,
      nonLaborDirectCost: financials.totalMaterialAndCncCost,
      standardTotal: totalStandard,
      floorTotal: totalFloor,
      ceilingTotal: totalCeiling,
      proposedTotal: totalProposed,
    });

    return {
      rows,
      totalArea: Number(totalArea.toFixed(1)),
      totalStandard,
      totalFloor,
      totalCeiling,
      totalProposed,
      totalManDays,
      totalInternalCost,
      heightWarnings,
      guard,
    };
  }, [
    laborLines,
    baseRate,
    internalDayRate,
    financials.revenueBeforeVat,
    financials.totalMaterialAndCncCost,
  ]);

  const updateLine = (uid: string, patch: Partial<LaborLineInput>) => {
    setLaborLines((prev) =>
      prev.map((l) => {
        if (l.uid !== uid) return l;
        const next = { ...l, ...patch };
        if ("normCode" in patch && patch.normCode) {
          const norm = CVN_CORE_NORMS.find((n) => n.code === patch.normCode);
          if (norm) next.customName = norm.name;
        }
        return next;
      })
    );
  };

  const handlePullFromBoq = () => {
    const next = buildInitialLaborLines(boqRows);
    setLaborLines(next);
    showToast({
      type: "success",
      title: `Đã lấy ${next.length} hạng mục từ bảng BOQ Tab 1`,
    });
  };

  const handleAddLine = () => {
    setLaborLines((prev) => [
      ...prev,
      {
        uid: `lab-${Date.now()}-${prev.length}`,
        normCode: "V01",
        customName: "Vách phẳng tấm nguyên",
        areaM2: 15,
        heightCode: "H01",
        conditionFactor: 1.0,
        extraAllowanceVnd: 0,
        proposedUnitRate: null,
        note: "",
      },
    ]);
  };

  const handlePushToBoq = () => {
    const ov = 1 + CVN_PRICING_CONSTANTS.overheadRate;
    const targetMargin = CVN_PRICING_CONSTANTS.targetMarginPct / 100;

    const newInstallRows: Omit<BoqRowForLabor, "uid">[] = calculated.rows
      .filter((r) => r.line.areaM2 > 0)
      .map(({ line, calc }) => {
        const unitCost =
          line.areaM2 > 0
            ? Math.round(calc.proposedTotal / line.areaM2)
            : calc.effectiveUnitRate;
        const unitPrice =
          Math.round((unitCost * ov) / (1 - targetMargin) / 5000) * 5000;
        return {
          item_name: `[${calc.norm.code}] Thi công lắp đặt — ${
            line.customName || calc.norm.name
          }`,
          category: "INSTALLATION",
          pet_code: "",
          color_name: "",
          thickness_mm: 9,
          area_m2: line.areaM2,
          waste_pct: 0,
          estimated_sheets: 0,
          unit: "m²",
          quantity: line.areaM2,
          unit_cost: unitCost,
          unit_price: unitPrice,
          note: `Khoán thợ K=${calc.norm.kFactor} × ${calc.heightBand.code}(${calc.heightBand.factor}) × ĐK(${line.conditionFactor})${
            line.extraAllowanceVnd > 0
              ? ` + Phụ cấp ${formatVnd(line.extraAllowanceVnd)}`
              : ""
          }${teamName.trim() ? ` | Đội: ${teamName.trim()}` : ""}`,
        };
      });

    if (newInstallRows.length === 0) {
      showToast({
        type: "warning",
        title: "Chưa có hạng mục khoán nào có diện tích > 0",
      });
      return;
    }

    onSyncToBoq(newInstallRows);
    showToast({
      type: "success",
      title: `Đã đẩy ${newInstallRows.length} dòng Công thợ khoán vào BOQ Tab 1`,
      description:
        "Đừng quên bấm 'Lưu Hồ sơ QS' để lưu vĩnh viễn vào dự án.",
    });
  };

  const handleCopyZaloSheet = async () => {
    const linesText = calculated.rows
      .map(
        ({ line, calc }, idx) =>
          `${idx + 1}. [${calc.norm.code}] ${line.customName || calc.norm.name}: ${
            line.areaM2
          }m² × ${formatVnd(calc.effectiveUnitRate)}/m²` +
          (line.extraAllowanceVnd > 0
            ? ` + Phụ cấp ${formatVnd(line.extraAllowanceVnd)}`
            : "") +
          ` = ${formatVnd(calc.proposedTotal)} (${calc.heightBand.label})`
      )
      .join("\n");

    const text = [
      `PHIẾU TÍNH CÔNG THỢ KHOÁN — CVN ACOUSTICS`,
      `Dự án: ${projectName || quoteCode} (${quoteCode})`,
      siteAddress ? `Địa điểm: ${siteAddress}` : "",
      teamName.trim() ? `Đội thi công / Đội trưởng: ${teamName.trim()}` : "",
      `--------------------------------`,
      linesText,
      `--------------------------------`,
      `Tổng diện tích: ${calculated.totalArea} m²`,
      `TỔNG TIỀN KHOÁN CHỐT: ${formatVnd(calculated.totalProposed)}`,
      `(Tham chiếu định mức chuẩn: ${formatVnd(calculated.totalStandard)} | Đội nội bộ ước tính: ${calculated.totalManDays} ngày công)`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard.writeText(text);
      showToast({
        type: "success",
        title: "Đã copy Phiếu Giao Khoán Zalo",
        description: "Bạn có thể dán gửi thẳng cho đội trưởng thi công.",
      });
    } catch {
      showToast({
        type: "error",
        title: "Không copy tự động được",
        description: "Trình duyệt đang chặn quyền clipboard.",
      });
    }
  };

  const guardStyle = {
    SAFE: "bg-emerald-50 border-emerald-200 text-emerald-900",
    LOW_WARNING: "bg-amber-50 border-amber-200 text-amber-900",
    OVER_CEILING: "bg-amber-50 border-amber-300 text-amber-950",
    MARGIN_EROSION: "bg-rose-50 border-rose-300 text-rose-900",
  }[calculated.guard.status];

  return (
    <div className="space-y-5">
      {/* Top Config Strip */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            <HardHat className="h-4 w-4 text-amber-600" />
            Công thức chuẩn CVN: Đơn giá khoán = Giá gốc × Hệ số K × Chiều cao H × Điều kiện
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={handlePullFromBoq}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                Lấy m² từ BOQ
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyZaloSheet()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Phiếu Khoán Zalo
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handlePushToBoq}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <ArrowUpToLine className="h-3.5 w-3.5 text-amber-400" />
                Đẩy vào BOQ Tab 1
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Đơn giá khoán gốc K=1 (VNĐ/m²)
            </label>
            <input
              type="number"
              min={10000}
              step={5000}
              disabled={!canEdit}
              value={baseRate}
              onChange={(e) =>
                setBaseRate(Math.max(10000, Number(e.target.value) || 70000))
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Công đội nội bộ (VNĐ/ngày công)
            </label>
            <input
              type="number"
              min={100000}
              step={50000}
              disabled={!canEdit}
              value={internalDayRate}
              onChange={(e) =>
                setInternalDayRate(
                  Math.max(100000, Number(e.target.value) || 700000)
                )
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-900 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              Đội thi công / Đội trưởng (tùy chọn)
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="VD: Đội anh Hùng - 09xx..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Summary Cards: Floor / Standard / Ceiling / Internal */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            Khung Sàn (90%)
          </div>
          <div className="text-base sm:text-lg font-extrabold text-slate-700 mt-1 tabular-nums">
            {formatVnd(calculated.totalFloor)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Mức tối thiểu đảm bảo chất lượng
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase text-slate-400">
            Khoán Chuẩn CVN (100%)
          </div>
          <div className="text-base sm:text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatVnd(calculated.totalStandard)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Tổng diện tích: {calculated.totalArea} m²
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5">
          <div className="text-[11px] font-bold uppercase text-amber-800">
            Tổng khoán chốt / Đề xuất
          </div>
          <div className="text-base sm:text-lg font-extrabold text-amber-700 mt-1 tabular-nums">
            {formatVnd(calculated.totalProposed)}
          </div>
          <div className="text-[11px] text-amber-800/80 mt-0.5">
            Trần cho phép: {formatVnd(calculated.guard.effectiveCeiling)}
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-indigo-700">
            <span>So sánh Đội nội bộ</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <div className="text-base sm:text-lg font-extrabold text-indigo-900 mt-1 tabular-nums">
            {formatVnd(calculated.totalInternalCost)}
          </div>
          <div className="text-[11px] text-indigo-700 mt-0.5">
            Ước tính {calculated.totalManDays} ngày công
          </div>
        </div>
      </div>

      {/* Margin Erosion Guard Banner */}
      <div className={`rounded-2xl border p-3.5 flex items-start gap-2.5 text-xs sm:text-sm ${guardStyle}`}>
        {calculated.guard.status === "SAFE" ? (
          <ShieldCheck className="h-5 w-5 shrink-0 mt-0.5 text-emerald-600" />
        ) : calculated.guard.status === "MARGIN_EROSION" ? (
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
        ) : (
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
        )}
        <div className="space-y-0.5">
          <div className="font-bold">{calculated.guard.message}</div>
          {financials.revenueBeforeVat > 0 && (
            <div className="text-xs opacity-90">
              Biên lợi nhuận dự kiến toàn dự án sau khi trừ vật tư + CNC + công thợ khoán + 10% chi phí chung:{" "}
              <strong>{calculated.guard.projectedMarginPct}%</strong> (Sàn an toàn CVN: 20%).
            </div>
          )}
        </div>
      </div>

      {calculated.heightWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
          <div className="font-bold">Lưu ý cao độ thi công:</div>
          {calculated.heightWarnings.map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      )}

      {/* Detailed Labor Breakdown Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Chi tiết hạng mục khoán thợ ({laborLines.length} dòng)
          </h3>
          {canEdit && (
            <button
              type="button"
              onClick={handleAddLine}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm hạng mục khoán
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-[920px] w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left font-bold text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2.5">Mã định mức (Hệ số K)</th>
                <th className="px-2 py-2.5">Hạng mục thi công</th>
                <th className="px-2 py-2.5 w-20 text-right">Diện tích m²</th>
                <th className="px-2 py-2.5">Cao độ (Hệ số H)</th>
                <th className="px-2 py-2.5">Điều kiện</th>
                <th className="px-2 py-2.5 w-28 text-right">Phụ cấp (đ)</th>
                <th className="px-2 py-2.5 text-right">Chuẩn CVN/m²</th>
                <th className="px-2 py-2.5 w-28 text-right">Giá chốt/m²</th>
                <th className="px-3 py-2.5 text-right">Thành tiền khoán</th>
                {canEdit && <th className="px-2 py-2.5 w-9" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {calculated.rows.map(({ line, calc }) => {
                const isOverStd =
                  line.proposedUnitRate !== null &&
                  line.proposedUnitRate > calc.ceilingUnitRate;
                return (
                  <tr key={line.uid} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2">
                      <select
                        disabled={!canEdit}
                        value={line.normCode}
                        onChange={(e) =>
                          updateLine(line.uid, { normCode: e.target.value })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-bold text-slate-900"
                      >
                        {CVN_CORE_NORMS.map((n) => (
                          <option key={n.code} value={n.code}>
                            {n.code} (K={n.kFactor}) — {n.group}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={line.customName}
                        onChange={(e) =>
                          updateLine(line.uid, { customName: e.target.value })
                        }
                        className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2 py-1.5 font-medium text-slate-900"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        disabled={!canEdit}
                        value={line.areaM2}
                        onChange={(e) =>
                          updateLine(line.uid, {
                            areaM2: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right font-bold tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        disabled={!canEdit}
                        value={line.heightCode}
                        onChange={(e) =>
                          updateLine(line.uid, { heightCode: e.target.value })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-medium text-slate-800"
                      >
                        {CVN_HEIGHT_BANDS.map((h) => (
                          <option key={h.code} value={h.code}>
                            {h.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select
                        disabled={!canEdit}
                        value={line.conditionFactor}
                        onChange={(e) =>
                          updateLine(line.uid, {
                            conditionFactor: Number(e.target.value) || 1.0,
                          })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-medium text-slate-800"
                      >
                        {CVN_CONDITION_OPTIONS.map((c) => (
                          <option key={c.code} value={c.factor}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={0}
                        step={50000}
                        disabled={!canEdit}
                        value={line.extraAllowanceVnd}
                        onChange={(e) =>
                          updateLine(line.uid, {
                            extraAllowanceVnd: Math.max(
                              0,
                              Number(e.target.value) || 0
                            ),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                      {formatVnd(calc.standardUnitRate)}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        disabled={!canEdit}
                        placeholder={String(calc.standardUnitRate)}
                        value={line.proposedUnitRate ?? ""}
                        onChange={(e) =>
                          updateLine(line.uid, {
                            proposedUnitRate:
                              e.target.value === ""
                                ? null
                                : Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className={`w-full rounded-lg border px-2 py-1.5 text-right font-bold tabular-nums ${
                          isOverStd
                            ? "border-rose-400 bg-rose-50 text-rose-700"
                            : "border-slate-200 text-slate-900"
                        }`}
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                      <div>{formatVnd(calc.proposedTotal)}</div>
                      <div className="text-[10px] font-medium text-slate-400">
                        ~{calc.estimatedManDays} công nội bộ
                      </div>
                    </td>
                    {canEdit && (
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setLaborLines((prev) =>
                              prev.filter((x) => x.uid !== line.uid)
                            )
                          }
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                          aria-label="Xóa dòng khoán thợ"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          Mẹo: Để trống ô <strong>&ldquo;Giá chốt/m²&rdquo;</strong> để tự lấy theo Đơn giá chuẩn CVN; gõ giá đội thợ báo vào để kiểm tra ngay xem có vượt trần hay ăn mòn biên lãi không.
        </div>
      </div>
    </div>
  );
}
