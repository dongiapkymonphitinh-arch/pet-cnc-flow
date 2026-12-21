-- ============================================================================
-- CVN FLOW — 1-CLICK ALL-IN-ONE UPGRADE SQL (Manager Edit/Delete + v3 + v4)
-- Dan 1 lan duy nhat vao Supabase -> SQL Editor -> bam RUN (An toan 100%)
-- ============================================================================


-- >>> FILE: supabase\manager_order_controls.sql <<<
-- ============================================================================
-- CVN FLOW — QUYỀN QUẢN LÝ ĐIỀU CHỈNH & XÓA LỆNH SẢN XUẤT (TỰ ĐỘNG CÂN ĐỐI / HOÀN KHO)
-- Chạy 1 lần trong Supabase -> SQL Editor (An toàn, không mất dữ liệu cũ)
-- ============================================================================

-- 1. RPC cho phép QUẢN LÝ (MANAGER) chỉnh sửa lệnh ở mọi trạng thái chưa hoàn thành
--    (PENDING_ACCOUNTANT, REJECTED, PENDING_WAREHOUSE, PENDING_CNC)
--    Tự động hoàn/trừ chênh lệch tồn kho nếu đơn đã được Kế toán duyệt xuất kho!
CREATE OR REPLACE FUNCTION public.manager_update_order(
  p_order_id uuid,
  p_order_code text,
  p_project_name text,
  p_contract_code text DEFAULT '',
  p_payment_status text DEFAULT NULL,
  p_pet_code text DEFAULT NULL,
  p_thickness_mm integer DEFAULT NULL,
  p_planned_sheets integer DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_cad_link text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_new_code text;
  v_new_pet text;
  v_new_thick integer;
  v_new_sheets integer;
  v_new_status text;
  v_diff integer;
  v_stock_note text := '';
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.id IS NULL OR v_profile.role IS DISTINCT FROM 'MANAGER' THEN
    RAISE EXCEPTION 'Chỉ Quản lý / Kỹ thuật mới có quyền điều chỉnh lệnh sản xuất.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.';
  END IF;

  IF v_order.status = 'COMPLETED' THEN
    RAISE EXCEPTION 'Lệnh % đã hoàn thành cắt CNC. Nếu cần hủy để làm lại, hãy dùng chức năng Xóa lệnh (hệ thống sẽ tự hoàn kho).', v_order.order_code;
  END IF;

  v_new_code := upper(trim(COALESCE(NULLIF(p_order_code, ''), v_order.order_code)));
  v_new_pet := upper(trim(COALESCE(NULLIF(p_pet_code, ''), v_order.pet_code)));
  v_new_thick := COALESCE(p_thickness_mm, v_order.thickness_mm);
  v_new_sheets := COALESCE(p_planned_sheets, v_order.planned_sheets);

  IF v_new_thick <= 0 OR v_new_sheets <= 0 THEN
    RAISE EXCEPTION 'Độ dày và số lượng tấm kế hoạch phải lớn hơn 0.';
  END IF;

  -- Nếu đơn đang ở bước PENDING_WAREHOUSE hoặc PENDING_CNC (Kế toán đã trừ kho trước đó)
  -- thì tự động cân đối kho khi Quản lý đổi mã PET / độ dày / số lượng tấm
  IF v_order.status IN ('PENDING_WAREHOUSE', 'PENDING_CNC') THEN
    IF v_new_pet <> v_order.pet_code OR v_new_thick <> v_order.thickness_mm THEN
      -- Hoàn lại toàn bộ số tấm của mã cũ
      PERFORM public.internal_adjust_pet_stock(
        v_profile.id,
        v_profile.full_name,
        v_order.pet_code,
        v_order.thickness_mm,
        -v_order.planned_sheets,
        'MANUAL_ADJUST',
        'Hoàn kho do Quản lý đổi vật tư lệnh ' || v_order.order_code,
        v_order.id,
        v_new_code,
        NULL
      );
      -- Trừ kho mã mới
      PERFORM public.internal_adjust_pet_stock(
        v_profile.id,
        v_profile.full_name,
        v_new_pet,
        v_new_thick,
        v_new_sheets,
        'MANUAL_ADJUST',
        'Trừ kho mã mới do Quản lý điều chỉnh lệnh ' || v_new_code,
        v_order.id,
        v_new_code,
        NULL
      );
      v_stock_note := format(
        'Đổi vật tư: %s(%smm) %s tấm -> %s(%smm) %s tấm (đã tự cân đối kho)',
        v_order.pet_code, v_order.thickness_mm, v_order.planned_sheets,
        v_new_pet, v_new_thick, v_new_sheets
      );
    ELSIF v_new_sheets <> v_order.planned_sheets THEN
      v_diff := v_new_sheets - v_order.planned_sheets;
      PERFORM public.internal_adjust_pet_stock(
        v_profile.id,
        v_profile.full_name,
        v_new_pet,
        v_new_thick,
        v_diff,
        'MANUAL_ADJUST',
        CASE
          WHEN v_diff > 0 THEN 'Quản lý tăng thêm ' || v_diff || ' tấm cho lệnh ' || v_new_code
          ELSE 'Quản lý giảm ' || abs(v_diff) || ' tấm (hoàn kho) cho lệnh ' || v_new_code
        END,
        v_order.id,
        v_new_code,
        NULL
      );
      v_stock_note := format(
        'Điều chỉnh số lượng: %s -> %s tấm (đã tự cân đối kho)',
        v_order.planned_sheets, v_new_sheets
      );
    END IF;
  END IF;

  -- Nếu đơn đang bị REJECTED -> sửa xong tự đưa về PENDING_ACCOUNTANT để duyệt lại
  v_new_status := CASE
    WHEN v_order.status = 'REJECTED' THEN 'PENDING_ACCOUNTANT'
    ELSE v_order.status
  END;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', CASE
      WHEN v_order.status = 'REJECTED' THEN 'Chỉnh sửa sau từ chối & gửi Kế toán duyệt lại'
      ELSE 'Quản lý điều chỉnh thông tin lệnh sản xuất'
    END,
    'note', trim(both ' | ' from COALESCE(NULLIF(v_stock_note, ''), '') || CASE WHEN v_stock_note <> '' AND COALESCE(trim(p_notes), '') <> '' THEN ' | ' ELSE '' END || COALESCE(trim(p_notes), '')),
    'at', now()
  );

  UPDATE public.production_orders
  SET order_code = v_new_code,
      project_name = trim(COALESCE(NULLIF(p_project_name, ''), v_order.project_name)),
      contract_code = trim(COALESCE(p_contract_code, '')),
      payment_status = COALESCE(NULLIF(p_payment_status, ''), v_order.payment_status),
      pet_code = v_new_pet,
      thickness_mm = v_new_thick,
      planned_sheets = v_new_sheets,
      due_date = COALESCE(p_due_date, v_order.due_date),
      cad_link = NULLIF(trim(COALESCE(p_cad_link, '')), ''),
      notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      status = v_new_status,
      reject_reason = CASE WHEN v_order.status = 'REJECTED' THEN NULL ELSE reject_reason END,
      audit_logs = audit_logs || jsonb_build_array(v_log),
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2. RPC cho phép QUẢN LÝ (MANAGER) XÓA lệnh sản xuất an toàn (tự động hoàn kho nếu đã xuất)
CREATE OR REPLACE FUNCTION public.manager_delete_order(
  p_order_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_refund integer := 0;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.id IS NULL OR v_profile.role IS DISTINCT FROM 'MANAGER' THEN
    RAISE EXCEPTION 'Chỉ Quản lý / Kỹ thuật mới có quyền xóa lệnh sản xuất.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất cần xóa.';
  END IF;

  -- Tự động hoàn lại tồn kho nếu lệnh đã từng bị trừ kho
  IF v_order.status IN ('PENDING_WAREHOUSE', 'PENDING_CNC') THEN
    v_refund := COALESCE(v_order.planned_sheets, 0);
  ELSIF v_order.status = 'COMPLETED' THEN
    v_refund := COALESCE(v_order.actual_sheets, v_order.planned_sheets, 0);
  END IF;

  IF v_refund > 0 THEN
    PERFORM public.internal_adjust_pet_stock(
      v_profile.id,
      v_profile.full_name,
      v_order.pet_code,
      v_order.thickness_mm,
      -v_refund,
      'MANUAL_ADJUST',
      'Hoàn kho +' || v_refund || ' tấm do Quản lý xóa lệnh ' || v_order.order_code ||
        CASE WHEN NULLIF(trim(COALESCE(p_reason, '')), '') IS NOT NULL THEN ' — Lý do: ' || trim(p_reason) ELSE '' END,
      NULL,
      v_order.order_code,
      NULL
    );
  END IF;

  DELETE FROM public.production_orders WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'deleted_order_code', v_order.order_code,
    'refunded_sheets', v_refund,
    'pet_code', v_order.pet_code,
    'thickness_mm', v_order.thickness_mm
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.manager_update_order(uuid, text, text, text, text, text, integer, integer, date, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.manager_delete_order(uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.manager_update_order(uuid, text, text, text, text, text, integer, integer, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manager_delete_order(uuid, text) TO authenticated;


-- >>> FILE: supabase\v3_smart_factory_upgrade.sql <<<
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


-- >>> FILE: supabase\v4_smart_warehouse_and_qc.sql <<<
-- ============================================================================
-- CVN OS v4 (ĐỢT 1) — KHO THÔNG MINH (VỊ TRÍ KỆ + LÔ), CÔNG CỤ QR, CHẶN MUA THỪA
--                     & CỔNG QC 2 ĐẦU (TRƯỚC CẮT AI VISION + SAU CẮT)
-- Thiết kế tối giản, khả thi cho xưởng <20 nhân sự.
-- Chạy 1 lần trong Supabase -> SQL Editor (Idempotent, an toàn 100%).
-- ============================================================================

-- 1. VỊ TRÍ KỆ & MÃ LÔ (BATCH) TRÊN KHO TẤM PET
-- Giúp bất kỳ ai cũng tìm lấy đúng tấm trong 30 giây khi Thủ kho nghỉ phép
ALTER TABLE public.warehouse_inventory
  ADD COLUMN IF NOT EXISTS rack_location text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS batch_lot text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS rack_photo_url text;

-- Cho phép Quản lý, Thủ kho, Kế toán cập nhật Vị trí kệ / Mã lô trực tiếp (tồn kho vẫn khóa qua RPC)
CREATE OR REPLACE FUNCTION public.update_pet_location(
  p_inventory_id uuid,
  p_rack_location text,
  p_batch_lot text DEFAULT '',
  p_rack_photo_url text DEFAULT NULL
)
RETURNS public.warehouse_inventory AS $$
DECLARE
  v_profile public.profiles;
  v_row public.warehouse_inventory;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.is_active = false THEN
    RAISE EXCEPTION 'Tài khoản không hợp lệ.';
  END IF;
  IF v_profile.role NOT IN ('MANAGER', 'WAREHOUSE', 'ACCOUNTANT') THEN
    RAISE EXCEPTION 'Chỉ Quản lý, Thủ kho hoặc Kế toán được cập nhật vị trí kệ / mã lô.';
  END IF;

  UPDATE public.warehouse_inventory
  SET
    rack_location = trim(coalesce(p_rack_location, '')),
    batch_lot = upper(trim(coalesce(p_batch_lot, ''))),
    rack_photo_url = CASE
      WHEN p_rack_photo_url IS NULL THEN rack_photo_url
      ELSE NULLIF(trim(p_rack_photo_url), '')
    END,
    updated_at = now()
  WHERE id = p_inventory_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy mã PET trong kho.';
  END IF;

  RETURN v_row;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.update_pet_location(uuid, text, text, text) TO authenticated;

-- 2. KHO VẬT TƯ PHỤ & MÁY CÔNG CỤ (1 BẢNG GỌN NHẸ CHO CÔNG TY <20 NGƯỜI)
CREATE TABLE IF NOT EXISTS public.workshop_supplies_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_code text UNIQUE NOT NULL,
  item_name text NOT NULL,
  item_type text NOT NULL CHECK (item_type IN ('TOOL', 'CONSUMABLE')),
  category text NOT NULL DEFAULT 'Khác',
  rack_location text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT 'cái',
  stock_qty numeric(12, 2) NOT NULL DEFAULT 1 CHECK (stock_qty >= 0),
  min_stock_qty numeric(12, 2) NOT NULL DEFAULT 0 CHECK (min_stock_qty >= 0),
  unit_cost_vnd numeric(12, 0) NOT NULL DEFAULT 0 CHECK (unit_cost_vnd >= 0),
  status text NOT NULL DEFAULT 'AVAILABLE' CHECK (
    status IN ('AVAILABLE', 'BORROWED', 'BROKEN', 'LOST')
  ),
  borrowed_by_name text,
  borrowed_project text,
  borrowed_at timestamptz,
  expected_return_date date,
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supplies_tools_type_status
  ON public.workshop_supplies_tools (item_type, status);

ALTER TABLE public.workshop_supplies_tools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "supplies_select_active" ON public.workshop_supplies_tools;
CREATE POLICY "supplies_select_active" ON public.workshop_supplies_tools
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "supplies_write_ops" ON public.workshop_supplies_tools;
CREATE POLICY "supplies_write_ops" ON public.workshop_supplies_tools
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'WAREHOUSE', 'CNC', 'ACCOUNTANT', 'QS')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'WAREHOUSE', 'CNC', 'ACCOUNTANT', 'QS')
    )
  );

-- 3. NHẬT KÝ MƯỢN / TRẢ CÔNG CỤ & XUẤT NHẬP VẬT TƯ PHỤ
CREATE TABLE IF NOT EXISTS public.tool_supply_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid REFERENCES public.workshop_supplies_tools(id) ON DELETE CASCADE,
  item_code text NOT NULL,
  item_name text NOT NULL,
  action text NOT NULL CHECK (
    action IN ('BORROW', 'RETURN', 'USE_CONSUMABLE', 'RESTOCK', 'REPORT_BROKEN')
  ),
  qty numeric(12, 2) NOT NULL DEFAULT 1,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  borrower_name text,
  project_name text,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tool_supply_logs_created
  ON public.tool_supply_logs (created_at DESC);

ALTER TABLE public.tool_supply_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tool_logs_select_active" ON public.tool_supply_logs;
CREATE POLICY "tool_logs_select_active" ON public.tool_supply_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "tool_logs_insert_ops" ON public.tool_supply_logs;
CREATE POLICY "tool_logs_insert_ops" ON public.tool_supply_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'WAREHOUSE', 'CNC', 'ACCOUNTANT', 'QS')
    )
  );

-- Seed sẵn 8 vật tư & máy công cụ mẫu đặc thù xưởng CVN (chỉ thêm nếu chưa có)
INSERT INTO public.workshop_supplies_tools
  (item_code, item_name, item_type, category, rack_location, unit, stock_qty, min_stock_qty, unit_cost_vnd, note)
VALUES
  ('VT-KB', 'Keo BOND dán tấm PET', 'CONSUMABLE', 'Keo / Hóa chất', 'Kệ C1 - Tầng 1', 'chai', 24, 10, 35000, 'Vật tư dán vách & trần chuẩn CVN'),
  ('VT-UNK9', 'U nhôm kẹp 9mm (cây 2m7)', 'CONSUMABLE', 'Khung / Nhôm / Sắt', 'Kệ B1 - Ống đứng', 'm', 40, 15, 24000, '65k/cây 2m7'),
  ('VT-UNK12', 'U nhôm kẹp 12mm (cây 2m7)', 'CONSUMABLE', 'Khung / Nhôm / Sắt', 'Kệ B1 - Ống đứng', 'm', 35, 15, 27000, '72k/cây 2m7'),
  ('VT-UL4121', 'Thanh C Unistrut 41x21x3m (Baffle)', 'CONSUMABLE', 'Khung / Nhôm / Sắt', 'Kệ B2 - Dưới', 'thanh', 18, 6, 95000, 'Khung treo trần lam Baffle'),
  ('VT-TR8', 'Ty ren 8 treo trần', 'CONSUMABLE', 'Ốc vít / Treo trần', 'Kệ C2 - Khay 1', 'cây', 60, 20, 12000, ''),
  ('VT-VG', 'Vít gỗ / Vít dù các loại', 'CONSUMABLE', 'Ốc vít / Treo trần', 'Kệ C2 - Khay 2', 'bịch', 8, 3, 60000, ''),
  ('TOOL-01', 'Máy khoan pin Bosch 18V (Bộ #1)', 'TOOL', 'Máy khoan / Cắt', 'Tủ dụng cụ 1 - Ngăn A', 'bộ', 1, 0, 3200000, 'Gồm thân máy + 2 pin + sạc'),
  ('TOOL-02', 'Máy cân bằng Laser 12 tia xanh (#1)', 'TOOL', 'Laser / Đo đạc', 'Tủ dụng cụ 1 - Ngăn B', 'bộ', 1, 0, 2400000, 'Dùng căn mạch vách & trần Baffle')
ON CONFLICT (item_code) DO NOTHING;

-- 4. CỔNG QC 2 ĐẦU (PRE-CUT & POST-CUT) TRÊN LỆNH SẢN XUẤT
ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS qc_pre_cut jsonb,
  ADD COLUMN IF NOT EXISTS qc_post_cut jsonb;

-- RPC lưu kết quả QC-1 (Trước cắt) hoặc QC-2 (Sau cắt) + tự ghi Audit Log
CREATE OR REPLACE FUNCTION public.save_order_qc_gate(
  p_order_id uuid,
  p_gate text,
  p_payload jsonb
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_action text;
  v_note text;
  v_log jsonb;
  v_enriched jsonb;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.is_active = false THEN
    RAISE EXCEPTION 'Tài khoản không hợp lệ.';
  END IF;
  IF v_profile.role NOT IN ('CNC', 'WAREHOUSE', 'MANAGER') THEN
    RAISE EXCEPTION 'Chỉ Thợ CNC, Thủ kho hoặc Quản lý được ghi nhận kiểm QC.';
  END IF;

  IF p_gate NOT IN ('PRE_CUT', 'POST_CUT') THEN
    RAISE EXCEPTION 'Cổng QC không hợp lệ (chỉ nhận PRE_CUT hoặc POST_CUT).';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.';
  END IF;

  v_enriched := coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
    'checked_by', v_profile.full_name,
    'checked_role', v_profile.role,
    'checked_at', now()
  );

  IF p_gate = 'PRE_CUT' THEN
    v_action := CASE
      WHEN coalesce((v_enriched->>'passed')::boolean, false)
        THEN 'QC-1 Trước cắt CNC: ĐẠT (Đã soi lô màu & bề mặt)'
      ELSE 'QC-1 Trước cắt CNC: CẢNH BÁO / TẤM LỖI'
    END;
  ELSE
    v_action := CASE
      WHEN coalesce((v_enriched->>'passed')::boolean, false)
        THEN 'QC-2 Sau cắt CNC: ĐẠT (Kích thước, đủ món & đóng kiện)'
      ELSE 'QC-2 Sau cắt CNC: CHƯA ĐẠT'
    END;
  END IF;

  v_note := NULLIF(trim(coalesce(v_enriched->>'ai_verdict', v_enriched->>'note', '')), '');

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', v_action,
    'note', v_note,
    'at', now()
  );

  IF p_gate = 'PRE_CUT' THEN
    UPDATE public.production_orders
    SET
      qc_pre_cut = v_enriched,
      audit_logs = coalesce(audit_logs, '[]'::jsonb) || jsonb_build_array(v_log),
      updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;
  ELSE
    UPDATE public.production_orders
    SET
      qc_post_cut = v_enriched,
      audit_logs = coalesce(audit_logs, '[]'::jsonb) || jsonb_build_array(v_log),
      updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;
  END IF;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.save_order_qc_gate(uuid, text, jsonb) TO authenticated;


-- >>> FILE: supabase\v4_phase2_pipeline_8gates.sql <<<
-- ============================================================================
-- CVN OS v4 (ĐỢT 2) — ĐƯỜNG ỐNG ĐIỀU PHỐI 8 CỔNG KHÉP KÍN & RADAR ĐÒI CÔNG NỢ
-- 1 Đơn hàng = 1 Dòng chảy duy nhất (Sale -> Khảo sát -> Cọc VietQR -> SX/CNC
--                                    -> Xuất xưởng -> Nghiệm thu -> Đòi Công Nợ)
-- Thiết kế tối giản cho doanh nghiệp <20 nhân sự.
-- Chạy 1 lần trong Supabase -> SQL Editor (Idempotent, an toàn 100%).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.project_pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_code text UNIQUE NOT NULL, -- VD: DH-26-001
  project_name text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL DEFAULT '',
  site_address text NOT NULL DEFAULT '',
  sale_owner_name text NOT NULL DEFAULT '',
  item_summary text NOT NULL DEFAULT '',
  pet_code_hint text NOT NULL DEFAULT '',
  thickness_mm integer NOT NULL DEFAULT 9,
  estimated_area_m2 numeric(10, 2) NOT NULL DEFAULT 0,
  target_delivery_date date,

  -- Tài chính & Công nợ (Cấm quên đòi tiền!)
  contract_value_before_vat numeric(14, 0) NOT NULL DEFAULT 0,
  vat_pct numeric(5, 2) NOT NULL DEFAULT 8,
  contract_value_after_vat numeric(14, 0) NOT NULL DEFAULT 0,
  deposit_required_vnd numeric(14, 0) NOT NULL DEFAULT 0,
  paid_amount_vnd numeric(14, 0) NOT NULL DEFAULT 0,
  deposit_confirmed boolean NOT NULL DEFAULT false,
  deposit_confirmed_by text,
  deposit_confirmed_at timestamptz,
  deposit_tx_ref text,

  -- 8 Cổng khép kín
  current_gate text NOT NULL DEFAULT 'SALE_INTAKE' CHECK (
    current_gate IN (
      'SALE_INTAKE',
      'SITE_SURVEY',
      'DEPOSIT_LOCK',
      'DESIGN_PRODUCTION',
      'SHIPPED_TO_SITE',
      'INSTALLED_ACCEPTED',
      'AR_COLLECTION',
      'CLOSED_PAID'
    )
  ),

  -- AI soát đầu vào của Sale
  sale_ai_warnings jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Cổng 2: Phiếu khảo sát đo đạc chuẩn ngôn ngữ (Thi công <-> Kỹ thuật)
  survey_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  survey_completed_by text,
  survey_completed_at timestamptz,

  -- Liên kết Lệnh sản xuất / QS
  linked_order_codes text NOT NULL DEFAULT '',
  qs_project_id uuid REFERENCES public.qs_projects(id) ON DELETE SET NULL,

  -- Cổng 5 & 6: Giao hàng & Nghiệm thu công trình
  shipped_by text,
  shipped_at timestamptz,
  shipping_note text NOT NULL DEFAULT '',
  shipping_photo_url text,

  accepted_by text,
  accepted_at timestamptz,
  acceptance_note text NOT NULL DEFAULT '',
  acceptance_photo_url text,

  -- Cổng 7 & 8: Thu hồi công nợ
  ar_last_reminded_at timestamptz,
  closed_at timestamptz,

  -- Nhật ký chuyển cổng điện tử
  timeline_logs jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_pipelines_gate
  ON public.project_pipelines (current_gate, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_pipelines_accepted
  ON public.project_pipelines (accepted_at DESC)
  WHERE accepted_at IS NOT NULL;

ALTER TABLE public.project_pipelines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pipelines_select_active" ON public.project_pipelines;
CREATE POLICY "pipelines_select_active" ON public.project_pipelines
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
    )
  );

DROP POLICY IF EXISTS "pipelines_write_ops" ON public.project_pipelines;
CREATE POLICY "pipelines_write_ops" ON public.project_pipelines
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'QS', 'ACCOUNTANT', 'WAREHOUSE', 'CNC')
    )
  );

DROP POLICY IF EXISTS "pipelines_update_ops" ON public.project_pipelines;
CREATE POLICY "pipelines_update_ops" ON public.project_pipelines
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role IN ('MANAGER', 'QS', 'ACCOUNTANT', 'WAREHOUSE', 'CNC')
    )
  );

DROP POLICY IF EXISTS "pipelines_delete_manager" ON public.project_pipelines;
CREATE POLICY "pipelines_delete_manager" ON public.project_pipelines
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active = true
        AND p.role = 'MANAGER'
    )
  );



-- ============================================================================
-- CẤP QUYỀN TRUY CẬP BẢNG CHO ROLE authenticated & service_role (BẮT BUỘC VỚI SUPABASE MỚI)
-- Lưu ý: RLS (Row Level Security) vẫn kiểm soát chặt từng vai trò ở tầng dữ liệu.
-- ============================================================================
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.warehouse_offcuts,
  public.machine_maintenance_logs,
  public.factory_cost_settings,
  public.workshop_supplies_tools,
  public.tool_supply_logs,
  public.project_pipelines
TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
