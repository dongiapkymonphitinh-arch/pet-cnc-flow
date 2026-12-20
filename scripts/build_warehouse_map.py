# -*- coding: utf-8 -*-
"""
Dựng dữ liệu Sơ đồ Kho CVN 100% từ bản vẽ PDF vector (CẬP NHẬT 19/11/2026).
Chạy: python scripts/build_warehouse_map.py <duong_dan_PDF>
Sinh ra:
  - public/warehouse/cvn-floorplan.svg  (bản vẽ nền gốc, nét vector chuẩn)
  - src/lib/inventory/warehouseMapData.generated.ts (96+ ô tầng H1/H2/H3 đo từ nét vẽ thật)
"""
import json
import os
import re
import sys

import pymupdf

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = sys.argv[1]
SCALE = 110 / 72.0  # px ảnh 110dpi -> pt PDF

d = pymupdf.open(PDF)
p = d[0]
M = p.rotation_matrix

H, V = [], []
for dr in p.get_drawings():
    for it in dr["items"]:
        if it[0] == "l":
            a = it[1] * M
            b = it[2] * M
            if abs(a.y - b.y) < 0.3:
                H.append((a.y, min(a.x, b.x), max(a.x, b.x)))
            elif abs(a.x - b.x) < 0.3:
                V.append((a.x, min(a.y, b.y), max(a.y, b.y)))

words = [w for w in p.get_text("words") if w[4] in ("H1", "H2", "H3")]
cells = []
for w in words:
    r = pymupdf.Rect(w[:4]) * M
    cx = (r.x0 + r.x1) / 2
    cy = (r.y0 + r.y1) / 2
    t = [y for (y, a, b) in H if y < cy and a - 1 <= cx <= b + 1 and cy - y < 40]
    bt = [y for (y, a, b) in H if y > cy and a - 1 <= cx <= b + 1 and y - cy < 40]
    l = [x for (x, a, b) in V if x < cx and a - 1 <= cy <= b + 1 and cx - x < 60]
    rr = [x for (x, a, b) in V if x > cx and a - 1 <= cy <= b + 1 and x - cx < 60]
    mh = 23.64
    top = max(t) if t else (min(bt) - mh)
    bot = min(bt) if bt else (max(t) + mh)
    left = max(l) if l else (r.x0 - 3.5)
    if cx - left > 14:
        left = r.x0 - 3.5
    right = min(rr) if rr else (left + 45.1)
    if right - left > 50:
        right = left + 34
    cells.append(dict(tier=w[4], x=left, y=top, w=right - left, h=bot - top, cx=cx, cy=cy))

used = set()
horiz_racks = []
for i, c in enumerate(cells):
    if i in used:
        continue
    same = [j for j, o in enumerate(cells) if j not in used and abs(o["cy"] - c["cy"]) < 1.0]
    tiers = {cells[j]["tier"] for j in same}
    if len(same) == 3 and len(tiers) == 3:
        grp = sorted(same, key=lambda j: cells[j]["x"])
        ok = all(
            abs((cells[grp[k]]["x"] + cells[grp[k]]["w"]) - cells[grp[k + 1]]["x"]) < 2
            for k in range(2)
        )
        if ok:
            for j in grp:
                used.add(j)
            horiz_racks.append([cells[j] for j in grp])

strips = {}
for j in range(len(cells)):
    if j in used:
        continue
    strips.setdefault(round(cells[j]["x"]), []).append(j)
strip_list = sorted((kx, sorted(js, key=lambda j: cells[j]["y"])) for kx, js in strips.items())

blocks = []
for kx, js in strip_list:
    if blocks and kx - blocks[-1]["lastx"] <= 50:
        blocks[-1]["strips"].append((kx, js))
        blocks[-1]["lastx"] = kx
    else:
        blocks.append(dict(minx=kx, lastx=kx, strips=[(kx, js)], horiz=None))
for hr in horiz_racks:
    mx = min(c["x"] for c in hr)
    blocks.append(dict(minx=mx, lastx=mx, strips=[], horiz=hr))
blocks.sort(key=lambda b: b["minx"])

LETTERS = "ABCDEFGHIJKLMNOP"
racks = []
for bi, b in enumerate(blocks):
    L = LETTERS[bi]
    rl = []
    if b["horiz"]:
        rl.append((b["horiz"][0]["y"], b["horiz"][0]["x"], b["horiz"]))
    for kx, js in b["strips"]:
        for k in range(0, len(js), 3):
            cs = [cells[j] for j in js[k : k + 3]]
            rl.append((cs[0]["y"], cs[0]["x"], cs))
    rl.sort(key=lambda r: (round(r[0] / 6), r[1]))
    for n, (_, _, cs) in enumerate(rl, start=1):
        cs = sorted(cs, key=lambda c: c["tier"])
        xs = [c["x"] for c in cs]
        ys = [c["y"] for c in cs]
        xe = [c["x"] + c["w"] for c in cs]
        ye = [c["y"] + c["h"] for c in cs]
        racks.append(
            dict(
                id=f"{L}{n}",
                block=L,
                x=round(min(xs), 1),
                y=round(min(ys), 1),
                w=round(max(xe) - min(xs), 1),
                h=round(max(ye) - min(ys), 1),
                horizontal=bool(b["horiz"]),
                cells=[
                    dict(tier=c["tier"], x=round(c["x"], 1), y=round(c["y"], 1), w=round(c["w"], 1), h=round(c["h"], 1))
                    for c in cs
                ],
            )
        )
    print("Day", L, "->", len(rl), "ke")
print("TONG:", len(racks), "ke /", sum(len(r["cells"]) for r in racks), "o tang")


def px(x0, y0, x1, y1):
    return [round(x0 / SCALE, 1), round(y0 / SCALE, 1), round((x1 - x0) / SCALE, 1), round((y1 - y0) / SCALE, 1)]


# Khu chức năng đo từ ảnh bản vẽ (110dpi)
ZONES = [
    ("KHO-KIN", "Kho kín (Công cụ & Vật tư phụ)", "KHO", "TOOL_ROOM", px(695, 265, 800, 470), "Phòng kho kín: máy khoan, máy cắt, laser, keo BOND, ốc vít, U nhôm, thanh C"),
    ("HANG-LE-1", "Khu vực để hàng lẻ #1", "HÀNG LẺ 1", "OFFCUT_ZONE", px(1037, 265, 1120, 300), "Phôi dư / hàng lẻ"),
    ("HANG-LE-2", "Khu vực để hàng lẻ #2", "HÀNG LẺ 2", "OFFCUT_ZONE", px(1210, 265, 1348, 300), "Phôi dư / hàng lẻ"),
    ("HANG-LE-3", "Khu vực để hàng lẻ #3", "HÀNG LẺ 3", "OFFCUT_ZONE", px(1422, 265, 1560, 300), "Phôi dư / hàng lẻ"),
    ("KE-LE", "Kệ lẻ (sát tường phải)", "KỆ LẺ", "OFFCUT_ZONE", px(1687, 330, 1735, 488), "Kệ đứng để tấm lẻ"),
    ("GAC-TREN", "Kệ gác trên", "KỆ GÁC TRÊN", "MEZZANINE", px(430, 364, 535, 384), "Tầng gác phía trên dãy kệ C–D (lên bằng cầu thang)"),
    ("MAY-BAN-DINH", "Máy bắn đinh", "MÁY BẮN ĐINH", "MACHINE", px(1210, 557, 1348, 600), ""),
    ("MAY-QUAN-HANG", "Máy quấn hàng", "MÁY QUẤN HÀNG", "MACHINE", px(650, 662, 772, 713), ""),
    ("MAY-CNC-1", "Bàn máy CNC #1 (Amor)", "CNC #1", "MACHINE", px(897, 785, 1032, 995), "Máy SHANDONG AMOR CNC"),
    ("MAY-CNC-2", "Bàn máy CNC #2", "CNC #2", "MACHINE", px(1123, 785, 1257, 995), ""),
    ("MAY-NEN-KHI", "Máy nén khí", "MÁY NÉN KHÍ", "MACHINE", px(1311, 938, 1432, 985), ""),
    ("LO-NUNG", "Lò nung", "LÒ NUNG", "MACHINE", px(1469, 916, 1555, 988), ""),
    ("MAY-EP-3D", "Máy ép 3D (8 MPa)", "MÁY ÉP 3D", "MACHINE", px(1590, 918, 1730, 990), "Máy ép nhiệt 8 MPa"),
    ("VP-GD", "Văn phòng Giám đốc", "VP GIÁM ĐỐC", "OFFICE", px(267, 818, 432, 993), ""),
    ("VP-CHUNG", "Văn phòng", "VĂN PHÒNG", "OFFICE", px(432, 818, 742, 993), "Kế toán / QS / Sale"),
    ("BANG-MAU", "Bảng lưu mẫu & kế hoạch cắt hàng", "BẢNG MẪU", "OFFICE", px(800, 820, 856, 990), ""),
]
zones = [
    dict(id=i, label=l, shortLabel=s, kind=k, x=g[0], y=g[1], w=g[2], h=g[3], description=ds)
    for (i, l, s, k, g, ds) in ZONES
]

# SVG nền (bản vẽ gốc) đã cắt khung hiển thị
svg = p.get_svg_image(text_as_path=True)
VB = (40, 160, 1110, 505)
svg = re.sub(
    r'width="1191" height="842" viewBox="0 0 1191 842"',
    f'width="{VB[2]}" height="{VB[3]}" viewBox="{VB[0]} {VB[1]} {VB[2]} {VB[3]}" preserveAspectRatio="xMidYMid meet"',
    svg,
    count=1,
)
os.makedirs(os.path.join(PROJ, "public", "warehouse"), exist_ok=True)
with open(os.path.join(PROJ, "public", "warehouse", "cvn-floorplan.svg"), "w", encoding="utf8") as f:
    f.write(svg)

ts = (
    "// FILE TỰ SINH bởi scripts/build_warehouse_map.py từ bản vẽ CAD 'SƠ ĐỒ KHO (19/11/2026)'. KHÔNG sửa tay.\n"
    "export const CVN_MAP_VIEWBOX = { x: %d, y: %d, w: %d, h: %d } as const;\n"
    "export const CVN_MAP_IMAGE = \"/warehouse/cvn-floorplan.svg\";\n"
    "export interface GeneratedTierCell { tier: \"H1\" | \"H2\" | \"H3\"; x: number; y: number; w: number; h: number }\n"
    "export interface GeneratedRack { id: string; block: string; x: number; y: number; w: number; h: number; horizontal: boolean; cells: GeneratedTierCell[] }\n"
    "export interface GeneratedZone { id: string; label: string; shortLabel: string; kind: \"TOOL_ROOM\" | \"OFFCUT_ZONE\" | \"MEZZANINE\" | \"MACHINE\" | \"OFFICE\"; x: number; y: number; w: number; h: number; description: string }\n"
    % VB
)
ts += "export const GENERATED_RACKS: GeneratedRack[] = " + json.dumps(racks, ensure_ascii=False) + ";\n"
ts += "export const GENERATED_ZONES: GeneratedZone[] = " + json.dumps(zones, ensure_ascii=False) + ";\n"
out = os.path.join(PROJ, "src", "lib", "inventory", "warehouseMapData.generated.ts")
with open(out, "w", encoding="utf8") as f:
    f.write(ts)
print("OK ->", out)
