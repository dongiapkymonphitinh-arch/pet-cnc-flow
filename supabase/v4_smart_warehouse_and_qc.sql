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
