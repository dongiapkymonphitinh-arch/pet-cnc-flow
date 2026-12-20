import { CVN_COMMERCIAL_TERMS } from "@/lib/ai/cvnKnowledgeBase";
import type {
  PipelineGate,
  ProductionOrder,
  ProjectPipeline,
  SaleAiWarning,
  UserRole,
} from "@/lib/types";

export interface GateMeta {
  gate: PipelineGate;
  step: number;
  label: string;
  shortLabel: string;
  ownerLabel: string;
  badgeClass: string;
  notifyRoles: UserRole[];
  nextHint: string;
}

export const PIPELINE_GATES: GateMeta[] = [
  {
    gate: "SALE_INTAKE",
    step: 1,
    label: "1. Sale chốt đơn",
    shortLabel: "1. Sale",
    ownerLabel: "Sale / QS",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    notifyRoles: ["MANAGER", "QS"],
    nextHint: "Chuyển sang Khảo sát đo đạc thực tế công trình",
  },
  {
    gate: "SITE_SURVEY",
    step: 2,
    label: "2. Khảo sát & Đo đạc",
    shortLabel: "2. Đo đạc",
    ownerLabel: "Thi công / KT",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    notifyRoles: ["MANAGER", "QS", "ACCOUNTANT"],
    nextHint: "Chốt kích thước đo thực tế (đã gồm len chân) → Chờ cọc",
  },
  {
    gate: "DEPOSIT_LOCK",
    step: 3,
    label: "3. Chờ Cọc (VietQR)",
    shortLabel: "3. Chờ Cọc",
    ownerLabel: "Kế toán",
    badgeClass: "bg-violet-50 text-violet-800 border-violet-200",
    notifyRoles: ["ACCOUNTANT"],
    nextHint: "Kế toán xác nhận tiền cọc vào MB Bank → Mở khóa SX",
  },
  {
    gate: "DESIGN_PRODUCTION",
    step: 4,
    label: "4. Vẽ Shop & Cắt CNC",
    shortLabel: "4. SX/CNC",
    ownerLabel: "Kỹ thuật / Xưởng",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    notifyRoles: ["MANAGER", "WAREHOUSE", "CNC"],
    nextHint: "Cắt CNC hoàn tất & QC-2 đạt → Chuẩn bị xuất xưởng",
  },
  {
    gate: "SHIPPED_TO_SITE",
    step: 5,
    label: "5. Đã xuất đi công trình",
    shortLabel: "5. Giao hàng",
    ownerLabel: "Kho / Thi công",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    notifyRoles: ["ACCOUNTANT", "MANAGER"],
    nextHint: "Đội thi công lắp đặt & ký nghiệm thu công trình",
  },
  {
    gate: "INSTALLED_ACCEPTED",
    step: 6,
    label: "6. Đã nghiệm thu CT",
    shortLabel: "6. Nghiệm thu",
    ownerLabel: "Kế toán / Sale",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
    notifyRoles: ["ACCOUNTANT", "MANAGER", "GM"],
    nextHint: "Xuất hóa đơn & gửi Đề nghị thanh toán đợt cuối trong 24h",
  },
  {
    gate: "AR_COLLECTION",
    step: 7,
    label: "7. Đang thu công nợ",
    shortLabel: "7. Thu nợ",
    ownerLabel: "Kế toán / Sale",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
    notifyRoles: ["ACCOUNTANT", "MANAGER", "GM"],
    nextHint: "Thu đủ tiền còn lại → Đóng hồ sơ quyết toán",
  },
  {
    gate: "CLOSED_PAID",
    step: 8,
    label: "8. Hoàn tất & Đã thu đủ",
    shortLabel: "8. Xong 100%",
    ownerLabel: "Lưu trữ",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    notifyRoles: ["GM"],
    nextHint: "Hồ sơ đã quyết toán & khóa lưu trữ",
  },
];

export function getGateMeta(gate: PipelineGate): GateMeta {
  return PIPELINE_GATES.find((g) => g.gate === gate) ?? PIPELINE_GATES[0];
}

/**
 * Bộ AI Luật Kỹ Thuật CVN soát ngay đầu vào của Sale (Chặn chốt bừa, thiếu thông tin)
 */
export function auditSaleInputByCvnRules(input: {
  projectName: string;
  customerPhone: string;
  siteAddress: string;
  itemSummary: string;
  thicknessMm: number;
  estimatedAreaM2: number;
  contractValueBeforeVat: number;
  targetDeliveryDate: string;
  notes: string;
}): SaleAiWarning[] {
  const warnings: SaleAiWarning[] = [];
  const fullText = `${input.projectName} ${input.itemSummary} ${input.notes}`.toLowerCase();

  if (input.thicknessMm === 24 || /\b24\s*mm\b/.test(fullText)) {
    warnings.push({
      severity: "BLOCKER",
      message:
        "CVN KHÔNG kinh doanh tấm PET 24mm (Quy chuẩn R08). Chỉ bán 9mm / 12mm (hoặc ép 18mm/27mm tại xưởng).",
    });
  }

  if (/trọn gói cách âm|sàn cách âm|acoseam|cửa cách âm/.test(fullText)) {
    warnings.push({
      severity: "BLOCKER",
      message:
        "Ngoài phạm vi dịch vụ (R08): CVN CHỈ thi công tiêu âm & bán vật tư cách âm, KHÔNG nhận thi công trọn gói cách âm / sàn cách âm / trần ACOSEAM.",
    });
  }

  if (/không cháy|không bắt lửa|iso\s*9001|en\s*13501|cam kết\s*rt60/.test(fullText)) {
    warnings.push({
      severity: "BLOCKER",
      message:
        "Vi phạm quy chuẩn chứng chỉ (R10): CẤM ghi 'không cháy / không bắt lửa', EN 13501, ISO 9001 hay cam kết RT60. Dùng đúng ASTM E84 Class A (SGS 2021) & QCVN 06:2022.",
    });
  }

  if (!input.siteAddress.trim() || !input.customerPhone.trim()) {
    warnings.push({
      severity: "WARNING",
      message:
        "Thiếu SĐT khách hoặc Địa chỉ công trình — Giám sát thi công sẽ không thể liên hệ đi khảo sát.",
    });
  }

  if (input.estimatedAreaM2 > 0 && input.contractValueBeforeVat > 0) {
    const perM2 = input.contractValueBeforeVat / input.estimatedAreaM2;
    if (perM2 < 550_000) {
      warnings.push({
        severity: "WARNING",
        message: `Đơn giá bán tạm tính ~${Math.round(perM2).toLocaleString(
          "vi-VN"
        )} đ/m² thấp hơn sàn lịch sử CVN (550k/m²). Kiểm tra lại biên lãi ÷ 0,6!`,
      });
    }
  }

  if (input.targetDeliveryDate) {
    const diffDays =
      (new Date(`${input.targetDeliveryDate}T00:00:00+07:00`).getTime() -
        Date.now()) /
      86_400_000;
    if (diffDays < 3) {
      warnings.push({
        severity: "WARNING",
        message:
          "Hạn giao dưới 3 ngày — cần xác nhận với Quản lý SX trước khi hứa khách (thời gian SX tính từ sau khi đo thực tế + nhận cọc).",
      });
    }
  }

  return warnings;
}

/**
 * Tạo link ảnh VietQR MB Bank 5531686868 tự điền sẵn số tiền & nội dung chứa Mã Đơn
 * giúp Kế toán nhìn sao kê biết ngay tiền cọc / quyết toán là của đơn nào!
 */
export function buildMbBankVietQrUrl(
  amountVnd: number,
  transferMemo: string
): string {
  const safeAmount = Math.max(0, Math.round(amountVnd));
  const cleanMemo = transferMemo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);

  const params = new URLSearchParams({
    amount: String(safeAmount),
    addInfo: cleanMemo,
    accountName: CVN_COMMERCIAL_TERMS.bankOwner,
  });

  return `https://img.vietqr.io/image/MB-${CVN_COMMERCIAL_TERMS.bankAccount}-compact2.png?${params.toString()}`;
}

export function buildZaloPaymentMessage(
  project: ProjectPipeline,
  phase: "DEPOSIT" | "FINAL"
): string {
  const remaining = Math.max(
    0,
    Number(project.contract_value_after_vat) - Number(project.paid_amount_vnd)
  );
  const amount =
    phase === "DEPOSIT"
      ? Math.max(0, Number(project.deposit_required_vnd) || Math.round(Number(project.contract_value_before_vat) * 0.5))
      : remaining;
  const memo =
    phase === "DEPOSIT"
      ? `CVN ${project.project_code} COC`
      : `CVN ${project.project_code} QUYET TOAN`;

  return [
    `Kính gửi Quý khách ${project.customer_name},`,
    phase === "DEPOSIT"
      ? `CVN Acoustics xin gửi thông tin tạm ứng đơn hàng ${project.project_code} — ${project.project_name} để xưởng mở khóa lịch sản xuất:`
      : `Công trình ${project.project_name} (Mã đơn ${project.project_code}) đã hoàn tất thi công & nghiệm thu. CVN Acoustics kính gửi đề nghị thanh toán phần còn lại:`,
    `• Số tiền thanh toán: ${amount.toLocaleString("vi-VN")} VNĐ`,
    `• Ngân hàng: ${CVN_COMMERCIAL_TERMS.bankName}`,
    `• Số tài khoản: ${CVN_COMMERCIAL_TERMS.bankAccount}`,
    `• Chủ tài khoản: ${CVN_COMMERCIAL_TERMS.bankOwner}`,
    `• Nội dung chuyển khoản (giữ đúng mã để Kế toán duyệt ngay): ${memo}`,
    `Trân trọng cảm ơn Quý khách!`,
  ].join("\n");
}

export interface PipelineBottleneckAlert {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  targetRoles: UserRole[];
  ownerLabel: string;
  title: string;
  detail: string;
  moneyAtRiskVnd: number;
}

/**
 * Radar Điểm Nghẽn Toàn Công Ty — phát hiện ngay 4 điểm chết anh đã mô tả:
 * 1) Kế toán đã nhận cọc nhưng SX chưa tạo/chạy lệnh > 24h
 * 2) Cắt CNC đã xong 100% nhưng chưa giao ra công trình
 * 3) Đã nghiệm thu công trình nhưng treo công nợ chưa đòi (> 3 ngày cảnh báo, > 7 ngày ĐỎ)
 * 4) Sale chốt xong nhưng chưa ai đi đo đạc > 48h
 */
export function detectPipelineBottlenecks(
  projects: ProjectPipeline[],
  orders: ProductionOrder[]
): PipelineBottleneckAlert[] {
  const alerts: PipelineBottleneckAlert[] = [];
  const now = Date.now();

  for (const p of projects) {
    if (p.current_gate === "CLOSED_PAID") continue;

    const remainingDebt = Math.max(
      0,
      Number(p.contract_value_after_vat || 0) - Number(p.paid_amount_vnd || 0)
    );

    const linkedCodes = p.linked_order_codes
      .split(/[\s,;]+/)
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);

    const matchedOrders = orders.filter(
      (o) =>
        linkedCodes.includes(o.order_code.toUpperCase()) ||
        (p.qs_project_id && o.qs_project_id === p.qs_project_id)
    );

    // 1. Accepted on site but unpaid! (FORGOTTEN AR DEBT ALARM)
    if (
      (p.current_gate === "INSTALLED_ACCEPTED" ||
        p.current_gate === "AR_COLLECTION") &&
      remainingDebt > 0
    ) {
      const refTime = p.accepted_at
        ? new Date(p.accepted_at).getTime()
        : new Date(p.updated_at).getTime();
      const daysUnpaid = Math.max(0, Math.floor((now - refTime) / 86_400_000));

      alerts.push({
        id: `ar-${p.id}`,
        projectId: p.id,
        projectCode: p.project_code,
        projectName: p.project_name,
        severity: daysUnpaid >= 7 ? "CRITICAL" : daysUnpaid >= 3 ? "HIGH" : "MEDIUM",
        targetRoles: ["ACCOUNTANT", "MANAGER", "GM"],
        ownerLabel: "Kế toán & Sale",
        title: `Đã nghiệm thu ${daysUnpaid} ngày — còn treo ${remainingDebt.toLocaleString("vi-VN")} đ`,
        detail:
          daysUnpaid >= 7
            ? "BÁO ĐỘNG ĐỎ: Quá 7 ngày chưa thu hồi công nợ! Cần Kế toán & Sale gọi chốt thanh toán ngay tránh khách đổi nhân sự."
            : "Cần xuất hóa đơn, gửi ĐNTT kèm VietQR MB Bank & nhắc khách thanh toán.",
        moneyAtRiskVnd: remainingDebt,
      });
    }

    // 2. Deposit confirmed -> Production idle > 24h
    if (
      p.current_gate === "DESIGN_PRODUCTION" &&
      p.deposit_confirmed &&
      matchedOrders.length === 0 &&
      p.deposit_confirmed_at
    ) {
      const hrs = (now - new Date(p.deposit_confirmed_at).getTime()) / 3_600_000;
      if (hrs >= 24) {
        alerts.push({
          id: `dep-idle-${p.id}`,
          projectId: p.id,
          projectCode: p.project_code,
          projectName: p.project_name,
          severity: "HIGH",
          targetRoles: ["MANAGER", "QS"],
          ownerLabel: "Quản lý SX / Kỹ thuật",
          title: `Đã nhận cọc ${Math.round(hrs)}h nhưng chưa phát Lệnh SX!`,
          detail:
            "Kế toán đã xác nhận nhận cọc — Kỹ thuật cần chốt shop & phát Lệnh SX ngay tránh trễ tiến độ.",
          moneyAtRiskVnd: 0,
        });
      }
    }

    // 3. Linked CNC orders 100% COMPLETED -> Still sitting in workshop!
    if (
      p.current_gate === "DESIGN_PRODUCTION" &&
      matchedOrders.length > 0 &&
      matchedOrders.every((o) => o.status === "COMPLETED")
    ) {
      alerts.push({
        id: `cnc-ready-${p.id}`,
        projectId: p.id,
        projectCode: p.project_code,
        projectName: p.project_name,
        severity: "HIGH",
        targetRoles: ["WAREHOUSE", "MANAGER", "ACCOUNTANT"],
        ownerLabel: "Kho & Điều phối Thi công",
        title: `Đã cắt CNC xong 100% (${matchedOrders.length} lệnh) — Chờ xuất xưởng!`,
        detail:
          "Hàng đã cắt xong, cần điều xe giao lên công trình & báo đội thi công lên lịch lắp đặt.",
        moneyAtRiskVnd: 0,
      });
    }

    // 4. Waiting for Site Survey > 48h
    if (p.current_gate === "SITE_SURVEY") {
      const hrs = (now - new Date(p.updated_at).getTime()) / 3_600_000;
      if (hrs >= 48) {
        alerts.push({
          id: `survey-delay-${p.id}`,
          projectId: p.id,
          projectCode: p.project_code,
          projectName: p.project_name,
          severity: "MEDIUM",
          targetRoles: ["MANAGER", "QS"],
          ownerLabel: "Giám sát Thi công",
          title: `Chờ khảo sát đo đạc đã ${Math.round(hrs)}h`,
          detail:
            "Cần điều thợ/giám sát đi đo thực tế & điền Phiếu Đo Số để Kỹ thuật có kích thước vẽ shop.",
          moneyAtRiskVnd: 0,
        });
      }
    }
  }

  return alerts.sort((a, b) => {
    const rank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}
