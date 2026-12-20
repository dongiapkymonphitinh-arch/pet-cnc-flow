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

export function getGroqModel(): string {
  return (process.env.GROQ_MODEL ?? "qwen/qwen3.8-27b").trim();
}

export function isGroqConfigured(): boolean {
  const key = (process.env.GROQ_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-groq"));
}

export function isOpenRouterConfigured(): boolean {
  const key = (process.env.OPENROUTER_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-openrouter"));
}

export function isXaiConfigured(): boolean {
  const key = (process.env.XAI_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-xai"));
}

async function callOpenAiCompatible(options: {
  endpoint: string;
  apiKey: string;
  model: string;
  providerName: string;
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const res = await fetch(options.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
      ...(options.extraHeaders ?? {}),
    },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      model: options.model,
      temperature: options.temperature ?? 0.2,
      messages: [
        { role: "system", content: options.systemInstruction },
        ...options.messages,
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(
      `${options.providerName} API error:`,
      res.status,
      errText.slice(0, 300)
    );
    throw new Error(`${options.providerName} tạm bận (${res.status}).`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error(`${options.providerName} không trả về nội dung.`);
  return text;
}

/**
 * Groq (console.groq.com) — API 100% MIỄN PHÍ (không cần thẻ), tốc độ siêu nhanh (LPU).
 * Tự động dự phòng giữa các model đang hoạt động: qwen/qwen3.8-27b -> openai/gpt-oss-120b -> openai/gpt-oss-20b.
 */
async function callGroqFree(options: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<string> {
  const apiKey = (process.env.GROQ_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("Chưa cấu hình GROQ_API_KEY.");
  const primaryModel = getGroqModel();
  const candidates = Array.from(
    new Set([primaryModel, "qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"])
  );

  let lastErr: unknown = null;
  for (const model of candidates) {
    try {
      return await callOpenAiCompatible({
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        apiKey,
        model,
        providerName: `Groq (${model})`,
        systemInstruction: options.systemInstruction,
        messages: options.messages,
        temperature: options.temperature,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Groq Free tạm bận.");
}

/**
 * OpenRouter (openrouter.ai) — Bộ định tuyến tự động các model 0đ (`openrouter/free`).
 */
async function callOpenRouterFree(options: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<string> {
  const apiKey = (process.env.OPENROUTER_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("Chưa cấu hình OPENROUTER_API_KEY.");
  const model = (process.env.OPENROUTER_MODEL ?? "openrouter/free").trim();
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ?? "https://pet-cnc-flow.vercel.app"
  ).trim();

  return await callOpenAiCompatible({
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    apiKey,
    model,
    providerName: "OpenRouter Free",
    systemInstruction: options.systemInstruction,
    messages: options.messages,
    temperature: options.temperature,
    extraHeaders: {
      "HTTP-Referer": appUrl,
      "X-Title": "CVN PET CNC Flow",
    },
  });
}

/**
 * xAI Grok (console.x.ai) — Tùy chọn trả phí (xAI không còn gói API miễn phí).
 */
async function callXaiGrok(options: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<string> {
  const apiKey = (process.env.XAI_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("Chưa cấu hình XAI_API_KEY.");
  const model = (process.env.XAI_MODEL ?? "grok-3-mini").trim();

  return await callOpenAiCompatible({
    endpoint: "https://api.x.ai/v1/chat/completions",
    apiKey,
    model,
    providerName: "xAI Grok",
    systemInstruction: options.systemInstruction,
    messages: options.messages,
    temperature: options.temperature,
  });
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
 * Gọi AI đối trọng độc lập tốt nhất đang có (xAI Grok -> Groq Free -> OpenRouter Free).
 */
function pickSecondaryProvider(): {
  id: "XAI_GROK" | "GROQ_FREE" | "OPENROUTER_FREE";
  label: string;
  call: (opts: {
    systemInstruction: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    temperature?: number;
  }) => Promise<string>;
} | null {
  if (isXaiConfigured()) {
    return { id: "XAI_GROK", label: "xAI Grok", call: callXaiGrok };
  }
  if (isGroqConfigured()) {
    return {
      id: "GROQ_FREE",
      label: `Groq ${getGroqModel()} (0đ)`,
      call: callGroqFree,
    };
  }
  if (isOpenRouterConfigured()) {
    return {
      id: "OPENROUTER_FREE",
      label: "OpenRouter Free (0đ)",
      call: callOpenRouterFree,
    };
  }
  return null;
}

/**
 * Bộ định tuyến Multi-AI 100% MIỄN PHÍ cho CVN Flow (0đ kinh phí, hỗ trợ 4 nhà cung cấp):
 * - FAST: Gemini 3.5 Flash Lite (siêu nhanh) → Auto-Fallback sang 3.1 Lite / Groq Free / OpenRouter Free
 * - DEEP: Gemini 3.8 Flash (suy luận sâu 0đ) → Auto-Fallback sang xAI Grok / Groq Free / Gemini Fast
 * - CROSS_CHECK: Chạy song song 2 AI độc lập (Gemini 3.8 Flash × Groq Llama 70B / OpenRouter Free / xAI Grok / Gemini Kiểm toán viên)
 *   rồi tổng hợp đối chiếu chéo chống bịa số!
 */
export async function runMultiAiText(options: {
  mode: AiExecutionMode;
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  temperature?: number;
}): Promise<MultiAiResult> {
  const t0 = Date.now();
  const hasGemini = isGeminiConfigured();
  const secondary = pickSecondaryProvider();

  if (!hasGemini && !secondary) {
    throw new Error(
      "Chưa cấu hình khóa AI nào (GEMINI_API_KEY, GROQ_API_KEY hoặc OPENROUTER_API_KEY)."
    );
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
        try {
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
        } catch {
          if (secondary) {
            const text = await secondary.call({
              systemInstruction: options.systemInstruction,
              messages: options.messages,
              temperature: options.temperature ?? 0.25,
            });
            return {
              text,
              modeUsed: "FAST",
              engines: [secondary.id],
              engineLabel: `🔄 ${secondary.label} (Dự phòng)`,
              latencyMs: Date.now() - t0,
              fallbackNotice: `Gemini tạm bận — đã tự chuyển sang ${secondary.label}.`,
            };
          }
          throw new Error("Dịch vụ AI tạm quá tải. Vui lòng thử lại sau vài giây.");
        }
      }
    }

    if (secondary) {
      const text = await secondary.call({
        systemInstruction: options.systemInstruction,
        messages: options.messages,
        temperature: options.temperature ?? 0.25,
      });
      return {
        text,
        modeUsed: "FAST",
        engines: [secondary.id],
        engineLabel: `⚡ ${secondary.label}`,
        latencyMs: Date.now() - t0,
        fallbackNotice: null,
      };
    }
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
        if (secondary) {
          try {
            const text = await secondary.call({
              systemInstruction: deepInstruction,
              messages: options.messages,
              temperature: options.temperature ?? 0.2,
            });
            return {
              text,
              modeUsed: "DEEP",
              engines: [secondary.id],
              engineLabel: `🔄 ${secondary.label} (Dự phòng Chuyên sâu)`,
              latencyMs: Date.now() - t0,
              fallbackNotice: `${deepModel} tạm bận — đã tự chuyển sang ${secondary.label}.`,
            };
          } catch {
            // fallback to fast gemini below
          }
        }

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

    if (secondary) {
      const text = await secondary.call({
        systemInstruction: deepInstruction,
        messages: options.messages,
        temperature: options.temperature ?? 0.2,
      });
      return {
        text,
        modeUsed: "DEEP",
        engines: [secondary.id],
        engineLabel: `🧠 ${secondary.label}`,
        latencyMs: Date.now() - t0,
        fallbackNotice: null,
      };
    }
  }

  // 3. MODE CROSS_CHECK (Kiểm toán chéo 2 AI Song song 100% Miễn phí!)
  const auditorInstruction = `${options.systemInstruction}\n\nVAI TRÒ KIỂM TOÁN VIÊN PHẢN BIỆN ĐỘC LẬP: Hãy kiểm tra cực kỳ khắt khe từng con số, mã đơn, công thức (÷0,6, hao hụt 15%/20% vs KPI <3%, lỗi L1/L2/L3) và chỉ thẳng ra các rủi ro tiềm ẩn hoặc điểm dễ tính nhầm.`;

  const engineALabel = hasGemini ? deepModel : secondary!.label;
  const engineAPromise = hasGemini
    ? callGemini({
        systemInstruction: options.systemInstruction,
        contents: toGeminiContents(options.messages),
        temperature: 0.2,
        modelOverride: deepModel,
      })
    : secondary!.call({
        systemInstruction: options.systemInstruction,
        messages: options.messages,
        temperature: 0.2,
      });

  const engineBLabel = secondary ? secondary.label : `${fastModel} (Kiểm toán)`;
  const engineBPromise = secondary
    ? secondary.call({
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
    if (hasGemini) {
      try {
        const synthesized = await callGemini({
          systemInstruction: `Bạn là Trọng tài Kiểm toán Chéo AI của CVN Acoustics.
Nhiệm vụ: Đối chiếu 2 bản phân tích độc lập từ **AI #1 (${engineALabel})** và **AI #2 (${engineBLabel})** để viết ra 1 câu trả lời duy nhất chính xác tuyệt đối, KHÔNG bịa số.
Cấu trúc:
- Phần trên: Câu trả lời chuẩn xác, đầy đủ và rõ ràng nhất.
- Cuối cùng thêm mục ngắn: **### 🛡️ Kết quả Kiểm toán Chéo (2 AI Song song)** gồm 2 ý:
  - Điểm 2 AI đồng thuận 100%
  - Điểm kiểm toán viên bổ sung / cảnh báo cần anh kiểm tra kỹ.`,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `--- AI #1 (${engineALabel}) ---\n${resA.value}\n\n--- AI #2 (${engineBLabel}) ---\n${resB.value}`,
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
          engineLabel: `🛡️ Kiểm toán chéo (${engineALabel} × ${engineBLabel})`,
          latencyMs: Date.now() - t0,
          fallbackNotice: null,
        };
      } catch {
        // Fallback to showing both side-by-side
      }
    }

    return {
      text: `### 🧠 Phân tích chính (${engineALabel})\n${resA.value}\n\n---\n### 🛡️ Đối chiếu kiểm toán (${engineBLabel})\n${resB.value}`,
      modeUsed: "CROSS_CHECK",
      engines: ["AI_1", "AI_2"],
      engineLabel: `🛡️ Song song (${engineALabel} + ${engineBLabel})`,
      latencyMs: Date.now() - t0,
      fallbackNotice: null,
    };
  }

  if (aOk) {
    return {
      text: resA.value,
      modeUsed: "CROSS_CHECK",
      engines: ["AI_1"],
      engineLabel: `🧠 ${engineALabel} (Dự phòng tự động)`,
      latencyMs: Date.now() - t0,
      fallbackNotice: `AI kiểm toán #2 (${engineBLabel}) tạm bận — đã trả kết quả đầy đủ từ ${engineALabel}.`,
    };
  }

  if (bOk) {
    return {
      text: resB.value,
      modeUsed: "CROSS_CHECK",
      engines: ["AI_2"],
      engineLabel: `⚡ ${engineBLabel} (Dự phòng tự động)`,
      latencyMs: Date.now() - t0,
      fallbackNotice: `${engineALabel} tạm bận — đã trả kết quả đầy đủ từ ${engineBLabel}.`,
    };
  }

  throw new Error("Dịch vụ AI tạm thời quá tải. Vui lòng thử lại sau vài giây.");
}
