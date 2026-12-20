export type WarehouseZoneKind =
  | "RACK_3TIER"
  | "MEZZANINE"
  | "OFFCUT_ZONE"
  | "TOOL_ROOM"
  | "MACHINE"
  | "OFFICE"
  | "TEMP_ZONE";

export interface WarehouseMapZone {
  id: string; // Mã định danh chuẩn: A1, C2, H4, HANG-LE-1, KHO-KIN...
  label: string;
  shortLabel: string;
  kind: WarehouseZoneKind;
  areaGroup: "Khu Trái (A–D)" | "Khu Giữa (E / CNC)" | "Khu Phải (F–K)" | "Văn phòng & Máy";
  x: number;
  y: number;
  w: number;
  h: number;
  tiers?: string[]; // ["H1", "H2", "H3"]
  horizontalTiers?: boolean;
  description?: string;
}

/**
 * Dữ liệu tọa độ 2D bám sát 100% bản vẽ CAD SƠ ĐỒ KHO CVN (19/11/2026)
 * Khung canvas: 1000 × 545
 */
export const CVN_WAREHOUSE_ZONES: WarehouseMapZone[] = [
  // --- KHU GÁC TRÊN & DÃY TRÁI (A–D) ---
  {
    id: "GAC-TREN",
    label: "Kệ Gác Trên",
    shortLabel: "KỆ GÁC TRÊN",
    kind: "MEZZANINE",
    areaGroup: "Khu Trái (A–D)",
    x: 42,
    y: 44,
    w: 304,
    h: 58,
    tiers: ["Gác trên"],
    description: "Khu kệ tầng gác (lên bằng cầu thang bên phải)",
  },
  // Cột A
  { id: "A1", label: "Kệ A1", shortLabel: "A1", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 44, y: 120, w: 30, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "A2", label: "Kệ A2", shortLabel: "A2", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 76, y: 120, w: 30, h: 74, tiers: ["H1", "H2", "H3"] },
  // Cột B
  { id: "B1", label: "Kệ B1", shortLabel: "B1", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 118, y: 120, w: 30, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "B2", label: "Kệ B2", shortLabel: "B2", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 118, y: 198, w: 30, h: 74, tiers: ["H1", "H2", "H3"] },
  // Cột C (Dãy đôi 6 cụm)
  { id: "C1", label: "Kệ C1", shortLabel: "C1", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 162, y: 120, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "C2", label: "Kệ C2", shortLabel: "C2", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 202, y: 120, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "C3", label: "Kệ C3", shortLabel: "C3", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 162, y: 198, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "C4", label: "Kệ C4", shortLabel: "C4", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 202, y: 198, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "C5", label: "Kệ C5", shortLabel: "C5", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 162, y: 276, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "C6", label: "Kệ C6", shortLabel: "C6", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 202, y: 276, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  // Cột D (Dãy đôi 6 cụm)
  { id: "D1", label: "Kệ D1", shortLabel: "D1", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 256, y: 120, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "D2", label: "Kệ D2", shortLabel: "D2", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 296, y: 120, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "D3", label: "Kệ D3", shortLabel: "D3", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 256, y: 198, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "D4", label: "Kệ D4", shortLabel: "D4", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 296, y: 198, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "D5", label: "Kệ D5", shortLabel: "D5", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 256, y: 276, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },
  { id: "D6", label: "Kệ D6", shortLabel: "D6", kind: "RACK_3TIER", areaGroup: "Khu Trái (A–D)", x: 296, y: 276, w: 38, h: 74, tiers: ["H1", "H2", "H3"] },

  // --- KHU GIỮA (KHO KÍN, E1, MÁY QUẤN HÀNG, 2 BÀN CNC) ---
  {
    id: "KHO-KIN",
    label: "Kho Kín (Công cụ & VT phụ)",
    shortLabel: "KHO",
    kind: "TOOL_ROOM",
    areaGroup: "Khu Giữa (E / CNC)",
    x: 376,
    y: 44,
    w: 60,
    h: 138,
    description: "Phòng kho kín lưu máy công cụ, keo BOND, ốc vít, phụ kiện",
  },
  { id: "E1", label: "Kệ E1 (Cạnh Máy quấn)", shortLabel: "E1", kind: "RACK_3TIER", areaGroup: "Khu Giữa (E / CNC)", x: 374, y: 234, w: 32, h: 74, tiers: ["H1", "H2", "H3"] },
  {
    id: "MAY-QUAN",
    label: "Máy Quấn Hàng",
    shortLabel: "MÁY QUẤN",
    kind: "MACHINE",
    areaGroup: "Khu Giữa (E / CNC)",
    x: 356,
    y: 316,
    w: 72,
    h: 32,
  },
  {
    id: "MAY-CNC-1",
    label: "Bàn Máy Cắt CNC #1 (Amor)",
    shortLabel: "MÁY CNC #1",
    kind: "MACHINE",
    areaGroup: "Khu Giữa (E / CNC)",
    x: 492,
    y: 386,
    w: 74,
    h: 126,
    description: "Máy SHANDONG AMOR CNC cắt dao rung EOT / dao V",
  },
  {
    id: "MAY-CNC-2",
    label: "Bàn Máy Cắt CNC #2 / Gá Phôi",
    shortLabel: "MÁY CNC #2",
    kind: "MACHINE",
    areaGroup: "Khu Giữa (E / CNC)",
    x: 616,
    y: 386,
    w: 74,
    h: 126,
    description: "Bàn máy / Khu chuẩn bị phôi & QC sau cắt",
  },

  // --- KHU PHẢI (3 KHU HÀNG LẺ + DÃY F, G, H, K + KỆ LẺ) ---
  { id: "HANG-LE-1", label: "Khu Hàng Lẻ 1", shortLabel: "HÀNG LẺ 1", kind: "OFFCUT_ZONE", areaGroup: "Khu Phải (F–K)", x: 566, y: 44, w: 50, h: 28, description: "Phôi dư / Hàng lẻ ≥ 300×300mm" },
  { id: "HANG-LE-2", label: "Khu Hàng Lẻ 2", shortLabel: "HÀNG LẺ 2", kind: "OFFCUT_ZONE", areaGroup: "Khu Phải (F–K)", x: 662, y: 44, w: 50, h: 28, description: "Phôi dư / Hàng lẻ ≥ 300×300mm" },
  { id: "HANG-LE-3", label: "Khu Hàng Lẻ 3", shortLabel: "HÀNG LẺ 3", kind: "OFFCUT_ZONE", areaGroup: "Khu Phải (F–K)", x: 778, y: 44, w: 50, h: 28, description: "Phôi dư / Hàng lẻ ≥ 300×300mm" },

  // Dãy F
  { id: "F1", label: "Kệ F1", shortLabel: "F1", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 566, y: 84, w: 50, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "F2", label: "Kệ F2", shortLabel: "F2", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 566, y: 160, w: 50, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "F3", label: "Kệ F3", shortLabel: "F3", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 566, y: 236, w: 50, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "F0", label: "Kệ F0 (Ngang)", shortLabel: "F0", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 506, y: 260, w: 56, h: 48, tiers: ["H3", "H2", "H1"], horizontalTiers: true },

  // Dãy G + Máy bắn đinh
  { id: "G1", label: "Kệ G1", shortLabel: "G1", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 662, y: 84, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "G2", label: "Kệ G2", shortLabel: "G2", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 702, y: 84, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "G3", label: "Kệ G3", shortLabel: "G3", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 662, y: 160, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "G4", label: "Kệ G4", shortLabel: "G4", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 702, y: 160, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "MAY-BAN-DINH", label: "Khu Máy Bắn Đinh", shortLabel: "MÁY BẮN ĐINH", kind: "MACHINE", areaGroup: "Khu Phải (F–K)", x: 662, y: 242, w: 78, h: 28 },

  // Dãy H (8 cụm lớn)
  { id: "H1", label: "Kệ H1", shortLabel: "H1", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 778, y: 84, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H2", label: "Kệ H2", shortLabel: "H2", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 818, y: 84, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H3", label: "Kệ H3", shortLabel: "H3", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 778, y: 160, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H4", label: "Kệ H4", shortLabel: "H4", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 818, y: 160, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H5", label: "Kệ H5", shortLabel: "H5", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 778, y: 236, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H6", label: "Kệ H6", shortLabel: "H6", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 818, y: 236, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H7", label: "Kệ H7", shortLabel: "H7", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 778, y: 312, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },
  { id: "H8", label: "Kệ H8", shortLabel: "H8", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 818, y: 312, w: 38, h: 72, tiers: ["H1", "H2", "H3"] },

  // Dãy K + Kệ Lẻ
  { id: "K1", label: "Kệ K1", shortLabel: "K1", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 894, y: 84, w: 30, h: 70, tiers: ["H1", "H2", "H3"] },
  { id: "K2", label: "Kệ K2", shortLabel: "K2", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 894, y: 158, w: 30, h: 70, tiers: ["H1", "H2", "H3"] },
  { id: "K3", label: "Kệ K3", shortLabel: "K3", kind: "RACK_3TIER", areaGroup: "Khu Phải (F–K)", x: 894, y: 232, w: 30, h: 70, tiers: ["H1", "H2", "H3"] },
  { id: "KE-LE", label: "Kệ Lẻ (Sát tường phải)", shortLabel: "KỆ LẺ", kind: "OFFCUT_ZONE", areaGroup: "Khu Phải (F–K)", x: 928, y: 92, w: 28, h: 112, description: "Kệ đứng để tấm lẻ / mảnh thừa" },

  // --- VĂN PHÒNG & MÁY PHỤ TRỢ (DƯỚI CÙNG) ---
  { id: "VP-GD", label: "Văn phòng Giám đốc", shortLabel: "VP GIÁM ĐỐC", kind: "OFFICE", areaGroup: "Văn phòng & Máy", x: 144, y: 404, w: 88, h: 108 },
  { id: "VP-CHUNG", label: "Văn phòng (KT / QS / Sale)", shortLabel: "VĂN PHÒNG", kind: "OFFICE", areaGroup: "Văn phòng & Máy", x: 235, y: 404, w: 162, h: 108 },
  { id: "BANG-MAU", label: "Bảng Lưu Mẫu & Kế Hoạch Cắt", shortLabel: "BẢNG MẪU", kind: "OFFICE", areaGroup: "Văn phòng & Máy", x: 402, y: 404, w: 66, h: 108 },
  { id: "MAY-NEN-KHI", label: "Máy Nén Khí", shortLabel: "MÁY NÉN KHÍ", kind: "MACHINE", areaGroup: "Văn phòng & Máy", x: 716, y: 468, w: 72, h: 44 },
  { id: "LO-NUNG", label: "Lò Nung", shortLabel: "LÒ NUNG", kind: "MACHINE", areaGroup: "Văn phòng & Máy", x: 806, y: 452, w: 50, h: 60 },
  { id: "MAY-EP-3D", label: "Máy Ép 3D (8 MPa)", shortLabel: "MÁY ÉP 3D", kind: "MACHINE", areaGroup: "Văn phòng & Máy", x: 874, y: 464, w: 82, h: 48, description: "Máy ép nhiệt 8 MPa dán tấm 18mm / 27mm & tạo hình 3D" },
];

export const RACK_PICKER_OPTIONS = CVN_WAREHOUSE_ZONES.filter(
  (z) => z.kind === "RACK_3TIER" || z.kind === "MEZZANINE" || z.kind === "OFFCUT_ZONE"
);

/**
 * Khớp chuỗi rack_location tự do (VD: "Kệ C2 - Tầng H1", "C2-H1", "Gác trên", "H4 H2")
 * về đúng mã Zone ID trên Bản đồ Kho 2D CVN.
 */
export function matchZoneIdFromLocation(rawLocation: string | null | undefined): {
  zoneId: string | null;
  tier: string | null;
} {
  const txt = (rawLocation ?? "").trim().toUpperCase();
  if (!txt) return { zoneId: null, tier: null };

  const tierMatch = txt.match(/\b(H1|H2|H3)\b/) || txt.match(/T[ẦA]NG\s*(1|2|3)/);
  let tier: string | null = null;
  if (tierMatch) {
    tier = tierMatch[1].startsWith("H") ? tierMatch[1] : `H${tierMatch[1]}`;
  }

  if (txt.includes("GÁC") || txt.includes("GAC")) {
    return { zoneId: "GAC-TREN", tier: "Gác trên" };
  }
  if (txt.includes("KỆ LẺ") || txt.includes("KE LE") || txt.includes("KE-LE")) {
    return { zoneId: "KE-LE", tier };
  }
  if (txt.includes("HÀNG LẺ 1") || txt.includes("HANG LE 1") || txt.includes("HANG-LE-1")) {
    return { zoneId: "HANG-LE-1", tier };
  }
  if (txt.includes("HÀNG LẺ 2") || txt.includes("HANG LE 2") || txt.includes("HANG-LE-2")) {
    return { zoneId: "HANG-LE-2", tier };
  }
  if (txt.includes("HÀNG LẺ 3") || txt.includes("HANG LE 3") || txt.includes("HANG-LE-3")) {
    return { zoneId: "HANG-LE-3", tier };
  }
  if (txt.includes("KHO KÍN") || txt.includes("KHO-KIN") || txt.includes("TỦ DỤNG CỤ")) {
    return { zoneId: "KHO-KIN", tier };
  }

  // Match rack code like A1, A2, B1, C1..C6, D1..D6, E1, F0..F3, G1..G4, H1..H8, K1..K3
  // Note: avoid confusing tier "H1/H2/H3" with rack "H1/H2/H3" when written after "TẦNG"
  const cleaned = txt.replace(/T[ẦA]NG\s*H?[123]/g, "").replace(/[-/]\s*H[123]\b/g, "");
  const rackMatch = cleaned.match(
    /\b(A[12]|B[12]|C[1-6]|D[1-6]|E1|F[0-3]|G[1-4]|H[1-8]|K[1-3])\b/
  );
  if (rackMatch) {
    return { zoneId: rackMatch[1], tier };
  }

  return { zoneId: null, tier };
}
