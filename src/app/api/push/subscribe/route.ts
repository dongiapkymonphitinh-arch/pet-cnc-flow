import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { isValidPushEndpoint } from "@/lib/push/serverPush";

function getServiceClient() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !key || url.includes("your-project-id")) {
    return null;
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveProfile();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
      userAgent?: string;
    };

    const endpoint = String(body.endpoint ?? "").trim();
    const p256dh = String(body.keys?.p256dh ?? "").trim();
    const authKey = String(body.keys?.auth ?? "").trim();

    if (!endpoint || !p256dh || !authKey) {
      return NextResponse.json(
        { error: "Thiếu thông tin đăng ký Push Subscription." },
        { status: 400 }
      );
    }

    if (!isValidPushEndpoint(endpoint)) {
      return NextResponse.json(
        { error: "Địa chỉ Push endpoint không hợp lệ." },
        { status: 400 }
      );
    }

    const admin = getServiceClient();
    const dbClient = admin ?? auth.supabase;

    const { error: upsertErr } = await dbClient
      .from("push_subscriptions")
      .upsert(
        {
          user_id: auth.userId,
          role: auth.profile.role,
          endpoint,
          p256dh,
          auth: authKey,
          user_agent: String(body.userAgent ?? "").slice(0, 200),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      );

    if (upsertErr) {
      throw upsertErr;
    }

    return NextResponse.json({ ok: true, role: auth.profile.role });
  } catch (err) {
    console.error("push subscribe POST error:", err);
    return NextResponse.json(
      { error: "Không thể lưu đăng ký thông báo." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireActiveProfile();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
    };
    const endpoint = String(body.endpoint ?? "").trim();
    if (!endpoint) {
      return NextResponse.json({ ok: true });
    }

    const admin = getServiceClient();
    const dbClient = admin ?? auth.supabase;

    // Luôn lọc theo user_id để chống xóa nhầm thiết bị của người khác
    const { error } = await dbClient
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", auth.userId);

    if (error) {
      throw error;
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("push subscribe DELETE error:", err);
    return NextResponse.json(
      { error: "Không thể hủy đăng ký thông báo." },
      { status: 500 }
    );
  }
}
