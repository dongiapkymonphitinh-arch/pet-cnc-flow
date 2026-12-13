"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ClipboardList,
  FileSpreadsheet,
  Home,
  LogOut,
  RefreshCw,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { ROLE_LABELS, type UserRole } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  group: "OPS" | "ADMIN";
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Việc của tôi",
    shortLabel: "Việc tôi",
    group: "OPS",
    icon: Home,
    roles: ["MANAGER", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
  },
  {
    href: "/orders",
    label: "Tất cả lệnh SX",
    shortLabel: "Lệnh SX",
    group: "OPS",
    icon: ClipboardList,
    roles: ["MANAGER", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
  },
  {
    href: "/inventory",
    label: "Tồn kho PET",
    shortLabel: "Tồn kho",
    group: "OPS",
    icon: Boxes,
    roles: ["MANAGER", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
  },
  {
    href: "/misa-export",
    label: "Xuất MISA",
    shortLabel: "MISA",
    group: "ADMIN",
    icon: FileSpreadsheet,
    roles: ["ACCOUNTANT", "MANAGER", "GM"],
  },
  {
    href: "/dashboard",
    label: "Báo cáo Sếp",
    shortLabel: "Báo cáo",
    group: "ADMIN",
    icon: BarChart3,
    roles: ["GM", "MANAGER", "ACCOUNTANT"],
  },
  {
    href: "/ai-assistant",
    label: "Trợ lý AI",
    shortLabel: "Trợ lý AI",
    group: "ADMIN",
    icon: Sparkles,
    roles: ["GM", "MANAGER", "ACCOUNTANT"],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "Không gian làm việc",
  "/orders": "Danh sách Lệnh Sản Xuất",
  "/inventory": "Kho nguyên liệu tấm PET",
  "/misa-export": "Xuất chứng từ MISA & Lịch sử kho",
  "/dashboard": "Dashboard Điều hành Ban Giám Đốc",
  "/ai-assistant": "Trung tâm Trợ lý AI & Tự động hóa SLA",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    currentProfile,
    orders,
    inventory,
    realtimeStatus,
    refreshAll,
    loading,
  } = useWorkspace();
  const [loggingOut, setLoggingOut] = useState(false);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(currentProfile.role)),
    [currentProfile.role]
  );

  const opsNav = visibleNav.filter((i) => i.group === "OPS");
  const adminNav = visibleNav.filter((i) => i.group === "ADMIN");

  const badges = useMemo(() => {
    let myPending = 0;
    if (currentProfile.role === "ACCOUNTANT") {
      myPending = orders.filter((o) => o.status === "PENDING_ACCOUNTANT").length;
    } else if (currentProfile.role === "WAREHOUSE") {
      myPending = orders.filter((o) => o.status === "PENDING_WAREHOUSE").length;
    } else if (currentProfile.role === "CNC") {
      myPending = orders.filter((o) => o.status === "PENDING_CNC").length;
    } else if (currentProfile.role === "MANAGER") {
      myPending = orders.filter((o) => o.status === "REJECTED").length;
    }

    const activeOrders = orders.filter(
      (o) => o.status !== "COMPLETED" && o.status !== "REJECTED"
    ).length;

    const lowStock = inventory.filter(
      (i) => i.stock_sheets <= i.min_stock_sheets
    ).length;

    return { myPending, activeOrders, lowStock };
  }, [currentProfile.role, orders, inventory]);

  const getBadgeCount = (href: string): number => {
    if (href === "/") return badges.myPending;
    if (href === "/orders") return badges.activeOrders;
    if (href === "/inventory") return badges.lowStock;
    return 0;
  };

  const pageTitle = PAGE_TITLES[pathname] || "PET-CNC Flow";

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const renderNavLink = (item: NavItem) => {
    const active =
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    const Icon = item.icon;
    const count = getBadgeCount(item.href);
    const isWarning = item.href === "/inventory" && count > 0;

    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={true}
        className={`group flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all whitespace-nowrap ${
          active
            ? "bg-blue-600 text-white shadow-md shadow-blue-600/25"
            : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              active
                ? "text-white"
                : item.href === "/ai-assistant"
                ? "text-amber-400"
                : "text-slate-400 group-hover:text-white"
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {count > 0 && (
          <span
            className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold ${
              isWarning
                ? "bg-rose-500 text-white"
                : active
                ? "bg-white/20 text-white"
                : "bg-slate-800 text-slate-200 border border-slate-700"
            }`}
          >
            {count}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-100/70">
      {/* Desktop Fixed Dark ERP Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-slate-950 text-slate-100 border-r border-slate-800/80 z-40">
        {/* Brand Lockup */}
        <div className="h-16 px-4 flex items-center gap-3 border-b border-slate-800/80 shrink-0">
          <div className="h-10 w-10 rounded-xl bg-amber-400 text-slate-950 font-black text-sm tracking-tight flex items-center justify-center shadow-sm shrink-0">
            CVN
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-white tracking-tight truncate">
              PET-CNC Flow
            </div>
            <div className="text-[11px] font-medium text-slate-400 truncate">
              CVN Acoustics • Xưởng PET
            </div>
          </div>
        </div>

        {/* Navigation Groups */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Vận hành xưởng
            </div>
            {opsNav.map(renderNavLink)}
          </div>

          {adminNav.length > 0 && (
            <div className="space-y-1">
              <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Quản trị & AI
              </div>
              {adminNav.map(renderNavLink)}
            </div>
          )}
        </div>

        {/* Bottom Realtime + Push + User Card */}
        <div className="p-3 border-t border-slate-800/80 space-y-2.5 shrink-0 bg-slate-950">
          <PushNotificationToggle variant="sidebar" />

          <div
            className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold border ${
              realtimeStatus === "connected"
                ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/60"
                : realtimeStatus === "connecting"
                ? "bg-amber-950/60 text-amber-300 border-amber-800/60"
                : "bg-rose-950/60 text-rose-300 border-rose-800/60"
            }`}
          >
            <span className="flex items-center gap-2">
              {realtimeStatus === "connected" ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Đồng bộ Realtime</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>
                    {realtimeStatus === "connecting"
                      ? "Đang kết nối..."
                      : "Mất kết nối"}
                  </span>
                </>
              )}
            </span>
            <Wifi className="h-3.5 w-3.5 opacity-75" />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900 border border-slate-800 p-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-300 font-extrabold text-xs flex items-center justify-center shrink-0">
                {getInitials(currentProfile.full_name)}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-xs font-bold text-white truncate">
                  {currentProfile.full_name}
                </div>
                <div className="text-[11px] font-semibold text-amber-400 truncate mt-0.5">
                  {ROLE_LABELS[currentProfile.role]}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="p-2 rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 transition-colors shrink-0"
              title="Đăng xuất"
              aria-label="Đăng xuất"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64 pb-20 lg:pb-0">
        {/* Slim Sticky Top Header */}
        <header className="no-print sticky top-0 z-30 h-14 border-b border-slate-200/80 bg-white/90 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="lg:hidden h-8 w-8 rounded-lg bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center shrink-0"
            >
              CVN
            </Link>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {pageTitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PushNotificationToggle variant="topbar" />

            {/* Mobile Realtime Pill */}
            <span
              className={`lg:hidden inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold border ${
                realtimeStatus === "connected"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeStatus === "connected"
                    ? "bg-emerald-500 animate-pulse"
                    : "bg-amber-500"
                }`}
              />
              Live
            </span>

            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              title="Làm mới dữ liệu"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin text-blue-600" : ""}`}
              />
              <span className="hidden sm:inline">Đồng bộ</span>
            </button>

            <div className="lg:hidden flex items-center gap-1.5 border-l border-slate-200 pl-2">
              <span className="text-xs font-bold text-slate-800 max-w-[90px] truncate">
                {currentProfile.full_name}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                aria-label="Đăng xuất"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 mx-auto w-full max-w-7xl px-3 sm:px-6 py-5 animate-fade-in">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Dock */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around h-16 px-1 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
        {visibleNav.slice(0, 5).map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          const count = item.href === "/" ? badges.myPending : 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl min-w-[58px] text-[10px] font-bold transition-colors ${
                active
                  ? "text-blue-700 bg-blue-50"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[66px]">{item.shortLabel}</span>
              {count > 0 && (
                <span className="absolute top-1 right-2.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-extrabold text-white">
                  {count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
