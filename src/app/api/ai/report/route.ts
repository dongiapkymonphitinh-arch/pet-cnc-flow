import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import {
  buildDeterministicExecutiveReport,
  buildFactoryContextSummary,
} from "@/lib/ai/factoryAnalytics";
import { buildCvnAiBrainPrompt } from "@/lib/ai/cvnKnowledgeBase";
import { isGeminiConfigured } from "@/lib/ai/gemini";
import { isGrokConfigured } from "@/lib/ai/grok";
import { normalizeAiMode, runMultiAiText } from "@/lib/ai/multiAi";
import {
  getTodayDateVN,
  type ProductionOrder,
  type Profile,
  type WarehouseInventory,
} from "@/lib/types";

type PeriodFilter = "WEEK" | "MONTH" | "QUARTER" | "ALL";

const VALID_PERIODS: PeriodFilter[] = ["WEEK", "MONTH", "QUARTER", "ALL"];

const PERIOD_LABELS: Record<PeriodFilter, string> = {
  WEEK: "Tuần này",
  MONTH: "Tháng này",
  QUARTER: "Quý này",
  ALL: "Toàn bộ thời gian",
};

function getPeriodStartVN(period: PeriodFilter): Date | null {
  if (period === "ALL") return null;
  const todayVN = getTodayDateVN(); // YYYY-MM-DD in Asia/Ho_Chi_Minh
  const [y, m, d] = todayVN.split("-").map(Number);

  if (period === "WEEK") {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayOfWeek = dt.getUTCDay(); // 0 = Sun
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    dt.setUTCDate(dt.getUTCDate() - diffToMon);
    const monStr = dt.toISOString().slice(0, 10);
    return new Date(`${monStr}T00:00:00+07:00`);
  }
  if (period === "MONTH") {
    return new Date(
      `${y}-${String(m).padStart(2, "0")}-01T00:00:00+07:00`
    );
  }
  const quarterMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return new Date(
    `${y}-${String(quarterMonth).padStart(2, "0")}-01T00:00:00+07:00`
  );
}

async function sendTelegramReportSummary(text: string): Promise<boolean> {
  const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!enabled || !token || !chatId) return false;

  try {
    const trimmed = text.length > 3600 ? text.slice(0, 3600) + "\n..." : text;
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
    console.error("sendTelegramReportSummary error:", err);
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["GM", "MANAGER", "ACCOUNTANT", "QS"],
      "Chỉ Ban Giám Đốc, Quản lý, Kỹ sư QS và Kế toán được tạo báo cáo AI."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      period?: unknown;
      sendToTelegram?: unknown;
      mode?: unknown;
    };
    const aiMode = normalizeAiMode(body.mode);
    const rawPeriod = String(body.period ?? "MONTH") as PeriodFilter;
    const period: PeriodFilter = VALID_PERIODS.includes(rawPeriod)
      ? rawPeriod
      : "MONTH";
    // Ban Giám Đốc ở chế độ chỉ xem (read-only), không phát broadcast Telegram
    const sendToTelegram =
      Boolean(body.sendToTelegram) && auth.profile.role !== "GM";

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
        { error: "Không thể tải dữ liệu từ Supabase để tổng hợp báo cáo." },
        { status: 500 }
      );
    }

    const allOrders = (ordersRes.data ?? []) as ProductionOrder[];
    const inventory = (invRes.data ?? []) as WarehouseInventory[];
    const profiles = (profilesRes.data ?? []) as Profile[];

    const profileMap: Record<string, Profile> = {};
    for (const p of profiles) profileMap[p.id] = p;

    const start = getPeriodStartVN(period);
    const filteredOrders = start
      ? allOrders.filter((o) => new Date(o.created_at).getTime() >= start.getTime())
      : allOrders;

    const summary = buildFactoryContextSummary(
      filteredOrders,
      inventory,
      profileMap,
      PERIOD_LABELS[period]
    );

    let report: string;
    let usedGemini = false;
    let usedGrok = false;
    let engineLabel = "Thống kê tự động";
    let latencyMs = 0;
    let fallbackNotice: string | null = null;

    if (isGeminiConfigured() || isGrokConfigured()) {
      const cvnReportBrain = buildCvnAiBrainPrompt("REPORT", auth.profile.role);
      const systemInstruction = `Bạn là Giám đốc Vận hành & Chuyên gia Lean Manufacturing tại xưởng gia công tấm tiêu âm PET Acoustic (CVN Acoustics).
Hãy viết BÁO CÁO ĐIỀU HÀNH BẰNG TIẾNG VIỆT rõ ràng, súc tích, thực tế dựa TUYỆT ĐỐI trên số liệu JSON được cung cấp (không bịa thêm con số hoặc mã đơn không có trong dữ liệu), và ĐỐI CHIẾU với chuẩn KPI chính thức của CVN bên dưới.

${cvnReportBrain}

Cấu trúc bắt buộc gồm 5 mục Markdown rõ ràng:
## 📊 BÁO CÁO ĐIỀU HÀNH XƯỞNG PET (${PERIOD_LABELS[period]})
### 1. Điểm sáng & Kết quả sản xuất (đối chiếu KPI-A ≥ 30 tấm/ngày & hao hụt xưởng < 3%)
### 2. Điểm nghẽn quy trình & Cảnh báo SLA
### 3. Truy vết Nguyên nhân Lỗi (L1 Bản vẽ / L2 Thao tác / L3 Máy Amor / Vật tư NCC) & Đánh giá Công bằng Nhân sự
### 4. Dự báo Tồn kho & Kế hoạch Nhập vật tư PET
### 5. Top 3 Hành động ưu tiên ngay`;

      const aiRes = await runMultiAiText({
        mode: aiMode,
        systemInstruction,
        messages: [
          {
            role: "user",
            content: `Dữ liệu thực tế từ hệ thống CVN Flow:\n${JSON.stringify(
              summary
            )}`,
          },
        ],
        temperature: 0.25,
      });

      report = aiRes.text;
      usedGemini = aiRes.engines.includes("GEMINI");
      usedGrok = aiRes.engines.includes("GROK");
      engineLabel = aiRes.engineLabel;
      latencyMs = aiRes.latencyMs;
      fallbackNotice = aiRes.fallbackNotice;
    } else {
      report = buildDeterministicExecutiveReport(summary);
    }

    let telegramSent = false;
    if (sendToTelegram) {
      telegramSent = await sendTelegramReportSummary(report);
    }

    return NextResponse.json({
      ok: true,
      usedGemini,
      usedGrok,
      engineLabel,
      latencyMs,
      fallbackNotice,
      report,
      summary,
      telegramSent,
    });
  } catch (err) {
    console.error("ai report error:", err);
    const msg = err instanceof Error ? err.message : "Không thể tạo báo cáo AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
