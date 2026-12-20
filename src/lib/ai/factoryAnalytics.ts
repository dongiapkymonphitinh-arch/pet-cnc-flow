import {
  DEFECT_CATEGORY_LABELS,
  STATUS_LABELS,
  toVietnamDateString,
  type OrderStatus,
  type ProductionOrder,
  type Profile,
  type WarehouseInventory,
} from "@/lib/types";

export interface StageBottlenecks {
  accountantAvgHours: number;
  warehouseAvgHours: number;
  cncQueueAvgHours: number;
  cncCutAvgHours: number;
  totalLeadAvgHours: number;
  bottleneckStage: string;
  bottleneckHours: number;
}

export interface SlaBreach {
  id: string;
  orderCode: string;
  projectName: string;
  type:
    | "ACCOUNTANT_DELAY"
    | "WAREHOUSE_DELAY"
    | "CNC_UNRECEIVED_DELAY"
    | "DUE_SOON_OR_OVERDUE";
  severity: "HIGH" | "MEDIUM";
  targetRole: string;
  hoursElapsed: number;
  message: string;
}

export interface InventoryForecastItem {
  item: WarehouseInventory;
  consumed30d: number;
  pendingDemand: number;
  availableAfterPending: number;
  dailyBurnRate: number;
  daysOfStock: number | null;
  recommendedOrderSheets: number;
  riskLevel: "CRITICAL" | "WARNING" | "SAFE";
}

export interface OperatorFairKpi {
  id: string;
  name: string;
  ordersCompleted: number;
  totalSheets: number;
  goodSheets: number;
  totalDefects: number;
  personalDefects: number;
  nonPersonalDefects: number;
  personalDefectRatePct: number;
  totalDefectRatePct: number;
  avgCutMinutes: number;
  otdRatePct: number;
  fairScore: number;
  tier: "Xuất sắc (Đề xuất thưởng)" | "Tốt" | "Cần đào tạo thêm";
}

export interface RootCauseAnomaly {
  id: string;
  severity: "HIGH" | "MEDIUM";
  category: "MATERIAL" | "MACHINE" | "TECH_DXF" | "NESTING";
  title: string;
  detail: string;
  affectedOrders: string[];
}

export interface FactoryContextSummary {
  periodLabel: string;
  generatedAt: string;
  totals: {
    ordersCount: number;
    completedCount: number;
    rejectedCount: number;
    pendingAccountantCount: number;
    pendingWarehouseCount: number;
    pendingCncCount: number;
    otdRatePct: number;
    totalPlannedSheets: number;
    totalActualSheets: number;
    totalDefectSheets: number;
    defectRatePct: number;
  };
  bottlenecks: StageBottlenecks;
  slaBreaches: SlaBreach[];
  inventoryForecast: Array<{
    pet_code: string;
    color_name: string;
    thickness_mm: number;
    stock_sheets: number;
    min_stock_sheets: number;
    consumed30d: number;
    pendingDemand: number;
    dailyBurnRate: number;
    daysOfStock: number | null;
    recommendedOrderSheets: number;
    riskLevel: "CRITICAL" | "WARNING" | "SAFE";
  }>;
  fairKpis: OperatorFairKpi[];
  anomalies: RootCauseAnomaly[];
  recentOrders: Array<{
    order_code: string;
    project_name: string;
    pet_code: string;
    thickness_mm: number;
    planned_sheets: number;
    actual_sheets: number | null;
    defect_sheets: number;
    defect_category: string;
    defect_note: string;
    status: string;
    status_label: string;
    due_date: string;
    cnc_operator: string;
    created_at: string;
  }>;
}

function diffHours(startIso: string | null | undefined, endIso: string | null | undefined): number | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return (e - s) / 3600000;
}

function avgRounded(values: number[]): number {
  if (values.length === 0) return 0;
  const sum = values.reduce((a, b) => a + b, 0);
  return Number((sum / values.length).toFixed(1));
}

export function computeStageBottlenecks(
  orders: ProductionOrder[]
): StageBottlenecks {
  const accHours: number[] = [];
  const whHours: number[] = [];
  const cncQueueHours: number[] = [];
  const cncCutHours: number[] = [];
  const totalHours: number[] = [];

  for (const o of orders) {
    const hAcc = diffHours(o.created_at, o.accountant_approved_at);
    if (hAcc !== null) accHours.push(hAcc);

    const hWh = diffHours(o.accountant_approved_at, o.warehouse_confirmed_at);
    if (hWh !== null) whHours.push(hWh);

    const hQueue = diffHours(o.warehouse_confirmed_at, o.cnc_received_at);
    if (hQueue !== null) cncQueueHours.push(hQueue);

    const hCut = diffHours(o.cnc_received_at, o.cnc_completed_at);
    if (hCut !== null) cncCutHours.push(hCut);

    const hTotal = diffHours(o.created_at, o.cnc_completed_at);
    if (hTotal !== null) totalHours.push(hTotal);
  }

  const accountantAvgHours = avgRounded(accHours);
  const warehouseAvgHours = avgRounded(whHours);
  const cncQueueAvgHours = avgRounded(cncQueueHours);
  const cncCutAvgHours = avgRounded(cncCutHours);
  const totalLeadAvgHours = avgRounded(totalHours);

  const stages = [
    { label: "Kế toán duyệt xuất kho", hours: accountantAvgHours },
    { label: "Thủ kho soạn & giao hàng", hours: warehouseAvgHours },
    { label: "Chờ máy CNC nhận vật tư", hours: cncQueueAvgHours },
    { label: "Gia công cắt CNC", hours: cncCutAvgHours },
  ].sort((a, b) => b.hours - a.hours);

  return {
    accountantAvgHours,
    warehouseAvgHours,
    cncQueueAvgHours,
    cncCutAvgHours,
    totalLeadAvgHours,
    bottleneckStage: stages[0].hours > 0 ? stages[0].label : "Chưa đủ dữ liệu",
    bottleneckHours: stages[0].hours,
  };
}

export function detectSlaBreaches(
  orders: ProductionOrder[],
  now: Date = new Date()
): SlaBreach[] {
  const breaches: SlaBreach[] = [];
  const nowMs = now.getTime();

  for (const o of orders) {
    if (o.status === "COMPLETED" || o.status === "REJECTED") continue;

    if (o.status === "PENDING_ACCOUNTANT") {
      const elapsed = (nowMs - new Date(o.created_at).getTime()) / 3600000;
      if (elapsed >= 4) {
        breaches.push({
          id: `${o.id}-ACC`,
          orderCode: o.order_code,
          projectName: o.project_name,
          type: "ACCOUNTANT_DELAY",
          severity: elapsed >= 12 ? "HIGH" : "MEDIUM",
          targetRole: "@Kế toán",
          hoursElapsed: Number(elapsed.toFixed(1)),
          message: `Chờ Kế toán duyệt đã ${elapsed.toFixed(1)} giờ (ngưỡng 4h).`,
        });
      }
    }

    if (o.status === "PENDING_WAREHOUSE" && o.accountant_approved_at) {
      const elapsed =
        (nowMs - new Date(o.accountant_approved_at).getTime()) / 3600000;
      if (elapsed >= 2) {
        breaches.push({
          id: `${o.id}-WH`,
          orderCode: o.order_code,
          projectName: o.project_name,
          type: "WAREHOUSE_DELAY",
          severity: elapsed >= 6 ? "HIGH" : "MEDIUM",
          targetRole: "@Thủ kho",
          hoursElapsed: Number(elapsed.toFixed(1)),
          message: `Chờ Thủ kho giao CNC đã ${elapsed.toFixed(1)} giờ (ngưỡng 2h).`,
        });
      }
    }

    if (
      o.status === "PENDING_CNC" &&
      !o.cnc_received_at &&
      o.warehouse_confirmed_at
    ) {
      const elapsed =
        (nowMs - new Date(o.warehouse_confirmed_at).getTime()) / 3600000;
      if (elapsed >= 2) {
        breaches.push({
          id: `${o.id}-CNC`,
          orderCode: o.order_code,
          projectName: o.project_name,
          type: "CNC_UNRECEIVED_DELAY",
          severity: elapsed >= 6 ? "HIGH" : "MEDIUM",
          targetRole: "@Vận hành CNC",
          hoursElapsed: Number(elapsed.toFixed(1)),
          message: `Kho đã giao ${elapsed.toFixed(
            1
          )} giờ nhưng thợ CNC chưa bấm xác nhận nhận PET.`,
        });
      }
    }

    // Cảnh báo trễ hạn / sát hạn trong vòng 24 giờ theo múi giờ Việt Nam (UTC+7)
    const dueEndMs = new Date(`${o.due_date}T23:59:59+07:00`).getTime();
    if (!Number.isNaN(dueEndMs)) {
      const hoursLeft = (dueEndMs - nowMs) / 3600000;
      if (hoursLeft <= 24) {
        const overdue = hoursLeft < 0;
        breaches.push({
          id: `${o.id}-DUE`,
          orderCode: o.order_code,
          projectName: o.project_name,
          type: "DUE_SOON_OR_OVERDUE",
          severity: "HIGH",
          targetRole: "@Quản lý",
          hoursElapsed: overdue ? Number(Math.abs(hoursLeft).toFixed(1)) : 0,
          message: overdue
            ? `ĐÃ QUÁ HẠN ${Math.abs(hoursLeft).toFixed(0)} giờ (${
                STATUS_LABELS[o.status]
              }).`
            : `Sắp đến hạn giao trong ${Math.max(1, Math.round(hoursLeft))} giờ (${
                STATUS_LABELS[o.status]
              }).`,
        });
      }
    }
  }

  return breaches.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "HIGH" ? -1 : 1;
    return b.hoursElapsed - a.hoursElapsed;
  });
}

export function computeInventoryForecast(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[],
  now: Date = new Date()
): InventoryForecastItem[] {
  const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 3600000;
  const consumedMap: Record<string, number> = {};
  const pendingMap: Record<string, number> = {};

  for (const o of orders) {
    const key = `${o.pet_code.toUpperCase()}::${o.thickness_mm}`;
    if (o.status === "PENDING_ACCOUNTANT") {
      pendingMap[key] = (pendingMap[key] || 0) + o.planned_sheets;
      continue;
    }

    if (o.status === "REJECTED") continue;

    const refTime = new Date(
      o.cnc_completed_at || o.accountant_approved_at || o.created_at
    ).getTime();

    if (refTime >= thirtyDaysAgoMs) {
      const used =
        o.status === "COMPLETED"
          ? o.actual_sheets ?? o.planned_sheets
          : o.planned_sheets;
      consumedMap[key] = (consumedMap[key] || 0) + used;
    }
  }

  return inventory
    .map((item) => {
      const key = `${item.pet_code.toUpperCase()}::${item.thickness_mm}`;
      const consumed30d = consumedMap[key] || 0;
      const pendingDemand = pendingMap[key] || 0;
      const availableAfterPending = item.stock_sheets - pendingDemand;
      const dailyBurnRate = Number((consumed30d / 30).toFixed(2));
      const daysOfStock =
        dailyBurnRate > 0
          ? Math.max(0, Math.round(availableAfterPending / dailyBurnRate))
          : null;

      // Đề xuất nhập đủ cho 14 ngày tiêu thụ + ngưỡng tối thiểu (làm tròn bội số 5)
      const target14d = Math.ceil(dailyBurnRate * 14) + item.min_stock_sheets;
      const rawNeed = Math.max(0, target14d - availableAfterPending);
      const recommendedOrderSheets =
        rawNeed > 0 ? Math.ceil(rawNeed / 5) * 5 : 0;

      let riskLevel: "CRITICAL" | "WARNING" | "SAFE" = "SAFE";
      if (
        availableAfterPending <= item.min_stock_sheets ||
        (daysOfStock !== null && daysOfStock <= 7)
      ) {
        riskLevel = "CRITICAL";
      } else if (daysOfStock !== null && daysOfStock <= 14) {
        riskLevel = "WARNING";
      }

      return {
        item,
        consumed30d,
        pendingDemand,
        availableAfterPending,
        dailyBurnRate,
        daysOfStock,
        recommendedOrderSheets,
        riskLevel,
      };
    })
    .sort((a, b) => {
      const rank = { CRITICAL: 0, WARNING: 1, SAFE: 2 };
      if (rank[a.riskLevel] !== rank[b.riskLevel]) {
        return rank[a.riskLevel] - rank[b.riskLevel];
      }
      return (a.daysOfStock ?? 9999) - (b.daysOfStock ?? 9999);
    });
}

export function computeFairKpiAndAnomalies(
  orders: ProductionOrder[],
  profileMap: Record<string, Profile>
): { fairKpis: OperatorFairKpi[]; anomalies: RootCauseAnomaly[] } {
  const opMap: Record<
    string,
    {
      id: string;
      name: string;
      ordersCompleted: number;
      totalSheets: number;
      totalDefects: number;
      personalDefects: number;
      nonPersonalDefects: number;
      totalCutMins: number;
      timedOrders: number;
      onTimeCount: number;
    }
  > = {};

  const materialDefectByPet: Record<
    string,
    { orders: Set<string>; operators: Set<string>; sheets: number }
  > = {};
  const machineDefectOrders: string[] = [];
  const techDefectOrders: string[] = [];
  const overConsumedOrders: string[] = [];

  for (const o of orders) {
    if (o.status !== "COMPLETED") continue;

    const actual = o.actual_sheets ?? o.planned_sheets;
    const defect = o.defect_sheets ?? 0;
    const cat = o.defect_category || "NONE";

    if (actual > o.planned_sheets) {
      overConsumedOrders.push(o.order_code);
    }

    if (defect > 0) {
      if (cat === "SYSTEM_MACHINE") machineDefectOrders.push(o.order_code);
      if (cat === "PERSONAL_TECH") techDefectOrders.push(o.order_code);

      const petKey = `${o.pet_code} (${o.thickness_mm}mm)`;
      if (!materialDefectByPet[petKey]) {
        materialDefectByPet[petKey] = {
          orders: new Set(),
          operators: new Set(),
          sheets: 0,
        };
      }
      if (cat === "MATERIAL_DEFECT") {
        materialDefectByPet[petKey].orders.add(o.order_code);
        if (o.cnc_operator_id) {
          materialDefectByPet[petKey].operators.add(o.cnc_operator_id);
        }
        materialDefectByPet[petKey].sheets += defect;
      }
    }

    if (!o.cnc_operator_id) continue;
    const opId = o.cnc_operator_id;
    if (!opMap[opId]) {
      opMap[opId] = {
        id: opId,
        name: profileMap[opId]?.full_name || "Nhân sự CNC",
        ordersCompleted: 0,
        totalSheets: 0,
        totalDefects: 0,
        personalDefects: 0,
        nonPersonalDefects: 0,
        totalCutMins: 0,
        timedOrders: 0,
        onTimeCount: 0,
      };
    }

    const row = opMap[opId];
    row.ordersCompleted += 1;
    row.totalSheets += actual;
    row.totalDefects += defect;

    if (defect > 0) {
      if (cat === "PERSONAL_CNC") {
        row.personalDefects += defect;
      } else {
        row.nonPersonalDefects += defect;
      }
    }

    if (
      o.cnc_completed_at &&
      toVietnamDateString(o.cnc_completed_at) <= o.due_date
    ) {
      row.onTimeCount += 1;
    }

    if (o.cnc_received_at && o.cnc_completed_at) {
      const startMs = new Date(o.cnc_received_at).getTime();
      const endMs = new Date(o.cnc_completed_at).getTime();
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
        row.totalCutMins += Math.round((endMs - startMs) / 60000);
        row.timedOrders += 1;
      }
    }
  }

  const fairKpis: OperatorFairKpi[] = Object.values(opMap)
    .map((r) => {
      const goodSheets = Math.max(0, r.totalSheets - r.totalDefects);
      const personalDefectRatePct =
        r.totalSheets > 0
          ? Number(((r.personalDefects / r.totalSheets) * 100).toFixed(2))
          : 0;
      const totalDefectRatePct =
        r.totalSheets > 0
          ? Number(((r.totalDefects / r.totalSheets) * 100).toFixed(2))
          : 0;
      const otdRatePct =
        r.ordersCompleted > 0
          ? Math.round((r.onTimeCount / r.ordersCompleted) * 100)
          : 0;
      const avgCutMinutes =
        r.timedOrders > 0 ? Math.round(r.totalCutMins / r.timedOrders) : 0;

      // Điểm công bằng 0-100: chỉ trừ điểm lỗi thao tác cá nhân, KHÔNG trừ lỗi máy/vật tư/file DXF
      const qualityScore = Math.max(0, 70 - personalDefectRatePct * 12);
      const otdScore = (otdRatePct / 100) * 30;
      const fairScore = Math.min(100, Math.round(qualityScore + otdScore));

      const tier: OperatorFairKpi["tier"] =
        fairScore >= 90
          ? "Xuất sắc (Đề xuất thưởng)"
          : fairScore >= 75
          ? "Tốt"
          : "Cần đào tạo thêm";

      return {
        id: r.id,
        name: r.name,
        ordersCompleted: r.ordersCompleted,
        totalSheets: r.totalSheets,
        goodSheets,
        totalDefects: r.totalDefects,
        personalDefects: r.personalDefects,
        nonPersonalDefects: r.nonPersonalDefects,
        personalDefectRatePct,
        totalDefectRatePct,
        avgCutMinutes,
        otdRatePct,
        fairScore,
        tier,
      };
    })
    .sort((a, b) => b.fairScore - a.fairScore || b.totalSheets - a.totalSheets);

  const anomalies: RootCauseAnomaly[] = [];

  for (const [petKey, info] of Object.entries(materialDefectByPet)) {
    if (info.operators.size >= 2 || (info.orders.size >= 2 && info.sheets >= 2)) {
      anomalies.push({
        id: `MAT-${petKey}`,
        severity: "HIGH",
        category: "MATERIAL",
        title: `Nghi vấn lô vật tư ${petKey} bất thường`,
        detail: `Phát sinh ${info.sheets} tấm lỗi trên ${info.orders.size} đơn (${info.operators.size} thợ khác nhau). Nên kiểm tra độ phẳng/tỉ trọng lô tấm PET từ nhà cung cấp, tránh trừ điểm oan cho thợ.`,
        affectedOrders: Array.from(info.orders),
      });
    }
  }

  if (machineDefectOrders.length >= 2) {
    anomalies.push({
      id: "SYS-MACHINE",
      severity: "HIGH",
      category: "MACHINE",
      title: `Cảnh báo bảo trì máy CNC / Dao cắt / Nguồn điện`,
      detail: `Có ${machineDefectOrders.length} lệnh ghi nhận lỗi hệ thống/máy móc. Cần kiểm tra độ rơ trục, lực hút chân không bàn CNC hoặc thay dao cắt.`,
      affectedOrders: machineDefectOrders,
    });
  }

  if (techDefectOrders.length >= 2) {
    anomalies.push({
      id: "TECH-DXF",
      severity: "MEDIUM",
      category: "TECH_DXF",
      title: `Cần rà soát quy chuẩn xuất file DXF / CAD`,
      detail: `Có ${techDefectOrders.length} lệnh phát sinh tấm lỗi do sai lệch file kỹ thuật. Nên kiểm tra lại bước kiểm duyệt file FINAL trước khi đẩy xưởng.`,
      affectedOrders: techDefectOrders,
    });
  }

  if (overConsumedOrders.length >= 2) {
    anomalies.push({
      id: "NESTING-OVER",
      severity: "MEDIUM",
      category: "NESTING",
      title: `Tiêu thụ thực tế vượt kế hoạch trên ${overConsumedOrders.length} đơn`,
      detail: `Cần đối chiếu lại định mức tối ưu xếp tấm (Nesting) hoặc tỷ lệ bù hao hụt khi lập lệnh sản xuất.`,
      affectedOrders: overConsumedOrders,
    });
  }

  return { fairKpis, anomalies };
}

export function buildFactoryContextSummary(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[],
  profileMap: Record<string, Profile>,
  periodLabel: string
): FactoryContextSummary {
  const counts: Record<OrderStatus, number> = {
    PENDING_ACCOUNTANT: 0,
    PENDING_WAREHOUSE: 0,
    PENDING_CNC: 0,
    COMPLETED: 0,
    REJECTED: 0,
  };

  let totalPlannedSheets = 0;
  let totalActualSheets = 0;
  let totalDefectSheets = 0;
  let onTimeCompleted = 0;

  for (const o of orders) {
    counts[o.status] += 1;
    if (o.status !== "REJECTED") {
      totalPlannedSheets += o.planned_sheets;
    }
    if (o.status === "COMPLETED") {
      totalActualSheets += o.actual_sheets ?? o.planned_sheets;
      totalDefectSheets += o.defect_sheets ?? 0;
      if (
        o.cnc_completed_at &&
        toVietnamDateString(o.cnc_completed_at) <= o.due_date
      ) {
        onTimeCompleted += 1;
      }
    }
  }

  const completedCount = counts.COMPLETED;
  const otdRatePct =
    completedCount > 0 ? Math.round((onTimeCompleted / completedCount) * 100) : 0;
  const defectRatePct =
    totalActualSheets > 0
      ? Number(((totalDefectSheets / totalActualSheets) * 100).toFixed(2))
      : 0;

  const bottlenecks = computeStageBottlenecks(orders);
  const slaBreaches = detectSlaBreaches(orders);
  const forecast = computeInventoryForecast(orders, inventory);
  const { fairKpis, anomalies } = computeFairKpiAndAnomalies(orders, profileMap);

  return {
    periodLabel,
    generatedAt: new Date().toISOString(),
    totals: {
      ordersCount: orders.length,
      completedCount,
      rejectedCount: counts.REJECTED,
      pendingAccountantCount: counts.PENDING_ACCOUNTANT,
      pendingWarehouseCount: counts.PENDING_WAREHOUSE,
      pendingCncCount: counts.PENDING_CNC,
      otdRatePct,
      totalPlannedSheets,
      totalActualSheets,
      totalDefectSheets,
      defectRatePct,
    },
    bottlenecks,
    slaBreaches: slaBreaches.slice(0, 20),
    inventoryForecast: forecast.map((f) => ({
      pet_code: f.item.pet_code,
      color_name: f.item.color_name,
      thickness_mm: f.item.thickness_mm,
      stock_sheets: f.item.stock_sheets,
      min_stock_sheets: f.item.min_stock_sheets,
      consumed30d: f.consumed30d,
      pendingDemand: f.pendingDemand,
      dailyBurnRate: f.dailyBurnRate,
      daysOfStock: f.daysOfStock,
      recommendedOrderSheets: f.recommendedOrderSheets,
      riskLevel: f.riskLevel,
    })),
    fairKpis,
    anomalies,
    recentOrders: orders.slice(0, 40).map((o) => ({
      order_code: o.order_code,
      project_name: o.project_name,
      pet_code: o.pet_code,
      thickness_mm: o.thickness_mm,
      planned_sheets: o.planned_sheets,
      actual_sheets: o.actual_sheets,
      defect_sheets: o.defect_sheets,
      defect_category: o.defect_category
        ? DEFECT_CATEGORY_LABELS[o.defect_category]
        : "Không có lỗi",
      defect_note: o.defect_note || "",
      status: o.status,
      status_label: STATUS_LABELS[o.status],
      due_date: o.due_date,
      cnc_operator: o.cnc_operator_id
        ? profileMap[o.cnc_operator_id]?.full_name || ""
        : "",
      created_at: o.created_at,
    })),
  };
}

export function buildDeterministicExecutiveReport(
  summary: FactoryContextSummary
): string {
  const { totals, bottlenecks, slaBreaches, inventoryForecast, fairKpis, anomalies } =
    summary;
  const criticalItems = inventoryForecast.filter((i) => i.riskLevel === "CRITICAL");
  const topOperator = fairKpis[0];

  const lines: string[] = [
    `## 📊 BÁO CÁO ĐIỀU HÀNH XƯỞNG PET (${summary.periodLabel})`,
    "",
    "### 1. Tổng quan Hiệu suất & Điểm sáng",
    `- **Tổng số lệnh sản xuất:** ${totals.ordersCount} lệnh (Đã hoàn thành: **${totals.completedCount}**, Bị từ chối: ${totals.rejectedCount}).`,
    `- **Tỷ lệ giao hàng đúng hạn (OTD):** **${
      totals.completedCount > 0 ? `${totals.otdRatePct}%` : "Chưa có đơn hoàn thành"
    }**.`,
    `- **Sản lượng tấm PET thực cắt:** **${totals.totalActualSheets} tấm** (Lỗi/hao hụt xưởng: **${totals.totalDefectSheets} tấm** — tỷ lệ **${totals.defectRatePct}%** | Chuẩn KPI xưởng CVN: **< 3%**, mục tiêu KPI-A **≥ 30 tấm/ngày**).`,
    topOperator
      ? `- **Nhân sự CNC tiêu biểu:** **${topOperator.name}** đạt **${topOperator.fairScore}/100 điểm** (${topOperator.ordersCompleted} đơn, ${topOperator.totalSheets} tấm, lỗi cá nhân ${topOperator.personalDefectRatePct}% — ${topOperator.tier}).`
      : "- **Nhân sự CNC:** Chưa có dữ liệu hoàn thành trong kỳ.",
    "",
    "### 2. Điểm nghẽn quy trình & Cảnh báo SLA",
    `- **Khâu chậm nhất trung bình:** **${bottlenecks.bottleneckStage}** (${bottlenecks.bottleneckHours} giờ).`,
    `- **Thời gian trung bình từng khâu:** Kế toán duyệt (${bottlenecks.accountantAvgHours}h) → Thủ kho giao (${bottlenecks.warehouseAvgHours}h) → Chờ CNC nhận (${bottlenecks.cncQueueAvgHours}h) → Cắt CNC (${bottlenecks.cncCutAvgHours}h).`,
    slaBreaches.length > 0
      ? `- **Đang có ${slaBreaches.length} cảnh báo SLA cần xử lý ngay:**\n${slaBreaches
          .slice(0, 5)
          .map((b) => `  - **${b.orderCode}** (${b.targetRole}): ${b.message}`)
          .join("\n")}`
      : "- Không ghi nhận lệnh nào bị kẹt quá ngưỡng SLA.",
    "",
    "### 3. Truy vết Nguyên nhân Lỗi & Công bằng Nhân sự",
    anomalies.length > 0
      ? anomalies
          .map((a) => `- **${a.title}:** ${a.detail} *(Đơn liên quan: ${a.affectedOrders.join(", ")})*`)
          .join("\n")
      : "- Không phát hiện bất thường hệ thống về lô vật tư hay máy móc.",
    "",
    "### 4. Dự báo Tồn kho & Đề xuất Nhập hàng PET",
    criticalItems.length > 0
      ? criticalItems
          .map(
            (c) =>
              `- **${c.pet_code} (${c.thickness_mm}mm):** Tồn ${c.stock_sheets} tấm (tiêu thụ ${c.dailyBurnRate} tấm/ngày${
                c.daysOfStock !== null ? `, còn đủ ~${c.daysOfStock} ngày` : ""
              }) → **Gợi ý nhập thêm ${c.recommendedOrderSheets} tấm**.`
          )
          .join("\n")
      : "- Tất cả mã tấm PET hiện ở mức tồn kho an toàn.",
    "",
    "### 5. Hành động ưu tiên tuần tới",
    "- Rà soát các lệnh đang vượt ngưỡng SLA và nhắc bộ phận phụ trách qua Telegram.",
    criticalItems.length > 0
      ? `- Lập phiếu mua bổ sung ngay cho ${criticalItems.map((c) => c.pet_code).join(", ")}.`
      : "- Duy trì kiểm kê định kỳ tuần 1 lần trên tab Tồn kho PET.",
    topOperator
      ? `- Xem xét ghi nhận/khen thưởng nhân sự đạt điểm công bằng cao (${topOperator.name}).`
      : "- Khuyến khích thợ CNC bấm xác nhận nhận hàng & hoàn thành đúng thao tác để tích lũy dữ liệu KPI.",
  ];

  return lines.join("\n");
}
