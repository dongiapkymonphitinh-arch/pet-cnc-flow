"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Boxes,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  History,
  MapPin,
  Plus,
  Scissors,
  Wrench,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { computeInventoryForecast } from "@/lib/ai/factoryAnalytics";
import { OffcutInventoryTab } from "@/components/inventory/OffcutInventoryTab";
import { MachineMaintenanceTab } from "@/components/inventory/MachineMaintenanceTab";
import { SuppliesToolsTab } from "@/components/inventory/SuppliesToolsTab";
import { WarehouseFloorMap } from "@/components/inventory/WarehouseFloorMap";
import { AiInvoiceStockInModal } from "@/components/inventory/AiInvoiceStockInModal";
import { BulkExcelImportModal } from "@/components/inventory/BulkExcelImportModal";
import { StocktakeAndQrTab } from "@/components/inventory/StocktakeAndQrTab";
import {
  GENERATED_RACKS,
  matchZoneIdFromLocation,
  RACK_PICKER_OPTIONS,
} from "@/lib/inventory/warehouseMapData";
import { Modal } from "@/components/ui/Modal";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  TX_TYPE_LABELS,
  formatDateTimeVN,
  formatVnd,
  type WarehouseInventory,
} from "@/lib/types";

export default function InventoryPage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory, orders, transactions, loading, refreshAll } =
    useWorkspace();
  const { showToast } = useToast();

  const canModify =
    currentProfile.role === "MANAGER" || currentProfile.role === "ACCOUNTANT";
  const canSeeFinancialValue = ["GM", "MANAGER", "ACCOUNTANT"].includes(
    currentProfile.role
  );
  const canEditLocation =
    currentProfile.role === "MANAGER" ||
    currentProfile.role === "WAREHOUSE" ||
    currentProfile.role === "ACCOUNTANT";

  const [activeTab, setActiveTab] = useState<
    "STOCK" | "MAP" | "STOCKTAKE" | "SUPPLIES" | "OFFCUTS" | "MAINTENANCE" | "LEDGER"
  >("STOCK");
  const [stockFilter, setStockFilter] = useState<"ALL" | "LOW" | "UNMAPPED">("ALL");
  const [unitCosts, setUnitCosts] = useState<Record<string, number>>({});

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("cvn_pet_unit_costs_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === "object") setUnitCosts(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const updateUnitCost = (item: WarehouseInventory, val: number) => {
    const key = `${item.pet_code.toUpperCase()}__${item.thickness_mm}`;
    const safeVal = Math.max(0, Math.round(val));
    setUnitCosts((prev) => {
      const next = { ...prev, [key]: safeVal };
      try {
        window.localStorage.setItem("cvn_pet_unit_costs_v1", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [locItem, setLocItem] = useState<WarehouseInventory | null>(null);
  const [locRack, setLocRack] = useState("");
  const [locBatch, setLocBatch] = useState("");
  const [locSaving, setLocSaving] = useState(false);
  const [aiInvoiceOpen, setAiInvoiceOpen] = useState(false);
  const [bulkExcelOpen, setBulkExcelOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<"IMPORT" | "MANUAL_ADJUST">("IMPORT");
  const [petCode, setPetCode] = useState("");
  const [colorName, setColorName] = useState("");
  const [thicknessMm, setThicknessMm] = useState(12);
  const [qtyChange, setQtyChange] = useState(10);
  const [adjustDirection, setAdjustDirection] = useState<"ADD" | "SUBTRACT">("ADD");
  const [minStock, setMinStock] = useState(10);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const lowStockCount = useMemo(
    () => inventory.filter((i) => i.stock_sheets <= i.min_stock_sheets).length,
    [inventory]
  );

  const wmsHealth = useMemo(() => {
    const defaultCostMap: Record<number, number> = {
      9: 340_000,
      12: 460_000,
      18: 780_000,
      27: 1_150_000,
    };
    let totalSheets = 0;
    let totalValueVnd = 0;
    let mappedCount = 0;
    let lotTaggedCount = 0;
    let customCostCount = 0;
    const occupiedCells = new Set<string>();

    for (const item of inventory) {
      totalSheets += item.stock_sheets;
      const costKey = `${item.pet_code.toUpperCase()}__${item.thickness_mm}`;
      const hasCustom = typeof unitCosts[costKey] === "number" && unitCosts[costKey] > 0;
      if (hasCustom) customCostCount += 1;
      const unitCost = hasCustom
        ? unitCosts[costKey]
        : (defaultCostMap[item.thickness_mm] ?? 380_000);
      totalValueVnd += item.stock_sheets * unitCost;

      if ((item.rack_location || "").trim()) {
        mappedCount += 1;
        const { zoneId, tier } = matchZoneIdFromLocation(item.rack_location);
        if (zoneId && tier) occupiedCells.add(`${zoneId}:${tier}`);
        else if (zoneId) occupiedCells.add(`${zoneId}:H1`);
      }
      if ((item.batch_lot || "").trim()) lotTaggedCount += 1;
    }

    const totalCadCells = GENERATED_RACKS.reduce((s, r) => s + r.cells.length, 0);
    const emptyCadCells = Math.max(0, totalCadCells - occupiedCells.size);

    const pendingOutOrders = orders.filter(
      (o) => o.status === "PENDING_WAREHOUSE"
    );
    const pendingOutSheets = pendingOutOrders.reduce(
      (s, o) => s + o.planned_sheets,
      0
    );

    const mappedPct =
      inventory.length > 0
        ? Math.round((mappedCount / inventory.length) * 100)
        : 0;
    return {
      totalSheets,
      totalAreaM2: Number((totalSheets * 2.9768).toFixed(1)),
      totalValueVnd,
      customCostCount,
      mappedCount,
      unmappedCount: Math.max(0, inventory.length - mappedCount),
      mappedPct,
      lotTaggedCount,
      totalCadCells,
      emptyCadCells,
      pendingOutOrdersCount: pendingOutOrders.length,
      pendingOutSheets,
    };
  }, [inventory, orders, unitCosts]);

  const displayedInventory = useMemo(() => {
    if (stockFilter === "LOW") {
      return inventory.filter((i) => i.stock_sheets <= i.min_stock_sheets);
    }
    if (stockFilter === "UNMAPPED") {
      return inventory.filter(
        (i) => !(i.rack_location || "").trim() || !(i.batch_lot || "").trim()
      );
    }
    return inventory;
  }, [inventory, stockFilter]);

  const forecastMap = useMemo(() => {
    const items = computeInventoryForecast(orders, inventory);
    const map: Record<string, (typeof items)[number]> = {};
    for (const f of items) {
      map[f.item.id] = f;
    }
    return map;
  }, [orders, inventory]);

  const openLocationModal = (item: WarehouseInventory) => {
    setLocItem(item);
    setLocRack(item.rack_location || "");
    setLocBatch(item.batch_lot || "");
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locItem) return;
    setLocSaving(true);
    try {
      const { error } = await supabase.rpc("update_pet_location", {
        p_inventory_id: locItem.id,
        p_rack_location: locRack.trim(),
        p_batch_lot: locBatch.trim().toUpperCase(),
        p_rack_photo_url: null,
      });
      if (error) throw error;
      showToast({
        type: "success",
        title: `Đã lưu vị trí kệ cho ${locItem.pet_code}`,
        description: `${locRack.trim() || "Chưa gắn kệ"}${
          locBatch.trim() ? ` • Lô ${locBatch.trim().toUpperCase()}` : ""
        }`,
      });
      setLocItem(null);
      await refreshAll();
    } catch (err) {
      showToast({
        type: "error",
        title: "Chưa lưu được vị trí kệ",
        description:
          err instanceof Error
            ? err.message
            : "Hãy chạy file SQL v4_smart_warehouse_and_qc.sql trên Supabase.",
      });
    } finally {
      setLocSaving(false);
    }
  };

  const openImportNew = () => {
    setMode("IMPORT");
    setPetCode("");
    setColorName("");
    setThicknessMm(12);
    setQtyChange(20);
    setAdjustDirection("ADD");
    setMinStock(10);
    setNote("Nhập kho vật tư tấm PET mới");
    setModalOpen(true);
  };

  const openAdjustItem = (
    item: WarehouseInventory,
    nextMode: "IMPORT" | "MANUAL_ADJUST"
  ) => {
    setMode(nextMode);
    setPetCode(item.pet_code);
    setColorName(item.color_name);
    setThicknessMm(item.thickness_mm);
    setQtyChange(nextMode === "IMPORT" ? 20 : 1);
    setAdjustDirection("ADD");
    setMinStock(item.min_stock_sheets);
    setNote(
      nextMode === "IMPORT"
        ? `Nhập thêm tấm ${item.pet_code}`
        : `Điều chỉnh kiểm kê ${item.pet_code}`
    );
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedPet = petCode.trim().toUpperCase();
    if (!normalizedPet) {
      showToast({ type: "warning", title: "Vui lòng nhập Mã tấm PET" });
      return;
    }
    if (qtyChange <= 0) {
      showToast({ type: "warning", title: "Số lượng tấm phải lớn hơn 0" });
      return;
    }

    setSubmitting(true);
    try {
      // Quy ước RPC adjust_pet_stock:
      // p_delta_sheets < 0 => CỘNG kho | p_delta_sheets > 0 => TRỪ kho
      const signedDelta =
        mode === "IMPORT" || adjustDirection === "ADD" ? -qtyChange : qtyChange;

      const { error: rpcErr } = await supabase.rpc("adjust_pet_stock", {
        p_pet_code: normalizedPet,
        p_thickness_mm: Number(thicknessMm),
        p_delta_sheets: signedDelta,
        p_tx_type: mode,
        p_note: note.trim() || null,
        p_order_id: null,
        p_order_code: null,
        p_color_name: colorName.trim() || null,
      });

      if (rpcErr) throw rpcErr;

      // Cập nhật ngưỡng cảnh báo tồn tối thiểu nếu cần
      const { error: metaErr } = await supabase
        .from("warehouse_inventory")
        .update({
          min_stock_sheets: Math.max(0, Number(minStock)),
          ...(colorName.trim() ? { color_name: colorName.trim() } : {}),
        })
        .eq("pet_code", normalizedPet)
        .eq("thickness_mm", Number(thicknessMm));

      if (metaErr) {
        showToast({
          type: "warning",
          title: `Đã đổi số lượng ${normalizedPet}, nhưng chưa lưu được mức tối thiểu`,
          description: metaErr.message,
        });
      }

      await refreshAll();

      showToast({
        type: "success",
        title: `Đã cập nhật tồn kho ${normalizedPet}`,
        description:
          signedDelta < 0
            ? `Đã cộng +${qtyChange} tấm vào kho.`
            : `Đã trừ -${qtyChange} tấm khỏi kho.`,
      });
      setModalOpen(false);
    } catch (err) {
      showToast({
        type: "error",
        title: "Cập nhật tồn kho thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportStocktakeCsv = () => {
    if (inventory.length === 0) {
      showToast({ type: "warning", title: "Chưa có dữ liệu tồn kho để xuất." });
      return;
    }
    const headers = [
      "Mã PET",
      "Tên màu",
      "Độ dày (mm)",
      "Tồn kho (tấm)",
      "Quy đổi (m2)",
      "Mức tối thiểu",
      "Vị trí kệ CAD",
      "Mã Lô",
    ];
    const rows = inventory.map((i) => [
      i.pet_code,
      i.color_name || "",
      String(i.thickness_mm),
      String(i.stock_sheets),
      (i.stock_sheets * 2.9768).toFixed(2),
      String(i.min_stock_sheets),
      i.rack_location || "",
      i.batch_lot || "",
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
        .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CVN_KiemKe_TonKho_PET_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast({
      type: "success",
      title: `Đã xuất file Excel kiểm kê (${inventory.length} mã PET)`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Boxes className="h-6 w-6 text-amber-600" />
            Quản lý Tồn Kho Tấm PET
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Tồn kho tự động trừ khi Kế toán duyệt lệnh & tự cân đối khi Thợ CNC hoàn thành cắt.
          </p>
        </div>

        {canModify && (
          <div className="flex flex-wrap items-center gap-2">
            {inventory.length > 0 && (
              <button
                type="button"
                onClick={handleExportStocktakeCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2.5 text-xs sm:text-sm font-bold text-slate-700"
              >
                <Download className="h-4 w-4 text-slate-600" />
                Xuất Excel
              </button>
            )}
            <button
              type="button"
              onClick={() => setBulkExcelOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-900 shadow-sm transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Dán Excel / CSV
            </button>
            <button
              type="button"
              onClick={() => setAiInvoiceOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3 py-2.5 text-xs sm:text-sm font-extrabold text-indigo-900 shadow-sm transition-colors"
            >
              <Camera className="h-4 w-4 text-indigo-600" />
              AI Ảnh phiếu
            </button>
            <button
              type="button"
              onClick={openImportNew}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-slate-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Thêm 1 mã
            </button>
          </div>
        )}
      </div>

      {/* Digital WMS Control Tower KPIs (Role-Aware + Click-to-Filter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("STOCK");
            setStockFilter("ALL");
          }}
          className={`text-left rounded-2xl border bg-white p-3.5 shadow-sm transition-all ${
            activeTab === "STOCK" && stockFilter === "ALL"
              ? "border-slate-900 ring-1 ring-slate-900"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div className="text-[11px] font-bold text-slate-500">
            Tổng tồn nguyên tấm PET
          </div>
          <div className="text-xl font-black text-slate-900 mt-0.5 tabular-nums">
            {wmsHealth.totalSheets} tấm
          </div>
          <div className="text-[11px] font-semibold text-slate-500">
            ≈ {wmsHealth.totalAreaM2} m² ({inventory.length} mã)
          </div>
        </button>

        {canSeeFinancialValue ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div className="text-[11px] font-bold text-slate-500">
              Giá trị tồn kho {wmsHealth.customCostCount > 0 ? "(Đơn giá thật)" : "(Ước tính)"}
            </div>
            <div className="text-xl font-black text-indigo-700 mt-0.5 tabular-nums">
              {formatVnd(wmsHealth.totalValueVnd)}
            </div>
            <div className="text-[11px] font-semibold text-slate-500">
              {wmsHealth.customCostCount > 0
                ? `Đã cài giá thật ${wmsHealth.customCostCount}/${inventory.length} mã`
                : "Sửa đơn giá nhập ngay ở bảng dưới"}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab("MAP")}
            className="text-left rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 shadow-sm hover:border-amber-400 transition-all"
          >
            <div className="text-[11px] font-bold text-amber-800">
              Đang chờ Kho xuất cắt
            </div>
            <div className="text-xl font-black text-amber-900 mt-0.5 tabular-nums">
              {wmsHealth.pendingOutSheets} tấm ({wmsHealth.pendingOutOrdersCount} lệnh)
            </div>
            <div className="text-[11px] font-semibold text-amber-700">
              Ô kệ CAD còn trống: {wmsHealth.emptyCadCells}/{wmsHealth.totalCadCells} ô
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setActiveTab("STOCK");
            setStockFilter((f) => (f === "UNMAPPED" ? "ALL" : "UNMAPPED"));
          }}
          className={`text-left rounded-2xl border p-3.5 shadow-sm transition-all ${
            activeTab === "STOCK" && stockFilter === "UNMAPPED"
              ? "border-emerald-700 ring-1 ring-emerald-700 bg-emerald-50"
              : "border-emerald-200 bg-emerald-50/50 hover:border-emerald-400"
          }`}
        >
          <div className="text-[11px] font-bold text-emerald-800">
            Số hóa Kệ CAD & Lô (Bấm lọc chưa gắn)
          </div>
          <div className="text-xl font-black text-emerald-900 mt-0.5 tabular-nums">
            {wmsHealth.mappedPct}% ({wmsHealth.mappedCount}/{inventory.length})
          </div>
          <div className="text-[11px] font-semibold text-emerald-700">
            {wmsHealth.unmappedCount > 0
              ? `Còn ${wmsHealth.unmappedCount} mã chưa gắn kệ`
              : `✓ Đủ 100% kệ • ${wmsHealth.emptyCadCells} ô trống`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("STOCK");
            setStockFilter((f) => (f === "LOW" ? "ALL" : "LOW"));
          }}
          className={`text-left rounded-2xl border p-3.5 shadow-sm transition-all ${
            activeTab === "STOCK" && stockFilter === "LOW"
              ? "border-rose-600 ring-1 ring-rose-600 bg-rose-50"
              : lowStockCount > 0
              ? "border-rose-200 bg-rose-50/60 hover:border-rose-400"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="text-[11px] font-bold text-slate-600">
            Cảnh báo tồn thấp (Bấm lọc)
          </div>
          <div
            className={`text-xl font-black mt-0.5 tabular-nums ${
              lowStockCount > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {lowStockCount} mã PET
          </div>
          <div className="text-[11px] font-semibold text-slate-500">
            {lowStockCount > 0 ? "Bấm để xem các mã cần nhập" : "Tất cả đều an toàn"}
          </div>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto whitespace-nowrap">
        <button
          type="button"
          onClick={() => setActiveTab("STOCK")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "STOCK"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Boxes className="h-4 w-4" />
          Tồn kho hiện tại ({inventory.length})
          {lowStockCount > 0 && (
            <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] text-white">
              {lowStockCount} thấp
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("MAP")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "MAP"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100/70"
          }`}
        >
          <MapPin className="h-4 w-4" />
          Sơ đồ Kho 2D (19/11)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("STOCKTAKE")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "STOCKTAKE"
              ? "bg-slate-900 text-white shadow-sm"
              : "bg-amber-50/80 text-amber-900 hover:bg-amber-100/80"
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          Kiểm kê & Tem QR
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("SUPPLIES")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "SUPPLIES"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Wrench className="h-4 w-4 text-indigo-500" />
          Vật tư phụ & Công cụ (QR)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("OFFCUTS")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "OFFCUTS"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Scissors className="h-4 w-4" />
          Kho Phôi Dư (≥300mm)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("MAINTENANCE")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "MAINTENANCE"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Wrench className="h-4 w-4" />
          Máy Amor (BT-03)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("LEDGER")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            activeTab === "LEDGER"
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <History className="h-4 w-4" />
          Sổ cái biến động kho ({transactions.length})
        </button>
      </div>

      {activeTab === "MAP" ? (
        <WarehouseFloorMap />
      ) : activeTab === "STOCKTAKE" ? (
        <StocktakeAndQrTab />
      ) : activeTab === "SUPPLIES" ? (
        <SuppliesToolsTab />
      ) : activeTab === "OFFCUTS" ? (
        <OffcutInventoryTab />
      ) : activeTab === "MAINTENANCE" ? (
        <MachineMaintenanceTab />
      ) : activeTab === "STOCK" ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Mã tấm PET</th>
                <th className="px-4 py-3">Vị trí Kệ / Mã Lô</th>
                <th className="px-4 py-3">Tên màu / Mô tả</th>
                <th className="px-4 py-3">Độ dày</th>
                <th className="px-4 py-3 text-right">Tồn hiện tại</th>
                {canSeeFinancialValue && (
                  <th className="px-4 py-3 text-right">Đơn giá nhập (đ/tấm)</th>
                )}
                <th className="px-4 py-3 text-right">Mức tối thiểu</th>
                <th className="px-4 py-3 text-right">Còn đủ cắt</th>
                <th className="px-4 py-3 text-right">Gợi ý nhập AI</th>
                <th className="px-4 py-3">Trạng thái</th>
                {(canModify || canEditLocation) && (
                  <th className="px-4 py-3 text-right">Thao tác</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedInventory.map((item) => {
                const isLow = item.stock_sheets <= item.min_stock_sheets;
                const fc = forecastMap[item.id];
                const costKey = `${item.pet_code.toUpperCase()}__${item.thickness_mm}`;
                const customUnitCost = unitCosts[costKey];
                return (
                  <tr
                    key={item.id}
                    className={isLow ? "bg-rose-50/50" : "hover:bg-slate-50"}
                  >
                    <td className="px-4 py-3 font-extrabold text-slate-900">
                      {item.pet_code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold ${
                            item.rack_location ? "text-indigo-700" : "text-slate-400 italic"
                          }`}
                        >
                          <MapPin className="h-3 w-3 shrink-0" />
                          {item.rack_location || "Chưa gắn kệ"}
                        </span>
                        {item.batch_lot && (
                          <span className="inline-block w-fit rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-700">
                            Lô: {item.batch_lot}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {item.color_name || "—"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {item.thickness_mm} mm
                    </td>
                    <td className="px-4 py-3 text-right text-base font-extrabold text-slate-900">
                      {item.stock_sheets} tấm
                    </td>
                    {canSeeFinancialValue && (
                      <td className="px-4 py-3 text-right">
                        {canModify ? (
                          <input
                            type="number"
                            min={0}
                            step={10000}
                            value={customUnitCost ?? ""}
                            placeholder={
                              item.thickness_mm === 9
                                ? "340000"
                                : item.thickness_mm === 12
                                ? "460000"
                                : item.thickness_mm === 18
                                ? "780000"
                                : "1150000"
                            }
                            onChange={(e) =>
                              updateUnitCost(item, Number(e.target.value) || 0)
                            }
                            className="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-right text-xs font-bold tabular-nums focus:bg-white focus:border-slate-900 focus:outline-none"
                            title="Nhập đơn giá nhập thật (VNĐ/tấm) để tính đúng giá trị tồn kho"
                          />
                        ) : (
                          <span className="text-xs font-bold text-slate-700 tabular-nums">
                            {formatVnd(
                              customUnitCost ||
                                (item.thickness_mm === 9
                                  ? 340000
                                  : item.thickness_mm === 12
                                  ? 460000
                                  : item.thickness_mm === 18
                                  ? 780000
                                  : 1150000)
                            )}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right text-slate-600">
                      {item.min_stock_sheets} tấm
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-800">
                      {fc?.daysOfStock !== null && fc?.daysOfStock !== undefined
                        ? `~${fc.daysOfStock} ngày`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {fc && fc.recommendedOrderSheets > 0 ? (
                        <span className="inline-block rounded-full bg-rose-600 text-white px-2 py-0.5 text-xs font-extrabold">
                          +{fc.recommendedOrderSheets} tấm
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">Chưa cần</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isLow ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 px-2.5 py-0.5 text-xs font-bold">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Cần nhập thêm
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đủ hàng
                        </span>
                      )}
                    </td>
                    {(canModify || canEditLocation) && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canEditLocation && (
                            <button
                              type="button"
                              onClick={() => openLocationModal(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                              title="Gắn vị trí kệ & mã lô hàng"
                            >
                              <MapPin className="h-3.5 w-3.5" />
                              Kệ/Lô
                            </button>
                          )}
                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => openAdjustItem(item, "IMPORT")}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Nhập kho
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openAdjustItem(item, "MANUAL_ADJUST")
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                              >
                                <ArrowDownUp className="h-3.5 w-3.5" />
                                Điều chỉnh
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {loading && inventory.length === 0 ? (
                <tr>
                  <td colSpan={canModify ? 9 : 8} className="p-4">
                    <TableSkeleton rows={4} />
                  </td>
                </tr>
              ) : inventory.length === 0 ? (
                <tr>
                  <td
                    colSpan={canModify ? 9 : 8}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    Chưa có mã tấm PET nào trong kho.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3">Loại giao dịch</th>
                <th className="px-4 py-3">Mã PET</th>
                <th className="px-4 py-3 text-right">Biến động</th>
                <th className="px-4 py-3 text-right">Tồn sau GD</th>
                <th className="px-4 py-3">Mã lệnh</th>
                <th className="px-4 py-3">Người thực hiện</th>
                <th className="px-4 py-3">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                    {formatDateTimeVN(tx.created_at)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                    {TX_TYPE_LABELS[tx.tx_type]}
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                    {tx.pet_code} ({tx.thickness_mm}mm)
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-extrabold whitespace-nowrap ${
                      tx.delta_sheets > 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {tx.delta_sheets > 0
                      ? `+${tx.delta_sheets}`
                      : tx.delta_sheets}{" "}
                    tấm
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                    {tx.balance_after} tấm
                  </td>
                  <td className="px-4 py-3 font-semibold text-blue-700 whitespace-nowrap">
                    {tx.order_code || "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                    {tx.actor_name || "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                    {tx.note || "—"}
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Chưa có giao dịch kho nào được ghi nhận.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Import / Adjust */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        disableClose={submitting}
        ariaLabel={
          mode === "IMPORT"
            ? "Nhập kho tấm PET"
            : "Điều chỉnh tồn kho kiểm kê"
        }
      >
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-slate-50 border-b border-slate-200">
              <h3 className="text-base font-extrabold text-slate-900">
                {mode === "IMPORT"
                  ? "Nhập kho tấm PET"
                  : "Điều chỉnh tồn kho kiểm kê"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Mã tấm PET (*)
                  </label>
                  <input
                    type="text"
                    required
                    value={petCode}
                    onChange={(e) => setPetCode(e.target.value.toUpperCase())}
                    placeholder="VD: BS010"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold uppercase focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Độ dày (mm) (*)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={thicknessMm}
                    onChange={(e) => setThicknessMm(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Tên màu / Mô tả
                </label>
                <input
                  type="text"
                  value={colorName}
                  onChange={(e) => setColorName(e.target.value)}
                  placeholder="VD: Xám khói (Smoke Grey)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              {mode === "MANUAL_ADJUST" && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustDirection("ADD")}
                    className={`rounded-xl border py-2 text-xs font-bold ${
                      adjustDirection === "ADD"
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    + Cộng thêm vào kho
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustDirection("SUBTRACT")}
                    className={`rounded-xl border py-2 text-xs font-bold ${
                      adjustDirection === "SUBTRACT"
                        ? "border-rose-600 bg-rose-50 text-rose-800"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    - Trừ bớt khỏi kho
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Số tấm {mode === "IMPORT" ? "nhập" : "điều chỉnh"} (*)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={qtyChange}
                    onChange={(e) => setQtyChange(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-extrabold focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Mức cảnh báo tối thiểu
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minStock}
                    onChange={(e) => setMinStock(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Lý do / Số phiếu nhập
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting ? "Đang lưu..." : "Lưu thay đổi kho"}
                </button>
              </div>
            </form>
          </div>
      </Modal>

      {/* Quick Modal: Rack Location & Batch Lot */}
      <Modal
        open={Boolean(locItem)}
        onClose={() => setLocItem(null)}
        ariaLabel="Cập nhật vị trí kệ và mã lô tấm PET"
      >
        {locItem && (
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-extrabold text-slate-900">
                Vị trí Kệ & Mã Lô — {locItem.pet_code} ({locItem.thickness_mm}mm)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Giúp mọi người lấy đúng hàng trong 30 giây dù Thủ kho nghỉ phép & tránh trộn 2 lô lệch màu.
              </p>
            </div>
            <form onSubmit={handleSaveLocation} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Chọn nhanh Kệ & Tầng theo Sơ đồ 19/11/2026
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const zId = e.target.value;
                      if (!zId) return;
                      const z = RACK_PICKER_OPTIONS.find((x) => x.id === zId);
                      if (!z) return;
                      setLocRack(
                        z.kind === "RACK_3TIER"
                          ? `Kệ ${z.id} - Tầng H1`
                          : z.label
                      );
                    }}
                    className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-2.5 py-2 text-xs font-bold text-indigo-950"
                  >
                    <option value="">-- Chọn Kệ trên sơ đồ --</option>
                    {RACK_PICKER_OPTIONS.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.label} ({z.areaGroup})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-3 gap-1">
                    {(["H1", "H2", "H3"] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => {
                          const base = locRack
                            .replace(/\s*-\s*Tầng\s*H[123]/i, "")
                            .trim();
                          setLocRack(
                            base ? `${base} - Tầng ${tier}` : `Tầng ${tier}`
                          );
                        }}
                        className="rounded-xl border border-slate-200 bg-white hover:bg-slate-900 hover:text-white text-xs font-extrabold transition-colors"
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Vị trí Kệ trong xưởng (VD: Kệ C2 - Tầng H1)
                </label>
                <input
                  type="text"
                  value={locRack}
                  onChange={(e) => setLocRack(e.target.value)}
                  placeholder="VD: Kệ C2 - Tầng H1"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã Lô nhập (Batch / Lot để so đồng màu)
                </label>
                <input
                  type="text"
                  value={locBatch}
                  onChange={(e) => setLocBatch(e.target.value)}
                  placeholder="VD: LOT-2612A"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono uppercase font-bold focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLocItem(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={locSaving}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {locSaving ? "Đang lưu..." : "Lưu Vị trí Kệ / Lô"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      <AiInvoiceStockInModal
        open={aiInvoiceOpen}
        onClose={() => setAiInvoiceOpen(false)}
      />

      <BulkExcelImportModal
        open={bulkExcelOpen}
        onClose={() => setBulkExcelOpen(false)}
      />
    </div>
  );
}
