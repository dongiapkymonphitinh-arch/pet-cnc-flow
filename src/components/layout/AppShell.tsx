"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  Calculator,
  ClipboardList,
  FileSpreadsheet,
  Home,
  LogOut,
  RefreshCw,
  Sparkles,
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
  group: "QS" | "OPS" | "ADMIN";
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
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
  },
  {
    href: "/qs",
    label: "QS & Báo giá",
    shortLabel: "QS",
    group: "QS",
    icon: Calculator,
    roles: ["QS", "MANAGER", "ACCOUNTANT", "GM"],
  },
  {
    href: "/orders",
    label: "Lệnh sản xuất",
    shortLabel: "Lệnh SX",
    group: "OPS",
    icon: ClipboardList,
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
  },
  {
    href: "/inventory",
    label: "Tồn kho PET",
    shortLabel: "Tồn kho",
    group: "OPS",
    icon: Boxes,
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM"],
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
    roles: ["GM", "MANAGER", "ACCOUNTANT", "QS"],
  },
  {
    href: "/ai-assistant",
    label: "Trợ lý AI",
    shortLabel: "AI",
    group: "ADMIN",
    icon: Sparkles,
    roles: ["GM", "MANAGER", "ACCOUNTANT", "QS"],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "Không gian làm việc",
  "/qs": "QS • Bóc tách khối lượng, Báo giá & Quyết toán",
  "/orders": "Danh sách Lệnh Sản Xuất",
  "/inventory": "Tồn kho nguyên liệu PET",
  "/misa-export": "Xuất chứng từ MISA & Lịch sử kho",
  "/dashboard": "Dashboard Ban Giám Đốc",
  "/ai-assistant": "Trung tâm Trợ lý AI",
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
    qsProjects,
    realtimeStatus,
    refreshAll,
    loading,
  } = useWorkspace();
  const [loggingOut, setLoggingOut] = useState(false);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(currentProfile.role)),
    [currentProfile.role]
  );

  const qsNav = visibleNav.filter((i) => i.group === "QS");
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

    const activeQs = qsProjects.filter(
      (p) => p.status !== "SETTLED" && p.status !== "CANCELLED"
    ).length;

    return { myPending, activeOrders, lowStock, activeQs };
  }, [currentProfile.role, orders, inventory, qsProjects]);

  const getBadgeCount = (href: string): number => {
    if (href === "/") return badges.myPending;
    if (href === "/orders") return badges.activeOrders;
    if (href === "/inventory") return badges.lowStock;
    if (href === "/qs") return badges.activeQs;
    return 0;
  };

  const pageTitle = PAGE_TITLES[pathname] || "CVN Acoustics";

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
        className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold transition-all whitespace-nowrap ${
          active
            ? "bg-slate-900 text-white shadow-sm"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              active
                ? "text-white"
                : item.href === "/ai-assistant"
                ? "text-indigo-500"
                : "text-slate-400 group-hover:text-slate-700"
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {count > 0 && (
          <span
            className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
              isWarning
                ? "bg-rose-500 text-white"
                : active
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {count}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      {/* Desktop Minimalist Light Sidebar (Linear / Stripe style) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 lg:left-0 bg-white border-r border-slate-200/80 z-40">
        {/* Brand Lockup */}
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-slate-100 shrink-0">
          <div className="h-8 w-8 rounded-lg bg-slate-900 text-amber-400 font-black text-xs tracking-tight flex items-center justify-center shrink-0">
            CVN
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
              CVN Flow
            </div>
            <div className="text-[10px] font-semibold text-slate-400 truncate">
              QS • Sản xuất PET • AI
            </div>
          </div>
        </div>

        {/* Navigation Groups */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {qsNav.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Dự án & QS
              </div>
              {qsNav.map(renderNavLink)}
            </div>
          )}

          <div className="space-y-0.5">
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Vận hành xưởng
            </div>
            {opsNav.map(renderNavLink)}
          </div>

          {adminNav.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Tài chính & AI
              </div>
              {adminNav.map(renderNavLink)}
            </div>
          )}
        </div>

        {/* Bottom Push + Realtime + User */}
        <div className="p-3 border-t border-slate-100 space-y-2 shrink-0 bg-white">
          <PushNotificationToggle variant="sidebar" />

          <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/70 p-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {getInitials(currentProfile.full_name)}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {currentProfile.full_name}
                </div>
                <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5">
                  {ROLE_LABELS[currentProfile.role]}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors shrink-0"
              title="Đăng xuất"
              aria-label="Đăng xuất"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60 pb-20 lg:pb-0">
        {/* Slim Glassmorphic Top Header */}
        <header className="no-print sticky top-0 z-30 h-14 border-b border-slate-200/70 bg-white/85 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="lg:hidden h-8 w-8 rounded-lg bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center shrink-0"
            >
              CVN
            </Link>
            <div className="text-sm font-bold text-slate-800 truncate">
              {pageTitle}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PushNotificationToggle variant="topbar" />

            {/* Subtle Realtime Pill */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                realtimeStatus === "connected"
                  ? "bg-emerald-50/80 text-emerald-700 border-emerald-200/70"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {realtimeStatus === "connected" ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="hidden sm:inline">Realtime</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" />
                  <span className="hidden sm:inline">Đang nối</span>
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              title="Làm mới dữ liệu"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin text-slate-900" : ""}`}
              />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            <div className="lg:hidden flex items-center gap-1 border-l border-slate-200 pl-2">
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
        <main className="flex-1 mx-auto w-full max-w-6xl px-3 sm:px-6 py-6 animate-fade-in">
          {children}
        </main>
      </div>

      {/* Minimal Mobile Bottom Dock */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 flex items-center justify-around h-16 px-1">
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
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl min-w-[56px] text-[10px] font-bold transition-colors ${
                active
                  ? "text-slate-900 bg-slate-100"
                  : "text-slate-400 hover:text-slate-700"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[64px]">{item.shortLabel}</span>
              {count > 0 && (
                <span className="absolute top-1 right-2 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-extrabold text-white">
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
