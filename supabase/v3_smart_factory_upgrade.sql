-- ============================================================================
-- CVN FLOW v3 — SMART CNC FACTORY & PRECISION QS UPGRADE
-- Bao gồm:
--   1. Ảnh chụp lỗi QC (defect_photo_url) + cập nhật RPC complete_cnc_order
--   2. Kho Phôi Dư / Hàng Lẻ (warehouse_offcuts >= 300x300mm)
--   3. Nhật ký Bảo trì Máy Amor CNC (machine_maintenance_logs — BT-03)
--   4. Cài đặt Giá thành Thật Xưởng (factory_cost_settings — xóa 8 mục thiếu)
-- Chạy 1 lần trong Supabase -> SQL Editor (An toàn, idempotent, không mất dữ liệu)
-- ============================================================================

-- 1. CỘT ẢNH LỖI QC TRÊN LỆNH SẢN XUẤT
ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS defect_photo_url text;

-- Cập nhật RPC complete_cnc_order hỗ trợ nhận thêm p_defect_photo_url (tương thích ngược)
CREATE OR REPLACE FUNCTION public.complete_cnc_order(
  p_order_id uuid,
  p_actual_sheets integer,
  p_defect_sheets integer DEFAULT 0,
  p_defect_category text DEFAULT 'NONE',
  p_defect_note text DEFAULT NULL,
  p_defect_photo_url text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_diff integer;
  v_cat text;
  v_log jsonb;
  v_note text;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.is_active = false THEN
    RAISE EXCEPTION 'Tài khoản không hợp lệ hoặc đã bị khóa.';
  END IF;
  IF v_profile.role NOT IN ('CNC', 'MANAGER') THEN
    RAISE EXCEPTION 'Chỉ Vận hành CNC hoặc Quản lý được chốt hoàn thành lệnh.';
  END IF;

  IF p_actual_sheets IS NULL OR p_actual_sheets < 0 THEN
    RAISE EXCEPTION 'Số tấm thực tế không hợp lệ.';
  END IF;
  IF p_defect_sheets IS NULL OR p_defect_sheets < 0 OR p_defect_sheets > p_actual_sheets THEN
    RAISE EXCEPTION 'Số tấm lỗi phải từ 0 đến số tấm thực tế.';
  END IF;

  SELECT * INTO v_order
  FROM public.production_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.';
  END IF;
  IF v_order.status <> 'PENDING_CNC' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái PENDING_CNC.', v_order.order_code;
  END IF;

  v_cat := CASE
    WHEN p_defect_sheets = 0 THEN 'NONE'
    WHEN p_defect_category IN (
      'NONE','PERSONAL_CNC','PERSONAL_TECH','PERSONAL_WAREHOUSE',
      'SYSTEM_MACHINE','MATERIAL_DEFECT','OTHER'
    ) THEN p_defect_category
    ELSE 'OTHER'
  END;

  -- Cân đối chênh lệch tồn kho: diff > 0 -> trừ thêm, diff < 0 -> hoàn lại kho
  v_diff := p_actual_sheets - v_order.planned_sheets;
  IF v_diff <> 0 THEN
    PERFORM public.adjust_pet_stock(
      v_order.pet_code,
      v_order.thickness_mm,
      v_diff,
      'CNC_RECONCILE',
      format('Cân đối sau cắt CNC %s (KH: %s, Thực: %s)', v_order.order_code, v_order.planned_sheets, p_actual_sheets),
      v_order.id,
      v_order.order_code,
      NULL
    );
  END IF;

  v_note := format('Thực dùng: %s tấm | Lỗi: %s tấm', p_actual_sheets, p_defect_sheets);
  IF p_defect_sheets > 0 THEN
    v_note := v_note || format(' [%s]%s', v_cat, CASE WHEN coalesce(trim(p_defect_note), '') <> '' THEN ' — ' || trim(p_defect_note) ELSE '' END);
  END IF;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Hoàn thành cắt CNC & chốt lệnh',
    'note', v_note,
    'at', now()
  );

  UPDATE public.production_orders
  SET
    actual_sheets = p_actual_sheets,
    defect_sheets = p_defect_sheets,
    defect_category = v_cat,
    defect_note = NULLIF(trim(coalesce(p_defect_note, '')), ''),
    defect_photo_url = NULLIF(trim(coalesce(p_defect_photo_url, '')), ''),
    cnc_operator_id = coalesce(cnc_operator_id, v_profile.id),
    cnc_received_at = coalesce(cnc_received_at, now()),
    cnc_completed_at = now(),
    status = 'COMPLETED',
    audit_logs = coalesce(audit_logs, '[]'::jsonb) || jsonb_build_array(v_log),
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.complete_cnc_order(uuid, integer, integer, text, text, text) TO authenticated;

-- 2. KHO PHÔI DƯ / HÀNG LẺ (>= 300x300mm theo Quy chuẩn R04 & R11)
CREATE TABLE IF NOT EXISTS public.warehouse_offcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_code text NOT NULL,
  color_name text NOT NULL DEFAULT '',
  thickness_mm integer NOT NULL DEFAULT 9 CHECK (thickness_mm > 0),
  width_mm integer NOT NULL CHECK (width_mm >= 100),
  height_mm integer NOT NULL CHECK (height_mm >= 100),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  source_order_code text,
  location_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'RESERVED', 'USED')),
  photo_url text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_warehouse_offcuts_code_status
  ON public.warehouse_offcuts (pet_code, thickness_mm, status);

ALTER TABLE public.warehouse_offcuts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "offcuts_select_active" ON public.warehouse_offcuts;
CREATE POLICY "offcuts_select_active" ON public.warehouse_offcuts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "offcuts_insert_ops" ON public.warehouse_offcuts;
CREATE POLICY "offcuts_insert_ops" ON public.warehouse_offcuts
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'WAREHOUSE', 'CNC', 'QS')
    )
  );

DROP POLICY IF EXISTS "offcuts_update_ops" ON public.warehouse_offcuts;
CREATE POLICY "offcuts_update_ops" ON public.warehouse_offcuts
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'WAREHOUSE', 'CNC', 'QS')
    )
  );

DROP POLICY IF EXISTS "offcuts_delete_manager" ON public.warehouse_offcuts;
CREATE POLICY "offcuts_delete_manager" ON public.warehouse_offcuts
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role = 'MANAGER'
    )
  );

-- 3. NHẬT KÝ BẢO TRÌ MÁY AMOR CNC (BT-03)
CREATE TABLE IF NOT EXISTS public.machine_maintenance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_name text NOT NULL DEFAULT 'SHANDONG AMOR CNC',
  log_type text NOT NULL CHECK (
    log_type IN ('BLADE_CHANGE', 'FELT_CHANGE', 'ERROR_INCIDENT', 'PREVENTIVE_CHECK')
  ),
  error_code text NOT NULL DEFAULT '',
  title text NOT NULL,
  action_taken text NOT NULL DEFAULT '',
  cost_vnd numeric(14, 0) NOT NULL DEFAULT 0,
  downtime_minutes integer NOT NULL DEFAULT 0,
  sheets_counter_at_log integer NOT NULL DEFAULT 0,
  logged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  logged_by_name text NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_machine_maintenance_occurred
  ON public.machine_maintenance_logs (occurred_at DESC);

ALTER TABLE public.machine_maintenance_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maint_select_active" ON public.machine_maintenance_logs;
CREATE POLICY "maint_select_active" ON public.machine_maintenance_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "maint_insert_ops" ON public.machine_maintenance_logs;
CREATE POLICY "maint_insert_ops" ON public.machine_maintenance_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'CNC', 'WAREHOUSE')
    )
  );

DROP POLICY IF EXISTS "maint_delete_manager" ON public.machine_maintenance_logs;
CREATE POLICY "maint_delete_manager" ON public.machine_maintenance_logs
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role = 'MANAGER'
    )
  );

-- 4. CÀI ĐẶT GIÁ THÀNH THẬT XƯỞNG (BẢO MẬT: CHỈ MANAGER / GM / ACCOUNTANT / QS)
CREATE TABLE IF NOT EXISTS public.factory_cost_settings (
  id text PRIMARY KEY DEFAULT 'CVN_DEFAULT',
  electricity_normal_vnd numeric(12, 0) NOT NULL DEFAULT 1966,
  electricity_peak_vnd numeric(12, 0) NOT NULL DEFAULT 3586,
  machine_power_kw numeric(6, 2) NOT NULL DEFAULT 11.0,
  machine_load_factor numeric(4, 2) NOT NULL DEFAULT 0.60,
  machine_purchase_vnd numeric(14, 0) NOT NULL DEFAULT 400000000,
  depreciation_years integer NOT NULL DEFAULT 5,
  operating_hours_per_year integer NOT NULL DEFAULT 2200,
  factory_rent_monthly_vnd numeric(14, 0) NOT NULL DEFAULT 30000000,
  cnc_area_share_pct numeric(5, 2) NOT NULL DEFAULT 30,
  cnc_operator_monthly_vnd numeric(14, 0) NOT NULL DEFAULT 12000000,
  cnc_crew_count integer NOT NULL DEFAULT 2,
  cnc_ot_hourly_vnd numeric(12, 0) NOT NULL DEFAULT 70000,
  blade_price_vnd numeric(12, 0) NOT NULL DEFAULT 155000,
  sheets_per_blade integer NOT NULL DEFAULT 5,
  felt_price_vnd numeric(14, 0) NOT NULL DEFAULT 12000000,
  felt_months_cycle integer NOT NULL DEFAULT 18,
  pet_9mm_cost_vnd numeric(12, 0) NOT NULL DEFAULT 500000,
  pet_12mm_cost_vnd numeric(12, 0) NOT NULL DEFAULT 650000,
  sell_price_divisor numeric(4, 2) NOT NULL DEFAULT 0.60,
  vat_pct numeric(5, 2) NOT NULL DEFAULT 8,
  overhead_pct numeric(5, 2) NOT NULL DEFAULT 5,
  notes text NOT NULL DEFAULT 'Số liệu giá thành thật xưởng 251 Hoàng Hữu Nam',
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.factory_cost_settings (id)
VALUES ('CVN_DEFAULT')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.factory_cost_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cost_settings_select_privileged" ON public.factory_cost_settings;
CREATE POLICY "cost_settings_select_privileged" ON public.factory_cost_settings
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'GM', 'ACCOUNTANT', 'QS')
    )
  );

DROP POLICY IF EXISTS "cost_settings_upsert_admin" ON public.factory_cost_settings;
CREATE POLICY "cost_settings_upsert_admin" ON public.factory_cost_settings
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'ACCOUNTANT')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'ACCOUNTANT')
    )
  );
