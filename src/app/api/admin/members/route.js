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
 * - 지금은 그 뷰가 없고, DB 의 SECURITY DEFINER 함수 admin_members_list() 는
 *   service_role 만 실행할 수 있다(anon·authenticated 는 401).
 *   이 라우트가 Bearer 토큰 → auth.getUser() → admins 테이블 확인 후 대신 호출한다.
 *
 * Headers: Authorization: Bearer <supabase access_token>
 *
 * 응답: { success: true, members: [...] }
 */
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

    const { data, error } = await supabaseAdmin.rpc("admin_members_list");

    if (error) {
      console.error("[admin/members] 조회 실패:", error);
      return Response.json(
        { success: false, error: "회원 명부 조회 실패: " + error.message },
        { status: 500 }
      );
    }

    return Response.json({ success: true, members: data || [] }, { status: 200 });
  } catch (e) {
    console.error("[admin/members] 예외:", e);
    return Response.json(
      { success: false, error: e.message || "서버 오류" },
      { status: 500 }
    );
  }
}
