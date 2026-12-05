"use client";

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// ═══════════════════════════════════════════════════════════
// 재설정 링크 감지 (supabase 클라이언트보다 먼저 실행)
//
// implicit 흐름의 재설정 링크는 토큰이 URL 해시로 들어온다:
//   https://…/#access_token=…&refresh_token=…&type=recovery
// 그런데 supabase-js는 초기화 과정에서 이 해시를 곧바로 지워 버리기 때문에,
// 화면(React)이 뜬 뒤에 읽으면 이미 늦다. 그래서 클라이언트를 만들기 전에
// "어떤 링크로 들어왔는지"를 동기적으로 읽어 두고, sessionStorage에 남겨
// 새로고침해도 유지되게 한다.
// (인앱 브라우저는 메일을 요청한 브라우저의 localStorage 플래그가 없다 → URL만이 단서)
// ═══════════════════════════════════════════════════════════
export const AUTH_LINK_STORAGE_KEY = "cashflow:authLink";
const AUTH_LINK_TTL_MS = 60 * 60 * 1000; // 1시간

function readAuthLinkFromLocation() {
  if (typeof window === "undefined") return null;
  try {
    const hash = new URLSearchParams((window.location.hash || "").replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search || "");

    const errorDescription =
      hash.get("error_description") || query.get("error_description");
    const errorCode = hash.get("error_code") || query.get("error_code");
    if (errorDescription || errorCode) {
      return { kind: "error", message: errorDescription || "", at: Date.now() };
    }

    const type = hash.get("type") || query.get("type");
    if (type === "recovery" && hash.get("access_token")) {
      return { kind: "recovery", at: Date.now() };
    }
    // 예전 PKCE 방식 링크(?code=…) — 세션 교환은 같은 브라우저에서만 가능하다.
    if (query.get("code")) {
      return { kind: "pkce", at: Date.now() };
    }
  } catch {
    /* ignore */
  }
  return null;
}

const initialAuthLink = readAuthLinkFromLocation();

if (initialAuthLink) {
  try {
    sessionStorage.setItem(AUTH_LINK_STORAGE_KEY, JSON.stringify(initialAuthLink));
  } catch {
    /* ignore */
  }
}

/**
 * 재설정 링크로 들어온 흔적을 돌려준다. 없으면 null.
 * @returns {{kind: "recovery"|"pkce"|"error", message?: string, at: number} | null}
 */
export function readAuthLinkIntent() {
  if (typeof window === "undefined") return null;
  const isFresh = (v) =>
    v && typeof v.at === "number" && Date.now() - v.at < AUTH_LINK_TTL_MS;

  if (isFresh(initialAuthLink)) return initialAuthLink;

  try {
    const raw = sessionStorage.getItem(AUTH_LINK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isFresh(parsed)) return parsed;
      sessionStorage.removeItem(AUTH_LINK_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** 재설정 링크 흔적을 지운다. (모달 닫기/완료 시) */
export function clearAuthLinkIntent() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(AUTH_LINK_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Supabase 클라이언트 (Phase B Day 3 - v4)
 *
 * v5 (2026-12) — flowType을 implicit으로 전환해 재설정 링크를 어떤 브라우저/기기에서도 열 수 있게 함
 * v6 (2026-12-05) — "새로고침하면 로그아웃" 근본 수정
 *   · 원인: 앱 시작 시 getUser()를 3초 타임아웃으로 재촉하고, 실패/타임아웃이면
 *     localStorage의 인증 키를 지운 뒤 새로고침했다. 네트워크가 느리거나 콜드 스타트면
 *     멀쩡한 세션이 매번 지워졌다. (게다가 auth.js의 getCurrentUser는 localStorage.clear()까지 했다.)
 *   · 수정: 시작 시에는 로컬 세션만 본다(getSession). 네가 실제로 거부당했을 때(만료·위조)만
 *     signOut({ scope: "local" })로 인증 키만 정리한다. 게임 기록 키(game:*, debrief:*)는 절대 건드리지 않는다.
 *   · 백그라운드 타이머/포커스마다 refreshSession을 두들기던 로직 제거 — autoRefreshToken에 맡기고
 *     탭이 다시 보일 때만 startAutoRefresh + getSession으로 조용히 확인한다(락 경합 방지).
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    storageKey: "cashflow-auth",
    // implicit: 재설정 메일 링크의 토큰이 URL 해시로 돌아온다.
    // pkce는 메일을 요청한 바로 그 브라우저(localStorage의 code_verifier)에서만
    // 링크가 열려서, 네이버 메일 인앱 브라우저·다른 기기에서는 실패했다.
    flowType: "implicit",
  },
});

// ─── 공용 유틸 ───

/** 인증 관련 localStorage 키인지 (게임 기록 키는 절대 포함되지 않는다) */
export function isAuthStorageKey(key) {
  if (!key) return false;
  return (
    key === "cashflow-auth" ||
    key.startsWith("cashflow-auth") ||
    key.startsWith("sb-") ||
    key.includes("supabase") ||
    key.includes("-auth-token")
  );
}

/**
 * 인증 세션만 정리한다. (게임·디브리핑 기록은 보존)
 *
 * supabase-js의 내부 상태와 이벤트까지 함께 맞추기 위해 signOut({ scope: "local" })을 먼저 쓴다.
 * - 서버 호출 없음 → 네트워크 문제로 세션이 지워지는 일이 없다.
 * - SIGNED_OUT 이벤트가 발생해 storage.js 캐시·UI가 즉시 로그아웃 상태로 바뀐다.
 */
export async function clearAuthSessionOnly(reason = "") {
  if (typeof window === "undefined") return;
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch (e) {
    console.warn("[supabase] 로컬 세션 정리 실패:", e?.message);
  }
  // 잔여 인증 키만 한 번 더 청소 (다른 사용자의 옛 키 등)
  try {
    const keys = Object.keys(localStorage);
    keys.filter(isAuthStorageKey).forEach((key) => localStorage.removeItem(key));
  } catch (e) {
    console.warn("[supabase] 인증 키 정리 실패:", e?.message);
  }
  try {
    sessionStorage.removeItem(AUTH_LINK_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  console.log(`[supabase] 인증 세션 정리 완료${reason ? ` (${reason})` : ""}`);
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} 타임아웃 (${ms}ms)`)), ms)
    ),
  ]);
}

// ─── 브라우저 환경에서만 실행 ───
if (typeof window !== "undefined") {
  let sessionChecked = false;

  // ═══════════════════════════════════════════
  // 앱 시작 세션 확인 — 읽기만 한다 (지우지 않는다)
  //
  // getSession은 localStorage의 세션을 읽고, 만료됐으면 refresh를 시도한다.
  // 네트워크가 느리면 refresh가 늦어질 뿐이므로 여기서 기다리지 않고,
  // 실패는 supabase-js의 자동 갱신·SIGNED_OUT 이벤트에 맡긴다.
  // ═══════════════════════════════════════════
  const checkSessionOnStartup = async () => {
    if (sessionChecked) return;
    sessionChecked = true;

    const hasAuthData = Object.keys(localStorage).some(isAuthStorageKey);
    if (!hasAuthData) return; // 로그아웃 상태 — 확인할 것 없음

    try {
      const { data, error } = await withTimeout(
        supabase.auth.getSession(),
        8000,
        "getSession 초기확인"
      );
      if (error) {
        // 만료·손상이 명확할 때만 정리 (네트워크 오류는 건드리지 않는다)
        const msg = (error.message || "").toLowerCase();
        const fatal =
          msg.includes("invalid refresh token") ||
          msg.includes("refresh token not found") ||
          msg.includes("invalid jwt");
        if (fatal) {
          await clearAuthSessionOnly("시작 시 토큰 거부");
        } else {
          console.warn("[supabase] 시작 세션 확인 실패(세션 유지):", error.message);
        }
        return;
      }
      if (data?.session?.user) {
        console.log("[supabase] 세션 확인:", data.session.user.email);
      }
    } catch (e) {
      // 타임아웃 = 느린 네트워크일 뿐 → 세션을 지우지 않는다
      console.warn("[supabase] 시작 세션 확인 지연(세션 유지):", e?.message);
    }
  };

  checkSessionOnStartup();

  // ═══════════════════════════════════════════
  // 탭 복귀 시 자동 갱신 재개 (iOS Safari는 백그라운드에서 타이머가 멈춘다)
  // ═══════════════════════════════════════════
  const onVisibilityChange = () => {
    try {
      if (document.visibilityState === "visible") {
        supabase.auth.startAutoRefresh?.();
        supabase.auth.getSession?.().catch(() => {});
      } else {
        supabase.auth.stopAutoRefresh?.();
      }
    } catch {
      /* ignore */
    }
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
}
