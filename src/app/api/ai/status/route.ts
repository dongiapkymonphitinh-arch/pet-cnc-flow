import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { isGeminiConfigured } from "@/lib/ai/gemini";
import {
  getDeepGeminiModel,
  getFastGeminiModel,
  isGroqConfigured,
} from "@/lib/ai/multiAi";

export async function GET() {
  const auth = await requireActiveProfile(
    ["GM", "MANAGER", "ACCOUNTANT", "QS"],
    "Chỉ Ban Giám Đốc, Quản lý, QS và Kế toán xem trạng thái động cơ AI."
  );
  if (!auth.ok) return auth.response;

  const geminiReady = isGeminiConfigured();
  const groqReady = isGroqConfigured();

  return NextResponse.json({
    ok: true,
    geminiReady,
    fastModel: getFastGeminiModel(),
    deepModel: getDeepGeminiModel(),
    groqReady,
    freeDualReady: geminiReady,
  });
}
