"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Calculator,
  ClipboardList,
  FileCode2,
  FileSpreadsheet,
  GitBranch,
  Home,
  LogOut,
  MapPin,
  Monitor,
  MoreHorizontal,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  WifiOff,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { QrScannerModal } from "@/components/layout/QrScannerModal";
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
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM", "SALE", "SITE_SUPERVISOR"],
  },
  {
    href: "/pipeline",
    label: "Điều phối 8 Cổng",
    shortLabel: "8 Cổng",
    group: "QS",
    icon: GitBranch,
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM", "SALE", "SITE_SUPERVISOR"],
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
    href: "/dxf-checker",
    label: "Kiểm DXF & Giá thành",
    shortLabel: "DXF/Giá",
    group: "QS",
    icon: FileCode2,
    roles: ["MANAGER", "QS", "ACCOUNTANT", "GM", "CNC"],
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
    roles: ["MANAGER", "QS", "ACCOUNTANT", "WAREHOUSE", "CNC", "GM", "SALE", "SITE_SUPERVISOR"],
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
    label: "Báo cáo điều hành",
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
  {
    href: "/tv",
    label: "Màn hình TV Xưởng",
    shortLabel: "TV Xưởng",
    group: "OPS",
    icon: Monitor,
    roles: ["MANAGER", "QS", "WAREHOUSE", "CNC", "GM"],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "Không gian làm việc",
  "/pipeline": "Điều phối 8 Cổng Toàn Công Ty & Radar Đòi Công Nợ",
  "/qs": "QS • Dự toán BOQ, Công thợ khoán & Sản xuất",
  "/dxf-checker": "Kiểm lỗi File DXF • Giá thành Xưởng • Bảng giá Lịch sử",
  "/orders": "Danh sách Lệnh Sản Xuất",
  "/inventory": "Tồn kho nguyên liệu PET",
  "/tv": "Bảng điều độ trực tiếp TV Xưởng (Realtime)",
  "/misa-export": "Xuất chứng từ MISA & Lịch sử kho",
  "/dashboard": "Báo cáo điều hành",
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
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");

  // Ctrl+K / Cmd+K Global Quick Search Shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickOpen((v) => !v);
      } else if (e.key === "Escape") {
        setQuickOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => item.roles.includes(currentProfile.role)),
    [currentProfile.role]
  );

  const quickResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const matchedNav = visibleNav.filter(
      (n) => !q || n.label.toLowerCase().includes(q)
    );
    const matchedPet = q
      ? inventory
          .filter(
            (i) =>
              i.pet_code.toLowerCase().includes(q) ||
              i.color_name.toLowerCase().includes(q) ||
              (i.rack_location || "").toLowerCase().includes(q) ||
              (i.batch_lot || "").toLowerCase().includes(q)
          )
          .slice(0, 6)
      : inventory.slice(0, 4);
    const matchedOrders = q
      ? orders
          .filter(
            (o) =>
              o.order_code.toLowerCase().includes(q) ||
              o.project_name.toLowerCase().includes(q) ||
              o.pet_code.toLowerCase().includes(q)
          )
          .slice(0, 6)
      : orders.slice(0, 4);

    return { matchedNav, matchedPet, matchedOrders };
  }, [quickQuery, visibleNav, inventory, orders]);

  const qsNav = visibleNav.filter((i) => i.group === "QS");
  const opsNav = visibleNav.filter((i) => i.group === "OPS");
  const adminNav = visibleNav.filter((i) => i.group === "ADMIN");

  const hasOverflowMobileNav = visibleNav.length > 5;
  const mobilePrimaryNav = hasOverflowMobileNav
    ? visibleNav.slice(0, 4)
    : visibleNav;
  const mobileOverflowNav = hasOverflowMobileNav ? visibleNav.slice(4) : [];
  const isOverflowActive = mobileOverflowNav.some((item) =>
    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
  );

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
    } else if (currentProfile.role === "QS") {
      myPending = qsProjects.filter(
        (p) => p.status === "DRAFT" || p.status === "QUOTED"
      ).length;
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

  const renderNavLink = (item: NavItem, onNavigate?: () => void) => {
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
        onClick={onNavigate}
        className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-all whitespace-nowrap ${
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
    <div className="min-h-screen flex bg-[#F9FAFB]">
      {/* Desktop Minimalist Light Sidebar */}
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
              {qsNav.map((item) => renderNavLink(item))}
            </div>
          )}

          <div className="space-y-0.5">
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Vận hành xưởng
            </div>
            {opsNav.map((item) => renderNavLink(item))}
          </div>

          {adminNav.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Tài chính & AI
              </div>
              {adminNav.map((item) => renderNavLink(item))}
            </div>
          )}
        </div>

        {/* Bottom Push + User */}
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
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0 print:pl-0 print:pb-0">
        {/* Slim Glassmorphic Top Header */}
        <header className="no-print sticky top-0 z-30 h-14 border-b border-slate-200/70 bg-white/85 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="lg:hidden h-8 w-8 rounded-lg bg-slate-900 text-amber-400 font-black text-xs flex items-center justify-center shrink-0"
            >
              CVN
            </Link>
            <div className="min-w-0 leading-tight">
              <div className="text-sm font-bold text-slate-800 truncate">
                {pageTitle}
              </div>
              <div className="lg:hidden text-[10px] font-medium text-slate-400 truncate">
                {currentProfile.full_name} • {ROLE_LABELS[currentProfile.role]}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Universal QR Scanner Trigger */}
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 hover:bg-indigo-100 px-2.5 py-1.5 text-xs font-extrabold text-indigo-800"
              title="Quét QR kiện hàng LSX, Đơn DH, Máy công cụ hoặc Kệ CAD"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Quét QR</span>
            </button>

            {/* Global Spotlight Search Trigger (Ctrl+K) */}
            <button
              type="button"
              onClick={() => {
                setQuickQuery("");
                setQuickOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/90 hover:bg-white hover:border-slate-300 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 shadow-[0_1px_1px_rgba(15,23,42,0.03)]"
              title="Tìm nhanh Lệnh SX, Mã PET, Vị trí Kệ (Ctrl + K)"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden md:inline">Tìm nhanh đơn, mã PET, kệ...</span>
              <kbd className="hidden lg:inline-flex items-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
                Ctrl K
              </kbd>
            </button>

            <PushNotificationToggle variant="topbar" />

            {/* Subtle Realtime Pill */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                realtimeStatus === "connected"
                  ? "bg-emerald-50/80 text-emerald-700 border-emerald-200/70"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
              title={
                realtimeStatus === "connected"
                  ? "Đã kết nối đồng bộ thời gian thực"
                  : "Đang kết nối lại..."
              }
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
              aria-label="Làm mới dữ liệu"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  loading ? "animate-spin text-slate-900" : ""
                }`}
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
                title="Đăng xuất"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 mx-auto w-full max-w-6xl px-3 sm:px-6 py-6 animate-fade-in print:max-w-none print:px-0 print:py-0">
          {children}
        </main>
      </div>

      {/* Global Quick Spotlight Search Modal (Ctrl+K) */}
      {quickOpen && (
        <div
          className="no-print fixed inset-0 z-[80] bg-slate-900/45 backdrop-blur-sm flex items-start justify-center p-3 sm:pt-16"
          onClick={() => setQuickOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Tìm nhanh toàn hệ thống"
        >
          <div
            className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-100">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Gõ mã PET (BS010), vị trí kệ (C2), mã lệnh (LSX-...), hoặc tên chức năng..."
                className="flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className="rounded-lg px-2 py-1 text-[11px] font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[68vh] overflow-y-auto p-3 space-y-4">
              {/* PET Stock + Exact Rack Location */}
              {quickResults.matchedPet.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Kho Tấm PET & Vị trí Kệ (Sơ đồ 19/11)
                  </div>
                  {quickResults.matchedPet.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        router.push("/inventory");
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                          <span>
                            {item.pet_code} ({item.thickness_mm}mm)
                          </span>
                          {item.rack_location && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              <MapPin className="h-2.5 w-2.5" />
                              {item.rack_location}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.color_name || "—"}
                          {item.batch_lot ? ` • Lô ${item.batch_lot}` : ""}
                        </div>
                      </div>
                      <span className="text-xs font-black text-slate-800 tabular-nums shrink-0">
                        {item.stock_sheets} tấm
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Orders */}
              {quickResults.matchedOrders.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Lệnh Sản Xuất
                  </div>
                  {quickResults.matchedOrders.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        router.push(`/orders?code=${encodeURIComponent(o.order_code)}`);
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900">
                          {o.order_code} — {o.project_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {o.pet_code} ({o.thickness_mm}mm) • {o.planned_sheets} tấm
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}

              {/* Quick Navigation */}
              {quickResults.matchedNav.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    Đi nhanh tới chức năng
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {quickResults.matchedNav.map((nav) => {
                      const Icon = nav.icon;
                      return (
                        <button
                          key={nav.href}
                          type="button"
                          onClick={() => {
                            setQuickOpen(false);
                            router.push(nav.href);
                          }}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Icon className="h-4 w-4 text-slate-400 shrink-0" />
                          <span className="truncate">{nav.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile "Thêm" Bottom Sheet for Overflow Routes */}
      {mobileMoreOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-end"
          onClick={() => setMobileMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Menu mở rộng"
        >
          <div
            className="w-full rounded-t-3xl bg-white border-t border-slate-200 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-slate-900 text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {getInitials(currentProfile.full_name)}
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {currentProfile.full_name}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {ROLE_LABELS[currentProfile.role]}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Đóng menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1">
              {mobileOverflowNav.map((item) =>
                renderNavLink(item, () => setMobileMoreOpen(false))
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className="flex-1">
                <PushNotificationToggle variant="sidebar" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <LogOut className="h-3.5 w-3.5" />
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimal Mobile Bottom Dock with Safe Area */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 flex items-center justify-around pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] px-1">
        {mobilePrimaryNav.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          const count =
            item.href === "/"
              ? badges.myPending
              : item.href === "/inventory"
              ? badges.lowStock
              : 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl min-w-[56px] min-h-[48px] text-[10px] font-bold transition-colors ${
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

        {hasOverflowMobileNav && (
          <button
            type="button"
            onClick={() => setMobileMoreOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 rounded-xl min-w-[56px] min-h-[48px] text-[10px] font-bold transition-colors ${
              isOverflowActive || mobileMoreOpen
                ? "text-slate-900 bg-slate-100"
                : "text-slate-400 hover:text-slate-700"
            }`}
            aria-label="Mở thêm chức năng"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>Thêm</span>
          </button>
        )}
      </nav>

      <QrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
