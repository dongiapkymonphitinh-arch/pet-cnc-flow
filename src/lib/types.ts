export type UserRole = "MANAGER" | "ACCOUNTANT" | "WAREHOUSE" | "CNC" | "GM";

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

export const ROLE_LABELS: Record<UserRole, string> = {
  MANAGER: "Quản lý / Kỹ thuật",
  ACCOUNTANT: "Kế toán",
  WAREHOUSE: "Thủ kho",
  CNC: "Vận hành CNC",
  GM: "Ban Giám Đốc",
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  MANAGER: "bg-blue-100 text-blue-800 border-blue-200",
  ACCOUNTANT: "bg-violet-100 text-violet-800 border-violet-200",
  WAREHOUSE: "bg-amber-100 text-amber-900 border-amber-300",
  CNC: "bg-emerald-100 text-emerald-800 border-emerald-200",
  GM: "bg-slate-800 text-white border-slate-900",
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "Chờ Kế toán duyệt",
  PENDING_WAREHOUSE: "Chờ Thủ kho xuất",
  PENDING_CNC: "Chờ / Đang cắt CNC",
  COMPLETED: "Đã hoàn thành",
  REJECTED: "Bị từ chối",
};

export const STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  PENDING_ACCOUNTANT: "bg-violet-100 text-violet-800 border-violet-300",
  PENDING_WAREHOUSE: "bg-amber-100 text-amber-900 border-amber-300",
  PENDING_CNC: "bg-sky-100 text-sky-900 border-sky-300",
  COMPLETED: "bg-emerald-100 text-emerald-800 border-emerald-300",
  REJECTED: "bg-rose-100 text-rose-800 border-rose-300",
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

export function formatDateVN(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "—";
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat("vi-VN", {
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
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

export function isOrderOverdue(order: Pick<ProductionOrder, "due_date" | "status">): boolean {
  if (order.status === "COMPLETED" || order.status === "REJECTED") return false;
  const todayStr = new Date().toISOString().slice(0, 10);
  return order.due_date < todayStr;
}
