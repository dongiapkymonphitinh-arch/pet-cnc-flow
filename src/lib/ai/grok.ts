export interface GrokMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function isGrokConfigured(): boolean {
  const key = (process.env.XAI_API_KEY ?? "").trim();
  return Boolean(key && !key.includes("your-xai-api-key"));
}

export function getGrokModel(): string {
  return (process.env.XAI_MODEL ?? "grok-3-mini").trim() || "grok-3-mini";
}

export class GrokApiError extends Error {
  status: number;
  isCreditIssue: boolean;

  constructor(message: string, status: number, isCreditIssue = false) {
    super(message);
    this.name = "GrokApiError";
    this.status = status;
    this.isCreditIssue = isCreditIssue;
  }
}

export async function callGrok(options: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<string> {
  const apiKey = (process.env.XAI_API_KEY ?? "").trim();
  if (!apiKey || apiKey.includes("your-xai-api-key")) {
    throw new GrokApiError("Chưa cấu hình XAI_API_KEY.", 400, false);
  }

  const model = getGrokModel();
  const payloadMessages: GrokMessage[] = [
    { role: "system", content: options.systemInstruction },
    ...options.messages.map((m) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(35000),
    body: JSON.stringify({
      model,
      messages: payloadMessages,
      temperature: options.temperature ?? 0.25,
      ...(options.jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    const lower = errText.toLowerCase();
    const isCredit =
      response.status === 402 ||
      (response.status === 403 &&
        (lower.includes("credit") || lower.includes("license") || lower.includes("billing")));

    console.error("xAI Grok API error:", response.status, errText.slice(0, 400));
    throw new GrokApiError(
      isCredit
        ? "Tài khoản xAI Grok chưa có credit (cần nạp credit tại console.x.ai)."
        : `Grok API tạm gián đoạn (${response.status}).`,
      response.status,
      isCredit
    );
  }

  const json = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };

  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new GrokApiError("Grok không trả về nội dung.", 502, false);
  }
  return text;
}
