"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Smartphone } from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface PushNotificationToggleProps {
  variant?: "sidebar" | "topbar" | "banner";
}

export function PushNotificationToggle({
  variant = "sidebar",
}: PushNotificationToggleProps) {
  const { currentProfile } = useWorkspace();
  const { showToast } = useToast();

  const [supported, setSupported] = useState<boolean>(false);
  const [isIosBrowserNotInstalled, setIsIosBrowserNotInstalled] =
    useState<boolean>(false);
  const [subscribed, setSubscribed] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);

  const vapidPublicKey = (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""
  ).trim();

  const syncSubscriptionToServer = useCallback(async (sub: PushSubscription) => {
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent,
      }),
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);

    if (isIos && !isStandalone) {
      setIsIosBrowserNotInstalled(true);
    }

    const canPush =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      Boolean(vapidPublicKey);

    setSupported(canPush);
    if (!canPush) return;

    void (async () => {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          setSubscribed(true);
          // Đồng bộ lại vai trò mới nhất nếu đổi nick trên cùng 1 điện thoại
          await syncSubscriptionToServer(existing);
        } else {
          setSubscribed(false);
        }
      } catch {
        // Bỏ qua nếu trình duyệt chặn SW
      }
    })();
  }, [vapidPublicKey, currentProfile.id, currentProfile.role, syncSubscriptionToServer]);

  const handleEnable = async () => {
    if (!supported) {
      if (isIosBrowserNotInstalled) {
        showToast({
          type: "info",
          title: "Cài lên màn hình chính iPhone trước",
          description:
            "Bấm nút Chia sẻ (↑) ở Safari -> Thêm vào Màn hình chính -> Mở App vừa tạo rồi bấm Bật chuông.",
        });
      } else {
        showToast({
          type: "warning",
          title: "Trình duyệt chưa hỗ trợ Web Push",
          description:
            "Hãy mở bằng Chrome (Android/PC) hoặc cài ra màn hình chính trên iPhone iOS 16.4+.",
        });
      }
      return;
    }

    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        showToast({
          type: "warning",
          title: "Bạn chưa cấp quyền Thông báo",
          description:
            "Vui lòng vào Cài đặt trình duyệt / Điện thoại bật lại quyền Thông báo cho trang web này.",
        });
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const keyArray = urlBase64ToUint8Array(vapidPublicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyArray.buffer as ArrayBuffer,
        });
      }

      const json = sub.toJSON();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          userAgent: navigator.userAgent,
        }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Không lưu được đăng ký chuông báo.");
      }

      setSubscribed(true);
      showToast({
        type: "success",
        title: "🔔 Đã bật chuông báo cho thiết bị này!",
        description:
          "Từ giờ có đơn mới tới khâu của bạn, điện thoại sẽ tự rung và nổ chuông ngay.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không bật được thông báo",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }
      setSubscribed(false);
      showToast({
        type: "info",
        title: "Đã tắt thông báo trên thiết bị này",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestPush = async () => {
    setTesting(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Không gửi được chuông thử.");
      }
      showToast({
        type: "success",
        title: "Đã gửi thông báo thử!",
        description: "Kiểm tra thanh thông báo của điện thoại/máy tính.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Thử chuông thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setTesting(false);
    }
  };

  if (variant === "topbar") {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => (subscribed ? void handleTestPush() : void handleEnable())}
        className={`lg:hidden inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold border transition-colors ${
          subscribed
            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
            : "bg-amber-400 text-slate-950 border-amber-500 animate-pulse"
        }`}
        title={subscribed ? "Thử chuông thông báo" : "Bật chuông thông báo"}
      >
        {subscribed ? (
          <>
            <BellRing className="h-3.5 w-3.5" />
            <span>Chuông</span>
          </>
        ) : (
          <>
            <Bell className="h-3.5 w-3.5" />
            <span>Bật chuông</span>
          </>
        )}
      </button>
    );
  }

  if (variant === "banner") {
    if (subscribed) return null;

    if (isIosBrowserNotInstalled) {
      return (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950 flex items-start gap-2.5">
          <Smartphone className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <strong>Cài App lên iPhone để nhận chuông báo khóa màn hình:</strong>{" "}
            Bấm nút <strong>Chia sẻ (↑)</strong> ở dưới Safari → chọn{" "}
            <strong>Thêm vào Màn hình chính</strong> → mở App từ màn hình chính rồi bấm{" "}
            <strong>Bật chuông</strong>.
          </div>
        </div>
      );
    }

    if (!supported) return null;

    return (
      <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
          <BellRing className="h-5 w-5 text-amber-600 shrink-0 mt-0.5 animate-bounce" />
          <div>
            <strong>Bật chuông báo đơn mới ngay trên điện thoại!</strong> Để khi có đơn chuyển tới khâu của bạn, máy tự rung & hiện thông báo dù đang tắt màn hình.
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEnable()}
          className="shrink-0 rounded-xl bg-slate-950 hover:bg-slate-800 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-amber-300 shadow-sm disabled:opacity-60"
        >
          {busy ? "Đang bật..." : "🔔 Bật thông báo ngay"}
        </button>
      </div>
    );
  }

  // Sidebar variant (Light minimalist)
  return (
    <div className="space-y-1.5">
      {subscribed ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTestPush()}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-2.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            <BellRing className="h-3.5 w-3.5" />
            {testing ? "Đang gửi..." : "Chuông: Đang bật"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDisable()}
            className="p-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-400 hover:text-rose-600"
            title="Tắt thông báo trên thiết bị này"
          >
            <BellOff className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEnable()}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-2 text-xs font-bold text-amber-900 disabled:opacity-60 transition-colors"
        >
          <Bell className="h-3.5 w-3.5 text-amber-600" />
          {busy ? "Đang bật..." : "Bật chuông báo đơn"}
        </button>
      )}
    </div>
  );
}
