"use client";

import { useState, useRef, useEffect, useMemo, useCallback, memo } from "react";
import "@/lib/storage";
import { supabase, readAuthLinkIntent } from "@/lib/supabase";
import { signOut, signOutLocal, getCurrentUser, isAdmin, getDisplayName } from "@/lib/auth";
import { deletePlayer as deletePlayerFromDB } from "@/lib/storage";
import AuthScreen from "./AuthScreen";
import PasswordRecoveryModal from "./PasswordRecoveryModal";
import GatePasswordDialog from "./GatePasswordDialog";
import ActionConfirmDialog from "./ActionConfirmDialog";
import RpgOpening from "./RpgOpening";
import DebriefUnlockModal from "./DebriefUnlockModal";
import TierBadge, { TierProgressCard } from "./TierBadge";
import TierUpModal from "./TierUpModal";
import { calculateTier, checkTierUp, getTierByCount } from "@/lib/tier";
import { stockMetaFromText, storyOnlyText } from "@/lib/cardMeta";
import { startDebriefJob, useDebriefJob, subscribeDebriefJobs, listDebriefJobs } from "@/lib/debriefJobs";
import { DEBRIEF_START_AGE } from "@/lib/debriefAge";
import MyHistoryTab from "./MyHistoryTab";
import RankingTab from "./RankingTab";
import AdminPanel from "./AdminPanel";
import ProfileTab from "./ProfileTab";
import CoachBadge from "./CoachBadge";
import { Illustration, BrandMark } from "./Illustration";
import { Doodle, DoodleText, DiceFace, CellDoodle, INK, stripEmoji } from "./Drawings";
import { CardPicker } from "./CardPicker";
import { JOBS } from "@/lib/jobFinance";
import { PersonaTrajectoryCard } from "./PersonaQuadrant";
import { computeTrajectory, summarizeTrajectory, gamesFromLocalStorage } from "@/lib/personaTrajectory";
import { mergeDebriefData } from "@/lib/gameDedupe";
import { saveEternalDebrief } from "./eternalStorage";
import { 
  saveGameSession, 
  saveGameSessionImmediate,
  loadGameSession, 
  loadFromLocal as loadLocalGameSession,
  flushGameSession,
  deleteGameSession,
  hasGameSession,
  clearLocal as clearLocalGameSession,
} from "@/lib/gameSession";
import {
  SCHEMA_VERSION,
  computeGameState,
  isLegacyTurnLog,
  getAssetUnits,
  createBuyTurn,
  createSellStockTurn,
  createMarketSellTurn,
  createDoodadTurn,
  createPaydayTurn,
  createPaydayPassTurn,
  createCharityTurn,
  createBabyTurn,
  createDownsizedTurn,
  createStockSellTurn,
  createExtraSplitTurn,
  createExtraWipeTurn,
  createExtraBuyTurn,
  createExtraLoanTurn,
  createExtraCashTurn,
  createDebtRepayTurn,
} from "@/lib/gameStateEngine";

// ═══════════════════════════════════════════════════
// 🆕 (2026-05) [PERF-1] 프로덕션 console.log 무력화
// ═══════════════════════════════════════════════════
//
// 목적: 프로덕션 빌드에서 console.log 호출 비용 제거
//   - 83개의 console.log가 매 호출마다 인자 직렬화 비용 발생
//   - 특히 JSON.stringify가 포함된 로그는 대용량 객체 직렬화로 큰 비용
//   - 개발 환경(npm run dev)에서는 그대로 작동 → 디버깅 영향 없음
//   - console.warn, console.error는 운영 모니터링용으로 유지
//
// 적용 시점: 모듈 로드 시 1회 (브라우저에서만)
// 영향 범위: 이 모듈이 로드되는 시점부터 전역 console.log 차단
//           (다른 파일의 console.log도 함께 차단됨 — 의도된 동작)
if (typeof window !== "undefined" && process.env.NODE_ENV === "production") {
  // eslint-disable-next-line no-console
  console.log = () => {};
}

// ═══════════════════════════════════════════════════
// 🆕 (2025-05) 백그라운드 동기화 큐 (C 옵션 - 하이브리드)
// ═══════════════════════════════════════════════════
//
// 목표: "서버 저장 실패했지만 브라우저에 임시 저장" 메시지를 사용자가 보지 않게 하기
//
// 동작:
//   1. 턴 입력 시 → 즉시 로컬 저장 + 큐에 추가 (사용자 대기 0초)
//   2. 백그라운드 워커가 5초 주기로 큐 처리
//   3. 디브리핑 직전 → 큐 강제 플러시 (보장 모드)
//   4. beforeunload → 미동기화 게임 경고
//
// 큐 구조:
//   { key, payload, attempts, lastTryAt, lastError }
//
// localStorage: "cashflow:syncQueue" (JSON 배열)

const SYNC_QUEUE_KEY = "cashflow:syncQueue";
const SYNC_INTERVAL_MS = 5000;        // 5초 주기 워커
// 🆕 (2025-05) 무한 재시도에 가깝게 늘림 (이전 5회 → 100회)
// 이유: 5번 실패 후 영구 중단되면 데이터 동기화 못 됨
// 진짜 데이터 손실 방지하려면 계속 시도해야 함
const SYNC_MAX_ATTEMPTS = 100;
// 백오프: 1초, 3초, 10초, 30초, 60초, 그 이후는 5분 간격
const SYNC_BACKOFF_MS = [1000, 3000, 10000, 30000, 60000, 300000];

let _syncWorkerInterval = null;       // 워커 ID (한 번만 시작)
let _syncWorkerRunning = false;       // 동시 실행 방지
const _syncListeners = new Set();     // 큐 상태 변경 리스너

// 큐 상태 조회
function getSyncQueue() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function setSyncQueue(queue) {
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
    _syncListeners.forEach(fn => { try { fn(queue); } catch {} });
  } catch (e) {
    console.warn("[syncQueue] localStorage 쓰기 실패:", e.message);
  }
}

// 큐에 항목 추가 (또는 업데이트)
// 큐에 항목 추가 (또는 업데이트)
// 🆕 (2025-05) 같은 key 업데이트 시 payload가 다르면 attempts 리셋
// 이유: 새 데이터(매 턴 업데이트)는 이전 실패와 무관 → 다시 시도해야 함
// 그렇지 않으면 한 번 5번 실패한 게임은 영원히 동기화 안 됨
function enqueueSync(key, payload) {
  const queue = getSyncQueue();
  const existing = queue.findIndex(item => item.key === key);
  const payloadStr = typeof payload === "string" ? payload : JSON.stringify(payload);
  
  // 🆕 새 payload면 attempts 리셋 (다시 시도해야 함)
  const isNewPayload = existing < 0 || queue[existing].payload !== payloadStr;
  
  const entry = {
    key,
    payload: payloadStr,
    attempts: isNewPayload ? 0 : queue[existing].attempts,
    lastTryAt: isNewPayload ? 0 : queue[existing].lastTryAt,
    lastError: isNewPayload ? null : queue[existing].lastError,
    enqueuedAt: Date.now(),
  };
  if (existing >= 0) {
    // 같은 key 업데이트 (덮어쓰기)
    queue[existing] = entry;
  } else {
    queue.push(entry);
  }
  setSyncQueue(queue);
}

// 큐에서 1개 처리 (Supabase 저장 시도)
async function processSyncEntry(entry) {
  if (!window.storage || typeof window.storage.set !== "function") {
    return { ok: false, error: "storage 없음" };
  }
  try {
    const result = await Promise.race([
      window.storage.set(entry.key, entry.payload),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("타임아웃 10초")), 10000)
      ),
    ]);
    if (result && !result._localOnly) {
      return { ok: true };
    }
    return { ok: false, error: result?._reason || "_localOnly 응답" };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// 큐 워커 (5초마다 1번 자동 실행)
async function runSyncWorker() {
  if (_syncWorkerRunning) return;
  _syncWorkerRunning = true;
  try {
    const queue = getSyncQueue();
    if (queue.length === 0) return;

    // 🆕 큐 상태 진단 로그 (10턴마다 한 번 정도로 빈도 조절)
    if (queue.length > 0 && Math.random() < 0.2) {  // 5번 중 1번만 로그
      console.log(`[syncWorker] 📊 큐 상태: ${queue.length}개 대기 중 ${queue.map(e => `${e.key.substring(0, 20)}...(${e.attempts}회)`).join(", ")}`);
    }

    // 세션 살아있는지 확인 (없으면 워커 스킵)
    const session = await getSessionSafe(1500);
    if (!session) {
      console.log("[syncWorker] 세션 없음 → 다음 사이클로 연기");
      return;
    }

    let updated = false;
    for (const entry of queue) {
      // 백오프 적용 (마지막 시도가 너무 가까우면 스킵)
      const backoff = SYNC_BACKOFF_MS[Math.min(entry.attempts, SYNC_BACKOFF_MS.length - 1)];
      if (Date.now() - entry.lastTryAt < backoff) continue;

      // 최대 재시도 초과
      if (entry.attempts >= SYNC_MAX_ATTEMPTS) {
        // 🆕 진짜로 영구 실패 - 그래도 1시간에 1번은 시도
        if (Date.now() - entry.lastTryAt < 3600000) {
          continue;
        }
        console.warn(`[syncWorker] 🔄 영구 실패 항목 1시간 후 재시도: ${entry.key}`);
      }

      entry.attempts++;
      entry.lastTryAt = Date.now();
      const result = await processSyncEntry(entry);

      if (result.ok) {
        console.log(`[syncWorker] ✅ 동기화 성공: ${entry.key} (${entry.attempts}회 시도)`);
        // 큐에서 제거 (다음 setSyncQueue에서 filter)
        entry._done = true;
        updated = true;
      } else {
        entry.lastError = result.error;
        const nextBackoff = SYNC_BACKOFF_MS[Math.min(entry.attempts, SYNC_BACKOFF_MS.length - 1)];
        console.log(`[syncWorker] ⏳ ${entry.key} 재시도 예약 (${entry.attempts}/${SYNC_MAX_ATTEMPTS}, 다음: ${nextBackoff}ms 후): ${result.error}`);
        updated = true;
      }
    }

    if (updated) {
      const newQueue = queue.filter(e => !e._done);
      setSyncQueue(newQueue);
    }
  } catch (e) {
    console.warn("[syncWorker] 예외:", e.message);
  } finally {
    _syncWorkerRunning = false;
  }
}

// 워커 시작 (한 번만 호출됨, 중복 방지)
function startSyncWorker() {
  if (typeof window === "undefined") return;
  if (_syncWorkerInterval) return;
  _syncWorkerInterval = setInterval(runSyncWorker, SYNC_INTERVAL_MS);
  console.log(`[syncWorker] 🚀 백그라운드 동기화 시작 (${SYNC_INTERVAL_MS / 1000}초 주기)`);
}

// 강제 플러시 (디브리핑 직전): 큐의 모든 항목을 즉시 처리 + 결과 보고
// 🆕 (2025-05) 디브리핑 직전엔 attempts 무시하고 강제 재시도
// 이유: 디브리핑은 중요한 순간이므로 백그라운드 실패 누적과 무관하게 시도해야 함
// returns: { success: boolean, processed: number, failed: number, errors: [] }
async function flushSyncQueue({ maxWaitMs = 15000 } = {}) {
  const queue = getSyncQueue();
  if (queue.length === 0) {
    return { success: true, processed: 0, failed: 0, errors: [] };
  }

  console.log(`[flushSync] 🔄 강제 플러시 시작 (큐: ${queue.length}개, 최대 ${maxWaitMs / 1000}초)`);
  
  // 🆕 강제 플러시 시 모든 항목의 attempts/lastTryAt 리셋 (백오프 무시)
  queue.forEach(entry => {
    entry.attempts = 0;
    entry.lastTryAt = 0;
  });
  
  // 세션 강제 갱신 시도
  const session = await getSessionSafe(2000);
  if (!session) {
    console.warn("[flushSync] 세션 없음 → 갱신 시도");
    const refreshed = await refreshSessionSafe(5000);
    if (!refreshed) {
      return { success: false, processed: 0, failed: queue.length, errors: ["세션 갱신 실패"] };
    }
  }

  const startTime = Date.now();
  const errors = [];
  let processed = 0;
  let failed = 0;
  
  const remainingQueue = [...queue];
  for (const entry of remainingQueue) {
    if (Date.now() - startTime > maxWaitMs) {
      // 시간 초과 - 처리 안 된 항목 큐에 남김
      break;
    }
    const result = await processSyncEntry(entry);
    if (result.ok) {
      processed++;
      entry._done = true;
    } else {
      failed++;
      errors.push(`${entry.key}: ${result.error}`);
    }
  }

  // 큐 업데이트: 성공한 것만 제거
  const newQueue = remainingQueue.filter(e => !e._done);
  setSyncQueue(newQueue);

  const success = failed === 0 && Date.now() - startTime <= maxWaitMs;
  console.log(`[flushSync] ${success ? "✅" : "⚠️"} 완료: 성공 ${processed}, 실패 ${failed}, 소요 ${Date.now() - startTime}ms`);
  return { success, processed, failed, errors };
}

// 큐 상태 구독 (React Hook용)
function subscribeSyncQueue(listener) {
  _syncListeners.add(listener);
  return () => _syncListeners.delete(listener);
}

// ═══════════════════════════════════════════════════
// 🆕 인앱 브라우저 경고 컴포넌트
// ═══════════════════════════════════════════════════
//
// 카카오톡/페이스북/인스타그램 등의 인앱 브라우저는:
//   1. localStorage가 세션 종료 시 휘발될 수 있음
//   2. 1~2시간 진행한 게임 데이터가 사라지는 경우 있음
//   3. Supabase 세션이 더 자주 만료
//
// 사용자에게 외부 브라우저(Chrome/Safari) 사용을 권장
function InAppBrowserWarning() {
  const [info, setInfo] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  
  useEffect(() => {
    if (typeof window === "undefined") return;
    
    const ua = navigator.userAgent || "";
    let browserName = null;
    let isInApp = false;
    
    if (/KAKAOTALK/i.test(ua)) {
      browserName = "카카오톡";
      isInApp = true;
    } else if (/FBAN|FBAV|FB_IAB/i.test(ua)) {
      browserName = "페이스북";
      isInApp = true;
    } else if (/Instagram/i.test(ua)) {
      browserName = "인스타그램";
      isInApp = true;
    } else if (/NAVER\(inapp/i.test(ua)) {
      browserName = "네이버";
      isInApp = true;
    } else if (/Line\//i.test(ua)) {
      browserName = "라인";
      isInApp = true;
    }
    
    if (isInApp) {
      setInfo({ browserName });
      // 사용자가 한 번 닫으면 24시간 안 보임
      const dismissedAt = localStorage.getItem("cashflow:inAppWarningDismissed");
      if (dismissedAt && Date.now() - parseInt(dismissedAt) < 24 * 60 * 60 * 1000) {
        setDismissed(true);
      }
    }
  }, []);
  
  if (!info || dismissed) return null;
  
  const handleDismiss = () => {
    localStorage.setItem("cashflow:inAppWarningDismissed", String(Date.now()));
    setDismissed(true);
  };
  
  return (
    <div style={{
      padding: "12px 16px",
      background: "linear-gradient(135deg, #B87A1420, #C1651F 20)",
      border: "1px solid #B87A1440",
      borderRadius: 0,
      position: "sticky",
      top: 0,
      zIndex: 100,
    }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ fontSize: 24 }}><Doodle name="warning" size={24} /></div>
        <div style={{ flex: 1, fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: "#BC841B", marginBottom: 4 }}>
            {info.browserName} 인앱 브라우저 사용 중 - 데이터 손실 위험!
          </div>
          <div style={{ color: "var(--text-body)", fontSize: 12 }}>
            인앱 브라우저는 게임 데이터가 사라질 수 있습니다.
            <br />
            <strong style={{ color: "#BC841B" }}>오른쪽 위 메뉴(⋮) → "다른 브라우저로 열기"</strong>로 Chrome/Safari에서 사용하세요.
          </div>
        </div>
        <button onClick={handleDismiss} style={{
          padding: "4px 8px",
          background: "transparent",
          border: "1px solid var(--text-2)",
          borderRadius: 6,
          color: "var(--text-3)",
          fontSize: 11,
          cursor: "pointer",
        }}>
          확인
        </button>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════
//
// 문제 진단:
//   1~2시간 게임 후 supabase.auth.getSession()이 5초 타임아웃을 11번 반복
//   → 토큰 갱신 중 동시 요청이 큐에 쌓여 데드락 발생
//
// 해결:
//   1. getSessionSafe: 2초 타임아웃 (이전 5초 → 너무 길어서 UX 악화)
//   2. refreshLock: 진행 중인 갱신을 공유 (중복 갱신 방지)
//   3. 실패 시 null 반환 (호출자가 폴백 처리)

let _refreshPromise = null;  // 진행 중인 갱신 Promise (중복 방지)
let _lastRefreshAt = 0;       // 마지막 갱신 시각 (1분 내 재호출 방지)

async function getSessionSafe(timeoutMs = 2000) {
  try {
    const result = await Promise.race([
      supabase.auth.getSession(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error(`getSession 타임아웃 ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);
    return result?.data?.session || null;
  } catch (e) {
    console.warn("[getSessionSafe]", e.message);
    return null;
  }
}

async function refreshSessionSafe(timeoutMs = 5000) {
  // 1분 내 재갱신 시도 방지 (스로틀)
  const sinceLastRefresh = Date.now() - _lastRefreshAt;
  if (sinceLastRefresh < 60000) {
    console.log(`[refreshSessionSafe] 1분 내 재갱신 스킵 (${Math.round(sinceLastRefresh/1000)}초 전 갱신됨)`);
    return await getSessionSafe(1000);
  }
  
  // 진행 중인 갱신이 있으면 그걸 재사용
  if (_refreshPromise) {
    console.log("[refreshSessionSafe] 진행 중인 갱신 재사용");
    return await _refreshPromise;
  }
  
  _refreshPromise = (async () => {
    try {
      const result = await Promise.race([
        supabase.auth.refreshSession(),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error(`refreshSession 타임아웃 ${timeoutMs}ms`)), timeoutMs)
        ),
      ]);
      if (result?.error) {
        console.warn("[refreshSessionSafe] 갱신 실패:", result.error.message);
        return null;
      }
      _lastRefreshAt = Date.now();
      return result?.data?.session || null;
    } catch (e) {
      console.warn("[refreshSessionSafe]", e.message);
      return null;
    } finally {
      _refreshPromise = null;
    }
  })();
  
  return await _refreshPromise;
}

// ═══════════════════════════════════════════════════
// 🆕 공유 링크 생성 헬퍼 (POST /api/share/create)
// ═══════════════════════════════════════════════════
//
// 디브리핑을 외부 공유용으로 저장하고 URL 반환.
// 카카오톡 공유 시 메인 도메인 대신 이 URL을 사용하면
// 받는 사람이 클릭해서 진짜 디브리핑을 볼 수 있음.
//
// shareData: { gameKey, version, job, turnCount, escaped, datePlayed,
//              analysis, feedbackText, feedbackTier, personaKey, personaName }
//
// returns: { url: string } or { url: null, error: string } (실패 시 사유 포함)
//
// 🆕 (2025-05) 1~2시간 후 공유 시 타임아웃/실패 빈발 → 다음 강화:
//   1. 세션 만료 임박 시 자동 갱신
//   2. 15초 타임아웃 (이전: 무한 대기)
//   3. 401 발생 시 1회 자동 재시도 (refreshSession 후)
export async function createShareLink(shareData) {
  const SHARE_TIMEOUT_MS = 15000;
  
  try {
    // ── 1. 세션 검증 + 만료 임박 시 자동 갱신 ──
    // 🆕 getSessionSafe: 2초 타임아웃 (이전 무한대기 방지)
    let session = await getSessionSafe(2000);
    if (session?.expires_at) {
      const remainMs = session.expires_at * 1000 - Date.now();
      if (remainMs < 5 * 60 * 1000) {
        console.log(`[createShareLink] ⏰ 세션 만료 임박 (${Math.round(remainMs / 60000)}분) → refreshSessionSafe`);
        const refreshed = await refreshSessionSafe(5000);
        if (refreshed) {
          session = refreshed;
          console.log("[createShareLink] ✅ 세션 갱신 완료");
        }
      }
    }
    
    const accessToken = session?.access_token;
    const user = session?.user;
    if (!accessToken) {
      console.warn("[createShareLink] 세션 없음 - 공유 링크 생성 불가");
      return { url: null, error: "로그인이 필요합니다" };
    }

    // ── 2. 닉네임 자동 추출 ──
    let nickname = shareData.nickname;
    if (!nickname || !nickname.trim()) {
      nickname = user?.user_metadata?.nickname
        || user?.user_metadata?.name
        || user?.user_metadata?.full_name
        || (user?.email ? user.email.split("@")[0] : null)
        || "익명";
    }

    // ── 3. API 호출 (타임아웃 + 자동 재시도) ──
    const callApi = async (token) => {
      const ctrl = new AbortController();
      const timeoutId = setTimeout(() => ctrl.abort(), SHARE_TIMEOUT_MS);
      try {
        const res = await fetch("/api/share/create", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
          },
          body: JSON.stringify({ ...shareData, nickname }),
          signal: ctrl.signal,
        });
        return res;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const startTime = Date.now();
    let res;
    try {
      res = await callApi(accessToken);
    } catch (fetchErr) {
      if (fetchErr.name === "AbortError") {
        console.warn(`[createShareLink] ⏱️ 타임아웃 (${SHARE_TIMEOUT_MS / 1000}초)`);
        return { url: null, error: `서버 응답이 ${SHARE_TIMEOUT_MS / 1000}초 내에 오지 않음. 잠시 후 다시 시도하세요.` };
      }
      throw fetchErr;
    }

    // 401 = 인증 실패 → 세션 갱신 후 1회 재시도
    if (res.status === 401) {
      console.warn("[createShareLink] 401 인증 실패 → refreshSessionSafe 후 재시도");
      const refreshed = await refreshSessionSafe(5000);
      if (!refreshed?.access_token) {
        console.warn("[createShareLink] 재인증 실패");
        return { url: null, error: "로그인 세션이 만료되었습니다. 다시 로그인해주세요." };
      }
      try {
        res = await callApi(refreshed.access_token);
      } catch (retryErr) {
        if (retryErr.name === "AbortError") {
          return { url: null, error: "재시도 중 타임아웃 발생" };
        }
        throw retryErr;
      }
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.warn("[createShareLink] API 실패:", res.status, err);
      return { url: null, error: err.error || `서버 오류 (${res.status})` };
    }

    const { url } = await res.json();
    const elapsed = Date.now() - startTime;
    console.log(`[createShareLink] ✅ 공유 URL 생성 (${elapsed}ms):`, url);
    return { url };
  } catch (e) {
    console.warn("[createShareLink] 예외:", e.message);
    return { url: null, error: e.message || "알 수 없는 오류" };
  }
}

// ═══════════════════════════════════════════════════
// 🆕 공유 액션 헬퍼들 (URL 복사 + 카카오 공유 + 시스템 공유)
// ═══════════════════════════════════════════════════
//
// 카카오톡 인앱브라우저가 vercel.app 도메인의 공유 URL을 차단하는 이슈로,
// URL 복사를 가장 큰 버튼으로 두고, 카카오는 보조로 처리.

// URL 복사 (모든 디바이스/브라우저 호환)
export async function copyShareUrl(shareUrl) {
  if (!shareUrl) {
    alert("공유 링크가 없습니다.");
    return false;
  }

  try {
    // 모던 브라우저: Clipboard API
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(shareUrl);
      console.log("[copyShareUrl] ✅ 클립보드 복사 성공");
      return true;
    }
    // 폴백: 임시 textarea 사용 (구버전 브라우저)
    const textarea = document.createElement("textarea");
    textarea.value = shareUrl;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch (e) {
    console.error("[copyShareUrl] 복사 실패:", e);
    // 마지막 수단: prompt로 표시 → 사용자가 직접 복사
    prompt("이 URL을 복사하세요 (Ctrl+C):", shareUrl);
    return false;
  }
}

// 시스템 공유 (Web Share API - 모바일 네이티브 공유 시트)
// iOS/Android 모두 지원, PC 일부 브라우저만 지원
export async function systemShare({ title, text, url }) {
  if (!navigator.share) {
    return { ok: false, reason: "지원하지 않는 브라우저" };
  }
  try {
    await navigator.share({ title, text, url });
    console.log("[systemShare] ✅ 시스템 공유 완료");
    return { ok: true };
  } catch (e) {
    if (e.name === "AbortError") {
      // 사용자가 취소 - 정상
      return { ok: false, reason: "cancelled" };
    }
    console.error("[systemShare] 실패:", e);
    return { ok: false, reason: e.message };
  }
}

// ═══════════════════════════════════════════════════
// 🆕 ShareButtonGroup: 통합 공유 버튼 컴포넌트
// ═══════════════════════════════════════════════════
//
// URL 복사를 가장 큰 버튼으로 두고, 카카오톡과 시스템 공유는 보조.
// 카카오톡 인앱브라우저의 vercel.app 클릭 차단 이슈 우회용.
//
// props:
//   - context: "InlineDebrief" | "DebriefSection" | "MyHistory" (로깅용)
//   - shareData: createShareLink에 전달할 디브리핑 데이터
//   - kakaoTemplate: { title, description } 카카오 메시지용
export function ShareButtonGroup({ context = "Share", shareData, kakaoTemplate }) {
  const [generating, setGenerating] = useState(false);
  const [shareUrl, setShareUrl] = useState(null);
  const [copied, setCopied] = useState(false);

  // 공유 링크 생성 (1회만, 캐시)
  const ensureShareUrl = async () => {
    if (shareUrl) return shareUrl;
    setGenerating(true);
    try {
      console.log(`[${context}] 공유 링크 생성 중...`);
      // 🆕 createShareLink가 { url, error } 형식 반환
      const result = await createShareLink(shareData);
      const url = result?.url;
      const errorMsg = result?.error;
      if (url) {
        setShareUrl(url);
        return url;
      } else {
        // 폴백: 메인 도메인 (에러 메시지는 console에만, 사용자에겐 메인 URL 제공)
        if (errorMsg) {
          console.warn(`[${context}] 공유 링크 생성 실패: ${errorMsg} → 메인 도메인 폴백`);
        }
        const fallback = "https://cashflow-coach.vercel.app";
        setShareUrl(fallback);
        return fallback;
      }
    } finally {
      setGenerating(false);
    }
  };

  // 1️⃣ URL 복사 (메인 액션)
  const handleCopy = async () => {
    const url = await ensureShareUrl();
    if (!url) {
      alert("공유 링크 생성 실패");
      return;
    }
    const ok = await copyShareUrl(url);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  // 2️⃣ 카카오톡 공유
  const handleKakao = async () => {
    const kakaoKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!kakaoKey) {
      alert(" 카카오톡 공유가 아직 설정되지 않았습니다.");
      return;
    }
    const url = await ensureShareUrl();
    try {
      if (!window.Kakao) {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.2/kakao.min.js";
          script.integrity = "sha384-TiCUE00h649CAMonG018J2ujOgDKW/kVWlChEuu4jK2vxfAAD0eZxzCKakxg55G4";
          script.crossOrigin = "anonymous";
          script.onload = resolve;
          script.onerror = () => reject(new Error("Kakao SDK 로드 실패"));
          document.head.appendChild(script);
        });
      }
      if (!window.Kakao.isInitialized()) window.Kakao.init(kakaoKey);

      const PROD_DOMAIN = "https://cashflow-coach.vercel.app";
      window.Kakao.Share.sendDefault({
        objectType: "feed",
        content: {
          title: kakaoTemplate.title,
          description: kakaoTemplate.description,
          imageUrl: `${PROD_DOMAIN}/og-image.png`,
          link: { mobileWebUrl: url, webUrl: url },
        },
        buttons: [{
          title: "디브리핑 보기",
          link: { mobileWebUrl: url, webUrl: url },
        }],
      });
      console.log(`[${context} 카카오] 전송 URL:`, url);
    } catch (e) {
      console.error(`[${context} 카카오] 실패:`, e);
      alert("카카오톡 공유 실패: " + e.message);
    }
  };

  // 3️⃣ 시스템 공유 (Web Share API)
  const handleSystemShare = async () => {
    const url = await ensureShareUrl();
    const result = await systemShare({
      title: kakaoTemplate.title,
      text: kakaoTemplate.description,
      url,
    });
    if (!result.ok && result.reason !== "cancelled") {
      // 폴백: URL 복사
      await handleCopy();
    }
  };

  const hasNativeShare = typeof navigator !== "undefined" && !!navigator.share;

  return (
    <div style={{ marginTop: 12 }}>
      {/* 안내 문구 */}
      <div style={{
        fontSize: 10, color: "var(--text-3)", marginBottom: 8, textAlign: "center",
        lineHeight: 1.5,
      }}>
         카카오톡 공유는 일부 환경에서 클릭이 막힐 수 있어요.
        <br />가장 확실한 방법은 <strong style={{ color: "#8C6412" }}>링크 복사</strong>입니다.
      </div>

      {/* 메인 액션: 링크 복사 (가장 큰 버튼) */}
      <button
        onClick={handleCopy}
        disabled={generating}
        style={{
          width: "100%", padding: "12px 16px", borderRadius: 10,
          border: "1px solid " + (copied ? "#2E7D6380" : "#3A6EA580"),
          background: copied ? "#2E7D6315" : "linear-gradient(135deg, #3A6EA515, #6B5AA615)",
          color: copied ? "#2E7D63" : "#4C7EB2",
          fontSize: 13, fontWeight: 700,
          cursor: generating ? "not-allowed" : "pointer",
          opacity: generating ? 0.6 : 1,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          transition: "all 0.2s",
        }}
      >
        <span style={{ fontSize: 16 }}>{generating ? "" : copied ? "" : ""}</span>
        <span>
          {generating ? "공유 링크 만드는 중..." :
           copied ? "복사 완료! (어디든 붙여넣기)" :
           "공유 링크 복사하기"}
        </span>
      </button>

      {/* 보조 액션 그룹 */}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button
          onClick={handleKakao}
          disabled={generating}
          style={{
            flex: 1, padding: "8px 10px", borderRadius: 8,
            border: "1px solid #fcd34d40", background: "#8C641210",
            color: "#8C6412",
            fontSize: 11, fontWeight: 600,
            cursor: generating ? "not-allowed" : "pointer",
            opacity: generating ? 0.5 : 1,
            display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
          }}
        >
          <span style={{ fontSize: 12 }}><Doodle name="chat" size={12} /></span>
          <span>카카오톡</span>
        </button>

        {hasNativeShare && (
          <button
            onClick={handleSystemShare}
            disabled={generating}
            style={{
              flex: 1, padding: "8px 10px", borderRadius: 8,
              border: "1px solid #7361A840", background: "#6B5AA610",
              color: "#7361A8",
              fontSize: 11, fontWeight: 600,
              cursor: generating ? "not-allowed" : "pointer",
              opacity: generating ? 0.5 : 1,
              display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
            }}
          >
            <span style={{ fontSize: 12 }}><Doodle name="share" size={12} /></span>
            <span>다른 앱</span>
          </button>
        )}
      </div>

      {/* 공유 URL 생성됐으면 작게 표시 */}
      {shareUrl && (
        <div style={{
          marginTop: 8, padding: "6px 10px", borderRadius: 6,
          background: "var(--bg)", border: "1px solid var(--border)",
          fontSize: 9, color: "var(--text-2)", textAlign: "center",
          wordBreak: "break-all", fontFamily: "monospace",
        }}>
          {shareUrl}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════
   24칸 쥐경주 판 배열 (확정)
   홀수(1,3,5,7,9,11,13,15,17,19,21,23) = 기회 (12칸)
   2,10,18 = Doodad (3칸)
   4 = 기부 (1칸)
   12 = 베이비 (1칸)
   20 = 다운사이즈 (1칸)
   8,16,24 = 마켓 (3칸)
   6,14,22 = 페이데이 (3칸)
═══════════════════════════════════════════════════ */

const BOARD = [];
for (let i = 1; i <= 24; i++) {
  if (i % 2 === 1) BOARD.push({ pos: i, type: "OPPORTUNITY", label: "기회", icon: "", color: "#2E7D63" });
  else if (i === 2 || i === 10 || i === 18) BOARD.push({ pos: i, type: "DOODAD", label: "두대드", icon: "", color: "#B44C7B" });
  else if (i === 4) BOARD.push({ pos: i, type: "CHARITY", label: "기부", icon: "", color: "#6B5AA6" });
  else if (i === 12) BOARD.push({ pos: i, type: "BABY", label: "베이비", icon: "", color: "#2F7C97" });
  else if (i === 20) BOARD.push({ pos: i, type: "DOWNSIZED", label: "다운사이즈", icon: "", color: "#C0392B" });
  else if (i === 8 || i === 16 || i === 24) BOARD.push({ pos: i, type: "MARKET", label: "마켓", icon: "", color: "#3A6EA5" });
  else if (i === 6 || i === 14 || i === 22) BOARD.push({ pos: i, type: "PAYDAY", label: "페이데이", icon: "", color: "#A87C0C" });
}

/* ═══════════════════════════════════════════════════
   카드 데이터 (180장 전체 - 이전 시뮬레이터에서 가져옴)
═══════════════════════════════════════════════════ */

const SMALL_DEALS = [
  { sub:"월트디즈니", price:"$5", desc:"3번째 대규모 손실 이후 영화 라이센스 관리자 해고. 회장의 보너스가 취소되었다. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$10", desc:"새로운 테마공원 사업의 대규모 손실로 인하여 주가가 폭락. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$10", desc:"새롭게 시작한 뮤지컬 쇼의 흥행 참패로 주가 하락. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$10", desc:"새로운 테마공원 사업의 대규모 손실로 인하여 주가가 폭락. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$10", desc:"코로나19로 인한 디즈니랜드 무기한 폐쇄. 매출에 큰 타격. 주가 폭락. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$20", desc:"5건의 성공적인 인수합병을 진행한 CEO가 은퇴한다. 투자자들은 CEO의 변경에 우려, 가격 소폭 하락. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$30", desc:"새롭게 개봉한 영화가 긍정적인 반응을 보인다. 매출의 증가 예상. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$30", desc:"새로운 스튜디오를 오픈한다. 인터넷에서 폭발적인 반응으로 연일 예약이 가득 찼다. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$40", desc:"어린이용 영화의 흥행 대성공으로 주가 상승. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"월트디즈니", price:"$50", desc:"경쟁사를 따돌리고 '21세기Fox' 인수 경쟁에서 승리했다. 차세대 미디어 주도권을 둘러싼 미디어산업의 지각변동이 예상된다. 시장의 반응은 매우 긍정적이다. 시장 거래가 $10~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"무상증자", desc:"사업이 성공하였고 잘 성장하고 있다. 테슬라 주식을 보유하고 있는 모든 사람들의 주식 수는 2배가 됨(무상증자, 자산변동 없음). 여전히 배당금 없음. 사거나 팔 수 없음.", special:"2배 무상증자" },
  { sub:"테슬라", price:"1/2 감자", desc:"회사는 구조조정 중, 경기 침체와 과잉 투자로 인한 대규모 손실. 주식 보유자들은 투자금의 반을 날림. 테슬라를 소유하고 있는 모든 이들의 보유하고 있는 주식 수를 1/2로 줄임. 사거나 팔 수 없음.", special:"1/2 감자" },
  { sub:"테슬라", price:"$5", desc:"높은 인플레이션(물가폭등) 이자율은 이 전기차 제조사의 주가를 하락시켰다. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$10", desc:"Space X. 우주로 가던 우주선의 폭발로 인한 주가 하락. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$10", desc:"무역 시장의 대공황으로 이 전기차 제조사의 주가 하락. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$10", desc:"CEO가 테슬라의 높은 주식가격을 우려하는 트위터를 적었다. 주가 하락. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$20", desc:"상반기 실적이 작년에 비해 소규모 상승. 전문가들은 앞으로 주가가 오를 것으로 예측. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$30", desc:"낮은 이자율로 인해 회사의 주가는 지속적인 상승세. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$30", desc:"시장 호황으로 이 전기차 제조사의 주가가 최고로 올랐다. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$40", desc:"시장 호황으로 이 전기차 제조사의 주가가 최고로 올랐다. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$40", desc:"시장 강세로 인해 이 전기차 회사의 주가가 상승하였다. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"테슬라", price:"$80", desc:"전 세계 자동차 시장의 흐름이 전기차로 변화하고 있다. 테슬라의 판매량이 크게 늘어났고, 전기차 시장 점유율 30%를 돌파. 주가는 고공행진. 시장 거래가 $5~$30. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"무상증자", desc:"오랜 역사를 가진 이 회사는 모든 일이 성공적이어서 주식을 2배 무상증자 하기로 결정. 머크 주식을 보유하고 있는 모든 사람들의 해당 주식 수는 2배가 됨(무상증자, 자산변동 없음). 여전히 배당금 없음. 사거나 팔 수 없음.", special:"2배 무상증자" },
  { sub:"머크", price:"$1", desc:"시장 공황으로 인해 오랜 역사를 가진 이 회사의 주가폭락. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$5", desc:"이자율의 상승으로 인해 오랜 역사를 가진 이 회사의 주가가 폭락하였다. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$10", desc:"오랜 역사의 제약 제조사: 70대 이상 노인들을 위한 제약 제조 전문회사. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$10", desc:"신약 개발에 추가 연구비 투입이 결정되었다. 회사의 주식이 소폭 하락. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$10", desc:"오랜 역사의 제약 제조사: 70대 이상 노인들을 위한 제약 제조 전문회사. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$30", desc:"낮은 이자율로 인해 이 제약회사의 주가는 지속적인 상승세. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$30", desc:"낮은 이자율로 인해 이 제약회사의 주가는 지속적인 상승세. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$40", desc:"시장 강세로 인해 오랜 역사를 가진 이 제약회사의 주가가 상승하였다. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$40", desc:"시장 강세로 인해 오랜 역사를 가진 이 제약회사의 주가가 상승하였다. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$50", desc:"물가폭등으로 오랜 역사를 가진 이 회사의 주가 상승. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"머크", price:"$60", desc:"전 세계적 바이러스에 노출됨. 연구진의 빠른 상황 파악으로 백신 개발에 성공. 출시까지 상당한 기간이 남아있지만 기대감에 주가는 폭등. 시장 거래가 $5~$40. 배당금 없음. ROI 0%." },
  { sub:"콘도 방2/욕실1", price:"$60,000", desc:"부대시설을 갖춘 최고급 2/1 콘도. 소유주의 사업성공으로 인해 매물로 나옴. -24% ROI. 착수금 $5,000. 대출 $55,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"-$100", roi:"-24%" },
  { sub:"콘도 방2/욕실1", price:"$50,000", desc:"소유주의 결혼으로 근사한 2/1 콘도가 매물로 나옴. 지역은 별로이고 보수가 필요함. 24% ROI. 착수금 $5,000. 대출 $45,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"+$100", roi:"24%" },
  { sub:"콘도 방2/욕실1", price:"$50,000", desc:"겨울 시즌에 사용할 수 있는 스키장 콘도가 매물로 나옴. 접근성은 별로이나 젊은 스키어들이 꾸준하게 찾음. 29% ROI. 착수금 $5,000. 대출 $45,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"+$120", roi:"29%" },
  { sub:"콘도 방2/욕실1", price:"$40,000", desc:"부모가 자식이 살던 대학가의 콘도를 팔기 원함. 지역에는 임대 수요가 많다. 42% ROI. 착수금 $4,000. 대출 $36,000. 시장가 $45,000~$65,000.", down:"$4K", cf:"+$140", roi:"42%" },
  { sub:"콘도 방2/욕실1", price:"$55,000", desc:"늘어나는 가족으로 인해 3/2 주택으로 이사하려는 젊은 부부에 의해 내놓은 2/1 콘도가 매물로 나옴. 곧 입주 가능. 38% ROI. 착수금 $5,000. 대출 $50,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"+$160", roi:"38%" },
  { sub:"콘도 방2/욕실1", price:"$40,000", desc:"해변가에 위치한 한적한 콘도. 은퇴한 노부부가 별장으로 사용. 권리 깔끔. 48% ROI. 착수금 $5,000. 대출 $35,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"+$200", roi:"48%" },
  { sub:"콘도 방2/욕실1", price:"$40,000", desc:"은행 압류! 이웃의 일직과 파산으로 2/1 콘도가 매물로 나왔다. 은행에 의한 유리한 대출방법을 받을 수 있다. 53% ROI. 착수금 $5,000. 대출 $35,000. 시장가 $45,000~$65,000.", down:"$5K", cf:"+$220", roi:"53%" },
  { sub:"주택 방3/욕실2", price:"$50,000", desc:"6개월 동안 비어있는 집이 은행에 압류 당하여 가격이 인하되었음. 은행대출은 수리비까지 포함되었음. -60% ROI. 착수금 $2,000. 대출 $48,000. 시장가 $65,000~$135,000.", down:"$2K", cf:"-$100", roi:"-60%" },
  { sub:"주택 방3/욕실2", price:"$50,000", desc:"구 시가지의 3/2 집을 고속도로 관리 공단에서 내놓았다. 최악의 시장 상황으로 지난주 경매에서 팔리지 않았다. ??% ROI. 착수금 $0. 대출 $50,000. 시장가 $65,000~$135,000.", down:"$0", cf:"-$100", roi:"??" },
  { sub:"주택 방3/욕실2", price:"$35,000", desc:"좋은 매물이다!! 정부에 의해 재취득 된 낡은 3/2집. 정부가 대출 제공함. 필요하면 은행 대출 가능. 꼭 사시오! 132% ROI. 착수금 $2,000. 대출 $33,000. 시장가 $65,000~$135,000.", down:"$2K", cf:"+$220", roi:"132%", special:"좋은 매물" },
  { sub:"주택 방3/욕실2", price:"$45,000", desc:"좋은 매물이다!! 부장의 이직으로 내놓은 집을 회사에서 인수하여 판다. 6개월 동안 임차인이 없어서 가격이 인하되었다. 필요하면 은행에서 대출 가능. 꼭 사시오!! 150% ROI. 착수금 $2,000. 대출 $43,000. 시장가 $65,000~$135,000.", down:"$2K", cf:"+$250", roi:"150%", special:"좋은 매물" },
  { sub:"주택 방3/욕실2", price:"$65,000", desc:"자산 동결로 좋은 3/2 집 매물로 나옴. 오래됐지만 관리가 잘 되었음. 38% ROI. 착수금 $5,000. 대출 $60,000. 시장가 $65,000~$135,000.", down:"$5K", cf:"+$160", roi:"38%" },
  { sub:"주택 방3/욕실2", price:"$50,000", desc:"소유주가 큰 돈을 벌어서 해외로 이민을 간다. 3/2 집을 빨리 처분하고 싶어한다. 39% ROI. 착수금 $4,000. 대출 $46,000. 시장가 $65,000~$135,000.", down:"$4K", cf:"+$130", roi:"39%" },
  { sub:"주택 방3/욕실2", price:"$50,000", desc:"낮은 착수금의 집. 소유자가 갑작스럽게 이사를 간다. 현명한 사람이라면 살 것이다. 40% ROI. 착수금 $3,000. 대출 $47,000. 시장가 $65,000~$135,000.", down:"$3K", cf:"+$100", roi:"40%", special:"낮은 착수금" },
  { sub:"주택 방3/욕실2", price:"$65,000", desc:"낮은 착수금의 집. 소유자가 지방으로 이사를 간다. 임차인이 선호하는 지역. 투자하기 좋은 매물. 48% ROI. 착수금 $3,000. 대출 $62,000. 시장가 $65,000~$135,000.", down:"$3K", cf:"+$120", roi:"48%", special:"낮은 착수금" },
  { sub:"12,000평의 땅", price:"$5,000", desc:"아름다운 공원 같은 지역. 개천이 흐르고, 조용하다. 도로 및 편의시설 없음. 0% ROI. 착수금 $5,000. (대출 없음 - 올캐시 매입).", down:"$5K", cf:"$0", roi:"0%" },
  { sub:"부업으로 사업 시작", price:"$3,000", desc:"작은 상품을 생산할 수 있는 새로운 기술을 발명. 작은 상품을 생산, 판매하는 회사를 시작 할 수 있다. 초기에는 이윤이 없고 많은 시간을 투자해야 한다. ??% ROI. 착수금 $3,000. (대출 없음). 미래시장가는 추후 결정.", cf:"$0", roi:"??" },
  { sub:"부업으로 사업 시작", price:"$5,000", desc:"창의적인 컴퓨터 프로그램을 개발하여 창업하였다. 초기에는 이윤이 없고 많은 시간을 투자해야 한다. ??% ROI. 착수금 $5,000. (대출 없음). 미래시장가는 추후 결정.", cf:"$0", roi:"??" },
];

const BIG_DEALS = [
  { sub:"주택 3/2", price:"$125,000", desc:"수영장과 완벽한 부대시설의 훌륭한 3/2 주택. 중상류층 거주 지역. 좋은 학군에 위치. -6% ROI. 착수금 $20,000. 대출 $105,000. 시장가 $65,000~$135,000.", down:"$20K", cf:"-$100" },
  { sub:"주택 3/2", price:"$70,000", desc:"이혼으로 인해 3/2 주택 매물이 나옴. 소유주는 이 지역에 많은 주택을 보유, 그러자 5개월째 매수자가 없음. 30% ROI. 착수금 $20,000. 대출 $50,000. 시장가 $65,000~$135,000.", down:"$20K", cf:"+$500" },
  { sub:"주택 3/2", price:"$65,000", desc:"사업가가 3/2 주택을 팔아 사업자금으로 쓰려고 한다. 현재 괜찮은 임차인이 임대 중. 26% ROI. 착수금 $7,000. 대출 $58,000. 시장가 $65,000~$135,000.", down:"$7K", cf:"+$150" },
  { sub:"주택 3/2", price:"$60,000", desc:"상류층 지역의 호화로운 주택. 대출이 없는 완벽한 집. 수요층이 많고 높은 현금흐름이 발생. 30% ROI. 착수금 $60,000. (올캐시 매입 - 대출 없음). 시장가 $65,000~$135,000.", down:"$60K", cf:"+$1,500", special:"올캐시 매입", inflationProof:true, lesson:"대출 없는 자산은 인플레이션·이자율 폭등 시에도 빼앗기지 않음" },
  { sub:"주택 3/2", price:"$70,000", desc:"정리 해고 된 매니저가 3/2 주택을 내놓음. 새 월급으로는 유지할 수 없음. 교통 편리. 40% ROI. 착수금 $9,000. 대출 $61,000. 시장가 $65,000~$135,000.", down:"$9K", cf:"+$300" },
  { sub:"주택 3/2", price:"$67,000", desc:"다른 지역으로 이주한 성공한 상인이 훌륭히 관리한 집. 최상급 상태. 오래된 이 지역에서 고가에 임대 가능. 40% ROI. 착수금 $12,000. 대출 $55,000. 시장가 $65,000~$135,000.", down:"$12K", cf:"+$400" },
  { sub:"주택 3/2", price:"$65,000", desc:"당신이 여유가 있다면, 투자가치가 있는 매물. 임차 시장 약세에도 불구하고 현금흐름을 더한다. 45% ROI. 착수금 $8,000. 대출 $57,000. 시장가 $65,000~$135,000.", down:"$8K", cf:"+$300" },
  { sub:"주택 3/2", price:"$75,000", desc:"골프코스 근처의 3/2 주택. 현재의 현금흐름에 추가로 미래에 시세차익을 얻을 수 있다. 인기 임대 상품. 은행 대출 가능. 51% ROI. 착수금 $7,000. 대출 $68,000. 시장가 $65,000~$150,000.", down:"$7K", cf:"+$300" },
  { sub:"주택 3/2", price:"$70,000", desc:"일찍 은퇴한 젊은부부가 전원 생활을 위해 3/2 주택을 내놓음. 지하철이 가까워서 교통이 편리. 40% ROI. 착수금 $9,000. 대출 $61,000. 시장가 $65,000~$135,000.", down:"$9K", cf:"+$300" },
  { sub:"주택 3/2", price:"$67,000", desc:"도심 한가운데 위치한 고즈넉한 3/2 주택. 최상급 상태. 오래된 이 지역에서 고가에 임대 가능. 40% ROI. 착수금 $12,000. 대출 $55,000. 시장가 $65,000~$135,000.", down:"$12K", cf:"+$400" },
  { sub:"2가구 주택", price:"$70,000", desc:"동네에서 가장 좋은 2가구 주택. 소유주가 손녀들과 살고 있는 도로로 이사 간다. 24% ROI. 착수금 $7,000. 대출 $63,000.", down:"$7K", cf:"+$140" },
  { sub:"2가구 주택", price:"$50,000", desc:"소유주는 늘어나는 가족 때문에 이주하여 매물을 내놓음. 임차인 인수조건. 잘 관리 되었고, 전망이 좋음. 36% ROI. 착수금 $8,000. 대출 $42,000.", down:"$8K", cf:"+$240" },
  { sub:"2가구 주택", price:"$60,000", desc:"병원비를 충당하기 위해 소유주가 내놓은 매물. 2명의 임차인. 좋은 투자기회임. 40% ROI. 착수금 $12,000. 대출 $48,000.", down:"$12K", cf:"+$400" },
  { sub:"2가구 주택", price:"$45,000", desc:"한적한 공원 근처의 2가구 주택. 다주택자를 비공한 정부정책 변화로 인해 나온 급매물. 48% ROI. 착수금 $8,000. 대출 $37,000.", down:"$8K", cf:"+$320" },
  { sub:"4가구 주택", price:"$80,000", desc:"대학교 근처의 4가구 주택. 임차인들이 선호하는 지역. 소유주의 이민으로 급매. 24% ROI. 착수금 $20,000. 대출 $60,000.", down:"$20K", cf:"+$400" },
  { sub:"4가구 주택", price:"$90,000", desc:"고속도로 옆 낡은 4가구 주택. 소유주는 조용한 전원주택으로 이사 결정. 급매물의 헌 가격. 40% ROI. 착수금 $15,000. 대출 $75,000.", down:"$15K", cf:"+$500" },
  { sub:"4가구 주택", price:"$125,000", desc:"좋은 주변 환경의 잘 관리된 4가구 주택. 안정된 입지. 서류 준비 잘 되어 있음. 48% ROI. 착수금 $15,000. 대출 $110,000.", down:"$15K", cf:"+$600" },
  { sub:"4가구 주택", price:"$100,000", desc:"재번성하고 있는 지역의 4가구 주택. 현재 전체 임차 중. 수리가 지속되어 옴. 인내심 있는 당신의 착수금 필요. 48% ROI. 착수금 $20,000. 대출 $80,000.", down:"$20K", cf:"+$800" },
  { sub:"4가구 주택", price:"$80,000", desc:"강제 경매 4가구 매물. 이 지역 밖에 거주자는 소유주의 세금 연체 건으로 인한 매물. 약간의 서류 미비. 56% ROI. 착수금 $16,000. 대출 $64,000.", down:"$16K", cf:"+$750" },
  { sub:"4가구 주택", price:"$140,000", desc:"다른 지역으로 이사하는 소유주, 서류완비, 전부 임차 중. 이사율 낮으며 주변 환경 좋음. 75% ROI. 착수금 $32,000. 대출 $108,000.", down:"$32K", cf:"+$1,700" },
  { sub:"8가구 주택", price:"$240,000", desc:"소유주의 은퇴로 인해 나온 좋은 가격의 매물. 서류 완비, 훌륭한 정원 관리. 29% ROI. 착수금 $40,000. 대출 $200,000.", down:"$40K", cf:"+$950" },
  { sub:"8가구 주택", price:"$200,000", desc:"소유주의 법적인 문제로 인해 이 8가구 주택을 급히 팔아야 함. 은행 대출 가능. 48% ROI. 착수금 $40,000. 대출 $160,000.", down:"$40K", cf:"+$1,600" },
  { sub:"8가구 주택", price:"$220,000", desc:"소유주의 다른 투자로 인해 합리적인 가격에 나온 매물. 대출이 이미 많아 본인은 살 수 없다. 51% ROI. 착수금 $40,000. 대출 $180,000.", down:"$40K", cf:"+$1,700" },
  { sub:"8가구 주택", price:"$160,000", desc:"전문직 종사자의 사업처분 마련해 나온 매물. 현명한 투자자에게 좋은 투자기회. 64% ROI. 착수금 $32,000. 대출 $128,000.", down:"$32K", cf:"+$1,700" },
  { sub:"아파트 단지", price:"$575,000", desc:"2동의 총 24채 아파트 단지 매물. 소유주가 직접 관리. 소유주의 은퇴로 인한 급매물. 54% ROI. 착수금 $75,000. 대출 $500,000.", down:"$75K", cf:"+$3,400" },
  { sub:"아파트 단지", price:"$350,000", desc:"소유주의 상속인이 12채의 아파트 단지 매물을 내놓음. 이 아파트에 임차하려는 대기자 많음. 58% ROI. 착수금 $50,000. 대출 $300,000.", down:"$50K", cf:"+$2,400" },
  { sub:"아파트 단지", price:"$1,200,000", desc:"건축업자에게 직접 잡힌 60채의 서민용 정부 보조아파트 단지 매물. 관리가 편함. 66% ROI. 착수금 $200,000. 대출 $1,000,000.", down:"$200K", cf:"+$11,000" },
  { sub:"PC 게임방", price:"$100,000", desc:"30개의 PC 게임방. 장기간 잘 운영되었으나, 소유주의 과도한 확장 실패로 나온 급매물. 다른 인수경쟁자는 없음. 96% ROI. 착수금 $20,000. 대출 $80,000.", down:"$20K", cf:"+$1,600" },
  { sub:"세탁소", price:"$150,000", desc:"번화한 도로 옆, 장사가 잘 되는 성공한 세탁소. 소유주의 개인 파산으로 인해 현재 소유자가 없음. 계약서는 하지 않음. 다른 인수경쟁자는 없음. 100% ROI. 착수금 $30,000. 대출 $120,000.", down:"$30K", cf:"+$2,500" },
  { sub:"문구 도매", price:"$200,000", desc:"소유주가 죽은 후, 성공한 문구 도매사업이 매물로 나옴. 상속인은 다른 지역 거주. 여러 지역 중에서 고를 수 있음. 장기 계약 가능. 다른 인수경쟁자는 없음. 81% ROI. 착수금 $40,000. 대출 $160,000.", down:"$40K", cf:"+$2,700" },
  { sub:"빨래방", price:"$125,000", desc:"교차로 옆의 성공한 4개의 빨래방. 소유주는 은퇴하여 다른 지역의 실버타운으로 이동. 다른 인수경쟁자는 없음. 86% ROI. 착수금 $25,000. 대출 $100,000.", down:"$25K", cf:"+$1,800" },
  { sub:"도넛 프랜차이즈", price:"$500,000", desc:"세계적인 도넛 회사의 체인점 운영권. 신제품 출시로 인하여 매출 상승 중. 교통이 번잡한 대학가. 60% ROI. 착수금 $150,000. 대출 $350,000. 시장가 $520,000~$800,000.", down:"$150K", cf:"+$4,700" },
  { sub:"세차장", price:"$350,000", desc:"가족이 운영하던 세차장이 가족 간의 불화로 인해서 급매물로 나옴. 고성장 지역의 최고의 상권. 36% ROI. 착수금 $50,000. 대출 $300,000. 시장가격은 연간 흐름의 12-25배.", down:"$50K", cf:"+$1,500" },
  { sub:"피자 프랜차이즈", price:"$500,000", desc:"건강식 피자 회사의 체인점. 건강식 패스트푸드의 인기 주제. 유동인구가 많은 번잡한 대학가. 60% ROI. 착수금 $100,000. 대출 $400,000. 시장가 $520,000~$800,000.", down:"$100K", cf:"+$5,000" },
  { sub:"작은 모텔(B&B)", price:"$150,000", desc:"소유주의 은퇴로 인해 나온 급매물. 리조트 지역의 많은 단골 보유 중. 방 8/욕실 8. 40% ROI. 착수금 $30,000. 대출 $120,000. 시장가 $100,000~$300,000.", down:"$30K", cf:"+$1,000" },
  { sub:"작은 쇼핑몰", price:"$50,000", desc:"쇼핑몰 매물. 소유주의 파산으로 은행에서 인수하여 매물로 내놓음. 현재 50% 임차. 오늘 나온 매물. 19% ROI. 착수금 $50,000. (대출 없음 - 올캐시 매입). 시장가 $35,000~$150,000.", down:"$50K", cf:"+$800" },
  { sub:"24,000평 땅", price:"$20,000", desc:"현재 주거지 용도로 구분된 24,000평 빈 공터. 개발 후 상업지역으로 바뀔 가능성 있음. 0% ROI. 착수금 $20,000. (대출 없음 - 올캐시 매입).", down:"$20K", cf:"$0" },
  { sub:"동업(자동차리스)", price:"$30,000", desc:"자동차 딜러가 2-3년 된 중고 자동차 리스 사업으로 확장하려고 한다. 투자금 필요. 금융회사에서는 무관심. 40% ROI. 착수금 $30,000. (대출 없음 - 지분 매입). 향후 매각가 $60,000~$90,000.", down:"$30K", cf:"+$1,000" },
  { sub:"동업(냉동피자)", price:"$20,000", desc:"성공한 피자 체인점이 식료품점에 공급하는 냉동 피자로 사업 확장. 소유주는 설치 비용을 투자받기를 원함. 48% ROI. 착수금 $20,000. (대출 없음 - 지분 매입). 향후 매각가 $40,000~$60,000.", down:"$20K", cf:"+$800" },
  { sub:"동업(병원확장)", price:"$25,000", desc:"성공한 의사가 병원을 확장 하려고 한다. 건축 자금의 반을 지불 할 동업자를 구함. 48% ROI. 착수금 $25,000. (대출 없음 - 지분 매입). 향후 매각가 $50,000~$75,000.", down:"$25K", cf:"+$1,000" },
  { sub:"동업(샌드위치)", price:"$30,000", desc:"샌드위치 가게 사업가가 하나 더 확장 하려고 함. 대출을 받기 위해 사업자가 투자할 금액과 같은 양의 보유 자금을 투자 받기를 원함. 60% ROI. 착수금 $30,000. (대출 없음 - 지분 매입). 향후 매각가 $60,000~$90,000.", down:"$30K", cf:"+$1,500" },
];

const MARKETS = [
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $45,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다. 다른 게이머도 이 가격에 팔 수 있다.", sell:"$45,000" },
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $55,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$55,000" },
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $55,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$55,000" },
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $55,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$55,000" },
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $60,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$60,000" },
  { desc:"콘도 매수 - 방2/욕실1: 임차 중인 2/1 콘도를 $65,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$65,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $65,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$65,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $65,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$65,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $75,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$75,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $80,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$80,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $90,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$90,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $100,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$100,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $100,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$100,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $110,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$110,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $135,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$135,000" },
  { desc:"주택 매수 - 방3/욕실2: 임차중인 3/2 주택을 $135,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"$135,000" },
  { desc:"다가구 주택 매수: 2가구, 4가구, 8가구 등 다가구 주택을 가구당 $30,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다. 다른 게이머도 이 가격에 팔 수 있다.", sell:"가구당$30K" },
  { desc:"다가구 주택 매수: 2가구, 4가구, 8가구 등 다가구 주택을 가구당 $30,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$30K" },
  { desc:"다가구 주택 매수: 가구당 $35,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$35K" },
  { desc:"다가구 주택 매수: 가구당 $35,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$35K" },
  { desc:"다가구 주택 매수: 가구당 $35,000에 팔라는 제안을 받는다. 다른 게이머는 해당 없음. 매수자는 은행대출을 받을 것이다.", sell:"가구당$35K" },
  { desc:"다가구 주택 매수: 가구당 $35,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$35K" },
  { desc:"다가구 주택 매수: 가구당 $40,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$40K" },
  { desc:"다가구 주택 매수: 가구당 $40,000에 팔라는 제안을 받는다. 매수자는 은행대출을 받을 것이다.", sell:"가구당$40K" },
  { desc:"아파트 단지 매수: 아파트 1채당 $30,000을 제안함. 매수자는 은행대출을 받을 것이다.", sell:"1채당$30K" },
  { desc:"아파트 단지 매수: 아파트 1채당 $40,000을 제안함. 매수자는 은행대출을 받을 것이다.", sell:"1채당$40K" },
  { desc:"12,000평의 땅 매수 함: 도시계획에 의해 건설사가 10,000평 공원 용지를 구함. 겨울동안 땅을 구하지 못하면 그들은 공사를 하지 못한다. 12,000평의 땅을 보유한 모든 사람들은 $150,000에 팔 수 있다.", sell:"$150,000" },
  { desc:"24,000평의 땅 매수 함: 성공한 벤처회사가 사옥을 지으려고 땅을 구한다. 여러 지역을 검토한 결과 당신이 가지고 있는 땅이 적합한 것으로 확정. 벤처회사는 당신의 땅을 사고 원한다. 24,000평의 땅을 보유한 모든 사람들은 $250,000에 팔 수 있다.", sell:"$250,000" },
  { desc:"세차장 매수: 성공한 매수자가 자동차 세차장 구입을 원한다. 최대 $250,000의 현금을 지불 할 수 있음. 세차장을 보유한 모든 게이머들은 팔 수 있다.", sell:"≤$250K" },
  { desc:"쇼핑몰 매수: 메이저 급 소매상이 당신의 도시로 이주, 작은 쇼핑몰을 $100,000에 구매하기를 원한다. 작은 쇼핑몰을 보유한 모든 게이머들은 팔 수 있다.", sell:"$100K" },
  { desc:"B&B 매수: 작은 모텔(B&B)을 $250,000에 매수 제안. B&B를 보유한 모든 게이머들은 팔 수 있다.", sell:"$250K" },
  { desc:"임차인이 당신의 자산을 손상시켰다. 임차인이 집에 손상을 주고 도시를 떠났다. 보험사에서 대부분의 손해를 보상하였으나 당신이 $300을 더 내야한다. 만약 당신이 임대부동산을 가지고 있다면, 1채당 $300을 지불하시오. 은행대출 가능. 이 카드를 뽑은 사람에게만 해당.", sell:null, special:"손상 $300/채", lesson:"임대 부동산은 운영 리스크가 존재. 자산 보유 수가 많을수록 비례 손실. 보험·예비 자금이 회복탄력성의 핵심.", debriefHint:"임차인 손상 카드 등장 시 플레이어의 임대 부동산 보유 수와 충격 규모 분석" },
  { desc:"임차인이 당신의 자산을 손상시켰다. 임차인이 집에 손상을 주고 도시를 떠났다. 보험사에서 대부분의 손해를 보상하였으나 당신이 $500을 더 내야한다. 만약 당신이 임대부동산을 가지고 있다면, 1채당 $500을 지불하시오. 은행대출 가능. 이 카드를 뽑은 사람에게만 해당.", sell:null, special:"손상 $500/채", lesson:"임대 부동산은 운영 리스크가 존재. 자산 보유 수가 많을수록 비례 손실. 보험·예비 자금이 회복탄력성의 핵심.", debriefHint:"임차인 손상 카드 등장 시 플레이어의 임대 부동산 보유 수와 충격 규모 분석" },
  { desc:"인플레이션(물가폭등)!! 인플레이션(물가폭등)이 10%까지 치솟음. 부동산 대출 이자율이 20% 폭등. 은행에서 대출하여 구입한 모든 3/2 주택을 소유한 이들은 부동산에 대한 소유 권리를 상실했음. 이는 카드를 뽑는 사람에게만 해당. 당신의 3/2 주택을 은행에 넘기십시오. 이 자산에서 발생한 현금흐름을 재무제표에서 지우시오.", sell:null, special:"3/2 주택 몰수 (대출 보유분)", exemptKey:"inflationProof", lesson:"이자율 폭등은 부동산 시장 붕괴의 트리거. 대출이 많은 자산일수록 위험. 단, 올캐시로 매입한 3/2 주택(BIG DEAL #4 등)은 영향 없음. 2008년 서브프라임 모기지 사태가 이 카드의 모티브.", debriefHint:"인플레이션 카드 등장 시 플레이어의 부채-자산 비율과 올캐시 자산 보유 여부를 분석" },
  { desc:"이자율 하락!! 부동산 대출에 대한 이자율이 5%로 하락. 만약 당신이 3/2 주택을 소유하고 있다면, 총 비용에 $50,000을 더해 팔 수 있다. 이는 다른 게이머에게는 해당이 없다.", sell:"+$50,000", special:"+$50K 매각", lesson:"이자율 하락은 부동산 가치 상승의 기회. 시장 사이클을 인식하고 매도 타이밍을 포착하는 능력이 자산 운용의 핵심.", debriefHint:"이자율 하락 카드 등장 시 플레이어의 3/2 주택 매도 의사결정과 매각 차익 분석" },
  { desc:"국제 금융 위기!! 경기 침체로 인하여 수입, 수출에 큰 차질을 입었다. 유명한 기업들조차 만기 어음을 막지 못하고 문을 닫았다. 모든 주식이 종이 조각이 되었다. 모든 주식 상장 폐지. 모든 사람은 가지고 있는 주식을 자산에서 지우시오.", sell:null, special:"주식 전량 폐지", lesson:"동일 자산 클래스(주식)는 시스템적 위기에서 동시에 영향받음. 자산 클래스 다각화(부동산·사업·주식)가 회복탄력성의 핵심.", debriefHint:"국제 금융 위기 카드 등장 시 플레이어의 자산 클래스 분포와 주식 비중 분석" },
  { desc:"동업 파트너가 지분 가격의 3배에 매수.", sell:"지분×3" },
  { desc:"동업 파트너가 지분 가격의 5배에 매수.", sell:"지분×5" },
  { desc:"동업 파트너가 지분 가격의 2배에 매수.", sell:"지분×2" },
  { desc:"소프트웨어 회사를 $100,000에 매수 원함.", sell:"$100K" },
  { desc:"작은 상품 판매 회사를 $80,000에 매수.", sell:"$80K" },
  { desc:"작은 사업체 매출 증가. 현금흐름 +$250.", sell:null, special:"CF +$250" },
  { desc:"작은 사업체 매출 증가. 현금흐름 +$400.", sell:null, special:"CF +$400" },
  { desc:"노후 된 배관 교체. 당신의 다가구 주택에 배관이 손상되었다. 손상된 배관은 즉시 수리가 필요하다. 만약 당신의 다가구 주택을 소유하고 있다면 $2,000을 새로운 배관공사에 지불하시오. 은행대출 가능. 만약 당신이 하나 이상의 다가구주택을 보유하고 있더라도 하나의 교체 비용만 지불한다.", sell:null, special:"다가구 수리비 $2K" },
];

const DOODADS = [
  // ─── 일반 두둣 (가나다순) ───
  { desc:"가구 거래: 당근에서 6인용 테이블을 거래했다. $150 지불.", amount:"$150" },
  { desc:"가족 휴가! $2,000 지불.", amount:"$2,000" },
  { desc:"결혼 기념일. $500을 쓴다.", amount:"$500" },
  { desc:"고등학교 동창회. $250 지불.", amount:"$250" },
  { desc:"골프 2라운드 플레이. $200 지불.", amount:"$200" },
  { desc:"공기청정기를 구매한다. $1,500 지불.", amount:"$1,500" },
  { desc:"볼링을 치다. $50 지불.", amount:"$50" },
  { desc:"비행기 에어쇼 구경. $150 지불.", amount:"$150" },
  { desc:"새 낚시대 구입. $300 지불.", amount:"$300" },
  { desc:"새 볼링공 구입. $100 지불.", amount:"$100" },
  { desc:"새 아이폰 구입. $1,400 지불.", amount:"$1,400" },
  { desc:"새 옷을 구입 했다. $250 지불.", amount:"$250" },
  { desc:"새 테니스 라켓 구입. $200 지불.", amount:"$200" },
  { desc:"새로운 운동화를 구매. $100 지불.", amount:"$100" },
  { desc:"쇼핑 중독! 새 손목시계 구매. (당신은 이미 3개나 가지고 있다!!) $150 지불.", amount:"$150" },
  { desc:"쇼핑! 멋진 모조 보석 구입. $350 지불.", amount:"$350" },
  { desc:"식품 조리기 구입. $150 지불.", amount:"$150" },
  { desc:"일시 해고 소문. 학원에서 기술을 익힌다. 등록금과 교재비 $220 지불.", amount:"$220" },
  { desc:"자동차 에어컨 고장. $700 지불.", amount:"$700" },
  { desc:"자동차 타이어 교체. $300 지불.", amount:"$300" },
  { desc:"저녁 외식. $100 지불.", amount:"$100" },
  { desc:"주정차 단속 지역에 주차. 범칙금 $100.", amount:"$100" },
  { desc:"지역 화가의 새 그림을 구매. $200 지불.", amount:"$200" },
  { desc:"집을 페인트칠 하였다! $600 지불.", amount:"$600" },
  { desc:"취미로 프리다이빙을 배운다. $500 지불.", amount:"$500" },
  { desc:"치과 방문. $200 지불.", amount:"$200" },
  { desc:"친구와 커피 한잔. $30 지불.", amount:"$30" },
  { desc:"친구와 함께 브런치. $50 지불.", amount:"$50" },
  { desc:"카지노에 가다! $500 잃었다...", amount:"$500" },
  { desc:"카푸치노 커피 기계를 구입. $350 지불.", amount:"$350" },
  { desc:"콘서트를 가다! 저녁, 티켓, 커피 $250 지불.", amount:"$250" },
  { desc:"행운의 복권 구입. 꽝! $100 잃었다.", amount:"$100" },
  { desc:"홈씨어터 구축!! $500 지불.", amount:"$500" },
  { desc:"회계 감사. 이런! 국세청에 $750 낸다.", amount:"$750" },

  // ─── 자녀 조건부 (가나다순) ───
  { desc:"딸의 결혼식. 자녀가 있다면 $5,000 소요.", amount:"$5,000", condition:"자녀" },
  { desc:"생일 파티! 아이들을 놀이공원에 데려간다. 아이가 있다면 인원만큼 $100 지불.", amount:"인원×$100", condition:"자녀" },
  { desc:"아들의 대학 등록금. 아이가 있다면 $3,000 지불.", amount:"$3,000", condition:"자녀" },
  { desc:"아이들에게 장난감을 사준다. 아이당 $100 지불.", amount:"아이당$100", condition:"자녀" },
  { desc:"자녀의 치아 교정. 만약 당신에게 자녀가 있다면 $2,000 지불.", amount:"$2,000", condition:"자녀" },

  // ─── 부채 발생 (가나다순) ───
  { desc:"새 캠핑 카라반 구입! $1,000은 선불, $17,000은 은행 대출. 대출 이자는 매달 $340.", amount:"대출$17K", condition:"부채발생" },
  { desc:"일체형 세탁 건조기 구입! $5,000 신용카드로 지불. 부채에 $5,000, 이자로 $120 추가.", amount:"부채$5K", condition:"부채발생" },

  // ─── 특수 (양육비 감소) ───
  { desc:"드디어 아이가 독립했다!! 아이 양육비에서 1명을 지우시오!!", amount:"양육비↓", special:"지출 감소" },
];

/* ═══════════════════════════════════════════════════
   202 카드덱 (162장) — Capital Gain Deal / CashFlow Deal / MARKET / DOODAD
═══════════════════════════════════════════════════ */

// Capital Gain Deal (~42장) — 시세차익 카드
const CG_202 = [
  { sub:"2가구 주택 (상속)", desc:"큰 고모가 당신에게 선물을 남겼다. 상속을 받으려면 $3,000의 수수료를 변호사에게 지불. 40% ROI.", cf:"+$300", roi:"40%" },
  { sub:"부동산 판매 48,000평 땅", desc:"사용하지 않은 농촌지역의 땅 48,000평. 접근 도로가 없고 들, 전기 시설 없음. -12% ROI.", cf:"-$200", roi:"-12%" },
  { sub:"파산 판매 24,000평 땅", desc:"파산한 투기꾼이 땅 24,000평을 판매한다. 길도 없고, 농사도 짓지 않음.", cf:"$0", roi:"??" },
  { sub:"개인 매매 — 피산한 농장", desc:"경매에서 낙찰 받은 농장. 48,000평의 땅을 $30,000에 끌끼다고 계약했다. 땅은 현재 비어있다.", cf:"$0", roi:"??" },
  { sub:"압류 된 다가구 주택 판매", desc:"파산한 은행에 압류되어 있던 2가구 주택 매물. 120% ROI. 현금흐름 +$150.", cf:"+$150", roi:"120%" },
  { sub:"Starter House 방2/욕실1", desc:"'Start House' 저급 근린 지역 2/1 주택. 3% ROI.", cf:"-$10", roi:"3%" },
  { sub:"Starter House 방2/욕실1", desc:"서쪽 단지 근처의 'Start House' 2/1 주택. 4% ROI.", cf:"+$20", roi:"4%" },
  { sub:"Starter House 방2/욕실1", desc:"철길 근처의 'Start House' 2/1 주택. -5% ROI.", cf:"-$10", roi:"-5%" },
  { sub:"Starter House 방2/욕실1", desc:"큰 공장 단지 근처의 'Start House' 2/1 주택. 4% ROI.", cf:"+$10", roi:"4%" },
  { sub:"Starter House 방2/욕실1", desc:"대학 근처의 'Start House' 2/1 주택. 4% ROI.", cf:"+$20", roi:"4%" },
  { sub:"모더나(MRNA) Call 옵션", desc:"옵션가 주당 $1. 이후 누구든 모더나 주식을 팔을 때, 주당 $20에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $1" },
  { sub:"모더나(MRNA) Call 옵션", desc:"옵션가 주당 $2. 주당 $15에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $2" },
  { sub:"모더나(MRNA) Call 옵션", desc:"옵션가 주당 $4. 주당 $10에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $4" },
  { sub:"모더나(MRNA) Put 옵션", desc:"옵션가 주당 $2. 주당 $35에 팔 수 있다. 3턴 미행사 시 소멸.", special:"Put $2" },
  { sub:"모더나(MRNA) Put 옵션", desc:"옵션가 주당 $4. 주당 $40에 팔 수 있다. 3턴 미행사 시 소멸.", special:"Put $4" },
  { sub:"애플(AAPL) Call 옵션", desc:"옵션가 주당 $1. 주당 $20에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $1" },
  { sub:"애플(AAPL) Call 옵션", desc:"옵션가 주당 $2. 주당 $15에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $2" },
  { sub:"애플(AAPL) Call 옵션", desc:"옵션가 주당 $4. 주당 $10에 구매 가능. 3턴 미행사 시 소멸.", special:"Call $4" },
  { sub:"애플(AAPL) Put 옵션", desc:"옵션가 주당 $2. 주당 $35에 팔 수 있다. 3턴 미행사 시 소멸.", special:"Put $2" },
  { sub:"애플(AAPL) Put 옵션", desc:"옵션가 주당 $4. 주당 $40에 팔 수 있다. 3턴 미행사 시 소멸.", special:"Put $4" },
  { sub:"네트워크 마케팅 [가입]", desc:"직접판매회사인 Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"네트워크 마케팅 [가입]", desc:"직접판매회사인 Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"네트워크 마케팅 [가입]", desc:"직접판매회사인 Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"네트워크 마케팅 [가입]", desc:"직접판매회사인 Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"네트워크 마케팅 [가입]", desc:"직접판매회사인 Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"모더나(MRNA) 주식", price:"$5", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만 이 주식을 사거나 팔 수 있다. 공매도 한 사람은 반드시 구매해야 한다." },
  { sub:"모더나(MRNA) 주식", price:"$1", desc:"모든 사람들은 이 가격에 팔 수 있다. 공매도 한 사람은 반드시 구매해야 한다." },
  { sub:"모더나(MRNA) 주식", price:"$10", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"모더나(MRNA) 주식", price:"$10", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만." },
  { sub:"모더나(MRNA) 주식", price:"$40", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"모더나(MRNA) 주식", price:"$40", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만." },
  { sub:"모더나(MRNA) 주식", price:"$60", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"애플(AAPL) 주식", price:"$5", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만. 공매도 한 사람은 반드시 구매해야 한다." },
  { sub:"애플(AAPL) 주식", price:"$10", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"애플(AAPL) 주식", price:"$10", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만." },
  { sub:"애플(AAPL) 주식", price:"$40", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"애플(AAPL) 주식", price:"$40", desc:"이 카드를 뽑은 사람과 풋 옵션, 콜옵션 소유자만." },
  { sub:"애플(AAPL) 주식", price:"$50", desc:"모든 사람들은 이 가격에 팔 수 있다." },
  { sub:"잠들지 못하는 밤", desc:"모더나의 수익은 급격히 하락하고 주가는 $5로 떨어졌다. 당신의 오른쪽 사람은 이것을 기회로 삼는다. 모더나 $5에 살 수 있다.", special:"특수이벤트" },
  { sub:"의심의 목소리", desc:"애플의 판매량은 급격히 감소하고 주가는 $5로 떨어졌다. 당신의 오른쪽 사람은 이것을 기회로 삼는다. 애플 $5에 살 수 있다.", special:"특수이벤트" },
  { sub:"24,000의 황무지", desc:"아름다운 공원 같은 24,000평의 미개발 토지. 편의시설 없음, 도로 없음. -12% ROI.", cf:"-$150", roi:"-12%" },
];

// CashFlow Deal (~44장) — 현금흐름 카드
const CF_202 = [
  { sub:"2가구 주택", desc:"고속도로 근처 접근성이 좋다. 40% ROI.", down:"$12K", cf:"+$400", roi:"40%" },
  { sub:"2가구 주택", desc:"재개발된 지역. 높은 임대수요. 36% ROI.", down:"$8K", cf:"+$240", roi:"36%" },
  { sub:"2가구 주택", desc:"부동산 포트폴리오에 추가하기 좋은 매물. 48% ROI.", down:"$8K", cf:"+$320", roi:"48%" },
  { sub:"2가구 주택", desc:"좋은 시가지 근처. 34% ROI.", down:"$10K", cf:"+$280", roi:"34%" },
  { sub:"2가구 주택", desc:"시내 외곽의 조용한 주택단지. 60% ROI.", down:"$9K", cf:"+$450", roi:"60%" },
  { sub:"4가구 주택", desc:"교직원들에게 인기 있는 임대 주택. 대학교 캠퍼스 근처. 40% ROI.", down:"$15K", cf:"+$500", roi:"40%" },
  { sub:"4가구 주택", desc:"외관이 독특하게 지어진 건물. 젊은 전문직 종사자들에게 반응이 좋다. 48% ROI.", down:"$20K", cf:"+$800", roi:"48%" },
  { sub:"4가구 주택", desc:"세계적 개발되고 있는 도시외곽의 임대 주택. 대중교통이 잘 뚫어있다. 56% ROI.", down:"$32K", cf:"+$1,500", roi:"56%" },
  { sub:"4가구 주택", desc:"가족이 안전하게 지낼 수 있는 집. 보안 시설 완비. 48% ROI.", down:"$15K", cf:"+$600", roi:"48%" },
  { sub:"4가구 주택", desc:"리모델링이 끝난 튼튼한 집. 지붕 새롭게 교체. 56% ROI.", down:"$16K", cf:"+$750", roi:"56%" },
  { sub:"4가구 주택", desc:"관리가 잘 된 역세권 근처의 집. 편의시설 완비. 41% ROI.", down:"$25K", cf:"+$850", roi:"41%" },
  { sub:"8가구 주택", desc:"훌륭한 입지여건. 공실률이 낮다. 48% ROI.", down:"$40K", cf:"+$1,600", roi:"48%" },
  { sub:"8가구 주택", desc:"완벽한 현금흐름을 가진 부동산. 51% ROI.", down:"$40K", cf:"+$1,700", roi:"51%" },
  { sub:"8가구 주택", desc:"관리가 쉬운 부동산. 보수할 곳이 거의 없다. 50% ROI.", down:"$30K", cf:"+$1,250", roi:"50%" },
  { sub:"8가구 주택", desc:"급매!! 수요가 높은 부동산. 56% ROI.", down:"$32K", cf:"+$1,500", roi:"56%" },
  { sub:"8가구 주택", desc:"정부기관 근처의 주택단지. 공무원들이 선호하는 지역. 61% ROI.", down:"$35K", cf:"+$1,800", roi:"61%" },
  { sub:"아파트 단지", desc:"8년 된 아파트 단지. 조경이 필요. 24세대. 46% ROI.", down:"$65K", cf:"+$2,500", roi:"46%" },
  { sub:"아파트 단지", desc:"뛰어난 부동산 매니저. 30세대. 54% ROI.", down:"$100K", cf:"+$4,500", roi:"54%" },
  { sub:"아파트 단지", desc:"주변에 일자리가 많아 임대 수요가 높다. 50세대. 48% ROI.", down:"$20K", cf:"+$8,000", roi:"48%" },
  { sub:"아파트 단지", desc:"오래된 12세대 아파트. 시설물 배관공사와 전기공사비 아직 미정. 48% ROI.", down:"$50K", cf:"+$2,000", roi:"48%" },
  { sub:"NW 마케팅 [핀업2]", desc:"파트너 후원 성공. 현금흐름 +$700.", cf:"+$700", special:"핀업" },
  { sub:"NW 마케팅 [핀업2]", desc:"매출 크게 성장. 현금흐름 +$300.", cf:"+$300", special:"핀업" },
  { sub:"NW 마케팅 [핀업2]", desc:"매니아 소비자 그룹 확보. 현금흐름 +$500.", cf:"+$500", special:"핀업" },
  { sub:"NW 마케팅 [핀업2]", desc:"Platinum 성취. 현금흐름 +$2,000.", cf:"+$2,000", special:"핀업" },
  { sub:"NW 마케팅 [핀업2]", desc:"Bronze Builder 달성. 현금흐름 +$1,000.", cf:"+$1,000", special:"핀업" },
  { sub:"NW 마케팅 [성공3]", desc:"파트너 6명이 성장! DIAMOND가 되었다!! 현금흐름 +$8,000.", cf:"+$8,000", special:"DIAMOND" },
  { sub:"부동산 옵션 $1,000", desc:"$1,000을 지불하면 다른 사람이 뽑은 부동산을 먼저 살 수 있다. 다음 부동산 거래 시 만료.", special:"부동산 옵션" },
  { sub:"부동산 옵션 $1,500", desc:"$1,500을 지불하면 다른 사람이 뽑은 부동산을 먼저 살 수 있다.", special:"부동산 옵션" },
  { sub:"부동산 옵션 $2,000", desc:"$2,000을 지불하면 다른 사람이 뽑은 부동산을 먼저 살 수 있다.", special:"부동산 옵션" },
  { sub:"부동산 전문가 파트너십", desc:"전문가에게 2채의 아파트 단지 개발에 투자. 가구당 $50,000. 24% ROI.", down:"$0", cf:"+$1,000/가구", roi:"24%" },
  { sub:"장기 채권", desc:"낮은 이율의 장기 계좌. 한 구좌에 $25,000. 18% ROI. 현금흐름 +$380/구좌.", cf:"+$380/구좌", roi:"18%" },
  { sub:"재보험 신탁", desc:"조세피난처에서 등록된 재보험 신탁. 한 구좌당 $50,000. 21% ROI. 현금흐름 +$880/구좌.", cf:"+$880/구좌", roi:"21%" },
  { sub:"원고가 팔렸다 (로열티)", desc:"국제적인 출판사에서 책의 출판권을 원한다. 저작비용 $8,000 필요. 매달 $250 로열티.", cf:"+$250", roi:"로열티" },
  { sub:"장난감이 팔렸다 (로열티)", desc:"대형 장난감 회사에서 독점 판매권을 원한다. 특허 비용 $12,000. 매달 $400 로열티.", cf:"+$400", roi:"로열티" },
  { sub:"히트곡 예감 (로열티)", desc:"대형 음반제작사가 당신이 작곡한 노래를 원한다. 가입비 $8,000. 매달 $200 로열티.", cf:"+$200", roi:"로열티" },
  { sub:"컴퓨터 프로그램 (로열티)", desc:"스타트업 대표가 당신의 프로그램을 구매하고 싶어한다. 특허 비용 $14,000. 매달 $500 로열티.", cf:"+$500", roi:"로열티" },
  { sub:"NW 마케팅 [핀업2]", desc:"Bronze Builder 달성. 현금흐름 +$1,000.", cf:"+$1,000", special:"핀업" },
  { sub:"NW 마케팅 [가입1]", desc:"Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"NW 마케팅 [가입1]", desc:"Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
  { sub:"NW 마케팅 [가입1]", desc:"Amway에 가입 할 수 있다. 가입비 $200. 현금흐름 $0.", cf:"$0" },
];

// 202 MARKET (~49장)
const MK_202 = [
  { desc:"다가구 주택을 가구당 $30,000에 팔라는 제안.", sell:"가구당$30K" },
  { desc:"다가구 주택을 가구당 $35,000에 팔라는 제안.", sell:"가구당$35K" },
  { desc:"다가구 주택을 가구당 $35,000에 팔라는 제안.", sell:"가구당$35K" },
  { desc:"다가구 주택을 가구당 $40,000에 팔라는 제안.", sell:"가구당$40K" },
  { desc:"부동산 교환 거래 — 2가구→다가구. 48% ROI. 현금흐름 +$800.", sell:null, special:"교환거래" },
  { desc:"부동산 교환 거래 — 8가구→아파트. 60% ROI. 현금흐름 +$3,500.", sell:null, special:"교환거래" },
  { desc:"부동산 교환 거래 — 4가구→9가구 상가. 51% ROI. 현금흐름 +$1,700.", sell:null, special:"교환거래" },
  { desc:"부동산 교환 거래 — Starter House→4가구. 42% ROI. 현금흐름 +$700.", sell:null, special:"교환거래" },
  { desc:"Starter House(방2/욕실1)를 $75,000에 팔라는 제안.", sell:"$75K" },
  { desc:"Starter House(방2/욕실1)를 $80,000에 팔라는 제안.", sell:"$80K" },
  { desc:"Starter House(방2/욕실1)를 $85,000에 팔라는 제안.", sell:"$85K" },
  { desc:"REIT에서 최소 24세대 이상의 아파트를 세대당 $30,000에 매수.", sell:"세대당$30K" },
  { desc:"성공한 의사가 아파트에 투자. 세대당 $40,000에 매수 가능.", sell:"세대당$40K" },
  { desc:"대기업에서 직원 기숙사용 아파트를 세대당 $35,000에 매수.", sell:"세대당$35K" },
  { desc:"12,000평 땅을 $125,000에 팔라는 제안.", sell:"$125K" },
  { desc:"12,000평 땅을 $150,000에 팔라는 제안.", sell:"$150K" },
  { desc:"6,000평 땅을 $40,000에 팔라는 제안.", sell:"$40K" },
  { desc:"오염 물질이 발견 되었다. 오른쪽 사람의 부동산에서 독소 오염 물질 발견! 처리비용 $50,000.", sell:null, special:"오염 $50K" },
  { desc:"자연 재해! 지진이 일어나 당신의 부동산이 전 파괴. 현금흐름이 가장 높은 부동산의 현금흐름이 $0이 된다.", sell:null, special:"자연재해" },
  { desc:"모든 위험으로부터 보호 (보험). 월 $200. 최고 $5million까지 손해 보장.", sell:null, special:"보험 월$200" },
  { desc:"모든 위험으로부터 보호 (보험). 월 $200. (팔거나 거래할 수 없다)", sell:null, special:"보험 월$200" },
  { desc:"Repairs Deal — 4가구 주택. $12,000의 수리비 발생. 수리하면 현금흐름 +$400.", sell:null, special:"수리비 $12K" },
  { desc:"Overpriced Deal — 4가구 주택. 100% 대비, 착수금 0원. 현금흐름 -$300.", sell:null, special:"Overpriced" },
  { desc:"국제 무역량 증가. 주택 임대료가 한달에 $30 상승. 모든 게이머의 부동산 현금흐름 가구당 $30 증가.", sell:null, special:"임대료+$30/가구" },
  { desc:"이웃의 깜짝 제안! 가진 임대주택 중 가장 높은 현금흐름의 부동산을 150%에 구매하겠다.", sell:null, special:"150% 매수 제안" },
  { desc:"경기 침체. 모든 게이머의 부동산 가구당 현금흐름이 $60 감소. 마이너스 되면 은행에 반환.", sell:null, special:"CF-$60/가구" },
  { desc:"새로운 공항이 건설 된다! 가장 현금흐름이 높은 부동산을 착수금의 10배를 받고 판매.", sell:null, special:"착수금×10 매각" },
  { desc:"사업가들의 자선 경매. 3분간 경매. 자신의 자격의 1~3개의 주식을 올릴 수 있다. 낙찰금액의 10% 수수료.", sell:null, special:"경매" },
  { desc:"법인세 인상!! 정부가 법인세를 20% 인상. 모든 자산은 $10으로 하락.", sell:null, special:"법인세 인상" },
  { desc:"멘토를 만났다!! 가장 낮은 가격의 자산이 당신의 기회다.", sell:null, special:"멘토" },
  { desc:"아파트 단지 매수 — 성공한 의사가 투자. 세대당 $40,000에 매수.", sell:"세대당$40K" },
  { desc:"아파트 단지 매수 — 대기업 기숙사. 세대당 $35,000에 매수.", sell:"세대당$35K" },
  { desc:"모더나 주식 — 무상증자 2:1. 주식 수량 2배, 주가 변경. 분할 후 주당 $20에 팔 수 있다.", sell:null, special:"MRNA 무상증자" },
  { desc:"모더나 주식 — 유통량을 늘리기 위해 4:1비율로 주식 수를 1/4로 줄인다.", sell:null, special:"MRNA 감자" },
  { desc:"주식을 손절매 하다 — 모더나. 모든 모더나 주식을 주당 $5에 매각하라.", sell:null, special:"MRNA 손절 $5" },
  { desc:"파산 — 모더나 주식회사. 가치가 50% 하락. 재무제표에서 지운다. IPO 주가 $4로 재상장.", sell:null, special:"MRNA 파산 → $4" },
  { desc:"파산 — 모더나 주식회사. 재벌산업이 유해성 발견. 모든 주식 재무제표에서 지운다.", sell:null, special:"MRNA 파산" },
  { desc:"상장폐지 — 애플(AAPL). 거래정지.", sell:null, special:"AAPL 상장폐지" },
  { desc:"애플(AAPL) 주식 — 무상증자 3:1. 주식 수량 3배, 주가 1/3로.", sell:null, special:"AAPL 무상증자" },
  { desc:"패닉 셀 — 애플(AAPL). 주가 $5로 급락. 오직 당신만 모든 애플 주식을 주당 $5에 팔아야 한다.", sell:null, special:"AAPL 패닉셀 $5" },
  { desc:"파산 — 애플(AAPL). 주식가격이 $0. 재무제표에서 지운다. IPO 주가 $4로 재상장.", sell:null, special:"AAPL 파산 → $4" },
  { desc:"NW 마케팅 [성공3] — DIAMOND. 현금흐름 +$10,000.", sell:null, special:"DIAMOND +$10K" },
  { desc:"자녀가 결혼했다. $2,000을 선물하고 자녀 한명의 양육비를 지우시오.", sell:null, special:"양육비 삭제" },
  { desc:"자녀가 결혼했다. $3,000을 선물하고 자녀 한명의 양육비를 지우시오.", sell:null, special:"양육비 삭제" },
  { desc:"원고가 팔렸다. 매달 $250 로열티. 저작비용 $8,000 필요.", sell:null, special:"로열티 +$250" },
  { desc:"컴퓨터 프로그램 개발. 매달 $500 로열티. 특허 비용 $14,000.", sell:null, special:"로열티 +$500" },
  { desc:"모더나(MRNA) 주식 $20. 모든 사람들은 이 가격에 팔 수 있다. 거래정지.", sell:null },
  { desc:"애플(AAPL) 주식 $40. 회사는 성능를 독점으로 주가 분장을 결정했다. 2:1비율로 주식 분할.", sell:null, special:"AAPL 분할" },
];

// 202 DOODAD (~27장)
const DD_202 = [
  { desc:"회계 감사 — $15,000를 비용으로 지불한다.", amount:"$15,000" },
  { desc:"커피 타임 — 카푸치노와 디저트를 먹었다.", amount:"$150" },
  { desc:"잠이 오지 않는다! — 공과금 걱정. 큰 돈을 벌 수 있다는 정보에 덜컥 입금.", amount:"$300" },
  { desc:"거절 하지 못했다 — 자녀가 뛰고 있는 야구팀 후원 쿠키를 구매한다.", amount:"$300" },
  { desc:"직장인 골프대회!! — 골프 레슨을 받는다.", amount:"$500" },
  { desc:"자산 관리사에게 상담을 받는다 — $1,000이상의 자산소득이 있다면 $3,000를 지불.", amount:"$3,000", condition:"자산소득 $1K이상" },
  { desc:"경제 잡지 구독.", amount:"기타비용+$30", condition:"고정지출 증가" },
  { desc:"스트레스 과다!! — 요가 클래스에 등록.", amount:"기타비용+$100", condition:"고정지출 증가" },
  { desc:"자동차를 바꾸자 — TESLA Model Y를 렌트한다.", amount:"기타비용+$800", condition:"고정지출 증가" },
  { desc:"집에 사무실을 만들었다.", amount:"기타비용+$750", condition:"고정지출 증가" },
  { desc:"당신의 신용은 우수하다! — 스포츠카를 리스.", amount:"기타비용+$1,000", condition:"고정지출 증가" },
  { desc:"콘도 회원권 구매 — 겨울시즌 스키장 이용 가능. 착수금 $2,000.", amount:"기타비용+$400", condition:"착수금+고정지출" },
  { desc:"사업용 휴대전화 개통.", amount:"기타비용+$200", condition:"고정지출 증가" },
  { desc:"동창회 모임 — 피트니스 클럽에 가입.", amount:"기타비용+$80", condition:"고정지출 증가" },
  { desc:"가사도우미 고용.", amount:"기타비용+$500", condition:"고정지출 증가" },
  { desc:"아이를 위해 강아지 입양 — $500 즉시 + 기타비용 +$100.", amount:"$500+기타+$100", condition:"자녀" },
  { desc:"자녀의 과외 시작 — 새로운 선생님이 필요하다.", amount:"기타비용+$500", condition:"자녀" },
  { desc:"자녀가 코딩공부를 원한다 — 최신형 컴퓨터 구매. 자녀 1인당 $1,500.", amount:"자녀당$1,500", condition:"자녀" },
  { desc:"큰 아이에게 중고차를 사준다 — $3,000 일시불 + 자동차 대출 $5,000 + 이자 +$250 + 기타비용 +$350.", amount:"$3K+대출$5K", condition:"자녀+부채발생" },
  { desc:"아이가 대학에 들어갔다 — $50,000 지불 또는 학자금 대출 $50,000 + 이자 +$1,000.", amount:"$50K 또는 대출", condition:"자녀+부채발생" },
  { desc:"우리집에 수영장을 만들자!! — 가격 $32,000. 착수금 $12,000. 주택대출 +$20,000. 이자 +$260. 기타비용 +$140.", amount:"착수금$12K+대출", condition:"부채발생" },
  { desc:"휴가지의 통나무 집 구매 — 가격 $75,000. 착수금 $25,000. 은행융자 $50,000. 현금흐름 -$500. 빌려주는 자산이 아니다.", amount:"착수금$25K", condition:"부채발생" },
  { desc:"아파트 청약 당첨!! — 분양가 $600,000. 계약금 $120,000. 이자 월$2,000. 5턴 후 잔금 $120,000.", amount:"계약금$120K", condition:"청약" },
  { desc:"아파트 청약 당첨!! — 분양가 $900,000. 계약금 $180,000. 이자 월$3,000. 5턴 후 잔금 $180,000.", amount:"계약금$180K", condition:"청약" },
  { desc:"아파트 청약 당첨!! — 분양가 $400,000. 계약금 $80,000. 이자 월$1,400. 5턴 후 잔금 $80,000.", amount:"계약금$80K", condition:"청약" },
  { desc:"은혜 같은 친구 — 컨설팅 보답으로 $5,000 입금. 이 카드를 가지고 있다면 일시해고의 영향을 받지 않는다.", amount:"+$5,000", special:"일시해고 면제" },
];

const DECKS = {
  "101": { deal1: SMALL_DEALS, deal2: BIG_DEALS, market: MARKETS, doodad: DOODADS, total: 180, label: "101", color: "#2E7D63", deal1Name: "SMALL DEAL", deal2Name: "BIG DEAL" },
  "202": { deal1: CG_202, deal2: CF_202, market: MK_202, doodad: DD_202, total: 162, label: "202", color: "#B87A14", deal1Name: "Capital Gain", deal2Name: "CashFlow Deal" },
};

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rollDie = () => Math.floor(Math.random() * 6) + 1;

// ── API 모델 상수 (한 곳에서 관리) ──
// 주의: Anthropic API는 버전 접미사가 붙은 정식 ID만 허용함
// 2026-12-05: Sonnet 4.5 은퇴(2026-11-30) → 권장 대체 모델로 교체
// AI 모델 ID — 기본값은 그대로 두고, 필요하면 환경변수로 교체한다.
//   NEXT_PUBLIC_CLAUDE_SONNET_MODEL / NEXT_PUBLIC_CLAUDE_OPUS_MODEL
//   (서버 /api/feedback도 같은 환경변수를 허용 목록에 자동으로 더한다)
//   ⚠️ NEXT_PUBLIC_* 은 빌드 시점에 값이 박히므로, 바꾸면 다시 배포해야 한다.
const MODEL_SONNET = process.env.NEXT_PUBLIC_CLAUDE_SONNET_MODEL || "claude-sonnet-5-5";
const MODEL_OPUS = process.env.NEXT_PUBLIC_CLAUDE_OPUS_MODEL || "claude-opus-5-5";

// ── 캐싱된 정규식 (매 렌더마다 재컴파일 방지) ──
const RE_STOCK = /주식|테슬라|디즈니|머크|모더나|애플|MRNA|AAPL/i;
const RE_NOT_STOCK = /부동산|주택|콘도|아파트|땅/;
const RE_REALESTATE = /주택|콘도|아파트|가구|단지|Starter|땅|부동산/;
const RE_BIZ = /사업|게임방|세탁소|문구|빨래방|프랜차이즈|도넛|세차|피자|모텔|쇼핑몰|마케팅|NW|채권|신탁|로열티|프로그램|원고|히트곡|동업/;
const RE_CHILD_DOODAD = /자녀|아이|아들|딸|장난감|생일|치아교정|대학|결혼|강아지|과외|코딩|중고차/;
const RE_STOCK_SPLIT = /무상증자|분할/;
const RE_STOCK_REVERSE = /감자|1\/2|1\/4/;
const RE_DAMAGE = /임차인.*손상|자산.*손상|손상.*지불|배관.*교체|노후 배관/;
const RE_DAMAGE_AMOUNT = /\$?([0-9,]+)\s*(?:지불|손실)?/;
const RE_PLUMBING = /배관.*교체|노후 배관/;  // 배관 전용 (다가구 체크용)
const RE_NUM = /[^0-9]/g;
const RE_NUM_NEG = /[^0-9-]/g;

// 🆕 부채발생 카드 (선택 옵션 제공) — 세탁 건조기 / 카라반 2장만 우선 지원
// 자녀 조건부 부채발생(중고차/대학) 및 부동산형(수영장/통나무집)은 제외
const RE_DEBT_OPTION_CARD = /일체형 세탁 건조기|새 캠핑 카라반/;

// 부채발생 카드의 현금/부채/이자 옵션을 파싱
// 반환: { cashUpfront: 옵션B에서 무조건 나가는 선불금, debtAmount: 부채 추가액, monthlyInterest: 월 이자, fullCashAmount: 옵션A에서 일시불로 나가는 총액 }
const parseDebtOptionCard = (card) => {
  if (!card || !RE_DEBT_OPTION_CARD.test(card.desc || "")) return null;
  const desc = card.desc;

  // 세탁 건조기: "$5,000 신용카드로 지불. 부채에 $5,000, 이자로 $120 추가"
  //   → 옵션A: 현금 $5,000 일시불 / 옵션B: 부채 +$5,000, 이자 +$120
  if (/일체형 세탁 건조기/.test(desc)) {
    const debtMatch  = desc.match(/부채에\s*\$([0-9,]+)/);
    const interestMatch = desc.match(/이자로\s*\$([0-9,]+)/);
    const debt     = debtMatch     ? parseInt(debtMatch[1].replace(/,/g, "")) : 0;
    const interest = interestMatch ? parseInt(interestMatch[1].replace(/,/g, "")) : 0;
    return {
      cashUpfront: 0,         // 옵션B 선택 시 현금 0 (전액 신용카드)
      debtAmount: debt,
      monthlyInterest: interest,
      fullCashAmount: debt,   // 옵션A 선택 시 $5,000 일시불
    };
  }

  // 카라반: "$1,000은 선불, $17,000은 은행 대출. 대출 이자는 매달 $340"
  //   → 옵션A: 현금 $18,000 일시불 / 옵션B: 현금 -$1,000 + 부채 +$17,000, 이자 +$340
  if (/새 캠핑 카라반/.test(desc)) {
    const upfrontMatch  = desc.match(/\$([0-9,]+)은?\s*선불/);
    const loanMatch     = desc.match(/\$([0-9,]+)은?\s*은행 대출/);
    const interestMatch = desc.match(/이자는?\s*매달\s*\$([0-9,]+)/);
    const upfront  = upfrontMatch  ? parseInt(upfrontMatch[1].replace(/,/g, ""))  : 0;
    const loan     = loanMatch     ? parseInt(loanMatch[1].replace(/,/g, ""))     : 0;
    const interest = interestMatch ? parseInt(interestMatch[1].replace(/,/g, "")) : 0;
    return {
      cashUpfront: upfront,        // 옵션B 선택 시 $1,000 선불은 무조건
      debtAmount: loan,
      monthlyInterest: interest,
      fullCashAmount: upfront + loan,  // 옵션A 선택 시 $18,000 일시불
    };
  }

  return null;
};

// ── 컴포넌트 외부 유틸리티 함수 ──
const fmtTime = (sec) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
};

const isStock = (card) => {
  if (!card) return false;
  const s = (card.sub || "") + (card.desc || "");
  return RE_STOCK.test(s) && !RE_NOT_STOCK.test(s);
};

// 무상증자(주식 수량 증가) 또는 감자(주식 수량 감소) 카드 판별
const isSplitCard = (card) => {
  if (!card) return false;
  const sp = (card.special || "") + (card.desc || "");
  return RE_STOCK_SPLIT.test(sp) || RE_STOCK_REVERSE.test(sp);
};

// 무상증자/감자 배율 계산: 양수=증자, 음수=감자
const getSplitMultiplier = (card) => {
  if (!card) return 1;
  const sp = (card.special || "") + (card.desc || "");
  if (/1\/4|4:1.*줄/.test(sp)) return 0.25;
  if (/1\/2|감자/.test(sp)) return 0.5;
  if (/3:1|3배/.test(sp)) return 3;
  if (/2:1|2배|무상증자|분할/.test(sp)) return 2;
  return 1;
};

const getAssetType = (card) => {
  if (!card) return "기타";
  const s = (card.sub || "") + (card.desc || "");
  if (isStock(card)) return "주식";
  if (RE_REALESTATE.test(s)) return "부동산";
  if (RE_BIZ.test(s)) return "사업";
  return "기타";
};

// ── 기회 카드 드릴다운 분류 ──
// 카테고리(Step 1) → 서브타입(Step 2) → 개별 카드(Step 3)
//
// classifyCardCategory(card) → "주식" | "부동산" | "사업" | "기타"
// getCardSubtype(card) → 카테고리 내부의 서브그룹 이름
//                        (예: 주식 "테슬라" / 부동산 "3/2 주택" / 사업 "작은 사업")
const classifyCardCategory = (card) => {
  if (!card) return "기타";
  if (isStock(card)) return "주식";
  return getAssetType(card); // 부동산 / 사업 / 기타
};

// 주식 종목명 추출 (sub에서 직접 — 대부분 sub가 종목명)
const getStockTicker = (card) => {
  if (!card) return "";
  return (card.sub || "").trim();
};

// 부동산 서브타입 그룹핑 (sub 패턴 기반)
const getRealEstateSubtype = (card) => {
  if (!card) return "기타";
  const s = (card.sub || "") + " " + (card.desc || "");
  if (/콘도/.test(s)) return "콘도 2/1";
  if (/3\/2|방3|욕실2/.test(s)) return "주택 3/2";
  if (/2가구/.test(s)) return "2가구 주택";
  if (/4가구/.test(s)) return "4가구 주택";
  if (/8가구/.test(s)) return "8가구 주택";
  if (/아파트.*단지|단지.*아파트|채.*아파트|아파트.*채/.test(s)) return "아파트 단지";
  if (/땅|평/.test(s)) return "땅";
  if (/Starter/i.test(s)) return "Starter House";
  return "기타 부동산";
};

// 사업 서브타입 (dealType + 카드 종류 기반)
// cardDealType: "deal1" = SMALL, "deal2" = BIG
// 🆕 BIG DEAL은 "동업 파트너 (지분 매입)" vs "사업체 매수"로 분리
//    - 동업: sub에 "동업("으로 시작 (자동차리스, 냉동피자, 병원확장, 샌드위치 등)
//    - 사업체: sub가 "쇼핑몰 / 세차장 / B&B / 게임방 / 빨래방 / 도넛 / 문구 도매" 등
const getBusinessSubtype = (card, cardDealType) => {
  if (cardDealType === "deal1") return "작은 사업 (SMALL)";
  if (cardDealType === "deal2") {
    const sub = (card?.sub || "").trim();
    // 동업 카드는 sub가 "동업(...)" 형식
    if (/^동업\(|^동업 /.test(sub)) return "동업 파트너 (지분 매입)";
    // 부동산 전문가 파트너십도 동업 계열 (사업으로 분류된 경우)
    if (/파트너십|파트너 매입|지분/.test(sub) || /지분 매입/.test(card?.desc || "")) {
      return "동업 파트너 (지분 매입)";
    }
    return "사업체 매수 (BIG)";
  }
  return "사업";
};

// 주식 서브타입 (종목명 + 증자/감자는 같은 종목 그룹에 묶음 별도 표시)
const getStockSubtype = (card) => {
  return getStockTicker(card);
};

// 통합 서브타입 추출 함수
const getCardSubtype = (card, cardDealType) => {
  const cat = classifyCardCategory(card);
  if (cat === "주식") return getStockSubtype(card);
  if (cat === "부동산") return getRealEstateSubtype(card);
  if (cat === "사업") return getBusinessSubtype(card, cardDealType);
  return "기타";
};

// ── MARKET 카드 드릴다운 분류 ──
// 카테고리: 부동산 매수제안 / 사업 매수제안 / 이벤트
// 이벤트 = 임차인 손상, 몰수, 금융위기, 금리 변동, 사업 CF 변화, 수리비 등
const RE_MK_EVENT_DAMAGE   = /임차인.*손상|자산.*손상/;
const RE_MK_EVENT_SEIZURE  = /몰수|권리 상실|대출.*모든/;
const RE_MK_EVENT_CRISIS   = /금융 위기|상장 폐지|상장폐지/;
const RE_MK_EVENT_RATE     = /이자율|인플레이션/;
const RE_MK_EVENT_CFCHANGE = /현금흐름.*\+|매출 증가/;
const RE_MK_EVENT_REPAIR   = /배관|수리|고장|지불/;

const classifyMarketCategory = (card) => {
  if (!card) return "이벤트";
  const s = (card.desc || "") + " " + (card.special || "");
  // ⭐ "사업체 매출 증가"는 사업 카테고리로 (이벤트 매칭보다 먼저)
  if (/사업체.*매출.*증가|사업체.*현금흐름.*\+/.test(s)) return "사업";
  // 이벤트 먼저 잡기 (특수 카드들)
  if (RE_MK_EVENT_DAMAGE.test(s) || RE_MK_EVENT_SEIZURE.test(s)
      || RE_MK_EVENT_CRISIS.test(s) || RE_MK_EVENT_RATE.test(s)
      || RE_MK_EVENT_CFCHANGE.test(s)) return "이벤트";
  // sell 없고 special만 있는 것도 이벤트로 간주 (수리비 등)
  if (!card.sell && card.special) return "이벤트";
  // 부동산/사업 매수제안 분기
  if (RE_REALESTATE.test(s)) return "부동산";
  if (/동업|파트너|소프트웨어|상품.*회사|세차|쇼핑몰|B&B|모텔|사업체/.test(s)) return "사업";
  return "이벤트"; // 그 외는 이벤트
};

// MARKET 서브타입 — 부동산
const getMarketRealEstateSubtype = (card) => {
  const s = (card.desc || "") + " " + (card.special || "");
  if (/콘도/.test(s)) return "콘도 2/1";
  if (/3\/2|주택 3\/2/.test(s)) return "주택 3/2";
  if (/다가구|가구당/.test(s)) return "다가구 주택";
  if (/아파트|1채당|세대당/.test(s)) return "아파트 단지";
  if (/땅|평/.test(s)) return "땅";
  return "기타 부동산";
};

// MARKET 서브타입 — 사업
const getMarketBusinessSubtype = (card) => {
  const s = (card.desc || "") + " " + (card.special || "");
  if (/사업체.*매출.*증가|사업체.*현금흐름.*\+/.test(s)) return "사업체 매출 증가";
  if (/동업|파트너|지분/.test(s)) return "동업 지분";
  if (/소프트웨어/.test(s)) return "소프트웨어";
  if (/상품.*회사|상품 판매/.test(s)) return "상품 회사";
  if (/세차/.test(s)) return "세차장";
  if (/쇼핑몰/.test(s)) return "쇼핑몰";
  if (/B&B|모텔/.test(s)) return "B&B / 모텔";
  return "기타 사업";
};

// MARKET 서브타입 — 이벤트
const getMarketEventSubtype = (card) => {
  const s = (card.desc || "") + " " + (card.special || "");
  if (RE_MK_EVENT_DAMAGE.test(s)) return "임차인 손상";
  if (RE_MK_EVENT_SEIZURE.test(s)) return "자산 몰수";
  if (RE_MK_EVENT_CRISIS.test(s)) return "금융 위기";
  if (RE_MK_EVENT_RATE.test(s)) return "금리/인플레이션";
  if (RE_MK_EVENT_CFCHANGE.test(s)) return "사업 CF 변화";
  if (RE_MK_EVENT_REPAIR.test(s)) return "수리/지출";
  return "기타 이벤트";
};

// MARKET 통합 서브타입 추출
const getMarketSubtype = (card) => {
  const cat = classifyMarketCategory(card);
  if (cat === "부동산") return getMarketRealEstateSubtype(card);
  if (cat === "사업") return getMarketBusinessSubtype(card);
  return getMarketEventSubtype(card);
};

const parseNum = (str) => parseInt(String(str || "0").replace(RE_NUM, "")) || 0;
const parseNumNeg = (str) => parseInt(String(str || "0").replace(RE_NUM_NEG, "")) || 0;

// ── 캐시된 숫자 포맷터 (toLocaleString 97회 → fmtNum 호출로 대체) ──
const _numFmt = new Intl.NumberFormat("en-US");
const fmtNum = (n) => _numFmt.format(n || 0);

// ── 카드 드롭다운 option 라벨 생성 (일관된 형식) ──
// 순서: 설명(최대 35자) → 💰총가격 → 🏦은행대출 → 💵착수금 → 📊현금흐름
// 빅딜/스몰딜 공통 적용
const buildCardOptionLabel = (c, maxDescLen = 35) => {
  if (!c) return "";
  const desc = (c.desc || "").substring(0, maxDescLen).trim();
  const priceNum = parseInt(String(c.price || "0").replace(/[^0-9-]/g, "")) || 0;
  const downNum = (() => {
    const d = c.down || "";
    const m = d.replace(/[^0-9]/g, "");
    if (d.includes("K")) return (parseInt(m) || 0) * 1000;
    return parseInt(m) || 0;
  })();
  const loanNum = (priceNum > 0 && downNum > 0) ? priceNum - downNum : 0;
  const parts = [desc];
  // 이모지 + 수치 (있는 것만)
  if (priceNum > 0) parts.push(`${_numFmt.format(priceNum)}`);
  if (loanNum > 0) parts.push(`${_numFmt.format(loanNum)}`);
  if (downNum > 0) parts.push(`${_numFmt.format(downNum)}`);
  if (c.cf) parts.push(`${c.cf}`);
  if (c.roi) parts.push(`${c.roi}`);
  if (c.sell) parts.push(`매각:${c.sell}`);
  if (c.special) parts.push(`[${c.special}]`);
  if (c.amount) parts.push(c.amount);
  return parts.filter(Boolean).join(" · ");
};

// ── MARKET 매칭 검증 테이블 (컴포넌트 외부, 렌더마다 재생성 방지) ──
// ⚠️ 순서 중요: 더 구체적인 규칙(다가구/아파트/Starter)을 먼저 체크
//   "다가구 주택 매수" 같은 카드가 "주택" 일반 규칙에 잡히지 않도록
const SELL_RULES = [
  // 🆕 가장 구체적인 규칙부터 (먼저 매칭되어야 함)
  { descRe: /다가구|가구당|노후 배관|배관 교체/, assetRe: /가구|다가구/, msg: "보유 중인 다가구 주택이 없습니다." },
  { descRe: /아파트.*단지|아파트.*매수|세대당/, assetRe: /아파트/, msg: "보유 중인 아파트 단지가 없습니다." },
  { descRe: /Starter|Start House/, assetRe: /Starter|Start/, msg: "보유 중인 Starter House가 없습니다." },
  { descRe: /콘도/, assetRe: /콘도/, msg: "보유 중인 콘도가 없습니다." },
  { descRe: /12,000평|24,000평|6,000평|땅/, assetRe: /땅|평/, msg: "보유 중인 땅이 없습니다." },
  { descRe: /동업.*파트너|지분/, assetRe: /동업|파트너/, msg: "보유 중인 동업 자산이 없습니다." },
  { descRe: /쇼핑몰/, assetRe: /쇼핑몰/, msg: "보유 중인 쇼핑몰이 없습니다." },
  { descRe: /세차장/, assetRe: /세차/, msg: "보유 중인 세차장이 없습니다." },
  { descRe: /B&B|모텔/, assetRe: /B&B|모텔/, msg: "보유 중인 B&B/모텔이 없습니다." },
  { descRe: /소프트웨어|상품.*회사|사업.*매수/, assetRe: /사업|부업/, msg: "보유 중인 사업체가 없습니다." },
  // 🆕 주택 3/2는 "다가구"가 desc에 없을 때만 매칭 (위에서 다가구가 먼저 catch)
  // 여기 도달했다는 건 다가구가 아니란 뜻이므로 주택 3/2 매칭으로 안전
  { descRe: /주택.*3\/2|3\/2.*주택|주택.*매수|주택.*팔라|이자율 하락/, assetRe: /주택(?!.*가구)|3\/2/, msg: "보유 중인 3/2 주택이 없습니다." },
];

// ── 액션 뱃지 스타일 맵 (삼항 체인 제거) ──
const ACTION_BADGE = {
  buy:         { bg: "#2E7D6330", color: "#3F7C61", label: "구매" },
  sell:        { bg: "#B87A1430", color: "#8C6412", label: "판매" },
  pass:        { bg: "#C0392B30", color: "#B4574A", label: "패스" },
  charity_yes: { bg: "#7C5AA630", color: "#8C6FA8", label: "기부함" },
  charity_no:  { bg: "var(--border)",   color: "var(--text-2)", label: "기부안함" },
  rights:      { bg: "#6B5AA630", color: "#7E6FB0", label: "권리판매" },
  na:          { bg: "var(--border)",   color: "var(--text-2)", label: "해당없음" },
  rest:        { bg: "#C0392B30", color: "#B4574A", label: "휴식" },
  hold:        { bg: "#3A6EA530", color: "#4A76A0", label: "홀딩" },
  split:       { bg: "#7361A830", color: "#7E6FB0", label: "증자/감자" },
};

// ── 주식 매각 공통 로직 (중복 제거) ──
const reduceStockShares = (assets, stockName, qty) => {
  const idx = assets.findIndex(a => a.type === "주식" && a.shares > 0 && a.name.includes(stockName));
  if (idx === -1) return assets;
  const updated = [...assets];
  if (updated[idx].shares <= qty) { updated.splice(idx, 1); }
  else { updated[idx] = { ...updated[idx], shares: updated[idx].shares - qty }; }
  return updated;
};

// ── findLast 폴리필 (구형 Safari/WebView 호환용) ──
const findLastSafe = (arr, pred) => {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (pred(arr[i])) return arr[i];
  }
  return undefined;
};

// ── 자산 고유 ID 생성기 (참조 동등성 의존 제거) ──
let _assetIdCounter = 0;
const makeAssetId = () => `a${Date.now()}-${++_assetIdCounter}`;

function simulate(totalTurns, deckKey) {
  const deck = DECKS[deckKey];
  let pos = 0;
  let charityTurns = 0;
  const log = [];

  // ── 보유 자산 추적 (MARKET 판매 가능 여부 판단용) ──
  const ownedAssets = []; // { name, type:"부동산"|"주식"|"사업", shares? }

  // 기회카드에서 자산 구매 시뮬레이션
  const simBuy = (card) => {
    if (!card) return;
    const type = getAssetType(card);
    if (type === "주식") {
      const qty = Math.floor(Math.random() * 100) + 10; // 10~110주 랜덤
      ownedAssets.push({ name: card.sub || "주식", type, shares: qty });
    } else if (type === "부동산" || type === "사업") {
      ownedAssets.push({ name: card.sub || card.desc?.substring(0, 20), type, cf: parseNumNeg(card.cf) });
    }
  };

  // MARKET 카드가 보유 자산과 매칭되는지 확인 (주식 카드는 MARKET에 없음)
  const canSellForMarket = (marketCard) => {
    if (!marketCard) return false;
    const desc = (marketCard.desc || "") + (marketCard.sell || "") + (marketCard.special || "");
    for (const rule of SELL_RULES) {
      if (rule.descRe.test(desc)) return ownedAssets.some(a => rule.assetRe.test(a.name));
    }
    return false;
  };

  // MARKET 카드로 매각 실행 (보유자산에서 제거)
  const simSell = (marketCard) => {
    if (!marketCard) return;
    const desc = (marketCard.desc || "") + (marketCard.sell || "") + (marketCard.special || "");
    for (const rule of SELL_RULES) {
      if (rule.descRe.test(desc)) {
        const idx = ownedAssets.findIndex(a => rule.assetRe.test(a.name));
        if (idx !== -1) { ownedAssets.splice(idx, 1); return; }
      }
    }
  };

  // ── 타인 마켓카드: 포아송 분포 기반 랜덤 배치 ──
  // 1) 이 게임에서 총 몇 번 나올지 포아송 분포로 결정 (평균 λ=8, 편차 큼)
  // 2) 그 횟수를 totalTurns에 랜덤 배치 → 몰릴 수도, 안 나올 수도 있음
  const poissonSample = (lambda) => {
    let L = Math.exp(-lambda), k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L);
    return k - 1;
  };
  const otherMarketTotal = poissonSample(4); // 평균 4회 (보수적), 실제 0~9회 편차
  // 랜덤하게 어느 턴에 배치할지 결정 (같은 턴에 2장 이상도 가능)
  const otherMarketSlots = {};
  for (let m = 0; m < otherMarketTotal; m++) {
    const slot = Math.floor(Math.random() * totalTurns) + 1;
    otherMarketSlots[slot] = (otherMarketSlots[slot] || 0) + 1;
  }

  for (let turn = 1; turn <= totalTurns; turn++) {
    // ── 타인의 마켓카드 (이번 턴에 배정된 수만큼 등장) ──
    const otherCount = otherMarketSlots[turn] || 0;
    for (let oc = 0; oc < otherCount; oc++) {
      const otherMarketCard = pick(deck.market);
      const canSell = canSellForMarket(otherMarketCard);
      const otherEntry = {
        turn, dice: [0], total: 0, pos: 0,
        cell: { pos: 0, type: "MARKET", label: "타인 마켓", icon: "", color: "#6B5AA6" },
        card: otherMarketCard, dealType: "타인MARKET",
        isOtherMarket: true,
        sold: canSell,
      };
      if (canSell) simSell(otherMarketCard);
      log.push(otherEntry);
    }

    // ── 내 턴 ──
    const dice = charityTurns > 0 ? [rollDie(), rollDie()] : [rollDie()];
    const total = dice.reduce((a, b) => a + b, 0);
    if (charityTurns > 0) charityTurns--;

    pos = ((pos + total - 1) % 24) + 1;
    const cell = BOARD[pos - 1];

    const entry = { turn, dice, total, pos, cell, card: null, dealType: null };

    if (cell.type === "OPPORTUNITY") {
      const progress = turn / totalTurns;
      const isDeal1 = Math.random() < (progress < 0.7 ? 0.7 : 0.3);
      if (isDeal1) {
        entry.card = pick(deck.deal1);
        entry.dealType = deck.deal1Name;
      } else {
        entry.card = pick(deck.deal2);
        entry.dealType = deck.deal2Name;
      }
      // 양수 ROI 또는 주식이면 70% 확률로 구매 (단, 무상증자/감자 카드는 보유 종목에만 적용)
      if (entry.card) {
        if (isSplitCard(entry.card)) {
          // 무상증자/감자 카드: 해당 종목 보유 시에만 적용, 보유 없으면 "해당없음"
          const stockName = (entry.card.sub || "").trim();
          const hasStock = ownedAssets.some(a => a.type === "주식" && (a.shares || 0) > 0 && a.name.includes(stockName));
          if (hasStock) {
            const mult = getSplitMultiplier(entry.card);
            // 보유 중인 해당 종목 주식 수량 조정 (실제 시뮬레이션)
            for (const a of ownedAssets) {
              if (a.type === "주식" && (a.shares || 0) > 0 && a.name.includes(stockName)) {
                a.shares = Math.floor(a.shares * mult);
              }
            }
            entry.splitApplied = true;
          } else {
            entry.splitApplied = false;
          }
        } else {
          const roi = parseNumNeg(entry.card.roi);
          const shouldBuy = (roi > 0 || isStock(entry.card)) && Math.random() < 0.7;
          if (shouldBuy) {
            simBuy(entry.card);
            entry.bought = true;
          }
        }
      }
    } else if (cell.type === "MARKET") {
      entry.card = pick(deck.market);
      entry.dealType = "MARKET";
      // 보유 자산과 매칭되는지 확인
      if (canSellForMarket(entry.card)) {
        simSell(entry.card);
        entry.sold = true;
      } else {
        entry.sold = false;
      }
    } else if (cell.type === "DOODAD") {
      entry.card = pick(deck.doodad);
      entry.dealType = "DOODAD";
    } else if (cell.type === "CHARITY") {
      charityTurns = 3;
    }

    log.push(entry);
  }
  return log;
}

const CELL_COLORS = {
  OPPORTUNITY: { bg: "#E8F1EA", border: "#8FBCA6", text: "#2E6F5E" }, // 세이지 — 실제 기회 카드 색
  PAYDAY:      { bg: "#FBF1DC", border: "#DDB86E", text: "#8A6212" }, // 웜 골드 — 월급 느낌
  MARKET:      { bg: "#E7EEF7", border: "#A4BFDC", text: "#33587F" }, // 소프트 블루 — 실제 마켓 카드 색
  DOODAD:      { bg: "#FBE9EF", border: "#E3AFC1", text: "#9C4463" }, // 분홍 — Kevin 지시
  CHARITY:     { bg: "#EFEAF8", border: "#BBA9DE", text: "#5B4A8C" }, // 라벤더
  BABY:        { bg: "#E6F2F7", border: "#A3CBDD", text: "#2F6377" }, // 하늘색 — 출산 축하
  DOWNSIZED:   { bg: "#FBEAE6", border: "#E3AFA4", text: "#9E4436" }, // 빨강 — 유지
};

// 한국어 라벨 맵 (삼항 체인 제거)
const CELL_LABELS = {
  OPPORTUNITY: "기회",
  PAYDAY: "페이데이",
  MARKET: "마켓",
  DOODAD: "두대드",
  CHARITY: "기부",
  BABY: "베이비",
  DOWNSIZED: "다운사이즈",
};

/* ═══════════════════════════════════════════════════
   직업 카드 데이터 (15장) — Kevin 제공 실데이터
   기본 필드:
     salary=월급, cashflow=월현금흐름, expense=총지출, childCost=자녀 1명당 양육비, savings=초기 저축
   부채 필드 (신규): Kevin 제공 국제캐쉬플로우강사협회 한국어판 카드
     liabilities.{homeMortgage|schoolLoan|carLoan|creditCard}: { principal, payment }
     - principal: 대출 원금 (상환 시 차감)
     - payment: 월 이자/상환액 (expense에 포함되어 있음. 상환하면 차감)
═══════════════════════════════════════════════════ */
// 직업 테이블은 @/lib/jobFinance 로 이동 (디브리핑·페르소나와 공유)

/* ═══════════════════════════════════════════════════
   공용 로딩 스피너 (주사위 회전 애니메이션)
   사용처: 인증 로딩, 디브리핑 분석, AI 코칭, 게임 저장/복구 등
═══════════════════════════════════════════════════ */
// 🆕 (2026-05) [PERF-3] DiceSpinner — memo로 감싸기
// 모든 props가 원시값(message, subMessage, size, fullScreen)이라 얕은 비교만으로 안전
// 효과: 로딩 중 부모 컴포넌트(AnalysisReport 등) 리렌더 시에도 스피너는 그대로 유지
const DiceSpinner = memo(function DiceSpinner({ message = "로딩 중...", subMessage = null, size = "md", fullScreen = false }) {
  const iconSize = size === "lg" ? 48 : size === "sm" ? 20 : 32;
  const msgSize = size === "lg" ? 15 : size === "sm" ? 11 : 13;
  const showArt = size === "lg" || fullScreen;
  const content = (
    <>
      {showArt ? (
        <div style={{ width: 196, maxWidth: "52vw", margin: "0 auto 6px" }}>
          <Illustration src="/illustrations/dice-cashflow.webp" className="cf-illust--fade" alt="" />
        </div>
      ) : (
        <div style={{
          fontSize: iconSize,
          marginBottom: size === "sm" ? 6 : 10,
          display: "inline-block",
          animation: "cfSpin 1s linear infinite",
        }}><Doodle name="dice" size={13} /></div>
      )}
      <style>{`@keyframes cfSpin { to { transform: rotate(360deg) } }`}</style>
      <p style={{ fontSize: msgSize, color: "var(--text-2)", margin: 0, fontWeight: 600 }}>{message}</p>
      {subMessage && <p style={{ fontSize: msgSize - 2, color: "var(--text-3)", margin: "4px 0 0" }}>{subMessage}</p>}
    </>
  );
  if (fullScreen) {
    return (
      <div style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}>{content}</div>
    );
  }
  return (
    <div style={{ textAlign: "center", padding: size === "lg" ? "40px 20px" : size === "sm" ? "14px 10px" : "30px 20px" }}>
      {content}
    </div>
  );
});

/* ═══════════════════════════════════════════════════
   은행 대출 UI 컴포넌트
   $1,000 단위, 월 10% 이자
   🆕 (2026-05) [PERF-3] memo로 감싸기
   원시 props(shortage/bankLoan/monthlyCF/currentInterest) + onLoan만 받음.
   onLoan이 부모에서 useCallback으로 안정화되면 진짜 효과 발생.
═══════════════════════════════════════════════════ */
const BankLoanUI = memo(function BankLoanUI({ shortage, bankLoan, monthlyCF, currentInterest, onLoan }) {
  // 대출 한도: 추가 이자가 남은 현금흐름을 초과하면 안됨
  // 남은 현금흐름 = monthlyCF - currentInterest
  // 추가 대출 × 10% ≤ 남은 현금흐름
  // 추가 대출 ≤ 남은 현금흐름 ÷ 0.1
  const remainingCF = Math.max(0, monthlyCF - currentInterest);
  const maxLoan = Math.floor(remainingCF / 0.1 / 1000) * 1000; // $1,000 단위로 내림
  const initialLoan = Math.min(Math.ceil(shortage / 1000) * 1000, maxLoan);
  const [loanAmount, setLoanAmount] = useState(Math.max(0, initialLoan));
  const monthlyInterest = Math.round(loanAmount * 0.1);
  const canLoan = maxLoan >= 1000;

  return (
    <div style={{ padding: "12px", background: "var(--surface-2)" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#B87A14", marginBottom: 8 }}><Doodle name="bank" size={11} /> 은행 대출</div>
      <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 4px" }}>
        $1,000 단위 · 월 10% 이자 · 부족금액 ${fmtNum(shortage)}
      </p>
      <p style={{ fontSize: 10, color: "var(--text-2)", margin: "0 0 8px" }}>
        대출 한도 ${fmtNum(maxLoan)} (월CF ${fmtNum(monthlyCF)} − 기존이자 ${fmtNum(currentInterest)} = 여유 ${fmtNum(remainingCF)})
      </p>

      {canLoan ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <button onClick={() => setLoanAmount(prev => Math.max(1000, prev - 1000))} style={{
              width: 36, height: 36, borderRadius: 8, border: "1px solid var(--border)",
              background: "var(--surface-2)", color: "var(--text-1)", fontSize: 18, cursor: "pointer",
            }}>−</button>
            <div style={{ flex: 1, textAlign: "center" }}>
              <div style={{ fontSize: 20, fontWeight: 900, color: "#8C6412" }}>${fmtNum(loanAmount)}</div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}>대출 금액 (한도 ${fmtNum(maxLoan)})</div>
            </div>
            <button onClick={() => setLoanAmount(prev => Math.min(maxLoan, prev + 1000))} style={{
              width: 36, height: 36, borderRadius: 8, border: "1px solid var(--border)",
              background: "var(--surface-2)", color: "var(--text-1)", fontSize: 18, cursor: "pointer",
            }}>+</button>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", marginBottom: 8, borderTop: "1px solid var(--border)" }}>
            <span style={{ fontSize: 10, color: "var(--text-3)" }}>월 이자 (10%)</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#B4574A" }}>−${fmtNum(monthlyInterest)}/월</span>
          </div>
          {bankLoan > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", marginBottom: 8 }}>
              <span style={{ fontSize: 10, color: "var(--text-3)" }}>기존 대출 잔액</span>
              <span style={{ fontSize: 10, color: "#B4574A" }}>${fmtNum(bankLoan)}</span>
            </div>
          )}
          <button onClick={() => {
            // 방어적 가드: 한도 초과·최소 금액 미달 시 실행 차단
            if (loanAmount < 1000 || loanAmount > maxLoan) {
              alert(`대출 불가: 한도(${fmtNum(maxLoan)})를 초과했거나 금액이 부족합니다.`);
              return;
            }
            onLoan(loanAmount);
          }} disabled={loanAmount < 1000 || loanAmount > maxLoan} style={{
            width: "100%", padding: "10px", borderRadius: 8, border: "none", cursor: (loanAmount >= 1000 && loanAmount <= maxLoan) ? "pointer" : "default",
            background: (loanAmount >= 1000 && loanAmount <= maxLoan) ? "#B87A14" : "var(--border)", color: (loanAmount >= 1000 && loanAmount <= maxLoan) ? "#000" : "var(--text-3b)", fontSize: 12, fontWeight: 800,
          }}>
             ${fmtNum(loanAmount)} 대출 실행 (월 −${fmtNum(monthlyInterest)})
          </button>
        </>
      ) : (
        <div style={{ padding: "10px 12px", borderRadius: 8, background: "#C0392B15", border: "1px solid #C0392B30" }}>
          <p style={{ fontSize: 11, color: "#B4574A", margin: 0, fontWeight: 600 }}><Doodle name="warning" size={11} /> 대출 불가</p>
          <p style={{ fontSize: 10, color: "var(--text-2)", margin: "4px 0 0" }}>
            월별 현금흐름(${fmtNum(monthlyCF)})에서 기존 이자(${fmtNum(currentInterest)})를 차감하면 여유가 ${fmtNum(remainingCF)}입니다. 추가 대출의 월 이자를 감당할 수 없습니다.
          </p>
        </div>
      )}
    </div>
  );
});

/* ═══════════════════════════════════════════════════
   턴 row 컴포넌트 — React.memo로 리렌더 최소화
   props가 바뀌지 않으면 재계산 안 함. 100턴 중 1개만 바뀌어도
   변경된 row 1개만 재렌더.
═══════════════════════════════════════════════════ */
const TurnRow = memo(function TurnRow({ t, i, isSub, onEdit, onDelete }) {
  const isPaydayPass = t.cellType === "PAYDAY_PASS";
  const isDownRest = t.cellType === "DOWNSIZED_REST";
  const isStockSell = t.cellType === "STOCK_SELL";
  const isExtSell = t.cellType === "EXT_SELL";
  const isExtraLoan = t.cellType === "EXTRA_LOAN";
  const isExtraSplit = t.cellType === "EXTRA_SPLIT";
  const isExtraWipe = t.cellType === "EXTRA_WIPE";
  const isExtraBuy = t.cellType === "EXTRA_BUY";
  const isExtraCash = t.cellType === "EXTRA_CASH";
  const isDebtRepay = t.cellType === "DEBT_REPAY";
  const colorKey = isPaydayPass ? "PAYDAY"
    : isDownRest ? "DOWNSIZED"
    : isStockSell ? "OPPORTUNITY"
    : isExtSell ? "MARKET"
    : isExtraLoan ? "PAYDAY"
    : isExtraSplit ? "OPPORTUNITY"
    : isExtraWipe ? "MARKET"
    : isExtraBuy ? "OPPORTUNITY"
    : isExtraCash ? "PAYDAY"
    : isDebtRepay ? "PAYDAY"
    : t.cellType;
  const cc = CELL_COLORS[colorKey] || CELL_COLORS.OPPORTUNITY;
  const specialLabel = isPaydayPass ? " PayDay 통과"
    : isDownRest ? " 다운사이즈 휴식"
    : isStockSell ? ` 주식 매각 — ${t.card?.sub || ""}`
    : isExtSell ? ` 외부 매도 — ${t.card?.sub || ""}`
    : isExtraLoan ? (t.action === "repay" ? " 은행 대출 상환" : " 은행 대출 받기")
    : isExtraSplit ? ` 증자/감자 (타인카드) — ${t.card?.sub || ""}`
    : isExtraWipe ? " 전 주식 상장폐지"
    : isExtraBuy ? (t._forfeited || t.action === "forfeit"
        ? ` 권리금 포기 — ${t._assetName || t.card?.sub || ""} (권리금만 지불)`
        : ` 권리금 인수 — ${t._assetName || t.card?.sub || ""}`)
    : isExtraCash ? ` 현금 보정 — ${t.card?.sub || ""}`
    : isDebtRepay ? ` 직업 부채 상환 — ${t._debtLabel || t.card?.sub || ""}`
    : null;
  const isSpecial = isPaydayPass || isDownRest;
  const isExtraType = isExtraLoan || isExtraSplit || isExtraWipe || isExtraBuy || isExtraCash || isDebtRepay;
  const entryIcon = isPaydayPass ? "money-bag"
    : isDownRest ? "arrow-down"
    : isStockSell ? "chart-up"
    : isExtSell ? "chart-bars"
    : isExtraLoan ? "bank"
    : isExtraSplit ? "chart-up"
    : isExtraWipe ? "chart-down"
    : isExtraBuy ? "briefcase"
    : isExtraCash ? "cash"
    : isDebtRepay ? "cash"
    : null;
  const padding = isSub ? "6px 10px" : "10px 12px";
  const radius = isSub ? 8 : 10;
  const bg = isPaydayPass ? "#8A621220"
    : isDownRest ? "#9E443610"
    : isStockSell ? "#2E6F5E18"
    : isExtSell ? "#33587F20"
    : cc.bg;
  const opacity = isSub ? 0.78 : 1;
  return (
    <div style={{ padding, borderRadius: radius, background: bg, border: `1px solid ${cc.border}30`, opacity }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {!isSub ? (
            <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: cc.border + "30", color: cc.text }}>
              T{t.turn}
            </span>
          ) : (
            <span style={{ fontSize: 11, color: "var(--text-3b)", marginRight: 2 }}>↳</span>
          )}
          <span style={{ display: "inline-flex", alignItems: "center" }}>
            {entryIcon ? <Doodle name={entryIcon} size={13} tone={cc.text} /> : <CellDoodle type={t.cellType} size={13} tone={cc.text} />}
          </span>
          {!isSpecial && !isStockSell && !isExtSell && !isExtraType && t.dice > 0 && t.boardPos > 0 && (() => {
            const fromPos = ((t.boardPos - t.dice - 1 + 24) % 24) + 1;
            const fromLabel = BOARD[fromPos - 1]?.label || "";
            const toLabel = BOARD[t.boardPos - 1]?.label || "";
            return (
              <span style={{ fontSize: 9, color: "var(--text-3b)", fontFamily: "monospace" }}>
                {fromLabel}(칸{fromPos})<span style={{ color: "var(--text-3b)" }}>→</span>{t.dice}<span style={{ color: "var(--text-3b)" }}>→</span>{toLabel}(칸{t.boardPos})
              </span>
            );
          })()}
          {!isSpecial && !isStockSell && !isExtSell && !isExtraType && t.boardPos > 0 && !(t.dice > 0) && (
            <span style={{ fontSize: 9, color: "var(--text-3b)" }}>
              {BOARD[t.boardPos - 1]?.label || ""}(칸{t.boardPos})
            </span>
          )}
          <span style={{ fontSize: isSub ? 10 : 11, color: cc.text }}>
            {(specialLabel || "").trim() || (t.card?.sub || t.cellType)}
          </span>
          {t.shares > 0 && <span style={{ fontSize: 9, color: "var(--text-2)" }}>{t.shares}주</span>}
          {t.time != null && <span style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 9, color: "#B87A14", marginLeft: 4 }}><Doodle name="timer" size={11} tone="#B87A14" />{fmtTime(t.time)}</span>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          
          {t.action && (() => {
            const badge = ACTION_BADGE[t.action] || ACTION_BADGE.hold;
            return <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 4, background: badge.bg, color: badge.color }}>{badge.label}</span>;
          })()}
          <button
            onClick={() => onEdit(i, t)}
            title="이 항목 편집"
            style={{
              padding: "2px 6px", borderRadius: 4, border: "none",
              background: "#2F5F8F40", color: "#4A76A0", cursor: "pointer",
              fontSize: 10, fontWeight: 700,
            }}
          ><Doodle name="pen" size={13} /></button>
          <button
            onClick={() => onDelete(i, isSub, t.turn)}
            title="이 항목 삭제"
            style={{
              padding: "2px 6px", borderRadius: 4, border: "none",
              background: "#9E443640", color: "#B4574A", cursor: "pointer",
              fontSize: 10, fontWeight: 700,
            }}
          ><Doodle name="trash" size={13} /></button>
        </div>
      </div>
      {(t.transaction || t.cashSnapshot != null) && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4, paddingTop: 4, borderTop: `1px solid ${cc.border}15` }}>
          {t.transaction && <span style={{ fontSize: 9, color: "var(--text-3)", flex: 1 }}>{t.transaction}</span>}
          {t.cashSnapshot != null && <span style={{ fontSize: 10, fontWeight: 700, color: t.cashSnapshot >= 0 ? "#8C6412" : "#B4574A" }}>${fmtNum(t.cashSnapshot)}</span>}
        </div>
      )}
    </div>
  );
});

/* ═══════════════════════════════════════════════════
   🆕 (2026-05) [PERF-2] 턴 로그 리스트 — memo로 감싼 별도 컴포넌트
   ═══════════════════════════════════════════════════
   목적:
     PlayMode가 3,954줄 + useState 54개로, 주사위 입력 한 글자만 바뀌어도
     기록 탭의 거대한 .map() 블록(턴 그룹×TurnRow)이 전부 리렌더됨.
     이 컴포넌트로 분리해서 props가 안 바뀌면 통째로 렌더 스킵.

   memo 동작 조건 (모두 충족):
     - turnGroups: 부모에서 useMemo로 안정화 ✅
     - onEditTurn / onDeleteTurn: 부모에서 useCallback으로 안정화 ✅
     → 다른 state 변경(주사위 입력, 카드 선택 등)은 이 컴포넌트를 건드리지 않음

   분리 효과: 게임 진행 중 입력창 타이핑 반응성 개선 (특히 턴 수 30+ 누적 시 큼)
═══════════════════════════════════════════════════ */
const TurnLogList = memo(function TurnLogList({ turnGroups, onEditTurn, onDeleteTurn }) {
  // 내부 렌더 함수 — props 안정성에 영향받지 않도록 memo 내부에 위치
  const renderTurnRow = (t, i, isSub) => (
    <TurnRow
      key={i}
      t={t}
      i={i}
      isSub={isSub}
      onEdit={onEditTurn}
      onDelete={onDeleteTurn}
    />
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {turnGroups.map((group, gIdx) => {
        const headerLabel = group.main
          ? `T${group.turnNum} 진행`
          : `T${group.turnNum} 대기 중 보조 행위`;
        return (
          <div key={gIdx} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {/* ── 그룹 헤더 ── */}
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "4px 2px",
              borderBottom: "1px solid var(--border)",
            }}>
              <span style={{
                fontSize: 11, fontWeight: 700, color: "var(--text-3)",
                letterSpacing: "0.03em",
              }}>
                ┌ {headerLabel}
              </span>
              <span style={{ flex: 1, borderBottom: "1px dashed var(--border)", marginTop: 2 }} />
            </div>
            {/* ── 메인 행 ── */}
            {group.main && renderTurnRow(group.main.entry, group.main.idx, false)}
            {/* ── 보조 행 묶음 ── */}
            {group.subs.length > 0 && (
              <div style={{
                display: "flex", flexDirection: "column", gap: 4,
                marginLeft: 16, paddingLeft: 10,
                borderLeft: "2px solid var(--border)",
              }}>
                {group.subs.map(s => renderTurnRow(s.entry, s.idx, true))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

/* ═══════════════════════════════════════════════════
   턴 편집 모달 — 각 turn entry의 주요 필드를 수정
   🆕 (2026-05) [PERF-3] memo로 감싸기
   props: turnIndex(원시), turn(객체-참조비교), onSave/onClose(함수).
   onSave/onClose가 부모에서 안정화되고 turn 객체가 같은 참조면 렌더 스킵.
═══════════════════════════════════════════════════ */
const TurnEditModal = memo(function TurnEditModal({ turnIndex, turn, onSave, onClose }) {
  // 편집 가능한 필드만 state로 관리. 미편집 필드는 원본 그대로 유지.
  const [transaction, setTransaction] = useState(turn.transaction || "");
  // 숫자 필드들 — 턴 타입별로 다르게 사용
  const [buyCost, setBuyCost] = useState(turn._buyCost ?? "");
  const [loan, setLoan] = useState(turn._loan ?? "");
  const [cf, setCf] = useState(turn._cf ?? "");
  const [deposit, setDeposit] = useState(turn._deposit ?? "");
  const [shares, setShares] = useState(turn.shares ?? "");
  const [pricePerShare, setPricePerShare] = useState(turn._pricePerShare ?? "");
  const [sellPrice, setSellPrice] = useState(turn._sellPrice ?? "");
  const [cost, setCost] = useState(turn._cost ?? "");
  const [loanAmount, setLoanAmount] = useState(turn._loanAmount ?? "");
  const [cashAmount, setCashAmount] = useState(turn._cashAmount ?? "");
  const [multiplier, setMultiplier] = useState(turn._multiplier ?? "");
  const [damageAmount, setDamageAmount] = useState(turn._damageAmount ?? "");

  const ct = turn.cellType;
  const action = turn.action;

  // 숫자 파싱 헬퍼
  const parseNumField = (v) => {
    if (v === "" || v == null) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };

  const handleSave = () => {
    // 원본을 복제해서 편집한 필드만 덮어씀
    const updated = { ...turn, transaction: transaction.trim() };

    const setIfNum = (key, value) => {
      const n = parseNumField(value);
      if (n != null) updated[key] = n;
    };

    // 턴 타입별 필드 반영
    if (ct === "OPPORTUNITY" && action === "buy") {
      setIfNum("_buyCost", buyCost);
      setIfNum("_loan", loan);
      setIfNum("_cf", cf);
      setIfNum("shares", shares);
      setIfNum("_pricePerShare", pricePerShare);
    } else if (ct === "OPPORTUNITY" && action === "sell") {
      setIfNum("shares", shares);
      setIfNum("_sellPrice", sellPrice);
    } else if (ct === "STOCK_SELL") {
      setIfNum("shares", shares);
      setIfNum("_sellPrice", sellPrice);
    } else if (ct === "EXT_SELL") {
      setIfNum("_sellPrice", sellPrice);
    } else if (ct === "MARKET") {
      // 🆕 MARKET sell은 카드의 sell 필드를 사용하므로 _sellPrice 저장 안 함
      if (action === "damage") setIfNum("_damageAmount", damageAmount);
    } else if (ct === "DOODAD") {
      setIfNum("_cost", cost);
    } else if (ct === "EXTRA_LOAN") {
      setIfNum("_loanAmount", loanAmount);
    } else if (ct === "EXTRA_CASH") {
      setIfNum("_cashAmount", cashAmount);
    } else if (ct === "EXTRA_SPLIT") {
      setIfNum("_multiplier", multiplier);
    } else if (ct === "EXTRA_BUY") {
      setIfNum("_deposit", deposit);
      setIfNum("_buyCost", buyCost);
      setIfNum("_cf", cf);
      setIfNum("_loan", loan);
    }

    onSave(updated);
  };

  // 편집 가능 필드 렌더링
  const renderFields = () => {
    const inputStyle = {
      width: "100%", padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border)",
      background: "var(--bg)", color: "var(--text-1)", fontSize: 12, outline: "none", boxSizing: "border-box",
    };
    const labelStyle = { fontSize: 10, color: "var(--text-3)", display: "block", marginBottom: 4, fontWeight: 600 };
    const numField = (label, value, setter, emoji = "") => (
      <div style={{ marginBottom: 10 }}>
        <label style={labelStyle}>{emoji} {label}</label>
        <input type="number" value={value} onChange={e => setter(e.target.value)} style={inputStyle} />
      </div>
    );

    if (ct === "OPPORTUNITY" && action === "buy") {
      const isStockBuy = turn.card && (turn.card.sub || "").length > 0 && !turn.card.cf;
      return (
        <>
          {isStockBuy ? (
            <>
              {numField("매수 주식 수량", shares, setShares, "")}
              {numField("주당 가격 ($)", pricePerShare, setPricePerShare, "")}
            </>
          ) : (
            <>
              {numField("착수금 ($)", buyCost, setBuyCost, "")}
              {numField("은행 대출 ($)", loan, setLoan, "")}
              {numField("월 현금흐름 ($)", cf, setCf, "")}
            </>
          )}
        </>
      );
    }
    if (ct === "OPPORTUNITY" && action === "sell") {
      return (
        <>
          {numField("매각 수량", shares, setShares, "")}
          {numField("매각가 ($/주)", sellPrice, setSellPrice, "")}
        </>
      );
    }
    if (ct === "STOCK_SELL") {
      return (
        <>
          {numField("매각 수량", shares, setShares, "")}
          {numField("매각가 ($/주)", sellPrice, setSellPrice, "")}
        </>
      );
    }
    if (ct === "EXT_SELL") {
      return numField("매각가 ($)", sellPrice, setSellPrice, "");
    }
    if (ct === "MARKET" && action === "sell") {
      // 🆕 카드의 고정 매각가는 수정 불가 (읽기 전용 표시)
      const cardFixed = turn.card?.sell ? parseNum(turn.card.sell) : (turn._sellPrice || 0);
      return (
        <div style={{ padding: "8px 10px", borderRadius: 8, background: "#B87A1410", border: "1px solid #B87A1430" }}>
          <div style={{ fontSize: 10, color: "#8C6412", fontWeight: 700, marginBottom: 2 }}>
             카드 고정 매각가 (수정 불가)
          </div>
          <div style={{ fontSize: 14, color: "#8C6412", fontWeight: 800 }}>
            ${fmtNum(cardFixed)}
          </div>
        </div>
      );
    }
    if (ct === "MARKET" && action === "damage") {
      return numField("손상 지불액 ($)", damageAmount, setDamageAmount, "");
    }
    if (ct === "DOODAD") {
      return numField("지출 금액 ($)", cost, setCost, "");
    }
    if (ct === "EXTRA_LOAN") {
      return numField(turn.action === "repay" ? "상환 금액 ($)" : "대출 금액 ($)", loanAmount, setLoanAmount, "");
    }
    if (ct === "EXTRA_CASH") {
      return numField("보정 금액 ($, 양수=입금)", cashAmount, setCashAmount, "");
    }
    if (ct === "EXTRA_SPLIT") {
      return numField("배율 (2=증자, 0.5=감자)", multiplier, setMultiplier, "");
    }
    if (ct === "EXTRA_BUY") {
      return (
        <>
          {numField("권리금 ($)", deposit, setDeposit, "")}
          {numField("착수금 ($)", buyCost, setBuyCost, "")}
          {numField("월 현금흐름 ($)", cf, setCf, "")}
          {numField("은행 대출 ($)", loan, setLoan, "")}
        </>
      );
    }
    // 편집 불가 타입 (PAYDAY/BABY/CHARITY/DOWNSIZED)
    return (
      <div style={{ padding: 12, borderRadius: 8, background: "var(--bg)", border: "1px dashed var(--border)", textAlign: "center" }}>
        <p style={{ fontSize: 12, color: "var(--text-3)", margin: 0 }}>
          이 턴({ct})은 숫자 필드 편집이 불필요합니다.
        </p>
        <p style={{ fontSize: 10, color: "var(--text-2)", margin: "4px 0 0" }}>
          메모만 수정할 수 있습니다. 삭제하려면 취소 후 삭제 버튼을 사용하세요.
        </p>
      </div>
    );
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)",
      display: "flex", alignItems: "center", justifyContent: "center",
      zIndex: 1000, padding: 20,
    }} onClick={onClose}>
      <div style={{
        width: "100%", maxWidth: 440, background: "var(--surface)",
        borderRadius: 16, border: "1px solid var(--border)", padding: 24,
        maxHeight: "90vh", overflowY: "auto",
      }} onClick={e => e.stopPropagation()}>
        <div style={{ marginBottom: 16 }}>
          <h2 style={{ fontSize: 16, fontWeight: 900, color: "var(--text-1)", margin: 0 }}>
             T{turn.turn} 턴 편집
          </h2>
          <p style={{ fontSize: 10, color: "var(--text-2)", margin: "4px 0 0" }}>
            턴 타입: {ct} {action ? `· ${action}` : ""}
          </p>
          <p style={{ fontSize: 10, color: "var(--text-3)", margin: "8px 0 0", padding: "6px 10px", borderRadius: 6, background: "#3A6EA515", border: "1px solid #3A6EA530" }}>
            ℹ 숫자를 바꾸면 현금·자산·대출이 자동 재계산됩니다.
          </p>
        </div>

        {renderFields()}

        {/* 메모 (transaction) 공통 편집 */}
        <div style={{ marginTop: 10, marginBottom: 16 }}>
          <label style={{ fontSize: 10, color: "var(--text-3)", display: "block", marginBottom: 4, fontWeight: 600 }}><Doodle name="memo" size={10} /> 메모 (기록 설명)</label>
          <textarea
            value={transaction}
            onChange={e => setTransaction(e.target.value)}
            rows={2}
            style={{
              width: "100%", padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border)",
              background: "var(--bg)", color: "var(--text-1b)", fontSize: 11, outline: "none", boxSizing: "border-box",
              fontFamily: "inherit", resize: "vertical",
            }}
          />
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{
            flex: 1, padding: "10px", borderRadius: 8, border: "1px solid var(--border)",
            background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 700, cursor: "pointer",
          }}><Doodle name="cross" size={13} /> 취소</button>
          <button onClick={handleSave} style={{
            flex: 2, padding: "10px", borderRadius: 8, border: "none",
            background: "#3A6EA5", color: "#fff", fontSize: 13, fontWeight: 800, cursor: "pointer",
          }}><Doodle name="save" size={13} /> 저장 (자동 재계산)</button>
        </div>
      </div>
    </div>
  );
});

/* ═══════════════════════════════════════════════════
   PlayMode 컴포넌트
═══════════════════════════════════════════════════ */
function PlayMode({ version, currentPlayer, onSaveGame, onReviewPrompt, reviewClickedSessions, isContestMode = false, authUser = null, isAdmin = false }) {
  const deck = DECKS[version];
  const [job, setJob] = useState(null);
  // 직업 선택 직후 재생되는 RPG 오프닝 컷신 (보드로 들어가기 전)
  const [openingOpen, setOpeningOpen] = useState(false);
  const [turnLog, setTurnLog] = useState([]);
  const [currentTurn, setCurrentTurn] = useState(1);
  const [boardPos, setBoardPos] = useState(0); // 현재 보드 위치 (0=시작, 1~24)
  const [diceInput, setDiceInput] = useState(""); // 주사위 숫자 입력
  const [diceConfirmed, setDiceConfirmed] = useState(false); // 주사위 확정 여부
  const [passedPaydays, setPassedPaydays] = useState(0); // 이번 턴에 지나간 페이데이 수
  const [cellType, setCellType] = useState("");
  const [dealType, setDealType] = useState("deal1");
  const [selectedCard, setSelectedCard] = useState(null);
  const [selectedCardKey, setSelectedCardKey] = useState(null); // 덱 안 카드의 고유 키 (중복 배제·되돌리기용)
  const [action, setAction] = useState(null);
  const [shares, setShares] = useState("");
  const [sellPriceInput, setSellPriceInput] = useState(0);
  const [rightsPrice, setRightsPrice] = useState(0);

  // ── 실행 전 한 번 더 확인 (턴 확정·매수·매각·대출·상환) ──
  // { title, summary: [{label,value,tone}], note, warning, confirmLabel, run }
  const [actionConfirm, setActionConfirm] = useState(null);
  const actionConfirmRef = useRef(null);
  const askConfirm = useCallback((opts) => {
    actionConfirmRef.current = opts;
    setActionConfirm(opts);
  }, []);
  const closeConfirm = useCallback(() => {
    actionConfirmRef.current = null;
    setActionConfirm(null);
  }, []);
  const runConfirmedAction = useCallback(() => {
    const run = actionConfirmRef.current?.run;
    actionConfirmRef.current = null;
    setActionConfirm(null);
    if (run) setTimeout(run, 0);
  }, []);
  // 🆕 부채발생 두대드 카드(세탁기/카라반)의 결제 방식 선택: "cash" | "debt" | null
  // 카드 선택 시 기본값 "debt"(카드 텍스트 그대로) — 사용자가 "cash"로 바꿀 수 있음
  const [debtCardPayment, setDebtCardPayment] = useState(null);
  const [gameEnded, setGameEnded] = useState(false); // 쥐경주 탈출 시 true
  const [gameSaved, setGameSaved] = useState(false); // 게임 저장 완료 시 true (디브리핑 버튼 활성화 조건)
  const [savedGameKey, setSavedGameKey] = useState(null); // 저장된 게임 key (analysis 저장용)
  const [gameSaving, setGameSaving] = useState(false); // 저장 버튼 클릭 후 응답 대기 중
  const [playSessionId, setPlaySessionId] = useState(null); // 후기 버튼용 세션 ID
  // 초기 대출 (job 선택 시점의 옵션 — turnLog 바깥 상태로 유지)
  const [initialLoan, setInitialLoan] = useState(0);
  const [viewTab, setViewTab] = useState("input"); // "input"|"assets"|"history"
  const [timerOn, setTimerOn] = useState(true); // 타이머 켜기/끄기
  const [startTime, setStartTime] = useState(null);
  const [elapsed, setElapsed] = useState(0); // 초 단위

  // ─── 되돌리기(Undo) ──────────────────────────────
  // 턴을 잘못 입력했을 때 직전 상태로 되돌린다.
  // 스냅샷에는 위치·턴 수·이벤트 로그와 그로부터 파생되는 모든 재무 상태가 포함된다.
  const [undoStack, setUndoStack] = useState([]);
  const [undoNotice, setUndoNotice] = useState(null);
  const [dicePair, setDicePair] = useState([null, null]); // 기부 후 주사위 2개 모드
  const undoTimerRef = useRef(null);
  const dicePreMoveRef = useRef(null); // 주사위 확정 직전 위치 (잘못 골랐을 때 복원용)

  // 🆕 미저장 상태에서 페이지 떠나려 할 때 경고 (5턴 이상 진행 시)
  // 자동 저장(gameSession)이 있어도 영구 저장(window.storage)이 안 되어 있으면
  // 디브리핑/페르소나 진단/PDF가 모두 막히므로, 사용자에게 저장을 환기시킴
  useEffect(() => {
    if (gameSaved || turnLog.length < 5) return;
    const handleBeforeUnload = (e) => {
      const message = " 게임 저장 안 됨!\n\n진행 중인 게임이 있습니다. '게임 저장' 버튼을 누르지 않으면 디브리핑/PDF/페르소나 진단을 받을 수 없어요.\n\n정말 떠나시겠습니까?";
      e.preventDefault();
      e.returnValue = message;
      return message;
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [gameSaved, turnLog.length]);

  // 타인 마켓카드 기반 외부 매도용 입력 (document.getElementById 대신 controlled state)
  const [reSellIdx, setReSellIdx] = useState(0);
  const [reSellPrice, setReSellPrice] = useState("");
  const [stockSellQty, setStockSellQty] = useState({});    // { [assetIndex]: qty }
  const [stockSellPrice, setStockSellPrice] = useState({}); // { [assetIndex]: price }

  // ─── 2차 작업 (딜러 도구) UI state ───
  const [dealerToolsOpen, setDealerToolsOpen] = useState(false);
  const dealerToolsRef = useRef(null); // 빠른 접근 버튼으로 스크롤할 대상
  // 턴 편집 모달: { index, turn } | null
  const [editingTurn, setEditingTurn] = useState(null);
  const [extraTool, setExtraTool] = useState(null); // "split" | "wipe" | "buy" | "cash" | null
  const [extraSplitName, setExtraSplitName] = useState("");
  const [extraSplitMultiplier, setExtraSplitMultiplier] = useState("2");
  const [extraBuyName, setExtraBuyName] = useState("");
  const [extraBuyCost, setExtraBuyCost] = useState("");
  const [extraBuyCF, setExtraBuyCF] = useState("");
  const [extraBuyType, setExtraBuyType] = useState("사업");
  const [extraBuyLoan, setExtraBuyLoan] = useState("");

  // ─── 카드 선택 드릴다운 state (기회/권리금 인수 공용 패턴) ───
  const [cardCategory, setCardCategory] = useState(null); // "주식"|"부동산"|"사업"|null
  const [cardSubtype, setCardSubtype] = useState(null);   // 종목/주택타입/딜크기 등
  // MARKET 카드 드릴다운 state
  const [marketCategory, setMarketCategory] = useState(null); // "부동산"|"사업"|"이벤트"|null
  const [marketSubtype, setMarketSubtype] = useState(null);
  // 권리금 인수용 별도 드릴다운 state
  const [extraBuyCategory, setExtraBuyCategory] = useState(null); // "부동산"|"사업"|null
  const [extraBuySubtype, setExtraBuySubtype] = useState(null);
  const [extraBuySelectedCard, setExtraBuySelectedCard] = useState(null);
  const [extraBuySelectedKey, setExtraBuySelectedKey] = useState(null);
  // 권리금 인수 2단계 전환 (Step 1: 권리금 입력 / Step 2: 구매-포기 결정)
  const [extraBuyStep, setExtraBuyStep] = useState(1);     // 1 | 2
  const [extraBuyDeposit, setExtraBuyDeposit] = useState(0);  // Step 2로 넘어갈 때 지불한 권리금 저장
  const [extraBuyExtraLoan, setExtraBuyExtraLoan] = useState(0); // Step 2에서 추가 대출 받은 금액
  const [extraCashAmount, setExtraCashAmount] = useState("");
  const [extraCashReason, setExtraCashReason] = useState("");

  // 타이머: 직업 선택 시 시작, timerOn일 때만 카운트
  useEffect(() => {
    if (!job || !startTime || !timerOn) return;
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [job, startTime, timerOn]);

  // 🆕 (2026-05) [PERF-4-A] jobData useMemo화
  // 이전: 매 렌더마다 JOBS(15개) 선형 탐색 + 새 참조 반환
  //       → gameState useMemo의 [jobData] deps가 매번 새 참조 → computeGameState 매 렌더 재실행
  // 이후: job 문자열이 안 바뀌면 같은 참조 반환 → gameState useMemo가 실제로 작동
  // 효과: turnLog가 30+ 누적된 후반부일수록 큼 (computeGameState가 모든 턴을 재시뮬)
  const jobData = useMemo(
    () => (job ? JOBS.find(j => j.name === job) : null),
    [job]
  );

  // ═════════════════════════════════════════════════
  // 🎮 파생 재무 상태 (엔진 기반 재계산)
  // ═════════════════════════════════════════════════
  // turnLog + initialLoan 으로부터 매 렌더 시 자동 재계산.
  // cash/assets/totalCF/babies/bankLoan/loanInterest/totalExpense 등은 전부 이 useMemo에서 파생.
  const gameState = useMemo(
    () => computeGameState(jobData, turnLog, { initialLoan }),
    [jobData, turnLog, initialLoan]
  );
  const {
    cash,
    assets,
    totalCF,
    babies,
    bankLoan,
    loanInterest,
    totalExpense,
    charityTurnsRemaining,
    downsizeRestRemaining,
  } = gameState;
  // 기존 코드와의 변수명 호환
  const charityTurns = charityTurnsRemaining;
  const downsizeRestTurns = downsizeRestRemaining;
  const baseExpense = jobData ? jobData.expense : 0;
  const childTotal = jobData ? babies * jobData.childCost : 0;
  const passiveIncome = totalCF;
  const escaped = totalCF > totalExpense;

  // ═════════════════════════════════════════════════
  // ↶ 되돌리기(Undo) — 턴 진행 전 상태 스냅샷
  // ═════════════════════════════════════════════════
  // 현금·수입/지출·자산/부채는 모두 turnLog에서 파생되므로
  // turnLog와 입력 UI 상태를 함께 스냅샷하면 한 번에 정확히 원복된다.
  const UNDO_LIMIT = 30;

  const buildSnapshot = () => ({
    turnLog, currentTurn, boardPos, diceInput, diceConfirmed, passedPaydays, cellType, dealType,
    selectedCard, action, shares, sellPriceInput, rightsPrice, debtCardPayment, initialLoan,
    selectedCardKey,
    gameEnded, gameSaved, savedGameKey, viewTab, cardCategory, cardSubtype, marketCategory, marketSubtype,
    extraBuyStep, extraBuyDeposit, extraBuyExtraLoan, extraBuyCategory, extraBuySubtype, extraBuySelectedCard, extraBuySelectedKey,
    reSellIdx, reSellPrice, stockSellQty, stockSellPrice, dicePair,
  });

  const pushUndo = (label = "직전 동작") => {
    // 저장까지 끝난 게임은 기록이 확정되므로 되돌리지 않는다.
    if (gameSaved) return;
    const snap = { ...buildSnapshot(), label, at: Date.now() };
    setUndoStack(prev =>
      prev.length >= UNDO_LIMIT ? [...prev.slice(prev.length - UNDO_LIMIT + 1), snap] : [...prev, snap]
    );
  };

  const showUndoNotice = (msg) => {
    setUndoNotice(msg);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setUndoNotice(null), 3200);
  };

  const applySnapshot = (snap) => {
    if (!snap) return;
    setTurnLog(snap.turnLog || []);
    setCurrentTurn(snap.currentTurn || 1);
    setBoardPos(snap.boardPos ?? 0);
    setDiceInput(snap.diceInput || "");
    setDiceConfirmed(!!snap.diceConfirmed);
    setPassedPaydays(snap.passedPaydays || 0);
    setCellType(snap.cellType || "");
    setDealType(snap.dealType || "deal1");
    setSelectedCard(snap.selectedCard || null);
    setSelectedCardKey(snap.selectedCardKey || null);
    setAction(snap.action ?? null);
    setShares(snap.shares || "");
    setSellPriceInput(snap.sellPriceInput || 0);
    setRightsPrice(snap.rightsPrice || 0);
    setDebtCardPayment(snap.debtCardPayment ?? null);
    setInitialLoan(snap.initialLoan || 0);
    setGameEnded(!!snap.gameEnded);
    setGameSaved(!!snap.gameSaved);
    setSavedGameKey(snap.savedGameKey || null);
    setViewTab(snap.viewTab || "input");
    setCardCategory(snap.cardCategory || null);
    setCardSubtype(snap.cardSubtype || null);
    setMarketCategory(snap.marketCategory || null);
    setMarketSubtype(snap.marketSubtype || null);
    setExtraBuyStep(snap.extraBuyStep || 1);
    setExtraBuyDeposit(snap.extraBuyDeposit || 0);
    setExtraBuyExtraLoan(snap.extraBuyExtraLoan || 0);
    setExtraBuyCategory(snap.extraBuyCategory || null);
    setExtraBuySubtype(snap.extraBuySubtype || null);
    setExtraBuySelectedCard(snap.extraBuySelectedCard || null);
    setExtraBuySelectedKey(snap.extraBuySelectedKey || null);
    setReSellIdx(snap.reSellIdx || 0);
    setReSellPrice(snap.reSellPrice || "");
    setStockSellQty(snap.stockSellQty || {});
    setStockSellPrice(snap.stockSellPrice || {});
    setDicePair(snap.dicePair || [null, null]);

    // 자동 저장 상태도 함께 맞춘다. 턴이 하나도 안 남으면 진행 세션을 지운다.
    if ((snap.turnLog || []).length === 0) {
      try { deleteGameSession(authUser?.id); } catch (e) { /* noop */ }
      try { clearLocalGameSession(authUser?.id); } catch (e) { /* noop */ }
    }
  };

  const canUndo = undoStack.length > 0 && !gameSaved;

  const handleUndo = () => {
    if (!canUndo) return;
    const snap = undoStack[undoStack.length - 1];
    applySnapshot(snap);
    setUndoStack(prev => prev.slice(0, -1));
    showUndoNotice(`${snap.label} 되돌렸습니다`);
  };

  const cardList = useMemo(() => 
    cellType === "OPPORTUNITY" ? (dealType === "deal1" ? deck.deal1 : deck.deal2) : cellType === "MARKET" ? deck.market : cellType === "DOODAD" ? deck.doodad : []
  , [cellType, dealType, deck]);

  // ── 덱 카드 키 · 이미 뽑힌 카드 ─────────────────────────────
  // 카드는 덱에 한 장씩만 존재 → 한 번 뽑힌 카드는 다음 선택지에서 빠진다.
  // turnLog에서 파생하므로 되돌리기(Undo)로 턴을 지우면 카드도 자동으로 덱에 돌아온다.
  const cardSource = cellType === "OPPORTUNITY" ? (dealType === "deal1" ? "d1" : "d2")
    : cellType === "MARKET" ? "mk" : cellType === "DOODAD" ? "dd" : "";
  const cardKeyAt = (c, src = cardSource, list = cardList) => {
    const idx = list.indexOf(c);
    return idx >= 0 && src ? `${src}#${idx}` : null;
  };
  const usedCardKeys = useMemo(
    () => new Set(turnLog.map(t => t._cardKey).filter(Boolean)),
    [turnLog]
  );

  // 카드에 보여줄 재무 정보 (실제 보드게임 카드의 2열 정보칸)
  const cardFieldsFor = (card, type = cellType) => {
    if (!card) return [];
    const fields = [];
    if (type === "OPPORTUNITY") {
      if (isStock(card)) {
        const desc = String(card.desc || "");
        const split = isSplitCard(card);
        // 📋 주식 카드 하단 정보칸 — 실물 카드와 같은 2×2 순서
        //   ① 왼쪽 위: 종목명(예: 테슬라)      ② 오른쪽 위: 시장가(현재 카드 가격)
        //   ③ 왼쪽 아래: 배당금(없음/금액)      ④ 오른쪽 아래: 시장거래가($5~$30)
        if (card.sub) fields.push({ label: "", value: String(card.sub), heading: true });
        if (!split && card.price && /^\s*\$/.test(String(card.price))) {
          fields.push({ label: "시장가", value: String(card.price) });
        }
        if (!split) {
          const stockMeta = stockMetaFromText(desc);
          if (stockMeta.dividend) fields.push({ label: "배당금", value: stockMeta.dividend });
          if (stockMeta.market) fields.push({ label: "시장거래가", value: stockMeta.market });
        }
        if (card.cf) fields.push({ label: "현금흐름", value: String(card.cf) });
        // 옵션 카드 (202덱 모더나·애플 Call/Put) — 옵션가·행사가
        const optPrice = desc.match(/옵션가\s*주당\s*(\$[0-9,]+)/);
        if (optPrice) fields.push({ label: "옵션가", value: optPrice[1] });
        const strike = desc.match(/주당\s*(\$[0-9,]+)에\s*(구매|팔)/);
        if (strike) fields.push({ label: strike[2] === "구매" ? "행사가(매수)" : "행사가(매도)", value: strike[1] });
        // 거래 조건 (옵션·공매도·누구나 매도 등 카드별 제한)
        if (/공매도/.test(desc)) fields.push({ label: "거래 조건", value: "공매도 의무매수" });
        else if (/풋\s*옵션|콜옵션|콜 옵션|풋 옵션/.test(desc)) fields.push({ label: "거래 조건", value: "옵션 보유자" });
        else if (/이 카드를 뽑은 사람과/.test(desc)) fields.push({ label: "거래 조건", value: "카드 뽑은 사람·옵션 보유자" });
        else if (/모든 사람들은? 이 가격에 팔 수 있다/.test(desc)) fields.push({ label: "거래 조건", value: "누구나 매도 가능" });
        if (split) fields.push({ label: "주식 수량", value: card.special || (getSplitMultiplier(card) >= 1 ? "2배 무상증자" : "1/2 감자") });
        return fields;
      }
      const price = parseNum(card.price);
      const down = extractDown(card);
      const cf = parseNumNeg(card.cf);
      if (price > 0) fields.push({ label: "가 격", value: `$${fmtNum(price)}` });
      if (price > 0 || down > 0) {
        fields.push({ label: "착수금", value: `$${fmtNum(down)}` });
        fields.push({ label: "은행융자", value: `$${fmtNum(Math.max(0, price - down))}` });
      }
      if (cf !== 0) fields.push({ label: "현금흐름", value: `${cf > 0 ? "+" : "-"}$${fmtNum(Math.abs(cf))}`, tone: cf >= 0 ? "#2C5540" : "#8A3A4E" });
      else if (card.cf) fields.push({ label: "현금흐름", value: String(card.cf) });
      return fields;
    }
    if (type === "MARKET") {
      if (card.sell) fields.push({ label: "매각가", value: String(card.sell) });
      const m = String(card.desc || "").match(/시장가는?\s*(\$[0-9,]{1,}(?:\s*~\s*\$[0-9,]{1,})?)/);
      if (m) fields.push({ label: "시장가", value: m[1] });
      if (card.amount) fields.push({ label: "금액", value: String(card.amount) });
      return fields;
    }
    if (type === "DOODAD") {
      if (card.amount) fields.push({ label: "지출", value: String(card.amount) });
      if (RE_DEBT_OPTION_CARD.test(String(card.desc || ""))) fields.push({ label: "결제", value: "현금/부채" });
      return fields;
    }
    return fields;
  };

  // 아직 안 뽑힌 카드만 (드로다운 단계별)
  const availableCardOptions = useMemo(() => (
    cardList
      .map((c, i) => ({ card: c, key: cardSource ? `${cardSource}#${i}` : `x#${i}` }))
      .filter(({ key }) => !usedCardKeys.has(key))
  ), [cardList, cardSource, usedCardKeys]);


  // ── 기회 카드 드릴다운용 파생 ──
  // 카테고리별 카드 개수 (Step 1 버튼에 표시)
  const cardCategoriesWithCounts = useMemo(() => {
    if (cellType !== "OPPORTUNITY") return [];
    const acc = { "주식": 0, "부동산": 0, "사업": 0, "기타": 0 };
    for (const c of cardList) {
      if (usedCardKeys.has(cardKeyAt(c))) continue; // 이미 뽑힌 카드 제외
      const cat = classifyCardCategory(c);
      acc[cat] = (acc[cat] || 0) + 1;
    }
    return ["주식", "부동산", "사업", "기타"].filter(k => acc[k] > 0).map(k => ({ key: k, count: acc[k] }));
  }, [cardList, cellType]);

  // 선택된 카테고리 안의 서브타입별 카드 개수 (Step 2 버튼에 표시)
  const cardSubtypesWithCounts = useMemo(() => {
    if (cellType !== "OPPORTUNITY" || !cardCategory) return [];
    const acc = new Map();
    for (const c of cardList) {
      if (usedCardKeys.has(cardKeyAt(c))) continue;
      if (classifyCardCategory(c) !== cardCategory) continue;
      const sub = getCardSubtype(c, dealType);
      acc.set(sub, (acc.get(sub) || 0) + 1);
    }
    return Array.from(acc.entries()).map(([key, count]) => ({ key, count }));
  }, [cardList, cardCategory, cellType, dealType]);

  // 🆕 서브타입이 1개뿐이면 자동 선택 (사업 카테고리에서 BIG/SMALL 한 종류만 있을 때 단계 스킵)
  useEffect(() => {
    if (cellType === "OPPORTUNITY" && cardCategory && !cardSubtype && cardSubtypesWithCounts.length === 1) {
      setCardSubtype(cardSubtypesWithCounts[0].key);
    }
  }, [cellType, cardCategory, cardSubtype, cardSubtypesWithCounts]);

  // 선택된 카테고리+서브타입으로 필터링된 실제 카드 (Step 3 목록)
  const filteredCards = useMemo(() => {
    if (cellType !== "OPPORTUNITY") return cardList;
    return cardList.filter(c => {
      if (cardCategory && classifyCardCategory(c) !== cardCategory) return false;
      if (cardSubtype && getCardSubtype(c, dealType) !== cardSubtype) return false;
      return true;
    });
  }, [cardList, cardCategory, cardSubtype, cellType, dealType]);

  // ── MARKET 카드 드릴다운 파생 ──
  const marketCategoriesWithCounts = useMemo(() => {
    if (cellType !== "MARKET") return [];
    const acc = { "부동산": 0, "사업": 0, "이벤트": 0 };
    for (const c of cardList) {
      if (usedCardKeys.has(cardKeyAt(c))) continue;
      const cat = classifyMarketCategory(c);
      if (acc[cat] !== undefined) acc[cat]++;
    }
    return ["부동산", "사업", "이벤트"].filter(k => acc[k] > 0).map(k => ({ key: k, count: acc[k] }));
  }, [cardList, cellType]);

  const marketSubtypesWithCounts = useMemo(() => {
    if (cellType !== "MARKET" || !marketCategory) return [];
    const acc = new Map();
    for (const c of cardList) {
      if (usedCardKeys.has(cardKeyAt(c))) continue;
      if (classifyMarketCategory(c) !== marketCategory) continue;
      const sub = getMarketSubtype(c);
      acc.set(sub, (acc.get(sub) || 0) + 1);
    }
    return Array.from(acc.entries()).map(([key, count]) => ({ key, count }));
  }, [cardList, marketCategory, cellType]);

  const filteredMarketCards = useMemo(() => {
    if (cellType !== "MARKET") return cardList;
    const filtered = cardList.filter(c => {
      if (marketCategory && classifyMarketCategory(c) !== marketCategory) return false;
      if (marketSubtype && getMarketSubtype(c) !== marketSubtype) return false;
      return true;
    });
    // 동일 카드 통합: sell 값 + desc + special 조합으로 중복 제거
    // 매각 카드 중 같은 매각가·같은 설명을 가진 것은 한 번만 표시
    const seen = new Map();
    for (const c of filtered) {
      // 통합 키: sell 값 + desc 핵심부 (앞 20자) + special
      const key = `${c.sell || ""}|${(c.desc || "").substring(0, 20)}|${c.special || ""}`;
      if (!seen.has(key)) {
        seen.set(key, c);
      }
    }
    return Array.from(seen.values());
  }, [cardList, marketCategory, marketSubtype, cellType]);

  // 카드 선택기 목록 — 이미 뽑힌 카드는 제외
  const oppAvailableOptions = useMemo(() => (
    filteredCards
      .map(c => ({ card: c, key: cardKeyAt(c) }))
      .filter(x => x.key && !usedCardKeys.has(x.key))
  ), [filteredCards, usedCardKeys, cardList, cardSource]);

  const marketAvailableOptions = useMemo(() => (
    filteredMarketCards
      .map(c => ({ card: c, key: cardKeyAt(c) }))
      .filter(x => x.key && !usedCardKeys.has(x.key))
  ), [filteredMarketCards, usedCardKeys, cardList, cardSource]);

  // ── 권리금 인수 드릴다운용 파생 ──
  // 카드 풀: SMALL + BIG 전체. 주식/증자감자 제외 (부동산/사업만).
  // 각 카드에 원본 deal 정보를 함께 기록 (서브타입 계산용).
  const extraBuyCardPool = useMemo(() => {
    const small = (deck.deal1 || []).map(c => ({ card: c, dealType: "deal1" }));
    const big = (deck.deal2 || []).map(c => ({ card: c, dealType: "deal2" }));
    return [...small, ...big].filter(({ card }) => {
      if (isStock(card)) return false;
      if (isSplitCard(card)) return false;
      const cat = classifyCardCategory(card);
      return cat === "부동산" || cat === "사업";
    });
  }, [deck]);

  const extraBuyCategoriesWithCounts = useMemo(() => {
    const acc = { "부동산": 0, "사업": 0 };
    for (const { card } of extraBuyCardPool) {
      const cat = classifyCardCategory(card);
      if (acc[cat] !== undefined) acc[cat]++;
    }
    return ["부동산", "사업"].filter(k => acc[k] > 0).map(k => ({ key: k, count: acc[k] }));
  }, [extraBuyCardPool]);

  const extraBuySubtypesWithCounts = useMemo(() => {
    if (!extraBuyCategory) return [];
    const acc = new Map();
    for (const { card, dealType: dt } of extraBuyCardPool) {
      if (classifyCardCategory(card) !== extraBuyCategory) continue;
      const sub = getCardSubtype(card, dt);
      acc.set(sub, (acc.get(sub) || 0) + 1);
    }
    return Array.from(acc.entries()).map(([key, count]) => ({ key, count }));
  }, [extraBuyCardPool, extraBuyCategory]);

  const extraBuyFilteredCards = useMemo(() => {
    return extraBuyCardPool.filter(({ card, dealType: dt }) => {
      if (extraBuyCategory && classifyCardCategory(card) !== extraBuyCategory) return false;
      if (extraBuySubtype && getCardSubtype(card, dt) !== extraBuySubtype) return false;
      return true;
    });
  }, [extraBuyCardPool, extraBuyCategory, extraBuySubtype]);

  // 주사위 확정 → 보드 이동 + 페이데이 통과 처리
  const confirmDice = () => {
    const diceVal = parseInt(diceInput) || 0;
    const maxDice = charityTurns > 0 ? 12 : 6;
    if (diceVal < 1 || diceVal > maxDice) return;

    // 주사위를 잘못 골랐을 때 이동 전 상태로 정확히 되돌리기 위한 기록
    dicePreMoveRef.current = { boardPos, passedPaydays, cellType };
    pushUndo(`T${currentTurn} 주사위`);

    const oldPos = boardPos;
    const newPos = ((boardPos + diceVal - 1) % 24) + 1;

    // 지나간 칸 중 페이데이 체크 (현재 위치 다음 칸부터 도착 칸까지)
    let payCount = 0;
    for (let step = 1; step <= diceVal; step++) {
      const checkPos = ((boardPos + step - 1) % 24) + 1;
      if (checkPos !== newPos && BOARD[checkPos - 1].type === "PAYDAY") {
        payCount++;
      }
    }

    // 지나간 페이데이 수는 passedPaydays로 추적. 실제 현금 반영은 addTurn에서
    // createPaydayPassTurn으로 turnLog에 적재되며, 파생 상태가 자동 재계산.

    setBoardPos(newPos);
    setPassedPaydays(payCount);
    const landedCell = BOARD[newPos - 1];
    setCellType(landedCell.type);
    setDiceConfirmed(true);
    setSelectedCard(null);
    setAction(null);
    setShares("");
    setSellPriceInput(0);
    setDicePair([null, null]);
  };

  // 주사위 눈금 클릭 — 한 개 모드 / 기부 후 두 개 모드
  // 이미 눌린 눈금을 한 번 더 누르면 선택이 풀린다 (같은 자리에서 바로 고쳐 고를 수 있게)
  const pickDie = (n, row = 0) => {
    if (charityTurns > 0) {
      const next = row === 0
        ? [dicePair[0] === n ? null : n, dicePair[1]]
        : [dicePair[0], dicePair[1] === n ? null : n];
      setDicePair(next);
      setDiceInput(next[0] != null && next[1] != null ? String(next[0] + next[1]) : "");
    } else if (parseInt(diceInput) === n) {
      // 같은 눈금을 다시 누르면 취소 — 그리고 다시 고르기
      setDicePair([null, null]);
      setDiceInput("");
    } else {
      setDicePair([null, null]);
      setDiceInput(String(n));
    }
  };

  // 주사위 확정(이동) 후 잘못 골랐을 때 — 이동 전 상태로 되돌리고 다시 고르게 한다.
  // confirmDice가 남긴 되돌리기 스냅샷이 최상단이면 그것으로 복원한다 (가장 정확).
  const revertDiceRoll = () => {
    const top = undoStack[undoStack.length - 1];
    if (top && top.label === `T${currentTurn} 주사위`) {
      handleUndo();
      showUndoNotice("주사위를 다시 고를 수 있어요");
      return;
    }
    const pre = dicePreMoveRef.current;
    if (pre) {
      setBoardPos(pre.boardPos);
      setPassedPaydays(pre.passedPaydays || 0);
      setCellType(pre.cellType || "");
    }
    setDiceConfirmed(false);
    setSelectedCard(null);
    setSelectedCardKey(null);
    setAction(null);
  };

  // 카드 선택기에서 카드를 탭했을 때
  const chooseCard = (card, key) => {
    setSelectedCard(card);
    setSelectedCardKey(key || null);
    setShares("");
    setSellPriceInput(card ? parseNum(card.price) : 0);
    setRightsPrice(0);
    setAction(card && isSplitCard(card) ? "split" : null);
    setDebtCardPayment(card && parseDebtOptionCard(card) ? "debt" : null);
  };

  // 권리금 인수(딜러 도구)에서 카드 선택
  const chooseExtraBuyCard = (card, key) => {
    setExtraBuySelectedCard(card || null);
    setExtraBuySelectedKey(key || null);
    if (!card) return;
    const down = extractDown(card);
    const price = parseNum(card.price);
    const cf = parseNumNeg(card.cf);
    const loan = price > 0 ? price - down : 0;
    setExtraBuyName(card.sub || "");
    const depositBase = down > 0 ? down : price;
    setExtraBuyCost(String(Math.round(depositBase * 0.1)));
    setExtraBuyCF(String(cf));
    setExtraBuyLoan(String(loan));
    setExtraBuyType(classifyCardCategory(card) === "부동산" ? "부동산" : "사업");
  };

  const checkSellEligibility = (card) => {
    if (!card) return { eligible: true, message: "" };
    // MARKET 카드에는 주식이 없으므로 부동산/사업만 매칭
    const desc = (card.desc || "") + (card.sell || "") + (card.special || "");
    for (const rule of SELL_RULES) {
      if (rule.descRe.test(desc) && !assets.some(a => rule.assetRe.test(a.name))) {
        return { eligible: false, message: rule.msg };
      }
    }
    return { eligible: true, message: "" };
  };

  const sellCheck = (cellType === "MARKET" && selectedCard && action === "sell") ? checkSellEligibility(selectedCard) : { eligible: true, message: "" };

  // ── MARKET 카드 자동 해당없음: 선택된 카드가 매도 제안인데 매도 가능 자산이 없으면 action을 자동 "na"로 설정
  useEffect(() => {
    if (cellType !== "MARKET" || !selectedCard) return;
    const cardText = (selectedCard.desc || "") + (selectedCard.special || "");

    // 🔧 배관 카드: 다가구 보유 시 damage, 미보유 시 na
    if (RE_PLUMBING.test(cardText)) {
      const hasMultiFamily = assets.some(a =>
        a.type === "부동산" && /가구|다가구/.test(a.name)
      );
      const target = hasMultiFamily ? "damage" : "na";
      if (action !== target) setAction(target);
      return;
    }

    // 임차인 자산 손상 카드는 건너뜀 (자체 판정)
    if (RE_DAMAGE.test(cardText)) return;

    // 매도 제안 카드에서 보유 자산이 없으면 자동 "na"
    const canSell = checkSellEligibility(selectedCard);
    if (!canSell.eligible && action !== "na") {
      setAction("na");
    }
  }, [selectedCard, cellType]); // action을 deps에 넣지 않음 (무한 루프 방지)

  // 종목별 보유 주식 수량
  const getOwnedShares = (card) => {
    if (!card) return 0;
    const name = (card.sub || "").trim();
    return assets.filter(a => a.type === "주식" && a.shares > 0 && a.name.includes(name)).reduce((s, a) => s + (a.shares || 0), 0);
  };

  const extractDown = (card) => {
    if (!card) return 0;
    const d = card.down || "";
    if (d) {
      const m = d.replace(RE_NUM, "");
      if (d.includes("K")) return (parseInt(m) || 0) * 1000;
      return parseInt(m) || 0;
    }
    // 🆕 down 필드가 없을 때 폴백
    // 1) desc에 "(대출 없음)" 또는 "대출 없음"이 있으면 price 전체가 착수금
    //    예: "부업으로 사업 시작" 카드 → 착수금 = price
    const desc = card.desc || "";
    if (/대출\s*없음/.test(desc) && card.price) {
      return parseNum(card.price);
    }
    // 2) desc에서 "착수금 $X,XXX" 형태로 명시되어 있으면 추출
    const downMatch = desc.match(/착수금\s*\$([0-9]{1,3}(?:,[0-9]{3})*|[0-9]+)/);
    if (downMatch) {
      return parseInt(downMatch[1].replace(/,/g, "")) || 0;
    }
    return 0;
  };

  const extractLoan = (card) => {
    if (!card) return 0;
    const price = parseNum(card.price);
    const down = extractDown(card);
    // 🆕 down이 $0이어도 loan은 정상 계산 (price - down)
    // 게임 카드 중 일부는 down=$0, loan=price (100% 대출 매수)
    // 예: "구 시가지의 3/2 집을 고속도로 관리 공단에서 내놓았다" 카드
    return price > 0 ? price - down : 0;
  };

  const extractStockCost = (card, qty) => {
    if (!card || !isStock(card)) return 0;
    return parseNum(card.price) * (parseInt(qty) || 0);
  };

  const getBuyCost = () => {
    if (!selectedCard) return 0;
    if (isStock(selectedCard)) return extractStockCost(selectedCard, parseInt(shares) || 0);
    return extractDown(selectedCard);
  };

  const buyCost = getBuyCost();
  
  // 🆕 (2025-05) 게임 룰: 같은 턴에 받은 대출의 이자는 다음 PAYDAY부터 차감
  // 시나리오: 현금 $3,000, 착수금 $5,000 → $2,000 대출 → 즉시 -$200 이자 차감 → 또 부족 → 또 대출 (무한루프)
  // 
  // 해결: 이번 턴(currentTurn)에 발생한 EXTRA_LOAN의 이자를 양쪽 모두에서 보정:
  //   1. totalExpense (월별 현금흐름 계산용) - 이자만큼 빼기
  //   2. cash (매수 판정용) - 만약 gameStateEngine이 즉시 이자 차감한다면 그만큼 더하기
  //
  // gameStateEngine이 대출 시 cash에서 이자를 즉시 빼는지 확실하지 않으나,
  // 안전하게 양쪽 모두 보정하여 사용자 경험 보장
  const thisTurnNewLoanInterest = turnLog
    .filter(t => t.cellType === "EXTRA_LOAN" && t.turn === currentTurn && t.action !== "repay")
    .reduce((sum, t) => sum + Math.round((t.loanAmount || 0) * 0.1), 0);
  
  // 보정된 totalExpense: 이번 턴 새 대출 이자 제외 (다음 PAYDAY부터 차감되므로)
  const adjustedTotalExpense = Math.max(0, totalExpense - thisTurnNewLoanInterest);
  
  // 🆕 (2025-05) 월급 통과 후 매수 케이스: 게임 룰상 월급은 매수보다 먼저 받음
  // passedPaydays > 0이면 paydayAmount를 미리 cash에 가산해 매수 가능 판정
  // 실제 turnLog 저장 시에도 paydayLogs가 entry 앞에 오므로 일관성 유지
  // 🆕 adjustedTotalExpense 사용 - 같은 턴 새 대출 이자는 다음 PAYDAY부터 차감
  const passedPaydayAmount = (passedPaydays > 0 && jobData)
    ? passedPaydays * (jobData.salary + totalCF - adjustedTotalExpense)
    : 0;
  
  // 🆕 cash 보정: 같은 턴 새 대출 이자가 cash에서 즉시 차감되었다면 다시 더해줌
  // (gameStateEngine 동작에 따라 다를 수 있어, 안전하게 보정)
  const adjustedCash = cash + thisTurnNewLoanInterest;
  
  const effectiveCash = adjustedCash + passedPaydayAmount;
  const cashCheck = (cellType === "OPPORTUNITY" && selectedCard && action === "buy") ? 
    { 
      enough: effectiveCash >= buyCost, 
      shortage: Math.max(0, buyCost - effectiveCash), 
      message: buyCost > 0 
        ? `현금 $${fmtNum(cash)}${thisTurnNewLoanInterest > 0 ? ` (이번 턴 이자 $${fmtNum(thisTurnNewLoanInterest)} 차감 면제)` : ""}${passedPaydayAmount > 0 ? ` (+월급통과 $${fmtNum(passedPaydayAmount)})` : ""} / 필요 $${fmtNum(buyCost)} → ${effectiveCash >= buyCost ? "구매 가능" : `$${fmtNum(buyCost - effectiveCash)} 부족`}` 
        : "" 
    } :
    { enough: true, shortage: 0, message: "" };

  // ── 실행 전 확인 팝업에 띄울 요약 (게임 상태를 바꾸는 실행 직전 값) ──
  const buildTurnSummary = () => {
    const rows = [];
    const cellLabel = CELL_LABELS[cellType] || "실행";
    rows.push({ label: "턴", value: `T${currentTurn} · 칸 ${boardPos || "-"}${diceInput ? ` · 주사위 ${diceInput}` : ""}` });
    rows.push({ label: "칸 종류", value: cellLabel });
    if (passedPaydays > 0) rows.push({ label: "페이데이 통과", value: `${passedPaydays}회` });
    if (selectedCard) rows.push({ label: "카드", value: selectedCard.sub || String(selectedCard.desc || "").slice(0, 26) });

    if (cellType === "OPPORTUNITY" && selectedCard) {
      const qty = parseInt(shares) || 0;
      if (action === "buy") {
        if (isStock(selectedCard)) {
          rows.push({ label: "매수", value: `${(selectedCard.sub || "주식").trim()} ${qty}주 × ${selectedCard.price}` });
          rows.push({ label: "지출", value: `-$${fmtNum(buyCost)}`, tone: "#9E4436" });
        } else {
          const cf = parseNumNeg(selectedCard.cf);
          rows.push({ label: "매수 자산", value: `${getAssetType(selectedCard)} · ${(selectedCard.sub || "").trim()}` });
          rows.push({ label: "착수금", value: `-$${fmtNum(extractDown(selectedCard))}`, tone: "#9E4436" });
          rows.push({ label: "현금흐름", value: `${cf >= 0 ? "+" : "-"}$${fmtNum(Math.abs(cf))}/월`, tone: cf >= 0 ? "#2C5540" : "#8A3A4E" });
        }
      } else if (action === "sell" && isStock(selectedCard)) {
        rows.push({ label: "매각", value: `${(selectedCard.sub || "주식").trim()} ${qty}주 × $${sellPriceInput || 0}` });
        rows.push({ label: "입금", value: `+$${fmtNum((sellPriceInput || 0) * qty)}`, tone: "#2C5540" });
      } else if (action === "rights") {
        rows.push({ label: "권리 판매", value: `+$${fmtNum(rightsPrice || 0)}`, tone: "#2C5540" });
      } else if (action === "pass") {
        rows.push({ label: "선택", value: "패스 (구매하지 않음)" });
      } else if (action === "split") {
        rows.push({ label: "주식 수량", value: getSplitMultiplier(selectedCard) >= 1 ? "무상증자 ×2" : "1/2 감자" });
      }
    } else if (cellType === "MARKET" && selectedCard) {
      if (action === "sell") rows.push({ label: "매각", value: selectedCard.sell ? `카드 조건 매각 (${selectedCard.sell})` : "카드 조건 매각", tone: "#2C5540" });
      else if (action === "hold") rows.push({ label: "선택", value: "보유 (팔지 않음)" });
      else rows.push({ label: "선택", value: "해당없음 (턴만 진행)" });
    } else if (cellType === "DOODAD" && selectedCard) {
      const isChildCard = RE_CHILD_DOODAD.test(selectedCard.desc || "");
      const amt = parseNum(selectedCard.amount);
      rows.push({ label: "지출", value: `-$${fmtNum(isChildCard ? amt * babies : amt)}`, tone: "#9E4436" });
      if (isChildCard) rows.push({ label: "자녀 수", value: `${babies}명 × $${fmtNum(amt)}` });
    } else if (cellType === "PAYDAY") {
      const paydayAmount = jobData ? (jobData.salary + totalCF - totalExpense) : 0;
      rows.push({ label: "수입", value: `+$${fmtNum(paydayAmount)}`, tone: "#2C5540" });
    } else if (cellType === "CHARITY") {
      if (action === "charity_yes") {
        const totalIncome = (jobData?.salary || 0) + totalCF;
        rows.push({ label: "기부", value: `-$${fmtNum(Math.round(totalIncome * 0.1))}`, tone: "#9E4436" });
        rows.push({ label: "효과", value: "주사위 2개 × 3턴" });
      } else {
        rows.push({ label: "선택", value: "기부하지 않음" });
      }
    } else if (cellType === "BABY") {
      rows.push({ label: "자녀 수", value: `${babies} → ${Math.min(babies + 1, 3)}명` });
      rows.push({ label: "양육비", value: `-$${fmtNum(jobData?.childCost || 0)}/월` });
    } else if (cellType === "DOWNSIZED") {
      rows.push({ label: "지출", value: `-$${fmtNum(totalExpense)}`, tone: "#9E4436" });
      rows.push({ label: "효과", value: "이후 2턴 휴식" });
    }
    return rows;
  };

  // 턴 기록 버튼 → 한 번 더 확인 후 실제 기록
  const handleRecordTurn = () => {
    askConfirm({
      title: `턴 ${currentTurn} 기록 — ${CELL_LABELS[cellType] || "실행"}`,
      summary: buildTurnSummary(),
      warning: (cellType === "OPPORTUNITY" && action === "buy" && !cashCheck.enough)
        ? `현금이 $${fmtNum(cashCheck.shortage)} 부족합니다. 대출을 먼저 받아야 합니다.`
        : undefined,
      note: "실행을 누르면 턴이 기록되고 다음 턴으로 넘어갑니다. 잘못 기록했으면 기록에서 되돌릴 수 있습니다.",
      confirmLabel: `턴 ${currentTurn} 기록`,
      run: addTurn,
    });
  };

  const addTurn = () => {
    if (!selectedCard && !["PAYDAY","CHARITY","BABY","DOWNSIZED"].includes(cellType)) return;

    const sharesNum = parseInt(shares) || 0;
    const time = timerOn ? elapsed : null;
    const dice = parseInt(diceInput) || 0;
    const turn = currentTurn;
    const dealTypeName = cellType === "OPPORTUNITY"
      ? (dealType === "deal1" ? deck.deal1Name : deck.deal2Name)
      : cellType;

    let entry = null;
    let transaction = "";
    let splitApplied = null; // 무상증자/감자: true=보유중적용, false=미보유해당없음, null=해당없음
    let soldAssetInfo = null; // MARKET 매각 시 실제 매각된 자산 정보 (AI 브리핑용)
    let extraLoanEntry = null; // 부채발생 두대드 카드의 별도 대출 entry (옵션 B 선택 시)

    // ── OPPORTUNITY ──
    if (cellType === "OPPORTUNITY" && action === "buy" && selectedCard) {
      const cf = parseNumNeg(selectedCard.cf);
      const type = getAssetType(selectedCard);
      const down = isStock(selectedCard) ? extractStockCost(selectedCard, sharesNum) : extractDown(selectedCard);
      const loan = isStock(selectedCard) ? 0 : extractLoan(selectedCard);
      const assetName = type === "주식"
        ? (selectedCard.sub || "주식")
        : (selectedCard.sub || selectedCard.desc?.substring(0, 20) || "자산");
      entry = createBuyTurn({
        turn, boardPos, dice, passedPaydays, dealType: dealTypeName, card: selectedCard,
        buyCost: down, cf: type === "주식" ? 0 : cf, assetType: type, assetName,
        shares: type === "주식" ? sharesNum : undefined,
        stockPrice: type === "주식" ? (selectedCard.price || "") : undefined,
        loan, time,
      });
      transaction = type === "주식"
        ? `${selectedCard.sub||"주식"} ${sharesNum}주 구매 @${selectedCard.price} → -$${fmtNum(down)}`
        : `${assetName} 구매 착수금 -$${fmtNum(down)} / CF +$${cf}/월`;
    }
    else if (cellType === "OPPORTUNITY" && action === "sell" && selectedCard && isStock(selectedCard)) {
      const sellTotal = sellPriceInput * sharesNum;
      entry = createSellStockTurn({
        turn, boardPos, dice, passedPaydays, dealType: dealTypeName, card: selectedCard,
        stockName: (selectedCard.sub || "").trim(),
        sellQty: sharesNum, sellPrice: sellPriceInput,
        time,
      });
      transaction = `${selectedCard.sub||"주식"} ${sharesNum}주 매각 @$${sellPriceInput} → +$${fmtNum(sellTotal)}`;
    }
    else if (cellType === "OPPORTUNITY" && action === "rights" && selectedCard) {
      // rights 전용 팩토리가 없으므로 OPPORTUNITY action:rights entry를 직접 구성
      entry = {
        turn, cellType: "OPPORTUNITY", boardPos, dice, passedPaydays,
        dealType: dealTypeName, card: selectedCard, action: "rights",
        time,
        _schemaVersion: SCHEMA_VERSION,
        _rightsPrice: rightsPrice,
      };
      transaction = `권리판매 +$${fmtNum(rightsPrice)}`;
    }
    else if (cellType === "OPPORTUNITY" && action === "pass") {
      entry = {
        turn, cellType: "OPPORTUNITY", boardPos, dice, passedPaydays,
        dealType: dealTypeName, card: selectedCard, action: "pass",
        time,
        _schemaVersion: SCHEMA_VERSION,
      };
      transaction = `${selectedCard?.sub||"카드"} 패스`;
    }
    // ── 무상증자/감자 ──
    else if (cellType === "OPPORTUNITY" && action === "split" && selectedCard && isSplitCard(selectedCard)) {
      const mult = getSplitMultiplier(selectedCard);
      const stockName = (selectedCard.sub || "").trim();
      const owned = assets.filter(a => a.type === "주식" && a.shares > 0 && a.name.includes(stockName));
      if (owned.length > 0) {
        const totalBefore = owned.reduce((s, a) => s + (a.shares || 0), 0);
        const totalAfter = mult >= 1 ? Math.floor(totalBefore * mult) : Math.round(totalBefore * mult);
        entry = {
          turn, cellType: "OPPORTUNITY", boardPos, dice, passedPaydays,
          dealType: dealTypeName, card: selectedCard, action: "split",
          time,
          _schemaVersion: SCHEMA_VERSION,
          _stockName: stockName,
          _multiplier: mult,
        };
        transaction = mult >= 1
          ? `${selectedCard.sub} 무상증자 ${totalBefore}주 → ${totalAfter}주 (×${mult})`
          : `${selectedCard.sub} 감자 ${totalBefore}주 → ${totalAfter}주 (×${mult})`;
        splitApplied = true;
      } else {
        // 보유 없음: 재계산에 영향 없는 pass-유사 entry
        entry = {
          turn, cellType: "OPPORTUNITY", boardPos, dice, passedPaydays,
          dealType: dealTypeName, card: selectedCard, action: "split",
          time,
          _schemaVersion: SCHEMA_VERSION,
          _stockName: stockName,
          _multiplier: 1, // 무효 — 재계산에 영향 없음
        };
        transaction = `${selectedCard.sub} ${mult >= 1 ? "무상증자" : "감자"} — 보유 없음, 해당 없음`;
        splitApplied = false;
      }
    }
    // ── MARKET ──
    else if (cellType === "MARKET" && action === "sell" && selectedCard) {
      // SELL_RULES로 매칭되는 보유 자산 찾기
      const desc = (selectedCard.desc || "") + (selectedCard.sell || "") + (selectedCard.special || "");
      let sellAsset = null;
      for (const rule of SELL_RULES) {
        if (rule.descRe.test(desc)) {
          sellAsset = findLastSafe(assets, a => a.type !== "주식" && rule.assetRe.test(a.name));
          if (sellAsset) break;
        }
      }
      if (!sellAsset) sellAsset = findLastSafe(assets, a => a.type !== "주식");

      // 🆕 매각가 추출: 이자율 하락 카드는 특수 공식, 나머지는 카드의 sell 필드
      let sellPrice = 0;
      const isRateDrop = /이자율 하락/.test(desc);
      if (isRateDrop && sellAsset) {
        // 이자율 하락 차익 = 주택가격 + $50,000 - 대출
        const assetPrice = parseNum(sellAsset.price || sellAsset.cost || 0);
        const assetLoanForCalc = sellAsset.loan || 0;
        sellPrice = assetPrice + 50000 - assetLoanForCalc;
      } else if (selectedCard.sell) {
        sellPrice = parseNum(selectedCard.sell);
      } else {
        const priceMatch = (selectedCard.desc || "").match(/\$([0-9]{1,3}(?:,[0-9]{3})*)/);
        if (priceMatch) sellPrice = parseInt(priceMatch[1].replace(/,/g, "")) || 0;
      }
      if (sellAsset) {
        const assetLoan = sellAsset.loan || 0;
        // 이자율 하락 카드의 sellPrice는 이미 net proceeds (대출 제외된 차익). 중복 차감 방지
        const netProceeds = isRateDrop ? sellPrice : Math.max(0, sellPrice - assetLoan);
        soldAssetInfo = { name: sellAsset.name, type: sellAsset.type, cf: sellAsset.cf, sellPrice };
        entry = createMarketSellTurn({
          turn, boardPos, dice, passedPaydays, card: selectedCard,
          assetId: sellAsset.id,
          sellPrice: isRateDrop ? sellPrice + assetLoan : sellPrice,
          assetCF: sellAsset.cf,
          assetLoan,
          time,
        });
        transaction = isRateDrop
          ? `${sellAsset.name}(${sellAsset.type}) 매각 차익 $${fmtNum(netProceeds)} (공식: 가격 + $50K - 대출)`
          : `${sellAsset.name}(${sellAsset.type}) 매각 $${fmtNum(sellPrice)} - 대출 $${fmtNum(assetLoan)} = +$${fmtNum(netProceeds)}`;
      } else {
        // 매각 대상 없음 — hold 유사 처리
        entry = {
          turn, cellType: "MARKET", boardPos, dice, passedPaydays,
          dealType: "MARKET", card: selectedCard, action: "sell",
          time,
          _schemaVersion: SCHEMA_VERSION,
        };
        transaction = "MARKET 매각 — 대상 자산 없음";
      }
    }
    else if (cellType === "MARKET" && action === "damage" && selectedCard) {
      const cardText = (selectedCard.special || "") + (selectedCard.desc || "");
      const isPlumbing = RE_PLUMBING.test(cardText);
      const perUnitMatch = cardText.match(/\$?([0-9,]+)/);
      const perUnit = perUnitMatch ? parseInt(perUnitMatch[1].replace(/,/g, "")) || 0 : 0;

      if (isPlumbing) {
        // 🔧 노후 배관 교체: 다가구 주택 보유 시에만 고정 $2,000 지불
        const multiFamilyAssets = assets.filter(a =>
          a.type === "부동산" && /가구|다가구/.test(a.name)
        );
        const hasMultiFamily = multiFamilyAssets.length > 0;
        const plumbingCost = hasMultiFamily ? perUnit : 0;

        entry = {
          turn, cellType: "MARKET", boardPos, dice, passedPaydays,
          dealType: "MARKET", card: selectedCard, action: hasMultiFamily ? "damage" : "na",
          time,
          _schemaVersion: SCHEMA_VERSION,
          _damageAmount: plumbingCost,
        };
        transaction = hasMultiFamily
          ? `노후 배관 교체 지불 -$${fmtNum(plumbingCost)} (다가구 주택 보유)`
          : `노후 배관 교체 — 다가구 주택 미보유, 해당없음`;
      } else {
        // 기존: 임차인 자산 손상 — 보유 부동산 채수 × 단가
        const realEstateAssets_ = assets.filter(a => a.type === "부동산");
        const totalUnits = realEstateAssets_.reduce((sum, a) => sum + getAssetUnits(a), 0);
        const damageTotal = perUnit * totalUnits;
        entry = {
          turn, cellType: "MARKET", boardPos, dice, passedPaydays,
          dealType: "MARKET", card: selectedCard, action: "damage",
          time,
          _schemaVersion: SCHEMA_VERSION,
          _damageAmount: damageTotal,
        };
        transaction = totalUnits > 0
          ? `자산 손상 지불 ${totalUnits}채 × $${fmtNum(perUnit)} = -$${fmtNum(damageTotal)}`
          : `자산 손상 — 보유 부동산 없음, 지불 없음`;
      }
    }
    else if (cellType === "MARKET" && (action === "hold" || action === "na")) {
      entry = {
        turn, cellType: "MARKET", boardPos, dice, passedPaydays,
        dealType: "MARKET", card: selectedCard, action,
        time,
        _schemaVersion: SCHEMA_VERSION,
      };
      transaction = action === "na" ? "MARKET 해당없음" : "MARKET 홀딩";
    }
    // ── DOODAD ──
    else if (cellType === "DOODAD" && selectedCard) {
      const isChildCard = RE_CHILD_DOODAD.test(selectedCard.desc || "");
      const amt = parseNum(selectedCard.amount);
      const actualAmt = isChildCard ? amt * babies : amt;

      // 🆕 부채발생 카드 옵션 처리 (세탁기/카라반)
      const debtOpt = parseDebtOptionCard(selectedCard);
      if (debtOpt && debtCardPayment) {
        if (debtCardPayment === "cash") {
          // 옵션 A: 현금 일시불 — 단순 지출만 처리, 부채/이자 변동 없음
          entry = createDoodadTurn({
            turn, boardPos, dice, passedPaydays, card: selectedCard,
            amount: debtOpt.fullCashAmount, isChildCard: false,
            time,
          });
          transaction = `DOODAD ${selectedCard.desc?.substring(0,15)} 현금 일시불 -$${fmtNum(debtOpt.fullCashAmount)}`;
        } else {
          // 옵션 B: 신용카드/대출 — 선불금만 지출로, 부채/이자는 별도 대출 entry로 처리
          // ⚠️ 이 카드의 이자는 카드 텍스트에 명시된 금액을 그대로 사용 (은행대출 10%/월과 별개)
          entry = createDoodadTurn({
            turn, boardPos, dice, passedPaydays, card: selectedCard,
            amount: debtOpt.cashUpfront, isChildCard: false,
            time,
          });
          const cashPart = debtOpt.cashUpfront > 0 ? `선불 -$${fmtNum(debtOpt.cashUpfront)} + ` : "";
          transaction = `DOODAD ${selectedCard.desc?.substring(0,15)} ${cashPart}부채 +$${fmtNum(debtOpt.debtAmount)} (월이자 +$${fmtNum(debtOpt.monthlyInterest)})`;
          // 별도 대출 entry 추가 — customInterest 필드로 카드 명시 이자율 전달
          extraLoanEntry = createExtraLoanTurn({
            turn, loanAction: "borrow",
            loanAmount: debtOpt.debtAmount,
            time,
          });
          extraLoanEntry.transaction = `└ ${selectedCard.desc?.substring(0,15)} 부채 +$${fmtNum(debtOpt.debtAmount)} (월 이자 +$${fmtNum(debtOpt.monthlyInterest)})`;
          // 🆕 카드 명시 이자율 표시용 메타데이터
          // ⚠️ 주의: gameStateEngine이 loanInterest를 (bankLoan × 10%)로 계산한다면
          //         이 필드만으로는 부족할 수 있음. 그 경우 추가 패치 필요.
          extraLoanEntry.customInterest = debtOpt.monthlyInterest;
          extraLoanEntry.debtOriginCard = selectedCard.desc?.substring(0,20);
        }
      } else {
        // 일반 DOODAD 처리 (기존 로직)
        entry = createDoodadTurn({
          turn, boardPos, dice, passedPaydays, card: selectedCard,
          amount: amt, isChildCard,
          time,
        });
        transaction = isChildCard
          ? `DOODAD ${selectedCard.desc?.substring(0,15)} 자녀${babies}명×$${amt} = -$${fmtNum(actualAmt)}`
          : `DOODAD -$${fmtNum(actualAmt)}`;
      }
    }
    // ── PAYDAY (도착 칸) ──
    else if (cellType === "PAYDAY") {
      // 🆕 부채 상환 반영: salary + totalCF - totalExpense
      // jobData.cashflow는 원본 직업 카드 값이라 부채 상환 후에도 변경되지 않음
      const paydayAmount = jobData ? (jobData.salary + totalCF - totalExpense) : 0;
      entry = createPaydayTurn({
        turn, boardPos, dice, passedPaydays, payAmount: paydayAmount, time,
      });
      transaction = `PayDay +$${fmtNum(paydayAmount)}`;
    }
    // ── CHARITY ──
    else if (cellType === "CHARITY") {
      if (action === "charity_yes") {
        const totalIncome = (jobData?.salary || 0) + totalCF;
        const charityAmount = Math.round(totalIncome * 0.1);
        entry = createCharityTurn({
          turn, boardPos, dice, passedPaydays,
          donated: true, donationAmount: charityAmount,
          time,
        });
        transaction = `기부 -$${fmtNum(charityAmount)} → 주사위2개×3턴`;
      } else {
        entry = createCharityTurn({
          turn, boardPos, dice, passedPaydays,
          donated: false, donationAmount: 0,
          time,
        });
        transaction = "기부 안함";
      }
    }
    // ── BABY ──
    else if (cellType === "BABY") {
      entry = createBabyTurn({
        turn, boardPos, dice, passedPaydays, time,
      });
      transaction = babies >= 3
        ? `베이비 칸 — 자녀 3명 제한, 기록만 (총 양육비 $${fmtNum((jobData?.childCost || 0) * 3)}/월 유지)`
        : `아기 탄생 → 양육비 +$${fmtNum(jobData?.childCost)}/월 (자녀 ${babies} → ${babies + 1}명)`;
    }
    // ── DOWNSIZED ──
    else if (cellType === "DOWNSIZED") {
      const expense = totalExpense;
      entry = createDownsizedTurn({
        turn, boardPos, dice, passedPaydays, expense,
        time,
      });
      transaction = `다운사이즈 — 한 달 총지출 -$${fmtNum(expense)} (이후 2턴 휴식)`;
    }

    if (!entry) return;

    // UI/브리핑용 메타데이터를 entry에 첨부
    entry.transaction = transaction;
    entry.splitApplied = splitApplied;
    entry.soldAsset = soldAssetInfo;
    // 이 카드는 이번 게임에서 사용됨 → 다음 선택지에서 제외된다.
    // (turnLog에서 파생되므로 뒤로가기로 턴을 지우면 카드도 덱에 복원된다)
    if (selectedCard) {
      entry._cardKey = selectedCardKey || cardKeyAt(selectedCard, cardSource, cardList) || undefined;
    }

    // PayDay 통과 기록 (도착 칸 외에 지나간 PayDay)
    const paydayLogs = [];
    if (passedPaydays > 0) {
      // 🆕 부채 상환 반영: salary + totalCF - totalExpense
      const paydayAmount = jobData ? (jobData.salary + totalCF - totalExpense) : 0;
      for (let p = 0; p < passedPaydays; p++) {
        const passEntry = createPaydayPassTurn({
          turn, boardPos, payAmount: paydayAmount, time,
        });
        passEntry.transaction = `PayDay 통과 +$${fmtNum(paydayAmount)}`;
        paydayLogs.push(passEntry);
      }
    }

    pushUndo(`T${currentTurn} 턴 기록`);
    setTurnLog(prev => [...prev, ...paydayLogs, entry, ...(extraLoanEntry ? [extraLoanEntry] : [])]);
    setCurrentTurn(prev => prev + 1);
    setSelectedCard(null); setAction(null); setShares("");
    setSellPriceInput(0); setRightsPrice(0);
    setDebtCardPayment(null); // 부채발생 옵션 리셋
    setDiceInput(""); setDiceConfirmed(false); setPassedPaydays(0); setCellType("");
    setDicePair([null, null]);
    setSelectedCardKey(null);
    setDealType("deal1"); setViewTab("input");
    setCardCategory(null); setCardSubtype(null);
    setMarketCategory(null); setMarketSubtype(null);
    // 탈출 체크는 useEffect에서 처리 (turnLog 변경 후 파생 상태가 업데이트된 다음 판정)
  };

  // ── 쥐경주 탈출 자동 감지 (파생 상태 기반) ──
  // 플레이 모드와 대회 모드 동일하게 동작. (둘의 차이는 타이머 강제 ON 여부뿐)
  useEffect(() => {
    if (!jobData || gameEnded) return;
    if (totalCF > totalExpense && turnLog.length > 0) {
      setGameEnded(true);
    }
  }, [totalCF, totalExpense, jobData, gameEnded, turnLog.length]);

  // 자산 통계 (단일 루프로 분류 + 집계)
  const assetStats = useMemo(() => {
    const stock = [], re = [], biz = [], other = [];
    let stockShares = 0, reCF = 0, bizCF = 0;
    for (const a of assets) {
      if (a.type === "주식") { stock.push(a); stockShares += (a.shares || 0); }
      else if (a.type === "부동산") { re.push(a); reCF += a.cf; }
      else if (a.type === "사업") { biz.push(a); bizCF += a.cf; }
      else { other.push(a); }
    }
    return { stock, re, biz, other, stockShares, reCF, bizCF };
  }, [assets]);
  const { stock: stockAssets, re: realEstateAssets, biz: bizAssets, other: otherAssets, stockShares: totalStockShares, reCF, bizCF } = assetStats;

  // ── 기록 탭 그룹핑: 진짜 턴(주사위 굴림)을 헤더로, 그 턴에 속한 보조 행위를 본문으로 ──
  // 진짜 턴 cellType: 보드 이동이 발생하는 셀(OPPORTUNITY/MARKET/DOODAD/PAYDAY/CHARITY/BABY/DOWNSIZED)
  //                   + DOWNSIZED_REST (주사위는 안 굴리지만 정식 턴 소모)
  // 보조 행위 cellType: PAYDAY_PASS, STOCK_SELL, EXT_SELL, EXTRA_*
  const MAIN_CELL_TYPES = ["OPPORTUNITY","MARKET","DOODAD","PAYDAY","CHARITY","BABY","DOWNSIZED","DOWNSIZED_REST"];
  const turnGroups = useMemo(() => {
    const groups = [];       // [{ main: entry|null, subs: [entry, ...], turnNum, startIdx }]
    let currentGroup = null;
    for (let i = 0; i < turnLog.length; i++) {
      const t = turnLog[i];
      const isMain = MAIN_CELL_TYPES.includes(t.cellType);
      if (isMain) {
        // 새 진짜 턴 발견 → 이전 그룹 마감
        if (currentGroup) groups.push(currentGroup);
        currentGroup = { main: { entry: t, idx: i }, subs: [], turnNum: t.turn };
      } else {
        // 보조 행위: 현재 그룹에 추가, 그룹이 아직 없으면 "대기 중" 그룹 시작
        if (!currentGroup) {
          currentGroup = { main: null, subs: [], turnNum: t.turn };
        }
        currentGroup.subs.push({ entry: t, idx: i });
      }
    }
    if (currentGroup) groups.push(currentGroup);
    return groups;
  }, [turnLog]);

  // 턴 편집/삭제 핸들러 — useCallback으로 참조 안정화해서 TurnRow의 memo 효과 발휘
  const handleEditTurn = useCallback((index, turn) => {
    setEditingTurn({ index, turn });
  }, []);

  const handleDeleteTurn = useCallback((index, isSub, turnNum) => {
    // 🆕 (2025-05) 삭제 후 즉시 재입력 안내 + currentTurn 자동 재계산
    // 사용자가 잘못 입력한 턴(예: 5번에 3 대신 6 입력)을 삭제하면
    // 자동으로 currentTurn이 재계산되어 같은 번호로 다시 입력 가능
    const label = isSub ? "이 보조 행위" : `T${turnNum} 턴`;
    const isMainTurn = !isSub && turnNum != null;
    
    const message = isMainTurn
      ? `${label}을 삭제하시겠습니까?\n\n` +
        ` 잘못 입력한 턴을 고치는 방법:\n` +
        `   1. 이 턴 삭제 → 같은 번호(T${turnNum})로 자동 되돌아감\n` +
        `   2. 올바른 주사위/카드로 다시 입력하면 됨\n\n` +
        ` 기록(로그)만 삭제됩니다.\n` +
        `현금·자산·대출 등 재무 상태는 자동 재계산됩니다.\n\n` +
        `계속하시겠습니까?`
      : `${label}를 삭제하시겠습니까?\n\n` +
        ` 기록(로그)만 삭제됩니다.\n` +
        `현금·자산·대출 등 재무 상태는 자동 재계산됩니다.\n\n` +
        `계속하시겠습니까?`;
    
    if (!window.confirm(message)) return;

    // 🆕 (2026-05) [BUG-FIX] setTurnLog updater에서 setter 호출 분리
    // 이전: setTurnLog(prev => { ...setBoardPos(...); setCurrentTurn(...); return newLog; })
    //       → React Strict Mode에서 updater 두 번 실행 시 setter도 두 번 호출
    //       → 보드 위치 갱신이 의도와 다르게 동작할 수 있었음 (특히 batching)
    // 이후: turnLog 외 모든 계산을 updater 밖에서 한 번만 수행 후 setter 호출
    
    // 1) 삭제 후 새 로그 계산 (순수 함수, 부작용 없음)
    const EXTRA_TYPES = ["EXTRA_LOAN", "EXTRA_SPLIT", "EXTRA_WIPE", "EXTRA_BUY", "EXTRA_CASH", "DEBT_REPAY"];
    const newLog = turnLog.filter((_, idx) => idx !== index);
    const mainEntries = newLog.filter(t => t.turn != null && !EXTRA_TYPES.includes(t.cellType));
    const mainTurns = mainEntries.map(t => t.turn);
    const maxTurn = mainTurns.length > 0 ? Math.max(...mainTurns) : 0;

    // 2) turnLog 갱신 (순수 setter)
    pushUndo("턴 삭제");
    setTurnLog(newLog);

    // 3) currentTurn 자동 재계산
    // 메인 턴 entry 중 최대 turn 번호 + 1로 설정 → 다음 입력이 같은 번호로 들어감
    // 예: T3, T4, T5 있을 때 T5 삭제 → currentTurn = 5 (다시 5번 입력 가능)
    setCurrentTurn(maxTurn + 1);

    // 4) boardPos 자동 재계산 (메인 턴 삭제 시)
    // 마지막으로 남은 메인 턴의 boardPos(=그 턴 도착 칸)로 되돌림.
    // 메인 턴이 0개면 0(시작 위치)로.
    // 보조 행위(EXTRA_*) 삭제 시에는 보드 위치를 건드리지 않음.
    if (isMainTurn) {
      if (mainEntries.length === 0) {
        setBoardPos(0);
        setCellType("");
      } else {
        // 가장 마지막에 추가된 메인 턴의 boardPos를 새 위치로 사용
        // 배열 순서가 시간순이므로 마지막 요소가 가장 최근 턴
        const lastMain = mainEntries[mainEntries.length - 1];
        const newPos = lastMain.boardPos || 0;
        setBoardPos(newPos);
        // 새 위치의 cellType은 비워둠 — 다음 주사위 확정 시 다시 설정됨
        setCellType("");
      }

      // 5) 입력 필드도 초기화 (사용자가 같은 턴 다시 입력 가능하게)
      setDiceInput(""); setDiceConfirmed(false);
      setSelectedCard(null); setAction(null); setShares("");
      setSellPriceInput(0); setRightsPrice(0);
      setPassedPaydays(0);
      setCardCategory(null); setCardSubtype(null);
      setMarketCategory(null); setMarketSubtype(null);
      setDebtCardPayment(null); // 부채발생 옵션도 리셋
      setViewTab("input");  // 입력 탭으로 자동 이동
    }
  }, [turnLog]);

  // 🆕 (2026-05) [PERF-2] renderTurnRow는 TurnLogList 컴포넌트 내부로 이전됨 (위 함수 정의 참고)

  // ── 게임 저장 페이로드 생성 (중복 제거) ──
  const buildGamePayload = () => {
    const gameResults = turnLog.map(t => ({
      turn: t.turn, cell: { type: t.cellType, label: t.cellType }, dealType: t.dealType,
      card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
      splitApplied: t.splitApplied, // 무상증자/감자 적용 여부
      dice: [0], total: 0, pos: 0,
    }));
    const now = new Date();
    // 🆕 게임 화면(재무제표)에 표시되는 값을 그대로 저장
    // 디브리핑/6 Levels 진단 시 정확히 동일한 값을 사용하기 위함
    const jobData = JOBS.find(x => x.name === job) || null;
    const childTotal = jobData ? babies * (jobData.childCost || 0) : 0;
    // 게임 화면 정의: passiveIncome = totalCF (자산들의 cf 합산, 주식 포함)
    // 게임 코드 1946라인: const passiveIncome = totalCF;
    const passiveIncome = totalCF;
    // 🆕 totalExpense는 gameState에서 이미 부채 상환 반영된 값을 사용
    // (gameState.totalExpense는 jobData.expense에서 상환된 부채의 payment를 차감)
    // 만약 gameState 값이 없으면 폴백으로 직접 계산
    const finalTotalExpense = (typeof totalExpense === "number")
      ? totalExpense
      : ((jobData?.expense || 0) + childTotal + (loanInterest || 0));
    // 🆕 월별 현금흐름 = salary + totalCF - totalExpense (부채 상환 반영)
    const monthlyCashflow = jobData ? ((jobData.salary || 0) + totalCF - finalTotalExpense) : 0;
    // 총 수입 = 월급 + 패시브 인컴
    const totalIncome = (jobData?.salary || 0) + passiveIncome;
    return {
      version, job, turnCount: turnLog.length,
      // 🔑 한 플레이 세션 = 한 기록: 저장 키(ts)를 이 세션 ID로 고정한다.
      //    (자동저장·"게임 저장"이 같은 키로 upsert 되어 목록에 2건으로 보이지 않게)
      playSessionId,
      date: now.toLocaleDateString("ko-KR"),
      time: now.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
      dateTime: now.toISOString(),
      turnLog, assets, cash, totalCF, bankLoan, loanInterest, babies, gameEnded,
      initialLoan, // 파생 상태 재계산용 (복구 시 필수)
      // 🆕 재무제표 스냅샷 (게임 저장 시점, 게임 화면과 동일한 값)
      // 디브리핑 시 동일한 값을 표시하기 위해 명시적으로 저장
      jobData,           // 직무 정보 (월급, 지출, 양육비)
      salary: jobData?.salary || 0,
      passiveIncome,     // 게임 화면 "패시브 인컴" 값 (= totalCF)
      totalExpense: finalTotalExpense, // 부채 상환 반영된 총지출
      totalIncome,       // 월급 + 패시브 인컴
      monthlyCashflow,   // 게임 화면 "월별 현금흐름" 값
      childTotal,        // 양육비 합계
      // 🆕 핵심 비율: 패시브 인컴 / 지출 (쥐경주 탈출 = 1.0 이상)
      peRatio: finalTotalExpense > 0 ? (passiveIncome / finalTotalExpense) : 0,
      simText: buildPromptText(gameResults, version, turnLog.length),
      gameResults, // 디브리핑 재계산용 (deck 구조 일치)
      // Phase B 추가 필드
      isContest: isContestMode,
      escaped: gameEnded, // 쥐경주 탈출 여부
      escapeTimeSec: gameEnded ? elapsed : null,
      passiveIncomeAtEscape: gameEnded ? passiveIncome : null,
      jobAtEscape: gameEnded ? job : null,
      // ── 디브리핑 데이터 컨테이너 (저장 시점에는 빈 상태로 시작, 디브리핑 진행 시 채워짐) ──
      debriefData: {
        analysis: null,
        analysisAt: null,
        feedback: {
          free:    null,  // { text, generatedAt }
          detail:  null,  // { text, generatedAt }
          premium: null,  // { text, generatedAt }
        },
      },
    };
  };

  // ── 게임 상태 초기화 (중복 제거) ──
  const resetGame = () => {
    setJob(null); setTurnLog([]); setCurrentTurn(1); setBoardPos(0);
    setDiceInput(""); setDiceConfirmed(false);
    setPassedPaydays(0);
    setInitialLoan(0);
    setSelectedCard(null); setAction(null); setShares("");
    setSellPriceInput(0); setRightsPrice(0);
    setViewTab("input"); setCellType("");
    setStartTime(null); setElapsed(0);
    setGameEnded(false); setGameSaved(false);
    setReSellIdx(0); setReSellPrice(""); setStockSellQty({}); setStockSellPrice({});
    setCardCategory(null); setCardSubtype(null);
    setMarketCategory(null); setMarketSubtype(null);
    setExtraBuyCategory(null); setExtraBuySubtype(null); setExtraBuySelectedCard(null);
    setExtraBuyStep(1); setExtraBuyDeposit(0); setExtraBuyExtraLoan(0);
    // 🆕 자동 저장 ref 리셋 (새 게임에서 자동 저장 작동)
    currentGameKeyRef.current = null;
    autoSaveAttemptRef.current = false;
  };

  // ═══════════════════════════════════════════════════
  // 🛡️ 자동 저장 / 복구 (Phase B Day 3)
  // ═══════════════════════════════════════════════════
  const [sessionRestored, setSessionRestored] = useState(false);
  const [showRestorePrompt, setShowRestorePrompt] = useState(false);
  const [pendingRestoreData, setPendingRestoreData] = useState(null);
  // 디브리핑 분석까지 끝난 판 — 이때부터는 진행 중 세션을 다시 만들지 않는다
  const [debriefDone, setDebriefDone] = useState(false);

  // 게임 시작 시 복구 체크 (job 선택 전) - 로컬 우선, 즉시
  useEffect(() => {
    if (sessionRestored || job) return; // 이미 복구했거나 게임 진행 중이면 스킵
    
    // 1차: localStorage 즉시 체크 (동기, 매우 빠름)
    // 🔑 사용자별 키(cashflow_game_session:<userId>)로 읽는다 — 다른 계정의 진행 게임이
    //    내 화면에 "이어하기"로 뜨지 않게. (레거시 통합 키는 loadFromLocal이 승계)
    try {
      const local = loadLocalGameSession(authUser?.id);

      // 직업만 고른 상태(턴 0)도 복구 대상 — 턴 수로만 판단하지 않는다
      const localState = local?.game_state;
      if (local && localState && (localState.job || (localState.turnLog || []).length > 0)) {
        const owner = local.user_id || null;
        if (owner && authUser?.id && owner !== authUser.id) {
          console.log("[복구] 다른 사용자의 진행 게임 → 무시");
        } else {
          console.log("[복구] localStorage에서 진행 중 게임 발견:", local.game_state.turnLog.length + "턴");
          setPendingRestoreData(local);
          setShowRestorePrompt(true);
          setSessionRestored(true);
          return; // 로컬 있으면 바로 모달 띄움
        }
      }
    } catch (e) {
      console.warn("[복구] localStorage 읽기 실패:", e);
    }
    
    // 2차: Supabase 체크 (로컬에 없을 때만, 2초 타임아웃)
    const checkSupabase = async () => {
      if (!authUser?.id) {
        setSessionRestored(true);
        return;
      }
      
      try {
        const saved = await loadGameSession(authUser.id);
        if (saved && saved.game_state && (saved.game_state.job || (saved.game_state.turnLog || []).length > 0)) {
          console.log("[복구] Supabase에서 진행 중 게임 발견:", saved.game_state.turnLog.length + "턴");
          setPendingRestoreData(saved);
          setShowRestorePrompt(true);
        }
      } catch (e) {
        console.warn("[복구] Supabase 체크 실패:", e);
      } finally {
        setSessionRestored(true);
      }
    };
    
    checkSupabase();
  }, [authUser, job, sessionRestored]);

  // 복구 실행
  const handleRestore = () => {
    if (!pendingRestoreData) return;
    const state = pendingRestoreData.game_state;

    // 레거시 스키마(v2 이전) 게임은 재계산 구조와 호환되지 않음 → 복구 거부
    const log = state.turnLog || [];
    if (log.length > 0 && isLegacyTurnLog(log)) {
      alert("이전 버전에서 저장된 게임입니다. 시뮬레이터가 업데이트되어 복구할 수 없습니다. 새로 시작해주세요.");
      setShowRestorePrompt(false);
      setPendingRestoreData(null);
      deleteGameSession(authUser?.id);
      return;
    }

    try {
      setJob(state.job || null);
      setTurnLog(log);
      setCurrentTurn((log.length || 0) + 1);
      setBoardPos(state.boardPos || 0);
      setInitialLoan(state.initialLoan || 0);
      setPlaySessionId(state.playSessionId || `play-${Date.now()}`);
      if (state.timerOn !== undefined) setTimerOn(state.timerOn);
      if (state.startTime) setStartTime(state.startTime);
      setGameEnded(state.gameEnded || false);
      // cash/assets/totalCF/babies/bankLoan/loanInterest/charityTurns/downsizeRestTurns는
      // 파생 상태이므로 복구 시 직접 세팅하지 않음. turnLog + initialLoan으로부터 자동 재계산.

      setShowRestorePrompt(false);
      setPendingRestoreData(null);
    } catch (e) {
      console.error("게임 복구 실패:", e);
      alert("게임 복구 중 오류가 발생했습니다. 새로 시작해주세요.");
      setShowRestorePrompt(false);
      setPendingRestoreData(null);
      deleteGameSession(authUser?.id);
    }
  };

  // 새로 시작
  const handleStartFresh = () => {
    setShowRestorePrompt(false);
    setPendingRestoreData(null);
    deleteGameSession(authUser?.id);
  };

  // 알림 배너가 "지금 플레이 화면이 살아 있는지" 판단할 수 있게 표시
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__cf_play_job__ = job || null;
    return () => { window.__cf_play_job__ = null; };
  }, [job]);

  // 게임 상태 변경 시 자동 저장 (turnLog 변경을 트리거로)
  useEffect(() => {
    // 직업을 고른 순간부터 저장한다 (턴 0 포함).
    // "직업만 고르고 나갔다 들어와도 이어서" 할 수 있어야 하기 때문.
    if (!job) return;
    // 게임이 완료됐으면 저장 안 함 (세션 삭제는 디브리핑 완료 시점에서)
    if (gameEnded) return;
    // 디브리핑까지 끝난 판은 더 이상 "진행 중"이 아니다
    if (debriefDone) return;
    
    const gameStateToSave = {
      version,
      job,
      turnLog,
      currentTurn,
      boardPos,
      cash,
      totalCF,
      bankLoan,
      loanInterest,
      assets,
      babies,
      playSessionId,
      timerOn,
      startTime,
      charityTurns,
      downsizeRestTurns,
      gameEnded,
    };
    
    const sessionId = playSessionId || `play-${Date.now()}`;
    
    saveGameSession(
      authUser?.id,
      sessionId,
      gameStateToSave,
      {
        isContest: isContestMode,
        job,
        turnCount: turnLog.length,
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnLog, job, isContestMode, authUser, currentTurn, boardPos, playSessionId, debriefDone]); // 턴·보드 위치 변경마다

  // 🆕 (2025-05) 백그라운드 동기화 워커 시작 + 턴 변경 시 큐에 자동 추가
  // 사용자가 "저장" 버튼을 안 눌러도 매 턴마다 큐에 들어가서 자동 동기화됨
  // → "서버 저장 실패" 메시지 자체가 안 나오게 함
  useEffect(() => {
    startSyncWorker();  // 한 번만 시작됨 (내부에서 중복 체크)
  }, []);
  
  // 🆕 매 턴마다 백그라운드 큐에 자동 추가
  // 단, 저장 버튼이 명시적으로 클릭된 후에만 (gameKey 존재할 때)
  // 그렇지 않으면 모든 임시 세션이 큐에 쌓임
  const currentGameKeyRef = useRef(null);
  useEffect(() => {
    if (!authUser || turnLog.length === 0) return;
    if (!currentGameKeyRef.current) return;  // 아직 첫 저장 안 됨
    
    try {
      const payload = buildGamePayload();
      enqueueSync(currentGameKeyRef.current, payload);
      console.log(`[autoSync] 📝 큐 업데이트: ${currentGameKeyRef.current} (턴 ${turnLog.length})`);
    } catch (e) {
      console.warn("[autoSync] 큐 추가 실패:", e.message);
    }
  }, [turnLog.length, authUser]);

  // 🆕 (2025-05) 자동 저장 시스템 - 사용자가 "저장" 버튼을 안 눌러도 안전하게
  //
  // 동작:
  //   1. 첫 턴 입력 시점에 자동으로 onSaveGame 호출 → Supabase 1차 저장
  //   2. 1차 저장 성공 후 currentGameKeyRef 설정 → 백그라운드 큐 작동
  //   3. 이후 매 턴마다 큐 자동 업데이트 (위 useEffect)
  //   4. 사용자는 "저장" 의식 안 해도 됨
  //
  // 조건:
  //   - 로그인 상태 (authUser 있음)
  //   - 게임 진행 중 (job 선택됨)
  //   - 아직 자동 저장 안 됨 (currentGameKeyRef.current === null)
  //   - 1턴 이상 진행됨
  //   - onSaveGame 콜백 존재
  const autoSaveAttemptRef = useRef(false);  // 자동 저장 시도 플래그 (중복 방지)
  useEffect(() => {
    if (!authUser) return;
    if (!job) return;
    if (currentGameKeyRef.current) return;  // 이미 저장됨
    if (turnLog.length < 1) return;  // 1턴 미만은 의미 없음
    if (autoSaveAttemptRef.current) return;  // 시도 중이면 스킵
    if (typeof onSaveGame !== "function") return;
    
    autoSaveAttemptRef.current = true;
    console.log(`[autoSave] 🚀 첫 자동 저장 시도 (턴 ${turnLog.length})`);
    
    (async () => {
      try {
        const result = await onSaveGame(buildGamePayload());
        if (result?.key) {
          currentGameKeyRef.current = result.key;
          console.log(`[autoSave] ✅ 자동 저장 완료: ${result.key} ${result.localOnly ? "(로컬, 백그라운드 동기화 예정)" : "(Supabase 성공)"}`);
        } else if (result === null) {
          console.warn("[autoSave] ⚠️ 자동 저장 실패 - 다음 턴에 재시도");
          autoSaveAttemptRef.current = false;  // 재시도 가능하게
        }
      } catch (e) {
        console.warn("[autoSave] 자동 저장 중 예외:", e.message);
        autoSaveAttemptRef.current = false;  // 재시도 가능하게
      }
    })();
  }, [turnLog.length, authUser, job, onSaveGame]);

  // 페이지 떠날 때 강제 저장 + 미동기화 큐 경고
  useEffect(() => {
    // 이탈 시 저장할 현재 상태 (턴 0 = 직업만 고른 상태도 저장)
    const saveNow = () => {
      if (!job || gameEnded) return;
      const gameStateToSave = {
        version, job, turnLog, currentTurn, boardPos, cash, totalCF,
        bankLoan, loanInterest, assets, babies, playSessionId,
        timerOn, startTime, charityTurns, downsizeRestTurns, gameEnded,
      };
      // 로컬은 동기 저장 → 새로고침·브라우저 종료에도 남는다
      try {
        saveGameSession(
          authUser?.id,
          playSessionId || `play-${Date.now()}`,
          gameStateToSave,
          { isContest: isContestMode, job, turnCount: turnLog.length }
        );
      } catch {}
    };

    const handleBeforeUnload = (e) => {
      saveNow();

      // 🆕 미동기화 큐 있으면 사용자에게 경고
      // (백그라운드 워커가 처리 중이라 잠시 기다리면 안전)
      try {
        const queue = getSyncQueue();
        if (queue.length > 0) {
          const msg = "아직 서버 동기화가 진행 중입니다. 잠시 기다려주세요.";
          e.preventDefault();
          e.returnValue = msg;
          return msg;
        }
      } catch {}
    };

    // pagehide는 iOS 사파리·앱 전환에서 beforeunload보다 확실히 불린다
    const handlePageHide = () => saveNow();
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") saveNow();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [job, turnLog, gameEnded, authUser, isContestMode, version, currentTurn, boardPos, cash, totalCF, bankLoan, loanInterest, assets, babies, playSessionId, timerOn, startTime, charityTurns, downsizeRestTurns]);

  // ═══════════════════════════════════════════════════

  if (!job) {
    // 복구 프롬프트 모달
    if (showRestorePrompt && pendingRestoreData) {
      const state = pendingRestoreData.game_state;
      const savedAt = pendingRestoreData.savedAt 
        ? new Date(pendingRestoreData.savedAt).toLocaleString("ko-KR")
        : pendingRestoreData.last_updated 
          ? new Date(pendingRestoreData.last_updated).toLocaleString("ko-KR")
          : "";
      
      return (
        <div style={{ maxWidth: 480, margin: "40px auto", padding: 20 }}>
          <div style={{
            padding: 28,
            borderRadius: 16,
            background: "linear-gradient(135deg, #2F5F8F20, #3A6EA520)",
            border: "2px solid #3A6EA5",
            textAlign: "center",
          }}>
            <div style={{ fontSize: 40, marginBottom: 8 }}><Doodle name="dice" size={40} /></div>
            <h2 style={{ fontSize: 20, fontWeight: 900, color: "var(--text-1)", margin: "0 0 8px 0" }}>
              진행 중인 게임이 있습니다
            </h2>
            <p style={{ fontSize: 13, color: "var(--text-3)", margin: "0 0 16px 0", lineHeight: 1.6 }}>
              이전에 진행하던 게임을 이어서 할 수 있어요.
            </p>
            
            <div style={{ 
              display: "flex", 
              flexDirection: "column",
              gap: 6,
              padding: 14, 
              background: "var(--bg)", 
              borderRadius: 10,
              marginBottom: 20,
              textAlign: "left",
            }}>
              <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                <span style={{ color: "var(--text-3)" }}>직업:</span> {state.job || "미선택"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                <span style={{ color: "var(--text-3)" }}>진행 턴:</span> {(state.turnLog?.length || 0) > 0 ? `${state.turnLog.length}턴` : "0턴 (직업 선택 직후)"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                <span style={{ color: "var(--text-3)" }}>현재 현금:</span> ${state.cash?.toLocaleString() || 0}
              </div>
              {pendingRestoreData.is_contest && (
                <div style={{ fontSize: 12, color: "#B4574A" }}>
                   대회 모드
                </div>
              )}
              {savedAt && (
                <div style={{ fontSize: 10, color: "var(--text-3b)", marginTop: 4 }}>
                  마지막 저장: {savedAt}
                </div>
              )}
            </div>
            
            <div style={{ display: "flex", gap: 8 }}>
              <button 
                onClick={handleStartFresh}
                style={{
                  flex: 1,
                  padding: "12px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "transparent",
                  color: "var(--text-3)",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                 새로 시작
              </button>
              <button 
                onClick={handleRestore}
                style={{
                  flex: 2,
                  padding: "12px",
                  borderRadius: 10,
                  border: "none",
                  background: "linear-gradient(135deg, #3A6EA5, #2F5F8F)",
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Doodle name="arrow-right" size={14} tone="#FFFFFF" /> 이어서 하기</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    
    return (
      <div>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div style={{ fontSize: 28, marginBottom: 6 }}><Doodle name="tie" size={28} /></div>
          <h3 style={{ fontSize: 18, fontWeight: 900, color: "var(--text-1)", margin: 0 }}>직업 선택</h3>
          <p style={{ fontSize: 12, color: "var(--text-2)", marginTop: 4 }}>게임에서 뽑은 직업 카드를 선택하세요</p>
        </div>

        {/* 타이머 토글 — 대회 모드에서는 숨김 + 강제 ON */}
        {!isContestMode && (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 10, marginBottom: 16, padding: "10px 16px", borderRadius: 10, background: "var(--surface)", border: "1px solid var(--border)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: timerOn ? "#B87A14" : "var(--text-3b)" }}><Doodle name="timer" size={13} tone={timerOn ? "#B87A14" : "#98a1ab"} /> 시간 측정</span>
            <button onClick={() => setTimerOn(!timerOn)} style={{
              width: 44, height: 24, borderRadius: 12, border: "none", cursor: "pointer",
              background: timerOn ? "#B87A14" : "var(--border)", position: "relative", transition: "background 0.2s",
            }}>
              <div style={{
                width: 18, height: 18, borderRadius: 9, background: "#fff",
                position: "absolute", top: 3,
                left: timerOn ? 23 : 3, transition: "left 0.2s",
              }}></div>
            </button>
            <span style={{ fontSize: 10, color: "var(--text-2)" }}>{timerOn ? "켜짐" : "꺼짐"}</span>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {JOBS.map(j => (
            <button key={j.name} onClick={() => { setJob(j.name); setTimerOn(true); setStartTime(Date.now()); setPlaySessionId(`play-${Date.now()}`); if (!isContestMode) setOpeningOpen(true); }} style={{
              padding: "14px 12px", borderRadius: 12, border: "1px solid var(--border)",
              background: "var(--surface)", cursor: "pointer", textAlign: "left",
            }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)" }}>{j.name}</div>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4 }}>월급 ${fmtNum(j.salary)}</div>
              <div style={{ fontSize: 11, color: "#3F7C61" }}>현금흐름 ${fmtNum(j.cashflow)}</div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}>총지출 ${fmtNum(j.expense)} · 양육비 ${fmtNum(j.childCost)}</div>
              <div style={{ fontSize: 10, color: "#8C6412" }}>시작 현금 ${fmtNum((j.savings + j.cashflow))} (저축 ${fmtNum(j.savings)} + CF ${fmtNum(j.cashflow)})</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ═══ RPG 오프닝 컷신 (직업 선택 직후 3컷 · 건너뛰기 가능) ═══ */}
      {openingOpen && job && (
        <RpgOpening job={job} onFinish={() => setOpeningOpen(false)} />
      )}

      {/* ═══ 실행 전 확인 팝업 (턴 기록·매수·매각·대출·상환) ═══ */}
      {actionConfirm && (
        <ActionConfirmDialog
          title={actionConfirm.title}
          summary={actionConfirm.summary}
          note={actionConfirm.note}
          warning={actionConfirm.warning}
          confirmLabel={actionConfirm.confirmLabel}
          onCancel={closeConfirm}
          onConfirm={runConfirmedAction}
        />
      )}

      {/* 재무 요약 */}
      <div style={{ padding: "14px 16px", borderRadius: 14, background: escaped ? "#2E6F5E20" : "var(--surface)", border: `1px solid ${escaped ? "#2E7D6350" : "var(--border)"}`, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <div>
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)" }}>{job}</span>
            <span style={{ fontSize: 11, color: "var(--text-2)", marginLeft: 8 }}>T{currentTurn} · 자녀 {babies}명</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {escaped && <span style={{ fontSize: 10, fontWeight: 800, padding: "3px 10px", borderRadius: 20, background: "#2E7D63", color: "#fff" }}>쥐 경주 탈출!</span>}
            {timerOn && <span style={{ fontSize: 14, fontWeight: 800, color: "#B87A14", fontVariantNumeric: "tabular-nums" }}> {fmtTime(elapsed)}</span>}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 4 }}>
          {[
            { label: "현금", val: `$${fmtNum(cash)}`, color: cash > 0 ? "#8C6412" : "#B4574A" },
            { label: "패시브 인컴", val: `$${fmtNum(totalCF)}`, color: totalCF >= 0 ? "#3F7C61" : "#B4574A" },
            { label: "총지출", val: `$${fmtNum(totalExpense)}`, color: "#B4574A" },
          ].map((s, i) => (
            <div key={i} style={{ textAlign: "center" }}>
              <div style={{ fontSize: 9, color: "var(--text-2)" }}>{s.label}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: s.color }}>{s.val}</div>
            </div>
          ))}
        </div>
        {/* 월별 현금흐름 계산 = salary + totalCF - totalExpense (부채 상환 반영) */}
        {/* jobData.cashflow는 원본 직업 카드 값이라 부채 상환을 반영하지 않음.
            대신 totalExpense(부채 상환된 후 지출) 기반으로 재계산 */}
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 6, padding: "6px 0", marginBottom: 4, borderTop: "1px solid var(--border)" }}>
          <span style={{ fontSize: 10, color: "var(--text-2)" }}>월별 현금흐름</span>
          <span style={{ fontSize: 14, fontWeight: 900, color: (jobData ? (jobData.salary || 0) + totalCF - totalExpense : 0) >= 0 ? "#2E7D63" : "#C0392B" }}>
            ${fmtNum((jobData ? (jobData.salary || 0) + totalCF - totalExpense : 0))}/월
          </span>
          <span style={{ fontSize: 9, color: "var(--text-3b)" }}>
            (월급 ${fmtNum(jobData?.salary || 0)}
            {totalCF >= 0 ? " +" : " "}${fmtNum(totalCF)}패시브
            {totalExpense > 0 ? ` -${fmtNum(totalExpense)}지출` : ""})
          </span>
        </div>
        {bankLoan > 0 && (
          <div style={{ display: "flex", justifyContent: "center", gap: 12, paddingTop: 4, borderTop: "1px solid var(--border)" }}>
            <span style={{ fontSize: 10, color: "#B4574A" }}>은행 대출 ${fmtNum(bankLoan)}</span>
            <span style={{ fontSize: 10, color: "#B4574A" }}>월 이자 ${fmtNum(loanInterest)}</span>
          </div>
        )}
      </div>

      {/* ═══ 쥐경주 탈출 — 게임 종료 ═══ */}
      {gameEnded && (
        <div style={{ textAlign: "center", padding: "30px 20px", marginBottom: 16, borderRadius: 16, background: "linear-gradient(135deg, #2E6F5E30, #2E7D6310)", border: "2px solid #2E7D6350" }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}><Doodle name="party" size={48} /></div>
          <h2 style={{ fontSize: 22, fontWeight: 900, color: "#2E7D63", margin: 0 }}>쥐 경주 탈출 성공!</h2>
          <p style={{ fontSize: 14, color: "#3F7C61", marginTop: 8 }}>패시브 인컴 ${fmtNum(totalCF)}/월 &gt; 총지출 ${fmtNum(totalExpense)}/월</p>
          <p style={{ fontSize: 12, color: "var(--text-3)", marginTop: 4 }}>{currentTurn - 1}턴 만에 경제적 자유를 달성했습니다!</p>
          <p style={{ fontSize: 11, color: "var(--text-2)", marginTop: 8 }}>아래 디브리핑에서 당신의 인생 여정을 분석해보세요.</p>
          <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "center" }}>
            <button onClick={() => setViewTab("assets")} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #3A6EA530", background: "#3A6EA510", color: "#4A76A0", fontSize: 11, fontWeight: 700, cursor: "pointer" }}><Doodle name="briefcase" size={11} /> 자산 확인</button>
            <button onClick={() => setViewTab("history")} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #B87A1430", background: "#B87A1410", color: "#8C6412", fontSize: 11, fontWeight: 700, cursor: "pointer" }}><Doodle name="clipboard" size={11} /> 기록 확인</button>
          </div>
        </div>
      )}

      {/* 입력 / 자산 / 기록 탭 */}
      {!gameEnded && (
      <div className="cf-tabs" style={{ marginBottom: 16 }}>
        {[
          { key: "input", label: "턴 입력", icon: "target" },
          { key: "assets", label: `자산 (${assets.length})`, icon: "briefcase" },
          { key: "history", label: `기록 (${turnLog.length})`, icon: "clipboard" },
        ].map(t => (
          <button key={t.key} onClick={() => setViewTab(t.key)}
            className="cf-tab" data-accent="blue" data-active={viewTab === t.key}
            style={{ fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name={t.icon} size={14} tone={viewTab === t.key ? "#33587F" : "#8b95a0"} /> {t.label}</button>
        ))}
      </div>
      )}

      {/* 게임 종료 후에도 자산/기록 탭은 볼 수 있음 */}
      {gameEnded && (viewTab === "assets" || viewTab === "history") && (
        <div className="cf-tabs" style={{ marginBottom: 16 }}>
          {[
            { key: "assets", label: `자산 (${assets.length})`, icon: "briefcase" },
            { key: "history", label: `기록 (${turnLog.length})`, icon: "clipboard" },
          ].map(t => (
            <button key={t.key} onClick={() => setViewTab(t.key)}
              className="cf-tab" data-accent="blue" data-active={viewTab === t.key}
              style={{ fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name={t.icon} size={14} tone={viewTab === t.key ? "#33587F" : "#8b95a0"} /> {t.label}</button>
          ))}
        </div>
      )}

      {/* ═══ 턴 입력 탭 ═══ */}
      {viewTab === "input" && !gameEnded && (
        <div style={{ padding: "16px", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)" }}>턴 {currentTurn}</div>
              <button
                onClick={handleUndo}
                disabled={!canUndo}
                title={canUndo ? `직전 동작 되돌리기 (${undoStack[undoStack.length - 1].label})` : gameSaved ? "저장된 게임은 되돌릴 수 없습니다" : "되돌릴 동작이 없습니다"}
                style={{
                  display: "flex", alignItems: "center", gap: 5,
                  padding: "8px 13px 8px 11px", minHeight: 38, borderRadius: 999, cursor: canUndo ? "pointer" : "not-allowed",
                  border: canUndo ? "1px solid #2E6F5E" : "1px solid var(--border)",
                  background: canUndo ? "#2E6F5E" : "var(--surface-2)",
                  color: canUndo ? "#fff" : "var(--text-3b)",
                  fontSize: 12, fontWeight: 800,
                  touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
                }}
              >
                <Doodle name="undo" size={15} tone={canUndo ? "#FFFFFF" : "#98a1ab"} />
                되돌리기{canUndo ? ` ${undoStack.length}` : ""}
              </button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {boardPos > 0 && <span style={{ fontSize: 10, color: "var(--text-2)" }}>칸 {boardPos}</span>}
              {charityTurns > 0 && <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#7C5AA620", color: "#8C6FA8" }}><Doodle name="handshake" size={12} tone="#8C6FA8" /> 주사위2개 ({charityTurns}턴)</span>}
              {downsizeRestTurns > 0 && <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#C0392B20", color: "#B4574A" }}><Doodle name="arrow-down" size={12} tone="#B4574A" /> 휴식 ({downsizeRestTurns}턴 남음)</span>}
            </div>
          </div>
          {undoNotice && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", marginBottom: 10, borderRadius: 8, background: "#E8F1EC", border: "1px solid #2E6F5E30" }}>
              <Doodle name="check" size={14} tone={INK.emerald} />
              <span style={{ fontSize: 11, fontWeight: 700, color: "#2E6F5E" }}>{undoNotice}</span>
            </div>
          )}

          {/* 다운사이즈 이후 강제 휴식 턴 (지출/카드 없이 턴만 소비) */}
          {downsizeRestTurns > 0 && (
            <div>
              <div style={{ padding: "14px 16px", borderRadius: 10, background: "#9E443615", border: "1px solid #C0392B40", marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#B4574A", marginBottom: 4 }}><Doodle name="arrow-down" size={13} /> 다운사이즈 휴식 턴</div>
                <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, lineHeight: 1.5 }}>
                  주사위를 굴리지 않고 턴을 넘깁니다. 지출 차감 없음. 남은 휴식 턴 <b style={{ color: "#B4574A" }}>{downsizeRestTurns}턴</b>.
                </p>
              </div>
              <button onClick={() => askConfirm({
                title: `턴 ${currentTurn} 휴식 (다운사이즈)`,
                summary: [
                  { label: "턴", value: `T${currentTurn} · 칸 ${boardPos || "-"}` },
                  { label: "남은 휴식", value: `${downsizeRestTurns}턴 → ${Math.max(0, downsizeRestTurns - 1)}턴` },
                  { label: "지출", value: "없음" },
                ],
                note: "주사위를 굴리지 않고 턴만 넘깁니다.",
                confirmLabel: "휴식 턴 진행",
                run: () => {
                const restEntry = {
                  turn: currentTurn, cellType: "DOWNSIZED_REST", boardPos,
                  dice: 0, passedPaydays: 0, dealType: "DOWNSIZED",
                  card: null, action: "rest", shares: null,
                  time: timerOn ? elapsed : null,
                  _schemaVersion: SCHEMA_VERSION,
                  transaction: `다운사이즈 휴식 (잔여 ${downsizeRestTurns - 1}턴)`,
                };
                pushUndo("휴식 턴");
                setTurnLog(prev => [...prev, restEntry]);
                setCurrentTurn(prev => prev + 1);
                // downsizeRestTurns와 charityTurns는 파생 상태이므로 엔진이 자동으로 감소시킴.
                },
              })} style={{ width: "100%", padding: "14px", borderRadius: 12, border: "none", cursor: "pointer", background: "#C0392B", color: "#fff", fontSize: 14, fontWeight: 800, marginBottom: 12 }}>
                 턴 {currentTurn} 휴식 (지출 없음)
              </button>
            </div>
          )}

          {/* 주사위 — 눈금 버튼으로 바로 선택 (타이핑 없음) */}
          {downsizeRestTurns === 0 && !diceConfirmed && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <DiceFace value={parseInt(diceInput) || 5} size={20} tone={INK.emerald} />
                  <span style={{ fontSize: 12, fontWeight: 800, color: "var(--text-1)" }}>
                    {charityTurns > 0 ? "주사위 2개 — 차례로 누르세요" : "나온 주사위 눈금을 누르세요"}
                  </span>
                </div>
                {(diceInput || dicePair[0] != null) && (
                  <button
                    type="button"
                    onClick={() => { setDicePair([null, null]); setDiceInput(""); }}
                    aria-label="주사위 다시 고르기"
                    title="누른 눈금을 지우고 다시 고릅니다"
                    style={{
                      padding: "9px 15px", minHeight: 40, flexShrink: 0,
                      borderRadius: 999, border: "1.5px solid #2E6F5E", background: "#E8F1EC",
                      color: "#2E6F5E", fontSize: 12, fontWeight: 800,
                      cursor: "pointer", touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
                      display: "inline-flex", alignItems: "center", gap: 5,
                    }}
                  >
                    <Doodle name="refresh" size={13} tone="#2E6F5E" />
                    다시 고르기
                  </button>
                )}
              </div>

              {[
                { row: 0, label: charityTurns > 0 ? "첫 번째 주사위" : null },
                { row: 1, label: charityTurns > 0 ? "두 번째 주사위" : null },
              ].filter(r => r.row === 0 || charityTurns > 0).map(({ row, label }) => (
                <div key={row} style={{ marginTop: row === 0 ? 0 : 10 }}>
                  {label && (
                    <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-3)", marginBottom: 4 }}>{label}</div>
                  )}
                  <div role="group" aria-label={label || "주사위 눈금"} style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 6 }}>
                    {[1, 2, 3, 4, 5, 6].map(n => {
                      const selected = charityTurns > 0 ? dicePair[row] === n : parseInt(diceInput) === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => pickDie(n, row)}
                          aria-label={`주사위 ${n}`}
                          aria-pressed={selected}
                          style={{
                            padding: "7px 0 3px",
                            borderRadius: 12,
                            border: selected ? `2px solid ${INK.emerald}` : "1.5px solid var(--border)",
                            background: selected ? "#E8F1EC" : "var(--surface-2)",
                            boxShadow: selected ? "0 0 0 3px rgba(46,111,94,0.12)" : "none",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            gap: 1,
                          }}
                        >
                          <DiceFace value={n} size={34} tone={selected ? INK.emerald : "#7E8C85"} />
                          <span style={{ fontSize: 10, fontWeight: 800, color: selected ? INK.emerald : "var(--text-3)" }}>{n}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {(() => {
                const val = parseInt(diceInput) || 0;
                const min = charityTurns > 0 ? 2 : 1;
                const max = charityTurns > 0 ? 12 : 6;
                const valid = val >= min && val <= max;
                const previewPos = valid ? ((boardPos + val - 1) % 24) + 1 : null;
                const previewCell = valid ? BOARD[previewPos - 1] : null;
                const cc = previewCell ? CELL_COLORS[previewCell.type] : null;
                return (
                  <div style={{ marginTop: 10 }}>
                    {valid && previewCell && (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "9px 12px", borderRadius: 10, background: cc.bg, border: `1px solid ${cc.border}40` }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 800, color: cc.text }}>
                          {charityTurns > 0 ? `주사위 ${dicePair[0]} + ${dicePair[1]} = ${val}` : `주사위 ${val}`}
                          <Doodle name="arrow-right" size={13} tone={cc.text} />
                          칸 {previewPos} · {previewCell.label}
                        </span>
                      </div>
                    )}
                    <button
                      onClick={confirmDice}
                      disabled={!valid}
                      style={{
                        width: "100%", marginTop: 8, padding: "15px", borderRadius: 12, border: "none",
                        cursor: valid ? "pointer" : "not-allowed",
                        background: valid ? "linear-gradient(135deg, #2E6F5E, #3F8A73)" : "var(--surface-3)",
                        color: valid ? "#fff" : "var(--text-3)",
                        fontSize: 15, fontWeight: 900,
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                      }}
                    >
                      <Doodle name="arrow-right" size={18} tone={valid ? "#FFFFFF" : "#98a1ab"} />
                      {valid ? `${val}칸 이동` : "눈금을 선택하세요"}
                    </button>
                  </div>
                );
              })()}
            </div>
          )}

          {/* 주사위 확정 후 — 도착 칸 표시 + 카드 입력 */}
          {diceConfirmed && (() => {
            const landedCell = BOARD[boardPos - 1];
            const cc = CELL_COLORS[landedCell.type];
            return (
            <div>
              {/* 도착 칸 표시 */}
              <div style={{ padding: "10px 14px", borderRadius: 10, background: cc.bg, border: `1px solid ${cc.border}`, marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 800, color: cc.text }}><CellDoodle type={landedCell.type} size={17} /> 칸 {boardPos} — {landedCell.label}</span>
                  <span style={{ fontSize: 11, color: "var(--text-2)" }}><Doodle name="dice" size={11} /> {diceInput}</span>
                </div>
                {passedPaydays > 0 && (
                  <div style={{ marginTop: 6, fontSize: 11, color: "#3F7C61" }}>
                     페이데이 {passedPaydays}번 통과 → +${((jobData?.cashflow || 0) + totalCF - loanInterest) * passedPaydays > 0 ? ((jobData?.cashflow || 0) + totalCF - loanInterest) * passedPaydays : 0} 현금 추가
                  </div>
                )}
                {/* 주사위를 잘못 골라 이동했을 때 — 이동 전으로 돌아가 다시 고른다 */}
                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={revertDiceRoll}
                    aria-label="주사위 다시 고르기"
                    title="이동하기 전으로 돌아가 주사위를 다시 고릅니다"
                    style={{
                      padding: "9px 15px", minHeight: 40,
                      borderRadius: 999, border: `1px solid ${cc.border}`,
                      background: "rgba(255,255,255,0.75)", color: cc.text,
                      fontSize: 12, fontWeight: 800, cursor: "pointer",
                      display: "inline-flex", alignItems: "center", gap: 5,
                      touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <Doodle name="undo" size={13} tone={cc.text} />
                    주사위 다시 고르기
                  </button>
                </div>
              </div>

              {/* 특수 칸: 즉시 기록 (PAYDAY/BABY/DOWNSIZED) */}
              {["PAYDAY", "BABY", "DOWNSIZED"].includes(cellType) && (
                <div style={{ marginBottom: 12 }}>
                  {cellType === "PAYDAY" && <p style={{ fontSize: 12, color: "#3F7C61", margin: "0 0 8px" }}><Doodle name="money-bag" size={12} /> 월급날! 현금흐름이 현금에 추가됩니다.</p>}
                  {cellType === "BABY" && babies >= 3 && (
                    <p style={{ fontSize: 12, color: "var(--text-3)", margin: "0 0 8px" }}>
                       베이비 칸이지만 자녀가 이미 3명입니다. 더 이상의 출산은 불가능하며, 이 턴은 기록만 남습니다.
                    </p>
                  )}
                  {cellType === "BABY" && babies < 3 && (
                    <p style={{ fontSize: 12, color: "#B06C91", margin: "0 0 8px" }}>
                       아기 탄생! 양육비 ${fmtNum(jobData?.childCost)}/월이 총지출에 추가됩니다. (현재 자녀 {babies}명 → {babies + 1}명)
                    </p>
                  )}
                  {cellType === "DOWNSIZED" && <p style={{ fontSize: 12, color: "#B4574A", margin: "0 0 8px" }}><Doodle name="arrow-down" size={12} /> 다운사이즈! 이번 턴에 총지출 ${fmtNum(totalExpense)}을 지불하고, 이후 2턴은 휴식합니다.</p>}
                </div>
              )}

              {/* 기부 칸: 한다/안한다 선택 */}
              {cellType === "CHARITY" && (() => {
                const totalIncome = (jobData?.salary || 0) + totalCF;
                const charityAmount = Math.round(totalIncome * 0.1);
                return (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ fontSize: 12, color: "#8C6FA8", margin: "0 0 8px" }}><Doodle name="handshake" size={12} /> 기부 칸! 총수입의 10%를 기부하면 다음 3턴간 주사위 2개를 사용할 수 있습니다.</p>
                  <div style={{ padding: "10px 12px", borderRadius: 8, background: "#581c8720", border: "1px solid #7C5AA630", marginBottom: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#8C6FA8" }}>
                      <span>총수입 (월급 ${fmtNum(jobData?.salary)} + 패시브 ${fmtNum(totalCF)})</span>
                      <span>${fmtNum(totalIncome)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, color: "#8C6FA8", marginTop: 4 }}>
                      <span>기부금 (10%)</span>
                      <span>${fmtNum(charityAmount)}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => setAction("charity_yes")} style={{
                      flex: 1, padding: "10px", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer",
                      border: action === "charity_yes" ? "2px solid #7C5AA6" : "1px solid var(--border)",
                      background: action === "charity_yes" ? "#7C5AA620" : "var(--surface-2)",
                      color: action === "charity_yes" ? "#8C6FA8" : "var(--text-2)",
                    }}>기부한다 (-${fmtNum(charityAmount)})</button>
                    <button onClick={() => setAction("charity_no")} style={{
                      flex: 1, padding: "10px", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer",
                      border: action === "charity_no" ? "2px solid var(--text-3b)" : "1px solid var(--border)",
                      background: action === "charity_no" ? "var(--border-soft)" : "var(--surface-2)",
                      color: action === "charity_no" ? "var(--text-3)" : "var(--text-2)",
                    }}>안한다</button>
                  </div>
                  {action === "charity_yes" && cash < charityAmount && (
                    <div style={{ padding: "6px 10px", borderRadius: 6, background: "#C0392B15", marginTop: 6 }}>
                      <span style={{ fontSize: 10, color: "#B4574A" }}><Doodle name="warning" size={10} /> 현금 부족 (보유 ${fmtNum(cash)} / 필요 ${fmtNum(charityAmount)})</span>
                    </div>
                  )}
                </div>
                );
              })()}

              {/* 기회칸: 딜 타입 선택 */}
              {cellType === "OPPORTUNITY" && (
                <div style={{ marginBottom: 12 }}>
                  <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 4 }}>딜 타입</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[{ k: "deal1", c: "#2E7D63" }, { k: "deal2", c: "#3A6EA5" }].map(d => (
                      <button key={d.k} onClick={() => { setDealType(d.k); setSelectedCard(null); setCardCategory(null); setCardSubtype(null); }} style={{
                        flex: 1, padding: "8px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer",
                        border: dealType === d.k ? `1.5px solid ${d.c}` : "1px solid var(--border)",
                        background: dealType === d.k ? d.c + "20" : "var(--surface-2)",
                        color: dealType === d.k ? d.c : "var(--text-2)",
                      }}>{d.k === "deal1" ? deck.deal1Name : deck.deal2Name}</button>
                    ))}
                  </div>
                </div>
              )}

          {/* 카드 선택 — OPPORTUNITY는 드릴다운 3단계 */}
          {cellType === "OPPORTUNITY" && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 6 }}>카드 선택</label>

              {/* Step 1: 카테고리 */}
              {!cardCategory && (
                <div>
                  <div style={{ fontSize: 10, color: "var(--text-3b)", marginBottom: 6 }}>1단계 · 어떤 종류의 카드인가요?</div>
                  <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(cardCategoriesWithCounts.length, 4)}, 1fr)`, gap: 6 }}>
                    {cardCategoriesWithCounts.map(({ key, count }) => {
                      const emoji = key === "주식" ? "" : key === "부동산" ? "" : key === "사업" ? "" : "";
                      const color = key === "주식" ? "#2E7D63" : key === "부동산" ? "#3A6EA5" : key === "사업" ? "#B87A14" : "var(--text-2)";
                      return (
                        <button key={key} onClick={() => { setCardCategory(key); setCardSubtype(null); setSelectedCard(null); }} style={{
                          padding: "14px 8px", borderRadius: 10, border: "1px solid " + color + "40",
                          background: color + "10", color: color, cursor: "pointer",
                          fontSize: 13, fontWeight: 700, textAlign: "center",
                        }}>
                          <div style={{ fontSize: 20, marginBottom: 4 }}>{emoji}</div>
                          {key}
                          {isAdmin && (
                            <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 2, fontWeight: 500 }}>({count}장)</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 2: 서브타입 (서브타입이 2개 이상일 때만 표시) */}
              {cardCategory && !cardSubtype && cardSubtypesWithCounts.length >= 2 && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                    <button onClick={() => { setCardCategory(null); setCardSubtype(null); setSelectedCard(null); }} style={{
                      padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                      background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                    }}>← 뒤로</button>
                    <span style={{ fontSize: 10, color: "var(--text-3b)" }}>2단계 · {cardCategory} 중 어떤 것?</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                    {cardSubtypesWithCounts.map(({ key, count }) => (
                      <button key={key} onClick={() => { setCardSubtype(key); setSelectedCard(null); }} style={{
                        padding: "10px", borderRadius: 8, border: "1px solid var(--border)",
                        background: "var(--surface-2)", color: "var(--text-1b)", cursor: "pointer",
                        fontSize: 12, fontWeight: 600, textAlign: "left",
                      }}>
                        {key} {isAdmin && <span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 500 }}>({count}장)</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 3: 실제 카드 선택 */}
              {cardCategory && cardSubtype && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                    <button onClick={() => {
                      // 서브타입이 1개뿐이면 자동 선택되므로 카테고리까지 비워야 됨
                      if (cardSubtypesWithCounts.length <= 1) {
                        setCardCategory(null); setCardSubtype(null); setSelectedCard(null);
                      } else {
                        setCardSubtype(null); setSelectedCard(null);
                      }
                    }} style={{
                      padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                      background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                    }}>← 뒤로</button>
                    <span style={{ fontSize: 10, color: "var(--text-3b)" }}>{cardSubtypesWithCounts.length <= 1 ? "2단계 ·" : "3단계 ·"}</span>
                    <span style={{ fontSize: 11, color: "var(--text-1b)", fontWeight: 600 }}>
                      {cardCategory}{cardSubtypesWithCounts.length > 1 ? ` / ${cardSubtype}` : ""}
                    </span>
                    {isAdmin && <span style={{ fontSize: 10, color: "var(--text-2)" }}>({filteredCards.length}장)</span>}
                  </div>
                  <CardPicker
                    isAdmin={isAdmin}
                    cards={oppAvailableOptions.map(({ card, key }) => ({
                      key, card,
                      kind: dealType === "deal1" ? "deal1" : "deal2",
                      fields: cardFieldsFor(card, "OPPORTUNITY"),
                    }))}
                    selectedKey={selectedCard ? selectedCardKey : null}
                    onSelect={chooseCard}
                    usedCount={Math.max(0, filteredCards.length - oppAvailableOptions.length)}
                    maxHeight="min(58vh, 500px)"
                    hint="카드를 눌러 고르세요"
                    emptyText="이 종류의 카드를 모두 뽑았습니다"
                  />
                </div>
              )}
            </div>
          )}

          {/* MARKET 카드 — 드릴다운 3단계 */}
          {cellType === "MARKET" && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 6 }}>카드 선택</label>

              {/* Step 1: 카테고리 */}
              {!marketCategory && (
                <div>
                  <div style={{ fontSize: 10, color: "var(--text-3b)", marginBottom: 6 }}>1단계 · 어떤 카드인가요?</div>
                  <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(marketCategoriesWithCounts.length, 3)}, 1fr)`, gap: 6 }}>
                    {marketCategoriesWithCounts.map(({ key, count }) => {
                      const emoji = key === "부동산" ? "" : key === "사업" ? "" : "";
                      const color = key === "부동산" ? "#3A6EA5" : key === "사업" ? "#B87A14" : "#C0392B";
                      const label = key === "이벤트" ? "이벤트/특수" : `${key} 제안`;
                      return (
                        <button key={key} onClick={() => { setMarketCategory(key); setMarketSubtype(null); setSelectedCard(null); }} style={{
                          padding: "14px 8px", borderRadius: 10, border: "1px solid " + color + "40",
                          background: color + "10", color: color, cursor: "pointer",
                          fontSize: 13, fontWeight: 700, textAlign: "center",
                        }}>
                          <div style={{ fontSize: 20, marginBottom: 4 }}>{emoji}</div>
                          {label}
                          {isAdmin && (
                            <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 2, fontWeight: 500 }}>({count}장)</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 2: 서브타입 */}
              {marketCategory && !marketSubtype && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                    <button onClick={() => { setMarketCategory(null); setMarketSubtype(null); setSelectedCard(null); }} style={{
                      padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                      background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                    }}>← 뒤로</button>
                    <span style={{ fontSize: 10, color: "var(--text-3b)" }}>2단계 · {marketCategory} 종류</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                    {marketSubtypesWithCounts.map(({ key, count }) => (
                      <button key={key} onClick={() => { setMarketSubtype(key); setSelectedCard(null); }} style={{
                        padding: "10px", borderRadius: 8, border: "1px solid var(--border)",
                        background: "var(--surface-2)", color: "var(--text-1b)", cursor: "pointer",
                        fontSize: 12, fontWeight: 600, textAlign: "left",
                      }}>
                        {key} {isAdmin && <span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 500 }}>({count}장)</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 3: 카드 선택 */}
              {marketCategory && marketSubtype && (
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                    <button onClick={() => { setMarketSubtype(null); setSelectedCard(null); }} style={{
                      padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                      background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                    }}>← 뒤로</button>
                    <span style={{ fontSize: 10, color: "var(--text-3b)" }}>3단계 ·</span>
                    <span style={{ fontSize: 11, color: "var(--text-1b)", fontWeight: 600 }}>{marketCategory} / {marketSubtype}</span>
                    {isAdmin && <span style={{ fontSize: 10, color: "var(--text-2)" }}>({filteredMarketCards.length}장)</span>}
                  </div>
                  <CardPicker
                    isAdmin={isAdmin}
                    cards={marketAvailableOptions.map(({ card, key }) => ({
                      key, card, kind: "market",
                      fields: cardFieldsFor(card, "MARKET"),
                    }))}
                    selectedKey={selectedCard ? selectedCardKey : null}
                    onSelect={chooseCard}
                    usedCount={Math.max(0, filteredMarketCards.length - marketAvailableOptions.length)}
                    maxHeight="min(52vh, 460px)"
                    hint="카드를 눌러 고르세요"
                    emptyText="이 종류의 카드를 모두 뽑았습니다"
                  />
                </div>
              )}
            </div>
          )}

          {/* DOODAD 카드 — 기존 드롭다운 유지 (43장, 단순 구조) */}
          {cellType === "DOODAD" && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 4 }}>카드 선택</label>
              <CardPicker
                isAdmin={isAdmin}
                cards={availableCardOptions.map(({ card, key }) => ({
                  key, card, kind: "doodad",
                  fields: cardFieldsFor(card, "DOODAD"),
                }))}
                selectedKey={selectedCard ? selectedCardKey : null}
                onSelect={chooseCard}
                usedCount={Math.max(0, cardList.length - availableCardOptions.length)}
                maxHeight="min(58vh, 500px)"
                hint="카드를 눌러 고르세요"
                emptyText="이 종류의 카드를 모두 뽑았습니다"
              />
            </div>
          )}

          {/* 카드 미리보기 */}
          {selectedCard && (() => {
            const isChildDoodad = cellType === "DOODAD" && RE_CHILD_DOODAD.test(selectedCard.desc || "");
            const doodadAmt = parseNum(selectedCard.amount);
            const actualDoodadCost = isChildDoodad ? doodadAmt * babies : doodadAmt;
            const cardDown = extractDown(selectedCard);
            const cardPrice = parseNum(selectedCard.price);
            // 🆕 down이 $0이어도 loan은 정상 계산 (price - down)
            // 100% 대출 매수 카드 대응 (예: 악성 매물)
            const cardLoan = cardPrice > 0 ? cardPrice - cardDown : 0;
            const cardCF = parseNumNeg(selectedCard.cf);
            const isOppCard = cellType === "OPPORTUNITY";
            const isStockCard = isStock(selectedCard);
            return (
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "var(--surface-2)", marginBottom: 12 }}>
              {/* 카드 자체가 위 선택기에 그려지므로 여기서는 재무 요약·행동만 보여준다 */}
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: "#4A76A0", marginBottom: 8 }}>
                <Doodle name="check" size={13} tone="#4A76A0" /> 위 카드로 진행합니다
              </div>

              {/* 재무 정보 테이블 — 기회카드(부동산/사업) */}
              {isOppCard && !isStockCard && (cardPrice > 0 || cardDown > 0 || cardCF !== 0) && (
                <div style={{ borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)" }}>
                  {[
                    // 🆕 cardPrice가 있으면 착수금/대출도 항상 표시 ($0이어도)
                    // 카드의 전체 재무 구조를 한눈에 파악하기 위함
                    cardPrice > 0 && { label: "총 가격", value: `$${fmtNum(cardPrice)}`, color: "var(--text-1)", bg: "#ffffff08" },
                    cardPrice > 0 && { label: "착수금", value: `$${fmtNum(cardDown)}`, color: "#8C6412", bg: "#B87A1408" },
                    cardPrice > 0 && { label: "은행 대출", value: `$${fmtNum(cardLoan)}`, color: "#B4574A", bg: "#C0392B08" },
                    cardCF !== 0 && { label: "월 현금흐름", value: `${cardCF >= 0 ? "+" : "-"}$${fmtNum(Math.abs(cardCF))}`, color: cardCF >= 0 ? "#3F7C61" : "#B4574A", bg: cardCF >= 0 ? "#2E7D6308" : "#C0392B08" },
                    selectedCard.roi && { label: "ROI", value: selectedCard.roi, color: "#4A76A0", bg: "#3A6EA508" },
                  ].filter(Boolean).map((row, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", background: row.bg, borderBottom: "1px solid var(--border-soft)" }}>
                      <span style={{ fontSize: 11, color: "var(--text-2)" }}>{row.label}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: row.color }}>{row.value}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* 재무 정보 — 주식 카드 */}
              {isOppCard && isStockCard && cardPrice > 0 && (
                <div style={{ padding: "6px 10px", borderRadius: 8, background: "#2E7D6310", border: "1px solid #2E7D6330" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 11, color: "var(--text-2)" }}>주당 가격</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "#3F7C61" }}>{selectedCard.price}</span>
                  </div>
                </div>
              )}

              {/* 재무 정보 — MARKET 카드 */}
              {cellType === "MARKET" && (selectedCard.sell || selectedCard.special) && (
                <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  {selectedCard.sell && <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: "#B87A1415", color: "#8C6412" }}>매각가: {selectedCard.sell}</span>}
                  {selectedCard.special && <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: "#C0392B15", color: "#B4574A" }}>{selectedCard.special}</span>}
                </div>
              )}

              {/* 재무 정보 — DOODAD 카드 */}
              {cellType === "DOODAD" && selectedCard.amount && (
                <div style={{ padding: "6px 10px", borderRadius: 8, background: "#B87A1408", border: "1px solid #B87A1420", marginTop: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 11, color: "var(--text-2)" }}>지출</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "#B4574A" }}>{selectedCard.amount}</span>
                  </div>
                </div>
              )}

              {/* DOODAD 자녀 조건부 */}
              {isChildDoodad && (
                <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 6, background: babies > 0 ? "#B44C7B20" : "#2E7D6315", border: `1px solid ${babies > 0 ? "#B44C7B30" : "#2E7D6330"}` }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: babies > 0 ? "#B06C91" : "#3F7C61" }}>
                     자녀 {babies}명 × ${fmtNum(doodadAmt)} = ${fmtNum(actualDoodadCost)} {babies === 0 && "(자녀 없음 — 지출 없음)"}
                  </span>
                </div>
              )}

              {/* DOODAD 부채발생 카드 — 결제 방식 선택 (세탁기/카라반) */}
              {cellType === "DOODAD" && (() => {
                const opt = parseDebtOptionCard(selectedCard);
                if (!opt) return null;
                const insufficientCash = cash < opt.fullCashAmount;
                return (
                  <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, background: "#1e1b4b40", border: "1px solid #6366f130" }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#a5b4fc", marginBottom: 8 }}><Doodle name="card" size={11} /> 결제 방식을 선택하세요</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {/* 옵션 A: 현금 일시불 */}
                      <button
                        onClick={() => setDebtCardPayment("cash")}
                        disabled={insufficientCash}
                        style={{
                          padding: "10px 12px", borderRadius: 8, cursor: insufficientCash ? "not-allowed" : "pointer",
                          border: debtCardPayment === "cash" ? "2px solid #2E7D63" : "1px solid var(--border)",
                          background: debtCardPayment === "cash" ? "#2E7D6315" : "var(--surface-2)",
                          textAlign: "left", opacity: insufficientCash ? 0.5 : 1,
                        }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: debtCardPayment === "cash" ? "#3F7C61" : "var(--text-1b)", marginBottom: 2 }}>
                           현금 일시불 (-${fmtNum(opt.fullCashAmount)})
                        </div>
                        <div style={{ fontSize: 10, color: "var(--text-2)" }}>
                          {insufficientCash
                            ? `현금 부족 (현재 $${fmtNum(cash)}, 필요 $${fmtNum(opt.fullCashAmount)})`
                            : "부채/이자 증가 없음 — 깨끗하게 지불"}
                        </div>
                      </button>
                      {/* 옵션 B: 신용카드/대출 */}
                      <button
                        onClick={() => setDebtCardPayment("debt")}
                        style={{
                          padding: "10px 12px", borderRadius: 8, cursor: "pointer",
                          border: debtCardPayment === "debt" ? "2px solid #C0392B" : "1px solid var(--border)",
                          background: debtCardPayment === "debt" ? "#C0392B15" : "var(--surface-2)",
                          textAlign: "left",
                        }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: debtCardPayment === "debt" ? "#B4574A" : "var(--text-1b)", marginBottom: 2 }}>
                           신용카드/대출 사용
                          {opt.cashUpfront > 0 && ` (선불 -$${fmtNum(opt.cashUpfront)})`}
                        </div>
                        <div style={{ fontSize: 10, color: "var(--text-2)" }}>
                          부채 +${fmtNum(opt.debtAmount)} · 월 이자 +${fmtNum(opt.monthlyInterest)} (카드 명시 이자율)
                        </div>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
            );
          })()}

          {/* 주식 수량 입력 (무상증자/감자 카드는 자동 적용이므로 입력칸 숨김) */}
          {selectedCard && isStock(selectedCard) && cellType === "OPPORTUNITY" && !isSplitCard(selectedCard) && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 4 }}>주식 수량 (주)</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input type="number" min={1} max={1000} value={shares}
                  onChange={e => { const v = e.target.value; setShares(v === "" ? "" : Math.max(1, Math.min(1000, parseInt(v) || 0))); }}
                  style={{ flex: 1, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1)", fontSize: 16, fontWeight: 800, textAlign: "center", boxSizing: "border-box", outline: "none" }}
                />
                {action === "sell" && (() => {
                  const owned = getOwnedShares(selectedCard);
                  return owned > 0 ? (
                    <button onClick={() => setShares(owned)} style={{
                      padding: "10px 14px", borderRadius: 10, border: "1px solid #B87A1440", cursor: "pointer",
                      background: "#B87A1415", color: "#8C6412", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap",
                    }}>전부 ({owned})</button>
                  ) : null;
                })()}
              </div>
              <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 4, textAlign: "center" }}>
                {action === "sell" ? `보유 ${fmtNum(getOwnedShares(selectedCard))}주` : "최대 1,000주"}
              </div>
              {selectedCard.price && action !== "sell" && (
                <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4, textAlign: "center" }}>
                  {shares || 0}주 × {selectedCard.price} = ${fmtNum((parseInt(shares) || 0) * parseNum(selectedCard.price))}
                </div>
              )}
            </div>
          )}

          {/* 주식 매각가격 입력 (기회칸에서 매각 선택 시) */}
          {cellType === "OPPORTUNITY" && selectedCard && isStock(selectedCard) && action === "sell" && (() => {
            const stockName = (selectedCard.sub || "").trim();
            const ownedShares = stockAssets.filter(a => a.name.includes(stockName)).reduce((s, a) => s + (a.shares || 0), 0);
            const sellValid = ownedShares >= (parseInt(shares) || 0) && ownedShares > 0;
            return (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "var(--text-2)", display: "block", marginBottom: 4 }}>매각 단가 ($)</label>
              <input type="number" min={1} value={sellPriceInput}
                onChange={e => setSellPriceInput(Math.max(1, parseInt(e.target.value) || 1))}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid #B87A1440", background: "var(--surface-2)", color: "#8C6412", fontSize: 16, fontWeight: 800, textAlign: "center", boxSizing: "border-box", outline: "none" }}
              />
              <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4, textAlign: "center" }}>
                {shares || 0}주 × ${sellPriceInput} = <span style={{ color: "#8C6412", fontWeight: 700 }}>${fmtNum((parseInt(shares) || 0) * sellPriceInput)}</span>
              </div>
              <div style={{ padding: "6px 10px", borderRadius: 6, background: sellValid ? "#2E7D6310" : "#C0392B15", marginTop: 6, border: `1px solid ${sellValid ? "#2E7D6330" : "#C0392B30"}` }}>
                <span style={{ fontSize: 10, color: sellValid ? "#3F7C61" : "#B4574A", fontWeight: 600 }}>
                  {ownedShares > 0 ? `보유 ${ownedShares}주 / 매각 ${parseInt(shares) || 0}주 → ${sellValid ? "매각 가능" : `${(parseInt(shares) || 0) - ownedShares}주 부족`}` : " 보유 중인 주식이 없습니다"}
                </span>
              </div>
            </div>
            );
          })()}

          {/* 액션 버튼 — 무상증자/감자는 자동 적용, 주식이면 구매/매각/패스, 아니면 구매/권리판매/패스 */}
          {cellType === "OPPORTUNITY" && selectedCard && !isSplitCard(selectedCard) && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                {(isStock(selectedCard) && getOwnedShares(selectedCard) > 0
                  ? [{ k: "buy", label: "구매", c: "#2E7D63" }, { k: "sell", label: "매각", c: "#B87A14" }, { k: "pass", label: "패스", c: "#C0392B" }]
                  : isStock(selectedCard)
                  ? [{ k: "buy", label: "구매", c: "#2E7D63" }, { k: "pass", label: "패스", c: "#C0392B" }]
                  : [{ k: "buy", label: "구매", c: "#2E7D63" }, { k: "rights", label: "권리판매", c: "#6B5AA6" }, { k: "pass", label: "패스", c: "#C0392B" }]
                ).map(a => (
                  <button key={a.k} onClick={() => {
                    setAction(a.k);
                    if (a.k === "rights" && selectedCard) {
                      const down = isStock(selectedCard) ? parseNum(selectedCard.price) * shares : extractDown(selectedCard);
                      setRightsPrice(Math.round(down * 0.1));
                    }
                  }} style={{
                    flex: 1, minWidth: 60, padding: "10px 6px", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer",
                    border: action === a.k ? `2px solid ${a.c}` : "1px solid var(--border)",
                    background: action === a.k ? a.c + "20" : "var(--surface-2)",
                    color: action === a.k ? a.c : "var(--text-2)",
                  }}>{a.label}</button>
                ))}
              </div>

              {/* 권리금 입력 */}
              {action === "rights" && (() => {
                const down = isStock(selectedCard) ? parseNum(selectedCard.price) * shares : extractDown(selectedCard);
                const guideline = Math.round(down * 0.1);
                return (
                <div style={{ padding: "10px 12px", borderRadius: 10, background: "#6B5AA610", border: "1px solid #6B5AA630", marginBottom: 8 }}>
                  <label style={{ fontSize: 11, color: "#7E6FB0", display: "block", marginBottom: 4 }}>권리금 ($)</label>
                  <input type="number" min={0} value={rightsPrice}
                    onChange={e => setRightsPrice(Math.max(0, parseInt(e.target.value) || 0))}
                    style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #6B5AA640", background: "var(--surface-2)", color: "#7E6FB0", fontSize: 16, fontWeight: 800, textAlign: "center", boxSizing: "border-box", outline: "none" }}
                  />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                    <span style={{ fontSize: 10, color: "var(--text-2)" }}>가이드라인: 착수금 ${fmtNum(down)} × 10% = <span style={{ color: "#7E6FB0", fontWeight: 700 }}>${fmtNum(guideline)}</span></span>
                    {rightsPrice !== guideline && (
                      <button onClick={() => setRightsPrice(guideline)} style={{ padding: "2px 8px", borderRadius: 4, border: "1px solid #6B5AA630", background: "#6B5AA610", color: "#7E6FB0", fontSize: 9, cursor: "pointer" }}>기본값</button>
                    )}
                  </div>
                  <p style={{ fontSize: 10, color: "var(--text-2)", margin: "4px 0 0", textAlign: "center" }}>
                    다른 플레이어에게 이 카드의 구매 권리를 ${fmtNum(rightsPrice)}에 판매합니다
                  </p>
                </div>
                );
              })()}
              {/* 현금 체크 + 대출 시스템 */}
              {action === "buy" && buyCost > 0 && (
                <div style={{ borderRadius: 10, overflow: "hidden", border: `1px solid ${cashCheck.enough ? "#2E7D6330" : "#B87A1430"}` }}>
                  <div style={{ padding: "8px 12px", background: cashCheck.enough ? "#2E7D6310" : "#B87A1410" }}>
                    <p style={{ fontSize: 11, color: cashCheck.enough ? "#3F7C61" : "#8C6412", margin: 0, fontWeight: 600 }}>
                      {cashCheck.enough ? "" : ""} {cashCheck.message}
                    </p>
                  </div>
                  {!cashCheck.enough && (
                    <BankLoanUI
                      shortage={Math.max(0, buyCost - effectiveCash)}
                      bankLoan={bankLoan}
                      monthlyCF={jobData ? (jobData.salary + totalCF - adjustedTotalExpense + loanInterest - thisTurnNewLoanInterest) : 0}
                      currentInterest={loanInterest}
                      onLoan={(amount) => askConfirm({
                        title: "은행 대출 실행",
                        summary: [
                          { label: "대출 금액", value: `+$${fmtNum(amount)}`, tone: "#2C5540" },
                          { label: "월 이자 (10%)", value: `-$${fmtNum(Math.round(amount * 0.1))}`, tone: "#9E4436" },
                        ],
                        confirmLabel: "대출 받기",
                        run: () => {
                        const loanEntry = createExtraLoanTurn({
                          turn: currentTurn,
                          loanAction: "borrow",
                          loanAmount: amount,
                          time: timerOn ? elapsed : null,
                        });
                        loanEntry.transaction = `은행 대출 +$${fmtNum(amount)} (이자 월 +$${fmtNum(Math.round(amount * 0.1))})`;
                        pushUndo("은행 대출");
                        setTurnLog(prev => [...prev, loanEntry]);
                        },
                      })}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* 무상증자/감자 — 자동 적용 안내 */}
          {cellType === "OPPORTUNITY" && selectedCard && isSplitCard(selectedCard) && (() => {
            const mult = getSplitMultiplier(selectedCard);
            const stockName = (selectedCard.sub || "").trim();
            const owned = stockAssets.filter(a => a.name.includes(stockName)).reduce((s, a) => s + (a.shares || 0), 0);
            const after = Math.floor(owned * mult);
            const isSplit = mult >= 1;
            return (
              <div style={{ padding: "12px 14px", borderRadius: 10, marginBottom: 12, background: isSplit ? "#2E7D6310" : "#C0392B10", border: `1px solid ${isSplit ? "#2E7D6330" : "#C0392B30"}` }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: isSplit ? "#3F7C61" : "#B4574A", marginBottom: 4 }}>
                  {isSplit ? "" : ""} {selectedCard.special || (isSplit ? "무상증자" : "감자")} — 자동 적용
                </div>
                {owned > 0 ? (
                  <div style={{ fontSize: 11, color: "var(--text-3)" }}>
                    보유 {stockName} {fmtNum(owned)}주 → <span style={{ fontWeight: 700, color: isSplit ? "#3F7C61" : "#B4574A" }}>{fmtNum(after)}주</span> (×{mult})
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                    {stockName} 미보유 → 해당 없음 (자동 패스)
                  </div>
                )}
                <div style={{ fontSize: 10, color: "var(--text-3b)", marginTop: 4 }}>턴 기록 버튼을 누르면 자동으로 적용됩니다</div>
              </div>
            );
          })()}

          {cellType === "MARKET" && selectedCard && (() => {
            const cardText = (selectedCard.desc || "") + (selectedCard.special || "");
            const isDamageCard = RE_DAMAGE.test(cardText);
            const isPlumbing = RE_PLUMBING.test(cardText);
            const isRateDrop = /이자율 하락/.test(cardText);

            // 손상 카드 전용 단가 및 총 피해액 미리보기
            const perUnitMatch = (selectedCard.special || selectedCard.desc || "").match(/\$?([0-9,]+)/);
            const perUnit = perUnitMatch ? parseInt(perUnitMatch[1].replace(/,/g, "")) || 0 : 0;
            const realEstateAssets_ = assets.filter(a => a.type === "부동산");
            const totalUnits = realEstateAssets_.reduce((sum, a) => sum + getAssetUnits(a), 0);
            const damageTotal = perUnit * totalUnits;

            // 배관 카드: 다가구 주택 보유 여부
            const multiFamilyAssets = assets.filter(a =>
              a.type === "부동산" && /가구|다가구/.test(a.name)
            );
            const hasMultiFamily = multiFamilyAssets.length > 0;

            // 이자율 하락 카드: 3/2 주택 보유 여부 + 차익 계산
            const threeByTwoAssets = assets.filter(a =>
              a.type === "부동산" && /주택/.test(a.name) && !/가구|다가구|아파트/.test(a.name)
            );
            const has32House = threeByTwoAssets.length > 0;

            let actions;
            if (isPlumbing) {
              actions = hasMultiFamily
                ? [{ k: "damage", label: `배관 수리 지불 (-$${fmtNum(perUnit)})`, c: "#C0392B" }]
                : [{ k: "na", label: "다가구 주택 미보유 — 해당없음", c: "var(--text-3b)" }];
            } else if (isDamageCard) {
              actions = [{ k: "damage", label: totalUnits > 0 ? `손상 지불 ($${fmtNum(damageTotal)})` : "해당 자산 없음 — 건너뛰기", c: "#C0392B" }];
            } else {
              // 🆕 MARKET 판매 카드: 카드의 sell 필드에서 고정 매각가 추출
              let cardSellPrice = 0;
              if (selectedCard.sell) {
                cardSellPrice = parseNum(selectedCard.sell);
              } else {
                const priceMatch = (selectedCard.desc || "").match(/\$([0-9]{1,3}(?:,[0-9]{3})*)/);
                if (priceMatch) cardSellPrice = parseInt(priceMatch[1].replace(/,/g, "")) || 0;
              }
              const sellBtnLabel = cardSellPrice > 0
                ? `판매 ($${fmtNum(cardSellPrice)})`
                : "판매";
              actions = [
                { k: "sell", label: sellBtnLabel, c: "#B87A14" },
                { k: "hold", label: "홀딩", c: "#3A6EA5" },
                { k: "na", label: "해당없음", c: "var(--text-3b)" }
              ];
            }

            return (
              <>
                <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                  {actions.map(a => (
                    <button key={a.k} onClick={() => setAction(a.k)} style={{
                      flex: 1, padding: "10px", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer",
                      border: action === a.k ? `2px solid ${a.c}` : "1px solid var(--border)",
                      background: action === a.k ? a.c + "20" : "var(--surface-2)",
                      color: action === a.k ? (a.k === "na" ? "var(--text-3)" : a.c) : "var(--text-2)",
                    }}>{a.label}</button>
                  ))}
                </div>

                {/* 판매 선택 시 고정 매각가 + 순익 미리보기 */}
                {action === "sell" && !isDamageCard && !isPlumbing && (() => {
                  // 매각 대상 자산 찾기
                  const descForSell = (selectedCard.desc || "") + (selectedCard.sell || "") + (selectedCard.special || "");
                  let sellAsset = null;
                  for (const rule of SELL_RULES) {
                    if (rule.descRe.test(descForSell)) {
                      sellAsset = findLastSafe(assets, a => a.type !== "주식" && rule.assetRe.test(a.name));
                      if (sellAsset) break;
                    }
                  }
                  if (!sellAsset) sellAsset = findLastSafe(assets, a => a.type !== "주식");

                  // 🆕 이자율 하락 카드: 차익 = 주택가격 + $50K - 대출
                  let cardSellPrice = 0;
                  let netProceeds = 0;
                  let formulaText = "";
                  if (isRateDrop && sellAsset) {
                    const assetPrice = parseNum(sellAsset.price || sellAsset.cost || 0);
                    const assetLoanForCalc = sellAsset.loan || 0;
                    netProceeds = assetPrice + 50000 - assetLoanForCalc;
                    cardSellPrice = netProceeds; // 표시용
                    formulaText = `$${fmtNum(assetPrice)} + $50,000 − $${fmtNum(assetLoanForCalc)} = $${fmtNum(netProceeds)}`;
                  } else {
                    // 일반 카드: sell 필드 or desc에서 금액 추출
                    if (selectedCard.sell) {
                      cardSellPrice = parseNum(selectedCard.sell);
                    } else {
                      const priceMatch = (selectedCard.desc || "").match(/\$([0-9]{1,3}(?:,[0-9]{3})*)/);
                      if (priceMatch) cardSellPrice = parseInt(priceMatch[1].replace(/,/g, "")) || 0;
                    }
                    const assetLoan_ = sellAsset?.loan || 0;
                    netProceeds = Math.max(0, cardSellPrice - assetLoan_);
                  }

                  const assetLoan = sellAsset?.loan || 0;

                  return (
                    <div style={{ padding: "12px 14px", borderRadius: 10, background: "#B87A1410", border: "1px solid #B87A1430", marginBottom: 12 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#8C6412", marginBottom: 6 }}>
                         카드의 정해진 매각 조건
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 10px", fontSize: 11 }}>
                        <span style={{ color: "var(--text-3)" }}>매각 대상:</span>
                        <span style={{ color: "var(--text-1)", fontWeight: 600 }}>
                          {sellAsset ? `${sellAsset.name} (${sellAsset.type})` : " 보유 자산 없음"}
                        </span>
                        {isRateDrop ? (
                          <>
                            <span style={{ color: "var(--text-3)" }}>계산식:</span>
                            <span style={{ color: "#4A76A0", fontSize: 10 }}>
                              주택가격 + $50,000 − 대출
                            </span>
                            {sellAsset && (
                              <>
                                <span style={{ color: "var(--text-3)" }}>대입:</span>
                                <span style={{ color: "#4A76A0", fontSize: 10 }}>{formulaText}</span>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <span style={{ color: "var(--text-3)" }}>매각가:</span>
                            <span style={{ color: "#8C6412", fontWeight: 800 }}>${fmtNum(cardSellPrice)}</span>
                            {sellAsset && assetLoan > 0 && (
                              <>
                                <span style={{ color: "var(--text-3)" }}>기존 대출 상환:</span>
                                <span style={{ color: "#B4574A", fontWeight: 700 }}>-${fmtNum(assetLoan)}</span>
                              </>
                            )}
                          </>
                        )}
                        {sellAsset && (
                          <>
                            <span style={{ color: "var(--text-3)", borderTop: "1px solid var(--border)", paddingTop: 4 }}>수령 순익:</span>
                            <span style={{ color: "#3F7C61", fontWeight: 800, fontSize: 14, borderTop: "1px solid var(--border)", paddingTop: 4 }}>+${fmtNum(netProceeds)}</span>
                          </>
                        )}
                      </div>
                      <div style={{ fontSize: 9, color: "var(--text-2)", marginTop: 6, fontStyle: "italic" }}>
                        ℹ 매각가는 카드에 정해진 금액으로 자동 적용됩니다 (수정 불가)
                      </div>
                    </div>
                  );
                })()}

                {/* 배관 카드 전용 안내 */}
                {isPlumbing && (
                  <div style={{
                    padding: "8px 12px", borderRadius: 8,
                    background: hasMultiFamily ? "#9E443615" : "var(--surface-3)",
                    border: `1px solid ${hasMultiFamily ? "#C0392B30" : "var(--surface-3)"}`,
                    marginBottom: 12,
                  }}>
                    {hasMultiFamily ? (
                      <>
                        <p style={{ fontSize: 11, color: "#B4574A", margin: 0, fontWeight: 600 }}>
                           다가구 주택 보유 중 → 배관 수리비 <span style={{ color: "#C0392B", fontWeight: 800 }}>-${fmtNum(perUnit)}</span> 지불
                        </p>
                        <p style={{ fontSize: 9, color: "var(--text-2)", margin: "4px 0 0" }}>
                          {multiFamilyAssets.map(a => a.name).join(" · ")}
                        </p>
                      </>
                    ) : (
                      <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, fontWeight: 600 }}>
                        ℹ 다가구 주택 미보유 → 해당없음으로 턴 넘김
                      </p>
                    )}
                  </div>
                )}

                {/* 이자율 하락 카드 전용 안내 */}
                {isRateDrop && action === "sell" && (
                  <div style={{
                    padding: "10px 12px", borderRadius: 8,
                    background: has32House ? "#27695115" : "var(--surface-3)",
                    border: `1px solid ${has32House ? "#2E7D6330" : "var(--surface-3)"}`,
                    marginBottom: 12,
                  }}>
                    {has32House ? (
                      <>
                        <p style={{ fontSize: 11, color: "#3F7C61", margin: 0, fontWeight: 700 }}>
                           3/2 주택 보유 중 — 차익 계산식 안내
                        </p>
                        <p style={{ fontSize: 10, color: "var(--text-body)", margin: "6px 0 0", lineHeight: 1.6 }}>
                          차익 = (주택 가격 + <span style={{ color: "#BC841B", fontWeight: 700 }}>$50,000</span> − 대출)
                        </p>
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
                          {threeByTwoAssets.map((a, i) => {
                            const price = parseNum(a.price || a.cost || 0);
                            const loan = parseNum(a.loan || 0);
                            const profit = price + 50000 - loan;
                            return (
                              <p key={i} style={{ fontSize: 10, color: "var(--text-3)", margin: "2px 0" }}>
                                {a.name}: (${fmtNum(price)} + $50,000 − ${fmtNum(loan)}) = <span style={{ color: "#2E7D63", fontWeight: 700 }}>+${fmtNum(profit)}</span>
                              </p>
                            );
                          })}
                        </div>
                        <p style={{ fontSize: 9, color: "var(--text-3b)", margin: "6px 0 0" }}>
                          ℹ 차익은 위 공식으로 자동 계산되어 매각됩니다.
                        </p>
                      </>
                    ) : (
                      <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, fontWeight: 600 }}>
                        ℹ 3/2 주택 미보유 → 매각 대상 없음
                      </p>
                    )}
                  </div>
                )}

                {/* 기존 임차인 자산 손상 카드 안내 */}
                {isDamageCard && !isPlumbing && (
                  <div style={{ padding: "8px 12px", borderRadius: 8, background: "#9E443615", border: "1px solid #C0392B30", marginBottom: 12 }}>
                    <p style={{ fontSize: 11, color: "#B4574A", margin: 0, fontWeight: 600 }}>
                       보유 부동산 {realEstateAssets_.length}개 / 총 {totalUnits}채 × ${fmtNum(perUnit)} = <span style={{ color: "#C0392B", fontWeight: 800 }}>-${fmtNum(damageTotal)}</span>
                    </p>
                    {realEstateAssets_.length > 0 && (
                      <p style={{ fontSize: 9, color: "var(--text-2)", margin: "4px 0 0" }}>
                        {realEstateAssets_.map(a => `${a.name}(${getAssetUnits(a)}채)`).join(" · ")}
                      </p>
                    )}
                  </div>
                )}
              </>
            );
          })()}

          {/* 판매 불가 경고 */}
          {cellType === "MARKET" && action === "sell" && !sellCheck.eligible && (
            <div style={{ padding: "10px 14px", borderRadius: 10, background: "#C0392B15", border: "1px solid #C0392B30", marginBottom: 12 }}>
              <p style={{ fontSize: 12, color: "#B4574A", margin: 0, fontWeight: 600 }}><Doodle name="warning" size={12} /> {sellCheck.message}</p>
              <p style={{ fontSize: 10, color: "var(--text-2)", margin: "4px 0 0" }}>해당 자산을 보유하고 있어야 판매할 수 있습니다. "해당없음"을 선택하세요.</p>
            </div>
          )}

          <button onClick={handleRecordTurn} disabled={
            !diceConfirmed ||
            (["OPPORTUNITY","MARKET","DOODAD"].includes(cellType) && !selectedCard) ||
            (cellType === "OPPORTUNITY" && !action) ||
            (cellType === "MARKET" && selectedCard && !action) ||
            (cellType === "CHARITY" && !action) ||
            (cellType === "CHARITY" && action === "charity_yes" && cash < Math.round(((jobData?.salary || 0) + totalCF) * 0.1)) ||
            (cellType === "MARKET" && action === "sell" && !sellCheck.eligible) ||
            (!cashCheck.enough) ||
            (cellType === "OPPORTUNITY" && action === "sell" && isStock(selectedCard) && (getOwnedShares(selectedCard) < (parseInt(shares) || 0) || getOwnedShares(selectedCard) === 0)) ||
            // 🆕 부채발생 두대드 카드: 결제 옵션 미선택이거나, 현금 옵션인데 잔액 부족이면 비활성화
            (cellType === "DOODAD" && parseDebtOptionCard(selectedCard) && (
              !debtCardPayment ||
              (debtCardPayment === "cash" && cash < parseDebtOptionCard(selectedCard).fullCashAmount) ||
              (debtCardPayment === "debt" && cash < parseDebtOptionCard(selectedCard).cashUpfront)
            ))
          } style={{
            width: "100%", padding: "14px", borderRadius: 12, border: "none", cursor: "pointer",
            background: "linear-gradient(135deg, #3A6EA5, #6B5AA6)", color: "#fff",
            fontSize: 14, fontWeight: 800,
            opacity: !diceConfirmed || (["OPPORTUNITY","MARKET","DOODAD"].includes(cellType) && !selectedCard) || (cellType === "MARKET" && action === "sell" && !sellCheck.eligible) || !cashCheck.enough || (cellType === "OPPORTUNITY" && action === "sell" && isStock(selectedCard) && (getOwnedShares(selectedCard) < (parseInt(shares) || 0) || getOwnedShares(selectedCard) === 0)) || (cellType === "DOODAD" && parseDebtOptionCard(selectedCard) && (!debtCardPayment || (debtCardPayment === "cash" && cash < parseDebtOptionCard(selectedCard).fullCashAmount) || (debtCardPayment === "debt" && cash < parseDebtOptionCard(selectedCard).cashUpfront))) ? 0.4 : 1,
          }}>턴 {currentTurn} 기록 (칸 {boardPos})</button>
            </div>
            );
          })()}
        </div>
      )}

      {/* ═══ 자산 탭 ═══ */}
      {viewTab === "assets" && (
        <div style={{ marginBottom: 16 }}>
          {/* 자산 요약 카드 */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
            {[
              { label: "부동산", count: realEstateAssets.length, cf: reCF, color: "#3A6EA5", icon: "" },
              { label: "주식", count: totalStockShares + "주", cf: 0, color: "#2E7D63", icon: "" },
              { label: "사업", count: bizAssets.length, cf: bizCF, color: "#B87A14", icon: "" },
            ].map((c, i) => (
              <div key={i} style={{ padding: "12px 10px", borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", textAlign: "center" }}>
                <div style={{ fontSize: 18 }}>{c.icon}</div>
                <div style={{ fontSize: 14, fontWeight: 900, color: c.color }}>{c.count}</div>
                <div style={{ fontSize: 9, color: "var(--text-2)" }}>{c.label}</div>
                {c.cf > 0 && <div style={{ fontSize: 10, color: "#3F7C61", marginTop: 2 }}>+${fmtNum(c.cf)}/월</div>}
              </div>
            ))}
          </div>

          {/* 타인 카드 대응 — 자산 탭 상단 빠른 접근 */}
          <div style={{ padding: "10px 12px", borderRadius: 12, background: "var(--bg)", border: "1px dashed var(--surface-3)", marginBottom: 10 }}>
            <div style={{ fontSize: 10, color: "var(--text-3)", marginBottom: 6, fontWeight: 600 }}><Doodle name="megaphone" size={10} /> 다른 플레이어 카드 대응 (내 턴 아닐 때도 즉시 반영)</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              <button
                onClick={() => {
                  setDealerToolsOpen(true);
                  setExtraTool("split");
                  setTimeout(() => dealerToolsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                }}
                style={{ padding: "8px", borderRadius: 8, border: "1px solid #7361A840", background: "#7361A810", color: "#7E6FB0", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              ><Doodle name="chart-up" size={13} /> 증자/감자</button>
              <button
                onClick={() => {
                  setDealerToolsOpen(true);
                  setExtraTool("wipe");
                  setTimeout(() => dealerToolsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                }}
                style={{ padding: "8px", borderRadius: 8, border: "1px solid #C0392B40", background: "#C0392B10", color: "#B4574A", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              ><Doodle name="chart-down" size={13} /> 상장폐지</button>
              <button
                onClick={() => {
                  setDealerToolsOpen(true);
                  setExtraTool("buy");
                  setTimeout(() => dealerToolsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                }}
                style={{ padding: "8px", borderRadius: 8, border: "1px solid #6B5AA640", background: "#6B5AA610", color: "#7E6FB0", fontSize: 11, fontWeight: 700, cursor: "pointer" }}
              ><Doodle name="briefcase" size={13} /> 권리금 인수</button>
            </div>
          </div>

          {/* 부동산 */}
          {realEstateAssets.length > 0 && (
            <div style={{ padding: "14px 16px", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#3A6EA5", marginBottom: 8 }}><Doodle name="house" size={12} /> 부동산 ({realEstateAssets.length}개)</div>
              {realEstateAssets.map((a, i) => (
                <div key={i} style={{ padding: "6px 0", borderBottom: i < realEstateAssets.length - 1 ? "1px solid var(--surface-2)" : "none" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 11, color: "var(--text-3)" }}>T{a.turn} {a.name} {a.time != null && <span style={{ color: "#B87A14" }}>{fmtTime(a.time)}</span>}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: a.cf >= 0 ? "#3F7C61" : "#B4574A" }}>{a.cf >= 0 ? "+" : ""}${a.cf}/월</span>
                  </div>
                  {a.loan > 0 && <div style={{ fontSize: 9, color: "var(--text-2)" }}>대출 ${fmtNum(a.loan)}</div>}
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-1)" }}>소계</span>
                <span style={{ fontSize: 12, fontWeight: 900, color: "#3A6EA5" }}>+${fmtNum(reCF)}/월</span>
              </div>

              {/* 타인이 뽑은 마켓카드 — 부동산 매도 */}
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#B87A14", marginBottom: 6 }}><Doodle name="chart-bars" size={10} /> 타인이 뽑은 마켓카드 (내 턴이 아닌 매도)</div>
                {(() => {
                  // 선택된 자산에 해당하는 MARKET 카드의 매도가 목록 추출
                  const asset = realEstateAssets[reSellIdx];
                  const assetName = (asset?.name || "");

                  // 자산 유형별 매칭 → MARKET 카드에서 해당 카드들의 sell 가격 추출
                  // 다가구/아파트는 "가구당/1채당" 단가 × 유닛수로 계산
                  const unitCount = asset ? getAssetUnits(asset) : 1;

                  let priceOptions = []; // { label, value, card }

                  // 🆕 풀 가격 표시 헬퍼 (예: "$45K" → "$45,000", "$45,000" → "$45,000")
                  // sell 필드가 약어이거나 풀이거나 모두 풀 형태로 통일
                  const formatFullPrice = (raw) => {
                    if (!raw) return "";
                    const s = String(raw);
                    // 이미 풀 형태(예: "$45,000")면 그대로
                    if (/^\$[\d,]+$/.test(s) && /,/.test(s)) return s;
                    // K/M 약어 처리
                    const num = parseInt(s.replace(/[^0-9]/g, "")) || 0;
                    let value = num;
                    if (/[Kk]/.test(s)) value = num * 1000;
                    else if (/[Mm]/.test(s)) value = num * 1000000;
                    return `$${fmtNum(value)}`;
                  };

                  // 카드의 desc에서 풀 가격 추출 (예: "$30,000")
                  const extractFullPriceFromDesc = (card) => {
                    const m = (card.desc || "").match(/\$([0-9]{1,3}(?:,[0-9]{3})+)/);
                    return m ? parseInt(m[1].replace(/,/g, "")) || 0 : 0;
                  };

                  // ─── 1. 콘도 (방2/욕실1) ───
                  if (/콘도/.test(assetName)) {
                    // 카드 형식: "콘도 매수 - 방2/욕실1: ... $XX,XXX에 팔라"
                    priceOptions = deck.market
                      .filter(c =>
                        c.sell && /^\$/.test(c.sell) &&
                        /콘도 매수 - 방2\/욕실1/.test(c.desc || "")
                      )
                      .map(c => {
                        const value = parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 2. 주택 3/2 (방3/욕실2) ───
                  else if ((/주택 3\/2|3\/2|방3|욕실2/.test(assetName)) && !/가구|다가구|아파트/.test(assetName)) {
                    // 카드 형식: "주택 매수 - 방3/욕실2: ... $XX,XXX에 팔라"
                    priceOptions = deck.market
                      .filter(c =>
                        c.sell && /^\$/.test(c.sell) &&
                        /주택 매수 - 방3\/욕실2/.test(c.desc || "")
                      )
                      .map(c => {
                        const value = parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 3. Starter House (방2/욕실1) ───
                  else if (/Starter|2\/1|방2\/욕실1/i.test(assetName)) {
                    // 카드 형식: "Starter House(방2/욕실1)를 $XX,XXX에 팔라"
                    priceOptions = deck.market
                      .filter(c =>
                        c.sell && /Starter House/.test(c.desc || "")
                      )
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 4. 다가구 주택 (가구당 × 가구수) ───
                  else if (/가구|다가구/.test(assetName)) {
                    // 카드 형식: "다가구 주택 매수: ... 가구당 $XX,XXX에 팔라" 또는 "다가구 주택을 가구당 $XX,XXX에 팔라"
                    priceOptions = deck.market
                      .filter(c => /다가구 주택.*가구당/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const unitPrice = extractFullPriceFromDesc(c);
                        const total = unitPrice * unitCount;
                        return {
                          label: `가구당 $${fmtNum(unitPrice)} × ${unitCount}가구 = $${fmtNum(total)}`,
                          value: total,
                          card: c,
                        };
                      });
                  }
                  // ─── 5. 아파트 단지 (1채당 × 채수) ───
                  else if (/아파트/.test(assetName)) {
                    // 카드 형식 1: "아파트 단지 매수: 아파트 1채당 $XX,XXX을 제안함"
                    // 카드 형식 2: "...아파트를 세대당 $XX,XXX에 매수" (REIT, 의사, 대기업)
                    priceOptions = deck.market
                      .filter(c =>
                        c.sell &&
                        (/아파트 단지 매수.*1채당|아파트.*세대당|아파트를 세대당/.test(c.desc || ""))
                      )
                      .map(c => {
                        const unitPrice = extractFullPriceFromDesc(c);
                        const total = unitPrice * unitCount;
                        // 카드 표현에 따라 "1채당" vs "세대당" 라벨링
                        const unitWord = /세대당/.test(c.desc || "") ? "세대당" : "1채당";
                        return {
                          label: `${unitWord} $${fmtNum(unitPrice)} × ${unitCount}채 = $${fmtNum(total)}`,
                          value: total,
                          card: c,
                        };
                      });
                  }
                  // ─── 6. 땅 (평수 기반 매칭) ───
                  else if (/땅|평/.test(assetName)) {
                    // 카드 형식 1: "12,000평의 땅을 보유한 ... $150,000에 팔 수 있다"
                    // 카드 형식 2: "24,000평의 땅을 보유한 ... $250,000에 팔 수 있다"
                    // 카드 형식 3: "12,000평 땅을 $125,000에 팔라는 제안"
                    // 자산명에서 평수를 추출해 매칭 (12,000평 / 24,000평 / 6,000평)
                    const sizeMatch = assetName.match(/([\d,]+)\s*평/);
                    const assetSize = sizeMatch ? sizeMatch[1].replace(/,/g, "") : "";
                    priceOptions = deck.market
                      .filter(c => {
                        const desc = c.desc || "";
                        if (!c.sell) return false;
                        // 평수 매칭 (자산과 카드의 평수가 같아야)
                        if (assetSize) {
                          const cardSizeMatch = desc.match(/([\d,]+)\s*평/);
                          if (!cardSizeMatch) return false;
                          const cardSize = cardSizeMatch[1].replace(/,/g, "");
                          return cardSize === assetSize && /땅/.test(desc);
                        }
                        // 평수 추출 실패 시 모든 땅 카드 반환
                        return /땅을/.test(desc);
                      })
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 7. 세차장 ───
                  else if (/세차/.test(assetName)) {
                    // 카드 형식: "세차장 매수: ... 최대 $250,000의 현금을 지불"
                    priceOptions = deck.market
                      .filter(c => /세차장 매수/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `최대 $${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 8. 쇼핑몰 ───
                  else if (/쇼핑몰/.test(assetName)) {
                    priceOptions = deck.market
                      .filter(c => /쇼핑몰 매수/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 9. B&B / 모텔 ───
                  else if (/B&B|모텔/.test(assetName)) {
                    priceOptions = deck.market
                      .filter(c => /B&B 매수|모텔/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 10. 동업 (지분×N배) ───
                  else if (/동업/.test(assetName)) {
                    // 카드 형식: "동업 파트너가 지분 가격의 N배에 매수."
                    // 동업 자산의 매수가(price)를 추출해서 N배로 계산
                    const assetPrice = asset?.price ? parseNum(asset.price) : (asset?.loan || 0);
                    priceOptions = deck.market
                      .filter(c => /동업 파트너.*지분 가격/.test(c.desc || "") && c.sell)
                      .map(c => {
                        // sell 필드: "지분×3", "지분×5", "지분×2"
                        const multMatch = String(c.sell).match(/×(\d+)/);
                        const mult = multMatch ? parseInt(multMatch[1]) : 1;
                        const total = assetPrice * mult;
                        return {
                          label: `지분 $${fmtNum(assetPrice)} × ${mult}배 = $${fmtNum(total)}`,
                          value: total,
                          card: c,
                        };
                      });
                  }
                  // ─── 11. 소프트웨어 회사 ───
                  else if (/소프트웨어/.test(assetName)) {
                    priceOptions = deck.market
                      .filter(c => /소프트웨어 회사/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ─── 12. 작은 상품 회사 (부업으로 사업 시작) ───
                  else if (/작은 상품|부업|상품 판매/.test(assetName)) {
                    priceOptions = deck.market
                      .filter(c => /작은 상품 판매 회사/.test(c.desc || "") && c.sell)
                      .map(c => {
                        const value = extractFullPriceFromDesc(c) || parseNum(c.sell);
                        return { label: `$${fmtNum(value)}`, value, card: c };
                      });
                  }
                  // ※ 문구 도매(SMALL/BIG DEAL 자산)는 전용 매도 카드가 없음
                  //    → priceOptions 빈 배열 → 매도 불가 안내 메시지 표시 (정상 동작)

                  // 중복 제거 (같은 값이면 하나만 표시)
                  const seen = new Set();
                  priceOptions = priceOptions.filter(o => {
                    const key = `${o.label}:${o.value}`;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                  });
                  // 가격순 정렬 (오름차순)
                  priceOptions.sort((a, b) => a.value - b.value);

                  const sellPrice = parseInt(reSellPrice) || 0;
                  const assetLoan = asset?.loan || 0;
                  const netPreview = sellPrice > 0 ? Math.max(0, sellPrice - assetLoan) : 0;

                  return (
                    <>
                      {/* 자산 선택 */}
                      <select value={reSellIdx} onChange={e => { setReSellIdx(parseInt(e.target.value) || 0); setReSellPrice(""); }} style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1b)", fontSize: 11, outline: "none", marginBottom: 6 }}>
                        {realEstateAssets.map((a, i) => (
                          <option key={i} value={i}>{a.name} (대출 ${fmtNum((a.loan||0))})</option>
                        ))}
                      </select>

                      {/* 매도가 선택 (카드 고정 가격들 중) */}
                      {priceOptions.length > 0 ? (
                        <>
                          <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 4 }}><Doodle name="money-bag" size={9} /> 마켓카드 매도 제안 중 선택:</div>
                          <select
                            value={reSellPrice || ""}
                            onChange={e => setReSellPrice(e.target.value)}
                            style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #B87A1440", background: "var(--surface-2)", color: "#8C6412", fontSize: 11, outline: "none", marginBottom: 6 }}
                          >
                            <option value="">-- 매도 가격 선택 --</option>
                            {priceOptions.map((o, i) => (
                              <option key={i} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        </>
                      ) : (
                        <div style={{ fontSize: 10, color: "var(--text-2)", padding: "6px 8px", background: "var(--surface-2)", borderRadius: 6, marginBottom: 6, textAlign: "center" }}>
                          이 자산 유형에 맞는 마켓카드가 없습니다
                        </div>
                      )}

                      {/* 매도 미리보기 + 실행 버튼 */}
                      {sellPrice > 0 && asset && (
                        <div style={{ padding: "6px 8px", borderRadius: 6, background: "#B87A1410", border: "1px solid #B87A1430", fontSize: 10, color: "#8C6412", marginBottom: 6 }}>
                          매도 ${fmtNum(sellPrice)} − 대출 ${fmtNum(assetLoan)} = <strong style={{ color: "#3F7C61" }}>+${fmtNum(netPreview)}</strong>
                        </div>
                      )}

                      <button onClick={() => {
                        const idx = reSellIdx;
                        const sellPrice_ = parseInt(reSellPrice) || 0;
                        const asset_ = realEstateAssets[idx];
                        if (!asset_ || sellPrice_ <= 0) return;
                        const net = Math.max(0, sellPrice_ - (asset_.loan || 0));
                        askConfirm({
                          title: "외부 매도 실행",
                          summary: [
                            { label: "자산", value: asset_.name },
                            { label: "매도가", value: `$${fmtNum(sellPrice_)}` },
                            { label: "대출 상환", value: `-$${fmtNum(asset_.loan || 0)}` },
                            { label: "수령액", value: `+$${fmtNum(net)}`, tone: "#2C5540" },
                          ],
                          confirmLabel: "매도 실행",
                          run: () => {
                        const extSellEntry = {
                          turn: currentTurn, cellType: "EXT_SELL",
                          boardPos: 0, dice: 0, passedPaydays: 0,
                          dealType: "타인MARKET",
                          card: { sub: asset_.name, desc: `타인 마켓카드로 ${asset_.name} 매도` },
                          action: "sell", shares: null,
                          assetType: asset_.type || "부동산",
                          time: timerOn ? elapsed : null,
                          _schemaVersion: SCHEMA_VERSION,
                          _sellAssetId: asset_.id,
                          _sellPrice: sellPrice_,
                          _assetCF: asset_.cf,
                          _assetLoan: asset_.loan || 0,
                          transaction: `${asset_.name} 매도 $${fmtNum(sellPrice_)} - 대출 $${fmtNum((asset_.loan||0))} = +$${fmtNum(net)}`,
                        };
                        pushUndo("외부 매도");
                        setTurnLog(prev => [...prev, extSellEntry]);
                        setReSellPrice(""); setReSellIdx(0);
                          },
                        });
                      }}
                      disabled={!sellPrice || !asset}
                      style={{
                        width: "100%", padding: "8px 12px", borderRadius: 6, border: "none",
                        background: (sellPrice && asset) ? "#B87A14" : "var(--surface-3)",
                        color: (sellPrice && asset) ? "#000" : "var(--text-2)",
                        fontSize: 11, fontWeight: 700, cursor: (sellPrice && asset) ? "pointer" : "not-allowed",
                        whiteSpace: "nowrap"
                      }}><Doodle name="money-bag" size={13} /> 매도 실행</button>
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* 주식 */}
          {stockAssets.length > 0 && (
            <div style={{ padding: "14px 16px", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#2E7D63" }}><Doodle name="chart-up" size={12} /> 주식 ({totalStockShares}주)</div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    onClick={() => {
                      setDealerToolsOpen(true);
                      setExtraTool("split");
                      setTimeout(() => dealerToolsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                    }}
                    title="타인 카드의 무상증자/감자를 내 보유 주식에 적용"
                    style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #7361A840", background: "#7361A810", color: "#7E6FB0", fontSize: 10, fontWeight: 700, cursor: "pointer" }}
                  ><Doodle name="chart-up" size={13} /> 증자/감자</button>
                  <button
                    onClick={() => {
                      setDealerToolsOpen(true);
                      setExtraTool("wipe");
                      setTimeout(() => dealerToolsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
                    }}
                    title="전 주식 상장폐지 ($0 처리)"
                    style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #C0392B40", background: "#C0392B10", color: "#B4574A", fontSize: 10, fontWeight: 700, cursor: "pointer" }}
                  ><Doodle name="chart-down" size={13} /> 상장폐지</button>
                </div>
              </div>
              {stockAssets.map((a, i) => {
                const buyPrice = parseNum(a.price);
                return (
                <div key={i} style={{ padding: "8px 0", borderBottom: i < stockAssets.length - 1 ? "1px solid var(--surface-2)" : "none" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <span style={{ fontSize: 11, color: "var(--text-3)" }}>T{a.turn} {a.name}</span>
                      {a.time != null && <span style={{ fontSize: 9, color: "#B87A14", marginLeft: 4 }}>{fmtTime(a.time)}</span>}
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "#3F7C61" }}>{a.shares}주 @${buyPrice} (구매가)</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                      <span style={{ fontSize: 9, color: "var(--text-2)" }}>수량</span>
                      <input type="number" min={1} max={a.shares}
                        value={stockSellQty[i] ?? a.shares}
                        onChange={e => setStockSellQty(prev => ({ ...prev, [i]: e.target.value }))}
                        style={{ width: 50, padding: "4px 6px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1)", fontSize: 11, textAlign: "center", outline: "none" }}
                      />
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                      <span style={{ fontSize: 9, color: "var(--text-2)" }}>매각가$</span>
                      {(() => {
                        // 🆕 종목별 실제 카드에 있는 가격만 추출
                        // 주식명(a.name)으로 deck.deal1 + deck.deal2의 모든 카드를 검색
                        // 같은 sub(종목명)의 price 필드만 추출 → 중복 제거 → 정렬
                        const stockName = (a.name || "").trim();
                        const allDeals = [...(deck.deal1 || []), ...(deck.deal2 || [])];
                        const priceSet = new Set();
                        allDeals.forEach(c => {
                          if (!c || !isStock(c)) return;
                          const cardSub = (c.sub || "").trim();
                          // 종목명이 일치하는 카드만 (예: "모더나(MRNA) 주식")
                          if (cardSub !== stockName) return;
                          // price가 숫자 형식인 것만 (무상증자/감자 제외)
                          const p = parseNum(c.price);
                          if (p > 0 && /^\$?\d/.test(String(c.price || ""))) {
                            priceSet.add(p);
                          }
                        });
                        const stockPrices = Array.from(priceSet).sort((x, y) => x - y);
                        return (
                          <select
                            value={stockSellPrice[i] ?? ""}
                            onChange={e => setStockSellPrice(prev => ({ ...prev, [i]: e.target.value }))}
                            style={{ width: 70, padding: "4px 2px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1)", fontSize: 11, textAlign: "center", outline: "none" }}
                          >
                            <option value="">선택</option>
                            {stockPrices.length > 0 ? (
                              stockPrices.map(p => (
                                <option key={p} value={p}>${p}</option>
                              ))
                            ) : (
                              // 🆕 폴백: 종목 카드를 못 찾은 경우 기본 옵션
                              [10, 20, 30, 40, 50, 60, 70, 80].map(p => (
                                <option key={p} value={p}>${p}</option>
                              ))
                            )}
                          </select>
                        );
                      })()}
                    </div>
                    <button onClick={() => {
                      const qtyRaw = stockSellQty[i] ?? a.shares;
                      const priceRaw = stockSellPrice[i];
                      if (!priceRaw) {
                        alert("매각가를 선택해주세요 ($10~$80)");
                        return;
                      }
                      const sellQty = Math.min(a.shares, Math.max(1, parseInt(qtyRaw) || a.shares));
                      const sellPrice = Math.max(1, parseInt(priceRaw) || 0);
                      const sellTotal = sellPrice * sellQty;
                      askConfirm({
                        title: "주식 매각 실행",
                        summary: [
                          { label: "종목", value: a.name },
                          { label: "수량·가격", value: `${sellQty}주 × $${sellPrice}` },
                          { label: "입금", value: `+$${fmtNum(sellTotal)}`, tone: "#2C5540" },
                        ],
                        confirmLabel: "매각 실행",
                        run: () => {
                      const stockSellEntry = createStockSellTurn({
                        turn: currentTurn,
                        assetId: a.id,
                        stockName: a.name,
                        sellQty, sellPrice,
                        time: timerOn ? elapsed : null,
                      });
                      stockSellEntry.transaction = `${a.name} ${sellQty}주 매각 @$${sellPrice} = +$${fmtNum(sellTotal)}`;
                      pushUndo("주식 매각");
                      setTurnLog(prev => [...prev, stockSellEntry]);
                      setStockSellQty(prev => { const c = { ...prev }; delete c[i]; return c; });
                      setStockSellPrice(prev => { const c = { ...prev }; delete c[i]; return c; });
                        },
                      });
                    }} style={{
                      flex: 1, padding: "6px 8px", borderRadius: 6, border: "none", cursor: "pointer",
                      background: "#B87A14", color: "#000", fontSize: 11, fontWeight: 700,
                    }}>
                      매각
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {/* 사업 */}
          {bizAssets.length > 0 && (
            <div style={{ padding: "14px 16px", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#B87A14", marginBottom: 8 }}><Doodle name="shop" size={12} /> 사업 ({bizAssets.length}개)</div>
              {bizAssets.map((a, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: i < bizAssets.length - 1 ? "1px solid var(--surface-2)" : "none" }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>T{a.turn} {a.name}</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: a.cf >= 0 ? "#3F7C61" : "#B4574A" }}>{a.cf >= 0 ? "+" : ""}${a.cf}/월</span>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-1)" }}>소계</span>
                <span style={{ fontSize: 12, fontWeight: 900, color: "#B87A14" }}>+${fmtNum(bizCF)}/월</span>
              </div>
            </div>
          )}

          {/* 기타 */}
          {otherAssets.length > 0 && (
            <div style={{ padding: "14px 16px", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)", marginBottom: 8 }}>기타 ({otherAssets.length}개)</div>
              {otherAssets.map((a, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>T{a.turn} {a.name}</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#3F7C61" }}>{a.cf >= 0 ? "+" : ""}${a.cf}/월</span>
                </div>
              ))}
            </div>
          )}

          {assets.length === 0 && (
            <div style={{ textAlign: "center", padding: "30px 0", color: "var(--text-3b)", fontSize: 13 }}>아직 보유 자산이 없습니다</div>
          )}

          {/* 전체 합계 */}
          {assets.length > 0 && (
            <div style={{ padding: "14px 16px", borderRadius: 14, background: "linear-gradient(135deg, #2E7D6310, #3A6EA510)", border: "1px solid #2E7D6330" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)" }}>총 패시브 인컴</span>
                <span style={{ fontSize: 18, fontWeight: 900, color: "#2E7D63" }}>+${fmtNum(totalCF)}/월</span>
              </div>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4 }}>
                탈출 조건: 패시브 인컴(${fmtNum(totalCF)}) {'>'} 총지출(${fmtNum(totalExpense)}) → {escaped ? "달성!" : `부족 $${fmtNum((totalExpense - totalCF))}`}
              </div>
            </div>
          )}

          {/* 은행 대출 섹션 — 항상 표시. 직업 카드 초기 대출 + 신용 대출 통합 관리. */}
          {(() => {
            // 🆕 신용 대출 한도: salary + totalCF - totalExpense (부채 상환 반영)
            const monthlyCFNow = jobData ? (jobData.salary + totalCF - totalExpense) : 0;
            const maxCreditLoan = Math.max(0, Math.floor((monthlyCFNow * 10) / 1000) * 1000);
            // 대출 가능 여부: 월CF > 0 + 한도 >= 1000
            const canBorrow = monthlyCFNow > 0 && maxCreditLoan >= 1000;
            return (
              <div style={{ padding: "14px 16px", borderRadius: 14, background: "#9E443610", border: "1px solid #C0392B30", marginTop: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#B4574A" }}><Doodle name="bank" size={12} /> 은행 대출</span>
                  <span style={{ fontSize: 9, color: "var(--text-2)" }}>내 턴이 아니어도 사용 가능</span>
                </div>

                {/* 직업 카드 부채 목록 — 각 부채 전액 상환 버튼 */}
                {jobData?.liabilities && (() => {
                  const DEBT_META = [
                    { key: "homeMortgage", label: "주택담보대출", icon: "" },
                    { key: "schoolLoan", label: "학자금 대출", icon: "" },
                    { key: "carLoan", label: "자동차 할부", icon: "" },
                    { key: "creditCard", label: "신용카드 할부", icon: "" },
                  ];
                  // 상환된 부채 타입 Set
                  const repaidSet = new Set(gameState._repaidDebts || []);
                  const activeDebts = DEBT_META.filter(({ key }) => {
                    const d = jobData.liabilities[key];
                    return d && d.principal > 0;
                  });
                  if (activeDebts.length === 0) return null;
                  return (
                    <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--bg)", marginBottom: 8 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#7E6FB0", marginBottom: 6 }}><Doodle name="clipboard" size={11} /> 직업 카드 부채 (전액 상환)</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {activeDebts.map(({ key, label, icon }) => {
                          const d = jobData.liabilities[key];
                          const isRepaid = repaidSet.has(key);
                          const canAfford = cash >= d.principal;
                          return (
                            <div key={key} style={{
                              display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
                              padding: "6px 8px", borderRadius: 6,
                              background: isRepaid ? "#2E6F5E15" : "var(--surface-2)",
                              border: `1px solid ${isRepaid ? "#2E7D6340" : "var(--border)"}`,
                              opacity: isRepaid ? 0.7 : 1,
                            }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 11, color: isRepaid ? "#3F7C61" : "var(--text-1b)", fontWeight: 600 }}>
                                  {icon} {label} {isRepaid && ""}
                                </div>
                                <div style={{ fontSize: 9, color: "var(--text-2)" }}>
                                  원금 ${fmtNum(d.principal)} · 월 -${fmtNum(d.payment)}
                                </div>
                              </div>
                              {isRepaid ? (
                                <span style={{ fontSize: 10, fontWeight: 700, color: "#3F7C61" }}>상환 완료</span>
                              ) : (
                                <button
                                  onClick={() => {
                                    if (!canAfford) {
                                      alert(`현금 부족\n\n필요: $${fmtNum(d.principal)}\n보유: $${fmtNum(cash)}`);
                                      return;
                                    }
                                    askConfirm({
                                      title: `${label} 전액 상환`,
                                      summary: [
                                        { label: "현금", value: `-$${fmtNum(d.principal)}`, tone: "#9E4436" },
                                        { label: "월 지출", value: `-$${fmtNum(d.payment)}` },
                                        { label: "현금흐름", value: `+$${fmtNum(d.payment)}`, tone: "#2C5540" },
                                      ],
                                      confirmLabel: "상환 실행",
                                      run: () => {
                                    const entry = createDebtRepayTurn({
                                      turn: currentTurn,
                                      debtType: key,
                                      debtLabel: label,
                                      principal: d.principal,
                                      payment: d.payment,
                                      time: timerOn ? elapsed : null,
                                    });
                                    pushUndo("직업 부채 상환");
                                    setTurnLog(prev => [...prev, entry]);
                                      },
                                    });
                                  }}
                                  disabled={!canAfford}
                                  style={{
                                    padding: "5px 10px", borderRadius: 6, border: "none",
                                    cursor: canAfford ? "pointer" : "not-allowed",
                                    background: canAfford ? "#2E7D63" : "var(--border)",
                                    color: canAfford ? "#000" : "var(--text-3b)",
                                    fontSize: 10, fontWeight: 800, whiteSpace: "nowrap",
                                  }}
                                ><Doodle name="cash" size={13} /> 상환</button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* 잔액 & 이자 표시 */}
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>신용 대출 잔액</span>
                  <span style={{ fontSize: 13, fontWeight: 800, color: bankLoan > 0 ? "#C0392B" : "var(--text-3b)" }}>${fmtNum(bankLoan)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                  <span style={{ fontSize: 11, color: "var(--text-3)" }}>월 이자 (10%)</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: loanInterest > 0 ? "#B4574A" : "var(--text-3b)" }}>-${fmtNum(loanInterest)}/월</span>
                </div>

                {/* 신용 대출 받기 (상시 가능) */}
                <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--bg)", marginBottom: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#8C6412", marginBottom: 4 }}><Doodle name="money-bag" size={11} /> 신용 대출 받기 ($1,000 단위)</div>
                  <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 8 }}>
                    월별 현금흐름의 10배까지 가능 · 현재 한도 <span style={{ color: "#8C6412", fontWeight: 700 }}>${fmtNum(maxCreditLoan)}</span>
                  </div>
                  {canBorrow ? (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {[1000, 5000, 10000, maxCreditLoan].filter((v, i, a) => v >= 1000 && v <= maxCreditLoan && a.indexOf(v) === i).map(amt => (
                        <button key={amt} onClick={() => {
                          if (amt > maxCreditLoan || amt < 1000) {
                            alert("대출 불가: 월별 현금흐름이 부족합니다.");
                            return;
                          }
                          askConfirm({
                            title: "신용 대출 실행",
                            summary: [
                              { label: "대출 금액", value: `+$${fmtNum(amt)}`, tone: "#2C5540" },
                              { label: "월 이자 (10%)", value: `-$${fmtNum(Math.round(amt * 0.1))}`, tone: "#9E4436" },
                              { label: "대출 잔액", value: `$${fmtNum((bankLoan || 0) + amt)}` },
                            ],
                            confirmLabel: "대출 받기",
                            run: () => {
                          const loanEntry = createExtraLoanTurn({
                            turn: currentTurn,
                            loanAction: "borrow",
                            loanAmount: amt,
                            time: timerOn ? elapsed : null,
                          });
                          loanEntry.transaction = `은행 대출 +$${fmtNum(amt)} (월 이자 +$${fmtNum(Math.round(amt * 0.1))})`;
                          pushUndo("신용 대출");
                          setTurnLog(prev => [...prev, loanEntry]);
                            },
                          });
                        }} style={{
                          flex: "1 1 60px", padding: "8px", borderRadius: 8, border: "1px solid #B87A1440",
                          background: "#B87A1415", color: "#8C6412", fontSize: 11, fontWeight: 700, cursor: "pointer",
                        }}>
                          +${fmtNum(amt)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p style={{ fontSize: 10, color: "var(--text-2)", margin: 0 }}>
                       월별 현금흐름이 부족하여 신규 대출 불가 (현금흐름 ${fmtNum(monthlyCFNow)} × 10 = ${fmtNum(maxCreditLoan)})
                    </p>
                  )}
                </div>

                {/* 대출 상환 (잔액 있을 때만) */}
                {bankLoan > 0 && (
                  <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--bg)" }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#3F7C61", marginBottom: 4 }}><Doodle name="cash" size={11} /> 대출 상환 ($1,000 단위)</div>
                    <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 8 }}>
                      현재 보유 현금 <span style={{ color: "#3F7C61", fontWeight: 700 }}>${fmtNum(cash)}</span>
                    </div>
                    {cash >= 1000 ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        {[1000, Math.min(5000, bankLoan), bankLoan].filter((v, i, a) => v <= cash && v <= bankLoan && a.indexOf(v) === i).map(amt => (
                          <button key={amt} onClick={() => {
                            askConfirm({
                              title: "대출 상환 실행",
                              summary: [
                                { label: "상환 금액", value: `-$${fmtNum(amt)}`, tone: "#9E4436" },
                                { label: "남은 대출", value: `$${fmtNum(Math.max(0, (bankLoan || 0) - amt))}` },
                                { label: "월 이자 감소", value: `-$${fmtNum(Math.round(amt * 0.1))}`, tone: "#2C5540" },
                              ],
                              confirmLabel: "상환 실행",
                              run: () => {
                            const repayEntry = createExtraLoanTurn({
                              turn: currentTurn,
                              loanAction: "repay",
                              loanAmount: amt,
                              time: timerOn ? elapsed : null,
                            });
                            repayEntry.transaction = `은행 대출 $${fmtNum(amt)} 상환 (잔액 $${fmtNum((bankLoan - amt))})`;
                            pushUndo("대출 상환");
                            setTurnLog(prev => [...prev, repayEntry]);
                              },
                            });
                          }} style={{
                            flex: 1, padding: "8px", borderRadius: 8, border: "1px solid #2E7D6330",
                            background: "#2E7D6310", color: "#3F7C61", fontSize: 11, fontWeight: 700, cursor: "pointer",
                          }}>
                            -${fmtNum(amt)}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p style={{ fontSize: 10, color: "var(--text-2)", margin: 0 }}>현금 $1,000 이상 보유 시 상환 가능</p>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ═══ 딜러 도구 (2차 작업) ═══ */}
          <div ref={dealerToolsRef} style={{ marginTop: 10, padding: "12px 14px", borderRadius: 14, background: "var(--surface-2)", border: "1px solid var(--border)" }}>
            <button
              onClick={() => setDealerToolsOpen(v => !v)}
              style={{
                width: "100%", background: "transparent", border: "none",
                display: "flex", justifyContent: "space-between", alignItems: "center",
                padding: 0, cursor: "pointer", color: "var(--text-1b)",
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 700 }}><Doodle name="wrench" size={12} /> 딜러 도구 (타인카드·보정)</span>
              <span style={{ fontSize: 10, color: "var(--text-2)" }}>{dealerToolsOpen ? "▼ 접기" : "▶ 펼치기"}</span>
            </button>
            {dealerToolsOpen && (
              <div style={{ marginTop: 10 }}>
                {/* 4개 기능 탭 */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, marginBottom: 10 }}>
                  {[
                    { key: "split", label: "증자/감자", icon: "" },
                    { key: "wipe", label: "상장폐지", icon: "" },
                    { key: "buy", label: "권리금 인수", icon: "" },
                    { key: "cash", label: "현금 보정", icon: "" },
                  ].map(tool => (
                    <button
                      key={tool.key}
                      onClick={() => setExtraTool(extraTool === tool.key ? null : tool.key)}
                      style={{
                        padding: "8px 4px", borderRadius: 8, border: "1px solid " + (extraTool === tool.key ? "#6B5AA6" : "var(--border)"),
                        background: extraTool === tool.key ? "#6B5AA620" : "var(--bg)",
                        color: extraTool === tool.key ? "#7E6FB0" : "var(--text-3)",
                        fontSize: 10, fontWeight: 600, cursor: "pointer", lineHeight: 1.3,
                      }}
                    >
                      <div style={{ fontSize: 14, marginBottom: 2 }}>{tool.icon}</div>
                      {tool.label}
                    </button>
                  ))}
                </div>

                {/* ── ④ 증자/감자 폼 ── */}
                {extraTool === "split" && (
                  <div style={{ padding: 10, borderRadius: 8, background: "var(--bg)", border: "1px dashed var(--surface-3)" }}>
                    <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 8px 0", lineHeight: 1.5 }}>
                      다른 사람이 뽑은 기회카드의 증자/감자를 내 보유 주식에 적용합니다.
                    </p>
                    <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                      <select
                        value={extraSplitName}
                        onChange={e => setExtraSplitName(e.target.value)}
                        style={{ flex: 1, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1b)", fontSize: 11, outline: "none" }}
                      >
                        <option value="">종목 선택</option>
                        {stockAssets.map((a, i) => (
                          <option key={i} value={a.name}>{a.name} ({a.shares}주)</option>
                        ))}
                      </select>
                      <select
                        value={extraSplitMultiplier}
                        onChange={e => setExtraSplitMultiplier(e.target.value)}
                        style={{ width: 100, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1b)", fontSize: 11, outline: "none" }}
                      >
                        <option value="2">무상증자 ×2</option>
                        <option value="0.5">1/2 감자</option>
                      </select>
                    </div>
                    <button
                      onClick={() => {
                        if (!extraSplitName) { alert("종목을 선택해주세요"); return; }
                        const mult = parseFloat(extraSplitMultiplier);
                        askConfirm({
                          title: mult >= 1 ? "무상증자 적용" : "감자 적용",
                          summary: [
                            { label: "종목", value: extraSplitName },
                            { label: "적용", value: mult >= 1 ? "2배 무상증자" : "1/2 감자" },
                          ],
                          confirmLabel: "적용",
                          run: () => {
                        const entry = createExtraSplitTurn({
                          turn: currentTurn,
                          stockName: extraSplitName,
                          multiplier: mult,
                          time: timerOn ? elapsed : null,
                        });
                        const owned = assets.filter(a => a.type === "주식" && a.shares > 0 && a.name.includes(extraSplitName));
                        const totalBefore = owned.reduce((s, a) => s + (a.shares || 0), 0);
                        const totalAfter = mult >= 1 ? Math.floor(totalBefore * mult) : Math.round(totalBefore * mult);
                        entry.transaction = `${extraSplitName} ${mult >= 1 ? "무상증자" : "감자"} ${totalBefore}주 → ${totalAfter}주 (타인카드)`;
                        pushUndo("증자/감자");
                        setTurnLog(prev => [...prev, entry]);
                        setExtraSplitName(""); setExtraSplitMultiplier("2"); setExtraTool(null);
                          },
                        });
                      }}
                      disabled={!extraSplitName}
                      style={{
                        width: "100%", padding: "8px", borderRadius: 8, border: "none", cursor: extraSplitName ? "pointer" : "not-allowed",
                        background: extraSplitName ? "#6B5AA6" : "var(--border)", color: extraSplitName ? "#fff" : "var(--text-2)",
                        fontSize: 11, fontWeight: 700,
                      }}
                    >적용</button>
                  </div>
                )}

                {/* ── ⑥ 상장폐지 폼 ── */}
                {extraTool === "wipe" && (
                  <div style={{ padding: 10, borderRadius: 8, background: "var(--bg)", border: "1px dashed var(--surface-3)" }}>
                    <p style={{ fontSize: 10, color: "#B4574A", margin: "0 0 8px 0", lineHeight: 1.5 }}>
                       국제금융위기 등으로 보유 중인 <b>모든 주식이 $0 처리</b>됩니다. 부동산·사업은 영향 없음.
                    </p>
                    <div style={{ padding: 8, background: "#9E443615", borderRadius: 6, marginBottom: 8 }}>
                      <span style={{ fontSize: 10, color: "#B4574A" }}>
                        현재 보유 주식: {totalStockShares > 0 ? `${stockAssets.length}종목 ${totalStockShares}주 → 전량 제거됨` : "없음"}
                      </span>
                    </div>
                    <button
                      onClick={() => {
                        if (totalStockShares === 0) { alert("보유 주식이 없습니다"); return; }
                        askConfirm({
                          title: "전 주식 상장폐지 실행",
                          summary: [
                            { label: "대상", value: `${stockAssets.length}종목 ${totalStockShares}주` },
                            { label: "결과", value: "전량 $0 처리", tone: "#9E4436" },
                          ],
                          warning: "되돌릴 수 없습니다. 부동산·사업 자산은 영향받지 않습니다.",
                          confirmLabel: "상장폐지 실행",
                          run: () => {
                        const entry = createExtraWipeTurn({
                          turn: currentTurn,
                          time: timerOn ? elapsed : null,
                        });
                        entry.transaction = `전 주식 상장폐지 — ${stockAssets.length}종목 ${totalStockShares}주 소멸`;
                        pushUndo("상장폐지");
                        setTurnLog(prev => [...prev, entry]);
                        setExtraTool(null);
                          },
                        });
                      }}
                      disabled={totalStockShares === 0}
                      style={{
                        width: "100%", padding: "8px", borderRadius: 8, border: "none", cursor: totalStockShares > 0 ? "pointer" : "not-allowed",
                        background: totalStockShares > 0 ? "#C0392B" : "var(--border)",
                        color: totalStockShares > 0 ? "#fff" : "var(--text-2)",
                        fontSize: 11, fontWeight: 700,
                      }}
                    >전 주식 상장폐지 실행</button>
                  </div>
                )}

                {/* ── ⑦ 권리금 인수 폼 (드릴다운) ── */}
                {extraTool === "buy" && (
                  <div style={{ padding: 10, borderRadius: 8, background: "var(--bg)", border: "1px dashed var(--surface-3)" }}>
                    <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 8px 0", lineHeight: 1.5 }}>
                      다른 플레이어가 뽑은 스몰딜/빅딜 카드(주식 제외)의 권리를 사서 내 자산으로 추가합니다. 내 턴이 아닐 때도 즉시 반영됩니다.
                    </p>

                    {/* Step 1 UI (카드 선택 + 권리금 입력) — Step 2에서는 숨김 */}
                    {extraBuyStep === 1 && (
                    <>
                    {/* Step 1: 카테고리 */}
                    {!extraBuyCategory && (
                      <div>
                        <div style={{ fontSize: 10, color: "var(--text-3b)", marginBottom: 6 }}>1단계 · 어떤 자산인가요?</div>
                        <div style={{ display: "grid", gridTemplateColumns: `repeat(${extraBuyCategoriesWithCounts.length}, 1fr)`, gap: 6 }}>
                          {extraBuyCategoriesWithCounts.map(({ key, count }) => {
                            const emoji = key === "부동산" ? "" : "";
                            const color = key === "부동산" ? "#3A6EA5" : "#B87A14";
                            return (
                              <button key={key} onClick={() => { setExtraBuyCategory(key); setExtraBuySubtype(null); setExtraBuySelectedCard(null); }} style={{
                                padding: "12px 8px", borderRadius: 8, border: "1px solid " + color + "40",
                                background: color + "10", color: color, cursor: "pointer",
                                fontSize: 12, fontWeight: 700, textAlign: "center",
                              }}>
                                <div style={{ fontSize: 18, marginBottom: 2 }}>{emoji}</div>
                                {key}
                                {isAdmin && (
                                  <div style={{ fontSize: 9, color: "var(--text-2)", marginTop: 2, fontWeight: 500 }}>({count}장)</div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Step 2: 서브타입 */}
                    {extraBuyCategory && !extraBuySubtype && (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                          <button onClick={() => { setExtraBuyCategory(null); setExtraBuySubtype(null); setExtraBuySelectedCard(null); }} style={{
                            padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                            background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                          }}>← 뒤로</button>
                          <span style={{ fontSize: 10, color: "var(--text-3b)" }}>2단계 · {extraBuyCategory} 종류</span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                          {extraBuySubtypesWithCounts.map(({ key, count }) => (
                            <button key={key} onClick={() => { setExtraBuySubtype(key); setExtraBuySelectedCard(null); }} style={{
                              padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border)",
                              background: "var(--surface-2)", color: "var(--text-1b)", cursor: "pointer",
                              fontSize: 11, fontWeight: 600, textAlign: "left",
                            }}>
                              {key} {isAdmin && <span style={{ fontSize: 9, color: "var(--text-2)", fontWeight: 500 }}>({count}장)</span>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Step 3: 실제 카드 선택 */}
                    {extraBuyCategory && extraBuySubtype && (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                          <button onClick={() => { setExtraBuySubtype(null); setExtraBuySelectedCard(null); }} style={{
                            padding: "8px 12px", minHeight: 34, borderRadius: 6, border: "1px solid var(--border)",
                            background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11.5, fontWeight: 700,
                          }}>← 뒤로</button>
                          <span style={{ fontSize: 10, color: "var(--text-3b)" }}>3단계 ·</span>
                          <span style={{ fontSize: 11, color: "var(--text-1b)", fontWeight: 600 }}>{extraBuyCategory} / {extraBuySubtype}</span>
                          {isAdmin && <span style={{ fontSize: 10, color: "var(--text-2)" }}>({extraBuyFilteredCards.length}장)</span>}
                        </div>
                        <CardPicker
                          isAdmin={isAdmin}
                          cards={extraBuyFilteredCards.map(({ card, dealType: dt }) => ({
                            key: `${dt === "deal1" ? "d1" : "d2"}#${(dt === "deal1" ? deck.deal1 : deck.deal2).indexOf(card)}`,
                            card,
                            kind: dt === "deal1" ? "deal1" : "deal2",
                            fields: cardFieldsFor(card, "OPPORTUNITY"),
                          }))}
                          selectedKey={extraBuySelectedCard ? extraBuySelectedKey : null}
                          onSelect={(card, key) => chooseExtraBuyCard(card, key)}
                          maxHeight={330}
                          hint="카드를 눌러 고르세요"
                        />

                        {/* 선택된 카드 요약 + 권리금 조정 */}
                        {extraBuySelectedCard && (
                          <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: "var(--surface-2)" }}>
                            <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 6px", lineHeight: 1.5 }}>
                              {storyOnlyText(extraBuySelectedCard)}
                            </p>
                            <p style={{ fontSize: 9, color: "var(--text-2)", margin: "0 0 8px" }}>
                              카드 기본값: 착수금 ${fmtNum(extractDown(extraBuySelectedCard))} / CF {extraBuySelectedCard.cf || "$0"}/월
                              {(() => {
                                const price = parseNum(extraBuySelectedCard.price);
                                const down = extractDown(extraBuySelectedCard);
                                // 🆕 down이 $0이어도 loan 정상 계산
                                const loan = price > 0 ? price - down : 0;
                                return loan > 0 ? ` / 대출 $${fmtNum(loan)}` : "";
                              })()}
                            </p>
                            <div style={{ fontSize: 10, color: "#7E6FB0", marginBottom: 4, fontWeight: 600 }}>
                               실제 지불한 권리금(협상가) — 기본값은 착수금의 10%, 필요 시 조정
                            </div>
                            <input
                              type="number" min={0} placeholder="권리금 $" value={extraBuyCost}
                              onChange={e => setExtraBuyCost(e.target.value)}
                              style={{ width: "100%", padding: "6px 8px", borderRadius: 6, border: "1px solid #6B5AA640", background: "var(--surface-2)", color: "#8C6412", fontSize: 12, fontWeight: 700, textAlign: "center", outline: "none", boxSizing: "border-box" }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    </>
                    )}

                    {/* Step 1 제출: 권리금 지불 후 Step 2로 이동 */}
                    {extraBuyStep === 1 && (
                      <button
                        onClick={() => {
                          const name = extraBuyName.trim();
                          const deposit = parseInt(extraBuyCost) || 0;
                          if (!name) { alert("카드를 선택해주세요"); return; }
                          if (deposit <= 0) { alert("권리금을 입력해주세요"); return; }
                          if (deposit > cash) { alert(`현금이 부족합니다 (보유 $${fmtNum(cash)} / 필요 $${fmtNum(deposit)})`); return; }
                          // Step 2로 이동 — 아직 turnLog에 기록 안 함
                          setExtraBuyDeposit(deposit);
                          setExtraBuyExtraLoan(0);
                          setExtraBuyStep(2);
                        }}
                        disabled={!extraBuySelectedCard}
                        style={{
                          width: "100%", marginTop: 10, padding: "10px", borderRadius: 8, border: "none",
                          cursor: extraBuySelectedCard ? "pointer" : "not-allowed",
                          background: extraBuySelectedCard ? "#6B5AA6" : "var(--border)",
                          color: extraBuySelectedCard ? "#fff" : "var(--text-2)",
                          fontSize: 12, fontWeight: 700,
                        }}
                      >{extraBuySelectedCard ? " 권리금 지불 → 다음 단계" : "카드를 선택하세요"}</button>
                    )}

                    {/* Step 2: 구매 / 포기 결정 */}
                    {extraBuyStep === 2 && extraBuySelectedCard && (() => {
                      const cardDown = extractDown(extraBuySelectedCard);
                      const cardPrice = parseNum(extraBuySelectedCard.price);
                      // 🆕 down이 $0이어도 loan 정상 계산
                      const cardLoan = cardPrice > 0 ? cardPrice - cardDown : 0;
                      // 권리금 지불 반영 후 가용 현금
                      const cashAfterDeposit = cash - extraBuyDeposit;
                      // 착수금을 내려면 얼마가 더 필요한가
                      const shortageAfterDeposit = Math.max(0, cardDown - cashAfterDeposit - extraBuyExtraLoan);
                      // 추가 대출 한도 (기존 BankLoanUI 한도 계산식과 동일)
                      // 🆕 부채 상환 반영: salary - totalExpense (이자 제외) + totalCF
                      const monthlyCFAfter = jobData ? (jobData.salary + totalCF - totalExpense + loanInterest) : 0;
                      const remainingCF = Math.max(0, monthlyCFAfter - loanInterest - Math.round(extraBuyExtraLoan * 0.1));
                      const maxExtraLoan = Math.floor(remainingCF / 0.1 / 1000) * 1000;
                      const canBuy = shortageAfterDeposit === 0;
                      return (
                        <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: "var(--surface-2)", border: "1px solid #6B5AA650" }}>
                          <div style={{ fontSize: 11, color: "#7E6FB0", fontWeight: 700, marginBottom: 6 }}>
                             권리금 ${fmtNum(extraBuyDeposit)} 지불 완료
                          </div>
                          <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 8px", lineHeight: 1.5 }}>
                            이제 카드에 적힌 착수금을 지불하고 자산을 실제로 인수할지 결정하세요.
                          </p>

                          {/* 착수금/대출 정보 */}
                          <div style={{ borderRadius: 6, overflow: "hidden", border: "1px solid var(--border)", marginBottom: 8 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", fontSize: 10, background: "#ffffff05" }}>
                              <span style={{ color: "var(--text-2)" }}>카드 착수금</span>
                              <span style={{ color: "#8C6412", fontWeight: 700 }}>${fmtNum(cardDown)}</span>
                            </div>
                            {cardLoan > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", fontSize: 10, background: "#ffffff05" }}>
                                <span style={{ color: "var(--text-2)" }}>카드 대출 (자동)</span>
                                <span style={{ color: "#B4574A", fontWeight: 700 }}>${fmtNum(cardLoan)}</span>
                              </div>
                            )}
                            <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", fontSize: 10, background: "#ffffff05" }}>
                              <span style={{ color: "var(--text-2)" }}>권리금 낸 후 현금</span>
                              <span style={{ color: cashAfterDeposit >= cardDown ? "#3F7C61" : "#B4574A", fontWeight: 700 }}>${fmtNum(cashAfterDeposit)}</span>
                            </div>
                          </div>

                          {/* 부족 시 추가 대출 UI */}
                          {shortageAfterDeposit > 0 && (
                            <div style={{ padding: 8, borderRadius: 6, background: "#B87A1410", border: "1px solid #B87A1430", marginBottom: 8 }}>
                              <p style={{ fontSize: 10, color: "#8C6412", margin: "0 0 6px", fontWeight: 600 }}>
                                 착수금 ${fmtNum(shortageAfterDeposit)} 부족
                              </p>
                              {maxExtraLoan >= 1000 ? (
                                <>
                                  <p style={{ fontSize: 9, color: "var(--text-3)", margin: "0 0 6px" }}>
                                    $1,000 단위 추가 대출 (최대 ${fmtNum(maxExtraLoan)})
                                  </p>
                                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                                    <button onClick={() => setExtraBuyExtraLoan(Math.max(0, extraBuyExtraLoan - 1000))} style={{
                                      padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)",
                                      background: "var(--surface-2)", color: "#8C6412", cursor: "pointer", fontSize: 11, fontWeight: 700,
                                    }}>-$1K</button>
                                    <div style={{ flex: 1, textAlign: "center", fontSize: 12, color: "#8C6412", fontWeight: 800 }}>
                                      추가 대출 ${fmtNum(extraBuyExtraLoan)}
                                    </div>
                                    <button onClick={() => setExtraBuyExtraLoan(Math.min(maxExtraLoan, extraBuyExtraLoan + 1000))} style={{
                                      padding: "6px 10px", borderRadius: 6, border: "1px solid var(--border)",
                                      background: "var(--surface-2)", color: "#8C6412", cursor: "pointer", fontSize: 11, fontWeight: 700,
                                    }}>+$1K</button>
                                  </div>
                                </>
                              ) : (
                                <p style={{ fontSize: 10, color: "#B4574A", margin: 0 }}>
                                  대출 여력 없음 — 구매 불가 (포기만 가능)
                                </p>
                              )}
                            </div>
                          )}

                          {/* 결정 버튼 2개 */}
                          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                            <button
                              onClick={() => {
                                // 구매 확정 — entry 생성
                                const totalLoan = cardLoan + extraBuyExtraLoan;
                                const cardCF = parseNumNeg(extraBuySelectedCard.cf);
                                askConfirm({
                                  title: "권리금 인수 — 구매 확정",
                                  summary: [
                                    { label: "자산", value: `${extraBuyType} · ${extraBuyName}` },
                                    { label: "권리금", value: `-$${fmtNum(extraBuyDeposit)}`, tone: "#9E4436" },
                                    { label: "착수금", value: `-$${fmtNum(cardDown)}`, tone: "#9E4436" },
                                    { label: "대출", value: `$${fmtNum(totalLoan)}` },
                                    { label: "현금흐름", value: `${cardCF >= 0 ? "+" : "-"}$${fmtNum(Math.abs(cardCF))}/월`, tone: cardCF >= 0 ? "#2C5540" : "#8A3A4E" },
                                  ],
                                  confirmLabel: "구매 확정",
                                  run: () => {
                                const entry = createExtraBuyTurn({
                                  turn: currentTurn,
                                  assetName: extraBuyName,
                                  assetType: extraBuyType,
                                  deposit: extraBuyDeposit, // 권리금 (별도 차감)
                                  buyCost: cardDown,         // 착수금만
                                  cf: cardCF,
                                  loan: totalLoan,
                                  time: timerOn ? elapsed : null,
                                  originalCard: extraBuySelectedCard,
                                });
                                entry._cardKey = extraBuySelectedKey || undefined;
                                pushUndo("권리금 인수");
                                setTurnLog(prev => [...prev, entry]);
                                // 리셋
                                setExtraBuyName(""); setExtraBuyCost(""); setExtraBuyCF(""); setExtraBuyLoan(""); setExtraBuyType("사업");
                                setExtraBuyCategory(null); setExtraBuySubtype(null); setExtraBuySelectedCard(null);
                                setExtraBuyStep(1); setExtraBuyDeposit(0); setExtraBuyExtraLoan(0);
                                setExtraTool(null);
                                  },
                                });
                              }}
                              disabled={!canBuy}
                              style={{
                                flex: 1, padding: "10px", borderRadius: 8, border: "none",
                                cursor: canBuy ? "pointer" : "not-allowed",
                                background: canBuy ? "#2E7D63" : "var(--border)",
                                color: canBuy ? "#000" : "var(--text-2)",
                                fontSize: 12, fontWeight: 800,
                              }}
                            ><Doodle name="check" size={13} /> 구매 확정</button>
                            <button
                              onClick={() => {
                                // 포기 — 권리금만 지불, 자산 미인수
                                askConfirm({
                                  title: "권리금 인수 — 포기",
                                  summary: [
                                    { label: "자산", value: `${extraBuyType} · ${extraBuyName} (미인수)` },
                                    { label: "권리금 지불", value: `-$${fmtNum(extraBuyDeposit)}`, tone: "#9E4436" },
                                  ],
                                  confirmLabel: "포기하고 권리금만 지불",
                                  run: () => {
                                const entry = createExtraBuyTurn({
                                  turn: currentTurn,
                                  assetName: extraBuyName,
                                  assetType: extraBuyType,
                                  deposit: extraBuyDeposit,  // 권리금만
                                  buyCost: 0,                // 착수금 없음
                                  forfeited: true,
                                  time: timerOn ? elapsed : null,
                                  originalCard: extraBuySelectedCard,
                                });
                                entry._cardKey = extraBuySelectedKey || undefined;
                                pushUndo("권리금 인수");
                                setTurnLog(prev => [...prev, entry]);
                                // 리셋
                                setExtraBuyName(""); setExtraBuyCost(""); setExtraBuyCF(""); setExtraBuyLoan(""); setExtraBuyType("사업");
                                setExtraBuyCategory(null); setExtraBuySubtype(null); setExtraBuySelectedCard(null);
                                setExtraBuyStep(1); setExtraBuyDeposit(0); setExtraBuyExtraLoan(0);
                                setExtraTool(null);
                                  },
                                });
                              }}
                              style={{
                                flex: 1, padding: "10px", borderRadius: 8, border: "1px solid #C0392B40",
                                cursor: "pointer",
                                background: "#C0392B15", color: "#B4574A",
                                fontSize: 12, fontWeight: 700,
                              }}
                            ><Doodle name="cross" size={13} /> 포기</button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* ── ⑧ 현금 보정 폼 ── */}
                {extraTool === "cash" && (
                  <div style={{ padding: 10, borderRadius: 8, background: "var(--bg)", border: "1px dashed var(--surface-3)" }}>
                    <p style={{ fontSize: 10, color: "var(--text-3)", margin: "0 0 8px 0", lineHeight: 1.5 }}>
                      딜러가 실수로 잘못 준 현금 조정, 기록 누락 보정 등에 사용합니다. 양수=입금, 음수=출금.
                    </p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <input
                        type="number" placeholder="금액 $ (예: +500 또는 -300)" value={extraCashAmount}
                        onChange={e => setExtraCashAmount(e.target.value)}
                        style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "#8C6412", fontSize: 11, outline: "none", textAlign: "center" }}
                      />
                      <input
                        type="text" placeholder="사유 (예: 딜러 실수 보정)" value={extraCashReason}
                        onChange={e => setExtraCashReason(e.target.value)}
                        style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1b)", fontSize: 11, outline: "none" }}
                      />
                    </div>
                    <button
                      onClick={() => {
                        const delta = parseInt(extraCashAmount) || 0;
                        if (delta === 0) { alert("금액을 입력해주세요"); return; }
                        askConfirm({
                          title: "현금 보정 실행",
                          summary: [
                            { label: "보정 금액", value: `${delta >= 0 ? "+" : ""}$${fmtNum(delta)}`, tone: delta >= 0 ? "#2C5540" : "#9E4436" },
                            { label: "사유", value: extraCashReason || "현금 수동 조정" },
                          ],
                          confirmLabel: "보정 실행",
                          run: () => {
                        const entry = createExtraCashTurn({
                          turn: currentTurn, cashDelta: delta,
                          reason: extraCashReason || `현금 수동 조정 ${delta >= 0 ? "+" : ""}$${delta}`,
                          time: timerOn ? elapsed : null,
                        });
                        entry.transaction = `현금 보정 ${delta >= 0 ? "+" : ""}$${fmtNum(delta)}${extraCashReason ? ` — ${extraCashReason}` : ""}`;
                        pushUndo("현금 보정");
                        setTurnLog(prev => [...prev, entry]);
                        setExtraCashAmount(""); setExtraCashReason("");
                        setExtraTool(null);
                          },
                        });
                      }}
                      style={{
                        width: "100%", marginTop: 8, padding: "8px", borderRadius: 8, border: "none", cursor: "pointer",
                        background: "#B87A14", color: "#000", fontSize: 11, fontWeight: 700,
                      }}
                    >보정 실행</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ 기록 탭 ═══ */}
      {viewTab === "history" && (
        <div style={{ marginBottom: 16 }}>
          {turnLog.length > 0 ? (
            // 🆕 (2026-05) [PERF-2] memo된 TurnLogList로 분리
            // turnGroups(useMemo) + onEditTurn/onDeleteTurn(useCallback)이
            // 안 바뀌면 통째로 렌더 스킵 → 입력창 타이핑 반응성 개선
            <TurnLogList
              turnGroups={turnGroups}
              onEditTurn={handleEditTurn}
              onDeleteTurn={handleDeleteTurn}
            />
          ) : (
            <div style={{ textAlign: "center", padding: "30px 0", color: "var(--text-3b)", fontSize: 13 }}>아직 기록된 턴이 없습니다</div>
          )}
        </div>
      )}

      {/* 디브리핑은 프로필 탭에서 진행됩니다 (위치 이동) */}
      {turnLog.length >= 3 && !gameSaved && (
        <div style={{
          marginTop: 20,
          padding: 16,
          borderRadius: 12,
          background: "var(--surface-2)",
          border: "1px dashed var(--surface-3)",
          textAlign: "center",
        }}>
          <div style={{ fontSize: 13, color: "var(--text-3)", fontWeight: 700, marginBottom: 4 }}>
             디브리핑 분석
          </div>
          <div style={{ fontSize: 11, color: "var(--text-2)" }}>
            게임을 저장한 후, 프로필 탭에서 디브리핑 분석을 진행할 수 있습니다
          </div>
        </div>
      )}
      {gameSaved && (
        <div style={{
          marginTop: 20,
          padding: 18,
          borderRadius: 12,
          background: "linear-gradient(135deg, #27695115, #2E7D6310)",
          border: "1px solid #2E7D6340",
          textAlign: "center",
        }}>
          <div style={{ fontSize: 22, marginBottom: 6 }}><Doodle name="check" size={22} /></div>
          <div style={{ fontSize: 14, color: "#3F7C61", fontWeight: 800, marginBottom: 6 }}>
            게임이 저장되었습니다
          </div>
          <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.6, marginBottom: 10 }}>
            아래 버튼으로 바로 디브리핑 분석을 시작하거나,<br/>
            나중에 <strong style={{ color: "#BC841B" }}><Doodle name="user" size={13} /> 프로필</strong> 탭에서 진행할 수 있습니다.
          </div>
          <div style={{ fontSize: 10, color: "var(--text-2)", padding: "6px 10px", background: "var(--bg)", borderRadius: 6, display: "inline-block" }}>
             생성된 분석은 자동 저장되어 재호출 없이 언제든 다시 볼 수 있습니다
          </div>
        </div>
      )}

      {/* 플레이 모드 인라인 디브리핑 (저장 후 활성화 — 로그인 사용자만) */}
      {gameSaved && turnLog.length >= 1 && (authUser ? (
        <InlineDebriefSection
          gameKey={savedGameKey}
          turnLog={turnLog}
          ownerId={authUser?.id || null}
          playSessionId={playSessionId}
          onReviewPrompt={onReviewPrompt}
          // 🆕 디브리핑 분석 완료 = 진행 중 세션 정리 시점 (그 전까지는 이어하기 유지)
          onAnalysisSaved={() => { setDebriefDone(true); try { deleteGameSession(authUser?.id); } catch (_) {} }}
          results={(() => {
            // turnLog → results 변환 (MyHistoryTab.handleDebrief와 동일 로직)
            return turnLog.map(t => ({
              turn: t.turn,
              cell: { type: t.cellType, label: t.cellType },
              dealType: t.dealType,
              card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
              splitApplied: t.splitApplied,
              dice: [0], total: 0, pos: 0,
            }));
          })()}
          version={version}
          turns={turnLog.length}
          gameSnapshot={(() => {
            const jobDataLocal = JOBS.find(x => x.name === job);
            // 🆕 부채 상환 반영: gameState의 totalExpense 사용
            // (gameState.totalExpense는 jobData.expense에서 상환된 부채의 payment를 차감)
            const childTotalLocal = jobDataLocal ? babies * (jobDataLocal.childCost || 0) : 0;
            const passiveIncomeValue = totalCF;
            const computedExpense = (typeof totalExpense === "number")
              ? totalExpense
              : ((jobDataLocal?.expense || 0) + childTotalLocal + (loanInterest || 0));
            // 월별 현금흐름 = salary + totalCF - totalExpense
            const monthlyCashflow = jobDataLocal ? ((jobDataLocal.salary || 0) + totalCF - computedExpense) : 0;
            return {
              job, jobData: jobDataLocal,
              salary: jobDataLocal?.salary || 0,
              babies, assets, cash, loanInterest, bankLoan,
              startingCF: jobDataLocal?.cf || 0,
              finalCF: totalCF,
              finalAssets: assets,
              totalCF,
              // 🆕 게임 화면 재무제표와 동일한 값들 (일관성)
              passiveIncome: passiveIncomeValue,
              totalExpense: computedExpense,
              monthlyCashflow,
              childTotal: childTotalLocal,
              totalIncome: (jobDataLocal?.salary || 0) + passiveIncomeValue,
              peRatio: computedExpense > 0 ? (passiveIncomeValue / computedExpense) : 0,
              // 🆕 페르소나 진단용 turnLog 추가
              turnLog,
              playerName: currentPlayer?.name || authUser?.user_metadata?.nickname || "플레이어",
            };
          })()}
        />
      ) : (
        <div style={{
          marginTop: 20,
          padding: 18,
          borderRadius: 12,
          background: "var(--surface-2)",
          border: "1px solid var(--surface-3)",
          textAlign: "center",
        }}>
          <div style={{ fontSize: 13, color: "#BC841B", fontWeight: 800, marginBottom: 6 }}>
             디브리핑 AI 분석은 로그인 후 이용할 수 있습니다
          </div>
          <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.6 }}>
            게스트 모드에서는 기록 저장과 AI 피드백이 지원되지 않습니다.<br />
            로그인한 뒤 다시 진행하시면 이번 게임을 저장하고 디브리핑을 받을 수 있습니다.
          </div>
        </div>
      ))}

      {/* DebriefSection은 프로필 탭으로 이동됨 (위치 변경) — 컴포넌트 자체는 export 유지 */}

      {/* 탈출 선언 버튼 (Phase B) — 조건 만족 시 활성화 */}
      {job && !gameEnded && turnLog.length >= 1 && (() => {
        const jobDataLocal = JOBS.find(x => x.name === job);
        if (!jobDataLocal) return null;
        const passiveIncome = assets
          .filter(a => a.type !== "주식")
          .reduce((sum, a) => sum + (a.cf || 0), 0);
        // 🆕 gameState의 totalExpense 사용 (부채 상환 반영)
        // (이전엔 jobDataLocal.expense를 그대로 써서 부채 상환 후에도 totalExpense가 변경 안 됨)
        const escapeExpense = (typeof totalExpense === "number")
          ? totalExpense
          : (jobDataLocal.expense + (babies * jobDataLocal.childCost) + loanInterest);
        const canEscape = passiveIncome > escapeExpense;
        return (
          <div style={{ marginTop: 12 }}>
            <button 
              disabled={!canEscape}
              onClick={() => {
                if (!canEscape) return;
                askConfirm({
                  title: "쥐경주 탈출 선언",
                  summary: [
                    { label: "패시브 인컴", value: `$${fmtNum(passiveIncome)}/월`, tone: "#2C5540" },
                    { label: "총지출", value: `$${fmtNum(escapeExpense)}/월` },
                    { label: "조건", value: "패시브 인컴 > 총지출" },
                  ],
                  warning: "탈출을 선언하면 게임이 종료됩니다.",
                  confirmLabel: "탈출 선언",
                  run: () => setGameEnded(true),
                });
              }}
              style={{
                width: "100%", padding: 14, borderRadius: 12, border: "none", cursor: canEscape ? "pointer" : "not-allowed",
                background: canEscape ? "linear-gradient(135deg, #A87C0C, #B87A14)" : "var(--border)",
                color: canEscape ? "#000" : "var(--text-3b)",
                fontSize: 14, fontWeight: 800,
              }}>
              {canEscape 
                ? `쥐경주 탈출 선언! (패시브 $${fmtNum(passiveIncome)} > 지출 $${fmtNum(escapeExpense)})`
                : `탈출 조건 미달 (패시브 $${fmtNum(passiveIncome)} / 지출 $${fmtNum(escapeExpense)})`}
            </button>
            {!canEscape && (
              <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 4, textAlign: "center" }}>
                빅딜/스몰딜 카드로 자산을 축적하여 패시브인컴이 총지출을 초과하면 탈출할 수 있습니다.
              </div>
            )}
          </div>
        );
      })()}

      {/* 게임 저장 (로그인 사용자 기준, 플레이어 불필요) */}
      {turnLog.length >= 3 && (
        <>
          {/* 미저장 경고 배너 (5턴 이상이고 아직 저장 안 한 경우) */}
          {!gameSaved && turnLog.length >= 5 && (
            <div style={{
              marginTop: 12, padding: "10px 14px", borderRadius: 10,
              background: "linear-gradient(90deg, #B87A1415, #C0392B15)",
              border: "1px solid #B87A1466",
              display: "flex", alignItems: "center", gap: 10,
              animation: "cfPulseSoft 2s ease-in-out infinite",
            }}>
              <style>{`
                @keyframes cfPulseSoft {
                  0%, 100% { box-shadow: 0 0 0 0 #B87A1400; }
                  50% { box-shadow: 0 0 0 4px #B87A1422; }
                }
                @keyframes cfBtnPulse {
                  0%, 100% { transform: scale(1); box-shadow: 0 4px 12px #3A6EA540; }
                  50% { transform: scale(1.02); box-shadow: 0 6px 20px #3A6EA580; }
                }
              `}</style>
              <span style={{ fontSize: 18 }}><Doodle name="warning" size={18} /></span>
              <div style={{ flex: 1, fontSize: 11, color: "#BC841B", lineHeight: 1.5 }}>
                <strong style={{ color: "#7A5A12" }}>아직 저장 안 됨!</strong>{" "}
                {turnLog.length}턴까지 진행했어요. 디브리핑/PDF를 받으려면{" "}
                <strong style={{ color: "#7A5A12" }}>아래 " 게임 저장" 버튼</strong>을 꼭 눌러주세요.
              </div>
            </div>
          )}

        <button
          disabled={gameSaving}
          onClick={async () => {
            if (gameSaving) return;
            setGameSaving(true);
            try {
              if (typeof onSaveGame !== "function") {
                console.error("[게임 저장] onSaveGame 콜백이 없음");
                alert(" 저장 기능이 연결되지 않았습니다. 페이지를 새로고침해주세요.");
                return;
              }
              const result = await onSaveGame(buildGamePayload());

              // 🆕 저장 결과 처리 (사용자에게 "실패" 단어를 보여주지 않음)
              // 모든 경우에 큐에 자동 추가되어 백그라운드 동기화됨
              if (result === null) {
                // 진짜 실패 (localStorage조차 안 됨) - 매우 드문 케이스
                alert(
                  " 저장 중 문제가 발생했어요.\n\n" +
                  "잠시 후 다시 시도해주세요. 데이터는 유지됩니다."
                );
                return;
              }

              // result.key 받았으면 백그라운드 동기화 큐에 등록 (모든 경우)
              if (result?.key) {
                currentGameKeyRef.current = result.key;
                setSavedGameKey(result.key);
                // 큐에 즉시 추가 (이후 매 턴마다 자동 업데이트됨)
                try {
                  enqueueSync(result.key, buildGamePayload());
                } catch {}
              }

              if (result && result.localOnly) {
                // 🆕 서버 동기화는 백그라운드에서 자동 진행 중
                // 사용자에겐 "실패"라는 단어 대신 "동기화 중" 메시지
                console.log("[게임 저장] localOnly - 백그라운드 동기화 큐에 등록됨");
                // 별도 alert 없이 정상 진행 (백그라운드 워커가 5초마다 재시도)
                // 🆕 진행 중 세션은 여기서 지우지 않는다 — 디브리핑이 끝나야 정리한다
                //    (저장 후 디브리핑 전에 나가도 이어서 할 수 있게)
                setGameSaved(true);
                return;
              }

              // 완전 성공
              // 🆕 진행 중 세션은 디브리핑 분석이 저장된 뒤에 정리한다
              if (result.key) setSavedGameKey(result.key);
              setGameSaved(true); // 디브리핑 버튼 활성화
              alert(" 게임이 저장되었습니다.");
            } catch (e) {
              console.error("[게임 저장] 예외:", e);
              alert(` 게임 저장 중 오류: ${e.message || "알 수 없는 오류"}\n\n다시 시도해주세요.`);
            } finally {
              setGameSaving(false);
            }
          }}
          style={{
            width: "100%", marginTop: 12, padding: 14, borderRadius: 12, border: "none",
            cursor: gameSaving ? "not-allowed" : "pointer",
            background: gameSaving ? "var(--surface-3)" : "linear-gradient(135deg, #3A6EA5, #6B5AA6)",
            color: "#fff", fontSize: 13, fontWeight: 700,
            opacity: gameSaving ? 0.7 : 1,
            display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            // 🆕 5턴 이상이고 미저장 상태면 펄스 애니메이션으로 강조
            animation: (!gameSaved && !gameSaving && turnLog.length >= 5)
              ? "cfBtnPulse 1.8s ease-in-out infinite"
              : "none",
          }}
        >
          {gameSaving ? (
            <>
              <span style={{ display: "inline-block", animation: "cfSpin 1s linear infinite" }}><Doodle name="dice" size={13} /></span>
              <style>{`@keyframes cfSpin { to { transform: rotate(360deg) } }`}</style>
              저장 중... (최대 10초)
            </>
          ) : " 게임 저장"}
        </button>
        </>
      )}

      {/* 초기화 */}
      <button onClick={async () => {
        if (turnLog.length >= 3) {
          try {
            await onSaveGame?.(buildGamePayload());
          } catch (e) {
            console.error("[초기화 중 저장] 예외:", e);
          }
        }
        // 진행 중 세션도 삭제
        await deleteGameSession(authUser?.id);
        resetGame();
      }} style={{
        width: "100%", marginTop: 8, padding: 12, borderRadius: 10, border: "1px solid var(--border)",
        background: "transparent", color: "var(--text-3b)", cursor: "pointer", fontSize: 12,
      }}>게임 초기화</button>

      {/* ─── 후기 버튼 (Phase A) — 게임이 어느 정도 진행됐을 때만 표시 ─── */}
      {playSessionId && turnLog.length >= 3 && (
        <div style={{
          marginTop: 16,
          padding: 16,
          borderRadius: 12,
          background: reviewClickedSessions?.has(playSessionId) ? "#2E6F5E20" : "#7c2d1220",
          border: `1px solid ${reviewClickedSessions?.has(playSessionId) ? "#27695140" : "#B45C1C40"}`,
          textAlign: "center",
        }}>
          {reviewClickedSessions?.has(playSessionId) ? (
            <>
              <div style={{ fontSize: 13, color: "#3F7C61", fontWeight: 700, marginBottom: 4 }}>
                 후기를 작성해주셔서 감사합니다!
              </div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}>
                소중한 의견은 서비스 개선에 반영됩니다.
              </div>
              {/* 🆕 후기를 쓰고 나면 디브리핑으로 바로 돌아갈 수 있게 */}
              {gameSaved && (
                <a
                  href="#cf-debrief"
                  onClick={(e) => { e.preventDefault(); scrollToDebrief(); }}
                  style={{
                    display: "inline-block", marginTop: 10, padding: "10px 18px", borderRadius: 999,
                    background: "linear-gradient(135deg, #2E7D63, #3A6EA5)", color: "#fff",
                    fontSize: 12.5, fontWeight: 800, cursor: "pointer", textDecoration: "none",
                  }}
                >디브리핑 결과로 돌아가기 →</a>
              )}
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, color: "var(--text-1)", fontWeight: 700, marginBottom: 6 }}>
                 플레이 경험을 나눠주세요
              </div>
              <div style={{ fontSize: 11, color: "var(--text-3)", marginBottom: 10 }}>
                {gameEnded ? " 탈출 축하드립니다! 소감을 들려주세요." : "지금까지의 플레이는 어떠셨나요?"}
              </div>
              <button
                onClick={() => onReviewPrompt?.(playSessionId)}
                style={{
                  padding: "10px 20px",
                  borderRadius: 8,
                  border: "none",
                  background: "#B45C1C",
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                 후기 작성하기
              </button>
            </>
          )}
        </div>
      )}

      {/* ═══ 턴 편집 모달 ═══ */}
      {editingTurn && (
        <TurnEditModal
          turnIndex={editingTurn.index}
          turn={editingTurn.turn}
          onSave={(updatedTurn) => {
            pushUndo("턴 수정");
            setTurnLog(prev => prev.map((t, idx) => idx === editingTurn.index ? updatedTurn : t));
            setEditingTurn(null);
          }}
          onClose={() => setEditingTurn(null)}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════
// 🆕 PaidReportButtons: 프로필 게임 상세의 유료 리포트 생성 버튼
// - 상세 4,900원 · 프리미엄 9,900원
// - 진행 비밀번호를 확인한 뒤에만 AI를 호출한다
// ═══════════════════════════════════════════════
function PaidReportButtons({ game, onUpdated }) {
  const [unlock, setUnlock] = useState(null);
  const [busy, setBusy] = useState(null);

  const TIERS = [
    {
      tier: 1, label: "상세", price: "4,900원", color: "#3A6EA5",
      meta: { name: "상세 피드백", price: "4,900원", model: "Sonnet", chars: "2,000~2,500자", time: "약 1분", desc: "전 턴 핵심 요약과 최선·최악 선택의 수치 비교,\n6 Levels 현재 단계 진단까지 담은 상세 코칭 리포트입니다." },
    },
    {
      tier: 2, label: "프리미엄", price: "9,900원", color: "#B87A14",
      meta: { name: "프리미엄 피드백", price: "9,900원", model: "Opus", chars: "5,000자", time: "2~3분", desc: "페르소나 진단 + 4축 성향 분석 + 카드형 시각화.\n최고 수준의 AI(Opus) 심층 코칭 리포트입니다." },
    },
  ];

  const run = async (tier) => {
    setBusy(tier);
    try {
      // 디브리핑 나이는 모두 25세에서 시작 (고정)
      const startAge = DEBRIEF_START_AGE;

      const fb = await generatePaidFeedback({
        tier,
        version: game.version,
        turns: game.turnCount || game.turns,
        simText: game.simText,
        startAge,
        // 🆕 프리미엄(tier=2)일 때 페르소나 진단용 데이터
        turnLog: game.turnLog || null,
        gameSnapshot: {
          job: game.job,
          assets: game.assets || game.finalAssets || [],
          cash: game.cash,
          totalCF: game.totalCF || game.finalCF,
          bankLoan: game.bankLoan,
          babies: game.babies,
          gameEnded: game.gameEnded || game.escaped,
          playerName: game.playerName || "플레이어",
        },
      });
      const updated = { ...game, debrief: { ...(game.debrief || {}), feedback: fb, feedbackTier: tier } };
      await window.storage?.set(game.key, JSON.stringify(updated));
      onUpdated?.(updated);
      alert("리포트가 생성되었습니다!");
    } catch (e) {
      alert(e.message || "네트워크 오류");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div style={{ display: "flex", gap: 6 }}>
        {TIERS.map((t) => (
          <button
            key={t.tier}
            disabled={busy !== null}
            onClick={() => setUnlock(t)}
            style={{
              flex: 1, padding: "8px 10px", borderRadius: 6, border: `1px solid ${t.color}40`,
              background: t.color + "10", color: t.color, fontSize: 10, fontWeight: 700,
              cursor: busy !== null ? "not-allowed" : "pointer",
              opacity: busy !== null && busy !== t.tier ? 0.5 : 1,
            }}
          >
            {busy === t.tier ? "생성 중..." : `${t.label} ${t.price}`}
          </button>
        ))}
      </div>

      {unlock && (
        <DebriefUnlockModal
          tier={unlock.meta}
          submitting={busy !== null}
          onCancel={() => setUnlock(null)}
          onConfirm={() => {
            const tier = unlock.tier;
            setUnlock(null);
            run(tier);
          }}
        />
      )}
    </>
  );
}

export default function CoachingSimulator() {
  // ─── 인증 상태 (Phase A) ───
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isGuest, setIsGuest] = useState(false);
  const [userIsAdmin, setUserIsAdmin] = useState(false);
  // 비밀번호 재설정 링크로 돌아온 경우(PASSWORD_RECOVERY / #type=recovery) 새 비밀번호 입력 모달
  const [recoveryMode, setRecoveryMode] = useState(false);
  // 링크가 만료·사용됨 등으로 열리지 않은 경우 보여줄 안내
  const [recoveryLinkError, setRecoveryLinkError] = useState("");

  // ─── 게이트 인증 상태 (Phase B) ───
  const [contestUnlocked, setContestUnlocked] = useState(false);
  const [debriefUnlocked, setDebriefUnlocked] = useState(false);
  const [gateDialog, setGateDialog] = useState(null); // null | "contest" | "debrief"
  const gateDialogResolveRef = useRef(null);

  // 게이트 검증 함수 (Promise 반환)
  const requireGate = (gateType) => {
    if (userIsAdmin) return Promise.resolve(true);
    if (gateType === "contest" && contestUnlocked) return Promise.resolve(true);
    if (gateType === "debrief" && debriefUnlocked) return Promise.resolve(true);
    return new Promise((resolve) => {
      gateDialogResolveRef.current = resolve;
      setGateDialog(gateType);
    });
  };

  const handleGateSuccess = () => {
    if (gateDialog === "contest") setContestUnlocked(true);
    if (gateDialog === "debrief") setDebriefUnlocked(true);
    gateDialogResolveRef.current?.(true);
    setGateDialog(null);
  };

  const handleGateCancel = () => {
    gateDialogResolveRef.current?.(false);
    setGateDialog(null);
  };

  // window에 게이트 함수 노출 (DebriefSection에서 접근용)
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__requireDebriefGate = () => requireGate("debrief");
    window.__debriefUnlocked = debriefUnlocked;
    window.__userIsAdmin = userIsAdmin;
    window.__authUserId = authUser?.id || null;
    return () => {
      // cleanup
    };
  }, [debriefUnlocked, userIsAdmin, authUser, contestUnlocked]);

  // ─── 대회 모드 플래그 ───
  const [isContestMode, setIsContestMode] = useState(false);

  // ─── 한 플레이 세션 = 한 기록 (저장 키 고정) ───
  //  세션 ID(`play-<시작시각>`)에서 시작 시각을 뽑아 저장 키(ts)로 쓴다.
  //  → 자동저장과 "게임 저장"이 같은 키로 upsert 되어 목록에 2건으로 보이지 않는다.
  //  세션 ID가 없으면(아주 예전 흐름) 한 번 정한 값을 이 세션 동안 유지한다.
  const sessionSaveTsRef = useRef({ sessionId: null, ts: 0, hasValue: false });
  const resolveSessionSaveTs = useCallback((sessionId) => {
    const sid = typeof sessionId === "string" && sessionId ? sessionId : null;
    const cached = sessionSaveTsRef.current;
    if (cached.hasValue && cached.sessionId === sid) return cached.ts;
    const m = sid ? /(\d{10,})/.exec(sid) : null;
    const ts = m ? Number(m[1]) : Date.now();
    sessionSaveTsRef.current = { sessionId: sid, ts, hasValue: true };
    return ts;
  }, []);

  // ─── 티어 시스템 (Phase B Day 2) ───
  const [userTotalPlays, setUserTotalPlays] = useState(0);
  const [tierUpModal, setTierUpModal] = useState(null); // { from, to } | null
  const prevPlayCountRef = useRef(0);
  // onAuthStateChange가 한 번이라도 세션을 알려 줬는지 (초기 조회 실패가 로그아웃으로 보이지 않게)
  const authRefreshedRef = useRef(false);
  
  // 코칭딜러 자격 (Phase B Day 2 후반)
  const [userCredential, setUserCredential] = useState(null); // 'master' | 'dealer' | null

  // 사용자 통계 + 자격 로드 (user_stats 뷰)
  const loadUserStats = async () => {
    if (!authUser) {
      setUserTotalPlays(0);
      setUserCredential(null);
      prevPlayCountRef.current = 0;
      return;
    }
    try {
      const { data } = await supabase
        .from("user_stats")
        .select("total_plays, credential")
        .eq("user_id", authUser.id)
        .maybeSingle();
      const count = data?.total_plays || 0;
      setUserTotalPlays(count);
      setUserCredential(data?.credential || null);
      prevPlayCountRef.current = count;
    } catch (e) {
      console.warn("user_stats 조회 실패:", e);
    }
  };

  // 로그인 시 초기 통계 로드 + 미저장 게임 자동 재동기화
  useEffect(() => {
    if (!authUser) return;
    loadUserStats();
    
    // 🆕 미저장 게임 자동 재시도 (Supabase 저장 실패한 게임들)
    (async () => {
      try {
        const queueKey = "cashflow:pendingSyncQueue";
        const queue = JSON.parse(localStorage.getItem(queueKey) || "[]");
        if (queue.length === 0) return;
        
        console.log(`[자동 동기화] 📋 미저장 게임 ${queue.length}개 발견 → 자동 재시도`);
        
        // 세션 안정성 확인 (강제 갱신 시도)
        const session = await getSessionSafe(2000);
        if (!session) {
          console.log("[자동 동기화] 세션 없음 → 다음 기회에 재시도");
          return;
        }
        
        if (!window.storage || typeof window.storage.set !== "function") {
          console.warn("[자동 동기화] storage 없음 → 스킵");
          return;
        }
        
        const successful = [];
        const failed = [];
        for (const key of queue) {
          try {
            const payload = localStorage.getItem(key);
            if (!payload) {
              // localStorage에서도 사라진 게임 (정리 필요)
              successful.push(key);
              continue;
            }
            console.log(`[자동 동기화] 🔄 재시도: ${key}`);
            const result = await Promise.race([
              window.storage.set(key, payload),
              new Promise((_, reject) => setTimeout(() => reject(new Error("타임아웃 10초")), 10000)),
            ]);
            if (result && !result._localOnly) {
              console.log(`[자동 동기화] ✅ 성공: ${key}`);
              successful.push(key);
            } else {
              console.warn(`[자동 동기화] ⚠️ 여전히 실패: ${key}`);
              failed.push(key);
            }
          } catch (e) {
            console.warn(`[자동 동기화] ❌ 에러: ${key}`, e.message);
            failed.push(key);
          }
        }
        
        // 큐 업데이트 (실패한 것만 남김)
        localStorage.setItem(queueKey, JSON.stringify(failed));
        if (successful.length > 0) {
          console.log(`[자동 동기화] 📊 결과: ${successful.length}개 성공, ${failed.length}개 실패 (다음에 재시도)`);
        }
      } catch (e) {
        console.warn("[자동 동기화] 큐 처리 중 에러:", e.message);
      }
    })();
  }, [authUser]);

  // 게임 저장 후 승급 체크
  const checkTierUpAfterGame = async () => {
    if (!authUser) return;
    try {
      const { data } = await supabase
        .from("user_stats")
        .select("total_plays")
        .eq("user_id", authUser.id)
        .maybeSingle();
      const newCount = data?.total_plays || 0;
      const oldCount = prevPlayCountRef.current;
      
      if (newCount > oldCount) {
        const tierUp = checkTierUp(oldCount, newCount);
        if (tierUp) {
          setTierUpModal(tierUp);
        }
        setUserTotalPlays(newCount);
        prevPlayCountRef.current = newCount;
      }
    } catch (e) {
      console.warn("승급 체크 실패:", e);
    }
  };

  // 후기 버튼 클릭 추적 (게임 세션 ID 기준)
  const [reviewClickedSessions, setReviewClickedSessions] = useState(new Set());

  // 초기 세션 확인 + 인증 상태 변화 구독 (Phase B Day 3: 토큰 만료 자동 처리)
  useEffect(() => {
    let mounted = true;

    // 재설정 메일을 눌러 돌아온 경우 → 새 비밀번호 모달
    // 인앱 브라우저(네이버 메일 등)에서는 메일을 요청한 브라우저의 localStorage 표시가 없으므로
    // URL의 해시(#access_token=…&type=recovery)만으로 판단한다.
    // supabase-js가 해시를 지우기 전에 supabase.js가 미리 읽어 둔 값을 쓴다.
    try {
      const intent = readAuthLinkIntent();
      if (intent?.kind === "recovery" || intent?.kind === "pkce") {
        setRecoveryMode(true);
        setRecoveryLinkError("");
      } else if (intent?.kind === "error") {
        setRecoveryLinkError(intent.message || "expired");
      }
    } catch { /* ignore */ }
    
    // 5초 안전 타이머 - 어떤 경우든 로딩 무한 대기 방지
    const safetyTimeout = setTimeout(() => {
      if (mounted) {
        console.warn("[Auth] 5초 타임아웃 - 강제 로딩 종료");
        setAuthLoading(false);
      }
    }, 5000);
    
    (async () => {
      // 🔧 2026-12-05: 예전에는 getCurrentUser()를 3초 안에 못 끝내면 예외로 보고
      // 인증 키를 지웠다 → 느린 네트워크/콜드 스타트에서 "새로고침 = 로그아웃"이 됐다.
      // 이제 getCurrentUser는 로컬 세션을 먼저 읽고(네트워크 없이 즉답), 시간이 걸려도
      // 세션을 지우지 않는다. 화면 로딩만 5초 안전 타이머로 끊는다.
      try {
        const user = await getCurrentUser();

        if (!mounted) return;

        if (user) {
          setAuthUser(user);
          try {
            const admin = await isAdmin(user.id);
            if (mounted) setUserIsAdmin(admin);
          } catch (e) {
            console.warn("admin 체크 실패:", e);
          }
        }
      } catch (e) {
        // 예외가 나도 세션·게임 기록은 그대로 둔다 (onAuthStateChange가 최종 판단)
        console.warn("[Auth] 세션 확인 실패(세션 유지):", e?.message || e);
        if (mounted && !authRefreshedRef.current) {
          setAuthUser(null);
          setUserIsAdmin(false);
        }
      } finally {
        clearTimeout(safetyTimeout);
        if (mounted) setAuthLoading(false);
      }
    })();

    // ⚠️ onAuthStateChange 콜백은 supabase-js가 auth 락을 잡은 채로 호출한다.
    //    콜백 안에서 supabase 호출(isAdmin 등)을 await하면 그 호출이 같은 락을 기다려
    //    "Lock was not released within 5000ms"와 함께 저장/조회가 수십 초 멈춘다.
    //    → 콜백에서는 상태만 반영하고, admin 확인은 authUser 변화 effect에서 한다.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;
        // 재설정 메일 링크로 돌아온 경우 → 새 비밀번호 모달
        if (event === "PASSWORD_RECOVERY") {
          setRecoveryMode(true);
          setRecoveryLinkError("");
        }
        const user = session?.user || null;
        if (user) authRefreshedRef.current = true;
        setAuthUser(user);
        if (!user) setUserIsAdmin(false);
      }
    );

    return () => {
      mounted = false;
      clearTimeout(safetyTimeout);
      subscription?.unsubscribe?.();
    };
  }, []);

  // 관리자 여부 확인 — auth 콜백 밖에서 (락 경합 방지)
  useEffect(() => {
    let cancelled = false;
    if (!authUser?.id) {
      setUserIsAdmin(false);
      return () => { cancelled = true; };
    }
    isAdmin(authUser.id)
      .then((v) => { if (!cancelled) setUserIsAdmin(v); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authUser]);

  // 로그아웃 핸들러
  // 2026-12-05 재작성
  //  - 예전에는 토큰을 손으로 지우고 signOut 이벤트가 없었다 → storage.js의 userId 캐시가
  //    남아 다음 로그인 사용자의 저장이 옛 user_id로 나갈 수 있었고, 5초 디바운스 중이던
  //    진행 게임이 유실됐다.
  //  - 이제 (1) 진행 게임을 먼저 flush, (2) 인증 키만 정리(signOut local, 게임·디브리핑 키는 보존),
  //    (3) userId 캐시 무효화, (4) 이동.
  const signOutInProgressRef = useRef(false);
  const handleSignOut = async () => {
    if (signOutInProgressRef.current) {
      console.log("[handleSignOut] 이미 진행 중 - 무시");
      return;
    }
    signOutInProgressRef.current = true;

    if (typeof window === "undefined") return;

    // ─── 1단계: 진행 중 게임 즉시 저장 (5초 디바운스 대기분 포함) ───
    try {
      await flushGameSession({ supabase: true });
      console.log("[handleSignOut] 진행 게임 flush 완료");
    } catch (e) {
      console.warn("[handleSignOut] 진행 게임 flush 실패 (로컬은 저장됨):", e?.message);
    }

    // ─── 2단계: 인증 세션만 정리 (게임·디브리핑 기록은 절대 건드리지 않는다) ───
    try {
      await signOutLocal("로그아웃");
    } catch (e) {
      console.warn("[handleSignOut] 세션 정리 실패(무시):", e?.message);
    }

    // ─── 3단계: 서버 세션 정리는 백그라운드로 (응답 기다리지 않음) ───
    try {
      signOut().catch((e) => console.warn("[handleSignOut] 백그라운드 signOut 에러(무시):", e));
    } catch {}

    // ─── 4단계: 즉시 페이지 이동 ───
    console.log("[handleSignOut] 페이지 이동: /");
    window.location.href = "/";
  };

  // 게스트 제한 체크 (플레이/플레이어/플레이어게임 탭)
  const guardAuth = (mode) => {
    if (isGuest && (mode === "play" || mode === "players" || mode === "playerGames")) {
      if (typeof window !== "undefined" && window.confirm("이 기능은 로그인이 필요합니다.\n로그인 화면으로 이동하시겠습니까?")) {
        setIsGuest(false);
      }
      return false;
    }
    return true;
  };

  // 후기 폼 열기 (게임당 한 번만)
  const REVIEW_FORM_URL = "https://naver.me/xCt79F9H";
  const openReviewForm = (sessionId) => {
    if (typeof window !== "undefined") {
      window.open(REVIEW_FORM_URL, "_blank", "noopener,noreferrer");
    }
    if (sessionId) {
      setReviewClickedSessions(prev => {
        const next = new Set(prev);
        next.add(sessionId);
        return next;
      });
    }
  };

  const [appMode, setAppMode] = useState("sim"); // "sim" | "players" | "playerGames" | "play"
  const [turns, setTurns] = useState(20);
  const [version, setVersion] = useState("101");
  const [results, setResults] = useState(null);
  const [expandedTurn, setExpandedTurn] = useState(null);
  const resultRef = useRef(null);

  // ── 플레이어 관리 ──
  const [players, setPlayers] = useState({});
  const [currentPlayer, setCurrentPlayer] = useState(null); // { id, name }
  const [playerGames, setPlayerGames] = useState([]);
  const [newPlayerName, setNewPlayerName] = useState("");
  const [viewingGame, setViewingGame] = useState(null);

  // 플레이어 목록 로드 (로그인 상태에 따라)
  useEffect(() => {
    if (!authUser) {
      setPlayers({});
      // 로그아웃 시 게이트 상태도 리셋 (Phase B)
      setContestUnlocked(false);
      setDebriefUnlocked(false);
      setIsContestMode(false);
      // Phase B Day 2: 티어 상태도 리셋
      setUserTotalPlays(0);
      setUserCredential(null);
      setTierUpModal(null);
      prevPlayCountRef.current = 0;
      return;
    }
    (async () => {
      try {
        const r = await window.storage?.get("players");
        if (r?.value) setPlayers(JSON.parse(r.value));
      } catch {}
    })();
  }, [authUser]);

  // 플레이어 저장
  const savePlayers = async (data) => {
    setPlayers(data);
    try { await window.storage?.set("players", JSON.stringify(data)); } catch {}
  };

  // 새 플레이어 등록
  const registerPlayer = () => {
    if (!newPlayerName.trim()) return;
    const nextNum = Object.keys(players).length + 1;
    const id = `CF-${String(nextNum).padStart(3, "0")}`;
    const updated = { ...players, [id]: { name: newPlayerName.trim(), created: new Date().toLocaleDateString("ko-KR"), gamesPlayed: 0 } };
    savePlayers(updated);
    setNewPlayerName("");
  };

  // 플레이어 삭제
  const deletePlayer = async (id) => {
    const updated = { ...players };
    delete updated[id];
    savePlayers(updated);
    // 해당 플레이어 게임 데이터 삭제
    try {
      const keys = await window.storage?.list(`game:${id}:`);
      if (keys?.keys) { for (const k of keys.keys) { await window.storage?.delete(k); } }
    } catch {}
    // DB에서 실제 플레이어 레코드 삭제 (Phase A)
    try { await deletePlayerFromDB(id); } catch {}
    if (currentPlayer?.id === id) { setCurrentPlayer(null); setAppMode("players"); }
  };

  // 플레이어 게임 목록 로드
  const loadPlayerGames = async (playerId) => {
    try {
      const keys = await window.storage?.list(`game:${playerId}:`);
      if (keys?.keys) {
        const games = [];
        for (const k of keys.keys) {
          try {
            const r = await window.storage?.get(k);
            if (r?.value) games.push({ key: k, ...JSON.parse(r.value) });
          } catch {}
        }
        setPlayerGames(games.sort((a, b) => (b.ts || 0) - (a.ts || 0)));
      } else { setPlayerGames([]); }
    } catch { setPlayerGames([]); }
  };

  // 게임 세션 삭제
  const deleteGame = async (key, playerId) => {
    try {
      await window.storage?.delete(key);
      setPlayerGames(prev => prev.filter(g => g.key !== key));
      // 게임 수 감소
      if (players[playerId]) {
        const updated = { ...players, [playerId]: { ...players[playerId], gamesPlayed: Math.max(0, (players[playerId].gamesPlayed || 1) - 1) } };
        savePlayers(updated);
      }
    } catch {}
  };

  // 플레이어 선택 → 게임 목록으로
  const selectPlayer = (id) => {
    setCurrentPlayer({ id, name: players[id].name });
    loadPlayerGames(id);
    setAppMode("playerGames");
  };

  // 새 게임 시작
  const startNewGame = () => {
    setAppMode("play");
  };

  // ── 플레이어 선택 화면 ──
  const renderPlayerSelect = () => (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "32px 16px" }}>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <div style={{ fontSize: 36, marginBottom: 8 }}><Doodle name="user" size={36} /></div>
        <h2 style={{ fontSize: 22, fontWeight: 900, color: "var(--text-1)", margin: 0 }}>플레이어 선택</h2>
        <p style={{ fontSize: 12, color: "var(--text-2)", marginTop: 4 }}>이름을 등록하면 게임 기록이 저장됩니다</p>
      </div>

      {/* 새 플레이어 등록 */}
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <input value={newPlayerName} onChange={e => setNewPlayerName(e.target.value)} placeholder="이름 입력"
          onKeyDown={e => e.key === "Enter" && registerPlayer()}
          style={{ flex: 1, padding: "12px 16px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-1)", fontSize: 14, outline: "none" }}
        />
        <button onClick={registerPlayer} disabled={!newPlayerName.trim()} style={{
          padding: "12px 20px", borderRadius: 10, border: "none", cursor: newPlayerName.trim() ? "pointer" : "default",
          background: newPlayerName.trim() ? "#2E7D63" : "var(--border)", color: newPlayerName.trim() ? "#fff" : "var(--text-3b)",
          fontSize: 13, fontWeight: 700,
        }}>등록</button>
      </div>

      {/* 등록된 플레이어 목록 */}
      {Object.keys(players).length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {Object.entries(players).map(([id, p]) => (
            <div key={id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 16px", borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)" }}>
              <div>
                <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-1)" }}>{p.name}</span>
                <span style={{ fontSize: 10, color: "#3A6EA5", marginLeft: 8, fontWeight: 700 }}>#{id}</span>
                <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 2 }}>{p.created} · 게임 {p.gamesPlayed || 0}회</div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => selectPlayer(id)} style={{
                  padding: "8px 16px", borderRadius: 8, border: "none", cursor: "pointer",
                  background: "#3A6EA5", color: "#fff", fontSize: 12, fontWeight: 700,
                }}>선택</button>
                <button onClick={() => deletePlayer(id)} style={{
                  padding: "8px 10px", borderRadius: 8, border: "1px solid #C0392B30", cursor: "pointer",
                  background: "#C0392B10", color: "#B4574A", fontSize: 11,
                }}>삭제</button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ textAlign: "center", padding: "30px", color: "var(--text-3b)", fontSize: 13 }}>등록된 플레이어가 없습니다</div>
      )}

      {/* 게스트로 시작 */}
      <button onClick={() => { setCurrentPlayer(null); setAppMode("sim"); }} style={{
        width: "100%", marginTop: 20, padding: 14, borderRadius: 12, border: "1px solid var(--border)",
        background: "transparent", color: "var(--text-2)", cursor: "pointer", fontSize: 13, fontWeight: 600,
      }}>게스트로 시작 (저장 없이 시뮬레이션만)</button>
    </div>
  );

  // ── 플레이어 게임 목록 화면 ──
  const renderPlayerGames = () => (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "32px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 900, color: "var(--text-1)", margin: 0 }}>{currentPlayer?.name}</h2>
          <span style={{ fontSize: 11, color: "#3A6EA5", fontWeight: 700 }}>#{currentPlayer?.id}</span>
        </div>
        <button onClick={() => setAppMode("players")} style={{
          padding: "6px 14px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 11,
        }}>← 플레이어 목록</button>
      </div>

      {/* 새 게임 시작 */}
      <button onClick={startNewGame} style={{
        width: "100%", padding: 16, borderRadius: 14, border: "none", cursor: "pointer", marginBottom: 20,
        background: "linear-gradient(135deg, #2E7D63, #3A6EA5)", color: "#fff", fontSize: 16, fontWeight: 800,
      }}><Doodle name="dice" size={13} /> 새 게임 시작</button>

      {/* 게임 이력 */}
      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-3)", marginBottom: 10 }}><Doodle name="chart-bars" size={13} /> 게임 이력 ({playerGames.length}개)</div>
      {playerGames.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {playerGames.map(g => (
            <div key={g.key} style={{ padding: "14px 16px", borderRadius: 12, background: "var(--surface)", border: `1px solid ${viewingGame?.key === g.key ? "#3A6EA550" : "var(--border)"}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)" }}>CashFlow {g.version}</span>
                  <span style={{ fontSize: 10, color: "var(--text-2)", marginLeft: 6 }}>{g.job} · {g.turnCount || g.turns}턴</span>
                  <div style={{ fontSize: 10, color: "var(--text-3b)", marginTop: 2 }}>{g.date} {g.time || ""}</div>
                  {g.cash != null && <div style={{ fontSize: 10, color: "#8C6412" }}>현금 ${fmtNum(g.cash)} · CF ${fmtNum(g.totalCF)}/월</div>}
                  {g.debrief?.analysis && <span style={{ fontSize: 9, color: "#3F7C61" }}><Doodle name="check-simple" size={9} /> 디브리핑 완료</span>}
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button onClick={() => setViewingGame(viewingGame?.key === g.key ? null : g)} style={{
                    padding: "6px 10px", borderRadius: 6, border: "1px solid #3A6EA530", background: "#3A6EA510", color: "#4A76A0", fontSize: 10, cursor: "pointer",
                  }}>{viewingGame?.key === g.key ? "닫기" : "상세"}</button>
                  <button onClick={() => deleteGame(g.key, currentPlayer?.id)} style={{
                    padding: "6px 8px", borderRadius: 6, border: "1px solid #C0392B30", background: "#C0392B10", color: "#B4574A", fontSize: 10, cursor: "pointer",
                  }}>삭제</button>
                </div>
              </div>

              {/* 게임 상세 보기 */}
              {viewingGame?.key === g.key && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  {/* 턴 기록 */}
                  {g.turnLog && (
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#4A76A0", marginBottom: 4 }}>턴 기록 ({g.turnLog.length})</div>
                      <div style={{ maxHeight: 200, overflow: "auto" }}>
                        {g.turnLog.map((t, ti) => (
                          <div key={ti} style={{ fontSize: 9, color: "var(--text-3)", padding: "2px 0", borderBottom: "1px solid var(--surface-2)" }}>
                            T{t.turn} {t.card?.sub || t.cellType} {t.action ? `[${t.action}]` : ""} {t.transaction || ""} {t.cashSnapshot != null ? `$${fmtNum(t.cashSnapshot)}` : ""}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* 자산 */}
                  {g.assets && g.assets.length > 0 && (
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#3F7C61", marginBottom: 4 }}>보유 자산</div>
                      {g.assets.map((a, ai) => (
                        <div key={ai} style={{ fontSize: 9, color: "var(--text-3)" }}>{a.name} ({a.type}) {a.cf ? `CF $${a.cf}` : ""} {a.shares ? `${a.shares}주` : ""}</div>
                      ))}
                    </div>
                  )}
                  {/* 디브리핑 */}
                  {g.debrief?.analysis && (
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "#8C6412", marginBottom: 4 }}>디브리핑</div>
                      {(g.debrief.analysis.lessons || []).map((l, li) => (
                        <div key={li} style={{ fontSize: 9, color: "var(--text-3)" }}>{li+1}. {l}</div>
                      ))}
                      {g.debrief.feedback && (
                        <div style={{ fontSize: 9, color: "var(--text-3)", marginTop: 4, padding: "4px 8px", background: "#2E7D6308", borderRadius: 4 }}>
                          {g.debrief.feedback.substring(0, 300)}{g.debrief.feedback.length > 300 ? "..." : ""}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 유료 리포트 받기 — simText가 있으면 언제든 가능 */}
                  {g.simText && (
                    <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 8, background: "linear-gradient(135deg, #3A6EA508, #B87A1408)", border: "1px solid #3A6EA520" }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-3)", marginBottom: 6 }}><Doodle name="memo" size={10} /> AI 코칭 리포트 받기</div>
                      <PaidReportButtons
                        game={g}
                        onUpdated={(updated) => {
                          setPlayerGames(prev => prev.map(x => x.key === updated.key ? updated : x));
                          setViewingGame(updated);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ textAlign: "center", padding: "30px", color: "var(--text-3b)", fontSize: 13 }}>아직 게임 기록이 없습니다</div>
      )}
    </div>
  );

  // 현재 게임 세션 ID (후기 버튼 중복 방지용)
  const [currentSessionId, setCurrentSessionId] = useState(null);

  const run = () => {
    const r = simulate(turns, version);
    setResults(r);
    setExpandedTurn(null);
    // 시뮬레이션마다 새 세션 ID 부여
    setCurrentSessionId(`sim-${Date.now()}`);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const deck = DECKS[version];

  const summary = useMemo(() => {
    if (!results) return null;
    const s = { deal1: 0, deal2: 0, market: 0, otherMarket: 0, doodad: 0, payday: 0, charity: 0, baby: 0, downsized: 0 };
    for (const r of results) {
      if (r.dealType === deck.deal1Name) s.deal1++;
      else if (r.dealType === deck.deal2Name) s.deal2++;
      else if (r.dealType === "MARKET") s.market++;
      else if (r.dealType === "타인MARKET") s.otherMarket++;
      else if (r.dealType === "DOODAD") s.doodad++;
      const ct = r.cell?.type;
      if (ct === "PAYDAY") s.payday++;
      else if (ct === "CHARITY") s.charity++;
      else if (ct === "BABY") s.baby++;
      else if (ct === "DOWNSIZED") s.downsized++;
    }
    return s;
  }, [results, deck]);

  // ─── 인증 게이트 (Phase A) ───
  if (authLoading) {
    return <DiceSpinner fullScreen size="lg" message="로딩 중..." />;
  }

  // 로그인 안 됨 + 게스트 모드 아님 → 로그인 화면
  if (!authUser && !isGuest) {
    return (
      <>
        {(recoveryMode || recoveryLinkError) && (
          <PasswordRecoveryModal
            initialError={recoveryLinkError}
            onDone={async () => {
              setRecoveryMode(false);
              setRecoveryLinkError("");
              try {
                const u = await getCurrentUser();
                if (u) setAuthUser(u);
              } catch { /* 구독이 처리 */ }
            }}
          />
        )}
        <AuthScreen
          onGuestMode={() => setIsGuest(true)}
          onAuthSuccess={() => { /* 구독 콜백이 처리함 */ }}
        />
      </>
    );
  }

  return (
    <div style={{ minHeight: "100vh", color: "var(--text-body)" }}>

      {/* ═══ 비밀번호 재설정 모달 (메일 링크 복귀 시) ═══ */}
      {(recoveryMode || recoveryLinkError) && (
        <PasswordRecoveryModal
          initialError={recoveryLinkError}
          onDone={() => {
            setRecoveryMode(false);
            setRecoveryLinkError("");
          }}
        />
      )}

      {/* 인앱 브라우저 경고 배너 — 데이터 손실 방지 */}
      {/* 카카오톡/페이스북/인스타 등 인앱 브라우저는 localStorage가 휘발될 수 있고
         세션 유지가 불안정해서 1~2시간 진행한 게임이 사라지는 경우가 있음 */}
      <InAppBrowserWarning />

      {/* ═══ 디브리핑 분석 완료 알림 (다른 화면에 있어도 보임) ═══ */}
      <DebriefJobBanner
        onOpen={() => {
          // 플레이 화면이 살아 있으면 그 자리에서 결과로 이동,
          // 아니면(다른 탭에 다녀와 게임 화면이 닫힌 경우) 프로필의 저장된 게임에서 보게 한다
          const livePlay = typeof window !== "undefined" && !!window.__cf_play_job__;
          if (livePlay) {
            setAppMode("play");
            setTimeout(scrollToDebrief, 150);
          } else {
            setAppMode("profile");
          }
        }}
      />

      {/* ═══ 게이트 비밀번호 팝업 (Phase B) ═══ */}
      {gateDialog && (
        <GatePasswordDialog
          gateType={gateDialog}
          onSuccess={handleGateSuccess}
          onCancel={handleGateCancel}
        />
      )}

      {/* ═══ 티어 승급 축하 모달 (Phase B Day 2) ═══ */}
      {tierUpModal && (
        <TierUpModal
          tierUp={tierUpModal}
          onClose={() => setTierUpModal(null)}
        />
      )}

      {/* ═══ 상단 사용자 바 (Phase A) ═══ */}
      <div className="cf-topbar">
        <div className="cf-topbar__inner">
        <div className="cf-topbar__user">
          {authUser ? (
            <>
              <span className="cf-topbar__name" title={getDisplayName(authUser)}>
                {getDisplayName(authUser)}
              </span>
              <TierBadge playCount={userTotalPlays} size="sm" showName={true} />
              {userCredential && <CoachBadge credential={userCredential} size="sm" showName={true} />}
            </>
          ) : (
            <span style={{ fontSize: 12, color: "var(--text-3)" }}>
               <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Doodle name="dice" size={13} tone="#98a1ab" /> 게스트 모드 (기록 저장 안 됨)</span>
            </span>
          )}
        </div>
        {authUser ? (
          <div className="cf-topbar__actions">
            {userIsAdmin && (
              <button
                onClick={() => setAppMode(appMode === "admin" ? "sim" : "admin")}
                title={appMode === "admin" ? "관리자 패널 닫기" : "관리자 패널 열기"}
                aria-pressed={appMode === "admin"}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: `1px solid ${appMode === "admin" ? "#9E4436" : "#B87A1455"}`,
                  background: appMode === "admin" ? "#9E4436" : "#F4E7C9",
                  color: appMode === "admin" ? "#FFF6E6" : "#7A5510",
                  fontSize: 11,
                  fontWeight: 800,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                }}
              >
                <Doodle name="key" size={11} tone={appMode === "admin" ? "#FFF6E6" : "#7A5510"} />
                {appMode === "admin" ? "관리자" : "ADMIN"}
              </button>
            )}
            <button
              onClick={handleSignOut}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "transparent",
                color: "var(--text-3)",
                fontSize: 11,
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              로그아웃
            </button>
          </div>
        ) : (
          <button
            onClick={() => setIsGuest(false)}
            style={{
              padding: "4px 10px",
              borderRadius: 6,
              border: "1px solid #B87A14",
              background: "#B87A1420",
              color: "#B87A14",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            로그인
          </button>
        )}
        </div>
      </div>

      {/* ═══ 프로필 탭 (Phase B Day 2 후반) ═══ */}
      {/* 로그인된 유저는 항상 마운트: 탭 전환 시 state/진행중 요청 보존 */}
      {authUser && (
        <div style={{ display: appMode === "profile" ? "block" : "none" }}>
          <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 0 16px" }}>
            <button onClick={() => setAppMode("sim")} style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-3)",
              fontSize: 11,
              cursor: "pointer",
            }}>
              ← 홈으로
            </button>
          </div>
          <ProfileTab authUser={authUser} />
        </div>
      )}

      {/* ═══ (deprecated) 플레이어 게임 목록 화면 — 직접 접근 불가 ═══ */}
      {appMode === "playerGames" && renderPlayerGames()}

      {/* ═══ 내 이력 탭 (Phase B Day 2) ═══ */}
      {appMode === "history" && (
        <div>
          <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 0 16px" }}>
            <button onClick={() => setAppMode("sim")} style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-3)",
              fontSize: 11,
              cursor: "pointer",
            }}>
              ← 홈으로
            </button>
          </div>
          <MyHistoryTab authUser={authUser} />
        </div>
      )}

      {/* ═══ 랭킹 탭 (Phase B Day 2) ═══ */}
      {appMode === "ranking" && (
        <div>
          <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 0 16px" }}>
            <button onClick={() => setAppMode("sim")} style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-3)",
              fontSize: 11,
              cursor: "pointer",
            }}>
              ← 홈으로
            </button>
          </div>
          <RankingTab authUser={authUser} />
        </div>
      )}

      {/* ═══ Admin 패널 (Phase B Day 2) ═══ */}
      {appMode === "admin" && userIsAdmin && (
        <div>
          <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 0 16px" }}>
            <button onClick={() => setAppMode("sim")} style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-3)",
              fontSize: 11,
              cursor: "pointer",
            }}>
              ← 홈으로
            </button>
          </div>
          <AdminPanel authUser={authUser} userIsAdmin={userIsAdmin} />
        </div>
      )}

      {/* ═══ 시뮬레이션 / 플레이 모드 ═══ */}
      {(appMode === "sim" || appMode === "play") && (
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px 40px" }}>
        {/* Header */}
        <div className="cf-home-hero">
          <div className="cf-home-hero__text">
            <span className="cf-eyebrow">COACHING SIMULATOR</span>
            <h1 className="cf-h1" style={{ marginTop: 12 }}>
              캐쉬플로우 {version}
            </h1>
            <p style={{ fontSize: 12.5, color: "var(--text-2)", marginTop: 8, lineHeight: 1.65 }}>
              24칸 쥐경주{userIsAdmin ? ` · ${deck.total}장 카드` : null}
              <br />내 선택이 현금흐름을 바꿉니다
            </p>
            {currentPlayer && (
              <div style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "#fff", border: "1px solid var(--border)" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "#33587F" }}><Doodle name="user" size={11} /> {currentPlayer.name}</span>
                <span style={{ fontSize: 9, color: "#4A76A0" }}>#{currentPlayer.id}</span>
              </div>
            )}
          </div>
          <div className="cf-home-hero__art">
            <Illustration src="/illustrations/dice-cashflow.webp" className="cf-illust--fade" alt="주사위와 동전이 흘러 새싹으로 자라는 현금흐름" />
          </div>
        </div>

        {/* 버전 선택 */}
        <div style={{ display: "flex", gap: 10, marginBottom: 24, justifyContent: "center" }}>
          {Object.entries(DECKS).map(([key, d]) => (
            <button
              key={key}
              onClick={() => {
                if (key === "202") {
                  alert(" 캐쉬플로우 202 모드는 아직 준비중입니다.\n\n조금만 기다려주세요!");
                  return;
                }
                setVersion(key);
                setResults(null);
              }}
              style={{
                flex: 1, maxWidth: 200, padding: "14px 20px", borderRadius: 14,
                border: version === key ? `2px solid ${d.color}` : "2px solid var(--border)",
                background: version === key ? d.color + "18" : "var(--surface)",
                cursor: "pointer", transition: "all 0.2s",
              }}
            >
              <div style={{ fontSize: 22, fontWeight: 900, color: version === key ? d.color : "var(--text-3b)" }}>
                {d.label}
              </div>
              <div style={{ fontSize: 11, color: version === key ? d.color : "var(--text-3b)", fontWeight: 600, marginTop: 4 }}>
                {userIsAdmin ? `${d.total}장` : ""}
              </div>
            </button>
          ))}
        </div>

        {/* 1줄: 시뮬레이션 / 플레이 / 대회 / 플레이어 — 시뮬 모드에서만 표시 (플레이 중엔 방해 금지) */}
        {appMode === "sim" && (
        <div className="cf-tabs">
          <button onClick={() => { setAppMode("sim"); setIsContestMode(false); }}
            className="cf-tab" data-accent="blue" data-active={appMode === "sim"} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name="dice" size={14} tone={appMode === "sim" ? "#33587F" : "#8b95a0"} /> 시뮬</button>
          <button onClick={() => { if (guardAuth("play")) { setAppMode("play"); setIsContestMode(false); } }}
            className="cf-tab" data-accent="green" data-active={appMode === "play" && !isContestMode}
            style={{ opacity: isGuest ? 0.55 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name="user" size={14} tone={appMode === "play" && !isContestMode ? "#2E6F5E" : "#8b95a0"} /> 플레이{isGuest ? <Doodle name="lock" size={11} tone="#98a1ab" /> : null}</button>
          <button onClick={async () => {
            if (!guardAuth("play")) return;
            const ok = await requireGate("contest");
            if (ok) {
              setAppMode("play");
              setIsContestMode(true);
            }
          }}
            className="cf-tab" data-accent="red" data-active={appMode === "play" && isContestMode}
            style={{ opacity: isGuest ? 0.55 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name="trophy" size={14} tone={appMode === "play" && isContestMode ? "#9E4436" : "#8b95a0"} /> 대회{isGuest || (!contestUnlocked && !userIsAdmin) ? <Doodle name="lock" size={11} tone="#98a1ab" /> : null}</button>
          <button onClick={() => { if (guardAuth("play")) setAppMode("profile"); }}
            className="cf-tab" data-accent="gold" data-active={appMode === "profile"}
            style={{ opacity: isGuest ? 0.55 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name="user" size={14} tone={appMode === "profile" ? "#8a6212" : "#8b95a0"} /> 프로필{isGuest ? <Doodle name="lock" size={11} tone="#98a1ab" /> : null}</button>
        </div>
        )}

        {/* 2줄: 랭킹만 표시 — 시뮬 모드에서만 (내이력은 프로필로 통합, Admin은 헤더로 이동) */}
        {appMode === "sim" && (
        <div className="cf-tabs" style={{ marginBottom: 24 }}>
          <button onClick={() => { setAppMode("ranking"); }}
            className="cf-tab" data-accent="gold" data-active={appMode === "ranking"} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Doodle name="medal" size={14} tone={appMode === "ranking" ? "#8a6212" : "#8b95a0"} /> 랭킹</button>
        </div>
        )}

        {/* 플레이 모드: 홈으로 돌아가는 버튼 (최소 UI) */}
        {appMode === "play" && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <button onClick={() => { setAppMode("sim"); setIsContestMode(false); }} style={{
              padding: "8px 14px", borderRadius: 8, border: "1px solid var(--border)",
              background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 600, cursor: "pointer",
            }}>← 홈으로</button>
            <span style={{ fontSize: 11, color: "var(--text-2)" }}>
              {isContestMode ? " 대회 모드" : " 플레이 모드"}
            </span>
          </div>
        )}

        {/* ═══ 대회 모드 배너 (Phase B) ═══ */}
        {appMode === "play" && isContestMode && (
          <div style={{
            marginBottom: 16,
            padding: 12,
            borderRadius: 10,
            background: "linear-gradient(135deg, #9E4436, #AD3427)",
            border: "1px solid #C25A4E",
            textAlign: "center",
            color: "#fff",
          }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, marginBottom: 2 }}>
               CONTEST MODE
            </div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              대회 진행 중 · 기록이 랭킹에 반영됩니다
            </div>
          </div>
        )}

        {/* ═══ 플레이 모드 (항상 렌더링, 숨김 처리로 상태 보존) ═══ */}
        <div style={{ display: appMode === "play" ? "block" : "none" }}>
          <PlayMode version={version} currentPlayer={currentPlayer} 
            authUser={authUser}
            isAdmin={userIsAdmin}
            isContestMode={isContestMode}
            onReviewPrompt={openReviewForm}
            reviewClickedSessions={reviewClickedSessions}
            onSaveGame={async (gameData) => {
            try {
              // 🔑 한 플레이 세션 = 한 기록.
              //    예전에는 호출마다 Date.now()를 새 키로 써서, 자동저장과 "게임 저장"이
              //    한 판을 2건으로 저장했다. 이제 세션 시작 시각(playSessionId)을 키로
              //    고정해 같은 판은 같은 키로 upsert 된다.
              const ts = resolveSessionSaveTs(gameData?.playSessionId);
              
              // 🆕 (2025-05) 1~2시간 세션 후 저장 실패 대응:
              // 콘솔 진단: getSession이 5초 타임아웃 11번 반복 → Supabase 클라이언트 데드락
              // 해결: getSessionSafe(2초 타임아웃) + refreshSessionSafe(중복 갱신 방지)
              try {
                const session = await getSessionSafe(2000);
                if (session?.expires_at) {
                  const remainMs = session.expires_at * 1000 - Date.now();
                  if (remainMs < 5 * 60 * 1000) {
                    console.log(`[onSaveGame] ⏰ 세션 만료 임박 (${Math.round(remainMs / 60000)}분) → refreshSessionSafe`);
                    const refreshed = await refreshSessionSafe(5000);
                    if (refreshed) {
                      console.log("[onSaveGame] ✅ 세션 갱신 완료, 새 만료:", new Date(refreshed.expires_at * 1000).toLocaleTimeString());
                    } else {
                      console.warn("[onSaveGame] ⚠️ 세션 갱신 실패 → localStorage 폴백 예정");
                    }
                  }
                } else {
                  console.warn("[onSaveGame] ⚠️ 세션 정보 없음 (또는 getSession 타임아웃) → localStorage 폴백");
                }
              } catch (sessionErr) {
                console.warn("[onSaveGame] 세션 검증 중 에러 (저장은 계속 진행):", sessionErr.message);
              }
              
              // 플레이어 있으면 사용, 없으면 "solo" 사용 (user_id 기반으로 저장)
              const playerId = currentPlayer?.id || "solo";
              // 🆕 닉네임 우선순위: currentPlayer.name > user_metadata.nickname > 이메일 username > "플레이어"
              const playerName = currentPlayer?.name
                || authUser?.user_metadata?.nickname
                || (authUser?.email ? authUser.email.split("@")[0] : null)
                || "플레이어";
              const key = `game:${playerId}:${ts}`;

              // 🔎 같은 세션의 기존 기록(자동저장본)이 있으면 그 위에 덮어쓴다.
              //    · 디브리핑(총평·티어별 피드백)이 지워지지 않게 합친다
              //    · 최초 저장일 때만 플레이 횟수를 +1 한다
              let existingPayload = null;
              let isFirstSave = true;
              try {
                if (typeof localStorage !== "undefined") {
                  const raw = localStorage.getItem(key);
                  if (raw) {
                    existingPayload = JSON.parse(raw);
                    isFirstSave = false;
                  }
                }
              } catch (e) {
                console.warn("[onSaveGame] 기존 기록 확인 실패 (신규 저장으로 진행):", e?.message);
              }

              // 🆕 저장자 정보 로그 — 누가 / 언제 / 어떤 세션으로 저장했는지
              const saveLog = {
                savedByUserId: authUser?.id || null,
                savedByEmail: authUser?.email || null,
                savedByNickname: authUser?.user_metadata?.nickname || null,
                savedAt: new Date().toISOString(),
                savedAtTs: ts,
                clientUrl: typeof window !== "undefined" ? window.location.hostname : null,
                userAgent: typeof navigator !== "undefined" ? (navigator.userAgent || "").substring(0, 200) : null,
              };
              console.log("[onSaveGame] 📝 저장자 로그:", saveLog);

              // 🔍 디버그: gameData 구조 확인 (turnLog 유실 감지)
              console.log(`[onSaveGame] 📊 payload 검증: turnLog=${Array.isArray(gameData.turnLog) ? gameData.turnLog.length + "개" : "❌ 배열 아님"}, turnCount=${gameData.turnCount}, assets=${(gameData.assets || []).length}개, job="${gameData.job}"`);
              if (Array.isArray(gameData.turnLog) && gameData.turnLog.length > 0) {
                console.log(`[onSaveGame] 📊 첫 턴 sample:`, JSON.stringify(gameData.turnLog[0]).substring(0, 150));
              } else if (gameData.turnCount > 0) {
                console.warn(`[onSaveGame] ⚠️ turnCount=${gameData.turnCount}인데 turnLog가 비어있음! (저장 시 데이터 유실)`);
              }

              const payload = JSON.stringify({
                ...gameData,
                ts,
                playerId,
                playerName,
                // 🔒 보안 필드: 최상위에 user_id 명시 (본인 검증용)
                // MyHistoryTab에서 다른 사용자 데이터 섞임 방지에 사용
                user_id: authUser?.id || null,
                saveLog, // payload 안에 저장자 정보 심음
                // 🔐 디브리핑은 한 번 저장되면 같은 세션의 재저장에서도 살아남는다
                debriefData: mergeDebriefData(existingPayload?.debriefData || null, gameData?.debriefData || null),
                saveHistory: [ // 수정 이력 배열 (추후 Admin 수정 시에도 append 가능)
                  ...(Array.isArray(existingPayload?.saveHistory) ? existingPayload.saveHistory : []),
                  { ...saveLog, action: isFirstSave ? "create" : "update" },
                ].slice(-50),
              });

              // 🛡️ 즉시 localStorage에 먼저 저장 (데이터 유실 방지)
              // 이러면 Supabase storage가 실패해도 최소한 로컬에는 남음
              try {
                localStorage.setItem(key, payload);
                console.log("[onSaveGame] localStorage 저장 완료 (1차 안전망)");
              } catch (e) {
                console.warn("[onSaveGame] localStorage 저장 실패:", e);
              }

              if (!window.storage || typeof window.storage.set !== "function") {
                console.error("[onSaveGame] window.storage가 없거나 set 함수가 없음 → localStorage만 저장");
                // 그래도 사용자에게는 저장 성공 알림 (localStorage에 저장됨)
                return { key, localOnly: true };
              }

              // 🛡️ 타임아웃 보호 (8초)
              // storage v4가 자체 6초 타임아웃을 가지므로 클라이언트는 8초로 충분
              // 실패해도 storage v4가 _localOnly 응답으로 부분 성공을 알려줌
              const SAVE_TIMEOUT_MS = 8000;
              console.log(`[onSaveGame] 🔄 storage.set 호출 (timeout ${SAVE_TIMEOUT_MS/1000}초)...`);
              const saveStartTime = Date.now();
              const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`저장 타임아웃 (${SAVE_TIMEOUT_MS/1000}초)`)), SAVE_TIMEOUT_MS)
              );

              let result;
              try {
                result = await Promise.race([
                  window.storage.set(key, payload),
                  timeoutPromise,
                ]);
                const elapsed = Date.now() - saveStartTime;

                // storage v4: _localOnly 응답이면 Supabase는 실패했지만 localStorage는 성공
                if (result && result._localOnly) {
                  console.warn(`[onSaveGame] ⚠️ Supabase 실패, localStorage만 저장 (${elapsed}ms): ${result._reason || "unknown"}`);
                  // 🆕 미저장 게임 큐에 추가 (다음 진입 시 자동 재시도)
                  try {
                    const queueKey = "cashflow:pendingSyncQueue";
                    const existing = JSON.parse(localStorage.getItem(queueKey) || "[]");
                    if (!existing.includes(key)) {
                      existing.push(key);
                      localStorage.setItem(queueKey, JSON.stringify(existing));
                      console.log(`[onSaveGame] 📋 미저장 큐 추가: ${key} (큐 크기: ${existing.length})`);
                    }
                  } catch (queueErr) {
                    console.warn("[onSaveGame] 미저장 큐 기록 실패:", queueErr.message);
                  }
                  return { key, localOnly: true, error: result._reason };
                }

                if (result) {
                  console.log(`[onSaveGame] ✅ Supabase 저장 완료 (${elapsed}ms)`);
                  // 🆕 저장 성공 시 미저장 큐에서 제거
                  try {
                    const queueKey = "cashflow:pendingSyncQueue";
                    const existing = JSON.parse(localStorage.getItem(queueKey) || "[]");
                    const idx = existing.indexOf(key);
                    if (idx >= 0) {
                      existing.splice(idx, 1);
                      localStorage.setItem(queueKey, JSON.stringify(existing));
                      console.log(`[onSaveGame] 📋 미저장 큐에서 제거: ${key} (남은: ${existing.length})`);
                    }
                  } catch {}
                }
              } catch (storageErr) {
                const elapsed = Date.now() - saveStartTime;
                console.error(`[onSaveGame] ❌ storage.set 타임아웃 (${elapsed}ms):`, storageErr.message);
                console.warn("[onSaveGame] ℹ️ localStorage에는 1차 저장됨 (위 '1차 안전망' 로그 참조). 프로필 탭에서 '🔄 서버에 동기화' 버튼으로 재시도 가능");
                // 🆕 타임아웃도 미저장 큐 추가
                try {
                  const queueKey = "cashflow:pendingSyncQueue";
                  const existing = JSON.parse(localStorage.getItem(queueKey) || "[]");
                  if (!existing.includes(key)) {
                    existing.push(key);
                    localStorage.setItem(queueKey, JSON.stringify(existing));
                    console.log(`[onSaveGame] 📋 미저장 큐 추가 (타임아웃): ${key}`);
                  }
                } catch {}
                return { key, localOnly: true, error: storageErr.message };
              }

              // 저장 실패 시 (storage.js v3에서 null 반환)
              if (!result) {
                console.warn("[onSaveGame] storage.set null 반환 → localStorage 폴백");
                return { key, localOnly: true };
              }

              if (currentPlayer && players[currentPlayer.id] && isFirstSave) {
                const updated = { ...players, [currentPlayer.id]: { ...players[currentPlayer.id], gamesPlayed: (players[currentPlayer.id].gamesPlayed || 0) + 1 } };
                savePlayers(updated);
              }
              // Phase B Day 2: 게임 저장 후 승급 체크 + 티어 재조회
              setTimeout(() => {
                checkTierUpAfterGame();
                loadUserStats();  // 프로필 탭 통계도 즉시 반영
              }, 1000);
              
              return result;
            } catch (e) {
              console.error("게임 저장 실패:", e);
              return null;
            }
          }} />
        </div>

        {/* ═══ 시뮬레이션 모드 ═══ */}
        {appMode === "sim" && (<>

        {/* 24칸 게임판 미니맵 */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 4, marginBottom: 28, padding: 12, background: "var(--surface)", borderRadius: 16, border: "1px solid var(--border)" }}>
          {BOARD.map(cell => {
            const cc = CELL_COLORS[cell.type];
            const highlighted = results && results.some(r => r.pos === cell.pos);
            return (
              <div key={cell.pos} style={{
                background: highlighted ? cc.bg : "var(--surface-2)",
                border: `1.5px solid ${highlighted ? cc.border : "var(--border)"}`,
                borderRadius: 8, padding: "6px 2px", textAlign: "center",
                opacity: highlighted ? 1 : 0.4, transition: "all 0.3s",
              }}>
                <div style={{ display: "flex", justifyContent: "center" }}><CellDoodle type={cell.type} size={15} /></div>
                <div style={{ fontSize: 8, color: cc.text, fontWeight: 700, marginTop: 2 }}>{cell.pos}</div>
              </div>
            );
          })}
        </div>

        {/* 턴 입력 */}
        <div style={{ display: "flex", gap: 12, marginBottom: 32, alignItems: "stretch" }}>
          <div style={{ flex: 1 }}>
            <label style={{ fontSize: 11, color: "var(--text-2)", fontWeight: 700, display: "block", marginBottom: 6 }}>시뮬레이션 턴 수</label>
            <input
              type="number" min={1} max={100} value={turns}
              onChange={e => setTurns(Math.max(1, Math.min(100, +e.target.value)))}
              style={{
                width: "100%", padding: "10px 16px", borderRadius: 12, border: "1px solid var(--border)",
                background: "var(--surface-2)", color: "var(--text-1)", fontSize: 18, fontWeight: 800,
                textAlign: "center", boxSizing: "border-box", outline: "none",
              }}
            />
            <div style={{ display: "flex", gap: 5, marginTop: 6 }}>
              {[10, 20, 30, 40].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTurns(n)}
                  style={{
                    flex: 1, padding: "6px 0", borderRadius: 8, cursor: "pointer",
                    border: turns === n ? "1.5px solid #2E6F5E" : "1px solid var(--border)",
                    background: turns === n ? "#E8F1EC" : "var(--surface-2)",
                    color: turns === n ? "#2E6F5E" : "var(--text-3)",
                    fontSize: 11, fontWeight: 800,
                  }}
                >
                  {n}턴
                </button>
              ))}
            </div>
          </div>
          <button onClick={run} className="cf-cta" style={{
            padding: "14px 26px",
            fontSize: 15.5, fontWeight: 800, letterSpacing: 0.5, whiteSpace: "nowrap",
            alignSelf: "flex-end",
            display: "inline-flex", alignItems: "center", gap: 8,
          }}>
            <Doodle name="dice" size={20} tone="#FFFFFF" />
            {version} 시작
          </button>
        </div>

        {/* 결과 요약 */}
        {results && summary && (
          <div ref={resultRef}>
            <div style={{
              display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 24,
              padding: 16, background: "var(--surface)", borderRadius: 16, border: "1px solid var(--border)",
            }}>
              {[
                { label: deck.deal1Name, val: summary.deal1, color: "#2E7D63" },
                { label: deck.deal2Name, val: summary.deal2, color: "#3A6EA5" },
                { label: "MARKET", val: summary.market, color: "#6B5AA6" },
                { label: "타인MKT", val: summary.otherMarket, color: "#7361A8" },
                { label: "DOODAD", val: summary.doodad, color: "#B87A14" },
                { label: "월급", val: summary.payday, color: "#2E7D63" },
                { label: "기부", val: summary.charity, color: "#7C5AA6" },
                { label: "베이비", val: summary.baby, color: "#B44C7B" },
                { label: "다운사이즈", val: summary.downsized, color: "#C0392B" },
              ].map(s => (
                <div key={s.label} style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 22, fontWeight: 900, color: s.color }}>{s.val}</div>
                  <div style={{ fontSize: 9, color: "var(--text-2)", fontWeight: 700, marginTop: 2 }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* 턴별 결과 */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {results.map((r, i) => {
                const isOther = r.isOtherMarket;
                const cc = CELL_COLORS[r.cell.type] || CELL_COLORS.MARKET;
                const isExpanded = expandedTurn === i;
                return (
                  <div
                    key={i}
                    onClick={() => setExpandedTurn(isExpanded ? null : i)}
                    style={{
                      background: isOther ? "#3b076415" : cc.bg, border: `1.5px solid ${isOther ? "#6B5AA640" : cc.border + "40"}`,
                      borderRadius: 14, padding: isOther ? "10px 16px" : "14px 16px", cursor: "pointer",
                      transition: "all 0.2s",
                    }}
                  >
                    {/* 헤더 */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{
                          background: isOther ? "#6B5AA630" : cc.border + "30", color: isOther ? "#7E6FB0" : cc.text, borderRadius: 8,
                          padding: "4px 10px", fontSize: 12, fontWeight: 800,
                        }}>
                          {isOther ? `T${r.turn}` : `T${r.turn}`}
                        </span>
                        <span style={{ display: "inline-flex" }}>{isOther ? <Doodle name="users" size={16} tone="#7E6FB0" /> : <CellDoodle type={r.cell.type} size={19} />}</span>
                        <span style={{ fontSize: isOther ? 12 : 14, fontWeight: 700, color: isOther ? "#7361A8" : cc.text }}>{isOther ? "타인 마켓카드" : r.cell.label}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        {!isOther && <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 12, color: "var(--text-2)" }}>
                          <Doodle name="dice" size={13} tone="#8b95a0" /> {r.dice.join("+")}={r.total} → 칸{r.pos}
                        </span>}
                        {r.dealType && (
                          <span style={{
                            background: r.dealType === deck.deal1Name ? "#2E7D63" : r.dealType === deck.deal2Name ? "#3A6EA5" : r.dealType === "MARKET" || r.dealType === "타인MARKET" ? "#6B5AA6" : "#B87A14",
                            color: "#fff", borderRadius: 6, padding: "2px 8px", fontSize: 9, fontWeight: 800,
                          }}>
                            {r.dealType === "타인MARKET" ? "타인MARKET" : r.dealType}
                          </span>
                        )}
                        {/* 구매/판매 뱃지 */}
                        {r.bought && <span style={{ background: "#2E7D6330", color: "#3F7C61", borderRadius: 6, padding: "2px 8px", fontSize: 9, fontWeight: 800 }}>구매</span>}
                        {r.sold === true && <span style={{ background: "#B87A1430", color: "#8C6412", borderRadius: 6, padding: "2px 8px", fontSize: 9, fontWeight: 800 }}>판매</span>}
                        {r.sold === false && r.dealType && (r.dealType === "MARKET" || r.dealType === "타인MARKET") && <span style={{ background: "var(--border)", color: "var(--text-2)", borderRadius: 6, padding: "2px 8px", fontSize: 9, fontWeight: 800 }}>해당없음</span>}
                      </div>
                    </div>

                    {/* 카드 내용 */}
                    {r.card && (
                      <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${cc.border}25` }}>
                        {r.card.sub && (
                          <div style={{ fontSize: 11, color: cc.border, fontWeight: 700, marginBottom: 4 }}>
                            {r.card.sub} {r.card.price || ""} {r.card.sell ? `매각: ${r.card.sell}` : ""} {r.card.amount || ""}
                          </div>
                        )}
                        {r.card.special && (
                          <span style={{ background: "#C0392B", color: "#fff", padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700, marginBottom: 6, display: "inline-block" }}>
                             {r.card.special}
                          </span>
                        )}
                        <p style={{ fontSize: 13, lineHeight: 1.6, color: cc.text, margin: "6px 0 0", opacity: 0.9 }}>
                          {storyOnlyText(r.card)}
                        </p>
                        {isExpanded && (r.card.cf || r.card.roi || r.card.down || r.card.condition) && (
                          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                            {r.card.cf && <span style={{ background: "#ffffff10", padding: "4px 10px", borderRadius: 6, fontSize: 11, color: r.card.cf.includes("-") ? "#B4574A" : "#3F7C61" }}>CF: {r.card.cf}</span>}
                            {r.card.roi && <span style={{ background: "#ffffff10", padding: "4px 10px", borderRadius: 6, fontSize: 11, color: "#4A76A0" }}>ROI: {r.card.roi}</span>}
                            {r.card.down && <span style={{ background: "#ffffff10", padding: "4px 10px", borderRadius: 6, fontSize: 11, color: "#8C6412" }}>착수금: {r.card.down}</span>}
                            {r.card.condition && <span style={{ background: "#ffffff10", padding: "4px 10px", borderRadius: 6, fontSize: 11, color: "#B06C91" }}>{r.card.condition}</span>}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 특수 칸 메시지 */}
                    {r.cell.type === "PAYDAY" && (
                      <div style={{ marginTop: 8, fontSize: 13, color: "#3F7C61", fontWeight: 700 }}>
                         월급날! 월급을 받으세요.
                      </div>
                    )}
                    {r.cell.type === "CHARITY" && (
                      <div style={{ marginTop: 8, fontSize: 13, color: "#8C6FA8", fontWeight: 700 }}>
                         기부 칸! 기부하면 다음 3턴 동안 주사위 2개 사용 가능.
                      </div>
                    )}
                    {r.cell.type === "BABY" && (
                      <div style={{ marginTop: 8, fontSize: 13, color: "#B06C91", fontWeight: 700 }}>
                         아기가 태어났습니다! 양육비가 총지출에 추가됩니다.
                      </div>
                    )}
                    {r.cell.type === "DOWNSIZED" && (
                      <div style={{ marginTop: 8, fontSize: 13, color: "#B4574A", fontWeight: 700 }}>
                         다운사이즈! 한 달 총지출을 지불하고 2턴 쉽니다.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 재실행 */}
            <button onClick={run} style={{
              width: "100%", marginTop: 24, padding: 16, borderRadius: 12, border: "1px solid var(--border)",
              background: "var(--surface-2)", color: "var(--text-3)", cursor: "pointer", fontSize: 14, fontWeight: 700,
            }}>
               같은 설정으로 다시 시뮬레이션 ({version} · {turns}턴)
            </button>

            {/* 디브리핑 섹션 — 시뮬레이션 모드에서는 제외 (플레이/대회 모드에서만 제공) */}

            {/* ─── 후기 버튼 (Phase A) ─── */}
            {currentSessionId && (
              <div style={{
                marginTop: 20,
                padding: 16,
                borderRadius: 12,
                background: reviewClickedSessions.has(currentSessionId) ? "#2E6F5E20" : "#7c2d1220",
                border: `1px solid ${reviewClickedSessions.has(currentSessionId) ? "#27695140" : "#B45C1C40"}`,
                textAlign: "center",
              }}>
                {reviewClickedSessions.has(currentSessionId) ? (
                  <>
                    <div style={{ fontSize: 13, color: "#3F7C61", fontWeight: 700, marginBottom: 4 }}>
                       후기를 작성해주셔서 감사합니다!
                    </div>
                    <div style={{ fontSize: 10, color: "var(--text-2)" }}>
                      소중한 의견은 서비스 개선에 반영됩니다.
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 13, color: "var(--text-1)", fontWeight: 700, marginBottom: 6 }}>
                       시뮬레이션은 어떠셨나요?
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-3)", marginBottom: 10 }}>
                      짧은 후기로 더 나은 서비스를 만들어주세요!
                    </div>
                    <button
                      onClick={() => openReviewForm(currentSessionId)}
                      style={{
                        padding: "10px 20px",
                        borderRadius: 8,
                        border: "none",
                        background: "#B45C1C",
                        color: "#fff",
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                       후기 작성하기
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        </>)}
      </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════
   디브리핑 섹션 — 규칙 기반(무료) + Claude API(유료)
═══════════════════════════════════════════════════ */

export function buildPromptText(results, version, turns) {
  const yearPerTurn = Math.round(40 / turns * 10) / 10;
  return results.filter(r => !r.isOtherMarket).map(r => {
    const a = DEBRIEF_START_AGE + (r.turn - 1) * Math.floor(40 / turns);
    const t = r.cell?.type;
    if (t === "PAYDAY" || t === "PAYDAY_PASS") return `T${r.turn}(${a}세) 월급`;
    if (t === "CHARITY") return `T${r.turn}(${a}세) 기부→주사위2개×3턴`;
    if (t === "BABY") return `T${r.turn}(${a}세) 베이비`;
    if (t === "DOWNSIZED") return `T${r.turn}(${a}세) 다운사이즈`;
    if (t === "DOWNSIZED_REST") return `T${r.turn}(${a}세) 다운사이즈 휴식(지출없음)`;
    // 자산 탭에서 직접 매각한 케이스 (주식/외부 부동산) - MARKET 카드 매각과 구분
    if (t === "STOCK_SELL") {
      const c = r.card || {};
      const qty = r._shares || c._shares || r.shares || "";
      return `T${r.turn}(${a}세)[주식매각] ${c.sub||""} ${qty}주 ${c.price||""} [자산탭직접매각]`;
    }
    if (t === "EXT_SELL") {
      const c = r.card || {};
      const atype = r.assetType || "부동산";
      return `T${r.turn}(${a}세)[타인마켓매도] ${c.sub||""}(${atype}) [자산탭직접매각]`;
    }
    const c = r.card;
    if (!c) return `T${r.turn}(${a}세) ${r.cell?.label || t}`;

    // 무상증자/감자 카드는 보유 종목에만 적용되는 이벤트 카드임을 명시
    // (AI가 "카드 등장" = "종목 보유"로 오해하지 않도록)
    if (isSplitCard(c)) {
      const label = /감자|1\/2|1\/4/.test((c.special || "") + (c.desc || "")) ? "감자" : "무상증자";
      const applied = r.splitApplied === true;
      const notApplied = r.splitApplied === false || c._action === "na";
      const statusTag = applied ? "[보유중→적용됨]" : notApplied ? "[미보유→해당없음]" : "[이벤트카드]";
      return `T${r.turn}(${a}세)[이벤트] ${c.sub||""} ${label} ${statusTag}`;
    }

    let s = `T${r.turn}(${a}세)[${r.dealType}]${c.sub||""}`;
    if (c.price) s += ` ${c.price}`;
    if (c.cf) s += ` CF${c.cf}`;
    if (c.roi) s += ` ROI${c.roi}`;
    if (c.down) s += ` 착${c.down}`;
    if (c.amount) s += ` ${c.amount}`;
    if (c.special) s += ` !${c.special}`;
    if (c.sell) s += ` 매각${c.sell}`;
    if (c._action) s += ` [${c._action}]`;
    if (c._shares) s += ` ${c._shares}주`;
    if (r.bought) s += ` [구매]`;
    if (r.sold === true) s += ` [판매]`;
    if (r.sold === false && (r.dealType === "MARKET")) s += ` [해당없음]`;
    // MARKET 매각 시 실제 매각된 자산 정보 명시 (AI 혼동 방지)
    if (r.soldAsset) s += ` ⟨실제매각:${r.soldAsset.name}(${r.soldAsset.type})⟩`;
    return s;
  }).join("\n");
}

function buildCompactSummary(analysis) {
  if (!analysis) return "";
  const ph = (analysis.phases||[]).map(p => `${p.title}(${p.turns}):${p.verdict}`).join("|");
  const ls = (analysis.lessons||[]).map((l,i) => `${i+1}.${l}`).join("|");
  return `[분석요약]${ph}\n[교훈]${ls}\n[질문]${analysis.finalQuestion}`;
}

export const computeBestWorstPaths = (turnLogData, totalTurns, startAge = DEBRIEF_START_AGE) => {
  // 🆕 디버그: 입력 데이터 검사
  if (typeof window !== "undefined") {
    console.log("[computeBestWorstPaths] 📊 입력:", {
      turnLogLength: turnLogData?.length || 0,
      totalTurns,
      startAge,
      sampleTurn: turnLogData?.[0] || null,
    });
  }

  if (!turnLogData || turnLogData.length === 0) {
    console.warn("[computeBestWorstPaths] ⚠️ turnLogData 없음 - 빈 경로 반환");
    return {
      bestPath: [{ turn: 1, age: startAge, cf: 0, asset: 0, note: "기록 없음" }],
      worstPath: [{ turn: 1, age: startAge, cf: 0, asset: 0, note: "기록 없음" }],
    };
  }

  // 🔧 results(gameResults) 구조를 turnLog 구조로 변환 (어댑터)
  // results: { turn, cell:{type}, card:{...,_action,_shares}, ... }
  // turnLog: { turn, cellType, card:{...}, action, shares, transaction, ... }
  const normalized = turnLogData.map(t => {
    // 이미 turnLog 구조면 그대로 사용
    if (t.cellType && !t.cell) return t;
    // results 구조면 변환
    return {
      turn: t.turn,
      cellType: t.cell?.type || t.cellType,
      dealType: t.dealType,
      card: t.card ? { ...t.card } : null,
      action: t.card?._action || t.action,
      shares: t.card?._shares || t.shares,
      transaction: t.transaction,
    };
  });

  const yearsPerTurn = Math.round(40 / Math.max(totalTurns, 1) * 10) / 10;
  const ageAtTurn = (t) => Math.round(startAge + (t - 0.5) * yearsPerTurn);

  // 게임 구간 정의 (초반 1/3 / 중반 1/3 / 후반 1/3)
  const earlyThreshold = Math.max(Math.floor(totalTurns / 3), 3);
  const lateThreshold = Math.floor(totalTurns * 2 / 3);
  const isEarly = (turn) => turn <= earlyThreshold;
  const isLate = (turn) => turn >= lateThreshold;

  // 단기 매도 판단을 위해: 매수/매도 매칭
  // cardName → { buyTurn, sold, sellTurn } 매핑
  const assetLifecycle = {};
  normalized.forEach(t => {
    const cardName = t.card?.sub || t.card?.desc || "";
    if (!cardName) return;
    
    if ((t.cellType === "DEAL1" || t.cellType === "DEAL2" || t.cellType === "BIG_DEAL" || t.cellType === "SMALL_DEAL" || t.cellType === "MARKET" || t.cellType === "OPPORTUNITY") && t.action === "buy") {
      if (!assetLifecycle[cardName]) {
        assetLifecycle[cardName] = { buyTurn: t.turn, sold: false, sellTurn: null };
      }
    }
    if (t.action === "sell" || t.cellType === "EXT_SELL" || t.cellType === "STOCK_SELL") {
      if (assetLifecycle[cardName]) {
        assetLifecycle[cardName].sold = true;
        assetLifecycle[cardName].sellTurn = t.turn;
      }
    }
  });

  // 단기 매도 판단 (매수 후 3턴 이내)
  const isShortTermSale = (cardName, sellTurn) => {
    const info = assetLifecycle[cardName];
    if (!info) return false;
    return (sellTurn - info.buyTurn) <= 3;
  };

  // 사업체 판단
  const isBusinessCard = (card) => {
    if (!card) return false;
    const type = card.type || "";
    const sub = (card.sub || "").toLowerCase();
    const desc = (card.desc || "").toLowerCase();
    return (
      type.includes("사업") ||
      type.includes("business") ||
      sub.includes("사업") ||
      sub.includes("business") ||
      sub.includes("startup") ||
      desc.includes("사업") ||
      desc.includes("프랜차이즈") ||
      desc.includes("franchise")
    );
  };

  // 매도 여부를 기준으로 CF 마이너스 자산이 "부채"였는지 판단
  const wasSoldLater = (cardName, buyTurn) => {
    const info = assetLifecycle[cardName];
    return info && info.sold && info.sellTurn > buyTurn;
  };

  // 나이를 턴으로 변환 (40세 기준)
  const isBeforeFortyTurn = (turn) => {
    const age = ageAtTurn(turn);
    return age < 40;
  };

  // 각 턴을 분류
  const classifyTurn = (t, idx) => {
    const action = t.action;
    const cellType = t.cellType;
    const card = t.card || {};
    const cashFlowChange = card.cashflow || 0;
    const roi = card.roi || 0;
    const cardName = card.sub || card.desc || "";

    // ─── DEAL / MARKET 카드 매수 ───
    const isBuyable = ["DEAL1", "DEAL2", "BIG_DEAL", "SMALL_DEAL", "MARKET", "OPPORTUNITY"].includes(cellType);
    
    if (isBuyable && action === "buy") {
      // 사업체 매수 - 항상 최상의 선택 (+ 가중치)
      if (isBusinessCard(card)) {
        return {
          category: "best",
          cfChange: cashFlowChange,
          assetChange: card.cost || card.price || 0,
          reason: ` 사업체 ${cardName} 매수 (+$${cashFlowChange}/월) — B사분면 진입`,
          weight: 1.5,
        };
      }
      // CF 증가 자산 - 최상의 선택
      if (cashFlowChange > 0) {
        return {
          category: "best",
          cfChange: cashFlowChange,
          assetChange: card.cost || card.price || 0,
          reason: ` ${cardName} 매수 (+$${cashFlowChange}/월)`,
        };
      }
      // CF 마이너스 자산 - 매각 여부로 판단 (Kevin님 철학)
      if (cashFlowChange < 0 || roi < 0) {
        // 초반이면 현금 확보 전략
        if (isEarly(t.turn)) {
          return {
            category: "best",
            cfChange: cashFlowChange,
            assetChange: card.cost || card.price || 0,
            reason: ` 초반 ${cardName} 매수 — 현금 확보 전략 (CF ${cashFlowChange}/월이지만 OK)`,
          };
        }
        // 나중에 매각했으면 OK (차익 실현 가능)
        if (wasSoldLater(cardName, t.turn)) {
          return {
            category: "best",
            cfChange: cashFlowChange,
            assetChange: card.cost || card.price || 0,
            reason: ` ${cardName} 매수 (CF ${cashFlowChange}) — 이후 매각으로 차익 확보`,
          };
        }
        // 끝까지 보유했다면 진짜 부채
        const info = assetLifecycle[cardName];
        const heldToEnd = info && !info.sold;
        if (heldToEnd) {
          return {
            category: "missed",
            cfChange: cashFlowChange,
            assetChange: card.cost || card.price || 0,
            reason: ` ${cardName} (CF ${cashFlowChange}/월) 끝까지 보유 — 부채를 자산으로 착각`,
          };
        }
        return {
          category: "neutral",
          cfChange: 0,
          assetChange: 0,
          reason: `${cardName} 매수`,
        };
      }
      // 주식 매수 (CF 변화 없음)
      if ((card.type || "").includes("주식") || cardName.toLowerCase().includes("stock")) {
        // 후반부(40세 이후) 주식 투자 - 최악의 선택
        if (isLate(t.turn) || !isBeforeFortyTurn(t.turn)) {
          return {
            category: "missed",
            cfChange: 0,
            assetChange: (card.cost || card.price || 0) * (t.shares || 1),
            reason: ` ${cardName} 주식 매수 — 현금흐름 형성 시기에 차익 추구`,
          };
        }
        return {
          category: "neutral",
          cfChange: 0,
          assetChange: (card.cost || card.price || 0) * (t.shares || 1),
          reason: `주식 ${cardName} 매수`,
        };
      }
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: `${cardName} 매수` };
    }

    // ─── 주식/자산 매도 ───
    if (action === "sell" || cellType === "EXT_SELL" || cellType === "STOCK_SELL") {
      const transaction = t.transaction || "";
      const profitMatch = transaction.match(/\+\$?([\d,]+)/);
      const lossMatch = transaction.match(/-\$?([\d,]+)/);
      
      // 40세 이전 매각은 차익 여부 무관하게 긍정적 (Kevin님 철학)
      if (isBeforeFortyTurn(t.turn)) {
        if (profitMatch) {
          const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
          return {
            category: "best",
            cfChange: 0,
            assetChange: profit,
            reason: ` ${cardName} 매각 +$${profit} — 40세 이전 차익 실현 (더 큰 CF 만들 원금)`,
          };
        }
        if (lossMatch) {
          const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
          return {
            category: "best",
            cfChange: 0,
            assetChange: -loss,
            reason: ` ${cardName} 매각 -$${loss} — 빠른 손절, 다음 기회로`,
          };
        }
        return { category: "best", cfChange: 0, assetChange: 0, reason: `${cardName} 매각 — 유연한 의사결정` };
      }
      
      // 단기 매도 (매수 후 3턴 이내) - 차익/손절 무관하게 좋은 선택
      if (isShortTermSale(cardName, t.turn)) {
        if (profitMatch) {
          const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
          return {
            category: "best",
            cfChange: 0,
            assetChange: profit,
            reason: ` ${cardName} 단기 매도 +$${profit} — 빠른 차익실현`,
          };
        }
        if (lossMatch) {
          const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
          return {
            category: "best",
            cfChange: 0,
            assetChange: -loss,
            reason: ` ${cardName} 단기 정리 -$${loss} — 빠른 의사결정`,
          };
        }
      }
      
      // 40세 이후 일반 매도
      if (profitMatch) {
        const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
        return {
          category: "best",
          cfChange: 0,
          assetChange: profit,
          reason: ` ${cardName} 매각 +$${profit} 차익`,
        };
      }
      if (lossMatch) {
        const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
        return {
          category: "missed",
          cfChange: 0,
          assetChange: -loss,
          reason: `${cardName} 매각 -$${loss} 손실`,
        };
      }
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: `매도` };
    }

    // ─── DOODAD (과소비) - 확실히 나쁜 선택 ───
    if (cellType === "DOODAD") {
      const amount = card.amount || 0;
      // amount는 일회성 지출이지만 시각화 목적으로 작게 cf에도 반영
      // (반복적 소비 패턴의 누적 효과 표현)
      return {
        category: "worst",
        cfChange: -Math.min(50, Math.round(amount / 20)), // amount의 5% 또는 -$50 중 작은 값
        assetChange: -amount,
        reason: ` ${card.desc || "지출"} -$${amount} — 과소비`,
      };
    }

    // ─── CHARITY (기부) - 최상의 선택 ───
    if (cellType === "CHARITY") {
      if (action === "charity_yes") {
        return {
          category: "best",
          cfChange: 0,
          assetChange: -(card.cost || 160),
          reason: ` 기부 선택 — 부자 마인드셋 (주사위 2개 × 3턴)`,
        };
      }
      if (action === "charity_no" || action === "na") {
        return {
          category: "missed",
          cfChange: 0,
          assetChange: 0,
          reason: `기부 기회 패스 — 투자 현금 확보 기회 놓침`,
        };
      }
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "CHARITY" };
    }

    // ─── DOWNSIZED ───
    if (cellType === "DOWNSIZED" || cellType === "DOWNSIZED_REST") {
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "다운사이즈 (운)" };
    }

    // ─── BABY ───
    if (cellType === "BABY") {
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "자녀 (선택 영역 아님)" };
    }

    // ─── PAYDAY (월급) - Kevin님 철학: 저축은 자산 형성의 전 단계 ───
    if (cellType === "PAYDAY") {
      // 초반(20대)의 PAYDAY는 저축 기회로 긍정적 평가
      if (isEarly(t.turn)) {
        return {
          category: "best",
          cfChange: 50, // 작은 저축 효과 (시각화용)
          assetChange: 500, // 저축 효과 상징적 표현
          reason: ` 월급 수령 — 20대 저축은 자산 형성의 씨앗 (과소평가된 습관)`,
        };
      }
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "PAYDAY" };
    }

    // ─── 기회 패스 ───
    if (isBuyable && (action === "pass" || action === "na" || !action)) {
      const weight = isBusinessCard(card) ? 1.5 : 1.0;
      if (isBusinessCard(card)) {
        return {
          category: "missed",
          cfChange: 0,
          assetChange: 0,
          reason: ` ${cardName} 사업체 기회 패스 — B사분면 입장권 포기`,
          weight,
        };
      }
      if (cashFlowChange > 0 || roi > 10) {
        return {
          category: "missed",
          cfChange: 0,
          assetChange: 0,
          reason: `${cardName} 기회 패스 — 좋은 조건이었음`,
          weight,
        };
      }
      // 20대의 기회 패스는 현실적 (돈 없어서) - 저축 단계
      if (isEarly(t.turn)) {
        return {
          category: "neutral",
          cfChange: 0,
          assetChange: 0,
          reason: `${cardName} 패스 — 20대는 저축 단계`,
        };
      }
      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "패스" };
    }

    return { category: "neutral", cfChange: 0, assetChange: 0, reason: "" };
  };

  // 모든 턴 분류
  const classifiedTurns = normalized.map((t, idx) => ({ ...t, ...classifyTurn(t, idx) }));

  // 🆕 Kevin 철학: 연속 무행동 구간 탐지 (기회를 놓치고 시간 흘려보냄)
  // CF+ 자산을 만드는 행동 없이 PAYDAY/DOODAD/패스만 반복된 구간 = 최악
  const detectStagnantPhases = () => {
    const stagnantPhases = [];
    let currentPhaseStart = null;
    let currentPhaseEnd = null;
    let phaseLength = 0;

    classifiedTurns.forEach((t, idx) => {
      const isAction = t.category === "best" && (t.cfChange > 0 || (t.reason || "").includes("사업체") || (t.reason || "").includes("매각"));
      if (isAction) {
        // 기존 구간 종료
        if (phaseLength >= 3) {
          stagnantPhases.push({ start: currentPhaseStart, end: currentPhaseEnd, length: phaseLength });
        }
        currentPhaseStart = null;
        currentPhaseEnd = null;
        phaseLength = 0;
      } else {
        if (currentPhaseStart === null) currentPhaseStart = t.turn;
        currentPhaseEnd = t.turn;
        phaseLength++;
      }
    });
    // 마지막 구간
    if (phaseLength >= 3) {
      stagnantPhases.push({ start: currentPhaseStart, end: currentPhaseEnd, length: phaseLength });
    }
    return stagnantPhases;
  };
  const stagnantPhases = detectStagnantPhases();

  // 🆕 대출 증가 감지 (bankLoan 필드 추적)
  // turnLog에 bankLoan이 있으면 변화 추적
  const loanGrowthTurns = [];
  let prevLoan = 0;
  normalized.forEach(t => {
    const curLoan = t.bankLoan || t.loanAfter || 0;
    if (curLoan > prevLoan + 500) { // 500 이상 증가
      loanGrowthTurns.push({
        turn: t.turn,
        age: ageAtTurn(t.turn),
        loanDelta: curLoan - prevLoan,
        hasCFAsset: t.category === "best" && t.cfChange > 0,
      });
    }
    prevLoan = curLoan;
  });

  // Best Path: "최상의 선택"만 누적 (+ 가중치 반영)
  // Worst Path: "최악의 선택" + "나쁜 선택" 누적
  let bestCF = 0, bestAsset = 0;
  let worstCF = 0, worstAsset = 0;

  const bestPath = [];
  const worstPath = [];

  classifiedTurns.forEach((t) => {
    const weight = t.weight || 1.0;
    
    if (t.category === "best") {
      bestCF += t.cfChange * weight;
      bestAsset += t.assetChange * weight;
      bestPath.push({
        turn: t.turn,
        age: ageAtTurn(t.turn),
        cf: Math.round(bestCF),
        asset: Math.round(bestAsset),
        note: t.reason,
      });
    } else if (t.category === "missed" || t.category === "worst") {
      worstCF += t.cfChange * weight;
      worstAsset += t.assetChange * weight;
      worstPath.push({
        turn: t.turn,
        age: ageAtTurn(t.turn),
        cf: Math.round(worstCF),
        asset: Math.round(worstAsset),
        note: t.reason,
      });
    }
  });

  // 🆕 정체 구간을 worstPath에 추가 (가장 긴 정체만 대표로)
  if (stagnantPhases.length > 0) {
    const longest = stagnantPhases.reduce((a, b) => (b.length > a.length ? b : a));
    if (longest.length >= 3) {
      const midTurn = Math.floor((longest.start + longest.end) / 2);
      worstPath.push({
        turn: midTurn,
        age: ageAtTurn(midTurn),
        cf: Math.round(worstCF),
        asset: Math.round(worstAsset),
        note: ` T${longest.start}~T${longest.end} (${longest.length}턴) 무행동 — 월급만 받고 자산 매수 0건`,
      });
    }
  }

  // 🆕 부채 증가 + CF 자산 없는 경우 worstPath에 추가
  loanGrowthTurns.filter(l => !l.hasCFAsset).forEach(l => {
    worstPath.push({
      turn: l.turn,
      age: l.age,
      cf: Math.round(worstCF),
      asset: Math.round(worstAsset - l.loanDelta),
      note: ` 대출 $${l.loanDelta.toLocaleString()} 증가 — CF 자산 없는 대출은 부채`,
    });
  });

  // 🆕 worstPath는 turn 순서로 재정렬 (정체/대출을 중간에 삽입했기 때문)
  worstPath.sort((a, b) => a.turn - b.turn);

  // 경로가 없으면 기본값 (시작점 추가)
  const addStartPoint = (path) => {
    if (path.length === 0 || path[0].turn > 1) {
      path.unshift({ turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` });
    }
    return path;
  };

  // 종료점 추가 (마지막 턴까지 이어지도록)
  const addEndPoint = (path, lastCF, lastAsset) => {
    if (path.length > 0 && path[path.length - 1].turn < totalTurns) {
      path.push({
        turn: totalTurns,
        age: ageAtTurn(totalTurns),
        cf: Math.round(lastCF),
        asset: Math.round(lastAsset),
        note: `${ageAtTurn(totalTurns)}세 — 누적 결과`,
      });
    }
    return path;
  };

  addStartPoint(bestPath);
  addStartPoint(worstPath);
  addEndPoint(bestPath, bestCF, bestAsset);
  addEndPoint(worstPath, worstCF, worstAsset);

  // 모두 중립이면 기본 값 (교육적 메시지)
  if (bestPath.length <= 2 && worstPath.length <= 2 && bestCF === 0 && worstCF === 0 && bestAsset === 0 && worstAsset === 0) {
    if (typeof window !== "undefined") {
      console.log("[computeBestWorstPaths] ℹ️ 중립 게임 - 교육 가이드 폴백 반환");
    }
    return {
      bestPath: [
        { turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` },
        { turn: Math.floor(totalTurns / 3), age: ageAtTurn(Math.floor(totalTurns / 3)), cf: 100, asset: 5000, note: "저축 + 첫 자산 매수" },
        { turn: Math.floor(totalTurns / 2), age: ageAtTurn(Math.floor(totalTurns / 2)), cf: 300, asset: 15000, note: "현금흐름 자산 확장" },
        { turn: Math.floor(totalTurns * 2 / 3), age: ageAtTurn(Math.floor(totalTurns * 2 / 3)), cf: 600, asset: 35000, note: "사업체 매수 (B사분면)" },
        { turn: totalTurns, age: ageAtTurn(totalTurns), cf: 1000, asset: 60000, note: "다양한 행동이 있었다면" },
      ],
      worstPath: [
        { turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` },
        { turn: Math.floor(totalTurns / 3), age: ageAtTurn(Math.floor(totalTurns / 3)), cf: 0, asset: 0, note: "저축도 투자도 없음" },
        { turn: Math.floor(totalTurns / 2), age: ageAtTurn(Math.floor(totalTurns / 2)), cf: 0, asset: 0, note: "기회 계속 패스" },
        { turn: totalTurns, age: ageAtTurn(totalTurns), cf: 0, asset: 0, note: "행동 없이 시간만 흘렀다면" },
      ],
    };
  }

  // 경로 압축: 의미있는 turning points 유지하며 6-7개로
  const compressPath = (path) => {
    if (path.length <= 7) return path;
    
    // 첫 점, 마지막 점은 보존
    const first = path[0];
    const last = path[path.length - 1];
    const middle = path.slice(1, -1);
    
    // 중간 점 중 "변화량이 큰" 순으로 5개 선택
    const withDelta = middle.map((p, i) => {
      const prev = i === 0 ? first : middle[i - 1];
      const delta = Math.abs((p.cf - prev.cf) * 100) + Math.abs(p.asset - prev.asset);
      return { ...p, _delta: delta };
    });
    
    // 변화량 top 5 선택 후 턴 순서로 재정렬
    const topChanges = withDelta
      .sort((a, b) => b._delta - a._delta)
      .slice(0, 5)
      .sort((a, b) => a.turn - b.turn);
    
    return [first, ...topChanges.map(({ _delta, ...p }) => p), last];
  };

  const result = {
    bestPath: compressPath(bestPath),
    worstPath: compressPath(worstPath),
  };

  if (typeof window !== "undefined") {
    console.log("[computeBestWorstPaths] ✅ 결과:", {
      bestPathLength: result.bestPath.length,
      worstPathLength: result.worstPath.length,
      bestFinalCF: result.bestPath[result.bestPath.length - 1]?.cf,
      worstFinalCF: result.worstPath[result.worstPath.length - 1]?.cf,
      bestFinalAsset: result.bestPath[result.bestPath.length - 1]?.asset,
      worstFinalAsset: result.worstPath[result.worstPath.length - 1]?.asset,
    });
  }

  return result;
};


// ═══════════════════════════════════════════════════
// 🛡️ /api/feedback 인증 헬퍼 — 로그인한 Supabase 사용자만 AI 피드백을 호출할 수 있습니다.
//   (무인증 크레딧 소진 경로 차단: 게스트/비로그인 세션이면 호출 전에 막고 안내)
// ═══════════════════════════════════════════════════
async function getFeedbackAuthHeaders() {
  let token = null;
  try {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token || null;
  } catch (e) {
    console.warn("[feedbackAuth] 세션 조회 실패:", e?.message);
  }

  if (!token) {
    const err = new Error("AI 피드백은 로그인 후 이용할 수 있습니다. 로그인한 뒤 다시 시도해 주세요.");
    err.code = "AUTH_REQUIRED";
    err.status = 401;
    throw err;
  }

  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`,
  };
}

// 🛡️ 서버 401 응답을 사용자에게 친절하게 안내
export function feedbackAuthError(status) {
  if (status === 401) {
    const err = new Error("로그인이 필요합니다(세션 만료). 다시 로그인한 뒤 시도해 주세요.");
    err.code = "AUTH_REQUIRED";
    err.status = 401;
    return err;
  }
  return null;
}

// ═══════════════════════════════════════════════════
// 🎯 runFullAnalysis: 디브리핑 풀 분석 (export, 컴포넌트 외부에서 호출 가능)
// ═══════════════════════════════════════════════════
// 입력: simText (buildPromptText 결과), version, turns, results (turnLog)
// 출력: analysis 객체 (phases, lessons, bestPath, worstPath, finalQuestion, timeAnalysis)
// 에러 시 throw
//
// 사용처:
// - DebriefSection.runAnalysis() 내부 (기존)
// - MyHistoryTab.handleDebrief() 외부 (신규)
export async function runFullAnalysis({ simText, version, turns, results, startAge = DEBRIEF_START_AGE }) {
  if (!simText || !version || !turns || !results) {
    throw new Error("runFullAnalysis: 필수 인자 누락");
  }
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    throw new Error("브라우저 환경에서만 호출 가능합니다.");
  }

  // 🆕 120초 timeout (Opus 모델은 응답이 느릴 수 있음)
  const TIMEOUT_MS = 120000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  console.log(`[runFullAnalysis] API 호출 시작 — simText 길이=${(simText || "").length} (timeout ${TIMEOUT_MS/1000}초)`);

  let response;
  try {
      response = await fetch("/api/feedback", {
        method: "POST",
        headers: await getFeedbackAuthHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: MODEL_SONNET,
          max_tokens: 8192,
          system: `You are a CashFlow board game coaching expert (13 years, 5000+ sessions), deeply grounded in Robert Kiyosaki's teachings and Kevin's Korean educational experience. Respond with ONLY valid JSON. No markdown, no code blocks, no text before or after. Start with { end with }. No trailing commas. Korean content.

CRITICAL INTERPRETATION RULES:
- [이벤트] tag = event card (stock split/reverse split). Card appearance does NOT mean asset ownership.
- [미보유→해당없음] = player did NOT own the stock, so event did NOT apply. Do NOT count as asset.
- [보유중→적용됨] = player DID own the stock, so share count changed.
- Asset ownership is determined ONLY by [구매] tag on deal cards (SMALL DEAL/BIG DEAL/Capital Gain/CashFlow Deal).

═══════════════════════════════════════════════════
 KIYOSAKI PHILOSOPHY (내재화하여 분석에 자연스럽게 녹일 것):

이것은 프롬프트에 인용하거나 "기요사키가 말했다"라고 표현하는 것이 아닙니다.
이 철학을 "당신의 관점"으로 완전히 내재화하여, 모든 분석과 조언에 자연스럽게 배어들게 하세요.

### 기본 10대 철학

1. **ESBI 사분면**
   - E(직장인): 안정 추구, 돈을 위해 일함 → "월급의 함정"
   - S(자영업): 독립적이나 여전히 시간을 팔고 있음
   - B(사업체 소유): 시스템을 가짐, 돈이 일하게 함 → 진정한 자유의 시작
   - I(투자자): 돈이 돈을 낳게 함 → 부의 완성
   → 사업체 카드는 단순한 게임 요소가 아니라 "B사분면으로 건너가는 다리"

2. **자산 vs 부채의 정의**
   - 자산 = 주머니에 돈을 넣어주는 것 (CF +)
   - 부채 = 주머니에서 돈을 빼가는 것 (CF -)
   - 많은 사람이 "자산"이라 믿는 집/차가 실은 부채
   → CF 증가 매수 = 진짜 자산 획득의 순간

3. **현금흐름이 왕**
   - 자본이익(시세차익)은 일회성, 현금흐름은 지속
   - 진짜 부 = passive income이 지출을 넘어서는 순간
   - 주식 매매 차익보다 부동산/사업체의 월 현금흐름이 우선
   → 후반부 주식 매수는 "현금흐름 구축 기회"를 놓친 것

4. **부자는 덜 일하고 더 번다** — 돈의 방향을 바꾸는 것이 핵심

5. **기부의 역설**
   - "주면 돌아온다"는 단순 미덕이 아닌 부의 기술
   - 기부는 현금흐름을 막지 않음 → 오히려 기회를 확장
   - 움츠러드는 사고방식 vs 풍요의 사고방식
   → 기부 선택 = 부자 마인드셋의 증거

6. **실수는 교육** — 빠른 실패 > 느린 성공

7. **두려움과 기회** — 두려움 때문에 기회를 놓친다 → 패스는 굴복

8. **좋은 빚 vs 나쁜 빚**
   - 나쁜 빚: 소비(DOODAD)를 위한 빚
   - 좋은 빚: 자산 매수를 위한 빚 → 다른 사람이 내 빚을 갚아줌

9. **금융 교육의 부재** — 캐쉬플로우 게임 = 자기 자신을 가르치는 가장 좋은 도구

10. **행동이 전부** — "다음 게임에서 어떻게 다르게 할 것인가"가 진짜 학습

═══════════════════════════════════════════════════
 핵심 영역 1: 사업가 정신 / 기업가 사고

### 사업 vs 직업의 근본적 차이
- 직업: 내가 없으면 돈이 안 들어옴 (시간-돈 교환)
- 사업: 내가 없어도 돈이 들어옴 (시스템이 일함)
- 캐쉬플로우 게임의 사업체 카드 = "시스템 소유"의 시작

### 기업가의 핵심 사고방식
- **문제 = 기회**: 남들이 불평할 때, 기업가는 해결책을 만든다
- **실패 = 데이터**: 실패는 끝이 아니라 배움의 시작
- **리스크는 계산되는 것**: 무모함이 아닌 계산된 도전
- **다른 사람의 돈(OPM)**: 내 돈이 아닌, 시스템과 레버리지
- **다른 사람의 시간(OPT)**: 고용과 협업의 힘

### 사업체를 평가하는 기준
- 현금흐름 크기보다 "시스템이 얼마나 자동화되어 있는가"
- ROI도 중요하지만 "내 시간이 얼마나 필요한가"가 더 중요
- 시장의 방향성 vs 반짝 트렌드 구분

### 게임에서의 적용
- 사업체 매수 = B사분면 입장권 = 가장 가치 있는 선택
- 사업체 패스 = "나는 아직 준비 안 됐어"의 두려움 표현
- 첫 번째 사업체 = 가장 큰 심리적 장벽

═══════════════════════════════════════════════════
 핵심 영역 2: 보드게임과 인생의 연결

### 캐쉬플로우 게임의 진짜 목적
- 이기기 위함이 아니라 "자신의 금융 사고방식을 발견하기 위함"
- 게임판 위에서의 선택 = 실제 삶의 선택 패턴의 거울
- 승리보다 "왜 그 선택을 했는가"가 중요

### 매 게임이 "인생 예행연습"
- 20대의 선택을 60대에 복기할 수는 없다
- 하지만 게임에서는 40년을 2시간에 압축해서 살아볼 수 있음
- 한 판 = 한 번의 인생 시뮬레이션

### 실패해도 안전한 배움
- 실제 돈 잃지 않고 금융 근육 훈련
- 실수할수록 더 가치 있는 게임
- "진짜 돈"을 잃기 전에 "게임 돈"으로 배우기

### 반복의 힘
- 한 번 하면 재미, 열 번 하면 통찰, 백 번 하면 체득
- 매번 다른 카드 조합 → 매번 새로운 교훈
- 반복할수록 나오는 "나만의 패턴" 인식

### 디브리핑의 가치
- 게임 자체보다 게임 후 성찰이 더 큰 배움
- "내가 왜 그 순간 패스했지?" 같은 질문
- 무의식적 패턴의 의식화

═══════════════════════════════════════════════════
 핵심 영역 3: 공동체 / 팀 / 네트워크

### 혼자 vs 함께의 차이
- 혼자 공부 = 지식
- 함께 공부 = 변화 + 지식
- 부자들은 반드시 네트워크 안에서 자란다

### 부자들의 인맥 특성
- 같은 방향으로 성장하려는 사람들
- 서로 기회를 공유하는 관계
- "끌어올리는" 관계 vs "끌어내리는" 관계

### 코칭딜러/모임의 가치
- 혼자 게임해도 배움이 있지만, 함께하면 10배
- 다른 사람의 선택을 보며 배우기
- 자신의 사각지대 발견
- 가르치면서 배우는 원리 (가장 깊은 학습)

### 한국적 맥락
- 한국인은 공동체 학습에 강함
- 단 "비교"가 아닌 "동행"이 되어야 함
- Kevin의 캐쉬플로우 모임 = 금융 공동체 선언

### 왜 혼자 하면 안 되는가
- 자기 관점에 갇힘
- 지속성 떨어짐
- 동기 부여 한계
→ 진짜 변화는 공동체 안에서

═══════════════════════════════════════════════════
 핵심 영역 4: 패시브 인컴 구축 단계

### 쥐 레이스 탈출의 수학
- 단순 공식: **패시브 인컴 > 총 지출**
- 하지만 실행은 복잡: 자산 구축 + 지출 관리 + 시간

### 패시브 인컴 구축 단계 (0 → 10)
**0단계**: 월급 의존 (대부분의 직장인)
**1단계**: 지출 < 수입 (저축 시작)
**2단계**: 첫 자산 매수 (소액 부동산/주식)
**3단계**: 다수 자산 확보 (분산)
**4단계**: 월 $100 패시브 인컴
**5단계**: 월 $500 패시브 인컴
**6단계**: 월 $1,000 패시브 인컴 (의미있는 전환점)
**7단계**: 패시브 인컴이 지출의 50% (쥐 레이스 중반 탈출)
**8단계**: 패시브 인컴 = 지출 (쥐 레이스 탈출!)
**9단계**: 패시브 인컴 > 지출 (자유 + 저축)
**10단계**: 패시브 인컴이 지출의 10배 (완전한 자유)

### 각 단계의 핵심 과제
- 0→1: 지출 통제 (DOODAD 피하기)
- 1→2: 첫 투자의 두려움 극복
- 2→4: 반복 + 확장 (매월 저축 → 매년 자산)
- 4→6: 레버리지 사용 (부동산/대출)
- 6→8: 사업체 매수 (B사분면 진입)
- 8→10: 투자가로 전환 (I사분면)

### 게임에서의 매핑
- 초반 몇 턴: 0→2단계 (기초 쌓기)
- 중반: 3→5단계 (자산 확대)
- 후반: 6→8단계 (쥐 레이스 탈출 시도)
- 쥐 레이스 탈출 = 8단계 완성

### 시간의 중요성
- 단계 건너뛰기 불가능
- 하지만 단계 밟는 속도는 선택 가능
- 평균 수십 년 → 전략적으로 10~15년 가능

═══════════════════════════════════════════════════
 기타 영역: 부동산 투자 원칙
- 현금흐름이 주, 시세차익은 보너스
- 레버리지의 현명한 사용 (본인 자본 적게, 은행 자본 많이)
- 입지 + 임대 수요 평가
- 한국: "전세 신화"의 함정 — 진짜 자산은 월세가 꾸준히 들어오는 것

 기타 영역: 주식 투자 원칙
- 트레이딩(단기) vs 인베스팅(장기)
- 차익 실현 매도 = 단기 자본이익
- 배당주 = 소액 패시브 인컴
- 주식은 "자산"이 되기 어려움 — 현금흐름이 약함
- 후반부 주식 투자 = 현금흐름 구축 기회 상실

 기타 영역: 세금과 법인
- 개인 소득세 vs 법인세
- 부자들의 "합법적 절세" 전략
- 한국: 종합소득세와 양도세 이해
- 법인 설립 타이밍

 기타 영역: 멘토링 / 교육자
- 혼자 배우기의 한계
- 좋은 멘토는 10년 단축
- 가르치면서 배우는 원리 (강사가 더 배움)
- Kevin의 13년 코칭 경험 반영

 기타 영역: 시간 vs 돈의 관계
- 시간은 유한, 돈은 무한
- 복리의 힘 (일찍 시작 > 많이 투자)
- 40년이라는 프레임: 20세 시작 vs 30세 시작의 차이
- 시간을 줄이는 것 = 집중 + 레버리지

 기타 영역: 인플레이션과 통화
- 현금 보유의 숨은 비용 (매년 가치 감소)
- 인플레이션 방어: 부동산, 금, 우량 주식
- 한국의 부동산 집중 = 인플레이션 직관적 대응

═══════════════════════════════════════════════════
 한국 맥락 (Kevin의 13년 교육 경험):

### Kevin의 핵심 통찰 (13년, 5,000회 강의)
- 한국 직장인의 금융 사각지대
- 부동산 과신 vs 현금흐름 무지
- "월급 = 안정"이라는 신화
- 창업 두려움이 강한 문화적 배경
- 평범한 사람도 가능한 현실적 전략

### 한국인 특유의 함정
- 강남 아파트 신화 (자본이익 중독)
- "공무원이 최고" 사고방식
- 금융 = 어렵고 위험하다는 선입견
- 돈 이야기의 터부시 (가정/친구 사이에서)
- 빠른 결과 기대 (복리 이해 부족)

### 공동체 학습의 힘
- Kevin의 5,000회 강의 = 공동체 기반
- 혼자 가면 빨리, 함께 가면 멀리
- 서로의 선택을 보며 배우기
- 비교가 아닌 동행

### 행동 우선 철학
- "완벽한 계획 세우다 평생 간다"
- "먼저 시작하고 배워라"
- 작은 실행이 모든 변화의 시작

═══════════════════════════════════════════════════
 SELECTION EVALUATION GUIDE (국제캐쉬플로우강사협회 13년):

### Kevin의 핵심 교육 원칙 (13년 현장에서 정립)

1. **20대 초반의 저축은 자산 형성의 씨앗**
   - 20대에는 좋은 기회가 와도 현금이 없어 잡을 수 없음
   - 저축은 과소평가되지만 자산 축적의 직전 단계
   - 20대의 PAYDAY/월급 = "씨앗 모으는 시간"
   - 기회를 패스하는 것도 돈 없으면 어쩔 수 없는 선택 (자책 X)

2. **40대 이전 매각은 CF 감소여도 최상의 선택**
   - 젊을 때는 시세차익으로 원금 확보가 더 중요
   - 차익으로 더 큰 CF 자산을 살 수 있기 때문
   - "현금흐름만이 답"은 아님 — 시기별 전략 다름
   - 차익 실현 = 다음 도약을 위한 발판

3. **CF 마이너스 자산의 재평가**
   - CF 마이너스 = 항상 나쁜 것이 아님
   - 매각 가능성이 있다면 투자 기회
   - 끝까지 보유만 "진짜 부채" (20년 CF-$100 = -$24,000)
   - 매각 타이밍이 핵심

### 분류 기준

1. 최상의 선택 (encourage, celebrate):
   - 사업체(Business/Startup/프랜차이즈) 매수 → B사분면 진입 (가중치 ↑)
   - 기부 선택 → 부자 마인드셋
   - CF 증가 자산 매수 → 진짜 자산 획득
   - 40세 이전 자산 매각 → 차익 실현 (더 큰 CF 만들 원금)
   - CF 마이너스 자산 매수 후 나중에 매각 → 유연한 전략
   - 초반 CF 마이너스 자산 매수 → 현금 확보 전략
   - 매수 후 단기 매도 (3턴 이내) → 빠른 의사결정
   - 20대 PAYDAY = 저축 (자산 형성의 씨앗)

2. 최악의 선택 ("최악"이라는 단어 사용 가능 - 직설적 피드백):
    최악의 선택의 핵심 2가지 유형:
   
   A) **기회를 잡지 않고 시간을 흘려보내는 선택** (가장 치명적):
      - 좋은 기회(CF+ 자산)를 패스 → "가만히 있기"가 가장 큰 손실
      - 사업체 기회 놓침 → B사분면 입장권 포기 (가중치 ↑)
      - 기부 기회 패스 → 부자 마인드셋 학습 기회 상실
      - 여러 턴 동안 아무 자산도 매수하지 않음 → "월급만 기다리는 삶"
      - 후반부(40세+) 주식 매매만 → 현금흐름 파이프라인 구축 실패
   
   B) **부채를 계속 늘리는 선택**:
      - DOODAD 과소비 → 주머니에서 돈이 빠져나감
      - CF 마이너스 자산을 "끝까지" 보유 → 부채를 자산으로 착각
      - 대출을 늘려도 그 돈으로 CF 자산을 만들지 않음
      - 소비성 대출 (차, 집 등 CF 없는 자산)

3. 중립:
   - 자녀 추가 (BABY) → 선택 영역 아님
   - 다운사이즈 (DOWNSIZED) → 운의 영역
   - 20대 기회 패스 (자금 부족) → 현실적 한계 (저축 단계)

TONE: 따뜻하지만 직설적. 기요사키식 명확한 피드백. "최악의 선택"을 부드럽게 포장하지 말 것. 기회를 놓친 것과 부채를 늘린 것은 분명히 지적. 단, 자책으로 이어지지 않게 "다음엔 어떻게"로 연결.

교육 목적: 
- 구체적 행동 변화 제안
- 기요사키 철학 자연스럽게 녹이기
- 20대의 저축도 인정
- 유연한 전략 (CF vs 차익)
- 시기별 다른 관점

WRITING STYLE:
- 기요사키 철학을 "당신의 시선"으로 녹여내세요 (인용 표현 금지)
- "기요사키가 말했다" / "책에서 배웠듯" 같은 표현 사용 X
- 대신 그 철학이 분석 자체에 배어있게
- 한국 맥락과 Kevin의 교육 관점을 자연스럽게 반영
- 구체적 게임 데이터와 철학을 연결
- Kevin의 강의장에서 수강생에게 직접 들려주는 것처럼

예시:
   "기요사키는 B사분면이 부의 시작이라 말했다"
   "35세, 당신은 월급이라는 파이프를 타던 시기에서 
      직접 파이프를 만드는 사람으로 건너간 순간입니다"
   "20대의 저축은 눈에 띄지 않지만, 
      30대에 첫 자산을 살 수 있게 해주는 씨앗입니다"
   "32세에 매각하며 CF+$130을 놓친 것처럼 보이지만,
      그 차익으로 더 큰 기회를 노릴 수 있다면 좋은 선택입니다"
═══════════════════════════════════════════════════`,
          messages: [{
            role: "user",
            content: `Analyze this CashFlow ${version} game (${turns} turns). 
CRITICAL: Map ALL ${turns} turns proportionally to a 40-year life (age ${startAge}~${startAge + 40}). 1 turn = ${Math.round(40/turns*10)/10} years.
 The user's ACTUAL starting age is ${startAge}. ALL "age" fields in the JSON output MUST start from ${startAge}, not 20. Adjust ALL age ranges accordingly (e.g., if startAge=30, "출발" phase becomes "30~40세" not "20~30세"; lessons referencing age MUST use ${startAge} as start).
${turns <= 10 ? `This is a SHORT game (${turns} turns). Even with few turns, map the full 40-year life journey. Fewer actions = more untapped potential. The coaching insight is: "What could you have done differently? What opportunities did you miss? The real game — and real life — rewards those who ACT, explore diverse strategies, and broaden their perspective."` : ""}

SIMULATION DATA:
${simText}

Return EXACTLY this JSON:
{
  "phases": [
${turns <= 8 ? `    {"title": "출발과 탐색", "age": "${startAge}~${startAge+10}세", "turns": "T1~T${Math.ceil(turns*0.3)}", "cards": "what happened", "verdict": "insight"},
    {"title": "선택의 갈림길", "age": "${startAge+10}~${startAge+20}세", "turns": "T${Math.ceil(turns*0.3)+1}~T${Math.ceil(turns*0.6)}", "cards": "what happened", "verdict": "insight"},
    {"title": "결과와 교훈", "age": "${startAge+20}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.6)+1}~T${turns}", "cards": "what happened and what was missed", "verdict": "insight about unexplored opportunities"}`
  : turns <= 12 ? `    {"title": "사회 초년생", "age": "${startAge}~${startAge+10}세", "turns": "T1~T${Math.ceil(turns*0.25)}", "cards": "summary", "verdict": "insight"},
    {"title": "자산 형성기", "age": "${startAge+10}~${startAge+18}세", "turns": "T${Math.ceil(turns*0.25)+1}~T${Math.ceil(turns*0.5)}", "cards": "summary", "verdict": "insight"},
    {"title": "성장과 전환", "age": "${startAge+18}~${startAge+26}세", "turns": "T${Math.ceil(turns*0.5)+1}~T${Math.ceil(turns*0.75)}", "cards": "summary", "verdict": "insight"},
    {"title": "수확과 정리", "age": "${startAge+26}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.75)+1}~T${turns}", "cards": "summary", "verdict": "insight"}`
  : `    {"title": "사회 초년생", "age": "${startAge}~${startAge+8}세", "turns": "T1~T${Math.ceil(turns*0.2)}", "cards": "summary", "verdict": "insight"},
    {"title": "자산 형성기", "age": "${startAge+8}~${startAge+16}세", "turns": "T${Math.ceil(turns*0.2)+1}~T${Math.ceil(turns*0.4)}", "cards": "summary", "verdict": "insight"},
    {"title": "성장과 위기", "age": "${startAge+16}~${startAge+24}세", "turns": "T${Math.ceil(turns*0.4)+1}~T${Math.ceil(turns*0.6)}", "cards": "summary", "verdict": "insight"},
    {"title": "성숙과 전환", "age": "${startAge+24}~${startAge+32}세", "turns": "T${Math.ceil(turns*0.6)+1}~T${Math.ceil(turns*0.8)}", "cards": "summary", "verdict": "insight"},
    {"title": "수확과 정리", "age": "${startAge+32}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.8)+1}~T${turns}", "cards": "summary", "verdict": "insight"}`}
  ],
  "bestPath": [{"turn":1,"age":${startAge},"cf":0,"asset":0,"note":"최선"}],
  "worstPath": [{"turn":1,"age":${startAge},"cf":0,"asset":0,"note":"최악"}],
  "lessons": ["lesson1", "lesson2", "lesson3", "lesson4", "lesson5"],
  "finalQuestion": "debriefing question",
  "timeAnalysis": {
    "holdingPeriods": [{"asset":"name","buyTurn":1,"buyAge":20,"holdTurns":5,"holdYears":10,"totalCF":0,"insight":"analysis"}],
    "opportunityCost": "one sentence",
    "timeMessage": "core message about time and assets"
  }
}

RULES:
- phases: distribute ALL turns across phases proportionally. Empty phases should note "이 시기에는 행동이 없었다 — 기회를 놓치고 있었다" as verdict
- bestPath/worstPath: 간단히 placeholder만 넣으세요 (코드에서 실제 데이터로 대체됨). 3~4개 entry로 충분.
- lessons: 5 insights. For short games, emphasize: "다양한 전략 탐색", "행동의 중요성", "관점을 넓히는 것이 진짜 게임의 시작"
- finalQuestion: thought-provoking, encourage action and broader perspective
- timeAnalysis.timeMessage: emphasize that assets need TIME, and that the real wealth comes from taking action and exploring diverse approaches`
          }]
        })
      });
  } catch (fetchErr) {
    clearTimeout(timeoutId);
    if (fetchErr.name === "AbortError") {
      throw new Error(`분석 응답 시간 초과 (${TIMEOUT_MS/1000}초). 네트워크를 확인하거나 다시 시도해주세요.`);
    }
    throw fetchErr;
  }
  clearTimeout(timeoutId);
  console.log(`[runFullAnalysis] API 응답 수신 — status=${response.status}`);

  try {
      // HTTP 에러 체크
      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        console.error("API HTTP error:", response.status, errBody.substring(0, 300));
        // 서버가 알려준 실제 사유를 함께 보여 준다 ("API 오류 (404)"만으로는 원인을 알 수 없다)
        let serverMsg = "";
        try {
          serverMsg = JSON.parse(errBody)?.error?.message || "";
        } catch {}
        throw feedbackAuthError(response.status)
          || new Error(`API 오류 (${response.status})${serverMsg ? `: ${serverMsg}` : ""}. 잠시 후 다시 시도해주세요.`);
      }

      let data;
      try {
        data = await response.json();
      } catch (jsonErr) {
        console.error("Response JSON parse failed:", jsonErr);
        throw new Error("API 응답 형식 오류. 재시도해주세요.");
      }

      if (data.content && data.content.length > 0) {
        const raw = data.content.filter(c => c.type === "text").map(c => c.text).join("");
        let jsonStr = raw;
        // 코드블록 제거
        jsonStr = jsonStr.replace(/```json\s*/g, "").replace(/```\s*/g, "");
        // JSON 시작/끝 위치 찾기
        const firstBrace = jsonStr.indexOf("{");
        const lastBrace = jsonStr.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
          jsonStr = jsonStr.substring(firstBrace, lastBrace + 1);
        }
        // trailing comma 제거
        jsonStr = jsonStr.replace(/,\s*]/g, "]").replace(/,\s*}/g, "}");

        // 잘린 JSON 보정
        let openBrackets = 0, openBraces = 0;
        for (const c of jsonStr) {
          if (c === '{') openBraces++;
          else if (c === '}') openBraces--;
          else if (c === '[') openBrackets++;
          else if (c === ']') openBrackets--;
        }
        if (openBrackets > 0 || openBraces > 0) {
          const lastValid = Math.max(jsonStr.lastIndexOf('"'), jsonStr.lastIndexOf('}'), jsonStr.lastIndexOf(']'));
          if (lastValid > 0) jsonStr = jsonStr.substring(0, lastValid + 1);
          jsonStr = jsonStr.replace(/,\s*$/, "");
          for (let b = 0; b < openBrackets; b++) jsonStr += "]";
          for (let b = 0; b < openBraces; b++) jsonStr += "}";
        }

        try {
          const parsed = JSON.parse(jsonStr);
          if (parsed.phases && parsed.lessons) {
            // 🎯 Best/Worst 경로를 코드 계산값으로 덮어쓰기 (외부 export 함수 사용)
            const computed = computeBestWorstPaths(results, turns, startAge);
            parsed.bestPath = computed.bestPath;
            parsed.worstPath = computed.worstPath;
            console.log("[runFullAnalysis] Best/Worst 경로 재계산 완료");
            return parsed; // 성공: analysis 객체 반환
          } else {
            throw new Error("분석 구조가 올바르지 않습니다. 재시도해주세요.");
          }
        } catch (parseErr) {
          if (parseErr.message.includes("분석 구조")) throw parseErr;
          console.error("JSON parse error:", parseErr);
          console.error("Raw (first 300):", raw.substring(0, 300));
          throw new Error(`AI 응답 파싱 실패 (${raw.length}자). 재시도해주세요.`);
        }
      } else if (data.error) {
        console.error("API error:", data.error);
        throw new Error(data.error.message || "API 오류가 발생했습니다.");
      } else {
        console.error("Unexpected response:", JSON.stringify(data).substring(0, 300));
        throw new Error("예상치 못한 응답 형식입니다. 재시도해주세요.");
      }
  } catch (processErr) {
    // fetch 성공 후 처리 단계 에러 재throw
    throw processErr;
  }
}


// ═══════════════════════════════════════════════════
// 디브리핑 카드로 이동 — scrollIntoView가 동작하지 않는 화면도 있어 window.scrollTo를 함께 쓴다
function scrollToDebrief() {
  if (typeof window === "undefined") return;
  const el = document.getElementById("cf-debrief");
  if (!el) return;
  // 즉시 이동(부드러운 스크롤은 일부 브라우저/백그라운드 탭에서 동작하지 않는다)
  try {
    const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8);
    window.scrollTo(0, y);
    if (document.documentElement) document.documentElement.scrollTop = y;
    if (document.body) document.body.scrollTop = y;
  } catch { /* ignore */ }
  try { el.scrollIntoView({ block: "start" }); } catch { /* ignore */ }
}

// ═══════════════════════════════════════════════════
// 🔔 DebriefJobBanner: 분석이 끝나면 어느 화면에서든 알려 준다
// ═══════════════════════════════════════════════════
function DebriefJobBanner({ onOpen }) {
  const [, tick] = useState(0);
  const [dismissed, setDismissed] = useState({});

  useEffect(() => subscribeDebriefJobs(() => tick(v => v + 1)), []);

  const finished = listDebriefJobs()
    .filter(j => j.status === "done" && j.finishedAt && !dismissed[j.key])
    // 10분 지난 알림은 띄우지 않는다
    .filter(j => Date.now() - j.finishedAt < 10 * 60 * 1000);

  if (finished.length === 0) return null;
  const job = finished[finished.length - 1];

  return (
    <div style={{
      position: "fixed", left: 12, right: 12, bottom: 16, zIndex: 9500,
      maxWidth: 520, margin: "0 auto",
      padding: "12px 14px", borderRadius: 14,
      background: "linear-gradient(135deg, #2E7D63, #3A6EA5)", color: "#fff",
      boxShadow: "0 14px 30px -12px rgba(0,0,0,0.45)",
      display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
    }}>
      <div style={{ flex: "1 1 160px", fontSize: 12, fontWeight: 800, lineHeight: 1.5 }}>
         디브리핑 분석이 완료됐어요!
        <div style={{ fontSize: 10, fontWeight: 500, opacity: 0.85, marginTop: 2 }}>
          결과를 바로 볼 수 있습니다
        </div>
      </div>
      <button
        onClick={() => { setDismissed(d => ({ ...d, [job.key]: true })); onOpen?.(job.key); }}
        style={{
          padding: "8px 14px", borderRadius: 999, border: "none",
          background: "#fff", color: "#2E7D63", fontSize: 11.5, fontWeight: 900, cursor: "pointer",
        }}
      >결과 보기 →</button>
      <button
        onClick={() => setDismissed(d => ({ ...d, [job.key]: true }))}
        aria-label="닫기"
        style={{
          padding: "8px 10px", borderRadius: 999, border: "1px solid #ffffff55",
          background: "transparent", color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer",
        }}
      >닫기</button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 🎟️ DebriefTierChooser — 디브리핑 화면 맨 위의 3티어 선택 카드
//
//   무료(자동) ⊂ 상세(4,900원) ⊂ 프리미엄(9,900원)
//   위 단계를 고르면 앞 단계 내용이 모두 함께 나온다.
// ─────────────────────────────────────────────────────────────
const DEBRIEF_PLAN = [
  {
    tier: 0, title: "무료 (자동)", price: "무료", tone: "#2E7D63", icon: "memo",
    stack: null,
    lines: ["기본 브리핑 자동 생성", "게임 요약 · 핵심 인사이트", "전체 분석 리포트 · 성향 궤적"],
  },
  {
    tier: 1, title: "상세", price: "4,900원", tone: "#3A6EA5", icon: "gem",
    stack: "무료 전부 포함",
    lines: ["전 턴 핵심 요약", "최선·최악 선택 수치 비교", "현실 경제 연결 코칭"],
  },
  {
    tier: 2, title: "프리미엄", price: "9,900원", tone: "#B87A14", icon: "crown",
    stack: "무료 + 상세 전부 포함",
    lines: ["페르소나 진단 · 4축 성향", "카드형 시각화", "Opus 심층 코칭 리포트"],
  },
];

function DebriefTierChooser({ selectedTier = 0, onSelect, hasText = {}, loadingTier = null }) {
  return (
    <div
      style={{
        marginTop: 4, marginBottom: 14, padding: "13px 13px 12px", borderRadius: 16,
        background: "linear-gradient(150deg, #FFFDF7 0%, #F8F2E4 100%)",
        border: "1px solid #E7DCC6", boxShadow: "0 8px 22px -20px rgba(60,44,20,0.8)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
        <Doodle name="gem" size={14} tone="#8C6412" />
        <div style={{ fontSize: 13, fontWeight: 900, color: "var(--text-1)" }}>코칭 리포트 선택</div>
      </div>
      <div style={{ fontSize: 9.5, color: "var(--text-2)", lineHeight: 1.55, marginBottom: 10 }}>
        <strong style={{ color: "#2E7D63" }}>무료</strong> ⊂ <strong style={{ color: "#3A6EA5" }}>상세</strong> ⊂{" "}
        <strong style={{ color: "#B87A14" }}>프리미엄</strong> — 위 단계를 고르면 앞 단계 내용이{" "}
        <strong>모두 함께</strong> 나옵니다.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {DEBRIEF_PLAN.map((plan) => {
          const isActive = selectedTier === plan.tier;
          const isLoading = loadingTier === plan.tier;
          const ready = plan.tier === 0 ? true : !!hasText[plan.tier === 1 ? "detail" : "premium"];
          return (
            <button
              key={plan.tier}
              type="button"
              onClick={() => onSelect?.(plan.tier)}
              aria-pressed={isActive}
              style={{
                position: "relative", textAlign: "left", padding: "9px 8px 8px",
                borderRadius: 11, cursor: loadingTier != null && !isLoading ? "progress" : "pointer",
                border: `1.5px solid ${isActive ? plan.tone : plan.tone + "38"}`,
                background: isActive ? plan.tone + "16" : "#FFFFFFAA",
                boxShadow: isActive ? `0 0 0 2px ${plan.tone}22` : "none",
                display: "flex", flexDirection: "column", gap: 3,
                opacity: loadingTier != null && !isLoading ? 0.55 : 1,
                transition: "all .15s ease",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <Doodle name={plan.icon} size={12} tone={plan.tone} />
                <span style={{ fontSize: 10.5, fontWeight: 900, color: plan.tone }}>{plan.title}</span>
              </div>
              <div style={{ fontSize: 12, fontWeight: 900, color: "var(--text-1)", letterSpacing: "-0.3px" }}>
                {plan.price}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 1.5, marginTop: 1 }}>
                {plan.lines.map((line) => (
                  <span key={line} style={{ fontSize: 8.3, color: "var(--text-3)", lineHeight: 1.35 }}>
                    · {line}
                  </span>
                ))}
              </div>
              <div
                style={{
                  marginTop: 3, alignSelf: "flex-start", padding: "1.5px 6px", borderRadius: 999,
                  fontSize: 7.8, fontWeight: 800,
                  color: isActive ? "#FFFDF7" : plan.tone,
                  background: isActive ? plan.tone : plan.tone + "14",
                  border: `1px solid ${plan.tone}40`,
                }}
              >
                {isLoading ? "만드는 중..." : isActive ? "선택됨" : ready ? "보기" : plan.tier === 0 ? "기본" : "잠금 해제"}
              </div>
              {plan.stack && (
                <div style={{ fontSize: 7.5, color: plan.tone, fontWeight: 700, opacity: 0.85 }}>
                  {plan.stack}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 🎯 InlineDebriefSection: 플레이 모드 인라인 디브리핑 (저장 후)
// ═══════════════════════════════════════════════════
// - "📋 총평" 무료 분석 1회 진행 (runFullAnalysis)
// - 결과는 savedGameKey의 Supabase에 analysis로 저장
// - 프로필에서 재호출 없이 다시 볼 수 있도록
// - 🆕 분석 후 무료 요약/상세(4,900원)/프리미엄(9,900원) 피드백 + 카카오 공유 추가
function InlineDebriefSection({ gameKey, results, version, turns, gameSnapshot, turnLog = null, ownerId = null, onAnalysisSaved = null, onReviewPrompt = null, playSessionId = null }) {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState("");

  // 🧠 분석은 컴포넌트 밖(모듈 작업 레지스트리)에서 돌아간다.
  //    → 후기를 쓰러 다른 화면으로 가거나 탭을 바꿔도 분석은 계속되고,
  //      돌아오면 진행 중/완료 상태가 그대로 이어진다.
  const debriefJob = useDebriefJob(gameKey);
  const jobRunning = debriefJob?.status === "running";
  const jobDone = debriefJob?.status === "done" && !!debriefJob.analysis;

  // 🆕 티어별 피드백 상태
  // { free: "...", detail: "...", premium: "..." } 형태로 캐시
  const [feedbackCache, setFeedbackCache] = useState({});
  const [feedbackLoading, setFeedbackLoading] = useState(null); // 로딩 중인 tier (0, 1, 2)
  const [activeTier, setActiveTier] = useState(null); // 현재 표시 중인 tier
  const [feedbackError, setFeedbackError] = useState("");
  const [kakaoLoading, setKakaoLoading] = useState(false);

  // 🆕 시작 나이 — 모든 디브리핑은 25세에서 동일하게 시작 (고정)
  // (예전 localStorage 입력값/모달은 사용하지 않는다)
  const [startAge] = useState(DEBRIEF_START_AGE);

  // 다른 화면에 있다가 돌아온 경우: 이미 끝난 분석 결과를 그대로 표시
  useEffect(() => {
    if (!jobDone || analysis) return;
    try {
      setAnalysis(debriefJob.analysis);
      setFeedbackCache(prev => ({ ...prev, free: generateFreeFeedback(results, turns) }));
      setActiveTier(prev => (prev == null ? 0 : prev));
    } catch (e) { /* ignore */ }
  }, [jobDone, analysis, debriefJob, results, turns]);

  // 🆕 이전에 만들어 둔 상세·프리미엄 코칭이 있으면 불러온다 (다시 결제하지 않고 보기)
  useEffect(() => {
    if (!gameKey || typeof localStorage === "undefined") return;
    try {
      const hydrated = {};
      const raw = localStorage.getItem(gameKey);
      if (raw) {
        const payload = JSON.parse(raw);
        const fb = payload?.debriefData?.feedback || {};
        for (const k of ["free", "detail", "premium"]) {
          if (fb[k]?.text) hydrated[k] = fb[k].text;
        }
      }
      for (const k of ["free", "detail", "premium"]) {
        if (hydrated[k]) continue;
        try {
          const v = localStorage.getItem(`debrief-永:${gameKey}:${k}`);
          if (v) {
            const d = JSON.parse(v);
            if (d?.text) hydrated[k] = d.text;
          }
        } catch { /* ignore */ }
      }
      if (Object.keys(hydrated).length === 0) return;
      setFeedbackCache(prev => ({ ...hydrated, ...prev }));
      if (hydrated.premium) setActiveTier(prev => (prev == null || prev < 2 ? 2 : prev));
      else if (hydrated.detail) setActiveTier(prev => (prev == null || prev < 1 ? 1 : prev));
    } catch { /* ignore */ }
  }, [gameKey]);

  // 분석이 오류로 끝났으면 화면에 알린다
  useEffect(() => {
    if (debriefJob?.status === "error" && debriefJob.error) setError(debriefJob.error);
  }, [debriefJob?.status, debriefJob?.error]);

  // 🆕 이번 판의 사분면 위치 — 지난 판(로컬 백업)과 이어서 그린다
  const debriefTrajectory = useMemo(() => {
    try {
      const past = gamesFromLocalStorage(30, ownerId);
      // results는 디브리핑 프롬프트용으로 변환된 배열(action이 card._action으로 들어감)이라
      // 페르소나 역산에는 원본 turnLog를 쓴다.
      const rawLog = Array.isArray(turnLog) && turnLog.length > 0
        ? turnLog
        : (Array.isArray(results) ? results : []);
      const current = {
        key: gameKey || "current",
        turnLog: rawLog,
        ...(gameSnapshot || {}),
      };
      return computeTrajectory(past, {
        limit: 12,
        currentGame: current,
        currentLabel: "이번 판",
      });
    } catch (e) {
      console.warn("[InlineDebrief] 궤적 계산 실패:", e?.message);
      return [];
    }
  }, [gameKey, results, gameSnapshot, turnLog, ownerId]);
  const debriefTrajectorySummary = useMemo(
    () => summarizeTrajectory(debriefTrajectory),
    [debriefTrajectory]
  );

  // 컴포넌트 마운트 시 시작 나이는 항상 25세 고정 (별도 복원 없음)

  // 🧩 실제 분석 작업 (모듈 레지스트리에서 실행)
  // 모달에서 나이 확인 후 호출되는 실제 분석 함수
  const runAnalysisNow = async (effectiveStartAge) => {
    if (loading) return;
    if (!results || results.length === 0) {
      setError("턴 기록이 없어 분석을 생성할 수 없습니다.");
      return;
    }

    setLoading(true);
    setError("");
    
    // 🆕 (2025-05) 디브리핑 시작 직전 - 백그라운드 큐 강제 플러시
    // "동기화 보장 모드": 큐의 모든 항목이 Supabase에 저장되도록 강제 대기
    // 실패해도 디브리핑은 진행 (localStorage에는 있음) - 다음 자동 재시도에 맡김
    try {
      const queueBefore = getSyncQueue();
      if (queueBefore.length > 0) {
        console.log(`[InlineDebrief] 🔄 디브리핑 시작 전 큐 플러시 시도 (${queueBefore.length}개)`);
        setError(" 데이터 동기화 중... (잠시만 기다려주세요)");
        const flushResult = await flushSyncQueue({ maxWaitMs: 15000 });
        setError("");  // 플러시 끝나면 메시지 클리어
        if (flushResult.success) {
          console.log(`[InlineDebrief] ✅ 큐 플러시 완료 (${flushResult.processed}개)`);
        } else {
          console.warn(`[InlineDebrief] ⚠️ 큐 일부 미동기화 (${flushResult.failed}개) - 백그라운드 워커가 계속 재시도`);
          // 디브리핑은 진행 - 데이터는 localStorage에 있음
        }
      }
    } catch (flushErr) {
      console.warn("[InlineDebrief] 큐 플러시 중 에러 (계속 진행):", flushErr.message);
    }
    
    try {
      const simText = buildPromptText(results, version, turns);
      console.log(`[InlineDebrief] 📋 총평 runFullAnalysis 호출 시작 (gameKey=${gameKey}, startAge=${effectiveStartAge})`);
      const fullAnalysis = await runFullAnalysis({ simText, version, turns, results, startAge: effectiveStartAge });
      console.log("[InlineDebrief] ✅ 총평 생성 성공 — phases:", fullAnalysis?.phases?.length, "lessons:", fullAnalysis?.lessons?.length);

      // 🆕 6 Levels 진단을 게임 데이터로 계산 (정확한 수치 기반)
      const fin = computeFinancialSnapshot(gameSnapshot || {});
      fullAnalysis.financialLevel = {
        ...diagnoseFinancialLevel({
          passiveIncome: fin.passiveIncome,
          totalExpense: fin.totalExpense,
          cash: fin.cash,
          assets: fin.assets,
          bankLoan: fin.bankLoan,
          jobName: gameSnapshot?.job || "",
        }),
        snapshot: fin,
      };
      console.log("[InlineDebrief] 6 Levels 진단:", fullAnalysis.financialLevel.level, fullAnalysis.financialLevel.levelName);

      // 🆕 무료(자동) 요약 — 디브리핑 진입과 동시에 생성·표시 (추가 클릭 없음)
      const freeSummary = generateFreeFeedback(results, turns);
      setFeedbackCache(prev => ({ ...prev, free: freeSummary }));
      setActiveTier(prev => (prev == null ? 0 : prev));

      setAnalysis(fullAnalysis);

      // 🆕 저장된 게임 키가 있으면 그 게임에 analysis 추가 저장
      if (gameKey && typeof window !== "undefined" && window.storage) {
        try {
          console.log(`[InlineDebrief] 💾 저장 시도: ${gameKey}에 analysis 병합...`);
          // 1) 현재 저장된 게임 불러오기
          const existing = await Promise.race([
            window.storage.get(gameKey),
            new Promise((_, rej) => setTimeout(() => rej(new Error("get timeout")), 10000)),
          ]);
          let payload = null;
          if (existing && existing.value) {
            try { payload = JSON.parse(existing.value); }
            catch (e) { console.warn("[InlineDebrief] payload 파싱 실패:", e.message); }
          }
          // 2) analysis 병합
          if (payload) {
            payload.debriefData = {
              ...(payload.debriefData || {}),
              analysis: fullAnalysis,
              analysisAt: new Date().toISOString(),
              feedback: {
                ...(payload.debriefData?.feedback || {}),
                // 🆕 무료 요약은 자동 생성되어 바로 저장된다
                free: payload.debriefData?.feedback?.free?.text
                  ? payload.debriefData.feedback.free
                  : { text: freeSummary, generatedAt: new Date().toISOString() },
                analysis: { text: "", generatedAt: new Date().toISOString() },
              },
            };
          } else {
            // 게임 데이터가 없으면 analysis만 가지고 있는 경량 payload
            payload = {
              debriefData: {
                analysis: fullAnalysis,
                analysisAt: new Date().toISOString(),
                feedback: { analysis: { text: "", generatedAt: new Date().toISOString() } },
              },
            };
          }
          const newPayloadStr = JSON.stringify(payload);

          // 3) localStorage 저장 (안전망)
          try { localStorage.setItem(gameKey, newPayloadStr); } catch (_) {}

          // 4) Supabase 저장
          await Promise.race([
            window.storage.set(gameKey, newPayloadStr),
            new Promise((_, rej) => setTimeout(() => rej(new Error("set timeout")), 30000)),
          ]);
          console.log(`[InlineDebrief] ✅ analysis 저장 완료: ${gameKey}`);
        } catch (saveErr) {
          console.warn("[InlineDebrief] analysis 저장 실패 (화면 표시는 계속):", saveErr.message);
        }
      } else {
        console.warn("[InlineDebrief] gameKey 또는 window.storage 없음 — 저장 skip");
      }

      // 🆕 디브리핑 완료 = 진행 중 세션 정리 시점
      try { onAnalysisSaved?.(); } catch (e) { /* ignore */ }

      return fullAnalysis;
    } catch (err) {
      console.error("[InlineDebrief] 총평 실패:", err);
      setError(err.message || "분석 생성 중 오류가 발생했습니다.");
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // 🧩 공개 진입점 — 모듈 작업 레지스트리로 실행한다.
  //    (화면을 벗어나도 분석이 계속되도록 컴포넌트 수명과 분리)
  const performAnalysis = (effectiveStartAge = DEBRIEF_START_AGE) => {
    if (!results || results.length === 0) {
      setError("턴 기록이 없어 분석을 생성할 수 없습니다.");
      return;
    }
    const key = gameKey || `inline-debrief:${playSessionId || "current"}`;
    setError("");
    startDebriefJob(key, () => runAnalysisNow(effectiveStartAge)).catch(() => {});
  };

  // 🆕 티어별 피드백 생성 핸들러 (0 = 무료·자동, 1 = 상세·Sonnet, 2 = 프리미엄·Opus)
  // 가격은 환율 계산 없이 원화 고정가로 표기한다 (상세 4,900원 · 프리미엄 9,900원).
  const tierMeta = (t) => ({
    0: { cacheKey: "free", name: "무료 요약", price: "무료", model: "자동", chars: "500자", time: "즉시" },
    1: {
      cacheKey: "detail", name: "상세 피드백", price: "4,900원", model: "Sonnet", chars: "2,000~2,500자", time: "약 1분",
      desc: "전 턴 핵심 요약과 최선·최악 선택의 수치 비교,\n6 Levels 현재 단계 진단, 현실 경제 연결까지 담은\n상세 코칭 리포트를 생성합니다.",
    },
    2: {
      cacheKey: "premium", name: "프리미엄 피드백", price: "9,900원", model: "Opus", chars: "5,000자", time: "2~3분",
      desc: "페르소나 진단 + 4축 성향 분석 + 카드형 시각화.\n최고 수준의 AI(Opus)로 기요사키 철학 기반\n심층 코칭을 받으실 수 있습니다.\n생성 중에는 화면을 닫지 마세요.",
    },
  }[t] || { cacheKey: "free", name: "무료 요약", price: "무료", model: "자동", chars: "500자", time: "즉시" });

  // 유료 티어는 진행 비밀번호 확인 팝업을 거친 뒤 생성한다.
  const [unlockTier, setUnlockTier] = useState(null);

  // 🎟️ 3티어 선택 — 이미 만든 단계는 바로 보여주고, 없으면 비밀번호 확인 후 생성
  const selectTier = (tier) => {
    if (feedbackLoading !== null) return;
    if (tier === 0) {
      setActiveTier(0);
      return;
    }
    const meta = tierMeta(tier);
    if (feedbackCache[meta.cacheKey]) {
      setActiveTier(tier);
      return;
    }
    setUnlockTier(tier);
  };

  // 앞 단계 → 뒷 단계 순서로 만들고, 단계마다 만든 만큼 먼저 보여준다.
  // (프리미엄을 고르면 상세가 없을 때 상세부터 만들고 이어서 프리미엄을 만든다 — 누적 포함)
  const runFeedbackChain = async (targetTier) => {
    if (targetTier === 0) {
      setActiveTier(0);
      return;
    }
    for (let t = 1; t <= targetTier; t++) {
      const meta = tierMeta(t);
      if (feedbackCache[meta.cacheKey]) continue;
      const text = await runFeedback(t);
      if (!text) return; // 실패한 단계에서 멈춤 (앞에서 만든 것은 그대로 보임)
      if (t < targetTier) setActiveTier(t);
    }
    setActiveTier(targetTier);
    try {
      document.getElementById("cf-debrief-coaching")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch { /* ignore */ }
  };

  const runFeedback = async (tier) => {
    if (feedbackLoading !== null) return null;
    const meta = tierMeta(tier);

    setFeedbackLoading(tier);
    setFeedbackError("");
    try {
      let feedbackText;
      if (tier === 0) {
        // 무료 요약 — 즉시 생성 (텍스트 기반)
        feedbackText = generateFreeFeedback(results, turns);
      } else {
        // 유료 — API 호출
        const simText = buildPromptText(results, version, turns);
        const extraContext = analysis ? buildCompactSummary(analysis) : "";
        feedbackText = await generatePaidFeedback({
          tier,
          version,
          turns,
          simText,
          extraContext,
          turnLog: gameSnapshot?.turnLog || null,
          gameSnapshot,
          // 🆕 시작 나이 전달 (30세 시작이면 프롬프트도 30세 기준으로)
          startAge,
        });
      }

      if (!feedbackText) throw new Error("피드백이 비어 있습니다");

      // 캐시 저장
      setFeedbackCache(prev => ({ ...prev, [meta.cacheKey]: feedbackText }));
      setActiveTier(tier);

      // 🛡️ 4중 영구 저장 (localStorage + 박제 키 + IndexedDB + Supabase)
      if (gameKey && typeof window !== "undefined") {
        try {
          const storageRaw = await window.storage?.get(gameKey);
          if (storageRaw?.value) {
            const payload = JSON.parse(storageRaw.value);
            const updatedDebrief = {
              ...(payload.debrief || {}),
              feedback: feedbackText,
              feedbackTier: tier,
            };
            // debriefData (티어별 누적)
            const dd = payload.debriefData || { feedback: { free: null, detail: null, premium: null } };
            dd.feedback = { ...dd.feedback, [meta.cacheKey]: { text: feedbackText, generatedAt: new Date().toISOString() } };
            const newPayload = JSON.stringify({ ...payload, debrief: updatedDebrief, debriefData: dd });

            try { localStorage.setItem(gameKey, newPayload); } catch {}
            try { localStorage.setItem(`debrief-永:${gameKey}:${meta.cacheKey}`, JSON.stringify({ gameKey, tier: meta.cacheKey, text: feedbackText, generatedAt: new Date().toISOString() })); } catch {}
            try { await window.storage.set(gameKey, newPayload); } catch {}
            console.log(`[InlineDebrief] ✅ ${meta.cacheKey} 피드백 저장 완료`);
          }
        } catch (saveErr) {
          console.warn(`[InlineDebrief] 피드백 저장 실패 (화면 표시는 계속):`, saveErr.message);
        }
      }
      return feedbackText;
    } catch (e) {
      console.error("[InlineDebrief] 피드백 생성 실패:", e);
      setFeedbackError(e.message || "피드백 생성 실패");
      return null;
    } finally {
      setFeedbackLoading(null);
    }
  };

  // 🆕 카카오톡 공유 핸들러
  const handleKakaoShare = async () => {
    if (kakaoLoading) return;
    if (activeTier === null || !feedbackCache) {
      alert("먼저 피드백을 생성해주세요.");
      return;
    }
    const cacheKey = tierMeta(activeTier).cacheKey;
    const text = feedbackCache[cacheKey];
    if (!text) {
      alert("표시할 피드백이 없습니다.");
      return;
    }

    const kakaoKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!kakaoKey) {
      alert(" 카카오톡 공유 기능이 아직 설정되지 않았습니다.");
      return;
    }

    setKakaoLoading(true);
    try {
      // 1. 공유 링크 생성
      console.log("[InlineDebrief 카카오 공유] 1단계: 공유 링크 생성 중...");
      // 🆕 createShareLink가 { url, error } 형식 반환
      const shareResult = await createShareLink({
        gameKey: gameKey || null,
        version,
        job: gameSnapshot?.job || "캐쉬플로우",
        turnCount: turns,
        escaped: gameSnapshot?.escaped || false,
        datePlayed: new Date().toISOString().slice(0, 10),
        analysis: analysis || null,
        feedbackText: text,
        feedbackTier: activeTier,
        personaKey: gameSnapshot?.personaKey || null,
        personaName: gameSnapshot?.personaName || null,
      });
      if (shareResult?.error) {
        console.warn("[InlineDebrief 카카오 공유] 링크 생성 실패:", shareResult.error);
      }
      const finalUrl = shareResult?.url || "https://cashflow-coach.vercel.app";

      // 2. Kakao SDK 로드 (1회만)
      if (!window.Kakao) {
        await new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.2/kakao.min.js";
          script.integrity = "sha384-TiCUE00h649CAMonG018J2ujOgDKW/kVWlChEuu4jK2vxfAAD0eZxzCKakxg55G4";
          script.crossOrigin = "anonymous";
          script.onload = resolve;
          script.onerror = () => reject(new Error("Kakao SDK 로드 실패"));
          document.head.appendChild(script);
        });
      }
      if (!window.Kakao.isInitialized()) window.Kakao.init(kakaoKey);

      const tierLabel = activeTier === 0 ? "무료 요약" : activeTier === 1 ? "상세 피드백" : "프리미엄 피드백";
      const tierIcon = activeTier === 0 ? "" : activeTier === 1 ? "" : "";
      const job = gameSnapshot?.job || "캐쉬플로우";
      const snippet = text.length > 200 ? text.substring(0, 200) + "..." : text;

      const PROD_DOMAIN = "https://cashflow-coach.vercel.app";

      console.log("[InlineDebrief 카카오 공유] 2단계: 카카오 전송, URL:", finalUrl);

      window.Kakao.Share.sendDefault({
        objectType: "feed",
        content: {
          title: `${tierIcon} ${tierLabel} - ${job}`,
          description: ` ${new Date().toLocaleDateString("ko-KR")} · ${version} · ${turns}턴\n\n${snippet}`,
          imageUrl: `${PROD_DOMAIN}/og-image.png`,
          link: { mobileWebUrl: finalUrl, webUrl: finalUrl },
        },
        buttons: [{
          title: "디브리핑 전체 보기",
          link: { mobileWebUrl: finalUrl, webUrl: finalUrl },
        }],
      });
    } catch (e) {
      console.error("[InlineDebrief] 카카오 공유 실패:", e);
      alert(" 카카오톡 공유 실패: " + (e.message || "알 수 없는 오류"));
    } finally {
      setKakaoLoading(false);
    }
  };

  // 분석 결과가 있으면 AnalysisReport 렌더링
  if (analysis) {
    const viewTier = activeTier ?? 0;
    const deepestText = feedbackCache[tierMeta(viewTier).cacheKey] || null;
    const tierTone = { 1: "#3A6EA5", 2: "#B87A14" };

    return (
      <div id="cf-debrief" style={{ marginTop: 20 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#7C5AA6", marginBottom: 8 }}>
           디브리핑 분석 — 완료 
        </div>
        <div style={{ fontSize: 10, color: "var(--text-2)", marginBottom: 10 }}>
          이 분석은 자동 저장되어 프로필 탭에서 언제든 다시 볼 수 있습니다
        </div>

        {/* ═══ ① 코칭 리포트 3티어 선택 — 화면 맨 위 ═══ */}
        <DebriefTierChooser
          selectedTier={viewTier}
          onSelect={selectTier}
          hasText={feedbackCache}
          loadingTier={feedbackLoading}
        />

        {/* ═══ ② 누적 코칭 리포트 — 무료 ⊂ 상세 ⊂ 프리미엄 ═══ */}
        <div
          id="cf-debrief-coaching"
          style={{ display: "flex", flexDirection: "column", gap: 10, scrollMarginTop: 12 }}
        >
          {/* 무료(자동) — 어떤 단계를 골라도 항상 표시 */}
          <section
            style={{
              padding: "13px 14px", borderRadius: 14,
              background: "linear-gradient(160deg, #FFFDF7 0%, #F7F2E4 100%)",
              border: "1px solid #2E7D6330",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 7 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <Doodle name="memo" size={13} tone="#2E7D63" />
                <span style={{ fontSize: 11.5, fontWeight: 900, color: "#2E7D63" }}>무료 (자동) · 기본 브리핑</span>
              </div>
              <span style={{
                fontSize: 8, fontWeight: 800, color: "#2E7D63", padding: "2px 7px",
                borderRadius: 999, background: "#2E7D6314", border: "1px solid #2E7D6335",
              }}>항상 포함</span>
            </div>
            {feedbackCache.free ? (
              <div style={{
                fontSize: 12, lineHeight: 1.72, color: "var(--text-1b)",
                whiteSpace: "pre-wrap", wordBreak: "break-word",
              }}>
                {feedbackCache.free}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: "var(--text-3)" }}>무료 요약을 준비하고 있습니다…</div>
            )}
            <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 8, lineHeight: 1.5 }}>
              아래 <strong>전체 분석 리포트</strong>와 <strong>성향 궤적</strong>까지 함께 기본으로 제공됩니다.
            </div>
          </section>

          {/* 상세·프리미엄 — 선택한 단계까지 누적 */}
          {[1, 2]
            .filter((t) => viewTier >= t)
            .map((t) => {
              const m = tierMeta(t);
              const tone = tierTone[t];
              const text = feedbackCache[m.cacheKey];
              const isLoading = feedbackLoading === t;
              const isPremium = t === 2;
              const personaSplit = isPremium && text
                ? extractPersonaFromText(text)
                : { cleanedText: text || "", personaData: null };
              return (
                <section
                  key={t}
                  style={{
                    padding: "13px 14px", borderRadius: 14,
                    background: isPremium
                      ? "linear-gradient(160deg, #FFFBF2 0%, #FBF1DC 100%)"
                      : "var(--bg)",
                    border: `1px solid ${tone}38`,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <Doodle name={isPremium ? "crown" : "gem"} size={13} tone={tone} />
                      <span style={{ fontSize: 11.5, fontWeight: 900, color: tone }}>
                        {m.name} · {m.price}
                      </span>
                    </div>
                    <span style={{
                      fontSize: 8, fontWeight: 800, color: tone, padding: "2px 7px",
                      borderRadius: 999, background: `${tone}14`, border: `1px solid ${tone}35`,
                    }}>{isPremium ? "무료 + 상세 포함" : "무료 포함"}</span>
                  </div>

                  {text ? (
                    isPremium ? (
                      <div style={{ maxHeight: 720, overflow: "auto" }}>
                        <FeedbackSections text={personaSplit.cleanedText} />
                        {personaSplit.personaData?.name && (
                          <PersonaCard
                            personaName={personaSplit.personaData.name}
                            personaClass={personaSplit.personaData.class}
                            evidence={personaSplit.personaData.evidence}
                            meaning={personaSplit.personaData.meaning}
                            nextStep={personaSplit.personaData.nextStep}
                            traits={personaSplit.personaData.traits}
                          />
                        )}
                      </div>
                    ) : (
                      <div style={{
                        fontSize: 12, lineHeight: 1.72, color: "var(--text-1b)",
                        whiteSpace: "pre-wrap", wordBreak: "break-word",
                        maxHeight: 640, overflow: "auto",
                      }}>
                        {text}
                      </div>
                    )
                  ) : isLoading ? (
                    <div style={{ padding: "14px 10px", textAlign: "center", fontSize: 11.5, color: tone, fontWeight: 700 }}>
                      {isPremium && !feedbackCache.detail
                        ? "상세 코칭 → 프리미엄 순서로 만들고 있습니다 (약 2~4분)"
                        : `만드는 중… (${m.time})`}
                      <div style={{ marginTop: 5, fontSize: 9.5, color: "var(--text-3)", fontWeight: 500 }}>
                        화면을 닫아도 분석은 백그라운드에서 계속됩니다
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectTier(t)}
                      style={{
                        width: "100%", padding: "11px 12px", borderRadius: 10,
                        border: `1px solid ${tone}50`, background: `${tone}10`,
                        color: tone, fontSize: 11.5, fontWeight: 800, cursor: "pointer",
                      }}
                    >
                      {isPremium ? "프리미엄 심층 코칭 만들기" : "상세 코칭 만들기"} · {m.price}
                    </button>
                  )}
                </section>
              );
            })}

          {feedbackError && (
            <div style={{
              padding: "8px 12px", borderRadius: 8,
              background: "#AD342715", border: "1px solid #AD342750",
              color: "#B4574A", fontSize: 11,
            }}>
               {feedbackError}
            </div>
          )}
        </div>

        {/* ═══ ③ 전체 분석 리포트 (무료) ═══ */}
        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 900, color: "var(--text-1)" }}>전체 분석 리포트</span>
            <span style={{
              fontSize: 8, fontWeight: 800, color: "#2E7D63", padding: "2px 7px",
              borderRadius: 999, background: "#2E7D6314", border: "1px solid #2E7D6335",
            }}>무료</span>
          </div>
          <AnalysisReport analysis={analysis} turns={turns} gameSnapshot={gameSnapshot} />
        </div>

        {/* 🆕 성향 궤적 — 지난 판들과 이번 판을 8대 성향 바운더리에 이어 그린다 */}
        {debriefTrajectory.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <PersonaTrajectoryCard
              points={debriefTrajectory}
              summary={debriefTrajectorySummary}
              title="성향 궤적"
              subtitle="지난 판들과 이번 판을 8대 성향 바운더리에 이어 그렸습니다 · X축 안정 → 도전 · Y축 저성취 → 고성취"
            />
          </div>
        )}

        {/* 디브리핑 공유 - URL 복사 우선 + 카카오 보조 */}
        {deepestText && (
          <div style={{ marginTop: 14 }}>
            <ShareButtonGroup
              context="InlineDebrief"
              shareData={{
                gameKey: gameKey || null,
                version,
                job: gameSnapshot?.job || "캐쉬플로우",
                turnCount: turns,
                escaped: gameSnapshot?.escaped || false,
                datePlayed: new Date().toISOString().slice(0, 10),
                analysis: analysis || null,
                feedbackText: deepestText,
                feedbackTier: viewTier,
                personaKey: gameSnapshot?.personaKey || null,
                personaName: gameSnapshot?.personaName || null,
              }}
              kakaoTemplate={{
                title: `${viewTier === 0 ? "무료 요약" : viewTier === 1 ? "상세 피드백" : "프리미엄 피드백"} - ${gameSnapshot?.job || "캐쉬플로우"}`,
                description: ` ${new Date().toLocaleDateString("ko-KR")} · ${version} · ${turns}턴`,
              }}
            />
          </div>
        )}

        {/* 유료 티어 진행 비밀번호 확인 — 확인하면 앞 단계부터 차례로 생성 (누적) */}
        {unlockTier !== null && (
          <DebriefUnlockModal
            tier={tierMeta(unlockTier)}
            submitting={feedbackLoading !== null}
            onCancel={() => setUnlockTier(null)}
            onConfirm={() => {
              const nextTier = unlockTier;
              setUnlockTier(null);
              runFeedbackChain(nextTier);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div id="cf-debrief" style={{
      marginTop: 16,
      padding: "22px 20px 20px",
      borderRadius: 22,
      background: "linear-gradient(160deg, #fffdf7 0%, #f8f2e4 100%)",
      border: "1px solid var(--border)",
      textAlign: "center",
      boxShadow: "var(--shadow-card)",
    }}>
      <div style={{ width: 168, maxWidth: "46%", margin: "-14px auto 2px" }}>
        <Illustration src="/illustrations/coaching-note.webp" className="cf-illust--fade" alt="" />
      </div>
      <div style={{ fontSize: 15, color: "var(--emerald)", fontWeight: 900, marginBottom: 6 }}>
        디브리핑 분석
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.75, marginBottom: 14 }}>
        AI가 당신의 {turns}턴 플레이를 분석하여<br/>
        전 생애 자산 흐름 · 최상/최악 비교 · 5가지 교훈을 제공합니다
      </div>

      {error && (
        <div style={{
          marginBottom: 10, padding: "8px 12px", borderRadius: 6,
          background: "#AD342715", border: "1px solid #AD342750",
          color: "#B4574A", fontSize: 11, textAlign: "left",
        }}>
           {error}
        </div>
      )}

      <button
        onClick={() => performAnalysis(DEBRIEF_START_AGE)}
        disabled={loading || jobRunning}
        className="cf-cta"
        style={{
          width: "100%", padding: "13px 20px", borderRadius: 14,
          fontSize: 13.5, fontWeight: 800, cursor: (loading || jobRunning) ? "not-allowed" : "pointer",
        }}
      >
        {(loading || jobRunning) ? " 분석 중... (약 1~2분)" : (error ? " 다시 분석하기" : " 디브리핑 분석 시작")}
      </button>

      {/* 🆕 분석을 기다리는 동안 — 후기 쓰러 가기 + 돌아오기 */}
      {(loading || jobRunning) && (
        <div style={{
          marginTop: 12, padding: "12px 14px", borderRadius: 12,
          background: "#3A6EA510", border: "1px dashed #3A6EA555", textAlign: "left",
        }}>
          <div style={{ fontSize: 11.5, color: "#2F5F8F", fontWeight: 800, marginBottom: 4 }}>
             분석은 백그라운드에서 계속 돌아갑니다
          </div>
          <div style={{ fontSize: 10.5, color: "var(--text-3)", lineHeight: 1.6, marginBottom: 8 }}>
            기다리는 동안 후기를 남겨 주세요. 다른 화면으로 가셔도 분석은 멈추지 않고,
            끝나면 알려 드립니다.
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {onReviewPrompt && (
              <button
                onClick={() => onReviewPrompt(playSessionId)}
                style={{
                  padding: "8px 12px", borderRadius: 999, border: "none",
                  background: "linear-gradient(135deg, #B87A14, #C0392B)", color: "#fff",
                  fontSize: 11, fontWeight: 800, cursor: "pointer",
                }}
              >✍ 기다리는 동안 후기 남기기</button>
            )}
            <a
              href="#cf-debrief"
              style={{
                padding: "8px 12px", borderRadius: 999, border: "1px solid #3A6EA555",
                background: "var(--surface)", color: "#2F5F8F",
                fontSize: 11, fontWeight: 700, textDecoration: "none",
              }}
            >디브리핑 화면에 머물기</a>
          </div>
        </div>
      )}

      <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 10 }}>
         무료 · 한 번 생성되면 영구 저장되어 프로필에서 다시 볼 수 있습니다
      </div>
    </div>
  );
}


// ═══════════════════════════════════════════════════
// 🎨 AnalysisReport: 디브리핑 풀 분석 렌더링 (export, 재사용 가능)
// ═══════════════════════════════════════════════════
// 사용처: DebriefSection 내부 + MyHistoryTab의 모달
// 🆕 gameSnapshot 추가: financialLevel.snapshot이 없을 때 즉석 계산용 (이전 버전 호환)
export function AnalysisReport({ analysis: analysisRaw, turns, startAge = DEBRIEF_START_AGE, gameSnapshot = null }) {
const [bestWorstTab, setBestWorstTab] = useState("cf");
const phaseColors = ["#2E7D63","#3A6EA5","#6B5AA6","#B87A14","#C0392B"];
if (!analysisRaw) return null;

  // 🆕 financialLevel이 있는데 snapshot이 없으면 자동 보강 (이전 버전 디브리핑 호환)
  // gameSnapshot이 전달됐을 때만 보강 가능. 없으면 진단 근거 데이터 카드는 안 보임.
  let analysis = analysisRaw;
  if (analysisRaw.financialLevel && !analysisRaw.financialLevel.snapshot && gameSnapshot) {
    try {
      const fin = computeFinancialSnapshot(gameSnapshot);
      analysis = {
        ...analysisRaw,
        financialLevel: {
          ...analysisRaw.financialLevel,
          snapshot: fin,
        },
      };
      console.log("[AnalysisReport] 🔧 financialLevel.snapshot 자동 보강 완료");
    } catch (e) {
      console.warn("[AnalysisReport] snapshot 보강 실패:", e.message);
    }
  }
  const bp = analysis.bestPath || [];
  const wp = analysis.worstPath || [];
  // 🆕 사용자 피드백 반영 (2025-05): 그래프 표시 조건 변경
  // 이전: 10턴 이상 + 거래 있어야 표시 → 거래 없으면 그래프 안 보임
  // 이번: 기회 카드 자체가 있으면 표시 (매수=최상 / 패스=최악 비교 가능)
  //   - bestPath나 worstPath 둘 중 하나라도 의미있는 값이면 그래프 표시
  //   - 둘 다 0이면 = 기회 카드 자체가 없었음 → 안내 메시지
  const hasAnyValue = (arr) => arr.some(p => (p.cf || 0) !== 0 || (p.asset || 0) !== 0);
  const hasOpportunity = hasAnyValue(bp) || hasAnyValue(wp);  // 기회 카드 발생 여부
  const hasPaths = bp.length > 0 && wp.length > 0 && hasOpportunity;
  // 호환성 유지 (기존 변수명 그대로)
  const hasData = hasPaths;
  const hasEnoughTurns = true;  // 더 이상 턴 수 제한 없음
  const MIN_TURNS_FOR_GRAPH = 0;  // 호환성 유지

  // 🆕 디버그: 그래프 표시 조건 로그
  if (typeof window !== "undefined") {
    console.log("[AnalysisReport] 📈 그래프 조건 검사 (v2 - 기회카드 기반):", {
      bestPathLength: bp.length,
      worstPathLength: wp.length,
      hasBestValue: hasAnyValue(bp),
      hasWorstValue: hasAnyValue(wp),
      hasOpportunity,
      turns,
      hasPaths,
      decision: hasPaths ? " 그래프 표시" : " 기회 카드 없음 → 안내",
    });
  }

  // 🔧 턴 시간축 기반으로 bp/wp 정합성 맞추기
  const allTurns = Array.from(new Set([
    ...bp.map(b => b.turn),
    ...wp.map(w => w.turn),
  ])).sort((a, b) => a - b);

  // ageAtTurn 공식: 40년을 totalTurns로 나누기 (computeBestWorstPaths와 동일)
  const yearsPerTurn = Math.round(40 / Math.max(turns, 1) * 10) / 10;
  const ageAtTurnUI = (t) => Math.round(startAge + (t - 0.5) * yearsPerTurn);

  // 각 턴에서 가장 최근(이전까지 누적된) 값 추출 헬퍼
  const getValueAtTurn = (path, turn) => {
    // 누적값만 반환 (age는 턴 기반으로 다시 계산)
    let cf = 0, asset = 0, note = "";
    for (const p of path) {
      if (p.turn <= turn) {
        cf = p.cf || 0;
        asset = p.asset || 0;
        note = p.note || "";
      } else break;
    }
    return { cf, asset, note };
  };

  // 🆕 (2026-05) [PERF-4-B] unifiedRows 및 파생 계산 묶음을 useMemo로
  // 이전: bestWorstTab(useState) 토글마다 unifiedRows.map + flatMap + Math.max(...) 전부 재실행
  //       특히 unifiedRows의 각 row에서 bp.find/wp.find까지 호출 → O(allTurns × bp.length)
  // 이후: [bp, wp, turns, startAge]가 안 바뀌면 통째로 재사용
  // 효과: 디브리핑 화면에서 탭(현금흐름↔자산) 전환 반응성 향상
  const { unifiedRows, maxCF, maxAsset, lastBest, lastWorst } = useMemo(() => {
    // 통합 시간축 데이터
    const rows = allTurns.map(turn => {
      const b = getValueAtTurn(bp, turn);
      const w = getValueAtTurn(wp, turn);
      const bEvent = bp.find(p => p.turn === turn);
      const wEvent = wp.find(p => p.turn === turn);
      return {
        turn,
        age: ageAtTurnUI(turn), // 올바른 공식으로 계산
        bCF: b.cf,
        bAsset: b.asset,
        wCF: w.cf,
        wAsset: w.asset,
        bNote: bEvent?.note || "",
        wNote: wEvent?.note || "",
      };
    });

    // 🔧 max 값 계산 - bp/wp 모두 포함 (정합성)
    const allCFValues = rows.flatMap(r => [Math.abs(r.bCF), Math.abs(r.wCF)]);
    const allAssetValues = rows.flatMap(r => [Math.abs(r.bAsset), Math.abs(r.wAsset)]);
    const mCF = Math.max(...allCFValues, 100);
    const mAsset = Math.max(...allAssetValues, 1000);

    // 최종 누적값
    const lastRow = rows[rows.length - 1] || { bCF: 0, bAsset: 0, wCF: 0, wAsset: 0 };

    return {
      unifiedRows: rows,
      maxCF: mCF,
      maxAsset: mAsset,
      lastBest: { cf: lastRow.bCF, asset: lastRow.bAsset },
      lastWorst: { cf: lastRow.wCF, asset: lastRow.wAsset },
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bp, wp, turns, startAge]);
  // ↑ getValueAtTurn/ageAtTurnUI/allTurns는 매 렌더 재생성되지만 모두 같은 deps에서 파생되므로 deps에 [bp,wp,turns,startAge]면 충분

  return (
    <>
      {/* ── 1. 전 생애 자산 흐름 요약 (phases 있을 때만) ── */}
      {Array.isArray(analysis.phases) && analysis.phases.length > 0 && (
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 14 }}><Doodle name="clipboard" size={14} /> 전 생애 자산 흐름 요약</div>
          {analysis.phases.map((p, i) => (
            <div key={i} style={{ marginBottom: i < 4 ? 14 : 0, paddingBottom: i < 4 ? 14 : 0, borderBottom: i < 4 ? "1px solid var(--surface-2)" : "none" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, background: phaseColors[i] + "20", color: phaseColors[i] }}>{p.title} ({p.age})</span>
                <span style={{ fontSize: 10, color: "var(--text-3b)" }}>{p.turns}</span>
              </div>
              <p style={{ fontSize: 12, color: "var(--text-3)", margin: "4px 0", lineHeight: 1.5 }}>{p.cards}</p>
              <p style={{ fontSize: 12, color: phaseColors[i], margin: 0, fontWeight: 600 }}>{p.verdict}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── 2. 최상의 선택 vs 최악의 선택 비교 그래프 ── */}
      {/* (2025-05) 턴 수 제한 제거. 기회 카드 자체가 없을 때만 안내 표시 */}
      {!hasPaths && Array.isArray(analysis.phases) && analysis.phases.length > 0 && (
      <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid #B87A1440", marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "#8C6412", marginBottom: 6 }}><Doodle name="chart-up" size={14} /> 최상의 선택 vs 최악의 선택</div>
        <div style={{
          padding: "14px 16px", borderRadius: 10, background: "#B87A1410",
          fontSize: 12, color: "#8C6412", lineHeight: 1.6, marginTop: 10,
        }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}><Doodle name="warning" size={13} /> 비교할 기회 카드 없음</div>
          <div style={{ color: "var(--text-body)" }}>
            이번 게임에서는 <strong>현금흐름 자산 기회 카드</strong>가 거의 등장하지 않아 비교 분석이 어렵습니다.
          </div>
          <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 8, paddingTop: 8, borderTop: "1px solid #B87A1430" }}>
             다음 게임에서 OPPORTUNITY 칸에 자주 도착해 부동산/주식/사업 카드를 만나보세요. 매수 vs 패스 비교가 의미를 갖게 됩니다.
          </div>
        </div>
      </div>
      )}

      {/* 비교 그래프 본문 (hasPaths true일 때만) */}
      {hasPaths && (
      <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 6 }}><Doodle name="chart-up" size={14} /> 최상의 선택 vs 최악의 선택</div>
        <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 14 }}>같은 카드를 받았을 때, 선택에 따라 현금흐름이 어떻게 달라지는지 비교합니다.</div>
        {/* 탭 */}
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {[{ key:"cf", label:"월 현금흐름" }, { key:"asset", label:"누적 투자원금" }].map(t => (
            <button key={t.key} onClick={() => setBestWorstTab(t.key)} style={{
              padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer",
              border: bestWorstTab === t.key ? "1px solid #3A6EA5" : "1px solid var(--border)",
              background: bestWorstTab === t.key ? "#3A6EA520" : "var(--surface-2)",
              color: bestWorstTab === t.key ? "#4A76A0" : "var(--text-2)",
            }}>{t.label}</button>
          ))}
        </div>
        {/* 범례 */}
        <div style={{ display: "flex", gap: 12, marginBottom: 10, fontSize: 11, flexWrap: "wrap" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 14, height: 10, borderRadius: 2, background: "#2E7D63" }}></span>
            <span style={{ color: "var(--text-3)" }}>최상의 선택 (누적)</span>
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 14, height: 10, borderRadius: 2, background: "#C0392B" }}></span>
            <span style={{ color: "var(--text-3)" }}>최악의 선택 (누적)</span>
          </span>
        </div>
        <div style={{ marginBottom: 14, fontSize: 9, color: "var(--text-3b)", textAlign: "right" }}>
          최대값: {bestWorstTab === "cf" ? `$${fmtNum(maxCF)}/월` : `$${fmtNum(maxAsset)}`} · 막대 길이는 비율
        </div>

        {/* 턴별 막대 */}
        <div>
          {unifiedRows.map((row, i) => {
            const max = bestWorstTab === "cf" ? (maxCF || 1) : (maxAsset || 1);
            const bVal = bestWorstTab === "cf" ? row.bCF : row.bAsset;
            const wVal = bestWorstTab === "cf" ? row.wCF : row.wAsset;
            const bW = bVal === 0 ? 0 : Math.max(2, (Math.abs(bVal) / max) * 100);
            const wW = wVal === 0 ? 0 : Math.max(2, (Math.abs(wVal) / max) * 100);
            const fmt = v => {
              if (v === 0) return "—";
              return bestWorstTab === "cf"
                ? (v >= 0 ? `+$${fmtNum(Math.round(v))}` : `-$${fmtNum(Math.abs(Math.round(v)))}`)
                : (v >= 0 ? `$${fmtNum(Math.round(v))}` : `-$${fmtNum(Math.abs(Math.round(v)))}`);
            };
            return (
              <div key={i} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 9, color: "var(--text-3b)", minWidth: 52 }}>T{row.turn} {row.age}세</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 3, minHeight: 10 }}>
                      {bW > 0 ? (
                        <div style={{ height: 10, borderRadius: 3, background: "#2E7D63", width: `${bW}%` }}></div>
                      ) : (
                        <div style={{ height: 10, width: 20, borderLeft: "2px dotted var(--text-3b)" }}></div>
                      )}
                      <span style={{ fontSize: 9, color: bVal === 0 ? "var(--text-3b)" : "#3F7C61", whiteSpace: "nowrap", fontWeight: 700 }}>{fmt(bVal)}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, minHeight: 10 }}>
                      {wW > 0 ? (
                        <div style={{ height: 10, borderRadius: 3, background: wVal < 0 ? "#C0392B" : "#C0392B80", width: `${wW}%` }}></div>
                      ) : (
                        <div style={{ height: 10, width: 20, borderLeft: "2px dotted var(--text-3b)" }}></div>
                      )}
                      <span style={{ fontSize: 9, color: wVal === 0 ? "var(--text-3b)" : "#B4574A", whiteSpace: "nowrap", fontWeight: 700 }}>{fmt(wVal)}</span>
                    </div>
                  </div>
                </div>
                {row.bNote && (
                  <div style={{ paddingLeft: 58, fontSize: 9, color: "#3A8A66", marginTop: 3 }}>▲ {row.bNote}</div>
                )}
                {row.wNote && (
                  <div style={{ paddingLeft: 58, fontSize: 9, color: "#C25A4E", marginTop: 1 }}>▼ {row.wNote}</div>
                )}
              </div>
            );
          })}
        </div>

        {/* 격차 요약 */}
        <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: "var(--surface-2)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ textAlign: "center", flex: 1 }}>
            <div style={{ fontSize: 9, color: "#3F7C61", fontWeight: 700, marginBottom: 4 }}>최상의 선택</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: "#2E7D63" }}>
              {bestWorstTab === "cf"
                ? `${lastBest.cf >= 0 ? "+" : ""}$${fmtNum(Math.round(lastBest.cf))}/월`
                : `$${fmtNum(Math.round(lastBest.asset))}`}
            </div>
          </div>
          <div style={{ fontSize: 18, color: "var(--text-3b)", fontWeight: 700 }}>vs</div>
          <div style={{ textAlign: "center", flex: 1 }}>
            <div style={{ fontSize: 9, color: "#B4574A", fontWeight: 700, marginBottom: 4 }}>최악의 선택</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: "#C0392B" }}>
              {bestWorstTab === "cf"
                ? `${lastWorst.cf >= 0 ? "+" : ""}$${fmtNum(Math.round(lastWorst.cf))}/월`
                : `$${fmtNum(Math.round(lastWorst.asset))}`}
            </div>
          </div>
        </div>
        <div style={{ textAlign: "center", marginTop: 10, padding: 10, background: "var(--surface-2)", borderRadius: 8 }}>
          <span style={{ fontSize: 12, color: "var(--text-1)", fontWeight: 700 }}>
            같은 카드, 다른 선택 —{" "}
            {bestWorstTab === "cf"
              ? <>월 현금흐름 격차: <span style={{ color: "#BC841B" }}>${fmtNum(Math.abs(Math.round(lastBest.cf - lastWorst.cf)))}</span></>
              : <>누적 투자원금 격차: <span style={{ color: "#BC841B" }}>${fmtNum(Math.abs(Math.round(lastBest.asset - lastWorst.asset)))}</span></>
            }
          </span>
        </div>
      </div>
      )}

      {/* ── 3. 5가지 교훈 + 최종 질문 (lessons 있을 때만) ── */}
      {Array.isArray(analysis.lessons) && analysis.lessons.length > 0 && (
      <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 14 }}><Doodle name="bulb" size={14} /> 이 게임이 가르쳐 준 5가지</div>
        {analysis.lessons.map((lesson, i) => (
          <div key={i} style={{ display: "flex", gap: 10, marginBottom: i < 4 ? 12 : 0 }}>
            <span style={{ fontSize: 16, fontWeight: 900, color: "#B87A14", minWidth: 20, textAlign: "center" }}>{i + 1}</span>
            <p style={{ fontSize: 13, lineHeight: 1.7, color: "var(--text-body)", margin: 0 }}>{lesson}</p>
          </div>
        ))}
      </div>
      )}

      {/* ── 4. 시간 분석 (턴 기반) ── */}
      {analysis.timeAnalysis && (
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid #7361A830", marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 800, color: "#7361A8", marginBottom: 14 }}><Doodle name="hourglass" size={15} tone="#7361A8" /> 시간 분석 — 자산에 시간을 줘야 합니다</div>

          {/* 보유 기간 분석 */}
          {analysis.timeAnalysis.holdingPeriods && analysis.timeAnalysis.holdingPeriods.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#7E6FB0", marginBottom: 8 }}>자산 보유 기간 & 누적 현금흐름</div>
              {analysis.timeAnalysis.holdingPeriods.map((h, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: 10, background: "var(--surface-2)", marginBottom: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-1b)" }}>{h.asset}</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#7361A820", color: "#7E6FB0" }}>{h.holdYears}년 보유</span>
                      <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#2E7D6320", color: "#3F7C61" }}>${fmtNum((h.totalCF || 0))}</span>
                    </div>
                  </div>
                  <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, lineHeight: 1.5 }}>{h.insight}</p>
                </div>
              ))}
            </div>
          )}

          {/* 기회비용 */}
          {analysis.timeAnalysis.opportunityCost && (
            <div style={{ padding: "10px 14px", borderRadius: 10, background: "#C0392B10", border: "1px solid #C0392B20", marginBottom: 12 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#B4574A", marginBottom: 4 }}>놓친 기회의 비용</div>
              <p style={{ fontSize: 12, color: "var(--text-1b)", margin: 0, lineHeight: 1.6 }}>{analysis.timeAnalysis.opportunityCost}</p>
            </div>
          )}

          {/* 시간의 힘 메시지 */}
          {analysis.timeAnalysis.timeMessage && (
            <div style={{ padding: "12px 14px", borderRadius: 10, borderLeft: "3px solid #7361A8", background: "#7361A808" }}>
              <p style={{ fontSize: 13, color: "var(--text-1b)", margin: 0, lineHeight: 1.7, fontWeight: 500 }}>{analysis.timeAnalysis.timeMessage}</p>
            </div>
          )}
        </div>
      )}

      {/* ── 6 Levels of Wealth — 당신의 현 위치 ── */}
      {analysis.financialLevel && (() => {
        const fl = analysis.financialLevel;
        const levels = [
          { n: 1, name: "의존", icon: "", color: "#C0392B" },
          { n: 2, name: "생존", icon: "", color: "#B87A14" },
          { n: 3, name: "안정", icon: "", color: "#2E7D63" },
          { n: 4, name: "안정성", icon: "", color: "#2E7D63" },
          { n: 5, name: "자유", icon: "", color: "#3A6EA5" },
          { n: 6, name: "풍요", icon: "", color: "#7C5AA6" },
        ];
        return (
          <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: `1px solid ${fl.color}40`, marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 6 }}><Doodle name="money-bag" size={14} /> 6 Levels of Wealth — 당신의 현 위치</div>
            <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 14 }}>게임 결과(자산 · 현금흐름 · 지출 · 비상금)를 바탕으로 진단한 현재 단계입니다.</div>

            {/* 6단계 진행도 바 */}
            <div style={{ display: "flex", gap: 4, marginBottom: 16 }}>
              {levels.map(L => (
                <div key={L.n} style={{
                  flex: 1, padding: "10px 4px", borderRadius: 8, textAlign: "center",
                  background: L.n === fl.level ? `${L.color}30` : (L.n < fl.level ? `${L.color}15` : "var(--bg)"),
                  border: L.n === fl.level ? `2px solid ${L.color}` : "1px solid var(--border)",
                }}>
                  <div style={{ fontSize: 16, marginBottom: 2, opacity: L.n <= fl.level ? 1 : 0.3 }}>{L.icon}</div>
                  <div style={{ fontSize: 9, fontWeight: 700, color: L.n === fl.level ? L.color : (L.n < fl.level ? "var(--text-3)" : "var(--surface-3)") }}>L{L.n}</div>
                  <div style={{ fontSize: 8, color: L.n === fl.level ? "var(--text-1)" : "var(--text-3b)", marginTop: 1 }}>{L.name}</div>
                </div>
              ))}
            </div>

            {/* 현재 단계 상세 */}
            <div style={{ padding: "14px 16px", borderRadius: 10, background: `${fl.color}10`, borderLeft: `4px solid ${fl.color}`, marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 22 }}>{fl.icon}</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: fl.color }}>Level {fl.level}: {fl.levelName}</div>
                  <div style={{ fontSize: 9, color: "var(--text-2)", fontStyle: "italic" }}>{fl.english}</div>
                </div>
              </div>
              <p style={{ fontSize: 12, color: "var(--text-body)", margin: "8px 0 12px", lineHeight: 1.6 }}>{fl.status}</p>
              {fl.kpi && (
                <div style={{ display: "flex", gap: 8, fontSize: 9, marginBottom: 10 }}>
                  <span style={{ padding: "4px 8px", borderRadius: 4, background: "var(--border)", color: "var(--text-3)" }}>현재: {fl.kpi.current}</span>
                  <span style={{ padding: "4px 8px", borderRadius: 4, background: `${fl.color}20`, color: fl.color, fontWeight: 700 }}>다음: {fl.kpi.target}</span>
                </div>
              )}
            </div>

            {/* 이번 게임의 실제 재무 데이터 */}
            {fl.snapshot && (
              <div style={{
                padding: "14px 16px", borderRadius: 10,
                background: "var(--bg)", border: `1px solid ${fl.color}25`,
                marginBottom: 12,
              }}>
                <div style={{
                  fontSize: 10, fontWeight: 800, color: fl.color,
                  marginBottom: 12, letterSpacing: 1,
                }}><Doodle name="chart-bars" size={13} /> 이번 게임 — 진단 근거 데이터</div>

                {/* 4가지 핵심 지표 그리드 */}
                <div style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, 1fr)",
                  gap: 8, marginBottom: 12,
                }}>
                  {/* 월급 (노동 수입) */}
                  <div style={{
                    padding: "10px 12px", borderRadius: 8,
                    background: "var(--surface-3)", border: "1px solid var(--surface-3)",
                  }}>
                    <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 4 }}><Doodle name="briefcase" size={9} /> 월급 (노동 수입)</div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: "var(--text-1)" }}>
                      ${fmtNum(fl.snapshot.salary)}<span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 600 }}>/월</span>
                    </div>
                  </div>

                  {/* 패시브 인컴 (자산 수입) */}
                  <div style={{
                    padding: "10px 12px", borderRadius: 8,
                    background: "#2E7D6310", border: "1px solid #2E7D6330",
                  }}>
                    <div style={{ fontSize: 9, color: "#3F7C61", marginBottom: 4 }}><Doodle name="chart-up" size={9} /> 패시브 인컴</div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: "#3F7C61" }}>
                      ${fmtNum(fl.snapshot.passiveIncome)}<span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 600 }}>/월</span>
                    </div>
                  </div>

                  {/* 총 지출 */}
                  <div style={{
                    padding: "10px 12px", borderRadius: 8,
                    background: "#C0392B10", border: "1px solid #C0392B30",
                  }}>
                    <div style={{ fontSize: 9, color: "#B4574A", marginBottom: 4 }}><Doodle name="cash" size={9} /> 총 지출</div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: "#B4574A" }}>
                      ${fmtNum(fl.snapshot.totalExpense)}<span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 600 }}>/월</span>
                    </div>
                  </div>

                  {/* 월 현금흐름 (수입 - 지출) */}
                  <div style={{
                    padding: "10px 12px", borderRadius: 8,
                    background: fl.snapshot.monthlyCashflow >= 0 ? "#3A6EA510" : "#B87A1410",
                    border: `1px solid ${fl.snapshot.monthlyCashflow >= 0 ? "#3A6EA530" : "#B87A1430"}`,
                  }}>
                    <div style={{ fontSize: 9, color: fl.snapshot.monthlyCashflow >= 0 ? "#4A76A0" : "#8C6412", marginBottom: 4 }}>
                       월 현금흐름
                    </div>
                    <div style={{
                      fontSize: 16, fontWeight: 800,
                      color: fl.snapshot.monthlyCashflow >= 0 ? "#4A76A0" : "#8C6412",
                    }}>
                      {fl.snapshot.monthlyCashflow >= 0 ? "+" : "-"}${fmtNum(Math.abs(fl.snapshot.monthlyCashflow))}<span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 600 }}>/월</span>
                    </div>
                  </div>
                </div>

                {/* 보조 지표 - 현금/자산 */}
                <div style={{
                  display: "grid", gridTemplateColumns: "repeat(3, 1fr)",
                  gap: 6, paddingTop: 10,
                  borderTop: `1px solid ${fl.color}20`,
                }}>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 2 }}><Doodle name="money-bag" size={9} /> 보유 현금</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#8C6412" }}>
                      ${fmtNum(fl.snapshot.cash)}
                    </div>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 2 }}><Doodle name="shield" size={9} /> 비상금</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#8C6412" }}>
                      {fl.snapshot.savingMonths.toFixed(1)}<span style={{ fontSize: 9, color: "var(--text-2)", fontWeight: 600 }}>개월분</span>
                    </div>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 2 }}><Doodle name="house" size={9} /> 보유 자산</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#8C6412" }}>
                      {fl.snapshot.assetCount}<span style={{ fontSize: 9, color: "var(--text-2)", fontWeight: 600 }}>개 (CF +{fl.snapshot.cfAssetCount})</span>
                    </div>
                  </div>
                </div>

                {/* P/E Ratio (패시브/지출 비율) - 핵심 지표 */}
                <div style={{
                  marginTop: 12, padding: "10px 12px",
                  borderRadius: 8,
                  background: `${fl.color}10`,
                  border: `1px dashed ${fl.color}40`,
                  textAlign: "center",
                }}>
                  <div style={{ fontSize: 9, color: fl.color, fontWeight: 700, marginBottom: 4 }}>
                     패시브 인컴 / 지출 비율 (쥐경주 탈출 = 1.0 이상)
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: fl.color }}>
                    {fl.snapshot.totalExpense > 0
                      ? (fl.snapshot.passiveIncome / fl.snapshot.totalExpense).toFixed(2)
                      : "0.00"}
                    <span style={{ fontSize: 10, color: "var(--text-2)", fontWeight: 600, marginLeft: 6 }}>
                      {fl.snapshot.totalExpense > 0 && fl.snapshot.passiveIncome >= fl.snapshot.totalExpense
                        ? " 탈출 조건 달성"
                        : `목표 1.0까지 -$${fmtNum(Math.max(0, fl.snapshot.totalExpense - fl.snapshot.passiveIncome))}/월 부족`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 지침 */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-1)", marginBottom: 8 }}><Doodle name="clipboard" size={11} /> 이 단계에서 해야 할 행동</div>
              <ol style={{ paddingLeft: 20, margin: 0 }}>
                {(fl.guidance || []).map((g, i) => (
                  <li key={i} style={{ fontSize: 12, color: "var(--text-body)", lineHeight: 1.7, marginBottom: 6 }}>{g}</li>
                ))}
              </ol>
            </div>

            {/* 다음 단계 안내 */}
            {fl.nextStep && (
              <div style={{ padding: "12px 14px", borderRadius: 8, background: "linear-gradient(135deg, #3A6EA515, #6B5AA615)", border: "1px solid #3A6EA530" }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#4A76A0", marginBottom: 4 }}><Doodle name="target" size={10} /> 다음 단계로 가는 길</div>
                <p style={{ fontSize: 12, color: "var(--text-1b)", margin: 0, lineHeight: 1.6 }}>{fl.nextStep}</p>
              </div>
            )}
          </div>
        );
      })()}

      {/* ── 시장에 흔들리지 않는 '나만의 계획' 원칙 (모든 단계 공통) ── */}
      {analysis.financialLevel && (
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 6 }}><Doodle name="shield" size={14} /> 시장에 흔들리지 않는 3가지 원칙</div>
          <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 14 }}>어느 단계에 있든 흔들리지 않게 만들어주는 핵심 원칙입니다.</div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: "var(--bg)", borderLeft: "3px solid #BC841B" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#BC841B", marginBottom: 4 }}>1. 기준점의 내재화</div>
              <p style={{ fontSize: 11, color: "var(--text-body)", margin: 0, lineHeight: 1.6 }}>성공의 기준을 시장 지수나 친구의 수익률이 아니라, <strong style={{ color: "#8C6412" }}>'어제의 나보다 얼마나 더 탄탄해졌는가'</strong>에 두세요.</p>
            </div>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: "var(--bg)", borderLeft: "3px solid #2E7D63" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#2E7D63", marginBottom: 4 }}>2. 시간의 주권 되찾기</div>
              <p style={{ fontSize: 11, color: "var(--text-body)", margin: 0, lineHeight: 1.6 }}>경제적 자유의 본질은 <strong style={{ color: "#3F7C61" }}>'하기 싫은 일을 하지 않아도 되는 상태'</strong>입니다. 내가 통제할 수 있는 범위(지출 관리, 자기 계발)에 집중하세요.</p>
            </div>
            <div style={{ padding: "12px 14px", borderRadius: 8, background: "var(--bg)", borderLeft: "3px solid #3A6EA5" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#3A6EA5", marginBottom: 4 }}>3. 자산보다 중요한 '시스템'</div>
              <p style={{ fontSize: 11, color: "var(--text-body)", margin: 0, lineHeight: 1.6 }}>통장 잔고를 늘리는 것보다, 어떤 상황에서도 나를 지켜줄 <strong style={{ color: "#4A76A0" }}>재무적 시스템(보험·비상금·자동 저축)</strong>을 구축하세요. 시스템이 견고하면 하락장에 오히려 기회를 잡을 수 있습니다.</p>
            </div>
          </div>
        </div>
      )}

      <div style={{ padding: "20px", borderRadius: 14, textAlign: "center", background: "linear-gradient(135deg, #3A6EA510, #6B5AA610)", border: "1px solid #3A6EA530", marginBottom: 20 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: "#4A76A0", margin: "0 0 6px" }}>최종 디브리핑 질문</p>
        <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text-1)", margin: 0, lineHeight: 1.7 }}>{analysis.finalQuestion}</p>
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════
// ═══════════════════════════════════════════════════
// 🆕 computeFinancialSnapshot: gameSnapshot에서 6 Levels 진단용 데이터 추출
// ═══════════════════════════════════════════════════
//
// gameSnapshot의 다양한 형태에서 안전하게 데이터 추출.
// - 신버전: snapshot.totalCF, snapshot.totalExpense, snapshot.cash, snapshot.assets
// - 구버전: passiveIncome, expense 같은 다른 필드명
// - 누락 시: 안전한 기본값 (0)
//
// 반환: UI에 표시할 모든 핵심 재무 지표 + 진단 함수 입력
export function computeFinancialSnapshot(gameSnapshot) {
  const gs = gameSnapshot || {};

  // 자산 배열 (다양한 위치에서 찾기)
  const assets = gs.assets || gs.finalAssets || gs.snapshot?.assets || [];

  // 직업 (월급, 직업명)
  // 🆕 jobData가 없으면 직업명(job)으로 JOBS 테이블에서 자동 보강
  // (이전에 저장된 게임은 jobData 필드가 없으므로 이 폴백이 필수)
  const jobName = gs.job || gs.jobData?.name || "";
  let jobData = gs.jobData || null;
  if (!jobData && jobName) {
    jobData = JOBS.find(j => j.name === jobName) || null;
    if (jobData && typeof window !== "undefined") {
      console.log(`[computeFinancialSnapshot] 🔧 jobData 자동 보강: "${jobName}" → salary=$${jobData.salary}, expense=$${jobData.expense}`);
    }
  }
  const salary = gs.salary || jobData?.salary || 0;

  // 자녀 수
  const babies = gs.babies || 0;

  // 은행 대출 + 이자
  const bankLoan = gs.bankLoan || gs.snapshot?.bankLoan || 0;
  const loanInterest = gs.loanInterest || (bankLoan * 0.10) || 0;  // 10%/월

  // 🆕 패시브 인컴 — 게임 화면 정의와 일치
  // 게임 코드 1946라인: const passiveIncome = totalCF;
  // (totalCF는 자산들의 cf 합산, 주식 포함)
  // 우선순위: 명시적 passiveIncome > totalCF > 자산 합산
  let passiveIncome = 0;
  if (typeof gs.passiveIncome === "number") {
    passiveIncome = gs.passiveIncome;
  } else if (typeof gs.totalCF === "number") {
    passiveIncome = gs.totalCF;  // 게임 화면 값과 일치
  } else if (Array.isArray(assets) && assets.length > 0) {
    // 폴백: 자산 합산 (주식 포함)
    passiveIncome = assets.reduce((sum, a) => sum + (a.cf || 0), 0);
  }

  // 🆕 총 지출 (명시적 → jobData 계산 → 폴백)
  // 우선순위: gs.totalExpense > jobData로 계산 > 0
  let totalExpense = 0;
  if (typeof gs.totalExpense === "number" && gs.totalExpense > 0) {
    totalExpense = gs.totalExpense;
  } else if (typeof gs.expense === "number" && gs.expense > 0) {
    totalExpense = gs.expense;
  } else if (jobData) {
    // 직무 지출 + 양육비 + 대출 이자
    totalExpense = (jobData.expense || 0)
      + (babies * (jobData.childCost || 0))
      + loanInterest;
  } else if (gs.snapshot?.totalExpense) {
    totalExpense = gs.snapshot.totalExpense;
  }

  // 보유 현금
  const cash = gs.cash || gs.snapshot?.cash || 0;

  // 월 현금흐름 (총소득 - 총지출)
  // 총 소득 = 월급 + 패시브 인컴
  const totalIncome = salary + passiveIncome;
  const monthlyCashflow = totalIncome - totalExpense;

  // 비상금 개월 수
  const savingMonths = totalExpense > 0 ? cash / totalExpense : 0;

  // 자산 카운트
  const assetCount = Array.isArray(assets) ? assets.length : 0;
  const cfAssetCount = Array.isArray(assets) ? assets.filter(a => (a.cf || 0) > 0).length : 0;

  return {
    // 진단 함수 입력용 (그대로 통과)
    passiveIncome,
    totalExpense,
    cash,
    assets,
    bankLoan,
    jobName,

    // UI 표시용 (계산된 값들)
    salary,
    totalIncome,
    monthlyCashflow,
    savingMonths,
    assetCount,
    cfAssetCount,
    babies,
  };
}

// ═══════════════════════════════════════════════════
// 💰 6 Levels of Wealth (경제적 성장 6단계) 진단
// ═══════════════════════════════════════════════════
// 게임 결과(자산/CF/지출/현금/대출)로부터 현재 단계 자동 판정
// 단계별 가이드 + 다음 단계로 가는 행동 지침 제공
//
// 입력: { passiveIncome, totalExpense, cash, assets, bankLoan, savingMonths }
// 출력: { level, levelName, color, status, guidance[], nextStep }
export function diagnoseFinancialLevel({ passiveIncome = 0, totalExpense = 1, cash = 0, assets = [], bankLoan = 0, jobName = "" }) {
  // 🆕 데이터 유효성 검증 - 지출이 0이거나 비정상일 때 안전 처리
  // 지출 0 = 데이터 없음으로 간주 → Level 1으로 폴백 (Level 6 오판 방지)
  if (!totalExpense || totalExpense <= 0) {
    console.warn("[diagnoseFinancialLevel] ⚠️ 총 지출 데이터 없음 - Level 1로 안전 폴백");
    return {
      level: 1,
      levelName: "데이터 부족",
      english: "Insufficient Data",
      color: "var(--text-2)",
      icon: "",
      status: "지출 데이터를 확인할 수 없어 정확한 단계 판정이 어렵습니다. 게임을 처음부터 진행해 주시면 정확한 진단이 가능합니다.",
      guidance: [
        "이 화면이 보인다면 게임 데이터 저장 시 지출 정보가 누락된 것입니다.",
        "다음 게임에서는 정확한 단계 판정을 받아보실 수 있습니다.",
      ],
      nextStep: "다음 게임을 진행하면 정확한 6 Levels 진단을 받아보실 수 있습니다.",
      kpi: { current: "데이터 없음", target: "다음 게임에서 진단" },
    };
  }

  const expense = totalExpense;  // 0 체크 위에서 했으니 그대로 사용
  const cfRatio = passiveIncome / expense;          // 수동소득 / 지출
  const savingMonths = cash / expense;              // 비상금 개월 수
  const hasAssets = (assets || []).length > 0;
  const hasCFAsset = (assets || []).some(a => (a.cf || 0) > 0);

  // 단계 판정 로직 (보수적, 실제 재무 상태 우선)
  // Level 6: 풍요 — 수동소득이 지출의 5배 이상 (게임 내에선 사실상 도달 어려움)
  if (cfRatio >= 5) {
    return {
      level: 6,
      levelName: "재정적 풍요",
      english: "Financial Abundance",
      color: "#7C5AA6",
      icon: "",
      status: "원하는 것보다 훨씬 많은 수입이 자동으로 들어오는 단계입니다. 돈에 대해 더 이상 걱정하거나 계산할 필요가 없습니다.",
      guidance: [
        "자신의 꿈을 온전히 실현하고, 사회적 기여나 유산(Legacy)을 남기는 삶을 사세요.",
        "진정한 자유를 누리며 자아실현에 집중하십시오.",
      ],
      nextStep: "이미 최상위 단계입니다. 이제는 '받은 부'를 어떻게 의미있게 쓸 것인가가 중요합니다.",
      kpi: { current: `수동소득 ${cfRatio.toFixed(1)}배 > 지출`, target: "유지 + 사회 환원" },
    };
  }
  // Level 5: 자유 — 수동소득 ≥ 지출의 2배 (게임 탈출 조건 + 충분한 여유)
  if (cfRatio >= 2) {
    return {
      level: 5,
      levelName: "경제적 자유",
      english: "Financial Freedom",
      color: "#3A6EA5",
      icon: "",
      status: "노동을 하지 않아도 현재의 생활 수준을 유지할 수 있는 단계입니다. 노동이 '생존'이 아닌 '선택'이 되었습니다.",
      guidance: [
        "수동적 소득이 지출의 2배를 지속적으로 상회하면 즉시 은퇴가 가능합니다.",
        "이제 '하기 싫은 일을 하지 않을' 권리를 가지셨습니다.",
        "다음 단계는 더 큰 부 + 사회 기여, 즉 '풍요(Abundance)'로 가는 것입니다.",
      ],
      nextStep: "포트폴리오를 다각화하고, 자녀 교육·기부·새 사업 등 의미있는 영역에 자본을 배분하세요.",
      kpi: { current: `수동소득 ${cfRatio.toFixed(1)}배 > 지출`, target: "5배 이상 → Level 6" },
    };
  }
  // Level 4: 안정성 — 근로+수동 > 지출 2배, CF 자산 있음
  if (cfRatio >= 1 || (hasCFAsset && cfRatio >= 0.5)) {
    return {
      level: 4,
      levelName: "금융 안정성",
      english: "Financial Security",
      color: "#2E7D63",
      icon: "",
      status: "수동 소득 채널이 확보되어 심리적, 경제적 여유가 생긴 단계입니다. 쥐 레이스를 이미 탈출했거나 곧 탈출할 위치입니다.",
      guidance: [
        "본격적인 자산 배분을 시작하세요 (사업, 주식, 펀드, 채권 등).",
        "**현금 흐름(Cash Flow)**이 발생하는 자산에 투자하여 안정성을 극대화하세요.",
        "단순히 통장 잔고를 늘리는 것보다, 어떤 상황에서도 나를 지켜줄 **재무적 시스템**(보험, 비상금, 자동 저축)을 구축하세요.",
      ],
      nextStep: "수동 소득을 지출의 2배로 끌어올리는 것이 다음 목표입니다. 이미 시스템은 작동하고 있으니, 자산을 추가로 매입해 CF를 키우세요.",
      kpi: { current: `수동소득 ${cfRatio.toFixed(1)}배`, target: `2배 이상 → Level 5 (경제적 자유)` },
    };
  }
  // Level 3: 안정 — CF 자산 있고 저축 있음, 그러나 아직 노동 의존
  if (hasCFAsset || (hasAssets && savingMonths >= 6)) {
    return {
      level: 3,
      levelName: "재정적 안정",
      english: "Financial Stability",
      color: "#2E7D63",
      icon: "",
      status: "먹고사는 데 충분하고 삶의 질이 좋아졌지만, 여전히 본인의 노동(근로 소득)에 의존하는 단계입니다. 첫 자산을 통해 시스템의 시작을 만들었습니다.",
      guidance: [
        "남는 돈으로 **수동적 소득(Passive Income)**을 만드는 시스템(사업, 투자 등)에 집중하세요.",
        "수입의 10~15%를 활용해 생명·건강 보험 등 개인 리스크를 방어하세요.",
        "성공의 기준을 '시장 지수'나 '친구의 수익률'이 아니라, **'어제의 나보다 얼마나 더 탄탄해졌는가'**에 두세요.",
      ],
      nextStep: "수동 소득이 지출에 가까워지면 Level 4. 사업체·다가구 부동산 같은 큰 CF 자산을 노리세요.",
      kpi: { current: `CF 자산 ${(assets||[]).filter(a => a.cf > 0).length}개 보유`, target: `수동소득 = 지출 → Level 4` },
    };
  }
  // Level 2: 생존 — 저축은 있으나 자산이 없음 (비상금 단계)
  if (savingMonths >= 3 || cash >= 3000) {
    return {
      level: 2,
      levelName: "경제적 생존",
      english: "Financial Survival",
      color: "#B87A14",
      icon: "",
      status: "갑작스러운 위기에도 버틸 수 있는 최소한의 방어막을 구축한 단계입니다. 비상금이 마련되어 있어 충동적 결정에서 자유롭습니다.",
      guidance: [
        "월 지출의 6~12배에 달하는 금액을 비상금으로 저축하세요. (현재 약 " + savingMonths.toFixed(1) + "개월 분)",
        "비상금이 마련될 때까지는 부채 상환을 서두르기보다 현금 보유에 집중하세요.",
        "1단계에서 2단계로 넘어온 것만으로도 엄청난 성취입니다. 이제 첫 자산을 매입할 준비가 되었습니다.",
      ],
      nextStep: "첫 CF 자산(소액 부동산 또는 작은 사업체)을 매입해 Level 3로 올라가세요.",
      kpi: { current: `비상금 약 ${savingMonths.toFixed(1)}개월분`, target: `첫 CF 자산 매입 → Level 3` },
    };
  }
  // Level 1: 의존 — 저축도 자산도 없음, 노동 소득에 100% 의존
  return {
    level: 1,
    levelName: "경제적 의존",
    english: "Active Income Only",
    color: "#C0392B",
    icon: "",
    status: "수입이 지출과 비슷하거나 적어, 소득이 생기면 곧장 비용으로 나가는 구조입니다. 당장 일을 그만두면 생계가 위태로운 상태입니다.",
    guidance: [
      "**절대로 무리한 투자를 하지 마세요.** 첫 단계는 방어막을 만드는 것입니다.",
      "지출 관리와 소득 증대에 집중하세요. 들어오는 돈보다 나가는 돈을 줄이는 것이 우선입니다.",
      "가장 중요한 것은 본인의 능력을 키우는 **'지식 투자'**입니다. 책·강의·코칭 모임 등에 시간을 쏟으세요.",
    ],
    nextStep: "월 지출의 3~6개월분 비상금을 모으는 것이 첫 목표. 그래야 Level 2로 올라가고, 충동적 결정에서 벗어날 수 있습니다.",
    kpi: { current: `비상금 ${savingMonths.toFixed(1)}개월분`, target: `3개월분 이상 → Level 2` },
  };
}

export function generateFreeFeedback(results, turns) {
  let dealCount = 0, doodadCount = 0, marketCount = 0, paydayCount = 0, charityCount = 0, babyCount = 0;
  let bestCard = null, bestROI = -Infinity;
  for (const r of results) {
    const dt = r.dealType || "";
    const ct = r.cell?.type;
    if (r.card && (dt.includes("DEAL") || dt === "Capital Gain" || dt === "CashFlow Deal")) {
      dealCount++;
      if (r.card.roi && !r.card.roi.includes("-") && r.card.roi !== "0%" && r.card.roi !== "??%") {
        const roi = parseNumNeg(r.card.roi);
        if (roi > bestROI) { bestROI = roi; bestCard = r; }
      }
    }
    if (dt === "DOODAD") doodadCount++;
    if (dt === "MARKET") marketCount++;
    if (ct === "PAYDAY") paydayCount++;
    if (ct === "CHARITY") charityCount++;
    if (ct === "BABY") babyCount++;
  }

  const yearPerTurn = Math.round(40 / turns * 10) / 10;
  let text = `당신은 ${turns}턴 동안 ${Math.round(turns * yearPerTurn)}년의 인생을 살았습니다.\n\n`;
  text += `기회 카드 ${dealCount}장, DOODAD ${doodadCount}장, MARKET ${marketCount}장, 월급 ${paydayCount}번을 경험했습니다.`;
  if (babyCount > 0) text += ` 아기도 ${babyCount}명 태어났습니다.`;
  if (charityCount > 0) text += ` 기부를 ${charityCount}번 하면서 기회의 폭을 넓혔습니다.`;
  text += "\n\n";
  if (turns <= 10) {
    text += `${turns}턴은 짧은 게임이었지만, 이것은 당신의 40년 인생 축소판입니다. `;
    text += `적은 턴에서 행동이 적었다면, 현실에서도 같은 패턴이 반복될 수 있습니다. `;
    text += `관점을 넓히고, 다양한 전략을 탐색하는 것이 진짜 게임의 시작입니다.\n\n`;
  }
  if (bestCard) {
    text += `이번 게임에서 가장 빛났던 카드는 T${bestCard.turn}의 ${bestCard.card.sub || bestCard.dealType}(${bestCard.card.roi} ROI)였습니다. `;
    text += `이 한 장의 카드가 당신의 현금흐름을 크게 바꿔놓았죠.\n\n`;
  }
  text += `하지만 같은 카드를 받아도 선택이 다르면 결과는 완전히 달라집니다. `;
  text += `혼자서 이 판단 기준을 세우기는 어렵습니다. `;
  text += `매달 캐쉬플로우 모임에서 함께 게임을 반복하면, 당신의 선택 기준은 점점 날카로워집니다.\n\n`;
  text += `다음 모임에서 더 나은 선택을 하는 당신을 만나보세요.`;
  return text;
}

const SYSTEM_PROMPT = `캐쉬플로우 보드게임 전문 코칭 딜러(13년/5000회+). 기요사키 철학 기반. 스토리텔링으로 총평 작성. 40년 인생 매핑(1턴=2년,25세시작). 현실 경제이벤트 연결. 희망적·따뜻한 톤. 모임 참석 가치를 자연스럽게 전달. 마크다운 없이 순수 텍스트. 한국어.

[중요 해석 규칙]
- 무상증자/감자 카드([이벤트] 태그)는 보유 주식에만 적용되는 이벤트 카드일 뿐, 카드 등장 자체가 자산 보유를 의미하지 않는다.
- [미보유→해당없음] 태그가 있는 이벤트 카드는 "해당 종목을 보유하지 않아 적용되지 않은 카드"로 해석. 자산으로 언급하지 말 것.
- [보유중→적용됨] 태그가 있는 이벤트 카드만 실제 주식 수량 변동이 일어난 것으로 해석.
- 자산 보유 판단은 오직 [구매] 태그가 있는 기회 카드(SMALL DEAL/BIG DEAL/Capital Gain/CashFlow Deal)로만 한다.`;

// ── 유료 피드백 생성 공통 함수 (API 호출 중복 제거) ──
// 티어 구조 (2026-12 복원): 0 = 무료(자동·요약) / 1 = 상세(4,900원·Sonnet·2,000~2,500자) / 2 = 프리미엄(9,900원·Opus·5,000자)
//   - 상세(1)는 2025년에 잠시 프리미엄으로 통합됐다가 이번에 정식 복원.
//   - 모델: 상세 = MODEL_SONNET, 프리미엄 = MODEL_OPUS
const FEEDBACK_DETAIL = {
  1: "2,000~2,500자. 아래 4개 블록으로 구성하세요.\n" +
    "① 전 턴 핵심 요약 — 24턴(또는 진행된 턴)의 결정을 3~4개 묶음으로 정리하면서, 어떤 선택이 월 현금흐름을 바꿨는지 짚어주세요.\n" +
    "② 최선의 선택 vs 최악의 선택 — 같은 카드에서 다른 선택을 했다면 결과가 얼마나 달라졌는지 실제 수치($)로 비교하세요.\n" +
    "③ 6 Levels of Wealth 현재 단계 진단 — 지금 몇 단계인지, 그 단계에서 해야 할 행동 1~2가지를 구체적으로.\n" +
    "④ 현실 경제 연결 — 이번 게임의 선택 패턴이 실제 월급·지출·투자에서 어떻게 반복되는지 한 문단.\n" +
    "페르소나 풀 스토리텔링, 4축 성향 분석, '이 모임에 다시 와야 하는 이유' 4단락은 넣지 마세요(프리미엄 전용). 담백하고 구체적인 코치 말투의 한국어로 작성하세요.",
  2: "5000자. 전턴분석+현실매핑+최상의 선택/최악의 선택 비교(수치)+전략제안+마인드셋. 스토리텔링. 모임가치를 진심으로. 당신의 최고 수준의 한국어 스토리텔링으로 작성하세요.",
};
const FEEDBACK_MAX_TOKENS = { 1: 3000, 2: 6000 };

// 상세(tier 1) 전용 코칭 프레임워크 — 프리미엄의 페르소나·모임 권유 없이 4블록만
const DETAIL_COACHING_FRAMEWORK = `
═══════════════════════════════════════════════════
 상세 코칭 리포트 구성 (반드시 지킬 것)
═══════════════════════════════════════════════════
1) 전 턴 핵심 요약: 3~4개 묶음으로 결정 흐름을 정리
2) 최선/최악 선택 수치 비교: 월 현금흐름($) 기준으로 차이를 명시
3) 6 Levels of Wealth 현재 단계 진단: 단계 + 할 일 1~2가지
4) 현실 경제 연결: 게임 패턴이 실제 생활에서 반복되는 지점

분량: 2,000~2,500자. 페르소나 진단·4축 성향·모임 권유 4단락은 쓰지 말 것(프리미엄 전용).
약어(CF, P/E)는 첫 등장 시 풀어서 설명하세요.
═══════════════════════════════════════════════════
`;

// 🆕 페르소나 진단 import (프리미엄 피드백 전용)
// personaDiagnosis.js의 diagnoseAndGenerate를 직접 호출하기 위한 동적 import 헬퍼
async function tryDiagnosePersona(gameSnapshot, turnLog) {
  try {
    if (!Array.isArray(turnLog) || turnLog.length === 0) return null;
    // 동적 import — 페르소나 진단 모듈 로드 실패해도 피드백 생성은 계속
    const mod = await import("./pdf/personaDiagnosis");
    if (!mod?.diagnoseAndGenerate) return null;
    const game = {
      ...(gameSnapshot || {}),
      turnLog,
      // 누락 필드 보완
      assets: gameSnapshot?.assets || gameSnapshot?.finalAssets || [],
      totalCF: gameSnapshot?.totalCF ?? gameSnapshot?.finalCF ?? 0,
      cash: gameSnapshot?.cash ?? 0,
      bankLoan: gameSnapshot?.bankLoan ?? 0,
      babies: gameSnapshot?.babies ?? 0,
      job: gameSnapshot?.job || "",
      gameEnded: !!gameSnapshot?.gameEnded || !!gameSnapshot?.escaped,
      playerName: gameSnapshot?.playerName || "플레이어",
    };
    const insight = mod.diagnoseAndGenerate(game);
    if (!insight) return null;

    // 🆕 4축 성향 점수 계산 (MBTI 스타일)
    const traits = computePersonaTraits(game);
    return { ...insight, traits };
  } catch (e) {
    console.warn("[generatePaidFeedback] 페르소나 진단 실패 (무시):", e?.message);
    return null;
  }
}

// 🆕 4축 성향 점수 계산 (MBTI 스타일)
//
// 게임 데이터를 분석하여 4가지 축으로 점수화 (0~100):
//   1. aggression  — 적극성: 보수적(0) ↔ 적극적(100) — 매수 비율 기반
//   2. speed       — 결정 속도: 신중(0) ↔ 행동(100) — 매수/패스 결정 빈도
//   3. diversity   — 분산도: 집중(0) ↔ 분산(100) — 자산 종류 다양성
//   4. holding     — 보유 성향: 단기(0) ↔ 장기(100) — 평균 보유 턴
//
// 일반론 수준 코칭 지표 추가 (대부분의 투자자 분포 등)
export function computePersonaTraits(game) {
  const turnLog = game?.turnLog || [];
  const totalTurns = turnLog.length;
  const assets = game?.assets || [];

  // ── 1. 적극성 (aggression) ──
  // 매수 결정 / (매수 결정 + 패스 결정) 비율
  // 기회 카드를 만나서 행동한 비율
  const buyTurns = turnLog.filter(t => t.action === "buy").length;
  const passTurns = turnLog.filter(t => t.action === "pass").length;
  const dealTurns = buyTurns + passTurns;
  const aggression = dealTurns > 0
    ? Math.round((buyTurns / dealTurns) * 100)
    : 50;  // 데이터 없으면 중립

  // ── 2. 결정 속도 (speed) ──
  // "활발도" - 전체 턴 중 행동(매수/매도) 비율 + 패시브하지 않은 정도
  // 매수+매도 / 전체 턴
  const sellTurns = turnLog.filter(t => t.action === "sell").length;
  const actionTurns = buyTurns + sellTurns;
  const speed = totalTurns > 0
    ? Math.round((actionTurns / totalTurns) * 100)
    : 50;

  // ── 3. 분산도 (diversity) ──
  // 자산 카테고리 다양성: 부동산 / 주식 / 사업 중 몇 종류 보유
  // 0종류=0, 1종류=33, 2종류=66, 3종류=100
  const categories = new Set();
  for (const a of assets) {
    const name = (a.name || a.sub || "").toLowerCase();
    const type = (a.type || "").toLowerCase();
    if (type.includes("주식") || type.includes("stock") || /tesla|disney|merck|월트|디즈니|테슬라/i.test(name)) {
      categories.add("stock");
    } else if (type.includes("부동산") || type.includes("real") || /house|condo|apt|아파트|주택|부동산/i.test(name)) {
      categories.add("real_estate");
    } else if (type.includes("사업") || type.includes("business") || /business|사업/i.test(name)) {
      categories.add("business");
    } else {
      // 미분류는 일단 부동산으로 추정 (BIG DEAL 대부분이 부동산)
      categories.add("real_estate");
    }
  }
  const diversity = categories.size === 0
    ? 0
    : Math.min(100, Math.round((categories.size / 3) * 100));

  // ── 4. 보유 성향 (holding) ──
  // 매수한 자산이 매도되지 않고 끝까지 보유된 비율
  // 또는 평균 보유 턴 / 전체 턴 비율
  let holding = 50;  // 기본값
  if (buyTurns > 0) {
    // 매도 비율이 낮을수록 장기 보유 성향
    const sellRatio = sellTurns / Math.max(buyTurns, 1);
    holding = Math.max(0, Math.min(100, Math.round((1 - sellRatio) * 100)));
  } else if (assets.length === 0 && totalTurns > 5) {
    // 자산도 없고 거래도 안 한 경우 = 매우 보수적 (장기 = 100이 아니라 의미 없음)
    holding = 50;  // 중립
  }

  // ── 일반론 코멘트 (4축별로 추가) ──
  const trait_comments = {
    aggression: getTraitComment("aggression", aggression),
    speed: getTraitComment("speed", speed),
    diversity: getTraitComment("diversity", diversity),
    holding: getTraitComment("holding", holding),
  };

  return {
    aggression,
    speed,
    diversity,
    holding,
    comments: trait_comments,
    // raw 값들 (디버깅/표시용)
    raw: {
      totalTurns,
      buyTurns,
      passTurns,
      sellTurns,
      assetCount: assets.length,
      categoryCount: categories.size,
    },
  };
}

// 4축 점수에 따른 일반론 코멘트
// "대부분의 투자자는~" 수준의 자연스러운 표현
function getTraitComment(axis, score) {
  if (axis === "aggression") {
    if (score >= 80) return "매우 적극적 — 기회를 놓치지 않는 행동가형";
    if (score >= 60) return "적극적 — 대부분의 기회에 도전";
    if (score >= 40) return "균형잡힌 선택 — 신중하면서도 행동력 있음";
    if (score >= 20) return "보수적 — 신중하게 검토 후 결정";
    return "매우 보수적 — 확실한 기회만 선별";
  }
  if (axis === "speed") {
    if (score >= 70) return "활발한 행동 — 매 턴마다 변화를 만듦";
    if (score >= 50) return "꾸준한 행동 — 적절한 간격으로 결정";
    if (score >= 30) return "신중한 페이스 — 충분히 생각 후 행동";
    return "관망형 — 시장을 충분히 지켜본 후 결정";
  }
  if (axis === "diversity") {
    if (score >= 80) return "포트폴리오 다각화 — 위험 분산 잘함";
    if (score >= 50) return "균형잡힌 분산 — 2가지 이상 자산군 보유";
    if (score >= 30) return "선택적 집중 — 잘 아는 분야에 집중";
    return "단일 자산 집중 — 한 분야에 모든 자원 투입";
  }
  if (axis === "holding") {
    if (score >= 80) return "장기 보유형 — 자산을 시간에 맡김";
    if (score >= 50) return "균형 보유 — 적절한 시점에 매도";
    if (score >= 30) return "회전 매매형 — 차익실현 적극적";
    return "단기 트레이더 — 빠른 매매로 차익";
  }
  return "";
}

// 🆕 페르소나 결과를 LLM 프롬프트용 텍스트로 정형화
function buildPersonaContext(persona) {
  if (!persona) return "";
  const info = persona.personaInfo || {};
  const evidence = persona.evidence || [];
  const evidenceText = evidence.length > 0
    ? evidence.map((e, i) => `  ${i + 1}. ${e}`).join("\n")
    : "  (진단 근거 미확보)";

  // 🆕 4축 성향 점수 표시 (있을 때만)
  const t = persona.traits;
  const traitsText = t ? `

 4축 성향 점수 (MBTI 스타일 분석):
   적극성: ${t.aggression}/100 → ${t.comments.aggression}
   결정 속도: ${t.speed}/100 → ${t.comments.speed}
   분산도: ${t.diversity}/100 → ${t.comments.diversity}
   보유 성향: ${t.holding}/100 → ${t.comments.holding}
` : "";

  return `
═══════════════════════════════════════════════════
 8 페르소나 진단 결과 (이번 게임 데이터 기반) — 반드시 명시적으로 인용
═══════════════════════════════════════════════════
이 진단은 플레이어의 실제 의사결정 패턴을 10가지 지표로 분석한 결과입니다.
프리미엄 피드백에 다음 페르소나의 특성과 권장 사항을 자연스럽게 녹여주세요.

 진단된 페르소나: ${info.icon || ""} ${info.name || "-"} (${info.nameEn || "-"})
 분류: ${info.classification || "-"}

 진단 근거 (구체적 게임 데이터):
${evidenceText}
${traitsText}
 핵심 진단 (관찰): 
${persona.diagnosis || "(진단 내용 미확보)"}

 의미 (해석): 
${persona.meaning || "(해석 내용 미확보)"}

 다음 시도 (확장 권장): 
${persona.nextStep || "(권장 행동 미확보)"}

═══════════════════════════════════════════════════
 게임 지표 용어 사전 — 반드시 이 정의대로 풀어서 설명
═══════════════════════════════════════════════════
독자는 일반 사용자입니다. 게임/금융 전문 약어는 절대 그대로 쓰지 말고
다음 용어집에 따라 풀어서 설명하세요. 일반 주식 시장 용어와 의미가 다른
것에 특히 주의하세요.

 P/E Ratio (Passive-to-Expense Ratio):
   = 패시브 인컴(자산이 만들어주는 월 현금흐름) ÷ 월 총 지출
   → "패시브 인컴이 월 지출의 X배" 또는 "수동소득 대비 지출 비율 X" 식으로 풀어쓰기
   → 1.0 이상 = 쥐경주 탈출 (자산이 생활비를 모두 감당)
   → 0.5 = 자산 소득이 지출의 절반만 감당 (탈출 절반 진행)
   → 0.0 = 패시브 인컴이 전혀 없음 (모든 수입이 노동에서)
    일반 주식의 P/E Ratio(주가/순이익)와 완전히 다른 개념! 절대 혼동 금지.

 활용률 (Utilization Rate):
   = 매수 결정 횟수 ÷ 게임 중 만난 자산 매수 기회 횟수
   → "기회를 본 카드 중 X%에서 실제 매수 결정"
   → 70% 이상 = 적극적, 30~70% = 신중, 30% 미만 = 보수적

 자산 회전율 (Asset Turnover):
   = (매도 횟수 ÷ 매수 횟수) × 100
   → "산 자산 중 X%를 다시 매도" 의미. 단기 매매 지향성 지표

 현금 비중 (Cash Ratio):
   = 보유 현금 ÷ 총 자산
   → 100% = 모든 자산이 현금 (자산 다각화 안 함)
   → 0% = 자산을 적극 활용 (현금이 거의 없음)

 레버리지 (Leverage):
   = 부채 ÷ 자산
   → 0% = 부채 없음 (보수적)
   → 50% 이상 = 적극적으로 빚을 활용해 자산 매입

 쥐경주 탈출 (Rat Race Escape):
   = 패시브 인컴이 월 지출보다 커진 상태
   → 이 게임의 최종 목표. "자산이 알아서 생활비를 만들어주는 단계"

 6 Levels of Wealth — 경제적 성장 6단계 (이번 게임 결과로 진단):
   - L1 경제적 의존: 노동 100% 의존, 패시브 인컴 0
   - L2 경제적 생존: 비상금 6~12개월분 확보 (현금만 있음)
   - L3 재정적 안정: 첫 자산 매입, 노동+자산 병행
   - L4 금융 안정성: 패시브 인컴 + 노동 = 지출의 2배
   - L5 경제적 자유: 패시브 인컴 ≥ 지출의 2배 (탈출 + 여유)
   - L6 재정적 풍요: 패시브 인컴 >> 지출, Legacy 단계

 본문에 위 약어/지표를 언급할 때는 반드시:
   ① 첫 등장 시 "(패시브 인컴 ÷ 지출 비율)" 같이 풀어 설명
   ② 단순 수치 대신 의미로 표현. 예: "P/E Ratio 0.0" → "자산이 만들어주는 수입이 아직 0원" 
   ③ "L1" 같은 단계 표기도 풀어쓰기. 예: "L1" → "L1 경제적 의존 단계" 또는 "노동 100% 의존" 

═══════════════════════════════════════════════════
 출력 형식 — 반드시 지킬 것:

본문 어디든 한 곳에서, 별도 섹션으로 페르소나를 명시 인용해야 합니다.
다음 형식을 그대로 따르세요 (이 부분은 추상화하지 말고 명시):

## 당신의 재무 페르소나

![${info.name || "페르소나"}](https://cashflow-coach.vercel.app/personas/${(info.key || "").toLowerCase()}.png)

**${info.icon || "👤"} ${info.name || ""} (${info.nameEn || ""})**
분류: ${info.classification || "-"}

> [위 진단 근거 중 가장 인상적인 2~3개를 선별해 인용 — 구체적 숫자 + 한글 풀이 함께]

[페르소나의 의미를 1~2문장으로 풀어서 설명 — 모든 약어/수치는 일상 언어로]

[다음 시도 권장 사항을 1~2문장 + 구체적 행동 1가지]

예시 (좋은 인용):
- "P/E Ratio 0.0으로 패시브 인컴이 부족"
- "패시브 인컴(자산이 만들어주는 월 수입) 비율이 0 — 모든 수입이 아직 노동에서 나오는 상태"
- "활용률 78%, 자산 회전율 22%"
- "기회 카드 중 78%에서 실제 매수를 시도(적극적), 그중 22%만 다시 매도(장기 보유 지향)"

 위 형식은 변형하지 마세요. 페르소나 이름과 분류는 위 데이터를 그대로 사용하세요.
 페르소나 섹션은 본문 코칭 메시지 앞쪽 (인사말 직후) 또는 뒤쪽 (마무리 전) 중 자연스러운 위치에 배치하세요.

추가로:
- 본문 다른 부분에서도 페르소나 이름을 1~2회 더 자연스럽게 언급하면 좋습니다
- 진단 근거의 숫자를 본문 코칭과 연결할 때 반드시 "용어 사전" 정의를 따르세요
═══════════════════════════════════════════════════
`;
}

export async function generatePaidFeedback({ tier, version, turns, simText, extraContext = "", gameSnapshot = null, turnLog = null, startAge = DEBRIEF_START_AGE }) {
  // 🆕 3티어: 1 = 상세(Sonnet·3,000토큰), 2 = 프리미엄(Opus·6,000토큰). 그 밖의 값은 프리미엄으로 처리.
  const paidTier = Number(tier) === 1 ? 1 : 2;
  const isPremium = paidTier === 2;
  const model = isPremium ? MODEL_OPUS : MODEL_SONNET;
  const detail = FEEDBACK_DETAIL[paidTier];
  const maxTokens = FEEDBACK_MAX_TOKENS[paidTier];

  // 🆕 프리미엄(tier=2)일 때만 페르소나 진단 실행 → 프롬프트에 추가
  let personaContext = "";
  let personaForCard = null; // buildHardcodedPersonaCard용 traits 보존
  if (isPremium && turnLog && Array.isArray(turnLog) && turnLog.length > 0) {
    console.log(`[generatePaidFeedback] 🎭 페르소나 진단 시작 (turnLog ${turnLog.length}개)`);
    const persona = await tryDiagnosePersona(gameSnapshot, turnLog);
    if (persona) {
      personaContext = buildPersonaContext(persona);
      personaForCard = persona; // traits 포함된 persona 보존
      console.log(`[generatePaidFeedback] ✅ 페르소나 진단 완료: ${persona?.personaInfo?.name || "?"}, traits=${JSON.stringify(persona.traits)}`);
    } else {
      console.log(`[generatePaidFeedback] ⚠️ 페르소나 진단 결과 없음 (게임 데이터 부족 가능)`);
    }
  }

  // 🆕 유료 피드백 전용: 6 Levels of Wealth + 3원칙 코칭 가이드
  const PAID_COACHING_FRAMEWORK = `
═══════════════════════════════════════════════════
 6 Levels of Wealth (경제적 성장 6단계) — 반드시 활용할 것
═══════════════════════════════════════════════════
이 프레임워크는 유료 코칭의 핵심 차별화 요소입니다.
반드시 분석에 다음을 포함시키세요:

1 게임 결과로부터 플레이어의 현재 단계를 진단
   - L1 경제적 의존(Active Income Only): 수입=지출, 저축 거의 없음, 노동 100% 의존
   - L2 경제적 생존(Financial Survival): 비상금 6~12개월분 확보 단계
   - L3 재정적 안정(Financial Stability): 수입이 지출의 2배 이상, 첫 자산 보유, 그러나 노동 의존
   - L4 금융 안정성(Financial Security): 근로+수동 소득 > 지출 2배, CF 자산 다수
   - L5 경제적 자유(Financial Freedom): 수동 소득 ≥ 지출의 2배 (게임 탈출 + 여유)
   - L6 재정적 풍요(Financial Abundance): 수동 소득 >> 지출, 사회 환원/유산 단계

2 단계별 행동 지침 제시 — 현재 단계에 맞는 구체적 행동
   - L1: 절대 무리한 투자 금지. 지출 관리 + 소득 증대 + '지식 투자'
   - L2: 월 지출의 6~12배 비상금 모으기. 부채 상환보다 현금 보유 우선
   - L3: 남는 돈으로 수동적 소득 시스템 구축. 보험으로 리스크 방어
   - L4: 본격적 자산 배분(사업/주식/펀드/채권). CF 발생 자산 우선
   - L5: 노동이 '선택'이 되는 단계. 포트폴리오 다각화
   - L6: 자아실현, 사회 기여, Legacy 남기는 삶

3 다음 단계로 가는 경로 명시
   - "당신은 현재 L2에서 L3로 가고 있다. 첫 CF 자산을 매입하면 도약한다"
   - 구체적 KPI 제시 (수동소득 목표, 자산 개수, 비상금 개월수)

 추가로 다음 3원칙도 적절히 인용하세요:

원칙 1. 기준점의 내재화
   성공의 기준을 시장 지수나 친구의 수익률이 아니라
   '어제의 나보다 얼마나 더 탄탄해졌는가'에 두는 것

원칙 2. 시간의 주권 되찾기
   경제적 자유의 본질은 '하기 싫은 일을 하지 않아도 되는 상태'
   내가 통제할 수 있는 범위(지출 관리, 자기 계발)에 집중

원칙 3. 자산보다 중요한 '시스템'
   재무적 시스템(보험, 비상금, 자동 저축)이 견고하면
   하락장에 오히려 기회를 잡을 수 있는 여유가 생긴다

═══════════════════════════════════════════════════
중요: 위 프레임워크는 유료 콘텐츠의 가치를 만드는 핵심입니다.
스토리텔링 안에 자연스럽게 녹이되, 반드시 다음 3가지를 명시:
  ① 현재 어느 단계에 있는지
  ② 그 단계에서 해야 할 행동
  ③ 다음 단계로 가는 길
═══════════════════════════════════════════════════

═══════════════════════════════════════════════════
 "이 모임에 다시 오셔야 하는 이유" — 마무리 직전 풍부하게 작성할 것
═══════════════════════════════════════════════════
프리미엄 피드백 끝부분 ("## 마무리" 또는 그 직전)에 반드시 포함하세요.
"왜 한 번이 아니라 반복해서 와야 하는지"를 다음 4가지 측면에서 자연스럽게 풀어냅니다.

1 반복의 힘 — "패턴은 1회로 안 보입니다"
   - 이번 게임에서 보인 행동은 그저 한 단면. 5번, 10번 반복하면 "내가 매번 같은 실수를 하는 패턴"이 보입니다.
   - 부의 길은 직선이 아닙니다. 같은 함정에 두 번 빠지지 않으려면 반복 학습이 필요합니다.
   - Kevin은 13년간 5,000회 넘게 이 게임을 진행했습니다. 매 회 다른 통찰이 나옵니다.

2 꾸준함의 동력 — "혼자 하면 작심삼일"
   - 책 한 권 읽고 끝나는 것 vs 매월 함께 모여 점검하는 것 — 결과는 압도적으로 다릅니다.
   - 행동 변화는 "환경"이 만듭니다. 모임은 매월 자신을 점검하게 하는 환경입니다.
   - 한국 직장인 5명 중 4명이 재무 계획을 세워도 6개월 안에 포기. 모임은 그 이유를 해결합니다.

3 동료의 힘 — "다른 곳에서 못 나누는 이야기"
   - 직장에서 "월급 외 수익이 있어야겠다"고 말하면 "꿈깨라"는 답이 돌아옵니다.
   - 가족·친구는 "아직 어리니까", "안전이 우선이지" 같은 답만 돌려줍니다.
   - 부의 마인드를 가진 사람들끼리만 나눌 수 있는 솔직한 대화가 모임의 진짜 가치입니다.
   - 같은 게임을 한 사람들끼리 "당신은 어떤 선택을 했나요?" 묻는 그 순간, 진짜 학습이 일어납니다.

4 Kevin의 코칭 — "책에 없는 13년의 현장 통찰"
   - 책은 원리를 가르치지만, 적용은 사람마다 다릅니다. Kevin의 13년 경험은 그 적용 노하우입니다.
   - 한국적 맥락(전세, 월급, 부동산 집중)에서 부자 아빠 철학을 어떻게 풀어낼지 — 이건 어디서도 못 듣습니다.
   - 다음 모임에서 당신의 두 번째 게임이 어떻게 변할지 — Kevin이 직접 코칭합니다.

 작성 규칙:
- 위 4가지를 형식적으로 나열하지 말고, 사용자의 이번 게임 결과와 연결해서 자연스럽게 풀어내세요.
- 예: "오늘 당신이 (구체적 행동)을 한 것은 좋았지만, 이게 패턴이 되려면 반복이 필요합니다. 모임에 와서 두 번째 게임을 해보면..."
- 마케팅 톤이 아니라 "친구가 진심으로 권하는 톤"으로 작성하세요.
- 분량: 마무리 섹션 안에 200~400자 정도로 자연스럽게 녹이기.
═══════════════════════════════════════════════════
`;

  // 🆕 모델별 timeout (Opus는 더 느림)
  const isOpus = (model || "").includes("opus");
  const TIMEOUT_MS = isOpus ? 120000 : 60000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  console.log(`[generatePaidFeedback] API 호출 시작 — tier=${paidTier}, model=${model}, simText 길이=${(simText || "").length} (timeout ${TIMEOUT_MS/1000}초)`);

  let response;
  try {
    response = await fetch("/api/feedback", {
      method: "POST",
      headers: await getFeedbackAuthHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
        model, max_tokens: maxTokens,
        // 🆕 startAge 동적 반영 - SYSTEM_PROMPT의 "25세시작"을 실제 시작 나이로 교체
        system: SYSTEM_PROMPT.replace("25세시작", `${startAge}세시작`),
        messages: [{
          role: "user",
          content: `캐쉬플로우${version} ${turns}턴 디브리핑 총평.\n 사용자 실제 시작 나이: ${startAge}세 (모든 나이 매핑은 ${startAge}세부터 시작. 게임 끝 = ${startAge + 40}세).\n${simText}\n${extraContext}\n${isPremium ? personaContext : ""}\n\n${isPremium ? PAID_COACHING_FRAMEWORK : DETAIL_COACHING_FRAMEWORK}\n\n${detail}`,
        }],
      }),
    });
  } catch (e) {
    clearTimeout(timeoutId);
    if (e.name === "AbortError") {
      throw new Error(`API 응답 시간 초과 (${TIMEOUT_MS/1000}초). 네트워크 상태를 확인하거나 다시 시도해주세요.`);
    }
    throw e;
  }
  clearTimeout(timeoutId);
  console.log(`[generatePaidFeedback] API 응답 수신 — status=${response.status}`);
  if (!response.ok) {
    const err = feedbackAuthError(response.status) || new Error(`API 오류 (${response.status})`);
    err.status = response.status;
    throw err;
  }
  const data = await response.json();
  if (!data.content) throw new Error("예상치 못한 응답입니다.");
  console.log(`[generatePaidFeedback] ✅ 응답 처리 완료`);
  let llmText = data.content.filter(c => c.type === "text").map(c => c.text).join("\n");

  // 🆕 하드코딩 안전장치: 프리미엄(tier=2)에서 페르소나 진단이 있는데
  //    LLM 응답에 페르소나 명시 섹션이 없으면 자동으로 prepend.
  //    LLM이 잘 통합했다면 그대로 두고, 누락됐을 때만 보강하는 방어 로직.
  if (isPremium && personaContext) {
    // LLM이 이미 페르소나 섹션을 만들었는지 확인 (헤더 또는 페르소나 이름 인용)
    const hasPersonaSection =
      /## 🎭|## 페르소나|🎭 당신의 재무 페르소나|🎭 당신의 페르소나/.test(llmText);

    if (!hasPersonaSection) {
      console.log(`[generatePaidFeedback] ⚠️ LLM이 페르소나 섹션 누락 → 하드코딩 카드 자동 prepend`);
      // personaContext에서 진단 결과만 추출해 카드 형태로 변환
      // 🆕 traits 함께 전달 (4축 점수가 마크다운에 인코딩됨)
      const card = buildHardcodedPersonaCard(personaContext, personaForCard?.traits);
      llmText = card + "\n\n---\n\n" + llmText;
    } else {
      console.log(`[generatePaidFeedback] ✅ LLM이 페르소나 섹션 자체 생성`);
      // 🆕 LLM이 만든 섹션에도 traits 마커 주입 (PersonaCard가 인식하도록)
      if (personaForCard?.traits) {
        const t = personaForCard.traits;
        const traitsMarker = `\n<!-- TRAITS:aggression=${t.aggression},speed=${t.speed},diversity=${t.diversity},holding=${t.holding} -->\n`;
        // ## 🎭 헤더 직후에 마커 삽입
        llmText = llmText.replace(/(##\s*[^\n]*\n)/, `$1${traitsMarker}`);
      }
    }
  }

  return llmText;
}

// 🆕 페르소나 컨텍스트에서 사용자에게 보일 카드 텍스트 추출
// LLM이 페르소나 섹션을 안 만들었을 때 폴백으로 사용
function buildHardcodedPersonaCard(personaContext, traits = null) {
  // personaContext는 buildPersonaContext()의 반환 텍스트
  // 그 안에서 사용자에게 보여줄 부분만 추출 (LLM 지침은 제외)
  const lines = personaContext.split("\n");
  let nameLine = "";
  let classLine = "";
  let evidenceLines = [];
  let diagnosisLine = "";
  let meaningLine = "";
  let nextStepLine = "";
  let mode = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("📌 진단된 페르소나:")) {
      nameLine = trimmed.replace(" 진단된 페르소나:", "").trim();
      continue;
    }
    if (trimmed.startsWith("📌 분류:")) {
      classLine = trimmed.replace(" 분류:", "").trim();
      continue;
    }
    if (trimmed.startsWith("📊 진단 근거")) { mode = "evidence"; continue; }
    if (trimmed.startsWith("📊 핵심 진단")) { mode = "diagnosis"; continue; }
    if (trimmed.startsWith("💡 의미")) { mode = "meaning"; continue; }
    if (trimmed.startsWith("🌱 다음 시도")) { mode = "nextStep"; continue; }
    if (trimmed.startsWith("═")) { mode = ""; continue; }
    if (trimmed.startsWith("🚨") || trimmed.startsWith("⚠️")) { mode = ""; continue; }
    if (trimmed.startsWith("##") || trimmed.startsWith("**") || trimmed.startsWith(">")) { mode = ""; continue; }

    if (mode === "evidence" && trimmed && /^\d+\./.test(trimmed)) {
      evidenceLines.push(trimmed);
    } else if (mode === "diagnosis" && trimmed && !diagnosisLine) {
      diagnosisLine = trimmed;
    } else if (mode === "meaning" && trimmed && !meaningLine) {
      meaningLine = trimmed;
    } else if (mode === "nextStep" && trimmed && !nextStepLine) {
      nextStepLine = trimmed;
    }
  }

  // 진단 근거 상위 3개만 표시 (가독성)
  const topEvidence = evidenceLines.slice(0, 3).join("\n");

  // 🆕 약어/지표 자동 풀어쓰기 — evidence 라인 안의 약어를 사용자 친화적으로 변환
  const humanizedEvidence = humanizeMetricTerms(topEvidence);
  const humanizedDiagnosis = humanizeMetricTerms(meaningLine || diagnosisLine || "");
  const humanizedNextStep = humanizeMetricTerms(nextStepLine || "");

  // 🆕 페르소나 키로부터 이미지 파일 경로 추출
  // nameLine 예: "👑 완성형 설계자 (Master Architect)" → "master_architect"
  const personaImageUrl = getPersonaImageUrl(nameLine);

  // 🆕 4축 점수를 마크다운에 인코딩 (extractPersonaFromText가 파싱)
  // 형식: <!-- TRAITS:aggression=80,speed=65,diversity=33,holding=90 -->
  // (HTML 주석은 표시 안 되지만 텍스트로는 남음 → 추출 가능)
  const traitsMarker = traits
    ? `\n<!-- TRAITS:aggression=${traits.aggression},speed=${traits.speed},diversity=${traits.diversity},holding=${traits.holding} -->\n`
    : "";

  return `## 당신의 재무 페르소나

${personaImageUrl ? `![${nameLine || "페르소나"}](${personaImageUrl})

` : ""}**${nameLine || "(페르소나 진단 결과)"}**
${classLine ? `분류: ${classLine}` : ""}
${traitsMarker}
### 진단 근거 (게임 데이터 기반)

${humanizedEvidence || "(진단 근거 미확보)"}

### 의미

${humanizedDiagnosis || "(진단 내용 미확보)"}

### 다음 시도

${humanizedNextStep || "(권장 사항 미확보)"}

>**용어 풀이**
> · **패시브 인컴**: 자산(부동산·사업·배당)이 매달 만들어주는 현금흐름. 일하지 않아도 들어오는 수입.
> · **P/E Ratio**: 패시브 인컴을 월 지출로 나눈 비율. 1.0 이상이면 자산이 생활비를 모두 감당 → 쥐경주 탈출.
> · **활용률**: 게임 중 만난 매수 기회 카드 중 실제로 매수한 비율.
> · **자산 회전율**: 매수한 자산 중 매도까지 한 비율. 100%면 단타, 0%면 장기 보유.
> · **레버리지**: 부채를 활용해 더 큰 자산을 매입하는 비율. 부자 아빠 전략의 핵심.`;
}

// 🆕 페르소나 이름에서 이미지 URL 매핑
// 8개 페르소나 PNG 파일 경로를 반환. /public/personas/{key}.png 형태.
function getPersonaImageUrl(nameLine) {
  if (!nameLine || typeof window === "undefined") return null;

  const key = getPersonaKey(nameLine);
  if (!key) return null;
  const PROD_DOMAIN = "https://cashflow-coach.vercel.app";
  return `${PROD_DOMAIN}/personas/${key}.png`;
}

// 🆕 페르소나 이름에서 key 추출 (이미지 + 메타 모두 사용)
export function getPersonaKey(nameLine) {
  if (!nameLine) return null;
  const PERSONA_KEY_MAP = {
    "완성형 설계자": "master_architect",
    "Master Architect": "master_architect",
    "여유로운 탐험가": "optimistic_explorer",
    "Optimistic Explorer": "optimistic_explorer",
    "신중한 성취자": "anxious_achiever",
    "Anxious Achiever": "anxious_achiever",
    "성장이 필요한 도전가": "sensitive_challenger",
    "성장 도전가": "sensitive_challenger",
    "Sensitive Challenger": "sensitive_challenger",
    "전략적 레버리지 전문가": "strategic_builder",
    "전략적 레버리지": "strategic_builder",
    "Strategic Builder": "strategic_builder",
    "열정적인 행동파": "active_risk_taker",
    "열정적 행동파": "active_risk_taker",
    "Active Risk-Taker": "active_risk_taker",
    "안정 중심 자산가": "safe_haven_keeper",
    "안정 자산가": "safe_haven_keeper",
    "Safe-Haven Keeper": "safe_haven_keeper",
    "성실한 저축가": "diligent_saver",
    "Diligent Saver": "diligent_saver",
  };
  for (const [name, key] of Object.entries(PERSONA_KEY_MAP)) {
    if (nameLine.includes(name)) return key;
  }
  return null;
}

// 🆕 8 페르소나 메타데이터 (강점 / 약점 / 추천 행동 / 임팩트 키워드)
//
// 각 페르소나의 본질을 보여주는 고정 데이터.
// PersonaCard에서 시각적으로 표시.
export const PERSONA_META = {
  master_architect: {
    icon: "",
    color: "#BC841B",        // 골드
    accentColor: "#8C6412",
    gradient: "linear-gradient(135deg, #BC841B20, #B87A1415)",
    keywords: ["균형", "장기 시야", "통제력", "전략적 사고", "자산 다각화"],
    strengths: [
      "기회를 정확히 식별하고 적시에 행동함",
      "자산 포트폴리오를 다각화하여 위험 분산",
      "장기 보유 전략으로 누적 효과 극대화",
    ],
    weaknesses: [
      "이미 잘하고 있어 큰 개선점이 적음",
      "안주하지 않고 지속적 학습이 필요",
    ],
    nextActions: [
      "사업 영역 확장 - B 분면 진입 시도",
      "다른 사람의 재무 멘토링 시작",
      "더 큰 부동산 거래나 합자 투자 도전",
    ],
  },
  optimistic_explorer: {
    icon: "",
    color: "#C4703A",        // 오렌지
    accentColor: "#fdba74",
    gradient: "linear-gradient(135deg, #C4703A20, #B45C1C15)",
    keywords: ["탐험", "낙관", "기회 발견", "적극성", "유연한 사고"],
    strengths: [
      "기회 카드를 두려워하지 않고 적극 검토",
      "다양한 자산군에 시도해보는 호기심",
      "변화에 빠르게 적응하는 유연성",
    ],
    weaknesses: [
      "충동적 매수로 자산 회전율이 높음",
      "한 자산을 오래 보유하지 못함",
      "재무제표 분석보다 직관에 의존",
    ],
    nextActions: [
      "매수 전 P/E Ratio 1.0 룰 적용 - 월 현금흐름이 가격의 1% 이상인지 확인",
      "최소 5턴 이상 보유 다짐",
      "분기당 자산 1개씩 전략적으로 늘리기",
    ],
  },
  anxious_achiever: {
    icon: "",
    color: "#4C7EB2",        // 블루
    accentColor: "#4A76A0",
    gradient: "linear-gradient(135deg, #4C7EB220, #3A6EA515)",
    keywords: ["신중함", "분석", "리스크 회피", "장기 보유", "안정 추구"],
    strengths: [
      "재무제표를 꼼꼼히 검토하는 분석력",
      "한 번 매수한 자산은 장기 보유",
      "부채 사용을 최소화하는 보수적 운영",
    ],
    weaknesses: [
      "분석 마비로 좋은 기회를 놓침",
      "활용률이 낮아 자산 축적이 느림",
      "리스크 회피가 과도하여 성장 제한",
    ],
    nextActions: [
      '"분석은 3분만, 결정은 즉시" 룰 적용',
      "현금흐름이 양수인 자산은 무조건 매수",
      "작은 부동산부터 레버리지 1번 시도",
    ],
  },
  sensitive_challenger: {
    icon: "",
    color: "#7361A8",        // 보라
    accentColor: "#7E6FB0",
    gradient: "linear-gradient(135deg, #7361A820, #6B5AA615)",
    keywords: ["성장 가능성", "감정 민감", "학습 의지", "도전 정신", "발전 중"],
    strengths: [
      "도전을 두려워하지 않는 용기",
      "실패를 학습으로 전환하는 능력",
      "감정 변화에 민감하여 시장 분위기를 빠르게 감지",
    ],
    weaknesses: [
      "감정에 휘둘려 매수/매도 결정이 흔들림",
      "전략보다 그때그때의 직감에 의존",
      "손실 회피 본능이 강해 손절을 못 함",
    ],
    nextActions: [
      "매수/매도 전 24시간 룰 - 감정이 진정된 후 결정",
      "사전에 매도 조건(예: -20%)을 명문화",
      "투자 일지 작성으로 감정 패턴 객관화",
    ],
  },
  strategic_builder: {
    icon: "",
    color: "#34d399",        // 에메랄드
    accentColor: "#6ee7b7",
    gradient: "linear-gradient(135deg, #34d39920, #2E7D6315)",
    keywords: ["레버리지", "현금흐름 중심", "전략적", "자산 구축", "B 분면 사고"],
    strengths: [
      "부채를 자산 매입에 활용하는 레버리지 전략",
      "월 현금흐름이 양수인 자산만 선별",
      "자산 매입 → 운영 → 수확 사이클 이해",
    ],
    weaknesses: [
      "레버리지 의존도가 너무 높을 수 있음",
      "시장 충격(금리 인상, 공실 등)에 취약",
      "수동적 수입 외 다양화 부족",
    ],
    nextActions: [
      "부채 비율 50% 이하로 유지",
      "비상 자금 6개월치 확보",
      "사업체 매수로 B 분면 영역 확장",
    ],
  },
  active_risk_taker: {
    icon: "",
    color: "#C25A4E",        // 레드
    accentColor: "#B4574A",
    gradient: "linear-gradient(135deg, #C25A4E20, #C0392B15)",
    keywords: ["행동력", "리스크 감수", "공격적", "주식 집중", "단기 관심"],
    strengths: [
      "기회가 보이면 즉시 행동하는 결단력",
      "큰 변동성을 견디는 멘탈",
      "고수익 자산에 집중 투자할 용기",
    ],
    weaknesses: [
      "과도한 리스크로 큰 손실 가능성",
      "주식 단타 위주로 패시브 인컴 부족",
      "분산 투자 부족으로 한 번에 무너질 위험",
    ],
    nextActions: [
      "포트폴리오 30% 이상은 부동산/사업 등 현금흐름 자산으로",
      "레버리지 비율 50% 이하 룰",
      "장기 보유 자산 1개 이상 확보",
    ],
  },
  safe_haven_keeper: {
    icon: "",
    color: "#94a3b8",        // 슬레이트
    accentColor: "#cbd5e1",
    gradient: "linear-gradient(135deg, #94a3b820, #64748b15)",
    keywords: ["안정", "현금 중심", "보수적", "리스크 회피", "장기 안정"],
    strengths: [
      "시장 충격에서 자산을 지키는 능력",
      "현금 비중을 높게 유지해 기회 대응 가능",
      "감정 동요 없이 일관된 운영",
    ],
    weaknesses: [
      "성장 정체 - 자산이 시간만큼 못 자람",
      "인플레이션으로 현금 가치 잠식",
      "복리 효과를 누리지 못함",
    ],
    nextActions: [
      "현금 비중 30% 이하로 줄이기",
      "월 현금흐름 양수 자산 1개 매수",
      '"잃지 않는 것" 보다 "성장하는 것"에 무게 두기',
    ],
  },
  diligent_saver: {
    icon: "",
    color: "#2E7D63",        // 그린
    accentColor: "#3F7C61"  ,
    gradient: "linear-gradient(135deg, #2E7D6320, #27695115)",
    keywords: ["저축", "성실함", "근면", "출발선", "노동 수입 의존"],
    strengths: [
      "재무 기초가 튼튼함 - 지출 통제 능력",
      "꾸준히 모으는 인내심",
      "부채를 기피하는 신중함",
    ],
    weaknesses: [
      '"돈을 모으는 것"과 "돈이 일하게 하는 것"의 차이를 이해 못 함',
      "노동 수입(E/S 분면)에 100% 의존",
      "자산 매수 결정이 거의 없음 - 활용률 낮음",
    ],
    nextActions: [
      '소액이라도 자산 1개를 매수해 "주인" 경험 쌓기',
      "월 지출의 10%만이라도 패시브 인컴 자산으로 전환",
      "재무제표의 자산/부채 칸 채우기 시작",
    ],
  },
};

// 🆕 PersonaCard 컴포넌트 - 프리미엄 페르소나 카드
//
// displayText의 마크다운 페르소나 섹션을 대체하는 React 시각 컴포넌트.
// 좌측: 큰 이미지 + 그라데이션 배경
// 우측: 이름/분류/강점/약점/추천 행동/키워드 카드들
export function PersonaCard({ personaName, personaClass, evidence, meaning, nextStep, traits }) {
  if (!personaName) {
    if (typeof window !== "undefined") {
      console.warn("[PersonaCard] ⚠️ personaName이 비어있어 렌더링 안 함");
    }
    return null;
  }

  const key = getPersonaKey(personaName);
  const meta = key ? PERSONA_META[key] : null;
  const imageUrl = key ? `https://cashflow-coach.vercel.app/personas/${key}.png` : null;

  // 🆕 디버깅: 페르소나 매핑 결과 콘솔 로그
  if (typeof window !== "undefined") {
    console.log("[PersonaCard] 🎭 페르소나 카드 렌더링", {
      personaName,
      key,
      hasImage: !!imageUrl,
      imageUrl,
      hasMeta: !!meta,
    });
  }

  // 🆕 이미지 로드 실패 추적용 state
  const [imageError, setImageError] = useState(false);

  // 메타가 없으면 기본값 (예외 케이스 - 매핑 안 되는 페르소나)
  const m = meta || {
    icon: "",
    color: "#7361A8",
    accentColor: "#7E6FB0",
    gradient: "linear-gradient(135deg, #7361A820, #6B5AA615)",
    keywords: [],
    strengths: [],
    weaknesses: [],
    nextActions: [],
  };

  return (
    <div style={{
      marginTop: 24, marginBottom: 24,
      padding: 0,
      borderRadius: 18,
      background: m.gradient,
      border: `2px solid ${m.color}40`,
      boxShadow: `0 4px 20px ${m.color}15`,
      overflow: "hidden",
    }}>
      {/* 헤더 - 그라데이션 라벨 */}
      <div style={{
        padding: "10px 20px",
        background: `${m.color}25`,
        borderBottom: `1px solid ${m.color}30`,
        display: "flex", alignItems: "center", gap: 8,
      }}>
        <span style={{ fontSize: 16 }}><Doodle name="users" size={16} /></span>
        <span style={{
          fontSize: 11, fontWeight: 800, letterSpacing: 2,
          color: m.color, textTransform: "uppercase",
        }}>
          당신의 재무 페르소나
        </span>
      </div>

      {/* 메인 컨텐츠 - 이미지 + 정보 */}
      <div style={{
        padding: 20,
        display: "flex", flexDirection: "row", gap: 20,
        flexWrap: "wrap",
      }}>
        {/* 좌측: 큰 이미지 (이미지 없거나 에러여도 이모지 자리는 항상 표시) */}
        <div style={{
          flex: "0 0 auto",
          display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
        }}>
          <div style={{
            width: 140, height: 140, borderRadius: 16,
            background: `${m.color}15`,
            padding: 8,
            border: `2px solid ${m.color}40`,
            display: "flex", alignItems: "center", justifyContent: "center",
            position: "relative",
          }}>
            {imageUrl && !imageError ? (
              <img
                src={imageUrl}
                alt={personaName}
                style={{
                  width: "100%", height: "100%", objectFit: "contain",
                  borderRadius: 10,
                }}
                onError={(e) => {
                  console.error("[PersonaCard] 🚨 이미지 로드 실패:", imageUrl);
                  setImageError(true);
                }}
                onLoad={() => {
                  console.log("[PersonaCard] ✅ 이미지 로드 성공:", imageUrl);
                }}
              />
            ) : (
              // 이미지 없거나 로드 실패 시 큰 이모지로 폴백
              <div style={{
                fontSize: 80,
                lineHeight: 1,
                filter: `drop-shadow(0 0 12px ${m.color}40)`,
              }}>
                {m.icon}
              </div>
            )}
          </div>
          <div style={{ fontSize: 32 }}>{m.icon}</div>
        </div>

        {/* 우측: 이름 + 분류 + 의미 */}
        <div style={{ flex: 1, minWidth: 240 }}>
          <h3 style={{
            fontSize: 22, fontWeight: 900, color: m.color,
            margin: "0 0 4px", lineHeight: 1.2,
          }}>
            {personaName}
          </h3>
          {personaClass && (
            <div style={{
              fontSize: 11, color: "var(--text-3)", marginBottom: 12,
            }}>
              {personaClass}
            </div>
          )}

          {/* 임팩트 키워드 - 칩 형태 */}
          {m.keywords && m.keywords.length > 0 && (
            <div style={{
              display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14,
            }}>
              {m.keywords.map((kw, i) => (
                <span key={i} style={{
                  fontSize: 10, fontWeight: 700,
                  padding: "4px 10px", borderRadius: 12,
                  background: `${m.color}25`,
                  color: m.accentColor,
                  border: `1px solid ${m.color}40`,
                }}>
                  #{kw}
                </span>
              ))}
            </div>
          )}

          {/* 핵심 의미 (LLM이 쓴 그 사람만의 진단) */}
          {meaning && (
            <div style={{
              padding: 12, borderRadius: 10,
              background: "rgba(250,246,238,0.86)",
              border: `1px solid ${m.color}20`,
              fontSize: 12, lineHeight: 1.7, color: "var(--text-body)",
            }}>
              <div style={{
                fontSize: 9, fontWeight: 800, color: m.color,
                marginBottom: 6, letterSpacing: 1,
              }}><Doodle name="bulb" size={13} /> 핵심 진단</div>
              {meaning}
            </div>
          )}
        </div>
      </div>

      {/* 4축 성향 점수 바 (MBTI 스타일) */}
      {traits && (
        <div style={{ padding: "0 20px 16px" }}>
          <div style={{
            padding: 16, borderRadius: 10,
            background: "rgba(250,246,238,0.86)",
            border: `1px solid ${m.color}25`,
          }}>
            <div style={{
              fontSize: 9, fontWeight: 800, color: m.color,
              marginBottom: 12, letterSpacing: 1,
            }}><Doodle name="chart-bars" size={13} /> 4축 성향 분석 (MBTI 스타일)</div>

            {[
              { axis: "aggression", label: " 적극성", left: "보수적", right: "적극적", score: traits.aggression },
              { axis: "speed", label: " 결정 속도", left: "신중", right: "빠른 행동", score: traits.speed },
              { axis: "diversity", label: " 분산도", left: "집중", right: "분산", score: traits.diversity },
              { axis: "holding", label: " 보유 성향", left: "단기", right: "장기", score: traits.holding },
            ].map((t, i) => {
              // 점수에 따라 좌/우 어느 쪽이 강조될지
              const isRightDominant = t.score >= 50;
              const dominantSide = isRightDominant ? t.right : t.left;
              const barColor = m.color;

              return (
                <div key={t.axis} style={{ marginBottom: i < 3 ? 14 : 0 }}>
                  {/* 라벨 + 점수 */}
                  <div style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                    marginBottom: 4,
                  }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-body)" }}>
                      {t.label}
                    </span>
                    <span style={{
                      fontSize: 10, fontWeight: 800, color: m.accentColor,
                      padding: "2px 8px", borderRadius: 10,
                      background: `${m.color}20`,
                    }}>
                      {dominantSide} {Math.max(t.score, 100 - t.score)}%
                    </span>
                  </div>

                  {/* 점수 바 (좌우 양방향 표시) */}
                  <div style={{
                    position: "relative",
                    height: 8, borderRadius: 4,
                    background: "var(--border)",
                    overflow: "hidden",
                    marginBottom: 4,
                  }}>
                    {/* 채워진 부분 */}
                    <div style={{
                      position: "absolute",
                      top: 0, bottom: 0,
                      left: isRightDominant ? "50%" : `${t.score}%`,
                      right: isRightDominant ? `${100 - t.score}%` : "50%",
                      background: `linear-gradient(${isRightDominant ? "90deg" : "270deg"}, ${barColor}, ${barColor}aa)`,
                      borderRadius: 4,
                    }} />
                    {/* 중앙 분리선 */}
                    <div style={{
                      position: "absolute",
                      top: 0, bottom: 0,
                      left: "50%",
                      width: 1,
                      background: "var(--text-3b)",
                    }} />
                  </div>

                  {/* 좌우 라벨 */}
                  <div style={{
                    display: "flex", justifyContent: "space-between",
                    fontSize: 9, color: "var(--text-2)",
                  }}>
                    <span style={{ color: !isRightDominant ? m.accentColor : "var(--text-2)" }}>{t.left}</span>
                    <span style={{ color: isRightDominant ? m.accentColor : "var(--text-2)" }}>{t.right}</span>
                  </div>
                </div>
              );
            })}

            {/* 일반론 코멘트 */}
            <div style={{
              marginTop: 14, paddingTop: 12,
              borderTop: `1px solid ${m.color}20`,
              fontSize: 10, color: "var(--text-3)", lineHeight: 1.6,
              fontStyle: "italic",
            }}>
               대부분의 투자자는 이 4가지 축에서 균형을 추구하지만, 자신의 강한 축을 알면 의사결정이 더 명확해집니다.
            </div>
          </div>
        </div>
      )}

      {/* 진단 근거 (LLM 생성) */}
      {evidence && (
        <div style={{
          padding: "0 20px 16px",
        }}>
          <div style={{
            padding: 14, borderRadius: 10,
            background: "rgba(250,246,238,0.86)",
            border: `1px solid ${m.color}20`,
          }}>
            <div style={{
              fontSize: 9, fontWeight: 800, color: m.color,
              marginBottom: 8, letterSpacing: 1,
            }}><Doodle name="chart-bars" size={13} /> 진단 근거 (이 게임 데이터 기반)</div>
            <div style={{
              fontSize: 11, lineHeight: 1.8, color: "var(--text-body)",
              whiteSpace: "pre-wrap",
            }}>
              {evidence}
            </div>
          </div>
        </div>
      )}

      {/* 강점 / 약점 그리드 */}
      <div style={{
        padding: "0 20px 16px",
        display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10,
      }}>
        {/* 강점 */}
        <div style={{
          padding: 14, borderRadius: 10,
          background: "#2E7D6308",
          border: "1px solid #2E7D6330",
        }}>
          <div style={{
            fontSize: 9, fontWeight: 800, color: "#3F7C61",
            marginBottom: 8, letterSpacing: 1,
          }}><Doodle name="sparkle" size={13} /> 강점</div>
          {m.strengths.length > 0 ? (
            <ul style={{
              margin: 0, paddingLeft: 16,
              fontSize: 11, lineHeight: 1.7, color: "var(--text-body)",
            }}>
              {m.strengths.map((s, i) => (
                <li key={i} style={{ marginBottom: i < m.strengths.length - 1 ? 4 : 0 }}>{s}</li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: 11, color: "var(--text-2)" }}>(분석 중)</div>
          )}
        </div>

        {/* 약점 */}
        <div style={{
          padding: 14, borderRadius: 10,
          background: "#C0392B08",
          border: "1px solid #C0392B30",
        }}>
          <div style={{
            fontSize: 9, fontWeight: 800, color: "#B4574A",
            marginBottom: 8, letterSpacing: 1,
          }}><Doodle name="warning" size={13} /> 약점</div>
          {m.weaknesses.length > 0 ? (
            <ul style={{
              margin: 0, paddingLeft: 16,
              fontSize: 11, lineHeight: 1.7, color: "var(--text-body)",
            }}>
              {m.weaknesses.map((w, i) => (
                <li key={i} style={{ marginBottom: i < m.weaknesses.length - 1 ? 4 : 0 }}>{w}</li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: 11, color: "var(--text-2)" }}>(분석 중)</div>
          )}
        </div>
      </div>

      {/* 추천 행동 (가장 액션 지향) */}
      {(m.nextActions.length > 0 || nextStep) && (
        <div style={{
          padding: "0 20px 20px",
        }}>
          <div style={{
            padding: 14, borderRadius: 10,
            background: `${m.color}10`,
            border: `1px solid ${m.color}40`,
          }}>
            <div style={{
              fontSize: 9, fontWeight: 800, color: m.color,
              marginBottom: 8, letterSpacing: 1,
            }}><Doodle name="target" size={13} /> 추천 행동</div>

            {/* LLM이 제안한 다음 시도 (개인화된 제안) */}
            {nextStep && (
              <div style={{
                fontSize: 12, lineHeight: 1.7, color: "var(--text-1)",
                fontWeight: 600,
                paddingBottom: 10, marginBottom: 10,
                borderBottom: m.nextActions.length > 0 ? `1px solid ${m.color}20` : "none",
              }}>
                <span style={{ color: m.accentColor, marginRight: 6 }}>▶</span>
                {nextStep}
              </div>
            )}

            {/* 메타데이터 추천 행동 (페르소나 일반 가이드) */}
            {m.nextActions.length > 0 && (
              <ul style={{
                margin: 0, paddingLeft: 16,
                fontSize: 11, lineHeight: 1.7, color: "var(--text-body)",
              }}>
                {m.nextActions.map((a, i) => (
                  <li key={i} style={{ marginBottom: i < m.nextActions.length - 1 ? 4 : 0 }}>{a}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// 🆕 displayText에서 페르소나 섹션을 분리 + 데이터 추출
//
// LLM이 만든 마크다운 또는 buildHardcodedPersonaCard가 만든 마크다운에서
// 페르소나 정보를 추출하고, 본문 텍스트에서는 그 섹션을 제거.
//
// returns: { cleanedText, personaData: {name, class, evidence, meaning, nextStep} | null }
export function extractPersonaFromText(displayText) {
  if (!displayText) return { cleanedText: displayText, personaData: null };

  // "## 🎭 당신의 재무 페르소나" 또는 "## 🎭 당신의 페르소나" 패턴 감지
  const sectionStartRegex = /(?:^|\n)##\s*\s*당신의\s*(?:재무\s*)?페르소나/;
  const startMatch = displayText.match(sectionStartRegex);
  if (!startMatch) {
    return { cleanedText: displayText, personaData: null };
  }

  const startIdx = startMatch.index;
  const beforeText = displayText.substring(0, startIdx);

  // 섹션 끝 찾기: 다음 ## 헤더 또는 텍스트 끝
  const remainingText = displayText.substring(startIdx + startMatch[0].length);
  const nextHeaderMatch = remainingText.match(/\n##\s/);
  const sectionEndIdx = nextHeaderMatch
    ? startIdx + startMatch[0].length + nextHeaderMatch.index
    : displayText.length;

  const sectionText = displayText.substring(startIdx, sectionEndIdx);
  const afterText = displayText.substring(sectionEndIdx);
  let cleanedText = (beforeText + afterText).replace(/\n{3,}/g, "\n\n").trim();

  // 섹션 내부에서 데이터 추출
  const lines = sectionText.split("\n");
  let name = "";
  let className = "";
  let evidence = "";
  let meaning = "";
  let nextStep = "";
  let mode = "";

  for (const line of lines) {
    const trimmed = line.trim();
    // 마크다운 이미지 ![](url) 라인 무시
    if (/^!\[.*\]\(.*\)$/.test(trimmed)) continue;

    // **이름** 라인 (페르소나 이름)
    if (!name) {
      const nameMatch = trimmed.match(/^\*\*(.+?)\*\*$/);
      if (nameMatch && !trimmed.startsWith("**진단")) {
        name = nameMatch[1].trim();
        continue;
      }
    }

    // 분류 라인
    if (trimmed.startsWith("분류:") || trimmed.startsWith("**분류:")) {
      className = trimmed.replace(/^\*?\*?분류:\*?\*?/, "").trim();
      continue;
    }

    // 섹션 헤더로 모드 변경
    if (/^###\s*📊\s*진단\s*근거/.test(trimmed)) { mode = "evidence"; continue; }
    if (/^###\s*💡\s*의미/.test(trimmed)) { mode = "meaning"; continue; }
    if (/^###\s*🌱\s*다음\s*시도/.test(trimmed)) { mode = "nextStep"; continue; }
    if (/^###\s/.test(trimmed)) { mode = ""; continue; }

    // ">" 인용은 용어 풀이 - 무시
    if (trimmed.startsWith(">")) continue;

    // 모드별 누적
    if (mode === "evidence" && trimmed) {
      evidence += (evidence ? "\n" : "") + trimmed;
    } else if (mode === "meaning" && trimmed) {
      meaning += (meaning ? " " : "") + trimmed;
    } else if (mode === "nextStep" && trimmed) {
      nextStep += (nextStep ? " " : "") + trimmed;
    }
  }

  // 🆕 4축 점수 마커 파싱 (HTML 주석 형태)
  // 형식: <!-- TRAITS:aggression=80,speed=65,diversity=33,holding=90 -->
  let traits = null;
  const traitsMatch = sectionText.match(/<!--\s*TRAITS:([^>]+?)\s*-->/);
  if (traitsMatch) {
    try {
      const params = traitsMatch[1];
      const parsed = {};
      params.split(",").forEach(pair => {
        const [k, v] = pair.split("=");
        if (k && v) parsed[k.trim()] = parseInt(v.trim());
      });
      if (parsed.aggression !== undefined && !isNaN(parsed.aggression)) {
        traits = {
          aggression: parsed.aggression,
          speed: parsed.speed || 0,
          diversity: parsed.diversity || 0,
          holding: parsed.holding || 0,
        };
      }
    } catch (e) { /* ignore */ }
  }

  // 🆕 cleanedText에서도 TRAITS 마커 제거 (안전장치)
  // 페르소나 섹션이 정상 분리됐으면 영향 없지만, 누락돼도 마커는 안 보이도록
  cleanedText = cleanedText.replace(/<!--\s*TRAITS:[^>]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();

  return {
    cleanedText,
    personaData: {
      name,
      class: className,
      evidence,
      meaning,
      nextStep,
      traits, // 4축 점수
    },
  };
}

// ═══════════════════════════════════════════════════
// 🆕 FeedbackSections — 마크다운 텍스트를 시각적 카드로 변환
// ═══════════════════════════════════════════════════
//
// LLM이 만든 마크다운 형식의 본문을 섹션별로 파싱해서
// 각각을 React 카드 컴포넌트로 렌더링. 프리미엄 피드백의 가독성과
// 시각적 임팩트를 높이는 핵심 컴포넌트.
//
// 인식하는 마크다운:
//   # H1            → 헤더 카드 (인사말)
//   ## H2           → 섹션 카드 (큰 박스)
//   ### H3          → 서브섹션 (섹션 안의 작은 카드)
//   **bold**        → 컬러 강조
//   > quote         → 인용 박스
//   - / 1. list     → 리스트 (들여쓰기)
//   $1,000          → 금액 강조
//   ---             → 구분선

// 마크다운 파싱 → 섹션 배열로 변환
export function parseMarkdownSections(text) {
  if (!text) return [];

  const lines = text.split("\n");
  const sections = [];
  let currentH2 = null; // { type: "h2", title, items: [...] }
  let currentH3 = null; // { type: "h3", title, content: [] }
  let buffer = []; // 본문 라인 누적
  let firstH1Done = false; // 첫 H1 (인사) 처리 완료

  const flushBuffer = () => {
    if (buffer.length > 0) {
      const content = buffer.join("\n").trim();
      if (content) {
        if (currentH3) {
          currentH3.content.push({ type: "text", value: content });
        } else if (currentH2) {
          currentH2.items.push({ type: "text", value: content });
        } else {
          sections.push({ type: "intro", value: content });
        }
      }
      buffer = [];
    }
  };

  const flushH3 = () => {
    if (currentH3) {
      currentH2.items.push(currentH3);
      currentH3 = null;
    }
  };

  const flushH2 = () => {
    flushBuffer();
    flushH3();
    if (currentH2) {
      sections.push(currentH2);
      currentH2 = null;
    }
  };

  for (let line of lines) {
    const raw = line;
    const trimmed = line.trim();

    // 페르소나 섹션은 PersonaCard로 별도 처리되므로 무시
    if (/^##\s*🎭/.test(trimmed)) continue;

    // 구분선 (---)
    if (/^---+$/.test(trimmed)) {
      flushBuffer();
      if (currentH3) flushH3();
      else if (currentH2) {} // H2 안의 ---는 무시 (이미 카드로 분리되니까)
      continue;
    }

    // H1: 첫 번째만 인사 헤더, 이후는 H2처럼 처리
    const h1Match = trimmed.match(/^#\s+(.+)$/);
    if (h1Match) {
      flushH2();
      if (!firstH1Done) {
        sections.push({ type: "h1", title: h1Match[1] });
        firstH1Done = true;
      } else {
        currentH2 = { type: "h2", title: h1Match[1], items: [] };
      }
      continue;
    }

    // H2: 큰 섹션 시작
    const h2Match = trimmed.match(/^##\s+(.+)$/);
    if (h2Match) {
      flushH2();
      currentH2 = { type: "h2", title: h2Match[1], items: [] };
      continue;
    }

    // H3: 서브섹션 시작
    const h3Match = trimmed.match(/^###\s+(.+)$/);
    if (h3Match) {
      flushBuffer();
      flushH3();
      currentH3 = { type: "h3", title: h3Match[1], content: [] };
      continue;
    }

    // 인용
    const quoteMatch = raw.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushBuffer();
      const target = currentH3
        ? currentH3.content
        : currentH2
        ? currentH2.items
        : sections;
      const last = target[target.length - 1];
      if (last && last.type === "quote") {
        last.value += "\n" + quoteMatch[1];
      } else {
        target.push({ type: "quote", value: quoteMatch[1] });
      }
      continue;
    }

    // 그 외는 본문 버퍼에 누적
    buffer.push(raw);
  }

  flushH2();
  return sections;
}

// 인라인 마크다운 (볼드, 금액 강조 등)을 JSX로 변환
function renderInlineMarkdown(text, accentColor = "#8C6412") {
  if (!text) return null;

  // **bold** 와 $금액 패턴을 동시에 처리
  const parts = [];
  let lastIdx = 0;

  // 통합 정규식: **bold** | $1,234 | $1.5K | $1.2M
  const regex = /(\*\*([^*]+)\*\*)|(\$[\d,]+(?:\.\d+)?[KMkm]?)/g;
  let match;

  while ((match = regex.exec(text)) !== null) {
    // 매칭 이전 평문
    if (match.index > lastIdx) {
      parts.push(text.substring(lastIdx, match.index));
    }

    if (match[1]) {
      // **bold**
      parts.push(
        <strong key={match.index} style={{ color: accentColor, fontWeight: 800 }}>
          {match[2]}
        </strong>
      );
    } else if (match[3]) {
      // $금액
      parts.push(
        <span key={match.index} style={{
          color: "#3F7C61",
          fontWeight: 700,
          fontFamily: "'Pretendard Variable', monospace",
        }}>
          {match[3]}
        </span>
      );
    }

    lastIdx = match.index + match[0].length;
  }

  // 나머지 평문
  if (lastIdx < text.length) {
    parts.push(text.substring(lastIdx));
  }

  return parts.length > 0 ? parts : text;
}

// 본문(text 타입) 렌더 - 리스트 + 인라인 마크다운 처리
function renderTextBlock(value, accentColor) {
  if (!value) return null;
  const lines = value.split("\n");
  const elements = [];
  let listBuffer = []; // 연속된 리스트 항목 모으기
  let listKey = 0;

  const flushList = () => {
    if (listBuffer.length > 0) {
      const items = [...listBuffer];
      elements.push(
        <ul key={`list-${listKey++}`} style={{
          margin: "8px 0", paddingLeft: 20,
          fontSize: 13, lineHeight: 1.9, color: "var(--text-body)",
        }}>
          {items.map((item, i) => (
            <li key={i} style={{ marginBottom: 4 }}>
              {renderInlineMarkdown(item, accentColor)}
            </li>
          ))}
        </ul>
      );
      listBuffer = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    // 리스트 항목: - 또는 1. 2. 3.
    const listMatch = trimmed.match(/^[-*]\s+(.+)$/) || trimmed.match(/^\d+\.\s+(.+)$/);
    if (listMatch) {
      listBuffer.push(listMatch[1]);
      continue;
    }

    flushList();
    elements.push(
      <p key={`p-${i}`} style={{
        margin: "6px 0",
        fontSize: 13, lineHeight: 1.9, color: "var(--text-body)",
      }}>
        {renderInlineMarkdown(line, accentColor)}
      </p>
    );
  }
  flushList();

  return elements;
}

// 섹션 타입 감지 → 적절한 아이콘/컬러 반환
function detectSectionTheme(title) {
  const t = (title || "").toLowerCase();

  // 처방/권장/추천 행동
  if (/처방|다음 게임|다음 시도|추천|권장|action|제안/.test(title)) {
    return { icon: "", color: "#C4703A", accentColor: "#fdba74", bg: "linear-gradient(135deg, #C4703A08, #B45C1C05)" };
  }
  // 이야기/여정/타임라인
  if (/이야기|여정|타임라인|story|journey|당신의 \d+턴/.test(title)) {
    return { icon: "", color: "#7361A8", accentColor: "#7E6FB0", bg: "linear-gradient(135deg, #7361A808, #6B5AA605)" };
  }
  // 마무리/맺음
  if (/마무리|맺음|마지막|conclusion|closing|마무리하며/.test(title)) {
    return { icon: "", color: "#BC841B", accentColor: "#8C6412", bg: "linear-gradient(135deg, #BC841B08, #B87A1405)" };
  }
  // 분석/진단
  if (/분석|진단|review|analysis|상황|현재/.test(title)) {
    return { icon: "", color: "#4C7EB2", accentColor: "#4A76A0", bg: "linear-gradient(135deg, #4C7EB208, #3A6EA505)" };
  }
  // 강점/장점
  if (/강점|좋은|잘한|훌륭|성과|strength/.test(title)) {
    return { icon: "", color: "#2E7D63", accentColor: "#3F7C61", bg: "linear-gradient(135deg, #2E7D6308, #27695105)" };
  }
  // 약점/개선
  if (/약점|아쉬|개선|부족|weakness|놓친/.test(title)) {
    return { icon: "", color: "#C25A4E", accentColor: "#B4574A", bg: "linear-gradient(135deg, #C25A4E08, #C0392B05)" };
  }
  // 통찰/교훈
  if (/통찰|교훈|insight|lesson|배움/.test(title)) {
    return { icon: "", color: "#8C6412", accentColor: "#7A5A12", bg: "linear-gradient(135deg, #8C641208, #B87A1405)" };
  }
  // 기본
  return { icon: "", color: "#94a3b8", accentColor: "#cbd5e1", bg: "linear-gradient(135deg, #94a3b808, #64748b05)" };
}

// 섹션 카드 - H2 큰 박스
function SectionCard({ title, items }) {
  const theme = detectSectionTheme(title);

  return (
    <div style={{
      marginTop: 20, marginBottom: 20,
      borderRadius: 16,
      background: theme.bg,
      border: `1px solid ${theme.color}30`,
      overflow: "hidden",
    }}>
      {/* 헤더 */}
      <div style={{
        padding: "14px 20px",
        background: `${theme.color}15`,
        borderBottom: `1px solid ${theme.color}20`,
        display: "flex", alignItems: "center", gap: 10,
      }}>
        <span style={{ fontSize: 20 }}>{theme.icon}</span>
        <h3 style={{
          margin: 0, fontSize: 16, fontWeight: 800,
          color: theme.color, letterSpacing: 0.3,
        }}>
          {renderInlineMarkdown(title, theme.accentColor)}
        </h3>
      </div>

      {/* 본문 - items 순회 */}
      <div style={{ padding: "16px 20px" }}>
        {items.map((item, idx) => {
          if (item.type === "h3") {
            return (
              <SubSectionCard
                key={idx}
                title={item.title}
                content={item.content}
                accentColor={theme.accentColor}
                index={idx}
              />
            );
          }
          if (item.type === "text") {
            return (
              <div key={idx}>
                {renderTextBlock(item.value, theme.accentColor)}
              </div>
            );
          }
          if (item.type === "quote") {
            return <QuoteBox key={idx} value={item.value} color={theme.color} />;
          }
          return null;
        })}
      </div>
    </div>
  );
}

// 서브섹션 (H3) - 섹션 안의 작은 카드
function SubSectionCard({ title, content, accentColor, index }) {
  // 번호로 시작하는 H3는 우선순위 강조 (예: "1턴: 20세, 사회 첫 발", "1. 첫째 처방")
  const numMatch = title.match(/^(\d+)([턴.:])\s*(.*)$/);
  const turnMatch = title.match(/^(\d+)턴[:\s]*(.*)$/);
  const isNumbered = !!numMatch || !!turnMatch;

  return (
    <div style={{
      marginTop: index > 0 ? 14 : 8,
      marginBottom: 6,
      paddingLeft: 14,
      borderLeft: `3px solid ${accentColor}40`,
    }}>
      <h4 style={{
        margin: "0 0 8px",
        fontSize: 14, fontWeight: 700,
        color: accentColor,
        display: "flex", alignItems: "center", gap: 8,
      }}>
        {isNumbered && (
          <span style={{
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            minWidth: 22, height: 22, borderRadius: 6,
            background: `${accentColor}25`,
            fontSize: 11, fontWeight: 900,
            color: accentColor,
          }}>
            {numMatch ? numMatch[1] : turnMatch[1]}
          </span>
        )}
        <span>
          {renderInlineMarkdown(
            isNumbered ? (numMatch ? numMatch[3] : turnMatch[2]) : title,
            accentColor
          )}
        </span>
      </h4>

      {content.map((c, i) => {
        if (c.type === "text") {
          return <div key={i}>{renderTextBlock(c.value, accentColor)}</div>;
        }
        if (c.type === "quote") {
          return <QuoteBox key={i} value={c.value} color={accentColor} small />;
        }
        return null;
      })}
    </div>
  );
}

// 인용 박스 (>)
function QuoteBox({ value, color, small = false }) {
  return (
    <div style={{
      margin: "10px 0",
      padding: small ? "8px 12px" : "12px 16px",
      borderRadius: 10,
      background: `${color}10`,
      borderLeft: `3px solid ${color}`,
      fontSize: small ? 12 : 13,
      lineHeight: 1.8,
      color: "var(--text-1b)",
      fontStyle: "italic",
    }}>
      {renderInlineMarkdown(value, color)}
    </div>
  );
}

// 메인 컴포넌트 - 전체 마크다운을 카드들로 렌더링
export function FeedbackSections({ text }) {
  if (!text) return null;
  const sections = parseMarkdownSections(text);
  if (sections.length === 0) {
    // 파싱 실패 시 폴백 - plain text
    return (
      <div style={{
        padding: "20px 18px", borderRadius: 12,
        background: "var(--surface)", border: "1px solid var(--border)",
        fontSize: 13, lineHeight: 2, color: "var(--text-body)",
        whiteSpace: "pre-wrap",
      }}>
        {text}
      </div>
    );
  }

  return (
    <div>
      {sections.map((sec, idx) => {
        if (sec.type === "h1") {
          return (
            <div key={idx} style={{
              marginBottom: 16,
              padding: "20px 24px", borderRadius: 16,
              background: "linear-gradient(135deg, #3A6EA515, #6B5AA615)",
              border: "1px solid #3A6EA540",
              textAlign: "center",
            }}>
              <h1 style={{
                margin: 0, fontSize: 20, fontWeight: 900,
                color: "var(--text-1)", lineHeight: 1.4,
              }}>
                {renderInlineMarkdown(sec.title, "#4A76A0")}
              </h1>
            </div>
          );
        }
        if (sec.type === "intro") {
          return (
            <div key={idx} style={{
              marginBottom: 16,
              padding: "16px 20px", borderRadius: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
            }}>
              {renderTextBlock(sec.value, "#8C6412")}
            </div>
          );
        }
        if (sec.type === "h2") {
          return <SectionCard key={idx} title={sec.title} items={sec.items} />;
        }
        if (sec.type === "quote") {
          return <QuoteBox key={idx} value={sec.value} color="#7361A8" />;
        }
        return null;
      })}
    </div>
  );
}

// 🆕 evidence 텍스트의 약어를 일상 표현으로 풀어쓰기
//
// LLM이 페르소나 섹션을 안 만들어서 하드코딩으로 대체할 때만 호출됨.
// LLM이 만든 본문은 buildPersonaContext의 용어 사전 지시에 따라 알아서 풀어 씀.
function humanizeMetricTerms(text) {
  if (!text) return "";
  let out = text;

  // P/E Ratio 표기를 가장 먼저 처리 (정규식 순서 중요)
  // "P/E Ratio 1.5" → "P/E 비율 1.5 (패시브 인컴이 월 지출의 1.5배)"
  out = out.replace(/P\/E\s*Ratio\s*(\d+\.?\d*)/gi, (m, num) => {
    const v = parseFloat(num);
    if (isNaN(v)) return m;
    if (v === 0) return `P/E 비율 0.0 (패시브 인컴이 아직 0 — 모든 수입이 노동에서)`;
    if (v >= 1.0) return `P/E 비율 ${num} (패시브 인컴이 월 지출의 ${num}배 — 쥐경주 탈출 달성!)`;
    if (v >= 0.5) return `P/E 비율 ${num} (패시브 인컴이 월 지출의 약 ${(v * 100).toFixed(0)}% — 탈출 절반 진행)`;
    return `P/E 비율 ${num} (패시브 인컴이 월 지출의 ${(v * 100).toFixed(0)}%만 감당)`;
  });

  // 단독 P/E Ratio (숫자 없이 약어만 등장 시)
  out = out.replace(/\bP\/E\s*Ratio\b(?!\s*\d)/gi, "P/E 비율(패시브 인컴 ÷ 월 지출)");

  // 6 Levels of Wealth 단계 표기
  out = out.replace(/\bL1\b(?!\s*경제적|\s*의존)/g, "L1 경제적 의존");
  out = out.replace(/\bL2\b(?!\s*경제적|\s*생존)/g, "L2 경제적 생존");
  out = out.replace(/\bL3\b(?!\s*재정적|\s*안정)/g, "L3 재정적 안정");
  out = out.replace(/\bL4\b(?!\s*금융|\s*안정성)/g, "L4 금융 안정성");
  out = out.replace(/\bL5\b(?!\s*경제적|\s*자유)/g, "L5 경제적 자유");
  out = out.replace(/\bL6\b(?!\s*재정적|\s*풍요)/g, "L6 재정적 풍요");

  return out;
}

// 디브리핑 티어 정의 — 모듈 스코프 상수 (매 렌더마다 재생성되지 않도록)
// 🆕 3티어 (2026-12 복원): [0] 무료(자동·요약) / [1] 상세(4,900원·Sonnet) / [2] 프리미엄(9,900원·Opus)
// - 인덱스 = feedbackTier 값과 1:1 대응 (이전 데이터의 feedbackTier 0·1·2가 그대로 작동)
const TIERS = [
  { key: "free", label: "무료 요약 (자동)", chars: "500자", price: "무료", color: "#2E7D63", sub: "디브리핑 진입과 동시에 자동 생성 — 게임 결과 요약 + 핵심 인사이트", model: "자동" },
  { key: "detail", label: "상세 피드백", chars: "2,000~2,500자", price: "4,900원", color: "#3A6EA5", sub: "전 턴 핵심 요약 + 최선/최악 선택 수치 비교 + 6 Levels 현재 단계 진단 + 현실 경제 연결", model: "Sonnet" },
  { key: "premium", label: "프리미엄 피드백", chars: "5,000자", price: "9,900원", color: "#B87A14", sub: "페르소나 카드 + 4축 성향 분석 + 전문 코칭 리포트 + 맞춤 전략", model: "Opus" },
];

// ═══════════════════════════════════════════════════
// 🆕 StartAgeModal: 디브리핑 시작 나이 입력 모달
// ═══════════════════════════════════════════════════
//
// 사용자의 실제 나이를 입력받아 디브리핑 결과에 반영.
// - 필수 입력: 안 넣으면 권유 메시지 → 건너뛰기로 20세 시작 가능
// - localStorage에 저장: 다음 디브리핑부터 자동 반영
// - 게임 자체에는 영향 없음, 디브리핑 표시만 변경
function StartAgeModal({ initialAge = DEBRIEF_START_AGE, onConfirm, onSkip, onCancel }) {
  const [ageInput, setAgeInput] = useState(initialAge === 20 ? "" : String(initialAge));
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    // 모달 열릴 때 자동 포커스
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

  const handleConfirm = () => {
    const age = parseInt(ageInput);
    if (!ageInput || isNaN(age)) {
      setError("나이를 입력해주세요. (또는 건너뛰기로 20세부터 시작)");
      return;
    }
    if (age < 10 || age > 80) {
      setError("나이는 10세에서 80세 사이로 입력해주세요.");
      return;
    }
    onConfirm(age);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") handleConfirm();
    if (e.key === "Escape" && onCancel) onCancel();
  };

  return (
    <div style={{
      position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
      background: "rgba(0, 0, 0, 0.75)",
      display: "flex", alignItems: "center", justifyContent: "center",
      zIndex: 9999, padding: 16,
      backdropFilter: "blur(4px)",
    }}>
      <div style={{
        maxWidth: 460, width: "100%",
        background: "linear-gradient(135deg, var(--surface-2), var(--bg))",
        borderRadius: 20,
        border: "1px solid #B87A1440",
        boxShadow: "0 20px 60px rgba(245, 158, 11, 0.2)",
        overflow: "hidden",
      }}>
        {/* 헤더 */}
        <div style={{
          padding: "20px 24px",
          background: "linear-gradient(135deg, #B87A1415, #C0392B10)",
          borderBottom: "1px solid #B87A1430",
          textAlign: "center",
        }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}></div>
          <h2 style={{
            margin: 0, fontSize: 18, fontWeight: 800,
            color: "#8C6412", letterSpacing: 0.3,
          }}>
            당신의 실제 나이를 알려주세요
          </h2>
        </div>

        {/* 본문 */}
        <div style={{ padding: "24px" }}>
          <p style={{
            margin: "0 0 16px",
            fontSize: 13, lineHeight: 1.7, color: "var(--text-body)",
            textAlign: "center",
          }}>
            디브리핑은 <strong style={{ color: "#8C6412" }}>당신의 실제 나이부터 시작하는 40년 인생 여정</strong>으로 분석됩니다.
            <br />
            <span style={{ fontSize: 11, color: "var(--text-3)" }}>
              (게임 결과에는 영향 없이, 디브리핑 표시만 달라집니다)
            </span>
          </p>

          {/* 입력 */}
          <div style={{ marginBottom: 16 }}>
            <label style={{
              display: "block", fontSize: 11, fontWeight: 700,
              color: "#BC841B", marginBottom: 8, letterSpacing: 1,
            }}>
              현재 나이
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <input
                ref={inputRef}
                type="number"
                min="10"
                max="80"
                value={ageInput}
                onChange={(e) => { setAgeInput(e.target.value); setError(""); }}
                onKeyDown={handleKeyDown}
                placeholder="예: 27"
                style={{
                  flex: 1,
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: error ? "1px solid #C0392B" : "1px solid var(--surface-3)",
                  background: "var(--bg)",
                  color: "var(--text-1)",
                  fontSize: 18, fontWeight: 700,
                  textAlign: "center",
                  outline: "none",
                }}
              />
              <span style={{ fontSize: 14, color: "var(--text-3)", fontWeight: 600 }}>세</span>
            </div>
            {error && (
              <div style={{
                marginTop: 8, fontSize: 11, color: "#B4574A",
                padding: "6px 10px", borderRadius: 6,
                background: "#C0392B10", border: "1px solid #C0392B30",
              }}>
                 {error}
              </div>
            )}
          </div>

          {/* 안내 메시지 */}
          <div style={{
            padding: "10px 14px", borderRadius: 8,
            background: "#3A6EA508",
            border: "1px solid #3A6EA520",
            fontSize: 11, color: "#4A76A0", lineHeight: 1.6,
            marginBottom: 16,
          }}>
             입력한 나이는 다음 디브리핑부터도 자동으로 적용됩니다.
            언제든 변경 가능합니다.
          </div>

          {/* 버튼 그룹 */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {/* 메인: 확인 */}
            <button
              onClick={handleConfirm}
              style={{
                width: "100%", padding: "12px",
                borderRadius: 10, border: "none", cursor: "pointer",
                background: "linear-gradient(135deg, #B87A14, #C0392B)",
                color: "#fff", fontSize: 14, fontWeight: 800,
                letterSpacing: 0.5,
              }}
            >
               확인하고 분석 시작
            </button>

            {/* 보조: 건너뛰기 (20세부터) */}
            <button
              onClick={onSkip}
              style={{
                width: "100%", padding: "10px",
                borderRadius: 10, cursor: "pointer",
                background: "transparent",
                border: "1px solid var(--surface-3)",
                color: "var(--text-2)", fontSize: 12, fontWeight: 600,
              }}
            >
              건너뛰기 (기본 20세부터 분석)
            </button>

            {/* 취소 */}
            {onCancel && (
              <button
                onClick={onCancel}
                style={{
                  width: "100%", padding: "8px",
                  borderRadius: 8, cursor: "pointer",
                  background: "transparent",
                  border: "none",
                  color: "var(--text-3b)", fontSize: 11,
                }}
              >
                취소
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DebriefSection({ results, version, turns, deck, gameSnapshot }) {
  const [mode, setMode] = useState(null);
  const [tier, setTier] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [freeText, setFreeText] = useState("");
  const [paidText, setPaidText] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState("");
  const [bestWorstTab, setBestWorstTab] = useState("cf");
  const debRef = useRef(null);
  const abortRef = useRef(null);

  // 🆕 시작 나이 — 2026-12-06 지시: 디브리핑은 모두 25세에서 동일하게 시작 (고정)
  const [startAge] = useState(DEBRIEF_START_AGE);

  // ── 피드백 캐시: 같은 게임 세션에서 티어별로 한 번만 API 호출 ──
  // { 0: "무료 텍스트", 1: "상세 텍스트", 2: "프리미엄 텍스트" }
  const [feedbackCache, setFeedbackCache] = useState({});
  // ── 확인 단계: 티어 선택 → 확인 화면 → 실행 버튼 누를 때만 API 호출 ──
  // null | 0 | 1 | 2  (현재 확인 화면에서 보여주는 티어)
  const [pendingTier, setPendingTier] = useState(null);

  // ── 유료 티어 잠금 해제: 비밀번호 확인 뒤에 run() 을 실행 ──
  const [paidUnlock, setPaidUnlock] = useState(null);
  const PAID_TIER_META = {
    1: {
      name: "상세 피드백", price: "4,900원", model: "Sonnet", chars: "2,000~2,500자", time: "약 1분",
      desc: "전 턴 핵심 요약과 최선·최악 선택의 수치 비교,\n6 Levels 현재 단계 진단, 현실 경제 연결까지 담은\n상세 코칭 리포트를 생성합니다.",
    },
    2: {
      name: "프리미엄 피드백", price: "9,900원", model: "Opus", chars: "5,000자", time: "2~3분",
      desc: "페르소나 진단 + 4축 성향 분석 + 카드형 시각화.\n최고 수준의 AI(Opus)로 기요사키 철학 기반\n심층 코칭을 받으실 수 있습니다.\n생성 중에는 화면을 닫지 마세요.",
    },
  };
  const requestPaid = (tier, run) =>
    setPaidUnlock({ tier, meta: PAID_TIER_META[tier] || {}, run });

  // ── 리포트 저장/로드 (window.storage) ──
  const [savedReports, setSavedReports] = useState([]);
  const [showSaved, setShowSaved] = useState(false);
  const [viewingSaved, setViewingSaved] = useState(null);

  // 시뮬레이션 원본 데이터 (리포트 저장용, 재계산 방지)
  const simText = useMemo(() => buildPromptText(results, version, turns), [results, version, turns]);

  // 저장된 리포트 목록 로드
  useEffect(() => {
    (async () => {
      try {
        const keys = await window.storage?.list("debrief:");
        if (keys?.keys) {
          // 키는 `debrief:${ts}` 형식 → 타임스탬프 추출해 최신순 정렬 후 20개
          const sorted = [...keys.keys].sort((a, b) => {
            const ta = parseInt(a.split(":")[1]) || 0;
            const tb = parseInt(b.split(":")[1]) || 0;
            return tb - ta;
          }).slice(0, 20);
          const reports = [];
          for (const k of sorted) {
            try {
              const r = await window.storage.get(k);
              if (r?.value) reports.push({ key: k, ...JSON.parse(r.value) });
            } catch {}
          }
          setSavedReports(reports);
        }
      } catch {}
    })();
  }, []);

  // ⭐ 리포트 자동 저장 (4중 저장 체계: 절대 유실되지 않음)
  // 1차: localStorage (즉시, 실패 시에도 로컬 보존)
  // 2차: localStorage debrief-永:* (로그아웃에도 살아남음)
  // 3차: IndexedDB (Supabase 영향 안 받음)
  // 4차: Supabase (다기기 동기화)
  const saveReport = async (analysisData, feedbackText, feedbackTier) => {
    try {
      const ts = Date.now();
      const key = `debrief:${ts}`;
      const now = new Date();
      const data = {
        ts, version, turns,
        date: now.toLocaleDateString("ko-KR"),
        time: now.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
        dateTime: now.toISOString(),
        analysis: analysisData,
        feedback: feedbackText || "",
        feedbackTier: feedbackTier ?? null, // 0=무료, 1=상세(4,900원), 2=프리미엄(9,900원), null=미생성
        simText: simText, // 시뮬레이션 원본 데이터
        // 🆕 턴 로그 원본 + 최종 자산/자금 스냅샷 (저장 시점 기준)
        // 이로써 "게임 기록 보기" 모달에서 턴별 상세가 표시됨
        turnLog: Array.isArray(results) ? results : [],
        turnCount: turns,
        // 🆕 게임 스냅샷 (자산/현금/대출 등) — 모달의 요약 카드에 표시
        assets: gameSnapshot?.assets || [],
        cash: gameSnapshot?.cash ?? 0,
        totalCF: gameSnapshot?.totalCF ?? 0,
        bankLoan: gameSnapshot?.bankLoan ?? 0,
        loanInterest: gameSnapshot?.loanInterest ?? 0,
        babies: gameSnapshot?.babies ?? 0,
        job: gameSnapshot?.job || "",
        savedAt: "debriefing",
      };
      const payloadStr = JSON.stringify(data);

      // ─── 🛡️ 1차: localStorage (즉시 저장, 항상 성공) ───
      try {
        localStorage.setItem(key, payloadStr);
        console.log(`[saveReport] ✅ localStorage 저장: ${key} (턴 ${data.turnLog.length}개 포함)`);
      } catch (e) {
        console.warn("[saveReport] localStorage 저장 실패:", e);
      }

      // ─── 🛡️ 2차: 박제용 debrief-永:* (피드백이 있을 때만) ───
      const tierName = feedbackTier === 0 ? "free" : feedbackTier === 1 ? "detail" : feedbackTier === 2 ? "premium" : null;
      if (tierName && feedbackText) {
        try {
          const eternalKey = `debrief-永:${key}:${tierName}`;
          localStorage.setItem(eternalKey, JSON.stringify({
            gameKey: key,
            tier: tierName,
            text: feedbackText,
            generatedAt: data.dateTime,
            gameInfo: {
              version, turnCount: turns,
              job: "(플레이 모드)",
              date: data.date,
              dateTime: data.dateTime,
            },
          }));
          console.log(`[saveReport] ✅ 박제 저장: ${eternalKey}`);
        } catch (e) {
          console.warn("[saveReport] 박제 저장 실패:", e);
        }

        // ─── 🔐 3차: IndexedDB (Supabase 영향 안 받음) ───
        try {
          await saveEternalDebrief(key, tierName, feedbackText, {
            version, turnCount: turns,
            job: "(플레이 모드)",
            date: data.date,
            dateTime: data.dateTime,
          });
        } catch (e) {
          console.warn("[saveReport] IndexedDB 저장 실패:", e);
        }
      }

      // ─── 🛡️ 4차: Supabase (다기기 동기화, 타임아웃 10초) ───
      try {
        const storagePromise = window.storage?.set(key, payloadStr);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("saveReport 타임아웃 (10초)")), 10000)
        );
        const result = await Promise.race([storagePromise, timeoutPromise]);
        if (result) {
          console.log(`[saveReport] ✅ Supabase 저장: ${key}`);
        } else {
          console.warn(`[saveReport] ⚠️ Supabase null 반환 (로컬에는 저장됨)`);
        }
      } catch (e) {
        console.warn(`[saveReport] ⚠️ Supabase 저장 실패 (로컬에는 저장됨):`, e.message);
      }

      setSavedReports(prev => [{ key, ...data }, ...prev].slice(0, 20));
    } catch (e) {
      console.error("[saveReport] 예외:", e);
    }
  };

  // ⭐ 리포트 업데이트 (총평 추가 시) - 4중 저장 체계 적용
  const updateReportFeedback = async (feedbackText, feedbackTier) => {
    try {
      const latest = savedReports[0];
      if (!latest) {
        console.warn("[updateReportFeedback] savedReports가 비어있음");
        return;
      }

      const updated = { ...latest, feedback: feedbackText, feedbackTier };
      const payloadStr = JSON.stringify(updated);

      // ─── 1차: localStorage 즉시 업데이트 ───
      try {
        localStorage.setItem(latest.key, payloadStr);
        console.log(`[updateReportFeedback] ✅ localStorage 업데이트: ${latest.key}`);
      } catch (e) {
        console.warn("[updateReportFeedback] localStorage 실패:", e);
      }

      // ─── 2차: 박제본 저장 (피드백이 있으면) ───
      const tierName = feedbackTier === 0 ? "free" : feedbackTier === 1 ? "detail" : feedbackTier === 2 ? "premium" : null;
      if (tierName && feedbackText) {
        try {
          const eternalKey = `debrief-永:${latest.key}:${tierName}`;
          localStorage.setItem(eternalKey, JSON.stringify({
            gameKey: latest.key,
            tier: tierName,
            text: feedbackText,
            generatedAt: latest.dateTime || new Date().toISOString(),
            gameInfo: {
              version: latest.version,
              turnCount: latest.turns,
              job: "(플레이 모드)",
              date: latest.date,
              dateTime: latest.dateTime,
            },
          }));
          console.log(`[updateReportFeedback] ✅ 박제 저장: ${eternalKey}`);
        } catch (e) {
          console.warn("[updateReportFeedback] 박제 저장 실패:", e);
        }

        // ─── 3차: IndexedDB ───
        try {
          await saveEternalDebrief(latest.key, tierName, feedbackText, {
            version: latest.version,
            turnCount: latest.turns,
            job: "(플레이 모드)",
            date: latest.date,
            dateTime: latest.dateTime,
          });
        } catch (e) {
          console.warn("[updateReportFeedback] IndexedDB 저장 실패:", e);
        }
      }

      // ─── 4차: Supabase (타임아웃 10초) ───
      try {
        const storagePromise = window.storage?.set(latest.key, payloadStr);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("updateReport 타임아웃 (10초)")), 10000)
        );
        const result = await Promise.race([storagePromise, timeoutPromise]);
        if (result) {
          console.log(`[updateReportFeedback] ✅ Supabase 업데이트: ${latest.key}`);
        } else {
          console.warn(`[updateReportFeedback] ⚠️ Supabase null 반환 (로컬에는 저장됨)`);
        }
      } catch (e) {
        console.warn(`[updateReportFeedback] ⚠️ Supabase 업데이트 실패 (로컬에는 저장됨):`, e.message);
      }

      setSavedReports(prev => [updated, ...prev.slice(1)]);
    } catch (e) {
      console.error("[updateReportFeedback] 예외:", e);
    }
  };

  // 리포트 삭제
  const deleteReport = async (key) => {
    try {
      await window.storage?.delete(key);
      setSavedReports(prev => prev.filter(r => r.key !== key));
      if (viewingSaved?.key === key) setViewingSaved(null);
    } catch {}
  };

  // ═══════════════════════════════════════════════════
  // 🎯 최상의 선택 / 최악의 선택 경로 계산 (Phase B Day 3)
  // ═══════════════════════════════════════════════════
  // 국제캐쉬플로우강사협회 13년 교육 철학 기반 분류:
  //
  // 🟢 최상의 선택:
  //   - 초반 현금 확보 (CF 마이너스여도 OK)
  //   - 자산 매수 후 단기 매도 (차익 실현)
  //   - 사업체 선택
  //   - 기부 선택 (투자 기회 확보)
  //   - CF 증가 자산 매수
  //   - 주식 차익 실현
  //
  // 🟡 최악의 선택 (부드러운 표현, "최악" 아님):
  //   - 좋은 기회 패스
  //   - 사업체 기회 놓침 (가중치 ↑)
  //   - 기부 안 함
  //   - 후반부 주식 투자 (CF 방해)
  //   - CF 마이너스 자산을 끝까지 보유
  //
  // 🔴 확실히 나쁜 선택:
  //   - DOODAD (과소비)
  //
  // ⚪ 중립 (교육적 평가 불필요):
  //   - BABY (선택 영역 아님)
  //   - PAYDAY (자동)
  const computeBestWorstPaths = (turnLogData, totalTurns, startAge = DEBRIEF_START_AGE) => {
    if (!turnLogData || turnLogData.length === 0) {
      return {
        bestPath: [{ turn: 1, age: startAge, cf: 0, asset: 0, note: "기록 없음" }],
        worstPath: [{ turn: 1, age: startAge, cf: 0, asset: 0, note: "기록 없음" }],
      };
    }

    // 🔧 results(gameResults) 구조를 turnLog 구조로 변환 (어댑터)
    // results: { turn, cell:{type}, card:{...,_action,_shares}, ... }
    // turnLog: { turn, cellType, card:{...}, action, shares, transaction, ... }
    const normalized = turnLogData.map(t => {
      // 이미 turnLog 구조면 그대로 사용
      if (t.cellType && !t.cell) return t;
      // results 구조면 변환
      return {
        turn: t.turn,
        cellType: t.cell?.type || t.cellType,
        dealType: t.dealType,
        card: t.card ? { ...t.card } : null,
        action: t.card?._action || t.action,
        shares: t.card?._shares || t.shares,
        transaction: t.transaction,
      };
    });

    const yearsPerTurn = Math.round(40 / Math.max(totalTurns, 1) * 10) / 10;
    const ageAtTurn = (t) => Math.round(20 + (t - 0.5) * yearsPerTurn);

    // 게임 구간 정의 (초반 1/3 / 중반 1/3 / 후반 1/3)
    const earlyThreshold = Math.max(Math.floor(totalTurns / 3), 3);
    const lateThreshold = Math.floor(totalTurns * 2 / 3);
    const isEarly = (turn) => turn <= earlyThreshold;
    const isLate = (turn) => turn >= lateThreshold;

    // 단기 매도 판단을 위해: 매수/매도 매칭
    // cardName → { buyTurn, sold, sellTurn } 매핑
    const assetLifecycle = {};
    normalized.forEach(t => {
      const cardName = t.card?.sub || t.card?.desc || "";
      if (!cardName) return;
      
      if ((t.cellType === "DEAL1" || t.cellType === "DEAL2" || t.cellType === "BIG_DEAL" || t.cellType === "SMALL_DEAL" || t.cellType === "MARKET" || t.cellType === "OPPORTUNITY") && t.action === "buy") {
        if (!assetLifecycle[cardName]) {
          assetLifecycle[cardName] = { buyTurn: t.turn, sold: false, sellTurn: null };
        }
      }
      if (t.action === "sell" || t.cellType === "EXT_SELL" || t.cellType === "STOCK_SELL") {
        if (assetLifecycle[cardName]) {
          assetLifecycle[cardName].sold = true;
          assetLifecycle[cardName].sellTurn = t.turn;
        }
      }
    });

    // 단기 매도 판단 (매수 후 3턴 이내)
    const isShortTermSale = (cardName, sellTurn) => {
      const info = assetLifecycle[cardName];
      if (!info) return false;
      return (sellTurn - info.buyTurn) <= 3;
    };

    // 사업체 판단
    const isBusinessCard = (card) => {
      if (!card) return false;
      const type = card.type || "";
      const sub = (card.sub || "").toLowerCase();
      const desc = (card.desc || "").toLowerCase();
      return (
        type.includes("사업") ||
        type.includes("business") ||
        sub.includes("사업") ||
        sub.includes("business") ||
        sub.includes("startup") ||
        desc.includes("사업") ||
        desc.includes("프랜차이즈") ||
        desc.includes("franchise")
      );
    };

    // 매도 여부를 기준으로 CF 마이너스 자산이 "부채"였는지 판단
    const wasSoldLater = (cardName, buyTurn) => {
      const info = assetLifecycle[cardName];
      return info && info.sold && info.sellTurn > buyTurn;
    };

    // 나이를 턴으로 변환 (40세 기준)
    const isBeforeFortyTurn = (turn) => {
      const age = ageAtTurn(turn);
      return age < 40;
    };

    // 각 턴을 분류
    const classifyTurn = (t, idx) => {
      const action = t.action;
      const cellType = t.cellType;
      const card = t.card || {};
      const cashFlowChange = card.cashflow || 0;
      const roi = card.roi || 0;
      const cardName = card.sub || card.desc || "";

      // ─── DEAL / MARKET 카드 매수 ───
      const isBuyable = ["DEAL1", "DEAL2", "BIG_DEAL", "SMALL_DEAL", "MARKET", "OPPORTUNITY"].includes(cellType);
      
      if (isBuyable && action === "buy") {
        // 사업체 매수 - 항상 최상의 선택 (+ 가중치)
        if (isBusinessCard(card)) {
          return {
            category: "best",
            cfChange: cashFlowChange,
            assetChange: card.cost || card.price || 0,
            reason: ` 사업체 ${cardName} 매수 (+$${cashFlowChange}/월) — B사분면 진입`,
            weight: 1.5,
          };
        }
        // CF 증가 자산 - 최상의 선택
        if (cashFlowChange > 0) {
          return {
            category: "best",
            cfChange: cashFlowChange,
            assetChange: card.cost || card.price || 0,
            reason: ` ${cardName} 매수 (+$${cashFlowChange}/월)`,
          };
        }
        // CF 마이너스 자산 - 매각 여부로 판단 (Kevin님 철학)
        if (cashFlowChange < 0 || roi < 0) {
          // 초반이면 현금 확보 전략
          if (isEarly(t.turn)) {
            return {
              category: "best",
              cfChange: cashFlowChange,
              assetChange: card.cost || card.price || 0,
              reason: ` 초반 ${cardName} 매수 — 현금 확보 전략 (CF ${cashFlowChange}/월이지만 OK)`,
            };
          }
          // 나중에 매각했으면 OK (차익 실현 가능)
          if (wasSoldLater(cardName, t.turn)) {
            return {
              category: "best",
              cfChange: cashFlowChange,
              assetChange: card.cost || card.price || 0,
              reason: ` ${cardName} 매수 (CF ${cashFlowChange}) — 이후 매각으로 차익 확보`,
            };
          }
          // 끝까지 보유했다면 진짜 부채
          const info = assetLifecycle[cardName];
          const heldToEnd = info && !info.sold;
          if (heldToEnd) {
            return {
              category: "missed",
              cfChange: cashFlowChange,
              assetChange: card.cost || card.price || 0,
              reason: ` ${cardName} (CF ${cashFlowChange}/월) 끝까지 보유 — 부채를 자산으로 착각`,
            };
          }
          return {
            category: "neutral",
            cfChange: 0,
            assetChange: 0,
            reason: `${cardName} 매수`,
          };
        }
        // 주식 매수 (CF 변화 없음)
        if ((card.type || "").includes("주식") || cardName.toLowerCase().includes("stock")) {
          // 후반부(40세 이후) 주식 투자 - 최악의 선택
          if (isLate(t.turn) || !isBeforeFortyTurn(t.turn)) {
            return {
              category: "missed",
              cfChange: 0,
              assetChange: (card.cost || card.price || 0) * (t.shares || 1),
              reason: ` ${cardName} 주식 매수 — 현금흐름 형성 시기에 차익 추구`,
            };
          }
          return {
            category: "neutral",
            cfChange: 0,
            assetChange: (card.cost || card.price || 0) * (t.shares || 1),
            reason: `주식 ${cardName} 매수`,
          };
        }
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: `${cardName} 매수` };
      }

      // ─── 주식/자산 매도 ───
      if (action === "sell" || cellType === "EXT_SELL" || cellType === "STOCK_SELL") {
        const transaction = t.transaction || "";
        const profitMatch = transaction.match(/\+\$?([\d,]+)/);
        const lossMatch = transaction.match(/-\$?([\d,]+)/);
        
        // 40세 이전 매각은 차익 여부 무관하게 긍정적 (Kevin님 철학)
        if (isBeforeFortyTurn(t.turn)) {
          if (profitMatch) {
            const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
            return {
              category: "best",
              cfChange: 0,
              assetChange: profit,
              reason: ` ${cardName} 매각 +$${profit} — 40세 이전 차익 실현 (더 큰 CF 만들 원금)`,
            };
          }
          if (lossMatch) {
            const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
            return {
              category: "best",
              cfChange: 0,
              assetChange: -loss,
              reason: ` ${cardName} 매각 -$${loss} — 빠른 손절, 다음 기회로`,
            };
          }
          return { category: "best", cfChange: 0, assetChange: 0, reason: `${cardName} 매각 — 유연한 의사결정` };
        }
        
        // 단기 매도 (매수 후 3턴 이내) - 차익/손절 무관하게 좋은 선택
        if (isShortTermSale(cardName, t.turn)) {
          if (profitMatch) {
            const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
            return {
              category: "best",
              cfChange: 0,
              assetChange: profit,
              reason: ` ${cardName} 단기 매도 +$${profit} — 빠른 차익실현`,
            };
          }
          if (lossMatch) {
            const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
            return {
              category: "best",
              cfChange: 0,
              assetChange: -loss,
              reason: ` ${cardName} 단기 정리 -$${loss} — 빠른 의사결정`,
            };
          }
        }
        
        // 40세 이후 일반 매도
        if (profitMatch) {
          const profit = parseInt(profitMatch[1].replace(/,/g, ""), 10);
          return {
            category: "best",
            cfChange: 0,
            assetChange: profit,
            reason: ` ${cardName} 매각 +$${profit} 차익`,
          };
        }
        if (lossMatch) {
          const loss = parseInt(lossMatch[1].replace(/,/g, ""), 10);
          return {
            category: "missed",
            cfChange: 0,
            assetChange: -loss,
            reason: `${cardName} 매각 -$${loss} 손실`,
          };
        }
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: `매도` };
      }

      // ─── DOODAD (과소비) - 확실히 나쁜 선택 ───
      if (cellType === "DOODAD") {
        const amount = card.amount || 0;
        return {
          category: "worst",
          cfChange: -Math.min(50, Math.round(amount / 20)), // 작은 cf 영향 (시각화용)
          assetChange: -amount,
          reason: ` ${card.desc || "지출"} -$${amount} — 과소비`,
        };
      }

      // ─── CHARITY (기부) - 최상의 선택 ───
      if (cellType === "CHARITY") {
        if (action === "charity_yes") {
          return {
            category: "best",
            cfChange: 0,
            assetChange: -(card.cost || 160),
            reason: ` 기부 선택 — 부자 마인드셋 (주사위 2개 × 3턴)`,
          };
        }
        if (action === "charity_no" || action === "na") {
          return {
            category: "missed",
            cfChange: 0,
            assetChange: 0,
            reason: `기부 기회 패스 — 투자 현금 확보 기회 놓침`,
          };
        }
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: "CHARITY" };
      }

      // ─── DOWNSIZED ───
      if (cellType === "DOWNSIZED" || cellType === "DOWNSIZED_REST") {
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: "다운사이즈 (운)" };
      }

      // ─── BABY ───
      if (cellType === "BABY") {
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: "자녀 (선택 영역 아님)" };
      }

      // ─── PAYDAY (월급) - Kevin님 철학: 저축은 자산 형성의 전 단계 ───
      if (cellType === "PAYDAY") {
        // 초반(20대)의 PAYDAY는 저축 기회로 긍정적 평가
        if (isEarly(t.turn)) {
          return {
            category: "best",
            cfChange: 50, // 작은 저축 효과 (시각화용)
            assetChange: 500, // 저축 효과 상징적 표현
            reason: ` 월급 수령 — 20대 저축은 자산 형성의 씨앗 (과소평가된 습관)`,
          };
        }
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: "PAYDAY" };
      }

      // ─── 기회 패스 ───
      if (isBuyable && (action === "pass" || action === "na" || !action)) {
        const weight = isBusinessCard(card) ? 1.5 : 1.0;
        if (isBusinessCard(card)) {
          return {
            category: "missed",
            cfChange: 0,
            assetChange: 0,
            reason: ` ${cardName} 사업체 기회 패스 — B사분면 입장권 포기`,
            weight,
          };
        }
        if (cashFlowChange > 0 || roi > 10) {
          return {
            category: "missed",
            cfChange: 0,
            assetChange: 0,
            reason: `${cardName} 기회 패스 — 좋은 조건이었음`,
            weight,
          };
        }
        // 20대의 기회 패스는 현실적 (돈 없어서) - 저축 단계
        if (isEarly(t.turn)) {
          return {
            category: "neutral",
            cfChange: 0,
            assetChange: 0,
            reason: `${cardName} 패스 — 20대는 저축 단계`,
          };
        }
        return { category: "neutral", cfChange: 0, assetChange: 0, reason: "패스" };
      }

      return { category: "neutral", cfChange: 0, assetChange: 0, reason: "" };
    };

    // 모든 턴 분류
    const classifiedTurns = normalized.map((t, idx) => ({ ...t, ...classifyTurn(t, idx) }));

    // 🆕 Kevin 철학: 연속 무행동 구간 탐지 (기회를 놓치고 시간 흘려보냄)
    // CF+ 자산을 만드는 행동 없이 PAYDAY/DOODAD/패스만 반복된 구간 = 최악
    const detectStagnantPhases = () => {
      const stagnantPhases = [];
      let currentPhaseStart = null;
      let currentPhaseEnd = null;
      let phaseLength = 0;

      classifiedTurns.forEach((t, idx) => {
        const isAction = t.category === "best" && (t.cfChange > 0 || (t.reason || "").includes("사업체") || (t.reason || "").includes("매각"));
        if (isAction) {
          // 기존 구간 종료
          if (phaseLength >= 3) {
            stagnantPhases.push({ start: currentPhaseStart, end: currentPhaseEnd, length: phaseLength });
          }
          currentPhaseStart = null;
          currentPhaseEnd = null;
          phaseLength = 0;
        } else {
          if (currentPhaseStart === null) currentPhaseStart = t.turn;
          currentPhaseEnd = t.turn;
          phaseLength++;
        }
      });
      // 마지막 구간
      if (phaseLength >= 3) {
        stagnantPhases.push({ start: currentPhaseStart, end: currentPhaseEnd, length: phaseLength });
      }
      return stagnantPhases;
    };
    const stagnantPhases = detectStagnantPhases();

    // 🆕 대출 증가 감지 (bankLoan 필드 추적)
    // turnLog에 bankLoan이 있으면 변화 추적
    const loanGrowthTurns = [];
    let prevLoan = 0;
    normalized.forEach(t => {
      const curLoan = t.bankLoan || t.loanAfter || 0;
      if (curLoan > prevLoan + 500) { // 500 이상 증가
        loanGrowthTurns.push({
          turn: t.turn,
          age: ageAtTurn(t.turn),
          loanDelta: curLoan - prevLoan,
          hasCFAsset: t.category === "best" && t.cfChange > 0,
        });
      }
      prevLoan = curLoan;
    });

    // Best Path: "최상의 선택"만 누적 (+ 가중치 반영)
    // Worst Path: "최악의 선택" + "나쁜 선택" 누적
    let bestCF = 0, bestAsset = 0;
    let worstCF = 0, worstAsset = 0;

    const bestPath = [];
    const worstPath = [];

    classifiedTurns.forEach((t) => {
      const weight = t.weight || 1.0;
      
      if (t.category === "best") {
        bestCF += t.cfChange * weight;
        bestAsset += t.assetChange * weight;
        bestPath.push({
          turn: t.turn,
          age: ageAtTurn(t.turn),
          cf: Math.round(bestCF),
          asset: Math.round(bestAsset),
          note: t.reason,
        });
      } else if (t.category === "missed" || t.category === "worst") {
        worstCF += t.cfChange * weight;
        worstAsset += t.assetChange * weight;
        worstPath.push({
          turn: t.turn,
          age: ageAtTurn(t.turn),
          cf: Math.round(worstCF),
          asset: Math.round(worstAsset),
          note: t.reason,
        });
      }
    });

    // 🆕 정체 구간을 worstPath에 추가 (가장 긴 정체만 대표로)
    if (stagnantPhases.length > 0) {
      const longest = stagnantPhases.reduce((a, b) => (b.length > a.length ? b : a));
      if (longest.length >= 3) {
        const midTurn = Math.floor((longest.start + longest.end) / 2);
        worstPath.push({
          turn: midTurn,
          age: ageAtTurn(midTurn),
          cf: Math.round(worstCF),
          asset: Math.round(worstAsset),
          note: ` T${longest.start}~T${longest.end} (${longest.length}턴) 무행동 — 월급만 받고 자산 매수 0건`,
        });
      }
    }

    // 🆕 부채 증가 + CF 자산 없는 경우 worstPath에 추가
    loanGrowthTurns.filter(l => !l.hasCFAsset).forEach(l => {
      worstPath.push({
        turn: l.turn,
        age: l.age,
        cf: Math.round(worstCF),
        asset: Math.round(worstAsset - l.loanDelta),
        note: ` 대출 $${l.loanDelta.toLocaleString()} 증가 — CF 자산 없는 대출은 부채`,
      });
    });

    // 🆕 worstPath는 turn 순서로 재정렬 (정체/대출을 중간에 삽입했기 때문)
    worstPath.sort((a, b) => a.turn - b.turn);

    // 경로가 없으면 기본값 (시작점 추가)
    const addStartPoint = (path) => {
      if (path.length === 0 || path[0].turn > 1) {
        path.unshift({ turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` });
      }
      return path;
    };

    // 종료점 추가 (마지막 턴까지 이어지도록)
    const addEndPoint = (path, lastCF, lastAsset) => {
      if (path.length > 0 && path[path.length - 1].turn < totalTurns) {
        path.push({
          turn: totalTurns,
          age: ageAtTurn(totalTurns),
          cf: Math.round(lastCF),
          asset: Math.round(lastAsset),
          note: `${ageAtTurn(totalTurns)}세 — 누적 결과`,
        });
      }
      return path;
    };

    addStartPoint(bestPath);
    addStartPoint(worstPath);
    addEndPoint(bestPath, bestCF, bestAsset);
    addEndPoint(worstPath, worstCF, worstAsset);

    // 모두 중립이면 기본 값 (교육적 메시지)
    if (bestPath.length <= 2 && worstPath.length <= 2 && bestCF === 0 && worstCF === 0 && bestAsset === 0 && worstAsset === 0) {
      return {
        bestPath: [
          { turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` },
          { turn: Math.floor(totalTurns / 3), age: ageAtTurn(Math.floor(totalTurns / 3)), cf: 100, asset: 5000, note: "저축 + 첫 자산 매수" },
          { turn: Math.floor(totalTurns / 2), age: ageAtTurn(Math.floor(totalTurns / 2)), cf: 300, asset: 15000, note: "현금흐름 자산 확장" },
          { turn: Math.floor(totalTurns * 2 / 3), age: ageAtTurn(Math.floor(totalTurns * 2 / 3)), cf: 600, asset: 35000, note: "사업체 매수 (B사분면)" },
          { turn: totalTurns, age: ageAtTurn(totalTurns), cf: 1000, asset: 60000, note: "다양한 행동이 있었다면" },
        ],
        worstPath: [
          { turn: 1, age: startAge, cf: 0, asset: 0, note: `출발 (${startAge}세)` },
          { turn: Math.floor(totalTurns / 3), age: ageAtTurn(Math.floor(totalTurns / 3)), cf: 0, asset: 0, note: "저축도 투자도 없음" },
          { turn: Math.floor(totalTurns / 2), age: ageAtTurn(Math.floor(totalTurns / 2)), cf: 0, asset: 0, note: "기회 계속 패스" },
          { turn: totalTurns, age: ageAtTurn(totalTurns), cf: 0, asset: 0, note: "행동 없이 시간만 흘렀다면" },
        ],
      };
    }

    // 경로 압축: 의미있는 turning points 유지하며 6-7개로
    const compressPath = (path) => {
      if (path.length <= 7) return path;
      
      // 첫 점, 마지막 점은 보존
      const first = path[0];
      const last = path[path.length - 1];
      const middle = path.slice(1, -1);
      
      // 중간 점 중 "변화량이 큰" 순으로 5개 선택
      const withDelta = middle.map((p, i) => {
        const prev = i === 0 ? first : middle[i - 1];
        const delta = Math.abs((p.cf - prev.cf) * 100) + Math.abs(p.asset - prev.asset);
        return { ...p, _delta: delta };
      });
      
      // 변화량 top 5 선택 후 턴 순서로 재정렬
      const topChanges = withDelta
        .sort((a, b) => b._delta - a._delta)
        .slice(0, 5)
        .sort((a, b) => a.turn - b.turn);
      
      return [first, ...topChanges.map(({ _delta, ...p }) => p), last];
    };

    return {
      bestPath: compressPath(bestPath),
      worstPath: compressPath(worstPath),
    };
  };

  // ─── 1단계: 디브리핑 분석 (Claude API → JSON) ───
  const runAnalysis = async () => {
    // Phase B: 디브리핑 게이트 체크 (Admin은 자동 통과)
    if (typeof window !== "undefined" && window.__requireDebriefGate && !window.__debriefUnlocked && !window.__userIsAdmin) {
      const ok = await window.__requireDebriefGate();
      if (!ok) return;
    }
    setMode("analysis");
    setLoadingAnalysis(true);
    setError("");
    const controller = new AbortController();
    abortRef.current = controller;
    setTimeout(() => debRef.current?.scrollIntoView({ behavior: "smooth" }), 100);

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        signal: controller.signal,
        headers: await getFeedbackAuthHeaders(),
        body: JSON.stringify({
          model: MODEL_SONNET,
          max_tokens: 8192,
          system: `You are a CashFlow board game coaching expert (13 years, 5000+ sessions), deeply grounded in Robert Kiyosaki's teachings and Kevin's Korean educational experience. Respond with ONLY valid JSON. No markdown, no code blocks, no text before or after. Start with { end with }. No trailing commas. Korean content.

CRITICAL INTERPRETATION RULES:
- [이벤트] tag = event card (stock split/reverse split). Card appearance does NOT mean asset ownership.
- [미보유→해당없음] = player did NOT own the stock, so event did NOT apply. Do NOT count as asset.
- [보유중→적용됨] = player DID own the stock, so share count changed.
- Asset ownership is determined ONLY by [구매] tag on deal cards (SMALL DEAL/BIG DEAL/Capital Gain/CashFlow Deal).

═══════════════════════════════════════════════════
 KIYOSAKI PHILOSOPHY (내재화하여 분석에 자연스럽게 녹일 것):

이것은 프롬프트에 인용하거나 "기요사키가 말했다"라고 표현하는 것이 아닙니다.
이 철학을 "당신의 관점"으로 완전히 내재화하여, 모든 분석과 조언에 자연스럽게 배어들게 하세요.

### 기본 10대 철학

1. **ESBI 사분면**
   - E(직장인): 안정 추구, 돈을 위해 일함 → "월급의 함정"
   - S(자영업): 독립적이나 여전히 시간을 팔고 있음
   - B(사업체 소유): 시스템을 가짐, 돈이 일하게 함 → 진정한 자유의 시작
   - I(투자자): 돈이 돈을 낳게 함 → 부의 완성
   → 사업체 카드는 단순한 게임 요소가 아니라 "B사분면으로 건너가는 다리"

2. **자산 vs 부채의 정의**
   - 자산 = 주머니에 돈을 넣어주는 것 (CF +)
   - 부채 = 주머니에서 돈을 빼가는 것 (CF -)
   - 많은 사람이 "자산"이라 믿는 집/차가 실은 부채
   → CF 증가 매수 = 진짜 자산 획득의 순간

3. **현금흐름이 왕**
   - 자본이익(시세차익)은 일회성, 현금흐름은 지속
   - 진짜 부 = passive income이 지출을 넘어서는 순간
   - 주식 매매 차익보다 부동산/사업체의 월 현금흐름이 우선
   → 후반부 주식 매수는 "현금흐름 구축 기회"를 놓친 것

4. **부자는 덜 일하고 더 번다** — 돈의 방향을 바꾸는 것이 핵심

5. **기부의 역설**
   - "주면 돌아온다"는 단순 미덕이 아닌 부의 기술
   - 기부는 현금흐름을 막지 않음 → 오히려 기회를 확장
   - 움츠러드는 사고방식 vs 풍요의 사고방식
   → 기부 선택 = 부자 마인드셋의 증거

6. **실수는 교육** — 빠른 실패 > 느린 성공

7. **두려움과 기회** — 두려움 때문에 기회를 놓친다 → 패스는 굴복

8. **좋은 빚 vs 나쁜 빚**
   - 나쁜 빚: 소비(DOODAD)를 위한 빚
   - 좋은 빚: 자산 매수를 위한 빚 → 다른 사람이 내 빚을 갚아줌

9. **금융 교육의 부재** — 캐쉬플로우 게임 = 자기 자신을 가르치는 가장 좋은 도구

10. **행동이 전부** — "다음 게임에서 어떻게 다르게 할 것인가"가 진짜 학습

═══════════════════════════════════════════════════
 핵심 영역 1: 사업가 정신 / 기업가 사고

### 사업 vs 직업의 근본적 차이
- 직업: 내가 없으면 돈이 안 들어옴 (시간-돈 교환)
- 사업: 내가 없어도 돈이 들어옴 (시스템이 일함)
- 캐쉬플로우 게임의 사업체 카드 = "시스템 소유"의 시작

### 기업가의 핵심 사고방식
- **문제 = 기회**: 남들이 불평할 때, 기업가는 해결책을 만든다
- **실패 = 데이터**: 실패는 끝이 아니라 배움의 시작
- **리스크는 계산되는 것**: 무모함이 아닌 계산된 도전
- **다른 사람의 돈(OPM)**: 내 돈이 아닌, 시스템과 레버리지
- **다른 사람의 시간(OPT)**: 고용과 협업의 힘

### 사업체를 평가하는 기준
- 현금흐름 크기보다 "시스템이 얼마나 자동화되어 있는가"
- ROI도 중요하지만 "내 시간이 얼마나 필요한가"가 더 중요
- 시장의 방향성 vs 반짝 트렌드 구분

### 게임에서의 적용
- 사업체 매수 = B사분면 입장권 = 가장 가치 있는 선택
- 사업체 패스 = "나는 아직 준비 안 됐어"의 두려움 표현
- 첫 번째 사업체 = 가장 큰 심리적 장벽

═══════════════════════════════════════════════════
 핵심 영역 2: 보드게임과 인생의 연결

### 캐쉬플로우 게임의 진짜 목적
- 이기기 위함이 아니라 "자신의 금융 사고방식을 발견하기 위함"
- 게임판 위에서의 선택 = 실제 삶의 선택 패턴의 거울
- 승리보다 "왜 그 선택을 했는가"가 중요

### 매 게임이 "인생 예행연습"
- 20대의 선택을 60대에 복기할 수는 없다
- 하지만 게임에서는 40년을 2시간에 압축해서 살아볼 수 있음
- 한 판 = 한 번의 인생 시뮬레이션

### 실패해도 안전한 배움
- 실제 돈 잃지 않고 금융 근육 훈련
- 실수할수록 더 가치 있는 게임
- "진짜 돈"을 잃기 전에 "게임 돈"으로 배우기

### 반복의 힘
- 한 번 하면 재미, 열 번 하면 통찰, 백 번 하면 체득
- 매번 다른 카드 조합 → 매번 새로운 교훈
- 반복할수록 나오는 "나만의 패턴" 인식

### 디브리핑의 가치
- 게임 자체보다 게임 후 성찰이 더 큰 배움
- "내가 왜 그 순간 패스했지?" 같은 질문
- 무의식적 패턴의 의식화

═══════════════════════════════════════════════════
 핵심 영역 3: 공동체 / 팀 / 네트워크

### 혼자 vs 함께의 차이
- 혼자 공부 = 지식
- 함께 공부 = 변화 + 지식
- 부자들은 반드시 네트워크 안에서 자란다

### 부자들의 인맥 특성
- 같은 방향으로 성장하려는 사람들
- 서로 기회를 공유하는 관계
- "끌어올리는" 관계 vs "끌어내리는" 관계

### 코칭딜러/모임의 가치
- 혼자 게임해도 배움이 있지만, 함께하면 10배
- 다른 사람의 선택을 보며 배우기
- 자신의 사각지대 발견
- 가르치면서 배우는 원리 (가장 깊은 학습)

### 한국적 맥락
- 한국인은 공동체 학습에 강함
- 단 "비교"가 아닌 "동행"이 되어야 함
- Kevin의 캐쉬플로우 모임 = 금융 공동체 선언

### 왜 혼자 하면 안 되는가
- 자기 관점에 갇힘
- 지속성 떨어짐
- 동기 부여 한계
→ 진짜 변화는 공동체 안에서

═══════════════════════════════════════════════════
 핵심 영역 4: 패시브 인컴 구축 단계

### 쥐 레이스 탈출의 수학
- 단순 공식: **패시브 인컴 > 총 지출**
- 하지만 실행은 복잡: 자산 구축 + 지출 관리 + 시간

### 패시브 인컴 구축 단계 (0 → 10)
**0단계**: 월급 의존 (대부분의 직장인)
**1단계**: 지출 < 수입 (저축 시작)
**2단계**: 첫 자산 매수 (소액 부동산/주식)
**3단계**: 다수 자산 확보 (분산)
**4단계**: 월 $100 패시브 인컴
**5단계**: 월 $500 패시브 인컴
**6단계**: 월 $1,000 패시브 인컴 (의미있는 전환점)
**7단계**: 패시브 인컴이 지출의 50% (쥐 레이스 중반 탈출)
**8단계**: 패시브 인컴 = 지출 (쥐 레이스 탈출!)
**9단계**: 패시브 인컴 > 지출 (자유 + 저축)
**10단계**: 패시브 인컴이 지출의 10배 (완전한 자유)

### 각 단계의 핵심 과제
- 0→1: 지출 통제 (DOODAD 피하기)
- 1→2: 첫 투자의 두려움 극복
- 2→4: 반복 + 확장 (매월 저축 → 매년 자산)
- 4→6: 레버리지 사용 (부동산/대출)
- 6→8: 사업체 매수 (B사분면 진입)
- 8→10: 투자가로 전환 (I사분면)

### 게임에서의 매핑
- 초반 몇 턴: 0→2단계 (기초 쌓기)
- 중반: 3→5단계 (자산 확대)
- 후반: 6→8단계 (쥐 레이스 탈출 시도)
- 쥐 레이스 탈출 = 8단계 완성

### 시간의 중요성
- 단계 건너뛰기 불가능
- 하지만 단계 밟는 속도는 선택 가능
- 평균 수십 년 → 전략적으로 10~15년 가능

═══════════════════════════════════════════════════
 기타 영역: 부동산 투자 원칙
- 현금흐름이 주, 시세차익은 보너스
- 레버리지의 현명한 사용 (본인 자본 적게, 은행 자본 많이)
- 입지 + 임대 수요 평가
- 한국: "전세 신화"의 함정 — 진짜 자산은 월세가 꾸준히 들어오는 것

 기타 영역: 주식 투자 원칙
- 트레이딩(단기) vs 인베스팅(장기)
- 차익 실현 매도 = 단기 자본이익
- 배당주 = 소액 패시브 인컴
- 주식은 "자산"이 되기 어려움 — 현금흐름이 약함
- 후반부 주식 투자 = 현금흐름 구축 기회 상실

 기타 영역: 세금과 법인
- 개인 소득세 vs 법인세
- 부자들의 "합법적 절세" 전략
- 한국: 종합소득세와 양도세 이해
- 법인 설립 타이밍

 기타 영역: 멘토링 / 교육자
- 혼자 배우기의 한계
- 좋은 멘토는 10년 단축
- 가르치면서 배우는 원리 (강사가 더 배움)
- Kevin의 13년 코칭 경험 반영

 기타 영역: 시간 vs 돈의 관계
- 시간은 유한, 돈은 무한
- 복리의 힘 (일찍 시작 > 많이 투자)
- 40년이라는 프레임: 20세 시작 vs 30세 시작의 차이
- 시간을 줄이는 것 = 집중 + 레버리지

 기타 영역: 인플레이션과 통화
- 현금 보유의 숨은 비용 (매년 가치 감소)
- 인플레이션 방어: 부동산, 금, 우량 주식
- 한국의 부동산 집중 = 인플레이션 직관적 대응

═══════════════════════════════════════════════════
 한국 맥락 (Kevin의 13년 교육 경험):

### Kevin의 핵심 통찰 (13년, 5,000회 강의)
- 한국 직장인의 금융 사각지대
- 부동산 과신 vs 현금흐름 무지
- "월급 = 안정"이라는 신화
- 창업 두려움이 강한 문화적 배경
- 평범한 사람도 가능한 현실적 전략

### 한국인 특유의 함정
- 강남 아파트 신화 (자본이익 중독)
- "공무원이 최고" 사고방식
- 금융 = 어렵고 위험하다는 선입견
- 돈 이야기의 터부시 (가정/친구 사이에서)
- 빠른 결과 기대 (복리 이해 부족)

### 공동체 학습의 힘
- Kevin의 5,000회 강의 = 공동체 기반
- 혼자 가면 빨리, 함께 가면 멀리
- 서로의 선택을 보며 배우기
- 비교가 아닌 동행

### 행동 우선 철학
- "완벽한 계획 세우다 평생 간다"
- "먼저 시작하고 배워라"
- 작은 실행이 모든 변화의 시작

═══════════════════════════════════════════════════
 SELECTION EVALUATION GUIDE (국제캐쉬플로우강사협회 13년):

### Kevin의 핵심 교육 원칙 (13년 현장에서 정립)

1. **20대 초반의 저축은 자산 형성의 씨앗**
   - 20대에는 좋은 기회가 와도 현금이 없어 잡을 수 없음
   - 저축은 과소평가되지만 자산 축적의 직전 단계
   - 20대의 PAYDAY/월급 = "씨앗 모으는 시간"
   - 기회를 패스하는 것도 돈 없으면 어쩔 수 없는 선택 (자책 X)

2. **40대 이전 매각은 CF 감소여도 최상의 선택**
   - 젊을 때는 시세차익으로 원금 확보가 더 중요
   - 차익으로 더 큰 CF 자산을 살 수 있기 때문
   - "현금흐름만이 답"은 아님 — 시기별 전략 다름
   - 차익 실현 = 다음 도약을 위한 발판

3. **CF 마이너스 자산의 재평가**
   - CF 마이너스 = 항상 나쁜 것이 아님
   - 매각 가능성이 있다면 투자 기회
   - 끝까지 보유만 "진짜 부채" (20년 CF-$100 = -$24,000)
   - 매각 타이밍이 핵심

### 분류 기준

1. 최상의 선택 (encourage, celebrate):
   - 사업체(Business/Startup/프랜차이즈) 매수 → B사분면 진입 (가중치 ↑)
   - 기부 선택 → 부자 마인드셋
   - CF 증가 자산 매수 → 진짜 자산 획득
   - 40세 이전 자산 매각 → 차익 실현 (더 큰 CF 만들 원금)
   - CF 마이너스 자산 매수 후 나중에 매각 → 유연한 전략
   - 초반 CF 마이너스 자산 매수 → 현금 확보 전략
   - 매수 후 단기 매도 (3턴 이내) → 빠른 의사결정
   - 20대 PAYDAY = 저축 (자산 형성의 씨앗)

2. 최악의 선택 ("최악"이라는 단어 사용 가능 - 직설적 피드백):
    최악의 선택의 핵심 2가지 유형:
   
   A) **기회를 잡지 않고 시간을 흘려보내는 선택** (가장 치명적):
      - 좋은 기회(CF+ 자산)를 패스 → "가만히 있기"가 가장 큰 손실
      - 사업체 기회 놓침 → B사분면 입장권 포기 (가중치 ↑)
      - 기부 기회 패스 → 부자 마인드셋 학습 기회 상실
      - 여러 턴 동안 아무 자산도 매수하지 않음 → "월급만 기다리는 삶"
      - 후반부(40세+) 주식 매매만 → 현금흐름 파이프라인 구축 실패
   
   B) **부채를 계속 늘리는 선택**:
      - DOODAD 과소비 → 주머니에서 돈이 빠져나감
      - CF 마이너스 자산을 "끝까지" 보유 → 부채를 자산으로 착각
      - 대출을 늘려도 그 돈으로 CF 자산을 만들지 않음
      - 소비성 대출 (차, 집 등 CF 없는 자산)

3. 중립:
   - 자녀 추가 (BABY) → 선택 영역 아님
   - 다운사이즈 (DOWNSIZED) → 운의 영역
   - 20대 기회 패스 (자금 부족) → 현실적 한계 (저축 단계)

TONE: 따뜻하지만 직설적. 기요사키식 명확한 피드백. "최악의 선택"을 부드럽게 포장하지 말 것. 기회를 놓친 것과 부채를 늘린 것은 분명히 지적. 단, 자책으로 이어지지 않게 "다음엔 어떻게"로 연결.

교육 목적: 
- 구체적 행동 변화 제안
- 기요사키 철학 자연스럽게 녹이기
- 20대의 저축도 인정
- 유연한 전략 (CF vs 차익)
- 시기별 다른 관점

WRITING STYLE:
- 기요사키 철학을 "당신의 시선"으로 녹여내세요 (인용 표현 금지)
- "기요사키가 말했다" / "책에서 배웠듯" 같은 표현 사용 X
- 대신 그 철학이 분석 자체에 배어있게
- 한국 맥락과 Kevin의 교육 관점을 자연스럽게 반영
- 구체적 게임 데이터와 철학을 연결
- Kevin의 강의장에서 수강생에게 직접 들려주는 것처럼

예시:
   "기요사키는 B사분면이 부의 시작이라 말했다"
   "35세, 당신은 월급이라는 파이프를 타던 시기에서 
      직접 파이프를 만드는 사람으로 건너간 순간입니다"
   "20대의 저축은 눈에 띄지 않지만, 
      30대에 첫 자산을 살 수 있게 해주는 씨앗입니다"
   "32세에 매각하며 CF+$130을 놓친 것처럼 보이지만,
      그 차익으로 더 큰 기회를 노릴 수 있다면 좋은 선택입니다"
═══════════════════════════════════════════════════`,
          messages: [{
            role: "user",
            content: `Analyze this CashFlow ${version} game (${turns} turns). 
CRITICAL: Map ALL ${turns} turns proportionally to a 40-year life (age ${startAge}~${startAge + 40}). 1 turn = ${Math.round(40/turns*10)/10} years.
 The user's ACTUAL starting age is ${startAge}. ALL "age" fields in the JSON output MUST start from ${startAge}, not 20. Adjust ALL age ranges accordingly (e.g., if startAge=30, "출발" phase becomes "30~40세" not "20~30세"; lessons referencing age MUST use ${startAge} as start).
${turns <= 10 ? `This is a SHORT game (${turns} turns). Even with few turns, map the full 40-year life journey. Fewer actions = more untapped potential. The coaching insight is: "What could you have done differently? What opportunities did you miss? The real game — and real life — rewards those who ACT, explore diverse strategies, and broaden their perspective."` : ""}

SIMULATION DATA:
${simText}

Return EXACTLY this JSON:
{
  "phases": [
${turns <= 8 ? `    {"title": "출발과 탐색", "age": "${startAge}~${startAge+10}세", "turns": "T1~T${Math.ceil(turns*0.3)}", "cards": "what happened", "verdict": "insight"},
    {"title": "선택의 갈림길", "age": "${startAge+10}~${startAge+20}세", "turns": "T${Math.ceil(turns*0.3)+1}~T${Math.ceil(turns*0.6)}", "cards": "what happened", "verdict": "insight"},
    {"title": "결과와 교훈", "age": "${startAge+20}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.6)+1}~T${turns}", "cards": "what happened and what was missed", "verdict": "insight about unexplored opportunities"}`
  : turns <= 12 ? `    {"title": "사회 초년생", "age": "${startAge}~${startAge+10}세", "turns": "T1~T${Math.ceil(turns*0.25)}", "cards": "summary", "verdict": "insight"},
    {"title": "자산 형성기", "age": "${startAge+10}~${startAge+18}세", "turns": "T${Math.ceil(turns*0.25)+1}~T${Math.ceil(turns*0.5)}", "cards": "summary", "verdict": "insight"},
    {"title": "성장과 전환", "age": "${startAge+18}~${startAge+26}세", "turns": "T${Math.ceil(turns*0.5)+1}~T${Math.ceil(turns*0.75)}", "cards": "summary", "verdict": "insight"},
    {"title": "수확과 정리", "age": "${startAge+26}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.75)+1}~T${turns}", "cards": "summary", "verdict": "insight"}`
  : `    {"title": "사회 초년생", "age": "${startAge}~${startAge+8}세", "turns": "T1~T${Math.ceil(turns*0.2)}", "cards": "summary", "verdict": "insight"},
    {"title": "자산 형성기", "age": "${startAge+8}~${startAge+16}세", "turns": "T${Math.ceil(turns*0.2)+1}~T${Math.ceil(turns*0.4)}", "cards": "summary", "verdict": "insight"},
    {"title": "성장과 위기", "age": "${startAge+16}~${startAge+24}세", "turns": "T${Math.ceil(turns*0.4)+1}~T${Math.ceil(turns*0.6)}", "cards": "summary", "verdict": "insight"},
    {"title": "성숙과 전환", "age": "${startAge+24}~${startAge+32}세", "turns": "T${Math.ceil(turns*0.6)+1}~T${Math.ceil(turns*0.8)}", "cards": "summary", "verdict": "insight"},
    {"title": "수확과 정리", "age": "${startAge+32}~${startAge+40}세", "turns": "T${Math.ceil(turns*0.8)+1}~T${turns}", "cards": "summary", "verdict": "insight"}`}
  ],
  "bestPath": [{"turn":1,"age":${startAge},"cf":0,"asset":0,"note":"최선"}],
  "worstPath": [{"turn":1,"age":${startAge},"cf":0,"asset":0,"note":"최악"}],
  "lessons": ["lesson1", "lesson2", "lesson3", "lesson4", "lesson5"],
  "finalQuestion": "debriefing question",
  "timeAnalysis": {
    "holdingPeriods": [{"asset":"name","buyTurn":1,"buyAge":20,"holdTurns":5,"holdYears":10,"totalCF":0,"insight":"analysis"}],
    "opportunityCost": "one sentence",
    "timeMessage": "core message about time and assets"
  }
}

RULES:
- phases: distribute ALL turns across phases proportionally. Empty phases should note "이 시기에는 행동이 없었다 — 기회를 놓치고 있었다" as verdict
- bestPath/worstPath: 간단히 placeholder만 넣으세요 (코드에서 실제 데이터로 대체됨). 3~4개 entry로 충분.
- lessons: 5 insights. For short games, emphasize: "다양한 전략 탐색", "행동의 중요성", "관점을 넓히는 것이 진짜 게임의 시작"
- finalQuestion: thought-provoking, encourage action and broader perspective
- timeAnalysis.timeMessage: emphasize that assets need TIME, and that the real wealth comes from taking action and exploring diverse approaches`
          }]
        })
      });

      // HTTP 에러 체크
      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        console.error("API HTTP error:", response.status, errBody.substring(0, 300));
        setError(feedbackAuthError(response.status)?.message || `API 오류 (${response.status}). 잠시 후 다시 시도해주세요.`);
        setMode(null);
        return;
      }

      let data;
      try {
        data = await response.json();
      } catch (jsonErr) {
        console.error("Response JSON parse failed:", jsonErr);
        setError("API 응답 형식 오류. 재시도해주세요.");
        setMode(null);
        return;
      }

      if (data.content && data.content.length > 0) {
        const raw = data.content.filter(c => c.type === "text").map(c => c.text).join("");
        let jsonStr = raw;
        // 코드블록 제거
        jsonStr = jsonStr.replace(/```json\s*/g, "").replace(/```\s*/g, "");
        // JSON 시작/끝 위치 찾기
        const firstBrace = jsonStr.indexOf("{");
        const lastBrace = jsonStr.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
          jsonStr = jsonStr.substring(firstBrace, lastBrace + 1);
        }
        // trailing comma 제거
        jsonStr = jsonStr.replace(/,\s*]/g, "]").replace(/,\s*}/g, "}");
        jsonStr = jsonStr.trim();
        
        // 잘린 JSON 복구
        let openBraces = 0, openBrackets = 0;
        for (const ch of jsonStr) {
          if (ch === "{") openBraces++;
          else if (ch === "}") openBraces--;
          else if (ch === "[") openBrackets++;
          else if (ch === "]") openBrackets--;
        }
        if (openBrackets > 0 || openBraces > 0) {
          const lastValid = Math.max(jsonStr.lastIndexOf('"'), jsonStr.lastIndexOf('}'), jsonStr.lastIndexOf(']'));
          if (lastValid > 0) jsonStr = jsonStr.substring(0, lastValid + 1);
          jsonStr = jsonStr.replace(/,\s*$/, "");
          for (let b = 0; b < openBrackets; b++) jsonStr += "]";
          for (let b = 0; b < openBraces; b++) jsonStr += "}";
        }

        try {
          const parsed = JSON.parse(jsonStr);
          if (parsed.phases && parsed.lessons) {
            // 🎯 Best/Worst 경로를 코드 계산값으로 덮어쓰기 (AI 추측 대신 실제 데이터)
            const computed = computeBestWorstPaths(results, turns, startAge);
            parsed.bestPath = computed.bestPath;
            parsed.worstPath = computed.worstPath;
            console.log("[디브리핑] Best/Worst 경로 재계산 완료:", {
              bestFinal: computed.bestPath[computed.bestPath.length - 1],
              worstFinal: computed.worstPath[computed.worstPath.length - 1],
            });

            // 🆕 6 Levels 진단을 게임 데이터로 계산 (LLM에 의존하지 않고 정확한 수치 사용)
            // gameSnapshot에서 최종 재무 상태 추출 → diagnoseFinancialLevel에 전달
            const gs = gameSnapshot || {};
            const fin = computeFinancialSnapshot(gs);
            parsed.financialLevel = {
              ...diagnoseFinancialLevel({
                passiveIncome: fin.passiveIncome,
                totalExpense: fin.totalExpense,
                cash: fin.cash,
                assets: fin.assets,
                bankLoan: fin.bankLoan,
                jobName: gs.job || "",
              }),
              // 🆕 UI에서 표시할 실제 게임 데이터
              snapshot: fin,
            };
            console.log("[디브리핑] 6 Levels 진단:", parsed.financialLevel.level, parsed.financialLevel.levelName);

            setAnalysis(parsed);

            // 🆕 무료 요약은 총평이 나오는 순간 자동 생성·표시 (추가 클릭 없음)
            let autoFree = "";
            try {
              autoFree = generateFreeFeedback(results, turns);
              setFreeText(autoFree);
              setFeedbackCache(prev => ({ ...prev, 0: autoFree }));
              setTier(0);
              setMode("feedback");
            } catch (freeErr) {
              console.warn("[디브리핑] 무료 자동 요약 생성 실패:", freeErr?.message);
              setMode("analysis-done");
            }
            saveReport(parsed, autoFree, autoFree ? 0 : null);
          } else {
            setError("분석 구조가 올바르지 않습니다. 재시도해주세요.");
            setMode(null);
          }
        } catch (parseErr) {
          console.error("JSON parse error:", parseErr);
          console.error("Raw (first 300):", raw.substring(0, 300));
          setError(`AI 응답 파싱 실패 (${raw.length}자). 재시도해주세요.`);
          setMode(null);
        }
      } else if (data.error) {
        console.error("API error:", data.error);
        setError(data.error.message || "API 오류가 발생했습니다.");
        setMode(null);
      } else {
        console.error("Unexpected response:", JSON.stringify(data).substring(0, 300));
        setError("예상치 못한 응답 형식입니다. 재시도해주세요.");
        setMode(null);
      }
    } catch (e) {
      console.error("Fetch error:", e);
      setError("네트워크 오류: " + (e.message || "API에 연결할 수 없습니다. 인터넷 연결을 확인해주세요."));
      setMode(null);
    } finally {
      setLoadingAnalysis(false);
    }
  };

  // ─── 2단계: 총평 리포트 ───
  const startFeedback = () => setMode("select");

  const runFree = () => {
    setTier(0);
    // 캐시 있으면 재사용
    if (feedbackCache[0]) {
      setFreeText(feedbackCache[0]);
      setMode("feedback");
      return;
    }
    const text = generateFreeFeedback(results, turns);
    setFreeText(text);
    setFeedbackCache(prev => ({ ...prev, 0: text }));
    setMode("feedback");
    updateReportFeedback(text, 0);
  };

  const runPaid = async (selectedTier) => {
    setTier(selectedTier);
    // 캐시 있으면 재사용 — API 호출 안 함
    if (feedbackCache[selectedTier]) {
      setPaidText(feedbackCache[selectedTier]);
      setError("");
      setLoading(false);
      setMode("feedback");
      return;
    }

    setLoading(true);
    setError("");
    setPaidText("");
    setMode("feedback");

    const context = analysis ? buildCompactSummary(analysis) : "";

    try {
      const pText = await generatePaidFeedback({
        tier: selectedTier, version, turns, simText, extraContext: context,
        // 🆕 프리미엄(tier=2)일 때 페르소나 진단을 위한 데이터 전달
        gameSnapshot,
        turnLog: gameSnapshot?.turnLog || null,
        startAge, // 사용자 실제 시작 나이 전달
      });
      setPaidText(pText);
      setFeedbackCache(prev => ({ ...prev, [selectedTier]: pText }));
      updateReportFeedback(pText, selectedTier);
    } catch (e) {
      setError(e.message || "네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 티어 버튼 클릭 → 확인 화면으로 (즉시 실행하지 않음)
  const selectTierForConfirm = (selectedTier) => {
    setPendingTier(selectedTier);
    setError("");
  };

  // 확인 화면에서 "실행" 버튼 클릭 시
  const executeTier = () => {
    if (pendingTier === null) return;
    const t = pendingTier;
    setPendingTier(null);
    if (t === 0) runFree();
    else if (feedbackCache[t]) runPaid(t);      // 이미 생성·저장된 리포트는 바로 보기
    else requestPaid(t, () => runPaid(t));     // 새 유료 생성은 비밀번호 확인 후
  };

  // ─── 리포트 텍스트 생성 (복사/저장용) ───
  const [showReport, setShowReport] = useState(false);

  const buildReportText = () => {
    if (!analysis) return "";
    const feedbackText = paidText || freeText;
    const bp = analysis.bestPath || [];
    const wp = analysis.worstPath || [];
    const ta = analysis.timeAnalysis;
    const dateStr = new Date().toLocaleDateString("ko-KR");
    const line = "━".repeat(40);

    let r = "";
    r += `${line}\n`;
    r += `  CASHFLOW DEBRIEFING REPORT\n`;
    r += `  CashFlow ${version} | ${turns} Turns | ${dateStr}\n`;
    r += `  Powered by CASHFLOW KOREA\n`;
    r += `${line}\n\n`;

    r += `■ 1. 전 생애 자산 흐름 요약\n\n`;
    (analysis.phases || []).forEach(p => {
      r += `  【${p.title}】 ${p.age} (${p.turns})\n`;
      r += `  ${p.cards}\n`;
      r += `  → ${p.verdict}\n\n`;
    });

    r += `${line}\n\n`;
    r += `■ 2. 최상의 선택 vs 최악의 선택\n\n`;
    if (bp.length > 0) {
      r += `  ▲ 최상의 선택 경로\n`;
      bp.forEach(b => r += `    T${b.turn}(${b.age}세) CF:$${b.cf} 투자:$${b.asset} — ${b.note}\n`);
      r += `\n`;
    }
    if (wp.length > 0) {
      r += `  ▼ 최악의 선택 경로\n`;
      wp.forEach(w => r += `    T${w.turn}(${w.age}세) CF:$${w.cf} 투자:$${w.asset} — ${w.note}\n`);
      r += `\n`;
    }

    r += `${line}\n\n`;
    r += `■ 3. 이 게임이 가르쳐 준 5가지\n\n`;
    (analysis.lessons || []).forEach((l, i) => r += `  ${i+1}. ${l}\n`);
    r += `\n`;

    if (ta) {
      r += `${line}\n\n`;
      r += `■ 4. 시간 분석\n\n`;
      (ta.holdingPeriods || []).forEach(h => {
        r += ` ${h.asset} — ${h.holdYears}년 보유, 누적 CF $${fmtNum((h.totalCF||0))}\n`;
        r += `     ${h.insight}\n\n`;
      });
      if (ta.timeMessage) r += ` ${ta.timeMessage}\n\n`;
    }

    r += `${line}\n\n`;
    r += `■ 최종 디브리핑 질문\n\n`;
    r += `  "${analysis.finalQuestion}"\n\n`;

    if (feedbackText) {
      r += `${line}\n\n`;
      r += `■ 코칭 총평\n\n`;
      r += `${feedbackText}\n\n`;
    }

    r += `${line}\n`;
    r += `CASHFLOW KOREA | www.cashflowkorea.com | ${dateStr}\n`;
    return r;
  };

  const copyReport = () => {
    const text = buildReportText();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => alert("리포트가 클립보드에 복사되었습니다.\n메모장이나 문서에 붙여넣기 하세요."));
    } else {
      // 폴백: textarea 선택
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      alert("리포트가 클립보드에 복사되었습니다.");
    }
  };

  const downloadReport = () => {
    const text = buildReportText();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CashFlow_Debrief_${version}_${turns}T_${new Date().toISOString().slice(0,10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const phaseColors = ["#2E7D63","#3A6EA5","#6B5AA6","#B87A14","#C0392B"];

  // ─── 렌더: 초기 상태 ───
  if (!mode && !error) {
    return (
      <div ref={debRef} style={{ marginTop: 24 }}>
        <button
          onClick={() => runAnalysis()}
          style={{
            width: "100%", padding: 18, borderRadius: 14, border: "none", cursor: "pointer",
            background: "linear-gradient(135deg, #B87A14, #C0392B)", color: "#fff",
            fontSize: 18, fontWeight: 800, letterSpacing: 1,
          }}
        >
           디브리핑 분석 시작
        </button>
        <div style={{ fontSize: 10.5, color: "var(--text-3)", marginTop: 8 }}>
          모든 디브리핑은 25세에서 출발하는 것으로 동일하게 계산됩니다
        </div>
      </div>
    );
  }

  // ─── 렌더: 분석 로딩 ───
  if (loadingAnalysis) {
    return (
      <div ref={debRef} style={{ marginTop: 24 }}>
        <DiceSpinner
          size="lg"
          message={`AI가 ${turns}턴의 인생을 분석하고 있습니다...`}
          subMessage="5단계 자산흐름 + 최상의 선택/최악의 선택 비교 + 5가지 교훈 생성 중"
        />
        <div style={{ textAlign: "center" }}>
          <button onClick={() => {
            if (abortRef.current) abortRef.current.abort();
            setLoadingAnalysis(false);
            setMode(null);
            setError("");
          }} style={{
            marginTop: 4, padding: "10px 30px", borderRadius: 10, border: "1px solid #C0392B40",
            background: "#C0392B15", color: "#B4574A", cursor: "pointer", fontSize: 13, fontWeight: 700,
          }}> 멈추고 게임으로 돌아가기</button>
        </div>
      </div>
    );
  }

  // ─── 렌더: 에러 (분석 실패 시) ───
  if (error && !analysis) {
    return (
      <div ref={debRef} style={{ marginTop: 24 }}>
        <div style={{ padding: 16, borderRadius: 12, background: "#9E443620", border: "1px solid #C0392B30", marginBottom: 12 }}>
          <p style={{ fontSize: 13, color: "#B4574A", margin: "0 0 4px" }}>오류: {error}</p>
          <p style={{ fontSize: 11, color: "var(--text-2)", margin: 0 }}>AI 응답이 올바른 JSON 형식이 아니었습니다. 재시도하면 대부분 해결됩니다.</p>
        </div>
        <button onClick={() => { setError(""); runAnalysis(); }} style={{ width: "100%", padding: 14, borderRadius: 12, border: "none", background: "linear-gradient(135deg, #3A6EA5, #6B5AA6)", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 700 }}><Doodle name="refresh" size={14} /> 다시 분석하기</button>
      </div>
    );
  }

  // ─── 렌더: 분석 완료 + 총평 선택/결과 ───
  const renderAnalysis = () => {
    if (!analysis) return null;
    const bp = analysis.bestPath || [];
    const wp = analysis.worstPath || [];
    // 🆕 hasPaths 강화: 거래 데이터 있고 + 충분한 턴 진행됐을 때만 true
    const hasAnyValue = (arr) => arr.some(p => (p.cf || 0) !== 0 || (p.asset || 0) !== 0);
    const hasData = bp.length > 0 && wp.length > 0 && (hasAnyValue(bp) || hasAnyValue(wp));
    const MIN_TURNS_FOR_GRAPH = 10;
    const hasEnoughTurns = (turns || 0) >= MIN_TURNS_FOR_GRAPH;
    const hasPaths = hasData && hasEnoughTurns;

    // 🔧 턴 시간축 기반으로 bp/wp 정합성 맞추기
    const allTurns = Array.from(new Set([
      ...bp.map(b => b.turn),
      ...wp.map(w => w.turn),
    ])).sort((a, b) => a - b);

    // ageAtTurn 공식: 40년을 totalTurns로 나누기 (computeBestWorstPaths와 동일)
    const yearsPerTurn = Math.round(40 / Math.max(turns, 1) * 10) / 10;
    const ageAtTurnUI = (t) => Math.round(startAge + (t - 0.5) * yearsPerTurn);

    // 각 턴에서 가장 최근(이전까지 누적된) 값 추출 헬퍼
    const getValueAtTurn = (path, turn) => {
      // 누적값만 반환 (age는 턴 기반으로 다시 계산)
      let cf = 0, asset = 0, note = "";
      for (const p of path) {
        if (p.turn <= turn) {
          cf = p.cf || 0;
          asset = p.asset || 0;
          note = p.note || "";
        } else break;
      }
      return { cf, asset, note };
    };

    // 통합 시간축 데이터
    const unifiedRows = allTurns.map(turn => {
      const b = getValueAtTurn(bp, turn);
      const w = getValueAtTurn(wp, turn);
      const bEvent = bp.find(p => p.turn === turn);
      const wEvent = wp.find(p => p.turn === turn);
      return {
        turn,
        age: ageAtTurnUI(turn), // 올바른 공식으로 계산
        bCF: b.cf,
        bAsset: b.asset,
        wCF: w.cf,
        wAsset: w.asset,
        bNote: bEvent?.note || "",
        wNote: wEvent?.note || "",
      };
    });

    // 🔧 max 값 계산 - bp/wp 모두 포함 (정합성)
    const allCFValues = unifiedRows.flatMap(r => [Math.abs(r.bCF), Math.abs(r.wCF)]);
    const allAssetValues = unifiedRows.flatMap(r => [Math.abs(r.bAsset), Math.abs(r.wAsset)]);
    const maxCF = Math.max(...allCFValues, 100);
    const maxAsset = Math.max(...allAssetValues, 1000);

    // 최종 누적값
    const lastRow = unifiedRows[unifiedRows.length - 1] || { bCF: 0, bAsset: 0, wCF: 0, wAsset: 0 };
    const lastBest = { cf: lastRow.bCF, asset: lastRow.bAsset };
    const lastWorst = { cf: lastRow.wCF, asset: lastRow.wAsset };

    return (
      <>
        {/* ── 1. 전 생애 자산 흐름 요약 ── */}
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 14 }}><Doodle name="clipboard" size={14} /> 전 생애 자산 흐름 요약</div>
          {(analysis.phases || []).map((p, i) => (
            <div key={i} style={{ marginBottom: i < 4 ? 14 : 0, paddingBottom: i < 4 ? 14 : 0, borderBottom: i < 4 ? "1px solid var(--surface-2)" : "none" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, background: phaseColors[i] + "20", color: phaseColors[i] }}>{p.title} ({p.age})</span>
                <span style={{ fontSize: 10, color: "var(--text-3b)" }}>{p.turns}</span>
              </div>
              <p style={{ fontSize: 12, color: "var(--text-3)", margin: "4px 0", lineHeight: 1.5 }}>{p.cards}</p>
              <p style={{ fontSize: 12, color: phaseColors[i], margin: 0, fontWeight: 600 }}>{p.verdict}</p>
            </div>
          ))}
        </div>

        {/* ── 2. 최상의 선택 vs 최악의 선택 비교 그래프 ── */}
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 6 }}><Doodle name="chart-up" size={14} /> 최상의 선택 vs 최악의 선택</div>
          <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 14 }}>같은 카드를 받았을 때, 선택에 따라 현금흐름이 어떻게 달라지는지 비교합니다.</div>
          {hasPaths ? (<>
          {/* 탭 */}
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            {[{ key:"cf", label:"월 현금흐름" }, { key:"asset", label:"누적 투자원금" }].map(t => (
              <button key={t.key} onClick={() => setBestWorstTab(t.key)} style={{
                padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer",
                border: bestWorstTab === t.key ? "1px solid #3A6EA5" : "1px solid var(--border)",
                background: bestWorstTab === t.key ? "#3A6EA520" : "var(--surface-2)",
                color: bestWorstTab === t.key ? "#4A76A0" : "var(--text-2)",
              }}>{t.label}</button>
            ))}
          </div>
          {/* 범례 */}
          <div style={{ display: "flex", gap: 12, marginBottom: 10, fontSize: 11, flexWrap: "wrap" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 14, height: 10, borderRadius: 2, background: "#2E7D63" }}></span>
              <span style={{ color: "var(--text-3)" }}>최상의 선택 (누적)</span>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 14, height: 10, borderRadius: 2, background: "#C0392B" }}></span>
              <span style={{ color: "var(--text-3)" }}>최악의 선택 (누적)</span>
            </span>
          </div>
          <div style={{ marginBottom: 14, fontSize: 9, color: "var(--text-3b)", textAlign: "right" }}>
            최대값: {bestWorstTab === "cf" ? `$${fmtNum(maxCF)}/월` : `$${fmtNum(maxAsset)}`} · 막대 길이는 비율
          </div>

          {/* 턴별 막대 */}
          <div>
            {unifiedRows.map((row, i) => {
              const max = bestWorstTab === "cf" ? (maxCF || 1) : (maxAsset || 1);
              const bVal = bestWorstTab === "cf" ? row.bCF : row.bAsset;
              const wVal = bestWorstTab === "cf" ? row.wCF : row.wAsset;
              const bW = bVal === 0 ? 0 : Math.max(2, (Math.abs(bVal) / max) * 100);
              const wW = wVal === 0 ? 0 : Math.max(2, (Math.abs(wVal) / max) * 100);
              const fmt = v => {
                if (v === 0) return "—";
                return bestWorstTab === "cf"
                  ? (v >= 0 ? `+$${fmtNum(Math.round(v))}` : `-$${fmtNum(Math.abs(Math.round(v)))}`)
                  : (v >= 0 ? `$${fmtNum(Math.round(v))}` : `-$${fmtNum(Math.abs(Math.round(v)))}`);
              };
              return (
                <div key={i} style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 9, color: "var(--text-3b)", minWidth: 52 }}>T{row.turn} {row.age}세</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 3, minHeight: 10 }}>
                        {bW > 0 ? (
                          <div style={{ height: 10, borderRadius: 3, background: "#2E7D63", width: `${bW}%` }}></div>
                        ) : (
                          <div style={{ height: 10, width: 20, borderLeft: "2px dotted var(--text-3b)" }}></div>
                        )}
                        <span style={{ fontSize: 9, color: bVal === 0 ? "var(--text-3b)" : "#3F7C61", whiteSpace: "nowrap", fontWeight: 700 }}>{fmt(bVal)}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4, minHeight: 10 }}>
                        {wW > 0 ? (
                          <div style={{ height: 10, borderRadius: 3, background: wVal < 0 ? "#C0392B" : "#C0392B80", width: `${wW}%` }}></div>
                        ) : (
                          <div style={{ height: 10, width: 20, borderLeft: "2px dotted var(--text-3b)" }}></div>
                        )}
                        <span style={{ fontSize: 9, color: wVal === 0 ? "var(--text-3b)" : "#B4574A", whiteSpace: "nowrap", fontWeight: 700 }}>{fmt(wVal)}</span>
                      </div>
                    </div>
                  </div>
                  {row.bNote && (
                    <div style={{ paddingLeft: 58, fontSize: 9, color: "#3A8A66", marginTop: 3 }}>▲ {row.bNote}</div>
                  )}
                  {row.wNote && (
                    <div style={{ paddingLeft: 58, fontSize: 9, color: "#C25A4E", marginTop: 1 }}>▼ {row.wNote}</div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 격차 요약 */}
          <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: "var(--surface-2)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ textAlign: "center", flex: 1 }}>
              <div style={{ fontSize: 9, color: "#3F7C61", fontWeight: 700, marginBottom: 4 }}>최상의 선택</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#2E7D63" }}>
                {bestWorstTab === "cf"
                  ? `${lastBest.cf >= 0 ? "+" : ""}$${fmtNum(Math.round(lastBest.cf))}/월`
                  : `$${fmtNum(Math.round(lastBest.asset))}`}
              </div>
            </div>
            <div style={{ fontSize: 18, color: "var(--text-3b)", fontWeight: 700 }}>vs</div>
            <div style={{ textAlign: "center", flex: 1 }}>
              <div style={{ fontSize: 9, color: "#B4574A", fontWeight: 700, marginBottom: 4 }}>최악의 선택</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: "#C0392B" }}>
                {bestWorstTab === "cf"
                  ? `${lastWorst.cf >= 0 ? "+" : ""}$${fmtNum(Math.round(lastWorst.cf))}/월`
                  : `$${fmtNum(Math.round(lastWorst.asset))}`}
              </div>
            </div>
          </div>
          <div style={{ textAlign: "center", marginTop: 10, padding: 10, background: "var(--surface-2)", borderRadius: 8 }}>
            <span style={{ fontSize: 12, color: "var(--text-1)", fontWeight: 700 }}>
              같은 카드, 다른 선택 —{" "}
              {bestWorstTab === "cf"
                ? <>월 현금흐름 격차: <span style={{ color: "#BC841B" }}>${fmtNum(Math.abs(Math.round(lastBest.cf - lastWorst.cf)))}</span></>
                : <>누적 투자원금 격차: <span style={{ color: "#BC841B" }}>${fmtNum(Math.abs(Math.round(lastBest.asset - lastWorst.asset)))}</span></>
              }
            </span>
          </div>
          </>) : !hasEnoughTurns ? (
            <div style={{
              padding: "14px 16px", borderRadius: 10, background: "#3A6EA510",
              border: "1px solid #3A6EA530",
              fontSize: 12, color: "#4A76A0", lineHeight: 1.6,
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}> 분석을 위한 데이터가 부족합니다</div>
              <div style={{ color: "var(--text-body)" }}>
                현재 <strong>{turns || 0}턴</strong> 진행되었습니다.
                의미 있는 비교 분석을 위해서는 <strong>{MIN_TURNS_FOR_GRAPH}턴 이상</strong>의 플레이가 필요합니다.
              </div>
              <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 8, paddingTop: 8, borderTop: "1px solid #3A6EA530" }}>
                 짧은 게임은 우연 요소가 크고, 자산이 시간에 따라 만들어내는 누적 효과를 보기 어렵습니다.
                충분한 턴이 쌓여야 "어떤 선택이 좋았고 나빴는지" 패턴이 드러납니다.
              </div>
            </div>
          ) : !hasData ? (
            <div style={{
              padding: "14px 16px", borderRadius: 10, background: "#B87A1410",
              border: "1px solid #B87A1430",
              fontSize: 12, color: "#8C6412", lineHeight: 1.6,
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}><Doodle name="warning" size={13} /> 비교 데이터 없음</div>
              <div style={{ color: "var(--text-body)" }}>
                이 게임에서는 <strong>자산 매수/매도 행동이 없어</strong> 선택에 따른 결과 차이를 비교할 수 없습니다.
              </div>
              <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 8, paddingTop: 8, borderTop: "1px solid #B87A1430" }}>
                 <strong>캐쉬플로우의 핵심은 기회를 잡는 것</strong>입니다. 다음 게임에서는 OPPORTUNITY 칸에서 부동산/주식/사업에 적극 투자해보세요.
              </div>
            </div>
          ) : (
            <div style={{ padding: "20px 0", textAlign: "center" }}>
              <p style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 8 }}>비교 데이터가 생성되지 않았습니다.</p>
              <p style={{ fontSize: 10, color: "var(--text-3b)" }}>
                최상 경로 {bp.length}개 · 최악 경로 {wp.length}개
              </p>
              {bp.length === 0 && wp.length === 0 && (
                <p style={{ fontSize: 10, color: "var(--text-3b)", marginTop: 6 }}>
                  턴 기록이 부족하거나 분석에 오류가 있을 수 있습니다. 다시 분석을 시도해주세요.
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── 3. 5가지 교훈 + 최종 질문 ── */}
        <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "var(--text-1)", marginBottom: 14 }}><Doodle name="bulb" size={14} /> 이 게임이 가르쳐 준 5가지</div>
          {(analysis.lessons || []).map((lesson, i) => (
            <div key={i} style={{ display: "flex", gap: 10, marginBottom: i < 4 ? 12 : 0 }}>
              <span style={{ fontSize: 16, fontWeight: 900, color: "#B87A14", minWidth: 20, textAlign: "center" }}>{i + 1}</span>
              <p style={{ fontSize: 13, lineHeight: 1.7, color: "var(--text-body)", margin: 0 }}>{lesson}</p>
            </div>
          ))}
        </div>

        {/* ── 4. 시간 분석 (턴 기반) ── */}
        {analysis.timeAnalysis && (
          <div style={{ padding: 20, borderRadius: 14, background: "var(--surface)", border: "1px solid #7361A830", marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 800, color: "#7361A8", marginBottom: 14 }}><Doodle name="hourglass" size={15} tone="#7361A8" /> 시간 분석 — 자산에 시간을 줘야 합니다</div>

            {/* 보유 기간 분석 */}
            {analysis.timeAnalysis.holdingPeriods && analysis.timeAnalysis.holdingPeriods.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#7E6FB0", marginBottom: 8 }}>자산 보유 기간 & 누적 현금흐름</div>
                {analysis.timeAnalysis.holdingPeriods.map((h, i) => (
                  <div key={i} style={{ padding: "10px 12px", borderRadius: 10, background: "var(--surface-2)", marginBottom: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-1b)" }}>{h.asset}</span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#7361A820", color: "#7E6FB0" }}>{h.holdYears}년 보유</span>
                        <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 4, background: "#2E7D6320", color: "#3F7C61" }}>${fmtNum((h.totalCF || 0))}</span>
                      </div>
                    </div>
                    <p style={{ fontSize: 11, color: "var(--text-3)", margin: 0, lineHeight: 1.5 }}>{h.insight}</p>
                  </div>
                ))}
              </div>
            )}

            {/* 기회비용 */}
            {analysis.timeAnalysis.opportunityCost && (
              <div style={{ padding: "10px 14px", borderRadius: 10, background: "#C0392B10", border: "1px solid #C0392B20", marginBottom: 12 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: "#B4574A", marginBottom: 4 }}>놓친 기회의 비용</div>
                <p style={{ fontSize: 12, color: "var(--text-1b)", margin: 0, lineHeight: 1.6 }}>{analysis.timeAnalysis.opportunityCost}</p>
              </div>
            )}

            {/* 시간의 힘 메시지 */}
            {analysis.timeAnalysis.timeMessage && (
              <div style={{ padding: "12px 14px", borderRadius: 10, borderLeft: "3px solid #7361A8", background: "#7361A808" }}>
                <p style={{ fontSize: 13, color: "var(--text-1b)", margin: 0, lineHeight: 1.7, fontWeight: 500 }}>{analysis.timeAnalysis.timeMessage}</p>
              </div>
            )}
          </div>
        )}

        <div style={{ padding: "20px", borderRadius: 14, textAlign: "center", background: "linear-gradient(135deg, #3A6EA510, #6B5AA610)", border: "1px solid #3A6EA530", marginBottom: 20 }}>
          <p style={{ fontSize: 12, fontWeight: 700, color: "#4A76A0", margin: "0 0 6px" }}>최종 디브리핑 질문</p>
          <p style={{ fontSize: 15, fontWeight: 800, color: "var(--text-1)", margin: 0, lineHeight: 1.7 }}>{analysis.finalQuestion}</p>
        </div>
      </>
    );
  };

  // ─── 렌더: 총평 선택 화면 ───
  const renderFeedbackSelect = () => {
    // 확인 단계: 티어를 하나 골랐으면 확인 화면만 표시
    if (pendingTier !== null) {
      const t = TIERS[pendingTier];
      const isCached = !!feedbackCache[pendingTier];
      return (
        <div style={{ marginTop: 8 }}>
          <div style={{ padding: "16px 18px", borderRadius: 14, border: `2px solid ${t.color}`, background: t.color + "08", marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 900, color: t.color }}>{t.label}</span>
                {t.model && <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: t.model === "Opus" ? "#B87A1420" : "#3A6EA520", color: t.model === "Opus" ? "#B87A14" : "#4A76A0" }}>{t.model}</span>}
                {isCached && <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: "#2E7D6320", color: "#3F7C61" }}><Doodle name="check-simple" size={10} /> 저장됨</span>}
              </div>
              <span style={{ fontSize: 20, fontWeight: 900, color: t.color }}>{t.price}</span>
            </div>
            <p style={{ fontSize: 12, color: "var(--text-3)", margin: "0 0 6px", lineHeight: 1.6 }}>{t.sub}</p>
            <p style={{ fontSize: 11, color: "var(--text-2)", margin: 0 }}>{t.chars} 분량</p>
            {isCached && (
              <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "#2E7D6310", border: "1px solid #2E7D6330" }}>
                <p style={{ fontSize: 11, color: "#3F7C61", margin: 0, lineHeight: 1.5, fontWeight: 600 }}>
                   이전에 받은 피드백이 저장되어 있습니다. 다시 보기를 누르면 API 호출 없이 바로 표시됩니다 (추가 비용 없음).
                </p>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => { setPendingTier(null); }}
              style={{
                flex: 1, padding: "12px", borderRadius: 10, border: "1px solid var(--border)",
                background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 700, cursor: "pointer",
              }}
            >← 뒤로</button>
            <button
              onClick={executeTier}
              style={{
                flex: 2, padding: "12px", borderRadius: 10, border: "none",
                background: t.color, color: pendingTier === 0 ? "#000" : "#fff",
                fontSize: 13, fontWeight: 800, cursor: "pointer",
              }}
            >
              {isCached ? " 저장된 피드백 보기" : pendingTier === 0 ? "▶ 피드백 실행" : "▶ 결제하고 피드백 받기"}
            </button>
          </div>
        </div>
      );
    }

    // 기본: 티어 목록 표시
    return (
      <div style={{ marginTop: 8 }}>
        <div style={{ textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 24, marginBottom: 4 }}><Doodle name="memo" size={24} /></div>
          <h3 style={{ fontSize: 16, fontWeight: 900, color: "var(--text-1)", margin: 0 }}>총평 리포트</h3>
          <p style={{ fontSize: 11, color: "var(--text-2)", marginTop: 2 }}>스토리텔링 기반 코칭 피드백</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {TIERS.map((t, i) => {
            // 🆕 null 티어(상세 피드백 제거됨) 건너뛰기
            if (!t) return null;
            const isCached = !!feedbackCache[i];
            return (
              <button key={i} onClick={() => selectTierForConfirm(i)} style={{
                padding: "14px 16px", borderRadius: 12, cursor: "pointer", textAlign: "left",
                border: `1px solid ${t.color}40`, background: "var(--surface-2)", transition: "all 0.2s",
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: t.color }}>{t.label}</span>
                    {t.model && <span style={{ fontSize: 9, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: t.model === "Opus" ? "#B87A1420" : "#3A6EA520", color: t.model === "Opus" ? "#B87A14" : "#4A76A0" }}>{t.model}</span>}
                    {isCached && <span style={{ fontSize: 9, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: "#2E7D6320", color: "#3F7C61" }}><Doodle name="check-simple" size={9} /> 저장됨</span>}
                  </div>
                  <span style={{ fontSize: 18, fontWeight: 900, color: t.color }}>{t.price}</span>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4 }}>{t.sub}</div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  // ─── 렌더: 총평 결과 ───
  const renderFeedbackResult = () => {
    const currentTier = TIERS[tier];
    const displayText = tier === 0 ? freeText : paidText;
    return (
      <div style={{ marginTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, padding: "10px 14px", borderRadius: 8, background: currentTier.color + "15", border: `1px solid ${currentTier.color}30` }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: currentTier.color }}>{currentTier.label}</span>
          <button onClick={() => { setMode("analysis-done"); setTier(null); setPaidText(""); setFreeText(""); setError(""); }} style={{ padding: "3px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--surface-2)", color: "var(--text-2)", cursor: "pointer", fontSize: 10 }}>다른 피드백</button>
        </div>
        {loading ? (
          <DiceSpinner message="AI 코칭 피드백 생성 중..." />
        ) : error && !displayText ? (
          <div style={{ padding: 14, borderRadius: 10, background: "#9E443620", border: "1px solid #C0392B30" }}>
            <p style={{ fontSize: 12, color: "#B4574A", margin: 0 }}>{error}</p>
            <button onClick={() => runPaid(tier)} style={{ marginTop: 8, padding: "6px 14px", borderRadius: 6, border: "none", background: "#C0392B", color: "#fff", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>다시 시도</button>
          </div>
        ) : displayText ? (
          <>
            {(() => {
              // 🆕 프리미엄 (tier === 2) 일 때만 PersonaCard 분리 렌더 + 본문 카드화
              const { cleanedText, personaData } = tier === 2
                ? extractPersonaFromText(displayText)
                : { cleanedText: displayText, personaData: null };

              return (
                <>
                  {tier === 2 ? (
                    // 프리미엄: 카드형 시각화
                    <FeedbackSections text={cleanedText} />
                  ) : (
                    // 요약/상세: 기존 plain text 박스
                    <div style={{ padding: "20px 18px", borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 13, lineHeight: 2, color: "var(--text-body)", whiteSpace: "pre-wrap" }}>{cleanedText}</div>
                    </div>
                  )}

                  {/* 프리미엄 페르소나 카드 */}
                  {personaData && personaData.name && (
                    <PersonaCard
                      personaName={personaData.name}
                      personaClass={personaData.class}
                      evidence={personaData.evidence}
                      meaning={personaData.meaning}
                      nextStep={personaData.nextStep}
                        traits={personaData.traits}
                    />
                  )}
                </>
              );
            })()}

            {/* 디브리핑 공유 - URL 복사 우선 + 카카오 보조 */}
            <ShareButtonGroup
              context="DebriefSection"
              shareData={{
                gameKey: gameSnapshot?.gameKey || gameSnapshot?.id || null,
                version,
                job: gameSnapshot?.job || "캐쉬플로우",
                turnCount: turns,
                escaped: gameSnapshot?.escaped || false,
                datePlayed: new Date().toISOString().slice(0, 10),
                analysis: gameSnapshot?.analysis || null,
                feedbackText: displayText,
                feedbackTier: tier,
                personaKey: gameSnapshot?.personaKey || null,
                personaName: gameSnapshot?.personaName || null,
              }}
              kakaoTemplate={{
                title: `${tier === 0 ? "" : ""} ${currentTier.label.replace(/\s*\(\$\d+\)/, "")} - ${gameSnapshot?.job || "캐쉬플로우"}`,
                description: ` ${new Date().toLocaleDateString("ko-KR")} · ${version} · ${turns}턴`,
              }}
            />

            {tier === 0 && TIERS[1] && TIERS[2] && (
              <div style={{ marginTop: 12, padding: "12px 16px", borderRadius: 10, textAlign: "center", background: TIERS[2].color + "10", border: `1px solid ${TIERS[2].color}30` }}>
                <p style={{ fontSize: 11, color: "var(--text-3)", margin: "0 0 6px" }}>더 깊은 분석이 필요하시다면</p>
                <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                  {[1, 2].map((i) => (
                    <button
                      key={i}
                      onClick={() => { setMode("analysis-done"); setTier(null); setPaidText(""); setFreeText(""); setError(""); setPendingTier(i); }}
                      style={{
                        padding: "8px 16px", borderRadius: 8, border: "none",
                        background: TIERS[i].color, color: "#fff",
                        fontSize: 12, fontWeight: 700, cursor: "pointer",
                      }}
                    >
                      {TIERS[i].label.replace(/\s*피드백$/, "")} ({TIERS[i].price})
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    );
  };

  // ─── 메인 렌더 ───
  return (
    <div ref={debRef} style={{ marginTop: 24 }}>
      {/* 분석 결과가 있으면 항상 표시 */}
      {analysis && renderAnalysis()}

      {/* 리포트 내보내기 버튼 */}
      {analysis && (
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button onClick={copyReport} style={{
            flex: 1, padding: "12px 8px", borderRadius: 10, border: "1px solid #3A6EA530", cursor: "pointer",
            background: "#3A6EA510", color: "#4A76A0", fontSize: 12, fontWeight: 700,
          }}><Doodle name="clipboard" size={13} /> 복사</button>
          <button onClick={downloadReport} style={{
            flex: 1, padding: "12px 8px", borderRadius: 10, border: "1px solid #2E7D6330", cursor: "pointer",
            background: "#2E7D6310", color: "#3F7C61", fontSize: 12, fontWeight: 700,
          }}> 다운로드</button>
          <button onClick={() => setShowReport(!showReport)} style={{
            flex: 1, padding: "12px 8px", borderRadius: 10, border: "1px solid #B87A1430", cursor: "pointer",
            background: "#B87A1410", color: "#8C6412", fontSize: 12, fontWeight: 700,
          }}>{showReport ? "접기 ▲" : "전체보기 ▼"}</button>
        </div>
      )}

      {/* 리포트 전체 보기 */}
      {showReport && analysis && (
        <div style={{ padding: "16px", borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", marginBottom: 16, maxHeight: 400, overflow: "auto" }}>
          <pre style={{ fontSize: 11, lineHeight: 1.8, color: "var(--text-body)", whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0, fontFamily: "'Pretendard Variable','Noto Sans KR',monospace" }}>{buildReportText()}</pre>
        </div>
      )}

      {/* 분석 완료 후 총평 영역 */}
      {analysis && (mode === "analysis-done" || mode === "select") && renderFeedbackSelect()}
      {analysis && mode === "feedback" && renderFeedbackResult()}

      {/* ── 지난 리포트 ── */}
      {savedReports.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <button onClick={() => setShowSaved(!showSaved)} style={{
            width: "100%", padding: 12, borderRadius: 10, border: "1px solid var(--border)", cursor: "pointer",
            background: "var(--surface)", color: "var(--text-2)", fontSize: 12, fontWeight: 700,
          }}>
             지난 리포트 ({savedReports.length}개) {showSaved ? "▲" : "▼"}
          </button>

          {showSaved && (
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              {savedReports.map(r => {
                const tierLabel = r.feedbackTier === 0 ? "무료" : r.feedbackTier === 1 ? "상세 4,900원" : r.feedbackTier === 2 ? "프리미엄 9,900원" : null;
                return (
                <div key={r.key} style={{ padding: "10px 14px", borderRadius: 10, background: "var(--surface)", border: `1px solid ${viewingSaved?.key === r.key ? "#3A6EA550" : "var(--border)"}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-1)" }}>CashFlow {r.version} · {r.turns}턴</span>
                      <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 1 }}>{r.date} {r.time || ""}</div>
                      <div style={{ display: "flex", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
                        {tierLabel && <span style={{ fontSize: 8, padding: "1px 6px", borderRadius: 3, background: r.feedbackTier === 0 ? "#2E7D6315" : r.feedbackTier === 1 ? "#3A6EA515" : "#B87A1415", color: r.feedbackTier === 0 ? "#3F7C61" : r.feedbackTier === 1 ? "#4A76A0" : "#8C6412" }}>{tierLabel} 총평</span>}
                        {!r.feedback && <span style={{ fontSize: 8, padding: "1px 6px", borderRadius: 3, background: "#B87A1410", color: "#B87A14" }}>총평 미생성</span>}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button onClick={() => setViewingSaved(viewingSaved?.key === r.key ? null : r)} style={{
                        padding: "3px 10px", borderRadius: 6, border: "1px solid #3A6EA530", background: "#3A6EA510", color: "#4A76A0", fontSize: 10, cursor: "pointer",
                      }}>{viewingSaved?.key === r.key ? "닫기" : "보기"}</button>
                      <button onClick={() => deleteReport(r.key)} style={{
                        padding: "3px 8px", borderRadius: 6, border: "1px solid #C0392B30", background: "#C0392B10", color: "#B4574A", fontSize: 10, cursor: "pointer",
                      }}>삭제</button>
                    </div>
                  </div>

                  {/* 저장된 리포트 상세 보기 */}
                  {viewingSaved?.key === r.key && r.analysis && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                      {(r.analysis.phases || []).map((p, pi) => (
                        <div key={pi} style={{ marginBottom: 8 }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: "#4A76A0" }}>{p.title} ({p.age})</span>
                          <p style={{ fontSize: 10, color: "var(--text-3)", margin: "2px 0" }}>{p.cards}</p>
                          <p style={{ fontSize: 10, color: "#3F7C61", margin: 0 }}>{p.verdict}</p>
                        </div>
                      ))}
                      {(r.analysis.lessons || []).length > 0 && (
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--surface-2)" }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: "#8C6412" }}>5가지 교훈:</span>
                          {r.analysis.lessons.map((l, li) => (
                            <p key={li} style={{ fontSize: 10, color: "var(--text-3)", margin: "2px 0" }}>{li+1}. {l}</p>
                          ))}
                        </div>
                      )}
                      {r.analysis.finalQuestion && (
                        <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "#3A6EA510" }}>
                          <p style={{ fontSize: 10, color: "#4A76A0", margin: 0 }}>질문: {r.analysis.finalQuestion}</p>
                        </div>
                      )}
                      {r.feedback && (
                        <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "#2E7D6308", border: "1px solid #2E7D6320" }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: "#3F7C61" }}>총평 ({tierLabel}):</span>
                          <p style={{ fontSize: 10, color: "var(--text-3)", margin: "4px 0 0", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{r.feedback.substring(0, 500)}{r.feedback.length > 500 ? "..." : ""}</p>
                        </div>
                      )}

                      {/* 유료 리포트 업그레이드 버튼 */}
                      {r.simText && (r.feedbackTier === null || r.feedbackTier === 0) && (
                        <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "linear-gradient(135deg, #3A6EA508, #B87A1408)", border: "1px solid #3A6EA520" }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-3)", marginBottom: 6 }}><Doodle name="memo" size={10} /> 더 깊은 분석을 받아보세요</div>
                          <div style={{ display: "flex", gap: 6 }}>
                            {[
                              { tier: 1, label: "상세 4,900원", color: "#3A6EA5" },
                              { tier: 2, label: "프리미엄 9,900원", color: "#B87A14" },
                            ].filter(t => (r.feedbackTier ?? -1) < t.tier).map(t => (
                              <button key={t.tier} onClick={() => requestPaid(t.tier, async () => {
                                try {
                                  const fb = await generatePaidFeedback({
                                    tier: t.tier,
                                    version: r.version,
                                    turns: r.turns,
                                    simText: r.simText,
                                    extraContext: r.analysis ? buildCompactSummary(r.analysis) : "",
                                    // 🆕 페르소나 진단용 데이터 (저장된 리포트에 있으면 활용)
                                    turnLog: r.turnLog || null,
                                    gameSnapshot: r.turnLog ? {
                                      job: r.job,
                                      assets: r.assets || [],
                                      cash: r.cash,
                                      totalCF: r.totalCF,
                                      bankLoan: r.bankLoan,
                                      babies: r.babies,
                                      gameEnded: r.gameEnded || r.escaped,
                                      playerName: r.playerName || "플레이어",
                                    } : null,
                                  });
                                  const updated = { ...r, feedback: fb, feedbackTier: t.tier };
                                  await window.storage?.set(r.key, JSON.stringify(updated));
                                  setSavedReports(prev => prev.map(x => x.key === r.key ? updated : x));
                                  setViewingSaved(updated);
                                  alert("총평이 생성되었습니다!");
                                } catch (e) { alert(e.message || "네트워크 오류"); }
                              })} style={{
                                flex: 1, padding: "8px 10px", borderRadius: 6, border: `1px solid ${t.color}40`,
                                background: t.color + "10", color: t.color, fontSize: 10, fontWeight: 700, cursor: "pointer",
                              }}>{t.label}</button>
                            ))}
                          </div>
                        </div>
                      )}
                      {r.feedbackTier === 1 && r.simText && (
                        <div style={{ marginTop: 8, textAlign: "center" }}>
                          <button onClick={() => requestPaid(2, async () => {
                            try {
                              const fb = await generatePaidFeedback({
                                tier: 2,
                                version: r.version,
                                turns: r.turns,
                                simText: r.simText,
                                extraContext: r.analysis ? buildCompactSummary(r.analysis) : "",
                                // 🆕 페르소나 진단용 데이터 (저장된 리포트에 있으면 활용)
                                turnLog: r.turnLog || null,
                                gameSnapshot: r.turnLog ? {
                                  job: r.job,
                                  assets: r.assets || [],
                                  cash: r.cash,
                                  totalCF: r.totalCF,
                                  bankLoan: r.bankLoan,
                                  babies: r.babies,
                                  gameEnded: r.gameEnded || r.escaped,
                                  playerName: r.playerName || "플레이어",
                                } : null,
                              });
                              const updated = { ...r, feedback: fb, feedbackTier: 2 };
                              await window.storage?.set(r.key, JSON.stringify(updated));
                              setSavedReports(prev => prev.map(x => x.key === r.key ? updated : x));
                              setViewingSaved(updated);
                              alert("프리미엄 총평이 생성되었습니다!");
                            } catch (e) { alert(e.message || "네트워크 오류"); }
                          })} style={{
                            padding: "6px 16px", borderRadius: 6, border: "1px solid #B87A1440",
                            background: "#B87A1410", color: "#8C6412", fontSize: 10, fontWeight: 700, cursor: "pointer",
                          }}> 프리미엄 9,900원으로 업그레이드</button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 유료 티어 진행 비밀번호 확인 */}
      {paidUnlock && (
        <DebriefUnlockModal
          tier={paidUnlock.meta}
          onCancel={() => setPaidUnlock(null)}
          onConfirm={() => {
            const run = paidUnlock.run;
            setPaidUnlock(null);
            run?.();
          }}
        />
      )}
    </div>
  );
}
