"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function LoginPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configured) {
      setError(
        "Chưa cấu hình NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_ANON_KEY trong .env.local."
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        if (signInError.message.toLowerCase().includes("invalid login")) {
          setError("Email hoặc mật khẩu không đúng. Vui lòng kiểm tra lại.");
        } else {
          setError(signInError.message);
        }
        return;
      }

      router.push("/");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Đăng nhập thất bại, vui lòng thử lại."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5 animate-fade-in">
        {/* CVN Brand Header */}
        <div className="text-center text-white space-y-2.5">
          <div className="inline-flex items-center gap-3 rounded-2xl bg-white/5 border border-white/10 px-4 py-2.5 backdrop-blur">
            <div className="h-11 w-11 rounded-xl bg-amber-400 text-slate-950 font-black text-base tracking-tight flex items-center justify-center shadow-md">
              CVN
            </div>
            <div className="text-left">
              <div className="text-lg font-extrabold tracking-tight leading-none">
                PET-CNC Flow
              </div>
              <div className="text-xs font-semibold text-amber-300 mt-1">
                CVN Acoustics • Điều phối sản xuất số
              </div>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-slate-400">
            Hệ thống lệnh sản xuất không giấy tờ, tự động trừ kho & trợ lý AI
          </p>
        </div>

        {/* Missing Env Banner */}
        {!configured && (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-500/15 p-4 text-amber-100 text-xs space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-amber-200 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Chưa kết nối Supabase
            </div>
            <p className="leading-relaxed">
              Vui lòng tạo file{" "}
              <code className="bg-black/30 px-1.5 py-0.5 rounded">.env.local</code>{" "}
              từ{" "}
              <code className="bg-black/30 px-1.5 py-0.5 rounded">.env.example</code>{" "}
              và điền <code>NEXT_PUBLIC_SUPABASE_URL</code> +{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
            </p>
          </div>
        )}

        {/* Login Card */}
        <div className="rounded-2xl bg-white p-6 sm:p-7 shadow-2xl border border-slate-200">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                Email nhân sự
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ten@petcnc.vn"
                  className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 pl-10 pr-11 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="touch-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-3.5 text-sm sm:text-base font-bold text-white shadow-md hover:bg-blue-600 disabled:opacity-60 transition-colors"
            >
              <LogIn className="h-5 w-5" />
              {loading ? "Đang xác thực..." : "Đăng nhập hệ thống"}
            </button>
          </form>

          {/* Role Overview */}
          <div className="mt-6 pt-5 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Phân quyền tự động theo 5 vai trò
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
              <span className="px-2 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-100">
                Quản lý / Kỹ thuật
              </span>
              <span className="px-2 py-1 rounded-md bg-violet-50 text-violet-700 border border-violet-100">
                Kế toán
              </span>
              <span className="px-2 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-100">
                Thủ kho
              </span>
              <span className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100">
                Vận hành CNC
              </span>
              <span className="px-2 py-1 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                Ban Giám Đốc
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
