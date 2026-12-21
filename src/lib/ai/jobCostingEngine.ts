import type { ProductionOrder, ProjectPipeline } from "@/lib/types";

export interface SupplyLogCostLite {
  project_name: string | null;
  qty: number;
  action: string;
  item_name: string;
  unit_cost_vnd?: number;
}

export interface JobPnlRow {
  projectId: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  currentGate: ProjectPipeline["current_gate"];
  revenueBeforeVat: number;
  linkedOrdersCount: number;
  actualSheetsUsed: number;
  defectSheets: number;
  materialAndCncCostVnd: number;
  defectLossVnd: number;
  suppliesCostVnd: number;
  estimatedGrossProfitVnd: number;
  grossMarginPct: number;
  health: "HEALTHY" | "WATCH" | "LOSS_RISK";
}

// Giá vốn bình quân 1 tấm PET 1220x2440 + công chạy CNC Amor theo quy chuẩn CVN
const SHEET_COST_BY_THICKNESS_VND: Record<number, number> = {
  9: 340_000,
  12: 460_000,
  18: 780_000,
  27: 1_150_000,
};

const CNC_OVERHEAD_PER_SHEET_VND = 85_000; // Điện + khấu hao dao + nhân công CNC/tấm

/**
 * Tính Lãi / Lỗ THỰC TẾ từng công trình (Real Job Costing P&L):
 * Doanh thu trước VAT - (Chi phí tấm PET thực cắt + tấm lỗi + CNC) - Vật tư phụ xuất cho CT.
 * Ngưỡng chuẩn CVN (công thức ÷ 0,6): biên lãi gộp khỏe >= 40%, theo dõi 25-39%, rủi ro < 25%.
 */
export function computeJobPnlRows(
  pipelines: ProjectPipeline[],
  orders: ProductionOrder[],
  supplyLogs: SupplyLogCostLite[] = []
): {
  rows: JobPnlRow[];
  totalRevenueBeforeVat: number;
  totalCostVnd: number;
  totalGrossProfitVnd: number;
  avgMarginPct: number;
  atRiskCount: number;
} {
  const rows: JobPnlRow[] = [];

  for (const p of pipelines) {
    const rev = Number(p.contract_value_before_vat || 0);
    if (rev <= 0) continue;

    const linkedCodes = new Set(
      (p.linked_order_codes || "")
        .split(/[\s,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    );

    const matchedOrders = orders.filter(
      (o) =>
        o.status !== "REJECTED" &&
        (linkedCodes.has(o.order_code.toUpperCase()) ||
          (o.contract_code || "").trim().toUpperCase() ===
            p.project_code.trim().toUpperCase())
    );

    let actualSheetsUsed = 0;
    let defectSheets = 0;
    let materialAndCncCostVnd = 0;
    let defectLossVnd = 0;

    for (const o of matchedOrders) {
      const unitSheet =
        SHEET_COST_BY_THICKNESS_VND[o.thickness_mm] ?? 380_000;
      const used =
        o.status === "COMPLETED" && (o.actual_sheets ?? 0) > 0
          ? Number(o.actual_sheets)
          : Number(o.planned_sheets || 0);
      const def = Number(o.defect_sheets || 0);

      actualSheetsUsed += used;
      defectSheets += def;
      materialAndCncCostVnd +=
        (used + def) * (unitSheet + CNC_OVERHEAD_PER_SHEET_VND);
      defectLossVnd += def * (unitSheet + CNC_OVERHEAD_PER_SHEET_VND);
    }

    // Nếu chưa có lệnh SX liên kết nhưng có diện tích sơ bộ -> ước tính tạm vật tư để không báo ảo 100% lãi
    if (matchedOrders.length === 0 && Number(p.estimated_area_m2 || 0) > 0) {
      const estSheets = Math.max(
        1,
        Math.ceil((Number(p.estimated_area_m2) / 2.9768) * 1.15)
      );
      const unitSheet =
        SHEET_COST_BY_THICKNESS_VND[p.thickness_mm] ?? 380_000;
      actualSheetsUsed = estSheets;
      materialAndCncCostVnd =
        estSheets * (unitSheet + CNC_OVERHEAD_PER_SHEET_VND);
    }

    // Cộng chi phí vật tư phụ đã xuất cho công trình này (keo BOND, ty ren, U nhôm...)
    const codeUpper = p.project_code.toUpperCase();
    const nameLower = p.project_name.toLowerCase();
    let suppliesCostVnd = 0;
    for (const log of supplyLogs) {
      if (log.action !== "USE_CONSUMABLE") continue;
      const proj = (log.project_name || "").trim();
      if (!proj) continue;
      if (
        proj.toUpperCase().includes(codeUpper) ||
        (nameLower.length >= 6 && proj.toLowerCase().includes(nameLower.slice(0, 12)))
      ) {
        const unitCost = Number(log.unit_cost_vnd || 85_000);
        suppliesCostVnd += Math.max(0, Number(log.qty || 0)) * unitCost;
      }
    }

    const totalCost = materialAndCncCostVnd + suppliesCostVnd;
    const grossProfit = rev - totalCost;
    const marginPct = Number(((grossProfit / rev) * 100).toFixed(1));
    const health: JobPnlRow["health"] =
      marginPct < 25 ? "LOSS_RISK" : marginPct < 40 ? "WATCH" : "HEALTHY";

    rows.push({
      projectId: p.id,
      projectCode: p.project_code,
      projectName: p.project_name,
      customerName: p.customer_name,
      currentGate: p.current_gate,
      revenueBeforeVat: rev,
      linkedOrdersCount: matchedOrders.length,
      actualSheetsUsed,
      defectSheets,
      materialAndCncCostVnd,
      defectLossVnd,
      suppliesCostVnd,
      estimatedGrossProfitVnd: grossProfit,
      grossMarginPct: marginPct,
      health,
    });
  }

  // Đẩy các công trình biên lãi thấp / rủi ro lên đầu để Giám đốc soi ngay
  rows.sort((a, b) => a.grossMarginPct - b.grossMarginPct);

  const totalRevenueBeforeVat = rows.reduce((s, r) => s + r.revenueBeforeVat, 0);
  const totalCostVnd = rows.reduce(
    (s, r) => s + r.materialAndCncCostVnd + r.suppliesCostVnd,
    0
  );
  const totalGrossProfitVnd = totalRevenueBeforeVat - totalCostVnd;
  const avgMarginPct =
    totalRevenueBeforeVat > 0
      ? Number(((totalGrossProfitVnd / totalRevenueBeforeVat) * 100).toFixed(1))
      : 0;
  const atRiskCount = rows.filter((r) => r.health === "LOSS_RISK").length;

  return {
    rows,
    totalRevenueBeforeVat,
    totalCostVnd,
    totalGrossProfitVnd,
    avgMarginPct,
    atRiskCount,
  };
}
