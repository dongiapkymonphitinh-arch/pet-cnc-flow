import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import {
  callGemini,
  isGeminiConfigured,
  safeParseGeminiJson,
} from "@/lib/ai/gemini";

const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_BASE64_LENGTH = 5_000_000;

interface QcInspectResponse {
  risk: "OK" | "WARN" | "REJECT";
  summary: string;
  findings: string[];
  recommendation: string;
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["CNC", "WAREHOUSE", "MANAGER", "QS"],
      "Chỉ bộ phận Xưởng CNC, Kho hoặc Quản lý được sử dụng AI soi ảnh QC."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      imageBase64?: unknown;
      mimeType?: unknown;
      petCode?: unknown;
      thicknessMm?: unknown;
      gate?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Dữ liệu ảnh không hợp lệ." }, { status: 400 });
    }

    const imageBase64 = String(body.imageBase64 ?? "").trim();
    const mimeType = String(body.mimeType ?? "image/jpeg").trim().toLowerCase();
    const petCode = String(body.petCode ?? "").trim().toUpperCase();
    const thicknessMm = Number(body.thicknessMm) || 9;
    const gate = String(body.gate ?? "PRE_CUT").toUpperCase();

    if (!imageBase64) {
      return NextResponse.json({ error: "Thiếu ảnh chụp kiểm QC." }, { status: 400 });
    }
    if (imageBase64.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        { error: "Ảnh quá lớn (>3.5MB). Vui lòng chụp lại hoặc giảm độ phân giải." },
        { status: 413 }
      );
    }
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
      return NextResponse.json(
        { error: "Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP." },
        { status: 400 }
      );
    }

    if (!isGeminiConfigured()) {
      return NextResponse.json({
        ok: true,
        usedGemini: false,
        data: {
          risk: "WARN",
          summary:
            "AI Vision chưa kích hoạt khóa Gemini trên máy chủ — thợ vui lòng kiểm tra trực tiếp bằng mắt dưới đèn xưởng.",
          findings: [
            "So các tấm cạnh nhau dưới cùng 1 nguồn đèn rọi để kiểm tra lệch tông màu.",
            "Kiểm tra 4 góc & bề mặt tấm có vết dơ, dầu nhớt hay móp cạnh không.",
          ],
          recommendation: "Xác nhận thủ công các mục QC-1 trước khi hạ dao.",
        } satisfies QcInspectResponse,
      });
    }

    const systemInstruction =
      gate === "POST_CUT"
        ? `Bạn là Chuyên gia QC Xưởng Cắt CNC Tấm Tiêu Âm Polyester Fiber (PET) tại CVN Acoustics.
Nhiệm vụ: Quan sát ảnh chụp kiện hàng PET SAU KHI CẮT CNC và đánh giá chất lượng đóng gói & bề mặt:
1. Kiểm tra cạnh cắt có bị sờn lông nặng, rách góc hay mẻ bất thường không.
2. Kiểm tra bề mặt các chi tiết có vết bẩn, dơ dầu hay biến dạng không.
3. Kiểm tra tình trạng xếp kiện / đánh dấu mã tấm / bảo vệ góc.
Lưu ý: Chỉ nhận xét những gì THỰC SỰ thấy rõ trong ảnh; nếu ánh sáng tối hoặc ảnh mờ/chụp xa không thấy rõ chi tiết thì trả risk = "WARN" và nói rõ cần kiểm tra bằng mắt.

Trả về JSON hợp lệ (không kèm markdown):
{
  "risk": "OK | WARN | REJECT",
  "summary": "1 câu kết luận tiếng Việt ngắn gọn dễ hiểu cho thợ xưởng",
  "findings": ["Tối đa 3 gạch đầu dòng ngắn gọn những gì quan sát thấy"],
  "recommendation": "1 câu hành động cụ thể nên làm ngay"
}`
        : `Bạn là Chuyên gia QC Đầu Vào Xưởng Cắt CNC Tấm Tiêu Âm Polyester Fiber (PET) tại CVN Acoustics.
Nhiệm vụ: Quan sát ảnh chụp các tấm PET (${petCode || "PET"} dày ${thicknessMm}mm) TRƯỚC KHI ĐƯA LÊN MÁY CẮT CNC để phát hiện sớm lỗi vật tư:
1. ĐỘ ĐỒNG NHẤT MÀU SẮC (Cực quan trọng): Nếu có ≥ 2 tấm xếp cạnh nhau, kiểm tra có sự lệch tông màu (đậm/nhạt/ám vàng/ám xanh khác nhau giữa các tấm) hay không. (Lưu ý phân biệt bóng đổ ánh đèn với lệch màu thực sự).
2. VẾT BẨN / Ố / DẦU / XƯỚC: Kiểm tra bề mặt tấm có đốm bẩn, vết dầu, rách sợi hay trầy xước không.
3. MÉP & GÓC TẤM: Kiểm tra có bị dập góc, móp mép hoặc cong vênh nặng không.
4. CHIỀU VÂN (nếu là mã có vân như CVLK / Veneer): Kiểm tra các tấm có cùng chiều vân không.

Nguyên tắc:
- "OK": Bề mặt sạch, màu sắc đồng nhất, không thấy vết bẩn/móp góc rõ ràng → Cho phép cắt.
- "WARN": Ánh sáng bóng đổ khó chắc chắn 100%, hoặc thấy nghi ngờ lệch sắc nhẹ / vết dơ nhỏ → Yêu cầu thợ soi lại dưới đèn rọi hoặc xoay thử trước khi cắt.
- "REJECT": Thấy rõ ràng 2 tấm lệch màu nhau, hoặc bề mặt dơ/rách/dập góc nặng → DỪNG CẮT, đổi tấm khác trước khi hạ dao!

Trả về JSON hợp lệ (không kèm markdown):
{
  "risk": "OK | WARN | REJECT",
  "summary": "1 câu kết luận tiếng Việt ngắn gọn, rõ ràng cho thợ CNC",
  "findings": ["Tối đa 3 điểm quan sát cụ thể trong ảnh"],
  "recommendation": "1 câu hành động ngay cho thợ CNC"
}`;

    const raw = await callGemini({
      systemInstruction,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Kiểm tra ảnh QC (${gate}) cho tấm PET mã ${
                petCode || "chưa rõ"
              } dày ${thicknessMm}mm và trả về đúng schema JSON.`,
            },
            {
              inlineData: {
                mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
                data: imageBase64,
              },
            },
          ],
        },
      ],
      jsonMode: true,
      temperature: 0.15,
    });

    const parsed = safeParseGeminiJson<Record<string, unknown>>(raw);
    const rawRisk = String(parsed.risk ?? "WARN").toUpperCase();
    const risk: "OK" | "WARN" | "REJECT" =
      rawRisk === "OK" || rawRisk === "REJECT" ? rawRisk : "WARN";

    const findings = Array.isArray(parsed.findings)
      ? parsed.findings
          .map((x) => String(x ?? "").trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];

    const result: QcInspectResponse = {
      risk,
      summary:
        String(parsed.summary ?? "").trim() ||
        "Đã kiểm tra ảnh QC — vui lòng xác nhận trực tiếp trước khi cắt.",
      findings,
      recommendation:
        String(parsed.recommendation ?? "").trim() ||
        (risk === "REJECT"
          ? "Dừng cắt và báo Kho đổi tấm nguyên khác."
          : risk === "WARN"
          ? "Soi kỹ lại dưới đèn rọi trước khi cắt."
          : "Tấm đạt yêu cầu — tiến hành cắt CNC."),
    };

    return NextResponse.json({
      ok: true,
      usedGemini: true,
      data: result,
    });
  } catch (err) {
    console.error("ai qc-inspect error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Lỗi khi AI phân tích ảnh QC.",
      },
      { status: 500 }
    );
  }
}
