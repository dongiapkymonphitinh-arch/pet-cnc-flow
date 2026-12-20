import type { FactoryCostSettings } from "@/lib/types";

export interface DxfSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  aci: number;
  layer: string;
}

export interface DxfPreflightIssue {
  id: string;
  severity: "BLOCKER" | "WARNING" | "INFO";
  ruleCode: string;
  title: string;
  detail: string;
}

export interface DxfLayerStat {
  layer: string;
  entityCount: number;
  aciColors: number[];
  lengthMeters: number;
}

export interface DxfAnalysisResult {
  fileName: string;
  dxfVersion: string;
  isCleanCncFile: boolean;
  totalEntities: number;
  sheetCount: number;
  sheetDetectionMethod: "CNCNEST_SHEET" | "BOUNDING_BOX_ESTIMATE";
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    widthMm: number;
    heightMm: number;
  };
  toolLengthsM: {
    sp8CutThroughM: number; // ACI 8 (Xám)
    sp5VGrooveM: number; // ACI 5 (Xanh dương)
    sp4ShallowCutM: number; // ACI 4 (Cyan)
    redFlipM: number; // ACI 1 (Đỏ lật mặt)
    greenSplitM: number; // ACI 3 (Xanh lá - lỗi nếu còn trên DXF CNC)
    magentaNoteM: number; // ACI 6 (Ghi chú sửa shop)
    otherM: number;
    totalCutM: number;
  };
  counts: {
    textCount: number;
    dimCount: number;
    nestFrameCount: number;
    nestFrameWrongAci8: number;
    greenEntityCount: number;
    magentaEntityCount: number;
    redToVClosePairs: number;
  };
  estimatedMinutesTotal: number;
  estimatedMinutesPerSheet: number;
  estimatedCncCostPerSheetVnd: number;
  estimatedCncSellPerSheetVnd: number;
  layers: DxfLayerStat[];
  issues: DxfPreflightIssue[];
  previewSegments: DxfSegment[];
}

export const ACI_COLOR_HEX: Record<number, string> = {
  1: "#ef4444", // Đỏ: Lật mặt
  2: "#eab308", // Vàng: Khung / Nhãn
  3: "#22c55e", // Xanh lá: Đường tách shop (cần xóa trước khi vào xiao)
  4: "#06b6d4", // Cyan: SP4 cắt cạn
  5: "#2563eb", // Xanh dương: SP5 vát V
  6: "#d946ef", // Magenta: Ghi chú sửa shop
  7: "#0f172a", // Trắng/Đen mặc định
  8: "#475569", // Xám: SP8 cắt đứt
  9: "#94a3b8", // Xám nhạt: Khung CNCNEST_SHEET
};

export function aciToHex(aci: number): string {
  return ACI_COLOR_HEX[aci] ?? "#64748b";
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    const ux = px - x1;
    const uy = py - y1;
    return ux * ux + uy * uy;
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function segmentToSegmentDist(a: DxfSegment, b: DxfSegment): number {
  // Quick AABB pre-filter (threshold 15mm)
  const minAx = Math.min(a.x1, a.x2);
  const maxAx = Math.max(a.x1, a.x2);
  const minAy = Math.min(a.y1, a.y2);
  const maxAy = Math.max(a.y1, a.y2);
  const minBx = Math.min(b.x1, b.x2);
  const maxBx = Math.max(b.x1, b.x2);
  const minBy = Math.min(b.y1, b.y2);
  const maxBy = Math.max(b.y1, b.y2);

  if (maxAx + 15 < minBx || maxBx + 15 < minAx || maxAy + 15 < minBy || maxBy + 15 < minAy) {
    return 9999;
  }

  const d1 = pointToSegmentDistSq(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2);
  const d2 = pointToSegmentDistSq(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2);
  const d3 = pointToSegmentDistSq(b.x1, b.y1, a.x1, a.y1, a.x2, a.y2);
  const d4 = pointToSegmentDistSq(b.x2, b.y2, a.x1, a.y1, a.x2, a.y2);
  return Math.sqrt(Math.min(d1, d2, d3, d4));
}

function parseDxfPairs(rawText: string): Array<[number, string]> {
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10);
    if (!Number.isNaN(code)) {
      pairs.push([code, lines[i + 1].trim()]);
    }
  }
  return pairs;
}

function mapAcadVersion(acCode: string): string {
  const map: Record<string, string> = {
    AC1015: "AutoCAD R2000",
    AC1018: "AutoCAD R2004",
    AC1021: "AutoCAD R2007 (Tương thích xiao)",
    AC1024: "AutoCAD R2010 (Chuẩn CVN)",
    AC1027: "AutoCAD R2013",
    AC1032: "AutoCAD R2018+",
  };
  return map[acCode] ?? (acCode || "Không rõ phiên bản");
}

/**
 * Bộ đọc & kiểm lỗi Preflight file ASCII DXF thuần bằng TypeScript (0% phụ thuộc ngoài)
 * Áp dụng đúng quy chuẩn kỹ thuật CVN Acoustics (R01–R05 & R12).
 */
export function analyzeCvnDxf(
  rawText: string,
  fileName: string,
  costSettings?: Partial<FactoryCostSettings>
): DxfAnalysisResult {
  const pairs = parseDxfPairs(rawText);

  let section = "";
  let dxfVersionCode = "";
  const layerDefaultColor: Record<string, number> = {};

  // Parse HEADER ($ACADVER) and TABLES (LAYER default colors)
  let inLayerTable = false;
  let curLayerName = "";
  let curLayerColor = 7;

  let entitiesStartIdx = -1;
  let entitiesEndIdx = pairs.length;

  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === 0 && val === "SECTION") {
      if (i + 1 < pairs.length && pairs[i + 1][0] === 2) {
        section = pairs[i + 1][1].toUpperCase();
        if (section === "ENTITIES") {
          entitiesStartIdx = i + 2;
        }
      }
      continue;
    }
    if (code === 0 && val === "ENDSEC") {
      if (section === "ENTITIES") {
        entitiesEndIdx = i;
        break;
      }
      section = "";
      inLayerTable = false;
      continue;
    }

    if (section === "HEADER" && code === 9 && val === "$ACADVER") {
      if (i + 1 < pairs.length && pairs[i + 1][0] === 1) {
        dxfVersionCode = pairs[i + 1][1];
      }
    }

    if (section === "TABLES") {
      if (code === 0 && val === "TABLE") {
        inLayerTable = i + 1 < pairs.length && pairs[i + 1][1].toUpperCase() === "LAYER";
      } else if (code === 0 && val === "ENDTAB") {
        if (inLayerTable && curLayerName) {
          layerDefaultColor[curLayerName] = Math.abs(curLayerColor) || 7;
          curLayerName = "";
        }
        inLayerTable = false;
      } else if (inLayerTable) {
        if (code === 0 && val === "LAYER") {
          if (curLayerName) {
            layerDefaultColor[curLayerName] = Math.abs(curLayerColor) || 7;
          }
          curLayerName = "";
          curLayerColor = 7;
        } else if (code === 2) {
          curLayerName = val;
        } else if (code === 62) {
          curLayerColor = Math.abs(Number.parseInt(val, 10)) || 7;
        }
      }
    }
  }

  // Parse ENTITIES
  interface RawEntity {
    type: string;
    layer: string;
    aci: number;
    pairs: Array<[number, string]>;
  }

  const entities: RawEntity[] = [];
  if (entitiesStartIdx >= 0) {
    let cur: RawEntity | null = null;
    for (let i = entitiesStartIdx; i < entitiesEndIdx; i++) {
      const [code, val] = pairs[i];
      if (code === 0) {
        if (val === "VERTEX" || val === "SEQEND") {
          if (cur) cur.pairs.push([code, val]);
          continue;
        }
        if (cur) entities.push(cur);
        cur = {
          type: val.toUpperCase(),
          layer: "0",
          aci: 256, // ByLayer
          pairs: [],
        };
      } else if (cur) {
        if (code === 8 && cur.layer === "0") {
          cur.layer = val || "0";
        } else if (code === 62 && cur.aci === 256) {
          const parsedColor = Math.abs(Number.parseInt(val, 10));
          if (!Number.isNaN(parsedColor) && parsedColor > 0) {
            cur.aci = parsedColor;
          }
        }
        cur.pairs.push([code, val]);
      }
    }
    if (cur) entities.push(cur);
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const segments: DxfSegment[] = [];
  const layerMap = new Map<
    string,
    { entityCount: number; colors: Set<number>; lengthMm: number }
  >();

  const toolMm = {
    sp8: 0,
    sp5: 0,
    sp4: 0,
    red: 0,
    green: 0,
    magenta: 0,
    other: 0,
  };

  let textCount = 0;
  let dimCount = 0;
  let nestFrameCount = 0;
  let nestFrameWrongAci8 = 0;
  let greenEntityCount = 0;
  let magentaEntityCount = 0;

  const pushPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const addLengthToTool = (aci: number, lenMm: number, isFrameLayer: boolean) => {
    if (isFrameLayer || lenMm <= 0) return;
    if (aci === 8) toolMm.sp8 += lenMm;
    else if (aci === 5) toolMm.sp5 += lenMm;
    else if (aci === 4) toolMm.sp4 += lenMm;
    else if (aci === 1) toolMm.red += lenMm;
    else if (aci === 3) toolMm.green += lenMm;
    else if (aci === 6) toolMm.magenta += lenMm;
    else toolMm.other += lenMm;
  };

  for (const ent of entities) {
    const resolvedAci =
      ent.aci === 256 ? layerDefaultColor[ent.layer] ?? 7 : ent.aci;
    const upperLayer = ent.layer.toUpperCase();
    const isNestFrame =
      upperLayer.includes("CNCNEST_SHEET") ||
      upperLayer.includes("NEST_SHEET") ||
      upperLayer.includes("KHUNG_TAM");

    if (isNestFrame) {
      nestFrameCount++;
      if (resolvedAci === 8) {
        nestFrameWrongAci8++;
      }
    }

    if (resolvedAci === 3) greenEntityCount++;
    if (resolvedAci === 6) magentaEntityCount++;

    if (ent.type === "TEXT" || ent.type === "MTEXT") textCount++;
    if (ent.type === "DIMENSION" || ent.type === "LEADER" || ent.type === "MLEADER") {
      dimCount++;
    }

    let entLenMm = 0;

    if (ent.type === "LINE") {
      let x1 = 0,
        y1 = 0,
        x2 = 0,
        y2 = 0;
      for (const [c, v] of ent.pairs) {
        if (c === 10) x1 = Number.parseFloat(v);
        else if (c === 20) y1 = Number.parseFloat(v);
        else if (c === 11) x2 = Number.parseFloat(v);
        else if (c === 21) y2 = Number.parseFloat(v);
      }
      pushPoint(x1, y1);
      pushPoint(x2, y2);
      entLenMm = Math.hypot(x2 - x1, y2 - y1);
      segments.push({ x1, y1, x2, y2, aci: resolvedAci, layer: ent.layer });
    } else if (ent.type === "LWPOLYLINE") {
      const pts: Array<{ x: number; y: number }> = [];
      let closed = false;
      let curX: number | null = null;
      for (const [c, v] of ent.pairs) {
        if (c === 70) {
          closed = (Number.parseInt(v, 10) & 1) === 1;
        } else if (c === 10) {
          curX = Number.parseFloat(v);
        } else if (c === 20 && curX !== null) {
          const y = Number.parseFloat(v);
          pts.push({ x: curX, y });
          pushPoint(curX, y);
          curX = null;
        }
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        entLenMm += Math.hypot(b.x - a.x, b.y - a.y);
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          aci: resolvedAci,
          layer: ent.layer,
        });
      }
      if (closed && pts.length > 2) {
        const a = pts[pts.length - 1];
        const b = pts[0];
        entLenMm += Math.hypot(b.x - a.x, b.y - a.y);
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          aci: resolvedAci,
          layer: ent.layer,
        });
      }
    } else if (ent.type === "POLYLINE") {
      const pts: Array<{ x: number; y: number }> = [];
      let closed = false;
      let inVertex = false;
      let vx = 0;
      let vy = 0;
      let hasX = false;
      for (const [c, v] of ent.pairs) {
        if (!inVertex && c === 70) {
          closed = (Number.parseInt(v, 10) & 1) === 1;
        } else if (c === 0 && v === "VERTEX") {
          if (inVertex && hasX) {
            pts.push({ x: vx, y: vy });
            pushPoint(vx, vy);
          }
          inVertex = true;
          hasX = false;
        } else if (c === 0 && v === "SEQEND") {
          if (inVertex && hasX) {
            pts.push({ x: vx, y: vy });
            pushPoint(vx, vy);
          }
          inVertex = false;
        } else if (inVertex) {
          if (c === 10) {
            vx = Number.parseFloat(v);
            hasX = true;
          } else if (c === 20) {
            vy = Number.parseFloat(v);
          }
        }
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        entLenMm += Math.hypot(b.x - a.x, b.y - a.y);
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          aci: resolvedAci,
          layer: ent.layer,
        });
      }
      if (closed && pts.length > 2) {
        const a = pts[pts.length - 1];
        const b = pts[0];
        entLenMm += Math.hypot(b.x - a.x, b.y - a.y);
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          aci: resolvedAci,
          layer: ent.layer,
        });
      }
    } else if (ent.type === "CIRCLE" || ent.type === "ARC") {
      let cx = 0,
        cy = 0,
        r = 0,
        startDeg = 0,
        endDeg = 360;
      for (const [c, v] of ent.pairs) {
        if (c === 10) cx = Number.parseFloat(v);
        else if (c === 20) cy = Number.parseFloat(v);
        else if (c === 40) r = Math.abs(Number.parseFloat(v));
        else if (c === 50) startDeg = Number.parseFloat(v);
        else if (c === 51) endDeg = Number.parseFloat(v);
      }
      if (r > 0) {
        let sweepDeg = ent.type === "CIRCLE" ? 360 : endDeg - startDeg;
        if (sweepDeg <= 0) sweepDeg += 360;
        const sweepRad = (sweepDeg * Math.PI) / 180;
        entLenMm = r * sweepRad;

        const steps = Math.max(8, Math.min(36, Math.ceil(sweepDeg / 15)));
        let prevX = cx + r * Math.cos((startDeg * Math.PI) / 180);
        let prevY = cy + r * Math.sin((startDeg * Math.PI) / 180);
        pushPoint(prevX, prevY);
        for (let s = 1; s <= steps; s++) {
          const ang = ((startDeg + (sweepDeg * s) / steps) * Math.PI) / 180;
          const nx = cx + r * Math.cos(ang);
          const ny = cy + r * Math.sin(ang);
          pushPoint(nx, ny);
          segments.push({
            x1: prevX,
            y1: prevY,
            x2: nx,
            y2: ny,
            aci: resolvedAci,
            layer: ent.layer,
          });
          prevX = nx;
          prevY = ny;
        }
      }
    } else if (ent.type === "SPLINE") {
      const pts: Array<{ x: number; y: number }> = [];
      let curX: number | null = null;
      for (const [c, v] of ent.pairs) {
        if (c === 10) curX = Number.parseFloat(v);
        else if (c === 20 && curX !== null) {
          const y = Number.parseFloat(v);
          pts.push({ x: curX, y });
          pushPoint(curX, y);
          curX = null;
        }
      }
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        entLenMm += Math.hypot(b.x - a.x, b.y - a.y);
        segments.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          aci: resolvedAci,
          layer: ent.layer,
        });
      }
    }

    addLengthToTool(resolvedAci, entLenMm, isNestFrame);

    const prevLayer = layerMap.get(ent.layer) ?? {
      entityCount: 0,
      colors: new Set<number>(),
      lengthMm: 0,
    };
    prevLayer.entityCount++;
    prevLayer.colors.add(resolvedAci);
    prevLayer.lengthMm += entLenMm;
    layerMap.set(ent.layer, prevLayer);
  }

  // Check CVN Blocker R05: Red flip-side lines (ACI 1) < 15mm from Front V-groove lines (ACI 5)
  const redSegs = segments.filter((s) => s.aci === 1).slice(0, 400);
  const vSegs = segments.filter((s) => s.aci === 5).slice(0, 600);
  let redToVClosePairs = 0;
  for (const rSeg of redSegs) {
    for (const vSeg of vSegs) {
      const d = segmentToSegmentDist(rSeg, vSeg);
      if (d < 15) {
        redToVClosePairs++;
        break;
      }
    }
  }

  const widthMm = Number.isFinite(minX) ? Math.max(0, maxX - minX) : 0;
  const heightMm = Number.isFinite(minY) ? Math.max(0, maxY - minY) : 0;

  let sheetCount = 1;
  let sheetDetectionMethod: "CNCNEST_SHEET" | "BOUNDING_BOX_ESTIMATE" =
    "BOUNDING_BOX_ESTIMATE";
  if (nestFrameCount > 0) {
    sheetCount = nestFrameCount;
    sheetDetectionMethod = "CNCNEST_SHEET";
  } else if (widthMm > 0 && heightMm > 0) {
    const areaM2 = (widthMm * heightMm) / 1_000_000;
    sheetCount = Math.max(1, Math.ceil(areaM2 / 3.1));
  }

  const sp8M = Number((toolMm.sp8 / 1000).toFixed(2));
  const sp5M = Number((toolMm.sp5 / 1000).toFixed(2));
  const sp4M = Number((toolMm.sp4 / 1000).toFixed(2));
  const redM = Number((toolMm.red / 1000).toFixed(2));
  const greenM = Number((toolMm.green / 1000).toFixed(2));
  const magentaM = Number((toolMm.magenta / 1000).toFixed(2));
  const otherM = Number((toolMm.other / 1000).toFixed(2));
  const totalCutM = Number((sp8M + sp5M + sp4M + redM + otherM).toFixed(2));

  // Estimate Amor CNC runtime (R01 + CNC_SoLieuGiaThanh):
  // SP8 ~ 250 mm/s (15 m/min), SP5 2 passes ~ 200 mm/s (6 m/min effective), SP4 ~ 250 mm/s, Red flip ~ 200 mm/s + 2.5 min/sheet load/unload
  const cutTimeMin =
    sp8M / 15 +
    sp5M / 6 +
    sp4M / 15 +
    redM / 6 +
    otherM / 12 +
    sheetCount * 2.5;
  const estimatedMinutesTotal = Number(Math.max(1, cutTimeMin).toFixed(1));
  const estimatedMinutesPerSheet = Number(
    (estimatedMinutesTotal / Math.max(1, sheetCount)).toFixed(1)
  );

  // Estimate real CNC cost/sheet using factory cost settings (or verified CVN defaults)
  const elecPerKwh = costSettings?.electricity_normal_vnd ?? 1966;
  const powerKw = costSettings?.machine_power_kw ?? 11;
  const loadFactor = costSettings?.machine_load_factor ?? 0.6;
  const machinePrice = costSettings?.machine_purchase_vnd ?? 400_000_000;
  const depYears = Math.max(1, costSettings?.depreciation_years ?? 5);
  const hrsPerYear = Math.max(100, costSettings?.operating_hours_per_year ?? 2200);
  const rentMonthly = costSettings?.factory_rent_monthly_vnd ?? 30_000_000;
  const areaShare = (costSettings?.cnc_area_share_pct ?? 30) / 100;
  const opSalary = costSettings?.cnc_operator_monthly_vnd ?? 12_000_000;
  const crew = Math.max(1, costSettings?.cnc_crew_count ?? 2);
  const bladePrice = costSettings?.blade_price_vnd ?? 155_000;
  const sheetsPerBlade = Math.max(1, costSettings?.sheets_per_blade ?? 5);
  const divisor = Math.max(0.3, Math.min(0.95, costSettings?.sell_price_divisor ?? 0.6));

  const elecPerHour = powerKw * loadFactor * elecPerKwh;
  const depPerHour = machinePrice / (depYears * hrsPerYear);
  const rentPerHour = (rentMonthly * areaShare) / 208;
  const laborPerHour = (opSalary * crew) / 208;
  const hourlyOperatingCost = elecPerHour + depPerHour + rentPerHour + laborPerHour;

  const bladePerSheet = bladePrice / sheetsPerBlade;
  const computedCostPerSheet = Math.round(
    (hourlyOperatingCost * (estimatedMinutesPerSheet / 60) + bladePerSheet) / 1000
  ) * 1000;

  // Floor to CVN catalog reality when pattern V-groove is heavy
  const hasPatternV = sp5M / Math.max(1, sheetCount) >= 8 || redM > 0;
  const estimatedCncCostPerSheetVnd = hasPatternV
    ? Math.max(300_000, computedCostPerSheet)
    : Math.max(150_000, computedCostPerSheet);
  const estimatedCncSellPerSheetVnd =
    Math.round(estimatedCncCostPerSheetVnd / divisor / 5000) * 5000;

  // Build CVN Preflight Issues
  const issues: DxfPreflightIssue[] = [];

  if (nestFrameWrongAci8 > 0) {
    issues.push({
      id: "err-nest-aci8",
      severity: "BLOCKER",
      ruleCode: "R02 / R03",
      title: `Khung CNCNEST_SHEET đặt nhầm màu ACI 8 (${nestFrameWrongAci8} đối tượng)`,
      detail:
        "CẤM đặt khung nesting màu Xám ACI 8 vì máy Amor sẽ hiểu nhầm là dao cắt đứt SP8. Hãy đổi khung sang màu Vàng (ACI 2) hoặc ACI 9.",
    });
  }

  if (greenEntityCount > 0) {
    issues.push({
      id: "err-green-aci3",
      severity: "BLOCKER",
      ruleCode: "R03",
      title: `Còn ${greenEntityCount} nét Xanh lá (ACI 3 — đường tách tấm trên shop)`,
      detail:
        "Theo quy chuẩn CVN, nét Xanh lá ACI 3 chỉ dùng trên bản vẽ shop và BẮT BUỘC phải xóa sạch trước khi nạp vào phần mềm xiao.",
    });
  }

  if (redToVClosePairs > 0) {
    issues.push({
      id: "err-red-v-15mm",
      severity: "BLOCKER",
      ruleCode: "R05",
      title: `Phát hiện ${redToVClosePairs} vị trí nét Đỏ lật mặt (ACI 1) cách đường V (ACI 5) < 15 mm`,
      detail:
        "LỖI CHẶN NGƯỠNG THỊT (< 15 mm): V mặt trước trùng/quá gần nét cắt V mặt sau sẽ gây đứt gãy tấm PET. Bắt buộc kiểm tra và xóa đường V xung đột.",
    });
  }

  if (textCount > 0 || dimCount > 0 || nestFrameCount > 0) {
    issues.push({
      id: "warn-not-pure-cnc",
      severity: "WARNING",
      ruleCode: "R02",
      title: `Đây là DXF Sản xuất (còn ${nestFrameCount} khung, ${textCount} chữ, ${dimCount} kích thước)`,
      detail:
        "File này hợp lệ để lưu NAS (DXF SX), nhưng trước khi gửi cho máy xiao cần tách sang tầng DXF CNC thuần (xóa sạch khung, chữ, dim và không nén zip).",
    });
  }

  if (magentaEntityCount > 0) {
    issues.push({
      id: "warn-magenta",
      severity: "WARNING",
      ruleCode: "R03",
      title: `Còn ${magentaEntityCount} ghi chú sửa shop màu Magenta (ACI 6)`,
      detail:
        "Kiểm tra lại xem các yêu cầu chỉnh sửa trên shop đã được xử lý và xóa lớp ACI 6 trước khi xuất cắt chưa.",
    });
  }

  if (totalCutM / Math.max(1, sheetCount) > 45) {
    issues.push({
      id: "info-common-line",
      severity: "INFO",
      ruleCode: "R04 / R12",
      title: `Mật độ đường cắt cao (${(totalCutM / Math.max(1, sheetCount)).toFixed(1)} m/tấm)`,
      detail:
        "Nếu là chi tiết nhỏ lặp lại dạng chữ nhật, nên cân nhắc cắt common-line (khe = 0, giữ viền chân không 10mm) để rút ngắn thời gian chạy máy.",
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: "ok-clean",
      severity: "INFO",
      ruleCode: "CVN PASS",
      title: "Đạt chuẩn DXF CNC thuần CVN Acoustics!",
      detail:
        "Không có nét rác xanh lá, không khung nhầm màu ACI 8, không chữ/dim thừa và không xung đột ngưỡng thịt 15mm. Sẵn sàng nạp vào phần mềm xiao.",
    });
  }

  const layers: DxfLayerStat[] = Array.from(layerMap.entries())
    .map(([layer, stat]) => ({
      layer,
      entityCount: stat.entityCount,
      aciColors: Array.from(stat.colors).sort((a, b) => a - b),
      lengthMeters: Number((stat.lengthMm / 1000).toFixed(2)),
    }))
    .sort((a, b) => b.lengthMeters - a.lengthMeters);

  // Downsample preview segments if gigantic file (> 4000 segs) to keep SVG buttery smooth
  const step = segments.length > 4000 ? Math.ceil(segments.length / 4000) : 1;
  const previewSegments =
    step === 1 ? segments : segments.filter((_, idx) => idx % step === 0);

  return {
    fileName,
    dxfVersion: mapAcadVersion(dxfVersionCode),
    isCleanCncFile:
      nestFrameCount === 0 &&
      textCount === 0 &&
      dimCount === 0 &&
      greenEntityCount === 0 &&
      nestFrameWrongAci8 === 0 &&
      redToVClosePairs === 0,
    totalEntities: entities.length,
    sheetCount,
    sheetDetectionMethod,
    bounds: {
      minX: Number.isFinite(minX) ? Math.round(minX) : 0,
      minY: Number.isFinite(minY) ? Math.round(minY) : 0,
      maxX: Number.isFinite(maxX) ? Math.round(maxX) : 0,
      maxY: Number.isFinite(maxY) ? Math.round(maxY) : 0,
      widthMm: Math.round(widthMm),
      heightMm: Math.round(heightMm),
    },
    toolLengthsM: {
      sp8CutThroughM: sp8M,
      sp5VGrooveM: sp5M,
      sp4ShallowCutM: sp4M,
      redFlipM: redM,
      greenSplitM: greenM,
      magentaNoteM: magentaM,
      otherM,
      totalCutM,
    },
    counts: {
      textCount,
      dimCount,
      nestFrameCount,
      nestFrameWrongAci8,
      greenEntityCount,
      magentaEntityCount,
      redToVClosePairs,
    },
    estimatedMinutesTotal,
    estimatedMinutesPerSheet,
    estimatedCncCostPerSheetVnd,
    estimatedCncSellPerSheetVnd,
    layers,
    issues,
    previewSegments,
  };
}
