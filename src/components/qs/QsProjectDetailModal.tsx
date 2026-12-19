"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  CreditCard,
  Download,
  Factory,
  FileUp,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import {
  calcBoqLineTotals,
  calcProjectFinancials,
  calcSheetsFromArea,
  exportBoqToCsv,
  STANDARD_PET_SHEET_AREA_M2,
} from "@/lib/qs/calculations";
import {
  buildBoqRowsFromCvnNorm,
  CVN_CORE_NORMS,
  CVN_PET_GRADES,
  evaluateMarginTrafficLight,
  type PetGradeCode,
} from "@/lib/qs/cvnNorms";
import { OrderPipelineStepper } from "@/components/orders/OrderPipelineStepper";
import { OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { QsPrintableQuoteModal } from "./QsPrintableQuoteModal";
import {
  QS_CATEGORY_LABELS,
  QS_PAYMENT_LABELS,
  QS_STATUS_BADGE_CLASSES,
  QS_STATUS_LABELS,
  formatDateVN,
  formatVnd,
  type AuditLogEntry,
  type PaymentStatus,
  type ProductionOrder,
  type QsBoqItem,
  type QsItemCategory,
  type QsPayment,
  type QsPaymentStatus,
  type QsProject,
  type QsProjectStatus,
} from "@/lib/types";

interface QsProjectDetailModalProps {
  project: QsProject | null; // null = tạo mới
  onClose: () => void;
}

interface BoqDraftRow {
  uid: string;
  item_name: string;
  category: QsItemCategory;
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  area_m2: number;
  waste_pct: number;
  estimated_sheets: number;
  unit: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  note: string;
}

type DetailTab = "BOQ" | "DISPATCH" | "VARIANCE" | "PAYMENTS";

function generateQuoteCode(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(100 + Math.random() * 900));
  return `BG-${yy}${mm}-${rand}`;
}

function getDefaultDeliveryDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 5);
  return d.toISOString().slice(0, 10);
}

export function QsProjectDetailModal({
  project,
  onClose,
}: QsProjectDetailModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const {
    currentProfile,
    inventory,
    orders,
    qsBoqItems,
    qsPayments,
    refreshAll,
    upsertOrderLocal,
  } = useWorkspace();
  const { showToast } = useToast();

  const canEditQs =
    currentProfile.role === "QS" || currentProfile.role === "MANAGER";
  const canEditFinance =
    currentProfile.role === "QS" ||
    currentProfile.role === "MANAGER" ||
    currentProfile.role === "ACCOUNTANT";

  const [activeProjectId, setActiveProjectId] = useState<string | null>(
    project?.id ?? null
  );
  const [tab, setTab] = useState<DetailTab>("BOQ");
  const [printOpen, setPrintOpen] = useState(false);

  // Project fields
  const [quoteCode, setQuoteCode] = useState(
    project?.quote_code ?? generateQuoteCode()
  );
  const [projectName, setProjectName] = useState(project?.project_name ?? "");
  const [customerName, setCustomerName] = useState(project?.customer_name ?? "");
  const [customerPhone, setCustomerPhone] = useState(
    project?.customer_phone ?? ""
  );
  const [siteAddress, setSiteAddress] = useState(project?.site_address ?? "");
  const [contractCode, setContractCode] = useState(project?.contract_code ?? "");
  const [status, setStatus] = useState<QsProjectStatus>(
    project?.status ?? "DRAFT"
  );
  const [sheetAreaM2, setSheetAreaM2] = useState<number>(
    project?.sheet_area_m2 ?? STANDARD_PET_SHEET_AREA_M2
  );
  const [defaultWastePct, setDefaultWastePct] = useState<number>(
    project?.default_waste_pct ?? 10
  );
  const [vatPct, setVatPct] = useState<number>(project?.vat_pct ?? 8);
  const [discountAmount, setDiscountAmount] = useState<number>(
    project?.discount_amount ?? 0
  );
  const [expectedDelivery, setExpectedDelivery] = useState(
    project?.expected_delivery_date ?? getDefaultDeliveryDate()
  );
  const [notes, setNotes] = useState(project?.notes ?? "");

  // BOQ Rows
  const [rows, setRows] = useState<BoqDraftRow[]>(() => {
    if (!project) {
      return [
        {
          uid: "init-1",
          item_name: "Tấm tiêu âm Polyester Fiber (PET)",
          category: "PET_PANEL",
          pet_code: inventory[0]?.pet_code || "BS010",
          color_name: inventory[0]?.color_name || "",
          thickness_mm: inventory[0]?.thickness_mm || 9,
          area_m2: 20,
          waste_pct: 10,
          estimated_sheets: calcSheetsFromArea(20, 10, STANDARD_PET_SHEET_AREA_M2),
          unit: "tấm",
          quantity: calcSheetsFromArea(20, 10, STANDARD_PET_SHEET_AREA_M2),
          unit_cost: 450000,
          unit_price: 750000,
          note: "",
        },
      ];
    }
    const existing = qsBoqItems.filter((i) => i.project_id === project.id);
    return existing.map((i, idx) => ({
      uid: i.id || `row-${idx}`,
      item_name: i.item_name,
      category: i.category,
      pet_code: i.pet_code || "",
      color_name: i.color_name || "",
      thickness_mm: i.thickness_mm || 9,
      area_m2: Number(i.area_m2 || 0),
      waste_pct: Number(i.waste_pct || 0),
      estimated_sheets: Number(i.estimated_sheets || 0),
      unit: i.unit || "tấm",
      quantity: Number(i.quantity || 0),
      unit_cost: Number(i.unit_cost || 0),
      unit_price: Number(i.unit_price || 0),
      note: i.note || "",
    }));
  });

  // AI Takeoff state
  const [aiText, setAiText] = useState("");
  const [aiFileBase64, setAiFileBase64] = useState<string | null>(null);
  const [aiFileMime, setAiFileMime] = useState("application/pdf");
  const [aiFileName, setAiFileName] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);

  // Dispatch to Production state
  const [dispatchDueDate, setDispatchDueDate] = useState(
    project?.expected_delivery_date ?? getDefaultDeliveryDate()
  );
  const [dispatchCadLink, setDispatchCadLink] = useState("");
  const [dispatching, setDispatching] = useState(false);

  // Payments state
  const [newMilestone, setNewMilestone] = useState("Đợt 1 - Tạm ứng 40%");
  const [newPlannedAmt, setNewPlannedAmt] = useState<number>(0);
  const [newDueDate, setNewDueDate] = useState(getDefaultDeliveryDate());
  const [saving, setSaving] = useState(false);

  // CVN Official Norm Quick Builder (V01..T14 + Grade A/B/C)
  const [presetNormCode, setPresetNormCode] = useState("V05");
  const [presetGrade, setPresetGrade] = useState<PetGradeCode>("MAT-B");
  const [presetPetCode, setPresetPetCode] = useState(
    inventory[0]?.pet_code || "BS010"
  );
  const [presetArea, setPresetArea] = useState<number>(20);
  const [presetIncludeInstall, setPresetIncludeInstall] = useState(true);

  const handleApplyCvnNormPreset = () => {
    const generated = buildBoqRowsFromCvnNorm({
      normCode: presetNormCode,
      petCode: presetPetCode,
      thicknessMm: 9,
      grade: presetGrade,
      areaM2: presetArea,
      includeInstall: presetIncludeInstall,
      targetMarginPct: 35,
    });
    setRows((prev) => [
      ...prev,
      ...generated.map((g, idx) => ({
        ...g,
        uid: `cvn-${Date.now()}-${idx}`,
      })),
    ]);
    showToast({
      type: "success",
      title: `Đã thêm bộ định mức CVN [${presetNormCode}] (${presetArea}m²)`,
      description: `Tự động tính tấm ${presetGrade}, CNC và nhân công theo biên lãi mục tiêu 35%.`,
    });
  };

  const linkedOrders = useMemo(
    () =>
      activeProjectId
        ? orders.filter((o) => o.qs_project_id === activeProjectId)
        : [],
    [orders, activeProjectId]
  );

  const projectPayments = useMemo(
    () =>
      activeProjectId
        ? qsPayments.filter((p) => p.project_id === activeProjectId)
        : [],
    [qsPayments, activeProjectId]
  );

  const syntheticProject: QsProject = useMemo(
    () => ({
      id: activeProjectId || "draft",
      quote_code: quoteCode.toUpperCase(),
      project_name: projectName,
      customer_name: customerName,
      customer_phone: customerPhone,
      site_address: siteAddress,
      contract_code: contractCode,
      status,
      sheet_area_m2: sheetAreaM2,
      default_waste_pct: defaultWastePct,
      vat_pct: vatPct,
      discount_amount: discountAmount,
      total_cost_estimate: 0,
      total_revenue_before_vat: 0,
      total_revenue_after_vat: 0,
      expected_delivery_date: expectedDelivery || null,
      notes,
      created_by: project?.created_by ?? currentProfile.id,
      approved_by: project?.approved_by ?? null,
      approved_at: project?.approved_at ?? null,
      created_at: project?.created_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
    [
      activeProjectId,
      quoteCode,
      projectName,
      customerName,
      customerPhone,
      siteAddress,
      contractCode,
      status,
      sheetAreaM2,
      defaultWastePct,
      vatPct,
      discountAmount,
      expectedDelivery,
      notes,
      project,
      currentProfile.id,
    ]
  );

  const financials = useMemo(
    () =>
      calcProjectFinancials(
        syntheticProject,
        rows,
        linkedOrders,
        projectPayments
      ),
    [syntheticProject, rows, linkedOrders, projectPayments]
  );

  const updateRow = (uid: string, patch: Partial<BoqDraftRow>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const next = { ...r, ...patch };
        // Tự quy đổi diện tích -> số tấm khi sửa m2 hoặc % hao hụt ở dòng PET_PANEL
        if (
          next.category === "PET_PANEL" &&
          ("area_m2" in patch || "waste_pct" in patch)
        ) {
          const sheets = calcSheetsFromArea(
            next.area_m2,
            next.waste_pct,
            sheetAreaM2
          );
          next.estimated_sheets = sheets;
          if (next.unit === "tấm") {
            next.quantity = sheets;
          }
        }
        return next;
      })
    );
  };

  const addRow = (category: QsItemCategory = "PET_PANEL") => {
    setRows((prev) => [
      ...prev,
      {
        uid: `row-${Date.now()}-${prev.length}`,
        item_name:
          category === "PET_PANEL"
            ? "Tấm tiêu âm PET"
            : category === "CNC_SERVICE"
            ? "Gia công cắt CNC tạo hình"
            : category === "INSTALLATION"
            ? "Thi công lắp đặt hoàn thiện"
            : "Phụ kiện keo / nẹp / khung",
        category,
        pet_code: category === "PET_PANEL" ? inventory[0]?.pet_code || "BS010" : "",
        color_name: "",
        thickness_mm: 9,
        area_m2: category === "PET_PANEL" ? 10 : 0,
        waste_pct: category === "PET_PANEL" ? defaultWastePct : 0,
        estimated_sheets:
          category === "PET_PANEL"
            ? calcSheetsFromArea(10, defaultWastePct, sheetAreaM2)
            : 0,
        unit: category === "PET_PANEL" ? "tấm" : category === "ACCESSORY" ? "bộ" : "m²",
        quantity:
          category === "PET_PANEL"
            ? calcSheetsFromArea(10, defaultWastePct, sheetAreaM2)
            : 1,
        unit_cost: category === "PET_PANEL" ? 450000 : 50000,
        unit_price: category === "PET_PANEL" ? 750000 : 100000,
        note: "",
      },
    ]);
  };

  const handleSelectAiFile = (file: File | null) => {
    if (!file) {
      setAiFileBase64(null);
      setAiFileName("");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast({
        type: "warning",
        title: "File vượt quá 10MB",
      });
      return;
    }
    setAiFileName(file.name);
    setAiFileMime(
      file.type ||
        (file.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : "image/jpeg")
    );
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      setAiFileBase64(res.includes(",") ? res.split(",")[1] : res);
    };
    reader.readAsDataURL(file);
  };

  const handleAiTakeoff = async () => {
    if (!aiText.trim() && !aiFileBase64) {
      showToast({
        type: "warning",
        title: "Chưa có dữ liệu đầu vào",
        description: "Dán tin nhắn yêu cầu hoặc nạp file PDF / Ảnh bản vẽ.",
      });
      return;
    }
    setAiLoading(true);
    try {
      const res = await fetch("/api/ai/parse-qs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: aiText.trim(),
          fileBase64: aiFileBase64,
          fileMimeType: aiFileMime,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          project_name: string;
          customer_name: string;
          customer_phone: string;
          site_address: string;
          contract_code: string;
          notes: string;
          ai_summary: string;
          items: Array<Omit<BoqDraftRow, "uid">>;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "Không thể bóc tách BOQ.");
      }

      const d = json.data;
      if (d.project_name) setProjectName(d.project_name);
      if (d.customer_name) setCustomerName(d.customer_name);
      if (d.customer_phone) setCustomerPhone(d.customer_phone);
      if (d.site_address) setSiteAddress(d.site_address);
      if (d.contract_code) setContractCode(d.contract_code);
      if (d.notes) setNotes(d.notes);
      if (d.items.length > 0) {
        setRows(
          d.items.map((it, idx) => ({
            ...it,
            uid: `ai-${Date.now()}-${idx}`,
          }))
        );
      }
      setAiSummary(d.ai_summary);
      showToast({
        type: "success",
        title: "AI đã bóc tách xong BOQ",
        description: d.ai_summary,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "AI bóc tách thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveProject = async (): Promise<string | null> => {
    if (!quoteCode.trim() || !projectName.trim() || !customerName.trim()) {
      showToast({
        type: "warning",
        title: "Thiếu thông tin bắt buộc",
        description: "Vui lòng nhập Mã báo giá, Tên dự án và Tên khách hàng.",
      });
      return null;
    }

    setSaving(true);
    try {
      const payload = {
        quote_code: quoteCode.trim().toUpperCase(),
        project_name: projectName.trim(),
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        site_address: siteAddress.trim(),
        contract_code: contractCode.trim(),
        status,
        sheet_area_m2: sheetAreaM2,
        default_waste_pct: defaultWastePct,
        vat_pct: vatPct,
        discount_amount: discountAmount,
        total_cost_estimate: financials.totalCostEstimate,
        total_revenue_before_vat: financials.revenueBeforeVat,
        total_revenue_after_vat: financials.revenueAfterVat,
        expected_delivery_date: expectedDelivery || null,
        notes: notes.trim(),
      };

      let savedId = activeProjectId;

      if (savedId) {
        const { error } = await supabase
          .from("qs_projects")
          .update(payload)
          .eq("id", savedId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("qs_projects")
          .insert({ ...payload, created_by: currentProfile.id })
          .select("id")
          .single();
        if (error) throw error;
        savedId = data.id as string;
        setActiveProjectId(savedId);

        // Tạo sẵn 3 đợt thanh toán chuẩn khi lập dự án mới
        const total = financials.revenueAfterVat;
        if (total > 0) {
          await supabase.from("qs_payments").insert([
            {
              project_id: savedId,
              milestone_name: "Đợt 1 - Tạm ứng sản xuất (40%)",
              planned_amount: Math.round(total * 0.4),
              paid_amount: 0,
              status: "PENDING",
            },
            {
              project_id: savedId,
              milestone_name: "Đợt 2 - Giao hàng tại công trình (40%)",
              planned_amount: Math.round(total * 0.4),
              paid_amount: 0,
              status: "PENDING",
            },
            {
              project_id: savedId,
              milestone_name: "Đợt 3 - Nghiệm thu & Quyết toán (20%)",
              planned_amount: total - Math.round(total * 0.4) * 2,
              paid_amount: 0,
              status: "PENDING",
            },
          ]);
        }
      }

      // Replace BOQ items cleanly
      await supabase.from("qs_boq_items").delete().eq("project_id", savedId);
      if (rows.length > 0) {
        const boqPayload = rows.map((r, idx) => ({
          project_id: savedId,
          sort_order: idx,
          item_name: r.item_name.trim() || "Hạng mục",
          category: r.category,
          pet_code: r.pet_code.trim().toUpperCase(),
          color_name: r.color_name.trim(),
          thickness_mm: r.thickness_mm || 9,
          area_m2: Number(r.area_m2 || 0),
          waste_pct: Number(r.waste_pct || 0),
          estimated_sheets: Math.max(0, Math.round(Number(r.estimated_sheets || 0))),
          unit: r.unit.trim() || "tấm",
          quantity: Number(r.quantity || 0),
          unit_cost: Math.round(Number(r.unit_cost || 0)),
          unit_price: Math.round(Number(r.unit_price || 0)),
          note: r.note.trim(),
        }));
        const { error: boqErr } = await supabase
          .from("qs_boq_items")
          .insert(boqPayload);
        if (boqErr) throw boqErr;
      }

      await refreshAll();
      showToast({
        type: "success",
        title: `Đã lưu Dự án & BOQ ${quoteCode.toUpperCase()}`,
      });
      return savedId;
    } catch (err) {
      showToast({
        type: "error",
        title: "Lưu dự án QS thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Aggregate PET panels for 1-click Dispatch to Production
  const dispatchCandidates = useMemo(() => {
    const map: Record<
      string,
      { pet_code: string; thickness_mm: number; color_name: string; sheets: number }
    > = {};
    for (const r of rows) {
      if (r.category !== "PET_PANEL") continue;
      const code = (r.pet_code || "").trim().toUpperCase();
      if (!code) continue;
      const thick = Number(r.thickness_mm || 9);
      const sheets = Math.max(1, Math.round(Number(r.estimated_sheets || r.quantity || 1)));
      const key = `${code}::${thick}`;
      if (!map[key]) {
        map[key] = {
          pet_code: code,
          thickness_mm: thick,
          color_name: r.color_name,
          sheets: 0,
        };
      }
      map[key].sheets += sheets;
    }
    return Object.values(map);
  }, [rows]);

  const handleDispatchToWorkshop = async () => {
    if (dispatchCandidates.length === 0) {
      showToast({
        type: "warning",
        title: "BOQ chưa có dòng Tấm PET nào",
        description: "Thêm ít nhất 1 dòng loại Tấm tiêu âm PET có Mã PET trước khi phát lệnh.",
      });
      return;
    }

    setDispatching(true);
    try {
      const savedId = activeProjectId ?? (await handleSaveProject());
      if (!savedId) return;

      const baseOrderCode = `LSX-${quoteCode
        .trim()
        .toUpperCase()
        .replace(/^BG-/, "")}`;

      const inferredPayment: PaymentStatus =
        financials.paidPct >= 99
          ? "PAID"
          : financials.totalPaid > 0
          ? "DEPOSIT_PAID"
          : "UNPAID";

      const nowIso = new Date().toISOString();
      const existingCount = linkedOrders.length;

      const ordersPayload = dispatchCandidates.map((c, idx) => {
        const suffix =
          dispatchCandidates.length === 1 && existingCount === 0
            ? ""
            : `-${existingCount + idx + 1}`;
        const code = `${baseOrderCode}${suffix}`;
        const logEntry: AuditLogEntry = {
          actor_id: currentProfile.id,
          actor_name: currentProfile.full_name,
          actor_role: currentProfile.role,
          action: `Phát lệnh sản xuất tự động từ hồ sơ QS ${quoteCode.toUpperCase()}`,
          note: c.color_name ? `Màu: ${c.color_name}` : undefined,
          at: nowIso,
        };

        return {
          order_code: code,
          project_name: `${customerName.trim()} — ${projectName.trim()}`,
          contract_code: contractCode.trim() || quoteCode.trim().toUpperCase(),
          payment_status: inferredPayment,
          qs_project_id: savedId,
          pet_code: c.pet_code,
          thickness_mm: c.thickness_mm,
          planned_sheets: c.sheets,
          due_date: dispatchDueDate || getDefaultDeliveryDate(),
          cad_link: dispatchCadLink.trim() || null,
          notes:
            `Phát tự động từ QS (${quoteCode.toUpperCase()})` +
            (notes.trim() ? ` | ${notes.trim()}` : ""),
          status: "PENDING_ACCOUNTANT",
          created_by: currentProfile.id,
          audit_logs: [logEntry],
        };
      });

      const { data, error } = await supabase
        .from("production_orders")
        .insert(ordersPayload)
        .select("*");

      if (error) throw error;
      if (Array.isArray(data)) {
        for (const o of data) {
          upsertOrderLocal(o as ProductionOrder);
        }
      }

      // Chuyển trạng thái dự án QS sang IN_PRODUCTION
      await supabase
        .from("qs_projects")
        .update({ status: "IN_PRODUCTION" })
        .eq("id", savedId);
      setStatus("IN_PRODUCTION");

      const totalSheets = dispatchCandidates.reduce((s, c) => s + c.sheets, 0);
      void notifyTelegram({
        event: "ORDER_CREATED",
        orderCode: ordersPayload.map((o) => o.order_code).join(", "),
        projectName: `${customerName.trim()} — ${projectName.trim()}`,
        petCode: dispatchCandidates.map((c) => c.pet_code).join(", "),
        thicknessMm: dispatchCandidates[0].thickness_mm,
        plannedSheets: totalSheets,
        actorName: currentProfile.full_name,
        note: `Phát lệnh 1 chạm từ QS (${quoteCode.toUpperCase()})`,
      });

      await refreshAll();
      showToast({
        type: "success",
        title: `Đã phát ${ordersPayload.length} lệnh sản xuất sang Kế toán!`,
        description: `Tổng ${totalSheets} tấm PET — chuông báo đã gửi sang Kế toán duyệt xuất kho.`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Phát lệnh sản xuất thất bại",
        description: err instanceof Error ? err.message : "Kiểm tra lại mã đơn không bị trùng.",
      });
    } finally {
      setDispatching(false);
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const savedId = activeProjectId ?? (await handleSaveProject());
    if (!savedId || !newMilestone.trim()) return;

    const { error } = await supabase.from("qs_payments").insert({
      project_id: savedId,
      milestone_name: newMilestone.trim(),
      planned_amount: Math.max(0, Math.round(newPlannedAmt)),
      paid_amount: 0,
      due_date: newDueDate || null,
      status: "PENDING",
      recorded_by: currentProfile.id,
    });

    if (error) {
      showToast({
        type: "error",
        title: "Không thêm được đợt thanh toán",
        description: error.message,
      });
      return;
    }

    setNewMilestone("");
    setNewPlannedAmt(0);
    await refreshAll();
    showToast({ type: "success", title: "Đã thêm đợt thanh toán" });
  };

  const handleMarkPaymentPaid = async (pay: QsPayment, fullPaid: boolean) => {
    const nextPaid = fullPaid ? pay.planned_amount : 0;
    const nextStatus: QsPaymentStatus = fullPaid ? "PAID" : "PENDING";
    const { error } = await supabase
      .from("qs_payments")
      .update({
        paid_amount: nextPaid,
        status: nextStatus,
        paid_at: fullPaid ? new Date().toISOString() : null,
        recorded_by: currentProfile.id,
      })
      .eq("id", pay.id);

    if (error) {
      showToast({ type: "error", title: "Cập nhật thất bại", description: error.message });
      return;
    }
    await refreshAll();
    showToast({
      type: "success",
      title: fullPaid
        ? `Đã xác nhận thu ${formatVnd(pay.planned_amount)}`
        : "Đã chuyển về Chưa thu",
    });
  };

  const handleSettleProject = async () => {
    if (!activeProjectId) return;
    await supabase
      .from("qs_projects")
      .update({ status: "SETTLED" })
      .eq("id", activeProjectId);
    setStatus("SETTLED");
    await refreshAll();
    showToast({
      type: "success",
      title: `Đã chốt quyết toán dự án ${quoteCode.toUpperCase()}`,
    });
  };

  const boqAsTyped: QsBoqItem[] = rows.map((r, idx) => ({
    ...r,
    id: r.uid,
    project_id: activeProjectId || "draft",
    sort_order: idx,
  }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-white shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                {activeProjectId ? `${quoteCode.toUpperCase()} — ${projectName || "Hồ sơ QS"}` : "Tạo Hồ Sơ Dự Án & Bóc Tách QS Mới"}
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${QS_STATUS_BADGE_CLASSES[status]}`}
              >
                {QS_STATUS_LABELS[status]}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Khổ chuẩn PET 1200×2400mm ({sheetAreaM2}m²/tấm) • Liên thông 1 chạm sang Lệnh SX & Đối chiếu Lãi/Lỗ thực tế
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-800"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 4 Focused Tabs */}
        <div className="flex items-center gap-1 px-5 pt-2.5 border-b border-slate-200 bg-slate-50/70 overflow-x-auto shrink-0">
          {(
            [
              ["BOQ", "1. Bóc tách BOQ & Báo giá", Calculator],
              ["DISPATCH", `2. Phát Lệnh SX (${linkedOrders.length})`, Factory],
              ["VARIANCE", "3. Đối chiếu Lãi/Lỗ thực tế", TrendingUp],
              ["PAYMENTS", `4. Công nợ & Quyết toán (${financials.paidPct}%)`, CreditCard],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 whitespace-nowrap transition-colors ${
                tab === key
                  ? "border-slate-900 text-slate-900 bg-white rounded-t-xl"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* TAB 1: BOQ & QUOTATION */}
          {tab === "BOQ" && (
            <>
              {/* AI Auto-Takeoff */}
              {canEditQs && (
                <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    AI QS Bóc tách tự động từ yêu cầu Zalo / PDF bản vẽ / Ảnh bảng khối lượng
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={aiText}
                      onChange={(e) => setAiText(e.target.value)}
                      placeholder="VD: Phòng họp anh Nam 35m2 tấm BS010 dày 9mm + 18m2 BS003 12mm, cắt CNC vát cạnh và thi công lắp đặt..."
                      className="flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <label className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 cursor-pointer hover:bg-indigo-50 shrink-0">
                      <FileUp className="h-3.5 w-3.5" />
                      {aiFileName ? aiFileName.slice(0, 18) : "PDF / Ảnh"}
                      <input
                        type="file"
                        accept="application/pdf,image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleSelectAiFile(e.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void handleAiTakeoff()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-600 disabled:opacity-50 shrink-0"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {aiLoading ? "AI đang tính..." : "Bóc tách AI"}
                    </button>
                  </div>
                  {aiSummary && (
                    <div className="text-xs font-semibold text-emerald-700">
                      ✓ {aiSummary}
                    </div>
                  )}
                </div>
              )}

              {/* Project Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Mã báo giá (*)
                  </label>
                  <input
                    type="text"
                    disabled={!canEditQs}
                    value={quoteCode}
                    onChange={(e) => setQuoteCode(e.target.value.toUpperCase())}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold uppercase text-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Tên công trình / Dự án (*)
                  </label>
                  <input
                    type="text"
                    disabled={!canEditQs}
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="VD: Tiêu âm phòng họp Văn phòng Trường An"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Trạng thái hồ sơ
                  </label>
                  <select
                    disabled={!canEditQs}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as QsProjectStatus)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold bg-white disabled:bg-slate-50"
                  >
                    {(Object.keys(QS_STATUS_LABELS) as QsProjectStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {QS_STATUS_LABELS[k]}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Khách hàng (*)
                  </label>
                  <input
                    type="text"
                    disabled={!canEditQs}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="VD: Công ty Trường An"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Số điện thoại
                  </label>
                  <input
                    type="text"
                    disabled={!canEditQs}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="09xx..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Số Hợp đồng / PO
                  </label>
                  <input
                    type="text"
                    disabled={!canEditQs}
                    value={contractCode}
                    onChange={(e) => setContractCode(e.target.value)}
                    placeholder="VD: HD-2026/1014"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Ngày dự kiến giao
                  </label>
                  <input
                    type="date"
                    disabled={!canEditQs}
                    value={expectedDelivery}
                    onChange={(e) => setExpectedDelivery(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* CVN Official Norm Preset Bar */}
              {canEditQs && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      ⚡ Tính nhanh theo Bộ Định Mức CVN Acoustics (V01..T14 • Grade A/B/C • Biên 35%)
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={presetIncludeInstall}
                        onChange={(e) => setPresetIncludeInstall(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Gồm thi công & phụ kiện
                    </label>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                    <select
                      value={presetNormCode}
                      onChange={(e) => setPresetNormCode(e.target.value)}
                      className="col-span-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-800"
                    >
                      {CVN_CORE_NORMS.map((n) => (
                        <option key={n.code} value={n.code}>
                          {n.code} — {n.name} (K={n.kFactor}, HH {n.wastePct}%)
                        </option>
                      ))}
                    </select>
                    <select
                      value={presetGrade}
                      onChange={(e) =>
                        setPresetGrade(e.target.value as PetGradeCode)
                      }
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
                    >
                      {(Object.keys(CVN_PET_GRADES) as PetGradeCode[]).map(
                        (g) => (
                          <option key={g} value={g}>
                            {CVN_PET_GRADES[g].label}
                          </option>
                        )
                      )}
                    </select>
                    <input
                      type="text"
                      value={presetPetCode}
                      onChange={(e) =>
                        setPresetPetCode(e.target.value.toUpperCase())
                      }
                      placeholder="Mã PET (BS010)"
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold uppercase"
                    />
                    <input
                      type="number"
                      min={1}
                      step="0.5"
                      value={presetArea}
                      onChange={(e) => setPresetArea(Number(e.target.value))}
                      placeholder="m²"
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-right tabular-nums"
                      title="Diện tích m²"
                    />
                    <button
                      type="button"
                      onClick={handleApplyCvnNormPreset}
                      className="rounded-xl bg-slate-900 hover:bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors"
                    >
                      + Áp định mức
                    </button>
                  </div>
                </div>
              )}

              {/* BOQ Spreadsheet */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Bảng bóc tách khối lượng BOQ ({rows.length} hạng mục • Tổng {financials.estimatedTotalSheets} tấm PET)
                  </div>
                  {canEditQs && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => addRow("PET_PANEL")}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tấm PET
                      </button>
                      <button
                        type="button"
                        onClick={() => addRow("CNC_SERVICE")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        + Cắt CNC
                      </button>
                      <button
                        type="button"
                        onClick={() => addRow("INSTALLATION")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        + Thi công
                      </button>
                      <button
                        type="button"
                        onClick={() => addRow("ACCESSORY")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        + Phụ kiện
                      </button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-left font-bold uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2.5 min-w-[180px]">Hạng mục & Loại</th>
                        <th className="px-2 py-2.5 min-w-[105px]">Mã PET / Dày</th>
                        <th className="px-2 py-2.5 w-20 text-right">DT (m²)</th>
                        <th className="px-2 py-2.5 w-16 text-right">HH %</th>
                        <th className="px-2 py-2.5 w-20 text-right">Số tấm</th>
                        <th className="px-2 py-2.5 w-20 text-right">SL / ĐVT</th>
                        <th className="px-2 py-2.5 min-w-[105px] text-right">Đơn giá vốn</th>
                        <th className="px-2 py-2.5 min-w-[105px] text-right">Đơn giá bán</th>
                        <th className="px-2.5 py-2.5 min-w-[110px] text-right">Thành tiền</th>
                        {canEditQs && <th className="px-2 py-2.5 w-8" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {rows.map((r) => {
                        const { linePrice } = calcBoqLineTotals(r);
                        const isPet = r.category === "PET_PANEL";
                        return (
                          <tr key={r.uid} className="hover:bg-slate-50/70">
                            <td className="px-2.5 py-2 space-y-1">
                              <input
                                type="text"
                                disabled={!canEditQs}
                                value={r.item_name}
                                onChange={(e) =>
                                  updateRow(r.uid, { item_name: e.target.value })
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900"
                              />
                              <select
                                disabled={!canEditQs}
                                value={r.category}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    category: e.target.value as QsItemCategory,
                                  })
                                }
                                className="w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {(
                                  Object.keys(QS_CATEGORY_LABELS) as QsItemCategory[]
                                ).map((c) => (
                                  <option key={c} value={c}>
                                    {QS_CATEGORY_LABELS[c]}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="px-2 py-2 space-y-1">
                              {isPet ? (
                                <>
                                  <input
                                    type="text"
                                    disabled={!canEditQs}
                                    value={r.pet_code}
                                    onChange={(e) =>
                                      updateRow(r.uid, {
                                        pet_code: e.target.value.toUpperCase(),
                                      })
                                    }
                                    placeholder="BS010"
                                    className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold uppercase"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    disabled={!canEditQs}
                                    value={r.thickness_mm}
                                    onChange={(e) =>
                                      updateRow(r.uid, {
                                        thickness_mm: Number(e.target.value),
                                      })
                                    }
                                    className="w-full rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600"
                                    title="Độ dày (mm)"
                                  />
                                </>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            <td className="px-2 py-2">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                disabled={!canEditQs}
                                value={r.area_m2}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    area_m2: Number(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 px-1.5 py-1 text-right tabular-nums"
                              />
                            </td>

                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min={0}
                                max={50}
                                disabled={!canEditQs || !isPet}
                                value={r.waste_pct}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    waste_pct: Number(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 px-1.5 py-1 text-right tabular-nums disabled:bg-slate-50"
                              />
                            </td>

                            <td className="px-2 py-2">
                              {isPet ? (
                                <input
                                  type="number"
                                  min={0}
                                  disabled={!canEditQs}
                                  value={r.estimated_sheets}
                                  onChange={(e) => {
                                    const s = Math.max(0, Number(e.target.value));
                                    updateRow(r.uid, {
                                      estimated_sheets: s,
                                      ...(r.unit === "tấm" ? { quantity: s } : {}),
                                    });
                                  }}
                                  className="w-full rounded-lg border border-indigo-200 bg-indigo-50/40 px-1.5 py-1 text-right font-extrabold text-indigo-700 tabular-nums"
                                />
                              ) : (
                                <span className="block text-right text-slate-400">—</span>
                              )}
                            </td>

                            <td className="px-2 py-2 space-y-1">
                              <input
                                type="number"
                                step="0.1"
                                min={0}
                                disabled={!canEditQs}
                                value={r.quantity}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    quantity: Number(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 px-1.5 py-1 text-right font-bold tabular-nums"
                              />
                              <input
                                type="text"
                                disabled={!canEditQs}
                                value={r.unit}
                                onChange={(e) =>
                                  updateRow(r.uid, { unit: e.target.value })
                                }
                                className="w-full rounded-md border border-slate-200 px-1.5 py-0.5 text-center text-[11px] text-slate-500"
                              />
                            </td>

                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min={0}
                                step={10000}
                                disabled={!canEditQs}
                                value={r.unit_cost}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    unit_cost: Number(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right tabular-nums text-slate-600"
                              />
                            </td>

                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min={0}
                                step={10000}
                                disabled={!canEditQs}
                                value={r.unit_price}
                                onChange={(e) =>
                                  updateRow(r.uid, {
                                    unit_price: Number(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right tabular-nums font-bold text-slate-900"
                              />
                            </td>

                            <td className="px-2.5 py-2 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatVnd(linePrice)}
                            </td>

                            {canEditQs && (
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRows((prev) =>
                                      prev.filter((x) => x.uid !== r.uid)
                                    )
                                  }
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial Summary Bar */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      Khổ tấm (m²)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={!canEditQs}
                      value={sheetAreaM2}
                      onChange={(e) =>
                        setSheetAreaM2(Number(e.target.value) || 2.88)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      VAT (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!canEditQs}
                      value={vatPct}
                      onChange={(e) => setVatPct(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      Chiết khấu (VNĐ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={50000}
                      disabled={!canEditQs}
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="text"
                      disabled={!canEditQs}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ghi chú báo giá / điều khoản giao hàng..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 text-xs sm:text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Tổng giá vốn dự toán:</span>
                    <span className="font-bold tabular-nums text-slate-800">
                      {formatVnd(financials.totalCostEstimate)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Giá trị trước VAT (sau chiết khấu):</span>
                    <span className="font-bold tabular-nums text-slate-900">
                      {formatVnd(financials.revenueBeforeVat)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 gap-2">
                    <span>Lợi nhuận gộp dự kiến:</span>
                    <div className="flex items-center gap-2">
                      {(() => {
                        const tl = evaluateMarginTrafficLight(
                          financials.expectedMarginPct
                        );
                        return (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${tl.badgeClass}`}
                          >
                            {tl.label}
                          </span>
                        );
                      })()}
                      <span
                        className={`font-extrabold tabular-nums ${
                          financials.expectedMarginPct >= 20
                            ? "text-emerald-700"
                            : "text-rose-600"
                        }`}
                      >
                        {formatVnd(financials.expectedProfit)} (
                        {financials.expectedMarginPct}%)
                      </span>
                    </div>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-black text-slate-900">
                    <span>Tổng Hợp đồng (gồm VAT {vatPct}%):</span>
                    <span className="tabular-nums">
                      {formatVnd(financials.revenueAfterVat)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: 1-CLICK DISPATCH TO PRODUCTION */}
          {tab === "DISPATCH" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Chuyển thẳng khối lượng Tấm PET từ QS → Lệnh Sản Xuất (1 chạm)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hệ thống tự gộp đúng số tấm theo từng mã màu trong BOQ, gắn liên kết công trình và gửi thẳng sang Kế toán duyệt xuất kho.
                  </p>
                </div>

                {dispatchCandidates.length === 0 ? (
                  <p className="text-sm text-amber-700 font-semibold">
                    BOQ hiện chưa có dòng &ldquo;Tấm tiêu âm PET&rdquo; nào có Mã PET. Hãy quay lại Tab 1 bổ sung.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {dispatchCandidates.map((c) => {
                      const inv = inventory.find(
                        (i) =>
                          i.pet_code === c.pet_code &&
                          i.thickness_mm === c.thickness_mm
                      );
                      const ok = inv && inv.stock_sheets >= c.sheets;
                      return (
                        <div
                          key={`${c.pet_code}-${c.thickness_mm}`}
                          className="px-4 py-3 flex items-center justify-between text-sm"
                        >
                          <div>
                            <span className="font-extrabold text-slate-900">
                              {c.pet_code} ({c.thickness_mm}mm)
                            </span>
                            {c.color_name && (
                              <span className="text-slate-500 ml-1.5">
                                — {c.color_name}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-extrabold text-blue-700 tabular-nums">
                              {c.sheets} tấm
                            </span>
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                                ok
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              {inv
                                ? `Kho còn ${inv.stock_sheets}`
                                : "Chưa có mã trong kho"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {canEditQs && dispatchCandidates.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        Hạn giao hàng (*)
                      </label>
                      <input
                        type="date"
                        value={dispatchDueDate}
                        onChange={(e) => setDispatchDueDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                        Link File CAD / DXF FINAL (tùy chọn)
                      </label>
                      <input
                        type="url"
                        value={dispatchCadLink}
                        onChange={(e) => setDispatchCadLink(e.target.value)}
                        placeholder="https://drive.google.com/..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => void handleDispatchToWorkshop()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm disabled:opacity-50 transition-colors"
                    >
                      <Factory className="h-4 w-4" />
                      {dispatching
                        ? "Đang phát lệnh..."
                        : `Phát ${dispatchCandidates.length} Lệnh SX`}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Linked Orders Progress */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Lệnh sản xuất đã liên kết với dự án này ({linkedOrders.length})
                </h3>
                {linkedOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                    Chưa phát lệnh sản xuất nào từ hồ sơ QS này.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {linkedOrders.map((o) => (
                      <div
                        key={o.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-sm text-slate-900">
                              {o.order_code}
                            </span>
                            <OrderStatusBadge status={o.status} />
                          </div>
                          <div className="text-xs font-semibold text-slate-600">
                            {o.pet_code} ({o.thickness_mm}mm) • KH:{" "}
                            <strong>{o.planned_sheets}</strong> • Thực:{" "}
                            <strong>{o.actual_sheets ?? "—"}</strong> • Lỗi:{" "}
                            <strong className="text-rose-600">
                              {o.defect_sheets}
                            </strong>
                          </div>
                        </div>
                        <OrderPipelineStepper order={o} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: VARIANCE & ACTUAL PROFIT */}
          {tab === "VARIANCE" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-semibold text-slate-500">
                    Lợi nhuận dự kiến (QS)
                  </div>
                  <div className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {formatVnd(financials.expectedProfit)}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Biên dự kiến: <strong>{financials.expectedMarginPct}%</strong>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-semibold text-slate-500">
                    Chênh lệch vật tư xưởng CNC
                  </div>
                  <div
                    className={`text-xl font-extrabold mt-1 tabular-nums ${
                      financials.sheetVariance > 0
                        ? "text-rose-600"
                        : financials.sheetVariance < 0
                        ? "text-emerald-600"
                        : "text-slate-900"
                    }`}
                  >
                    {financials.sheetVariance > 0
                      ? `+${financials.sheetVariance} tấm vượt`
                      : financials.sheetVariance < 0
                      ? `${financials.sheetVariance} tấm tiết kiệm`
                      : "0 tấm (Khớp dự toán)"}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Tác động giá vốn:{" "}
                    <strong>{formatVnd(financials.varianceCostVnd)}</strong>
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <div className="text-xs font-bold text-emerald-800">
                    Lợi nhuận thực tế sau CNC
                  </div>
                  <div className="text-xl font-extrabold text-emerald-900 mt-1 tabular-nums">
                    {formatVnd(financials.actualProfit)}
                  </div>
                  <div className="text-xs text-emerald-700 mt-0.5">
                    Biên thực tế: <strong>{financials.actualMarginPct}%</strong>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Mã tấm PET</th>
                      <th className="px-4 py-3 text-right">Dự toán QS</th>
                      <th className="px-4 py-3 text-right">Thực xuất/cắt CNC</th>
                      <th className="px-4 py-3 text-right">Tấm lỗi</th>
                      <th className="px-4 py-3 text-right">Chênh lệch</th>
                      <th className="px-4 py-3 text-right">Ảnh hưởng giá vốn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {financials.materialVarianceRows.map((m) => (
                      <tr key={`${m.pet_code}-${m.thickness_mm}`}>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {m.pet_code} ({m.thickness_mm}mm)
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {m.estimatedSheets} tấm
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-bold text-blue-700">
                          {m.actualOrPlannedSheets} tấm
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-rose-600 font-semibold">
                          {m.defectSheets}
                        </td>
                        <td
                          className={`px-4 py-3 text-right tabular-nums font-extrabold ${
                            m.varianceSheets > 0
                              ? "text-rose-600"
                              : m.varianceSheets < 0
                              ? "text-emerald-600"
                              : "text-slate-600"
                          }`}
                        >
                          {m.varianceSheets > 0
                            ? `+${m.varianceSheets}`
                            : m.varianceSheets}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold">
                          {formatVnd(m.varianceCostVnd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: PAYMENTS & SETTLEMENT */}
          {tab === "PAYMENTS" && (
            <div className="space-y-5">
              {/* AR Progress Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-500">
                      Tiến độ thu tiền hợp đồng ({financials.paidPct}%)
                    </div>
                    <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                      Đã thu {formatVnd(financials.totalPaid)} /{" "}
                      {formatVnd(financials.revenueAfterVat)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-semibold text-slate-500">
                      Công nợ còn lại
                    </div>
                    <div className="text-lg font-extrabold text-rose-600 tabular-nums">
                      {formatVnd(financials.remainingDebt)}
                    </div>
                  </div>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${financials.paidPct}%` }}
                  />
                </div>
              </div>

              {/* Payment Milestones List */}
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                {projectPayments.map((pay) => {
                  const isPaid = pay.status === "PAID";
                  return (
                    <div
                      key={pay.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-bold text-sm text-slate-900">
                          {pay.milestone_name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Dự kiến: <strong>{formatVnd(pay.planned_amount)}</strong>
                          {pay.due_date ? ` • Hạn: ${formatDateVN(pay.due_date)}` : ""}
                          {pay.paid_at ? ` • Thu ngày: ${formatDateVN(pay.paid_at)}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                            isPaid
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {QS_PAYMENT_LABELS[pay.status]}
                        </span>
                        {canEditFinance && (
                          <button
                            type="button"
                            onClick={() => void handleMarkPaymentPaid(pay, !isPaid)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                              isPaid
                                ? "border border-slate-200 text-slate-600 hover:bg-slate-100"
                                : "bg-emerald-600 text-white hover:bg-emerald-700"
                            }`}
                          >
                            {isPaid ? "Hoàn tác" : "Xác nhận đã thu"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {projectPayments.length === 0 && (
                  <div className="p-6 text-center text-sm text-slate-500">
                    Lưu dự án ở Tab 1 để tự tạo 3 đợt thanh toán chuẩn, hoặc thêm đợt bên dưới.
                  </div>
                )}
              </div>

              {/* Add Payment Milestone */}
              {canEditFinance && (
                <form
                  onSubmit={handleAddPayment}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Tên đợt thanh toán mới
                    </label>
                    <input
                      type="text"
                      required
                      value={newMilestone}
                      onChange={(e) => setNewMilestone(e.target.value)}
                      placeholder="VD: Đợt phát sinh thêm vách"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Số tiền (VNĐ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={100000}
                      required
                      value={newPlannedAmt}
                      onChange={(e) => setNewPlannedAmt(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
                  >
                    + Thêm đợt
                  </button>
                </form>
              )}

              {canEditQs && activeProjectId && status !== "SETTLED" && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSettleProject()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Chốt Quyết Toán Công Trình (SETTLED)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Printer className="h-3.5 w-3.5" />
              In / PDF Báo Giá
            </button>
            <button
              type="button"
              onClick={() => exportBoqToCsv(syntheticProject, boqAsTyped)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất BOQ Excel
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Đóng
            </button>
            {canEditQs && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveProject()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-600 disabled:opacity-50 transition-colors"
              >
                <Save className="h-4 w-4" />
                {saving ? "Đang lưu..." : "Lưu Hồ sơ QS"}
              </button>
            )}
          </div>
        </div>
      </div>

      {printOpen && (
        <QsPrintableQuoteModal
          project={syntheticProject}
          items={boqAsTyped}
          financials={financials}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
