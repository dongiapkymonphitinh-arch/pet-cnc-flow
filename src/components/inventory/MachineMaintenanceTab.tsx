"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  RefreshCw,
  Trash2,
  Wrench,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import {
  MAINTENANCE_LOG_LABELS,
  formatDateTimeVN,
  formatVnd,
  type MachineMaintenanceLog,
  type MaintenanceLogType,
} from "@/lib/types";

const BLADE_LIFE_SHEETS = 5; // Tham chiếu TL-QS: ~5 tấm / lưỡi dao ($6)
const FELT_CYCLE_DAYS = 540; // ~18 tháng theo quy chuẩn R09

export function MachineMaintenanceTab() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { currentProfile, orders } = useWorkspace();
  const { showToast } = useToast();

  const canLog = ["MANAGER", "CNC", "WAREHOUSE"].includes(currentProfile.role);
  const canDelete = currentProfile.role === "MANAGER";

  const [logs, setLogs] = useState<MachineMaintenanceLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [logType, setLogType] = useState<MaintenanceLogType>("BLADE_CHANGE");
  const [errorCode, setErrorCode] = useState("");
  const [title, setTitle] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [costVnd, setCostVnd] = useState(155000);
  const [downtimeMin, setDowntimeMin] = useState(10);
  const [saving, setSaving] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("machine_maintenance_logs")
        .select("*")
        .order("occurred_at", { ascending: false })
        .limit(150);

      if (error) {
        if (
          error.code === "42P01" ||
          error.message.includes("machine_maintenance_logs")
        ) {
          setSchemaMissing(true);
          setLogs([]);
          return;
        }
        throw error;
      }
      setSchemaMissing(false);
      setLogs((data ?? []) as MachineMaintenanceLog[]);
    } catch (err) {
      showToast({
        type: "error",
        title: "Không tải được nhật ký máy Amor",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setLoading(false);
    }
  }, [supabase, showToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  // Compute live sheets cut since last blade change & days since last felt change
  const completedOrders = useMemo(
    () => orders.filter((o) => o.status === "COMPLETED"),
    [orders]
  );

  const totalSheetsEverCut = useMemo(
    () =>
      completedOrders.reduce(
        (sum, o) => sum + Number(o.actual_sheets ?? o.planned_sheets ?? 0),
        0
      ),
    [completedOrders]
  );

  const lastBladeLog = useMemo(
    () => logs.find((l) => l.log_type === "BLADE_CHANGE") ?? null,
    [logs]
  );
  const lastFeltLog = useMemo(
    () => logs.find((l) => l.log_type === "FELT_CHANGE") ?? null,
    [logs]
  );

  const sheetsSinceBlade = useMemo(() => {
    if (!lastBladeLog) return totalSheetsEverCut;
    const cutoff = new Date(lastBladeLog.occurred_at).getTime();
    return completedOrders
      .filter((o) => new Date(o.cnc_completed_at || o.updated_at).getTime() > cutoff)
      .reduce((sum, o) => sum + Number(o.actual_sheets ?? o.planned_sheets ?? 0), 0);
  }, [completedOrders, lastBladeLog, totalSheetsEverCut]);

  const daysSinceFelt = useMemo(() => {
    if (!lastFeltLog) return null;
    const diffMs = Date.now() - new Date(lastFeltLog.occurred_at).getTime();
    return Math.max(0, Math.floor(diffMs / 86_400_000));
  }, [lastFeltLog]);

  const l3DefectOrdersCount = useMemo(
    () =>
      completedOrders.filter(
        (o) => o.defect_sheets > 0 && o.defect_category === "SYSTEM_MACHINE"
      ).length,
    [completedOrders]
  );

  const openQuickModal = (presetType: MaintenanceLogType) => {
    setLogType(presetType);
    if (presetType === "BLADE_CHANGE") {
      setTitle("Thay lưỡi dao rung EOT mới");
      setErrorCode("");
      setActionTaken("Thay lưỡi mới, kiểm tra độ sâu bàn cắt và test đường cắt");
      setCostVnd(155000);
      setDowntimeMin(10);
    } else if (presetType === "FELT_CHANGE") {
      setTitle("Thay tấm nỉ lót bàn hút chân không (Felt)");
      setErrorCode("");
      setActionTaken("Thay bàn nỉ mới, cân lại cao độ Z0 mặt bàn");
      setCostVnd(12000000);
      setDowntimeMin(180);
    } else if (presetType === "ERROR_INCIDENT") {
      setTitle("Sự cố máy Amor CNC (VD: AL20.3 / Mất tín hiệu)");
      setErrorCode("AL20.3");
      setActionTaken("");
      setCostVnd(0);
      setDowntimeMin(30);
    } else {
      setTitle("Vệ sinh ray trượt, bơm hút chân không & kiểm tra dao");
      setErrorCode("");
      setActionTaken("Thổi bụi, tra dầu ray trượt, vệ sinh lọc gió bơm chân không");
      setCostVnd(0);
      setDowntimeMin(20);
    }
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("machine_maintenance_logs").insert({
        machine_name: "SHANDONG AMOR CNC",
        log_type: logType,
        error_code: errorCode.trim().toUpperCase(),
        title: title.trim(),
        action_taken: actionTaken.trim(),
        cost_vnd: Math.max(0, Math.round(costVnd)),
        downtime_minutes: Math.max(0, Math.round(downtimeMin)),
        sheets_counter_at_log: totalSheetsEverCut,
        logged_by: currentProfile.id,
        logged_by_name: currentProfile.full_name,
        occurred_at: new Date().toISOString(),
      });
      if (error) throw error;
      showToast({
        type: "success",
        title: "Đã ghi nhận Nhật ký Máy Amor (BT-03)",
      });
      setModalOpen(false);
      void loadLogs();
    } catch (err) {
      showToast({
        type: "error",
        title: "Không thể lưu nhật ký bảo trì",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const { error } = await supabase
        .from("machine_maintenance_logs")
        .delete()
        .eq("id", id);
      if (error) throw error;
      setLogs((prev) => prev.filter((l) => l.id !== id));
      showToast({ type: "success", title: "Đã xóa bản ghi bảo trì" });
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
          Cần chạy file SQL nâng cấp v3 để kích hoạt Nhật ký Bảo trì Máy Amor (BT-03)
        </div>
        <p className="text-xs">
          Chạy 1 lần file{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-bold">
            supabase/v3_smart_factory_upgrade.sql
          </code>{" "}
          trong Supabase → SQL Editor.
        </p>
      </div>
    );
  }

  const bladePct = Math.min(100, Math.round((sheetsSinceBlade / BLADE_LIFE_SHEETS) * 100));
  const bladeOverdue = sheetsSinceBlade >= BLADE_LIFE_SHEETS;
  const feltPct =
    daysSinceFelt !== null
      ? Math.min(100, Math.round((daysSinceFelt / FELT_CYCLE_DAYS) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Machine Health Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Blade Wear */}
        <div
          className={`rounded-2xl border p-4 space-y-2.5 ${
            bladeOverdue
              ? "border-rose-300 bg-rose-50/70"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase text-slate-600">
              Tuổi thọ Lưỡi dao EOT
            </span>
            {bladeOverdue ? (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tabular-nums">
              {sheetsSinceBlade} / {BLADE_LIFE_SHEETS} tấm
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              kể từ lần thay cuối
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full rounded-full ${
                bladeOverdue
                  ? "bg-rose-600"
                  : bladePct >= 70
                  ? "bg-amber-500"
                  : "bg-emerald-500"
              }`}
              style={{ width: `${bladePct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            {bladeOverdue
              ? "⚠ Đã chạm/vượt ngưỡng 5 tấm/lưỡi — kiểm tra độ sắc lưỡi dao tránh sờn cạnh PET."
              : "Lưỡi dao đang trong ngưỡng cắt tốt."}
          </p>
        </div>

        {/* Felt Table Cycle */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase text-slate-600">
              Chu kỳ Bàn lót nỉ (Felt)
            </span>
            <Cpu className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tabular-nums">
              {daysSinceFelt !== null ? `${daysSinceFelt} ngày` : "Chưa ghi mốc"}
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              Chu kỳ ~18 tháng (R09)
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full rounded-full ${
                feltPct >= 90 ? "bg-rose-600" : "bg-indigo-600"
              }`}
              style={{ width: `${feltPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            Thay sớm hơn nếu rãnh cắt cũ trên bàn nỉ gây hụt lực hút chân không hoặc sai độ sâu V.
          </p>
        </div>

        {/* L3 Machine Incidents */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase text-slate-600">
              Tổng sản lượng & Lỗi L3 (Máy)
            </span>
            <Wrench className="h-4 w-4 text-amber-600" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tabular-nums">
              {totalSheetsEverCut} tấm
            </span>
            <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-800">
              {l3DefectOrdersCount} đơn lỗi L3
            </span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Máy: <strong>SHANDONG AMOR CNC</strong> (phần mềm xiao 20230328). Lỗi đã biết: <code className="font-mono font-bold">AL20.3</code> → thay cáp encoder <code className="font-mono">MR-J3ENCBL5M-A1-H</code>.
          </p>
        </div>
      </div>

      {/* Quick Log Buttons */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-bold text-slate-700">
          Ghi nhanh Nhật ký Máy Amor (BT-03):
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canLog && (
            <>
              <button
                type="button"
                onClick={() => openQuickModal("BLADE_CHANGE")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Thay lưỡi dao
              </button>
              <button
                type="button"
                onClick={() => openQuickModal("ERROR_INCIDENT")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Báo sự cố máy
              </button>
              <button
                type="button"
                onClick={() => openQuickModal("FELT_CHANGE")}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Thay bàn nỉ
              </button>
              <button
                type="button"
                onClick={() => openQuickModal("PREVENTIVE_CHECK")}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Bảo trì định kỳ
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            title="Làm mới"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Logs Timeline */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Chưa có bản ghi bảo trì nào. Hãy bấm “Thay lưỡi dao” hoặc “Bảo trì định kỳ” để bắt đầu lưu lịch sử máy Amor CNC.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                        log.log_type === "ERROR_INCIDENT"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : log.log_type === "BLADE_CHANGE"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-indigo-50 text-indigo-700 border-indigo-200"
                      }`}
                    >
                      {MAINTENANCE_LOG_LABELS[log.log_type]}
                    </span>
                    {log.error_code && (
                      <span className="rounded bg-slate-900 text-white px-2 py-0.5 text-[10px] font-mono font-bold">
                        {log.error_code}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-500">
                      {formatDateTimeVN(log.occurred_at)} • {log.logged_by_name}
                    </span>
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {log.title}
                  </div>
                  {log.action_taken && (
                    <p className="text-xs text-slate-600">{log.action_taken}</p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0 text-xs">
                  {log.downtime_minutes > 0 && (
                    <span className="rounded-lg bg-slate-100 px-2 py-1 font-semibold text-slate-700">
                      Dừng {log.downtime_minutes}p
                    </span>
                  )}
                  {log.cost_vnd > 0 && (
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatVnd(log.cost_vnd)}
                    </span>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(log.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Xóa"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel="Ghi Nhật ký Bảo trì Máy Amor"
      >
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
            <h3 className="text-base font-extrabold text-slate-900">
              Nhật ký Bảo trì Máy Amor CNC (BT-03)
            </h3>
          </div>
          <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Loại sự kiện
                </label>
                <select
                  value={logType}
                  onChange={(e) => setLogType(e.target.value as MaintenanceLogType)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
                >
                  {(Object.keys(MAINTENANCE_LOG_LABELS) as MaintenanceLogType[]).map(
                    (t) => (
                      <option key={t} value={t}>
                        {MAINTENANCE_LOG_LABELS[t]}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mã lỗi (nếu có)
                </label>
                <input
                  type="text"
                  value={errorCode}
                  onChange={(e) => setErrorCode(e.target.value)}
                  placeholder="VD: AL20.3"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nội dung sự kiện *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cách xử lý / Khắc phục
              </label>
              <textarea
                rows={2}
                value={actionTaken}
                onChange={(e) => setActionTaken(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Chi phí vật tư (VNĐ)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={costVnd}
                  onChange={(e) => setCostVnd(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Thời gian dừng máy (phút)
                </label>
                <input
                  type="number"
                  min={0}
                  value={downtimeMin}
                  onChange={(e) => setDowntimeMin(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </div>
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
                {saving ? "Đang lưu..." : "Lưu Nhật ký BT-03"}
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
