"use client";

import { supabase, clearAuthSessionOnly } from "./supabase";
import { invalidateAuthCache } from "./storage";

/**
 * 인증 관련 헬퍼 함수들
 * Supabase Auth 기반
 *
 * 2026-12-05 수정 — "새로고침/네트워크 오류로 기록까지 사라지던" 문제
 *   · 예전 getCurrentUser()는 어떤 예외에서든 localStorage.clear()를 불렀다.
 *     → 순간적인 네트워크 오류나 3초 타임아웃만 나도 저장해 둔 게임(game:*),
 *       디브리핑(debrief-永:*), 자동 저장 세션까지 전부 사라졌다.
 *   · 이제는 (1) 세션은 로컬에서 먼저 읽고(getSession),
 *     (2) 서버가 명확히 거부한 경우(만료·위조 토큰)에만 인증 키만 정리하며,
 *     (3) 네트워크 오류는 세션을 유지한 채 null을 돌려준다.
 */

// ─── 회원가입 ───
export async function signUp({ email, password, displayName }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName || email.split("@")[0] },
    },
  });
  if (error) throw error;
  invalidateAuthCache();
  return data;
}

// ─── 로그인 ───
export async function signIn({ email, password }) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  // 이전 사용자(또는 게스트)의 userId 캐시가 남아 있으면 새 계정의 저장이
  // 옛 user_id로 나갈 수 있다 → 로그인 직후 즉시 무효화
  invalidateAuthCache();
  return data;
}

// ─── 로그아웃 ───
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  invalidateAuthCache();
  if (error) throw error;
}

/** 서버 호출 없이 이 기기의 세션만 정리 (게임 기록은 보존) */
export async function signOutLocal(reason = "") {
  await clearAuthSessionOnly(reason);
  invalidateAuthCache();
}

// ─── 현재 사용자 조회 ───
// 1) getSession: localStorage 세션을 읽는다(만료 시 자동 refresh). 네트워크 없이도 즉답.
// 2) 세션이 없거나 만료로 의심될 때만 getUser()로 서버 확인.
// 3) 서버가 "토큰이 유효하지 않다"고 답할 때만 인증 키 정리.
// 4) 네트워크 오류·타임아웃은 세션 유지(로그아웃 아님).
export async function getCurrentUser() {
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

    if (!sessionError && sessionData?.session?.user) {
      return sessionData.session.user;
    }

    // 로컬 세션이 없다 → 서버에 물어볼 것도 없다(로그아웃 상태)
    if (!sessionError) return null;

    const msg = (sessionError.message || "").toLowerCase();
    const fatal =
      msg.includes("invalid refresh token") ||
      msg.includes("refresh token not found") ||
      msg.includes("invalid jwt") ||
      sessionError.status === 400 ||
      sessionError.status === 401;

    if (fatal) {
      console.warn("토큰 만료 감지, 인증 세션만 정리:", sessionError.message);
      await clearAuthSessionOnly("getCurrentUser 토큰 거부");
      return null;
    }

    console.warn("세션 확인 실패(세션 유지):", sessionError.message);
    return null;
  } catch (e) {
    // 네트워크/타임아웃 예외 — 기록·세션을 절대 지우지 않는다
    console.error("getCurrentUser 실패(세션 유지):", e?.message || e);
    return null;
  }
}

// ─── 현재 사용자가 Admin인지 확인 ───
export async function isAdmin(userId) {
  if (!userId) return false;
  const { data, error } = await supabase
    .from("admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Admin check error:", error);
    return false;
  }
  return !!data;
}

// ─── 인증 상태 변화 감지 (구독) ───
export function onAuthStateChange(callback) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange(
    (event, session) => {
      callback(event, session);
    }
  );
  return subscription;
}

// ─── 비밀번호 재설정 메일 발송 ───
export async function sendPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
  });
  if (error) throw error;
  // 메일 링크로 돌아오면 URL(#type=recovery)만으로 모달이 뜬다 — 인앱 브라우저·다른 기기에서도 동작.
  // (예전 버전은 localStorage에 표시를 남겼지만, 메일을 연 브라우저에는 그 표시가 없어서 쓰지 않는다)
  try {
    if (typeof window !== "undefined") {
      // 예전 흔적이 남아 있으면 정리
      localStorage.removeItem("cashflow:pwRecovery");
    }
  } catch { /* ignore */ }
}

// ─── 사용자 표시 이름 가져오기 ───
export function getDisplayName(user) {
  if (!user) return "게스트";
  return user.user_metadata?.display_name || user.email?.split("@")[0] || "사용자";
}
