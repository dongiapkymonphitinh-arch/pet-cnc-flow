import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TelegramNotifyPayload } from "@/lib/telegram";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildTelegramMessage(body: TelegramNotifyPayload): string {
  const code = escapeHtml(body.orderCode);
  const project = escapeHtml(body.projectName);
  const pet = `${escapeHtml(body.petCode)} (${body.thicknessMm}mm)`;
  const actor = escapeHtml(body.actorName);
  const note = body.note ? `\n📝 <b>Ghi chú:</b> ${escapeHtml(body.note)}` : "";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const linkLine = appUrl
    ? `\n🔗 <a href="${escapeHtml(appUrl)}">Mở PET-CNC Flow</a>`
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
        `\n👉 <i>@Quản lý kiểm tra và chỉnh sửa lại lệnh.</i>` +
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
        `👉 <i>@Kế toán @Quản lý kiểm tra số liệu & xuất MISA.</i>` +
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
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
    const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
    const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();

    if (!enabled || !token || !chatId) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Telegram chưa bật hoặc chưa cấu hình token/chat_id.",
      });
    }

    const payload = (await request.json()) as TelegramNotifyPayload;
    const text = buildTelegramMessage(payload);

    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });

    if (!tgRes.ok) {
      const errText = await tgRes.text();
      return NextResponse.json(
        { ok: false, error: errText },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
