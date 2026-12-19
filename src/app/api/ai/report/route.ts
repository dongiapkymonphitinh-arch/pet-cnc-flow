import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  buildDeterministicExecutiveReport,
  buildFactoryContextSummary,
} from "@/lib/ai/factoryAnalytics";
import { callGemini, isGeminiConfigured } from "@/lib/ai/gemini";
import type { ProductionOrder, Profile, WarehouseInventory } from "@/lib/types";

type PeriodFilter = "WEEK" | "MONTH" | "QUARTER" | "ALL";

const PERIOD_LABELS: Record<PeriodFilter, string> = {
  WEEK: "Tuần này",
  MONTH: "Tháng này",
  QUARTER: "Quý này",
  ALL: "Toàn bộ thời gian",
};

function getPeriodStart(period: PeriodFilter): Date | null {
  if (period === "ALL") return null;
  const now = new Date();
  if (period === "WEEK") {
    const day = now.getDay();
    const diffToMon = day === 0 ? 6 : day - 1;
    const start = new Date(now);
    start.setDate(now.getDate() - diffToMon);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === "MONTH") {
    return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  }
  const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
  return new Date(now.getFullYear(), quarterMonth, 1, 0, 0, 0, 0);
}

async function sendTelegramReportSummary(text: string): Promise<boolean> {
  const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!enabled || !token || !chatId) return false;

  const trimmed = text.length > 3600 ? text.slice(0, 3600) + "\n..." : text;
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
        { error: "Chỉ Ban Giám Đốc, Quản lý và Kế toán được tạo báo cáo AI." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      period?: PeriodFilter;
      sendToTelegram?: boolean;
    };
    const period: PeriodFilter = body.period ?? "MONTH";
    const sendToTelegram = Boolean(body.sendToTelegram);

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

    const start = getPeriodStart(period);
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

    if (isGeminiConfigured()) {
      const systemInstruction = `Bạn là Giám đốc Vận hành & Chuyên gia Lean Manufacturing tại xưởng gia công tấm tiêu âm PET Acoustic (quy mô <20 nhân sự).
Hãy viết BÁO CÁO ĐIỀU HÀNH BẰNG TIẾNG VIỆT rõ ràng, súc tích, thực tế dựa TUYỆT ĐỐI trên số liệu JSON được cung cấp (không bịa thêm con số hoặc mã đơn không có trong dữ liệu).
Cấu trúc bắt buộc gồm 5 mục Markdown rõ ràng:
## 📊 BÁO CÁO ĐIỀU HÀNH XƯỞNG PET (${PERIOD_LABELS[period]})
### 1. Điểm sáng & Kết quả sản xuất
### 2. Điểm nghẽn quy trình & Cảnh báo SLA
### 3. Truy vết Nguyên nhân Lỗi & Đánh giá Công bằng Nhân sự (tách bạch lỗi cá nhân vs lỗi máy/vật tư NCC/file kỹ thuật để đề xuất thưởng/đào tạo)
### 4. Dự báo Tồn kho & Kế hoạch Nhập vật tư PET
### 5. Top 3 Hành động ưu tiên ngay`;

      report = await callGemini({
        systemInstruction,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Dữ liệu thực tế từ hệ thống PET-CNC Flow:\n${JSON.stringify(
                  summary
                )}`,
              },
            ],
          },
        ],
        temperature: 0.25,
      });
      usedGemini = true;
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
      report,
      summary,
      telegramSent,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Không thể tạo báo cáo AI.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
