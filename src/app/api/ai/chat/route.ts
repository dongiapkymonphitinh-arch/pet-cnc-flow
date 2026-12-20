import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { buildFactoryContextSummary } from "@/lib/ai/factoryAnalytics";
import { buildCvnAiBrainPrompt } from "@/lib/ai/cvnKnowledgeBase";
import { isGeminiConfigured } from "@/lib/ai/gemini";
import { isGrokConfigured } from "@/lib/ai/grok";
import { normalizeAiMode, runMultiAiText } from "@/lib/ai/multiAi";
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
      mode?: unknown;
    } | null;

    const aiMode = normalizeAiMode(body?.mode);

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

    if (!isGeminiConfigured() && !isGrokConfigured()) {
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

    const cvnBrain = buildCvnAiBrainPrompt("CHAT", auth.profile.role);
    const systemInstruction = `Bạn là Trợ lý Kỹ thuật, QS & Phân tích Dữ liệu Xưởng CVN Flow (CVN Acoustics).
Quy tắc BẮT BUỘC:
1. Về SỐ LIỆU XƯỞNG (đơn hàng, tồn kho, năng suất, nhân sự): CHỈ trả lời dựa trên dữ liệu thực tế JSON đính kèm dưới đây. Nếu không có trong JSON, nói rõ "Trong dữ liệu hiện tại chưa có thông tin này".
2. Về QUY CHUẨN KỸ THUẬT, CNC AMOR, DXF, NGÀM, ĐO BÓC QS, ĐỊNH GIÁ (÷ 0,6), ĐIỀU KHOẢN THƯƠNG MẠI & CHỨNG CHỈ: Trả lời chuẩn xác theo BỘ NÃO TRI THỨC HỢP NHẤT CVN bên dưới (Kỹ thuật 18/12 + TL-QS 20/12/2026 — 15 nhóm quy tắc).
3. Khi tư vấn định mức, dự toán, đơn giá hoặc dữ liệu chưa chốt: luôn đưa KẾT LUẬN LÊN ĐẦU và gắn nhãn rõ ✅ Đã chốt / 🟠 Giả định (chờ duyệt) / ❌ Thiếu dữ liệu (hỏi lại, tuyệt đối không tự bịa số).
4. Luôn dẫn chứng cụ thể mã đơn (VD: LSX-...), mã PET, tên nhân sự, con số hoặc mã quy tắc chính xác. Khi đánh giá lỗi thợ CNC, phân biệt rõ 3 nhóm chuẩn CVN: L1 (bản vẽ/bóc tách), L2 (thao tác CNC cá nhân), L3 (máy Amor/dao cắt) và lỗi vật tư NCC.
5. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng, có gạch đầu dòng hoặc bảng dễ đọc.

${cvnBrain}

DỮ LIỆU XƯỞNG THỜI GIAN THỰC:
${JSON.stringify(summary)}`;

    const aiRes = await runMultiAiText({
      mode: aiMode,
      systemInstruction,
      messages: sanitizedMessages,
      temperature: 0.2,
    });

    return NextResponse.json({
      ok: true,
      usedGemini: aiRes.engines.includes("GEMINI"),
      usedGrok: aiRes.engines.includes("GROK"),
      engineLabel: aiRes.engineLabel,
      latencyMs: aiRes.latencyMs,
      fallbackNotice: aiRes.fallbackNotice,
      reply: aiRes.text,
    });
  } catch (err) {
    console.error("ai chat error:", err);
    const msg = err instanceof Error ? err.message : "Lỗi xử lý chat AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
