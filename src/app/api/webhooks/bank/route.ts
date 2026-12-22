import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendPushToRoles } from "@/lib/push/serverPush";
import {
  formatVnd,
  type PipelineGate,
  type PipelineTimelineEntry,
  type ProjectPipeline,
} from "@/lib/types";

interface IncomingTx {
  amountVnd: number;
  memo: string;
  txRef: string;
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getServiceSupabase() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function sendTelegramAlert(text: string): Promise<void> {
  const enabled = (process.env.TELEGRAM_ENABLED ?? "true").toLowerCase() !== "false";
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!enabled || !token || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3600),
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // non-blocking
  }
}

/**
 * Chuẩn hóa payload từ SePay, Casso hoặc webhook tùy chỉnh thành danh sách giao dịch ghi có.
 */
function extractIncomingTransactions(body: unknown): IncomingTx[] {
  if (!body || typeof body !== "object") return [];
  const obj = body as Record<string, unknown>;

  // 1. Casso format: { error: 0, data: [ { amount, description, tid, id } ] }
  if (Array.isArray(obj.data)) {
    const out: IncomingTx[] = [];
    for (const row of obj.data) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const amt = Math.round(Number(r.amount ?? 0));
      if (amt <= 0) continue;
      out.push({
        amountVnd: amt,
        memo: String(r.description ?? r.content ?? "").trim(),
        txRef: String(r.tid ?? r.referenceCode ?? r.id ?? `CASSO-${Date.now()}`).trim(),
      });
    }
    return out;
  }

  // 2. SePay format: { transferType: "in", transferAmount: 15000000, content: "...", referenceCode: "FT..." }
  const transferType = String(obj.transferType ?? "in").toLowerCase();
  if (transferType === "out") return [];

  const amount = Math.round(
    Number(obj.transferAmount ?? obj.amount ?? obj.amountVnd ?? 0)
  );
  if (amount <= 0) return [];

  return [
    {
      amountVnd: amount,
      memo: String(obj.content ?? obj.description ?? obj.memo ?? "").trim(),
      txRef: String(
        obj.referenceCode ?? obj.tid ?? obj.txRef ?? obj.id ?? `SEPAY-${Date.now()}`
      ).trim(),
    },
  ];
}

/**
 * Webhook 24/7 tự động nhận biến động số dư MB Bank (SePay / Casso) ->
 * Tự khớp mã đơn DH-... -> Tự cộng tiền -> Tự mở khóa SX (Cổng 4) hoặc Tự đóng thu đủ 100% (Cổng 8)!
 */
export async function POST(request: Request) {
  try {
    const secret = (process.env.BANK_WEBHOOK_SECRET ?? "").trim();
    if (!secret) {
      return NextResponse.json(
        { error: "BANK_WEBHOOK_SECRET chưa được cấu hình trên server." },
        { status: 500 }
      );
    }

    const authHeader = (request.headers.get("authorization") ?? "").trim();
    const secureToken = (request.headers.get("secure-token") ?? "").trim();
    const providedToken = secureToken
      ? secureToken
      : authHeader.replace(/^(?:Apikey|Bearer)\s+/i, "").trim();

    if (!providedToken || !timingSafeCompare(providedToken, secret)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const supabase = getServiceSupabase();
    if (!supabase) {
      return NextResponse.json(
        { error: "Thiếu SUPABASE_SERVICE_ROLE_KEY." },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => null);
    const txs = extractIncomingTransactions(body);
    if (txs.length === 0) {
      return NextResponse.json({ ok: true, processed: 0, ignored: true });
    }

    const { data: openRows, error: fetchErr } = await supabase
      .from("project_pipelines")
      .select("*")
      .neq("current_gate", "CLOSED_PAID")
      .limit(300);

    if (fetchErr) throw fetchErr;
    const openProjects = (openRows ?? []) as ProjectPipeline[];

    const results: Array<{
      txRef: string;
      amountVnd: number;
      matchedCode: string | null;
      status: "APPLIED" | "DUPLICATE_SKIPPED" | "UNMATCHED";
    }> = [];

    for (const tx of txs) {
      const upperMemo = tx.memo.toUpperCase();
      const compactMemo = upperMemo.replace(/[^A-Z0-9]/g, "");

      // 1) Khớp theo mã đơn DH-...
      let matched = openProjects.find((p) => {
        const code = p.project_code.toUpperCase();
        const compactCode = code.replace(/[^A-Z0-9]/g, "");
        return (
          upperMemo.includes(code) ||
          (compactCode.length >= 5 && compactMemo.includes(compactCode))
        );
      });

      // 2) Dự phòng: khớp duy nhất theo đúng số tiền cọc hoặc số tiền còn lại
      if (!matched) {
        const byAmount = openProjects.filter((p) => {
          const dep = Number(p.deposit_required_vnd || 0);
          const rem = Math.max(
            0,
            Number(p.contract_value_after_vat || 0) - Number(p.paid_amount_vnd || 0)
          );
          return (
            (!p.deposit_confirmed && dep > 0 && Math.abs(dep - tx.amountVnd) <= 5000) ||
            (rem > 0 && Math.abs(rem - tx.amountVnd) <= 5000)
          );
        });
        if (byAmount.length === 1) matched = byAmount[0];
      }

      if (!matched) {
        results.push({
          txRef: tx.txRef,
          amountVnd: tx.amountVnd,
          matchedCode: null,
          status: "UNMATCHED",
        });
        continue;
      }

      // Chống trùng mã giao dịch (idempotent)
      const alreadyLogged =
        matched.deposit_tx_ref === tx.txRef ||
        (matched.timeline_logs ?? []).some((l) =>
          (l.note || "").includes(tx.txRef)
        );
      if (alreadyLogged) {
        results.push({
          txRef: tx.txRef,
          amountVnd: tx.amountVnd,
          matchedCode: matched.project_code,
          status: "DUPLICATE_SKIPPED",
        });
        continue;
      }

      const nowIso = new Date().toISOString();
      const newPaid = Number(matched.paid_amount_vnd || 0) + tx.amountVnd;
      const totalAfterVat = Number(matched.contract_value_after_vat || 0);
      const isFullyPaid = totalAfterVat > 0 && newPaid >= totalAfterVat;

      let nextGate: PipelineGate = matched.current_gate;
      let actionLabel = `🤖 Webhook MB Bank tự khớp +${formatVnd(tx.amountVnd)}`;
      let notifyRoles: Array<"MANAGER" | "QS" | "ACCOUNTANT" | "WAREHOUSE" | "GM" | "SALE"> = [
        "ACCOUNTANT",
        "MANAGER",
      ];
      let notifyTitle = `💰 Tiền về MB Bank: ${matched.project_code} (+${formatVnd(tx.amountVnd)})`;

      if (
        isFullyPaid &&
        (matched.current_gate === "INSTALLED_ACCEPTED" ||
          matched.current_gate === "AR_COLLECTION")
      ) {
        nextGate = "CLOSED_PAID";
        actionLabel = `🤖 MB Bank tự khớp +${formatVnd(tx.amountVnd)} → THU ĐỦ 100% (ĐÓNG ĐƠN)`;
        notifyRoles = ["ACCOUNTANT", "MANAGER", "GM", "SALE"];
        notifyTitle = `✅ Tự động chốt THU ĐỦ 100%: ${matched.project_code}`;
      } else if (
        !matched.deposit_confirmed &&
        ["SALE_INTAKE", "SITE_SURVEY", "DEPOSIT_LOCK"].includes(matched.current_gate)
      ) {
        nextGate = "DESIGN_PRODUCTION";
        actionLabel = `🤖 MB Bank tự khớp cọc +${formatVnd(tx.amountVnd)} → TỰ MỞ KHÓA SẢN XUẤT`;
        notifyRoles = ["MANAGER", "QS", "WAREHOUSE", "ACCOUNTANT", "SALE"];
        notifyTitle = `⚡ Tự động nhận cọc — MỞ KHÓA SX: ${matched.project_code}`;
      }

      const logEntry: PipelineTimelineEntry = {
        at: nowIso,
        actor_name: "Hệ thống Tự động MB Bank",
        actor_role: "ACCOUNTANT",
        gate: nextGate,
        action: actionLabel,
        note: `Mã GD: ${tx.txRef} • ${tx.memo}`,
      };

      const patch: Record<string, unknown> = {
        paid_amount_vnd: newPaid,
        current_gate: nextGate,
        timeline_logs: [...(matched.timeline_logs ?? []), logEntry],
        updated_at: nowIso,
      };
      if (!matched.deposit_confirmed) {
        patch.deposit_confirmed = true;
        patch.deposit_confirmed_by = "Webhook MB Bank 24/7";
        patch.deposit_confirmed_at = nowIso;
        patch.deposit_tx_ref = tx.txRef;
      }
      if (nextGate === "CLOSED_PAID") {
        patch.closed_at = nowIso;
      }

      const { error: updErr } = await supabase
        .from("project_pipelines")
        .update(patch)
        .eq("id", matched.id);
      if (updErr) throw updErr;

      // Cập nhật cache local để các tx tiếp theo trong cùng batch không bị trùng
      matched.paid_amount_vnd = newPaid;
      matched.current_gate = nextGate;
      matched.deposit_tx_ref = tx.txRef;

      const msgBody = `${matched.project_name} (${matched.customer_name}) vừa nhận +${formatVnd(
        tx.amountVnd
      )} (${tx.txRef}). Đã thu tổng ${formatVnd(newPaid)}/${formatVnd(totalAfterVat)}.`;

      await Promise.allSettled([
        sendPushToRoles({
          roles: notifyRoles,
          title: notifyTitle,
          body: msgBody,
          url: "/pipeline",
          tag: `bank-auto-${matched.project_code}`,
        }),
        sendTelegramAlert(`${notifyTitle}\n${msgBody}`),
      ]);

      results.push({
        txRef: tx.txRef,
        amountVnd: tx.amountVnd,
        matchedCode: matched.project_code,
        status: "APPLIED",
      });
    }

    return NextResponse.json({
      ok: true,
      processed: results.filter((r) => r.status === "APPLIED").length,
      results,
    });
  } catch (err) {
    console.error("bank webhook error:", err);
    return NextResponse.json(
      { error: "Lỗi xử lý webhook ngân hàng." },
      { status: 500 }
    );
  }
}
