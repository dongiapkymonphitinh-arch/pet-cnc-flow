import * as webpush from "web-push";
import { createClient } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/types";

interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function isWebPushConfigured(): boolean {
  const pub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  return Boolean(
    pub &&
      priv &&
      !pub.includes("your-vapid") &&
      !priv.includes("your-vapid")
  );
}

export function isValidPushEndpoint(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    // Chống SSRF tới địa chỉ nội bộ / metadata
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.|\[::1\]|::1)/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    // Chỉ cho phép các máy chủ Web Push chuẩn (FCM, Mozilla, Apple, Windows WNS, Edge, Opera)
    const allowedSuffixes = [
      "fcm.googleapis.com",
      "android.googleapis.com",
      "push.services.mozilla.com",
      "push.apple.com",
      "notify.windows.com",
      "wns2.windows.com",
      "push.samsungosp.com",
      "push.web.opera.com",
    ];
    return allowedSuffixes.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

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

function configureVapid(): boolean {
  try {
    const pub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
    const priv = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
    const subject = (
      process.env.VAPID_SUBJECT ?? "mailto:admin@petcnc.vn"
    ).trim();
    webpush.setVapidDetails(subject, pub, priv);
    return true;
  } catch (err) {
    console.error("VAPID configuration error:", err);
    return false;
  }
}

async function dispatchToSubscriptions(
  subs: StoredSubscription[],
  payload: PushPayload
): Promise<{ sent: number; failed: number }> {
  if (subs.length === 0) return { sent: 0, failed: 0 };

  if (!configureVapid()) {
    return { sent: 0, failed: subs.length };
  }

  const supabase = getServiceClient();
  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    tag: payload.tag || "pet-cnc-notification",
  });

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      if (!isValidPushEndpoint(sub.endpoint)) {
        staleIds.push(sub.id);
        failed += 1;
        return;
      }
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          bodyJson,
          { TTL: 60 * 60 * 12 }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          staleIds.push(sub.id);
        }
      }
    })
  );

  if (staleIds.length > 0 && supabase) {
    await supabase.from("push_subscriptions").delete().in("id", staleIds);
  }

  return { sent, failed };
}

export async function sendPushToRoles(options: {
  roles: UserRole[];
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (!isWebPushConfigured() || options.roles.length === 0) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const supabase = getServiceClient();
  if (!supabase) {
    return { sent: 0, failed: 0, skipped: true };
  }

  // Chỉ gửi cho nhân sự đang kích hoạt (is_active = true) và đúng vai trò hiện tại trong profiles
  const { data: activeProfiles, error: profErr } = await supabase
    .from("profiles")
    .select("id")
    .eq("is_active", true)
    .in("role", options.roles);

  if (profErr) {
    console.error("sendPushToRoles profiles error:", profErr.message);
    return { sent: 0, failed: 0 };
  }

  const activeUserIds = (activeProfiles ?? []).map((p) => p.id as string);
  if (activeUserIds.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const { data, error: subErr } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", activeUserIds);

  if (subErr) {
    console.error("sendPushToRoles subscriptions error:", subErr.message);
    return { sent: 0, failed: 0 };
  }

  return dispatchToSubscriptions((data ?? []) as StoredSubscription[], {
    title: options.title,
    body: options.body,
    url: options.url,
    tag: options.tag,
  });
}

export async function sendPushToUser(options: {
  userId: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const supabase = getServiceClient();
  if (!supabase) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", options.userId);

  if (error) {
    console.error("sendPushToUser error:", error.message);
    return { sent: 0, failed: 0 };
  }

  return dispatchToSubscriptions((data ?? []) as StoredSubscription[], {
    title: options.title,
    body: options.body,
    url: options.url,
    tag: options.tag,
  });
}
