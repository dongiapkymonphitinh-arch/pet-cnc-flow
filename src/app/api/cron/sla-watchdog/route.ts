import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import {
  buildDeterministicExecutiveReport,
  buildFactoryContextSummary,
  computeInventoryForecast,
  detectSlaBreaches,
} from "@/lib/ai/factoryAnalytics";
import { callGemini, isGeminiConfigured } from "@/lib/ai/gemini";
import {
  computeMaterialAtp,
  computeSmartCncBatches,
} from "@/lib/ai/smartFactoryBrain";
import { detectPipelineBottlenecks } from "@/lib/pipeline/pipelineEngine";
import { sendPushToRoles } from "@/lib/push/serverPush";
import {
  formatVnd,
  getTodayDateVN,
  type ProductionOrder,
  type Profile,
  type ProjectPipeline,
  type WarehouseInventory,
} from "@/lib/types";

interface BorrowedToolAlert {
  item_code: string;
  item_name: string;
  borrowed_by_name: string | null;
  borrowed_project: string | null;
  expected_return_date: string | null;
}

function getServiceSupabase() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !serviceKey || url.includes("your-project-id")) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function sendTelegramPlain(message: string): Promise<boolean> {
  const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!enabled || !token || !chatId) return false;

  try {
    const trimmed = message.length > 3700 ? message.slice(0, 3700) + "\n..." : message;
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text: trimmed,
        disable_web_page_preview: true,
      }),
    });
    return res.ok;
  } catch (err) {
    console.error("sendTelegramPlain error:", err);
    return false;
  }
}

async function runAutomation(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[],
  profiles: Profile[],
  mode: string,
  pipelines: ProjectPipeline[] = [],
  overdueTools: BorrowedToolAlert[] = []
) {
  const profileMap: Record<string, Profile> = {};
  for (const p of profiles) profileMap[p.id] = p;

  if (mode === "morning-briefing") {
    const todayVN = getTodayDateVN();
    const cncPlan = computeSmartCncBatches(orders, inventory);
    const atpShortages = computeMaterialAtp(orders, inventory, []).filter(
      (r) => r.severity === "SHORTAGE"
    );
    const dueTodayOrOverdue = orders.filter(
      (o) =>
        o.status !== "COMPLETED" &&
        o.status !== "REJECTED" &&
        o.due_date &&
        o.due_date <= todayVN
    );
    const unpaidAccepted = pipelines.filter(
      (p) =>
        (p.current_gate === "INSTALLED_ACCEPTED" ||
          p.current_gate === "AR_COLLECTION") &&
        Number(p.contract_value_after_vat || 0) > Number(p.paid_amount_vnd || 0)
    );
    const totalArVnd = unpaidAccepted.reduce(
      (s, p) =>
        s +
        Math.max(
          0,
          Number(p.contract_value_after_vat || 0) - Number(p.paid_amount_vnd || 0)
        ),
      0
    );
    const waitingDeposit = pipelines.filter(
      (p) => p.current_gate === "DEPOSIT_LOCK" && !p.deposit_confirmed
    );

    const lines: string[] = [
      `☀️ GIAO BAN SÁNG CVN ACOUSTICS (${todayVN})`,
      `1) ⚙️ Tải máy Amor CNC: ${cncPlan.totalSheets} tấm (${cncPlan.batches.length} ca gộp) ≈ ${(cncPlan.totalMinutes / 60).toFixed(1)}h${cncPlan.estimatedShiftDays > 1.1 ? " ⚠ QUÁ TẢI >1 CA" : ""}`,
      `2) 📦 Thiếu tấm ATP: ${
        atpShortages.length > 0
          ? atpShortages
              .slice(0, 4)
              .map((r) => `${r.petCode} ${r.thicknessMm}mm thiếu ${r.shortageSheets}t`)
              .join("; ")
          : "✓ Đủ tấm cho toàn bộ lệnh đang mở"
      }`,
      `3) 💰 Công nợ đã nghiệm thu cần đòi: ${formatVnd(totalArVnd)} (${unpaidAccepted.length} đơn) • Chờ cọc: ${waitingDeposit.length} đơn`,
      `4) ⏱ Đơn đến hạn hôm nay / quá hạn: ${dueTodayOrOverdue.length} lệnh${
        dueTodayOrOverdue.length > 0
          ? ` (${dueTodayOrOverdue
              .slice(0, 3)
              .map((o) => o.order_code)
              .join(", ")})`
          : ""
      }`,
      `5) 🔧 Máy công cụ mượn quá hạn: ${overdueTools.length} máy`,
    ];

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
    if (appUrl) lines.push(`\n🔗 Mở CVN Flow: ${appUrl}`);

    const briefingText = lines.join("\n");
    const telegramSent = await sendTelegramPlain(briefingText);

    let pushSent = 0;
    try {
      const pushRes = await sendPushToRoles({
        roles: ["GM", "MANAGER", "ACCOUNTANT", "QS"],
        title: `☀️ Giao ban sáng CVN: ${cncPlan.totalSheets}t CNC • Công nợ ${formatVnd(totalArVnd)}`,
        body: `${atpShortages.length} mã thiếu ATP • ${dueTodayOrOverdue.length} đơn gấp • ${waitingDeposit.length} đơn chờ cọc`,
        url: "/dashboard",
        tag: `morning-briefing-${todayVN}`,
      });
      pushSent = pushRes.sent;
    } catch {
      // ignore push errors
    }

    return {
      mode: "morning-briefing",
      telegramSent,
      pushSent,
      preview: briefingText,
      metrics: {
        cncSheets: cncPlan.totalSheets,
        cncHours: Number((cncPlan.totalMinutes / 60).toFixed(1)),
        atpShortagesCount: atpShortages.length,
        totalArVnd,
        dueTodayOrOverdueCount: dueTodayOrOverdue.length,
        overdueToolsCount: overdueTools.length,
      },
    };
  }

  if (mode === "weekly-report") {
    const sevenDaysAgo = Date.now() - 7 * 24 * 3600000;
    const weeklyOrders = orders.filter(
      (o) => new Date(o.created_at).getTime() >= sevenDaysAgo
    );
    const summary = buildFactoryContextSummary(
      weeklyOrders,
      inventory,
      profileMap,
      "7 ngày gần nhất"
    );

    let reportText: string;
    if (isGeminiConfigured()) {
      reportText = await callGemini({
        systemInstruction:
          "Viết báo cáo tổng kết tuần ngắn gọn (<1500 ký tự) bằng tiếng Việt gửi nhóm Telegram Ban Giám Đốc xưởng PET-CNC dựa trên JSON sau. Chỉ dùng số liệu có trong JSON.",
        contents: [{ role: "user", parts: [{ text: JSON.stringify(summary) }] }],
        temperature: 0.2,
      });
    } else {
      reportText = buildDeterministicExecutiveReport(summary);
    }

    const telegramSent = await sendTelegramPlain(reportText);
    return {
      mode: "weekly-report",
      ordersAnalyzed: weeklyOrders.length,
      telegramSent,
      preview: reportText,
    };
  }

  // Default: SLA Watchdog + Critical Inventory Alert + Pipeline AR/Deposit + Overdue Tools
  const breaches = detectSlaBreaches(orders);
  const criticalStock = computeInventoryForecast(orders, inventory).filter(
    (f) => f.riskLevel === "CRITICAL"
  );
  const pipelineAlerts = detectPipelineBottlenecks(pipelines, orders);

  if (
    breaches.length === 0 &&
    criticalStock.length === 0 &&
    pipelineAlerts.length === 0 &&
    overdueTools.length === 0
  ) {
    return {
      mode: "sla-watchdog",
      breachesCount: 0,
      criticalStockCount: 0,
      pipelineAlertsCount: 0,
      overdueToolsCount: 0,
      telegramSent: false,
      message:
        "Không có đơn nghẽn SLA, công nợ quá hạn, dụng cụ quá hạn hay mã PET tồn kho nguy hiểm.",
    };
  }

  const lines: string[] = ["🚨 CẢNH BÁO TỰ ĐỘNG CVN FLOW"];
  if (pipelineAlerts.length > 0) {
    lines.push(`\n💰 RADAR CÔNG NỢ & ĐƯỜNG ỐNG 8 CỔNG (${pipelineAlerts.length} việc kẹt):`);
    for (const p of pipelineAlerts.slice(0, 6)) {
      lines.push(`• ${p.projectCode} (${p.ownerLabel}): ${p.title}`);
    }
  }
  if (breaches.length > 0) {
    lines.push(`\n⏱ Đang có ${breaches.length} điểm nghẽn / hạn giao gấp:`);
    for (const b of breaches.slice(0, 8)) {
      lines.push(`• ${b.orderCode} (${b.targetRole}): ${b.message}`);
    }
  }
  if (criticalStock.length > 0) {
    lines.push(`\n📦 Cảnh báo ${criticalStock.length} mã PET tồn kho thấp:`);
    for (const c of criticalStock.slice(0, 6)) {
      lines.push(
        `• ${c.item.pet_code} (${c.item.thickness_mm}mm): Còn ${c.item.stock_sheets} tấm — Gợi ý nhập ${c.recommendedOrderSheets} tấm`
      );
    }
  }
  if (overdueTools.length > 0) {
    lines.push(`\n🔧 Máy công cụ mượn QUÁ HẠN chưa trả (${overdueTools.length}):`);
    for (const t of overdueTools.slice(0, 6)) {
      lines.push(
        `• ${t.item_code} ${t.item_name} — ${t.borrowed_by_name || "Chưa rõ người mượn"} (CT: ${t.borrowed_project || "—"}, hẹn trả: ${t.expected_return_date || "Quá hạn"})`
      );
    }
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (appUrl) {
    lines.push(`\n🔗 Mở hệ thống: ${appUrl}`);
  }

  const telegramSent = await sendTelegramPlain(lines.join("\n"));

  let pushSent = 0;
  try {
    const pushTitleParts: string[] = [];
    if (pipelineAlerts.length > 0) pushTitleParts.push(`${pipelineAlerts.length} công nợ/pipeline`);
    if (breaches.length > 0) pushTitleParts.push(`${breaches.length} đơn chậm`);
    if (criticalStock.length > 0) pushTitleParts.push(`${criticalStock.length} PET thấp`);
    if (overdueTools.length > 0) pushTitleParts.push(`${overdueTools.length} máy quá hạn`);

    const pushBody = pipelineAlerts[0]
      ? `${pipelineAlerts[0].projectCode}: ${pipelineAlerts[0].title}`
      : breaches[0]
      ? `${breaches[0].orderCode} (${breaches[0].targetRole}): ${breaches[0].message}`
      : overdueTools[0]
      ? `Máy quá hạn: ${overdueTools[0].item_name} (${overdueTools[0].borrowed_by_name || "—"})`
      : `Có ${criticalStock.length} mã PET tồn kho dưới mức tối thiểu.`;

    const pushResult = await sendPushToRoles({
      roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
      title: `Cảnh báo CVN: ${pushTitleParts.join(" / ")}`,
      body: pushBody,
      url: pipelineAlerts.length > 0 ? "/pipeline" : "/ai-assistant",
      tag: "sla-watchdog-daily",
    });
    pushSent = pushResult.sent;
  } catch (err) {
    console.error("SLA Watchdog push failed:", err);
  }

  return {
    mode: "sla-watchdog",
    breachesCount: breaches.length,
    criticalStockCount: criticalStock.length,
    pipelineAlertsCount: pipelineAlerts.length,
    overdueToolsCount: overdueTools.length,
    telegramSent,
    pushSent,
    breaches: breaches.slice(0, 10),
  };
}

// Vercel Cron gọi GET (bắt buộc fail-closed khi thiếu CRON_SECRET)
export async function GET(request: Request) {
  try {
    const cronSecret = (process.env.CRON_SECRET ?? "").trim();
    if (!cronSecret) {
      return NextResponse.json(
        { error: "CRON_SECRET chưa được cấu hình trên máy chủ." },
        { status: 500 }
      );
    }

    const authHeader = (request.headers.get("authorization") ?? "").trim();
    if (!timingSafeCompare(authHeader, `Bearer ${cronSecret}`)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const serviceSupabase = getServiceSupabase();
    if (!serviceSupabase) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Chưa cấu hình SUPABASE_SERVICE_ROLE_KEY cho Vercel Cron.",
      });
    }

    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get("mode");
    const mode =
      rawMode === "weekly-report" || rawMode === "morning-briefing"
        ? rawMode
        : "sla-watchdog";

    const todayVN = getTodayDateVN();
    const [ordersRes, invRes, profilesRes, pipelinesRes, toolsRes] =
      await Promise.all([
        serviceSupabase
          .from("production_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        serviceSupabase.from("warehouse_inventory").select("*"),
        serviceSupabase.from("profiles").select("*"),
        serviceSupabase
          .from("project_pipelines")
          .select("*")
          .neq("current_gate", "CLOSED_PAID")
          .limit(300),
        serviceSupabase
          .from("workshop_supplies_tools")
          .select(
            "item_code, item_name, borrowed_by_name, borrowed_project, expected_return_date"
          )
          .eq("status", "BORROWED")
          .lt("expected_return_date", todayVN),
      ]);

    if (ordersRes.error || invRes.error || profilesRes.error) {
      throw new Error(
        ordersRes.error?.message ||
          invRes.error?.message ||
          profilesRes.error?.message ||
          "Lỗi truy vấn dữ liệu Supabase."
      );
    }

    const result = await runAutomation(
      (ordersRes.data ?? []) as ProductionOrder[],
      (invRes.data ?? []) as WarehouseInventory[],
      (profilesRes.data ?? []) as Profile[],
      mode,
      pipelinesRes.error ? [] : ((pipelinesRes.data ?? []) as ProjectPipeline[]),
      toolsRes.error ? [] : ((toolsRes.data ?? []) as BorrowedToolAlert[])
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("SLA watchdog GET error:", err);
    return NextResponse.json({ error: "Lỗi chạy SLA Watchdog." }, { status: 500 });
  }
}

// Quản lý bấm quét thủ công từ UI (GM là chế độ chỉ xem read-only nên không kích hoạt broadcast)
export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["MANAGER"],
      "Chỉ Quản lý / Kỹ thuật được kích hoạt quét & gửi cảnh báo SLA."
    );
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get("mode");
    const mode =
      rawMode === "weekly-report" || rawMode === "morning-briefing"
        ? rawMode
        : "sla-watchdog";

    const todayVN = getTodayDateVN();
    const [ordersRes, invRes, profilesRes, pipelinesRes, toolsRes] =
      await Promise.all([
        auth.supabase
          .from("production_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        auth.supabase.from("warehouse_inventory").select("*"),
        auth.supabase.from("profiles").select("*"),
        auth.supabase
          .from("project_pipelines")
          .select("*")
          .neq("current_gate", "CLOSED_PAID")
          .limit(300),
        auth.supabase
          .from("workshop_supplies_tools")
          .select(
            "item_code, item_name, borrowed_by_name, borrowed_project, expected_return_date"
          )
          .eq("status", "BORROWED")
          .lt("expected_return_date", todayVN),
      ]);

    if (ordersRes.error || invRes.error || profilesRes.error) {
      throw new Error("Không thể tải dữ liệu xưởng để quét SLA.");
    }

    const result = await runAutomation(
      (ordersRes.data ?? []) as ProductionOrder[],
      (invRes.data ?? []) as WarehouseInventory[],
      (profilesRes.data ?? []) as Profile[],
      mode,
      pipelinesRes.error ? [] : ((pipelinesRes.data ?? []) as ProjectPipeline[]),
      toolsRes.error ? [] : ((toolsRes.data ?? []) as BorrowedToolAlert[])
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("SLA watchdog POST error:", err);
    return NextResponse.json({ error: "Lỗi kích hoạt quét SLA." }, { status: 500 });
  }
}
