import { callGemini, isGeminiConfigured, type GeminiContent } from "./gemini";

export type AiExecutionMode = "FAST" | "DEEP" | "CROSS_CHECK";

export interface MultiAiResult {
  text: string;
  modeUsed: AiExecutionMode;
  engines: string[];
  engineLabel: string;
  latencyMs: number;
  fallbackNotice: string | null;
}

export function getFastGeminiModel(): string {
  return (process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite").trim();
}

export function getDeepGeminiModel(): string {
  return (process.env.GEMINI_DEEP_MODEL ?? "gemini-3.8-flash").trim();
}

export function getBackupGeminiModel(): string {
  return "gemini-3.1-flash-lite";
}

export function isGroqConfigured(): boolean {
  const key = (process.env.GROQ_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-groq"));
}

async function callGroqFree(options: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<string> {
  const apiKey = (process.env.GROQ_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("Chưa cấu hình GROQ_API_KEY.");
  const model = (process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile").trim();
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      model,
      temperature: options.temperature ?? 0.2,
      messages: [
        { role: "system", content: options.systemInstruction },
        ...options.messages,
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Groq miễn phí tạm bận (${res.status}).`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Groq không trả về nội dung.");
  return text;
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
 * Bộ định tuyến Multi-AI 100% MIỄN PHÍ cho CVN Flow (0đ kinh phí):
 * - FAST: Gemini 3.5 Flash Lite (siêu nhanh) → Auto-Fallback sang 3.1 Flash Lite / Groq
 * - DEEP: Gemini 3.8 Flash (bản Flash suy luận sâu mới nhất, cùng key miễn phí) → Fallback 3.5 Lite
 * - CROSS_CHECK: Chạy song song 2 AI độc lập (Gemini 3.8 Flash × Gemini 3.5 Kiểm toán viên,
 *   hoặc Gemini × Groq Llama 70B miễn phí nếu gắn GROQ_API_KEY) rồi đối chiếu chéo chống bịa số!
 */
export async function runMultiAiText(options: {
  mode: AiExecutionMode;
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<MultiAiResult> {
  const t0 = Date.now();
  const hasGemini = isGeminiConfigured();
  const hasGroq = isGroqConfigured();

  if (!hasGemini && !hasGroq) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY.");
  }

  const fastModel = getFastGeminiModel();
  const deepModel = getDeepGeminiModel();
  const backupModel = getBackupGeminiModel();

  // 1. MODE FAST (Siêu nhanh 0đ)
  if (options.mode === "FAST") {
    if (hasGemini) {
      try {
        const text = await callGemini({
          systemInstruction: options.systemInstruction,
          contents: toGeminiContents(options.messages),
          temperature: options.temperature ?? 0.25,
          modelOverride: fastModel,
        });
        return {
          text,
          modeUsed: "FAST",
          engines: ["GEMINI_FAST"],
          engineLabel: `⚡ ${fastModel} (Miễn phí)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch {
        const text = await callGemini({
          systemInstruction: options.systemInstruction,
          contents: toGeminiContents(options.messages),
          temperature: options.temperature ?? 0.25,
          modelOverride: backupModel,
        });
        return {
          text,
          modeUsed: "FAST",
          engines: ["GEMINI_BACKUP"],
          engineLabel: `🔄 ${backupModel} (Dự phòng 0đ)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: `${fastModel} tạm bận — đã tự chuyển sang ${backupModel}.`,
        };
      }
    }

    const text = await callGroqFree({
      systemInstruction: options.systemInstruction,
      messages: options.messages,
      temperature: options.temperature ?? 0.25,
    });
    return {
      text,
      modeUsed: "FAST",
      engines: ["GROQ_FREE"],
      engineLabel: "⚡ Groq Llama 70B (Miễn phí)",
      latencyMs: Date.now() - t0,
      fallbackNotice: null,
    };
  }

  // 2. MODE DEEP (Suy luận sâu 0đ — Gemini 3.8 Flash)
  if (options.mode === "DEEP") {
    const deepInstruction = `${options.systemInstruction}\n\nCHẾ ĐỘ SUY LUẬN CHUYÊN SÂU: Hãy phân tích kỹ nguyên nhân gốc rễ, chỉ rõ số liệu bằng chứng, đối chiếu chặt chẽ 15 nhóm quy chuẩn CVN và đề xuất phương án hành động thực tế nhất cho xưởng <20 người.`;

    if (hasGemini) {
      try {
        const text = await callGemini({
          systemInstruction: deepInstruction,
          contents: toGeminiContents(options.messages),
          temperature: options.temperature ?? 0.2,
          modelOverride: deepModel,
        });
        return {
          text,
          modeUsed: "DEEP",
          engines: ["GEMINI_DEEP"],
          engineLabel: `🧠 ${deepModel} (Chuyên sâu 0đ)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch {
        const text = await callGemini({
          systemInstruction: deepInstruction,
          contents: toGeminiContents(options.messages),
          temperature: options.temperature ?? 0.2,
          modelOverride: fastModel,
        });
        return {
          text,
          modeUsed: "DEEP",
          engines: ["GEMINI_FAST"],
          engineLabel: `🔄 ${fastModel} (Dự phòng Chuyên sâu)`,
          latencyMs: Date.now() - t0,
          fallbackNotice: `${deepModel} tạm bận — đã tự chuyển sang ${fastModel}.`,
        };
      }
    }

    const text = await callGroqFree({
      systemInstruction: deepInstruction,
      messages: options.messages,
      temperature: options.temperature ?? 0.2,
    });
    return {
      text,
      modeUsed: "DEEP",
      engines: ["GROQ_FREE"],
      engineLabel: "🧠 Groq Llama 70B (Miễn phí)",
      latencyMs: Date.now() - t0,
      fallbackNotice: null,
    };
  }

  // 3. MODE CROSS_CHECK (Kiểm toán chéo 2 AI Song song 100% Miễn phí!)
  const auditorInstruction = `${options.systemInstruction}\n\nVAI TRÒ KIỂM TOÁN VIÊN PHẢN BIỆN ĐỘC LẬP: Hãy kiểm tra cực kỳ khắt khe từng con số, mã đơn, công thức (÷0,6, hao hụt 15%/20% vs KPI <3%, lỗi L1/L2/L3) và chỉ thẳng ra các rủi ro tiềm ẩn hoặc điểm dễ tính nhầm.`;

  const engineAPromise = hasGemini
    ? callGemini({
        systemInstruction: options.systemInstruction,
        contents: toGeminiContents(options.messages),
        temperature: 0.2,
        modelOverride: deepModel,
      })
    : callGroqFree({
        systemInstruction: options.systemInstruction,
        messages: options.messages,
        temperature: 0.2,
      });

  const engineBLabel = hasGroq ? "Groq Llama 70B" : fastModel;
  const engineBPromise = hasGroq
    ? callGroqFree({
        systemInstruction: auditorInstruction,
        messages: options.messages,
        temperature: 0.15,
      })
    : callGemini({
        systemInstruction: auditorInstruction,
        contents: toGeminiContents(options.messages),
        temperature: 0.15,
        modelOverride: fastModel,
      });

  const [resA, resB] = await Promise.allSettled([engineAPromise, engineBPromise]);
  const aOk = resA.status === "fulfilled";
  const bOk = resB.status === "fulfilled";

  if (aOk && bOk) {
    try {
      const synthesized = await callGemini({
        systemInstruction: `Bạn là Trọng tài Kiểm toán Chéo AI của CVN Acoustics.
Nhiệm vụ: Đối chiếu 2 bản phân tích độc lập từ **AI #1 (${deepModel})** và **AI #2 (${engineBLabel} — Kiểm toán viên)** để viết ra 1 câu trả lời duy nhất chính xác tuyệt đối, KHÔNG bịa số.
Cấu trúc:
- Phần trên: Câu trả lời chuẩn xác, đầy đủ và rõ ràng nhất.
- Cuối cùng thêm mục ngắn: **### 🛡️ Kết quả Kiểm toán Chéo (2 AI Song song — 0đ)** gồm 2 ý:
  - Điểm 2 AI đồng thuận 100%
  - Điểm kiểm toán viên bổ sung / cảnh báo cần anh kiểm tra kỹ.`,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `--- AI #1 (${deepModel}) ---\n${resA.value}\n\n--- AI #2 (${engineBLabel}) ---\n${resB.value}`,
              },
            ],
          },
        ],
        temperature: 0.15,
        modelOverride: fastModel,
      });

      return {
        text: synthesized,
        modeUsed: "CROSS_CHECK",
        engines: ["AI_1", "AI_2"],
        engineLabel: `🛡️ Kiểm toán chéo (${deepModel} × ${engineBLabel})`,
        latencyMs: Date.now() - t0,
        fallbackNotice: null,
      };
    } catch {
      return {
        text: `### 🧠 Phân tích chính (${deepModel})\n${resA.value}\n\n---\n### 🛡️ Đối chiếu kiểm toán (${engineBLabel})\n${resB.value}`,
        modeUsed: "CROSS_CHECK",
        engines: ["AI_1", "AI_2"],
        engineLabel: `🛡️ Song song (${deepModel} + ${engineBLabel})`,
        latencyMs: Date.now() - t0,
        fallbackNotice: null,
      };
    }
  }

  if (aOk) {
    return {
      text: resA.value,
      modeUsed: "CROSS_CHECK",
      engines: ["AI_1"],
      engineLabel: `🧠 ${deepModel} (Dự phòng tự động)`,
      latencyMs: Date.now() - t0,
      fallbackNotice: `AI kiểm toán #2 tạm bận — đã trả kết quả đầy đủ từ ${deepModel}.`,
    };
  }

  if (bOk) {
    return {
      text: resB.value,
      modeUsed: "CROSS_CHECK",
      engines: ["AI_2"],
      engineLabel: `⚡ ${engineBLabel} (Dự phòng tự động)`,
      latencyMs: Date.now() - t0,
      fallbackNotice: `${deepModel} tạm bận — đã trả kết quả đầy đủ từ ${engineBLabel}.`,
    };
  }

  throw new Error("Dịch vụ AI tạm thời quá tải. Vui lòng thử lại sau vài giây.");
}
