import { calcSheetsFromArea, STANDARD_PET_SHEET_AREA_M2 } from "./calculations";
import type { QsItemCategory } from "@/lib/types";

export type PetGradeCode = "MAT-A" | "MAT-B" | "MAT-C";

export const CVN_PET_GRADES: Record<
  PetGradeCode,
  { code: PetGradeCode; label: string; costPerSheet: number; desc: string }
> = {
  "MAT-A": {
    code: "MAT-A",
    label: "Grade A — Cao cấp (650k/tấm)",
    costPerSheet: 650_000,
    desc: "Tỷ trọng cao, bề mặt mịn, phù hợp phòng họp VIP & CNC chi tiết",
  },
  "MAT-B": {
    code: "MAT-B",
    label: "Grade B — Tiêu chuẩn (500k/tấm)",
    costPerSheet: 500_000,
    desc: "Dòng phổ thông CVN Acoustics, cân bằng tiêu âm & chi phí",
  },
  "MAT-C": {
    code: "MAT-C",
    label: "Grade C — Kinh tế (400k/tấm)",
    costPerSheet: 400_000,
    desc: "Mảng vách phẳng diện tích lớn, tối ưu ngân sách",
  },
};

export interface CvnNormPreset {
  code: string;
  name: string;
  group: "Vách" | "Trần";
  kFactor: number;
  cncG: number;
  wastePct: number;
  accessoryPerM2: number;
  note: string;
}

/**
 * 8 mã định mức cốt lõi chuẩn CVN Acoustics (Bộ định mức PET v1.0)
 * - Khoán thợ gốc: 70.000 đ/m² × K
 * - CNC chuẩn gốc: 150.000 đ/tấm × G
 * - Overhead quản lý: 10% | Biên lãi: Sàn 20% / Mục tiêu 35% / Trần 45%
 */
export const CVN_CORE_NORMS: CvnNormPreset[] = [
  {
    code: "V01",
    name: "Vách phẳng tấm nguyên",
    group: "Vách",
    kFactor: 1.0,
    cncG: 0.5,
    wastePct: 15,
    accessoryPerM2: 25_000,
    note: "Dán trực tiếp; keo dán PET + vật tư phụ",
  },
  {
    code: "V02",
    name: "Vách ghép nhiều màu",
    group: "Vách",
    kFactor: 1.2,
    cncG: 1.0,
    wastePct: 18,
    accessoryPerM2: 28_000,
    note: "Ghép phối màu; keo dán + nẹp nối màu",
  },
  {
    code: "V05",
    name: "Vách CNC hình học",
    group: "Vách",
    kFactor: 1.5,
    cncG: 1.4,
    wastePct: 20,
    accessoryPerM2: 30_000,
    note: "Trang trí CNC hình học + căn laser biên dạng",
  },
  {
    code: "V07",
    name: "Vách PET nhiều lớp 3D",
    group: "Vách",
    kFactor: 2.0,
    cncG: 2.0,
    wastePct: 20,
    accessoryPerM2: 45_000,
    note: "Ghép nhiều lớp 3D + phụ kiện liên kết âm",
  },
  {
    code: "T01",
    name: "Trần PET dán phẳng",
    group: "Trần",
    kFactor: 2.0,
    cncG: 0.5,
    wastePct: 15,
    accessoryPerM2: 35_000,
    note: "Dán trần trực tiếp bằng keo chuyên dụng CVN",
  },
  {
    code: "T03",
    name: "Trần thả khung T-bar",
    group: "Trần",
    kFactor: 2.5,
    cncG: 1.0,
    wastePct: 15,
    accessoryPerM2: 65_000,
    note: "Khung xương T-bar + ty ren / tăng đơ treo trần",
  },
  {
    code: "T07",
    name: "Trần Baffle treo đứng",
    group: "Trần",
    kFactor: 4.0,
    cncG: 1.5,
    wastePct: 18,
    accessoryPerM2: 95_000,
    note: "Thanh C 41×41 bước 1,1m + bộ ty ren & đầu nối",
  },
  {
    code: "T14",
    name: "Trần nghệ thuật đặc biệt",
    group: "Trần",
    kFactor: 6.0,
    cncG: 3.0,
    wastePct: 22,
    accessoryPerM2: 130_000,
    note: "Hệ cáp treo đa điểm + khung định hình đặc biệt",
  },
];

export const CVN_PRICING_CONSTANTS = {
  baseSubcontractorRate: 70_000,
  baseCncCostPerSheet: 150_000,
  overheadRate: 0.1,
  floorMarginPct: 20,
  targetMarginPct: 35,
  ceilingMarginPct: 45,
};

export type TrafficLightStatus = "GREEN" | "YELLOW" | "RED";

export function evaluateMarginTrafficLight(marginPct: number): {
  status: TrafficLightStatus;
  label: string;
  badgeClass: string;
} {
  if (marginPct >= CVN_PRICING_CONSTANTS.targetMarginPct) {
    return {
      status: "GREEN",
      label: "🟢 Đạt mục tiêu (≥35%)",
      badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    };
  }
  if (marginPct >= CVN_PRICING_CONSTANTS.floorMarginPct) {
    return {
      status: "YELLOW",
      label: "🟡 Biên mỏng (20–35%)",
      badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    };
  }
  return {
    status: "RED",
    label: "🔴 Dưới giá sàn (<20%)",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  };
}

export function buildBoqRowsFromCvnNorm(params: {
  normCode: string;
  petCode: string;
  colorName?: string;
  thicknessMm: number;
  grade: PetGradeCode;
  areaM2: number;
  sheetAreaM2?: number;
  includeInstall: boolean;
  targetMarginPct?: number;
}): Array<{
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
}> {
  const norm =
    CVN_CORE_NORMS.find((n) => n.code === params.normCode) ?? CVN_CORE_NORMS[0];
  const gradeInfo = CVN_PET_GRADES[params.grade] ?? CVN_PET_GRADES["MAT-B"];
  const safeArea = Number.isFinite(params.areaM2)
    ? Math.max(1, params.areaM2)
    : 1;
  const safeSheetArea =
    params.sheetAreaM2 && Number.isFinite(params.sheetAreaM2) && params.sheetAreaM2 > 0
      ? params.sheetAreaM2
      : STANDARD_PET_SHEET_AREA_M2;
  const sheets = calcSheetsFromArea(safeArea, norm.wastePct, safeSheetArea);
  const rawMargin = Number(params.targetMarginPct ?? 35);
  const margin = Math.min(
    0.7,
    Math.max(0.05, (Number.isFinite(rawMargin) ? rawMargin : 35) / 100)
  );
  const ov = 1 + CVN_PRICING_CONSTANTS.overheadRate;

  const toSell = (unitCost: number) =>
    Math.round((unitCost * ov) / (1 - margin) / 5000) * 5000;

  const sheetCost = gradeInfo.costPerSheet;
  const cncUnitCost = Math.round(
    CVN_PRICING_CONSTANTS.baseCncCostPerSheet * norm.cncG
  );
  const installUnitCost = Math.round(
    CVN_PRICING_CONSTANTS.baseSubcontractorRate * norm.kFactor +
      norm.accessoryPerM2
  );
  const safePetCode = params.petCode.trim().toUpperCase() || "BS010";
  const safeThick =
    Number.isFinite(params.thicknessMm) && params.thicknessMm > 0
      ? Math.round(params.thicknessMm)
      : 9;

  const result: Array<{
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
  }> = [
    {
      item_name: `[${norm.code}] ${norm.name} — Tấm ${safePetCode}`,
      category: "PET_PANEL",
      pet_code: safePetCode,
      color_name: (params.colorName ?? "").trim(),
      thickness_mm: safeThick,
      area_m2: safeArea,
      waste_pct: norm.wastePct,
      estimated_sheets: sheets,
      unit: "tấm",
      quantity: sheets,
      unit_cost: sheetCost,
      unit_price: toSell(sheetCost),
      note: `${gradeInfo.code} • Hao hụt chuẩn ${norm.wastePct}% • Khổ ${safeSheetArea}m²/tấm`,
    },
    {
      item_name: `[${norm.code}] Gia công cắt CNC (Hệ số G=${norm.cncG})`,
      category: "CNC_SERVICE",
      pet_code: "",
      color_name: "",
      thickness_mm: safeThick,
      area_m2: safeArea,
      waste_pct: 0,
      estimated_sheets: 0,
      unit: "tấm",
      quantity: sheets,
      unit_cost: cncUnitCost,
      unit_price: toSell(cncUnitCost),
      note: `Định mức CNC CVN: 150k × G(${norm.cncG})`,
    },
  ];

  if (params.includeInstall) {
    result.push({
      item_name: `[${norm.code}] Thi công lắp đặt & Phụ kiện (K=${norm.kFactor})`,
      category: "INSTALLATION",
      pet_code: "",
      color_name: "",
      thickness_mm: safeThick,
      area_m2: safeArea,
      waste_pct: 0,
      estimated_sheets: 0,
      unit: "m²",
      quantity: safeArea,
      unit_cost: installUnitCost,
      unit_price: toSell(installUnitCost),
      note: norm.note,
    });
  }

  return result;
}
