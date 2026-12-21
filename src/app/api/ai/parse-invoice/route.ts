import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import {
  callGemini,
  isGeminiConfigured,
  safeParseGeminiJson,
} from "@/lib/ai/gemini";
import { getTodayDateVN } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["MANAGER", "ACCOUNTANT", "WAREHOUSE"],
      "Chỉ Quản lý, Kế toán hoặc Thủ kho được sử dụng AI đọc phiếu nhập kho."
    );
    if (!auth.ok) return auth.response;

    if (!isGeminiConfigured()) {
      return NextResponse.json(
        { error: "Chưa cấu hình GEMINI_API_KEY cho tính năng đọc ảnh Vision." },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      imageBase64?: string;
      mimeType?: string;
    };

    const rawBase64 = (body.imageBase64 ?? "").trim();
    const mimeType = (body.mimeType ?? "image/jpeg").trim();

    if (!rawBase64 || rawBase64.length < 100) {
      return NextResponse.json(
        { error: "Thiếu ảnh phiếu nhập kho / hóa đơn NCC." },
        { status: 400 }
      );
    }

    // Giới hạn kích thước an toàn (~5MB base64)
    if (rawBase64.length > 7_000_000) {
      return NextResponse.json(
        { error: "Ảnh quá lớn. Vui lòng chụp lại hoặc chọn ảnh nhỏ hơn 5MB." },
        { status: 400 }
      );
    }

    const todayLot = `LOT-${getTodayDateVN().replace(/-/g, "").slice(2)}`;

    const systemInstruction = `Bạn là Thủ kho & Kế toán vật tư chuyên nghiệp của xưởng tiêu âm PET CVN Acoustics.
Nhiệm vụ: Đọc ảnh Phiếu giao hàng / Phiếu nhập kho / Hóa đơn nhà cung cấp tấm tiêu âm PET (khổ 1220x2440mm) và bóc tách chính xác thành JSON duy nhất (KHÔNG giải thích ngoài JSON).
Quy tắc chuẩn hóa mã PET CVN: viết HOA, bỏ khoảng trắng thừa (VD: BS010, CVBP01, CVB05, PET-01).
Độ dày chỉ nhận các số chuẩn: 9, 12, 18, 27 (mặc định 9 nếu phiếu không ghi rõ).
Nếu phiếu ghi m² thay vì số tấm, quy đổi số tấm = làm tròn lên (m² / 2.9768).
Trả về đúng cấu trúc JSON:
{
  "supplierName": "Tên nhà cung cấp (rỗng nếu không rõ)",
  "invoiceCode": "Số phiếu / số hóa đơn (rỗng nếu không có)",
  "batchLotSuggestion": "${todayLot}",
  "items": [
    {
      "petCode": "BS010",
      "colorName": "Tên màu tiếng Việt/Anh nếu có",
      "thicknessMm": 9,
      "sheets": 20,
      "note": "Ghi chú ngắn nếu có"
    }
  ]
}`;

    const raw = await callGemini({
      systemInstruction,
      jsonMode: true,
      temperature: 0.1,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Hãy đọc kỹ toàn bộ dòng hàng tấm PET trên ảnh phiếu nhập kho này và trích xuất JSON chuẩn.",
            },
            {
              inlineData: {
                mimeType,
                data: rawBase64,
              },
            },
          ],
        },
      ],
    });

    const parsed = safeParseGeminiJson<Record<string, unknown>>(raw);
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

    const items = rawItems
      .map((it) => {
        const obj = (it ?? {}) as Record<string, unknown>;
        const petCode = String(obj.petCode ?? "")
          .trim()
          .toUpperCase()
          .replace(/\s+/g, "");
        const rawThick = Number(obj.thicknessMm ?? 9);
        const thicknessMm = [9, 12, 18, 27].includes(rawThick) ? rawThick : 9;
        const sheets = Math.max(1, Math.round(Number(obj.sheets ?? 0) || 0));
        return {
          petCode,
          colorName: String(obj.colorName ?? "").trim(),
          thicknessMm,
          sheets,
          note: String(obj.note ?? "").trim(),
        };
      })
      .filter((x) => x.petCode.length > 0 && x.sheets > 0);

    return NextResponse.json({
      ok: true,
      supplierName: String(parsed.supplierName ?? "").trim(),
      invoiceCode: String(parsed.invoiceCode ?? "").trim(),
      batchLotSuggestion:
        String(parsed.batchLotSuggestion ?? todayLot).trim().toUpperCase() ||
        todayLot,
      items,
    });
  } catch (err) {
    console.error("parse-invoice error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "AI không đọc được ảnh phiếu nhập lúc này.",
      },
      { status: 500 }
    );
  }
}
