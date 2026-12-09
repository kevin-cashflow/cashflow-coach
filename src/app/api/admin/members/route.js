import { authenticateAdmin } from "@/lib/apiAuth";

/**
 * GET /api/admin/members
 *
 * 관리자 전용 회원 명부.
 *
 * 2026-12 보안 정리:
 * - 예전에는 프런트가 supabase.from("admin_members") 로 뷰를 직접 읽었다.
 *   그 뷰는 auth.users 를 그대로 조회해서 anon 키로도 이메일·전화번호·실명이
 *   노출됐다(Supabase Security Advisor Critical).
 * - 지금은 뷰에 anon·authenticated 권한이 없고(REVOKE ALL), 이 라우트가
 *   Bearer 토큰 → auth.getUser() → admins 테이블 확인 후 service_role 로만 읽는다.
 *
 * Headers: Authorization: Bearer <supabase access_token>
 *
 * 응답: { success: true, members: [...], source: "private" | "public" }
 */

// 뷰가 private 스키마로 옮겨지기 전/후 모두 동작하도록 두 스키마를 차례로 시도한다.
async function readMemberView(supabaseAdmin) {
  let lastError = null;
  for (const schema of ["private", "public"]) {
    const { data, error } = await supabaseAdmin
      .schema(schema)
      .from("admin_members")
      .select("*")
      .limit(500);
    if (!error) return { members: data || [], schema };
    lastError = error;
  }
  throw lastError || new Error("회원 명부 조회 실패");
}

export async function GET(request) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return Response.json(
        { success: false, error: "SUPABASE_SERVICE_ROLE_KEY 환경 변수가 필요합니다." },
        { status: 500 }
      );
    }

    // ─── 인증 + 관리자 권한 (토큰 기준) ───
    const auth = await authenticateAdmin(request);
    if (auth.error) return auth.error;
    const { supabaseAdmin } = auth;

    const { members, schema } = await readMemberView(supabaseAdmin);

    return Response.json({ success: true, members, source: schema }, { status: 200 });
  } catch (e) {
    console.error("[admin/members] 조회 실패:", e);
    return Response.json(
      { success: false, error: "회원 명부 조회 실패: " + (e?.message || "서버 오류") },
      { status: 500 }
    );
  }
}
