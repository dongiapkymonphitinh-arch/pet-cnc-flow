import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { isGeminiConfigured } from "@/lib/ai/gemini";
import { getGrokModel, isGrokConfigured } from "@/lib/ai/grok";

export async function GET() {
  const auth = await requireActiveProfile(
    ["GM", "MANAGER", "ACCOUNTANT", "QS"],
    "Chỉ Ban Giám Đốc, Quản lý, QS và Kế toán xem trạng thái động cơ AI."
  );
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    ok: true,
    geminiReady: isGeminiConfigured(),
    geminiModel: (process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim(),
    grokReady: isGrokConfigured(),
    grokModel: getGrokModel(),
  });
}
