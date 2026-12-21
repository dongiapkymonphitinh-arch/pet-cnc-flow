import type {
  ProductionOrder,
  ProjectPipeline,
  WarehouseInventory,
} from "@/lib/types";

export interface OffcutLite {
  id: string;
  pet_code: string;
  thickness_mm: number;
  width_mm: number;
  height_mm: number;
  quantity: number;
  location_note?: string | null;
  status: string;
}

export interface MaterialAtpRow {
  key: string;
  petCode: string;
  thicknessMm: number;
  colorName: string;
  rackLocation: string;
  batchLot: string;
  currentStockSheets: number;
  pendingDeductionSheets: number; // Đơn PENDING_ACCOUNTANT chưa trừ kho
  inWorkshopSheets: number; // Đơn PENDING_WAREHOUSE / PENDING_CNC đã trừ kho
  projectedStockAfterQueue: number;
  shortageSheets: number;
  orderCodes: string[];
  matchingOffcutsCount: number;
  matchingOffcutsAreaM2: number;
  offcutLocations: string[];
  severity: "SHORTAGE" | "TIGHT" | "OK";
}

/**
 * Tính cân đối vật tư thực tế (Material ATP - Available To Promise)
 * kết hợp quét Phôi Dư (Offcuts) để cảnh báo thiếu tấm TRƯỚC KHI CẮT và đề xuất tận dụng phôi dư.
 */
export function computeMaterialAtp(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[],
  offcuts: OffcutLite[] = []
): MaterialAtpRow[] {
  const demandMap = new Map<
    string,
    {
      petCode: string;
      thicknessMm: number;
      pendingDeduction: number;
      inWorkshop: number;
      orderCodes: string[];
    }
  >();

  for (const o of orders) {
    if (o.status === "COMPLETED" || o.status === "REJECTED") continue;
    const pet = o.pet_code.trim().toUpperCase();
    const key = `${pet}__${o.thickness_mm}`;
    const entry = demandMap.get(key) ?? {
      petCode: pet,
      thicknessMm: o.thickness_mm,
      pendingDeduction: 0,
      inWorkshop: 0,
      orderCodes: [],
    };
    if (o.status === "PENDING_ACCOUNTANT") {
      entry.pendingDeduction += o.planned_sheets;
    } else {
      entry.inWorkshop += o.planned_sheets;
    }
    entry.orderCodes.push(o.order_code);
    demandMap.set(key, entry);
  }

  const rows: MaterialAtpRow[] = [];

  for (const [key, d] of demandMap.entries()) {
    const inv = inventory.find(
      (i) =>
        i.pet_code.trim().toUpperCase() === d.petCode &&
        i.thickness_mm === d.thicknessMm
    );
    const currentStock = inv?.stock_sheets ?? 0;
    const projected = currentStock - d.pendingDeduction;
    const shortage = projected < 0 ? Math.abs(projected) : 0;

    // Quét phôi dư khả dụng cùng mã PET & độ dày
    const matchedOffcuts = offcuts.filter(
      (of) =>
        of.status === "AVAILABLE" &&
        of.pet_code.trim().toUpperCase() === d.petCode &&
        of.thickness_mm === d.thicknessMm &&
        of.quantity > 0
    );
    const offcutCount = matchedOffcuts.reduce((s, x) => s + Number(x.quantity || 0), 0);
    const offcutAreaM2 = Number(
      matchedOffcuts
        .reduce(
          (s, x) =>
            s + ((Number(x.width_mm || 0) * Number(x.height_mm || 0)) / 1_000_000) * Number(x.quantity || 0),
          0
        )
        .toFixed(2)
    );
    const offcutLocations = Array.from(
      new Set(
        matchedOffcuts
          .map((x) => (x.location_note || "").trim())
          .filter(Boolean)
      )
    );

    const minStock = inv?.min_stock_sheets ?? 5;
    const severity: MaterialAtpRow["severity"] =
      shortage > 0 ? "SHORTAGE" : projected <= minStock ? "TIGHT" : "OK";

    rows.push({
      key,
      petCode: d.petCode,
      thicknessMm: d.thicknessMm,
      colorName: inv?.color_name || "",
      rackLocation: inv?.rack_location || "",
      batchLot: inv?.batch_lot || "",
      currentStockSheets: currentStock,
      pendingDeductionSheets: d.pendingDeduction,
      inWorkshopSheets: d.inWorkshop,
      projectedStockAfterQueue: projected,
      shortageSheets: shortage,
      orderCodes: d.orderCodes,
      matchingOffcutsCount: offcutCount,
      matchingOffcutsAreaM2: offcutAreaM2,
      offcutLocations,
      severity,
    });
  }

  const orderWeight = { SHORTAGE: 0, TIGHT: 1, OK: 2 };
  return rows.sort(
    (a, b) =>
      orderWeight[a.severity] - orderWeight[b.severity] ||
      b.shortageSheets - a.shortageSheets ||
      b.pendingDeductionSheets - a.pendingDeductionSheets
  );
}

export interface CncBatchGroup {
  batchKey: string;
  thicknessMm: number;
  petCode: string;
  rackLocation: string;
  totalSheets: number;
  estimatedMinutes: number;
  earliestDueDate: string | null;
  orders: ProductionOrder[];
  readyOnMachineCount: number;
  waitingWarehouseCount: number;
}

const MINUTES_PER_SHEET_BY_THICKNESS: Record<number, number> = {
  9: 7,
  12: 9,
  18: 12,
  27: 15,
};

/**
 * Gom nhóm thông minh các lệnh CNC theo (Độ dày + Mã PET) để giảm số lần thay dao / chỉnh cữ bàn máy Amor CNC.
 * Xếp ưu tiên theo hạn giao sớm nhất (EDF) & tính tổng giờ chạy máy dự kiến.
 */
export function computeSmartCncBatches(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[]
): {
  batches: CncBatchGroup[];
  totalSheets: number;
  totalMinutes: number;
  estimatedShiftDays: number;
} {
  const queue = orders.filter(
    (o) => o.status === "PENDING_CNC" || o.status === "PENDING_WAREHOUSE"
  );

  const map = new Map<string, CncBatchGroup>();

  for (const o of queue) {
    const pet = o.pet_code.trim().toUpperCase();
    const batchKey = `${o.thickness_mm}mm__${pet}`;
    const inv = inventory.find(
      (i) =>
        i.pet_code.trim().toUpperCase() === pet &&
        i.thickness_mm === o.thickness_mm
    );
    const existing = map.get(batchKey) ?? {
      batchKey,
      thicknessMm: o.thickness_mm,
      petCode: pet,
      rackLocation: inv?.rack_location || "",
      totalSheets: 0,
      estimatedMinutes: 10, // 10 phút gá phôi & kiểm tra dao ban đầu cho 1 ca gộp
      earliestDueDate: o.due_date || null,
      orders: [],
      readyOnMachineCount: 0,
      waitingWarehouseCount: 0,
    };

    const perSheet = MINUTES_PER_SHEET_BY_THICKNESS[o.thickness_mm] ?? 9;
    existing.totalSheets += o.planned_sheets;
    existing.estimatedMinutes += o.planned_sheets * perSheet;
    existing.orders.push(o);
    if (o.status === "PENDING_CNC") existing.readyOnMachineCount += 1;
    else existing.waitingWarehouseCount += 1;

    if (
      o.due_date &&
      (!existing.earliestDueDate || o.due_date < existing.earliestDueDate)
    ) {
      existing.earliestDueDate = o.due_date;
    }
    map.set(batchKey, existing);
  }

  const batches = Array.from(map.values()).sort((a, b) => {
    if (a.earliestDueDate && b.earliestDueDate) {
      const cmp = a.earliestDueDate.localeCompare(b.earliestDueDate);
      if (cmp !== 0) return cmp;
    } else if (a.earliestDueDate) {
      return -1;
    } else if (b.earliestDueDate) {
      return 1;
    }
    return a.thicknessMm - b.thicknessMm || b.totalSheets - a.totalSheets;
  });

  const totalSheets = batches.reduce((s, b) => s + b.totalSheets, 0);
  const totalMinutes = batches.reduce((s, b) => s + b.estimatedMinutes, 0);
  const estimatedShiftDays = Number((totalMinutes / (8 * 60)).toFixed(1));

  return { batches, totalSheets, totalMinutes, estimatedShiftDays };
}

export interface ParsedBankMatch {
  id: string;
  rawLine: string;
  amountVnd: number;
  txRef: string;
  memo: string;
  matchedProject: ProjectPipeline | null;
  confidence: "HIGH" | "MEDIUM" | "UNMATCHED";
  matchReason: string;
  actionPreview: "UNLOCK_PRODUCTION" | "CLOSE_PAID" | "RECORD_PARTIAL" | "NONE";
}

/**
 * Tự động bóc tách tin nhắn biến động số dư MB Bank (SMS / App MB / Copy sao kê)
 * và đối chiếu khớp với danh sách đơn Pipeline 8 Cổng đang chờ cọc hoặc chờ quyết toán.
 */
export function parseMbBankStatements(
  rawText: string,
  pipelines: ProjectPipeline[]
): ParsedBankMatch[] {
  const openProjects = pipelines.filter((p) => p.current_gate !== "CLOSED_PAID");
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  const results: ParsedBankMatch[] = [];

  lines.forEach((line, idx) => {
    // Tìm số tiền ghi có (+15,000,000 hoặc +15.000.000 VND hoặc 15,000,000VND)
    const plusMatch =
      line.match(/\+\s*([\d.,]+)\s*(?:VND|VNĐ|Đ|D)?/i) ||
      line.match(/(?:GD|TIEN|SO TIEN)[:\s]*\+?([\d.,]{6,})/i);
    if (!plusMatch) return;

    const numericStr = plusMatch[1].replace(/[.,\s]/g, "");
    const amountVnd = Number(numericStr);
    if (!Number.isFinite(amountVnd) || amountVnd < 100_000) return;

    const upper = line.toUpperCase();
    const txMatch = upper.match(/\b(FT\d{8,}|MB\d{6,}|GD\d{6,})\b/);
    const txRef = txMatch ? txMatch[1] : `MB-${Date.now().toString().slice(-6)}-${idx + 1}`;

    const ndMatch = line.match(/(?:ND|NOI DUNG|CONTENT)[:\s]+(.+)$/i);
    const memo = (ndMatch ? ndMatch[1] : line).trim().slice(0, 120);

    // 1) Khớp theo mã đơn DH-xx-xxx (chính xác 100%)
    let matched: ProjectPipeline | null = null;
    let confidence: ParsedBankMatch["confidence"] = "UNMATCHED";
    let matchReason = "Không tìm thấy mã đơn DH-... hoặc số tiền tương ứng";

    for (const p of openProjects) {
      const code = p.project_code.toUpperCase();
      const compactCode = code.replace(/[^A-Z0-9]/g, "");
      const compactLine = upper.replace(/[^A-Z0-9]/g, "");
      if (upper.includes(code) || (compactCode.length >= 5 && compactLine.includes(compactCode))) {
        matched = p;
        confidence = "HIGH";
        matchReason = `Khớp chính xác mã đơn ${p.project_code} trong nội dung CK`;
        break;
      }
    }

    // 2) Nếu không có mã đơn trong ND -> thử khớp duy nhất theo số tiền cọc hoặc công nợ còn lại
    if (!matched) {
      const byAmount = openProjects.filter((p) => {
        const dep = Number(p.deposit_required_vnd || 0);
        const rem = Math.max(
          0,
          Number(p.contract_value_after_vat || 0) - Number(p.paid_amount_vnd || 0)
        );
        return (
          (!p.deposit_confirmed && dep > 0 && Math.abs(dep - amountVnd) <= 5000) ||
          (rem > 0 && Math.abs(rem - amountVnd) <= 5000)
        );
      });
      if (byAmount.length === 1) {
        matched = byAmount[0];
        confidence = "MEDIUM";
        matchReason = `Khớp duy nhất số tiền ${amountVnd.toLocaleString("vi-VN")}đ với đơn ${matched.project_code}`;
      }
    }

    let actionPreview: ParsedBankMatch["actionPreview"] = "NONE";
    if (matched) {
      const newPaid = Number(matched.paid_amount_vnd || 0) + amountVnd;
      const total = Number(matched.contract_value_after_vat || 0);
      if (total > 0 && newPaid >= total) {
        actionPreview = "CLOSE_PAID";
      } else if (
        !matched.deposit_confirmed &&
        (matched.current_gate === "DEPOSIT_LOCK" ||
          matched.current_gate === "SITE_SURVEY" ||
          matched.current_gate === "SALE_INTAKE")
      ) {
        actionPreview = "UNLOCK_PRODUCTION";
      } else {
        actionPreview = "RECORD_PARTIAL";
      }
    }

    results.push({
      id: `bank-${idx}-${amountVnd}`,
      rawLine: line,
      amountVnd,
      txRef,
      memo,
      matchedProject: matched,
      confidence,
      matchReason,
      actionPreview,
    });
  });

  return results;
}
