"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BellRing,
  BookOpen,
  Bot,
  Boxes,
  Brain,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  MessageSquare,
  Printer,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  computeFairKpiAndAnomalies,
  computeInventoryForecast,
  computeStageBottlenecks,
  detectSlaBreaches,
} from "@/lib/ai/factoryAnalytics";
import { CVN_KNOWLEDGE_CARDS } from "@/lib/ai/cvnKnowledgeBase";
import { SimpleMarkdown } from "./SimpleMarkdown";
import { AiReportVisualCharts } from "./AiReportVisualCharts";

type AiTab = "REPORT" | "CHAT" | "KPI_ROOTCAUSE" | "SLA_FORECAST" | "BRAIN";
type PeriodFilter = "WEEK" | "MONTH" | "QUARTER" | "ALL";
type AiModeOption = "FAST" | "DEEP" | "CROSS_CHECK";

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
  engineLabel?: string;
  latencyMs?: number;
  fallbackNotice?: string | null;
}

const SUGGESTED_QUESTIONS = [
  "Tính nhanh giá bán chưa VAT & có VAT (8%) cho 30m² vách PET 9mm + CNC hoa văn theo công thức ÷ 0,6 của CVN?",
  "Quy tắc đo bóc QS của CVN đối với len chân tường, lỗ ổ điện, phone booth và vải bọc vách là gì?",
  "Tháng này hao hụt bao nhiêu tấm PET, so với chuẩn KPI < 3% của xưởng CVN thì sao?",
  "Quy ước màu ACI = dao SP, mối ghép xương cá ron V và tách 2 tầng file DXF giao máy xiao như thế nào?",
  "Điều khoản thanh toán, miễn phí vận chuyển và số tài khoản MB Bank chuẩn khi lập báo giá khách?",
  "Ngàm vuông PET 9mm / 12mm cắt bao nhiêu mm, 3 ngưỡng thịt bắt buộc và câu chữ chứng chỉ chuẩn CVN là gì?",
];

export function AiControlCenter() {
  const { currentProfile, orders, inventory, profileMap } = useWorkspace();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AiTab>("REPORT");
  const [brainSearch, setBrainSearch] = useState("");
  const [aiMode, setAiMode] = useState<AiModeOption>("FAST");
  const [aiStatus, setAiStatus] = useState<{
    geminiReady: boolean;
    fastModel: string;
    deepModel: string;
    groqReady: boolean;
    openrouterReady: boolean;
    xaiReady: boolean;
    freeDualReady: boolean;
  } | null>(null);
  const [showFreeAiGuide, setShowFreeAiGuide] = useState(false);

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.ok) setAiStatus(j);
      })
      .catch(() => {});
  }, []);

  // Tab 1: Executive Report
  const [period, setPeriod] = useState<PeriodFilter>("MONTH");
  const [reportText, setReportText] = useState<string>("");
  const [reportUsedGemini, setReportUsedGemini] = useState<boolean | null>(null);
  const [reportEngineLabel, setReportEngineLabel] = useState<string>("");
  const [reportLatencyMs, setReportLatencyMs] = useState<number>(0);
  const [reportFallbackNotice, setReportFallbackNotice] = useState<string | null>(
    null
  );
  const [reportLoading, setReportLoading] = useState(false);

  // Tab 2: Chat
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      content:
        "Xin chào! Tôi là **Trợ lý AI CVN Acoustics** đã được nạp trọn bộ **Bộ Não Hợp nhất (Kỹ thuật 18/12 + TL-QS 20/12/2026 — 15 nhóm quy tắc)** cùng dữ liệu sản xuất thời gian thực. Bạn có thể hỏi về đo bóc QS, công thức giá bán (`÷ 0,6`, VAT 8%), đơn giá CNC hoa văn (`300–350k/tấm`), điều khoản MB Bank, KPI hao hụt (`<3%`), dao V máy Amor, DXF/nesting, ngàm hay chứng chỉ!",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  // Tab 4: Manual SLA Scan & Morning Briefing
  const [scanningSla, setScanningSla] = useState(false);
  const [runningBriefing, setRunningBriefing] = useState(false);
  const [briefingPreview, setBriefingPreview] = useState<string>("");

  const bottlenecks = useMemo(() => computeStageBottlenecks(orders), [orders]);
  const slaBreaches = useMemo(() => detectSlaBreaches(orders), [orders]);
  const inventoryForecast = useMemo(
    () => computeInventoryForecast(orders, inventory),
    [orders, inventory]
  );
  const { fairKpis, anomalies } = useMemo(
    () => computeFairKpiAndAnomalies(orders, profileMap),
    [orders, profileMap]
  );

  const handleGenerateReport = async (sendToTelegram = false) => {
    setReportLoading(true);
    try {
      const res = await fetch("/api/ai/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period, sendToTelegram, mode: aiMode }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        report?: string;
        usedGemini?: boolean;
        usedGrok?: boolean;
        engineLabel?: string;
        latencyMs?: number;
        fallbackNotice?: string | null;
        telegramSent?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Không tạo được báo cáo AI.");
      }

      setReportText(json.report || "");
      setReportUsedGemini(Boolean(json.usedGemini || json.usedGrok));
      setReportEngineLabel(json.engineLabel || "");
      setReportLatencyMs(json.latencyMs || 0);
      setReportFallbackNotice(json.fallbackNotice || null);

      if (sendToTelegram) {
        showToast({
          type: json.telegramSent ? "success" : "warning",
          title: json.telegramSent
            ? "Đã tạo báo cáo & gửi lên Telegram"
            : "Đã tạo báo cáo (Telegram chưa cấu hình)",
        });
      } else {
        showToast({
          type: "success",
          title: json.engineLabel
            ? `Hoàn tất báo cáo (${json.engineLabel})`
            : "Đã tạo báo cáo thống kê tự động",
        });
      }
    } catch (err) {
      showToast({
        type: "error",
        title: "Lỗi tạo báo cáo AI",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setReportLoading(false);
    }
  };

  const handleCopyReport = async () => {
    if (!reportText) return;
    try {
      await navigator.clipboard.writeText(reportText);
      showToast({
        type: "success",
        title: "Đã copy nội dung báo cáo",
        description: "Bạn có thể dán thẳng vào nhóm Zalo Ban Giám Đốc.",
      });
    } catch {
      showToast({
        type: "error",
        title: "Trình duyệt chặn thao tác copy tự động",
        description: "Vui lòng bôi đen nội dung báo cáo và nhấn Ctrl + C.",
      });
    }
  };

  const handleSendChat = async (question?: string) => {
    const text = (question ?? chatInput).trim();
    if (!text || chatLoading) return;

    const nextMessages: ChatMsg[] = [
      ...chatMessages,
      { role: "user", content: text },
    ];
    setChatMessages(nextMessages);
    if (!question) setChatInput("");
    setChatLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: aiMode,
          messages: nextMessages
            .filter((m, i) => !(i === 0 && m.role === "assistant"))
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        engineLabel?: string;
        latencyMs?: number;
        fallbackNotice?: string | null;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "AI không thể trả lời lúc này.");
      }

      setChatMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: json.reply || "",
          engineLabel: json.engineLabel,
          latencyMs: json.latencyMs,
          fallbackNotice: json.fallbackNotice,
        },
      ]);
    } catch (err) {
      setChatMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: `Xin lỗi, có lỗi xảy ra: ${
            err instanceof Error ? err.message : "Vui lòng thử lại."
          }`,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleTriggerMorningBriefing = async () => {
    setRunningBriefing(true);
    try {
      const res = await fetch("/api/cron/sla-watchdog?mode=morning-briefing", {
        method: "POST",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        preview?: string;
        telegramSent?: boolean;
        pushSent?: number;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Không tạo được bản tin giao ban sáng.");
      }
      setBriefingPreview(json.preview || "");
      showToast({
        type: "success",
        title: "Đã tạo Bản tin Giao ban sáng!",
        description: json.telegramSent
          ? "Đã gửi Telegram & Push Notification cho Ban Giám Đốc."
          : `Đã bắn ${json.pushSent ?? 0} thông báo Push (xem nội dung ngay bên dưới).`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Lỗi chạy Giao ban sáng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setRunningBriefing(false);
    }
  };

  const handleCopyWebhookUrl = async () => {
    const url = `${window.location.origin}/api/webhooks/bank`;
    try {
      await navigator.clipboard.writeText(url);
      showToast({
        type: "success",
        title: "Đã copy URL Webhook MB Bank 24/7!",
        description: "Dán vào SePay hoặc Casso kèm header Authorization: Apikey <BANK_WEBHOOK_SECRET>.",
      });
    } catch {
      showToast({ type: "info", title: "Webhook URL", description: url });
    }
  };

  const handleTriggerSlaWatchdog = async () => {
    setScanningSla(true);
    try {
      const res = await fetch("/api/cron/sla-watchdog", {
        method: "POST",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        breachesCount?: number;
        criticalStockCount?: number;
        telegramSent?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Không thể chạy quét SLA.");
      }
      showToast({
        type: json.telegramSent ? "success" : "info",
        title: `Phát hiện ${json.breachesCount ?? 0} cảnh báo SLA & ${
          json.criticalStockCount ?? 0
        } mã PET tồn thấp`,
        description: json.telegramSent
          ? "Đã bắn cảnh báo tổng hợp lên nhóm Telegram xưởng."
          : "Đã cập nhật danh sách (Telegram chưa bật hoặc không có cảnh báo mới).",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Quét SLA thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setScanningSla(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Minimalist Light Header (hidden when printing report) */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              Trí tuệ nhân tạo & Tự động hóa xưởng PET
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Trung tâm Phân tích AI, Báo cáo & Cảnh báo SLA
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-2xl">
              Tổng hợp dữ liệu sản xuất thành báo cáo điều hành, đánh giá KPI công bằng cho thợ, truy vết lỗi gốc và dự báo nhập tấm PET tự động.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center shrink-0">
            <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2">
              <div className="text-lg font-extrabold text-amber-700 tabular-nums">
                {slaBreaches.length}
              </div>
              <div className="text-[11px] font-medium text-amber-900/80">Cảnh báo SLA</div>
            </div>
            <div className="rounded-xl bg-rose-50 border border-rose-200/80 px-3 py-2">
              <div className="text-lg font-extrabold text-rose-700 tabular-nums">
                {anomalies.length}
              </div>
              <div className="text-[11px] font-medium text-rose-900/80">Bất thường gốc</div>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 px-3 py-2">
              <div className="text-lg font-extrabold text-emerald-700 tabular-nums">
                {
                  inventoryForecast.filter((i) => i.riskLevel === "CRITICAL")
                    .length
                }
              </div>
              <div className="text-[11px] font-medium text-emerald-900/80">PET sắp hết</div>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="no-print flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("REPORT")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "REPORT"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <FileText className="h-4 w-4" />
          Báo cáo điều hành AI
        </button>

        <button
          type="button"
          onClick={() => setTab("CHAT")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "CHAT"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Chat Hỏi-Đáp Dữ liệu
        </button>

        <button
          type="button"
          onClick={() => setTab("KPI_ROOTCAUSE")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "KPI_ROOTCAUSE"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Award className="h-4 w-4" />
          Truy vết Lỗi & KPI Công bằng
        </button>

        <button
          type="button"
          onClick={() => setTab("SLA_FORECAST")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "SLA_FORECAST"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <BellRing className="h-4 w-4" />
          Cảnh báo SLA & Dự báo Kho ({slaBreaches.length})
        </button>

        <button
          type="button"
          onClick={() => setTab("BRAIN")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "BRAIN"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <BookOpen className="h-4 w-4 text-indigo-500" />
          Bộ Não CVN ({CVN_KNOWLEDGE_CARDS.length} nhóm)
        </button>
      </div>

      {/* Multi-AI 3-Mode Selector Bar (100% Free — 0đ) */}
      {(tab === "REPORT" || tab === "CHAT") && (
        <div className="no-print rounded-2xl border border-slate-200/90 bg-white px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Chế độ AI (Miễn phí):
            </span>
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 gap-1">
              {(
                [
                  ["FAST", "Nhanh (3.5 Lite)", Zap],
                  ["DEEP", "Chuyên sâu (3.8 Flash)", Brain],
                  ["CROSS_CHECK", "Kiểm toán chéo (2 AI)", ShieldCheck],
                ] as const
              ).map(([modeVal, label, Icon]) => (
                <button
                  key={modeVal}
                  type="button"
                  onClick={() => setAiMode(modeVal)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    aiMode === modeVal
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      aiMode === modeVal ? "text-amber-400" : "text-slate-400"
                    }`}
                  />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border ${
                aiStatus?.geminiReady
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-50 text-slate-500 border-slate-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  aiStatus?.geminiReady ? "bg-emerald-500" : "bg-slate-300"
                }`}
              />
              Gemini (0đ)
            </span>
            {aiStatus?.groqReady && (
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border bg-indigo-50 text-indigo-700 border-indigo-200">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                Groq Qwen 3.8 (0đ)
              </span>
            )}
            {aiStatus?.openrouterReady && (
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border bg-sky-50 text-sky-700 border-sky-200">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-600" />
                OpenRouter Free (0đ)
              </span>
            )}
            {aiStatus?.xaiReady && (
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border bg-amber-50 text-amber-800 border-amber-200">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                xAI Grok
              </span>
            )}
            {aiStatus &&
              !aiStatus.groqReady &&
              !aiStatus.openrouterReady &&
              !aiStatus.xaiReady && (
                <button
                  type="button"
                  onClick={() => setShowFreeAiGuide((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 border border-dashed border-indigo-300 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-50 transition-colors"
                >
                  + Bật AI 0đ khác hãng (Groq / OpenRouter)
                </button>
              )}
          </div>
        </div>
      )}

      {(tab === "REPORT" || tab === "CHAT") && showFreeAiGuide && (
        <div className="no-print rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-slate-700 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="font-extrabold text-indigo-950">
              Hướng dẫn gắn thêm AI thứ 2 hoàn toàn miễn phí (0đ — không cần thẻ) để Kiểm toán chéo khác hãng
            </div>
            <button
              type="button"
              onClick={() => setShowFreeAiGuide(false)}
              className="text-[11px] font-bold text-indigo-700 hover:underline"
            >
              Đóng
            </button>
          </div>
          <p className="text-slate-600">
            <strong>Lưu ý về xAI Grok:</strong> API của <strong>Grok (xAI)</strong> hiện <strong>không có gói miễn phí</strong> (tính phí ngay từ token đầu tiên). Thay vào đó, hệ thống hỗ trợ 2 nền tảng API <strong>miễn phí 100%</strong> là <strong>Groq</strong> (chữ <code>q</code>, chạy Llama 3.3 70B siêu nhanh) và <strong>OpenRouter Free</strong>:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-slate-700">
            <li>
              <strong>Cách 1 (Khuyên dùng — Groq Free):</strong> Đăng nhập <code>console.groq.com/keys</code> (miễn phí bằng Gmail) → tạo API Key → dán vào biến môi trường <code>GROQ_API_KEY</code> (trong <code>.env.local</code> và Vercel).
            </li>
            <li>
              <strong>Cách 2 (OpenRouter Free):</strong> Đăng nhập <code>openrouter.ai/keys</code> → tạo API Key → dán vào <code>OPENROUTER_API_KEY</code> (tự định tuyến các model <code>openrouter/free</code> 0đ).
            </li>
            <li>
              <strong>Hoặc nếu đã nạp tiền xAI Grok:</strong> Dán key vào <code>XAI_API_KEY</code> là hệ thống tự nhận ngay.
            </li>
          </ul>
        </div>
      )}

      {/* TAB 1: EXECUTIVE REPORT */}
      {tab === "REPORT" && (
        <div className="space-y-4">
          <div className="no-print rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase text-slate-500 mr-1">
                Kỳ phân tích:
              </span>
              {(
                [
                  ["WEEK", "Tuần này"],
                  ["MONTH", "Tháng này"],
                  ["QUARTER", "Quý này"],
                  ["ALL", "Tất cả"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setPeriod(val)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    period === val
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={reportLoading}
                onClick={() => void handleGenerateReport(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4 text-amber-400" />
                {reportLoading ? "AI đang phân tích..." : "Tạo Báo cáo AI"}
              </button>

              {currentProfile.role !== "GM" && (
                <button
                  type="button"
                  disabled={reportLoading}
                  onClick={() => void handleGenerateReport(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  Tạo & Gửi Telegram
                </button>
              )}

              {reportText && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyReport()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-4 w-4" />
                    Copy Zalo
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-4 w-4" />
                    In / PDF
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Biểu đồ trực quan hóa dữ liệu thời gian thực theo kỳ phân tích */}
          <AiReportVisualCharts
            orders={orders}
            inventory={inventory}
            period={period}
          />

          {reportText ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm space-y-4 print:border-0 print:shadow-none print:p-0">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 text-xs">
                {reportEngineLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
                    {reportEngineLabel}
                    {reportLatencyMs > 0
                      ? ` • ${(reportLatencyMs / 1000).toFixed(1)}s`
                      : ""}
                  </span>
                )}
                {reportFallbackNotice && (
                  <span className="text-amber-700 font-semibold">
                    ℹ {reportFallbackNotice}
                  </span>
                )}
              </div>
              {reportUsedGemini === false && (
                <div className="no-print rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  Đang chạy ở chế độ <strong>Thống kê tự động nội bộ</strong>. Liên hệ quản trị viên để kích hoạt phân tích AI nâng cao.
                </div>
              )}
              <SimpleMarkdown content={reportText} />
            </div>
          ) : (
            <div className="no-print rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3">
              <Bot className="h-10 w-10 text-slate-400 mx-auto" />
              <div className="text-base font-extrabold text-slate-800">
                Bấm &ldquo;Tạo Báo cáo AI&rdquo; để AI viết nhận xét chuyên sâu kèm biểu đồ trên
              </div>
              <p className="text-sm text-slate-500 max-w-lg mx-auto">
                AI sẽ tự động đọc toàn bộ lệnh sản xuất, điểm nghẽn từng khâu, tỷ lệ lỗi cá nhân/hệ thống và tồn kho PET để viết báo cáo chuẩn gửi Ban Giám Đốc.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CHAT WITH DATA */}
      {tab === "CHAT" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white shadow-sm flex flex-col h-[60vh] min-h-[380px] max-h-[560px]">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {chatMessages.map((msg, i) => (
                <div
                  key={i}
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === "user"
                        ? "bg-blue-600 text-white font-medium"
                        : "bg-slate-100 text-slate-800 border border-slate-200"
                    }`}
                  >
                    {msg.role === "user" ? (
                      msg.content
                    ) : (
                      <div className="space-y-2">
                        {msg.engineLabel && (
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500">
                            <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-slate-700">
                              {msg.engineLabel}
                              {msg.latencyMs
                                ? ` • ${(msg.latencyMs / 1000).toFixed(1)}s`
                                : ""}
                            </span>
                            {msg.fallbackNotice && (
                              <span className="text-amber-700">
                                ({msg.fallbackNotice})
                              </span>
                            )}
                          </div>
                        )}
                        <SimpleMarkdown content={msg.content} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="flex justify-start">
                  <div className="rounded-2xl bg-slate-100 border border-slate-200 px-4 py-3 text-xs font-semibold text-slate-500 animate-pulse">
                    AI đang đối chiếu dữ liệu xưởng từ Supabase...
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="border-t border-slate-200 p-3 flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Hỏi AI về sản lượng, thợ CNC, đơn trễ, tồn kho PET..."
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Gửi
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 h-fit">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Câu hỏi gợi ý bấm 1 chạm
            </h3>
            <div className="space-y-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={chatLoading}
                  onClick={() => void handleSendChat(q)}
                  className="w-full text-left rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 px-3 py-2.5 text-xs font-semibold text-slate-800 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ROOT CAUSE & FAIR KPI */}
      {tab === "KPI_ROOTCAUSE" && (
        <div className="space-y-5">
          {/* Stage Bottlenecks */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                <Clock className="h-4 w-4 text-blue-600" />
                Thời gian xử lý trung bình từng khâu (Phát hiện điểm nghẽn)
              </h2>
              <span className="rounded-full bg-amber-100 text-amber-900 px-3 py-1 text-xs font-bold">
                Khâu chậm nhất: {bottlenecks.bottleneckStage} (
                {bottlenecks.bottleneckHours}h)
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50">
                <div className="text-xs text-slate-500 font-semibold">
                  1. Kế toán duyệt
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {bottlenecks.accountantAvgHours} giờ
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50">
                <div className="text-xs text-slate-500 font-semibold">
                  2. Thủ kho giao hàng
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {bottlenecks.warehouseAvgHours} giờ
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50">
                <div className="text-xs text-slate-500 font-semibold">
                  3. Chờ CNC nhận PET
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {bottlenecks.cncQueueAvgHours} giờ
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50">
                <div className="text-xs text-slate-500 font-semibold">
                  4. Thời gian cắt CNC
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {bottlenecks.cncCutAvgHours} giờ
                </div>
              </div>
              <div className="rounded-xl border border-blue-200 p-3.5 bg-blue-50">
                <div className="text-xs text-blue-700 font-bold">
                  Tổng Lead Time
                </div>
                <div className="text-xl font-extrabold text-blue-900 mt-1">
                  {bottlenecks.totalLeadAvgHours} giờ
                </div>
              </div>
            </div>
          </div>

          {/* Root-Cause Anomalies */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              Truy vết Nguyên nhân gốc (Tách lỗi cá nhân vs lỗi hệ thống/vật tư)
            </h2>

            {anomalies.length === 0 ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Chưa phát hiện mẫu lỗi lặp lại bất thường nào về vật tư, máy móc hay file kỹ thuật.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {anomalies.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl border p-4 space-y-1.5 ${
                      a.severity === "HIGH"
                        ? "border-rose-300 bg-rose-50/70"
                        : "border-amber-300 bg-amber-50/70"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          a.severity === "HIGH"
                            ? "text-rose-600"
                            : "text-amber-600"
                        }`}
                      />
                      {a.title}
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {a.detail}
                    </p>
                    <div className="text-[11px] font-bold text-slate-600">
                      Đơn liên quan: {a.affectedOrders.join(", ")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fair KPI Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                <Award className="h-4 w-4 text-amber-500" />
                Bảng Chấm Điểm KPI Công Bằng (Fair Score) cho Thợ CNC
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Công thức chỉ tính điểm trừ dựa trên <strong>Lỗi thao tác cá nhân</strong>, tự động loại trừ lỗi máy móc, mất điện, lỗi vật tư NCC hoặc lỗi file DXF.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Nhân sự</th>
                    <th className="px-3 py-2.5 text-right">Số đơn</th>
                    <th className="px-3 py-2.5 text-right">Tổng tấm</th>
                    <th className="px-3 py-2.5 text-right">Lỗi cá nhân</th>
                    <th className="px-3 py-2.5 text-right">Lỗi máy/NCC/DXF</th>
                    <th className="px-3 py-2.5 text-right">Đúng hạn OTD</th>
                    <th className="px-3 py-2.5 text-right">Điểm Công bằng</th>
                    <th className="px-3 py-2.5">Xếp loại đề xuất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fairKpis.map((op) => (
                    <tr key={op.id}>
                      <td className="px-3 py-2.5 font-bold text-slate-900">
                        {op.name}
                      </td>
                      <td className="px-3 py-2.5 text-right">{op.ordersCompleted}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-blue-700">
                        {op.totalSheets}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-rose-600">
                        {op.personalDefects} ({op.personalDefectRatePct}%)
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-500">
                        {op.nonPersonalDefects} (miễn trừ)
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {op.otdRatePct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-slate-900">
                        {op.fairScore}/100
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            op.fairScore >= 90
                              ? "bg-emerald-100 text-emerald-800"
                              : op.fairScore >= 75
                              ? "bg-blue-100 text-blue-800"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {op.tier}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {fairKpis.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-3 py-6 text-center text-sm text-slate-500"
                      >
                        Chưa có lệnh hoàn thành có định danh thợ CNC.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SLA WATCHDOG & INVENTORY FORECAST */}
      {tab === "SLA_FORECAST" && (
        <div className="space-y-5">
          {/* CVN OS v9 — Autonomous 24/7 Automation Hub */}
          <div className="rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white p-5 space-y-4 shadow-md">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-300">
                  <Zap className="h-3.5 w-3.5" />
                  CVN OS v9 • Trung Tâm Tự Động Hóa 24/7 (Zero-Touch)
                </div>
                <h2 className="text-base sm:text-lg font-black mt-1">
                  4 Luồng Tự Động Chạy Ngầm Không Cần Con Người Bấm Tay
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyWebhookUrl()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-extrabold text-white"
                >
                  <Copy className="h-3.5 w-3.5 text-amber-400" />
                  Copy URL Webhook MB Bank
                </button>
                {currentProfile.role === "MANAGER" && (
                  <button
                    type="button"
                    disabled={runningBriefing}
                    onClick={() => void handleTriggerMorningBriefing()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2 text-xs font-black disabled:opacity-60"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {runningBriefing
                      ? "Đang tổng hợp..."
                      : "☀️ Chạy thử Giao ban sáng ngay"}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-xl bg-white/10 border border-white/10 p-3 space-y-1">
                <div className="font-black text-emerald-300">
                  1. Webhook MB Bank 24/7
                </div>
                <div className="text-slate-300 text-[11px]">
                  Khách quét VietQR → SePay/Casso gọi <code>/api/webhooks/bank</code> → tự khớp đơn, tự mở khóa Cổng 4 SX hoặc chốt Cổng 8 Thu đủ 100%!
                </div>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/10 p-3 space-y-1">
                <div className="font-black text-amber-300">
                  2. Giao ban sáng 07:30 (T2–T7)
                </div>
                <div className="text-slate-300 text-[11px]">
                  Tự gửi 5 dòng vàng (Tải giờ máy CNC, Thiếu tấm ATP, Công nợ cần đòi, Đơn gấp, Máy quá hạn) qua Telegram & Push.
                </div>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/10 p-3 space-y-1">
                <div className="font-black text-sky-300">
                  3. Tự đồng bộ CNC → Xếp xe
                </div>
                <div className="text-slate-300 text-[11px]">
                  Thợ CNC báo cắt xong 100% lệnh của dự án → tự ghi nhật ký 8 Cổng & bắn chuông báo Quản lý/Kho/Giám sát điều xe giao hàng!
                </div>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/10 p-3 space-y-1">
                <div className="font-black text-rose-300">
                  4. Radar SLA + Công nợ + Dụng cụ
                </div>
                <div className="text-slate-300 text-[11px]">
                  Quét tự động lúc 11:00 hằng ngày & Báo cáo tuần 17:00 Thứ 6 — không bao giờ quên đòi nợ hay mất máy công cụ.
                </div>
              </div>
            </div>

            {briefingPreview && (
              <pre className="rounded-xl bg-slate-950/90 border border-amber-400/30 p-3.5 text-xs text-amber-100 whitespace-pre-wrap font-sans leading-relaxed">
                {briefingPreview}
              </pre>
            )}
          </div>

          {/* SLA Watchdog */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <BellRing className="h-4 w-4 text-amber-600" />
                  Cảnh báo Nghẽn Cổ Chai & Trễ Hạn (SLA Watchdog)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tự động quét hàng ngày (09:00 sáng) qua Vercel Cron & bắn Telegram, hoặc bấm quét thủ công ngay.
                </p>
              </div>

              {currentProfile.role === "MANAGER" && (
                <button
                  type="button"
                  disabled={scanningSla}
                  onClick={() => void handleTriggerSlaWatchdog()}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-bold text-white disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {scanningSla
                    ? "Đang quét..."
                    : "Quét & Gửi cảnh báo ngay"}
                </button>
              )}
            </div>

            {slaBreaches.length === 0 ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Tuyệt vời! Hiện không có lệnh nào bị ngâm quá hạn ở các khâu.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {slaBreaches.map((b) => (
                  <div
                    key={b.id}
                    className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      b.severity === "HIGH" ? "bg-rose-50/50" : "bg-amber-50/40"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-900">
                          {b.orderCode}
                        </span>
                        <span className="rounded-md bg-slate-900 text-white px-2 py-0.5 text-[11px] font-bold">
                          {b.targetRole}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {b.projectName}
                      </div>
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-rose-700">
                      {b.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inventory Burn-Rate Forecast */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                <Boxes className="h-4 w-4 text-blue-600" />
                Dự báo Tồn kho & Gợi ý Nhập tấm PET (30 ngày qua)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tính dựa trên tốc độ tiêu thụ 30 ngày gần nhất trừ đi số tấm đang chờ Kế toán duyệt.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Mã PET</th>
                    <th className="px-3 py-2.5 text-right">Tồn kho</th>
                    <th className="px-3 py-2.5 text-right">Chờ duyệt</th>
                    <th className="px-3 py-2.5 text-right">Tiêu thụ 30d</th>
                    <th className="px-3 py-2.5 text-right">Tốc độ/ngày</th>
                    <th className="px-3 py-2.5 text-right">Còn đủ cắt</th>
                    <th className="px-3 py-2.5 text-right">Gợi ý đặt mua</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventoryForecast.map((f) => (
                    <tr
                      key={f.item.id}
                      className={
                        f.riskLevel === "CRITICAL"
                          ? "bg-rose-50/50"
                          : f.riskLevel === "WARNING"
                          ? "bg-amber-50/40"
                          : ""
                      }
                    >
                      <td className="px-3 py-2.5 font-bold text-slate-900">
                        {f.item.pet_code} ({f.item.thickness_mm}mm)
                        {f.item.color_name && (
                          <div className="text-xs font-normal text-slate-500">
                            {f.item.color_name}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold">
                        {f.item.stock_sheets}
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-semibold">
                        {f.pendingDemand}
                      </td>
                      <td className="px-3 py-2.5 text-right">{f.consumed30d}</td>
                      <td className="px-3 py-2.5 text-right">
                        {f.dailyBurnRate} tấm
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold">
                        {f.daysOfStock !== null ? `~${f.daysOfStock} ngày` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {f.recommendedOrderSheets > 0 ? (
                          <span className="inline-block rounded-full bg-rose-600 text-white px-2.5 py-0.5 text-xs font-extrabold">
                            Nhập +{f.recommendedOrderSheets} tấm
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700">
                            Đủ dùng
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: CVN UNIFIED KNOWLEDGE BASE (TECH 18/12 + TL-QS 20/12) */}
      {tab === "BRAIN" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-indigo-600" />
                Bộ Não Tri Thức Hợp Nhất CVN Acoustics (Kỹ thuật 18/12 + TL-QS 20/12/2026)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Đã nạp trọn bộ 15 nhóm quy tắc: 108 luật kỹ thuật CNC/DXF/Ngàm/QC + Quy tắc đo bóc QS, công thức giá bán (÷ 0,6), đơn giá CNC hoa văn (300–350k), điều khoản MB Bank & kỷ luật gắn nhãn ✅/🟠/❌.
              </p>
            </div>
            <div className="relative w-full sm:w-72 shrink-0">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={brainSearch}
                onChange={(e) => setBrainSearch(e.target.value)}
                placeholder="Tìm ÷ 0,6, MB Bank, len chân, dao V, 300k..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {CVN_KNOWLEDGE_CARDS.filter((card) => {
              const q = brainSearch.trim().toLowerCase();
              if (!q) return true;
              return (
                card.title.toLowerCase().includes(q) ||
                card.category.toLowerCase().includes(q) ||
                card.summary.toLowerCase().includes(q) ||
                card.tags.some((t) => t.toLowerCase().includes(q)) ||
                card.details.some((d) => d.toLowerCase().includes(q))
              );
            }).map((card) => (
              <div
                key={card.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                      {card.id} • {card.category}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                        card.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-amber-50 text-amber-800 border-amber-200"
                      }`}
                    >
                      {card.status === "ACTIVE"
                        ? "Đang áp dụng"
                        : "Có mục chờ Sếp duyệt"}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                      {card.title}
                    </h3>
                    <p className="text-xs font-medium text-slate-600 mt-1">
                      {card.summary}
                    </p>
                  </div>

                  <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed pt-1 border-t border-slate-100">
                    {card.details.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-indigo-500 font-bold mt-0.5">•</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1">
                    {card.tags.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("CHAT");
                      void handleSendChat(
                        `Giải thích chi tiết và checklist áp dụng thực tế cho nhóm quy tắc "${card.title}" tại xưởng CVN.`
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    Hỏi AI chi tiết
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
