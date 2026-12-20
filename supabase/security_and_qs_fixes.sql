-- ============================================================================
-- CVN FLOW — BẢN VÁ BẢO MẬT & NGUYÊN TỬ HÓA GIAO DỊCH (SECURITY + ATOMIC QS)
-- An toàn chạy lại nhiều lần (Idempotent) trong Supabase -> SQL Editor
-- ============================================================================

-- 1. Tách hàm trừ/cộng kho nội bộ (KHÔNG cấp quyền EXECUTE cho authenticated)
-- Khắc phục lỗ hổng bất kỳ role nào (kể cả GM chỉ xem) gọi adjust_pet_stock với ORDER_APPROVE
CREATE OR REPLACE FUNCTION public.internal_adjust_pet_stock(
  p_actor_id uuid,
  p_actor_name text,
  p_pet_code text,
  p_thickness_mm integer,
  p_delta_sheets integer,
  p_tx_type text,
  p_note text DEFAULT NULL,
  p_order_id uuid DEFAULT NULL,
  p_order_code text DEFAULT NULL,
  p_color_name text DEFAULT NULL
)
RETURNS integer AS $$
DECLARE
  v_code text := upper(trim(COALESCE(p_pet_code, '')));
  v_thick integer := COALESCE(p_thickness_mm, 9);
  v_current integer;
  v_new_balance integer;
BEGIN
  IF v_code = '' THEN
    RAISE EXCEPTION 'Mã tấm PET không được để trống.';
  END IF;
  IF v_thick <= 0 THEN
    RAISE EXCEPTION 'Độ dày tấm PET phải lớn hơn 0.';
  END IF;
  IF p_delta_sheets IS NULL THEN
    RAISE EXCEPTION 'Số lượng biến động tồn kho không hợp lệ.';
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
      color_name = CASE
        WHEN p_color_name IS NOT NULL AND trim(p_color_name) <> '' THEN trim(p_color_name)
        ELSE color_name
      END,
      updated_at = now()
  WHERE pet_code = v_code AND thickness_mm = v_thick;

  INSERT INTO public.inventory_transactions (
    pet_code, thickness_mm, delta_sheets, balance_after, tx_type,
    order_id, order_code, note, actor_id, actor_name
  ) VALUES (
    v_code, v_thick, -p_delta_sheets, v_new_balance, p_tx_type,
    p_order_id, p_order_code, p_note, p_actor_id, p_actor_name
  );

  RETURN v_new_balance;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.internal_adjust_pet_stock(uuid, text, text, integer, integer, text, text, uuid, text, text) FROM PUBLIC, authenticated, anon;

-- 2. Khóa chặt RPC adjust_pet_stock công khai: CHỈ MANAGER/ACCOUNTANT và CHỈ IMPORT/MANUAL_ADJUST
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
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'Bạn chưa đăng nhập hoặc tài khoản đã bị khóa.';
  END IF;

  IF v_profile.role NOT IN ('MANAGER', 'ACCOUNTANT') THEN
    RAISE EXCEPTION 'Chỉ Quản lý hoặc Kế toán mới có quyền nhập/điều chỉnh tồn kho.';
  END IF;

  IF p_tx_type NOT IN ('IMPORT', 'MANUAL_ADJUST') THEN
    RAISE EXCEPTION 'Loại giao dịch kho không hợp lệ cho thao tác thủ công.';
  END IF;

  RETURN public.internal_adjust_pet_stock(
    v_profile.id,
    v_profile.full_name,
    p_pet_code,
    p_thickness_mm,
    p_delta_sheets,
    p_tx_type,
    p_note,
    p_order_id,
    p_order_code,
    p_color_name
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 3. Cập nhật approve_production_order gọi internal_adjust_pet_stock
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
  v_payment text;
  v_log jsonb;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.role IS DISTINCT FROM 'ACCOUNTANT' THEN
    RAISE EXCEPTION 'Chỉ Kế toán mới có quyền duyệt xuất kho.';
  END IF;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.';
  END IF;

  IF v_order.status <> 'PENDING_ACCOUNTANT' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái chờ Kế toán duyệt.', v_order.order_code;
  END IF;

  v_payment := COALESCE(NULLIF(p_payment_status, ''), v_order.payment_status);

  PERFORM public.internal_adjust_pet_stock(
    v_profile.id,
    v_profile.full_name,
    v_order.pet_code,
    v_order.thickness_mm,
    v_order.planned_sheets,
    'ORDER_APPROVE',
    'Duyệt xuất kho lệnh ' || v_order.order_code || ' - ' || v_order.project_name,
    v_order.id,
    v_order.order_code,
    NULL
  );

  v_log := jsonb_build_object(
    'actor_id', v_profile.id,
    'actor_name', v_profile.full_name,
    'actor_role', v_profile.role,
    'action', 'Duyệt xuất kho (-' || v_order.planned_sheets || ' tấm ' || v_order.pet_code || ')',
    'note', COALESCE(p_note, ''),
    'at', now()
  );

  UPDATE public.production_orders
  SET status = 'PENDING_WAREHOUSE',
      payment_status = v_payment,
      contract_verified = COALESCE(p_contract_verified, true),
      accountant_approved_by = v_profile.id,
      accountant_approved_at = now(),
      reject_reason = NULL,
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 4. Chống gọi trùng confirm_cnc_receive (Idempotency)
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
  IF v_order.cnc_received_at IS NOT NULL THEN
    RAISE EXCEPTION 'Lệnh % đã được xác nhận nhận vật tư trước đó.', v_order.order_code;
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
      cnc_received_at = now(),
      audit_logs = audit_logs || jsonb_build_array(v_log)
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 5. Hoàn thiện complete_cnc_order: dùng internal_adjust_pet_stock, chặn defect_category = 'NONE' khi có lỗi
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

  IF p_actual_sheets IS NULL OR p_actual_sheets <= 0 THEN
    RAISE EXCEPTION 'Số tấm thực tế đã dùng phải lớn hơn 0.';
  END IF;

  IF COALESCE(p_defect_sheets, 0) < 0 OR COALESCE(p_defect_sheets, 0) > p_actual_sheets THEN
    RAISE EXCEPTION 'Số tấm lỗi không được âm và không vượt quá tổng số tấm thực tế đã dùng.';
  END IF;

  v_cat := CASE
    WHEN COALESCE(p_defect_sheets, 0) = 0 THEN 'NONE'
    ELSE COALESCE(NULLIF(NULLIF(trim(COALESCE(p_defect_category, '')), ''), 'NONE'), 'OTHER')
  END;

  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy lệnh sản xuất.'; END IF;
  IF v_order.status <> 'PENDING_CNC' THEN
    RAISE EXCEPTION 'Lệnh % không ở trạng thái đang chờ CNC.', v_order.order_code;
  END IF;

  v_diff := p_actual_sheets - v_order.planned_sheets;
  IF v_diff <> 0 THEN
    PERFORM public.internal_adjust_pet_stock(
      v_profile.id,
      v_profile.full_name,
      v_order.pet_code,
      v_order.thickness_mm,
      v_diff,
      'CNC_RECONCILE',
      CASE
        WHEN v_diff > 0 THEN 'Cân đối CNC dùng thêm ' || v_diff || ' tấm (' || v_order.order_code || ')'
        ELSE 'Cân đối CNC hoàn lại kho ' || abs(v_diff) || ' tấm dư (' || v_order.order_code || ')'
      END,
      v_order.id,
      v_order.order_code,
      NULL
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

-- 6. RPC Nguyên tử lưu Dự án QS + toàn bộ BOQ trong 1 giao dịch duy nhất (chống mất BOQ nếu lỗi mạng)
CREATE OR REPLACE FUNCTION public.save_qs_project_with_boq(
  p_project_id uuid,
  p_project jsonb,
  p_items jsonb
)
RETURNS public.qs_projects AS $$
DECLARE
  v_profile public.profiles;
  v_saved public.qs_projects;
  v_quote_code text;
BEGIN
  v_profile := public.get_my_profile();
  IF v_profile.id IS NULL OR v_profile.role NOT IN ('QS', 'MANAGER') THEN
    RAISE EXCEPTION 'Chỉ Kỹ sư QS hoặc Quản lý mới có quyền lưu hồ sơ dự án QS.';
  END IF;

  v_quote_code := upper(trim(COALESCE(p_project->>'quote_code', '')));
  IF v_quote_code = '' THEN
    RAISE EXCEPTION 'Mã báo giá không được để trống.';
  END IF;

  IF p_project_id IS NOT NULL THEN
    SELECT * INTO v_saved FROM public.qs_projects WHERE id = p_project_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy dự án QS cần cập nhật.';
    END IF;
    IF v_saved.status = 'SETTLED' THEN
      RAISE EXCEPTION 'Dự án đã chốt quyết toán, không thể chỉnh sửa BOQ.';
    END IF;

    UPDATE public.qs_projects
    SET quote_code = v_quote_code,
        project_name = trim(COALESCE(p_project->>'project_name', project_name)),
        customer_name = trim(COALESCE(p_project->>'customer_name', customer_name)),
        customer_phone = trim(COALESCE(p_project->>'customer_phone', '')),
        site_address = trim(COALESCE(p_project->>'site_address', '')),
        contract_code = upper(trim(COALESCE(p_project->>'contract_code', ''))),
        status = COALESCE(NULLIF(p_project->>'status', ''), status),
        sheet_area_m2 = GREATEST(0.1, COALESCE((p_project->>'sheet_area_m2')::numeric, 2.88)),
        default_waste_pct = GREATEST(0, COALESCE((p_project->>'default_waste_pct')::numeric, 15)),
        vat_pct = GREATEST(0, COALESCE((p_project->>'vat_pct')::numeric, 8)),
        discount_amount = GREATEST(0, COALESCE((p_project->>'discount_amount')::numeric, 0)),
        total_cost_estimate = GREATEST(0, COALESCE((p_project->>'total_cost_estimate')::numeric, 0)),
        total_revenue_before_vat = GREATEST(0, COALESCE((p_project->>'total_revenue_before_vat')::numeric, 0)),
        total_revenue_after_vat = GREATEST(0, COALESCE((p_project->>'total_revenue_after_vat')::numeric, 0)),
        expected_delivery_date = NULLIF(p_project->>'expected_delivery_date', '')::date,
        notes = trim(COALESCE(p_project->>'notes', '')),
        updated_at = now()
    WHERE id = p_project_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.qs_projects (
      quote_code, project_name, customer_name, customer_phone, site_address,
      contract_code, status, sheet_area_m2, default_waste_pct, vat_pct,
      discount_amount, total_cost_estimate, total_revenue_before_vat,
      total_revenue_after_vat, expected_delivery_date, notes, created_by
    ) VALUES (
      v_quote_code,
      trim(COALESCE(p_project->>'project_name', '')),
      trim(COALESCE(p_project->>'customer_name', '')),
      trim(COALESCE(p_project->>'customer_phone', '')),
      trim(COALESCE(p_project->>'site_address', '')),
      upper(trim(COALESCE(p_project->>'contract_code', ''))),
      COALESCE(NULLIF(p_project->>'status', ''), 'DRAFT'),
      GREATEST(0.1, COALESCE((p_project->>'sheet_area_m2')::numeric, 2.88)),
      GREATEST(0, COALESCE((p_project->>'default_waste_pct')::numeric, 15)),
      GREATEST(0, COALESCE((p_project->>'vat_pct')::numeric, 8)),
      GREATEST(0, COALESCE((p_project->>'discount_amount')::numeric, 0)),
      GREATEST(0, COALESCE((p_project->>'total_cost_estimate')::numeric, 0)),
      GREATEST(0, COALESCE((p_project->>'total_revenue_before_vat')::numeric, 0)),
      GREATEST(0, COALESCE((p_project->>'total_revenue_after_vat')::numeric, 0)),
      NULLIF(p_project->>'expected_delivery_date', '')::date,
      trim(COALESCE(p_project->>'notes', '')),
      v_profile.id
    )
    RETURNING * INTO v_saved;
  END IF;

  -- Thay thế BOQ nguyên tử trong cùng transaction
  DELETE FROM public.qs_boq_items WHERE project_id = v_saved.id;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    INSERT INTO public.qs_boq_items (
      project_id, sort_order, item_name, category, pet_code, color_name,
      thickness_mm, area_m2, waste_pct, estimated_sheets, unit, quantity,
      unit_cost, unit_price, note
    )
    SELECT
      v_saved.id,
      COALESCE((elem->>'sort_order')::integer, ord::integer - 1),
      trim(COALESCE(elem->>'item_name', 'Hạng mục')),
      COALESCE(NULLIF(elem->>'category', ''), 'PET_PANEL'),
      upper(trim(COALESCE(elem->>'pet_code', ''))),
      trim(COALESCE(elem->>'color_name', '')),
      CASE
        WHEN elem->>'thickness_mm' IS NULL OR elem->>'thickness_mm' = '' THEN 9
        ELSE GREATEST(1, (elem->>'thickness_mm')::integer)
      END,
      GREATEST(0, COALESCE((elem->>'area_m2')::numeric, 0)),
      GREATEST(0, COALESCE((elem->>'waste_pct')::numeric, 0)),
      GREATEST(0, COALESCE((elem->>'estimated_sheets')::integer, 0)),
      COALESCE(NULLIF(trim(elem->>'unit'), ''), 'tấm'),
      GREATEST(0, COALESCE((elem->>'quantity')::numeric, 0)),
      GREATEST(0, COALESCE((elem->>'unit_cost')::numeric, 0)),
      GREATEST(0, COALESCE((elem->>'unit_price')::numeric, 0)),
      trim(COALESCE(elem->>'note', ''))
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE trim(COALESCE(elem->>'item_name', '')) <> '';
  END IF;

  RETURN v_saved;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.save_qs_project_with_boq(uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_qs_project_with_boq(uuid, jsonb, jsonb) TO authenticated;

-- 7. Siết chặt RLS: Chỉ tài khoản đang hoạt động (get_my_role() IS NOT NULL) mới đọc được dữ liệu
-- Đồng thời bảo mật giá vốn / biên lợi nhuận QS khỏi vai trò xưởng (WAREHOUSE, CNC)
DROP POLICY IF EXISTS "profiles_select_auth" ON public.profiles;
CREATE POLICY "profiles_select_auth" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "inventory_select_auth" ON public.warehouse_inventory;
CREATE POLICY "inventory_select_auth" ON public.warehouse_inventory
  FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "inv_tx_select_auth" ON public.inventory_transactions;
CREATE POLICY "inv_tx_select_auth" ON public.inventory_transactions
  FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

DROP POLICY IF EXISTS "orders_select_auth" ON public.production_orders;
CREATE POLICY "orders_select_auth" ON public.production_orders
  FOR SELECT TO authenticated
  USING (public.get_my_role() IS NOT NULL);

-- Cho phép QS sửa/gửi lại các lệnh PENDING_ACCOUNTANT hoặc REJECTED do chính mình tạo
DROP POLICY IF EXISTS "orders_update_manager_editable" ON public.production_orders;
CREATE POLICY "orders_update_manager_editable" ON public.production_orders
  FOR UPDATE TO authenticated
  USING (
    status IN ('PENDING_ACCOUNTANT', 'REJECTED')
    AND (
      public.get_my_role() = 'MANAGER'
      OR (public.get_my_role() = 'QS' AND created_by = auth.uid())
    )
  )
  WITH CHECK (
    status = 'PENDING_ACCOUNTANT'
    AND (
      public.get_my_role() = 'MANAGER'
      OR (public.get_my_role() = 'QS' AND created_by = auth.uid())
    )
  );

-- Bảo mật dữ liệu giá vốn & công nợ QS (chỉ QS, MANAGER, ACCOUNTANT, GM được xem)
DROP POLICY IF EXISTS "qs_projects_select_auth" ON public.qs_projects;
CREATE POLICY "qs_projects_select_auth" ON public.qs_projects
  FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER', 'ACCOUNTANT', 'GM'));

DROP POLICY IF EXISTS "qs_boq_select_auth" ON public.qs_boq_items;
CREATE POLICY "qs_boq_select_auth" ON public.qs_boq_items
  FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER', 'ACCOUNTANT', 'GM'));

DROP POLICY IF EXISTS "qs_payments_select_auth" ON public.qs_payments;
CREATE POLICY "qs_payments_select_auth" ON public.qs_payments
  FOR SELECT TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER', 'ACCOUNTANT', 'GM'));

-- Không cho xóa cứng dự án QS đã vào sản xuất hoặc đã quyết toán
DROP POLICY IF EXISTS "qs_projects_write_qs_manager" ON public.qs_projects;
CREATE POLICY "qs_projects_insert_qs_manager" ON public.qs_projects
  FOR INSERT TO authenticated
  WITH CHECK (public.get_my_role() IN ('QS', 'MANAGER'));

CREATE POLICY "qs_projects_update_qs_manager" ON public.qs_projects
  FOR UPDATE TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER') AND status <> 'SETTLED')
  WITH CHECK (public.get_my_role() IN ('QS', 'MANAGER'));

CREATE POLICY "qs_projects_delete_draft_only" ON public.qs_projects
  FOR DELETE TO authenticated
  USING (public.get_my_role() IN ('QS', 'MANAGER') AND status IN ('DRAFT', 'QUOTED', 'CANCELLED'));

-- Chống giả mạo role trong push_subscriptions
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

-- Chống giả mạo created_by trên production_orders & qs_projects
CREATE OR REPLACE FUNCTION public.normalize_order_fields()
RETURNS trigger AS $$
BEGIN
  NEW.order_code := upper(trim(NEW.order_code));
  NEW.pet_code := upper(trim(NEW.pet_code));
  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE OR REPLACE FUNCTION public.normalize_qs_project()
RETURNS trigger AS $$
BEGIN
  NEW.quote_code := upper(trim(NEW.quote_code));
  IF TG_OP = 'INSERT' AND auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Đồng bộ/xóa push_subscriptions tự động khi đổi vai trò hoặc khóa nhân sự
CREATE OR REPLACE FUNCTION public.sync_push_sub_on_profile_change()
RETURNS trigger AS $$
BEGIN
  IF NEW.is_active = false THEN
    DELETE FROM public.push_subscriptions WHERE user_id = NEW.id;
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    UPDATE public.push_subscriptions SET role = NEW.role, updated_at = now() WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_profiles_sync_push ON public.profiles;
CREATE TRIGGER trg_profiles_sync_push
  AFTER UPDATE OF role, is_active ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_push_sub_on_profile_change();
