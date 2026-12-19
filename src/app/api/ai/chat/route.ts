import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildFactoryContextSummary } from "@/lib/ai/factoryAnalytics";
import { callGemini, isGeminiConfigured, type GeminiContent } from "@/lib/ai/gemini";
import type { ProductionOrder, Profile, WarehouseInventory } from "@/lib/types";

interface ChatMessageInput {
  role: "user" | "assistant";
  content: string;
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

    const { data: myProfile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (
      !myProfile ||
      !["GM", "MANAGER", "ACCOUNTANT", "QS"].includes(myProfile.role)
    ) {
      return NextResponse.json(
        { error: "Chức năng Trợ lý AI chỉ dành cho Ban Giám Đốc, Quản lý và Kế toán." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as { messages?: ChatMessageInput[] };
    const messages = body.messages ?? [];
    if (messages.length === 0) {
      return NextResponse.json(
        { error: "Thiếu nội dung câu hỏi." },
        { status: 400 }
      );
    }

    const [ordersRes, invRes, profilesRes] = await Promise.all([
      supabase
        .from("production_orders")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("warehouse_inventory")
        .select("*")
        .order("pet_code", { ascending: true }),
      supabase.from("profiles").select("*"),
    ]);

    const allOrders = (ordersRes.data ?? []) as ProductionOrder[];
    const inventory = (invRes.data ?? []) as WarehouseInventory[];
    const profiles = (profilesRes.data ?? []) as Profile[];

    const profileMap: Record<string, Profile> = {};
    for (const p of profiles) profileMap[p.id] = p;

    const summary = buildFactoryContextSummary(
      allOrders,
      inventory,
      profileMap,
      "Toàn bộ dữ liệu trực tiếp"
    );

    if (!isGeminiConfigured()) {
      const topOp = summary.fairKpis[0];
      const crit = summary.inventoryForecast.filter(
        (i) => i.riskLevel === "CRITICAL"
      );
      const reply = [
        "### 💡 Trả lời nhanh từ dữ liệu xưởng (Chưa bật Gemini API)",
        `- **Tổng lệnh SX:** ${summary.totals.ordersCount} lệnh (Hoàn thành: ${summary.totals.completedCount}, OTD: **${summary.totals.otdRatePct}%**).`,
        `- **Sản lượng thực cắt:** ${summary.totals.totalActualSheets} tấm (Lỗi: ${summary.totals.totalDefectSheets} tấm — **${summary.totals.defectRatePct}%**).`,
        `- **Khâu nghẽn cổ chai lâu nhất:** ${summary.bottlenecks.bottleneckStage} (${summary.bottlenecks.bottleneckHours} giờ).`,
        `- **Cảnh báo SLA hiện tại:** ${summary.slaBreaches.length} đơn cần chú ý.`,
        topOp
          ? `- **Thợ CNC điểm công bằng cao nhất:** ${topOp.name} (${topOp.fairScore}/100 điểm, lỗi cá nhân ${topOp.personalDefectRatePct}%).`
          : "",
        crit.length > 0
          ? `- **Mã PET sắp hết hàng:** ${crit.map((c) => `${c.pet_code} (còn ${c.stock_sheets})`).join(", ")}.`
          : "- **Tồn kho PET:** Các mã hiện đều ở mức an toàn.",
        "",
        "👉 *Để hỏi đáp tự do mọi câu hỏi chi tiết hơn, vui lòng thêm biến môi trường `GEMINI_API_KEY` (miễn phí tại Google AI Studio).* ",
      ]
        .filter(Boolean)
        .join("\n");

      return NextResponse.json({ ok: true, usedGemini: false, reply });
    }

    const systemInstruction = `Bạn là Trợ lý AI Phân tích Dữ liệu Xưởng PET-CNC Flow.
Quy tắc BẮT BUỘC:
1. Chỉ trả lời dựa trên dữ liệu thực tế JSON đính kèm dưới đây. Nếu thông tin không có trong dữ liệu, nói rõ "Trong dữ liệu hiện tại chưa có thông tin này".
2. Luôn dẫn chứng cụ thể mã đơn (VD: LSX-...), mã PET, tên nhân sự và con số chính xác.
3. Khi đánh giá lỗi của thợ CNC, luôn phân biệt rõ lỗi thao tác cá nhân với lỗi máy móc/vật tư NCC/file DXF.
4. Trả lời bằng tiếng Việt ngắn gọn, có cấu trúc gạch đầu dòng dễ đọc.

DỮ LIỆU XƯỞNG THỜI GIAN THỰC:
${JSON.stringify(summary)}`;

    const contents: GeminiContent[] = messages.slice(-10).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const reply = await callGemini({
      systemInstruction,
      contents,
      temperature: 0.2,
    });

    return NextResponse.json({ ok: true, usedGemini: true, reply });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi xử lý chat AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
