# BỘ PROMPT CHUẨN ĐỂ CHẠY TRÊN ANTIGRAVITY

> **Cách dùng:** Bỏ 3 file `.md` này vào cùng thư mục dự án trên Antigravity, sau đó copy-paste lần lượt từng Prompt bên dưới.

---

## PROMPT 1: Khởi tạo dự án & Dựng lõi (Chạy đầu tiên)

```markdown
Đóng vai Senior Full-stack Engineer. Hãy đọc kỹ 2 file `PRD_PET_CNC_Flow.md` và `ARCHITECTURE_AND_SETUP.md` trong workspace hiện tại.

Hãy lập kế hoạch và khởi tạo dự án Web App **PET-CNC Flow** bằng **Next.js (App Router) + TypeScript + Tailwind CSS + Supabase**:
1. Tạo cấu trúc thư mục chuẩn Production, tối ưu để deploy miễn phí trên Vercel.
2. Tạo file `supabase/schema.sql` đầy đủ gồm: bảng `profiles`, `warehouse_inventory`, `production_orders`, hàm `adjust_pet_stock`, bật Realtime, và toàn bộ RLS Policies cho 5 vai trò (`MANAGER`, `ACCOUNTANT`, `WAREHOUSE`, `CNC`, `GM`).
3. Tạo API Route `/api/telegram` đọc `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID` từ biến môi trường để gửi thông báo tự động khi trạng thái lệnh thay đổi.
4. Dựng màn hình Đăng nhập (Supabase Auth) và 5 giao diện tối ưu theo vai trò (Mobile-first với nút bấm to rõ cho `WAREHOUSE` và `CNC`).

Hãy trình bày cấu trúc thư mục trước, sau đó tiến hành code đầy đủ.
```

---

## PROMPT 2: Hoàn thiện Dashboard Giám đốc & Xuất file chuẩn MISA

```markdown
Hãy bổ sung và hoàn thiện 2 tính năng sau cho dự án **PET-CNC Flow**:
1. **Dashboard Ban Giám Đốc (`GM` & `MANAGER`):**
   - Thẻ KPI thời gian thực: Tổng lệnh SX, Tổng tấm PET đã xuất, Tỷ lệ lỗi/hao hụt (%), Tỷ lệ hoàn thành.
   - Biểu đồ cột: Sản lượng tấm PET theo từng mã màu.
   - Biểu đồ tròn: Tỷ lệ trạng thái đơn hàng / nguyên nhân lỗi.
   - Bộ lọc theo khoảng thời gian (Tuần này / Tháng này / Quý này).
2. **Xuất file chuẩn MISA (`ACCOUNTANT` & `GM`):**
   - Nút **Xuất CSV chuẩn MISA** (mã hóa UTF-8 có BOM `\uFEFF` để không lỗi font tiếng Việt trên Excel).
   - Nút **Tải file mẫu cột MISA** để đối chiếu với Kế toán.
   - Tách cấu hình cột ra file riêng `lib/misaColumns.ts` để dễ sửa khi có file mẫu thật từ Kế toán.
```

---

## PROMPT 3: Tùy chỉnh cột MISA theo file mẫu thật (Dùng sau khi xin được file của Kế toán)

```markdown
Tôi vừa thêm file mẫu nhập khẩu Phiếu xuất kho của MISA vào workspace (tên file: `[ĐIỀN_TÊN_FILE_EXCEL_CỦA_KẾ_TOÁN]`).
Hãy đọc cấu trúc các cột của file mẫu đó và cập nhật lại file `lib/misaColumns.ts` để nút **Xuất CSV/Excel chuẩn MISA** xuất ra đúng thứ tự cột, tên tiêu đề và định dạng ngày/số khớp 100% với phần mềm MISA của công ty.
```