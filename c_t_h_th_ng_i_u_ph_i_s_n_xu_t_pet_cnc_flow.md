# PRD: HỆ THỐNG ĐIỀU PHỐI SẢN XUẤT & CẮT CNC KHÔNG GIẤY (PET-CNC FLOW)

## 1. Bối cảnh & Bài toán
Doanh nghiệp chuyên gia công, cắt CNC tấm tiêu âm PET Acoustic (quy mô xưởng < 20 nhân sự).
- **Quy trình cũ:** Quản lý sản xuất phải in Lệnh sản xuất (LSX) ra giấy PDF → xin chữ ký Kế toán (duyệt xuất kho) → đưa Thủ kho xuất hàng ra máy CNC → Thủ kho ký giao → Thợ CNC cắt xong ký xác nhận → trả giấy ngược lại Kế toán lưu trữ.
- **Vấn đề:** Tốn thời gian của quản lý cấp trung, dễ thất lạc/quên đơn, dữ liệu nằm chết trên giấy (Kế toán phải nhập tay lại vào MISA, Quản lý phải cộng tay cuối tuần/tháng để báo cáo Sếp).
- **Mục tiêu:** Số hóa 100% quy trình không giấy, tự động trừ tồn kho PET, lưu dấu vết điện tử (Audit Trail) thay chữ ký tay, bắn thông báo tự động qua Telegram Bot, xuất file Excel/CSV chuẩn nạp MISA và tự động tổng hợp Dashboard cho Ban Giám Đốc.

## 2. Phân quyền 5 Vai trò (RBAC)
1. **Quản lý / Kỹ thuật (`MANAGER`):**
   - Tạo LSX mới (Mã đơn, Tên công trình, Mã tấm PET, Độ dày, Số lượng kế hoạch, Link file CAD `FINAL`, Hạn giao).
   - Chỉnh sửa đơn khi đang ở trạng thái `PENDING_ACCOUNTANT` hoặc `REJECTED`.
   - Theo dõi toàn bộ tiến độ, tồn kho và dấu vết lịch sử.
2. **Kế toán (`ACCOUNTANT`):**
   - Xem các đơn chờ duyệt (`PENDING_ACCOUNTANT`).
   - Bấm **Duyệt xuất kho** (hệ thống tự trừ tồn kho PET theo định mức) hoặc **Từ chối** (bắt buộc nhập lý do).
   - Xuất file `.csv` / `.xlsx` chuẩn định dạng nhập khẩu Phiếu xuất kho của MISA.
3. **Thủ kho (`WAREHOUSE`):**
   - Giao diện tối ưu cho điện thoại (Mobile-first, nút bấm to rõ).
   - Chỉ hiển thị các đơn Kế toán đã duyệt (`PENDING_WAREHOUSE`).
   - Soạn vật tư giao ra máy CNC và bấm 1 nút **Đã giao hàng cho CNC**.
4. **Vận hành máy CNC (`CNC`):**
   - Giao diện tối ưu cho điện thoại/máy tính bảng đặt cạnh máy.
   - Chỉ hiển thị các đơn Kho đã giao (`PENDING_CNC`).
   - Có nút mở nhanh **Link File CAD FINAL**.
   - Cắt xong bấm **Hoàn thành cắt CNC**, nhập: *Số tấm thực cắt* (`actual_sheets`) và *Số tấm lỗi/hao hụt* (`defect_sheets`). Hệ thống tự cân đối phần chênh lệch tồn kho.
5. **Ban Giám Đốc (`GM`):**
   - Quyền chỉ xem (Read-only).
   - Xem Dashboard KPI thời gian thực: Tổng lệnh SX, Tổng tấm PET đã cắt, Tỷ lệ lỗi/hao hụt (%), Tỷ lệ hoàn thành lệnh, Biểu đồ sản lượng theo mã màu PET.

## 3. Luồng Trạng thái (State Machine) & Audit Trail
Mọi thao tác chuyển trạng thái đều tự động ghi vào `audit_logs` (`actor`, `action`, `at`) và kích hoạt thông báo Telegram:
1. `MANAGER` tạo lệnh → **`PENDING_ACCOUNTANT`** (Bot báo `@Kế toán`).
2. `ACCOUNTANT` duyệt → **`PENDING_WAREHOUSE`** + trừ tồn kho (Bot báo `@Thủ kho`).
   *(Nếu từ chối → **`REJECTED`** → Bot báo `@Quản lý` kèm lý do).*
3. `WAREHOUSE` giao hàng → **`PENDING_CNC`** (Bot báo `@Vận hành CNC`).
4. `CNC` báo xong → **`COMPLETED`** + cân đối tồn kho thực tế (Bot báo `@Kế toán & @Sale`).

## 4. Yêu cầu Xuất File chuẩn MISA (Tích hợp mềm)
- Xuất file `.csv` mã hóa **UTF-8 with BOM (`\uFEFF`)** để mở bằng Excel tiếng Việt không lỗi font.
- Cung cấp nút **Tải file mẫu cột MISA** để đối chiếu trước với Kế toán.
- Các cột mặc định (cấu hình dễ sửa trong mảng `MISA_COLUMNS`):
  `Ngày hạch toán (*)` | `Ngày chứng từ (*)` | `Số chứng từ (*)` | `Diễn giải` | `Mã vật tư (*)` | `Độ dày (mm)` | `Số lượng kế hoạch` | `Số lượng thực xuất (*)` | `Số lượng lỗi/hao hụt` | `Trạng thái lệnh`.