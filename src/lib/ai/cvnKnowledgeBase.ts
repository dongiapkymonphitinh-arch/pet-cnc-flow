import type { UserRole } from "@/lib/types";

export interface NormalizedPetResult {
  petCode: string;
  thicknessMm: number;
  wasNormalized: boolean;
  normalizationNote: string | null;
}

// Các mã 12mm bản địa không có số '12' trong mã chuẩn (theo mục DLN-01 / P51)
const NATIVE_12MM_CODES = new Set([
  "CVBP04",
  "CVBP53",
  "CVBP61",
  "CVLS42",
  "CVKP40",
  "CVYH602",
]);

/**
 * Điều khoản thương mại & chuyển khoản chính thức CVN Acoustics (Chốt 13/11/2026 ✅)
 * Dùng chung cho Báo giá PDF khách hàng & Trợ lý AI — tuyệt đối KHÔNG chứa giá vốn nội bộ.
 */
export const CVN_COMMERCIAL_TERMS = {
  companyName: "CÔNG TY TNHH VIỆT NAM LÂU ĐÀI",
  taxCode: "0309759441",
  officeAddress: "30 Đường 218 Cao Lỗ, P. Chánh Hưng, TP.HCM",
  factoryAddress: "251 Hoàng Hữu Nam, P. Tăng Nhơn Phú, TP.HCM",
  hotline: "0989 50 51 54",
  website: "tieuamcacham.com",
  bankName: "Ngân hàng TMCP Quân Đội (MB Bank) — CN Quận 8",
  bankAccount: "5531686868",
  bankOwner: "CÔNG TY TNHH VIỆT NAM LÂU ĐÀI",
  vatPct: 8,
  quoteValidityDays: 15,
  warrantyMonths: 12,
  warrantyResponseHours: 48,
  freeShippingText:
    "Miễn phí vận chuyển nội thành TP.HCM đối với đơn hàng trên 20 m² (đơn ≤ 20 m² hoặc ngoại tỉnh tính phí vận chuyển riêng).",
  paymentMaterialOnly:
    "Đơn bán vật tư: Đặt cọc 50% khi xác nhận đơn hàng; thanh toán 50% còn lại + 100% VAT trước khi giao hàng.",
  paymentSupplyInstall:
    "Đơn cung cấp & thi công: Tạm ứng 50% giá trị trước VAT → Thanh toán lũy kế đến 95% tổng giá trị đã gồm VAT khi nghiệm thu bàn giao → 5% bảo hành.",
  cancellationPolicy:
    "Không hủy đơn hàng trong vòng 15 ngày trước ngày giao hàng đã xác nhận. Thời gian sản xuất chỉ tính từ khi đo thực tế & chốt bản vẽ đến khi hàng sẵn sàng giao tại xưởng.",
} as const;

/**
 * Tham số giá thành & định mức QS đã được Sếp / Anh Quang chốt (✅ NỘI BỘ)
 */
export const CVN_VERIFIED_QS_PRICING = {
  pet9mmSheetCostVnd: 500_000,
  pet12mmSheetCostVnd: 650_000,
  cncPatternSheetCostMinVnd: 300_000,
  cncPatternSheetCostMaxVnd: 350_000,
  cncOvertimeHourlyPerPersonVnd: 70_000,
  cncOvertimeDefaultCrew: 2,
  installLaborDailyVnd: 700_000,
  installProductivityFlatM2PerDay: 10,
  sellPriceDivisor: 0.6, // Tổng chi phí ÷ 0,6 = biên lãi gộp 40%
  minMarginWarningPct: 30,
  vatPct: 8,
} as const;

/**
 * Bộ chuẩn hóa mã vật liệu PET theo quy chuẩn CVN Acoustics (18/12/2026):
 * - CVELKxx -> CVLKxx (tự gộp cùng số màu)
 * - BPxx / BP-xx -> CVBPxx
 * - OFI-xx / OFIxx -> CVFIxx
 * - CVxx12-yy / CVxx 12-yy (VD: CVFG12-03, CVDK 12-02, CVBP12-01) -> CVFG03 / CVDK02 / CVBP01 + thicknessMm = 12
 * - Độ dày kinh doanh chuẩn: 9mm, 12mm (18mm & 27mm là ép dán 2-3 lớp tại xưởng; KHÔNG có 24mm)
 */
export function normalizeCvnPetCode(
  rawCode: string,
  fallbackThicknessMm?: number
): NormalizedPetResult {
  const original = String(rawCode ?? "").trim().toUpperCase();
  let code = original.replace(/\s+/g, " ");
  let thicknessMm =
    fallbackThicknessMm && Number.isFinite(fallbackThicknessMm) && fallbackThicknessMm > 0
      ? Math.round(fallbackThicknessMm)
      : 9;
  const notes: string[] = [];

  if (!code) {
    return {
      petCode: "",
      thicknessMm,
      wasNormalized: false,
      normalizationNote: null,
    };
  }

  // Giữ nguyên nếu có phần phụ trong ngoặc VD: "CVBP05 (BS007)" -> chuẩn hóa phần chính trước ngoặc
  let suffixParen = "";
  const parenMatch = code.match(/^(.+?)\s*(\([^)]+\))$/);
  if (parenMatch) {
    code = parenMatch[1].trim();
    suffixParen = ` ${parenMatch[2].trim()}`;
  }

  // 1. Dạng [dòng][độ dày]-[màu] VD: CVFG12-03, CVDK 12-02, CVBP12-01
  const thickEmbedded = code.match(/^(CV[A-Z]{2})\s*(9|12|18|27)[-\s](\d{1,3})$/);
  if (thickEmbedded) {
    const [, prefix, thkStr, colorNum] = thickEmbedded;
    const parsedThk = Number(thkStr);
    const nextCode = `${prefix}${colorNum.padStart(2, "0")}`;
    notes.push(`${code} → ${nextCode} (${parsedThk}mm)`);
    code = nextCode;
    thicknessMm = parsedThk;
  }

  // 2. Dạng CVELK -> CVLK (gộp cùng số màu)
  const cvelkMatch = code.match(/^CVELK[-\s]?(\d{1,3}[A-Z]?)$/);
  if (cvelkMatch) {
    const nextCode = `CVLK${cvelkMatch[1]}`;
    notes.push(`${code} → ${nextCode}`);
    code = nextCode;
  }

  // 3. Dạng BPxx -> CVBPxx (mã NCC -> mã CVN)
  const bpMatch = code.match(/^BP[-\s]?(\d{1,3}[A-Z]?)$/);
  if (bpMatch) {
    const nextCode = `CVBP${bpMatch[1]}`;
    notes.push(`${code} → ${nextCode}`);
    code = nextCode;
  }

  // 4. Dạng OFI-xx -> CVFIxx
  const ofiMatch = code.match(/^OFI[-\s]?(\d{1,3}[A-Z]?)$/);
  if (ofiMatch) {
    const nextCode = `CVFI${ofiMatch[1]}`;
    notes.push(`${code} → ${nextCode}`);
    code = nextCode;
  }

  // 5. Chuẩn hóa dấu cách thừa ở mã chuẩn CVxx / BSxx (VD: "BS 010" -> "BS010")
  const compactStd = code.match(
    /^(BS|CVFI|CVBP|CVFG|CVDK|CVLK|CVN|CVLS|CVKP|CVYH)\s+(\d{1,4}[A-Z]?)$/
  );
  if (compactStd) {
    code = `${compactStd[1]}${compactStd[2]}`;
  }

  // 6. Các mã 12mm bản địa (nếu chưa ghi độ dày rõ)
  if (!fallbackThicknessMm && NATIVE_12MM_CODES.has(code)) {
    thicknessMm = 12;
  }

  const finalCode = `${code}${suffixParen}`.trim();
  const wasNormalized = finalCode !== original || notes.length > 0;

  return {
    petCode: finalCode,
    thicknessMm,
    wasNormalized,
    normalizationNote: notes.length > 0 ? notes.join("; ") : null,
  };
}

export interface CvnKnowledgeRuleCard {
  id: string;
  category: string;
  title: string;
  summary: string;
  details: string[];
  tags: string[];
  status: "ACTIVE" | "PENDING_GM";
}

/**
 * 15 Nhóm quy tắc hợp nhất của CVN Acoustics:
 * - R01..R10: Bộ Não Kỹ thuật & Vận hành (18/12/2026 — 108 quy tắc áp dụng ngay)
 * - R11..R15: Bộ Não TL-QS, Đo bóc, Định giá, Công thức ÷ 0,6 & Thương mại (20/12/2026)
 * Đã tách bạch rõ các mục [CHỜ SẾP DUYỆT] và tuyệt đối không chứa giá mua NCC mật (BT-04 / FOB).
 */
export const CVN_KNOWLEDGE_CARDS: CvnKnowledgeRuleCard[] = [
  {
    id: "R01",
    category: "CNC & Dao cắt",
    title: "Dao V & Quy tắc uốn cong (Máy Amor CNC)",
    summary:
      "Chỉ cắt đúng 4 góc dao V: 45° / 30° / 22,5° / 15° (bỏ hoàn toàn V 3°). Luôn vẽ góc thật trên bản vẽ shop.",
    details: [
      "Máy SHANDONG AMOR CNC (dao rung EOT, phần mềm xiao bản 20230328) chỉ cắt 4 góc dao V: 45°, 30°, 22,5°, 15° (góc nghiêng mỗi lượt, V6 mở 90° = 2×45°).",
      "Shop vẽ đường V bằng màu xanh dương ACI 5 và ghi GÓC THẬT tại từng vị trí; hốc mộng xiên > 45° (54°, 70°, 77°) gắn cờ để kỹ thuật chọn phương án, không ép cứng 45°.",
      "Bỏ hoàn toàn V 3° (mã cũ VEE-05). Viền uốn cong 18 mm (kiểu trần hạt đậu WA2): dán ép sẵn 2 lớp PET 9 mm (phôi 2400×160), chạy dao 15° sâu 9 mm, bước chia đều n = round(L/20), mặt lõm vẽ đỏ ACI 1 (lật mặt), bắt buộc uốn thử trước khi cắt loạt.",
      "Thời gian cắt tham chiếu: cắt đứt 4 cạnh < 1 phút; vát V viền 4 cạnh ~1,5 phút; 3–4 miếng vát V viền/tấm ~2–2,5 phút; SP5 chạy 2 lượt; ~2 phút/tấm lên xuống phôi.",
    ],
    tags: ["dao V", "Amor", "45 độ", "uốn cong", "WA2", "xiao"],
    status: "ACTIVE",
  },
  {
    id: "R02",
    category: "Bản vẽ & DXF",
    title: "Tách 2 tầng file DXF & Quy chuẩn đóng gói NAS",
    summary:
      "Tách rạch ròi DXF SX (lưu NAS trong zip 3 file, có khung & nhãn) và DXF CNC thuần (giao máy xiao từng file lẻ, KHÔNG zip).",
    details: [
      "Tầng 1 — DXF SX (lưu NAS & lập LSX): giữ khung CNCNEST_SHEET (màu vàng/ACI 9, cấm ACI 8) và nhãn mã tấm LABEL_MA màu vàng (gồm mã thi công + mã tấm ngắn), đóng gói 'YYYYMMDD_Don_<mã>_<khách>.zip' gồm đúng 3 file (DXF SX + PDF SX + PDF LSX), kiểm MD5.",
      "Tầng 2 — DXF CNC thuần (giao máy xiao): giao từng file DXF lẻ, KHÔNG nén zip, xóa sạch khung/chữ/dim/layer xanh lá, xuất chuẩn AutoCAD DXF R2010 UTF-8 (R2007 tương thích ngược).",
      "Thợ CNC dùng bút lông ghi tay mã tấm lên mặt sau ngay sau khi cắt để lắp ghép đúng vị trí.",
      "Khung tên bản vẽ bắt buộc đủ 3 trường: NGÀY, KÍCH THƯỚC RON V, MÃ VẬT LIỆU (2 lớp: mã thiết kế = mã CVN). Tiếng Anh bắt buộc trên shop ('R AS PER CUSTOMER DRAWING', 'AS PER CVN SITE MEASUREMENT', 'NOT YET SITE-MEASURED').",
    ],
    tags: ["DXF", "NAS", "CNCNEST_SHEET", "LABEL_MA", "R2010", "shop"],
    status: "ACTIVE",
  },
  {
    id: "R03",
    category: "Màu dao & Soát lỗi",
    title: "Quy ước Màu ACI = Dao SP & Checklist Soát Bản Vẽ",
    summary:
      "ACI 8 = SP8 cắt đứt; ACI 5 = SP5 vát V; ACI 4 = SP4 cắt cạn; ACI 1 đỏ = lật mặt; ACI 6 = ghi chú sửa shop.",
    details: [
      "Quy ước màu dao chuẩn CVN: Xám ACI 8 = SP8 cắt đứt; Xanh dương ACI 5 = SP5 vát V mọi biên dạng (SP3 chỉ đường thẳng); ACI 4 = SP4 cắt cạn (dao thẳng hạ nông); Đỏ ACI 1 = nét lật mặt (cắt V mặt sau gấp góc); Magenta ACI 6 = ghi chú sửa/lỗi trên shop (không cắt).",
      "Xanh lá ACI 3 chỉ để thể hiện đường tách tấm trên shop — bắt buộc xóa sạch trước khi đưa vào xiao.",
      "Cấm tuyệt đối đặt màu ACI 8 cho khung nesting hoặc layer ngoài khu CNC (tránh máy cắt đứt nhầm).",
      "Viền ngoài giáp tường KHÔNG vát V (chỉ SP8); đường tách tấm bên trong có nửa V (SP5 + SP8 trùng). Bắt buộc soát: nẹp inox cam (dán chồng vs chèn khe), trừ độ dày vải/simily 0,8–1 mm/mặt, kiểm xoay ngược 180° chi tiết hình bình hành (bài học 992 CBRE & DH Hoàng).",
    ],
    tags: ["ACI", "SP8", "SP5", "SP4", "lật mặt", "soát bản vẽ"],
    status: "ACTIVE",
  },
  {
    id: "R04",
    category: "Nesting & Vật tư",
    title: "Lề/Khe Nesting, Common-line & Chiều vân PET",
    summary:
      "Tấm 2440×1220 đặt vùng xếp 2400×1200 (lề dài 20mm/bên, lề rộng 10mm/bên, khe rời 10–12mm). Phôi dư giữ ≥ 300×300mm.",
    details: [
      "Khổ tấm thực tế: 2440×1220 (chính) → vùng xếp 2400×1200 (lề dài 20 mm/bên, lề rộng 10 mm/bên, lề biên tối thiểu ≥ 10 mm để giữ lực hút chân không). Tấm 9 mm CQ 2420×1220 đặt lề dài 10 mm/bên. Ngoài ra có khổ 2800×1200 (PET 12 theo đơn), 1220×2800×12 (CVN chống cháy/Pcoustic).",
      "Khe giữa các chi tiết rời: 10–12 mm. Common-line (khe = 0) CHỈ áp dụng cho chi tiết chữ nhật thẳng trùng khít theo sơ đồ duyệt (kiểu baffle 300×2400) hoặc đường chung trùng tâm ron V (SP5 + SP8); cấm dùng cho biên dạng cong, vát xiên phức tạp hoặc chi tiết nhỏ dễ trượt chân không.",
      "Chiều vân: Mã có vân (CVLK, CVN Luxury Series Veneer PET) bắt buộc giữ 1 chiều (kiểm tra đồng nhất ánh sợi dưới đèn rọi). Tấm PET trơn cho phép xoay 90° để tối ưu hao hụt.",
      "Phôi dư / hàng lẻ: giữ phôi nguyên vẹn kích thước ≥ 300×300 mm để tái sử dụng cho đơn lẻ.",
    ],
    tags: ["nesting", "2400x1200", "common-line", "lề", "khe", "chiều vân", "phôi dư"],
    status: "ACTIVE",
  },
  {
    id: "R05",
    category: "Kết cấu & Ngàm",
    title: "Công thức Ngàm lắp ghép & 3 Ngưỡng thịt an toàn",
    summary:
      "Ngàm vuông dao rung = độ dày − 0,5 mm (8,5mm / 11,5mm). Lỗi chặn: V cách nét đỏ < 15mm; vách hốc mộng ≥ 3mm; thịt lỗ treo ≥ 15mm.",
    details: [
      "Ngàm vuông dao rung (không dog-bone): độ rộng ngàm = độ dày − 0,5 mm → 8,5 mm cho PET 9 mm; 11,5 mm cho PET 12 mm (chỉ áp dụng cho PET thường lắp vuông góc trần lưới/trần lam).",
      "Ngàm giao xiên tính theo công thức hình chiếu: L = t/sin(θ) + w/tan(θ) + khe (riêng hốc mộng viền hạt đậu 18 mm khe +0,3 mm cho đầu thanh PET 9). Vật liệu cứng (HOF-08, Veneer) KHÔNG bóp dôi −0,5 mm.",
      "3 Ngưỡng thịt bắt buộc: (1) Vách thịt giữa 2 hốc/mộng nông ≥ 3 mm (< 3 mm bỏ mộng, chuyển áp sát dán/bắn vít); (2) Thịt quanh ngàm/lỗ treo chịu lực ≥ 15 mm (< 15 mm cảnh báo thử tải 24–48h); (3) Ron V mặt trước cách nét đỏ lật mặt < 15 mm = LỖI CHẶN bắt buộc xóa; cách lỗ/ngàm < 15 mm = CẢNH BÁO.",
      "Hoa văn CVN tự thiết kế (khuyến nghị cảnh báo): khoảng cách ron ≥ 12 mm, chữ khắc nét đơn cao ≥ 80–90 mm, ron cách mép ≥ 40 mm.",
    ],
    tags: ["ngàm", "8.5mm", "11.5mm", "ngưỡng thịt", "15mm", "3mm", "lỗi chặn"],
    status: "ACTIVE",
  },
  {
    id: "R06",
    category: "Chất lượng & QC",
    title: "Dung sai, Phân loại lỗi QC (L1/L2/L3) & Quy cách Thi công",
    summary:
      "Cắt CNC ±0,5mm; ghép thử xưởng ≤0,5mm; công trình ≤1mm. Bắt buộc ghi mã lỗi L1 (Bản vẽ) / L2 (Thao tác) / L3 (Máy).",
    details: [
      "Dung sai chuẩn CVN: cắt CNC ±0,5 mm; khe ghép không ron tại xưởng ≤ 0,5 mm; nghiệm thu công trình khe ghép ≤ 1 mm, mạch thẳng ≤ 2 mm/3 m (điều kiện nền tường phẳng ≤ 2 mm/2 m); chia tấm hiện trường ±2 mm. Dụng cụ đo tối thiểu: thước cặp 150 mm, thước cuộn 5 m, thước nhôm 2 m, ê ke.",
      "Phân loại lỗi QC bắt buộc khi không đạt: L1 (lỗi bản vẽ / bóc tách → trả Vẽ kỹ thuật); L2 (lỗi thao tác CNC → trả Gia công CNC + lập LSX bổ sung); L3 (lỗi máy móc / dao → trả CNC + báo phụ trách bảo trì máy). Tấm cắt lại KHÔNG tính KPI-A, tính vào hao hụt.",
      "Thi công chuẩn: Ốp vách và ốp trần phẳng bằng tấm PET dán keo trực tiếp (KHÔNG dùng chốt chống rơi trần). Trần lam Baffle dùng thanh C chịu lực 41×41 bước 1,0–1,2 m, thanh lam cắt CNC khía móc gài trực tiếp (không dùng clip U nhôm/sắt hộp 30×30).",
      "Mốc bấm đồng hồ tiến độ SX (không gộp thời gian thi công): khi hội đủ 3 điều kiện (1) Khách ký shop final theo đo thực tế + (2) Kế toán xác nhận nhận cọc/cho SX + (3) Vật tư đã về xưởng (ngoại lệ cắt gấp: cắt bổ sung/sửa lỗi & Google–Unity). Sau ký shop phát sinh = Change Request Rev.01, Rev.02.",
    ],
    tags: ["dung sai", "QC", "L1", "L2", "L3", "thanh C 41x41", "dán keo", "tiến độ"],
    status: "ACTIVE",
  },
  {
    id: "R07",
    category: "QS, Hao hụt & KPI",
    title: "Định mức Dự toán QS, Năng suất Thi công & KPI Xưởng",
    summary:
      "Tách 2 chỉ số: Dự toán QS (15% chuẩn / 20% viền cong) vs KPI hao hụt xưởng (< 3%) & KPI-A sản lượng ≥ 30 tấm/ngày.",
    details: [
      "Định mức hao hụt dự toán QS: 15% cho PET chuẩn nesting tối ưu; 20% cho viền cong, thanh uốn, nhiều mối nối; hoa văn rời/sóng cong/HOF-08/Pcoustic chạy nesting thực tế (có thể 27–30%; bỏ mức cũ 10%).",
      "KPI vận hành xưởng (1.000 m² Q9, ~20 nhân sự, 1 máy Amor CNC, 1 máy ép 8 MPa): KPI-A sản lượng ≥ 30 tấm/ngày (công suất tham chiếu ~40 tấm/ngày); KPI hao hụt xưởng < 3% = (tấm thực dùng − tấm theo LSX) / tấm theo LSX.",
      "Năng suất thi công thực tế (cập nhật 18/12/2026): Dán PET vách trơn & vách PET rãnh U chỉ nổi = 10 m²/ngày công; vách hoa văn nhiều mảnh rời (kiểu HALEON) ~1,5–3 m²/ngày công. Công thức hiệu chỉnh: năng suất = diện tích / (số người × số ngày).",
      "Hệ số điều kiện thi công (Q3): Cao độ >3,5 m (×0,7) và >6 m (×0,6) — KHÔNG nhân dồn 2 bậc chiều cao; nhiều góc/ổ điện ×0,8; ca đêm/đang vận hành ×0,85; sàn hệ số tổng tối thiểu ≥ 0,45.",
    ],
    tags: ["15%", "20%", "hao hụt <3%", "KPI-A", "30 tấm/ngày", "10 m2/ngày"],
    status: "ACTIVE",
  },
  {
    id: "R08",
    category: "Danh mục & Mã NVL",
    title: "Chuẩn hóa Mã tấm PET, Độ dày & Phạm vi Dịch vụ CVN",
    summary:
      "Độ dày kinh doanh: 9mm & 12mm (18/27mm ép tại xưởng; không có 24mm). Tự gộp CVELK=CVLK, BP=CVBP, OFI=CVFI, CVFG12-03=CVFG03.",
    details: [
      "Hệ mã NVL chuẩn (~196 mã đang dùng): BS, CVFI, CVBP, CVFG, CVDK, CVLK, CVN (chống cháy). Quy tắc chuẩn hóa: CVxx12-yy là bản 12 mm của CVxxyy (VD: CVFG12-03 = CVFG03 dày 12 mm; CVBP12-01 = CVBP01); BP = CVBP; OFI-xx = CVFIxx; tự gộp CVELK = CVLK cùng số màu.",
      "Ngoại lệ 12 mm không chứa '12' trong mã: CVBP04, CVBP53, CVBP61, CVLS42, CVKP40, CVYH602. Tỷ trọng quy đổi thực tế (IBST/CQ): PET 9 mm ≈ 200–211 kg/m³ (1,8–1,9 kg/m²); PET 12 mm ≈ 167–200 kg/m³ (2,0–2,4 kg/m²).",
      "Độ dày kinh doanh: 9 mm và 12 mm. Tấm 18 mm và 27 mm được ép dán 2–3 lớp tại xưởng bằng máy ép 8 MPa. Công ty KHÔNG kinh doanh tấm 24 mm.",
      "Phạm vi dịch vụ: CVN CHỈ thi công tiêu âm (tấm PET, HOF-08 Super FR Panel, Pcoustic, vách bọc vải/simily, trần caro/lam Baffle, nẹp inox dán chồng) và bán vật tư cách âm (AP20/AP25, rockwool, phonebooth, Tecsound SY70, len gỗ, gỗ nan DAYIN, thảm phủ tường). KHÔNG thi công trọn gói cách âm (vách khung/cửa/sàn nổi) và không thi công sàn cách âm hay trần ACOSEAM.",
    ],
    tags: ["mã PET", "CVLK", "CVBP", "CVFI", "CVFG", "9mm", "12mm", "HOF-08"],
    status: "ACTIVE",
  },
  {
    id: "R09",
    category: "Bảo trì & Kinh nghiệm",
    title: "Nhật ký Sự cố Máy Amor & Bài học Thực chiến (BT-03 / TC-05)",
    summary:
      "Thay nỉ bàn ~18 tháng/lần. Lưu sẵn cách xử lý lỗi AL20.3 encoder, lỗi đường vào dao và 7 bài học thi công thực tế.",
    details: [
      "Bảo trì máy Amor CNC: thay bàn lót nỉ (felt) định kỳ ~18 tháng/lần (hoặc sớm hơn khi vết cắt cũ gây sai độ sâu). Khi máy hỏng, thợ báo tổ trưởng & nhóm Zalo Sản xuất / File sản xuất, tag phụ trách kỹ thuật ghi nhật ký BT-03 ngay trong ca.",
      "Sự cố đã ghi nhận: (1) 21/11/2026 báo lỗi AL20.3 (mất tín hiệu encoder–driver do cáp thay không phù hợp → thay cáp MR-J3ENCBL5M-A1-H); (2) 12/12 lỗi đường vào dao tạo vết khía (L2); (3) 12/12 cắt sai kích thước đơn 952 Huawei (L1, cắt bù 1 tấm CVFG002).",
      "Bài học thực chiến TC-05: (1) 992 CBRE trần hạt đậu WA2 — thợ từ chối gọt tay nên bản vẽ phải chính xác tuyệt đối, hốc mộng theo điểm tiếp xúc, ngàm hở miệng trên; (2) 921 UNION lệch màu 2 lô trần & CVLK22 có vân mạnh dưới đèn; (3) 992 CBRE & DH Hoàng — bắt buộc trừ độ dày nẹp inox 8 mm và vải/simily 0,8–1 mm/mặt; (4) DH Hoàng B23/B24 — kiểm xoay ngược 180° hình bình hành; (5) Vách 3900 tách đường ngang theo y = 2557–2732,5.",
    ],
    tags: ["AL20.3", "encoder", "nỉ bàn", "992 CBRE", "921 UNION", "952 Huawei", "TC-05"],
    status: "ACTIVE",
  },
  {
    id: "R10",
    category: "Chứng chỉ & Pháp lý",
    title: "Câu chữ Chứng chỉ Chuẩn, Thuật ngữ & Mục Chờ Sếp Duyệt",
    summary:
      "Dùng đúng chứng chỉ thật (ASTM E84 Class A SGS 2021, QCVN 06:2022 IBST 2025, NRC 0,85). CẤM nói 'không cháy / không bắt lửa'.",
    details: [
      "Câu chuẩn chứng chỉ cháy & âm học khi tư vấn/báo giá: 'ASTM E84 Class A (SGS 2021 — CASTLE VIETNAM CO., LTD., FSI 5 / SDI 250); QCVN 06:2022: Ch1 – BC2 – ĐT1 (IBST 2025); ISO 11925-2 đạt (QUATEST 3); NRC 0,85 (SGS ISO 354, khe 200 mm)'.",
      "CẤM TUYỆT ĐỐI dùng cụm từ 'không cháy / không bắt lửa'; KHÔNG trích bản 2022 đứng tên Nantong Ofisolution; KHÔNG ghi 'EN 13501 class B / B1' hay 'ISO 9001'; KHÔNG cam kết RT60 (chỉ ghi ước tính Sabine nếu tư vấn phòng họp).",
      "Từ điển nội bộ xưởng: 'hàng lẻ' = tấm thừa/offcut; 'VT khách' = vật tư khách cấp; 'lật mặt' = cắt V mặt sau gấp góc; 'bổ sung' = đơn cắt thêm/cắt lại; 'bộ 3 file' = DXF SX + PDF SX + PDF LSX; 'viền V3' = nửa ron V6 vát 45° một bên.",
      "10 nhóm [CHỜ SẾP DUYỆT] (S-1..S-10: bộ chứng từ đơn bán VT, giá trị đơn MISA trước VAT, phân quyền CRM/AMIS, sửa Catalog REV01 PCCC, tách KPI-A hàng khách cấp...) — AI luôn nêu rõ 'đang chờ Ban Giám Đốc duyệt' nếu được hỏi.",
    ],
    tags: ["ASTM E84", "QCVN 06:2022", "NRC 0.85", "chống cháy", "chứng chỉ", "S-1..S-10"],
    status: "PENDING_GM",
  },
  {
    id: "R11",
    category: "Đo bóc QS (20/12)",
    title: "Quy tắc Đo bóc Khối lượng QS Chuẩn CVN (Chốt 11/11/2026)",
    summary:
      "Chiều cao tường tính cả len chân; KHÔNG trừ lỗ/ổ điện; vách 2 mặt ×2; phone booth 3 mặt; viền trần 27mm = 3 lớp 9mm; vải +50mm/cạnh.",
    details: [
      "Chiều cao tường LUÔN tính cả len chân tường (vì tấm tiêu âm dán trước rồi mới lắp len chân).",
      "KHÔNG trừ các lỗ khoét nhỏ và lớn (ổ điện, công tắc, lỗ kỹ thuật) vì vẫn tốn nguyên tấm; CHỈ trừ hốc thật lớn (VD hốc TV) nếu miếng cắt ra còn tái sử dụng được.",
      "Vách ngăn 2 mặt ghép từ 2 miếng → nhân đôi diện tích (×2); 1 miếng → tính bình thường. Phone booth / cabin tiêu âm phải đếm ĐỦ các mặt dán tiêu âm (thường 3 mặt: lưng + 2 vách hông).",
      "Viền trần cong 27 mm (trần hạt đậu): ép 3 lớp PET 9 mm, tính theo băng đứng = chu vi × chiều cao rủ; 1 tấm chuẩn 1220×2440 cắt được 8 thanh kích thước 150×2440 mm.",
      "Vải bọc vách tiêu âm: khổ 1300 mm (bọc tấm rộng 1200), cộng +50 mm mỗi cạnh (+100 mm mỗi chiều), giữ 1 chiều hoa văn (không xoay 90°), đặt mua theo mét dài tách từng mã màu và ghi chú 'mua cùng 1 lô nhuộm'. Mảnh nhỏ tận dụng tồn kho (VD AP37) KHÔNG làm tròn lên 1 tấm.",
    ],
    tags: ["đo bóc", "len chân", "không trừ lỗ", "phone booth", "viền 27mm", "vải bọc", "TL-QS"],
    status: "ACTIVE",
  },
  {
    id: "R12",
    category: "Xếp & Cắt QS (20/12)",
    title: "Quy tắc Xương cá, Ron V & Chi tiết nhỏ Hàng loạt (Chốt 03/12/2026)",
    summary:
      "Mọi mối ghép hoa văn xương cá BẮT BUỘC nằm trùng đường ron V. Chi tiết nhỏ lặp lại chạy common-line lề 10mm giảm thời gian cắt 7 lần.",
    details: [
      "Hoa văn xương cá / đường ron V (thường vẽ màu đỏ trên bản vẽ khách): đó là đường cắt rãnh V trên bề mặt, KHÔNG phải cắt đứt rời từng thanh nhỏ.",
      "Giữ tấm lớn tối đa theo khổ tấm chuẩn; MỌI đường ghép nối giữa các tấm BẮT BUỘC phải nằm đúng trên một đường ron V — cấm tuyệt đối ghép nối tại vị trí không có ron V.",
      "Chi tiết nhỏ số lượng lớn (VD: bộ bo góc 12 mm gồm 50×160 + 50×170, xếp 161 bộ/tấm): áp dụng cắt đường chung (common-line) với viền giữ chân không 10 mm xung quanh, giúp thời gian cắt giảm từ >50 phút xuống chỉ ~7 phút/tấm.",
      "Vách rãnh U chỉ nổi (kiểu RanhU): bóc công dán vách chuẩn + công bóc dải/khò/dán chỉ tại xưởng (không cộng hao hụt phế phẩm quá cao). Tuổi thọ lưỡi dao CNC tham chiếu ~5 tấm/lưỡi.",
    ],
    tags: ["xương cá", "ron V", "mối ghép", "common-line", "bo góc", "rãnh U", "TL-QS"],
    status: "ACTIVE",
  },
  {
    id: "R13",
    category: "Đơn giá & Chi phí (20/12)",
    title: "Giá tấm PET, Đơn giá CNC & Chi phí Nhân công CVN (Nội bộ ✅)",
    summary:
      "Sếp chốt vốn tấm: 9mm = 500k, 12mm = 650k; CNC hoa văn = 300k–350k/tấm (không tính theo mét dao); công dán 700k/ngày; OT CNC 70k/h/người.",
    details: [
      "Giá vốn tấm chuẩn Sếp chốt (chưa VAT, khổ 1220×2440): PET 9 mm = 500.000 đ/tấm; PET 12 mm = 650.000 đ/tấm (riêng tấm 12 mm làm bo góc = 450.000 đ/tấm). Lưu ý: Bảng giá phân dòng 19/08 có mức riêng theo dòng (Economy CVLK 9mm 540k / bán 630k; Signature BS/BP/CVFG/CVDK 9mm 690k / 12mm 860k; Leed CVFI 9mm 860k / 12mm 1.060k; Veneer 1.170k; Chống cháy hạng A 2,8m 2.260k) — khi gặp dòng đặc biệt phải hỏi Anh Quang chốt giá áp dụng.",
      "Đơn giá CNC hoa văn (kể cả cắt rãnh cạn): 300.000–350.000 đ/tấm (đã bao gồm khấu hao máy Amor, KHÔNG cộng khấu hao 2 lần và KHÔNG tính hoa văn theo mét đường dao).",
      "Nhân sự & Tăng ca: Công thợ thi công/dán = 700.000 đ/ngày công (8h) với năng suất vách phẳng/rãnh U = 10 m²/ngày (cập nhật 18/12); thợ bọc vải tay nghề còn mới nên dự phòng thêm ngày công. Lương tăng ca CNC = 70.000 đ/giờ/người × 2 người; báo giá tăng ca cho khách bắt buộc cộng đủ điện cao điểm + khấu hao máy + kho bãi + nhân sự.",
      "Vận chuyển nội thành TP.HCM (chi phí nội bộ tham chiếu): 500.000 đ/chuyến.",
    ],
    tags: ["500k", "650k", "300k", "350k", "700k/ngày", "tăng ca 70k", "CNC", "giá vốn"],
    status: "ACTIVE",
  },
  {
    id: "R14",
    category: "Công thức Giá bán (20/12)",
    title: "Công thức Giá bán (÷ 0,6), Làm tròn & Bậc giá Tham chiếu",
    summary:
      "Giá bán chưa VAT = Tổng chi phí ÷ 0,6 (lãi gộp 40%), VAT 8%. Báo giá khách làm tròn tổng chẵn (phần lẻ đưa vào chiết khấu).",
    details: [
      "Công thức định giá chuẩn Sếp chốt (21/11/2026): Liệt kê đầy đủ toàn bộ chi phí trực tiếp + khấu hao/vận hành → Giá bán chưa VAT = Tổng chi phí ÷ 0,6 (biên lãi gộp 40% trên giá bán; ngưỡng cảnh báo tối thiểu 30%). Ngoại lệ đã duyệt: bo góc 12 mm dùng ÷ 0,65; mockup (CHUBB) dùng ÷ 0,8. Thuế VAT = 8%.",
      "Quy tắc làm tròn & trình bày (02/12/2026): Trên báo giá gửi khách, làm tròn tổng cộng cuối cùng thành số chẵn đẹp (đưa phần chênh lẻ vào dòng Chiết khấu). Trên Sheet 1 tóm tắt trình Sếp: làm tròn lên gọn theo /m² và tách rõ bảng so sánh 9 mm vs 12 mm (cả Chưa VAT & Có VAT).",
      "Bậc giá thị trường CVN để tự kiểm tra bất thường (/m² chưa VAT): Vách phẳng (550k–950k/m²) < Trần khung (1,2–1,4tr/m²) < Trần lam thẳng (1,64–1,76tr/m²) < Trần lam cong/tròn (~2,7tr/m²) < Vách CNC 2 lớp bản đồ (~3,65tr/m²).",
      "Quy tắc Thời gian Sản xuất (27/11/2026): Chỉ tính thời gian gia công tại xưởng từ lúc đo đạc thực tế đến khi xong hàng chuẩn bị giao — KHÔNG gộp ngày lắp đặt công trình vào thời gian sản xuất.",
    ],
    tags: ["÷ 0,6", "biên 40%", "VAT 8%", "làm tròn", "bậc giá", "thời gian SX", "TL-QS"],
    status: "ACTIVE",
  },
  {
    id: "R15",
    category: "Thương mại & Kỷ luật AI",
    title: "Điều khoản MB Bank, Thanh toán & Kỷ luật Nhãn Dữ liệu AI",
    summary:
      "TK nhận tiền: MB Bank 5531686868 (CN Q8). Miễn ship HCMC > 20 m². AI bắt buộc gắn nhãn ✅ Đã chốt / 🟠 Giả định / ❌ Thiếu (không tự bịa).",
    details: [
      "Tài khoản ngân hàng chính thức (thay thế VCB cũ): MB Bank — Số TK 5531686868 — Chủ TK: CÔNG TY TNHH VIỆT NAM LÂU ĐÀI — CN Quận 8.",
      "Vận chuyển & Thanh toán (13/11/2026): Miễn phí vận chuyển CHỈ khi giao nội thành TP.HCM VÀ > 20 m² (khác điều kiện tách thành dòng 'Phí vận chuyển (gói)'). Đơn vật tư: 50/50 (đợt 2 + đủ VAT trước giao). Đơn cung cấp & thi công: 50% trước VAT → thanh toán đến 95% có VAT → 5% bảo hành. Hiệu lực báo giá: 15 ngày; bảo hành 12 tháng (phản hồi 48h); không hủy trong 15 ngày trước ngày giao.",
      "Chuỗi chứng từ chuẩn: Báo giá → Đơn hàng (ĐH-YY-SĐH) → Lệnh SX → Biên bản giao nhận/nghiệm thu → Quyết toán (số lượng bàn giao & thanh toán khớp 100%).",
      "Kỷ luật Trợ lý AI CVN: Luôn đưa kết luận lên đầu (tổng m², số tấm, % hao hụt, tổng chưa VAT & có VAT); bắt buộc gắn nhãn rõ ✅ Đã chốt · 🟠 Giả định (chờ duyệt) · ❌ Thiếu dữ liệu (hỏi lại, tuyệt đối KHÔNG tự bịa số liệu thị trường); KHÔNG BAO GIỜ đưa giá vốn hay công thức ÷ 0,6 ra file gửi khách.",
    ],
    tags: ["MB Bank", "5531686868", "miễn ship", "thanh toán", "50/50", "kỷ luật AI", "bảo mật"],
    status: "ACTIVE",
  },
];

/**
 * Tạo khối System Prompt chứa Bộ Não Hợp nhất CVN (Kỹ thuật 18/12 + TL-QS 20/12/2026)
 * phù hợp từng ngữ cảnh AI & phân quyền vai trò.
 */
export function buildCvnAiBrainPrompt(
  mode: "CHAT" | "REPORT" | "PARSE_ORDER" | "PARSE_QS",
  role?: UserRole
): string {
  const isPrivilegedCommercial =
    role === "MANAGER" ||
    role === "GM" ||
    role === "ACCOUNTANT" ||
    role === "QS";

  const securityNotice = isPrivilegedCommercial
    ? "BẢO MẬT & KỶ LUẬT DỮ LIỆU: Được phép phân tích giá vốn chuẩn (500k/650k, CNC 300-350k, công 700k, công thức ÷0,6) ở chế độ nội bộ, NHƯNG tuyệt đối không lộ giá mua NCC mật (BT-04 / FOB) và nhắc rõ không in giá vốn/÷0,6 lên báo giá khách. Luôn phân biệt 3 mức: ✅ Đã chốt · 🟠 Giả định (chờ duyệt) · ❌ Thiếu dữ liệu (hỏi lại, không tự bịa). Các mục [CHỜ SẾP DUYỆT] (S-1..S-10) phải nói rõ 'đang chờ Ban Giám Đốc duyệt'."
    : "BẢO MẬT NGHIÊM NGẶT: Không tiết lộ giá vốn tấm, công thức biên lợi nhuận ÷0,6 hay chi phí nội bộ; chỉ trả lời về kỹ thuật, vận hành, quy chuẩn DXF/CNC và giá bán công bố. Các mục S-1..S-10 phải nêu rõ 'đang chờ Ban Giám Đốc duyệt'.";

  if (mode === "PARSE_ORDER") {
    return `QUY CHUẨN KỸ THUẬT & MÃ VẬT LIỆU CVN ACOUSTICS (Bắt buộc tuân thủ):
- Hệ mã NVL chuẩn: BS, CVFI, CVBP, CVFG, CVDK, CVLK, CVN, HOF-08, PCOUSTIC.
- Quy tắc chuẩn hóa mã: CVELKxx -> CVLKxx; BPxx -> CVBPxx; OFI-xx -> CVFIxx; CVxx12-yy (VD: CVFG12-03, CVDK 12-02) -> mã chuẩn CVFG03 / CVDK02 và thickness_mm = 12.
- Ngoại lệ 12mm không ghi '12' trong mã: CVBP04, CVBP53, CVBP61, CVLS42, CVKP40, CVYH602.
- Độ dày kinh doanh: 9mm, 12mm (18mm/27mm là ép dán 2-3 lớp; không có 24mm).
- Phân biệt đơn gốc và đơn bổ sung/cắt lại ('Bổ sung' + lý do ngắn), ghi chú VT khách cấp ('VT khách') nếu có.`;
  }

  if (mode === "PARSE_QS") {
    return `QUY CHUẨN BÓC TÁCH KHỐI LƯỢNG, ĐỊNH GIÁ & THƯƠNG MẠI QS CVN ACOUSTICS (Hợp nhất 20/12/2026):
1. KHỔ TẤM & HAO HỤT (✅ Đã chốt):
   - Khổ tấm PET chính: 2440×1220mm, vùng xếp hữu dụng 2400×1200mm = 2.88 m²/tấm (lề dài 20mm/bên, lề rộng 10mm/bên).
   - Hao hụt dự toán bắt buộc (BỎ mức 10% cũ): 15% cho PET phẳng/chuẩn nesting tối ưu; 20% cho viền cong, thanh uốn, nhiều mối nối; hoa văn rời/sóng cong/HOF-08/Pcoustic ghi chú chạy nesting thực tế (25–30%).
2. QUY TẮC ĐO BÓC BẮT BUỘC (✅ Chốt 11/11–03/12):
   - Chiều cao tường TÍNH CẢ len chân tường (dán tiêu âm trước khi lắp len).
   - KHÔNG trừ lỗ khoét nhỏ/lớn (ổ điện, công tắc); chỉ trừ hốc thật lớn (hốc TV) nếu miếng cắt tái sử dụng được.
   - Vách ngăn 2 mặt ghép 2 miếng → ×2 diện tích. Phone booth / cabin → đếm ĐỦ 3 mặt (lưng + 2 hông).
   - Viền trần cong 27mm (trần hạt đậu) = ép 3 lớp PET 9mm, tính theo chu vi × chiều cao rủ (1 tấm chuẩn ra 8 thanh 150×2440mm).
   - Vải bọc vách: khổ 1300mm (bọc tấm 1200), cộng +50mm/cạnh (+100mm/chiều), 1 chiều vân, đặt theo mét dài tách màu cùng 1 lô nhuộm.
   - Hoa văn xương cá / ron V: ron V là rãnh mặt không cắt đứt; mọi mối ghép bắt buộc nằm trên ron V.
   - Mảnh dư tồn kho (hàng lẻ) không làm tròn lên 1 tấm.
3. ĐƠN GIÁ CHUẨN & CÔNG THỨC BÁN (✅ Đã chốt):
   - Giá vốn tấm chuẩn (chưa VAT): PET 9mm = 500.000 đ/tấm; PET 12mm = 650.000 đ/tấm. (Dòng đặc biệt như Signature/Leed/Veneer/Class A ghi chú kiểm tra bảng giá phân dòng).
   - CNC hoa văn / rãnh cạn: 300.000–350.000 đ/tấm (đã gồm khấu hao máy, không tính theo mét dao). Cắt phẳng đơn giản: ~150.000 đ/tấm.
   - Công thợ lắp đặt: 700.000 đ/ngày công, năng suất vách phẳng/rãnh U = 10 m²/ngày (~70.000 đ/m² vốn trước hệ số điều kiện); vách hoa văn nhiều mảnh rời ~1,5–3 m²/ngày.
   - Công thức giá bán chưa VAT: Tổng chi phí ÷ 0,6 (biên lãi gộp 40%) → gợi ý giá bán tham chiếu chưa VAT: tấm PET 9mm ~835.000–850.000 đ/tấm, tấm PET 12mm ~1.085.000–1.100.000 đ/tấm, CNC hoa văn ~500.000–585.000 đ/tấm. Thuế VAT chuẩn: 8%.
   - Vận chuyển: Miễn phí CHỈ nội thành TP.HCM > 20 m²; nếu ≤ 20 m² hoặc ngoại tỉnh tách thêm dòng Phí vận chuyển (gói).
4. CHUẨN HÓA MÃ & PHẠM VI:
   - Độ dày: 9mm & 12mm (18/27mm ép 2–3 lớp; KHÔNG có 24mm). Chuẩn hóa: CVELK->CVLK, BP->CVBP, OFI->CVFI, CVFG12-03->CVFG03 (12mm).
   - Chứng chỉ chuẩn nếu ghi chú: ASTM E84 Class A (SGS 2021 — CASTLE VIETNAM), QCVN 06:2022 Ch1–BC2–ĐT1 (IBST 2025), NRC 0,85 (SGS ISO 354, khe 200mm). Cấm ghi 'không cháy/không bắt lửa'.`;
  }

  if (mode === "REPORT") {
    return `BỘ CHUẨN KPI, KỸ THUẬT & GIÁ THÀNH XƯỞNG CVN ACOUSTICS (Hợp nhất 20/12/2026):
- Quy mô xưởng: 1.000 m² Q9, ~20 nhân sự, 1 máy SHANDONG AMOR CNC dao rung (phần mềm xiao), 1 máy ép 8 MPa.
- Mục tiêu KPI xưởng:
  1) KPI-A Sản lượng: mục tiêu ≥ 30 tấm/ngày (công suất tham chiếu ~40 tấm/ngày). Tấm cắt bổ sung/lỗi KHÔNG tính KPI-A.
  2) KPI Hao hụt xưởng: mục tiêu < 3% = (tấm thực dùng − tấm theo LSX) / tấm theo LSX (tách biệt với định mức dự toán QS 15%/20%).
  3) Phân loại lỗi QC chuẩn CVN: L1 = Lỗi bản vẽ/bóc tách (trả Vẽ kỹ thuật); L2 = Lỗi thao tác CNC (cá nhân); L3 = Lỗi máy móc/dao (bảo trì máy Amor: AL20.3 encoder, bàn nỉ ~18 tháng/lần, dao ~5 tấm/lưỡi).
  4) Chuẩn thương mại & tài chính (nội bộ): Giá vốn chuẩn tấm 9mm 500k / 12mm 650k; CNC hoa văn 300–350k/tấm; tăng ca CNC 70k/giờ/người × 2 người; công thợ dán 700k/ngày (10 m²/ngày); công thức giá bán = Tổng chi phí ÷ 0,6 (biên mục tiêu 40%, cảnh báo < 30%).
- Mốc bấm đồng hồ tiến độ SX chỉ tính thời gian tại xưởng khi đủ 3 điều kiện: Khách ký shop đo thực tế + Kế toán xác nhận cọc/cho SX + Vật tư đã về xưởng (không gộp ngày lắp đặt).
- ${securityNotice}`;
  }

  // Full CHAT unified brain (Technical 18/12 + TL-QS 20/12 — 15 rule groups)
  const commercialSection = isPrivilegedCommercial
    ? `
11. ĐO BÓC KHỐI LƯỢNG QS (✅ 11/11/2026): Chiều cao tường tính CẢ len chân; KHÔNG trừ lỗ/ổ điện (chỉ trừ hốc TV thật lớn khi tái sử dụng được); vách 2 mặt = 2 miếng → ×2; phone booth đếm đủ 3 mặt; viền trần cong 27mm = 3 lớp PET 9mm (chu vi × cao rủ; 1 tấm ra 8 thanh 150×2440); vải bọc khổ 1300mm (+50mm/cạnh, giữ 1 chiều vân, đặt mét dài tách màu cùng 1 lô nhuộm); mảnh dư tồn kho không làm tròn lên 1 tấm.
12. XƯƠNG CÁ, RON V & CHI TIẾT NHỎ (✅ 03/12/2026): Ron V (thường vẽ đỏ trên BV khách) là rãnh mặt không cắt đứt; giữ tấm lớn nhất và MỌI mối ghép bắt buộc nằm trùng đường ron V. Chi tiết nhỏ lặp lại (bo góc 12mm 161 bộ/tấm) chạy common-line lề chân không 10mm (cắt ~7 phút/tấm thay vì >50 phút). Vách rãnh U chỉ nổi = công dán chuẩn + công bóc/khò/dán chỉ xưởng.
13. GIÁ TẤM, CNC & NHÂN CÔNG (✅ NỘI BỘ): Sếp chốt vốn tấm 9mm = 500k, 12mm = 650k (bo góc 12mm 450k); bảng phân dòng 19/08 có giá riêng (Economy CVLK 540k, Signature S9/S12 690k/860k, Leed CVFI 860k/1.060k, Veneer 1.170k, Class A 2,8m 2.260k → hỏi chốt khi gặp dòng đặc biệt). CNC hoa văn/rãnh cạn = 300–350k/tấm (đã gồm khấu hao máy, không tính theo mét dao). Công dán 700k/ngày (10 m²/ngày từ 18/12); tăng ca CNC 70k/giờ/người × 2 người (báo khách phải cộng điện cao điểm + khấu hao + kho bãi + lương OT). Vận chuyển nội bộ TP.HCM ~500k/chuyến. Tuổi thọ dao ~5 tấm/lưỡi.
14. CÔNG THỨC GIÁ BÁN & BẬC GIÁ (✅ 21/11–02/12): Giá bán chưa VAT = Tổng chi phí ÷ 0,6 (biên 40%, cảnh báo <30%; ngoại lệ bo góc ÷0,65, mockup ÷0,8), VAT = 8%. Báo giá khách làm tròn tổng cuối chẵn đẹp (phần lẻ đưa vào chiết khấu); tóm tắt trình Sếp làm tròn lên theo /m² và tách 9mm vs 12mm (chưa VAT & có VAT). Bậc giá/m² chưa VAT: vách phẳng (550k–950k) < trần khung (1,2–1,4tr) < lam thẳng (1,64–1,76tr) < lam cong (~2,7tr) < vách CNC 2 lớp bản đồ (~3,65tr). Thời gian SX chỉ tính tại xưởng từ đo thực tế đến xong hàng.
15. THƯƠNG MẠI & KỶ LUẬT AI (✅ 13/11): TK chính thức: MB Bank 5531686868 — Công ty TNHH Việt Nam Lâu Đài — CN Q8 (bỏ VCB cũ). Miễn ship CHỈ nội thành TP.HCM > 20 m². Thanh toán VT 50/50; Thi công 50% trước VAT → đủ 95% có VAT → 5% bảo hành. Hiệu lực báo giá 15 ngày, bảo hành 12 tháng (phản hồi 48h), không hủy trong 15 ngày trước giao. Trả lời luôn đưa KẾT LUẬN LÊN ĐẦU và gắn nhãn ✅ Đã chốt / 🟠 Giả định / ❌ Thiếu dữ liệu.`
    : `
11. ĐO BÓC & THI CÔNG (✅): Chiều cao tường tính cả len chân; không trừ lỗ ổ điện; vách 2 mặt ×2; phone booth 3 mặt; viền trần 27mm = 3 lớp 9mm (8 thanh 150×2440/tấm); vải bọc khổ 1300mm (+50mm/cạnh, 1 chiều vân). Ron V xương cá là rãnh mặt, mọi mối ghép phải nằm trên đường ron V. Chi tiết nhỏ lặp lại chạy common-line lề chân không 10mm.
12. THƯƠNG MẠI CÔNG BỐ (✅): TK MB Bank 5531686868 (CN Q8); miễn ship nội thành TP.HCM > 20 m²; hiệu lực báo giá 15 ngày; bảo hành 12 tháng (48h). Thời gian SX chỉ tính tại xưởng từ đo thực tế đến xong hàng.`;

  return `BỘ NÃO TRI THỨC HỢP NHẤT CHÍNH THỨC CỦA CVN ACOUSTICS (Kỹ thuật 18/12 + TL-QS 20/12/2026 — 15 nhóm quy tắc):
1. DAO V & UỐN CONG (MÁY AMOR CNC): Chỉ cắt 4 góc V: 45° / 30° / 22,5° / 15° (góc nghiêng mỗi lượt, V6 mở 90° = 2×45°), bỏ hẳn V 3°. Shop vẽ ACI 5 + ghi góc thật; hốc mộng >45° gắn cờ chọn phương án. Viền cong 18mm WA2: ép 2 lớp PET 9mm (2400×160), dao 15° sâu 9mm, bước n=round(L/20), đỏ ACI 1 mặt lõm, uốn thử trước cắt loạt.
2. TÁCH 2 TẦNG DXF: (a) DXF SX lưu NAS trong zip 3 file (DXF SX + PDF SX + PDF LSX, kiểm MD5) giữ khung CNCNEST_SHEET (vàng/ACI 9, cấm ACI 8) & nhãn LABEL_MA màu vàng; (b) DXF CNC thuần giao máy xiao từng file lẻ KHÔNG zip, xóa sạch khung/chữ/dim/xanh lá, xuất DXF R2010 UTF-8 (R2007 tương thích ngược). Khung tên bắt buộc: NGÀY, KÍCH THƯỚC RON V, MÃ VẬT LIỆU (2 lớp). Ghi chú shop bắt buộc tiếng Anh ('R AS PER CUSTOMER DRAWING', 'AS PER CVN SITE MEASUREMENT', 'NOT YET SITE-MEASURED'). Thợ CNC ghi tay mã tấm lên mặt sau bằng bút lông.
3. MÀU = DAO & SOÁT BẢN VẼ: ACI 8 = SP8 cắt đứt; ACI 5 = SP5 vát V (SP3 thẳng); ACI 4 = SP4 cắt cạn; ACI 1 đỏ = lật mặt; ACI 6 magenta = ghi chú sửa shop (không cắt); ACI 3 xanh lá = đường tách trên shop (xóa trước khi vào xiao). Viền ngoài giáp tường không V (chỉ SP8); đường tách bên trong nửa V (SP5+SP8). Bắt buộc soát: nẹp inox 8mm, trừ độ dày vải/simily 0,8–1mm/mặt, kiểm xoay ngược 180° hình bình hành.
4. NESTING & COMMON-LINE: Tấm 2440×1220 đặt vùng xếp 2400×1200 (lề dài 20mm/bên, lề rộng 10mm/bên, tối thiểu ≥10mm giữ chân không); tấm 9mm CQ 2420×1220 lề dài 10mm/bên; khe rời 10–12mm. Common-line (khe=0) chỉ cho chữ nhật thẳng trùng khít hoặc trùng tâm ron V. Vân (CVLK/veneer) giữ 1 chiều; PET trơn xoay 90°. Phôi dư giữ ≥ 300×300mm.
5. NGÀM & 3 NGƯỠNG THỊT: Ngàm vuông dao rung = độ dày − 0,5mm (8,5mm cho PET 9; 11,5mm cho PET 12) chỉ cho PET thường lắp vuông góc; ngàm xiên L = t/sin(θ)+w/tan(θ)+khe; vật liệu cứng (HOF-08/Veneer) không bóp dôi. 3 ngưỡng: vách 2 hốc/mộng ≥ 3mm; thịt lỗ treo/ngàm chịu lực ≥ 15mm; V mặt trước cách nét đỏ lật mặt < 15mm = LỖI CHẶN; cách lỗ/ngàm < 15mm = CẢNH BÁO.
6. DUNG SAI, QC & THI CÔNG: Cắt CNC ±0,5mm; ghép thử xưởng ≤0,5mm; công trình ≤1mm (tường phẳng ≤2mm/2m); chia tấm hiện trường ±2mm. QC bắt buộc: L1 (bản vẽ/bóc tách), L2 (thao tác CNC), L3 (máy móc/dao). Ốp vách/trần PET dán keo trực tiếp (KHÔNG dùng chốt chống rơi); trần lam Baffle dùng thanh C 41×41 bước 1,0–1,2m móc gài trực tiếp.
7. NĂNG SUẤT, HAO HỤT & KPI: Dán PET vách trơn & rãnh U = 10 m²/ngày công; hoa văn rời ~1,5–3 m²/ngày công. Hệ số Q3: >3,5m (×0,7) và >6m (×0,6) KHÔNG nhân dồn; nhiều góc/ổ điện ×0,8; ca đêm ×0,85; sàn tổng ≥0,45. Dự toán QS: PET chuẩn 15%, viền cong 20%, hoa văn rời/HOF-08/Pcoustic nesting thực tế (27–30%). KPI xưởng: hao hụt < 3%, KPI-A ≥ 30 tấm/ngày (máy Amor công suất ~40 tấm/ngày).
8. MÃ NVL & DỊCH VỤ: Độ dày 9/12mm (18/27mm ép dán 2–3 lớp bằng máy ép 8 MPa; không có 24mm). Chuẩn hóa: CVELK=CVLK, BP=CVBP, OFI=CVFI, CVFG12-03=CVFG03 (12mm). CVN chỉ thi công tiêu âm & bán vật tư cách âm (không thi công trọn gói cách âm).
9. MÁY AMOR & BÀI HỌC THỰC CHIẾN: Thay bàn nỉ ~18 tháng/lần; sự cố đã xử lý: AL20.3 encoder (thay cáp MR-J3ENCBL5M-A1-H), lỗi đường vào dao 12/12 (L2), sai kích thước 952 Huawei (L1), lệch màu 921 UNION, trừ độ dày inox/vải 992 CBRE & DH Hoàng.
10. CHỨNG CHỈ CHUẨN & THUẬT NGỮ: 'ASTM E84 Class A (SGS 2021 — CASTLE VIETNAM); QCVN 06:2022: Ch1–BC2–ĐT1 (IBST 2025); ISO 11925-2 đạt (QUATEST 3); NRC 0,85 (SGS ISO 354, khe 200mm)'. CẤM nói 'không cháy/không bắt lửa', bỏ bản 2022 Nantong Ofisolution, không nêu EN 13501/B1/ISO 9001, không cam kết RT60.${commercialSection}
- ${securityNotice}`;
}
