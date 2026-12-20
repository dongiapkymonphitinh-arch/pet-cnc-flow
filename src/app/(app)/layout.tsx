import React from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { WorkspaceProvider } from "@/components/providers/WorkspaceProvider";
import { AppShell } from "@/components/layout/AppShell";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSupabaseConfigured()) {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full rounded-2xl bg-white border border-rose-200 p-6 shadow-xl space-y-4">
          <h1 className="text-xl font-extrabold text-rose-700">
            Lỗi truy vấn phân quyền trên Supabase
          </h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            Hệ thống không đọc được bảng <code>public.profiles</code> cho tài khoản{" "}
            <span className="font-semibold text-slate-900">{user.email}</span>:
          </p>
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-mono text-rose-800">
            {profileError.message}
          </div>
          <p className="text-xs text-slate-600">
            Nếu lỗi là <code>permission denied for table profiles</code>, hãy chạy lệnh cấp quyền{" "}
            <code>GRANT SELECT ON public.profiles TO authenticated;</code> trong Supabase SQL Editor rồi tải lại trang (F5).
          </p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
          <h1 className="text-xl font-extrabold text-rose-700">
            Tài khoản chưa được cấp vai trò trong xưởng
          </h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            Bạn đã đăng nhập thành công với email{" "}
            <span className="font-semibold text-slate-900">{user.email}</span> (User ID:{" "}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs">{user.id}</code>),
            nhưng chưa có bản ghi trong bảng <code>public.profiles</code>.
          </p>
          <div className="rounded-xl bg-slate-900 text-slate-100 p-3.5 text-xs font-mono overflow-x-auto">
            {`INSERT INTO public.profiles (id, full_name, role)\nVALUES ('${user.id}', 'Họ Tên Nhân Sự', 'MANAGER');`}
          </div>
          <p className="text-xs text-slate-500">
            Các giá trị <code>role</code> hợp lệ: <code>MANAGER</code>,{" "}
            <code>QS</code>, <code>ACCOUNTANT</code>, <code>WAREHOUSE</code>,{" "}
            <code>CNC</code>, <code>GM</code>. Sau khi chạy SQL trên Supabase, hãy tải lại trang (F5).
          </p>
          <form action="/login" method="get">
            <button
              type="submit"
              className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-sm font-semibold hover:bg-slate-800"
            >
              Quay lại trang đăng nhập
            </button>
          </form>
        </div>
      </div>
    );
  }

  const typedProfile = profile as Profile;

  if (!typedProfile.is_active) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-white border border-rose-200 p-6 shadow-sm space-y-4">
          <h1 className="text-lg font-bold text-rose-700">Tài khoản đang bị tạm khóa</h1>
          <p className="text-sm text-slate-600">
            Vui lòng liên hệ Quản lý hoặc Quản trị viên hệ thống để kích hoạt lại hồ sơ{" "}
            <strong>{typedProfile.full_name}</strong>.
          </p>
          <a
            href="/login"
            className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Quay lại trang đăng nhập
          </a>
        </div>
      </div>
    );
  }

  return (
    <WorkspaceProvider initialProfile={typedProfile}>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
