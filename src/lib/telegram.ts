import type { TelegramEventType, UserRole } from "./types";

export interface TelegramNotifyPayload {
  event: TelegramEventType;
  orderCode: string;
  projectName: string;
  petCode: string;
  thicknessMm: number;
  plannedSheets: number;
  actualSheets?: number | null;
  defectSheets?: number;
  actorName: string;
  note?: string | null;
  targetRoles?: UserRole[];
}

export async function notifyTelegram(payload: TelegramNotifyPayload): Promise<void> {
  try {
    await fetch("/api/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Thông báo chạy nền không làm gián đoạn thao tác sản xuất chính.
  }
}
