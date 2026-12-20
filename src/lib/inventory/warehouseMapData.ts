import {
  CVN_MAP_IMAGE,
  CVN_MAP_VIEWBOX,
  GENERATED_RACKS,
  GENERATED_ZONES,
  type GeneratedRack,
  type GeneratedTierCell,
  type GeneratedZone,
} from "./warehouseMapData.generated";

export {
  CVN_MAP_IMAGE,
  CVN_MAP_VIEWBOX,
  GENERATED_RACKS,
  GENERATED_ZONES,
  type GeneratedRack,
  type GeneratedTierCell,
  type GeneratedZone,
};

export type WarehouseZoneKind =
  | "RACK_3TIER"
  | "MEZZANINE"
  | "OFFCUT_ZONE"
  | "TOOL_ROOM"
  | "MACHINE"
  | "OFFICE"
  | "TEMP_ZONE";

export type WarehouseAreaGroup =
  | "Khu Trái (A–D)"
  | "Khu Giữa (E–F / CNC)"
  | "Khu Phải (G–J)"
  | "Văn phòng & Máy";

export interface WarehouseMapZone {
  id: string; // Mã định danh chuẩn từ bản vẽ CAD: A1..J3, HANG-LE-1..3, KHO-KIN...
  label: string;
  shortLabel: string;
  kind: WarehouseZoneKind;
  areaGroup: WarehouseAreaGroup;
  x: number;
  y: number;
  w: number;
  h: number;
  block?: string;
  tiers?: string[]; // ["H1", "H2", "H3"]
  horizontalTiers?: boolean;
  cells?: GeneratedTierCell[];
  description?: string;
}

function resolveRackAreaGroup(block: string): WarehouseAreaGroup {
  if (["A", "B", "C", "D"].includes(block)) return "Khu Trái (A–D)";
  if (["E", "F"].includes(block)) return "Khu Giữa (E–F / CNC)";
  return "Khu Phải (G–J)";
}

function resolveZoneAreaGroup(zone: GeneratedZone): WarehouseAreaGroup {
  if (zone.id === "GAC-TREN") return "Khu Trái (A–D)";
  if (["KHO-KIN", "MAY-QUAN-HANG", "MAY-CNC-1", "MAY-CNC-2"].includes(zone.id)) {
    return "Khu Giữa (E–F / CNC)";
  }
  if (
    ["HANG-LE-1", "HANG-LE-2", "HANG-LE-3", "KE-LE", "MAY-BAN-DINH"].includes(
      zone.id
    )
  ) {
    return "Khu Phải (G–J)";
  }
  return "Văn phòng & Máy";
}

/**
 * Dữ liệu tọa độ 2D sinh trực tiếp 100% từ bản vẽ CAD vector SƠ ĐỒ KHO CVN (19/11/2026)
 * 36 kệ (108 ô tầng H1/H2/H3) + 16 khu chức năng.
 */
export const CVN_WAREHOUSE_ZONES: WarehouseMapZone[] = [
  ...GENERATED_RACKS.map(
    (r): WarehouseMapZone => ({
      id: r.id,
      label: r.horizontal ? `Kệ ${r.id} (Ngang)` : `Kệ ${r.id}`,
      shortLabel: r.id,
      kind: "RACK_3TIER",
      areaGroup: resolveRackAreaGroup(r.block),
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      block: r.block,
      tiers: ["H1", "H2", "H3"],
      horizontalTiers: r.horizontal,
      cells: r.cells,
      description: `Dãy ${r.block} • 3 tầng H1 / H2 / H3`,
    })
  ),
  ...GENERATED_ZONES.map(
    (z): WarehouseMapZone => ({
      id: z.id,
      label: z.label,
      shortLabel: z.shortLabel,
      kind: z.kind,
      areaGroup: resolveZoneAreaGroup(z),
      x: z.x,
      y: z.y,
      w: z.w,
      h: z.h,
      tiers: z.kind === "MEZZANINE" ? ["Gác trên"] : undefined,
      description: z.description || undefined,
    })
  ),
];

export const RACK_PICKER_OPTIONS = CVN_WAREHOUSE_ZONES.filter(
  (z) =>
    z.kind === "RACK_3TIER" ||
    z.kind === "MEZZANINE" ||
    z.kind === "OFFCUT_ZONE"
);

const VALID_RACK_ID_SET = new Set(GENERATED_RACKS.map((r) => r.id));

/**
 * Khớp chuỗi rack_location tự do (VD: "Kệ C2 - Tầng H1", "C2-H1", "Gác trên", "I4 H2")
 * về đúng mã Zone ID & tầng (H1/H2/H3) trên Bản đồ Kho 2D CVN (bản vẽ CAD 19/11/2026).
 */
export function matchZoneIdFromLocation(rawLocation: string | null | undefined): {
  zoneId: string | null;
  tier: string | null;
} {
  const txt = (rawLocation ?? "").trim().toUpperCase();
  if (!txt) return { zoneId: null, tier: null };

  // Ưu tiên bắt tầng khi có từ khóa TẦNG hoặc hậu tố -H1 / /H2 / khoảng trắng cuối
  const explicitTier =
    txt.match(/T[ẦA]NG\s*(H?[123])\b/) ||
    txt.match(/[-/\s](H[123])\s*$/) ||
    txt.match(/\b[A-J]\d\s*[-/]?\s*(H[123])\b/);
  let tier: string | null = null;
  if (explicitTier) {
    const rawTier = explicitTier[1];
    tier = rawTier.startsWith("H") ? rawTier : `H${rawTier}`;
  }

  if (txt.includes("GÁC") || txt.includes("GAC")) {
    return { zoneId: "GAC-TREN", tier: "Gác trên" };
  }
  if (txt.includes("KỆ LẺ") || txt.includes("KE LE") || txt.includes("KE-LE")) {
    return { zoneId: "KE-LE", tier };
  }
  if (
    txt.includes("HÀNG LẺ 1") ||
    txt.includes("HANG LE 1") ||
    txt.includes("HANG-LE-1")
  ) {
    return { zoneId: "HANG-LE-1", tier };
  }
  if (
    txt.includes("HÀNG LẺ 2") ||
    txt.includes("HANG LE 2") ||
    txt.includes("HANG-LE-2")
  ) {
    return { zoneId: "HANG-LE-2", tier };
  }
  if (
    txt.includes("HÀNG LẺ 3") ||
    txt.includes("HANG LE 3") ||
    txt.includes("HANG-LE-3")
  ) {
    return { zoneId: "HANG-LE-3", tier };
  }
  if (
    txt.includes("KHO KÍN") ||
    txt.includes("KHO-KIN") ||
    txt.includes("TỦ DỤNG CỤ")
  ) {
    return { zoneId: "KHO-KIN", tier };
  }

  // Loại bỏ phần "TẦNG H1/H2/H3" và hậu tố "- H1" trước khi tách mã kệ (tránh nhầm Kệ H1..H4 với Tầng H1..H3)
  const cleaned = txt
    .replace(/T[ẦA]NG\s*H?[123]\b/g, "")
    .replace(/[-/]\s*H[123]\b/g, "");
  const rackMatch = cleaned.match(
    /\b(A[12]|B[12]|C[1-6]|D[1-6]|E1|F1|G[1-3]|H[1-4]|I[1-8]|J[1-3])\b/
  );
  if (rackMatch && VALID_RACK_ID_SET.has(rackMatch[1])) {
    return { zoneId: rackMatch[1], tier };
  }

  return { zoneId: null, tier };
}
