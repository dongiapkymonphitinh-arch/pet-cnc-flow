export interface GeminiContentPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiContentPart[];
}

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-gemini-api-key"));
}

export async function callGemini(options: {
  systemInstruction: string;
  contents: GeminiContent[];
  jsonMode?: boolean;
  temperature?: number;
  modelOverride?: string;
}): Promise<string> {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey || apiKey.includes("your-gemini-api-key")) {
    throw new Error("Chưa cấu hình GEMINI_API_KEY.");
  }

  const model = (
    options.modelOverride ??
    process.env.GEMINI_MODEL ??
    "gemini-3.5-flash-lite"
  ).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: options.systemInstruction }],
      },
      contents: options.contents,
      generationConfig: {
        temperature: options.temperature ?? 0.3,
        ...(options.jsonMode ? { responseMimeType: "application/json" } : {}),
      },
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    console.error("Gemini API error:", response.status, errBody.slice(0, 500));
    throw new Error(`Dịch vụ AI tạm gián đoạn (${response.status}). Vui lòng thử lại.`);
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const text = json.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("AI không trả về nội dung.");
  }

  return text;
}

export function safeParseGeminiJson<T extends Record<string, unknown>>(
  raw: string
): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Fallback: tìm cặp { ... } ngoài cùng
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        throw new Error("AI trả về dữ liệu JSON không hợp lệ. Vui lòng thử lại.");
      }
    } else {
      throw new Error("AI trả về dữ liệu JSON không hợp lệ. Vui lòng thử lại.");
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Cấu trúc dữ liệu AI trả về không đúng định dạng.");
  }

  return parsed as T;
}
