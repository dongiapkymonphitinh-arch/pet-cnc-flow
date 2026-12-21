import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { sendPushToRoles } from "@/lib/push/serverPush";
import type { UserRole } from "@/lib/types";

const ALLOWED_TARGET_ROLES = new Set<UserRole>([
  "MANAGER",
  "QS",
  "ACCOUNTANT",
  "WAREHOUSE",
  "CNC",
  "GM",
  "SALE",
  "SITE_SUPERVISOR",
]);

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile(
      [
        "MANAGER",
        "QS",
        "ACCOUNTANT",
        "WAREHOUSE",
        "CNC",
        "GM",
        "SALE",
        "SITE_SUPERVISOR",
      ],
      "Tài khoản không hợp lệ."
    );
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as {
      targetRoles?: unknown;
      title?: unknown;
      message?: unknown;
      url?: unknown;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    }

    const rawRoles = Array.isArray(body.targetRoles) ? body.targetRoles : [];
    const targetRoles = rawRoles.filter((r): r is UserRole =>
      ALLOWED_TARGET_ROLES.has(String(r) as UserRole)
    );

    const title = String(body.title ?? "").trim().slice(0, 140);
    const message = String(body.message ?? "").trim().slice(0, 320);
    const url = String(body.url ?? "/pipeline").startsWith("/")
      ? String(body.url ?? "/pipeline")
      : "/pipeline";

    if (targetRoles.length === 0 || !title || !message) {
      return NextResponse.json(
        { error: "Thiếu bộ phận nhận hoặc nội dung thông báo." },
        { status: 400 }
      );
    }

    const pushResult = await sendPushToRoles({
      roles: targetRoles,
      title,
      body: message,
      url,
      tag: `cvn-pipeline-${Date.now()}`,
    });

    return NextResponse.json({
      ok: true,
      pushedCount: pushResult.sent,
    });
  } catch (err) {
    console.error("pipeline notify error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lỗi gửi thông báo." },
      { status: 500 }
    );
  }
}
