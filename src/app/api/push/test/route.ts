import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isWebPushConfigured, sendPushToUser } from "@/lib/push/serverPush";

export async function POST() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
    }

    if (!isWebPushConfigured()) {
      return NextResponse.json(
        { error: "Chưa cấu hình VAPID keys trên server." },
        { status: 400 }
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();

    const result = await sendPushToUser({
      userId: user.id,
      title: "🔔 Chuông PET-CNC Flow hoạt động tốt!",
      body: `Xin chào ${profile?.full_name || "bạn"}, điện thoại này sẽ nhận thông báo ngay khi có lệnh mới.`,
      url: "/",
      tag: `test-${Date.now()}`,
    });

    if (result.sent === 0) {
      return NextResponse.json(
        {
          error:
            "Chưa tìm thấy thiết bị đã bật thông báo hoặc bạn chưa chạy bảng push_subscriptions trên Supabase.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, sent: result.sent });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Không thể gửi thông báo thử.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
