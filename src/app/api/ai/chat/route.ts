import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { buildFactoryContextSummary } from "@/lib/ai/factoryAnalytics";
import { buildCvnAiBrainPrompt } from "@/lib/ai/cvnKnowledgeBase";
import { isGeminiConfigured } from "@/lib/ai/gemini";
import {
  isGroqConfigured,
  isOpenRouterConfigured,
  isXaiConfigured,
  normalizeAiMode,
  runMultiAiText,
} from "@/lib/ai/multiAi";
import {
  computeMaterialAtp,
  computeSmartCncBatches,
  type OffcutLite,
} from "@/lib/ai/smartFactoryBrain";
import { detectPipelineBottlenecks } from "@/lib/pipeline/pipelineEngine";
import type {
  ProductionOrder,
  Profile,
  ProjectPipeline,
  WarehouseInventory,
} from "@/lib/types";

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

    const [ordersRes, invRes, profilesRes, pipelinesRes, offcutsRes, toolsRes] =
      await Promise.all([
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
        auth.supabase
          .from("project_pipelines")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(200),
        auth.supabase
          .from("warehouse_offcuts")
          .select("id, pet_code, thickness_mm, width_mm, height_mm, quantity, location_note, status")
          .eq("status", "AVAILABLE")
          .limit(200),
        auth.supabase
          .from("workshop_supplies_tools")
          .select("item_code, item_name, status, borrowed_by_name, borrowed_project, expected_return_date, stock_qty, min_stock_qty")
          .limit(200),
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
    const pipelines = pipelinesRes.error
      ? []
      : ((pipelinesRes.data ?? []) as ProjectPipeline[]);
    const offcuts = offcutsRes.error
      ? []
      : ((offcutsRes.data ?? []) as OffcutLite[]);
    const tools = toolsRes.error ? [] : (toolsRes.data ?? []);

    const profileMap: Record<string, Profile> = {};
    for (const p of profiles) profileMap[p.id] = p;

    const summary = buildFactoryContextSummary(
      allOrders,
      inventory,
      profileMap,
      "Toàn bộ dữ liệu trực tiếp"
    );

    const materialAtp = computeMaterialAtp(allOrders, inventory, offcuts);
    const cncSchedule = computeSmartCncBatches(allOrders, inventory);
    const pipelineAlerts = detectPipelineBottlenecks(pipelines, allOrders);

    const extendedCompanyBrain = {
      ...summary,
      materialAtpShortagesAndReuse: materialAtp.slice(0, 15).map((r) => ({
        petCode: r.petCode,
        thicknessMm: r.thicknessMm,
        rackLocation: r.rackLocation,
        currentStock: r.currentStockSheets,
        pendingDeduction: r.pendingDeductionSheets,
        shortage: r.shortageSheets,
        severity: r.severity,
        reusableOffcutsCount: r.matchingOffcutsCount,
        reusableOffcutsAreaM2: r.matchingOffcutsAreaM2,
        offcutLocations: r.offcutLocations,
      })),
      smartCncSchedule: {
        totalQueueSheets: cncSchedule.totalSheets,
        totalEstimatedHours: Number((cncSchedule.totalMinutes / 60).toFixed(1)),
        estimatedShiftDays: cncSchedule.estimatedShiftDays,
        batches: cncSchedule.batches.slice(0, 10).map((b) => ({
          petCode: b.petCode,
          thicknessMm: b.thicknessMm,
          totalSheets: b.totalSheets,
          estimatedMinutes: b.estimatedMinutes,
          earliestDueDate: b.earliestDueDate,
          orderCodes: b.orders.map((o) => o.order_code),
        })),
      },
      pipeline8Gates: {
        totalProjects: pipelines.length,
        bottlenecks: pipelineAlerts.slice(0, 10),
        openProjects: pipelines
          .filter((p) => p.current_gate !== "CLOSED_PAID")
          .slice(0, 25)
          .map((p) => ({
            code: p.project_code,
            name: p.project_name,
            customer: p.customer_name,
            gate: p.current_gate,
            contractAfterVat: p.contract_value_after_vat,
            paid: p.paid_amount_vnd,
            remainingDebt: Math.max(
              0,
              Number(p.contract_value_after_vat || 0) - Number(p.paid_amount_vnd || 0)
            ),
            depositConfirmed: p.deposit_confirmed,
            targetDate: p.target_delivery_date,
          })),
      },
      borrowedTools: tools.filter(
        (t: { status?: string }) => t.status === "BORROWED"
      ),
    };

    if (
      !isGeminiConfigured() &&
      !isGroqConfigured() &&
      !isOpenRouterConfigured() &&
      !isXaiConfigured()
    ) {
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

DỮ LIỆU TOÀN CÔNG TY THỜI GIAN THỰC (Lệnh SX, Kho PET, Phôi dư, Lịch gom ca CNC, Đường ống 8 Cổng & Công nợ, Dụng cụ):
${JSON.stringify(extendedCompanyBrain)}`;

    const aiRes = await runMultiAiText({
      mode: aiMode,
      systemInstruction,
      messages: sanitizedMessages,
      temperature: 0.2,
    });

    return NextResponse.json({
      ok: true,
      usedGemini: aiRes.engines.some((e) => e.startsWith("GEMINI") || e === "AI_1"),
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
