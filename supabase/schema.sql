-- ============================================================================
-- PET-CNC FLOW — COMPLETE DATABASE SCHEMA, ATOMIC RPCs, RLS & REALTIME
-- Chạy trực tiếp trong Supabase -> SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. BẢNG HỒ SƠ & PHÂN QUYỀN 6 VAI TRÒ (RBAC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. BẢNG TỒN KHO TẤM PET
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.warehouse_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_code text NOT NULL,
  color_name text NOT NULL DEFAULT '',
  thickness_mm integer NOT NULL DEFAULT 12 CHECK (thickness_mm > 0),
  stock_sheets integer NOT NULL DEFAULT 0 CHECK (stock_sheets >= 0),
  min_stock_sheets integer NOT NULL DEFAULT 10 CHECK (min_stock_sheets >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pet_code, thickness_mm)
);

-- ----------------------------------------------------------------------------
-- 3. BẢNG LỆNH SẢN XUẤT (CORE STATE MACHINE + AUDIT TRAIL + AI-READY DATA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.production_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL UNIQUE,
  project_name text NOT NULL,
  contract_code text DEFAULT '',
  payment_status text NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'DEPOSIT_PAID', 'PAID', 'APPROVED_EXCEPTION')),
  contract_verified boolean NOT NULL DEFAULT false,

  pet_code text NOT NULL,
  thickness_mm integer NOT NULL DEFAULT 12 CHECK (thickness_mm > 0),
  planned_sheets integer NOT NULL CHECK (planned_sheets > 0),
  actual_sheets integer CHECK (actual_sheets IS NULL OR actual_sheets >= 0),
  defect_sheets integer NOT NULL DEFAULT 0 CHECK (defect_sheets >= 0),
  defect_category text CHECK (
    defect_category IS NULL OR defect_category IN (
      'NONE',
      'PERSONAL_CNC',       -- Lỗi thao tác vận hành CNC
      'PERSONAL_TECH',      -- Lỗi file CAD/DXF kỹ thuật
      'PERSONAL_WAREHOUSE', -- Lỗi xuất/bốc xếp kho
      'SYSTEM_MACHINE',     -- Lỗi máy CNC / dao cắt / điện
      'MATERIAL_DEFECT',    -- Lỗi tấm PET từ nhà cung cấp
      'OTHER'               -- Nguyên nhân khác
    )
  ),
  defect_note text,

  cad_link text,
  notes text,
  due_date date NOT NULL,

  status text NOT NULL DEFAULT 'PENDING_ACCOUNTANT'
    CHECK (status IN ('PENDING_ACCOUNTANT', 'PENDING_WAREHOUSE', 'PENDING_CNC', 'COMPLETED', 'REJECTED')),
  reject_reason text,

  -- Dấu vết người thực hiện từng khâu (dễ tổng hợp KPI cá nhân & AI analytics)
  created_by uuid REFERENCES public.profiles(id),
  accountant_approved_by uuid REFERENCES public.profiles(id),
  accountant_approved_at timestamptz,
  warehouse_confirmed_by uuid REFERENCES public.profiles(id),
  warehouse_confirmed_at timestamptz,
  warehouse_photo_url text,
  cnc_operator_id uuid REFERENCES public.profiles(id),
  cnc_received_at timestamptz,
  cnc_completed_at timestamptz,

  -- Dấu vết điện tử đầy đủ (Audit Trail thay chữ ký tay)
  -- Phần tử: { actor_id, actor_name, actor_role, action, note, at }
  audit_logs jsonb NOT NULL DEFAULT '[]'::jsonb,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_defect_lte_actual CHECK (
    actual_sheets IS NULL OR defect_sheets <= actual_sheets
  )
);

-- ----------------------------------------------------------------------------
-- 4. BẢNG LỊCH SỬ BIẾN ĐỘNG TỒN KHO (ĐỐI CHIẾU KẾ TOÁN & MISA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_code text NOT NULL,
  thickness_mm integer NOT NULL,
  delta_sheets integer NOT NULL, -- Dương (+): nhập/hoàn kho | Âm (-): xuất kho/trừ thêm
  balance_after integer NOT NULL CHECK (balance_after >= 0),
  tx_type text NOT NULL CHECK (tx_type IN ('IMPORT', 'MANUAL_ADJUST', 'ORDER_APPROVE', 'CNC_RECONCILE')),
  order_id uuid REFERENCES public.production_orders(id) ON DELETE SET NULL,
  order_code text,
  note text,
  actor_id uuid REFERENCES public.profiles(id),
  actor_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Index tối ưu truy vấn lọc & Dashboard
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.production_orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.production_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_due_date ON public.production_orders(due_date);
CREATE INDEX IF NOT EXISTS idx_orders_pet_code ON public.production_orders(pet_code, thickness_mm);
CREATE INDEX IF NOT EXISTS idx_orders_cnc_operator ON public.production_orders(cnc_operator_id);
CREATE INDEX IF NOT EXISTS idx_inv_tx_created_at ON public.inventory_transactions(created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. TRIGGERS CHUẨN HÓA DỮ LIỆU & TỰ CẬP NHẬT UPDATED_AT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inventory_updated_at ON public.warehouse_inventory;
CREATE TRIGGER trg_inventory_updated_at
  BEFORE UPDATE ON public.warehouse_inventory
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.normalize_order_fields()
RETURNS trigger AS $$
BEGIN
  NEW.order_code := upper(trim(NEW.order_code));
  NEW.pet_code := upper(trim(NEW.pet_code));
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_orders_normalize ON public.production_orders;
CREATE TRIGGER trg_orders_normalize
  BEFORE INSERT OR UPDATE ON public.production_orders
  FOR EACH ROW EXECUTE FUNCTION public.normalize_order_fields();

CREATE OR REPLACE FUNCTION public.normalize_inventory_fields()
RETURNS trigger AS $$
BEGIN
  NEW.pet_code := upper(trim(NEW.pet_code));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inventory_normalize ON public.warehouse_inventory;
CREATE TRIGGER trg_inventory_normalize
  BEFORE INSERT OR UPDATE ON public.warehouse_inventory
  FOR EACH ROW EXECUTE FUNCTION public.normalize_inventory_fields();

-- ----------------------------------------------------------------------------
-- 6. HELPER FUNCTIONS (ROLE & AUDIT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS public.profiles AS $$
  SELECT * FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- ----------------------------------------------------------------------------
-- 7. HÀM RPC TRỪ / CỘNG TỒN KHO AN TOÀN (CHỐNG ÂM KHO + GHI LỊCH SỬ)
-- Lưu ý quy ước p_delta_sheets:
--   p_delta_sheets > 0 => TRỪ kho (xuất vật tư)
--   p_delta_sheets < 0 => CỘNG kho (nhập kho / hoàn dư từ CNC)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_pet_stock(
  p_pet_code text,
  p_thickness_mm integer,
  p_delta_sheets integer,
  p_tx_type text DEFAULT 'MANUAL_ADJUST',
  p_note text DEFAULT NULL,
  p_order_id uuid DEFAULT NULL,
  p_order_code text DEFAULT NULL,
  p_color_name text DEFAULT NULL
)
RETURNS integer AS $$
DECLARE
  v_profile public.profiles;
  v_code text := upper(trim(p_pet_code));
  v_thick integer := COALESCE(p_thickness_mm, 12);
  v_current integer;
  v_new_balance integer;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Bạn chưa đăng nhập hoặc tài khoản đã bị khóa.';
  END IF;

  IF p_tx_type IN ('IMPORT', 'MANUAL_ADJUST') AND v_profile.role NOT IN ('MANAGER', 'ACCOUNTANT') THEN
    RAISE EXCEPTION 'Chỉ Quản lý hoặc Kế toán mới có quyền nhập/điều chỉnh tồn kho.';
  END IF;

  IF p_delta_sheets = 0 THEN
    SELECT stock_sheets INTO v_current
    FROM public.warehouse_inventory
    WHERE pet_code = v_code AND thickness_mm = v_thick;
    RETURN COALESCE(v_current, 0);
  END IF;

  INSERT INTO public.warehouse_inventory (pet_code, color_name, thickness_mm, stock_sheets)
  VALUES (v_code, COALESCE(p_color_name, ''), v_thick, 0)
  ON CONFLICT (pet_code, thickness_mm) DO NOTHING;

  SELECT stock_sheets INTO v_current
  FROM public.warehouse_inventory
  WHERE pet_code = v_code AND thickness_mm = v_thick
  FOR UPDATE;

  v_new_balance := COALESCE(v_current, 0) - p_delta_sheets;

  IF v_new_balance < 0 THEN
    RAISE EXCEPTION 'Không đủ tồn kho cho % (%mm). Hiện còn: % tấm, cần xuất thêm: % tấm.',
      v_code, v_thick, COALESCE(v_current, 0), p_delta_sheets;
  END IF;

  UPDATE public.warehouse_inventory
  SET stock_sheets = v_new_balance,
      color_name = CASE WHEN COALESCE(p_color_name, '') <> '' THEN p_color_name ELSE color_name END
  WHERE pet_code = v_code AND thickness_mm = v_thick;

  INSERT INTO public.inventory_transactions (
    pet_code, thickness_mm, delta_sheets, balance_after,
    tx_type, order_id, order_code, note, actor_id, actor_name
  )
  VALUES (
    v_code, v_thick, -p_delta_sheets, v_new_balance,
    p_tx_type, p_order_id, p_order_code, p_note, v_profile.id, v_profile.full_name
  );

  RETURN v_new_balance;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ----------------------------------------------------------------------------
-- 8. CÁC HÀM RPC CHUYỂN TRẠNG THÁI NGUYÊN TỬ (ATOMIC WORKFLOW)
-- Đảm bảo đồng bộ Trạng thái + Tồn kho + Audit Log trong 1 transaction
-- ----------------------------------------------------------------------------

-- 8.1 Kế toán DUYỆT xuất kho -> PENDING_WAREHOUSE + trừ tồn kho
CREATE OR REPLACE FUNCTION public.approve_production_order(
  p_order_id uuid,
  p_payment_status text DEFAULT NULL,
  p_contract_verified boolean DEFAULT true,
  p_note text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'ACCOUNTANT' THEN
    RAISE EXCEPTION 'Chỉ Kế toán mới có quyền duyệt xuất kho.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_ACCOUNTANT' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái chờ Kế toán duyệt.', v_order.order_code;
  END IF;

  PERFORM public.adjust_pet_stock(
    v_order.pet_code,
    v_order.thickness_mm,
    v_order.planned_sheets,
    'ORDER_APPROVE',
    COALESCE(p_note, 'Kế toán duyệt xuất kho theo lệnh ' || v_order.order_code),
    v_order.id,
    v_order.order_code
  );

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Duyệt xuất kho & trừ ' || v_order.planned_sheets || ' tấm PET',
    'note', COALESCE(p_note, ''),
    'at', now()
  );

  UPDATE public.production_orders
  SET status = 'PENDING_WAREHOUSE',
      payment_status = COALESCE(p_payment_status, payment_status),
      contract_verified = COALESCE(p_contract_verified, true),
      reject_reason = NULL,
      accountant_approved_by = v_profile.id,
      accountant_approved_at = now(),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 8.2 Kế toán TỪ CHỐI -> REJECTED (bắt buộc nhập lý do)
CREATE OR REPLACE FUNCTION public.reject_production_order(
  p_order_id uuid,
  p_reason text
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'ACCOUNTANT' THEN
    RAISE EXCEPTION 'Chỉ Kế toán mới có quyền từ chối lệnh.';
  END IF;

  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Bắt buộc nhập lý do từ chối.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_ACCOUNTANT' THEN
    RAISE EXCEPTION 'Chỉ có thể từ chối lệnh đang chờ Kế toán duyệt.';
  END IF;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Từ chối lệnh sản xuất',
    'note', trim(p_reason),
    'at', now()
  );

  UPDATE public.production_orders
  SET status = 'REJECTED',
      reject_reason = trim(p_reason),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 8.3 Thủ kho xác nhận ĐÃ GIAO HÀNG CHO CNC -> PENDING_CNC
CREATE OR REPLACE FUNCTION public.confirm_warehouse_handover(
  p_order_id uuid,
  p_photo_url text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'WAREHOUSE' THEN
    RAISE EXCEPTION 'Chỉ Thủ kho mới có quyền xác nhận bàn giao vật tư.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_WAREHOUSE' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái chờ xuất kho.', v_order.order_code;
  END IF;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Đã soạn & bàn giao ' || v_order.planned_sheets || ' tấm PET cho máy CNC',
    'note', COALESCE(p_note, ''),
    'at', now()
  );

  UPDATE public.production_orders
  SET status = 'PENDING_CNC',
      warehouse_confirmed_by = v_profile.id,
      warehouse_confirmed_at = now(),
      warehouse_photo_url = COALESCE(NULLIF(trim(p_photo_url), ''), warehouse_photo_url),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 8.4 Thợ CNC xác nhận NHẬN ĐỦ VẬT TƯ & BẮT ĐẦU CẮT (minh bạch Kho <-> CNC)
CREATE OR REPLACE FUNCTION public.confirm_cnc_receive(
  p_order_id uuid,
  p_note text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'CNC' THEN
    RAISE EXCEPTION 'Chỉ Vận hành CNC mới có quyền xác nhận nhận vật tư.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_CNC' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái chờ CNC.', v_order.order_code;
  END IF;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Xác nhận nhận đủ ' || v_order.planned_sheets || ' tấm PET & bắt đầu vận hành CNC',
    'note', COALESCE(p_note, ''),
    'at', now()
  );

  UPDATE public.production_orders
  SET cnc_operator_id = v_profile.id,
      cnc_received_at = COALESCE(cnc_received_at, now()),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 8.5 Thợ CNC báo HOÀN THÀNH CẮT -> COMPLETED + tự cân đối chênh lệch tồn kho
CREATE OR REPLACE FUNCTION public.complete_cnc_order(
  p_order_id uuid,
  p_actual_sheets integer,
  p_defect_sheets integer DEFAULT 0,
  p_defect_category text DEFAULT 'NONE',
  p_defect_note text DEFAULT NULL
)
RETURNS public.production_orders AS $$
DECLARE
  v_profile public.profiles;
  v_order public.production_orders;
  v_diff integer;
  v_cat text;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'CNC' THEN
    RAISE EXCEPTION 'Chỉ Vận hành CNC mới có quyền chốt hoàn thành cắt.';
  END IF;

  IF p_actual_sheets IS NULL OR p_actual_sheets < 0 THEN
    RAISE EXCEPTION 'Số tấm thực tế không hợp lệ.';
  END IF;

  IF COALESCE(p_defect_sheets, 0) < 0 OR COALESCE(p_defect_sheets, 0) > p_actual_sheets THEN
    RAISE EXCEPTION 'Số tấm lỗi không được âm và không vượt quá tổng số tấm thực tế đã dùng.';
  END IF;

  v_cat := CASE
    WHEN COALESCE(p_defect_sheets, 0) = 0 THEN 'NONE'
    ELSE COALESCE(NULLIF(p_defect_category, ''), 'OTHER')
  END;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_CNC' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái đang chờ CNC.', v_order.order_code;
  END IF;

  -- Cân đối tồn kho: actual_sheets (tổng tấm thực tế tiêu thụ) - planned_sheets (đã trừ lúc duyệt)
  -- diff > 0: trừ thêm kho | diff < 0: hoàn trả tấm nguyên về kho
  v_diff := p_actual_sheets - v_order.planned_sheets;
  IF v_diff <> 0 THEN
    PERFORM public.adjust_pet_stock(
      v_order.pet_code,
      v_order.thickness_mm,
      v_diff,
      'CNC_RECONCILE',
      CASE
        WHEN v_diff > 0 THEN 'Cân đối CNC dùng thêm ' || v_diff || ' tấm (' || v_order.order_code || ')'
        ELSE 'Cân đối CNC hoàn lại kho ' || abs(v_diff) || ' tấm dư (' || v_order.order_code || ')'
      END,
      v_order.id,
      v_order.order_code
    );
  END IF;

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Hoàn thành cắt CNC (Thực dùng: ' || p_actual_sheets || ' tấm | Lỗi: ' || COALESCE(p_defect_sheets, 0) || ' tấm)',
    'note', COALESCE(p_defect_note, ''),
    'at', now()
  );

  UPDATE public.production_orders
  SET status = 'COMPLETED',
      actual_sheets = p_actual_sheets,
      defect_sheets = COALESCE(p_defect_sheets, 0),
      defect_category = v_cat,
      defect_note = NULLIF(trim(COALESCE(p_defect_note, '')), ''),
      cnc_operator_id = COALESCE(cnc_operator_id, v_profile.id),
      cnc_received_at = COALESCE(cnc_received_at, now()),
      cnc_completed_at = now(),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Cấp quyền chạy RPC chỉ cho user đã đăng nhập
REVOKE ALL ON FUNCTION public.adjust_pet_stock(text, integer, integer, text, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_production_order(uuid, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_production_order(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_warehouse_handover(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_cnc_receive(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_cnc_order(uuid, integer, integer, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.adjust_pet_stock(text, integer, integer, text, text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_production_order(uuid, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_production_order(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_warehouse_handover(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_cnc_receive(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_cnc_order(uuid, integer, integer, text, text) TO authenticated;

-- Cấp quyền đọc/ghi bảng cho role authenticated & service_role (RLS vẫn khóa chặt từng dòng)
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.warehouse_inventory TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.production_orders TO authenticated;
GRANT SELECT ON public.inventory_transactions TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (RLS) CHẶT CHẼ CHO 5 VAI TRÒ
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;

-- 9.1 profiles: Mọi user đăng nhập đều xem được tên & role (để hiển thị Audit/Dashboard); không ai tự sửa role
DROP POLICY IF EXISTS "profiles_select_auth" ON public.profiles;
CREATE POLICY "profiles_select_auth" ON public.profiles
  FOR SELECT TO authenticated
  USING (true);

-- 9.2 warehouse_inventory: Mọi user đăng nhập được xem; chỉ MANAGER/ACCOUNTANT sửa thông tin danh mục/định mức tối thiểu
DROP POLICY IF EXISTS "inventory_select_auth" ON public.warehouse_inventory;
CREATE POLICY "inventory_select_auth" ON public.warehouse_inventory
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "inventory_insert_manager_accountant" ON public.warehouse_inventory;
CREATE POLICY "inventory_insert_manager_accountant" ON public.warehouse_inventory
  FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('MANAGER', 'ACCOUNTANT'));

DROP POLICY IF EXISTS "inventory_update_manager_accountant" ON public.warehouse_inventory;
CREATE POLICY "inventory_update_manager_accountant" ON public.warehouse_inventory
  FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('MANAGER', 'ACCOUNTANT'))
  WITH CHECK (public.get_my_role() IN ('MANAGER', 'ACCOUNTANT'));

-- 9.3 inventory_transactions: Mọi user đăng nhập được xem (chỉ ghi qua RPC adjust_pet_stock)
DROP POLICY IF EXISTS "inv_tx_select_auth" ON public.inventory_transactions;
CREATE POLICY "inv_tx_select_auth" ON public.inventory_transactions
  FOR SELECT TO authenticated
  USING (true);

-- 9.4 production_orders:
-- Xem: Tất cả 5 vai trò đã đăng nhập (GM chỉ có quyền này)
DROP POLICY IF EXISTS "orders_select_auth" ON public.production_orders;
CREATE POLICY "orders_select_auth" ON public.production_orders
  FOR SELECT TO authenticated
  USING (true);

-- Tạo mới: MANAGER hoặc QS, bắt buộc tạo ở trạng thái PENDING_ACCOUNTANT
DROP POLICY IF EXISTS "orders_insert_manager" ON public.production_orders;
CREATE POLICY "orders_insert_manager" ON public.production_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_my_role() IN ('MANAGER', 'QS')
    AND status = 'PENDING_ACCOUNTANT'
  );

-- Sửa đơn: Chỉ MANAGER được sửa khi đơn đang PENDING_ACCOUNTANT hoặc REJECTED (và gửi lại PENDING_ACCOUNTANT)
-- Các bước chuyển trạng thái duyệt/giao/cắt đều đi qua RPC nguyên tử ở mục 8; đơn COMPLETED bị khóa vĩnh viễn (không có policy UPDATE/DELETE)
DROP POLICY IF EXISTS "orders_update_manager_editable" ON public.production_orders;
CREATE POLICY "orders_update_manager_editable" ON public.production_orders
  FOR UPDATE TO authenticated
  USING (
    public.get_my_role() = 'MANAGER'
    AND status IN ('PENDING_ACCOUNTANT', 'REJECTED')
  )
  WITH CHECK (
    public.get_my_role() = 'MANAGER'
    AND status = 'PENDING_ACCOUNTANT'
  );

-- ----------------------------------------------------------------------------
-- 10. STORAGE BUCKET CHO ẢNH BÀN GIAO THỦ KHO (TÙY CHỌN)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('handover-photos', 'handover-photos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "handover_photos_read" ON storage.objects;
CREATE POLICY "handover_photos_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'handover-photos');

DROP POLICY IF EXISTS "handover_photos_upload_warehouse" ON storage.objects;
CREATE POLICY "handover_photos_upload_warehouse" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'handover-photos'
    AND public.get_my_role() IN ('WAREHOUSE', 'MANAGER')
  );

-- ----------------------------------------------------------------------------
-- 11. BẬT SUPABASE REALTIME CHO 3 BẢNG CHÍNH
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'production_orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.production_orders;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'warehouse_inventory'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.warehouse_inventory;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'inventory_transactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_transactions;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 12. BẢNG ĐĂNG KÝ WEB PUSH NOTIFICATION THEO VAI TRÒ (APP PWA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS')),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_role ON public.push_subscriptions(role);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON public.push_subscriptions(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subs_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_select_own" ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id AND public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "push_subs_insert_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_insert_own" ON public.push_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND role = public.get_my_role());

DROP POLICY IF EXISTS "push_subs_update_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_update_own" ON public.push_subscriptions
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id AND public.get_my_role() IS NOT NULL)
  WITH CHECK (auth.uid() = user_id AND role = public.get_my_role());

DROP POLICY IF EXISTS "push_subs_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_delete_own" ON public.push_subscriptions
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
