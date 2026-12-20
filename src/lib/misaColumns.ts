import {
  DEFECT_CATEGORY_LABELS,
  DEFECT_GROUP_MAP,
  PAYMENT_LABELS,
  STATUS_LABELS,
  VN_TIMEZONE,
  getTodayDateVN,
  toVietnamDateString,
  type ProductionOrder,
  type Profile,
} from "./types";

export interface MisaColumnDef {
  key: string;
  header: string;
  sampleValue: string;
  getValue: (order: ProductionOrder, profileMap: Record<string, Profile>) => string | number;
}

function formatIsoToDdMmYyyy(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

/**
 * CẤU HÌNH CỘT XUẤT CHUẨN NHẬP KHẨU MISA
 * Khi có file mẫu Excel thật từ Kế toán, chỉ cần chỉnh sửa thứ tự/tên cột trong mảng MISA_COLUMNS bên dưới.
 */
export const MISA_COLUMNS: MisaColumnDef[] = [
  {
    key: "accounting_date",
    header: "Ngày hạch toán (*)",
    sampleValue: "11/12/2026",
    getValue: (o) =>
      formatIsoToDdMmYyyy(
        o.cnc_completed_at || o.accountant_approved_at || o.created_at
      ),
  },
  {
    key: "voucher_date",
    header: "Ngày chứng từ (*)",
    sampleValue: "11/12/2026",
    getValue: (o) =>
      formatIsoToDdMmYyyy(o.accountant_approved_at || o.created_at),
  },
  {
    key: "voucher_no",
    header: "Số chứng từ (*)",
    sampleValue: "LSX-2612-001",
    getValue: (o) => o.order_code,
  },
  {
    key: "description",
    header: "Diễn giải",
    sampleValue: "Xuất tấm PET gia công CNC công trình Văn phòng ABC",
    getValue: (o) =>
      `Xuất tấm ${o.pet_code} (${o.thickness_mm}mm) - ${o.project_name}${
        o.contract_code ? ` (HĐ: ${o.contract_code})` : ""
      }`,
  },
  {
    key: "material_code",
    header: "Mã vật tư (*)",
    sampleValue: "PET-01",
    getValue: (o) => o.pet_code,
  },
  {
    key: "thickness_mm",
    header: "Độ dày (mm)",
    sampleValue: "12",
    getValue: (o) => o.thickness_mm,
  },
  {
    key: "planned_sheets",
    header: "Số lượng kế hoạch",
    sampleValue: "20",
    getValue: (o) => o.planned_sheets,
  },
  {
    key: "actual_sheets",
    header: "Số lượng thực xuất (*)",
    sampleValue: "20",
    getValue: (o) => {
      if (o.status === "PENDING_ACCOUNTANT" || o.status === "REJECTED") return 0;
      return o.actual_sheets ?? o.planned_sheets;
    },
  },
  {
    key: "defect_sheets",
    header: "Số lượng lỗi/hao hụt",
    sampleValue: "1",
    getValue: (o) => o.defect_sheets ?? 0,
  },
  {
    key: "order_status",
    header: "Trạng thái lệnh",
    sampleValue: "Đã hoàn thành",
    getValue: (o) => STATUS_LABELS[o.status],
  },
  {
    key: "contract_code",
    header: "Số hợp đồng",
    sampleValue: "HD-2026/128",
    getValue: (o) => o.contract_code || "",
  },
  {
    key: "payment_status",
    header: "Thanh toán hợp đồng",
    sampleValue: "Đã tạm ứng",
    getValue: (o) => PAYMENT_LABELS[o.payment_status],
  },
  {
    key: "cnc_operator",
    header: "Người vận hành CNC",
    sampleValue: "Nguyễn Văn Thợ",
    getValue: (o, map) =>
      o.cnc_operator_id ? map[o.cnc_operator_id]?.full_name || "" : "",
  },
];

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return String(value);
  let str = String(value);
  // Chống CSV / Excel Formula Injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportOrdersToMisaCsv(
  orders: ProductionOrder[],
  profileMap: Record<string, Profile>,
  filename?: string
) {
  const headers = MISA_COLUMNS.map((c) => escapeCsvCell(c.header)).join(",");
  const rows = orders.map((order) =>
    MISA_COLUMNS.map((c) => escapeCsvCell(c.getValue(order, profileMap))).join(",")
  );
  const csvBody = [headers, ...rows].join("\r\n");
  // UTF-8 BOM (\uFEFF) giúp Excel tiếng Việt mở lên không bị lỗi font
  const utf8BomContent = "\uFEFF" + csvBody;
  const dateTag = getTodayDateVN();
  triggerFileDownload(
    utf8BomContent,
    filename || `MISA_PhieuXuatKho_PET_${dateTag}.csv`,
    "text/csv;charset=utf-8;"
  );
}

export function downloadMisaTemplateCsv() {
  const headers = MISA_COLUMNS.map((c) => escapeCsvCell(c.header)).join(",");
  const sampleRow1 = MISA_COLUMNS.map((c) => escapeCsvCell(c.sampleValue)).join(",");
  const sampleRow2 = MISA_COLUMNS.map((c) => {
    if (c.key === "voucher_no") return escapeCsvCell("LSX-2612-002");
    if (c.key === "material_code") return escapeCsvCell("PET-03");
    if (c.key === "planned_sheets") return escapeCsvCell("15");
    if (c.key === "actual_sheets") return escapeCsvCell("14");
    if (c.key === "defect_sheets") return escapeCsvCell("0");
    return escapeCsvCell(c.sampleValue);
  }).join(",");

  const utf8BomContent = "\uFEFF" + [headers, sampleRow1, sampleRow2].join("\r\n");
  triggerFileDownload(
    utf8BomContent,
    "MAU_COT_NHAP_KHAU_MISA_PET_CNC.csv",
    "text/csv;charset=utf-8;"
  );
}

function diffMinutes(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.round((e - s) / 60000);
}

export function buildAiDatasetRecords(
  orders: ProductionOrder[],
  profileMap: Record<string, Profile>
) {
  return orders.map((o) => {
    const actual = o.actual_sheets ?? null;
    const defect = o.defect_sheets ?? 0;
    const defectRatePct =
      actual && actual > 0 ? Number(((defect / actual) * 100).toFixed(2)) : 0;
    const completedDate = o.cnc_completed_at
      ? toVietnamDateString(o.cnc_completed_at)
      : null;
    const isOnTime =
      o.status === "COMPLETED" && completedDate ? completedDate <= o.due_date : null;

    return {
      order_code: o.order_code,
      project_name: o.project_name,
      contract_code: o.contract_code || "",
      payment_status: o.payment_status,
      contract_verified: o.contract_verified,
      pet_code: o.pet_code,
      thickness_mm: o.thickness_mm,
      planned_sheets: o.planned_sheets,
      actual_sheets: actual,
      good_sheets: actual !== null ? Math.max(actual - defect, 0) : null,
      defect_sheets: defect,
      defect_rate_pct: defectRatePct,
      defect_category: o.defect_category || "NONE",
      defect_category_label: o.defect_category
        ? DEFECT_CATEGORY_LABELS[o.defect_category]
        : "Không có lỗi",
      defect_attribution_group: o.defect_category
        ? DEFECT_GROUP_MAP[o.defect_category]
        : "Không lỗi",
      defect_note: o.defect_note || "",
      status: o.status,
      due_date: o.due_date,
      on_time_delivery: isOnTime,
      manager_name: o.created_by ? profileMap[o.created_by]?.full_name || "" : "",
      accountant_name: o.accountant_approved_by
        ? profileMap[o.accountant_approved_by]?.full_name || ""
        : "",
      warehouse_staff_name: o.warehouse_confirmed_by
        ? profileMap[o.warehouse_confirmed_by]?.full_name || ""
        : "",
      cnc_operator_name: o.cnc_operator_id
        ? profileMap[o.cnc_operator_id]?.full_name || ""
        : "",
      accountant_wait_minutes: diffMinutes(o.created_at, o.accountant_approved_at),
      warehouse_wait_minutes: diffMinutes(
        o.accountant_approved_at,
        o.warehouse_confirmed_at
      ),
      cnc_queue_minutes: diffMinutes(o.warehouse_confirmed_at, o.cnc_received_at),
      cnc_cutting_minutes: diffMinutes(o.cnc_received_at, o.cnc_completed_at),
      total_lead_time_minutes: diffMinutes(o.created_at, o.cnc_completed_at),
      created_at: o.created_at,
      cnc_completed_at: o.cnc_completed_at,
    };
  });
}

export function exportAiDatasetJson(
  orders: ProductionOrder[],
  profileMap: Record<string, Profile>
): boolean {
  if (orders.length === 0) return false;
  const dataset = {
    exported_at: new Date().toISOString(),
    total_orders: orders.length,
    records: buildAiDatasetRecords(orders, profileMap),
  };
  const dateTag = getTodayDateVN();
  triggerFileDownload(
    JSON.stringify(dataset, null, 2),
    `PET_CNC_AI_Dataset_${dateTag}.json`,
    "application/json;charset=utf-8;"
  );
  return true;
}

export function exportAiDatasetCsv(
  orders: ProductionOrder[],
  profileMap: Record<string, Profile>
): boolean {
  const records = buildAiDatasetRecords(orders, profileMap);
  if (records.length === 0) return false;
  const keys = Object.keys(records[0]) as Array<keyof (typeof records)[0]>;
  const headerLine = keys.map((k) => escapeCsvCell(String(k))).join(",");
  const rows = records.map((r) =>
    keys.map((k) => escapeCsvCell(r[k] as string | number | boolean | null)).join(",")
  );
  const dateTag = getTodayDateVN();
  triggerFileDownload(
    "\uFEFF" + [headerLine, ...rows].join("\r\n"),
    `PET_CNC_AI_Dataset_${dateTag}.csv`,
    "text/csv;charset=utf-8;"
  );
  return true;
}
