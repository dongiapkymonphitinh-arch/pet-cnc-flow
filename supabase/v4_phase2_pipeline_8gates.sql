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


GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_pipelines TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
