import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/lib/types";

export interface AuthGuardSuccess {
  ok: true;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  userId: string;
  profile: Profile;
}

export interface AuthGuardFailure {
  ok: false;
  response: NextResponse;
}

export async function requireActiveProfile(
  allowedRoles?: UserRole[],
  forbiddenMessage = "Bạn không có quyền thực hiện thao tác này."
): Promise<AuthGuardSuccess | AuthGuardFailure> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 }),
    };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profile) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Tài khoản chưa được cấp hồ sơ nhân sự." },
        { status: 403 }
      ),
    };
  }

  const typed = profile as Profile;
  if (!typed.is_active) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Tài khoản đang bị tạm khóa." },
        { status: 403 }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(typed.role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: forbiddenMessage }, { status: 403 }),
    };
  }

  return {
    ok: true,
    supabase,
    userId: user.id,
    profile: typed,
  };
}
