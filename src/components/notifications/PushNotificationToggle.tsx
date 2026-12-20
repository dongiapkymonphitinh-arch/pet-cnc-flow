"use client";

import React from "react";
import { Bell, BellOff, BellRing, Smartphone } from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";

interface PushNotificationToggleProps {
  variant?: "sidebar" | "topbar" | "banner";
}

export function PushNotificationToggle({
  variant = "sidebar",
}: PushNotificationToggleProps) {
  const { push } = useWorkspace();

  if (variant === "topbar") {
    return (
      <button
        type="button"
        disabled={push.busy || push.testing}
        onClick={() =>
          push.subscribed ? void push.testPush() : void push.enable()
        }
        className={`lg:hidden inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
          push.subscribed
            ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
            : "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100"
        }`}
        title={push.subscribed ? "Thử chuông thông báo" : "Bật chuông thông báo"}
      >
        {push.subscribed ? (
          <>
            <BellRing className="h-3.5 w-3.5" />
            <span>Chuông</span>
          </>
        ) : (
          <>
            <Bell className="h-3.5 w-3.5 text-amber-600" />
            <span>Bật chuông</span>
          </>
        )}
      </button>
    );
  }

  if (variant === "banner") {
    if (push.subscribed) return null;

    if (push.isIosBrowserNotInstalled) {
      return (
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-700 flex items-start gap-2.5 shadow-sm">
          <Smartphone className="h-5 w-5 text-slate-900 shrink-0 mt-0.5" />
          <div>
            <strong className="text-slate-900">
              Cài App lên iPhone để nhận chuông báo khóa màn hình:
            </strong>{" "}
            Bấm nút <strong>Chia sẻ (↑)</strong> ở dưới Safari → chọn{" "}
            <strong>Thêm vào Màn hình chính</strong> → mở App rồi bấm{" "}
            <strong>Bật chuông</strong>.
          </div>
        </div>
      );
    }

    if (!push.supported) return null;

    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
          <BellRing className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Bật chuông báo đơn mới ngay trên điện thoại.</strong> Khi có
            đơn chuyển tới khâu của bạn, thiết bị sẽ tự rung & hiện thông báo dù
            đang khóa màn hình.
          </div>
        </div>
        <button
          type="button"
          disabled={push.busy}
          onClick={() => void push.enable()}
          className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm disabled:opacity-60"
        >
          <Bell className="h-4 w-4 text-amber-400" />
          {push.busy ? "Đang bật..." : "Bật thông báo ngay"}
        </button>
      </div>
    );
  }

  // Sidebar variant (Light minimalist)
  return (
    <div className="space-y-1.5">
      {push.subscribed ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={push.testing}
            onClick={() => void push.testPush()}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            <BellRing className="h-3.5 w-3.5" />
            {push.testing ? "Đang gửi..." : "Chuông: Đang bật"}
          </button>
          <button
            type="button"
            disabled={push.busy}
            onClick={() => void push.disable()}
            className="p-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-400 hover:text-rose-600"
            title="Tắt thông báo trên thiết bị này"
            aria-label="Tắt thông báo"
          >
            <BellOff className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={push.busy}
          onClick={() => void push.enable()}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-60 transition-colors"
        >
          <Bell className="h-3.5 w-3.5 text-amber-600" />
          {push.busy ? "Đang bật..." : "Bật chuông báo đơn"}
        </button>
      )}
    </div>
  );
}
