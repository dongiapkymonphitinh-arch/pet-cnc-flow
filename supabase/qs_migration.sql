-- ============================================================================
-- PET-CNC FLOW — NÂNG CẤP MÔ-ĐUN QS (QUANTITY SURVEYOR) & VAI TRÒ THỨ 6 (QS)
-- Chạy trực tiếp 1 lần trong Supabase -> SQL Editor (An toàn, không mất dữ liệu cũ)
-- ============================================================================

-- 1. Mở rộng phân quyền thêm vai trò thứ 6: 'QS' (Kỹ sư QS / Dự toán)
DO $$
DECLARE
  v_con text;
BEGIN
  -- Drop mọi CHECK constraint cũ trên cột role của public.profiles
  FOR v_con IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_con);
  END LOOP;

  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS'));

  -- Drop mọi CHECK constraint cũ trên cột role của public.push_subscriptions (nếu bảng tồn tại)
  IF to_regclass('public.push_subscriptions') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.push_subscriptions'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%role%'
    LOOP
      EXECUTE format('ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS %I', v_con);
    END LOOP;

    ALTER TABLE public.push_subscriptions
      ADD CONSTRAINT push_subscriptions_role_check
      CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS'));
  END IF;
END $$;

-- 2. Bảng Hồ sơ Dự án / Báo giá / Hợp đồng QS
CREATE TABLE IF NOT EXISTS public.qs_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_code text NOT NULL UNIQUE,
  project_name text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text DEFAULT '',
  site_address text DEFAULT '',
  contract_code text DEFAULT '',
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'QUOTED', 'APPROVED', 'IN_PRODUCTION', 'SETTLED', 'CANCELLED')),
  sheet_area_m2 numeric(6,2) NOT NULL DEFAULT 2.88 CHECK (sheet_area_m2 > 0),
  default_waste_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (default_waste_pct >= 0),
  vat_pct numeric(5,2) NOT NULL DEFAULT 8 CHECK (vat_pct >= 0),
  discount_amount numeric(14,0) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_cost_estimate numeric(14,0) NOT NULL DEFAULT 0,
  total_revenue_before_vat numeric(14,0) NOT NULL DEFAULT 0,
  total_revenue_after_vat numeric(14,0) NOT NULL DEFAULT 0,
  expected_delivery_date date,
  notes text DEFAULT '',
  created_by uuid REFERENCES public.profiles(id),
  approved_by uuid REFERENCES public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Bảng Chi tiết Bóc tách Khối lượng (BOQ)
CREATE TABLE IF NOT EXISTS public.qs_boq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.qs_projects(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  item_name text NOT NULL,
  category text NOT NULL DEFAULT 'PET_PANEL'
    CHECK (category IN ('PET_PANEL', 'CNC_SERVICE', 'INSTALLATION', 'ACCESSORY', 'OTHER')),
  pet_code text DEFAULT '',
  color_name text DEFAULT '',
  thickness_mm integer DEFAULT 9 CHECK (thickness_mm IS NULL OR thickness_mm > 0),
  area_m2 numeric(10,2) NOT NULL DEFAULT 0 CHECK (area_m2 >= 0),
  waste_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (waste_pct >= 0),
  estimated_sheets integer NOT NULL DEFAULT 0 CHECK (estimated_sheets >= 0),
  unit text NOT NULL DEFAULT 'tấm',
  quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_cost numeric(14,0) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  unit_price numeric(14,0) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Bảng Theo dõi Thanh toán / Tạm ứng / Quyết toán công nợ theo đợt
CREATE TABLE IF NOT EXISTS public.qs_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.qs_projects(id) ON DELETE CASCADE,
  milestone_name text NOT NULL,
  planned_amount numeric(14,0) NOT NULL DEFAULT 0 CHECK (planned_amount >= 0),
  paid_amount numeric(14,0) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date date,
  paid_at timestamptz,
  payment_method text DEFAULT 'Chuyển khoản',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PARTIAL', 'PAID')),
  note text DEFAULT '',
  recorded_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Liên kết Lệnh sản xuất (production_orders) với Dự án QS (để đối chiếu Lãi/Lỗ thực tế)
ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS qs_project_id uuid REFERENCES public.qs_projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_qs_project ON public.production_orders(qs_project_id);
CREATE INDEX IF NOT EXISTS idx_qs_projects_status ON public.qs_projects(status);
CREATE INDEX IF NOT EXISTS idx_qs_projects_created ON public.qs_projects(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qs_boq_project ON public.qs_boq_items(project_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_qs_payments_project ON public.qs_payments(project_id);

-- 6. Trigger chuẩn hóa quote_code viết hoa & updated_at
CREATE OR REPLACE FUNCTION public.normalize_qs_project()
RETURNS trigger AS $$
BEGIN
  NEW.quote_code := upper(trim(NEW.quote_code));
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_qs_projects_normalize ON public.qs_projects;
CREATE TRIGGER trg_qs_projects_normalize
  BEFORE INSERT OR UPDATE ON public.qs_projects
  FOR EACH ROW EXECUTE FUNCTION public.normalize_qs_project();

-- 7. Cấp quyền GRANT & Row Level Security (RLS) chặt chẽ cho 6 vai trò
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qs_projects TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qs_boq_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qs_payments TO authenticated;
GRANT ALL ON public.qs_projects, public.qs_boq_items, public.qs_payments TO service_role;

ALTER TABLE public.qs_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qs_boq_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qs_payments ENABLE ROW LEVEL SECURITY;

-- Cho phép QS & MANAGER phát lệnh sản xuất mới từ Dự án QS sang hàng chờ Kế toán duyệt
DROP POLICY IF EXISTS "orders_insert_manager" ON public.production_orders;
CREATE POLICY "orders_insert_manager" ON public.production_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_my_role() IN ('MANAGER', 'QS')
    AND status = 'PENDING_ACCOUNTANT'
  );

-- qs_projects: Mọi nhân sự đăng nhập xem được (GM chỉ xem); QS & MANAGER tạo/sửa/xóa
DROP POLICY IF EXISTS "qs_projects_select_auth" ON public.qs_projects;
CREATE POLICY "qs_projects_select_auth" ON public.qs_projects
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "qs_projects_write_qs_manager" ON public.qs_projects;
CREATE POLICY "qs_projects_write_qs_manager" ON public.qs_projects
  FOR ALL TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER'))
  WITH CHECK (public.get_my_role() IN ('QS', 'MANAGER'));

-- qs_boq_items: Xem tất cả; QS & MANAGER ghi
DROP POLICY IF EXISTS "qs_boq_select_auth" ON public.qs_boq_items;
CREATE POLICY "qs_boq_select_auth" ON public.qs_boq_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "qs_boq_write_qs_manager" ON public.qs_boq_items;
CREATE POLICY "qs_boq_write_qs_manager" ON public.qs_boq_items
  FOR ALL TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER'))
  WITH CHECK (public.get_my_role() IN ('QS', 'MANAGER'));

-- qs_payments: Xem tất cả; QS, MANAGER & ACCOUNTANT cập nhật thu tiền / công nợ
DROP POLICY IF EXISTS "qs_payments_select_auth" ON public.qs_payments;
CREATE POLICY "qs_payments_select_auth" ON public.qs_payments
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "qs_payments_write_finance" ON public.qs_payments;
CREATE POLICY "qs_payments_write_finance" ON public.qs_payments
  FOR ALL TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER', 'ACCOUNTANT'))
  WITH CHECK (public.get_my_role() IN ('QS', 'MANAGER', 'ACCOUNTANT'));

-- 8. Bật Realtime cho 3 bảng QS mới
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'qs_projects'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.qs_projects;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'qs_boq_items'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.qs_boq_items;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'qs_payments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.qs_payments;
  END IF;
END $$;
