"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  MapPin,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { matchZoneIdFromLocation } from "@/lib/inventory/warehouseMapData";
import { RackSpotlightModal } from "@/components/inventory/RackSpotlightModal";
import { Modal } from "@/components/ui/Modal";

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function QrScannerModal({ open, onClose }: QrScannerModalProps) {
  const router = useRouter();
  const { inventory } = useWorkspace();
  const { showToast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [spotlightRack, setSpotlightRack] = useState<string | null>(null);

  const handleResolvedCode = (raw: string) => {
    const val = raw.trim();
    if (!val) return;
    const upper = val.toUpperCase();

    // 1. Link trực tiếp của app
    if (val.startsWith("http") && val.includes("/track/")) {
      const idx = val.indexOf("/track/");
      onClose();
      router.push(val.slice(idx));
      return;
    }

    // 2. Mã đơn Pipeline DH-...
    if (upper.startsWith("DH-")) {
      showToast({
        type: "success",
        title: `Đã quét mã đơn ${upper}`,
        description: "Đang mở Đường ống Điều phối 8 Cổng...",
      });
      onClose();
      router.push("/pipeline");
      return;
    }

    // 3. Mã Lệnh SX LSX-...
    if (upper.startsWith("LSX-")) {
      showToast({
        type: "success",
        title: `Đã quét Lệnh SX ${upper}`,
        description: "Đang mở danh sách Lệnh sản xuất...",
      });
      onClose();
      router.push("/orders");
      return;
    }

    // 4. Mã máy công cụ / vật tư phụ
    if (upper.startsWith("TOOL-") || upper.startsWith("VT-")) {
      showToast({
        type: "success",
        title: `Đã quét mã công cụ / VT phụ: ${upper}`,
        description: "Đang mở Kho Công Cụ & Vật tư phụ...",
      });
      onClose();
      router.push("/inventory");
      return;
    }

    // 5. Mã kệ CAD (VD: C2-H1, Kệ D1 - Tầng H2, HANG-LE-1)
    const { zoneId } = matchZoneIdFromLocation(val);
    if (zoneId) {
      setSpotlightRack(val);
      return;
    }

    // 6. Mã tấm PET trong tồn kho -> mở spotlight đúng kệ chứa mã PET đó
    const matchedPet = inventory.find(
      (i) => i.pet_code.toUpperCase() === upper
    );
    if (matchedPet) {
      if (matchedPet.rack_location) {
        setSpotlightRack(matchedPet.rack_location);
      } else {
        showToast({
          type: "info",
          title: `${matchedPet.pet_code} (${matchedPet.thickness_mm}mm): còn ${matchedPet.stock_sheets} tấm`,
          description: "Mã này chưa gắn vị trí kệ trên sơ đồ CAD.",
        });
        onClose();
        router.push("/inventory");
      }
      return;
    }

    showToast({
      type: "warning",
      title: `Đã nhận mã: ${val}`,
      description: "Chưa khớp mã DH-, LSX-, TOOL-, Kệ CAD hay mã PET nào.",
    });
  };

  useEffect(() => {
    if (!open) {
      setCameraActive(false);
      setCameraError(null);
      return;
    }

    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            "Trình duyệt không hỗ trợ mở camera trực tiếp — dùng ô nhập / súng quét mã vạch bên dưới."
          );
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraActive(true);
        }

        const win = window as unknown as {
          BarcodeDetector?: new (opts: {
            formats: string[];
          }) => BarcodeDetectorLike;
        };

        if (win.BarcodeDetector && videoRef.current) {
          const detector = new win.BarcodeDetector({
            formats: ["qr_code", "code_128", "ean_13"],
          });
          timer = setInterval(async () => {
            if (stopped || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              const first = codes[0]?.rawValue;
              if (first) {
                stopped = true;
                if (timer) clearInterval(timer);
                stream?.getTracks().forEach((t) => t.stop());
                handleResolvedCode(first);
              }
            } catch {
              // ignore frame errors
            }
          }, 450);
        } else {
          setCameraError(
            "Thiết bị này chưa bật BarcodeDetector tự động — bạn có thể gõ nhanh hoặc dùng súng quét QR vào ô bên dưới."
          );
        }
      } catch {
        setCameraError(
          "Không mở được camera (chưa cấp quyền hoặc không có camera) — dùng ô nhập / súng quét bên dưới."
        );
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        ariaLabel="Quét QR đa năng CVN Flow"
      >
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto">
          <div className="flex items-center justify-between px-4 py-3.5 bg-slate-900 text-white">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-amber-400" />
              <div>
                <div className="text-sm font-extrabold">
                  Quét QR Đa Năng CVN
                </div>
                <div className="text-[11px] text-slate-300">
                  Kiện hàng LSX • Đơn DH • Máy công cụ • Kệ CAD
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
              aria-label="Đóng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-4 space-y-3.5">
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-800">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  cameraActive ? "opacity-100" : "opacity-20"
                }`}
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 rounded-2xl border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
              </div>
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs px-4 text-center gap-1.5">
                  <Camera className="h-7 w-7 text-amber-400" />
                  <span>Đang chờ camera / sẵn sàng nhận mã từ súng quét</span>
                </div>
              )}
            </div>

            {cameraError && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900">
                {cameraError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleResolvedCode(manualCode);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Quét hoặc gõ mã (VD: C2-H1, BS010, LSX-..., DH-...)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2.5 text-xs font-mono font-bold uppercase focus:bg-white focus:border-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-white shrink-0"
              >
                Mở ngay
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
              <MapPin className="h-3 w-3 text-indigo-600" />
              <span>Hỗ trợ:</span>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">C2-H1</code>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">BS010</code>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">DH-26-...</code>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">TOOL-01</code>
            </div>
          </div>
        </div>
      </Modal>

      <RackSpotlightModal
        open={Boolean(spotlightRack)}
        rackLocation={spotlightRack ?? ""}
        petCode="Định vị QR Kệ"
        thicknessMm={9}
        onClose={() => setSpotlightRack(null)}
      />
    </>
  );
}
