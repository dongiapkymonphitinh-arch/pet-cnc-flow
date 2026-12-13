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

function configureVapid() {
  const pub = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  const subject = (
    process.env.VAPID_SUBJECT ?? "mailto:admin@petcnc.vn"
  ).trim();
  webpush.setVapidDetails(subject, pub, priv);
}

async function dispatchToSubscriptions(
  subs: StoredSubscription[],
  payload: PushPayload
): Promise<{ sent: number; failed: number }> {
  if (subs.length === 0) return { sent: 0, failed: 0 };

  configureVapid();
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

  const { data } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("role", options.roles);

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

  const { data } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", options.userId);

  return dispatchToSubscriptions((data ?? []) as StoredSubscription[], {
    title: options.title,
    body: options.body,
    url: options.url,
    tag: options.tag,
  });
}
