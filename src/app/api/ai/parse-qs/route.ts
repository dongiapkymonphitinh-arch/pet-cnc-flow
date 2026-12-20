import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import {
  callGemini,
  isGeminiConfigured,
  safeParseGeminiJson,
  type GeminiContentPart,
} from "@/lib/ai/gemini";
import {
  buildCvnAiBrainPrompt,
  normalizeCvnPetCode,
} from "@/lib/ai/cvnKnowledgeBase";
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

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_TEXT_LENGTH = 20000;
const MAX_BASE64_LENGTH = 6_000_000;

function fallbackParseQs(text: string): ParsedQsOutput {
  const clean = text.trim();
  const areaMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mét vuông)/i);
  const area = areaMatch ? Math.max(0.1, Number(areaMatch[1].replace(",", "."))) : 20;
  const thickMatch = clean.match(/(\d{1,2})\s*mm/i);
  const petMatch = clean.match(
    /\b(PET[-\s]?\d{1,3}|BS\d{2,4}|CVELK\d{1,3}|CV[A-Z]{2}\s*(?:9|12|18|27)?[-\s]?\d{1,4}|BP[-\s]?\d{1,3}|OFI[-\s]?\d{1,3}|HOF-08)\b/i
  );
  const rawPet = petMatch ? petMatch[1].toUpperCase().replace(/\s+/, "-") : "BS010";
  const normPet = normalizeCvnPetCode(
    rawPet,
    thickMatch ? Math.max(1, Number(thickMatch[1])) : undefined
  );
  const petCode = normPet.petCode;
  const thick = normPet.thicknessMm;
  const isCurved = /cong|uốn|hạt đậu|viền\s*27|viền\s*18/i.test(clean);
  const wastePct = isCurved ? 20 : 15;
  const sheets = calcSheetsFromArea(area, wastePct, STANDARD_PET_SHEET_AREA_M2);
  const sheetCost = thick >= 12 ? 650000 : 500000;
  // Công thức Sếp chốt: Giá bán chưa VAT = Tổng chi phí ÷ 0,6 (lãi gộp 40%), làm tròn 5.000đ
  const sheetSell = Math.round(sheetCost / 0.6 / 5000) * 5000;
  const isPatternCnc = /hoa văn|xương cá|ron\s*v|rãnh\s*u|bản đồ|chỉ nổi|vát/i.test(clean);
  const cncCost = isPatternCnc ? 320000 : 150000;
  const cncSell = Math.round(cncCost / 0.6 / 5000) * 5000;

  return {
    project_name: clean.split(/\r?\n/)[0]?.slice(0, 80) || "Dự án tiêu âm mới",
    customer_name: "Khách hàng",
    customer_phone: "",
    site_address: "",
    contract_code: "",
    notes: clean,
    ai_summary: `Tự động quy đổi ${area}m² tấm ${petCode} (${thick}mm, +${wastePct}% hao hụt chuẩn CVN) thành ${sheets} tấm chuẩn 1200×2400mm (đơn giá áp công thức ÷ 0,6 biên 40%).`,
    items: [
      {
        item_name: `Tấm tiêu âm PET ${petCode} dày ${thick}mm`,
        category: "PET_PANEL",
        pet_code: petCode,
        color_name: "",
        thickness_mm: thick,
        area_m2: area,
        waste_pct: wastePct,
        estimated_sheets: sheets,
        unit: "tấm",
        quantity: sheets,
        unit_cost: sheetCost,
        unit_price: sheetSell,
        note: "Khổ chuẩn 2440x1220mm (vùng xếp hữu dụng 2400x1200mm = 2.88m²/tấm)",
      },
      {
        item_name: isPatternCnc
          ? "Gia công cắt CNC hoa văn / rãnh V chuẩn CVN"
          : "Gia công cắt CNC tạo hình / vát cạnh",
        category: "CNC_SERVICE",
        pet_code: "",
        color_name: "",
        thickness_mm: thick,
        area_m2: area,
        waste_pct: 0,
        estimated_sheets: 0,
        unit: "tấm",
        quantity: sheets,
        unit_cost: cncCost,
        unit_price: cncSell,
        note: isPatternCnc
          ? "Đơn giá CNC hoa văn theo tấm (300k–350k/tấm vốn, đã gồm khấu hao máy)"
          : "",
      },
    ],
  };
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["QS", "MANAGER"],
      "Chỉ Kỹ sư QS hoặc Quản lý được sử dụng AI bóc tách khối lượng."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      text?: unknown;
      fileBase64?: unknown;
      fileMimeType?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
    }

    const text = String(body.text ?? "").trim();
    const fileBase64 = String(body.fileBase64 ?? "").trim();
    const fileMimeType = String(body.fileMimeType ?? "application/pdf")
      .trim()
      .toLowerCase();

    if (!text && !fileBase64) {
      return NextResponse.json(
        { error: "Vui lòng dán yêu cầu khách hàng hoặc nạp file PDF / Ảnh bản vẽ." },
        { status: 400 }
      );
    }

    if (text.length > MAX_TEXT_LENGTH) {
      return NextResponse.json(
        { error: "Nội dung văn bản quá dài (tối đa 20.000 ký tự)." },
        { status: 400 }
      );
    }

    if (fileBase64) {
      if (fileBase64.length > MAX_BASE64_LENGTH) {
        return NextResponse.json(
          { error: "File PDF/Ảnh quá lớn (tối đa 3.5MB). Vui lòng nén nhỏ file rồi thử lại." },
          { status: 413 }
        );
      }
      if (!ALLOWED_MIME_TYPES.has(fileMimeType)) {
        return NextResponse.json(
          { error: "Định dạng file không hỗ trợ. Chỉ nhận PDF, JPG, PNG, WEBP." },
          { status: 400 }
        );
      }
    }

    if (!isGeminiConfigured()) {
      if (fileBase64 && !text) {
        return NextResponse.json(
          { error: "Chức năng đọc file PDF / Ảnh bản vẽ hiện chưa được kích hoạt AI trên máy chủ." },
          { status: 400 }
        );
      }
      return NextResponse.json({
        ok: true,
        usedGemini: false,
        data: fallbackParseQs(text),
      });
    }

    const cvnQsBrain = buildCvnAiBrainPrompt("PARSE_QS");
    const systemInstruction = `Bạn là Kỹ sư QS (Quantity Surveyor) trưởng tại công ty CVN Acoustics chuyên cung cấp, cắt CNC & thi công tấm tiêu âm Polyester Fiber (PET).
Nhiệm vụ: Đọc tin nhắn Zalo / PDF / Ảnh bảng khối lượng hoặc yêu cầu báo giá của khách hàng, bóc tách thành danh sách hạng mục BOQ chuẩn xác.

${cvnQsBrain}

Quy tắc tính toán:
- Với hạng mục category = "PET_PANEL":
  - Nếu khách cho diện tích m² (area_m2), mặc định waste_pct = 15 (%) cho tấm phẳng hoặc 20 (%) cho viền cong/nhiều mối nối, và tính estimated_sheets = CEIL(area_m2 * (1 + waste_pct/100) / 2.88).
  - Nếu khách đã cho sẵn số tấm (VD: 15 tấm), đặt estimated_sheets = 15, area_m2 = ROUND(15 * 2.88, 2).
  - Đặt unit = "tấm", quantity = estimated_sheets.
  - Nếu không ghi giá, áp công thức Sếp chốt (Tổng chi phí ÷ 0,6 = lãi gộp 40%): PET 9mm vốn 500.000 / bán ~835.000–850.000 đ/tấm; PET 12mm vốn 650.000 / bán ~1.085.000–1.100.000 đ/tấm.
- Với hạng mục CNC_SERVICE: nếu có hoa văn / xương cá / rãnh V / rãnh U, dùng vốn 300.000–350.000 đ/tấm và bán ~500.000–585.000 đ/tấm (tính theo tấm, không tính theo mét dao); cắt thẳng đơn giản dùng vốn ~150.000 / bán ~250.000 đ/tấm.
- Nếu có yêu cầu lắp đặt (công chuẩn 700.000 đ/ngày, năng suất vách phẳng/rãnh U = 10 m²/ngày), keo dán hoặc vận chuyển (đơn ≤ 20m² hoặc ngoại tỉnh TP.HCM): tách thêm dòng "INSTALLATION", "ACCESSORY", "OTHER" tương ứng.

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
      "waste_pct": 15,
      "estimated_sheets": 11,
      "unit": "tấm",
      "quantity": 11,
      "unit_cost": 500000,
      "unit_price": 850000,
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
          mimeType: fileMimeType === "image/jpg" ? "image/jpeg" : fileMimeType,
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

    const parsed = safeParseGeminiJson<Record<string, unknown>>(raw);
    const validCats: QsItemCategory[] = [
      "PET_PANEL",
      "CNC_SERVICE",
      "INSTALLATION",
      "ACCESSORY",
      "OTHER",
    ];

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items: ParsedBoqItem[] = rawItems
      .filter(
        (it): it is Record<string, unknown> =>
          Boolean(it && typeof it === "object" && String((it as Record<string, unknown>).item_name ?? "").trim())
      )
      .map((it) => {
        const rawCat = String(it.category ?? "") as QsItemCategory;
        const cat = validCats.includes(rawCat) ? rawCat : "PET_PANEL";
        const area = Math.max(0, Number(it.area_m2) || 0);
        const waste = Math.max(
          0,
          Number(it.waste_pct) || (cat === "PET_PANEL" ? 15 : 0)
        );
        const estSheets =
          cat === "PET_PANEL"
            ? Math.max(
                1,
                Math.round(
                  Number(it.estimated_sheets) || calcSheetsFromArea(area, waste)
                )
              )
            : 0;
        const rawQty = Number(it.quantity);
        const qty =
          cat === "PET_PANEL"
            ? Math.max(1, Number.isFinite(rawQty) && rawQty > 0 ? rawQty : estSheets)
            : Math.max(0, Number.isFinite(rawQty) && rawQty > 0 ? rawQty : area || 1);

        const rawThick = Number(it.thickness_mm);
        const norm =
          cat === "PET_PANEL"
            ? normalizeCvnPetCode(
                String(it.pet_code ?? ""),
                Number.isFinite(rawThick) && rawThick > 0
                  ? Math.round(rawThick)
                  : undefined
              )
            : {
                petCode: "",
                thicknessMm: Math.max(1, Math.round(rawThick || 9)),
                wasNormalized: false,
                normalizationNote: null,
              };

        return {
          item_name: String(it.item_name ?? "").trim(),
          category: cat,
          pet_code: norm.petCode,
          color_name: String(it.color_name ?? "").trim(),
          thickness_mm: norm.thicknessMm,
          area_m2: area,
          waste_pct: waste,
          estimated_sheets: estSheets,
          unit: String(it.unit ?? (cat === "PET_PANEL" ? "tấm" : "m²")).trim() || "tấm",
          quantity: qty,
          unit_cost: Math.max(0, Math.round(Number(it.unit_cost) || 0)),
          unit_price: Math.max(0, Math.round(Number(it.unit_price) || 0)),
          note: String(it.note ?? "").trim(),
        };
      });

    return NextResponse.json({
      ok: true,
      usedGemini: true,
      data: {
        project_name: String(parsed.project_name ?? "").trim(),
        customer_name: String(parsed.customer_name ?? "").trim(),
        customer_phone: String(parsed.customer_phone ?? "").trim(),
        site_address: String(parsed.site_address ?? "").trim(),
        contract_code: String(parsed.contract_code ?? "").trim(),
        notes: String(parsed.notes ?? "").trim(),
        ai_summary:
          String(parsed.ai_summary ?? "").trim() ||
          `AI đã bóc tách ${items.length} hạng mục BOQ.`,
        items,
      },
    });
  } catch (err) {
    console.error("parse-qs error:", err);
    const msg = err instanceof Error ? err.message : "Lỗi bóc tách QS bằng AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
