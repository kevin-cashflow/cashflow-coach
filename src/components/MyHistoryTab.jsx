"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  generateUnifiedDebrief, buildPromptText,
  diagnoseFinancialLevel, createShareLink, ShareButtonGroup,
  // 🆕 페르소나 카드 + 마크다운 시각화 (DebriefSection과 동일한 처리)
  PersonaCard, FeedbackSections, extractPersonaFromText,
  // 🆕 6 Levels 진단 데이터 추출
  computeFinancialSnapshot,
  // 서버 제공자 키 미리 확인 (GPT 키 없으면 503 왕복 없이 Claude로)
  primeProviderInfo,
} from "./CashflowCoachingSim";
import DebriefUnlockModal from "./DebriefUnlockModal";
// 스토리북 PDF 렌더러는 무겁기 때문에 다운로드 시점에 동적 import로 불러온다.
import {
  saveEternalDebrief,
  getAllEternalDebriefs,
  deleteGameEternalDebriefs,
  countEternalDebriefs,
} from "./eternalStorage";
// 🆕 진행 중 자동 저장 게임 조회 (CashflowCoachingSim과 동일한 모듈)
import { loadGameSession } from "@/lib/gameSession";
import { DEBRIEF_START_AGE } from "@/lib/debriefAge";
import { supabase } from "@/lib/supabase";
import { computeTrajectory, summarizeTrajectory } from "@/lib/personaTrajectory";
import { dedupeGameRecords } from "@/lib/gameDedupe";
import { PersonaTrajectoryCard } from "./PersonaQuadrant";
import { Illustration } from "./Illustration";
import { Doodle } from "./Drawings";
import { WEALTH_LADDER, WealthLevelSection } from "./WealthLevelSection";
import { StoryText } from "./UnifiedDebrief";

/**
 * 🆕 (2025-05) 저장 진단 패널
 * 
 * 사용자가 "저장이 안 됐다"고 할 때 직접 확인 가능한 도구
 * - localStorage에 있는 게임 수
 * - Supabase 동기화 큐에 대기 중인 게임 수
 * - 수동 동기화 버튼
 */
function SaveDiagnosticPanel({ authUser, onSync }) {
  const [info, setInfo] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const refresh = useCallback(() => {
    if (typeof window === "undefined") return;
    
    try {
      // localStorage의 game:* 키 카운트
      const allKeys = Object.keys(localStorage);
      const gameKeys = allKeys.filter(k => k.startsWith("game:"));
      
      // 동기화 큐 상태
      let queueSize = 0;
      let queueDetails = [];
      try {
        const queue = JSON.parse(localStorage.getItem("cashflow:syncQueue") || "[]");
        queueSize = queue.length;
        queueDetails = queue.map(e => ({
          key: e.key,
          attempts: e.attempts,
          lastError: e.lastError,
          enqueuedAt: e.enqueuedAt,
        }));
      } catch {}
      
      // 현재 게임 세션 (진행 중)
      let activeSession = null;
      try {
        const sess = localStorage.getItem("cashflow_game_session");
        if (sess) {
          const parsed = JSON.parse(sess);
          activeSession = {
            turnCount: parsed.turnCount,
            job: parsed.job,
            savedAt: parsed.savedAt,
          };
        }
      } catch {}
      
      setInfo({
        localStorageGames: gameKeys.length,
        gameKeys: gameKeys.slice(0, 10),  // 처음 10개만 표시
        queueSize,
        queueDetails: queueDetails.slice(0, 5),  // 처음 5개만
        activeSession,
        userId: authUser?.id,
        email: authUser?.email,
      });
    } catch (e) {
      console.warn("[SaveDiagnosticPanel] refresh 실패:", e);
    }
  }, [authUser]);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 5000);  // 5초마다 갱신
    return () => clearInterval(interval);
  }, [refresh]);

  // 수동으로 큐 강제 동기화 (사용자가 "지금 당장 동기화" 클릭)
  const handleForceSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      // 큐 항목들 모두 강제 시도
      const queue = JSON.parse(localStorage.getItem("cashflow:syncQueue") || "[]");
      if (queue.length === 0) {
        // 큐가 비어있어도 localStorage의 game:* 키들을 강제로 큐에 넣고 동기화
        const allKeys = Object.keys(localStorage);
        const gameKeys = allKeys.filter(k => k.startsWith("game:"));
        if (gameKeys.length === 0) {
          alert("동기화할 게임이 없습니다.");
          return;
        }
        // localStorage에 있는 모든 게임을 큐에 강제 등록
        const newQueue = gameKeys.map(key => ({
          key,
          payload: localStorage.getItem(key),
          attempts: 0,
          lastTryAt: 0,
          lastError: null,
          enqueuedAt: Date.now(),
        }));
        localStorage.setItem("cashflow:syncQueue", JSON.stringify(newQueue));
        console.log(`[수동 동기화] 📋 ${gameKeys.length}개 게임을 큐에 강제 등록`);
      }
      
      // window.storage가 있으면 직접 시도
      if (window.storage && typeof window.storage.set === "function") {
        const updatedQueue = JSON.parse(localStorage.getItem("cashflow:syncQueue") || "[]");
        let success = 0;
        let failed = 0;
        const remainingQueue = [];
        
        for (const entry of updatedQueue) {
          try {
            const result = await Promise.race([
              window.storage.set(entry.key, entry.payload),
              new Promise((_, reject) => setTimeout(() => reject(new Error("타임아웃")), 10000)),
            ]);
            if (result && !result._localOnly) {
              success++;
            } else {
              failed++;
              remainingQueue.push(entry);
            }
          } catch (e) {
            failed++;
            remainingQueue.push(entry);
          }
        }
        
        localStorage.setItem("cashflow:syncQueue", JSON.stringify(remainingQueue));
        alert(`동기화 결과:\n 성공: ${success}개\n 실패: ${failed}개`);
        refresh();
        if (onSync) onSync();  // 부모 컴포넌트 갱신
      } else {
        alert("저장소가 준비되지 않았습니다. 페이지를 새로고침 후 다시 시도해주세요.");
      }
    } catch (e) {
      alert(`동기화 중 오류: ${e.message}`);
    } finally {
      setSyncing(false);
    }
  };

  if (!info) return null;

  const hasIssue = info.queueSize > 0 || (info.localStorageGames > 0 && info.queueSize === 0);

  return (
    <div style={{
      marginBottom: 16,
      padding: 12,
      background: hasIssue ? "#BC841B10" : "#2E7D6310",
      border: `1px solid ${hasIssue ? "#BC841B40" : "#2E7D6340"}`,
      borderRadius: 10,
      fontSize: 12,
    }}>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        cursor: "pointer",
      }} onClick={() => setExpanded(!expanded)}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 14 }}>{hasIssue ? "" : ""}</span>
          <span style={{ fontWeight: 700, color: "var(--text-1)" }}>
            저장 상태 진단
          </span>
          <span style={{ color: "var(--text-3)", fontSize: 11 }}>
            로컬 {info.localStorageGames}개 · 동기화 대기 {info.queueSize}개
          </span>
        </div>
        <span style={{ color: "var(--text-2)", fontSize: 10 }}>
          {expanded ? "▲ 닫기" : "▼ 자세히"}
        </span>
      </div>

      {expanded && (
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--surface-3)" }}>
          {/* 사용자 정보 */}
          <div style={{ marginBottom: 8, color: "var(--text-3)", fontSize: 11 }}>
             {info.email || "비로그인"}
            {info.userId && <span style={{ color: "var(--text-3b)" }}> ({info.userId.substring(0, 8)}...)</span>}
          </div>

          {/* localStorage 상태 */}
          <div style={{ marginBottom: 10 }}>
            <div style={{ color: "var(--text-1)", fontWeight: 600, marginBottom: 4 }}>
               브라우저 저장 ({info.localStorageGames}개 게임)
            </div>
            {info.localStorageGames === 0 ? (
              <div style={{ color: "#B4574A", fontSize: 11 }}>
                 브라우저에 저장된 게임이 없음
                <br />
                → 게임이 진짜로 저장되지 않은 상태 (완전 손실)
              </div>
            ) : (
              <div style={{ color: "#3F7C61", fontSize: 11 }}>
                 게임 {info.localStorageGames}개가 브라우저에 안전하게 보관됨
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: "pointer", color: "var(--text-3)" }}>키 보기</summary>
                  <div style={{ marginTop: 4, fontFamily: "monospace", fontSize: 10, color: "var(--text-2)" }}>
                    {info.gameKeys.map(k => <div key={k}>{k}</div>)}
                  </div>
                </details>
              </div>
            )}
          </div>

          {/* 동기화 큐 */}
          <div style={{ marginBottom: 10 }}>
            <div style={{ color: "var(--text-1)", fontWeight: 600, marginBottom: 4 }}>
               서버 동기화 대기 ({info.queueSize}개)
            </div>
            {info.queueSize === 0 ? (
              <div style={{ color: "#3F7C61", fontSize: 11 }}>
                 모두 동기화 완료
              </div>
            ) : (
              <div style={{ color: "#BC841B", fontSize: 11 }}>
                 {info.queueSize}개 동기화 대기 중 (백그라운드에서 자동 시도)
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: "pointer", color: "var(--text-3)" }}>상세</summary>
                  <div style={{ marginTop: 4, fontFamily: "monospace", fontSize: 10, color: "var(--text-2)" }}>
                    {info.queueDetails.map((d, i) => (
                      <div key={i}>
                        {d.key.substring(0, 30)}... (시도 {d.attempts}회{d.lastError ? `, 에러: ${d.lastError}` : ""})
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            )}
          </div>

          {/* 현재 진행 중인 게임 */}
          {info.activeSession && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ color: "var(--text-1)", fontWeight: 600, marginBottom: 4 }}>
                 진행 중인 게임
              </div>
              <div style={{ color: "#4A76A0", fontSize: 11 }}>
                {info.activeSession.job} · {info.activeSession.turnCount}턴 진행
              </div>
            </div>
          )}

          {/* 액션 버튼 */}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button
              onClick={refresh}
              style={{
                padding: "6px 12px",
                background: "var(--surface-3)",
                border: "none",
                borderRadius: 6,
                color: "var(--text-1)",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
               새로고침
            </button>
            <button
              onClick={handleForceSync}
              disabled={syncing || info.localStorageGames === 0}
              style={{
                padding: "6px 12px",
                background: syncing ? "var(--text-3b)" : "#3A6EA5",
                border: "none",
                borderRadius: 6,
                color: "#fff",
                fontSize: 11,
                fontWeight: 600,
                cursor: syncing ? "not-allowed" : "pointer",
              }}
            >
              {syncing ? "동기화 중..." : " 지금 동기화"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 📊 내 이력 탭 (Phase B Day 4 — 게임 단위 통합)
 *
 * 변경 사항 (2026-04):
 *  - 기존 debrief_reports 테이블 기반 → window.storage의 game:* 키 기반으로 변경
 *  - 게임 단위로 카드 표시 (각 게임마다 디브리핑 4종 진행/보기 버튼)
 *  - 디브리핑은 한 번만 진행, 진행 후 저장본 표시
 *
 * Props:
 * - authUser: 현재 로그인 사용자
 * - embedded: true면 자체 헤더/외곽 패딩 제거 (다른 탭/카드에 끼워 쓸 때)
 */
// PDF의 6계단 — 저장된 이야기에 계산값이 있으면 그것을, 없으면 지금 게임 기록으로 계산한다.
// (PDF만 계단을 비워 두거나 다른 계단을 고르면 3쪽·5쪽이 앱 화면과 어긋난다)
const resolveFinancialLevel = (g, storyLevel = null) => {
  if (storyLevel?.level) return storyLevel;
  if (g?.financialLevel?.level) return g.financialLevel;
  try {
    const fin = computeFinancialSnapshot(g || {});
    return {
      ...diagnoseFinancialLevel({
        passiveIncome: fin.passiveIncome,
        totalExpense: fin.totalExpense,
        cash: fin.cash,
        assets: Array.isArray(fin.assets) ? fin.assets : [],
        bankLoan: fin.bankLoan,
        jobName: g?.job || "",
      }),
      snapshot: fin,
    };
  } catch {
    return null;
  }
};

export default function MyHistoryTab({ authUser, embedded = false }) {
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 디브리핑 모달: { game, tier: "free"|"detail"|"premium", text, loading, error }
  const [debriefModal, setDebriefModal] = useState(null);
  // 게임 기록 모달: 게임 객체 전체 (턴 로그, 자산, 자금 등 표시용)
  const [recordModal, setRecordModal] = useState(null);
  // 🆕 보안 필터 통계
  const [filteredOutCount, setFilteredOutCount] = useState(0);
  const [legacyAllowedCount, setLegacyAllowedCount] = useState(0);
  // 🆕 localStorage에만 있는 게임 (Supabase 동기화 필요)
  const [localOnlyGames, setLocalOnlyGames] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  // 🆕 진행 중 자동 저장 게임 (영구 저장 안 된 게임)
  const [inProgressGame, setInProgressGame] = useState(null);
  // 🆕 유료 디브리핑 진행 비밀번호 확인 요청
  const [unlockRequest, setUnlockRequest] = useState(null);
  // 같은 세션에서 한 번 확인한 티어는 다시 묻지 않는다
  const unlockedTiersRef = useRef({});

  // 🆕 다회 플레이 성향 궤적 — 저장된 게임의 turnLog에서 즉석 역산 (오래된 순)
  const trajectoryPoints = useMemo(
    () => computeTrajectory(games, { limit: 12 }),
    [games]
  );
  const trajectorySummary = useMemo(
    () => summarizeTrajectory(trajectoryPoints),
    [trajectoryPoints]
  );

  // 서버 제공자 키 확인 — 키가 없으면 첫 디브리핑부터 Claude로 직행 (503 왕복 제거)
  useEffect(() => {
    primeProviderInfo();
  }, []);

  // 언마운트 체크용 ref (React state 업데이트 경고 방지)
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // 안전한 setState 래퍼 — 언마운트 후에도 에러 없음
  const safeSetGames = useCallback((updater) => {
    if (isMountedRef.current) setGames(updater);
  }, []);
  const safeSetDebriefModal = useCallback((updater) => {
    if (isMountedRef.current) setDebriefModal(updater);
  }, []);

  // ── 게임 목록 로드 (안전 모드: 타임아웃 + 에러 격리) ──
  const loadGames = useCallback(async () => {
    if (!authUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");

    // 🛡️ 마스터 안전장치: 30초 후 무조건 setLoading(false)
    // 어떤 이유로든 loadGames가 hang하면 사용자가 영원히 로딩 화면 보지 않도록
    const masterTimeoutId = setTimeout(() => {
      if (isMountedRef.current) {
        console.warn("[MyHistoryTab] ⏰ 마스터 타임아웃 (30초) — setLoading(false) 강제");
        setLoading(false);
        setError("로딩이 너무 오래 걸립니다. 새로고침 또는 재시도 버튼을 눌러주세요.");
      }
    }, 30000);

    // 각 storage 호출마다 새로운 타임아웃 Promise 생성 (15초)
    const makeTimeout = () => new Promise((_, reject) =>
      setTimeout(() => reject(new Error("storage 응답 시간 초과 (15초)")), 15000)
    );

    try {
      if (!window.storage) {
        throw new Error("storage가 준비되지 않았습니다.");
      }

      // 🔧 2026-12-05: 목록을 열 때마다 refreshSession을 기다리던 3초 지연 제거.
      //    storage 계층이 getSession(로컬)으로 userId를 얻고, 만료 시 스스로 갱신한다.
      console.log("[MyHistoryTab] 로드 시작...");
      const gameMap = new Map();

      // ── 1) window.storage에서 game:* 키 조회 (타임아웃 보호) ──
      try {
        const list = await Promise.race([
          window.storage.list("game:"),
          makeTimeout(),
        ]);
        const keys = list?.keys || [];
        console.log("[MyHistoryTab] game:* 키:", keys.length, "개");

        // 키 개수 제한 (너무 많으면 처음 50개만)
        const limitedKeys = keys.slice(0, 50);

        // 병렬 조회 (Promise.all로 최적화)
        const fetchPromises = limitedKeys.map(async (k) => {
          try {
            const r = await Promise.race([
              window.storage.get(k),
              new Promise((_, rej) => setTimeout(() => rej(new Error("get 타임아웃")), 8000)),
            ]);
            if (!r?.value) return null;
            const data = JSON.parse(r.value);

            // debriefData 구조 검증 - 없거나 잘못된 구조면 빈 구조로 보정
            // (이미 저장된 피드백은 최대한 보존)
            if (!data.debriefData || typeof data.debriefData !== "object") {
              data.debriefData = { analysis: null, analysisAt: null, feedback: { free: null, detail: null, premium: null } };
            } else if (!data.debriefData.feedback || typeof data.debriefData.feedback !== "object") {
              // feedback 필드가 없거나 깨져있으면 복구 시도
              // (이전 버그로 최상위에 free/detail/premium이 있는 경우)
              data.debriefData.feedback = {
                free: data.debriefData.free || null,
                detail: data.debriefData.detail || null,
                premium: data.debriefData.premium || null,
              };
            }

            return { key: k, source: "storage", ...data };
          } catch (err) {
            console.warn("[MyHistoryTab] 게임 로드 스킵:", k);
            return null;
          }
        });

        const results = await Promise.all(fetchPromises);
        for (const game of results) {
          if (game) {
            gameMap.set(game.key, game);
            // 🔍 디버그: game:* 로드 시 turnLog 상태
            const tl = Array.isArray(game.turnLog) ? game.turnLog.length : -1;
            const tc = game.turnCount || 0;
            if (tc > 0 && tl !== tc) {
              console.warn(`[MyHistoryTab] ⚠️ ${game.key} turnCount=${tc}인데 turnLog=${tl} (불일치!)`);
            } else if (tc > 0) {
              console.log(`[MyHistoryTab] ✅ ${game.key} turnLog ${tl}개 / turnCount=${tc}`);
            }
          }
        }
      } catch (e) {
        console.warn("[MyHistoryTab] storage 조회 실패 (계속 진행):", e.message);
      }

      // ── 2) localStorage 백업 검색 (안전: 키 개수 제한) ──
      try {
        if (typeof localStorage !== "undefined") {
          const lsKeys = [];
          // 빠르게 game:로 시작하는 키만 수집 (전체 키 순회는 빠름, 값 읽기가 느림)
          for (let i = 0; i < localStorage.length && lsKeys.length < 50; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith("game:") && !gameMap.has(k)) {
              lsKeys.push(k);
            }
          }
          console.log("[MyHistoryTab] localStorage 추가 키:", lsKeys.length, "개");

          for (const k of lsKeys) {
            try {
              const v = localStorage.getItem(k);
              if (!v) continue;
              const data = JSON.parse(v);
              gameMap.set(k, { key: k, source: "localStorage", ...data });
            } catch {}
          }

          // 🛡️ 서버본에는 디브리핑이 없고 로컬 백업에만 있는 경우 → 로컬 디브리핑을 살린다
          //    (서버 행이 로컬본을 덮어써 "디브리핑이 사라진" 것처럼 보이던 문제)
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith("game:") || !gameMap.has(k)) continue;
            try {
              const raw = localStorage.getItem(k);
              if (!raw) continue;
              const local = JSON.parse(raw);
              const localDebrief = local?.debriefData;
              if (!localDebrief) continue;
              const existing = gameMap.get(k);
              const localStory = localDebrief?.story || localDebrief?.feedback?.story || null;
              const serverStory = existing?.debriefData?.story || existing?.debriefData?.feedback?.story || null;
              const hasServerDebrief = !!(existing?.debriefData?.analysis ||
                existing?.debriefData?.feedback?.free ||
                existing?.debriefData?.feedback?.premium);

              // 2026-12-07: 이야기(story)는 서버본 판단에 빠져 있었다.
              //  예전 3티어 시절 무료 요약만 서버에 있는 게임은, 기기에 새로 쓴
              //  이야기가 있어도 서버본이 이겨서 프로필에서 디브리핑이 사라졌다.
              //  → 이야기는 "더 새것"을 고른다.
              if (localStory && (!serverStory ||
                String(localStory.generatedAt || "") > String(serverStory.generatedAt || ""))) {
                gameMap.set(k, {
                  ...existing,
                  debriefData: {
                    ...(existing?.debriefData || {}),
                    ...localDebrief,
                    story: localStory,
                  },
                });
              } else if (!hasServerDebrief && !serverStory) {
                gameMap.set(k, { ...existing, debriefData: localDebrief });
              } else if (localDebrief.analysis && !existing.debriefData?.analysis) {
                gameMap.set(k, {
                  ...existing,
                  debriefData: { ...existing.debriefData, analysis: localDebrief.analysis },
                });
              }
            } catch {}
          }
        }
      } catch (e) {
        console.warn("[MyHistoryTab] localStorage 검색 실패 (계속 진행):", e.message);
      }

      // ── 3) 구버전 debrief:* 데이터 (선택적, 실패해도 무시) ──
      try {
        const debriefList = await Promise.race([
          window.storage.list("debrief:"),
          new Promise((_, rej) => setTimeout(() => rej(new Error("debrief list 타임아웃")), 10000)),
        ]);
        const debriefKeys = (debriefList?.keys || []).slice(0, 30);
        console.log("[MyHistoryTab] debrief:* 키:", debriefKeys.length, "개");

        const debriefPromises = debriefKeys.map(async (k) => {
          try {
            const r = await Promise.race([
              window.storage.get(k),
              new Promise((_, rej) => setTimeout(() => rej(new Error("타임아웃")), 5000)),
            ]);
            if (!r?.value) return null;
            const d = JSON.parse(r.value);
            const ts = d.ts || parseInt(k.split(":")[1]) || Date.now();

            // 기존 구조에서 feedback 재구성
            // 1. 원본 feedbackTier/feedback (legacy 단일 티어)
            // 2. debriefDataExtended (우리가 추가한 확장 필드, 여러 티어 포함)
            const baseFeedback = {
              free: d.feedbackTier === 0 && d.feedback ? { text: d.feedback, generatedAt: d.dateTime } : null,
              detail: d.feedbackTier === 1 && d.feedback ? { text: d.feedback, generatedAt: d.dateTime } : null,
              premium: d.feedbackTier === 2 && d.feedback ? { text: d.feedback, generatedAt: d.dateTime } : null,
            };
            // debriefDataExtended가 있으면 덮어쓰기 (더 최신)
            const mergedFeedback = {
              free: d.debriefDataExtended?.free || baseFeedback.free,
              detail: d.debriefDataExtended?.detail || baseFeedback.detail,
              premium: d.debriefDataExtended?.premium || baseFeedback.premium,
            };

            // 원본 키(k)를 그대로 유지. 저장 시에도 이 키를 씀.
            const turnLogArr = Array.isArray(d.turnLog) ? d.turnLog : [];
            console.log(`[MyHistoryTab] 📂 debrief 로드: ${k} → 턴 ${turnLogArr.length}개 (turns 필드: ${d.turns || 0})`);
            return {
              key: k,
              source: "legacy-debrief",
              ts,
              dateTime: d.dateTime,
              date: d.date,
              time: d.time,
              version: d.version || "캐쉬플로우",
              job: d.job || "(이전 디브리핑)",
              turnCount: d.turnCount || d.turns || turnLogArr.length,
              simText: d.simText || "",
              isLegacyDebrief: true,
              _legacyRaw: d,
              // 🆕 턴 로그 및 최종 스냅샷 복원 (새 디브리핑 저장본에서 사용)
              turnLog: turnLogArr,
              assets: Array.isArray(d.assets) ? d.assets : [],
              cash: d.cash ?? 0,
              totalCF: d.totalCF ?? 0,
              bankLoan: d.bankLoan ?? 0,
              loanInterest: d.loanInterest ?? 0,
              babies: d.babies ?? 0,
              debriefData: {
                analysis: d.analysis || null,
                analysisAt: d.dateTime || null,
                feedback: mergedFeedback, // 올바르게 병합된 구조
              },
            };
          } catch {
            return null;
          }
        });

        const debriefResults = await Promise.all(debriefPromises);
        for (const d of debriefResults) {
          if (d && !gameMap.has(d.key)) gameMap.set(d.key, d);
        }
      } catch (e) {
        console.warn("[MyHistoryTab] debrief 검색 실패 (계속 진행):", e.message);
      }

      const loaded = Array.from(gameMap.values());
      console.log("[MyHistoryTab] 최종 로드:", loaded.length, "개");

      // 최신순 정렬
      loaded.sort((a, b) => {
        const ta = a.ts || new Date(a.dateTime || 0).getTime();
        const tb = b.ts || new Date(b.dateTime || 0).getTime();
        return tb - ta;
      });

      // ── 🔐 영구 저장된 디브리핑 데이터 복원 ──
      // localStorage의 "debrief-永:" 키들에서 피드백 정보 수집
      // 이 데이터는 어떤 일이 있어도 유지되어야 함 (박제)
      const eternalFeedbacks = new Map(); // Map<gameKey, { free, detail, premium }>
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k || !k.startsWith("debrief-永:")) continue;
          try {
            const v = localStorage.getItem(k);
            if (!v) continue;
            const eternal = JSON.parse(v);
            const { gameKey, tier, text, generatedAt } = eternal;
            if (!gameKey || !tier || !text) continue;

            if (!eternalFeedbacks.has(gameKey)) {
              eternalFeedbacks.set(gameKey, {});
            }
            eternalFeedbacks.get(gameKey)[tier] = { text, generatedAt };
          } catch {}
        }
        console.log(`[MyHistoryTab] 🔐 영구 저장 디브리핑 발견 (localStorage):`, eternalFeedbacks.size, "개 게임");
      } catch (e) {
        console.warn("[MyHistoryTab] 영구 저장 검색 실패:", e);
      }

      // ── 🔐 IndexedDB 영구 저장 조회 (Supabase가 건드릴 수 없음) ──
      // localStorage가 비어있어도 IndexedDB에는 살아있을 수 있음 (최종 보루)
      const eternalFeedbacksIDB = new Map(); // gameInfo 포함 버전
      try {
        const allIDB = await getAllEternalDebriefs();
        for (const d of allIDB) {
          const { gameKey, tier, text, generatedAt, gameInfo } = d;
          if (!gameKey || !tier || !text) continue;

          if (!eternalFeedbacks.has(gameKey)) {
            eternalFeedbacks.set(gameKey, {});
          }
          // IndexedDB 값이 localStorage에 없었으면 우선 적용
          if (!eternalFeedbacks.get(gameKey)[tier]) {
            eternalFeedbacks.get(gameKey)[tier] = { text, generatedAt };
          }
          // gameInfo도 저장 (복원용)
          if (!eternalFeedbacksIDB.has(gameKey)) {
            eternalFeedbacksIDB.set(gameKey, gameInfo || {});
          }
        }
        console.log(`[MyHistoryTab] 🔐 IndexedDB 영구 저장 발견:`, allIDB.length, "개 디브리핑");
      } catch (e) {
        console.warn("[MyHistoryTab] IndexedDB 조회 실패:", e);
      }

      // ⚠️ 3중 방어 병합 로직
      // 우선순위: 영구 저장(debrief-永) > 메모리 > storage > 기본값 null
      const preserved = loaded.slice(0, 50).map(newGame => {
        const existing = games.find(g => g.key === newGame.key);
        const eternalFb = eternalFeedbacks.get(newGame.key) || {};

        const newFb = newGame.debriefData?.feedback || {};
        const oldFb = existing?.debriefData?.feedback || {};

        // 영구 저장본이 최우선 (한번 저장된 것은 절대 잃지 않음)
        const mergedFb = {
          free: eternalFb.free || newFb.free || oldFb.free || null,
          detail: eternalFb.detail || newFb.detail || oldFb.detail || null,
          premium: eternalFb.premium || newFb.premium || oldFb.premium || null,
        };

        return {
          ...newGame,
          debriefData: {
            ...(newGame.debriefData || {}),
            feedback: mergedFb,
          },
        };
      });

      // ⚠️ 영구 저장본만 있고 게임 데이터가 없는 경우도 복원
      // (ex: storage 실패로 게임은 사라졌지만 디브리핑은 살아있는 경우)
      const loadedKeys = new Set(preserved.map(g => g.key));
      for (const [gameKey, fb] of eternalFeedbacks.entries()) {
        if (loadedKeys.has(gameKey)) continue;

        // 영구 저장에서 게임 정보 뽑아서 가상 게임 객체 생성
        try {
          let gameInfo = {};
          let generatedAt = null;

          // 우선 localStorage에서 gameInfo 시도
          const firstTier = Object.keys(fb)[0];
          const firstTierKey = `debrief-永:${gameKey}:${firstTier}`;
          try {
            const firstTierRaw = localStorage.getItem(firstTierKey);
            if (firstTierRaw) {
              const parsed = JSON.parse(firstTierRaw);
              gameInfo = parsed.gameInfo || {};
              generatedAt = parsed.generatedAt;
            }
          } catch {}

          // localStorage에 없으면 IndexedDB의 gameInfo 사용
          if (!gameInfo || Object.keys(gameInfo).length === 0) {
            gameInfo = eternalFeedbacksIDB.get(gameKey) || {};
          }

          // 생성 시간 추출
          if (!generatedAt) {
            generatedAt = fb.free?.generatedAt || fb.detail?.generatedAt || fb.premium?.generatedAt;
          }

          preserved.push({
            key: gameKey,
            source: "eternal-only",
            ts: generatedAt ? new Date(generatedAt).getTime() : Date.now(),
            dateTime: gameInfo.dateTime,
            date: gameInfo.date,
            version: gameInfo.version || "캐쉬플로우",
            job: gameInfo.job || "(복원된 디브리핑)",
            turnCount: gameInfo.turnCount || 0,
            isEternalOnly: true,
            debriefData: {
              analysis: null,
              analysisAt: null,
              feedback: {
                free: fb.free || null,
                detail: fb.detail || null,
                premium: fb.premium || null,
              },
            },
          });
          console.log(`[MyHistoryTab] 🔐 영구 저장에서 게임 복원: ${gameKey}`);
        } catch {}
      }

      // 다시 정렬 (복원된 게임도 시간순)
      preserved.sort((a, b) => {
        const ta = a.ts || new Date(a.dateTime || 0).getTime();
        const tb = b.ts || new Date(b.dateTime || 0).getTime();
        return tb - ta;
      });

      // 🆕 🔒 보안 필터: 본인의 데이터만 허용
      // 3단계 검증 (storage layer나 RLS에서 누수가 있어도 클라이언트에서 한 번 더 필터):
      //   1순위: g.user_id === authUser.id (payload에 명시적 심어진 보안 필드)
      //   2순위: g.saveLog.savedByUserId === authUser.id (저장 로그 기반)
      //   3순위: g.playerId === authUser.id (플레이어 ID 기반, 과거 저장 형식)
      //   4순위: 위 필드가 하나도 없는 완전 레거시 데이터는 허용 (기존 데이터 보호)
      //   그 외(다른 사람이 저장한 게 명확한 것)는 제외
      const myUserId = authUser?.id ? String(authUser.id) : null;
      const beforeFilter = preserved.length;
      let filteredOut = 0;
      let legacyAllowed = 0;
      const filtered = myUserId
        ? preserved.filter(g => {
            // 1순위: 최상위 user_id (새로 저장되는 데이터)
            const directUid = g.user_id ? String(g.user_id) : null;
            if (directUid) {
              const match = directUid === myUserId;
              if (!match) filteredOut++;
              return match;
            }
            // 2순위: saveLog
            const savedByUid = g.saveLog?.savedByUserId ? String(g.saveLog.savedByUserId) : null;
            if (savedByUid) {
              const match = savedByUid === myUserId;
              if (!match) filteredOut++;
              return match;
            }
            // 3순위: playerId (과거 방식, solo/user id 로 저장되었을 수 있음)
            const playerUid = g.playerId && g.playerId !== "solo" ? String(g.playerId) : null;
            if (playerUid) {
              const match = playerUid === myUserId;
              if (!match) filteredOut++;
              return match;
            }
            // 4순위: 완전 레거시 (어떤 식별자도 없음)
            // 🆕 다른 아이디 노출 방지: 레거시 게임은 닉네임이 일치하거나, 매우 오래된 경우만 허용
            // 단, "본인 닉네임"이 명확히 일치하면 본인 것으로 판정 (이메일/userId가 없던 시절 데이터)
            const myNickname = authUser?.user_metadata?.nickname || null;
            const myEmailUser = authUser?.email ? authUser.email.split("@")[0] : null;
            const gamePlayerName = g.playerName || g.payload?.playerName || null;
            
            // 닉네임이 명확히 일치하면 본인 것
            if (gamePlayerName && (
              gamePlayerName === myNickname ||
              gamePlayerName === myEmailUser
            )) {
              legacyAllowed++;
              console.log(`[MyHistoryTab] ℹ️ 레거시 게임 허용 (닉네임 일치): ${g.key} (${gamePlayerName})`);
              return true;
            }
            
            // 닉네임도 없거나 다르면 → 다른 사용자 게임일 가능성 → 차단
            // 🚨 이전엔 무조건 허용했지만, 다른 아이디 노출 방지를 위해 차단
            filteredOut++;
            console.warn(`[MyHistoryTab] 🚫 레거시 게임 차단 (식별자/닉네임 불일치): ${g.key} (playerName=${gamePlayerName}, my=${myNickname}/${myEmailUser})`);
            return false;
          })
        : preserved;
      if (filteredOut > 0) {
        console.warn(`[MyHistoryTab] 🔒 보안 필터: 다른 사용자 게임 ${filteredOut}건 제외 (${beforeFilter} → ${filtered.length})`);
      }
      if (legacyAllowed > 0) {
        console.warn(`[MyHistoryTab] ℹ️ 식별자 없는 레거시 게임 ${legacyAllowed}건 허용됨 (본인 것인지 확인 필요)`);
      }
      setFilteredOutCount(filteredOut);
      setLegacyAllowedCount(legacyAllowed);

      safeSetGames(dedupeGameRecords(filtered));

      // 🆕 localStorage에만 저장되고 Supabase에 없는 게임 감지
      // 현재 로드된 filtered에 있는 키들을 제외하고, localStorage에만 있는 본인 게임 찾기
      try {
        if (typeof localStorage !== "undefined" && myUserId) {
          const loadedKeys = new Set(filtered.map(g => g.key));
          const localOnly = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.startsWith("game:")) continue;
            if (loadedKeys.has(k)) continue;  // 이미 Supabase에 있음
            try {
              const v = localStorage.getItem(k);
              if (!v) continue;
              const d = JSON.parse(v);
              // 본인 것인지 확인 (user_id 또는 saveLog)
              const uid = d.user_id || d.saveLog?.savedByUserId || null;
              if (uid && String(uid) === myUserId) {
                localOnly.push({ key: k, payload: v, data: d });
              }
            } catch {}
          }
          if (localOnly.length > 0) {
            console.warn(`[MyHistoryTab] 🔄 localStorage에만 저장된 본인 게임 ${localOnly.length}건 감지 (Supabase 동기화 필요)`);
          }
          setLocalOnlyGames(localOnly);
        }
      } catch (e) {
        console.warn("[MyHistoryTab] localOnly 감지 실패:", e);
      }

      // 🆕 진행 중 자동 저장 게임 조회 (gameSession 모듈 — CashflowCoachingSim과 동일한 저장소)
      // 사용자가 "💾 게임 저장"을 누르지 않은 게임도 여기서 보임
      try {
        if (myUserId) {
          const session = await Promise.race([
            loadGameSession(myUserId),
            new Promise((_, rej) => setTimeout(() => rej(new Error("session timeout")), 5000)),
          ]).catch(() => null);

          const state = session?.game_state;
          const turnLogLen = Array.isArray(state?.turnLog) ? state.turnLog.length : 0;
          if (state && turnLogLen > 0) {
            console.log(`[MyHistoryTab] 🎮 진행 중 게임 발견: ${turnLogLen}턴 (job=${state.job || "-"})`);
            setInProgressGame({
              turnCount: turnLogLen,
              job: state.job || "-",
              version: state.version || "캐쉬플로우",
              cash: state.cash,
              totalCF: state.totalCF,
              updatedAt: session.updated_at || session.savedAt || null,
              raw: state,
            });
          } else {
            setInProgressGame(null);
          }
        }
      } catch (e) {
        console.warn("[MyHistoryTab] 진행 중 게임 조회 실패:", e);
        setInProgressGame(null);
      }
    } catch (e) {
      console.error("[MyHistoryTab] 게임 이력 조회 실패:", e);
      setError(e.message || "게임 이력을 불러올 수 없습니다.");
    } finally {
      clearTimeout(masterTimeoutId); // 마스터 타임아웃 해제
      setLoading(false);
    }
  }, [authUser]);

  // ⚡ 동기 함수: 영구 저장된 디브리핑만 즉시 로드 (네트워크 없음)
  // 로그아웃/재로그인 등 어떤 상황에서도 저장본이 바로 보이도록
  const loadEternalFeedbacksAsGames = () => {
    if (typeof localStorage === "undefined") return [];
    const feedbackMap = new Map(); // Map<gameKey, { free, detail, premium, gameInfo }>

    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("debrief-永:")) continue;
      try {
        const v = localStorage.getItem(k);
        if (!v) continue;
        const eternal = JSON.parse(v);
        const { gameKey, tier, text, generatedAt, gameInfo } = eternal;
        if (!gameKey || !tier || !text) continue;

        if (!feedbackMap.has(gameKey)) {
          feedbackMap.set(gameKey, { feedback: {}, gameInfo: gameInfo || {} });
        }
        const entry = feedbackMap.get(gameKey);
        entry.feedback[tier] = { text, generatedAt };
        // gameInfo는 모든 티어에 같이 저장되어 있으므로 덮어써도 OK
        if (gameInfo) entry.gameInfo = gameInfo;
      } catch {}
    }

    // game 객체 배열로 변환
    const result = [];
    for (const [gameKey, { feedback, gameInfo }] of feedbackMap.entries()) {
      // 원본 게임 데이터가 localStorage에 있으면 그걸 기반으로, 없으면 gameInfo 기반
      let baseGame;
      try {
        const raw = localStorage.getItem(gameKey);
        if (raw) {
          baseGame = JSON.parse(raw);
        }
      } catch {}

      if (baseGame) {
        // 원본 있음 → 피드백만 병합
        result.push({
          key: gameKey,
          source: "eternal-enhanced",
          ...baseGame,
          debriefData: {
            ...(baseGame.debriefData || {}),
            feedback: {
              free: feedback.free || baseGame.debriefData?.feedback?.free || null,
              detail: feedback.detail || baseGame.debriefData?.feedback?.detail || null,
              premium: feedback.premium || baseGame.debriefData?.feedback?.premium || null,
            },
          },
        });
      } else {
        // 원본 없음 → gameInfo 기반 가상 게임
        const generatedAt = feedback.free?.generatedAt || feedback.detail?.generatedAt || feedback.premium?.generatedAt;
        result.push({
          key: gameKey,
          source: "eternal-only",
          ts: generatedAt ? new Date(generatedAt).getTime() : Date.now(),
          dateTime: gameInfo.dateTime,
          date: gameInfo.date,
          version: gameInfo.version || "캐쉬플로우",
          job: gameInfo.job || "(보존된 디브리핑)",
          turnCount: gameInfo.turnCount || 0,
          isEternalOnly: true,
          debriefData: {
            analysis: null,
            analysisAt: null,
            feedback: {
              free: feedback.free || null,
              detail: feedback.detail || null,
              premium: feedback.premium || null,
            },
          },
        });
      }
    }

    // 최신순 정렬
    result.sort((a, b) => {
      const ta = a.ts || new Date(a.dateTime || 0).getTime();
      const tb = b.ts || new Date(b.dateTime || 0).getTime();
      return tb - ta;
    });

    return result;
  };

  // 컴포넌트 마운트 시 영구 저장 디브리핑 먼저 즉시 표시 (로그인 여부 무관)
  // → 로그인 지연 시에도 저장본이 먼저 보임
  useEffect(() => {
    try {
      const eternalGames = loadEternalFeedbacksAsGames();
      if (eternalGames.length > 0) {
        console.log(`[MyHistoryTab] 🔐 마운트 시 영구 저장본 즉시 표시:`, eternalGames.length, "개");
        if (isMountedRef.current) {
          // 같은 판이 자동저장·"게임 저장"으로 2건씩 있어도 한 건으로 보여 준다
          setGames(dedupeGameRecords(eternalGames));
          setLoading(false); // 즉시 표시
        }
      }
    } catch (e) {
      console.warn("[MyHistoryTab] 마운트 시 영구 저장 로드 실패:", e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // 마운트 시 1회만

  // 컴포넌트 마운트 시 1회 로드 (탭 전환마다 재로드 방지)
  useEffect(() => {
    loadGames();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id]); // authUser가 바뀔 때만 (로그아웃/재로그인 시)

  // ── 브라우저 탭 복귀 시 자동 복구 (보수적: 정말 필요할 때만) ──
  // 사용자가 다른 브라우저 갔다 와도 화면이 그대로 유지되어야 함
  // 자동 재로드는 사용자 경험을 해침 → 다음 두 경우에만 동작:
  //   1. 디브리핑 진행 중이었으면 백그라운드 결과 확인 (이건 필요)
  //   2. 그 외에는 화면 그대로 유지 (loadGames 자동 재호출 X)
  useEffect(() => {
    const handleVisibilityChange = async () => {
      // 탭이 다시 활성화되었을 때
      if (document.visibilityState === "visible") {
        console.log("[MyHistoryTab] 탭 복귀 감지 (자동 재로드 안 함)");

        // 디브리핑 진행 중이었다면 → storage에서 최신 결과 확인
        // (탭이 백그라운드에서도 fetch는 완료되고 storage에 저장되었을 수 있음)
        if (debriefModal?.loading && debriefModal?.game?.key) {
          console.log("[MyHistoryTab] 디브리핑 로딩 중 탭 복귀 → storage 재확인");
          try {
            const r = await window.storage.get(debriefModal.game.key);
            if (r?.value) {
              const updated = JSON.parse(r.value);
              const dd = updated?.debriefData || {};
              // 2026-12-07: 단일 스토리형 — 이야기(story)도 복귀 시 확인한다
              const savedStory = dd.story || dd.feedback?.story || null;
              const savedFeedback = updated?.debriefData?.feedback?.[debriefModal.tier]
                || updated?.debriefDataExtended?.[debriefModal.tier];
              if (savedStory?.text && isMountedRef.current) {
                console.log("[MyHistoryTab] 백그라운드에서 완성된 이야기 발견");
                safeSetDebriefModal(prev => prev ? {
                  ...prev,
                  story: savedStory,
                  loading: false,
                  error: null,
                } : null);
                safeSetGames(prev => prev.map(g =>
                  g.key === debriefModal.game.key
                    ? { ...g, ...updated, key: g.key, debriefData: dd }
                    : g
                ));
              } else if (savedFeedback?.text && isMountedRef.current) {
                // 백그라운드에서 저장된 결과 발견 → 모달 업데이트
                console.log("[MyHistoryTab] 백그라운드 저장 결과 발견");
                safeSetDebriefModal(prev => prev ? {
                  ...prev,
                  text: savedFeedback.text,
                  generatedAt: savedFeedback.generatedAt,
                  loading: false,
                  savedReplay: false,
                } : null);
                // 목록도 갱신
                safeSetGames(prev => prev.map(g =>
                  g.key === debriefModal.game.key
                    ? { ...g, ...updated, key: g.key }
                    : g
                ));
              }
            }
          } catch (e) {
            console.warn("[MyHistoryTab] 복귀 시 storage 확인 실패:", e);
          }
        }
      }
    };

    // 🚫 focus 핸들러 제거 (자동 재로드 방지)
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [debriefModal, safeSetDebriefModal, safeSetGames]);

  const formatDate = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  // ── 게임 데이터 업데이트 (디브리핑 결과 저장) ──
  // ⚠️ 이 함수의 목적: 한 번 저장된 디브리핑은 절대로 유실되지 않도록 보장
  // 전략: 3중 저장 (메모리 + localStorage + window.storage) + 검증
  const updateGameDebrief = async (gameKey, tier, feedbackText, fullAnalysis = null, story = null) => {
    try {
      const game = games.find(g => g.key === gameKey);
      if (!game) {
        console.error("[updateGameDebrief] 게임 못 찾음:", gameKey);
        return;
      }
      const debriefData = game.debriefData || {
        analysis: null,
        analysisAt: null,
        feedback: { free: null, detail: null, premium: null },
      };

      // 🆕 디브리핑 저장자 로그
      const debriefSaveLog = {
        savedByUserId: authUser?.id || null,
        savedByEmail: authUser?.email || null,
        savedByNickname: authUser?.user_metadata?.nickname || null,
        savedAt: new Date().toISOString(),
        tier,
        isAdmin: false,  // MyHistoryTab은 본인 수행
      };
      console.log("[updateGameDebrief] 📝 저장자 로그:", debriefSaveLog);

      const updatedFeedback = { ...debriefData.feedback };
      updatedFeedback[tier] = {
        text: feedbackText,
        generatedAt: new Date().toISOString(),
        saveLog: debriefSaveLog, // 디브리핑 별 저장 로그
      };
      // 🆕 풀 analysis가 새로 생성됐으면 업데이트, 아니면 기존 값 유지
      // 단일 스토리형: 예전 '총평(analysis)'은 더 이상 쓰지 않는다
      const analysisToSave = tier === "story" ? null : (fullAnalysis || debriefData.analysis);
      const updatedGame = {
        ...game,
        debriefData: {
          ...debriefData,
          analysis: analysisToSave,
          analysisAt: tier === "story" ? null : (fullAnalysis ? new Date().toISOString() : debriefData.analysisAt),
          ...(story ? { story } : {}),
          feedback: updatedFeedback,
          // 🆕 디브리핑 수정 이력 누적
          editHistory: [
            ...(debriefData.editHistory || []),
            { ...debriefSaveLog, action: `debrief_${tier}` },
          ].slice(-50),  // 최근 50개만 유지
        },
      };

      // 저장할 payload 구성
      const { key: _ignore, source: _s, _legacyRaw, ...basePayload } = updatedGame;

      let finalPayload;
      if (game.isLegacyDebrief && _legacyRaw) {
        // 레거시 debrief:* 키: 원본 구조 유지 + 새 feedback은 debriefDataExtended에 누적
        finalPayload = {
          ..._legacyRaw,
          debriefDataExtended: updatedFeedback,
          // 🆕 풀 analysis도 레거시에 저장
          ...(analysisToSave && { analysis: analysisToSave }),
          ...(tier === "free"    && { feedbackTier: 0, feedback: feedbackText }),
          ...(tier === "story"   && { feedbackTier: 2, feedback: feedbackText }),
        };
      } else {
        finalPayload = basePayload;
      }

      const payloadStr = JSON.stringify(finalPayload);

      // ─── 🛡️ 1차 저장: localStorage (절대 안 사라짐, 로그아웃 후에도 유지) ───
      // 별도 namespace를 쓰지 않고 원본 키 그대로 (호환성)
      let localSaved = false;
      try {
        localStorage.setItem(gameKey, payloadStr);
        localSaved = true;
        console.log(`[updateGameDebrief] ✅ localStorage 저장 성공: ${gameKey} (${tier})`);
      } catch (e) {
        console.error("[updateGameDebrief] localStorage 저장 실패:", e);
      }

      // ─── 🛡️ 2차 저장: "박제용" 별도 키 (절대 손실 방지) ───
      // 이 키는 어떤 경우에도 건드리지 않음. 복구 전용.
      const gameInfo = {
        version: game.version,
        job: game.job,
        turnCount: game.turnCount,
        date: game.date,
        dateTime: game.dateTime,
      };
      try {
        const eternalKey = `debrief-永:${gameKey}:${tier}`;
        localStorage.setItem(eternalKey, JSON.stringify({
          gameKey,
          tier,
          text: feedbackText,
          generatedAt: updatedFeedback[tier].generatedAt,
          gameInfo,
        }));
        console.log(`[updateGameDebrief] ✅ 영구 저장 성공: ${eternalKey}`);
      } catch (e) {
        console.warn("[updateGameDebrief] 영구 저장 실패 (무시 가능):", e);
      }

      // ─── 🔐 2.5차 저장: IndexedDB (Supabase도 건드릴 수 없는 완전 박제) ───
      try {
        await saveEternalDebrief(gameKey, tier, feedbackText, gameInfo);
      } catch (e) {
        console.warn("[updateGameDebrief] IndexedDB 저장 실패 (무시 가능):", e);
      }

      // ─── 🛡️ 3차 저장: window.storage (Supabase) - 타임아웃 + 실패 허용 ───
      try {
        const storagePromise = window.storage.set(gameKey, payloadStr);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("storage 저장 타임아웃 (10초)")), 10000)
        );
        const result = await Promise.race([storagePromise, timeoutPromise]);
        if (result) {
          console.log(`[updateGameDebrief] ✅ window.storage 저장 성공: ${gameKey}`);
        } else {
          console.warn(`[updateGameDebrief] ⚠️ window.storage null 반환 (localStorage에는 저장됨)`);
        }
      } catch (e) {
        console.warn(`[updateGameDebrief] ⚠️ window.storage 저장 실패 (localStorage에는 저장됨):`, e.message);
        // localStorage에는 저장됐으므로 에러 throw 안 함
      }

      // 최소 localStorage 저장은 성공해야 함
      if (!localSaved) {
        throw new Error("모든 저장소에 접근 불가. 브라우저 설정을 확인하세요.");
      }

      // 메모리 상태 갱신
      safeSetGames(prev => prev.map(g => g.key === gameKey ? updatedGame : g));
      return updatedGame;
    } catch (e) {
      console.error("디브리핑 저장 실패:", e);
      throw e;
    }
  };

  // ── 디브리핑 진행/보기 — 단일 스토리형 (2026-12-06 개편) ──
  //   무료·상세·프리미엄을 나누지 않는다. 저장된 이야기가 있으면 바로 보여 주고,
  //   없으면 4자리 역순 비밀번호를 확인한 뒤 이야기 한 편을 새로 쓴다.
  const handleDebrief = async (game) => {
    const currentGame = games.find(g => g.key === game.key) || game;
    const stored = currentGame.debriefData?.story
      || currentGame.debriefData?.feedback?.story
      || null;

    if (stored?.text) {
      safeSetDebriefModal({
        game: currentGame,
        story: stored,
        loading: false,
        error: null,
      });
      return;
    }

    if (!unlockedTiersRef.current.story) {
      setUnlockRequest({
        game: currentGame,
        tier: "story",
        meta: {
          name: "디브리핑",
          desc: "게임이 기억한 시간·자산·현금흐름을 읽어,\n부자 아빠의 목소리로 이야기 한 편을 씁니다.\n\n한 번 쓰면 영구 저장되어 다시 호출하지 않습니다.",
        },
      });
      return;
    }

    safeSetDebriefModal({ game: currentGame, story: null, loading: true, error: null });

    try {
      const turnLog = currentGame.turnLog || [];
      const results = (currentGame.gameResults && currentGame.gameResults.length > 0)
        ? currentGame.gameResults
        : turnLog.map(t => ({
            turn: t.turn,
            cell: { type: t.cellType, label: t.cellType },
            dealType: t.dealType,
            card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
            splitApplied: t.splitApplied,
            time: t.time ?? null,
            dice: [0], total: 0, pos: 0,
          }));

      if (results.length === 0 && !(currentGame.simText && currentGame.simText.length > 50)) {
        throw new Error("이 게임은 턴 기록이 저장되지 않아 디브리핑을 쓸 수 없습니다. 새 게임을 저장한 뒤 다시 시도해 주세요.");
      }

      const turns = currentGame.turnCount || currentGame.turns || turnLog.length || 0;
      const simText = currentGame.simText || buildPromptText(results, currentGame.version, turns);

      const story = await generateUnifiedDebrief({
        version: currentGame.version,
        turns,
        simText,
        results,
        turnLog,
        gameSnapshot: currentGame,
        startAge: DEBRIEF_START_AGE,
      });

      const updated = await updateGameDebrief(currentGame.key, "story", story.text, null, story);
      safeSetDebriefModal({
        game: updated || currentGame,
        story,
        loading: false,
        error: null,
      });
    } catch (e) {
      console.error("[MyHistoryTab] 디브리핑 실패:", e);
      safeSetDebriefModal({
        game: currentGame,
        story: null,
        loading: false,
        error: e.message || "디브리핑을 쓰지 못했습니다.",
      });
    }
  };

  // ── 다른 화면에서 완성된 디브리핑을 "확인"으로열기 / 목록 갱신 (2026-12-07) ──
  //   ① cf:open-debrief  : 완료 안내 창의 확인 → 이 게임의 디브리핑을 바로 연다
  //   ② cf:debrief-saved : 백그라운드에서 이야기가 저장됨 → 목록을 다시 읽어
  //                        버튼이 '다시 보기'로 바뀌게 한다
  useEffect(() => {
    const openFromKey = (key) => {
      if (!key) return;
      const found = (games || []).find(g => g.key === key)
        || (() => {
          // 아직 목록에 없으면(목록 로딩 중·다른 기기 저장) localStorage에서 바로 읽는다
          try {
            const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
            if (!raw) return null;
            return { key, ...JSON.parse(raw) };
          } catch { return null; }
        })();
      if (found) {
        handleDebrief(found);
      } else {
        // 게임 행을 아직 못 찾았으면 목록을 새로 읽고, 그 뒤에 다시 시도한다
        loadGames();
        setTimeout(() => {
          try {
            const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
            if (raw) handleDebrief({ key, ...JSON.parse(raw) });
          } catch { /* ignore */ }
        }, 1200);
      }
    };

    let reloadTimer = null;
    const onSaved = () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => { try { loadGames(); } catch { /* ignore */ } }, 400);
    };
    const onOpen = (e) => openFromKey(e?.detail?.key);

    window.addEventListener("cf:open-debrief", onOpen);
    window.addEventListener("cf:debrief-saved", onSaved);
    return () => {
      window.removeEventListener("cf:open-debrief", onOpen);
      window.removeEventListener("cf:debrief-saved", onSaved);
      clearTimeout(reloadTimer);
    };
    // handleDebrief는 매 렌더 새로 만들어지지만 games만 바뀌면 충분하다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, loadGames]);

  // ─────────────────────────────────────────────────────────────
  // react-pdf 렌더는 메인 스레드를 잡기 때문에,
  //   1) 무거운 렌더러를 클릭 시점에 동적 import로 불러오고
  //   2) "생성 중" 표시가 먼저 그려지도록 프레임 양보 후 생성한다.
  const [pdfLoading, setPdfLoading] = useState(null); // 다운로드 중인 game.key 저장

  const handleDownloadStorybookPDF = async (game) => {
    if (pdfLoading) return;
    setPdfLoading(game.key);
    try {
      // 로딩 표시가 화면에 먼저 그려지도록 한 프레임·짧은 지연을 양보
      await new Promise((resolve) => {
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 16);
      });
      await new Promise((resolve) => setTimeout(resolve, 80));

      const [{ adaptGameToStorybook }, { downloadStorybookPDF }] = await Promise.all([
        import("./pdf/debriefDataAdapter"),
        import("./pdf/DebriefStorybookPDF"),
      ]);

      // 단일 스토리형: 저장된 이야기를 PDF의 '코칭' 장으로 싣는다 (없으면 기존 값 유지)
      const savedStory = game.debriefData?.story || game.debriefData?.feedback?.story || null;
      const storybookData = adaptGameToStorybook({
        ...game,
        coaching: savedStory?.text ? { text: savedStory.text, label: "디브리핑" } : game.coaching,
        persona: savedStory?.persona || game.persona || null,
        financialLevel: resolveFinancialLevel(game, savedStory?.level || game.financialLevel || null),
      });
      await downloadStorybookPDF(storybookData, {
        coachingUrl: "https://cashflow-coach.vercel.app",
        nextGameUrl: "https://cashflow-coach.vercel.app",
      });
      console.log(`[MyHistoryTab] 스토리북 PDF 생성 완료: ${game.key}`);
    } catch (e) {
      console.error("[MyHistoryTab] 스토리북 PDF 생성 실패:", e);
      alert("PDF 생성에 실패했습니다.\n잠시 후 다시 시도해주세요.");
    } finally {
      setPdfLoading(null);
    }
  };

  // 디브리핑은 하나다 (2026-12-06) — 티어 선택 없이 이야기 한 편
  const TIER_META = [
    { key: "story", icon: "📖", label: "디브리핑", price: "무료", color: "#8C6412" },
  ];

  return (
    <div style={embedded
      ? { width: "100%" }
      : { maxWidth: 560, margin: "0 auto", padding: "20px 16px" }
    }>
      {!embedded && (
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 20, fontWeight: 900, color: "var(--text-1)", margin: "0 0 4px 0" }}>
             내 이력
          </h2>
          <p style={{ fontSize: 12, color: "var(--text-2)", margin: 0 }}>
            저장한 게임과 디브리핑 기록입니다
          </p>
        </div>
      )}

      {/* (2025-05) 저장 진단 패널 - 데이터 손실 디버깅용 */}
      <SaveDiagnosticPanel authUser={authUser} onSync={() => loadGames()} />

      {loading && (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-2)", fontSize: 13 }}>
          <div style={{ marginBottom: 12 }}> 불러오는 중...</div>
          <div style={{ fontSize: 10, color: "var(--text-3b)" }}>
            5초 이상 걸리면 자동으로 중단됩니다
          </div>
        </div>
      )}

      {error && (
        <div style={{
          padding: 14, borderRadius: 10, background: "#9E443630",
          border: "1px solid #AD342750", color: "#B4574A", fontSize: 12,
        }}>
          <div style={{ marginBottom: 10 }}><Doodle name="cross" size={13} /> {error}</div>
          <button
            onClick={loadGames}
            style={{
              padding: "6px 12px", borderRadius: 6, border: "1px solid #B4574A60",
              background: "#9E443650", color: "#B4574A",
              cursor: "pointer", fontSize: 11, fontWeight: 700,
            }}
          ><Doodle name="refresh" size={13} /> 다시 시도</button>
        </div>
      )}

      {/* (games가 0이어도) localStorage-only 게임 동기화 배너 */}
      {!loading && !error && localOnlyGames.length > 0 && games.length === 0 && (
        <div style={{
          padding: "14px 16px", borderRadius: 8, marginBottom: 12,
          background: "#C0392B15", border: "1px solid #C0392B40",
          fontSize: 11, color: "#B4574A",
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
             서버 저장 실패한 게임 <strong>{localOnlyGames.length}건</strong> 감지
          </div>
          <div style={{ marginBottom: 8, color: "#8C6412", lineHeight: 1.5 }}>
            브라우저에는 저장되었으나 Supabase 서버 업로드에 실패했습니다.<br/>
            아래 버튼으로 재시도하세요.
          </div>
          <div style={{ fontSize: 10, color: "var(--text-2)", marginBottom: 10, paddingLeft: 8, borderLeft: "2px solid #C0392B30" }}>
            {localOnlyGames.slice(0, 5).map((g, i) => (
              <div key={i}>
                · {g.data.version || "캐쉬플로우"} · {g.data.job || "-"} · {(g.data.turnLog || []).length}턴
                {g.data.dateTime ? ` · ${new Date(g.data.dateTime).toLocaleString("ko-KR")}` : ""}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              onClick={async () => {
                if (!window.confirm(`${localOnlyGames.length}건의 게임을 Supabase 서버에 업로드합니다.\n건당 최대 30초 소요될 수 있습니다. 진행하시겠습니까?`)) return;
                setSyncing(true);
                setSyncResult(null);
                const result = { success: 0, failed: 0, errors: [] };
                try {
                  const sb = typeof window !== "undefined" ? supabase : null;
                    if (sb && sb.auth?.refreshSession) {
                    await Promise.race([
                      sb.auth.refreshSession(),
                      new Promise((_, rej) => setTimeout(() => rej(new Error("refresh timeout")), 5000)),
                    ]).catch(() => {});
                  }
                } catch {}
                for (const g of localOnlyGames) {
                  try {
                    if (!window.storage || typeof window.storage.set !== "function") {
                      result.failed++;
                      result.errors.push({ key: g.key, error: "window.storage 사용 불가" });
                      continue;
                    }
                    const timeoutPromise = new Promise((_, rej) =>
                      setTimeout(() => rej(new Error("타임아웃 (30초)")), 30000)
                    );
                    const res = await Promise.race([
                      window.storage.set(g.key, g.payload),
                      timeoutPromise,
                    ]);
                    if (res) { result.success++; }
                    else { result.failed++; result.errors.push({ key: g.key, error: "저장 응답 없음" }); }
                  } catch (e) {
                    result.failed++;
                    result.errors.push({ key: g.key, error: e.message });
                  }
                }
                setSyncResult(result);
                setSyncing(false);
                if (result.success > 0) setTimeout(() => loadGames?.(), 1500);
              }}
              disabled={syncing}
              style={{
                padding: "10px 16px", borderRadius: 6, border: "none",
                background: syncing ? "var(--surface-3)" : "#C0392B",
                color: syncing ? "var(--text-2)" : "#fff",
                fontSize: 12, fontWeight: 700, cursor: syncing ? "not-allowed" : "pointer",
              }}
            >{syncing ? " 동기화 중..." : " 서버에 동기화 (재시도)"}</button>
            <button
              onClick={() => {
                if (!window.confirm(` Supabase 서버 저장에 실패한 로컬 게임 ${localOnlyGames.length}건을 브라우저에서 삭제합니다.\n\n삭제 후 복구 불가. 정말 삭제하시겠습니까?`)) return;
                if (!window.confirm(`한 번 더 확인: 영구 삭제됩니다.`)) return;
                let removed = 0;
                for (const g of localOnlyGames) {
                  try { localStorage.removeItem(g.key); removed++; } catch {}
                }
                alert(`${removed}건이 로컬에서 삭제되었습니다.`);
                setLocalOnlyGames([]);
              }}
              disabled={syncing}
              style={{
                padding: "10px 16px", borderRadius: 6, border: "1px solid var(--surface-3)",
                background: "transparent", color: "var(--text-2)",
                fontSize: 12, fontWeight: 600, cursor: syncing ? "not-allowed" : "pointer",
              }}
            ><Doodle name="trash" size={13} /> 로컬에서만 삭제</button>
          </div>
          {syncResult && (
            <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 6, background: "var(--bg)", fontSize: 11 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {syncResult.success > 0 && <span style={{ color: "#3F7C61" }}><Doodle name="check" size={13} /> 성공 {syncResult.success}건</span>}
                {syncResult.success > 0 && syncResult.failed > 0 && <span style={{ color: "var(--text-2)" }}> · </span>}
                {syncResult.failed > 0 && <span style={{ color: "#B4574A" }}><Doodle name="cross" size={13} /> 실패 {syncResult.failed}건</span>}
              </div>
              {syncResult.failed > 0 && syncResult.errors.length > 0 && (
                <>
                  <div style={{ fontSize: 10, color: "var(--text-2)", paddingLeft: 8 }}>
                    {syncResult.errors.slice(0, 3).map((e, i) => (
                      <div key={i}>· {e.error}</div>
                    ))}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 10, color: "#BC841B", lineHeight: 1.5 }}>
                     실패가 계속되면: <br/>
                    1. 브라우저 DevTools (F12) → Application → Storage → <strong>Clear site data</strong><br/>
                    2. 모든 탭 닫고 재접속 → 재로그인<br/>
                    3. 다시 동기화 시도
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* 진행 중 자동 저장 게임 안내 배너 (영구 저장 안 된 게임) */}
      {!loading && !error && inProgressGame && (
        <div style={{
          padding: "14px 16px", borderRadius: 10, marginBottom: 12,
          background: "linear-gradient(90deg, #B87A1415, #3A6EA515)",
          border: "1px solid #B87A1466",
        }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <div style={{ fontSize: 22, lineHeight: 1 }}><Doodle name="dice" size={22} /></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#7A5A12", marginBottom: 4 }}>
                저장 안 된 진행 중 게임이 있어요
              </div>
              <div style={{ fontSize: 11, color: "#BC841B", lineHeight: 1.6, marginBottom: 8 }}>
                <strong style={{ color: "#8C6412" }}>{inProgressGame.job}</strong>
                {" · "}
                <strong style={{ color: "#8C6412" }}>{inProgressGame.turnCount}턴</strong>
                {" 진행 중"}
                {inProgressGame.updatedAt && (
                  <span style={{ color: "#8A6410", marginLeft: 6 }}>
                    (마지막 활동: {new Date(inProgressGame.updatedAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })})
                  </span>
                )}
              </div>
              <div style={{ fontSize: 10, color: "#8A6410", lineHeight: 1.6, marginBottom: 10 }}>
                 이 게임은 자동 저장만 되어 있어요. 디브리핑/페르소나 진단/PDF를 받으려면{" "}
                <strong style={{ color: "#BC841B" }}>플레이 탭 → " 게임 저장" 버튼</strong>을 누르셔야 합니다.
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  onClick={() => {
                    // 플레이 탭으로 이동 (앱마다 다르지만 일반적으로 부모 컴포넌트가 처리)
                    // 간단히 안내만: window.dispatchEvent로 커스텀 이벤트 발행
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("cf:navigate", { detail: { tab: "play" } }));
                    }
                    alert("플레이 탭으로 이동해서 게임을 이어한 뒤 ' 게임 저장' 버튼을 눌러주세요.");
                  }}
                  style={{
                    padding: "6px 12px", borderRadius: 6, border: "none",
                    background: "linear-gradient(135deg, #3A6EA5, #6B5AA6)",
                    color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer",
                  }}
                ><Doodle name="dice" size={13} /> 플레이 탭에서 이어하기</button>
                <button
                  onClick={() => loadGames?.()}
                  style={{
                    padding: "6px 12px", borderRadius: 6, border: "1px solid var(--surface-3)",
                    background: "transparent", color: "var(--text-3)",
                    fontSize: 11, fontWeight: 600, cursor: "pointer",
                  }}
                ><Doodle name="refresh" size={13} /> 새로고침</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!loading && !error && games.length === 0 && !inProgressGame && (
        <div style={{
          padding: 40, borderRadius: 12, background: "var(--surface)",
          border: "1px solid var(--border)", textAlign: "center",
        }}>
          <div style={{ width: 150, maxWidth: "48%", margin: "-6px auto 8px" }}>
            <Illustration src="/illustrations/asset-tree.webp" className="cf-illust--fade" alt="" />
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-2)", marginBottom: 6 }}>
            아직 저장된 게임이 없습니다
          </div>
          <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 16 }}>
            플레이 모드에서 게임을 진행하고<br/>
            " 게임 저장" 버튼을 누르세요
          </div>
          {/* 수동 새로고침 버튼 (세션 만료 등으로 목록이 0개로 뜬 경우 대응) */}
          <button
            onClick={() => loadGames?.()}
            style={{
              padding: "8px 16px", borderRadius: 6, border: "1px solid var(--surface-3)",
              background: "var(--surface-2)", color: "#4A76A0",
              fontSize: 11, fontWeight: 600, cursor: "pointer",
            }}
          ><Doodle name="refresh" size={13} /> 목록 새로고침</button>
          <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 8 }}>
            방금 저장한 게임이 안 보이면 새로고침을 눌러주세요
          </div>
        </div>
      )}

      {/* 진행 중 게임은 있는데 저장된 게임은 0개일 때 (현재 사용자 케이스) */}
      {!loading && !error && games.length === 0 && inProgressGame && (
        <div style={{
          padding: 24, borderRadius: 12, background: "var(--surface)",
          border: "1px dashed var(--surface-3)", textAlign: "center",
        }}>
          <div style={{ fontSize: 24, marginBottom: 8 }}><Doodle name="save" size={24} /></div>
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-3)", lineHeight: 1.6 }}>
            저장 완료된 게임은 아직 없어요.<br/>
            위에 있는 진행 중 게임을 이어한 뒤{" "}
            <strong style={{ color: "#BC841B" }}>" 게임 저장"</strong> 버튼을 눌러보세요.
          </div>
        </div>
      )}

      {!loading && !error && games.length > 0 && (
        <div>
          {/* 상단 유틸리티 바: 새로고침 버튼 */}
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
            <button
              onClick={() => loadGames?.()}
              title="목록을 Supabase에서 다시 불러옵니다"
              style={{
                padding: "4px 10px", borderRadius: 4, border: "1px solid var(--surface-3)",
                background: "var(--surface-2)", color: "#4A76A0",
                fontSize: 10, fontWeight: 600, cursor: "pointer",
              }}
            ><Doodle name="refresh" size={13} /> 새로고침</button>
          </div>

          {/* 🆕 다회 플레이 성향 궤적 (사분면) */}
          {trajectoryPoints.length > 0 && (
            <PersonaTrajectoryCard
              points={trajectoryPoints}
              summary={trajectorySummary}
              title="내 성향 궤적"
              subtitle={`${trajectoryPoints.length}판을 성향 지도(기본 8 + 경고 4 + 스페셜 기업가)에 이어 그렸습니다 · X축 안정 → 도전 · Y축 저성취 → 고성취 · 점 크기 = 행동력`}
              footer={
                <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 6, lineHeight: 1.5 }}>
                  과거 기록도 지금 기준으로 다시 진단합니다. 점이 성향 바운더리 안에서 움직이며, 영역이 바뀌면 성향도 바뀐 것입니다. 경고 성향은 붉은 링으로 표시됩니다.
                </div>
              }
            />
          )}

          {/* localStorage에만 있는 게임 동기화 (Supabase 저장 실패한 게임) */}
          {localOnlyGames.length > 0 && (
            <div style={{
              padding: "12px 14px", borderRadius: 8, marginBottom: 12,
              background: "#C0392B10", border: "1px solid #C0392B40",
              fontSize: 10, color: "#B4574A",
            }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                 서버 저장 실패한 게임 <strong>{localOnlyGames.length}건</strong> 감지
              </div>
              <div style={{ marginBottom: 8, color: "#8C6412", lineHeight: 1.5 }}>
                이 게임들은 브라우저에는 저장되었지만 Supabase 서버에 업로드되지 않았습니다.
                <br/>
                서버 저장이 완료되어야 다른 기기에서도 볼 수 있습니다.
              </div>
              <div style={{ fontSize: 9, color: "var(--text-2)", marginBottom: 8, paddingLeft: 8, borderLeft: "2px solid #C0392B30" }}>
                {localOnlyGames.slice(0, 3).map((g, i) => (
                  <div key={i}>
                    · {g.data.version || "캐쉬플로우"} · {g.data.job || "-"} · {(g.data.turnLog || []).length}턴
                    {g.data.dateTime ? ` · ${new Date(g.data.dateTime).toLocaleString("ko-KR")}` : ""}
                  </div>
                ))}
                {localOnlyGames.length > 3 && <div>· ... 외 {localOnlyGames.length - 3}건</div>}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  onClick={async () => {
                    if (!window.confirm(`${localOnlyGames.length}건의 게임을 Supabase 서버에 다시 업로드합니다.\n\n 이 작업에는 시간이 걸릴 수 있습니다 (건당 최대 30초).\n진행하시겠습니까?`)) return;

                    setSyncing(true);
                    setSyncResult(null);
                    const result = { success: 0, failed: 0, errors: [] };

                    // Supabase 세션 재확인 (락 해제 시도)
                    try {
                      const sb = typeof window !== "undefined" ? supabase : null;
                    if (sb && sb.auth?.refreshSession) {
                        console.log("[Sync] Supabase 세션 refresh 시도...");
                        await Promise.race([
                          sb.auth.refreshSession(),
                          new Promise((_, rej) => setTimeout(() => rej(new Error("refresh timeout")), 5000)),
                        ]).catch(e => console.warn("[Sync] refresh 실패 (무시):", e.message));
                      }
                    } catch {}

                    // 각 게임 순차 업로드
                    for (const g of localOnlyGames) {
                      try {
                        console.log(`[Sync] ${g.key} 업로드 시작...`);
                        if (!window.storage || typeof window.storage.set !== "function") {
                          result.failed++;
                          result.errors.push({ key: g.key, error: "window.storage 사용 불가" });
                          continue;
                        }
                        const timeoutPromise = new Promise((_, rej) =>
                          setTimeout(() => rej(new Error("타임아웃 (30초)")), 30000)
                        );
                        const res = await Promise.race([
                          window.storage.set(g.key, g.payload),
                          timeoutPromise,
                        ]);
                        if (res) {
                          result.success++;
                          console.log(`[Sync] ✅ ${g.key} 업로드 성공`);
                        } else {
                          result.failed++;
                          result.errors.push({ key: g.key, error: "저장 응답 없음" });
                        }
                      } catch (e) {
                        result.failed++;
                        result.errors.push({ key: g.key, error: e.message });
                        console.error(`[Sync] ❌ ${g.key} 업로드 실패:`, e.message);
                      }
                    }

                    setSyncResult(result);
                    setSyncing(false);

                    if (result.success > 0) {
                      // 성공한 게임이 있으면 목록 재로드
                      setTimeout(() => {
                        loadGames?.();
                      }, 1500);
                    }
                  }}
                  disabled={syncing}
                  style={{
                    padding: "8px 14px", borderRadius: 6, border: "none",
                    background: syncing ? "var(--surface-3)" : "#C0392B",
                    color: syncing ? "var(--text-2)" : "#fff",
                    fontSize: 11, fontWeight: 700, cursor: syncing ? "not-allowed" : "pointer",
                  }}
                >{syncing ? " 동기화 중..." : " 서버에 동기화 (재시도)"}</button>
                <button
                  onClick={() => {
                    if (!window.confirm(` 주의\n\nSupabase 서버 저장에 실패한 로컬 게임 ${localOnlyGames.length}건을 브라우저에서 삭제합니다.\n\n삭제 후에는 복구가 불가능합니다.\n정말 삭제하시겠습니까?`)) return;
                    if (!window.confirm(`정말로 확실합니까? 이 게임들은 영구 삭제됩니다.`)) return;
                    let removed = 0;
                    for (const g of localOnlyGames) {
                      try { localStorage.removeItem(g.key); removed++; } catch {}
                    }
                    alert(`${removed}건이 로컬에서 삭제되었습니다.`);
                    setLocalOnlyGames([]);
                  }}
                  disabled={syncing}
                  style={{
                    padding: "8px 14px", borderRadius: 6, border: "1px solid var(--surface-3)",
                    background: "transparent", color: "var(--text-2)",
                    fontSize: 11, fontWeight: 600, cursor: syncing ? "not-allowed" : "pointer",
                  }}
                ><Doodle name="trash" size={13} /> 로컬에서만 삭제</button>
              </div>

              {/* 동기화 결과 */}
              {syncResult && (
                <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 6, background: "var(--bg)", fontSize: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>
                    {syncResult.success > 0 && <span style={{ color: "#3F7C61" }}><Doodle name="check" size={13} /> 성공 {syncResult.success}건</span>}
                    {syncResult.success > 0 && syncResult.failed > 0 && <span style={{ color: "var(--text-2)" }}> · </span>}
                    {syncResult.failed > 0 && <span style={{ color: "#B4574A" }}><Doodle name="cross" size={13} /> 실패 {syncResult.failed}건</span>}
                  </div>
                  {syncResult.failed > 0 && syncResult.errors.length > 0 && (
                    <div style={{ fontSize: 9, color: "var(--text-2)", paddingLeft: 8 }}>
                      {syncResult.errors.slice(0, 3).map((e, i) => (
                        <div key={i}>· {e.key}: {e.error}</div>
                      ))}
                      {syncResult.errors.length > 3 && <div>· ... 외 {syncResult.errors.length - 3}건</div>}
                    </div>
                  )}
                  {syncResult.failed > 0 && (
                    <div style={{ marginTop: 6, fontSize: 9, color: "#BC841B", lineHeight: 1.5 }}>
                       실패가 계속되면: 브라우저 DevTools → Application → Storage → Clear site data 후 재로그인
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 보안 필터 알림 (다른 사용자 게임 제외됨) */}
          {filteredOutCount > 0 && (
            <div style={{
              padding: "8px 12px", borderRadius: 6, marginBottom: 10,
              background: "#3A6EA515", border: "1px solid #3A6EA530",
              fontSize: 10, color: "#4A76A0", display: "flex", alignItems: "center", gap: 6,
            }}>
               보안: 다른 사용자의 게임 <strong>{filteredOutCount}건</strong>이 자동으로 제외되었습니다. (내 게임만 표시)
            </div>
          )}

          {/* 레거시 데이터 안내 (식별자 없는 오래된 게임) */}
          {legacyAllowedCount > 0 && (
            <div style={{
              padding: "10px 12px", borderRadius: 6, marginBottom: 10,
              background: "#BC841B10", border: "1px solid #BC841B30",
              fontSize: 10, color: "#8C6412",
            }}>
              <div style={{ marginBottom: 6 }}>
                 식별자가 없는 오래된 게임 <strong>{legacyAllowedCount}건</strong>이 있습니다.
                <br/>
                <span style={{ color: "#B4574A" }}>
                  이 데이터는 현재 로그인 이전에 저장되었거나 다른 계정의 게임일 수 있습니다.
                </span>
              </div>
              <button
                onClick={() => {
                  if (!window.confirm(`식별자가 없는 오래된 게임 ${legacyAllowedCount}건을 브라우저에서 삭제하시겠습니까?\n\n Supabase 서버에 저장된 데이터는 그대로 유지됩니다.\n 브라우저 localStorage와 IndexedDB의 로컬 캐시만 삭제됩니다.\n\n정말 삭제하려면 확인을 눌러주세요.`)) return;

                  // 식별자 없는 게임 찾아서 localStorage에서 삭제
                  let removedLocal = 0;
                  const toRemove = [];
                  if (typeof localStorage !== "undefined") {
                    for (let i = 0; i < localStorage.length; i++) {
                      const k = localStorage.key(i);
                      if (!k) continue;
                      // game: 또는 debrief: 로 시작하고, value에 user_id/saveLog 없음
                      if (k.startsWith("game:") || k.startsWith("debrief:")) {
                        try {
                          const v = localStorage.getItem(k);
                          if (!v) continue;
                          const d = JSON.parse(v);
                          const hasUid = d.user_id || d.saveLog?.savedByUserId || (d.playerId && d.playerId !== "solo");
                          if (!hasUid) toRemove.push(k);
                        } catch {}
                      }
                    }
                    for (const k of toRemove) {
                      localStorage.removeItem(k);
                      removedLocal++;
                    }
                  }
                  // 영구 저장도 정리
                  let removedEternal = 0;
                  if (typeof localStorage !== "undefined") {
                    const ek = [];
                    for (let i = 0; i < localStorage.length; i++) {
                      const k = localStorage.key(i);
                      if (k && k.startsWith("debrief-永:")) {
                        // 대응되는 게임이 식별자 없으면 삭제
                        try {
                          const v = localStorage.getItem(k);
                          if (v) {
                            const d = JSON.parse(v);
                            // gameInfo에 playerId가 없거나 solo면 레거시로 판단
                            if (!d?.gameInfo || !d.gameInfo.playerId || d.gameInfo.playerId === "solo") {
                              ek.push(k);
                            }
                          }
                        } catch {}
                      }
                    }
                    for (const k of ek) {
                      localStorage.removeItem(k);
                      removedEternal++;
                    }
                  }
                  alert(` 정리 완료\n\n- localStorage: ${removedLocal}건\n- 영구 저장: ${removedEternal}건\n\n페이지를 새로고침합니다.`);
                  window.location.reload();
                }}
                style={{
                  padding: "4px 10px", borderRadius: 4, border: "1px solid #BC841B50",
                  background: "#BC841B20", color: "#8C6412", cursor: "pointer",
                  fontSize: 10, fontWeight: 700,
                }}
              ><Doodle name="trash" size={13} /> 오래된 데이터 정리</button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {games.map((g) => {
            const debriefData = g.debriefData || { feedback: {} };
            const fb = debriefData.feedback || {};
            return (
              <div key={g.key} style={{
                padding: 14, borderRadius: 12, background: "var(--surface)",
                border: "1px solid var(--border)",
              }}>
                {/* 게임 메타 정보 */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10, gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 3 }}>
                       {formatDate(g.dateTime || (g.ts ? new Date(g.ts).toISOString() : null))}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-1)", marginBottom: 3 }}>
                      <span style={{ color: "#4A76A0" }}>{g.version}</span>
                      {" · "}
                      {g.job || g.jobAtEscape || "직업 미지정"}
                      {" · "}
                      {g.turnCount}턴
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-3)" }}>
                      {g.isContest && <span style={{ color: "#B4574A", fontWeight: 700 }}><Doodle name="trophy" size={13} /> 대회 </span>}
                      {g.escaped && (
                        <span style={{ color: "#3F7C61", fontWeight: 700 }}>
                           탈출
                          {g.escapeTimeSec != null && ` (${Math.floor(g.escapeTimeSec / 60)}분 ${g.escapeTimeSec % 60}초)`}
                        </span>
                      )}
                      {!g.escaped && <span style={{ color: "var(--text-2)" }}>진행 중 저장</span>}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteGame(g.key)}
                    title="삭제"
                    style={{
                      padding: "4px 8px", borderRadius: 6, border: "none",
                      background: "#9E443630", color: "#B4574A",
                      cursor: "pointer", fontSize: 10, fontWeight: 700,
                    }}
                  ><Doodle name="trash" size={13} /></button>
                </div>

                {/* 게임 기록 보기 버튼 */}
                <div style={{ paddingTop: 10, borderTop: "1px solid var(--border)", marginBottom: 8 }}>
                  <button
                    onClick={() => setRecordModal(g)}
                    style={{
                      width: "100%", padding: "8px 12px", borderRadius: 8,
                      border: "1px solid #7C5AA640",
                      background: "#7C5AA610", color: "#7E6FB0",
                      cursor: "pointer", fontSize: 11, fontWeight: 700,
                      display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                    }}
                  >
                     게임 기록 보기 ({(g.turnLog || []).length}턴 + 자산/자금)
                  </button>
                </div>

                {/* 디브리핑 — 단일 스토리형 (무료·상세·프리미엄 구분 없음) */}
                {(() => {
                  const done = !!(g.debriefData?.story?.text || g.debriefData?.feedback?.story?.text);
                  const turnLogLen = (g.turnLog || []).length;
                  const hasResults = (g.gameResults || []).length > 0;
                  const hasSimText = !!g.simText && g.simText.length > 50;
                  const canRun = turnLogLen > 0 || hasResults || hasSimText;
                  const isDisabled = !canRun && !done;
                  const color = "#8C6412";
                  return (
                    <button
                      onClick={() => handleDebrief(g)}
                      disabled={isDisabled}
                      title={isDisabled ? "이 게임은 턴 기록이 없어 디브리핑을 쓸 수 없습니다 (레거시 데이터)" : ""}
                      style={{
                        width: "100%", padding: "12px 12px", borderRadius: 10, marginBottom: 8,
                        border: `1px solid ${done ? color + "70" : (isDisabled ? "var(--border)" : color + "40")}`,
                        background: done ? color + "22" : (isDisabled ? "transparent" : color + "10"),
                        color: isDisabled ? "var(--text-3b)" : color,
                        cursor: isDisabled ? "not-allowed" : "pointer",
                        opacity: isDisabled ? 0.5 : 1,
                        fontSize: 12, fontWeight: 800,
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        transition: "all 0.2s",
                      }}
                    >
                      <span style={{ fontSize: 14 }}>{isDisabled ? "" : "📖"}</span>
                      <span>디브리핑</span>
                      <span style={{ fontSize: 9.5, color: isDisabled ? "var(--text-3b)" : color, fontWeight: 600, marginLeft: 4 }}>
                        {done ? "· 다시 보기" : (isDisabled ? "· 턴 기록 없음" : "· 이야기 한 편")}
                      </span>
                    </button>
                  );
                })()}

                {/* 스토리북 PDF 다운로드 버튼 */}
                {(() => {
                  const turnLogLen = (g.turnLog || []).length;
                  const hasResults = (g.gameResults || []).length > 0;
                  const canDownload = turnLogLen > 0 || hasResults;
                  const isBusy = pdfLoading === g.key;
                  const othersBusy = pdfLoading !== null && !isBusy;

                  return (
                    <button
                      onClick={() => handleDownloadStorybookPDF(g)}
                      disabled={!canDownload || isBusy || othersBusy}
                      title={!canDownload
                        ? "이 게임은 턴 기록이 없어 PDF를 생성할 수 없습니다"
                        : isBusy
                          ? "스토리북 PDF를 만드는 중입니다"
                          : "디브리핑 스토리북 PDF 다운로드"}
                      style={{
                        width: "100%", padding: "10px 12px", borderRadius: 8, marginTop: 8,
                        border: `1px dashed ${canDownload ? "#8A6410" : "var(--border)"}`,
                        background: canDownload ? "#BC841B10" : "transparent",
                        color: canDownload ? "#8A6410" : "var(--text-3b)",
                        cursor: !canDownload ? "not-allowed" : (isBusy || othersBusy ? "wait" : "pointer"),
                        opacity: !canDownload ? 0.5 : (othersBusy ? 0.55 : 1),
                        fontSize: 11, fontWeight: 700,
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        transition: "all 0.2s",
                      }}
                    >
                      <span style={{ fontSize: 14 }}>{isBusy ? "⏳" : "📖"}</span>
                      <span>{isBusy ? "PDF 만드는 중..." : "스토리북 PDF 다운로드"}</span>
                      <span style={{ fontSize: 9, color: canDownload ? "#8A641080" : "var(--text-3b)", fontWeight: 600, marginLeft: 4 }}>
                        {!canDownload ? "· 턴 기록 없음" : (isBusy ? "· 약 10~20초" : "· A4 리포트")}
                      </span>
                    </button>
                  );
                })()}
              </div>
            );
          })}
          </div>
        </div>
      )}

      {games.length >= 50 && (
        <div style={{ marginTop: 16, textAlign: "center", fontSize: 10, color: "var(--text-3b)" }}>
          최근 50개만 표시됩니다
        </div>
      )}

      {/* ═══ 디브리핑 결과 모달 (단일 스토리형) ═══ */}
      {debriefModal && (
        <DebriefResultModal
          modal={debriefModal}
          trajectoryPoints={trajectoryPoints}
          onClose={() => setDebriefModal(null)}
        />
      )}

      {/* ═══ 게임 기록 모달 ═══ */}
      {recordModal && (
        <GameRecordModal
          game={recordModal}
          onClose={() => setRecordModal(null)}
        />
      )}

      {/* ═══ 유료 디브리핑 진행 비밀번호 확인 ═══ */}
      {unlockRequest && (
        <DebriefUnlockModal
          tier={unlockRequest.meta}
          onCancel={() => setUnlockRequest(null)}
          onConfirm={() => {
            const req = unlockRequest;
            unlockedTiersRef.current[req.tier] = true;
            setUnlockRequest(null);
            handleDebrief(req.game, req.tier);
          }}
        />
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════
   디브리핑 결과 표시 모달 — 단일 스토리형 (2026-12-06)
   티어 카드도, 무료 요약도, '5가지 교훈'도 없다.
   이야기 한 편 + 부의 6계단 + 성향 카드 + 성향 궤적 + 저장(PDF/TXT)뿐이다.
═══════════════════════════════════════════════════ */
function DebriefResultModal({ modal, onClose, trajectoryPoints = [] }) {
  const { game, story, loading, error } = modal;
  const storyText = story?.text || "";
  const persona = story?.persona || null;
  const info = persona?.personaInfo || null;
  const level = story?.level || null;

  const [pdfLoading, setPdfLoading] = useState(false);

  // 이 모달이 어떤 게임의 디브리핑을 열어 두었는지 앱 전체에 알린다.
  //  → 완료 안내 창이 "이미 보고 있는 중"을 알고 중복으로 뜨지 않는다.
  useEffect(() => {
    if (typeof window === "undefined" || !game?.key) return;
    window.__cf_debrief_view_key__ = game.key;
    return () => {
      if (window.__cf_debrief_view_key__ === game.key) window.__cf_debrief_view_key__ = null;
    };
  }, [game?.key]);

  const gameInfo = [
    game?.version || "캐쉬플로우",
    game?.job || "개인플레이",
    `${game?.turnCount || 0}턴`,
  ].join("_");
  const dateStr = game?.date || new Date(game?.dateTime || Date.now()).toLocaleDateString("ko-KR");
  const safeDate = String(dateStr).replace(/[\/.\s]/g, "-");

  const buildStorybookGame = () => ({
    playerName: game?.playerName || "플레이어",
    job: game?.job,
    turnCount: game?.turnCount,
    turnLog: game?.turnLog || [],
    dateTime: game?.dateTime || new Date().toISOString(),
    assets: game?.assets || [],
    cash: game?.cash,
    totalCF: game?.totalCF,
    totalExpense: game?.totalExpense,
    escaped: game?.escaped,
    coaching: { text: storyText, label: "디브리핑" },
    persona: persona || game?.persona || null,
    financialLevel: resolveFinancialLevel(game, level),
  });

  const downloadTxt = () => {
    if (!storyText) return;
    const content = [
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
      "디브리핑",
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
      "",
      `게임일: ${dateStr}`,
      `${game?.version} · ${game?.job} · ${game?.turnCount}턴`,
      story?.generatedAt ? `생성일: ${new Date(story.generatedAt).toLocaleString("ko-KR")}` : "",
      "",
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
      "",
      storyText,
      "",
    ].filter(Boolean).join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `디브리핑_${gameInfo}_${safeDate}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async () => {
    if (!storyText || pdfLoading) return;
    setPdfLoading(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      const [{ adaptGameToStorybook }, { downloadStorybookPDF }] = await Promise.all([
        import("./pdf/debriefDataAdapter"),
        import("./pdf/DebriefStorybookPDF"),
      ]);
      const data = adaptGameToStorybook(buildStorybookGame());
      await downloadStorybookPDF(data, {
        coachingUrl: "https://cashflow-coach.vercel.app",
        nextGameUrl: "https://cashflow-coach.vercel.app",
      });
    } catch (e) {
      console.error("[MyHistoryTab] PDF 실패:", e);
      alert("PDF 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: "fixed", inset: 0, zIndex: 9999,
        background: "rgba(30,24,14,0.55)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "24px 12px", overflowY: "auto",
      }}
    >
      <div style={{
        width: "100%", maxWidth: 640,
        borderRadius: 18, background: "var(--bg)",
        border: "1px solid var(--border)",
        boxShadow: "0 24px 60px rgba(30,24,14,0.35)",
        padding: "18px 16px 20px",
      }}>
        {/* 머리말 */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, color: "var(--text-3)", marginBottom: 2 }}>{dateStr}</div>
            <div style={{ fontSize: 14, fontWeight: 900, color: "var(--text-1)" }}>
              📖 디브리핑
            </div>
            <div style={{ fontSize: 10.5, color: "var(--text-3)" }}>
              {game?.version} · {game?.job || "직업 미지정"} · {game?.turnCount}턴
              {game?.escaped ? " · 탈출" : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "6px 10px", borderRadius: 999, border: "1px solid var(--border)",
              background: "transparent", color: "var(--text-3)", fontSize: 11, fontWeight: 700, cursor: "pointer",
            }}
          >닫기</button>
        </div>

        {loading && (
          <div style={{
            padding: "26px 18px", borderRadius: 14, textAlign: "center",
            background: "linear-gradient(165deg, #FFFDF7 0%, #F7F2E4 100%)",
            border: "1px solid #8C641233",
          }}>
            <div style={{ fontSize: 15, fontWeight: 900, color: "#8C6412", marginBottom: 6 }}>이야기를 쓰고 있습니다</div>
            <div style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.7 }}>
              게임이 기억한 시간·자산·현금흐름을 읽어 이야기 한 편으로 씁니다.<br />
              보통 2~4분 걸립니다. 화면을 닫아도 계속 진행됩니다.
            </div>
          </div>
        )}

        {!loading && error && (
          <div style={{
            padding: "14px 14px", borderRadius: 12,
            background: "#AD342715", border: "1px solid #AD342750",
            color: "#B4574A", fontSize: 11.5, lineHeight: 1.65,
          }}>
            {error}
          </div>
        )}

        {!loading && !error && storyText && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <section style={{
              padding: "18px 15px 12px", borderRadius: 14,
              background: "linear-gradient(168deg, #FFFDF7 0%, #F8F2E4 100%)",
              border: "1px solid #E7DCC6",
            }}>
              <StoryText text={storyText} />
            </section>

            {level && <WealthLevelSection financialLevel={level} />}

            {info?.name && (
              <PersonaCard
                personaName={`${info.icon || ""} ${info.name}`}
                personaClass={info.classification}
                evidence={persona.evidence}
                meaning={persona.meaning}
                nextStep={persona.nextStep}
                traits={persona.traits}
              />
            )}

            {trajectoryPoints.length > 0 && (
              <PersonaTrajectoryCard
                points={trajectoryPoints}
                summary={summarizeTrajectory(trajectoryPoints)}
                title="성향 궤적"
                subtitle="지난 판들과 이번 판을 성향 지도에 이어 그렸습니다"
              />
            )}

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={downloadPdf}
                disabled={pdfLoading}
                style={{
                  flex: "1 1 150px", padding: "11px 12px", borderRadius: 12,
                  border: "1px solid #8C641255", background: "#8C641212",
                  color: "#8C6412", fontSize: 11.5, fontWeight: 800,
                  cursor: pdfLoading ? "wait" : "pointer",
                }}
              >{pdfLoading ? "PDF 만드는 중…" : "스토리북 PDF"}</button>
              <button
                type="button"
                onClick={downloadTxt}
                style={{
                  flex: "1 1 110px", padding: "11px 12px", borderRadius: 12,
                  border: "1px solid var(--border)", background: "var(--surface)",
                  color: "var(--text-2)", fontSize: 11.5, fontWeight: 800, cursor: "pointer",
                }}
              >텍스트로 저장</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function GameRecordModal({ game, onClose }) {
  const turnLog = game.turnLog || [];
  const assets = game.assets || [];
  const dateStr = game.date || new Date(game.dateTime || Date.now()).toLocaleDateString("ko-KR");

  // 자산 분류
  const realEstates = assets.filter(a => a.type === "부동산");
  const stocks = assets.filter(a => a.type === "주식");
  const businesses = assets.filter(a => a.type === "사업");

  // 자산 합계
  const totalPassiveIncome = assets
    .filter(a => a.type !== "주식")
    .reduce((sum, a) => sum + (a.cf || 0), 0);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 600, background: "var(--surface)",
          borderRadius: 16, border: "1px solid #7C5AA640",
          padding: 20, maxHeight: "90vh", display: "flex", flexDirection: "column",
        }}
      >
        {/* 헤더 */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          marginBottom: 14, paddingBottom: 14, borderBottom: "1px solid var(--border)",
        }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 900, color: "#7E6FB0", margin: 0 }}>
               게임 기록 상세
            </h3>
            <p style={{ fontSize: 11, color: "var(--text-2)", margin: "4px 0 0" }}>
              {dateStr} · {game.version} · {game.job} · {game.turnCount}턴
              {game.escaped && (
                <span style={{ marginLeft: 6, color: "#3F7C61", fontWeight: 700 }}>
                   탈출{game.escapeTimeSec ? ` (${Math.floor(game.escapeTimeSec/60)}분 ${game.escapeTimeSec%60}초)` : ""}
                </span>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              padding: "4px 10px", borderRadius: 6, border: "1px solid var(--border)",
              background: "transparent", color: "var(--text-3)", cursor: "pointer",
              fontSize: 11,
            }}
          > 닫기</button>
        </div>

        {/* 본문 (스크롤) */}
        <div style={{ flex: 1, overflowY: "auto", minHeight: 200 }}>
          {/* 요약 카드 */}
          <div style={{
            padding: 12, borderRadius: 10, background: "var(--surface-2)",
            border: "1px solid var(--border)", marginBottom: 14,
            display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10,
          }}>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="money-bag" size={10} /> 보유 현금</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "var(--text-1)" }}>
                ${(game.cash ?? 0).toLocaleString()}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="chart-bars" size={10} /> 월 현금흐름</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: (game.totalCF || 0) >= 0 ? "#3F7C61" : "#B4574A" }}>
                {(game.totalCF ?? 0) >= 0 ? "+" : ""}${(game.totalCF ?? 0).toLocaleString()}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="bank" size={10} /> 신용대출</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#B4574A" }}>
                ${(game.bankLoan ?? 0).toLocaleString()}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="cash" size={10} /> 월 이자</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#8C6412" }}>
                ${(game.loanInterest ?? 0).toLocaleString()}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="gem" size={10} /> 수동소득</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#3F7C61" }}>
                ${totalPassiveIncome.toLocaleString()}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}><Doodle name="baby" size={10} /> 아기</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#8C6412" }}>
                {game.babies ?? 0}명
              </div>
            </div>
          </div>

          {/* 자산 목록 */}
          {assets.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <h4 style={{ fontSize: 12, fontWeight: 800, color: "var(--text-1)", margin: "0 0 8px" }}>
                 보유 자산 ({assets.length}개)
              </h4>
              {realEstates.length > 0 && (
                <AssetSection title=" 부동산" items={realEstates} color="#3F7C61" />
              )}
              {businesses.length > 0 && (
                <AssetSection title=" 사업체" items={businesses} color="#7E6FB0" />
              )}
              {stocks.length > 0 && (
                <AssetSection title=" 주식" items={stocks} color="#4A76A0" isStock />
              )}
            </div>
          )}

          {/* 턴 로그 */}
          <div>
            <h4 style={{ fontSize: 12, fontWeight: 800, color: "var(--text-1)", margin: "0 0 8px" }}>
               턴별 기록 ({turnLog.length}턴)
            </h4>
            {turnLog.length === 0 && (
              <div style={{ padding: 20, textAlign: "center", color: "var(--text-2)", fontSize: 11 }}>
                턴 기록이 없습니다
              </div>
            )}
            {turnLog.map((t, i) => (
              <TurnLogRow key={i} turn={t} />
            ))}
          </div>
        </div>

        {/* 하단 안내 */}
        <div style={{
          marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)",
          fontSize: 10, color: "var(--text-2)", textAlign: "center",
        }}>
          이 기록은 영구 보존되며 디브리핑에 사용되는 원본 데이터입니다.
        </div>
      </div>
    </div>
  );
}

// 자산 섹션 (부동산/사업/주식)
function AssetSection({ title, items, color, isStock = false }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color, marginBottom: 4 }}>
        {title} ({items.length}개)
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {items.map((a, i) => (
          <div key={i} style={{
            padding: "6px 10px", borderRadius: 6,
            background: "var(--surface-2)", border: "1px solid var(--border)",
            display: "flex", justifyContent: "space-between", alignItems: "center",
            fontSize: 11,
          }}>
            <div style={{ color: "var(--text-1b)", fontWeight: 600 }}>
              {a.name || "(미지정)"}
              {isStock && a.shares != null && (
                <span style={{ marginLeft: 6, fontSize: 10, color: "#4A76A0" }}>
                  {a.shares}주 @ ${a.price || 0}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {!isStock && a.cf != null && (
                <span style={{ color: a.cf >= 0 ? "#3F7C61" : "#B4574A", fontWeight: 700 }}>
                  {a.cf >= 0 ? "+" : ""}${a.cf}
                </span>
              )}
              {a.downPay != null && (
                <span style={{ color: "var(--text-2)", fontSize: 10 }}>
                  착수 ${(a.downPay || 0).toLocaleString()}
                </span>
              )}
              {a.loan > 0 && (
                <span style={{ color: "#8C6412", fontSize: 10 }}>
                  대출 ${(a.loan || 0).toLocaleString()}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// 턴 로그 한 줄
function TurnLogRow({ turn }) {
  const cellEmoji = {
    "OPPORTUNITY": "",
    "PAYDAY": "",
    "MARKET": "",
    "DOODAD": "",
    "CHARITY": "",
    "BABY": "",
    "DOWNSIZED": "",
    "EXTRA_BUY": "",
    "EXTRA_LOAN": "",
    "DEBT_REPAY": "",
  };
  const emoji = cellEmoji[turn.cellType] || "";
  const cardDesc = turn.card?.desc || turn.card?.sub || "";
  const action = turn.action ? `[${turn.action}]` : "";

  return (
    <div style={{
      padding: "6px 10px", borderRadius: 6, marginBottom: 3,
      background: "var(--surface-2)", border: "1px solid var(--border)",
      display: "flex", alignItems: "start", gap: 8,
      fontSize: 11, lineHeight: 1.5,
    }}>
      <span style={{ fontWeight: 700, color: "var(--text-2)", minWidth: 30 }}>
        T{turn.turn}
      </span>
      <span style={{ fontSize: 13 }}>{emoji}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: "var(--text-1b)", fontWeight: 600 }}>
          {turn.cellType || turn.dealType} {action}
        </div>
        {cardDesc && (
          <div style={{ color: "var(--text-3)", fontSize: 10, marginTop: 2 }}>
            {cardDesc.substring(0, 80)}{cardDesc.length > 80 ? "..." : ""}
          </div>
        )}
      </div>
      {turn.decisionSec != null && (
        <span style={{ color: "var(--text-3b)", fontSize: 9 }}>
           {turn.decisionSec}s
        </span>
      )}
    </div>
  );
}
