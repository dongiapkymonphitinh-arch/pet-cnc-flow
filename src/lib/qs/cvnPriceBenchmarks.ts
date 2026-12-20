import { CVN_COMMERCIAL_TERMS } from "@/lib/ai/cvnKnowledgeBase";
import { calcBoqLineTotals, type ProjectFinancialSummary } from "./calculations";
import type { FactoryCostSettings, QsBoqItem, QsProject } from "@/lib/types";

export interface CvnPriceTierBenchmark {
  id: string;
  label: string;
  minPerM2: number;
  maxPerM2: number;
  typicalPerM2: number;
  referenceProjects: string;
  note: string;
}

/**
 * 5 Bậc giá thị trường CVN Acoustics trích xuất từ 141 dòng lịch sử (ML_Du-lieu-bao-gia_2026-11-13.csv)
 * Đơn vị: VNĐ / m² (CHƯA VAT 8%)
 */
export const CVN_HISTORICAL_PRICE_TIERS: CvnPriceTierBenchmark[] = [
  {
    id: "WALL_FLAT",
    label: "Vách phẳng / xẻ rãnh V (PET 9–12mm)",
    minPerM2: 550_000,
    maxPerM2: 950_000,
    typicalPerM2: 780_000,
    referenceProjects: "Economy CVLK 550k • Signature S9/S12 700k–750k • Hà Nội A Mẫn 746k–839k • FedEx TLS 950k/m²",
    note: "Giá trọn gói gồm vật tư + CNC + lắp đặt nội thành TP.HCM",
  },
  {
    id: "CEILING_FRAME",
    label: "Trần treo khung xương / T-bar / hệ khung",
    minPerM2: 1_200_000,
    maxPerM2: 1_400_000,
    typicalPerM2: 1_300_000,
    referenceProjects: "Hà Nội A Mẫn hệ khung 64,47m²: 1.209k–1.383k/m²",
    note: "Đã bao gồm hệ khung xương, ty treo & nhân công lắp đặt",
  },
  {
    id: "BAFFLE_STRAIGHT",
    label: "Trần lam Baffle thẳng (Thanh C 41×41)",
    minPerM2: 1_600_000,
    maxPerM2: 1_800_000,
    typicalPerM2: 1_700_000,
    referenceProjects: "Phòng họp C-02 rev4: 9mm = 1.636k/m² • 12mm = 1.756k/m²",
    note: "Bước lam @200, cao h200, ngàm CNC gài trực tiếp thanh C",
  },
  {
    id: "BAFFLE_CURVED",
    label: "Trần lam cong / tròn / đèn 3D",
    minPerM2: 2_500_000,
    maxPerM2: 3_000_000,
    typicalPerM2: 2_700_000,
    referenceProjects: "Trần lam tròn D4500 (15,9m²): 2.694k/m² • Trần tròn D1200: 1.576k/cái",
    note: "Hao hụt cong cao hơn (≥20%), yêu cầu uốn thử trước khi cắt loạt",
  },
  {
    id: "CNC_2LAYER_MAP",
    label: "Vách CNC hoa văn 2 lớp / bản đồ chi tiết",
    minPerM2: 3_200_000,
    maxPerM2: 3_900_000,
    typicalPerM2: 3_650_000,
    referenceProjects: "Dự án vách CNC 2 lớp bản đồ & phát sinh chi tiết cao: ~3.362k–3.650k/m²",
    note: "Năng suất thi công ~1,5–3 m²/ngày công (kiểu HALEON)",
  },
];

export interface CvnSheetCatalogRow {
  line: string;
  spec: string;
  thicknessMm: number;
  internalCostSheet: number;
  retailPriceSheet: number;
  wallPriceM2: number;
  source: string;
}

/**
 * Bảng tra cứu dòng tấm PET CVN (đối chiếu giá sếp chốt 12/11 & bảng phân dòng 19/08)
 */
export const CVN_PET_LINE_CATALOG: CvnSheetCatalogRow[] = [
  {
    line: "PET 9mm Tiêu chuẩn (Sếp chốt mới ✅)",
    spec: "1220×2440mm",
    thicknessMm: 9,
    internalCostSheet: 500_000,
    retailPriceSheet: 835_000,
    wallPriceM2: 700_000,
    source: "Sếp chốt 12/11 (÷ 0,6)",
  },
  {
    line: "PET 12mm Tiêu chuẩn (Sếp chốt mới ✅)",
    spec: "1220×2440mm",
    thicknessMm: 12,
    internalCostSheet: 650_000,
    retailPriceSheet: 1_085_000,
    wallPriceM2: 850_000,
    source: "Sếp chốt 12/11 (÷ 0,6)",
  },
  {
    line: "Economy CVLK 9mm",
    spec: "1220×2420mm • 5 kg/tấm",
    thicknessMm: 9,
    internalCostSheet: 540_000,
    retailPriceSheet: 630_000,
    wallPriceM2: 550_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Signature S9 (BS/BP/CVFG/CVDK)",
    spec: "1220×2420mm • 5,2 kg/tấm",
    thicknessMm: 9,
    internalCostSheet: 690_000,
    retailPriceSheet: 800_000,
    wallPriceM2: 700_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Signature S12 (CVFG/CVDK/BP)",
    spec: "1220×2420mm • 6 kg/tấm",
    thicknessMm: 12,
    internalCostSheet: 860_000,
    retailPriceSheet: 990_000,
    wallPriceM2: 750_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Leed 9 (CVFI)",
    spec: "1220×2440mm",
    thicknessMm: 9,
    internalCostSheet: 860_000,
    retailPriceSheet: 990_000,
    wallPriceM2: 780_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Leed 12 (CVFI)",
    spec: "1220×2440mm • Hạng B LEED",
    thicknessMm: 12,
    internalCostSheet: 1_060_000,
    retailPriceSheet: 1_220_000,
    wallPriceM2: 850_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Luxury Veneer PET vân gỗ",
    spec: "1200×2400mm • 5,2 kg/tấm",
    thicknessMm: 9,
    internalCostSheet: 1_170_000,
    retailPriceSheet: 1_350_000,
    wallPriceM2: 900_000,
    source: "Bảng giá 19/08",
  },
  {
    line: "Chống cháy Hạng A (ASTM E84) 2,8m",
    spec: "1225×2800mm • 1900 g/m²",
    thicknessMm: 12,
    internalCostSheet: 2_260_000,
    retailPriceSheet: 2_600_000,
    wallPriceM2: 1_400_000,
    source: "Bảng giá 19/08",
  },
];

export interface CvnAccessoryCatalogRow {
  code: string;
  name: string;
  unit: string;
  unitCostVnd: number;
  note: string;
}

/**
 * Bảng giá vật tư phụ trích xuất từ ML_Du-lieu-bao-gia (10/09/2026)
 */
export const CVN_ACCESSORY_CATALOG: CvnAccessoryCatalogRow[] = [
  { code: "KB", name: "Keo BOND dán PET", unit: "chai", unitCostVnd: 35_000, note: "Vật tư phụ chuẩn" },
  { code: "UNK9", name: "U nhôm kẹp 9mm", unit: "m", unitCostVnd: 24_000, note: "65k / cây 2m7" },
  { code: "UNK12", name: "U nhôm kẹp 12mm", unit: "m", unitCostVnd: 27_000, note: "72k / cây 2m7" },
  { code: "UL4121", name: "Thanh Unistrut 41×21×1.5×3m đột lỗ", unit: "thanh", unitCostVnd: 95_000, note: "Tole kẽm, dài 3m" },
  { code: "TR6", name: "Ty ren 6", unit: "cây", unitCostVnd: 10_000, note: "" },
  { code: "TR8", name: "Ty ren 8", unit: "cây", unitCostVnd: 12_000, note: "" },
  { code: "BU", name: "Bass U gắn ty", unit: "cái", unitCostVnd: 14_000, note: "" },
  { code: "CTT", name: "Cáp treo trần / lam", unit: "bộ", unitCostVnd: 24_000, note: "Bảng giá 25k / dự toán 24k" },
  { code: "XTC", name: "Xương U thạch cao", unit: "m", unitCostVnd: 10_000, note: "" },
  { code: "UN20", name: "U nhôm 20", unit: "thanh", unitCostVnd: 75_000, note: "Dài 2m7" },
  { code: "UB", name: "U Basi", unit: "thanh", unitCostVnd: 84_000, note: "Dài 4m" },
  { code: "BKVNB", name: "Bass kẹp VNB", unit: "cái", unitCostVnd: 25_000, note: "" },
  { code: "BOM", name: "Bass OMEGA", unit: "cái", unitCostVnd: 15_000, note: "" },
  { code: "SV2020", name: "Sắt vuông 20×20", unit: "thanh", unitCostVnd: 70_000, note: "17,5k/m (4m) hoặc 6m" },
  { code: "SV3030", name: "Sắt vuông 30×30", unit: "thanh", unitCostVnd: 95_000, note: "23,75k/m" },
  { code: "SH3060", name: "Sắt hộp 30×60", unit: "thanh", unitCostVnd: 155_000, note: "Dài 6m" },
  { code: "LEDD", name: "LED dây (cuộn 10m)", unit: "cuộn", unitCostVnd: 180_000, note: "" },
  { code: "NLED", name: "Nguồn LED", unit: "bộ", unitCostVnd: 280_000, note: "" },
  { code: "SD", name: "Sơn dầu", unit: "lít", unitCostVnd: 175_000, note: "" },
  { code: "VG", name: "Vít gỗ", unit: "bịch", unitCostVnd: 60_000, note: "" },
  { code: "VD", name: "Vít dù", unit: "bịch", unitCostVnd: 100_000, note: "" },
];

export interface PriceBenchmarkVerdict {
  tier: CvnPriceTierBenchmark;
  currentPerM2: number;
  status: "TOO_LOW" | "IN_RANGE" | "ABOVE_MARKET";
  message: string;
}

/**
 * Tự động đối chiếu đơn giá bán /m² của dự án hiện tại với 141 dữ liệu giá lịch sử CVN
 */
export function evaluateProjectPriceBenchmark(
  totalAreaM2: number,
  revenueBeforeVat: number,
  projectTextHint = ""
): PriceBenchmarkVerdict | null {
  if (totalAreaM2 <= 0 || revenueBeforeVat <= 0) return null;

  const perM2 = Math.round(revenueBeforeVat / totalAreaM2);
  const lower = projectTextHint.toLowerCase();

  let tier = CVN_HISTORICAL_PRICE_TIERS[0]; // Default: Vách phẳng
  if (/bản đồ|2 lớp|haleon|hoa văn phức tạp/i.test(lower)) {
    tier = CVN_HISTORICAL_PRICE_TIERS[4];
  } else if (/lam cong|lam tròn|d4500|trần tròn|hạt đậu|đèn 3d/i.test(lower)) {
    tier = CVN_HISTORICAL_PRICE_TIERS[3];
  } else if (/baffle|trần lam|lam sóng/i.test(lower)) {
    tier = CVN_HISTORICAL_PRICE_TIERS[2];
  } else if (/trần|t-bar|khung xương|trần thả/i.test(lower)) {
    tier = CVN_HISTORICAL_PRICE_TIERS[1];
  }

  if (perM2 < tier.minPerM2) {
    return {
      tier,
      currentPerM2: perM2,
      status: "TOO_LOW",
      message: `Cảnh báo giá thấp hơn bậc lịch sử CVN (${(tier.minPerM2 / 1000).toFixed(0)}k–${(tier.maxPerM2 / 1000).toFixed(0)}k/m²). Kiểm tra xem đã đủ CNC, công lắp & biên ÷ 0,6 chưa.`,
    };
  }
  if (perM2 > tier.maxPerM2) {
    return {
      tier,
      currentPerM2: perM2,
      status: "ABOVE_MARKET",
      message: `Đơn giá cao hơn bậc phổ biến (${(tier.minPerM2 / 1000).toFixed(0)}k–${(tier.maxPerM2 / 1000).toFixed(0)}k/m²). Đảm bảo khách hiểu rõ hạng mục phức tạp / phụ phí đi tỉnh.`,
    };
  }
  return {
    tier,
    currentPerM2: perM2,
    status: "IN_RANGE",
    message: `Khớp chuẩn bậc giá lịch sử CVN (${(tier.minPerM2 / 1000).toFixed(0)}k–${(tier.maxPerM2 / 1000).toFixed(0)}k/m²).`,
  };
}

/**
 * Quy tắc làm tròn tổng báo giá khách (Sếp chốt 02/12/2026):
 * Làm tròn xuống bội số sạch (50.000đ hoặc 100.000đ) và đẩy phần lẻ vào Chiết khấu trước VAT.
 */
export function computeCleanRoundDiscount(params: {
  subtotalBeforeDiscount: number;
  vatPct: number;
  roundStepVnd?: number;
}): {
  targetTotalAfterVat: number;
  suggestedDiscountBeforeVat: number;
  remainderSavedVnd: number;
} {
  const step = params.roundStepVnd ?? 100_000;
  const vatFactor = 1 + Math.max(0, params.vatPct) / 100;
  const rawAfterVat = Math.round(params.subtotalBeforeDiscount * vatFactor);
  const targetAfterVat = Math.floor(rawAfterVat / step) * step;
  const targetBeforeVat = Math.round(targetAfterVat / vatFactor);
  const suggestedDiscount = Math.max(
    0,
    Math.round(params.subtotalBeforeDiscount - targetBeforeVat)
  );
  return {
    targetTotalAfterVat: targetAfterVat,
    suggestedDiscountBeforeVat: suggestedDiscount,
    remainderSavedVnd: Math.max(0, rawAfterVat - targetAfterVat),
  };
}

export interface RealCncCostBreakdown {
  elecPerHourVnd: number;
  depreciationPerHourVnd: number;
  rentPerHourVnd: number;
  laborPerHourVnd: number;
  feltPerHourVnd: number;
  totalPerHourVnd: number;
  bladePerSheetVnd: number;
  costPerSheetSimpleVnd: number; // ~6 phút/tấm
  costPerSheetPatternVnd: number; // ~15 phút/tấm
  sellPerSheetPatternVnd: number; // ÷ 0,6
  otHourTotalCostVnd: number; // 1 giờ tăng ca đầy đủ (điện cao điểm + máy + kho + 2 thợ OT)
}

export const DEFAULT_FACTORY_COST_SETTINGS: FactoryCostSettings = {
  id: "CVN_DEFAULT",
  electricity_normal_vnd: 1966,
  electricity_peak_vnd: 3586,
  machine_power_kw: 11,
  machine_load_factor: 0.6,
  machine_purchase_vnd: 400_000_000,
  depreciation_years: 5,
  operating_hours_per_year: 2200,
  factory_rent_monthly_vnd: 30_000_000,
  cnc_area_share_pct: 30,
  cnc_operator_monthly_vnd: 12_000_000,
  cnc_crew_count: 2,
  cnc_ot_hourly_vnd: 70_000,
  blade_price_vnd: 155_000,
  sheets_per_blade: 5,
  felt_price_vnd: 12_000_000,
  felt_months_cycle: 18,
  pet_9mm_cost_vnd: 500_000,
  pet_12mm_cost_vnd: 650_000,
  sell_price_divisor: 0.6,
  vat_pct: 8,
  overhead_pct: 5,
  notes: "Số liệu giá thành xưởng 251 Hoàng Hữu Nam (Cập nhật từ CNC_SoLieuGiaThanh)",
};

export function computeRealFactoryCncCost(
  s: FactoryCostSettings
): RealCncCostBreakdown {
  const elecPerHour = Math.round(
    s.machine_power_kw * s.machine_load_factor * s.electricity_normal_vnd
  );
  const elecPeakPerHour = Math.round(
    s.machine_power_kw * s.machine_load_factor * s.electricity_peak_vnd
  );
  const depPerHour = Math.round(
    s.machine_purchase_vnd /
      Math.max(1, s.depreciation_years * Math.max(100, s.operating_hours_per_year))
  );
  const rentPerHour = Math.round(
    (s.factory_rent_monthly_vnd * (s.cnc_area_share_pct / 100)) / 208
  );
  const laborPerHour = Math.round(
    (s.cnc_operator_monthly_vnd * Math.max(1, s.cnc_crew_count)) / 208
  );
  const feltPerHour = Math.round(
    s.felt_price_vnd / Math.max(1, s.felt_months_cycle * 208)
  );
  const baseTotalHour =
    elecPerHour + depPerHour + rentPerHour + laborPerHour + feltPerHour;
  const totalPerHour = Math.round(baseTotalHour * (1 + s.overhead_pct / 100));

  const bladePerSheet = Math.round(
    s.blade_price_vnd / Math.max(1, s.sheets_per_blade)
  );

  // Simple cut ~ 6 phút/tấm (0.1h), Pattern V-groove ~ 15 phút/tấm (0.25h)
  const costPerSheetSimple = Math.round(totalPerHour * 0.1 + bladePerSheet);
  const costPerSheetPattern = Math.round(totalPerHour * 0.25 + bladePerSheet);
  const divisor = Math.max(0.3, Math.min(0.95, s.sell_price_divisor || 0.6));
  const sellPerSheetPattern =
    Math.round(costPerSheetPattern / divisor / 5000) * 5000;

  // 1 giờ tăng ca đầy đủ theo quy tắc 25/11: điện cao điểm + khấu hao + kho bãi + lương OT
  const otHourTotalCost = Math.round(
    elecPeakPerHour +
      depPerHour +
      rentPerHour +
      feltPerHour +
      s.cnc_ot_hourly_vnd * Math.max(1, s.cnc_crew_count)
  );

  return {
    elecPerHourVnd: elecPerHour,
    depreciationPerHourVnd: depPerHour,
    rentPerHourVnd: rentPerHour,
    laborPerHourVnd: laborPerHour,
    feltPerHourVnd: feltPerHour,
    totalPerHourVnd: totalPerHour,
    bladePerSheetVnd: bladePerSheet,
    costPerSheetSimpleVnd: costPerSheetSimple,
    costPerSheetPatternVnd: costPerSheetPattern,
    sellPerSheetPatternVnd: sellPerSheetPattern,
    otHourTotalCostVnd: otHourTotalCost,
  };
}

function escapeXml(val: string | number | null | undefined): string {
  const s = String(val ?? "");
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cellXml(
  val: string | number,
  styleId?: string,
  forceString = false
): string {
  const styleAttr = styleId ? ` ss:StyleID="${styleId}"` : "";
  if (!forceString && typeof val === "number" && Number.isFinite(val)) {
    return `<Cell${styleAttr}><Data ss:Type="Number">${val}</Data></Cell>`;
  }
  let text = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `<Cell${styleAttr}><Data ss:Type="String">${escapeXml(text)}</Data></Cell>`;
}

/**
 * Xuất File Excel 2 Sheet chuẩn CVN Acoustics (SpreadsheetML .xls — mở trực tiếp bằng Excel & Google Sheets):
 * - Sheet 1 (Tom_Tat_Noi_Bo_Sep): Giá vốn, Biên lãi, Công thức ÷ 0,6, so sánh 9mm vs 12mm /m² (NỘI BỘ)
 * - Sheet 2 (Bao_Gia_Gui_Khach): Báo giá sạch 100% giá vốn, VAT 8%, TK MB Bank 5531686868 & Điều khoản CVN
 */
export function buildTwoSheetExcelXml(
  project: QsProject,
  items: QsBoqItem[],
  financials: ProjectFinancialSummary
): string {
  const totalArea = items
    .filter((i) => i.category === "PET_PANEL")
    .reduce((sum, i) => sum + Number(i.area_m2 || 0), 0);
  const totalSheets = items
    .filter((i) => i.category === "PET_PANEL")
    .reduce((sum, i) => sum + Number(i.estimated_sheets || 0), 0);

  const vatRate = (project.vat_pct || 8) / 100;
  const targetSellDiv06 = Math.round(financials.totalCostEstimate / 0.6);
  const perM2BeforeVat = totalArea > 0 ? Math.ceil(financials.revenueBeforeVat / totalArea / 1000) * 1000 : 0;
  const perM2AfterVat = totalArea > 0 ? Math.ceil(financials.revenueAfterVat / totalArea / 1000) * 1000 : 0;

  // Quick 9mm vs 12mm comparison delta (+150k/sheet cost -> +250k/sheet sell ÷ 0.6)
  const delta12mmSellBeforeVat = Math.round((totalSheets * 150_000) / 0.6);
  const alt12mmBeforeVat = financials.revenueBeforeVat + delta12mmSellBeforeVat;
  const alt12mmAfterVat = Math.round(alt12mmBeforeVat * (1 + vatRate));
  const alt12mmPerM2BeforeVat =
    totalArea > 0 ? Math.ceil(alt12mmBeforeVat / totalArea / 1000) * 1000 : 0;
  const alt12mmPerM2AfterVat =
    totalArea > 0 ? Math.ceil(alt12mmAfterVat / totalArea / 1000) * 1000 : 0;

  // Sheet 1 Rows (Internal Boss Summary)
  const s1Rows: string[] = [];
  s1Rows.push(
    `<Row>${cellXml("TÓM TẮT DỰ TOÁN NỘI BỘ TRÌNH BAN GIÁM ĐỐC — CVN ACOUSTICS (KHÔNG GỬI KHÁCH)", "Title")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml(`Mã BG: ${project.quote_code} | Công trình: ${project.project_name} | Khách hàng: ${project.customer_name}`, "SubTitle")}</Row>`
  );
  s1Rows.push(`<Row></Row>`);
  s1Rows.push(
    `<Row>${cellXml("CHỈ TIÊU TỔNG HỢP", "Header")}${cellXml("GIÁ TRỊ", "Header")}${cellXml("GHI CHÚ CHUẨN CVN", "Header")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Tổng diện tích PET (m²)")}${cellXml(Number(totalArea.toFixed(2)), "Num")}${cellXml("Hao hụt chuẩn 15% phẳng / 20% cong")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Tổng số tấm quy đổi (2400×1200)")}${cellXml(totalSheets, "Num")}${cellXml("Vùng xếp hữu dụng 2,88 m²/tấm")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Tổng chi phí giá vốn dự toán (VNĐ)")}${cellXml(financials.totalCostEstimate, "Money")}${cellXml("Vật tư + CNC + Công lắp + Phụ kiện")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Giá bán mục tiêu theo công thức ÷ 0,6 (Chưa VAT)")}${cellXml(targetSellDiv06, "Money")}${cellXml("Biên lãi gộp mục tiêu 40% (Sếp chốt 21/11)")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Doanh thu báo khách hiện tại (Chưa VAT)")}${cellXml(financials.revenueBeforeVat, "Money")}${cellXml(`Lãi gộp dự kiến: ${financials.expectedMarginPct}%`)}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml(`Tổng thanh toán gồm VAT ${project.vat_pct}%`)}${cellXml(financials.revenueAfterVat, "MoneyBold")}${cellXml(`Lãi gộp ước tính: ${financials.expectedProfit.toLocaleString("vi-VN")} đ`)}</Row>`
  );
  s1Rows.push(`<Row></Row>`);
  s1Rows.push(
    `<Row>${cellXml("SO SÁNH PHƯƠNG ÁN 9mm VS 12mm (LÀM TRÒN LÊN /m²)", "Header")}${cellXml("CHƯA VAT /m²", "Header")}${cellXml(`CÓ VAT ${project.vat_pct}% /m²`, "Header")}${cellXml("TỔNG CÓ VAT", "Header")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Phương án đang lập")}${cellXml(perM2BeforeVat, "Money")}${cellXml(perM2AfterVat, "Money")}${cellXml(financials.revenueAfterVat, "MoneyBold")}</Row>`
  );
  s1Rows.push(
    `<Row>${cellXml("Phương án nâng cấp 12mm (+150k vốn/tấm ÷ 0,6)")}${cellXml(alt12mmPerM2BeforeVat, "Money")}${cellXml(alt12mmPerM2AfterVat, "Money")}${cellXml(alt12mmAfterVat, "MoneyBold")}</Row>`
  );
  s1Rows.push(`<Row></Row>`);
  s1Rows.push(
    `<Row>${cellXml("STT", "Header")}${cellXml("Hạng mục", "Header")}${cellXml("Mã PET", "Header")}${cellXml("Độ dày", "Header")}${cellXml("SL", "Header")}${cellXml("ĐVT", "Header")}${cellXml("Đơn giá VỐN", "Header")}${cellXml("Thành tiền VỐN", "Header")}${cellXml("Đơn giá BÁN", "Header")}${cellXml("Thành tiền BÁN", "Header")}</Row>`
  );

  items.forEach((it, idx) => {
    const { lineCost, linePrice } = calcBoqLineTotals(it);
    s1Rows.push(
      `<Row>${cellXml(idx + 1, "Num")}${cellXml(it.item_name)}${cellXml(it.pet_code || "-")}${cellXml(it.thickness_mm || "")}${cellXml(Number(it.quantity), "Num")}${cellXml(it.unit)}${cellXml(Number(it.unit_cost), "Money")}${cellXml(lineCost, "Money")}${cellXml(Number(it.unit_price), "Money")}${cellXml(linePrice, "Money")}</Row>`
    );
  });

  // Sheet 2 Rows (Customer-Facing Clean Quote — ZERO internal cost/margin!)
  const s2Rows: string[] = [];
  s2Rows.push(
    `<Row>${cellXml("CÔNG TY TNHH VIỆT NAM LÂU ĐÀI — CVN ACOUSTICS", "Title")}</Row>`
  );
  s2Rows.push(
    `<Row>${cellXml(`VP: ${CVN_COMMERCIAL_TERMS.officeAddress} | Xưởng: ${CVN_COMMERCIAL_TERMS.factoryAddress} | Hotline: ${CVN_COMMERCIAL_TERMS.hotline}`, "SubTitle")}</Row>`
  );
  s2Rows.push(
    `<Row>${cellXml(`BẢNG BÁO GIÁ: ${project.quote_code} — DỰ ÁN: ${project.project_name.toUpperCase()}`, "Title")}</Row>`
  );
  s2Rows.push(
    `<Row>${cellXml(`Khách hàng: ${project.customer_name}${project.customer_phone ? ` | ĐT: ${project.customer_phone}` : ""}${project.site_address ? ` | Địa điểm: ${project.site_address}` : ""}`, "SubTitle")}</Row>`
  );
  s2Rows.push(`<Row></Row>`);
  s2Rows.push(
    `<Row>${cellXml("STT", "Header")}${cellXml("Hạng mục / Quy cách", "Header")}${cellXml("Mã PET", "Header")}${cellXml("ĐVT", "Header")}${cellXml("Số lượng", "Header")}${cellXml("Đơn giá (VNĐ)", "Header")}${cellXml("Thành tiền (VNĐ)", "Header")}</Row>`
  );

  items.forEach((it, idx) => {
    const { linePrice } = calcBoqLineTotals(it);
    const cleanDesc =
      it.category === "PET_PANEL"
        ? `${it.item_name} (Dày ${it.thickness_mm || 9}mm${it.area_m2 > 0 ? `, DT ${it.area_m2}m²` : ""})`
        : it.item_name;
    s2Rows.push(
      `<Row>${cellXml(idx + 1, "Num")}${cellXml(cleanDesc)}${cellXml(it.pet_code || "-")}${cellXml(it.unit)}${cellXml(Number(it.quantity), "Num")}${cellXml(Number(it.unit_price), "Money")}${cellXml(linePrice, "Money")}</Row>`
    );
  });

  s2Rows.push(`<Row></Row>`);
  s2Rows.push(
    `<Row>${cellXml("")}${cellXml("Cộng trước chiết khấu", "Bold")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml(financials.subtotalBeforeDiscount, "MoneyBold")}</Row>`
  );
  if (financials.discountAmount > 0) {
    s2Rows.push(
      `<Row>${cellXml("")}${cellXml("Chiết khấu / Hỗ trợ làm tròn dự án", "Bold")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml(-financials.discountAmount, "Money")}</Row>`
    );
  }
  s2Rows.push(
    `<Row>${cellXml("")}${cellXml(`Thuế GTGT (${project.vat_pct}%)`, "Bold")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml(financials.vatAmount, "Money")}</Row>`
  );
  s2Rows.push(
    `<Row>${cellXml("")}${cellXml("TỔNG THANH TOÁN (ĐÃ GỒM VAT)", "Title")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml("")}${cellXml(financials.revenueAfterVat, "MoneyBold")}</Row>`
  );
  s2Rows.push(`<Row></Row>`);
  s2Rows.push(`<Row>${cellXml("ĐIỀU KHOẢN THƯƠNG MẠI & CHUYỂN KHOẢN", "Header")}</Row>`);
  s2Rows.push(`<Row>${cellXml(`• Hiệu lực báo giá: ${CVN_COMMERCIAL_TERMS.quoteValidityDays} ngày kể từ ngày lập.`)}</Row>`);
  s2Rows.push(`<Row>${cellXml(`• Vận chuyển: ${CVN_COMMERCIAL_TERMS.freeShippingText}`)}</Row>`);
  s2Rows.push(`<Row>${cellXml(`• ${CVN_COMMERCIAL_TERMS.paymentMaterialOnly}`)}</Row>`);
  s2Rows.push(`<Row>${cellXml(`• ${CVN_COMMERCIAL_TERMS.paymentSupplyInstall}`)}</Row>`);
  s2Rows.push(`<Row>${cellXml(`• Bảo hành: ${CVN_COMMERCIAL_TERMS.warrantyMonths} tháng (phản hồi kỹ thuật ${CVN_COMMERCIAL_TERMS.warrantyResponseHours}h).`)}</Row>`);
  s2Rows.push(
    `<Row>${cellXml(`• Tài khoản thụ hưởng: ${CVN_COMMERCIAL_TERMS.bankOwner} — STK: ${CVN_COMMERCIAL_TERMS.bankAccount} — ${CVN_COMMERCIAL_TERMS.bankName}`, "Bold")}</Row>`
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Font ss:FontName="Arial" ss:Size="10" ss:Color="#0F172A"/>
  </Style>
  <Style ss:ID="Title">
   <Font ss:FontName="Arial" ss:Size="12" ss:Bold="1" ss:Color="#0F172A"/>
  </Style>
  <Style ss:ID="SubTitle">
   <Font ss:FontName="Arial" ss:Size="10" ss:Italic="1" ss:Color="#475569"/>
  </Style>
  <Style ss:ID="Bold">
   <Font ss:FontName="Arial" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Arial" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="Num">
   <NumberFormat ss:Format="#,##0.##"/>
  </Style>
  <Style ss:ID="Money">
   <NumberFormat ss:Format="#,##0"/>
  </Style>
  <Style ss:ID="MoneyBold">
   <Font ss:FontName="Arial" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/>
   <NumberFormat ss:Format="#,##0"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Tom_Tat_Noi_Bo_Sep">
  <Table>
   <Column ss:Width="260"/>
   <Column ss:Width="140"/>
   <Column ss:Width="260"/>
   <Column ss:Width="120"/>
   ${s1Rows.join("\n   ")}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Bao_Gia_Gui_Khach">
  <Table>
   <Column ss:Width="45"/>
   <Column ss:Width="310"/>
   <Column ss:Width="90"/>
   <Column ss:Width="65"/>
   <Column ss:Width="80"/>
   <Column ss:Width="115"/>
   <Column ss:Width="130"/>
   ${s2Rows.join("\n   ")}
  </Table>
 </Worksheet>
</Workbook>`;
}

export function downloadTwoSheetExcel(
  project: QsProject,
  items: QsBoqItem[],
  financials: ProjectFinancialSummary
): void {
  const xml = buildTwoSheetExcelXml(project, items, financials);
  const blob = new Blob([xml], {
    type: "application/vnd.ms-excel;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `CVN_DuToan_2Sheet_${project.quote_code}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
