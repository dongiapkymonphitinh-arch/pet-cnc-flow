import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { callGemini, isGeminiConfigured, type GeminiContentPart } from "@/lib/ai/gemini";
import { calcSheetsFromArea, STANDARD_PET_SHEET_AREA_M2 } from "@/lib/qs/calculations";
import type { QsItemCategory } from "@/lib/types";

interface ParsedBoqItem {
  item_name: string;
  category: QsItemCategory;
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  area_m2: number;
  waste_pct: number;
  estimated_sheets: number;
  unit: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  note: string;
}

interface ParsedQsOutput {
  project_name: string;
  customer_name: string;
  customer_phone: string;
  site_address: string;
  contract_code: string;
  notes: string;
  ai_summary: string;
  items: ParsedBoqItem[];
}

function fallbackParseQs(text: string): ParsedQsOutput {
  const clean = text.trim();
  const areaMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mét vuông)/i);
  const area = areaMatch ? Number(areaMatch[1].replace(",", ".")) : 20;
  const thickMatch = clean.match(/(\d{1,2})\s*mm/i);
  const thick = thickMatch ? Number(thickMatch[1]) : 9;
  const petMatch = clean.match(/\b(PET[-\s]?\d{1,3}|BS\d{2,4}|CVBP\d{2,4})\b/i);
  const petCode = petMatch ? petMatch[1].toUpperCase().replace(/\s+/, "-") : "BS010";
  const sheets = calcSheetsFromArea(area, 10, STANDARD_PET_SHEET_AREA_M2);

  return {
    project_name: clean.split(/\r?\n/)[0]?.slice(0, 80) || "Dự án tiêu âm mới",
    customer_name: "Khách hàng",
    customer_phone: "",
    site_address: "",
    contract_code: "",
    notes: clean,
    ai_summary: `Tự động quy đổi ${area}m² tấm ${petCode} (${thick}mm, +10% hao hụt) thành ${sheets} tấm chuẩn 1200×2400mm.`,
    items: [
      {
        item_name: `Tấm tiêu âm PET ${petCode} dày ${thick}mm`,
        category: "PET_PANEL",
        pet_code: petCode,
        color_name: "",
        thickness_mm: thick,
        area_m2: area,
        waste_pct: 10,
        estimated_sheets: sheets,
        unit: "tấm",
        quantity: sheets,
        unit_cost: 450000,
        unit_price: 750000,
        note: "Khổ chuẩn 1200x2400mm (2.88m²/tấm)",
      },
      {
        item_name: "Gia công cắt CNC tạo hình / vát cạnh",
        category: "CNC_SERVICE",
        pet_code: "",
        color_name: "",
        thickness_mm: thick,
        area_m2: area,
        waste_pct: 0,
        estimated_sheets: 0,
        unit: "m²",
        quantity: area,
        unit_cost: 45000,
        unit_price: 90000,
        note: "",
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

    if (!profile || !["QS", "MANAGER"].includes(profile.role)) {
      return NextResponse.json(
        { error: "Chỉ Kỹ sư QS hoặc Quản lý được sử dụng AI bóc tách khối lượng." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      text?: string;
      fileBase64?: string;
      fileMimeType?: string;
    };

    const text = (body.text ?? "").trim();
    const fileBase64 = (body.fileBase64 ?? "").trim();
    const fileMimeType = (body.fileMimeType ?? "application/pdf").trim();

    if (!text && !fileBase64) {
      return NextResponse.json(
        { error: "Vui lòng dán yêu cầu khách hàng hoặc nạp file PDF / Ảnh bản vẽ." },
        { status: 400 }
      );
    }

    if (!isGeminiConfigured()) {
      if (fileBase64 && !text) {
        return NextResponse.json(
          { error: "Cần GEMINI_API_KEY để đọc file PDF / Ảnh bản vẽ." },
          { status: 400 }
        );
      }
      return NextResponse.json({
        ok: true,
        usedGemini: false,
        data: fallbackParseQs(text),
      });
    }

    const systemInstruction = `Bạn là Kỹ sư QS (Quantity Surveyor) trưởng tại công ty CVN Acoustics chuyên cung cấp, cắt CNC & thi công tấm tiêu âm Polyester Fiber (PET) khổ chuẩn 1200x2400mm (2.88 m²/tấm).
Nhiệm vụ: Đọc tin nhắn Zalo / PDF / Ảnh bảng khối lượng hoặc yêu cầu báo giá của khách hàng, bóc tách thành danh sách hạng mục BOQ chuẩn xác.

Quy tắc tính toán:
- Với hạng mục category = "PET_PANEL":
  - Nếu khách cho diện tích m² (area_m2), mặc định waste_pct = 10 (%) và tính estimated_sheets = CEIL(area_m2 * (1 + waste_pct/100) / 2.88).
  - Nếu khách đã cho sẵn số tấm (VD: 15 tấm), đặt estimated_sheets = 15, area_m2 = ROUND(15 * 2.88, 2).
  - Đặt unit = "tấm", quantity = estimated_sheets.
  - Nếu không ghi giá, gợi ý giá tham khảo hợp lý thị trường VN (VD tấm 9mm vốn ~420000 / bán ~720000; 12mm vốn ~550000 / bán ~920000).
- Nếu có yêu cầu cắt CNC, vát cạnh, lắp đặt, keo dán: tách thêm dòng "CNC_SERVICE", "INSTALLATION", "ACCESSORY" tương ứng.

Trả về JSON hợp lệ theo schema (không kèm markdown):
{
  "project_name": "Tên dự án / công trình",
  "customer_name": "Tên khách hàng / công ty",
  "customer_phone": "SĐT nếu có",
  "site_address": "Địa chỉ công trình nếu có",
  "contract_code": "Mã HĐ nếu có",
  "notes": "Ghi chú kỹ thuật / tiến độ",
  "ai_summary": "1 câu tiếng Việt tóm tắt khối lượng & tổng số tấm quy đổi",
  "items": [
    {
      "item_name": "Tên hạng mục rõ ràng",
      "category": "PET_PANEL | CNC_SERVICE | INSTALLATION | ACCESSORY | OTHER",
      "pet_code": "Mã tấm PET viết hoa (VD: BS010, BS003) hoặc rỗng nếu không phải tấm PET",
      "color_name": "Tên màu nếu có",
      "thickness_mm": 9,
      "area_m2": 25.5,
      "waste_pct": 10,
      "estimated_sheets": 10,
      "unit": "tấm",
      "quantity": 10,
      "unit_cost": 450000,
      "unit_price": 750000,
      "note": ""
    }
  ]
}`;

    const parts: GeminiContentPart[] = [];
    if (text) {
      parts.push({ text: `Yêu cầu / dữ liệu đầu vào:\n${text}` });
    } else {
      parts.push({
        text: "Hãy đọc file bản vẽ / bảng khối lượng đính kèm và bóc tách BOQ tấm tiêu âm PET theo đúng schema JSON.",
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
      temperature: 0.15,
    });

    const parsed = JSON.parse(raw) as ParsedQsOutput;
    const validCats: QsItemCategory[] = [
      "PET_PANEL",
      "CNC_SERVICE",
      "INSTALLATION",
      "ACCESSORY",
      "OTHER",
    ];

    const items: ParsedBoqItem[] = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((it) => it && it.item_name)
      .map((it) => {
        const cat = validCats.includes(it.category) ? it.category : "PET_PANEL";
        const area = Math.max(0, Number(it.area_m2) || 0);
        const waste = Math.max(0, Number(it.waste_pct) || (cat === "PET_PANEL" ? 10 : 0));
        const estSheets =
          cat === "PET_PANEL"
            ? Math.max(
                1,
                Math.round(Number(it.estimated_sheets) || calcSheetsFromArea(area, waste))
              )
            : 0;
        const qty =
          cat === "PET_PANEL"
            ? Number(it.quantity) || estSheets
            : Math.max(0, Number(it.quantity) || area || 1);

        return {
          item_name: it.item_name.trim(),
          category: cat,
          pet_code: (it.pet_code || "").toUpperCase().trim(),
          color_name: (it.color_name || "").trim(),
          thickness_mm: Math.max(1, Math.round(Number(it.thickness_mm) || 9)),
          area_m2: area,
          waste_pct: waste,
          estimated_sheets: estSheets,
          unit: (it.unit || (cat === "PET_PANEL" ? "tấm" : "m²")).trim(),
          quantity: qty,
          unit_cost: Math.max(0, Math.round(Number(it.unit_cost) || 0)),
          unit_price: Math.max(0, Math.round(Number(it.unit_price) || 0)),
          note: (it.note || "").trim(),
        };
      });

    return NextResponse.json({
      ok: true,
      usedGemini: true,
      data: {
        project_name: (parsed.project_name || "").trim(),
        customer_name: (parsed.customer_name || "").trim(),
        customer_phone: (parsed.customer_phone || "").trim(),
        site_address: (parsed.site_address || "").trim(),
        contract_code: (parsed.contract_code || "").trim(),
        notes: (parsed.notes || "").trim(),
        ai_summary:
          parsed.ai_summary || `AI đã bóc tách ${items.length} hạng mục BOQ.`,
        items,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi bóc tách QS bằng AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
