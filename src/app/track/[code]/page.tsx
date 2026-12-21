import React from "react";
import { createClient } from "@supabase/supabase-js";
import {
  buildMbBankVietQrUrl,
  getGateMeta,
  PIPELINE_GATES,
} from "@/lib/pipeline/pipelineEngine";
import { CVN_COMMERCIAL_TERMS } from "@/lib/ai/cvnKnowledgeBase";
import {
  formatDateTimeVN,
  formatDateVN,
  formatVnd,
  safeExternalUrl,
  type PipelineGate,
} from "@/lib/types";

export const dynamic = "force-dynamic";

interface PublicPipelineRow {
  project_code: string;
  project_name: string;
  customer_name: string;
  site_address: string;
  item_summary: string;
  target_delivery_date: string | null;
  current_gate: PipelineGate;
  contract_value_after_vat: number;
  deposit_required_vnd: number;
  paid_amount_vnd: number;
  deposit_confirmed: boolean;
  shipped_at: string | null;
  shipping_note: string;
  shipping_photo_url: string | null;
  accepted_at: string | null;
  acceptance_note: string;
  acceptance_photo_url: string | null;
  updated_at: string;
}

const CUSTOMER_STEP_LABELS: Record<PipelineGate, string> = {
  SALE_INTAKE: "Tiếp nhận yêu cầu & lên phương án",
  SITE_SURVEY: "Khảo sát đo đạc thực tế tại công trình",
  DEPOSIT_LOCK: "Xác nhận đặt cọc triển khai",
  DESIGN_PRODUCTION: "Thiết kế kỹ thuật & Gia công CNC tại xưởng",
  SHIPPED_TO_SITE: "Xuất xưởng & Vận chuyển tới công trình",
  INSTALLED_ACCEPTED: "Hoàn tất lắp đặt & Nghiệm thu",
  AR_COLLECTION: "Quyết toán & Hoàn thiện hồ sơ",
  CLOSED_PAID: "Hoàn thành đơn hàng",
};

async function fetchPublicProject(
  code: string
): Promise<PublicPipelineRow | null> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !serviceKey) return null;

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const cleanCode = decodeURIComponent(code).trim().toUpperCase();
  const { data, error } = await supabase
    .from("project_pipelines")
    .select(
      "project_code, project_name, customer_name, site_address, item_summary, target_delivery_date, current_gate, contract_value_after_vat, deposit_required_vnd, paid_amount_vnd, deposit_confirmed, shipped_at, shipping_note, shipping_photo_url, accepted_at, acceptance_note, acceptance_photo_url, updated_at"
    )
    .ilike("project_code", cleanCode)
    .maybeSingle();

  if (error || !data) return null;
  return data as PublicPipelineRow;
}

export default async function CustomerTrackingPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const project = await fetchPublicProject(code);

  if (!project) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-white border border-slate-200 p-8 text-center shadow-sm space-y-3">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-amber-400 font-black text-sm">
            CVN
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Không tìm thấy hồ sơ đơn hàng
          </h1>
          <p className="text-sm text-slate-500">
            Mã đơn <strong className="font-mono">{decodeURIComponent(code)}</strong> chưa tồn tại hoặc liên kết không chính xác. Vui lòng liên hệ nhân viên phụ trách CVN Acoustics để nhận lại link theo dõi.
          </p>
        </div>
      </main>
    );
  }

  const currentMeta = getGateMeta(project.current_gate);
  const totalAfterVat = Number(project.contract_value_after_vat || 0);
  const paidAmount = Number(project.paid_amount_vnd || 0);
  const remaining = Math.max(0, totalAfterVat - paidAmount);
  const depositNeeded = Math.max(
    0,
    Number(project.deposit_required_vnd || Math.round(totalAfterVat * 0.5)) -
      paidAmount
  );

  const isDepositPhase = !project.deposit_confirmed && depositNeeded > 0;
  const qrAmount = isDepositPhase ? depositNeeded : remaining;
  const qrMemo = isDepositPhase
    ? `CVN ${project.project_code} COC`
    : `CVN ${project.project_code} QUYET TOAN`;
  const qrUrl = qrAmount > 0 ? buildMbBankVietQrUrl(qrAmount, qrMemo) : null;

  const shippingImg = safeExternalUrl(project.shipping_photo_url);
  const acceptanceImg = safeExternalUrl(project.acceptance_photo_url);

  return (
    <main className="min-h-screen bg-slate-50 py-6 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Brand & Order Header */}
        <div className="rounded-3xl bg-slate-900 text-white p-6 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2">
              <span className="rounded-xl bg-amber-400 text-slate-950 px-2.5 py-1 text-xs font-black tracking-wide">
                CVN ACOUSTICS
              </span>
              <span className="text-xs font-mono font-bold text-slate-300">
                #{project.project_code}
              </span>
            </div>
            <span className="rounded-full bg-white/10 border border-white/20 px-3 py-1 text-[11px] font-bold text-amber-300">
              Bước {currentMeta.step}/8 • {CUSTOMER_STEP_LABELS[project.current_gate]}
            </span>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {project.project_name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Khách hàng: <strong className="text-white">{project.customer_name}</strong>
              {project.site_address ? ` • ${project.site_address}` : ""}
            </p>
          </div>

          {project.item_summary && (
            <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-xs text-slate-200">
              <strong>Hạng mục:</strong> {project.item_summary}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs text-slate-300">
            <span>
              Dự kiến bàn giao:{" "}
              <strong className="text-white">
                {formatDateVN(project.target_delivery_date)}
              </strong>
            </span>
            <span>Cập nhật: {formatDateTimeVN(project.updated_at)}</span>
          </div>
        </div>

        {/* 8-Step Progress Timeline */}
        <section className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
            Tiến độ thực hiện đơn hàng
          </h2>

          <ol className="space-y-3">
            {PIPELINE_GATES.map((g) => {
              const isDone =
                g.step < currentMeta.step ||
                project.current_gate === "CLOSED_PAID";
              const isCurrent =
                g.gate === project.current_gate &&
                project.current_gate !== "CLOSED_PAID";

              return (
                <li
                  key={g.gate}
                  className={`flex items-start gap-3 rounded-2xl border p-3 ${
                    isCurrent
                      ? "border-indigo-300 bg-indigo-50/70"
                      : isDone
                      ? "border-emerald-200 bg-emerald-50/40"
                      : "border-slate-100 bg-slate-50/40 opacity-65"
                  }`}
                >
                  <div
                    className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                      isDone
                        ? "bg-emerald-600 text-white"
                        : isCurrent
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {isDone ? "✓" : g.step}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-extrabold ${
                        isCurrent
                          ? "text-indigo-950"
                          : isDone
                          ? "text-emerald-950"
                          : "text-slate-600"
                      }`}
                    >
                      {CUSTOMER_STEP_LABELS[g.gate]}
                    </div>
                    {g.gate === "SHIPPED_TO_SITE" && project.shipped_at && (
                      <div className="text-xs text-slate-600 mt-0.5">
                        Đã xuất xưởng lúc {formatDateTimeVN(project.shipped_at)}
                        {project.shipping_note ? ` — ${project.shipping_note}` : ""}
                      </div>
                    )}
                    {g.gate === "INSTALLED_ACCEPTED" && project.accepted_at && (
                      <div className="text-xs text-slate-600 mt-0.5">
                        Đã nghiệm thu lúc {formatDateTimeVN(project.accepted_at)}
                        {project.acceptance_note ? ` — ${project.acceptance_note}` : ""}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Shipping & Acceptance Photos */}
        {(shippingImg || acceptanceImg) && (
          <section className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 shadow-sm space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
              Hình ảnh giao hàng & Nghiệm thu
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {shippingImg && (
                <a
                  href={shippingImg}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-2xl overflow-hidden border border-slate-200 group"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={shippingImg}
                    alt="Ảnh giao hàng"
                    className="w-full h-48 object-cover group-hover:scale-105 transition-transform"
                  />
                  <div className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50">
                    Ảnh xuất xưởng / giao hàng
                  </div>
                </a>
              )}
              {acceptanceImg && (
                <a
                  href={acceptanceImg}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-2xl overflow-hidden border border-slate-200 group"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={acceptanceImg}
                    alt="Ảnh nghiệm thu"
                    className="w-full h-48 object-cover group-hover:scale-105 transition-transform"
                  />
                  <div className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50">
                    Ảnh hoàn thiện / nghiệm thu
                  </div>
                </a>
              )}
            </div>
          </section>
        )}

        {/* Payment Summary & VietQR MB Bank */}
        {totalAfterVat > 0 && (
          <section className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
              Thông tin thanh toán (VietQR MB Bank)
            </h2>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[11px] font-semibold text-slate-500">
                  Tổng giá trị (gồm VAT)
                </div>
                <div className="text-sm sm:text-base font-black text-slate-900 mt-1 tabular-nums">
                  {formatVnd(totalAfterVat)}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] font-semibold text-emerald-700">
                  Đã thanh toán
                </div>
                <div className="text-sm sm:text-base font-black text-emerald-700 mt-1 tabular-nums">
                  {formatVnd(paidAmount)}
                </div>
              </div>
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3">
                <div className="text-[11px] font-semibold text-rose-700">
                  Còn lại
                </div>
                <div className="text-sm sm:text-base font-black text-rose-700 mt-1 tabular-nums">
                  {formatVnd(remaining)}
                </div>
              </div>
            </div>

            {qrUrl ? (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 flex flex-col sm:flex-row items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrUrl}
                  alt="Mã VietQR thanh toán MB Bank CVN Acoustics"
                  className="w-44 h-44 rounded-2xl border border-white shadow-sm bg-white object-contain shrink-0"
                />
                <div className="space-y-1.5 text-xs sm:text-sm text-slate-700 text-center sm:text-left">
                  <div className="inline-flex rounded-full bg-indigo-600 text-white px-2.5 py-0.5 text-[11px] font-extrabold">
                    {isDepositPhase
                      ? "Đợt 1: Thanh toán Tạm ứng / Đặt cọc"
                      : "Đợt cuối: Thanh toán Quyết toán"}
                  </div>
                  <div className="font-extrabold text-slate-900 text-base">
                    Số tiền: {formatVnd(qrAmount)}
                  </div>
                  <div>
                    Ngân hàng: <strong>{CVN_COMMERCIAL_TERMS.bankName}</strong>
                  </div>
                  <div>
                    Số tài khoản:{" "}
                    <strong className="font-mono text-slate-900">
                      {CVN_COMMERCIAL_TERMS.bankAccount}
                    </strong>
                  </div>
                  <div>
                    Chủ TK: <strong>{CVN_COMMERCIAL_TERMS.bankOwner}</strong>
                  </div>
                  <div>
                    Nội dung CK:{" "}
                    <code className="rounded bg-white border border-indigo-200 px-1.5 py-0.5 font-mono font-extrabold text-indigo-900">
                      {qrMemo}
                    </code>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center text-sm font-extrabold text-emerald-800">
                ✓ Đơn hàng đã hoàn tất thanh toán 100%. Cảm ơn Quý khách đã đồng hành cùng CVN Acoustics!
              </div>
            )}
          </section>
        )}

        <footer className="text-center text-xs text-slate-400 pb-6">
          CVN Acoustics • Xưởng sản xuất 251 Hoàng Hữu Nam, TP. Thủ Đức, TP.HCM
        </footer>
      </div>
    </main>
  );
}
