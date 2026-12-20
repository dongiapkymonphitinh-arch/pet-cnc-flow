export type UserRole =
  | "MANAGER"
  | "ACCOUNTANT"
  | "WAREHOUSE"
  | "CNC"
  | "GM"
  | "QS";

export type OrderStatus =
  | "PENDING_ACCOUNTANT"
  | "PENDING_WAREHOUSE"
  | "PENDING_CNC"
  | "COMPLETED"
  | "REJECTED";

export type PaymentStatus =
  | "UNPAID"
  | "DEPOSIT_PAID"
  | "PAID"
  | "APPROVED_EXCEPTION";

export type DefectCategory =
  | "NONE"
  | "PERSONAL_CNC"
  | "PERSONAL_TECH"
  | "PERSONAL_WAREHOUSE"
  | "SYSTEM_MACHINE"
  | "MATERIAL_DEFECT"
  | "OTHER";

export type InventoryTxType =
  | "IMPORT"
  | "MANUAL_ADJUST"
  | "ORDER_APPROVE"
  | "CNC_RECONCILE";

export type TelegramEventType =
  | "ORDER_CREATED"
  | "ORDER_RESUBMITTED"
  | "ORDER_APPROVED"
  | "ORDER_REJECTED"
  | "WAREHOUSE_HANDOVER"
  | "CNC_RECEIVED"
  | "CNC_COMPLETED"
  | "REMINDER";

export type QsProjectStatus =
  | "DRAFT"
  | "QUOTED"
  | "APPROVED"
  | "IN_PRODUCTION"
  | "SETTLED"
  | "CANCELLED";

export type QsItemCategory =
  | "PET_PANEL"
  | "CNC_SERVICE"
  | "INSTALLATION"
  | "ACCESSORY"
  | "OTHER";

export type QsPaymentStatus = "PENDING" | "PARTIAL" | "PAID";

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface WarehouseInventory {
  id: string;
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  stock_sheets: number;
  min_stock_sheets: number;
  updated_at: string;
}

export interface AuditLogEntry {
  actor_id?: string | null;
  actor_name: string;
  actor_role: UserRole | string;
  action: string;
  note?: string | null;
  at: string;
}

export interface ProductionOrder {
  id: string;
  order_code: string;
  project_name: string;
  contract_code: string | null;
  payment_status: PaymentStatus;
  contract_verified: boolean;
  qs_project_id?: string | null;

  pet_code: string;
  thickness_mm: number;
  planned_sheets: number;
  actual_sheets: number | null;
  defect_sheets: number;
  defect_category: DefectCategory | null;
  defect_note: string | null;

  cad_link: string | null;
  notes: string | null;
  due_date: string;

  status: OrderStatus;
  reject_reason: string | null;

  created_by: string | null;
  accountant_approved_by: string | null;
  accountant_approved_at: string | null;
  warehouse_confirmed_by: string | null;
  warehouse_confirmed_at: string | null;
  warehouse_photo_url: string | null;
  cnc_operator_id: string | null;
  cnc_received_at: string | null;
  cnc_completed_at: string | null;

  audit_logs: AuditLogEntry[];
  created_at: string;
  updated_at: string;
}

export interface InventoryTransaction {
  id: string;
  pet_code: string;
  thickness_mm: number;
  delta_sheets: number;
  balance_after: number;
  tx_type: InventoryTxType;
  order_id: string | null;
  order_code: string | null;
  note: string | null;
  actor_id: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface QsProject {
  id: string;
  quote_code: string;
  project_name: string;
  customer_name: string;
  customer_phone: string;
  site_address: string;
  contract_code: string;
  status: QsProjectStatus;
  sheet_area_m2: number;
  default_waste_pct: number;
  vat_pct: number;
  discount_amount: number;
  total_cost_estimate: number;
  total_revenue_before_vat: number;
  total_revenue_after_vat: number;
  expected_delivery_date: string | null;
  notes: string;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface QsBoqItem {
  id: string;
  project_id: string;
  sort_order: number;
  item_name: string;
  category: QsItemCategory;
  pet_code: string;
  color_name: string;
  thickness_mm: number | null;
  area_m2: number;
  waste_pct: number;
  estimated_sheets: number;
  unit: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  note: string;
  created_at?: string;
}

export interface QsPayment {
  id: string;
  project_id: string;
  milestone_name: string;
  planned_amount: number;
  paid_amount: number;
  due_date: string | null;
  paid_at: string | null;
  payment_method: string;
  status: QsPaymentStatus;
  note: string;
  recorded_by: string | null;
  created_at?: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  MANAGER: "Quản lý / Kỹ thuật",
  QS: "Kỹ sư QS / Dự toán",
  ACCOUNTANT: "Kế toán",
  WAREHOUSE: "Thủ kho",
  CNC: "Vận hành CNC",
  GM: "Ban Giám Đốc",
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  MANAGER: "bg-blue-50 text-blue-700 border-blue-200",
  QS: "bg-indigo-50 text-indigo-700 border-indigo-200",
  ACCOUNTANT: "bg-violet-50 text-violet-700 border-violet-200",
  WAREHOUSE: "bg-amber-50 text-amber-800 border-amber-200",
  CNC: "bg-emerald-50 text-emerald-700 border-emerald-200",
  GM: "bg-slate-900 text-white border-slate-900",
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "Chờ Kế toán duyệt",
  PENDING_WAREHOUSE: "Chờ Thủ kho xuất",
  PENDING_CNC: "Chờ / Đang cắt CNC",
  COMPLETED: "Đã hoàn thành",
  REJECTED: "Bị từ chối",
};

export const STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "bg-violet-50 text-violet-700 border-violet-200",
  PENDING_WAREHOUSE: "bg-amber-50 text-amber-800 border-amber-200",
  PENDING_CNC: "bg-sky-50 text-sky-700 border-sky-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
};

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  UNPAID: "Chưa thanh toán",
  DEPOSIT_PAID: "Đã tạm ứng",
  PAID: "Đã thanh toán đủ",
  APPROVED_EXCEPTION: "Ngoại lệ (Sếp duyệt)",
};

export const PAYMENT_BADGE_CLASSES: Record<PaymentStatus, string> = {
  UNPAID: "bg-rose-50 text-rose-700 border-rose-200",
  DEPOSIT_PAID: "bg-amber-50 text-amber-800 border-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  APPROVED_EXCEPTION: "bg-indigo-50 text-indigo-700 border-indigo-200",
};

export const QS_STATUS_LABELS: Record<QsProjectStatus, string> = {
  DRAFT: "Đang bóc tách",
  QUOTED: "Đã gửi báo giá",
  APPROVED: "Đã chốt hợp đồng",
  IN_PRODUCTION: "Đang sản xuất",
  SETTLED: "Đã quyết toán",
  CANCELLED: "Đã hủy",
};

export const QS_STATUS_BADGE_CLASSES: Record<QsProjectStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-700 border-slate-200",
  QUOTED: "bg-blue-50 text-blue-700 border-blue-200",
  APPROVED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  IN_PRODUCTION: "bg-amber-50 text-amber-800 border-amber-200",
  SETTLED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 border-rose-200",
};

export const QS_CATEGORY_LABELS: Record<QsItemCategory, string> = {
  PET_PANEL: "Tấm tiêu âm PET",
  CNC_SERVICE: "Gia công cắt CNC",
  INSTALLATION: "Thi công lắp đặt",
  ACCESSORY: "Phụ kiện (Keo/Nẹp/Khung)",
  OTHER: "Hạng mục khác",
};

export const QS_PAYMENT_LABELS: Record<QsPaymentStatus, string> = {
  PENDING: "Chưa thu",
  PARTIAL: "Thu 1 phần",
  PAID: "Đã thu đủ",
};

export const DEFECT_CATEGORY_LABELS: Record<DefectCategory, string> = {
  NONE: "Không có lỗi",
  PERSONAL_CNC: "Lỗi thao tác CNC (Cá nhân)",
  PERSONAL_TECH: "Lỗi file CAD/DXF (Kỹ thuật)",
  PERSONAL_WAREHOUSE: "Lỗi bốc xếp / cấp phát (Kho)",
  SYSTEM_MACHINE: "Lỗi máy CNC / dao cắt / điện (Hệ thống)",
  MATERIAL_DEFECT: "Lỗi tấm PET từ NCC (Vật tư)",
  OTHER: "Nguyên nhân khác",
};

export const DEFECT_GROUP_MAP: Record<DefectCategory, string> = {
  NONE: "Không lỗi",
  PERSONAL_CNC: "Lỗi cá nhân",
  PERSONAL_TECH: "Lỗi cá nhân",
  PERSONAL_WAREHOUSE: "Lỗi cá nhân",
  SYSTEM_MACHINE: "Lỗi hệ thống",
  MATERIAL_DEFECT: "Lỗi vật tư NCC",
  OTHER: "Khác",
};

export const TX_TYPE_LABELS: Record<InventoryTxType, string> = {
  IMPORT: "Nhập kho mới",
  MANUAL_ADJUST: "Điều chỉnh kiểm kê",
  ORDER_APPROVE: "Xuất kho theo LSX",
  CNC_RECONCILE: "Cân đối sau cắt CNC",
};

export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";

export function toVietnamDateString(
  isoOrDate: string | Date | null | undefined
): string {
  if (!isoOrDate) return "";
  if (typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    return isoOrDate;
  }
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function getTodayDateVN(): string {
  return toVietnamDateString(new Date());
}

export function getVietnamMonthStart(): string {
  const today = getTodayDateVN();
  return `${today.slice(0, 8)}01`;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  const val = (raw ?? "").trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function safeExternalUrl(raw: string | null | undefined): string | null {
  const val = (raw ?? "").trim();
  return isSafeHttpUrl(val) ? val : null;
}

export function formatDateVN(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "—";
  const d =
    /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
      ? new Date(`${isoOrDate}T00:00:00+07:00`)
      : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatDateTimeVN(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

export function formatVnd(amount: number | null | undefined): string {
  const raw = Number(amount ?? 0);
  const num = Number.isFinite(raw) ? raw : 0;
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(num);
}

export function isOrderOverdue(
  order: Pick<ProductionOrder, "due_date" | "status">
): boolean {
  if (order.status === "COMPLETED" || order.status === "REJECTED") return false;
  if (!order.due_date) return false;
  const todayStr = getTodayDateVN();
  return order.due_date < todayStr;
}
