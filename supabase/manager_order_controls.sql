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
