"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FilePlus2,
  FileUp,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { notifyTelegram } from "@/lib/telegram";
import { Modal } from "@/components/ui/Modal";
import {
  PAYMENT_LABELS,
  getTodayDateVN,
  isSafeHttpUrl,
  safeExternalUrl,
  toVietnamDateString,
  type AuditLogEntry,
  type PaymentStatus,
  type ProductionOrder,
} from "@/lib/types";

interface OrderFormModalProps {
  isOpen: boolean;
  editingOrder: ProductionOrder | null;
  onClose: () => void;
}

interface BatchLineDraft {
  uid: string;
  order_code: string;
  pet_code: string;
  color_name: string;
  thickness_mm: number;
  planned_sheets: number;
  line_note: string;
}

function generateSuggestedOrderCode(): string {
  const ymd = getTodayDateVN().replace(/-/g, "").slice(2); // YYMMDD in VN timezone
  const rand = String(Math.floor(100 + Math.random() * 900));
  return `LSX-${ymd}-${rand}`;
}

function getDefaultDueDate(): string {
  return toVietnamDateString(new Date(Date.now() + 3 * 24 * 3600000));
}

export function OrderFormModal({
  isOpen,
  editingOrder,
  onClose,
}: OrderFormModalProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, inventory, orders, upsertOrderLocal, refreshAll } =
    useWorkspace();
  const { showToast } = useToast();

  const isEdit = Boolean(editingOrder);

  const [orderCode, setOrderCode] = useState(
    editingOrder?.order_code ?? generateSuggestedOrderCode()
  );
  const [projectName, setProjectName] = useState(
    editingOrder?.project_name ?? ""
  );
  const [contractCode, setContractCode] = useState(
    editingOrder?.contract_code ?? ""
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    editingOrder?.payment_status ?? "DEPOSIT_PAID"
  );

  const defaultPet = editingOrder?.pet_code ?? inventory[0]?.pet_code ?? "PET-01";
  const defaultThickness =
    editingOrder?.thickness_mm ?? inventory[0]?.thickness_mm ?? 12;

  const [useCustomPet, setUseCustomPet] = useState(() => {
    if (!editingOrder) return inventory.length === 0;
    return !inventory.some(
      (i) =>
        i.pet_code === editingOrder.pet_code &&
        i.thickness_mm === editingOrder.thickness_mm
    );
  });

  const [petCode, setPetCode] = useState(defaultPet);
  const [thicknessMm, setThicknessMm] = useState<number>(defaultThickness);
  const [plannedSheets, setPlannedSheets] = useState<number>(
    editingOrder?.planned_sheets ?? 10
  );
  const [dueDate, setDueDate] = useState(
    editingOrder?.due_date ?? getDefaultDueDate()
  );
  const [cadLink, setCadLink] = useState(editingOrder?.cad_link ?? "");
  const [notes, setNotes] = useState(editingOrder?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Batch multi-line state (for PDFs / Grok orders with multiple PET codes)
  const [batchItems, setBatchItems] = useState<BatchLineDraft[]>([]);

  // AI Smart Order Intake (PDF / Image / Zalo text)
  const [aiOpen, setAiOpen] = useState(true);
  const [aiRawText, setAiRawText] = useState("");
  const [aiFileBase64, setAiFileBase64] = useState<string | null>(null);
  const [aiFileMime, setAiFileMime] = useState<string>("application/pdf");
  const [aiFileName, setAiFileName] = useState<string>("");
  const [aiFileReading, setAiFileReading] = useState(false);
  const [aiParsing, setAiParsing] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);

  // Đồng bộ lại state sạch sẽ mỗi khi mở modal mới hoặc đổi sang sửa đơn khác
  useEffect(() => {
    if (!isOpen) return;
    if (editingOrder) {
      setOrderCode(editingOrder.order_code);
      setProjectName(editingOrder.project_name);
      setContractCode(editingOrder.contract_code ?? "");
      setPaymentStatus(editingOrder.payment_status);
      setPetCode(editingOrder.pet_code);
      setThicknessMm(editingOrder.thickness_mm);
      setPlannedSheets(editingOrder.planned_sheets);
      setDueDate(editingOrder.due_date);
      setCadLink(editingOrder.cad_link ?? "");
      setNotes(editingOrder.notes ?? "");
      setUseCustomPet(
        !inventory.some(
          (i) =>
            i.pet_code === editingOrder.pet_code &&
            i.thickness_mm === editingOrder.thickness_mm
        )
      );
    } else {
      setOrderCode(generateSuggestedOrderCode());
      setProjectName("");
      setContractCode("");
      setPaymentStatus("DEPOSIT_PAID");
      setPetCode(inventory[0]?.pet_code ?? "PET-01");
      setThicknessMm(inventory[0]?.thickness_mm ?? 9);
      setPlannedSheets(10);
      setDueDate(getDefaultDueDate());
      setCadLink("");
      setNotes("");
      setUseCustomPet(inventory.length === 0);
    }
    setBatchItems([]);
    setAiRawText("");
    setAiFileBase64(null);
    setAiFileName("");
    setAiFileReading(false);
    setAiSummary(null);
    setError(null);
  }, [isOpen, editingOrder?.id]);

  if (!isOpen) return null;

  const isBatchMode = !isEdit && batchItems.length > 0;

  const handleSelectAiFile = (file: File | null) => {
    if (!file) {
      setAiFileBase64(null);
      setAiFileName("");
      setAiFileReading(false);
      return;
    }
    if (file.size > 3.5 * 1024 * 1024) {
      setError("File vượt quá 3.5MB, vui lòng nén nhẹ file PDF hoặc ảnh rồi thử lại.");
      return;
    }
    setError(null);
    setAiFileName(file.name);
    const mime =
      file.type ||
      (file.name.toLowerCase().endsWith(".pdf")
        ? "application/pdf"
        : "image/jpeg");
    setAiFileMime(mime);
    setAiFileReading(true);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      setAiFileBase64(base64);
      setAiFileReading(false);
    };
    reader.onerror = () => {
      setAiFileBase64(null);
      setAiFileName("");
      setAiFileReading(false);
      setError("Không thể đọc file vừa chọn. Vui lòng thử lại.");
    };
    reader.readAsDataURL(file);
  };

  const handleAiParse = async () => {
    if (aiFileReading) {
      setError("Đang đọc file đính kèm, vui lòng đợi 1 giây rồi bấm lại.");
      return;
    }
    if (!aiRawText.trim() && !aiFileBase64) {
      setError(
        "Vui lòng dán tin nhắn Zalo hoặc chọn file PDF / Ảnh trước khi bấm AI."
      );
      return;
    }
    setError(null);
    setAiParsing(true);
    try {
      const res = await fetch("/api/ai/parse-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: aiRawText.trim(),
          fileBase64: aiFileBase64,
          fileMimeType: aiFileMime,
        }),
      });
      const rawText = await res.text();
      let json: {
        ok?: boolean;
        error?: string;
        data?: {
          order_code_base: string;
          project_name: string;
          contract_code: string;
          payment_status: PaymentStatus;
          due_date: string;
          cad_link: string;
          notes: string;
          ai_summary: string;
          items: Array<{
            pet_code: string;
            color_name: string;
            thickness_mm: number;
            planned_sheets: number;
            line_note: string;
          }>;
        };
      } = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error(
          res.status === 413
            ? "File đính kèm quá lớn. Vui lòng dùng file dưới 3.5MB."
            : `Máy chủ trả về phản hồi không hợp lệ (${res.status}).`
        );
      }
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || "Không thể trích xuất thông tin lệnh.");
      }

      const d = json.data;
      const baseCode = d.order_code_base || orderCode || generateSuggestedOrderCode();

      if (d.order_code_base) setOrderCode(d.order_code_base);
      if (d.project_name) setProjectName(d.project_name);
      if (d.contract_code) setContractCode(d.contract_code);
      if (d.payment_status) setPaymentStatus(d.payment_status);
      if (d.due_date) setDueDate(d.due_date);
      if (d.cad_link) setCadLink(d.cad_link);
      if (d.notes) setNotes(d.notes);
      setAiSummary(d.ai_summary);

      const items = d.items ?? [];
      if (items.length <= 1) {
        setBatchItems([]);
        const single = items[0];
        if (single) {
          const parsedPet = single.pet_code.toUpperCase();
          const parsedThick = Number(single.thickness_mm) || 9;
          const inCatalog = inventory.some(
            (i) => i.pet_code === parsedPet && i.thickness_mm === parsedThick
          );
          setUseCustomPet(!inCatalog);
          setPetCode(parsedPet);
          setThicknessMm(parsedThick);
          setPlannedSheets(single.planned_sheets || 1);
        }
      } else {
        setBatchItems(
          items.map((it, idx) => ({
            uid: `${Date.now()}-${idx}`,
            order_code: `${baseCode}-${idx + 1}`,
            pet_code: it.pet_code.toUpperCase(),
            color_name: it.color_name || "",
            thickness_mm: Number(it.thickness_mm) || 9,
            planned_sheets: Math.max(1, Number(it.planned_sheets) || 1),
            line_note: it.line_note || "",
          }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi trích xuất AI.");
    } finally {
      setAiParsing(false);
    }
  };

  const selectedInvItem = inventory.find(
    (i) =>
      i.pet_code === petCode.trim().toUpperCase() &&
      i.thickness_mm === Number(thicknessMm)
  );

  const handleSelectInventory = (val: string) => {
    if (val === "__CUSTOM__") {
      setUseCustomPet(true);
      return;
    }
    setUseCustomPet(false);
    const [code, thick] = val.split("::");
    setPetCode(code);
    setThicknessMm(Number(thick));
  };

  const updateBatchItem = (
    uid: string,
    patch: Partial<BatchLineDraft>
  ) => {
    setBatchItems((prev) =>
      prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row))
    );
  };

  const removeBatchItem = (uid: string) => {
    const next = batchItems.filter((r) => r.uid !== uid);
    if (next.length === 1) {
      const only = next[0];
      setOrderCode(only.order_code);
      setPetCode(only.pet_code);
      setThicknessMm(only.thickness_mm);
      setPlannedSheets(only.planned_sheets);
      if (only.line_note && !notes.includes(only.line_note)) {
        setNotes((prev) =>
          prev.trim() ? `${prev.trim()} | ${only.line_note}` : only.line_note
        );
      }
      setUseCustomPet(
        !inventory.some(
          (i) =>
            i.pet_code === only.pet_code &&
            i.thickness_mm === only.thickness_mm
        )
      );
      setBatchItems([]);
      return;
    }
    setBatchItems(next);
  };

  const addBatchItem = () => {
    const base = orderCode.trim().toUpperCase() || generateSuggestedOrderCode();
    setBatchItems((prev) => [
      ...prev,
      {
        uid: `${Date.now()}-${prev.length}`,
        order_code: `${base}-${prev.length + 1}`,
        pet_code: inventory[0]?.pet_code || "PET-01",
        color_name: inventory[0]?.color_name || "",
        thickness_mm: inventory[0]?.thickness_mm || 9,
        planned_sheets: 1,
        line_note: "",
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!projectName.trim()) {
      setError("Vui lòng nhập Tên công trình / Khách hàng.");
      return;
    }
    if (!dueDate) {
      setError("Vui lòng chọn Hạn giao hàng.");
      return;
    }
    if (cadLink.trim() && !isSafeHttpUrl(cadLink.trim())) {
      setError("Link File CAD phải bắt đầu bằng https:// hoặc http://.");
      return;
    }

    // BATCH CREATE (nhiều mã tấm từ PDF / Grok)
    if (isBatchMode) {
      const normalizedRows = batchItems.map((r) => ({
        ...r,
        order_code: r.order_code.trim().toUpperCase(),
        pet_code: r.pet_code.trim().toUpperCase(),
        thickness_mm: Number(r.thickness_mm),
        planned_sheets: Number(r.planned_sheets),
      }));

      for (const r of normalizedRows) {
        if (!r.order_code) {
          setError("Có dòng chưa nhập Mã đơn sản xuất.");
          return;
        }
        if (!r.pet_code) {
          setError(`Dòng ${r.order_code} chưa có Mã tấm PET.`);
          return;
        }
        if (!Number.isInteger(r.thickness_mm) || r.thickness_mm <= 0) {
          setError(`Độ dày (mm) của ${r.order_code} phải là số nguyên dương.`);
          return;
        }
        if (!Number.isInteger(r.planned_sheets) || r.planned_sheets <= 0) {
          setError(`Số tấm của ${r.order_code} phải lớn hơn 0.`);
          return;
        }
      }

      const seen = new Set<string>();
      for (const r of normalizedRows) {
        if (seen.has(r.order_code)) {
          setError(`Mã đơn "${r.order_code}" bị trùng trong danh sách tạo.`);
          return;
        }
        seen.add(r.order_code);
        if (orders.some((o) => o.order_code.toUpperCase() === r.order_code)) {
          setError(`Mã đơn "${r.order_code}" đã tồn tại trên hệ thống.`);
          return;
        }
      }

      setSubmitting(true);
      try {
        const nowIso = new Date().toISOString();
        const payload = normalizedRows.map((r) => {
          const combinedNote = [
            r.color_name ? `Màu: ${r.color_name}` : "",
            r.line_note,
            notes.trim(),
          ]
            .filter(Boolean)
            .join(" | ");

          const logEntry: AuditLogEntry = {
            actor_id: currentProfile.id,
            actor_name: currentProfile.full_name,
            actor_role: currentProfile.role,
            action: "Tạo lệnh sản xuất từ phiếu PDF/AI",
            note: combinedNote || undefined,
            at: nowIso,
          };

          return {
            order_code: r.order_code,
            project_name: projectName.trim(),
            contract_code: contractCode.trim(),
            payment_status: paymentStatus,
            pet_code: r.pet_code,
            thickness_mm: r.thickness_mm,
            planned_sheets: r.planned_sheets,
            due_date: dueDate,
            cad_link: cadLink.trim() || null,
            notes: combinedNote || null,
            status: "PENDING_ACCOUNTANT",
            created_by: currentProfile.id,
            audit_logs: [logEntry],
          };
        });

        const { data, error: insertErr } = await supabase
          .from("production_orders")
          .insert(payload)
          .select("*");

        if (insertErr) throw insertErr;
        if (Array.isArray(data)) {
          for (const row of data) {
            upsertOrderLocal(row as ProductionOrder);
          }
        }

        const totalSheets = normalizedRows.reduce(
          (s, r) => s + r.planned_sheets,
          0
        );
        void notifyTelegram({
          event: "ORDER_CREATED",
          orderCode: normalizedRows.map((r) => r.order_code).join(", "),
          projectName: projectName.trim(),
          petCode: normalizedRows.map((r) => r.pet_code).join(", "),
          thicknessMm: normalizedRows[0]?.thickness_mm ?? 9,
          plannedSheets: totalSheets,
          actorName: currentProfile.full_name,
          note: `Tạo lô ${normalizedRows.length} lệnh từ phiếu PDF`,
        });

        showToast({
          type: "success",
          title: `Đã tạo ${normalizedRows.length} lệnh sản xuất (${totalSheets} tấm)`,
          description: "Toàn bộ các dòng đã được chuyển sang Kế toán duyệt.",
        });
        onClose();
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Không thể tạo hàng loạt lệnh.";
        if (msg.toLowerCase().includes("duplicate") || msg.includes("23505")) {
          setError("Một trong các mã đơn trong danh sách bị trùng trên hệ thống.");
        } else {
          setError(msg);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // SINGLE ORDER CREATE / EDIT
    const normalizedCode = orderCode.trim().toUpperCase();
    const normalizedPet = petCode.trim().toUpperCase();
    const numericThick = Number(thicknessMm);
    const numericSheets = Number(plannedSheets);

    if (!normalizedCode) {
      setError("Vui lòng nhập Mã đơn sản xuất.");
      return;
    }
    if (!normalizedPet) {
      setError("Vui lòng nhập Mã tấm PET.");
      return;
    }
    if (!Number.isInteger(numericThick) || numericThick <= 0) {
      setError("Độ dày tấm PET (mm) phải là số nguyên dương.");
      return;
    }
    if (!Number.isInteger(numericSheets) || numericSheets <= 0) {
      setError("Số lượng tấm kế hoạch phải lớn hơn 0.");
      return;
    }

    const duplicate = orders.some(
      (o) =>
        o.order_code.toUpperCase() === normalizedCode &&
        o.id !== editingOrder?.id
    );
    if (duplicate) {
      setError(`Mã đơn "${normalizedCode}" đã tồn tại. Vui lòng chọn mã khác.`);
      return;
    }

    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();

      if (isEdit && editingOrder) {
        const isAlreadyApproved =
          editingOrder.status === "PENDING_WAREHOUSE" ||
          editingOrder.status === "PENDING_CNC";

        let updatedOrder: ProductionOrder | null = null;

        if (currentProfile.role === "MANAGER") {
          const { data: rpcOrder, error: rpcErr } = await supabase.rpc(
            "manager_update_order",
            {
              p_order_id: editingOrder.id,
              p_order_code: normalizedCode,
              p_project_name: projectName.trim(),
              p_contract_code: contractCode.trim(),
              p_payment_status: paymentStatus,
              p_pet_code: normalizedPet,
              p_thickness_mm: numericThick,
              p_planned_sheets: numericSheets,
              p_due_date: dueDate,
              p_cad_link: cadLink.trim() || null,
              p_notes: notes.trim() || null,
            }
          );

          const rpcMissing =
            rpcErr &&
            (rpcErr.code === "PGRST202" ||
              rpcErr.code === "42883" ||
              rpcErr.message.toLowerCase().includes("manager_update_order"));

          if (!rpcErr && rpcOrder) {
            updatedOrder = rpcOrder as ProductionOrder;
          } else if (rpcErr && !rpcMissing) {
            throw rpcErr;
          } else if (rpcMissing && isAlreadyApproved) {
            throw new Error(
              "Để điều chỉnh đơn đã qua Kế toán duyệt (tự cân đối kho), vui lòng chạy file supabase/manager_order_controls.sql trong Supabase SQL Editor 1 lần."
            );
          }
        }

        // Fallback cho QS sửa đơn PENDING_ACCOUNTANT/REJECTED hoặc khi chưa chạy SQL mới
        if (!updatedOrder) {
          const logEntry: AuditLogEntry = {
            actor_id: currentProfile.id,
            actor_name: currentProfile.full_name,
            actor_role: currentProfile.role,
            action:
              editingOrder.status === "REJECTED"
                ? "Chỉnh sửa sau từ chối & gửi Kế toán duyệt lại"
                : "Cập nhật thông tin lệnh sản xuất",
            note: notes.trim() || undefined,
            at: nowIso,
          };

          const nextLogs = [...(editingOrder.audit_logs || []), logEntry];

          const { data, error: updateErr } = await supabase
            .from("production_orders")
            .update({
              order_code: normalizedCode,
              project_name: projectName.trim(),
              contract_code: contractCode.trim(),
              payment_status: paymentStatus,
              pet_code: normalizedPet,
              thickness_mm: numericThick,
              planned_sheets: numericSheets,
              due_date: dueDate,
              cad_link: cadLink.trim() || null,
              notes: notes.trim() || null,
              status: "PENDING_ACCOUNTANT",
              reject_reason: null,
              audit_logs: nextLogs,
            })
            .eq("id", editingOrder.id)
            .select("*")
            .single();

          if (updateErr) throw updateErr;
          if (data) updatedOrder = data as ProductionOrder;
        }

        if (updatedOrder) {
          upsertOrderLocal(updatedOrder);
        }
        if (isAlreadyApproved) {
          await refreshAll();
        }

        if (!isAlreadyApproved) {
          void notifyTelegram({
            event: "ORDER_RESUBMITTED",
            orderCode: normalizedCode,
            projectName: projectName.trim(),
            petCode: normalizedPet,
            thicknessMm: numericThick,
            plannedSheets: numericSheets,
            actorName: currentProfile.full_name,
            note: notes.trim() || null,
          });
        }

        showToast({
          type: "success",
          title: `Đã cập nhật lệnh ${normalizedCode}`,
          description: isAlreadyApproved
            ? "Đã lưu điều chỉnh và tự động cân đối chênh lệch tồn kho (nếu có)."
            : "Lệnh đã được cập nhật và chuyển Kế toán duyệt.",
        });
      } else {
        const logEntry: AuditLogEntry = {
          actor_id: currentProfile.id,
          actor_name: currentProfile.full_name,
          actor_role: currentProfile.role,
          action: "Tạo lệnh sản xuất mới",
          note: notes.trim() || undefined,
          at: nowIso,
        };

        const { data, error: insertErr } = await supabase
          .from("production_orders")
          .insert({
            order_code: normalizedCode,
            project_name: projectName.trim(),
            contract_code: contractCode.trim(),
            payment_status: paymentStatus,
            pet_code: normalizedPet,
            thickness_mm: numericThick,
            planned_sheets: numericSheets,
            due_date: dueDate,
            cad_link: cadLink.trim() || null,
            notes: notes.trim() || null,
            status: "PENDING_ACCOUNTANT",
            created_by: currentProfile.id,
            audit_logs: [logEntry],
          })
          .select("*")
          .single();

        if (insertErr) throw insertErr;
        if (data) {
          upsertOrderLocal(data as ProductionOrder);
        }

        void notifyTelegram({
          event: "ORDER_CREATED",
          orderCode: normalizedCode,
          projectName: projectName.trim(),
          petCode: normalizedPet,
          thicknessMm: numericThick,
          plannedSheets: numericSheets,
          actorName: currentProfile.full_name,
          note: notes.trim() || null,
        });

        showToast({
          type: "success",
          title: `Đã tạo lệnh ${normalizedCode}`,
          description: "Đã gửi thông báo đến Kế toán duyệt xuất kho.",
        });
      }

      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Không thể lưu lệnh sản xuất.";
      if (msg.toLowerCase().includes("duplicate") || msg.includes("23505")) {
        setError(`Mã đơn "${normalizedCode}" bị trùng trong hệ thống.`);
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const validCadPreview = safeExternalUrl(cadLink);

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      disableClose={submitting}
      ariaLabel={
        isEdit
          ? `Chỉnh sửa lệnh ${editingOrder?.order_code}`
          : "Tạo lệnh sản xuất mới"
      }
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <FilePlus2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {isEdit
                  ? `Chỉnh sửa lệnh ${editingOrder?.order_code}`
                  : "Tạo Lệnh Sản Xuất Mới"}
              </h2>
              <p className="text-xs text-slate-500">
                Hỗ trợ nạp thẳng file PDF từ Grok Bot, ảnh chụp hoặc tin nhắn Zalo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
        >
          {isEdit &&
            editingOrder &&
            (editingOrder.status === "PENDING_WAREHOUSE" ||
              editingOrder.status === "PENDING_CNC") && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
                <strong>Lưu ý điều chỉnh lệnh đã duyệt:</strong> Lệnh đang ở bước{" "}
                <strong>
                  {editingOrder.status === "PENDING_WAREHOUSE"
                    ? "Chờ Thủ kho xuất"
                    : "Chờ / Đang cắt CNC"}
                </strong>
                . Nếu bạn thay đổi mã PET, độ dày hoặc số lượng tấm, hệ thống sẽ{" "}
                <strong>tự động hoàn/trừ tồn kho tương ứng</strong> và giữ nguyên tiến độ hiện tại.
              </div>
            )}

          {!isEdit && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setAiOpen((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs sm:text-sm font-bold text-indigo-950 hover:bg-indigo-100/50"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Nạp file PDF (Grok Bot) / Ảnh / Tin nhắn Zalo để AI tự điền
                </span>
                {aiOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {aiOpen && (
                <div className="px-4 pb-4 pt-1 space-y-2.5 border-t border-blue-200/70">
                  <textarea
                    rows={2}
                    value={aiRawText}
                    onChange={(e) => setAiRawText(e.target.value)}
                    placeholder="Dán tin nhắn Zalo hoặc link file CAD kèm theo (nếu file PDF chưa có link Drive)..."
                    className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-white px-3 py-2 text-xs font-bold text-blue-800 cursor-pointer hover:bg-blue-50">
                        <FileUp className="h-4 w-4" />
                        {aiFileName
                          ? aiFileName
                          : "Chọn file PDF / Ảnh (<=10MB)"}
                        <input
                          type="file"
                          accept="application/pdf,image/*"
                          className="hidden"
                          onChange={(e) =>
                            handleSelectAiFile(e.target.files?.[0] ?? null)
                          }
                        />
                      </label>
                      {aiFileName && (
                        <button
                          type="button"
                          onClick={() => handleSelectAiFile(null)}
                          className="text-xs font-semibold text-rose-600 hover:underline"
                        >
                          Xóa file
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={aiParsing}
                      onClick={() => void handleAiParse()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {aiParsing ? "AI đang đọc PDF..." : "AI Đọc & Tự điền Form"}
                    </button>
                  </div>

                  {aiSummary && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                      ✓ {aiSummary}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {editingOrder?.status === "REJECTED" && editingOrder.reject_reason && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
              <span className="font-bold">Lý do Kế toán từ chối trước đó: </span>
              {editingOrder.reject_reason}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!isBatchMode ? (
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Mã đơn sản xuất (*)
                </label>
                <input
                  type="text"
                  required
                  value={orderCode}
                  onChange={(e) => setOrderCode(e.target.value.toUpperCase())}
                  placeholder="VD: LSX-1014"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold uppercase text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Tên công trình / Khách hàng (*)
                </label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Hạn giao hàng (*)
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          {!isBatchMode && (
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Tên công trình / Khách hàng (*)
              </label>
              <input
                type="text"
                required
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="VD: 1014 - Trường An"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Số Hợp đồng / Mã đơn hàng
              </label>
              <input
                type="text"
                value={contractCode}
                onChange={(e) => setContractCode(e.target.value)}
                placeholder="VD: 1014 Trường An"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Trạng thái thanh toán (Kế toán đối chiếu)
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 bg-white focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {(Object.keys(PAYMENT_LABELS) as PaymentStatus[]).map((k) => (
                  <option key={k} value={k}>
                    {PAYMENT_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Vật tư PET: Chế độ nhiều dòng (từ PDF) hoặc 1 dòng */}
          {isBatchMode ? (
            <div className="rounded-xl border border-blue-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                    Danh sách {batchItems.length} mã tấm PET tách từ phiếu PDF
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Mỗi dòng sẽ tạo thành 1 lệnh độc lập để Kế toán duyệt trừ kho đúng từng mã màu.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addBatchItem}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm dòng
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchItems([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 underline"
                  >
                    Chuyển về 1 mã
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {batchItems.map((row, idx) => {
                  const stockMatch = inventory.find(
                    (i) =>
                      i.pet_code === row.pet_code.trim().toUpperCase() &&
                      i.thickness_mm === Number(row.thickness_mm)
                  );
                  return (
                    <div
                      key={row.uid}
                      className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-blue-700">
                          Dòng #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          {stockMatch ? (
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                stockMatch.stock_sheets >= row.planned_sheets
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              Kho còn: {stockMatch.stock_sheets} tấm
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              Mã mới (cần nhập kho trước khi KT duyệt)
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeBatchItem(row.uid)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="Xóa dòng này"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Mã lệnh
                          </label>
                          <input
                            type="text"
                            required
                            value={row.order_code}
                            onChange={(e) =>
                              updateBatchItem(row.uid, {
                                order_code: e.target.value.toUpperCase(),
                              })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold uppercase"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Mã tấm PET
                          </label>
                          <input
                            type="text"
                            required
                            value={row.pet_code}
                            onChange={(e) =>
                              updateBatchItem(row.uid, {
                                pet_code: e.target.value.toUpperCase(),
                              })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold uppercase"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Dày (mm)
                          </label>
                          <input
                            type="number"
                            min={1}
                            required
                            value={row.thickness_mm}
                            onChange={(e) =>
                              updateBatchItem(row.uid, {
                                thickness_mm: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Số tấm
                          </label>
                          <input
                            type="number"
                            min={1}
                            required
                            value={row.planned_sheets}
                            onChange={(e) =>
                              updateBatchItem(row.uid, {
                                planned_sheets: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-extrabold text-blue-700"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Thông số tấm tiêu âm PET
                </span>
                {selectedInvItem && (
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                      selectedInvItem.stock_sheets >= plannedSheets
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-rose-50 text-rose-700 border-rose-200"
                    }`}
                  >
                    Tồn kho hiện tại: {selectedInvItem.stock_sheets} tấm
                  </span>
                )}
              </div>

              {!useCustomPet && inventory.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Chọn mã tấm trong kho
                    </label>
                    <select
                      value={`${petCode.toUpperCase()}::${thicknessMm}`}
                      onChange={(e) => handleSelectInventory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                    >
                      {inventory.map((item) => (
                        <option
                          key={item.id}
                          value={`${item.pet_code}::${item.thickness_mm}`}
                        >
                          {item.pet_code} ({item.thickness_mm}mm)
                          {item.color_name ? ` — ${item.color_name}` : ""} — Còn{" "}
                          {item.stock_sheets} tấm
                        </option>
                      ))}
                      <option value="__CUSTOM__">+ Nhập mã PET khác...</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Số tấm kế hoạch (*)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={plannedSheets}
                      onChange={(e) => setPlannedSheets(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-extrabold text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Mã tấm PET (*)
                    </label>
                    <input
                      type="text"
                      required
                      value={petCode}
                      onChange={(e) => setPetCode(e.target.value.toUpperCase())}
                      placeholder="VD: BS010"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-bold uppercase text-slate-900 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Độ dày (mm) (*)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={thicknessMm}
                      onChange={(e) => setThicknessMm(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-bold text-slate-900 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Số tấm kế hoạch (*)
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={plannedSheets}
                      onChange={(e) => setPlannedSheets(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-extrabold text-slate-900 bg-white"
                    />
                  </div>
                  {inventory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setUseCustomPet(false);
                        setPetCode(inventory[0].pet_code);
                        setThicknessMm(inventory[0].thickness_mm);
                      }}
                      className="text-xs font-semibold text-blue-600 hover:underline text-left sm:col-span-3"
                    >
                      ← Chọn lại từ danh sách tồn kho có sẵn
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Link File CAD / DXF FINAL (Google Drive)
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={cadLink}
                onChange={(e) => setCadLink(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              {validCadPreview && (
                <a
                  href={validCadPreview}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <ExternalLink className="h-4 w-4" />
                  Thử mở
                </a>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              Chú thích kỹ thuật / Yêu cầu gia công
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="VD: Cắt vát cạnh 45 độ, đóng kiện riêng theo từng tầng..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {submitting
                ? "Đang lưu..."
                : isEdit
                ? "Lưu & Gửi duyệt lại"
                : isBatchMode
                ? `Tạo ${batchItems.length} lệnh & Gửi Kế toán`
                : "Tạo lệnh & Gửi Kế toán"}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
