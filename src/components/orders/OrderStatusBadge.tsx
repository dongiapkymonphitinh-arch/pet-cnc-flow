"use client";

import React from "react";
import { AlertClockIcon } from "./StatusIcons";
import {
  PAYMENT_BADGE_CLASSES,
  PAYMENT_LABELS,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
  isOrderOverdue,
  type OrderStatus,
  type PaymentStatus,
  type ProductionOrder,
} from "@/lib/types";

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold whitespace-nowrap ${STATUS_BADGE_CLASSES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${PAYMENT_BADGE_CLASSES[status]}`}
    >
      {PAYMENT_LABELS[status]}
    </span>
  );
}

export function OverdueBadge({
  order,
}: {
  order: Pick<ProductionOrder, "due_date" | "status">;
}) {
  if (!isOrderOverdue(order)) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white whitespace-nowrap">
      <AlertClockIcon className="h-3 w-3" />
      Quá hạn
    </span>
  );
}
