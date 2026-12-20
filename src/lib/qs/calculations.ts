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
  const safeArea = Number.isFinite(areaM2) ? areaM2 : 0;
  if (safeArea <= 0) return 0;
  const safeWaste = Number.isFinite(wastePct) ? Math.max(0, wastePct) : 0;
  const safeSheetArea =
    Number.isFinite(sheetAreaM2) && sheetAreaM2 > 0
      ? sheetAreaM2
      : STANDARD_PET_SHEET_AREA_M2;
  const effectiveArea = safeArea * (1 + safeWaste / 100);
  // Trừ epsilon nhỏ 1e-9 để chống sai số dấu phẩy động IEEE-754 (VD: 8.64 / 2.88 = 3.0000000000000004)
  return Math.max(1, Math.ceil(effectiveArea / safeSheetArea - 1e-9));
}

export function calcBoqLineTotals(
  item: Pick<QsBoqItem, "quantity" | "unit_cost" | "unit_price">
) {
  const rawQty = Number(item.quantity ?? 0);
  const rawCost = Number(item.unit_cost ?? 0);
  const rawPrice = Number(item.unit_price ?? 0);
  const qty = Number.isFinite(rawQty) ? Math.max(0, rawQty) : 0;
  const cost = Number.isFinite(rawCost) ? Math.max(0, rawCost) : 0;
  const price = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 0;
  const lineCost = Math.round(qty * cost);
  const linePrice = Math.round(qty * price);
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
  totalLaborCostEstimate: number;
  totalMaterialAndCncCost: number;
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
  let totalLaborCostEstimate = 0;
  let totalMaterialAndCncCost = 0;
  let subtotalBeforeDiscount = 0;
  let estimatedTotalSheets = 0;

  const matMap: Record<
    string,
    MaterialVarianceRow & { _boqCostSum: number; _hasActiveOrder: boolean }
  > = {};
  let totalPetBoqCost = 0;

  for (const item of boqItems) {
    const { lineCost, linePrice } = calcBoqLineTotals(item);
    totalCostEstimate += lineCost;
    subtotalBeforeDiscount += linePrice;
    if (item.category === "INSTALLATION") {
      totalLaborCostEstimate += lineCost;
    } else {
      totalMaterialAndCncCost += lineCost;
    }

    if (item.category === "PET_PANEL") {
      const unitLower = ((item as Partial<QsBoqItem>).unit ?? "tấm")
        .trim()
        .toLowerCase();
      const rawEst = Number(item.estimated_sheets ?? 0);
      const fallbackQty = unitLower === "tấm" ? Number(item.quantity ?? 0) : 0;
      const sheets = Math.max(
        0,
        Math.round(Number.isFinite(rawEst) && rawEst > 0 ? rawEst : fallbackQty)
      );
      estimatedTotalSheets += sheets;
      totalPetBoqCost += lineCost;

      const code = (item.pet_code || "CHUA-CO-MA").trim().toUpperCase();
      const thick = Math.max(1, Math.round(Number(item.thickness_mm || 9)));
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
          _boqCostSum: 0,
          _hasActiveOrder: false,
        };
      }
      matMap[key].estimatedSheets += sheets;
      matMap[key]._boqCostSum += lineCost;
      if (!matMap[key].color_name && item.color_name) {
        matMap[key].color_name = item.color_name;
      }
    }
  }

  const avgBoqSheetCost =
    estimatedTotalSheets > 0 && totalPetBoqCost > 0
      ? Math.round(totalPetBoqCost / estimatedTotalSheets)
      : 500_000;

  for (const row of Object.values(matMap)) {
    row.unitCostPerSheet =
      row.estimatedSheets > 0 && row._boqCostSum > 0
        ? Math.round(row._boqCostSum / row.estimatedSheets)
        : avgBoqSheetCost;
  }

  const activeLinkedOrders = linkedOrders.filter((o) => o.status !== "REJECTED");

  let workshopTotalSheets = 0;
  let workshopDefectSheets = 0;

  for (const o of activeLinkedOrders) {
    const used =
      o.status === "COMPLETED"
        ? o.actual_sheets ?? o.planned_sheets
        : o.planned_sheets;
    const def = o.defect_sheets ?? 0;
    workshopTotalSheets += used;
    workshopDefectSheets += def;

    const code = o.pet_code.trim().toUpperCase();
    const thick = Math.max(1, Math.round(Number(o.thickness_mm || 9)));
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
        unitCostPerSheet: avgBoqSheetCost,
        varianceCostVnd: 0,
        _boqCostSum: 0,
        _hasActiveOrder: false,
      };
    }
    matMap[key].actualOrPlannedSheets += used;
    matMap[key].defectSheets += def;
    matMap[key]._hasActiveOrder = true;
  }

  let varianceCostVnd = 0;
  let totalSheetVariance = 0;
  const materialVarianceRows: MaterialVarianceRow[] = Object.values(matMap).map(
    ({ _boqCostSum: _unusedCost, _hasActiveOrder, ...row }) => {
      // Chỉ tính chênh lệch cho mã tấm ĐÃ có lệnh sản xuất thực tế (không tính mã chưa phát lệnh như "tiết kiệm 100%")
      const varianceSheets = _hasActiveOrder
        ? row.actualOrPlannedSheets - row.estimatedSheets
        : 0;
      const vCost = varianceSheets * row.unitCostPerSheet;
      varianceCostVnd += vCost;
      totalSheetVariance += varianceSheets;
      return {
        ...row,
        varianceSheets,
        varianceCostVnd: vCost,
      };
    }
  );

  const rawDiscount = Number(project.discount_amount ?? 0);
  const discountAmount = Math.min(
    subtotalBeforeDiscount,
    Number.isFinite(rawDiscount) ? Math.max(0, rawDiscount) : 0
  );
  const revenueBeforeVat = Math.max(0, subtotalBeforeDiscount - discountAmount);
  const rawVat = Number(project.vat_pct ?? 0);
  const safeVatPct = Number.isFinite(rawVat) ? Math.max(0, rawVat) : 0;
  const vatAmount = Math.round((revenueBeforeVat * safeVatPct) / 100);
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

  const totalPaid = payments.reduce(
    (sum, p) => sum + Math.max(0, Number(p.paid_amount || 0)),
    0
  );
  const contractTotal =
    revenueAfterVat > 0
      ? revenueAfterVat
      : Math.max(0, Number(project.total_revenue_after_vat || 0));
  const remainingDebt = Math.max(0, contractTotal - totalPaid);
  const paidPct =
    contractTotal > 0
      ? Math.min(100, Math.round((totalPaid / contractTotal) * 100))
      : 0;

  return {
    totalCostEstimate,
    totalLaborCostEstimate,
    totalMaterialAndCncCost,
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
    sheetVariance: activeLinkedOrders.length > 0 ? totalSheetVariance : 0,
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
  if (val === null || val === undefined) return "";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "0";
  let s = String(val);
  // Chống CSV / Excel Formula Injection
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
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
  const safeCode = (project.quote_code || "CVN").replace(/[^a-zA-Z0-9_-]/g, "_");
  a.download = `BOQ_${safeCode}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
