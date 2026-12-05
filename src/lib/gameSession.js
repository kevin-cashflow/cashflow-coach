"use client";

import { supabase } from "./supabase";

/**
 * 🎮 진행 중 게임 자동 저장/복구 (Phase B Day 3 — v3)
 *
 * v3 변경 (2026-12-05)
 *  - 🔑 로컬 키를 사용자별로 분리 (`cashflow_game_session:<userId>`)
 *        → 한 브라우저에서 A로 플레이하다 로그아웃하고 B로 로그인해도
 *          A의 진행 중 게임이 B 화면에 "이어하기"로 뜨지 않는다.
 *        → 예전 키(`cashflow_game_session`)는 읽기만 하고 새 키로 옮긴다.
 *  - 💾 5초 디바운스 중에도 로그아웃·페이지 이탈·백그라운드 전환에서 즉시 flush
 *        → 마지막 턴이 서버에 못 올라가고 사라지는 경우 방지.
 *  - 🧹 사용자 전환 시 대기 중인 저장을 취소하고, 이전 사용자 user_id로
 *        새 사용자의 상태가 덮어써지지 않게 한다.
 *
 * 이중 백업 구조:
 * 1. localStorage: 즉시 저장, 오프라인에서도 작동
 * 2. Supabase game_sessions: 영구 백업, 기기 간 동기화
 *
 * 매 턴 종료 시 saveGameSession 호출
 * 게임 시작 시 loadGameSession 호출
 * 게임 완료 시 deleteGameSession 호출
 */

const LEGACY_LOCAL_KEY = "cashflow_game_session";
const LOCAL_KEY_PREFIX = "cashflow_game_session";
const DEBOUNCE_MS = 5000;          // 🆕 2초 → 5초 (Pooler 락 빈도 감소)
const SB_WRITE_TIMEOUT = 12000;    // Supabase 쓰기 타임아웃
const SB_READ_TIMEOUT = 8000;      // Supabase 읽기 타임아웃

let supabaseDebounceTimer = null;
let lastSupabaseState = null;
// 디바운스 대기 중인 저장 내용 — flush 시 그대로 사용
let pendingSave = null;

// ─── 키 ───
export function localSessionKey(userId) {
  return `${LOCAL_KEY_PREFIX}:${userId || "anon"}`;
}

// ─── 타임아웃 헬퍼 ───
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} 타임아웃 (${ms}ms)`)), ms)),
  ]);
}

// ─── 로컬 저장 (즉시) ───
function saveToLocal(userId, gameState) {
  try {
    const data = {
      ...gameState,
      savedAt: Date.now(),
    };
    localStorage.setItem(localSessionKey(userId), JSON.stringify(data));
    return true;
  } catch (e) {
    console.warn("[gameSession] localStorage 저장 실패:", e);
    return false;
  }
}

// ─── 로컬에서 불러오기 ───
// userId를 주면 그 사용자의 키만 본다. (예전 통합 키는 같은 사용자일 때만 승계)
export function loadFromLocal(userId) {
  try {
    const raw = localStorage.getItem(localSessionKey(userId));
    if (raw) return JSON.parse(raw);

    // 레거시 키 승계 — user_id가 비었거나 같은 사용자일 때만
    const legacy = localStorage.getItem(LEGACY_LOCAL_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      const owner = parsed?.user_id || parsed?.user?.id || null;
      if (!owner || !userId || owner === userId) {
        // 새 키로 옮겨 두고 레거시는 지운다 (다음 사용자에게 새지 않게)
        try {
          localStorage.setItem(localSessionKey(userId || owner), legacy);
          localStorage.removeItem(LEGACY_LOCAL_KEY);
        } catch {}
        return parsed;
      }
    }
    return null;
  } catch (e) {
    console.warn("[gameSession] localStorage 로드 실패:", e);
    return null;
  }
}

// ─── 로컬 정리 ───
export function clearLocal(userId) {
  try {
    localStorage.removeItem(localSessionKey(userId));
    // 레거시 키도 같은 사용자 것이면 정리
    const legacy = localStorage.getItem(LEGACY_LOCAL_KEY);
    if (legacy) {
      try {
        const parsed = JSON.parse(legacy);
        const owner = parsed?.user_id || null;
        if (!owner || !userId || owner === userId) {
          localStorage.removeItem(LEGACY_LOCAL_KEY);
        }
      } catch {
        localStorage.removeItem(LEGACY_LOCAL_KEY);
      }
    }
  } catch {}
}

function cancelDebounce() {
  if (supabaseDebounceTimer) {
    clearTimeout(supabaseDebounceTimer);
    supabaseDebounceTimer = null;
  }
}

// ─── Supabase 저장 (디바운스 + 타임아웃) ───
async function saveToSupabaseDebounced(userId, sessionId, gameState, metadata) {
  cancelDebounce();

  // 대기 중인 저장 내용을 남겨 둔다 — 로그아웃/이탈 시 그대로 flush
  pendingSave = { userId, sessionId, gameState, metadata };

  supabaseDebounceTimer = setTimeout(async () => {
    const payload = pendingSave;
    pendingSave = null;
    if (!payload) return;
    try {
      const { error } = await withTimeout(
        supabase
          .from("game_sessions")
          .upsert({
            user_id: payload.userId,
            session_id: payload.sessionId,
            game_state: payload.gameState,
            is_contest: payload.metadata.isContest || false,
            job: payload.metadata.job || null,
            turn_count: payload.metadata.turnCount || 0,
            last_updated: new Date().toISOString(),
          }),
        SB_WRITE_TIMEOUT,
        "game_sessions.upsert"
      );

      if (error) {
        console.warn("[gameSession] Supabase 저장 실패:", error.message);
      } else {
        lastSupabaseState = payload.gameState;
      }
    } catch (e) {
      console.warn("[gameSession] Supabase 저장 타임아웃/예외:", e?.message);
    }
  }, DEBOUNCE_MS);
}

// ─── Supabase 즉시 저장 (디바운스 우회 + 타임아웃) ───
async function saveToSupabaseImmediate(userId, sessionId, gameState, metadata) {
  cancelDebounce();
  pendingSave = null;

  try {
    const { error } = await withTimeout(
      supabase
        .from("game_sessions")
        .upsert({
          user_id: userId,
          session_id: sessionId,
          game_state: gameState,
          is_contest: metadata.isContest || false,
          job: metadata.job || null,
          turn_count: metadata.turnCount || 0,
          last_updated: new Date().toISOString(),
        }),
      SB_WRITE_TIMEOUT,
      "game_sessions.upsert.immediate"
    );

    if (error) {
      console.warn("[gameSession] Supabase 즉시 저장 실패:", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[gameSession] Supabase 즉시 저장 타임아웃/예외:", e?.message);
    return false;
  }
}

// ─── 공개 API: 자동 저장 ───
export async function saveGameSession(userId, sessionId, gameState, metadata = {}) {
  // 1. 로컬 즉시 저장 (항상 성공)
  const localOk = saveToLocal(userId, {
    session_id: sessionId,
    user_id: userId,
    game_state: gameState,
    ...metadata,
  });

  // 2. Supabase 디바운스 저장 (로그인되어 있을 때만)
  if (userId) {
    saveToSupabaseDebounced(userId, sessionId, gameState, metadata);
  }

  return localOk;
}

// ─── 공개 API: 즉시 flush (로그아웃·페이지 이탈·게임 종료 직전) ───
// 디바운스 대기 중이던 마지막 상태를 로컬(동기) + Supabase(가능하면)에 확정한다.
export async function flushGameSession({ supabase: toSupabase = true } = {}) {
  const pending = pendingSave;
  cancelDebounce();
  pendingSave = null;
  if (!pending) return true;

  // 로컬은 동기라 이탈 중에도 반드시 남는다
  saveToLocal(pending.userId, {
    session_id: pending.sessionId,
    user_id: pending.userId,
    game_state: pending.gameState,
    ...pending.metadata,
  });

  if (toSupabase && pending.userId) {
    return await saveToSupabaseImmediate(
      pending.userId,
      pending.sessionId,
      pending.gameState,
      pending.metadata
    );
  }
  return true;
}

/** 저장 대기 중인 내용이 있는지 */
export function hasPendingSave() {
  return !!pendingSave;
}

// ─── 공개 API: Supabase 강제 저장 (페이지 나갈 때 등) ───
export async function saveGameSessionImmediate(userId, sessionId, gameState, metadata = {}) {
  saveToLocal(userId, {
    session_id: sessionId,
    user_id: userId,
    game_state: gameState,
    ...metadata,
  });

  if (userId) {
    return await saveToSupabaseImmediate(userId, sessionId, gameState, metadata);
  }
  return true;
}

// ─── 공개 API: 게임 세션 불러오기 ───
export async function loadGameSession(userId) {
  // 1. 로컬 먼저 시도 (빠름, 동기)
  const local = loadFromLocal(userId);

  // 2. 로컬이 있으면 즉시 반환 (Supabase는 백그라운드로만)
  //    로컬 저장이 실시간이니 대부분 최신 상태
  if (local) {
    // 백그라운드로 Supabase 확인 (결과 안 기다림, 혹시 다른 기기 업데이트 있으면 다음에 반영)
    if (userId) {
      withTimeout(
        supabase
          .from("game_sessions")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle(),
        SB_READ_TIMEOUT,
        "game_sessions.select.bg"
      )
        .then((res) => {
          const data = res?.data;
          if (data && data.last_updated) {
            const remoteTime = new Date(data.last_updated).getTime();
            const localTime = local.savedAt || 0;
            if (remoteTime > localTime) {
              console.log("[gameSession] Supabase가 더 최신 - 다음 로드 시 반영");
            }
          }
        })
        .catch(() => {});
    }
    return local;
  }

  // 3. 로컬이 없을 때만 Supabase 시도
  if (userId) {
    try {
      const { data } = await withTimeout(
        supabase
          .from("game_sessions")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle(),
        SB_READ_TIMEOUT,
        "game_sessions.select"
      );
      if (data) {
        // 서버 세션도 로컬에 캐시해 두면 다음 새로고침이 빨라진다
        if (data.game_state) {
          saveToLocal(userId, {
            session_id: data.session_id,
            user_id: data.user_id,
            game_state: data.game_state,
            isContest: data.is_contest,
            job: data.job,
            turnCount: data.turn_count,
          });
        }
        return data;
      }
    } catch (e) {
      console.warn("[gameSession] Supabase 로드 실패:", e?.message);
    }
  }

  return null;
}

// ─── 공개 API: 세션 삭제 ───
//
// localStorage는 동기 즉시 삭제 (절대 실패 안 함).
// Supabase 삭제는 백그라운드로 fire-and-forget — 실패해도 다음 게임 시작 시
// upsert로 덮어쓰니 무방. await로 호출자 차단하지 않음.
export async function deleteGameSession(userId) {
  cancelDebounce();
  pendingSave = null;
  clearLocal(userId);

  if (userId) {
    // 백그라운드로 던지기 — 실패/타임아웃이 나도 호출자 영향 없음
    (async () => {
      try {
        await withTimeout(
          supabase
            .from("game_sessions")
            .delete()
            .eq("user_id", userId),
          SB_WRITE_TIMEOUT,
          "game_sessions.delete"
        );
      } catch (e) {
        console.warn("[gameSession] Supabase 삭제 실패 (무시):", e?.message);
      }
    })();
  }
}

// ─── 공개 API: 세션 존재 여부 체크 (빠름) ───
export async function hasGameSession(userId) {
  // 로컬에 있으면 true
  if (loadFromLocal(userId)) return true;

  // Supabase 확인 (타임아웃 보호)
  if (userId) {
    try {
      const { data } = await withTimeout(
        supabase
          .from("game_sessions")
          .select("user_id")
          .eq("user_id", userId)
          .maybeSingle(),
        SB_READ_TIMEOUT,
        "game_sessions.has"
      );
      return !!data;
    } catch {
      return false;
    }
  }

  return false;
}

// ═══════════════════════════════════════════════════════════
// 페이지 이탈·백그라운드 전환 시 즉시 flush
// 5초 디바운스 안에 새로고침/앱 전환/로그아웃하면 마지막 턴이 사라지던 문제 방지
// ═══════════════════════════════════════════════════════════
if (typeof window !== "undefined" && !window.__cf_game_session_flush_bound__) {
  window.__cf_game_session_flush_bound__ = true;

  const flushLocalOnly = () => {
    // 이탈 중에는 네트워크를 기다릴 수 없으니 로컬만 확정 (동기)
    flushGameSession({ supabase: false });
  };

  window.addEventListener("pagehide", flushLocalOnly);
  window.addEventListener("beforeunload", flushLocalOnly);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      // 백그라운드로 들어갈 때는 서버까지 시도 (iOS는 곧 타이머를 멈춘다)
      flushGameSession({ supabase: true });
    }
  });
}
