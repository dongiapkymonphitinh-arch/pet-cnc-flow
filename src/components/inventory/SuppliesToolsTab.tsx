"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  MapPin,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { generateQrMatrix } from "@/lib/qr/qrSvg";
import { Modal } from "@/components/ui/Modal";
import {
  formatDateVN,
  formatVnd,
  getTodayDateVN,
  toVietnamDateString,
  type SupplyToolType,
  type WorkshopSupplyTool,
} from "@/lib/types";

interface AntiWasteMatchRow {
  rawLine: string;
  requestedQty: number;
  matchedItem: WorkshopSupplyTool | null;
  availableQty: number;
  needToBuyQty: number;
  savedVnd: number;
}

function normalizeSearchText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function runPrePurchaseCheck(
  rawText: string,
  catalog: WorkshopSupplyTool[]
): AntiWasteMatchRow[] {
  const lines = rawText
    .split(/[\n,;]+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2);

  return lines.map((rawLine) => {
    const qtyMatch = rawLine.match(/(\d+(?:[.,]\d+)?)/);
    const requestedQty = qtyMatch
      ? Math.max(1, Number(qtyMatch[1].replace(",", ".")))
      : 1;

    const normLine = normalizeSearchText(rawLine);
    const lineTokens = normLine.split(" ").filter((t) => t.length >= 2 && !/^\d+$/.test(t));

    let bestItem: WorkshopSupplyTool | null = null;
    let bestScore = 0;

    for (const item of catalog) {
      const hay = normalizeSearchText(
        `${item.item_code} ${item.item_name} ${item.category} ${item.note}`
      );
      let score = 0;
      if (normLine.includes(normalizeSearchText(item.item_code))) score += 5;
      for (const tok of lineTokens) {
        if (hay.includes(tok)) score += tok.length >= 4 ? 2 : 1;
      }
      if (score > bestScore && score >= 2) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem) {
      return {
        rawLine,
        requestedQty,
        matchedItem: null,
        availableQty: 0,
        needToBuyQty: requestedQty,
        savedVnd: 0,
      };
    }

    const availableQty =
      bestItem.item_type === "TOOL"
        ? bestItem.status === "AVAILABLE"
          ? Number(bestItem.stock_qty || 1)
          : 0
        : Number(bestItem.stock_qty || 0);

    const coveredQty = Math.min(requestedQty, availableQty);
    const needToBuyQty = Math.max(0, Number((requestedQty - coveredQty).toFixed(2)));
    const savedVnd = Math.round(coveredQty * Number(bestItem.unit_cost_vnd || 0));

    return {
      rawLine,
      requestedQty,
      matchedItem: bestItem,
      availableQty,
      needToBuyQty,
      savedVnd,
    };
  });
}

export function SuppliesToolsTab() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile } = useWorkspace();
  const { showToast } = useToast();

  const canWrite = [
    "MANAGER",
    "WAREHOUSE",
    "CNC",
    "ACCOUNTANT",
    "QS",
    "SITE_SUPERVISOR",
  ].includes(currentProfile.role);
  const canDelete = currentProfile.role === "MANAGER";

  const [items, setItems] = useState<WorkshopSupplyTool[]>([]);
  const [logs, setLogs] = useState<
    Array<{
      id: string;
      item_code: string;
      item_name: string;
      action: string;
      qty: number;
      actor_name: string;
      borrower_name: string | null;
      project_name: string | null;
      note: string;
      created_at: string;
    }>
  >([]);
  const [showLogs, setShowLogs] = useState(false);
  const [batchQrOpen, setBatchQrOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  const [filterType, setFilterType] = useState<
    "ALL" | "TOOL" | "CONSUMABLE" | "OVERDUE"
  >("ALL");
  const [search, setSearch] = useState("");

  // Anti-waste Pre-Purchase Gate
  const [showGate, setShowGate] = useState(false);
  const [requestText, setRequestText] = useState("");
  const [gateResults, setGateResults] = useState<AntiWasteMatchRow[] | null>(null);

  // Add Item Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<SupplyToolType>("CONSUMABLE");
  const [newCategory, setNewCategory] = useState("Keo / Hóa chất");
  const [newRack, setNewRack] = useState("");
  const [newUnit, setNewUnit] = useState("cái");
  const [newQty, setNewQty] = useState(1);
  const [newMinQty, setNewMinQty] = useState(0);
  const [newCost, setNewCost] = useState(0);
  const [newNote, setNewNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Borrow / Use Action Modal
  const [actionItem, setActionItem] = useState<WorkshopSupplyTool | null>(null);
  const [actionMode, setActionMode] = useState<
    "BORROW" | "USE_CONSUMABLE" | "RESTOCK"
  >("BORROW");
  const [borrowerName, setBorrowerName] = useState("");
  const [projectName, setProjectName] = useState("");
  const [returnDate, setReturnDate] = useState(() =>
    toVietnamDateString(new Date(Date.now() + 3 * 86_400_000))
  );
  const [actionQty, setActionQty] = useState(1);
  const [actionNote, setActionNote] = useState("");

  // QR Modal for Tool
  const [qrItem, setQrItem] = useState<WorkshopSupplyTool | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsRes, logsRes] = await Promise.all([
        supabase
          .from("workshop_supplies_tools")
          .select("*")
          .order("item_type", { ascending: false })
          .order("item_code", { ascending: true }),
        supabase
          .from("tool_supply_logs")
          .select(
            "id, item_code, item_name, action, qty, actor_name, borrower_name, project_name, note, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(40),
      ]);
      const { data, error } = itemsRes;
      if (!logsRes.error && logsRes.data) {
        setLogs(logsRes.data as typeof logs);
      }

      if (error) {
        if (
          error.code === "42P01" ||
          error.message.includes("workshop_supplies_tools")
        ) {
          setSchemaMissing(true);
          setItems([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      setItems((data ?? []) as WorkshopSupplyTool[]);
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tải được Kho Công cụ & Vật tư phụ",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const todayStr = getTodayDateVN();

  const overdueTools = useMemo(
    () =>
      items.filter(
        (i) =>
          i.item_type === "TOOL" &&
          i.status === "BORROWED" &&
          i.expected_return_date &&
          i.expected_return_date < todayStr
      ),
    [items, todayStr]
  );

  const borrowedToolsCount = useMemo(
    () => items.filter((i) => i.item_type === "TOOL" && i.status === "BORROWED").length,
    [items]
  );

  const lowConsumablesCount = useMemo(
    () =>
      items.filter(
        (i) => i.item_type === "CONSUMABLE" && Number(i.stock_qty) <= Number(i.min_stock_qty)
      ).length,
    [items]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (filterType === "TOOL" && i.item_type !== "TOOL") return false;
      if (filterType === "CONSUMABLE" && i.item_type !== "CONSUMABLE") return false;
      if (
        filterType === "OVERDUE" &&
        !(
          i.item_type === "TOOL" &&
          i.status === "BORROWED" &&
          i.expected_return_date &&
          i.expected_return_date < todayStr
        )
      ) {
        return false;
      }
      if (!q) return true;
      return (
        i.item_code.toLowerCase().includes(q) ||
        i.item_name.toLowerCase().includes(q) ||
        i.rack_location.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.borrowed_by_name || "").toLowerCase().includes(q) ||
        (i.borrowed_project || "").toLowerCase().includes(q)
      );
    });
  }, [items, filterType, search, todayStr]);

  const handleRunGate = () => {
    if (!requestText.trim()) {
      showToast({
        type: "warning",
        title: "Hãy dán danh sách vật tư / công cụ đề xuất mua",
      });
      return;
    }
    const res = runPrePurchaseCheck(requestText, items);
    setGateResults(res);
  };

  const handleCopyGateSummary = async () => {
    if (!gateResults) return;
    const totalSaved = gateResults.reduce((s, r) => s + r.savedVnd, 0);
    const lines = [
      "🛡️ KẾT QUẢ KIỂM KHO CHẶN MUA THỪA (CVN FLOW):",
      ...gateResults.map((r) => {
        if (!r.matchedItem) {
          return `• ${r.rawLine} → Chưa có trong kho (Cần mua: ${r.needToBuyQty})`;
        }
        if (r.needToBuyQty === 0) {
          return `• ✅ KHÔNG MUA: ${r.matchedItem.item_name} — Kho đang có ${r.availableQty} ${r.matchedItem.unit} tại [${r.matchedItem.rack_location || "Kho xưởng"}]`;
        }
        return `• ⚠ MUA BỔ SUNG ${r.needToBuyQty} ${r.matchedItem.unit}: ${r.matchedItem.item_name} (Kho đã có sẵn ${r.availableQty} tại [${r.matchedItem.rack_location || "Kho"}])`;
      }),
      totalSaved > 0
        ? `💰 Ước tính tiết kiệm nhờ tận dụng kho: ${formatVnd(totalSaved)}`
        : "",
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast({
        type: "success",
        title: "Đã copy kết quả kiểm kho gửi Zalo duyệt mua!",
      });
    } catch {
      showToast({ type: "warning", title: "Không copy được tự động" });
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toUpperCase();
    if (!code || !newName.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("workshop_supplies_tools").insert({
        item_code: code,
        item_name: newName.trim(),
        item_type: newType,
        category: newCategory.trim() || "Khác",
        rack_location: newRack.trim(),
        unit: newUnit.trim() || "cái",
        stock_qty: Math.max(0, Number(newQty)),
        min_stock_qty: Math.max(0, Number(newMinQty)),
        unit_cost_vnd: Math.max(0, Math.round(Number(newCost))),
        status: "AVAILABLE",
        note: newNote.trim(),
      });
      if (error) throw error;
      showToast({ type: "success", title: `Đã thêm ${code} — ${newName}` });
      setAddOpen(false);
      setNewCode("");
      setNewName("");
      setNewRack("");
      setNewNote("");
      void loadItems();
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thêm được mục mới",
        description: err instanceof Error ? err.message : "Mã có thể bị trùng.",
      });
    } finally {
      setSaving(false);
    }
  };

  const openActionModal = (
    item: WorkshopSupplyTool,
    mode: "BORROW" | "USE_CONSUMABLE" | "RESTOCK"
  ) => {
    setActionItem(item);
    setActionMode(mode);
    setBorrowerName(currentProfile.full_name);
    setProjectName("");
    setActionQty(1);
    setActionNote("");
  };

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionItem) return;
    setSaving(true);
    try {
      if (actionMode === "BORROW") {
        if (!borrowerName.trim()) {
          showToast({ type: "warning", title: "Nhập tên người / đội mượn" });
          return;
        }
        const { error } = await supabase
          .from("workshop_supplies_tools")
          .update({
            status: "BORROWED",
            borrowed_by_name: borrowerName.trim(),
            borrowed_project: projectName.trim() || "Công trình",
            borrowed_at: new Date().toISOString(),
            expected_return_date: returnDate || null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", actionItem.id);
        if (error) throw error;

        await supabase.from("tool_supply_logs").insert({
          item_id: actionItem.id,
          item_code: actionItem.item_code,
          item_name: actionItem.item_name,
          action: "BORROW",
          qty: 1,
          actor_id: currentProfile.id,
          actor_name: currentProfile.full_name,
          borrower_name: borrowerName.trim(),
          project_name: projectName.trim() || "Công trình",
          note: actionNote.trim(),
        });

        showToast({
          type: "success",
          title: `Đã ghi nhận ${borrowerName.trim()} mượn ${actionItem.item_name}`,
        });
      } else {
        const delta =
          actionMode === "RESTOCK"
            ? Math.abs(Number(actionQty))
            : -Math.abs(Number(actionQty));
        const nextQty = Math.max(0, Number(actionItem.stock_qty) + delta);
        const { error } = await supabase
          .from("workshop_supplies_tools")
          .update({
            stock_qty: nextQty,
            updated_at: new Date().toISOString(),
          })
          .eq("id", actionItem.id);
        if (error) throw error;

        await supabase.from("tool_supply_logs").insert({
          item_id: actionItem.id,
          item_code: actionItem.item_code,
          item_name: actionItem.item_name,
          action: actionMode,
          qty: Math.abs(Number(actionQty)),
          actor_id: currentProfile.id,
          actor_name: currentProfile.full_name,
          borrower_name: borrowerName.trim() || null,
          project_name: projectName.trim() || null,
          note: actionNote.trim(),
        });

        showToast({
          type: "success",
          title:
            actionMode === "RESTOCK"
              ? `Đã nhập +${actionQty} ${actionItem.unit} ${actionItem.item_name}`
              : `Đã xuất ${actionQty} ${actionItem.unit} ${actionItem.item_name} (còn ${nextQty})`,
        });
      }

      setActionItem(null);
      void loadItems();
    } catch (err) {
      showToast({
        type: "error",
        title: "Cập nhật thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReturnTool = async (item: WorkshopSupplyTool) => {
    try {
      const { error } = await supabase
        .from("workshop_supplies_tools")
        .update({
          status: "AVAILABLE",
          borrowed_by_name: null,
          borrowed_project: null,
          borrowed_at: null,
          expected_return_date: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);
      if (error) throw error;

      await supabase.from("tool_supply_logs").insert({
        item_id: item.id,
        item_code: item.item_code,
        item_name: item.item_name,
        action: "RETURN",
        qty: 1,
        actor_id: currentProfile.id,
        actor_name: currentProfile.full_name,
        borrower_name: item.borrowed_by_name,
        project_name: item.borrowed_project,
        note: "Đã trả về đúng vị trí kho",
      });

      showToast({
        type: "success",
        title: `Đã xác nhận trả kho: ${item.item_name}`,
        description: item.rack_location
          ? `Cất lại đúng vị trí: ${item.rack_location}`
          : undefined,
      });
      void loadItems();
    } catch (err) {
      showToast({
        type: "error",
        title: "Không cập nhật được trạng thái trả đồ",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    }
  };

  const handleDelete = async (item: WorkshopSupplyTool) => {
    try {
      const { error } = await supabase
        .from("workshop_supplies_tools")
        .delete()
        .eq("id", item.id);
      if (error) throw error;
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      showToast({ type: "success", title: `Đã xóa ${item.item_code}` });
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
          Cần chạy 1 lần file SQL nâng cấp v4 để mở Kho Vật Tư Phụ & Công Cụ QR
        </div>
        <p className="text-xs">
          Mở file{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
            supabase/v4_smart_warehouse_and_qc.sql
          </code>{" "}
          → dán vào Supabase SQL Editor → bấm Run, rồi tải lại trang.
        </p>
      </div>
    );
  }

  const qrMatrix = qrItem
    ? generateQrMatrix(
        `CVN-TOOL:${qrItem.item_code}|${qrItem.item_name}|${qrItem.rack_location}`
      )
    : [];

  return (
    <div className="space-y-4">
      {/* KPI & Action Strip */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-indigo-600" />
            Kho Vật Tư Phụ & Máy Công Cụ (Ai cũng biết ở đâu — Không mua thừa)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quản lý keo BOND, ốc vít, U nhôm, sắt hộp & mượn/trả máy khoan, laser theo người cầm + công trình.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {overdueTools.length > 0 && (
            <button
              type="button"
              onClick={() => setFilterType("OVERDUE")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-extrabold text-rose-700"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {overdueTools.length} máy mượn quá hạn!
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition-colors ${
              showLogs
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Nhật ký ({logs.length})
          </button>

          <button
            type="button"
            onClick={() => setBatchQrOpen(true)}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-3 py-2 text-xs font-extrabold text-indigo-800 disabled:opacity-50"
          >
            <QrCode className="h-3.5 w-3.5" />
            In Tem QR ({items.length})
          </button>

          <button
            type="button"
            onClick={() => setShowGate((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors ${
              showGate
                ? "bg-emerald-600 text-white"
                : "bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Kiểm Kho Chặn Mua Thừa
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Thêm VT / Máy
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadItems()}
            className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Audit Log Panel: Who borrowed which tool & which project consumed supplies */}
      {showLogs && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              Sổ Truy Vết Mượn/Trả Công Cụ & Xuất Vật Tư Phụ ({logs.length} giao dịch gần nhất)
            </h3>
            <button
              type="button"
              onClick={() => setShowLogs(false)}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Ẩn sổ
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
              Chưa có giao dịch mượn/trả công cụ hay xuất vật tư phụ nào.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left">Thời gian</th>
                    <th className="px-2 py-2 text-left">Hành động</th>
                    <th className="px-2 py-2 text-left">Công cụ / Vật tư</th>
                    <th className="px-2 py-2 text-center">SL</th>
                    <th className="px-2 py-2 text-left">Người mượn / Công trình</th>
                    <th className="px-3 py-2 text-left">Người ghi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                        {formatDateVN(l.created_at)}
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            l.action === "BORROW"
                              ? "bg-amber-100 text-amber-900"
                              : l.action === "RETURN"
                              ? "bg-emerald-100 text-emerald-800"
                              : l.action === "USE_CONSUMABLE"
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {l.action === "BORROW"
                            ? "Mượn máy"
                            : l.action === "RETURN"
                            ? "Đã trả"
                            : l.action === "USE_CONSUMABLE"
                            ? "Xuất CT"
                            : l.action === "RESTOCK"
                            ? "Nhập thêm"
                            : l.action}
                        </span>
                      </td>
                      <td className="px-2 py-2 font-bold text-slate-900">
                        <span className="font-mono text-indigo-700 mr-1">
                          {l.item_code}
                        </span>
                        {l.item_name}
                      </td>
                      <td className="px-2 py-2 text-center font-black tabular-nums">
                        {l.qty}
                      </td>
                      <td className="px-2 py-2 text-slate-600">
                        {l.borrower_name ? <strong>{l.borrower_name}</strong> : "—"}
                        {l.project_name ? ` • CT: ${l.project_name}` : ""}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{l.actor_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Anti-Waste Pre-Purchase Gate */}
      {showGate && (
        <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-emerald-950 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Cổng Kiểm Kho Chặn Mua Mới Lãng Phí (Dán đề xuất mua vật tư từ Zalo)
              </h3>
              <p className="text-xs text-emerald-800 mt-0.5">
                Tự động đối chiếu với tồn kho thực tế trước khi duyệt mua → chỉ ra rõ món nào ĐÃ CÓ SẴN ở kệ nào.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGate(false)}
              className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              rows={2}
              value={requestText}
              onChange={(e) => setRequestText(e.target.value)}
              placeholder="VD: 15 chai keo BOND, 20m U nhôm 9mm, 40 cây ty ren 8, 1 máy khoan pin Bosch, 5 bịch vít gỗ"
              className="flex-1 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleRunGate}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-xs font-extrabold shrink-0"
            >
              Soát Kho Ngay
            </button>
          </div>

          {gateResults && (
            <div className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900">
                  Kết quả soát kho ({gateResults.length} mục) — Tiết kiệm ước tính:{" "}
                  <span className="text-emerald-700">
                    {formatVnd(gateResults.reduce((s, r) => s + r.savedVnd, 0))}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyGateSummary()}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy gửi Zalo
                </button>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {gateResults.map((r, i) => (
                  <div
                    key={i}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{r.rawLine}</div>
                      {r.matchedItem ? (
                        <div className="text-[11px] text-slate-500">
                          Khớp kho: <strong>{r.matchedItem.item_name}</strong> • Có sẵn:{" "}
                          <strong className="text-emerald-700">
                            {r.availableQty} {r.matchedItem.unit}
                          </strong>{" "}
                          • 📍 {r.matchedItem.rack_location || "Kho xưởng"}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          Chưa có mã tương ứng trong kho
                        </div>
                      )}
                    </div>
                    <div className="shrink-0">
                      {r.matchedItem && r.needToBuyQty === 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-1 text-[11px] font-extrabold">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          CHẶN MUA (Lấy trong kho!)
                        </span>
                      ) : r.matchedItem && r.availableQty > 0 ? (
                        <span className="inline-flex items-center rounded-full bg-amber-100 text-amber-900 px-2.5 py-1 text-[11px] font-extrabold">
                          Chỉ mua thêm {r.needToBuyQty} {r.matchedItem.unit}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-slate-100 text-slate-700 px-2.5 py-1 text-[11px] font-bold">
                          Duyệt mua: {r.needToBuyQty}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["ALL", `Tất cả (${items.length})`],
              ["TOOL", `🔧 Máy công cụ (đang mượn: ${borrowedToolsCount})`],
              ["CONSUMABLE", `🔩 Vật tư phụ (${lowConsumablesCount} sắp hết)`],
              ["OVERDUE", `⚠ Quá hạn trả (${overdueTools.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterType(key)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                filterType === key
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm keo, máy khoan, kệ, người mượn..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Cards Grid (Mobile-first for workshop team) */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <Package className="h-10 w-10 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">
            Không có mục nào khớp bộ lọc
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filtered.map((item) => {
            const isTool = item.item_type === "TOOL";
            const isBorrowed = isTool && item.status === "BORROWED";
            const isOverdue =
              isBorrowed &&
              Boolean(item.expected_return_date && item.expected_return_date < todayStr);
            const isLow =
              !isTool && Number(item.stock_qty) <= Number(item.min_stock_qty);

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                  isOverdue
                    ? "border-rose-300 bg-rose-50/50"
                    : isLow
                    ? "border-amber-300 bg-amber-50/40"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-slate-900 text-white px-2 py-0.5 text-[10px] font-mono font-bold">
                        {item.item_code}
                      </span>
                      <span className="rounded-md bg-slate-100 text-slate-600 px-1.5 py-0.5 text-[10px] font-bold">
                        {isTool ? "Máy công cụ" : item.category}
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 mt-1 break-words">
                      {item.item_name}
                    </h3>
                  </div>

                  {isTool ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold border shrink-0 ${
                        isOverdue
                          ? "bg-rose-600 text-white border-rose-600"
                          : isBorrowed
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}
                    >
                      {isOverdue
                        ? "QUÁ HẠN TRẢ"
                        : isBorrowed
                        ? "Đang đi CT"
                        : "Có tại kho"}
                    </span>
                  ) : (
                    <div className="text-right shrink-0">
                      <div
                        className={`text-lg font-black tabular-nums leading-none ${
                          isLow ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {item.stock_qty}
                      </div>
                      <div className="text-[10px] font-bold text-slate-500">
                        {item.unit} (min {item.min_stock_qty})
                      </div>
                    </div>
                  )}
                </div>

                {/* Location pill */}
                <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 border border-slate-200/70 px-2.5 py-1.5 text-xs font-bold text-slate-700">
                  <MapPin className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">
                    {item.rack_location || "Chưa gắn vị trí kệ"}
                  </span>
                </div>

                {/* Borrower info if tool is out */}
                {isBorrowed && (
                  <div className="rounded-xl bg-amber-100/70 border border-amber-200 px-3 py-2 text-[11px] text-amber-950 space-y-0.5">
                    <div>
                      Người cầm: <strong>{item.borrowed_by_name}</strong>
                    </div>
                    <div>
                      Công trình: <strong>{item.borrowed_project}</strong>
                    </div>
                    {item.expected_return_date && (
                      <div>
                        Hẹn trả:{" "}
                        <strong className={isOverdue ? "text-rose-700" : ""}>
                          {formatDateVN(item.expected_return_date)}
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                {/* 1-tap Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWrite && isTool && !isBorrowed && (
                      <button
                        type="button"
                        onClick={() => openActionModal(item, "BORROW")}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        Mượn đi CT
                      </button>
                    )}

                    {canWrite && isTool && isBorrowed && (
                      <button
                        type="button"
                        onClick={() => void handleReturnTool(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <ArrowDownLeft className="h-3.5 w-3.5" />
                        Đã trả kho
                      </button>
                    )}

                    {canWrite && !isTool && (
                      <>
                        <button
                          type="button"
                          onClick={() => openActionModal(item, "USE_CONSUMABLE")}
                          className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                        >
                          Xuất dùng CT
                        </button>
                        <button
                          type="button"
                          onClick={() => openActionModal(item, "RESTOCK")}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          + Nhập
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {isTool && (
                      <button
                        type="button"
                        onClick={() => setQrItem(item)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        title="In tem QR dán lên máy"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                      </button>
                    )}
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

      {/* Modal: Borrow / Use / Restock */}
      <Modal
        open={Boolean(actionItem)}
        onClose={() => setActionItem(null)}
        ariaLabel="Thao tác kho công cụ vật tư"
      >
        {actionItem && (
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-extrabold text-slate-900">
                {actionMode === "BORROW"
                  ? `Mượn máy đi công trình: ${actionItem.item_code}`
                  : actionMode === "RESTOCK"
                  ? `Nhập kho thêm: ${actionItem.item_name}`
                  : `Xuất dùng cho công trình: ${actionItem.item_name}`}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                📍 Vị trí: {actionItem.rack_location || "Kho xưởng"}
              </p>
            </div>
            <form onSubmit={handleConfirmAction} className="p-5 space-y-3.5">
              {actionMode !== "BORROW" && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Số lượng ({actionItem.unit}) *
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    step="any"
                    required
                    value={actionQty}
                    onChange={(e) => setActionQty(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold tabular-nums"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {actionMode === "BORROW"
                    ? "Người / Đội thi công cầm máy *"
                    : "Người nhận / thực hiện"}
                </label>
                <input
                  type="text"
                  required={actionMode === "BORROW"}
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder="VD: Anh Tùng (Đội thi công)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              {actionMode !== "RESTOCK" && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Dùng cho công trình / dự án
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="VD: Văn phòng CBRE Q1"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              )}

              {actionMode === "BORROW" && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ngày hẹn trả về kho
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ghi chú nhanh
                </label>
                <input
                  type="text"
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Tình trạng máy, số pin kèm theo..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActionItem(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {saving ? "Đang lưu..." : "Xác nhận"}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>

      {/* Modal: Add new Tool or Consumable */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        ariaLabel="Thêm vật tư phụ hoặc máy công cụ"
      >
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
            <h3 className="text-base font-extrabold text-slate-900">
              Thêm Vật tư phụ / Máy công cụ mới
            </h3>
          </div>
          <form onSubmit={handleAddItem} className="p-5 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Loại *
                </label>
                <select
                  value={newType}
                  onChange={(e) => {
                    const t = e.target.value as SupplyToolType;
                    setNewType(t);
                    setNewCategory(t === "TOOL" ? "Máy khoan / Cắt" : "Keo / Hóa chất");
                    setNewUnit(t === "TOOL" ? "bộ" : "chai");
                    setNewQty(t === "TOOL" ? 1 : 10);
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                >
                  <option value="CONSUMABLE">Vật tư phụ (Keo/Vít/Nhôm)</option>
                  <option value="TOOL">Máy công cụ (Mượn/Trả QR)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã quản lý *
                </label>
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder={newType === "TOOL" ? "TOOL-03" : "VT-SH3060"}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono uppercase font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tên vật tư / máy công cụ *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="VD: Máy cắt cầm tay Makita / Keo silicon..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Vị trí kệ / tủ *
                </label>
                <input
                  type="text"
                  required
                  value={newRack}
                  onChange={(e) => setNewRack(e.target.value)}
                  placeholder="VD: Tủ dụng cụ 1 - Ngăn C"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nhóm
                </label>
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tồn hiện tại
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={newQty}
                  onChange={(e) => setNewQty(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ĐVT
                </label>
                <input
                  type="text"
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Đơn giá (đ)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={newCost}
                  onChange={(e) => setNewCost(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {saving ? "Đang lưu..." : "Lưu vào Kho"}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Modal: Printable Tool QR Sticker */}
      <Modal
        open={Boolean(qrItem)}
        onClose={() => setQrItem(null)}
        ariaLabel="Tem QR Máy công cụ"
      >
        {qrItem && (
          <div className="w-full max-w-xs rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto p-5 text-center space-y-3">
            <div className="text-xs font-extrabold uppercase text-slate-500">
              Tem QR Định Danh Tài Sản CVN
            </div>
            <div className="inline-block p-2 border-2 border-slate-900 rounded-xl bg-white">
              <svg
                width="140"
                height="140"
                viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                shapeRendering="crispEdges"
              >
                <rect
                  x={-2}
                  y={-2}
                  width={qrMatrix.length + 4}
                  height={qrMatrix.length + 4}
                  fill="#ffffff"
                />
                {qrMatrix.map((row, r) =>
                  row.map((dark, c) =>
                    dark ? (
                      <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" />
                    ) : null
                  )
                )}
              </svg>
            </div>
            <div>
              <div className="text-base font-black text-slate-900">{qrItem.item_code}</div>
              <div className="text-xs font-bold text-slate-700">{qrItem.item_name}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                📍 {qrItem.rack_location || "Kho CVN 251 Hoàng Hữu Nam"}
              </div>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                In Tem
              </button>
              <button
                type="button"
                onClick={() => setQrItem(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Batch Print QR Labels for ALL Tools & Consumables */}
      <Modal
        open={batchQrOpen}
        onClose={() => setBatchQrOpen(false)}
        ariaLabel="In hàng loạt Tem QR Máy Công Cụ & Vật Tư Phụ"
      >
        <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
          <div className="no-print flex items-center justify-between px-5 py-3.5 bg-slate-900 text-white shrink-0">
            <div>
              <div className="text-sm font-extrabold">
                In bộ Tem QR dán lên toàn bộ Máy Công Cụ & Ngăn Kho Kín ({items.length} tem)
              </div>
              <div className="text-[11px] text-slate-300">
                Dán lên thân máy khoan, máy laser, khay keo BOND — quét QR bằng app để mượn/trả trong 3 giây!
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-2 text-xs font-black"
              >
                <Printer className="h-4 w-4" />
                In tất cả ({items.length} tem)
              </button>
              <button
                type="button"
                onClick={() => setBatchQrOpen(false)}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
          </div>
          <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-50">
            {items.map((it) => {
              const m = generateQrMatrix(it.item_code);
              const sz = m.length;
              return (
                <div
                  key={it.id}
                  className="rounded-xl border-2 border-slate-900 bg-white p-3 flex items-center gap-3 break-inside-avoid"
                >
                  <svg
                    viewBox={`0 0 ${sz} ${sz}`}
                    className="w-16 h-16 shrink-0"
                    shapeRendering="crispEdges"
                  >
                    <rect width={sz} height={sz} fill="#ffffff" />
                    {m.map((row, r) =>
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
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[10px] font-black uppercase text-indigo-700">
                      {it.item_type === "TOOL" ? "MÁY CÔNG CỤ CVN" : "VẬT TƯ PHỤ CVN"}
                    </div>
                    <div className="text-sm font-black font-mono text-slate-900">
                      {it.item_code}
                    </div>
                    <div className="text-xs font-bold text-slate-800 line-clamp-2">
                      {it.item_name}
                    </div>
                    <div className="text-[10px] font-bold text-slate-500">
                      📍 {it.rack_location || "Kho kín CVN"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
