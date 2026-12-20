import { callGemini, isGeminiConfigured, type GeminiContent } from "./gemini";
import { callGrok, getGrokModel, isGrokConfigured } from "./grok";

export type AiExecutionMode = "FAST" | "DEEP" | "CROSS_CHECK";

export interface MultiAiResult {
  text: string;
  modeUsed: AiExecutionMode;
  engines: string[];
  engineLabel: string;
  latencyMs: number;
  fallbackNotice: string | null;
}

export function normalizeAiMode(raw: unknown): AiExecutionMode {
  const s = String(raw ?? "FAST").toUpperCase();
  if (s === "DEEP" || s === "CROSS_CHECK") return s;
  return "FAST";
}

function toGeminiContents(
  messages: Array<{ role: "user" | "assistant"; content: string }>
): GeminiContent[] {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

/**
 * Bộ định tuyến Multi-AI Thông minh cho CVN Flow:
 * - FAST: Gemini làm chính → Auto-Fallback sang Grok nếu Gemini lỗi
 * - DEEP: Grok làm chính → Auto-Fallback sang Gemini nếu Grok chưa có credit/lỗi
 * - CROSS_CHECK: Chạy song song Gemini + Grok cùng lúc rồi đối chiếu chéo chống bịa số
 */
export async function runMultiAiText(options: {
  mode: AiExecutionMode;
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<MultiAiResult> {
  const t0 = Date.now();
  const hasGemini = isGeminiConfigured();
  const hasGrok = isGrokConfigured();
  const grokName = `Grok (${getGrokModel()})`;
  const geminiName = `Gemini (${(process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim()})`;

  if (!hasGemini && !hasGrok) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY hoặc XAI_API_KEY.");
  }

  // 1. MODE FAST (Gemini primary -> Grok fallback)
  if (options.mode === "FAST") {
    if (hasGemini) {
      try {
        const text = await callGemini({
          systemInstruction: options.systemInstruction,
          contents: toGeminiContents(options.messages),
          temperature: options.temperature ?? 0.25,
        });
        return {
          text,
          modeUsed: "FAST",
          engines: ["GEMINI"],
          engineLabel: `⚡ ${geminiName}`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch (gemErr) {
        if (hasGrok) {
          const text = await callGrok({
            systemInstruction: options.systemInstruction,
            messages: options.messages,
            temperature: options.temperature ?? 0.25,
          });
          return {
            text,
            modeUsed: "FAST",
            engines: ["GROK"],
            engineLabel: `🔄 ${grokName} (Dự phòng)`,
            latencyMs: Date.now() - t0,
            fallbackNotice: `Gemini tạm bận (${
              gemErr instanceof Error ? gemErr.message : "timeout"
            }) — đã tự chuyển sang Grok.`,
          };
        }
        throw gemErr;
      }
    }

    const text = await callGrok({
      systemInstruction: options.systemInstruction,
      messages: options.messages,
      temperature: options.temperature ?? 0.25,
    });
    return {
      text,
      modeUsed: "FAST",
      engines: ["GROK"],
      engineLabel: `🧠 ${grokName}`,
      latencyMs: Date.now() - t0,
      fallbackNotice: null,
    };
  }

  // 2. MODE DEEP (Grok primary -> Gemini fallback)
  if (options.mode === "DEEP") {
    if (hasGrok) {
      try {
        const text = await callGrok({
          systemInstruction: options.systemInstruction,
          messages: options.messages,
          temperature: options.temperature ?? 0.2,
        });
        return {
          text,
          modeUsed: "DEEP",
          engines: ["GROK"],
          engineLabel: `🧠 ${grokName}`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch (grokErr) {
        if (hasGemini) {
          const text = await callGemini({
            systemInstruction: options.systemInstruction,
            contents: toGeminiContents(options.messages),
            temperature: options.temperature ?? 0.2,
          });
          return {
            text,
            modeUsed: "DEEP",
            engines: ["GEMINI"],
            engineLabel: `🔄 ${geminiName} (Dự phòng Grok)`,
            latencyMs: Date.now() - t0,
            fallbackNotice: `${
              grokErr instanceof Error ? grokErr.message : "Grok tạm gián đoạn"
            } — Hệ thống đã tự động dự phòng bằng Gemini.`,
          };
        }
        throw grokErr;
      }
    }

    const text = await callGemini({
      systemInstruction: options.systemInstruction,
      contents: toGeminiContents(options.messages),
      temperature: options.temperature ?? 0.2,
    });
    return {
      text,
      modeUsed: "DEEP",
      engines: ["GEMINI"],
      engineLabel: `🔄 ${geminiName} (Chưa gắn XAI_API_KEY)`,
      latencyMs: Date.now() - t0,
      fallbackNotice:
        "Chưa cấu hình XAI_API_KEY trên máy chủ — đang chạy bằng Gemini.",
    };
  }

  // 3. MODE CROSS_CHECK (Parallel Gemini + Grok -> Dual-AI Audit Synthesis)
  if (hasGemini && hasGrok) {
    const [gemSettled, grokSettled] = await Promise.allSettled([
      callGemini({
        systemInstruction: options.systemInstruction,
        contents: toGeminiContents(options.messages),
        temperature: 0.2,
      }),
      callGrok({
        systemInstruction: options.systemInstruction,
        messages: options.messages,
        temperature: 0.2,
      }),
    ]);

    const gemOk = gemSettled.status === "fulfilled";
    const grokOk = grokSettled.status === "fulfilled";

    if (gemOk && grokOk) {
      // Synthesize crisp executive cross-check verdict with Gemini (fast)
      try {
        const synthesized = await callGemini({
          systemInstruction: `Bạn là Trọng tài Kiểm toán Chéo AI của CVN Acoustics.
Nhiệm vụ: Tổng hợp 2 bản phân tích độc lập từ **Gemini** và **Grok** thành 1 câu trả lời duy nhất, chính xác tuyệt đối, giữ nguyên mọi số liệu/mã đơn thật và KHÔNG bịa thêm số liệu.
Cấu trúc bắt buộc:
- Trình bày câu trả lời hợp nhất sắc bén, đầy đủ nhất ở phần trên.
- Cuối cùng thêm 1 mục ngắn gọn: **### 🛡️ Kết quả Kiểm toán Chéo (Gemini × Grok)** nêu rõ:
  - Điểm 2 AI đồng thuận 100%
  - Điểm bổ sung hoặc chênh lệch cần Quản lý/Sếp lưu ý (nếu có).`,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `--- PHÂN TÍCH TỪ GEMINI ---\n${gemSettled.value}\n\n--- PHÂN TÍCH TỪ GROK ---\n${grokSettled.value}`,
                },
              ],
            },
          ],
          temperature: 0.15,
        });

        return {
          text: synthesized,
          modeUsed: "CROSS_CHECK",
          engines: ["GEMINI", "GROK"],
          engineLabel: `🛡️ Kiểm toán chéo (Gemini × Grok)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch {
        // If synthesis times out, still return structured side-by-side results!
        const combined = [
          `### 🧠 Phân tích từ ${grokName}`,
          grokSettled.value,
          `\n---\n### ⚡ Đối chiếu độc lập từ ${geminiName}`,
          gemSettled.value,
        ].join("\n\n");
        return {
          text: combined,
          modeUsed: "CROSS_CHECK",
          engines: ["GEMINI", "GROK"],
          engineLabel: `🛡️ Song song (Gemini + Grok)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      }
    }

    if (gemOk) {
      const grokReason =
        grokSettled.status === "rejected" && grokSettled.reason instanceof Error
          ? grokSettled.reason.message
          : "Grok chưa sẵn sàng";
      return {
        text: gemSettled.value,
        modeUsed: "CROSS_CHECK",
        engines: ["GEMINI"],
        engineLabel: `⚡ ${geminiName} (Grok tạm dự phòng)`,
        latencyMs: Date.now() - t0,
        fallbackNotice: `${grokReason} — Đã trả kết quả từ Gemini để không gián đoạn.`,
      };
    }

    if (grokOk) {
      const gemReason =
        gemSettled.status === "rejected" && gemSettled.reason instanceof Error
          ? gemSettled.reason.message
          : "Gemini tạm bận";
      return {
        text: grokSettled.value,
        modeUsed: "CROSS_CHECK",
        engines: ["GROK"],
        engineLabel: `🧠 ${grokName} (Gemini tạm dự phòng)`,
        latencyMs: Date.now() - t0,
        fallbackNotice: `${gemReason} — Đã trả kết quả từ Grok để không gián đoạn.`,
      };
    }

    throw new Error("Cả Gemini và Grok đều tạm thời gián đoạn. Vui lòng thử lại.");
  }

  // Only 1 engine configured when user chose CROSS_CHECK
  return runMultiAiText({
    ...options,
    mode: hasGemini ? "FAST" : "DEEP",
  });
}
