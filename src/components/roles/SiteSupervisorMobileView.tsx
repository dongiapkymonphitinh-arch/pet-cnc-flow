"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  HardHat,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Ruler,
  Truck,
  Wrench,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PipelineDetailModal } from "@/components/pipeline/PipelineDetailModal";
import { PushNotificationToggle } from "@/components/notifications/PushNotificationToggle";
import { formatDateVN, type ProjectPipeline } from "@/lib/types";

export function SiteSupervisorMobileView() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile } = useWorkspace();

  const [tab, setTab] = useState<"SURVEY" | "INSTALL">("SURVEY");
  const [projects, setProjects] = useState<ProjectPipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProject, setSelectedProject] = useState<ProjectPipeline | null>(
    null
  );

  const loadPipelines = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("project_pipelines")
        .select("*")
        .in("current_gate", [
          "SALE_INTAKE",
          "SITE_SURVEY",
          "DESIGN_PRODUCTION",
          "SHIPPED_TO_SITE",
        ])
        .order("updated_at", { ascending: false })
        .limit(100);
      if (!error && data) {
        setProjects(data as ProjectPipeline[]);
      }
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadPipelines();
  }, [loadPipelines]);

  useEffect(() => {
    const ch = supabase
      .channel("site-supervisor-pipelines")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_pipelines" },
        () => {
          void loadPipelines();
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, loadPipelines]);

  const surveyList = useMemo(
    () =>
      projects.filter(
        (p) =>
          p.current_gate === "SALE_INTAKE" || p.current_gate === "SITE_SURVEY"
      ),
    [projects]
  );

  const installList = useMemo(
    () =>
      projects.filter(
        (p) =>
          p.current_gate === "SHIPPED_TO_SITE" ||
          p.current_gate === "DESIGN_PRODUCTION"
      ),
    [projects]
  );

  const activeList = tab === "SURVEY" ? surveyList : installList;

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Header */}
      <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5 shadow-md space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 border border-teal-400/40 px-2.5 py-0.5 text-[11px] font-extrabold text-teal-200">
              <HardHat className="h-3.5 w-3.5" />
              App Mobile Giám Sát Thi Công (Công trình)
            </div>
            <h1 className="text-lg sm:text-xl font-black mt-1">
              {currentProfile.full_name}
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Khảo sát đo đạc chuẩn → Nhận hàng tại công trình → Chụp ảnh Nghiệm thu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPipelines()}
            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-amber-500/20 border border-amber-400/30 p-3 text-center">
            <div className="text-2xl font-black text-amber-300 tabular-nums">
              {surveyList.length}
            </div>
            <div className="text-[11px] font-bold text-amber-100">
              Công trình cần đi đo
            </div>
          </div>
          <div className="rounded-xl bg-teal-500/20 border border-teal-400/30 p-3 text-center">
            <div className="text-2xl font-black text-teal-300 tabular-nums">
              {installList.filter((p) => p.current_gate === "SHIPPED_TO_SITE").length}
            </div>
            <div className="text-[11px] font-bold text-teal-100">
              Đã giao hàng — Chờ nghiệm thu
            </div>
          </div>
        </div>

        <Link
          href="/inventory"
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs sm:text-sm font-extrabold text-white"
        >
          <Wrench className="h-4 w-4 text-amber-400" />
          Mượn / Trả Máy Khoan, Laser & Keo BOND (Kho Công Cụ)
        </Link>
      </div>

      <PushNotificationToggle variant="banner" />

      {/* 2 Big Glove-Friendly Tabs */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab("SURVEY")}
          className={`min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
            tab === "SURVEY"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          <Ruler className="h-4 w-4" />
          Đi đo đạc ({surveyList.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("INSTALL")}
          className={`min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
            tab === "INSTALL"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          <Truck className="h-4 w-4" />
          Lắp đặt & Nghiệm thu ({installList.length})
        </button>
      </div>

      {/* Cards (100% hides contract money / pricing!) */}
      {activeList.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
          <div className="text-sm font-extrabold text-slate-800">
            {tab === "SURVEY"
              ? "Hiện không có công trình nào chờ đi đo!"
              : "Hiện không có công trình nào đang chờ lắp đặt / nghiệm thu!"}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {activeList.map((p) => {
            const mapsUrl = p.site_address
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  p.site_address
                )}`
              : null;

            return (
              <div
                key={p.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-lg bg-slate-900 text-amber-400 px-2 py-0.5 text-xs font-mono font-black">
                        {p.project_code}
                      </span>
                      <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10px] font-extrabold text-teal-800">
                        {p.current_gate === "SHIPPED_TO_SITE"
                          ? "🚚 Đã giao tới CT"
                          : p.current_gate === "DESIGN_PRODUCTION"
                          ? "⚙️ Xưởng đang cắt CNC"
                          : "📏 Chờ khảo sát đo đạc"}
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900 mt-1">
                      {p.project_name}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Khách: <strong>{p.customer_name}</strong> • Hạn xong:{" "}
                      <strong>{formatDateVN(p.target_delivery_date)}</strong>
                    </p>
                  </div>
                </div>

                {/* Technical Spec + Site Address */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{p.site_address || "Chưa cập nhật địa chỉ"}</span>
                  </div>
                  <div className="text-slate-600">
                    <strong>Vật tư dự kiến:</strong> {p.pet_code_hint || "PET"}{" "}
                    {p.thickness_mm}mm • ~{p.estimated_area_m2}m²
                  </div>
                  {p.item_summary && (
                    <div className="text-slate-600">
                      <strong>Hạng mục:</strong> {p.item_summary}
                    </div>
                  )}
                  {p.shipping_note && (
                    <div className="text-indigo-800 font-semibold">
                      <strong>Ghi chú giao hàng:</strong> {p.shipping_note}
                    </div>
                  )}
                </div>

                {/* Quick Call + Google Maps + Primary Action */}
                <div className="grid grid-cols-2 gap-2">
                  {p.customer_phone && (
                    <a
                      href={`tel:${p.customer_phone.replace(/\s+/g, "")}`}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-extrabold text-emerald-800"
                    >
                      <Phone className="h-4 w-4" />
                      Gọi {p.customer_phone}
                    </a>
                  )}
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-xs font-extrabold text-sky-800"
                    >
                      <Navigation className="h-4 w-4" />
                      Chỉ đường Maps
                    </a>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedProject(p)}
                  className={`w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl text-sm font-black text-white shadow-sm ${
                    p.current_gate === "SHIPPED_TO_SITE"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-slate-900 hover:bg-slate-800"
                  }`}
                >
                  {p.current_gate === "SHIPPED_TO_SITE" ? (
                    <>
                      <CheckCircle2 className="h-5 w-5" />
                      Chụp ảnh & Xác nhận Nghiệm thu Công trình
                    </>
                  ) : (
                    <>
                      <Ruler className="h-5 w-5 text-amber-400" />
                      Mở Phiếu Đo Đạc Chuẩn & Ảnh Hiện Trường
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <PipelineDetailModal
        project={selectedProject}
        onUpdated={(updated) => {
          setSelectedProject(updated);
          setProjects((prev) =>
            prev.map((x) => (x.id === updated.id ? updated : x))
          );
        }}
        onClose={() => setSelectedProject(null)}
      />
    </div>
  );
}
