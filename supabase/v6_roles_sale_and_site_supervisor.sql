-- ============================================================================
-- CVN OS v6.5 — BỔ SUNG 2 VAI TRÒ MỚI: SALE (Kinh doanh) & SITE_SUPERVISOR (Giám sát thi công)
-- Chạy 1 lần trong Supabase -> SQL Editor -> bấm RUN (An toàn 100%, idempotent).
-- ============================================================================

-- 1. Mở rộng CHECK constraint cột role trên public.profiles
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS', 'SALE', 'SITE_SUPERVISOR'));

-- 2. Mở rộng CHECK constraint cột role trên public.push_subscriptions (nếu bảng tồn tại)
DO $$
DECLARE
  v_con record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'push_subscriptions'
  ) THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.push_subscriptions'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%role%'
    LOOP
      EXECUTE format('ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.push_subscriptions
      ADD CONSTRAINT push_subscriptions_role_check
      CHECK (role IN ('MANAGER', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'GM', 'QS', 'SALE', 'SITE_SUPERVISOR'));
  END IF;
END $$;

-- 3. Cập nhật RLS cho public.project_pipelines: cho phép SALE & SITE_SUPERVISOR thao tác đúng vai trò
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'project_pipelines'
  ) THEN
    DROP POLICY IF EXISTS "pipelines_write_ops" ON public.project_pipelines;
    CREATE POLICY "pipelines_write_ops" ON public.project_pipelines
      FOR INSERT TO authenticated
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.is_active = true
            AND p.role IN ('MANAGER', 'QS', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'SALE', 'SITE_SUPERVISOR')
        )
      );

    DROP POLICY IF EXISTS "pipelines_update_ops" ON public.project_pipelines;
    CREATE POLICY "pipelines_update_ops" ON public.project_pipelines
      FOR UPDATE TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.is_active = true
            AND p.role IN ('MANAGER', 'QS', 'ACCOUNTANT', 'WAREHOUSE', 'CNC', 'SALE', 'SITE_SUPERVISOR')
        )
      );
  END IF;
END $$;

-- 4. Cho phép SITE_SUPERVISOR mượn/trả máy công cụ & vật tư phụ đi công trình
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'workshop_supplies_tools'
  ) THEN
    DROP POLICY IF EXISTS "supplies_tools_update_ops" ON public.workshop_supplies_tools;
    CREATE POLICY "supplies_tools_update_ops" ON public.workshop_supplies_tools
      FOR UPDATE TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.is_active = true
            AND p.role IN ('MANAGER', 'WAREHOUSE', 'ACCOUNTANT', 'CNC', 'QS', 'SITE_SUPERVISOR')
        )
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tool_supply_logs'
  ) THEN
    DROP POLICY IF EXISTS "tool_supply_logs_insert_ops" ON public.tool_supply_logs;
    CREATE POLICY "tool_supply_logs_insert_ops" ON public.tool_supply_logs
      FOR INSERT TO authenticated
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.is_active = true
            AND p.role IN ('MANAGER', 'WAREHOUSE', 'ACCOUNTANT', 'CNC', 'QS', 'SITE_SUPERVISOR')
        )
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- HƯỚNG DẪN TẠO / GÁN TÀI KHOẢN SALE & GIÁM SÁT THI CÔNG:
-- Bước 1: Vào Supabase -> Authentication -> Users -> Add User (nhập email & mật khẩu).
-- Bước 2: Copy User UID rồi chạy lệnh dưới đây (bỏ dấu --):
--
-- INSERT INTO public.profiles (id, full_name, role, is_active)
-- VALUES
--   ('UUID-CUA-SALE', 'Nguyễn Văn Sale', 'SALE', true),
--   ('UUID-CUA-GIAM-SAT', 'Trần Giám Sát Thi Công', 'SITE_SUPERVISOR', true)
-- ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, is_active = true;
-- ============================================================================
