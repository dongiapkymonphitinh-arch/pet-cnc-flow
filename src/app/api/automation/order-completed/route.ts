import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { sendPushToRoles } from "@/lib/push/serverPush";
import type {
  PipelineTimelineEntry,
  ProductionOrder,
  ProjectPipeline,
} from "@/lib/types";

/**
 * Tự động đồng bộ tiến độ khi Thợ CNC hoàn thành 1 Lệnh SX ->
 * Kiểm tra hồ sơ Điều phối 8 Cổng liên kết -> Nếu TẤT CẢ lệnh CNC của dự án đã xong 100%,
 * tự ghi nhật ký & bắn chuông báo Quản lý / Kho / Giám sát xếp xe xuất xưởng!
 */
export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      ["CNC", "MANAGER", "QS"],
      "Không có quyền đồng bộ hoàn thành lệnh CNC."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      orderCode?: string;
      contractCode?: string;
      projectName?: string;
    };

    const orderCode = (body.orderCode ?? "").trim().toUpperCase();
    const contractCode = (body.contractCode ?? "").trim().toUpperCase();
    if (!orderCode) {
      return NextResponse.json({ ok: true, synced: 0 });
    }

    const { data: pipelinesData, error: pErr } = await auth.supabase
      .from("project_pipelines")
      .select("*")
      .eq("current_gate", "DESIGN_PRODUCTION")
      .limit(100);

    if (pErr || !pipelinesData || pipelinesData.length === 0) {
      return NextResponse.json({ ok: true, synced: 0 });
    }

    const matchingPipelines = (pipelinesData as ProjectPipeline[]).filter((p) => {
      const codes = (p.linked_order_codes || "")
        .split(/[\s,;]+/)
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      return (
        codes.includes(orderCode) ||
        (contractCode && p.project_code.toUpperCase() === contractCode)
      );
    });

    if (matchingPipelines.length === 0) {
      return NextResponse.json({ ok: true, synced: 0 });
    }

    const { data: allOrdersData } = await auth.supabase
      .from("production_orders")
      .select("order_code, contract_code, status")
      .neq("status", "REJECTED")
      .limit(500);

    const allOrders = (allOrdersData ?? []) as Pick<
      ProductionOrder,
      "order_code" | "contract_code" | "status"
    >[];

    let synced = 0;

    for (const p of matchingPipelines) {
      const linkedCodes = new Set(
        (p.linked_order_codes || "")
          .split(/[\s,;]+/)
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean)
      );
      linkedCodes.add(orderCode);

      const relatedOrders = allOrders.filter(
        (o) =>
          linkedCodes.has(o.order_code.toUpperCase()) ||
          (o.contract_code || "").trim().toUpperCase() ===
            p.project_code.toUpperCase()
      );

      const doneCount = relatedOrders.filter(
        (o) => o.status === "COMPLETED"
      ).length;
      const totalCount = Math.max(1, relatedOrders.length);
      const allDone = doneCount >= totalCount;

      const nowIso = new Date().toISOString();
      const logEntry: PipelineTimelineEntry = {
        at: nowIso,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        gate: p.current_gate,
        action: allDone
          ? `⚙️ Toàn bộ CNC đã cắt xong 100% (${doneCount}/${totalCount} lệnh) — Sẵn sàng xếp xe xuất xưởng!`
          : `⚙️ Đã cắt xong lệnh ${orderCode} (Tiến độ CNC: ${doneCount}/${totalCount} lệnh)`,
        note: `Tự động đồng bộ từ máy CNC`,
      };

      const { error: updErr } = await auth.supabase
        .from("project_pipelines")
        .update({
          timeline_logs: [...(p.timeline_logs ?? []), logEntry],
          updated_at: nowIso,
        })
        .eq("id", p.id);

      if (!updErr) {
        synced += 1;
        if (allDone) {
          await sendPushToRoles({
            roles: ["MANAGER", "WAREHOUSE", "SITE_SUPERVISOR"],
            title: `🚚 Sẵn sàng xuất xưởng: ${p.project_code}`,
            body: `Toàn bộ ${totalCount} lệnh CNC của ${p.project_name} đã cắt xong 100%. Mời xếp xe giao công trình!`,
            url: "/pipeline",
            tag: `cnc-ready-ship-${p.project_code}`,
          }).catch(() => {});
        }
      }
    }

    return NextResponse.json({ ok: true, synced });
  } catch (err) {
    console.error("order-completed automation error:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
