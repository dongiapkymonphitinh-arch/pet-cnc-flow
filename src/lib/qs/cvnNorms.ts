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
  internalDayRate: 700_000,
  internalBaseProductivityM2PerDay: 10,
  baseCncCostPerSheet: 150_000,
  overheadRate: 0.1,
  floorMarginPct: 20,
  targetMarginPct: 35,
  ceilingMarginPct: 45,
  subFloorRatio: 0.9,
  subStandardRatio: 1.0,
  subCeilingRatio: 1.15,
};

export interface HeightBandOption {
  code: string;
  label: string;
  factor: number;
  maxHeightM: number;
  warning: string | null;
}

export const CVN_HEIGHT_BANDS: HeightBandOption[] = [
  { code: "H01", label: "Cao ≤ 3m (Chuẩn H=1.0)", factor: 1.0, maxHeightM: 3, warning: null },
  { code: "H02", label: "Cao 3–4m (H=1.15)", factor: 1.15, maxHeightM: 4, warning: null },
  {
    code: "H03",
    label: "Cao 4–5m (H=1.30)",
    factor: 1.3,
    maxHeightM: 5,
    warning: "Cần dự trù thêm giàn giáo / thiết bị nâng nếu chưa gồm.",
  },
  {
    code: "H04",
    label: "Cao 5–6m (H=1.50)",
    factor: 1.5,
    maxHeightM: 6,
    warning: "Cần dự trù giàn giáo cao hoặc xe nâng cắt kéo.",
  },
  {
    code: "H05",
    label: "Cao > 6m (H=1.65)",
    factor: 1.65,
    maxHeightM: 99,
    warning: "Cao độ > 6m bắt buộc khảo sát hiện trường và duyệt phương án an toàn riêng.",
  },
];

export const CVN_CONDITION_OPTIONS = [
  { code: "NORMAL", label: "Điều kiện thường (×1.0)", factor: 1.0 },
  { code: "OBSTACLE", label: "Vướng nội thất / cắt góc nhiều (×1.15)", factor: 1.15 },
  { code: "NIGHT", label: "Thi công ban đêm / ngoài giờ (×1.20)", factor: 1.2 },
  { code: "PROVINCE", label: "Thi công đi tỉnh (×1.25)", factor: 1.25 },
  { code: "NIGHT_PROVINCE", label: "Đêm + Đi tỉnh / Gấp tiến độ (×1.35)", factor: 1.35 },
] as const;

export interface LaborLineInput {
  uid: string;
  normCode: string;
  customName: string;
  areaM2: number;
  heightCode: string;
  conditionFactor: number;
  extraAllowanceVnd: number; // Phụ cấp đi lại / giàn giáo / tăng ca trọn gói
  proposedUnitRate: number | null; // Nếu đội thợ chào giá riêng (VNĐ/m²)
  note: string;
}

export interface LaborLineCalc {
  norm: CvnNormPreset;
  heightBand: HeightBandOption;
  standardUnitRate: number;
  floorUnitRate: number;
  ceilingUnitRate: number;
  effectiveUnitRate: number;
  standardTotal: number;
  floorTotal: number;
  ceilingTotal: number;
  proposedTotal: number;
  estimatedManDays: number;
  internalLaborCost: number;
}

export function calculateLaborLine(
  line: LaborLineInput,
  baseRate = CVN_PRICING_CONSTANTS.baseSubcontractorRate,
  internalDayRate = CVN_PRICING_CONSTANTS.internalDayRate,
  baseProductivity = CVN_PRICING_CONSTANTS.internalBaseProductivityM2PerDay
): LaborLineCalc {
  const norm =
    CVN_CORE_NORMS.find((n) => n.code === line.normCode) ?? CVN_CORE_NORMS[0];
  const heightBand =
    CVN_HEIGHT_BANDS.find((h) => h.code === line.heightCode) ??
    CVN_HEIGHT_BANDS[0];
  const safeBase = Number.isFinite(baseRate) && baseRate > 0 ? baseRate : 70_000;
  const safeArea = Number.isFinite(line.areaM2) ? Math.max(0, line.areaM2) : 0;
  const safeCond =
    Number.isFinite(line.conditionFactor) && line.conditionFactor >= 0.5
      ? line.conditionFactor
      : 1.0;
  const safeExtra = Number.isFinite(line.extraAllowanceVnd)
    ? Math.max(0, Math.round(line.extraAllowanceVnd))
    : 0;

  const standardUnitRate = Math.round(
    safeBase * norm.kFactor * heightBand.factor * safeCond
  );
  const floorUnitRate = Math.round(
    standardUnitRate * CVN_PRICING_CONSTANTS.subFloorRatio
  );
  const ceilingUnitRate = Math.round(
    standardUnitRate * CVN_PRICING_CONSTANTS.subCeilingRatio
  );

  const effectiveUnitRate =
    line.proposedUnitRate !== null &&
    Number.isFinite(line.proposedUnitRate) &&
    line.proposedUnitRate > 0
      ? Math.round(line.proposedUnitRate)
      : standardUnitRate;

  const standardTotal = Math.round(standardUnitRate * safeArea) + safeExtra;
  const floorTotal = Math.round(floorUnitRate * safeArea) + safeExtra;
  const ceilingTotal = Math.round(ceilingUnitRate * safeArea) + safeExtra;
  const proposedTotal = Math.round(effectiveUnitRate * safeArea) + safeExtra;

  const safeProd = Math.max(1, baseProductivity || 10);
  const estimatedManDays =
    safeArea > 0
      ? Number(
          ((safeArea * norm.kFactor * heightBand.factor * safeCond) / safeProd).toFixed(1)
        )
      : 0;
  const internalLaborCost =
    Math.round(estimatedManDays * Math.max(0, internalDayRate)) + safeExtra;

  return {
    norm,
    heightBand,
    standardUnitRate,
    floorUnitRate,
    ceilingUnitRate,
    effectiveUnitRate,
    standardTotal,
    floorTotal,
    ceilingTotal,
    proposedTotal,
    estimatedManDays,
    internalLaborCost,
  };
}

export interface SubcontractorMarginGuard {
  subFloor: number;
  subStandard: number;
  subCeilingByRatio: number;
  maxSubByFloorMargin: number;
  effectiveCeiling: number;
  proposedTotal: number;
  status: "SAFE" | "LOW_WARNING" | "OVER_CEILING" | "MARGIN_EROSION";
  projectedMarginPct: number;
  overAmountVnd: number;
  message: string;
}

export function evaluateSubcontractorMarginGuard(params: {
  revenueBeforeVat: number;
  nonLaborDirectCost: number;
  standardTotal: number;
  floorTotal: number;
  ceilingTotal: number;
  proposedTotal: number;
}): SubcontractorMarginGuard {
  const rev = Math.max(0, params.revenueBeforeVat);
  const nonLabor = Math.max(0, params.nonLaborDirectCost);
  const proposed = Math.max(0, Math.round(params.proposedTotal));
  const floorMargin = CVN_PRICING_CONSTANTS.floorMarginPct / 100;
  const ov = 1 + CVN_PRICING_CONSTANTS.overheadRate;

  // Tổng giá vốn tối đa để vẫn giữ được biên sàn 20%
  const maxCogsAllowed = rev * (1 - floorMargin);
  const maxDirectAllowed = maxCogsAllowed / ov;
  const maxSubByFloorMargin =
    rev > 0 ? Math.max(0, Math.round(maxDirectAllowed - nonLabor)) : params.ceilingTotal;

  const effectiveCeiling =
    rev > 0
      ? Math.min(params.ceilingTotal, maxSubByFloorMargin)
      : params.ceilingTotal;

  const directWithProposed = nonLabor + proposed;
  const cogsWithProposed = Math.round(directWithProposed * ov);
  const projectedMarginPct =
    rev > 0 ? Number((((rev - cogsWithProposed) / rev) * 100).toFixed(1)) : 0;

  if (rev > 0 && proposed > maxSubByFloorMargin) {
    return {
      subFloor: params.floorTotal,
      subStandard: params.standardTotal,
      subCeilingByRatio: params.ceilingTotal,
      maxSubByFloorMargin,
      effectiveCeiling,
      proposedTotal: proposed,
      status: "MARGIN_EROSION",
      projectedMarginPct,
      overAmountVnd: proposed - maxSubByFloorMargin,
      message: `Cảnh báo ăn mòn biên lãi sàn (<20%): Giá khoán vượt ngưỡng bảo vệ biên lãi ${Math.round(
        proposed - maxSubByFloorMargin
      ).toLocaleString("vi-VN")} đ. Cần đàm phán lại đội thợ hoặc điều chỉnh giá báo khách.`,
    };
  }

  if (proposed > params.ceilingTotal && params.ceilingTotal > 0) {
    return {
      subFloor: params.floorTotal,
      subStandard: params.standardTotal,
      subCeilingByRatio: params.ceilingTotal,
      maxSubByFloorMargin,
      effectiveCeiling,
      proposedTotal: proposed,
      status: "OVER_CEILING",
      projectedMarginPct,
      overAmountVnd: proposed - params.ceilingTotal,
      message: `Giá khoán vượt trần định mức +15% (${Math.round(
        proposed - params.ceilingTotal
      ).toLocaleString("vi-VN")} đ). Cần kiểm tra lại độ khó công trình.`,
    };
  }

  if (proposed > 0 && proposed < params.floorTotal && params.floorTotal > 0) {
    return {
      subFloor: params.floorTotal,
      subStandard: params.standardTotal,
      subCeilingByRatio: params.ceilingTotal,
      maxSubByFloorMargin,
      effectiveCeiling,
      proposedTotal: proposed,
      status: "LOW_WARNING",
      projectedMarginPct,
      overAmountVnd: 0,
      message:
        "Giá khoán thấp hơn sàn 90%: Lưu ý thợ có thể từ chối nhận hoặc giảm chất lượng hoàn thiện.",
    };
  }

  return {
    subFloor: params.floorTotal,
    subStandard: params.standardTotal,
    subCeilingByRatio: params.ceilingTotal,
    maxSubByFloorMargin,
    effectiveCeiling,
    proposedTotal: proposed,
    status: "SAFE",
    projectedMarginPct,
    overAmountVnd: 0,
    message:
      "An toàn — Giá khoán nằm trong khung định mức CVN và không ăn mòn biên lãi sàn.",
  };
}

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
