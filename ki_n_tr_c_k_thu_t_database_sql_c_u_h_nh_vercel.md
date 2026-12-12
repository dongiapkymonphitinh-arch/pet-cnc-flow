# KIẾN TRÚC KỸ THUẬT & HƯỚNG DẪN TRIỂN KHAI (PET-CNC FLOW)

## 1. Tech Stack đề xuất
- **Frontend:** Next.js (App Router) + TypeScript + Tailwind CSS + Lucide Icons + Recharts (hoặc bản tĩnh `index.html` + Tailwind CDN cho MVP siêu gọn).
- **Backend & Database:** Supabase (PostgreSQL + Realtime Subscriptions + Supabase Auth + Row Level Security).
- **Bot Thông báo:** Vercel Serverless Function (`/api/telegram`) gọi Telegram Bot API để giấu kín `TELEGRAM_BOT_TOKEN` ở phía server.
- **Hosting:** Vercel (Miễn phí cho quy mô xưởng < 20 nhân sự).

## 2. Biến môi trường trên Vercel (Environment Variables)
Vào **Vercel Dashboard → Project → Settings → Environment Variables**, thêm các biến sau (chọn đủ 3 môi trường Production, Preview, Development) rồi **Redeploy**:

| Key | Value | Ghi chú |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` | Lấy tại Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJhbGciOi...` | Lấy tại Supabase → Project Settings → API |
| `TELEGRAM_BOT_TOKEN` | Token từ `@BotFather` | Giữ kín ở server, không lộ ra trình duyệt |
| `TELEGRAM_CHAT_ID` | `-100...` | ID nhóm Telegram xưởng nhận thông báo |

## 3. Database Schema (Supabase SQL)
Chạy trong **Supabase → SQL Editor**:

```sql
-- 1. Bảng hồ sơ phân quyền 5 vai trò
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Bảng tồn kho tấm PET
CREATE TABLE IF NOT EXISTS public.warehouse_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_code text NOT NULL,
  thickness_mm integer NOT NULL DEFAULT 12,
  stock_sheets integer NOT NULL DEFAULT 0 CHECK (stock_sheets >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pet_code, thickness_mm)
);

-- 3. Bảng lệnh sản xuất
CREATE TABLE IF NOT EXISTS public.production_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL UNIQUE,
  project_name text NOT NULL,
  pet_code text NOT NULL,
  thickness_mm integer NOT NULL DEFAULT 12,
  planned_sheets integer NOT NULL CHECK (planned_sheets > 0),
  actual_sheets integer,
  defect_sheets integer DEFAULT 0,
  cad_link text,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_ACCOUNTANT'
    CHECK (status IN ('PENDING_ACCOUNTANT', 'PENDING_WAREHOUSE', 'PENDING_CNC', 'COMPLETED', 'REJECTED')),
  reject_reason text,
  warehouse_photo_url text,
  audit_logs jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Hàm trừ/cân đối tồn kho an toàn (chống âm kho)
CREATE OR REPLACE FUNCTION public.adjust_pet_stock(
  p_pet_code text,
  p_thickness_mm integer,
  p_delta_sheets integer
)
RETURNS void AS $$
DECLARE
  v_current integer;
BEGIN
  IF p_delta_sheets = 0 THEN RETURN; END IF;

  INSERT INTO public.warehouse_inventory (pet_code, thickness_mm, stock_sheets)
  VALUES (p_pet_code, COALESCE(p_thickness_mm, 12), 0)
  ON CONFLICT (pet_code, thickness_mm) DO NOTHING;

  SELECT stock_sheets INTO v_current
  FROM public.warehouse_inventory
  WHERE pet_code = p_pet_code AND thickness_mm = COALESCE(p_thickness_mm, 12)
  FOR UPDATE;

  IF (COALESCE(v_current, 0) - p_delta_sheets) < 0 THEN
    RAISE EXCEPTION 'Không đủ tồn kho cho % (%mm). Còn: % tấm, cần trừ thêm: % tấm',
      p_pet_code, COALESCE(p_thickness_mm, 12), COALESCE(v_current, 0), p_delta_sheets;
  END IF;

  UPDATE public.warehouse_inventory
  SET stock_sheets = stock_sheets - p_delta_sheets
  WHERE pet_code = p_pet_code AND thickness_mm = COALESCE(p_thickness_mm, 12);
END;
$$ LANGUAGE plpgsql;

-- 5. Helper lấy role hiện tại cho RLS
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;
```

## 4. Quy tắc phân quyền RLS (Row Level Security)
- `SELECT` trên `production_orders` và `warehouse_inventory`: Tất cả user đã đăng nhập (`auth.uid() IS NOT NULL`).
- `INSERT` trên `production_orders`: Chỉ `public.get_my_role() = 'MANAGER'`.
- `UPDATE` trên `production_orders`:
  - `MANAGER`: Sửa đơn khi đang `PENDING_ACCOUNTANT` hoặc `REJECTED`.
  - `ACCOUNTANT`: Duyệt/Từ chối đơn đang `PENDING_ACCOUNTANT`.
  - `WAREHOUSE`: Xác nhận giao đơn đang `PENDING_WAREHOUSE`.
  - `CNC`: Báo hoàn thành đơn đang `PENDING_CNC`.
- `GM`: Chỉ xem (`SELECT`), không có quyền ghi.