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
  const compactStd = code.match(/^(BS|CVFI|CVBP|CVFG|CVDK|CVLK|CVN|CVLS|CVKP|CVYH)\s+(\d{1,4}[A-Z]?)$/);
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
 * 10 Nhóm quy tắc kỹ thuật & vận hành cốt lõi CVN Acoustics (108 quy tắc áp dụng ngay — bản 18/12/2026)
 * Đã tách bạch rõ 10 nhóm [CHỜ SẾP DUYỆT] (S-1..S-10) và không chứa giá mua nội bộ (BT-04).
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
      "Định mức hao hụt dự toán QS: 15% cho PET chuẩn nesting tối ưu; 20% cho viền cong, thanh uốn, nhiều mối nối; hoa văn rời/sóng cong/HOF-08/Pcoustic chạy nesting thực tế (có thể 27–30%; bỏ mức cũ 10%). Vải bọc vách khổ ngang 1300 mm (bọc tấm 1200), cộng +50 mm/cạnh (+100 mm/chiều), tính theo mét dài, tách màu, giữ chiều hoa văn.",
      "KPI vận hành xưởng (1.000 m² Q9, ~20 nhân sự, 1 máy Amor CNC, 1 máy ép 8 MPa): KPI-A sản lượng ≥ 30 tấm/ngày (công suất tham chiếu ~40 tấm/ngày); KPI hao hụt xưởng < 3% = (tấm thực dùng − tấm theo LSX) / tấm theo LSX.",
      "Năng suất thi công thực tế: Dán PET vách trơn & vách PET rãnh U chỉ nổi = 10 m²/ngày công; vách hoa văn nhiều mảnh rời (kiểu HALEON) ~1,5–3 m²/ngày công. Công thức hiệu chỉnh: năng suất = diện tích / (số người × số ngày).",
      "Hệ số điều kiện thi công (Q3): Cao độ >3,5 m (×0,7) và >6 m (×0,6) — KHÔNG nhân dồn 2 bậc chiều cao; nhiều góc/ổ điện ×0,8; ca đêm/đang vận hành ×0,85; sàn hệ số tổng tối thiểu ≥ 0,45.",
    ],
    tags: ["15%", "20%", "hao hụt <3%", "KPI-A", "30 tấm/ngày", "10 m2/ngày", "vải bọc"],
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
      "10 nhóm [CHỜ SẾP DUYỆT] (S-1..S-10: chính sách bảo hành 12 tháng/48h, bộ chứng từ đơn bán VT, giá trị đơn MISA trước VAT, phân quyền CRM/AMIS, sửa Catalog REV01 PCCC, tách KPI-A hàng khách cấp) — AI chỉ nhắc 'đang chờ Ban Giám Đốc phê duyệt', chưa áp dụng cứng.",
    ],
    tags: ["ASTM E84", "QCVN 06:2022", "NRC 0.85", "chống cháy", "chứng chỉ", "S-1..S-10"],
    status: "PENDING_GM",
  },
];

/**
 * Tạo khối System Prompt chứa Bộ Não Kỹ Thuật CVN phù hợp từng ngữ cảnh AI
 * (tối ưu số token nhưng giữ 100% độ chính xác 108 quy tắc kỹ thuật).
 */
export function buildCvnAiBrainPrompt(
  mode: "CHAT" | "REPORT" | "PARSE_ORDER" | "PARSE_QS",
  role?: UserRole
): string {
  const securityNotice =
    role === "MANAGER" || role === "GM" || role === "ACCOUNTANT"
      ? "BẢO MẬT: Giá mua vật tư tiêu hao (BT-04) nằm ngoài phạm vi chia sẻ. Các mục [CHỜ SẾP DUYỆT] (S-1..S-10) phải nói rõ 'đang chờ Ban Giám Đốc duyệt'."
      : "BẢO MẬT NGHIÊM NGẶT: Không tiết lộ giá mua nội bộ, giá vốn nội bộ hay chi phí nội bộ; chỉ dùng giá bán công bố (Catalog phí cắt CNC v3.0 chưa VAT). Các mục S-1..S-10 phải nêu rõ 'đang chờ Ban Giám Đốc duyệt'.";

  if (mode === "PARSE_ORDER") {
    return `QUY CHUẨN KỸ THUẬT & MÃ VẬT LIỆU CVN ACOUSTICS (Bắt buộc tuân thủ):
- Hệ mã NVL chuẩn: BS, CVFI, CVBP, CVFG, CVDK, CVLK, CVN, HOF-08, PCOUSTIC.
- Quy tắc chuẩn hóa mã: CVELKxx -> CVLKxx; BPxx -> CVBPxx; OFI-xx -> CVFIxx; CVxx12-yy (VD: CVFG12-03, CVDK 12-02) -> mã chuẩn CVFG03 / CVDK02 và thickness_mm = 12.
- Ngoại lệ 12mm không ghi '12' trong mã: CVBP04, CVBP53, CVBP61, CVLS42, CVKP40, CVYH602.
- Độ dày kinh doanh: 9mm, 12mm (18mm/27mm là ép dán 2-3 lớp; không có 24mm).
- Phân biệt đơn gốc và đơn bổ sung/cắt lại ('Bổ sung' + lý do ngắn), ghi chú VT khách cấp ('VT khách') nếu có.`;
  }

  if (mode === "PARSE_QS") {
    return `QUY CHUẨN BÓC TÁCH KHỐI LƯỢNG & DỰ TOÁN QS CVN ACOUSTICS:
- Khổ tấm PET chính: 2440×1220mm, vùng xếp hữu dụng 2400×1200mm = 2.88 m²/tấm (lề dài 20mm/bên, lề rộng 10mm/bên).
- Định mức hao hụt dự toán bắt buộc (BỎ mức 10% cũ): 15% cho PET phẳng/chuẩn nesting tối ưu; 20% cho viền cong, thanh uốn, nhiều mối nối; hoa văn rời/sóng cong/HOF-08/Pcoustic ghi chú cần chạy nesting thực tế (25–30%).
- Vải bọc vách: khổ ngang 1300mm (bọc tấm 1200), cộng +50mm/cạnh, tính theo mét dài.
- Độ dày chuẩn: 9mm và 12mm (18mm/27mm ép dán 2–3 lớp; KHÔNG có 24mm).
- Chuẩn hóa mã PET: CVELK -> CVLK; BP -> CVBP; OFI -> CVFI; CVFG12-03 -> CVFG03 (thickness_mm = 12).
- Dịch vụ CVN thi công: vách/trần PET dán keo trực tiếp (không dùng chốt chống rơi), trần lam Baffle (thanh C 41×41), vách bọc vải/simily, nẹp inox dán chồng, HOF-08, Pcoustic. CVN KHÔNG thi công trọn gói cách âm hay trần ACOSEAM.
- Chứng chỉ hợp pháp nếu ghi chú báo giá: ASTM E84 Class A (SGS 2021 — CASTLE VIETNAM), QCVN 06:2022 Ch1–BC2–ĐT1 (IBST 2025), NRC 0,85 (SGS ISO 354, khe 200mm). Cấm ghi 'không cháy/không bắt lửa'.`;
  }

  if (mode === "REPORT") {
    return `BỘ CHUẨN KPI & KỸ THUẬT XƯỞNG CVN ACOUSTICS (Dùng để đối chiếu đánh giá):
- Quy mô xưởng: 1.000 m² Q9, ~20 nhân sự, 1 máy SHANDONG AMOR CNC dao rung (phần mềm xiao), 1 máy ép 8 MPa.
- Mục tiêu KPI xưởng:
  1) KPI-A Sản lượng: mục tiêu ≥ 30 tấm/ngày (công suất tham chiếu ~40 tấm/ngày). Tấm cắt bổ sung/lỗi KHÔNG tính KPI-A.
  2) KPI Hao hụt xưởng: mục tiêu < 3% = (tấm thực dùng − tấm theo LSX) / tấm theo LSX (phân biệt hoàn toàn với định mức dự toán QS 15%/20%).
  3) Phân loại nguyên nhân lỗi QC chuẩn CVN: L1 = Lỗi bản vẽ/bóc tách (trả Vẽ kỹ thuật); L2 = Lỗi thao tác CNC (cá nhân); L3 = Lỗi máy móc/dao (bảo trì máy Amor, VD: encoder AL20.3, bàn nỉ ~18 tháng/lần).
- Mốc bấm đồng hồ tiến độ SX chỉ bắt đầu khi đủ 3 điều kiện: Khách ký shop đo thực tế + Kế toán xác nhận cọc/cho SX + Vật tư đã về xưởng.
- ${securityNotice}`;
  }

  // Full CHAT technical brain (all 108 approved rules condensed cleanly)
  return `BỘ NÃO TRI THỨC KỸ THUẬT & VẬN HÀNH CHÍNH THỨC CỦA CVN ACOUSTICS (Bản hoàn chỉnh 18/12/2026 — 108 quy tắc áp dụng ngay):
1. DAO V & UỐN CONG (MÁY AMOR CNC): Chỉ cắt 4 góc V: 45° / 30° / 22,5° / 15° (góc nghiêng mỗi lượt, V6 mở 90° = 2×45°), bỏ hẳn V 3°. Shop vẽ ACI 5 + ghi góc thật; hốc mộng >45° gắn cờ chọn phương án. Viền cong 18mm WA2: ép 2 lớp PET 9mm (2400×160), dao 15° sâu 9mm, bước n=round(L/20), đỏ ACI 1 mặt lõm, uốn thử trước cắt loạt.
2. TÁCH 2 TẦNG DXF: (a) DXF SX lưu NAS trong zip 3 file (DXF SX + PDF SX + PDF LSX, kiểm MD5) giữ khung CNCNEST_SHEET (vàng/ACI 9, cấm ACI 8) & nhãn LABEL_MA màu vàng; (b) DXF CNC thuần giao máy xiao từng file lẻ KHÔNG zip, xóa sạch khung/chữ/dim/xanh lá, xuất DXF R2010 UTF-8 (R2007 tương thích ngược). Khung tên bắt buộc: NGÀY, KÍCH THƯỚC RON V, MÃ VẬT LIỆU (2 lớp). Ghi chú shop bắt buộc tiếng Anh ('R AS PER CUSTOMER DRAWING', 'AS PER CVN SITE MEASUREMENT', 'NOT YET SITE-MEASURED'). Thợ CNC ghi tay mã tấm lên mặt sau bằng bút lông.
3. MÀU = DAO & SOÁT BẢN VẼ: ACI 8 = SP8 cắt đứt; ACI 5 = SP5 vát V (SP3 thẳng); ACI 4 = SP4 cắt cạn; ACI 1 đỏ = lật mặt; ACI 6 magenta = ghi chú sửa shop (không cắt); ACI 3 xanh lá = đường tách trên shop (xóa trước khi vào xiao). Viền ngoài giáp tường không V (chỉ SP8); đường tách bên trong nửa V (SP5+SP8). Bắt buộc soát: nẹp inox 8mm, trừ độ dày vải/simily 0,8–1mm/mặt, kiểm xoay ngược 180° hình bình hành.
4. NESTING & COMMON-LINE: Tấm 2440×1220 đặt vùng xếp 2400×1200 (lề dài 20mm/bên, lề rộng 10mm/bên, tối thiểu ≥10mm giữ chân không); tấm 9mm CQ 2420×1220 lề dài 10mm/bên; khe rời 10–12mm. Common-line (khe=0) chỉ cho chữ nhật thẳng trùng khít hoặc trùng tâm ron V. Vân (CVLK/veneer) giữ 1 chiều; PET trơn xoay 90°. Phôi dư giữ ≥ 300×300mm.
5. NGÀM & 3 NGƯỠNG THỊT: Ngàm vuông dao rung = độ dày − 0,5mm (8,5mm cho PET 9; 11,5mm cho PET 12) chỉ cho PET thường lắp vuông góc; ngàm xiên L = t/sin(θ)+w/tan(θ)+khe; vật liệu cứng (HOF-08/Veneer) không bóp dôi. 3 ngưỡng: vách 2 hốc/mộng ≥ 3mm; thịt lỗ treo/ngàm chịu lực ≥ 15mm; V mặt trước cách nét đỏ lật mặt < 15mm = LỖI CHẶN; cách lỗ/ngàm < 15mm = CẢNH BÁO.
6. DUNG SAI, QC & THI CÔNG: Cắt CNC ±0,5mm; ghép thử xưởng ≤0,5mm; công trình ≤1mm (tường phẳng ≤2mm/2m); chia tấm hiện trường ±2mm. QC bắt buộc: L1 (bản vẽ/bóc tách), L2 (thao tác CNC), L3 (máy móc/dao). Ốp vách/trần PET dán keo trực tiếp (KHÔNG dùng chốt chống rơi); trần lam Baffle dùng thanh C 41×41 bước 1,0–1,2m móc gài trực tiếp.
7. NĂNG SUẤT, HAO HỤT & KPI: Dán PET vách trơn & rãnh U = 10 m²/ngày công; hoa văn rời ~1,5–3 m²/ngày công. Hệ số Q3: >3,5m (×0,7) và >6m (×0,6) KHÔNG nhân dồn; nhiều góc/ổ điện ×0,8; ca đêm ×0,85; sàn tổng ≥0,45. Dự toán QS: PET chuẩn 15%, viền cong 20%, hoa văn rời/HOF-08/Pcoustic nesting thực tế (27–30%); vải bọc khổ 1300mm (+50mm/cạnh). KPI xưởng: hao hụt < 3%, KPI-A ≥ 30 tấm/ngày (máy Amor công suất ~40 tấm/ngày).
8. MÃ NVL & DỊCH VỤ: Độ dày 9/12mm (18/27mm ép dán 2–3 lớp bằng máy ép 8 MPa; không có 24mm). Chuẩn hóa: CVELK=CVLK, BP=CVBP, OFI=CVFI, CVFG12-03=CVFG03 (12mm). CVN chỉ thi công tiêu âm & bán vật tư cách âm (không thi công trọn gói cách âm).
9. MÁY AMOR & BÀI HỌC THỰC CHIẾN: Thay bàn nỉ ~18 tháng/lần; sự cố đã xử lý: AL20.3 encoder (thay cáp MR-J3ENCBL5M-A1-H), lỗi đường vào dao 12/12 (L2), sai kích thước 952 Huawei (L1), lệch màu 921 UNION, trừ độ dày inox/vải 992 CBRE & DH Hoàng.
10. CHỨNG CHỈ CHUẨN & THUẬT NGỮ: 'ASTM E84 Class A (SGS 2021 — CASTLE VIETNAM); QCVN 06:2022: Ch1–BC2–ĐT1 (IBST 2025); ISO 11925-2 đạt (QUATEST 3); NRC 0,85 (SGS ISO 354, khe 200mm)'. CẤM nói 'không cháy/không bắt lửa', bỏ bản 2022 Nantong Ofisolution, không nêu EN 13501/B1/ISO 9001, không cam kết RT60.
- ${securityNotice}`;
}
