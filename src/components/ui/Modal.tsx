"use client";

import React, { useEffect } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  disableClose?: boolean;
  zIndexClass?: string;
  align?: "center" | "top";
  ariaLabel?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  disableClose = false,
  zIndexClass = "z-50",
  align = "center",
  ariaLabel = "Hộp thoại",
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !disableClose) {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose, disableClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.target === e.currentTarget && !disableClose) {
          onClose();
        }
      }}
      className={`fixed inset-0 ${zIndexClass} bg-slate-900/50 backdrop-blur-[2px] flex ${
        align === "top" ? "items-start pt-6 sm:pt-10" : "items-center"
      } justify-center p-2.5 sm:p-4 overflow-y-auto`}
    >
      {children}
    </div>
  );
}
