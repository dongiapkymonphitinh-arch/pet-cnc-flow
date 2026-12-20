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

export async function notifyTelegram(payload: TelegramNotifyPayload): Promise<boolean> {
  try {
    const res = await fetch("/api/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.warn("notifyTelegram non-2xx:", res.status, payload.event);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("notifyTelegram error:", err);
    return false;
  }
}
