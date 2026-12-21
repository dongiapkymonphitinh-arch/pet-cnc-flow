import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { safeParseGeminiJson } from "@/lib/ai/gemini";
import { runMultiAiText } from "@/lib/ai/multiAi";

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "SALE", "SITE_SUPERVISOR"],
      "Bạn không có quyền sử dụng AI tách đơn Pipeline."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      rawText?: string;
    };
    const rawText = (body.rawText ?? "").trim();
    if (!rawText || rawText.length < 8) {
      return NextResponse.json(
        { error: "Hãy dán tin nhắn Zalo / yêu cầu khách hàng (ít nhất 8 ký tự)." },
        { status: 400 }
      );
    }

    const systemInstruction = `Bạn là Kỹ sư QS & Điều phối của xưởng tiêu âm CVN Acoustics.
Nhiệm vụ: Đọc tin nhắn Zalo/Email khách hàng gửi và bóc tách chính xác thành JSON duy nhất (KHÔNG giải thích ngoài JSON, KHÔNG bọc markdown).
Quy tắc chuẩn hóa mã PET CVN: BSxxx, CVBPxx, CVBxx, CVPxx, PET-xx (viết HOA, bỏ khoảng trắng thừa).
Độ dày chỉ nhận một trong các số: 9, 12, 18, 27 (mặc định 9 nếu không nêu).
Định dạng JSON bắt buộc:
{
  "projectName": "Tên công trình / hạng mục ngắn gọn",
  "customerName": "Tên khách hàng hoặc công ty (rỗng nếu không có)",
  "customerPhone": "Số điện thoại (chỉ số, rỗng nếu không có)",
  "siteAddress": "Địa chỉ công trình (rỗng nếu không có)",
  "petCodeHint": "Mã PET chuẩn hóa viết hoa (rỗng nếu không có)",
  "thicknessMm": 9,
  "areaM2": 0,
  "valueBeforeVat": 0,
  "targetDate": "YYYY-MM-DD hoặc chuỗi rỗng",
  "itemSummary": "Tóm tắt ngắn gọn hạng mục thi công / yêu cầu kỹ thuật",
  "missingHints": ["Danh sách 1-3 thông tin quan trọng Sale cần hỏi thêm khách nếu thiếu (VD: cao độ lắp đặt, tình trạng tường, tiến độ...)"]
}`;

    const aiResult = await runMultiAiText({
      mode: "FAST",
      systemInstruction,
      messages: [{ role: "user", content: rawText.slice(0, 4000) }],
      temperature: 0.1,
    });

    const parsed = safeParseGeminiJson<Record<string, unknown>>(aiResult.text);

    const rawThick = Number(parsed.thicknessMm ?? 9);
    const thicknessMm = [9, 12, 18, 27].includes(rawThick) ? rawThick : 9;

    return NextResponse.json({
      ok: true,
      engineLabel: aiResult.engineLabel,
      data: {
        projectName: String(parsed.projectName ?? "").trim(),
        customerName: String(parsed.customerName ?? "").trim(),
        customerPhone: String(parsed.customerPhone ?? "").trim(),
        siteAddress: String(parsed.siteAddress ?? "").trim(),
        petCodeHint: String(parsed.petCodeHint ?? "")
          .trim()
          .toUpperCase(),
        thicknessMm,
        areaM2: Math.max(0, Number(parsed.areaM2 ?? 0) || 0),
        valueBeforeVat: Math.max(0, Math.round(Number(parsed.valueBeforeVat ?? 0) || 0)),
        targetDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.targetDate ?? ""))
          ? String(parsed.targetDate)
          : "",
        itemSummary: String(parsed.itemSummary ?? "").trim(),
        missingHints: Array.isArray(parsed.missingHints)
          ? parsed.missingHints.map((x) => String(x)).filter(Boolean).slice(0, 4)
          : [],
      },
    });
  } catch (err) {
    console.error("parse-pipeline error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "AI không tách được tin nhắn lúc này.",
      },
      { status: 500 }
    );
  }
}
