import {
  QS_CATEGORY_LABELS,
  type ProductionOrder,
  type QsBoqItem,
  type QsPayment,
  type QsProject,
} from "@/lib/types";

export const STANDARD_PET_SHEET_AREA_M2 = 2.88; // Khổ tấm chuẩn 1200 x 2400 mm

export function calcSheetsFromArea(
  areaM2: number,
  wastePct: number,
  sheetAreaM2 = STANDARD_PET_SHEET_AREA_M2
): number {
  if (!areaM2 || areaM2 <= 0) return 0;
  const safeSheetArea = sheetAreaM2 > 0 ? sheetAreaM2 : STANDARD_PET_SHEET_AREA_M2;
  const effectiveArea = areaM2 * (1 + Math.max(0, wastePct) / 100);
  return Math.max(1, Math.ceil(effectiveArea / safeSheetArea));
}

export function calcBoqLineTotals(
  item: Pick<QsBoqItem, "quantity" | "unit_cost" | "unit_price">
) {
  const qty = Number(item.quantity || 0);
  const lineCost = Math.round(qty * Number(item.unit_cost || 0));
  const linePrice = Math.round(qty * Number(item.unit_price || 0));
  const lineProfit = linePrice - lineCost;
  return { lineCost, linePrice, lineProfit };
}

export interface MaterialVarianceRow {
  pet_code: string;
  thickness_mm: number;
  color_name: string;
  estimatedSheets: number;
  actualOrPlannedSheets: number;
  defectSheets: number;
  varianceSheets: number; // actual - estimated (+ là vượt dự toán, - là tiết kiệm)
  unitCostPerSheet: number;
  varianceCostVnd: number;
}

export interface ProjectFinancialSummary {
  totalCostEstimate: number;
  subtotalBeforeDiscount: number;
  discountAmount: number;
  revenueBeforeVat: number;
  vatAmount: number;
  revenueAfterVat: number;
  expectedProfit: number;
  expectedMarginPct: number;

  estimatedTotalSheets: number;
  workshopTotalSheets: number;
  workshopDefectSheets: number;
  sheetVariance: number;
  varianceCostVnd: number;
  actualCostEstimate: number;
  actualProfit: number;
  actualMarginPct: number;
  materialVarianceRows: MaterialVarianceRow[];

  totalPaid: number;
  remainingDebt: number;
  paidPct: number;
}

export function calcProjectFinancials(
  project: Pick<
    QsProject,
    "id" | "vat_pct" | "discount_amount" | "total_revenue_after_vat"
  >,
  boqItems: Array<
    Pick<
      QsBoqItem,
      | "category"
      | "pet_code"
      | "color_name"
      | "thickness_mm"
      | "estimated_sheets"
      | "quantity"
      | "unit_cost"
      | "unit_price"
    >
  >,
  linkedOrders: ProductionOrder[],
  payments: QsPayment[]
): ProjectFinancialSummary {
  let totalCostEstimate = 0;
  let subtotalBeforeDiscount = 0;
  let estimatedTotalSheets = 0;

  const matMap: Record<string, MaterialVarianceRow> = {};

  for (const item of boqItems) {
    const { lineCost, linePrice } = calcBoqLineTotals(item);
    totalCostEstimate += lineCost;
    subtotalBeforeDiscount += linePrice;

    if (item.category === "PET_PANEL") {
      const sheets = Math.max(
        0,
        Math.round(Number(item.estimated_sheets || item.quantity || 0))
      );
      estimatedTotalSheets += sheets;

      const code = (item.pet_code || "CHUA-CO-MA").trim().toUpperCase();
      const thick = Number(item.thickness_mm || 9);
      const key = `${code}::${thick}`;
      if (!matMap[key]) {
        matMap[key] = {
          pet_code: code,
          thickness_mm: thick,
          color_name: item.color_name || "",
          estimatedSheets: 0,
          actualOrPlannedSheets: 0,
          defectSheets: 0,
          varianceSheets: 0,
          unitCostPerSheet: 0,
          varianceCostVnd: 0,
        };
      }
      matMap[key].estimatedSheets += sheets;
      if (sheets > 0 && lineCost > 0) {
        matMap[key].unitCostPerSheet = Math.round(lineCost / sheets);
      }
    }
  }

  let workshopTotalSheets = 0;
  let workshopDefectSheets = 0;

  for (const o of linkedOrders) {
    if (o.status === "REJECTED") continue;
    const used =
      o.status === "COMPLETED"
        ? o.actual_sheets ?? o.planned_sheets
        : o.planned_sheets;
    const def = o.defect_sheets ?? 0;
    workshopTotalSheets += used;
    workshopDefectSheets += def;

    const code = o.pet_code.trim().toUpperCase();
    const thick = Number(o.thickness_mm || 9);
    const key = `${code}::${thick}`;
    if (!matMap[key]) {
      matMap[key] = {
        pet_code: code,
        thickness_mm: thick,
        color_name: "",
        estimatedSheets: 0,
        actualOrPlannedSheets: 0,
        defectSheets: 0,
        varianceSheets: 0,
        unitCostPerSheet: 450000, // Đơn giá vốn mặc định tham chiếu nếu phát sinh ngoài BOQ
        varianceCostVnd: 0,
      };
    }
    matMap[key].actualOrPlannedSheets += used;
    matMap[key].defectSheets += def;
  }

  let varianceCostVnd = 0;
  const materialVarianceRows = Object.values(matMap).map((row) => {
    const varianceSheets =
      linkedOrders.length > 0
        ? row.actualOrPlannedSheets - row.estimatedSheets
        : 0;
    const vCost = varianceSheets * row.unitCostPerSheet;
    varianceCostVnd += vCost;
    return {
      ...row,
      varianceSheets,
      varianceCostVnd: vCost,
    };
  });

  const discountAmount = Math.max(0, Number(project.discount_amount || 0));
  const revenueBeforeVat = Math.max(0, subtotalBeforeDiscount - discountAmount);
  const vatAmount = Math.round(
    (revenueBeforeVat * Math.max(0, Number(project.vat_pct || 0))) / 100
  );
  const revenueAfterVat = revenueBeforeVat + vatAmount;

  const expectedProfit = revenueBeforeVat - totalCostEstimate;
  const expectedMarginPct =
    revenueBeforeVat > 0
      ? Number(((expectedProfit / revenueBeforeVat) * 100).toFixed(1))
      : 0;

  const actualCostEstimate = totalCostEstimate + varianceCostVnd;
  const actualProfit = revenueBeforeVat - actualCostEstimate;
  const actualMarginPct =
    revenueBeforeVat > 0
      ? Number(((actualProfit / revenueBeforeVat) * 100).toFixed(1))
      : 0;

  const totalPaid = payments.reduce((sum, p) => sum + Number(p.paid_amount || 0), 0);
  const contractTotal =
    revenueAfterVat > 0
      ? revenueAfterVat
      : Number(project.total_revenue_after_vat || 0);
  const remainingDebt = Math.max(0, contractTotal - totalPaid);
  const paidPct =
    contractTotal > 0
      ? Math.min(100, Math.round((totalPaid / contractTotal) * 100))
      : 0;

  return {
    totalCostEstimate,
    subtotalBeforeDiscount,
    discountAmount,
    revenueBeforeVat,
    vatAmount,
    revenueAfterVat,
    expectedProfit,
    expectedMarginPct,
    estimatedTotalSheets,
    workshopTotalSheets,
    workshopDefectSheets,
    sheetVariance:
      linkedOrders.length > 0 ? workshopTotalSheets - estimatedTotalSheets : 0,
    varianceCostVnd,
    actualCostEstimate,
    actualProfit,
    actualMarginPct,
    materialVarianceRows,
    totalPaid,
    remainingDebt,
    paidPct,
  };
}

function escapeCsv(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportBoqToCsv(project: QsProject, items: QsBoqItem[]) {
  const headers = [
    "STT",
    "Nhóm hạng mục",
    "Tên hạng mục",
    "Mã PET",
    "Độ dày (mm)",
    "Diện tích (m2)",
    "Hao hụt (%)",
    "Số tấm quy đổi",
    "ĐVT",
    "Số lượng",
    "Đơn giá vốn (VNĐ)",
    "Đơn giá bán (VNĐ)",
    "Thành tiền bán (VNĐ)",
    "Ghi chú",
  ];

  const rows = items.map((item, idx) => {
    const { linePrice } = calcBoqLineTotals(item);
    return [
      idx + 1,
      QS_CATEGORY_LABELS[item.category],
      item.item_name,
      item.pet_code,
      item.thickness_mm ?? "",
      item.area_m2,
      item.waste_pct,
      item.estimated_sheets,
      item.unit,
      item.quantity,
      item.unit_cost,
      item.unit_price,
      linePrice,
      item.note,
    ]
      .map(escapeCsv)
      .join(",");
  });

  const csv = "\uFEFF" + [headers.map(escapeCsv).join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `BOQ_${project.quote_code}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
