"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Cpu,
  FileCode2,
  Grid2x2,
  Info,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  aciToHex,
  analyzeCvnDxf,
  type DxfAnalysisResult,
} from "@/lib/dxf/dxfAnalyzer";
import { AutoNesting2DTab } from "@/components/dxf/AutoNesting2DTab";
import {
  computeRealFactoryCncCost,
  CVN_ACCESSORY_CATALOG,
  CVN_HISTORICAL_PRICE_TIERS,
  CVN_PET_LINE_CATALOG,
  DEFAULT_FACTORY_COST_SETTINGS,
} from "@/lib/qs/cvnPriceBenchmarks";
import { formatVnd, type FactoryCostSettings } from "@/lib/types";

type ToolTab = "DXF" | "NESTING_2D" | "COST_SETTINGS" | "PRICE_LOOKUP";

export default function DxfAndCostToolsPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile } = useWorkspace();
  const { showToast } = useToast();

  const canSeeCostSettings = ["MANAGER", "GM", "ACCOUNTANT", "QS"].includes(
    currentProfile.role
  );
  const canEditCostSettings = ["MANAGER", "ACCOUNTANT"].includes(
    currentProfile.role
  );

  const [tab, setTab] = useState<ToolTab>("DXF");

  // Factory Cost Settings state
  const [costSettings, setCostSettings] = useState<FactoryCostSettings>(
    DEFAULT_FACTORY_COST_SETTINGS
  );
  const [costSchemaMissing, setCostSchemaMissing] = useState(false);
  const [savingCost, setSavingCost] = useState(false);

  // DXF Analyzer state
  const [dxfResult, setDxfResult] = useState<DxfAnalysisResult | null>(null);
  const [rawDxfCache, setRawDxfCache] = useState<{
    text: string;
    name: string;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(new Set());

  // Price Lookup search
  const [priceSearch, setPriceSearch] = useState("");

  const loadCostSettings = useCallback(async () => {
    if (!canSeeCostSettings) return;
    try {
      const { data, error } = await supabase
        .from("factory_cost_settings")
        .select("*")
        .eq("id", "CVN_DEFAULT")
        .maybeSingle();

      if (error) {
        if (
          error.code === "42P01" ||
          error.message.includes("factory_cost_settings")
        ) {
          setCostSchemaMissing(true);
          return;
        }
        return;
      }
      setCostSchemaMissing(false);
      if (data) {
        setCostSettings({
          ...DEFAULT_FACTORY_COST_SETTINGS,
          ...(data as Partial<FactoryCostSettings>),
        });
      }
    } catch {
      // keep defaults
    }
  }, [supabase, canSeeCostSettings]);

  useEffect(() => {
    void loadCostSettings();
  }, [loadCostSettings]);

  const realCncCost = useMemo(
    () => computeRealFactoryCncCost(costSettings),
    [costSettings]
  );

  // Re-analyze cached DXF if costSettings change
  useEffect(() => {
    if (rawDxfCache) {
      setDxfResult(
        analyzeCvnDxf(rawDxfCache.text, rawDxfCache.name, costSettings)
      );
    }
  }, [rawDxfCache, costSettings]);

  const handleDxfFile = async (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".dxf")) {
      showToast({
        type: "warning",
        title: "Vui lòng chọn file định dạng .DXF (AutoCAD ASCII DXF)",
      });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast({
        type: "warning",
        title: "File DXF quá lớn (>15MB)",
        description: "Hãy xuất DXF R2010 gọn hoặc xóa hatch/block không cần thiết.",
      });
      return;
    }
    try {
      const text = await file.text();
      if (text.includes("AutoCAD Binary DXF")) {
        showToast({
          type: "error",
          title: "File đang ở định dạng Binary DXF",
          description:
            "Theo quy chuẩn CVN (R02), hãy lưu file dạng ASCII AutoCAD DXF R2010 UTF-8.",
        });
        return;
      }
      setHiddenLayers(new Set());
      setRawDxfCache({ text, name: file.name });
      const res = analyzeCvnDxf(text, file.name, costSettings);
      setDxfResult(res);
      const blockers = res.issues.filter((i) => i.severity === "BLOCKER").length;
      showToast({
        type: blockers > 0 ? "warning" : "success",
        title:
          blockers > 0
            ? `Phát hiện ${blockers} LỖI CHẶN cần sửa trước khi giao máy xiao!`
            : `Đã đọc xong ${file.name} (${res.sheetCount} tấm, ${res.toolLengthsM.totalCutM}m dao)`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không đọc được file DXF",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    }
  };

  const handleSaveCostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCostSettings) return;
    setSavingCost(true);
    try {
      const payload = {
        ...costSettings,
        id: "CVN_DEFAULT",
        updated_by: currentProfile.id,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("factory_cost_settings")
        .upsert(payload, { onConflict: "id" });
      if (error) throw error;
      showToast({
        type: "success",
        title: "Đã lưu Cài đặt Giá thành Thật Xưởng CVN",
        description: `Giá thành máy Amor cập nhật: ${formatVnd(
          realCncCost.totalPerHourVnd
        )}/giờ.`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Lưu thất bại (cần chạy file SQL v3 trước)",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSavingCost(false);
    }
  };

  const toggleLayerVisibility = (layerName: string) => {
    setHiddenLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layerName)) next.delete(layerName);
      else next.add(layerName);
      return next;
    });
  };

  const filteredAccessories = useMemo(() => {
    const q = priceSearch.trim().toLowerCase();
    if (!q) return CVN_ACCESSORY_CATALOG;
    return CVN_ACCESSORY_CATALOG.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.note.toLowerCase().includes(q)
    );
  }, [priceSearch]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
            <Cpu className="h-3.5 w-3.5 text-indigo-600" />
            Công cụ Kỹ thuật & Chính xác hóa Giá thành CVN v3
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 tracking-tight">
            Kiểm lỗi File DXF • Giá thành Xưởng • Bảng giá Lịch sử
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Đọc file AutoCAD `.dxf` 100% bằng code thuần (sai số 0), bắt lỗi chặn trước khi giao máy xiao và tính giá thành thật của máy Amor CNC.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab("DXF")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "DXF"
              ? "bg-slate-900 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <FileCode2 className="h-4 w-4" />
          Đọc & Bắt lỗi File .DXF (Amor)
        </button>

        <button
          type="button"
          onClick={() => setTab("NESTING_2D")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
            tab === "NESTING_2D"
              ? "bg-slate-900 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Grid2x2 className="h-4 w-4 text-amber-400" />
          Xếp Tấm 2D (1220×2440) & Phôi dư
        </button>

        {canSeeCostSettings && (
          <button
            type="button"
            onClick={() => setTab("COST_SETTINGS")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
              tab === "COST_SETTINGS"
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Settings2 className="h-4 w-4" />
            Giá thành Thật Xưởng (Xóa 8 mục ❌)
          </button>
        )}

        {canSeeCostSettings && (
          <button
            type="button"
            onClick={() => setTab("PRICE_LOOKUP")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors ${
              tab === "PRICE_LOOKUP"
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <BookMarked className="h-4 w-4" />
            Bảng tra Giá Lịch sử CVN (141 dòng)
          </button>
        )}
      </div>

      {/* TAB 1B: 2D AUTO-NESTING 1220x2440 */}
      {tab === "NESTING_2D" && <AutoNesting2DTab />}

      {/* TAB 1: DXF PREFLIGHT CHECKER */}
      {tab === "DXF" && (
        <div className="space-y-5">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleDxfFile(e.dataTransfer.files?.[0] ?? null);
            }}
            className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
              dragging
                ? "border-indigo-500 bg-indigo-50/70"
                : "border-slate-300 bg-white hover:border-slate-400"
            }`}
          >
            <Upload className="h-9 w-9 text-slate-400 mx-auto mb-2" />
            <div className="text-sm sm:text-base font-extrabold text-slate-900">
              Kéo thả file AutoCAD <code className="font-mono">.DXF</code> vào đây để kiểm lỗi Preflight CVN
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-xl mx-auto">
              Xử lý 100% cục bộ ngay trên trình duyệt (không tải file bản vẽ lên máy chủ). Tự động kiểm tra: màu ACI 8/5/4/1/3, khung CNCNEST_SHEET, ngưỡng thịt lật mặt &lt;15mm, đo mét dao SP8/SP5 & ước tính thời gian chạy máy Amor.
            </p>
            <div className="mt-4">
              <label className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-bold text-white cursor-pointer hover:bg-slate-800">
                <FileCode2 className="h-4 w-4" />
                Chọn file .DXF từ máy tính
                <input
                  type="file"
                  accept=".dxf"
                  className="hidden"
                  onChange={(e) => {
                    void handleDxfFile(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          {dxfResult && (
            <>
              {/* Summary KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-500">
                    Số tấm dự kiến
                  </div>
                  <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                    {dxfResult.sheetCount} tấm
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {dxfResult.sheetDetectionMethod === "CNCNEST_SHEET"
                      ? "Đếm từ khung CNCNEST_SHEET"
                      : `Ước từ khổ ${(dxfResult.bounds.widthMm / 1000).toFixed(1)}×${(
                          dxfResult.bounds.heightMm / 1000
                        ).toFixed(1)}m`}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-500">
                    Mét cắt đứt (SP8 • ACI 8)
                  </div>
                  <div className="text-2xl font-black text-slate-800 mt-1 tabular-nums">
                    {dxfResult.toolLengthsM.sp8CutThroughM} m
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    SP4 cạn: {dxfResult.toolLengthsM.sp4ShallowCutM}m
                  </div>
                </div>

                <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
                  <div className="text-[11px] font-bold uppercase text-blue-700">
                    Mét dao V (SP5 • ACI 5)
                  </div>
                  <div className="text-2xl font-black text-blue-900 mt-1 tabular-nums">
                    {dxfResult.toolLengthsM.sp5VGrooveM} m
                  </div>
                  <div className="text-[10px] text-blue-700 mt-0.5">
                    Lật mặt Đỏ (ACI 1): {dxfResult.toolLengthsM.redFlipM}m
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-500">
                    Giờ máy Amor ước tính
                  </div>
                  <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                    {dxfResult.estimatedMinutesTotal} phút
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    ~{dxfResult.estimatedMinutesPerSheet} phút / tấm (gồm lên phôi)
                  </div>
                </div>

                {canSeeCostSettings ? (
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
                    <div className="text-[11px] font-bold uppercase text-indigo-700">
                      Giá thành CNC / tấm
                    </div>
                    <div className="text-xl font-black text-indigo-950 mt-1 tabular-nums">
                      {formatVnd(dxfResult.estimatedCncCostPerSheetVnd)}
                    </div>
                    <div className="text-[10px] font-bold text-indigo-700 mt-0.5">
                      Đề xuất bán (÷0,6):{" "}
                      {formatVnd(dxfResult.estimatedCncSellPerSheetVnd)}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="text-[11px] font-bold uppercase text-slate-500">
                      Phiên bản DXF
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 mt-1">
                      {dxfResult.dxfVersion}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {dxfResult.totalEntities} đối tượng hình học
                    </div>
                  </div>
                )}
              </div>

              {/* Preflight Issues Checklist */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-indigo-600" />
                    Kết quả Soát lỗi Chuẩn CVN — {dxfResult.fileName}
                  </h2>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-extrabold border ${
                      dxfResult.isCleanCncFile
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-amber-50 text-amber-800 border-amber-200"
                    }`}
                  >
                    {dxfResult.isCleanCncFile
                      ? "✓ Sẵn sàng giao máy xiao"
                      : "Cần rà soát trước khi cắt"}
                  </span>
                </div>

                <div className="space-y-2">
                  {dxfResult.issues.map((iss) => (
                    <div
                      key={iss.id}
                      className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                        iss.severity === "BLOCKER"
                          ? "border-rose-300 bg-rose-50 text-rose-950"
                          : iss.severity === "WARNING"
                          ? "border-amber-300 bg-amber-50 text-amber-950"
                          : "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                      }`}
                    >
                      {iss.severity === "BLOCKER" ? (
                        <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : iss.severity === "WARNING" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-0.5">
                        <div className="font-extrabold">
                          <span className="mr-1.5 rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-mono border border-current/20">
                            {iss.ruleCode}
                          </span>
                          {iss.title}
                        </div>
                        <p className="opacity-90 leading-relaxed">{iss.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 2D SVG Vector Preview + Layer Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-slate-950 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-bold">
                      Xem trước 2D Vector (Màu dao chuẩn ACI)
                    </span>
                    <div className="flex flex-wrap items-center gap-2 text-[10px]">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-slate-400" />
                        ACI 8 (SP8 đứt)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-blue-500" />
                        ACI 5 (SP5 V)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                        ACI 1 (Lật mặt)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-green-500" />
                        ACI 3 (Rác shop)
                      </span>
                    </div>
                  </div>

                  {dxfResult.previewSegments.length === 0 ? (
                    <div className="h-72 flex items-center justify-center text-xs text-slate-400">
                      Không tìm thấy đường hình học trong SECTION ENTITIES.
                    </div>
                  ) : (
                    (() => {
                      const pad = Math.max(
                        50,
                        Math.max(
                          dxfResult.bounds.widthMm,
                          dxfResult.bounds.heightMm
                        ) * 0.04
                      );
                      const vx = dxfResult.bounds.minX - pad;
                      const vy = -(dxfResult.bounds.maxY + pad);
                      const vw = Math.max(100, dxfResult.bounds.widthMm + pad * 2);
                      const vh = Math.max(100, dxfResult.bounds.heightMm + pad * 2);
                      const strokeW = Math.max(1.5, Math.max(vw, vh) * 0.0022);
                      return (
                        <svg
                          viewBox={`${vx} ${vy} ${vw} ${vh}`}
                          className="w-full h-80 sm:h-96 rounded-xl bg-slate-900 border border-slate-800"
                          preserveAspectRatio="xMidYMid meet"
                        >
                          {dxfResult.previewSegments
                            .filter((s) => !hiddenLayers.has(s.layer))
                            .map((s, idx) => (
                              <line
                                key={idx}
                                x1={s.x1}
                                y1={-s.y1}
                                x2={s.x2}
                                y2={-s.y2}
                                stroke={
                                  s.aci === 7 ? "#e2e8f0" : aciToHex(s.aci)
                                }
                                strokeWidth={strokeW}
                                strokeLinecap="round"
                              />
                            ))}
                        </svg>
                      );
                    })()
                  )}
                </div>

                {/* Layer List */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <h3 className="text-xs font-extrabold uppercase text-slate-600">
                    Danh sách Layer ({dxfResult.layers.length}) — Bấm để ẩn/hiện
                  </h3>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                    {dxfResult.layers.map((ly) => {
                      const isHidden = hiddenLayers.has(ly.layer);
                      return (
                        <button
                          key={ly.layer}
                          type="button"
                          onClick={() => toggleLayerVisibility(ly.layer)}
                          className={`w-full py-2 px-2 text-left flex items-center justify-between gap-2 text-xs rounded-lg hover:bg-slate-50 ${
                            isHidden ? "opacity-40 line-through" : ""
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              {ly.layer}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {ly.entityCount} nét • ACI{" "}
                              {ly.aciColors.join(", ")}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-slate-700 shrink-0">
                            {ly.lengthMeters}m
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: FACTORY REAL COST SETTINGS */}
      {tab === "COST_SETTINGS" && canSeeCostSettings && (
        <form onSubmit={handleSaveCostSettings} className="space-y-5">
          {costSchemaMissing && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <strong>Lưu ý:</strong> Bảng{" "}
              <code className="font-mono font-bold">factory_cost_settings</code>{" "}
              chưa được tạo trên Supabase. Bạn vẫn dùng máy tính giá thành trực tiếp bên dưới được; hãy chạy file{" "}
              <code className="font-mono font-bold">
                supabase/v3_smart_factory_upgrade.sql
              </code>{" "}
              để lưu cố định.
            </div>
          )}

          {/* Live Calculated Output Banner */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Chi phí chạy máy Amor / giờ
              </div>
              <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
                {formatVnd(realCncCost.totalPerHourVnd)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Điện {formatVnd(realCncCost.elecPerHourVnd)} • Khấu hao{" "}
                {formatVnd(realCncCost.depreciationPerHourVnd)} • Kho{" "}
                {formatVnd(realCncCost.rentPerHourVnd)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">
                Vốn CNC cắt phẳng (~6p/tấm)
              </div>
              <div className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">
                {formatVnd(realCncCost.costPerSheetSimpleVnd)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Đã gồm dao {formatVnd(realCncCost.bladePerSheetVnd)}/tấm
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div className="text-[11px] font-bold uppercase text-indigo-700">
                Vốn CNC hoa văn (~15p/tấm)
              </div>
              <div className="text-2xl font-black text-indigo-950 mt-1 tabular-nums">
                {formatVnd(realCncCost.costPerSheetPatternVnd)}
              </div>
              <div className="text-[10px] font-bold text-indigo-700 mt-0.5">
                Đề xuất bán (÷{costSettings.sell_price_divisor}):{" "}
                {formatVnd(realCncCost.sellPerSheetPatternVnd)}
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="text-[11px] font-bold uppercase text-amber-800">
                Chi phí 1 giờ Tăng ca CNC
              </div>
              <div className="text-2xl font-black text-amber-950 mt-1 tabular-nums">
                {formatVnd(realCncCost.otHourTotalCostVnd)}
              </div>
              <div className="text-[10px] text-amber-800 mt-0.5">
                Điện cao điểm + máy + kho + {costSettings.cnc_crew_count} thợ OT
              </div>
            </div>
          </div>

          {/* 4 Input Groups replacing the 8 ❌ missing items */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Group 1: Electricity & Machine */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                1. Điện xưởng & Khấu hao Máy Amor CNC
              </h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Giá điện thường (đ/kWh)
                  </label>
                  <input
                    type="number"
                    disabled={!canEditCostSettings}
                    value={costSettings.electricity_normal_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        electricity_normal_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Giá điện cao điểm (đ/kWh)
                  </label>
                  <input
                    type="number"
                    disabled={!canEditCostSettings}
                    value={costSettings.electricity_peak_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        electricity_peak_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Công suất máy + bơm (kW)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canEditCostSettings}
                    value={costSettings.machine_power_kw}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        machine_power_kw: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Giá mua máy Amor (VNĐ)
                  </label>
                  <input
                    type="number"
                    step={10000000}
                    disabled={!canEditCostSettings}
                    value={costSettings.machine_purchase_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        machine_purchase_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Số năm khấu hao
                  </label>
                  <input
                    type="number"
                    min={1}
                    disabled={!canEditCostSettings}
                    value={costSettings.depreciation_years}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        depreciation_years: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Giờ chạy máy / năm
                  </label>
                  <input
                    type="number"
                    step={100}
                    disabled={!canEditCostSettings}
                    value={costSettings.operating_hours_per_year}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        operating_hours_per_year: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Group 2: Rent, Crew & Consumables */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                2. Mặt bằng 251 Hoàng Hữu Nam, Nhân sự CNC & Dao / Nỉ
              </h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Tiền thuê xưởng / tháng (VNĐ)
                  </label>
                  <input
                    type="number"
                    step={1000000}
                    disabled={!canEditCostSettings}
                    value={costSettings.factory_rent_monthly_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        factory_rent_monthly_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    % Diện tích khu CNC + Kho
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    disabled={!canEditCostSettings}
                    value={costSettings.cnc_area_share_pct}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        cnc_area_share_pct: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Lương thợ CNC / tháng (1 người)
                  </label>
                  <input
                    type="number"
                    step={500000}
                    disabled={!canEditCostSettings}
                    value={costSettings.cnc_operator_monthly_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        cnc_operator_monthly_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Lương tăng ca CNC (đ/giờ/người)
                  </label>
                  <input
                    type="number"
                    step={5000}
                    disabled={!canEditCostSettings}
                    value={costSettings.cnc_ot_hourly_vnd}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        cnc_ot_hourly_vnd: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Giá lưỡi dao EOT (VNĐ) / Số tấm
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      step={5000}
                      disabled={!canEditCostSettings}
                      value={costSettings.blade_price_vnd}
                      onChange={(e) =>
                        setCostSettings((p) => ({
                          ...p,
                          blade_price_vnd: Number(e.target.value),
                        }))
                      }
                      className="w-2/3 rounded-xl border border-slate-200 px-2.5 py-2 font-bold tabular-nums"
                    />
                    <input
                      type="number"
                      min={1}
                      disabled={!canEditCostSettings}
                      value={costSettings.sheets_per_blade}
                      onChange={(e) =>
                        setCostSettings((p) => ({
                          ...p,
                          sheets_per_blade: Number(e.target.value),
                        }))
                      }
                      className="w-1/3 rounded-xl border border-slate-200 px-2 py-2 font-bold tabular-nums text-center"
                      title="Số tấm cắt trên 1 lưỡi dao"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    Hệ số chia giá bán (Chuẩn 0,6)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min={0.4}
                    max={0.9}
                    disabled={!canEditCostSettings}
                    value={costSettings.sell_price_divisor}
                    onChange={(e) =>
                      setCostSettings((p) => ({
                        ...p,
                        sell_price_divisor: Number(e.target.value),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-bold tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          {canEditCostSettings && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Info className="h-4 w-4 text-indigo-600 shrink-0" />
                Số liệu này bảo mật nội bộ (Thủ kho & Thợ CNC không xem được) và tự động nạp vào Trình đọc DXF.
              </div>
              <button
                type="submit"
                disabled={savingCost}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 shrink-0"
              >
                <Save className="h-4 w-4" />
                {savingCost ? "Đang lưu..." : "Lưu Giá thành Thật"}
              </button>
            </div>
          )}
        </form>
      )}

      {/* TAB 3: HISTORICAL PRICE LOOKUP (141 ROWS) */}
      {tab === "PRICE_LOOKUP" && canSeeCostSettings && (
        <div className="space-y-5">
          {/* 5 Tiers */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              1. 5 Bậc giá thị trường CVN Acoustics (Trích từ 141 dữ liệu báo giá — Chưa VAT 8%)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {CVN_HISTORICAL_PRICE_TIERS.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-1.5"
                >
                  <div className="text-xs font-extrabold text-slate-900">
                    {t.label}
                  </div>
                  <div className="text-base font-black text-indigo-700 tabular-nums">
                    {(t.minPerM2 / 1000).toLocaleString("vi-VN")}k –{" "}
                    {(t.maxPerM2 / 1000).toLocaleString("vi-VN")}k đ/m²
                  </div>
                  <div className="text-[11px] text-slate-600 leading-relaxed">
                    {t.referenceProjects}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sheet Catalog */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h2 className="text-sm font-extrabold text-slate-900">
                2. Bảng đối chiếu Giá tấm PET theo dòng (Sếp chốt 12/11 vs Bảng 19/08 — Chưa VAT)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Dòng tấm</th>
                    <th className="px-4 py-2.5">Quy cách</th>
                    <th className="px-4 py-2.5 text-right">Vốn nội bộ / tấm</th>
                    <th className="px-4 py-2.5 text-right">Bán lẻ / tấm</th>
                    <th className="px-4 py-2.5 text-right">Vách hoàn thiện / m²</th>
                    <th className="px-4 py-2.5">Nguồn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {CVN_PET_LINE_CATALOG.map((row) => (
                    <tr key={row.line} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-extrabold text-slate-900">
                        {row.line}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.spec}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-slate-800">
                        {formatVnd(row.internalCostSheet)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-indigo-700">
                        {formatVnd(row.retailPriceSheet)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                        {formatVnd(row.wallPriceM2)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Accessories Catalog */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900">
                3. Tra nhanh Giá Vật tư phụ CVN (Bảng 10/09/2026)
              </h2>
              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={priceSearch}
                  onChange={(e) => setPriceSearch(e.target.value)}
                  placeholder="Tìm UNK9, keo BOND, ty ren..."
                  className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Mã</th>
                    <th className="px-4 py-2.5">Tên vật tư phụ</th>
                    <th className="px-4 py-2.5 text-center">ĐVT</th>
                    <th className="px-4 py-2.5 text-right">Đơn giá tham chiếu</th>
                    <th className="px-4 py-2.5">Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAccessories.map((a) => (
                    <tr key={a.code} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono font-bold text-slate-900">
                        {a.code}
                      </td>
                      <td className="px-4 py-2 font-semibold text-slate-800">
                        {a.name}
                      </td>
                      <td className="px-4 py-2 text-center text-slate-600">
                        {a.unit}
                      </td>
                      <td className="px-4 py-2 text-right font-bold tabular-nums text-slate-900">
                        {formatVnd(a.unitCostVnd)}
                      </td>
                      <td className="px-4 py-2 text-slate-500">{a.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
