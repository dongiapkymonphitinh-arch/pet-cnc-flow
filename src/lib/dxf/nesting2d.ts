export interface NestingPartInput {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  qty: number;
}

export interface NestingOptions {
  sheetWidthMm: number; // Mặc định 1220mm
  sheetHeightMm: number; // Mặc định 2440mm
  kerfMm: number; // Mạch dao cắt CNC (mặc định 4mm)
  marginMm: number; // Lề gọt mép tấm (mặc định 5mm)
  allowRotation: boolean; // Cho phép xoay 90 độ (tắt nếu cần giữ chiều vân)
  minOffcutMm: number; // Ngưỡng giữ phôi dư chuẩn CVN (mặc định 300mm)
}

export interface PlacedPart {
  partId: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
  colorIndex: number;
}

export interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NestedSheet {
  sheetIndex: number;
  widthMm: number;
  heightMm: number;
  parts: PlacedPart[];
  usableOffcuts: FreeRect[];
  usedAreaM2: number;
  utilizationPct: number;
}

export interface AggregatedOffcut {
  widthMm: number;
  heightMm: number;
  qty: number;
  areaM2Each: number;
}

export interface NestingResult {
  sheets: NestedSheet[];
  unplacedParts: Array<{ label: string; widthMm: number; heightMm: number; reason: string }>;
  totalSheets: number;
  totalPartsPlaced: number;
  totalSheetAreaM2: number;
  totalPartsAreaM2: number;
  grossWastePct: number;
  usableOffcutsAreaM2: number;
  netWastePct: number;
  aggregatedOffcuts: AggregatedOffcut[];
}

interface InternalPiece {
  partId: string;
  label: string;
  w: number;
  h: number;
  colorIndex: number;
}

function splitGuillotine(
  freeRect: FreeRect,
  placedW: number,
  placedH: number,
  kerf: number
): FreeRect[] {
  const rightW = freeRect.w - placedW - kerf;
  const bottomH = freeRect.h - placedH - kerf;
  const result: FreeRect[] = [];

  // Chia theo đường cắt ngang hay dọc sao cho mảnh dư lớn nhất (tốt cho giữ phôi dư CVN)
  if (rightW * freeRect.h >= freeRect.w * bottomH) {
    // Cắt dọc trước: mảnh phải cao full, mảnh dưới rộng = placedW
    if (rightW > 0) {
      result.push({
        x: freeRect.x + placedW + kerf,
        y: freeRect.y,
        w: rightW,
        h: freeRect.h,
      });
    }
    if (bottomH > 0) {
      result.push({
        x: freeRect.x,
        y: freeRect.y + placedH + kerf,
        w: placedW,
        h: bottomH,
      });
    }
  } else {
    // Cắt ngang trước: mảnh dưới rộng full, mảnh phải cao = placedH
    if (bottomH > 0) {
      result.push({
        x: freeRect.x,
        y: freeRect.y + placedH + kerf,
        w: freeRect.w,
        h: bottomH,
      });
    }
    if (rightW > 0) {
      result.push({
        x: freeRect.x + placedW + kerf,
        y: freeRect.y,
        w: rightW,
        h: placedH,
      });
    }
  }

  return result.filter((r) => r.w >= 10 && r.h >= 10);
}

/**
 * Thuật toán Xếp Tấm 2D Guillotine (Best Short Side Fit) chuẩn xưởng cắt CNC PET 1220×2440mm.
 */
export function runGuillotineNesting2D(
  inputs: NestingPartInput[],
  opts: Partial<NestingOptions> = {}
): NestingResult {
  const sheetW = opts.sheetWidthMm ?? 1220;
  const sheetH = opts.sheetHeightMm ?? 2440;
  const kerf = Math.max(0, opts.kerfMm ?? 4);
  const margin = Math.max(0, opts.marginMm ?? 5);
  const allowRotation = opts.allowRotation ?? true;
  const minOffcut = Math.max(100, opts.minOffcutMm ?? 300);

  const usableW = sheetW - margin * 2;
  const usableH = sheetH - margin * 2;

  const pieces: InternalPiece[] = [];
  const unplacedParts: NestingResult["unplacedParts"] = [];

  inputs.forEach((inp, idx) => {
    const w = Math.round(inp.widthMm);
    const h = Math.round(inp.heightMm);
    const qty = Math.max(0, Math.min(500, Math.round(inp.qty)));
    if (w <= 0 || h <= 0 || qty <= 0) return;

    const fitsNormal = w <= usableW && h <= usableH;
    const fitsRotated = allowRotation && h <= usableW && w <= usableH;
    if (!fitsNormal && !fitsRotated) {
      unplacedParts.push({
        label: inp.label || `Chi tiết #${idx + 1}`,
        widthMm: w,
        heightMm: h,
        reason: `Lớn hơn khổ tấm khả dụng ${usableW}×${usableH}mm`,
      });
      return;
    }

    for (let k = 0; k < qty; k++) {
      pieces.push({
        partId: inp.id,
        label: inp.label || `CT-${idx + 1}`,
        w,
        h,
        colorIndex: idx,
      });
    }
  });

  // Sắp xếp mảnh lớn trước (diện tích giảm dần, rồi cạnh dài nhất giảm dần)
  pieces.sort(
    (a, b) =>
      b.w * b.h - a.w * a.h || Math.max(b.w, b.h) - Math.max(a.w, a.h)
  );

  interface WorkingSheet {
    parts: PlacedPart[];
    freeRects: FreeRect[];
  }

  const workingSheets: WorkingSheet[] = [];

  const createNewSheet = (): WorkingSheet => ({
    parts: [],
    freeRects: [{ x: margin, y: margin, w: usableW, h: usableH }],
  });

  for (const piece of pieces) {
    let bestSheetIdx = -1;
    let bestRectIdx = -1;
    let bestShortSide = Number.POSITIVE_INFINITY;
    let bestAreaFit = Number.POSITIVE_INFINITY;
    let bestRotated = false;

    for (let si = 0; si < workingSheets.length; si++) {
      const ws = workingSheets[si];
      for (let ri = 0; ri < ws.freeRects.length; ri++) {
        const fr = ws.freeRects[ri];

        // Thử không xoay
        if (piece.w <= fr.w && piece.h <= fr.h) {
          const shortSide = Math.min(fr.w - piece.w, fr.h - piece.h);
          const areaFit = fr.w * fr.h - piece.w * piece.h;
          if (
            shortSide < bestShortSide ||
            (shortSide === bestShortSide && areaFit < bestAreaFit)
          ) {
            bestSheetIdx = si;
            bestRectIdx = ri;
            bestShortSide = shortSide;
            bestAreaFit = areaFit;
            bestRotated = false;
          }
        }

        // Thử xoay 90 độ
        if (allowRotation && piece.w !== piece.h && piece.h <= fr.w && piece.w <= fr.h) {
          const shortSide = Math.min(fr.w - piece.h, fr.h - piece.w);
          const areaFit = fr.w * fr.h - piece.w * piece.h;
          if (
            shortSide < bestShortSide ||
            (shortSide === bestShortSide && areaFit < bestAreaFit)
          ) {
            bestSheetIdx = si;
            bestRectIdx = ri;
            bestShortSide = shortSide;
            bestAreaFit = areaFit;
            bestRotated = true;
          }
        }
      }
    }

    if (bestSheetIdx === -1) {
      const ns = createNewSheet();
      workingSheets.push(ns);
      bestSheetIdx = workingSheets.length - 1;
      bestRectIdx = 0;
      const fr = ns.freeRects[0];
      bestRotated = !(piece.w <= fr.w && piece.h <= fr.h);
    }

    const ws = workingSheets[bestSheetIdx];
    const targetRect = ws.freeRects[bestRectIdx];
    const pw = bestRotated ? piece.h : piece.w;
    const ph = bestRotated ? piece.w : piece.h;

    ws.parts.push({
      partId: piece.partId,
      label: piece.label,
      x: targetRect.x,
      y: targetRect.y,
      w: pw,
      h: ph,
      rotated: bestRotated,
      colorIndex: piece.colorIndex,
    });

    const newRects = splitGuillotine(targetRect, pw, ph, kerf);
    ws.freeRects.splice(bestRectIdx, 1, ...newRects);
  }

  const sheetAreaM2 = (sheetW * sheetH) / 1_000_000;
  let totalPartsAreaM2 = 0;
  let totalOffcutsAreaM2 = 0;
  const offcutBucket = new Map<string, AggregatedOffcut>();

  const sheets: NestedSheet[] = workingSheets.map((ws, i) => {
    const usedArea = ws.parts.reduce((s, p) => s + (p.w * p.h) / 1_000_000, 0);
    totalPartsAreaM2 += usedArea;

    const usableOffcuts = ws.freeRects
      .filter((r) => r.w >= minOffcut && r.h >= minOffcut)
      .map((r) => ({
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.w),
        h: Math.round(r.h),
      }));

    for (const oc of usableOffcuts) {
      const areaEach = (oc.w * oc.h) / 1_000_000;
      totalOffcutsAreaM2 += areaEach;
      // Chuẩn hóa (rộng nhỏ × dài lớn) và làm tròn bội 10mm để gom nhóm đẹp khi lưu kho
      const rw = Math.floor(Math.min(oc.w, oc.h) / 10) * 10;
      const rh = Math.floor(Math.max(oc.w, oc.h) / 10) * 10;
      const key = `${rw}x${rh}`;
      const existing = offcutBucket.get(key);
      if (existing) {
        existing.qty += 1;
      } else {
        offcutBucket.set(key, {
          widthMm: rw,
          heightMm: rh,
          qty: 1,
          areaM2Each: Number(((rw * rh) / 1_000_000).toFixed(2)),
        });
      }
    }

    return {
      sheetIndex: i + 1,
      widthMm: sheetW,
      heightMm: sheetH,
      parts: ws.parts,
      usableOffcuts,
      usedAreaM2: Number(usedArea.toFixed(2)),
      utilizationPct: Number(((usedArea / sheetAreaM2) * 100).toFixed(1)),
    };
  });

  const totalSheets = sheets.length;
  const totalSheetAreaM2 = Number((totalSheets * sheetAreaM2).toFixed(2));
  const grossWastePct =
    totalSheetAreaM2 > 0
      ? Number((((totalSheetAreaM2 - totalPartsAreaM2) / totalSheetAreaM2) * 100).toFixed(1))
      : 0;
  const netWastePct =
    totalSheetAreaM2 > 0
      ? Number(
          Math.max(
            0,
            ((totalSheetAreaM2 - totalPartsAreaM2 - totalOffcutsAreaM2) /
              totalSheetAreaM2) *
              100
          ).toFixed(1)
        )
      : 0;

  return {
    sheets,
    unplacedParts,
    totalSheets,
    totalPartsPlaced: pieces.length,
    totalSheetAreaM2,
    totalPartsAreaM2: Number(totalPartsAreaM2.toFixed(2)),
    grossWastePct,
    usableOffcutsAreaM2: Number(totalOffcutsAreaM2.toFixed(2)),
    netWastePct,
    aggregatedOffcuts: Array.from(offcutBucket.values()).sort(
      (a, b) => b.areaM2Each * b.qty - a.areaM2Each * a.qty
    ),
  };
}
