import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile) {
      return NextResponse.json(
        { error: "Tài khoản chưa có vai trò." },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
      userAgent?: string;
    };

    const endpoint = (body.endpoint ?? "").trim();
    const p256dh = (body.keys?.p256dh ?? "").trim();
    const auth = (body.keys?.auth ?? "").trim();

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: "Thiếu thông tin đăng ký Push Subscription." },
        { status: 400 }
      );
    }

    const admin = getServiceClient();
    const dbClient = admin ?? supabase;

    const { error: upsertErr } = await dbClient
      .from("push_subscriptions")
      .upsert(
        {
          user_id: user.id,
          role: profile.role,
          endpoint,
          p256dh,
          auth,
          user_agent: (body.userAgent ?? "").slice(0, 200),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint" }
      );

    if (upsertErr) {
      throw upsertErr;
    }

    return NextResponse.json({ ok: true, role: profile.role });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Không thể lưu đăng ký thông báo.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
    };
    const endpoint = (body.endpoint ?? "").trim();
    if (!endpoint) {
      return NextResponse.json({ ok: true });
    }

    const admin = getServiceClient();
    const dbClient = admin ?? supabase;

    await dbClient
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint);

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Không thể hủy đăng ký thông báo.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
