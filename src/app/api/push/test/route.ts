import { NextResponse } from "next/server";
import { requireActiveProfile } from "@/lib/supabase/authGuard";
import { isWebPushConfigured, sendPushToUser } from "@/lib/push/serverPush";

export async function POST() {
  try {
    const auth = await requireActiveProfile();
    if (!auth.ok) return auth.response;

    if (!isWebPushConfigured()) {
      return NextResponse.json(
        { error: "Chưa cấu hình VAPID keys trên server." },
        { status: 400 }
      );
    }

    const result = await sendPushToUser({
      userId: auth.userId,
      title: "Chuông CVN Flow hoạt động tốt!",
      body: `Xin chào ${auth.profile.full_name}, điện thoại này sẽ nhận thông báo ngay khi có lệnh mới.`,
      url: "/",
      tag: `test-${Date.now()}`,
    });

    if (result.skipped) {
      return NextResponse.json(
        {
          error:
            "Máy chủ thiếu cấu hình SUPABASE_SERVICE_ROLE_KEY để gửi thông báo đẩy.",
        },
        { status: 500 }
      );
    }

    if (result.sent === 0) {
      return NextResponse.json(
        {
          error:
            "Chưa tìm thấy thiết bị đã bật thông báo cho tài khoản này. Vui lòng bật lại chuông thông báo.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, sent: result.sent });
  } catch (err) {
    console.error("push test error:", err);
    return NextResponse.json(
      { error: "Không thể gửi thông báo thử." },
      { status: 500 }
    );
  }
}
