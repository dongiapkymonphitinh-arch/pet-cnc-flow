import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { callGemini, isGeminiConfigured, type GeminiContentPart } from "@/lib/ai/gemini";
import type { PaymentStatus } from "@/lib/types";

interface InventoryCatalogItem {
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  stock_sheets: number;
}

export interface ParsedOrderLineItem {
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  planned_sheets: number;
  line_note: string;
}

export interface ParsedOrderBatchOutput {
  order_code_base: string;
  project_name: string;
  contract_code: string;
  payment_status: PaymentStatus;
  due_date: string;
  cad_link: string;
  notes: string;
  ai_summary: string;
  items: ParsedOrderLineItem[];
}

function getDefaultDueDate(daysAhead = 3): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function normalizeOrderCodeBase(raw: string | undefined): string {
  const cleaned = (raw ?? "").trim().toUpperCase().replace(/\s+/g, "-");
  if (!cleaned) return "";
  if (/^\d+$/.test(cleaned)) {
    return `LSX-${cleaned}`;
  }
  return cleaned;
}

function fallbackParseVietnameseOrder(
  text: string,
  catalog: InventoryCatalogItem[]
): ParsedOrderBatchOutput {
  const cleanText = text.trim();
  const driveMatch = cleanText.match(/https?:\/\/[^\s]+/i);
  const cad_link = driveMatch ? driveMatch[0] : "";

  const contractMatch = cleanText.match(
    /(?:HD|HĐ|PO|HỢP ĐỒNG)[:\s-]*([A-Z0-9\/_-]+)/i
  );
  const contract_code = contractMatch ? contractMatch[1].toUpperCase() : "";

  const orderCodeMatch = cleanText.match(/(?:LSX|SỐ LỆNH SX)[:\s#-]*([A-Z0-9_-]+)/i);
  const order_code_base = normalizeOrderCodeBase(orderCodeMatch?.[1]);

  const petCodeMatch = cleanText.match(/\b(PET[-\s]?\d{1,3}[A-Z]?|BS\d{2,4})\b/i);
  let pet_code = petCodeMatch
    ? petCodeMatch[1].toUpperCase().replace(/\s+/, "-")
    : catalog[0]?.pet_code || "PET-01";

  if (!petCodeMatch && catalog.length > 0) {
    const lower = cleanText.toLowerCase();
    const matchedColor = catalog.find(
      (c) =>
        c.color_name &&
        c.color_name
          .toLowerCase()
          .split("(")[0]
          .trim()
          .split(" ")
          .filter((w) => w.length >= 2)
          .every((w) => lower.includes(w))
    );
    if (matchedColor) {
      pet_code = matchedColor.pet_code;
    }
  }

  const thickMatch = cleanText.match(/(\d{1,2})\s*mm/i);
  const matchedInv = catalog.find((c) => c.pet_code === pet_code);
  const thickness_mm = thickMatch
    ? Number(thickMatch[1])
    : matchedInv?.thickness_mm || 12;

  const sheetsMatch = cleanText.match(/(\d{1,4})\s*(?:tấm|tam|t\b)/i);
  const planned_sheets = sheetsMatch ? Math.max(1, Number(sheetsMatch[1])) : 10;

  let due_date = getDefaultDueDate(3);
  const dateMatch = cleanText.match(/(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?/);
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const yearRaw = dateMatch[3] ? Number(dateMatch[3]) : new Date().getFullYear();
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      due_date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(
        2,
        "0"
      )}`;
    }
  }

  const lower = cleanText.toLowerCase();
  let payment_status: PaymentStatus = "UNPAID";
  if (lower.includes("thanh toán đủ") || lower.includes("paid") || lower.includes("tt 100")) {
    payment_status = "PAID";
  } else if (lower.includes("tạm ứng") || lower.includes("cọc") || lower.includes("coc")) {
    payment_status = "DEPOSIT_PAID";
  }

  const firstLine = cleanText
    .split(/\r?\n/)[0]
    ?.replace(/https?:\/\/[^\s]+/gi, "")
    .trim();
  const project_name =
    firstLine && firstLine.length >= 4
      ? firstLine.slice(0, 100)
      : "Công trình trích xuất từ tin nhắn";

  return {
    order_code_base,
    project_name,
    contract_code,
    payment_status,
    due_date,
    cad_link,
    notes: cleanText,
    ai_summary: `Trích xuất nhanh (từ khóa): ${planned_sheets} tấm ${pet_code} (${thickness_mm}mm), hạn giao ${due_date}.`,
    items: [
      {
        pet_code,
        color_name: matchedInv?.color_name || "",
        thickness_mm,
        planned_sheets,
        line_note: "",
      },
    ],
  };
}

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile || profile.role !== "MANAGER") {
      return NextResponse.json(
        { error: "Chỉ Quản lý / Kỹ thuật mới có quyền tạo lệnh." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      text?: string;
      fileBase64?: string;
      fileMimeType?: string;
      imageBase64?: string;
      imageMimeType?: string;
      inventoryCatalog?: InventoryCatalogItem[];
    };

    const text = (body.text ?? "").trim();
    const fileBase64 = (body.fileBase64 ?? body.imageBase64 ?? "").trim();
    const fileMimeType = (
      body.fileMimeType ??
      body.imageMimeType ??
      "image/jpeg"
    ).trim();
    const catalog = body.inventoryCatalog ?? [];

    if (!text && !fileBase64) {
      return NextResponse.json(
        {
          error:
            "Vui lòng dán tin nhắn Zalo hoặc nạp file PDF / Ảnh lệnh sản xuất.",
        },
        { status: 400 }
      );
    }

    if (!isGeminiConfigured()) {
      if (fileBase64 && !text) {
        return NextResponse.json(
          {
            error:
              "Chức năng đọc file PDF / Ảnh chụp cần cấu hình biến môi trường GEMINI_API_KEY.",
          },
          { status: 400 }
        );
      }
      const parsed = fallbackParseVietnameseOrder(text, catalog);
      return NextResponse.json({
        ok: true,
        usedGemini: false,
        usedFallback: true,
        data: parsed,
      });
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const systemInstruction = `Bạn là trợ lý điều phối sản xuất tại xưởng gia công cắt CNC tấm tiêu âm PET Acoustic (CVN Acoustics) tại Việt Nam.
Nhiệm vụ: Đọc file PDF lệnh sản xuất (ví dụ tạo từ Grok Bot), ảnh chụp hoặc tin nhắn Zalo để trích xuất chính xác thông tin đơn hàng và TOÀN BỘ danh sách các dòng tấm PET cần cắt.
Ngày hôm nay là: ${todayStr}.
Danh mục tồn kho hiện có trong xưởng: ${JSON.stringify(catalog)}.

Quy tắc trích xuất:
1. Nếu PDF có "SỐ LỆNH SX" là số thuần (VD: "1014"), hãy chuẩn hóa "order_code_base" thành "LSX-1014". Nếu đã có tiền tố chữ (VD: "LSX-2612-001"), giữ nguyên viết hoa. Nếu không có, để "".
2. Đọc TẤT CẢ các dòng trong bảng hạng mục sản xuất (Mục I "SẢN PHẨM / HẠNG MỤC CẦN SẢN XUẤT – GIA CÔNG"). Mỗi dòng vật tư là 1 phần tử trong mảng "items".
3. Giữ nguyên mã tấm PET chính xác theo phiếu (VD: "BS010", "BS003", "CVBP05 (BS007)", hoặc khớp mã trong kho nếu tương ứng) viết hoa sạch sẽ.
4. Số lượng như "2.00" chuẩn hóa thành số nguyên 2 (>= 1). Kích thước như "1200x2400x9mm" tách "thickness_mm": 9.
5. Trích xuất ghi chú kỹ thuật (Mục III trong PDF nếu có) vào "notes".

Trả về JSON hợp lệ theo đúng schema sau (không bọc markdown):
{
  "order_code_base": "LSX-1014 hoặc rỗng",
  "project_name": "Tên khách hàng / dự án / công trình (VD: 1014 - Trường An)",
  "contract_code": "Số hợp đồng/Mã đơn hàng nếu có, không thì rỗng",
  "payment_status": "UNPAID | DEPOSIT_PAID | PAID | APPROVED_EXCEPTION",
  "due_date": "YYYY-MM-DD (nếu phiếu bỏ trống thì lấy ${getDefaultDueDate(3)})",
  "cad_link": "URL Google Drive nếu có, không thì rỗng",
  "notes": "Toàn bộ yêu cầu kỹ thuật / ghi chú sản xuất quan trọng",
  "ai_summary": "1 câu tiếng Việt tóm tắt số mã tấm & tổng số tấm đã đọc được",
  "items": [
    {
      "pet_code": "BS010",
      "color_name": "Màu Đen",
      "thickness_mm": 9,
      "planned_sheets": 2,
      "line_note": "Ghi chú riêng của dòng này nếu có"
    }
  ]
}`;

    const parts: GeminiContentPart[] = [];
    if (text) {
      parts.push({ text: `Nội dung tin nhắn / ghi chú kèm theo:\n${text}` });
    } else {
      parts.push({
        text: "Hãy đọc kỹ file lệnh sản xuất đính kèm và trích xuất toàn bộ các dòng tấm PET theo đúng schema JSON.",
      });
    }

    if (fileBase64) {
      parts.push({
        inlineData: {
          mimeType: fileMimeType,
          data: fileBase64,
        },
      });
    }

    const raw = await callGemini({
      systemInstruction,
      contents: [{ role: "user", parts }],
      jsonMode: true,
      temperature: 0.1,
    });

    const parsed = JSON.parse(raw) as ParsedOrderBatchOutput;
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const normalizedItems: ParsedOrderLineItem[] = rawItems
      .filter((it) => it && (it.pet_code || "").trim())
      .map((it) => ({
        pet_code: (it.pet_code || "PET-01").toUpperCase().trim(),
        color_name: (it.color_name || "").trim(),
        thickness_mm: Math.max(1, Math.round(Number(it.thickness_mm) || 9)),
        planned_sheets: Math.max(1, Math.round(Number(it.planned_sheets) || 1)),
        line_note: (it.line_note || "").trim(),
      }));

    if (normalizedItems.length === 0) {
      normalizedItems.push({
        pet_code: catalog[0]?.pet_code || "PET-01",
        color_name: catalog[0]?.color_name || "",
        thickness_mm: catalog[0]?.thickness_mm || 9,
        planned_sheets: 1,
        line_note: "",
      });
    }

    const validPayment: PaymentStatus[] = [
      "UNPAID",
      "DEPOSIT_PAID",
      "PAID",
      "APPROVED_EXCEPTION",
    ];

    return NextResponse.json({
      ok: true,
      usedGemini: true,
      usedFallback: false,
      data: {
        order_code_base: normalizeOrderCodeBase(parsed.order_code_base),
        project_name: (parsed.project_name || "").trim(),
        contract_code: (parsed.contract_code || "").trim(),
        payment_status: validPayment.includes(parsed.payment_status)
          ? parsed.payment_status
          : "UNPAID",
        due_date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.due_date || "")
          ? parsed.due_date
          : getDefaultDueDate(3),
        cad_link: (parsed.cad_link || "").trim(),
        notes: (parsed.notes || "").trim(),
        ai_summary:
          parsed.ai_summary ||
          `AI đã đọc được ${normalizedItems.length} dòng vật tư PET.`,
        items: normalizedItems,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi phân tích lệnh PDF/Ảnh.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
