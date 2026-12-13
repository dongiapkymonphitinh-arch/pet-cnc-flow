import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  buildDeterministicExecutiveReport,
  buildFactoryContextSummary,
  computeInventoryForecast,
  detectSlaBreaches,
} from "@/lib/ai/factoryAnalytics";
import { callGemini, isGeminiConfigured } from "@/lib/ai/gemini";
import { sendPushToRoles } from "@/lib/push/serverPush";
import type { ProductionOrder, Profile, WarehouseInventory } from "@/lib/types";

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

async function sendTelegramPlain(message: string): Promise<boolean> {
  const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!enabled || !token || !chatId) return false;

  const trimmed = message.length > 3700 ? message.slice(0, 3700) + "\n..." : message;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: trimmed,
      disable_web_page_preview: true,
    }),
  });
  return res.ok;
}

async function runAutomation(
  orders: ProductionOrder[],
  inventory: WarehouseInventory[],
  profiles: Profile[],
  mode: string
) {
  const profileMap: Record<string, Profile> = {};
  for (const p of profiles) profileMap[p.id] = p;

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

  // Default: SLA Watchdog + Critical Inventory Alert
  const breaches = detectSlaBreaches(orders);
  const criticalStock = computeInventoryForecast(orders, inventory).filter(
    (f) => f.riskLevel === "CRITICAL"
  );

  if (breaches.length === 0 && criticalStock.length === 0) {
    return {
      mode: "sla-watchdog",
      breachesCount: 0,
      criticalStockCount: 0,
      telegramSent: false,
      message: "Không có đơn nghẽn SLA hay mã PET tồn kho nguy hiểm.",
    };
  }

  const lines: string[] = ["🚨 CẢNH BÁO TỰ ĐỘNG PET-CNC FLOW"];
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

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (appUrl) {
    lines.push(`\n🔗 Mở hệ thống: ${appUrl}`);
  }

  const telegramSent = await sendTelegramPlain(lines.join("\n"));

  const pushResult = await sendPushToRoles({
    roles: ["MANAGER", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
    title: `🚨 Cảnh báo xưởng: ${breaches.length} đơn chậm / ${criticalStock.length} mã PET thấp`,
    body: breaches[0]
      ? `${breaches[0].orderCode} (${breaches[0].targetRole}): ${breaches[0].message}`
      : `Có ${criticalStock.length} mã PET tồn kho dưới mức tối thiểu.`,
    url: "/ai-assistant",
    tag: "sla-watchdog-daily",
  });

  return {
    mode: "sla-watchdog",
    breachesCount: breaches.length,
    criticalStockCount: criticalStock.length,
    telegramSent,
    pushSent: pushResult.sent,
    breaches: breaches.slice(0, 10),
  };
}

// Vercel Cron gọi GET
export async function GET(request: Request) {
  try {
    const cronSecret = (process.env.CRON_SECRET ?? "").trim();
    if (cronSecret) {
      const authHeader = request.headers.get("authorization");
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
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
    const mode = searchParams.get("mode") || "sla-watchdog";

    const [ordersRes, invRes, profilesRes] = await Promise.all([
      serviceSupabase
        .from("production_orders")
        .select("*")
        .order("created_at", { ascending: false }),
      serviceSupabase.from("warehouse_inventory").select("*"),
      serviceSupabase.from("profiles").select("*"),
    ]);

    const result = await runAutomation(
      (ordersRes.data ?? []) as ProductionOrder[],
      (invRes.data ?? []) as WarehouseInventory[],
      (profilesRes.data ?? []) as Profile[],
      mode
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi chạy SLA Watchdog.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// Quản lý / Giám đốc bấm quét thủ công từ UI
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

    if (!myProfile || !["MANAGER", "GM"].includes(myProfile.role)) {
      return NextResponse.json(
        { error: "Chỉ Quản lý hoặc Ban Giám Đốc được kích hoạt quét SLA." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") || "sla-watchdog";

    const [ordersRes, invRes, profilesRes] = await Promise.all([
      supabase
        .from("production_orders")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase.from("warehouse_inventory").select("*"),
      supabase.from("profiles").select("*"),
    ]);

    const result = await runAutomation(
      (ordersRes.data ?? []) as ProductionOrder[],
      (invRes.data ?? []) as WarehouseInventory[],
      (profilesRes.data ?? []) as Profile[],
      mode
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lỗi kích hoạt quét SLA.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
