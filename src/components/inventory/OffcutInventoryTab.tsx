"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  MapPin,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Ruler,
  Scissors,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { normalizeCvnPetCode } from "@/lib/ai/cvnKnowledgeBase";
import { generateQrMatrix } from "@/lib/qr/qrSvg";
import { RackSpotlightModal } from "@/components/inventory/RackSpotlightModal";
import { Modal } from "@/components/ui/Modal";
import { formatDateVN, type OffcutStatus, type WarehouseOffcut } from "@/lib/types";

export function OffcutInventoryTab() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory } = useWorkspace();
  const { showToast } = useToast();

  const canManage = ["MANAGER", "WAREHOUSE", "CNC", "QS"].includes(
    currentProfile.role
  );
  const canDelete = currentProfile.role === "MANAGER";

  const [offcuts, setOffcuts] = useState<WarehouseOffcut[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | OffcutStatus>("AVAILABLE");

  // Smart Fit Finder (tìm mảnh hàng lẻ vừa kích thước cần cắt, kể cả xoay 90°)
  const [needW, setNeedW] = useState<string>("");
  const [needH, setNeedH] = useState<string>("");

  // Split / Partial Use modal + QR Print modal + CAD Spotlight
  const [splitTarget, setSplitTarget] = useState<WarehouseOffcut | null>(null);
  const [remW, setRemW] = useState<number>(400);
  const [remH, setRemH] = useState<number>(1000);
  const [splitting, setSplitting] = useState(false);
  const [qrItem, setQrItem] = useState<WarehouseOffcut | null>(null);
  const [spotlightItem, setSpotlightItem] = useState<WarehouseOffcut | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [petCode, setPetCode] = useState("");
  const [colorName, setColorName] = useState("");
  const [thicknessMm, setThicknessMm] = useState(9);
  const [widthMm, setWidthMm] = useState(600);
  const [heightMm, setHeightMm] = useState(1200);
  const [quantity, setQuantity] = useState(1);
  const [sourceOrder, setSourceOrder] = useState("");
  const [locationNote, setLocationNote] = useState("Kệ phôi dư CNC");
  const [saving, setSaving] = useState(false);

  const loadOffcuts = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("warehouse_offcuts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) {
        if (error.code === "42P01" || error.message.includes("warehouse_offcuts")) {
          setSchemaMissing(true);
          setOffcuts([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      setOffcuts((data ?? []) as WarehouseOffcut[]);
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tải được Kho Phôi Dư",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    void loadOffcuts();
  }, [loadOffcuts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nw = Number(needW) || 0;
    const nh = Number(needH) || 0;
    const hasNeed = nw > 0 && nh > 0;

    const list = offcuts.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if (hasNeed) {
        if (o.status !== "AVAILABLE") return false;
        const fitsNormal = o.width_mm >= nw && o.height_mm >= nh;
        const fitsRotated = o.width_mm >= nh && o.height_mm >= nw;
        if (!fitsNormal && !fitsRotated) return false;
      }
      if (!q) return true;
      return (
        o.pet_code.toLowerCase().includes(q) ||
        o.color_name.toLowerCase().includes(q) ||
        (o.source_order_code || "").toLowerCase().includes(q) ||
        o.location_note.toLowerCase().includes(q)
      );
    });

    if (hasNeed) {
      // Sắp xếp theo mảnh vừa khít nhất (diện tích dư ít nhất!)
      return [...list].sort(
        (a, b) => a.width_mm * a.height_mm - b.width_mm * b.height_mm
      );
    }
    return list;
  }, [offcuts, search, statusFilter, needW, needH]);

  const totalAvailablePieces = useMemo(
    () =>
      offcuts
        .filter((o) => o.status === "AVAILABLE")
        .reduce((sum, o) => sum + o.quantity, 0),
    [offcuts]
  );

  const totalAvailableM2 = useMemo(
    () =>
      offcuts
        .filter((o) => o.status === "AVAILABLE")
        .reduce((sum, o) => sum + (o.width_mm * o.height_mm * o.quantity) / 1_000_000, 0),
    [offcuts]
  );

  const handleAddOffcut = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeCvnPetCode(petCode, thicknessMm);
    if (!norm.petCode) {
      showToast({ type: "warning", title: "Vui lòng nhập Mã tấm PET" });
      return;
    }
    if (widthMm < 300 || heightMm < 300) {
      showToast({
        type: "warning",
        title: "Theo quy chuẩn CVN (R04), chỉ lưu kho phôi dư kích thước ≥ 300×300mm",
      });
      return;
    }
    setSaving(true);
    try {
      const matchedInv = inventory.find(
        (i) => i.pet_code === norm.petCode && i.thickness_mm === norm.thicknessMm
      );
      const { error } = await supabase.from("warehouse_offcuts").insert({
        pet_code: norm.petCode,
        color_name: colorName.trim() || matchedInv?.color_name || "",
        thickness_mm: norm.thicknessMm,
        width_mm: Math.round(widthMm),
        height_mm: Math.round(heightMm),
        quantity: Math.max(1, Math.round(quantity)),
        source_order_code: sourceOrder.trim().toUpperCase() || null,
        location_note: locationNote.trim() || "Kệ phôi dư xưởng",
        status: "AVAILABLE",
        created_by: currentProfile.id,
      });
      if (error) throw error;

      showToast({
        type: "success",
        title: `Đã nhập kho phôi dư ${norm.petCode} (${widthMm}×${heightMm}mm)`,
      });
      setModalOpen(false);
      setPetCode("");
      setColorName("");
      setSourceOrder("");
      void loadOffcuts();
    } catch (err) {
      showToast({
        type: "error",
        title: "Lỗi lưu phôi dư",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleMarkStatus = async (item: WarehouseOffcut, nextStatus: OffcutStatus) => {
    try {
      const { error } = await supabase
        .from("warehouse_offcuts")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", item.id);
      if (error) throw error;
      setOffcuts((prev) =>
        prev.map((o) => (o.id === item.id ? { ...o, status: nextStatus } : o))
      );
      showToast({
        type: "success",
        title:
          nextStatus === "USED"
            ? `Đã xuất dùng phôi dư ${item.pet_code}`
            : `Đã cập nhật trạng thái phôi dư`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Không cập nhật được trạng thái",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    }
  };

  const handleSplitPartialUse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitTarget) return;
    setSplitting(true);
    try {
      // 1. Giảm 1 mảnh hoặc đánh dấu USED nếu chỉ còn 1 mảnh
      if (splitTarget.quantity > 1) {
        const { error: updErr } = await supabase
          .from("warehouse_offcuts")
          .update({
            quantity: splitTarget.quantity - 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", splitTarget.id);
        if (updErr) throw updErr;
      } else {
        const { error: updErr } = await supabase
          .from("warehouse_offcuts")
          .update({
            status: "USED",
            updated_at: new Date().toISOString(),
          })
          .eq("id", splitTarget.id);
        if (updErr) throw updErr;
      }

      // 2. Nếu phần dư lại sau cắt >= 300x300mm -> tự tạo mảnh phôi dư mới!
      const keepLeftover = remW >= 300 && remH >= 300;
      if (keepLeftover) {
        const { error: insErr } = await supabase.from("warehouse_offcuts").insert({
          pet_code: splitTarget.pet_code,
          color_name: splitTarget.color_name,
          thickness_mm: splitTarget.thickness_mm,
          width_mm: Math.round(remW),
          height_mm: Math.round(remH),
          quantity: 1,
          source_order_code: splitTarget.source_order_code,
          location_note: splitTarget.location_note,
          status: "AVAILABLE",
          created_by: currentProfile.id,
        });
        if (insErr) throw insErr;
      }

      showToast({
        type: "success",
        title: keepLeftover
          ? `Đã cắt dùng 1 phần & tự lưu lại mảnh dư ${remW}×${remH}mm!`
          : `Đã xuất dùng 1 mảnh ${splitTarget.pet_code}`,
      });
      setSplitTarget(null);
      void loadOffcuts();
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tách được mảnh phôi dư",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSplitting(false);
    }
  };

  const handleDelete = async (item: WarehouseOffcut) => {
    try {
      const { error } = await supabase
        .from("warehouse_offcuts")
        .delete()
        .eq("id", item.id);
      if (error) throw error;
      setOffcuts((prev) => prev.filter((o) => o.id !== item.id));
      showToast({ type: "success", title: "Đã xóa dòng phôi dư" });
    } catch (err) {
      showToast({
        type: "error",
        title: "Xóa thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    }
  };

  if (schemaMissing) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 space-y-2">
        <div className="font-extrabold">
          Cần chạy file SQL nâng cấp v3 để kích hoạt Kho Phôi Dư
        </div>
        <p className="text-xs">
          Chạy 1 lần file{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
            supabase/v3_smart_factory_upgrade.sql
          </code>{" "}
          trong Supabase → SQL Editor, sau đó nhấn Làm mới.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & KPI */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Scissors className="h-4 w-4 text-amber-600" />
            Kho Phôi Dư / Hàng Lẻ (Quy chuẩn R04: giữ mảnh ≥ 300×300mm)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tận dụng phôi thừa từ máy CNC cho đơn nhỏ/bổ sung, tránh khui tấm nguyên lãng phí. Mảnh dư kho không làm tròn lên 1 tấm khi tính QS (R11).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-center">
            <div className="text-sm font-extrabold text-emerald-800 tabular-nums">
              {totalAvailablePieces} mảnh ({totalAvailableM2.toFixed(1)} m²)
            </div>
            <div className="text-[10px] font-semibold text-emerald-700">
              Sẵn sàng tái sử dụng
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadOffcuts()}
            className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Nhập Phôi Dư
            </button>
          )}
        </div>
      </div>

      {/* Smart Fit Finder (Chặn cắt tấm nguyên khi đã có hàng lẻ vừa khít!) */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-950">
          <Ruler className="h-4 w-4 text-indigo-600 shrink-0" />
          <span>Tìm nhanh Hàng Lẻ vừa kích thước cần cắt (tự xét xoay 90°):</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={0}
            max={2440}
            value={needW}
            onChange={(e) => setNeedW(e.target.value)}
            placeholder="Rộng cần (mm)"
            className="w-32 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold tabular-nums"
          />
          <span className="text-xs font-black text-indigo-400">×</span>
          <input
            type="number"
            min={0}
            max={2440}
            value={needH}
            onChange={(e) => setNeedH(e.target.value)}
            placeholder="Dài cần (mm)"
            className="w-32 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold tabular-nums"
          />
          {(needW || needH) && (
            <button
              type="button"
              onClick={() => {
                setNeedW("");
                setNeedH("");
              }}
              className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
            >
              Xóa lọc KT
            </button>
          )}
          {Number(needW) > 0 && Number(needH) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-extrabold">
              <Sparkles className="h-3 w-3" />
              Tìm thấy {filtered.length} mảnh vừa khít!
            </span>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(["AVAILABLE", "RESERVED", "USED", "ALL"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                statusFilter === st
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {st === "AVAILABLE"
                ? "Sẵn dùng"
                : st === "RESERVED"
                ? "Đang giữ đơn"
                : st === "USED"
                ? "Đã dùng hết"
                : "Tất cả"}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã PET, màu, đơn gốc..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Grid Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <Package className="h-10 w-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">
            Chưa có phôi dư nào khớp bộ lọc
          </div>
          <p className="text-xs text-slate-500">
            Sau mỗi ca cắt CNC có mảnh nguyên vẹn ≥ 300×300mm, bấm “Nhập Phôi Dư” để lưu lại cho QS & Kho.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filtered.map((item) => {
            const areaM2 = ((item.width_mm * item.height_mm) / 1_000_000).toFixed(2);
            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-extrabold text-slate-900">
                        {item.pet_code}
                      </span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {item.thickness_mm}mm
                      </span>
                    </div>
                    {item.color_name && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        {item.color_name}
                      </div>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                      item.status === "AVAILABLE"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : item.status === "RESERVED"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-slate-100 text-slate-500 border-slate-200"
                    }`}
                  >
                    {item.status === "AVAILABLE"
                      ? "Sẵn dùng"
                      : item.status === "RESERVED"
                      ? "Đang giữ"
                      : "Đã dùng"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-100 p-2.5 text-center">
                  <div>
                    <div className="text-[10px] text-slate-500 font-semibold">
                      Kích thước
                    </div>
                    <div className="text-xs font-extrabold text-slate-900 tabular-nums">
                      {item.width_mm}×{item.height_mm}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-semibold">
                      Số lượng
                    </div>
                    <div className="text-xs font-extrabold text-indigo-700 tabular-nums">
                      {item.quantity} mảnh
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-semibold">
                      DT/mảnh
                    </div>
                    <div className="text-xs font-extrabold text-slate-800 tabular-nums">
                      {areaM2} m²
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 space-y-0.5">
                  {item.source_order_code && (
                    <div>
                      Từ lệnh: <strong className="text-slate-700">{item.source_order_code}</strong>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => setSpotlightItem(item)}
                      className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
                      title="Xem sáng đèn vị trí Hàng Lẻ trên Sơ đồ CAD"
                    >
                      <MapPin className="h-3 w-3" />
                      {item.location_note || "Khu Hàng Lẻ 1"}
                    </button>
                    <span>{formatDateVN(item.created_at)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canManage && item.status !== "USED" && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSplitTarget(item);
                            setRemW(Math.max(300, Math.round(item.width_mm / 2)));
                            setRemH(Math.max(300, Math.round(item.height_mm / 2)));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2 py-1.5 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100"
                          title="Cắt lấy 1 phần và tự lưu lại mảnh dư mới"
                        >
                          <Scissors className="h-3 w-3" />
                          Cắt 1 phần
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMarkStatus(item, "USED")}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Dùng hết
                        </button>
                      </>
                    )}
                    {canManage && item.status === "USED" && (
                      <button
                        type="button"
                        onClick={() => void handleMarkStatus(item, "AVAILABLE")}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      >
                        Mở lại sẵn dùng
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setQrItem(item)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                      title="In Tem QR dán lên mảnh hàng lẻ"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Xóa"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Offcut Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel="Nhập Kho Phôi Dư"
      >
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
            <h3 className="text-base font-extrabold text-slate-900">
              Nhập Kho Phôi Dư (≥ 300×300mm)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tự động chuẩn hóa mã PET CVN (CVELK → CVLK, BP → CVBP, CVFG12-03 → CVFG03 12mm).
            </p>
          </div>
          <form onSubmit={handleAddOffcut} className="p-5 space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã PET *
                </label>
                <input
                  type="text"
                  required
                  value={petCode}
                  onChange={(e) => setPetCode(e.target.value)}
                  placeholder="VD: CVBP01, BS010"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Độ dày (mm)
                </label>
                <select
                  value={thicknessMm}
                  onChange={(e) => setThicknessMm(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold"
                >
                  <option value={9}>9 mm</option>
                  <option value={12}>12 mm</option>
                  <option value={18}>18 mm (ép 2 lớp)</option>
                  <option value={27}>27 mm (ép 3 lớp)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Rộng (mm) *
                </label>
                <input
                  type="number"
                  min={300}
                  max={2800}
                  required
                  value={widthMm}
                  onChange={(e) => setWidthMm(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Dài (mm) *
                </label>
                <input
                  type="number"
                  min={300}
                  max={2800}
                  required
                  value={heightMm}
                  onChange={(e) => setHeightMm(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Số mảnh
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tên màu (tùy chọn)
                </label>
                <input
                  type="text"
                  value={colorName}
                  onChange={(e) => setColorName(e.target.value)}
                  placeholder="Xám nhạt..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Từ Lệnh SX
                </label>
                <input
                  type="text"
                  value={sourceOrder}
                  onChange={(e) => setSourceOrder(e.target.value)}
                  placeholder="LSX-1033"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Vị trí lưu kho
              </label>
              <input
                type="text"
                value={locationNote}
                onChange={(e) => setLocationNote(e.target.value)}
                placeholder="Kệ phôi dư bên trái máy Amor..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {saving ? "Đang lưu..." : "Lưu vào Kho Phôi Dư"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Split / Partial Cut Offcut Modal */}
      <Modal
        open={Boolean(splitTarget)}
        onClose={() => setSplitTarget(null)}
        ariaLabel="Cắt dùng 1 phần mảnh hàng lẻ"
      >
        {splitTarget && (
          <form
            onSubmit={handleSplitPartialUse}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4 my-auto"
          >
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Cắt dùng 1 phần — {splitTarget.pet_code} ({splitTarget.thickness_mm}mm)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mảnh gốc: <strong>{splitTarget.width_mm} × {splitTarget.height_mm}mm</strong>. Nhập kích thước phần còn dư lại sau cắt (nếu ≥ 300×300mm hệ thống tự tạo mảnh phôi dư mới!).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Rộng phần dư mới (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.width_mm}
                  value={remW}
                  onChange={(e) => setRemW(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Dài phần dư mới (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={splitTarget.height_mm}
                  value={remH}
                  onChange={(e) => setRemH(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div className="text-[11px] font-semibold text-slate-600 rounded-xl bg-slate-50 border border-slate-200 p-3">
              {remW >= 300 && remH >= 300
                ? `✓ Sẽ trừ 1 mảnh gốc và tự lưu lại mảnh dư mới ${remW}×${remH}mm vào ${splitTarget.location_note || "Kho Phôi Dư"}.`
                : "Phần dư nhỏ hơn 300×300mm (phế liệu) — chỉ trừ mảnh gốc, không lưu mảnh mới."}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplitTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={splitting}
                className="rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {splitting ? "Đang cập nhật..." : "Xác nhận cắt & lưu dư"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Print QR Label for Offcut */}
      <Modal
        open={Boolean(qrItem)}
        onClose={() => setQrItem(null)}
        ariaLabel="In Tem QR Mảnh Hàng Lẻ"
      >
        {qrItem && (() => {
          const payload = `${qrItem.pet_code} ${qrItem.width_mm}x${qrItem.height_mm} ${qrItem.location_note || ""}`.trim();
          const matrix = generateQrMatrix(payload);
          const sz = matrix.length;
          return (
            <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4 my-auto">
              <div className="rounded-xl border-2 border-slate-900 p-4 flex items-center gap-3.5 bg-white">
                <svg
                  viewBox={`0 0 ${sz} ${sz}`}
                  className="w-20 h-20 shrink-0"
                  shapeRendering="crispEdges"
                >
                  <rect width={sz} height={sz} fill="#ffffff" />
                  {matrix.map((row, r) =>
                    row.map((cell, c) =>
                      cell ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width={1}
                          height={1}
                          fill="#0f172a"
                        />
                      ) : null
                    )
                  )}
                </svg>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[10px] font-black uppercase text-amber-700">
                    PHÔI DƯ / HÀNG LẺ CVN
                  </div>
                  <div className="text-base font-black text-slate-900">
                    {qrItem.pet_code} • {qrItem.thickness_mm}mm
                  </div>
                  <div className="text-sm font-extrabold text-indigo-800 font-mono">
                    {qrItem.width_mm} × {qrItem.height_mm} mm
                  </div>
                  <div className="text-[11px] font-bold text-slate-600">
                    📍 {qrItem.location_note || "Hàng Lẻ 1"}
                  </div>
                </div>
              </div>
              <div className="no-print flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQrItem(null)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-extrabold"
                >
                  <Printer className="h-3.5 w-3.5" />
                  In tem dán mảnh
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <RackSpotlightModal
        open={Boolean(spotlightItem)}
        rackLocation={spotlightItem?.location_note || "HANG-LE-1"}
        petCode={spotlightItem?.pet_code || "Hàng Lẻ"}
        thicknessMm={spotlightItem?.thickness_mm || 9}
        onClose={() => setSpotlightItem(null)}
      />
    </div>
  );
}
