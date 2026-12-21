import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { sendPushToRoles } from "@/lib/push/serverPush";
import type { TelegramNotifyPayload } from "@/lib/telegram";
import type { TelegramEventType, UserRole } from "@/lib/types";

const VALID_ROLES: UserRole[] = [
  "MANAGER",
  "QS",
  "ACCOUNTANT",
  "WAREHOUSE",
  "CNC",
  "GM",
  "SALE",
  "SITE_SUPERVISOR",
];

// Phân quyền chặt chẽ: vai trò nào được phép phát sự kiện thông báo nào (GM luôn read-only)
const EVENT_ALLOWED_ROLES: Record<TelegramEventType, UserRole[]> = {
  ORDER_CREATED: ["MANAGER", "QS"],
  ORDER_RESUBMITTED: ["MANAGER", "QS"],
  ORDER_APPROVED: ["ACCOUNTANT"],
  ORDER_REJECTED: ["ACCOUNTANT"],
  WAREHOUSE_HANDOVER: ["WAREHOUSE"],
  CNC_RECEIVED: ["CNC"],
  CNC_COMPLETED: ["CNC"],
  REMINDER: ["MANAGER", "ACCOUNTANT", "QS"],
};

function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildWebPushContent(body: TelegramNotifyPayload): {
  roles: UserRole[];
  title: string;
  message: string;
  url: string;
} {
  const spec = `${body.petCode} (${body.thicknessMm}mm) — ${body.plannedSheets} tấm`;

  switch (body.event) {
    case "ORDER_CREATED":
      return {
        roles: ["ACCOUNTANT"],
        title: `Lệnh mới chờ duyệt: ${body.orderCode}`,
        message: `${body.projectName} | ${spec} (Lập bởi ${body.actorName})`,
        url: "/",
      };
    case "ORDER_RESUBMITTED":
      return {
        roles: ["ACCOUNTANT"],
        title: `Gửi duyệt lại: ${body.orderCode}`,
        message: `${body.projectName} | ${spec}`,
        url: "/",
      };
    case "ORDER_APPROVED":
      return {
        roles: ["WAREHOUSE"],
        title: `Xuất kho giao CNC: ${body.orderCode}`,
        message: `Soạn ${spec} cho ${body.projectName} (KT ${body.actorName} đã duyệt)`,
        url: "/",
      };
    case "ORDER_REJECTED":
      return {
        roles: ["MANAGER", "QS"],
        title: `Lệnh bị từ chối: ${body.orderCode}`,
        message: `${body.projectName}${body.note ? ` — Lý do: ${body.note}` : ""}`,
        url: "/",
      };
    case "WAREHOUSE_HANDOVER":
      return {
        roles: ["CNC"],
        title: `Kho đã giao hàng cho CNC: ${body.orderCode}`,
        message: `Đã giao ${spec} (${body.projectName}). Bấm xác nhận nhận vật tư để cắt.`,
        url: "/",
      };
    case "CNC_RECEIVED":
      return {
        roles: ["MANAGER", "QS"],
        title: `CNC đã nhận PET & bắt đầu cắt: ${body.orderCode}`,
        message: `${body.actorName} đã nhận đủ ${spec}`,
        url: "/orders",
      };
    case "CNC_COMPLETED":
      return {
        roles: ["ACCOUNTANT", "MANAGER", "QS", "WAREHOUSE", "GM"],
        title: `Hoàn thành cắt CNC: ${body.orderCode}`,
        message: `${body.projectName} | Thực dùng: ${
          body.actualSheets ?? body.plannedSheets
        } tấm, Lỗi: ${body.defectSheets ?? 0} tấm`,
        url: "/",
      };
    case "REMINDER": {
      const safeTargets = (body.targetRoles ?? []).filter((r): r is UserRole =>
        VALID_ROLES.includes(r)
      );
      return {
        roles:
          safeTargets.length > 0
            ? safeTargets
            : ["ACCOUNTANT", "WAREHOUSE", "CNC"],
        title: `Nhắc xử lý lệnh: ${body.orderCode}`,
        message: `${body.projectName} | ${spec}${
          body.note ? ` — ${body.note}` : ""
        }`,
        url: "/",
      };
    }
    default:
      return {
        roles: ["MANAGER"],
        title: `Cập nhật lệnh ${body.orderCode}`,
        message: body.projectName,
        url: "/",
      };
  }
}

function buildTelegramMessage(body: TelegramNotifyPayload): string {
  const code = escapeHtml(body.orderCode);
  const project = escapeHtml(body.projectName);
  const pet = `${escapeHtml(body.petCode)} (${body.thicknessMm}mm)`;
  const actor = escapeHtml(body.actorName);
  const note = body.note ? `\n📝 <b>Ghi chú:</b> ${escapeHtml(body.note)}` : "";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const linkLine = appUrl
    ? `\n🔗 <a href="${escapeHtml(appUrl)}">Mở CVN Flow</a>`
    : "";

  switch (body.event) {
    case "ORDER_CREATED":
      return (
        `🆕 <b>LỆNH SẢN XUẤT MỚI: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Vật tư: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Người lập: ${actor}\n` +
        `👉 <i>@Kế toán kiểm tra hợp đồng & duyệt xuất kho.</i>` +
        note +
        linkLine
      );
    case "ORDER_RESUBMITTED":
      return (
        `🔄 <b>CẬP NHẬT & GỬI DUYỆT LẠI: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Vật tư: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Người sửa: ${actor}\n` +
        `👉 <i>@Kế toán vui lòng duyệt lại lệnh.</i>` +
        note +
        linkLine
      );
    case "ORDER_APPROVED":
      return (
        `✅ <b>KẾ TOÁN ĐÃ DUYỆT XUẤT KHO: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Soạn xuất: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Kế toán duyệt: ${actor}\n` +
        `👉 <i>@Thủ kho xuất tấm giao ra máy CNC.</i>` +
        note +
        linkLine
      );
    case "ORDER_REJECTED":
      return (
        `❌ <b>LỆNH BỊ TỪ CHỐI: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `👤 Kế toán: ${actor}` +
        note +
        `\n👉 <i>@Quản lý @QS kiểm tra và chỉnh sửa lại lệnh.</i>` +
        linkLine
      );
    case "WAREHOUSE_HANDOVER":
      return (
        `📦 <b>THỦ KHO ĐÃ GIAO HÀNG CHO CNC: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Đã giao: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Thủ kho: ${actor}\n` +
        `👉 <i>@Vận hành CNC xác nhận nhận vật tư & mở file CAD cắt.</i>` +
        note +
        linkLine
      );
    case "CNC_RECEIVED":
      return (
        `⚙️ <b>CNC ĐÃ NHẬN ĐỦ VẬT TƯ & BẮT ĐẦU CẮT: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Vật tư: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Thợ CNC: ${actor}` +
        note +
        linkLine
      );
    case "CNC_COMPLETED":
      return (
        `🏁 <b>HOÀN THÀNH CẮT CNC: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Vật tư: ${pet}\n` +
        `📊 Kế hoạch: <b>${body.plannedSheets}</b> | Thực dùng: <b>${
          body.actualSheets ?? body.plannedSheets
        }</b> | Lỗi: <b>${body.defectSheets ?? 0}</b>\n` +
        `👤 Thợ CNC: ${actor}\n` +
        `👉 <i>@Kế toán @Quản lý @QS kiểm tra số liệu & xuất MISA.</i>` +
        note +
        linkLine
      );
    case "REMINDER":
      return (
        `⏰ <b>NHẮC TIẾN ĐỘ LỆNH: ${code}</b>\n` +
        `🏗 Công trình: ${project}\n` +
        `🧱 Vật tư: ${pet} — <b>${body.plannedSheets} tấm</b>\n` +
        `👤 Người nhắc: ${actor}` +
        note +
        linkLine
      );
    default:
      return `📌 Cập nhật lệnh ${code} (${project}) bởi ${actor}.`;
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile();
    if (!auth.ok) return auth.response;

    const raw = (await request.json().catch(() => null)) as Partial<TelegramNotifyPayload> | null;
    if (!raw || typeof raw !== "object" || !raw.event) {
      return NextResponse.json({ error: "Dữ liệu thông báo không hợp lệ." }, { status: 400 });
    }

    const allowedRoles = EVENT_ALLOWED_ROLES[raw.event as TelegramEventType];
    if (!allowedRoles) {
      return NextResponse.json({ error: "Loại sự kiện không hợp lệ." }, { status: 400 });
    }

    if (!allowedRoles.includes(auth.profile.role)) {
      return NextResponse.json(
        { error: "Vai trò hiện tại không có quyền phát thông báo sự kiện này." },
        { status: 403 }
      );
    }

    // Luôn lấy tên người thao tác từ DB profile (không tin tưởng actorName từ client)
    const payload: TelegramNotifyPayload = {
      event: raw.event as TelegramEventType,
      orderCode: String(raw.orderCode ?? "").trim().slice(0, 80) || "LSX",
      projectName: String(raw.projectName ?? "").trim().slice(0, 160),
      petCode: String(raw.petCode ?? "").trim().slice(0, 120),
      thicknessMm: Math.max(1, Math.round(Number(raw.thicknessMm) || 9)),
      plannedSheets: Math.max(0, Math.round(Number(raw.plannedSheets) || 0)),
      actualSheets:
        raw.actualSheets !== undefined && raw.actualSheets !== null
          ? Math.max(0, Math.round(Number(raw.actualSheets) || 0))
          : null,
      defectSheets:
        raw.defectSheets !== undefined
          ? Math.max(0, Math.round(Number(raw.defectSheets) || 0))
          : 0,
      actorName: auth.profile.full_name,
      note: raw.note ? String(raw.note).trim().slice(0, 400) : null,
      targetRoles: Array.isArray(raw.targetRoles) ? raw.targetRoles : undefined,
    };

    // 1. Gửi Web Push độc lập (lỗi Push không làm sập Telegram)
    let pushResult: { sent: number; failed: number; skipped?: boolean } = {
      sent: 0,
      failed: 0,
    };
    try {
      const pushSpec = buildWebPushContent(payload);
      pushResult = await sendPushToRoles({
        roles: pushSpec.roles,
        title: pushSpec.title,
        body: pushSpec.message,
        url: pushSpec.url,
        tag: `order-${payload.orderCode}-${payload.event}`,
      });
    } catch (pushErr) {
      console.error("Web Push dispatch failed:", pushErr);
    }

    // 2. Gửi thêm Telegram nếu xưởng có bật
    const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
    const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
    const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();

    if (!enabled || !token || !chatId) {
      return NextResponse.json({
        ok: true,
        push: pushResult,
        telegramSkipped: true,
      });
    }

    const text = buildTelegramMessage(payload);
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });

    if (!tgRes.ok) {
      const errText = await tgRes.text();
      console.error("Telegram API error:", tgRes.status, errText.slice(0, 300));
      return NextResponse.json(
        { ok: true, push: pushResult, telegramSent: false },
        { status: 200 }
      );
    }

    return NextResponse.json({ ok: true, push: pushResult, telegramSent: true });
  } catch (err) {
    console.error("/api/telegram error:", err);
    return NextResponse.json(
      { ok: false, error: "Không thể gửi thông báo." },
      { status: 500 }
    );
  }
}
