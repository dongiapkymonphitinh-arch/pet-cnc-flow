import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { buildFactoryContextSummary } from "@/lib/ai/factoryAnalytics";
import { callGemini, isGeminiConfigured, type GeminiContent } from "@/lib/ai/gemini";
import type { ProductionOrder, Profile, WarehouseInventory } from "@/lib/types";

interface ChatMessageInput {
  role: "user" | "assistant";
  content: string;
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["GM", "MANAGER", "ACCOUNTANT", "QS"],
      "Chức năng Trợ lý AI chỉ dành cho Ban Giám Đốc, Quản lý, Kỹ sư QS và Kế toán."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      messages?: unknown;
    } | null;

    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      return NextResponse.json(
        { error: "Thiếu nội dung câu hỏi." },
        { status: 400 }
      );
    }

    const sanitizedMessages: ChatMessageInput[] = body.messages
      .slice(-10)
      .filter(
        (m): m is ChatMessageInput =>
          Boolean(
            m &&
              typeof m === "object" &&
              ((m as ChatMessageInput).role === "user" ||
                (m as ChatMessageInput).role === "assistant") &&
              typeof (m as ChatMessageInput).content === "string" &&
              (m as ChatMessageInput).content.trim().length > 0
          )
      )
      .map((m) => ({
        role: m.role,
        content: m.content.trim().slice(0, 2000),
      }));

    if (sanitizedMessages.length === 0) {
      return NextResponse.json(
        { error: "Nội dung câu hỏi không hợp lệ." },
        { status: 400 }
      );
    }

    const [ordersRes, invRes, profilesRes] = await Promise.all([
      auth.supabase
        .from("production_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      auth.supabase
        .from("warehouse_inventory")
        .select("*")
        .order("pet_code", { ascending: true }),
      auth.supabase.from("profiles").select("*"),
    ]);

    if (ordersRes.error || invRes.error || profilesRes.error) {
      return NextResponse.json(
        { error: "Không thể tải dữ liệu xưởng từ cơ sở dữ liệu." },
        { status: 500 }
      );
    }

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
        "### Trả lời nhanh từ dữ liệu xưởng",
        `- **Tổng lệnh SX:** ${summary.totals.ordersCount} lệnh (Hoàn thành: ${summary.totals.completedCount}, OTD: **${
          summary.totals.completedCount > 0
            ? `${summary.totals.otdRatePct}%`
            : "Chưa có dữ liệu"
        }**).`,
        `- **Sản lượng thực cắt:** ${summary.totals.totalActualSheets} tấm (Lỗi: ${summary.totals.totalDefectSheets} tấm — **${summary.totals.defectRatePct}%**).`,
        `- **Khâu nghẽn cổ chai lâu nhất:** ${summary.bottlenecks.bottleneckStage} (${summary.bottlenecks.bottleneckHours} giờ).`,
        `- **Cảnh báo SLA hiện tại:** ${summary.slaBreaches.length} đơn cần chú ý.`,
        topOp
          ? `- **Thợ CNC điểm công bằng cao nhất:** ${topOp.name} (${topOp.fairScore}/100 điểm, lỗi cá nhân ${topOp.personalDefectRatePct}%).`
          : "",
        crit.length > 0
          ? `- **Mã PET sắp hết hàng:** ${crit.map((c) => `${c.pet_code} (còn ${c.stock_sheets})`).join(", ")}.`
          : "- **Tồn kho PET:** Các mã hiện đều ở mức an toàn.",
      ]
        .filter(Boolean)
        .join("\n");

      return NextResponse.json({ ok: true, usedGemini: false, reply });
    }

    const systemInstruction = `Bạn là Trợ lý AI Phân tích Dữ liệu Xưởng CVN Flow.
Quy tắc BẮT BUỘC:
1. Chỉ trả lời dựa trên dữ liệu thực tế JSON đính kèm dưới đây. Nếu thông tin không có trong dữ liệu, nói rõ "Trong dữ liệu hiện tại chưa có thông tin này".
2. Luôn dẫn chứng cụ thể mã đơn (VD: LSX-...), mã PET, tên nhân sự và con số chính xác.
3. Khi đánh giá lỗi của thợ CNC, luôn phân biệt rõ lỗi thao tác cá nhân với lỗi máy móc/vật tư NCC/file DXF.
4. Trả lời bằng tiếng Việt ngắn gọn, có cấu trúc gạch đầu dòng dễ đọc.

DỮ LIỆU XƯỞNG THỜI GIAN THỰC:
${JSON.stringify(summary)}`;

    const contents: GeminiContent[] = sanitizedMessages.map((m) => ({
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
    console.error("ai chat error:", err);
    const msg = err instanceof Error ? err.message : "Lỗi xử lý chat AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
