"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  generateFreeFeedbackWithPersona, generatePaidFeedback, buildPromptText, computeBestWorstPaths, runFullAnalysis,
  AnalysisReport, diagnoseFinancialLevel, createShareLink, ShareButtonGroup,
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
import { WEALTH_LADDER } from "./WealthLevelSection";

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
              const hasServerDebrief = !!(existing?.debriefData?.analysis ||
                existing?.debriefData?.feedback?.free ||
                existing?.debriefData?.feedback?.premium);
              if (!hasServerDebrief) {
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
              const savedFeedback = updated?.debriefData?.feedback?.[debriefModal.tier]
                || updated?.debriefDataExtended?.[debriefModal.tier];
              if (savedFeedback?.text && isMountedRef.current) {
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
  const updateGameDebrief = async (gameKey, tier, feedbackText, fullAnalysis = null) => {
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
      const analysisToSave = fullAnalysis || debriefData.analysis;
      const updatedGame = {
        ...game,
        debriefData: {
          ...debriefData,
          analysis: analysisToSave,
          analysisAt: fullAnalysis ? new Date().toISOString() : debriefData.analysisAt,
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
          // 🆕 detail 티어 제거됨 (premium으로 통합)
          ...(tier === "premium" && { feedbackTier: 2, feedback: feedbackText }),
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

  // ── 디브리핑 진행/보기 ──
  const handleDebrief = async (game, tier) => {
    // ⚠️ 1회 출력 후 재요청 절대 금지: games state 최신값 기준으로 재확인
    const currentGame = games.find(g => g.key === game.key) || game;

    // 🆕 "analysis" 티어 전용 처리 (총평 = 전 생애 자산 흐름 + 그래프 + 5가지 교훈)
    if (tier === "analysis") {
      const cachedAnalysis = currentGame.debriefData?.analysis;
      // 🆕 무료 요약은 디브리핑 진입 시 자동으로 붙여 준다(추가 클릭 없음).
      //     기존에 생성·저장된 무료 요약이 있으면 그것을 그대로 쓰고, 없으면 즉석 생성.
      const savedFree = currentGame.debriefData?.feedback?.free?.text;
      let freeSummary = savedFree;
      if (!freeSummary) {
        try {
          const rs = currentGame.gameResults || (currentGame.turnLog || []).map(t => ({
            turn: t.turn,
            cell: { type: t.cellType, label: t.cellType },
            dealType: t.dealType,
            card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
            decisionSec: t.decisionSec,
            splitApplied: t.splitApplied,
            dice: [0], total: 0, pos: 0,
          }));
          // 2026-12-06: 12종 성향을 붙여 4문단을 만든다
          freeSummary = await generateFreeFeedbackWithPersona(
            rs, currentGame.turnCount || 0, currentGame, currentGame.turnLog || null
          );
        } catch (e) {
          console.warn("[handleDebrief] 무료 자동 요약 생성 실패:", e?.message);
          freeSummary = "";
        }
      }
      // 저장된 analysis가 있고 phases도 있으면 즉시 표시
      if (cachedAnalysis && cachedAnalysis.phases && cachedAnalysis.lessons) {
        console.log("[handleDebrief] 📋 총평 캐시된 analysis 재사용");
        safeSetDebriefModal({
          game: currentGame,
          tier: "analysis",
          text: "",  // 총평은 텍스트 없고 그래프/phases만
          analysis: cachedAnalysis,
          generatedAt: currentGame.debriefData?.feedback?.analysis?.generatedAt || null,
          loading: false,
          error: null,
          savedReplay: true,
          freeText: freeSummary,
        });
        return;
      }

      // 새로 생성 - 확인 팝업
      const confirmed = window.confirm(
        ` 총평 분석 (무료)\n\n` +
        `AI가 당신의 플레이를 4단계(사회 초년생 → 자산 형성기 → 성장과 전환 → 수확과 정리)로 나누어 분석합니다.\n` +
        `최상의 선택 vs 최악의 선택 비교 그래프와 5가지 교훈이 포함됩니다.\n\n` +
        ` 생성 시간: 약 1~2분\n` +
        ` 생성 중 화면을 닫지 마세요.\n\n` +
        `진행하시겠습니까?`
      );
      if (!confirmed) {
        console.log("[MyHistoryTab] analysis 사용자 취소");
        return;
      }

      console.log("[MyHistoryTab] 📋 총평 신규 진행 시작");
      safeSetDebriefModal({
        game: currentGame,
        tier: "analysis",
        text: "",
        loading: true,
        error: null,
        savedReplay: false,
        freeText: freeSummary,
      });

      try {
        const results = currentGame.gameResults || (currentGame.turnLog || []).map(t => ({
          turn: t.turn,
          cell: { type: t.cellType, label: t.cellType },
          dealType: t.dealType,
          card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
          decisionSec: t.decisionSec,
          splitApplied: t.splitApplied,
          dice: [0], total: 0, pos: 0,
        }));

        // 🆕 turnLog/results가 비어있는 경우 (레거시 게임 또는 진행 중 저장 직후)
        // simText라도 있으면 그것만으로 총평 시도, 그것도 없으면 명확한 안내 메시지
        if (results.length === 0) {
          const hasSimText = currentGame.simText && currentGame.simText.length > 50;
          if (!hasSimText) {
            throw new Error(
              "이 게임은 턴 기록이 저장되지 않아 총평을 생성할 수 없습니다.\n\n" +
              "원인:\n" +
              "• 과거 버전에서 저장된 게임 (디브리핑만 있고 턴 기록 없음)\n" +
              "• 게임 저장 시점에 데이터가 일부 유실됨\n\n" +
              "해결:\n" +
              " 새 게임을 플레이하고 저장하면 총평 생성 가능합니다."
            );
          }
          console.warn("[handleDebrief] turnLog 없지만 simText 존재 — simText로 총평 시도");
        }

        const simText = currentGame.simText || buildPromptText(results, currentGame.version, currentGame.turnCount || 0);
        console.log("[handleDebrief] 📋 총평 runFullAnalysis 호출 시작 — simText 길이:", simText?.length);
        const fullAnalysis = await runFullAnalysis({
          simText,
          version: currentGame.version,
          turns: currentGame.turnCount || 0,
          results,
        });
        console.log("[handleDebrief] ✅ 총평 생성 성공 - phases:", fullAnalysis?.phases?.length, "lessons:", fullAnalysis?.lessons?.length);

        // 모달 즉시 업데이트
        safeSetDebriefModal({
          game: currentGame,
          tier: "analysis",
          text: "",
          analysis: fullAnalysis,
          generatedAt: new Date().toISOString(),
          loading: false,
          error: null,
          savedReplay: false,
          freeText: freeSummary,
        });

        // Supabase에 저장 (재호출 방지)
        try {
          await updateGameDebrief(currentGame.key, "analysis", "", fullAnalysis);
          console.log("[handleDebrief] ✅ 총평 저장 완료");
          // games state에도 analysis 반영
          safeSetGames(prev => prev.map(g => g.key === currentGame.key ? {
            ...g,
            debriefData: {
              ...(g.debriefData || {}),
              analysis: fullAnalysis,
              feedback: {
                ...(g.debriefData?.feedback || {}),
                analysis: { text: "", generatedAt: new Date().toISOString() }
              }
            }
          } : g));
        } catch (saveErr) {
          console.warn("[handleDebrief] 총평 저장 실패 (화면 표시는 계속):", saveErr.message);
        }
      } catch (err) {
        console.error("[handleDebrief] 총평 실패:", err);
        safeSetDebriefModal({
          game: currentGame,
          tier: "analysis",
          text: "",
          loading: false,
          error: err.message || "총평 생성 중 오류가 발생했습니다.",
          savedReplay: false,
        });
      }
      return;
    }

    // ─── 이미 저장된 피드백은 즉시 표시 (API 호출 없음) ───
    const existing = currentGame.debriefData?.feedback?.[tier];
    if (existing?.text) {
      console.log(`[MyHistoryTab] ${tier} 저장본 표시 (재호출 방지)`);

      // 🆕 캐시된 analysis가 있으면 그대로, 없으면 financialLevel만이라도 즉석 계산
      // (이전 버전에서 financialLevel 없이 저장된 디브리핑 보강)
      let cachedAnalysis = currentGame.debriefData?.analysis || null;

      // 유료(detail/premium)일 때만 financialLevel 보강
      // (무료는 차별화 차원에서 6 Levels 표시 안 함)
      if (tier === "premium" || tier === "detail") {
        const hasFL = cachedAnalysis && cachedAnalysis.financialLevel && cachedAnalysis.financialLevel.snapshot;
        if (!hasFL) {
          try {
            // gameSnapshot 형태로 데이터 정리
            const gs = {
              job: currentGame.job,
              assets: currentGame.assets || [],
              cash: currentGame.cash,
              totalCF: currentGame.totalCF,
              totalExpense: currentGame.totalExpense,
              salary: currentGame.salary,
              jobData: currentGame.jobData,
              bankLoan: currentGame.bankLoan,
              babies: currentGame.babies,
            };
            const fin = computeFinancialSnapshot(gs);
            const financialLevel = {
              ...diagnoseFinancialLevel({
                passiveIncome: fin.passiveIncome,
                totalExpense: fin.totalExpense,
                cash: fin.cash,
                assets: fin.assets,
                bankLoan: fin.bankLoan,
                jobName: gs.job || "",
              }),
              snapshot: fin,
            };
            cachedAnalysis = cachedAnalysis
              ? { ...cachedAnalysis, financialLevel }
              : { financialLevel };
            console.log(`[MyHistoryTab] 🔧 ${tier} 캐시에 financialLevel 자동 보강:`, financialLevel.level, financialLevel.levelName);
          } catch (err) {
            console.warn("[MyHistoryTab] financialLevel 보강 실패:", err.message);
          }
        }
      }

      safeSetDebriefModal({
        game: currentGame,
        tier,
        text: existing.text,
        analysis: cachedAnalysis,
        generatedAt: existing.generatedAt,
        loading: false,
        error: null,
        savedReplay: true,
      });
      return;
    }

    // ─── 유료 티어: 진행 비밀번호 확인 (상세 4,900원·Sonnet, 프리미엄 9,900원·Opus) ───
    if ((tier === "detail" || tier === "premium") && !unlockedTiersRef.current[tier]) {
      const tierInfo = tier === "detail"
        ? {
            name: "상세 피드백",
            price: "4,900원",
            model: "Sonnet",
            chars: "2,000~2,500자",
            time: "약 1분",
            desc: "전 턴 핵심 요약 + 최선/최악 선택 수치 비교\n부의 6계단 지금 위치 + 현실 경제 연결\n\n한 번 생성되면 영구 저장되어 이후 재호출 없이\n언제든 다시 보실 수 있습니다.",
          }
        : {
            name: "프리미엄 피드백",
            price: "9,900원",
            model: "Opus",
            chars: "5,000자",
            time: "1~2분",
            desc: "페르소나 진단 + 4축 성향 분석 + 카드형 시각화\n\n최고 수준의 AI 분석(Opus)으로\n기요사키 철학 기반의 심층 코칭을 받을 수 있습니다.\n\n생성 중에는 화면을 닫지 마세요.",
          };

      // 비밀번호 확인 팝업을 띄우고, 통과하면 다시 이 함수로 돌아온다.
      setUnlockRequest({ game: currentGame, tier, meta: tierInfo });
      return;
    }

    // 새로 진행 (한 번만 API 호출)
    console.log(`[MyHistoryTab] ${tier} 신규 진행 시작`);
    safeSetDebriefModal({
      game: currentGame,
      tier,
      text: "",
      loading: true,
      error: null,
      savedReplay: false,
    });

    try {
      let result;
      let fullAnalysis = null; // 풀 분석 결과 (phases, lessons, bestPath, worstPath, finalQuestion 등)

      if (tier === "free") {
        // 무료: 동기 텍스트 + 풀 분석 (API 호출 1회)
        const results = currentGame.gameResults || (currentGame.turnLog || []).map(t => ({
          turn: t.turn,
          cell: { type: t.cellType, label: t.cellType },
          dealType: t.dealType,
          card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
          decisionSec: t.decisionSec,
          splitApplied: t.splitApplied,
          dice: [0], total: 0, pos: 0,
        }));
        // 1) 텍스트 한 단락 (즉시, 무료) — 12종 성향을 붙여 4문단
        result = await generateFreeFeedbackWithPersona(
          results, currentGame.turnCount || 0, currentGame, currentGame.turnLog || null
        );

        // 2) 🆕 풀 분석도 같이 진행 (그래프 + 5단계 + 5가지 교훈)
        // 이미 저장된 analysis가 있으면 재호출하지 않음 (재호출 비용 방지)
        const cachedAnalysis = currentGame.debriefData?.analysis;
        if (cachedAnalysis && cachedAnalysis.phases && cachedAnalysis.lessons) {
          console.log("[handleDebrief] 캐시된 analysis 재사용 (재호출 없음)");
          fullAnalysis = cachedAnalysis;
        } else if (results.length > 0) {
          try {
            const simText = currentGame.simText || buildPromptText(results, currentGame.version, currentGame.turnCount || 0);
            console.log("[handleDebrief] 무료 디브리핑 - runFullAnalysis 호출 시작");
            fullAnalysis = await runFullAnalysis({
              simText,
              version: currentGame.version,
              turns: currentGame.turnCount || 0,
              results,
              startAge: DEBRIEF_START_AGE,
            });
            console.log("[handleDebrief] runFullAnalysis 성공 - phases:", fullAnalysis?.phases?.length, "lessons:", fullAnalysis?.lessons?.length);
            // 무료 분기에서는 6단계 진단을 하지 않음 (유료 차별화)
          } catch (analysisErr) {
            // 풀 분석 실패해도 무료 텍스트는 표시 (graceful degradation)
            console.warn("[handleDebrief] 풀 분석 실패 (텍스트만 사용):", analysisErr.message);
          }
        }
      } else {
        // 🆕 유료: 상세(1) = Sonnet · 2,000~2,500자 / 프리미엄(2) = Opus · 5,000자
        const numericTier = tier === "detail" ? 1 : 2;

        // 디브리핑 나이는 모두 25세에서 시작 (2026-12-06 고정)
        const startAge = DEBRIEF_START_AGE;

        // 🆕 닉네임 추출 (게임 → user_metadata → 폴백)
        let playerName = currentGame.playerName;
        if (!playerName || playerName === "플레이어" || playerName === "개인플레이") {
          try {
            // user_metadata에서 닉네임 시도
            playerName = window.__userNickname__ || playerName || "플레이어";
          } catch (e) { /* ignore */ }
        }

        let simText = currentGame.simText;
        if (!simText) {
          const results = currentGame.gameResults || (currentGame.turnLog || []).map(t => ({
            turn: t.turn,
            cell: { type: t.cellType, label: t.cellType },
            dealType: t.dealType,
            card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
            decisionSec: t.decisionSec,
            splitApplied: t.splitApplied,
            dice: [0], total: 0, pos: 0,
          }));
          if (results.length > 0) {
            simText = buildPromptText(results, currentGame.version, currentGame.turnCount || 0);
          }
        }
        if (!simText) {
          throw new Error("이 게임의 시뮬레이션 데이터가 부족하여 디브리핑을 진행할 수 없습니다.");
        }
        result = await generatePaidFeedback({
          tier: numericTier,
          version: currentGame.version,
          turns: currentGame.turnCount || 0,
          simText,
          // 🆕 시작 나이 전달 (디브리핑 결과에 반영)
          startAge,
          // 🆕 프리미엄(numericTier=2)일 때 페르소나 진단을 위한 게임 데이터 전달
          turnLog: currentGame.turnLog || null,
          gameSnapshot: {
            job: currentGame.job,
            // 🆕 게임 화면 재무제표 값 (저장 시점) 그대로 전달
            jobData: currentGame.jobData,
            salary: currentGame.salary,
            totalExpense: currentGame.totalExpense,
            passiveIncome: currentGame.passiveIncome,
            monthlyCashflow: currentGame.monthlyCashflow,
            totalIncome: currentGame.totalIncome,
            childTotal: currentGame.childTotal,
            peRatio: currentGame.peRatio,
            assets: currentGame.assets || [],
            cash: currentGame.cash,
            totalCF: currentGame.totalCF,
            bankLoan: currentGame.bankLoan,
            babies: currentGame.babies,
            gameEnded: currentGame.gameEnded || currentGame.escaped,
            playerName,
          },
        });

        // 🆕 유료 전용: 6 Levels of Wealth 자동 진단 추가
        // computeFinancialSnapshot으로 통일된 방식으로 데이터 추출
        // (DebriefSection / InlineDebrief와 동일한 로직)
        try {
          const gs = {
            job: currentGame.job,
            assets: currentGame.assets || [],
            cash: currentGame.cash,
            totalCF: currentGame.totalCF,
            totalExpense: currentGame.totalExpense,
            salary: currentGame.salary,
            jobData: currentGame.jobData,
            bankLoan: currentGame.bankLoan,
            babies: currentGame.babies,
          };
          const fin = computeFinancialSnapshot(gs);
          const financialLevel = {
            ...diagnoseFinancialLevel({
              passiveIncome: fin.passiveIncome,
              totalExpense: fin.totalExpense,
              cash: fin.cash,
              assets: fin.assets,
              bankLoan: fin.bankLoan,
              jobName: gs.job || "",
            }),
            snapshot: fin, // UI에 표시할 실제 게임 데이터 포함
          };
          // 기존 analysis가 있으면 financialLevel만 추가, 없으면 새로 생성
          fullAnalysis = currentGame.debriefData?.analysis
            ? { ...currentGame.debriefData.analysis, financialLevel }
            : { financialLevel };
          console.log(`[handleDebrief] 💰 유료(${tier}) 6단계 진단:`, financialLevel.level, financialLevel.levelName);
        } catch (levelErr) {
          console.warn("[handleDebrief] 6단계 진단 실패:", levelErr.message);
        }

        // 🆕 유료 전용: phases/lessons 없으면 runFullAnalysis도 시도 (전 생애 흐름 + 5가지 교훈)
        // graceful: 실패해도 텍스트 + 6단계 진단은 보이도록
        if (!fullAnalysis?.phases || !fullAnalysis?.lessons) {
          try {
            const results = currentGame.gameResults || (currentGame.turnLog || []).map(t => ({
              turn: t.turn,
              cell: { type: t.cellType, label: t.cellType },
              dealType: t.dealType,
              card: t.card ? { ...t.card, _action: t.action, _shares: t.shares } : null,
              decisionSec: t.decisionSec,
              splitApplied: t.splitApplied,
              dice: [0], total: 0, pos: 0,
            }));
            if (results.length > 0) {
              console.log(`[handleDebrief] 유료(${tier}) runFullAnalysis 추가 호출 시작`);
              const analysisResult = await runFullAnalysis({
                simText,
                version: currentGame.version,
                turns: currentGame.turnCount || 0,
                results,
              });
              console.log(`[handleDebrief] ✅ 유료(${tier}) 풀 분석 성공 - phases:`, analysisResult?.phases?.length, "lessons:", analysisResult?.lessons?.length);
              // 기존 fullAnalysis (financialLevel 포함) + 풀 분석 병합
              fullAnalysis = { ...(fullAnalysis || {}), ...analysisResult, financialLevel: fullAnalysis?.financialLevel };
            }
          } catch (analysisErr) {
            // 풀 분석 실패해도 유료 텍스트 + 6단계 진단은 표시 (graceful degradation)
            console.warn(`[handleDebrief] 유료(${tier}) 풀 분석 실패 (텍스트/6단계만 유지):`, analysisErr.message);
          }
        }
      }

      // 저장 (1회만) — storage 저장은 언마운트돼도 실행됨
      await updateGameDebrief(currentGame.key, tier, result, fullAnalysis);
      safeSetDebriefModal(prev => prev ? {
        ...prev,
        text: result,
        analysis: fullAnalysis, // 풀 분석을 모달에 전달 (Step C에서 렌더링)
        generatedAt: new Date().toISOString(),
        loading: false,
        savedReplay: false,
      } : null);
    } catch (e) {
      console.error(`디브리핑(${tier}) 실패:`, e);
      safeSetDebriefModal(prev => prev ? {
        ...prev,
        loading: false,
        error: e.message || "디브리핑 진행 중 오류가 발생했습니다.",
      } : null);
    }
  };

  const handleDeleteGame = async (gameKey) => {
    if (!window.confirm("이 게임 기록과 디브리핑 결과를 모두 삭제하시겠습니까?\n\n 되돌릴 수 없습니다.\n※ 디브리핑 결과는 영구 저장되어 있으며 함께 삭제됩니다.")) return;
    try {
      // 1) window.storage 삭제
      try { await window.storage.delete(gameKey); } catch {}
      // 2) localStorage 원본 삭제
      try { localStorage.removeItem(gameKey); } catch {}
      // 3) 영구 저장된 디브리핑 3종 모두 삭제 (localStorage)
      try {
        localStorage.removeItem(`debrief-永:${gameKey}:free`);
        localStorage.removeItem(`debrief-永:${gameKey}:detail`);
        localStorage.removeItem(`debrief-永:${gameKey}:premium`);
      } catch {}
      // 4) IndexedDB 영구 저장도 모두 삭제
      try { await deleteGameEternalDebriefs(gameKey); } catch {}
      setGames(prev => prev.filter(g => g.key !== gameKey));
    } catch (e) {
      alert("삭제 실패: " + (e.message || ""));
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 📖 스토리북 PDF 다운로드 핸들러 (2026-12 재활성화)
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

      const storybookData = adaptGameToStorybook(game);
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

  // 티어 정의 (무료=자동 요약 / 상세=4,900원 Sonnet / 프리미엄=9,900원 Opus)
  const TIER_META = [
    { key: "free", icon: "", label: "무료(자동)", price: "무료", color: "#2E7D63" },
    { key: "analysis", icon: "", label: "총평", price: "무료", color: "#7C5AA6" },
    { key: "detail", icon: "", label: "상세", price: "4,900원", color: "#3A6EA5" },
    { key: "premium", icon: "", label: "프리미엄", price: "9,900원", color: "#B87A14" },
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

                {/* 총평 버튼 (전체 너비) */}
                {(() => {
                  const tierInfo = TIER_META.find(t => t.key === "analysis");
                  if (!tierInfo) return null;
                  const { key, icon, label, color } = tierInfo;
                  const done = !!(g.debriefData?.analysis?.phases?.length || g.debriefData?.analysis?.lessons?.length);
                  // 🆕 턴 기록 없으면 비활성화 (이미 done이면 다시 보기는 가능)
                  const turnLogLen = (g.turnLog || []).length;
                  const hasResults = (g.gameResults || []).length > 0;
                  const hasSimText = !!g.simText && g.simText.length > 50;
                  const canRun = turnLogLen > 0 || hasResults || hasSimText;
                  const isDisabled = !canRun && !done;

                  return (
                    <button
                      key={key}
                      onClick={() => handleDebrief(g, key)}
                      disabled={isDisabled}
                      title={isDisabled ? "이 게임은 턴 기록이 없어 총평을 생성할 수 없습니다 (레거시 데이터)" : ""}
                      style={{
                        width: "100%", padding: "10px 12px", borderRadius: 8, marginBottom: 6,
                        border: `1px solid ${done ? color + "60" : (isDisabled ? "var(--border)" : color + "30")}`,
                        background: done ? color + "20" : "transparent",
                        color: done ? color : (isDisabled ? "var(--text-3b)" : "var(--text-3)"),
                        cursor: isDisabled ? "not-allowed" : "pointer",
                        opacity: isDisabled ? 0.5 : 1,
                        fontSize: 11, fontWeight: 700,
                        display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        transition: "all 0.2s",
                      }}
                    >
                      <span style={{ fontSize: 14 }}>{isDisabled ? "" : icon}</span>
                      <span>{label}</span>
                      <span style={{ fontSize: 9, color: done ? color : "var(--text-3b)", fontWeight: 600, marginLeft: 4 }}>
                        {done ? "· 다시 보기" : (isDisabled ? "· 턴 기록 없음" : "· ▶ 무료")}
                      </span>
                    </button>
                  );
                })()}

                {/* AI 피드백 3종 (요약/상세/프리미엄) - 3등분 grid */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                  {TIER_META.filter(t => t.key !== "analysis").map(({ key, icon, label, price, color }) => {
                    const done = !!fb[key]?.text;
                    return (
                      <button
                        key={key}
                        onClick={() => handleDebrief(g, key)}
                        style={{
                          padding: "10px 6px", borderRadius: 8,
                          border: `1px solid ${done ? color + "60" : color + "30"}`,
                          background: done ? color + "20" : "transparent",
                          color: done ? color : "var(--text-3)",
                          cursor: "pointer",
                          fontSize: 10, fontWeight: 700,
                          display: "flex", flexDirection: "column", gap: 2, alignItems: "center",
                          transition: "all 0.2s",
                        }}
                      >
                        <span style={{ fontSize: 14 }}>{icon}</span>
                        <span>{label}</span>
                        <span style={{ fontSize: 9, color: done ? color : "var(--text-3b)", fontWeight: 600 }}>
                          {done ? " 다시 보기" : `▶ ${price}`}
                        </span>
                      </button>
                    );
                  })}
                </div>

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

      {/* ═══ 디브리핑 결과 모달 ═══ */}
      {debriefModal && (
        <DebriefResultModal
          modal={debriefModal}
          trajectoryPoints={trajectoryPoints}
          feedbackMap={debriefModal.game?.debriefData?.feedback || {}}
          onSelectTier={(key) => handleDebrief(debriefModal.game, key)}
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
   디브리핑 결과 표시 모달
═══════════════════════════════════════════════════ */
function DebriefResultModal({ modal, onClose, trajectoryPoints = [], feedbackMap = {}, onSelectTier = null }) {
  const { game, tier, text, analysis, generatedAt, loading, error, savedReplay, freeText } = modal;

  const TIER_LABEL = {
    free: { icon: "", name: "무료 요약 (자동)", color: "#2E7D63" },
    analysis: { icon: "", name: "총평 분석", color: "#7C5AA6" },
    detail: { icon: "", name: "상세 피드백 (4,900원)", color: "#3A6EA5" },
    premium: { icon: "", name: "프리미엄 피드백 (9,900원)", color: "#B87A14" },
  };
  const meta = TIER_LABEL[tier] || TIER_LABEL.free;

  // 🎟️ 누적 포함 구조 — 무료 ⊂ 상세 ⊂ 프리미엄
  const freeSummary = feedbackMap?.free?.text || freeText || "";
  const detailText = feedbackMap?.detail?.text || null;
  const premiumText = feedbackMap?.premium?.text || (tier === "premium" ? text : null);
  const planCards = [
    { key: "free", title: "무료 (자동)", price: "무료", tone: "#2E7D63", icon: "memo", included: true, stack: "기본 브리핑" },
    { key: "detail", title: "상세", price: "4,900원", tone: "#3A6EA5", icon: "gem", included: !!detailText, stack: "무료 포함" },
    { key: "premium", title: "프리미엄", price: "9,900원", tone: "#B87A14", icon: "crown", included: !!premiumText, stack: "무료 + 상세 포함" },
  ];

  // ── 다운로드 기능 ──
  const handleDownload = (format) => {
    if (!text) return;

    // 파일명 생성
    const gameInfo = [
      game.version || "캐쉬플로우",
      game.job || "개인플레이",
      `${game.turnCount || 0}턴`,
    ].join("_");
    const dateStr = game.date || new Date(game.dateTime || Date.now()).toLocaleDateString("ko-KR");
    const safeDate = dateStr.replace(/[\/.\s]/g, "-");
    const tierLabel = meta.name.replace(/\s*\((?:[0-9,]+\s*원|\$\d+)\)/, "");
    const fileName = `디브리핑_${tierLabel}_${gameInfo}_${safeDate}`;

    let content, mimeType, ext;
    if (format === "txt") {
      // 텍스트 파일
      content = [
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `${meta.icon} ${meta.name}`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        ``,
        ` 게임일: ${dateStr}`,
        ` ${game.version} · ${game.job} · ${game.turnCount}턴`,
        game.escaped ? ` 탈출 성공${game.escapeTimeSec ? ` (${Math.floor(game.escapeTimeSec/60)}분 ${game.escapeTimeSec%60}초)` : ""}` : ` 진행 중 저장`,
        generatedAt ? ` 생성일: ${new Date(generatedAt).toLocaleString("ko-KR")}` : "",
        ``,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        ``,
        text,
        ``,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `국제캐쉬플로우강사협회 | 생성: Claude AI`,
      ].filter(Boolean).join("\n");
      mimeType = "text/plain;charset=utf-8";
      ext = "txt";
    } else {
      // Markdown 파일
      content = [
        `# ${meta.icon} ${meta.name}`,
        ``,
        `| 항목 | 내용 |`,
        `|---|---|`,
        `| 게임일 | ${dateStr} |`,
        `| 버전 | ${game.version} |`,
        `| 직업 | ${game.job} |`,
        `| 턴 수 | ${game.turnCount}턴 |`,
        game.escaped ? `| 결과 | 탈출 성공${game.escapeTimeSec ? ` (${Math.floor(game.escapeTimeSec/60)}분 ${game.escapeTimeSec%60}초)` : ""} |` : `| 결과 | 진행 중 저장 |`,
        generatedAt ? `| 생성일 | ${new Date(generatedAt).toLocaleString("ko-KR")} |` : "",
        ``,
        `---`,
        ``,
        text,
        ``,
        `---`,
        `*국제캐쉬플로우강사협회 | 생성: Claude AI*`,
      ].filter(Boolean).join("\n");
      mimeType = "text/markdown;charset=utf-8";
      ext = "md";
    }

    // 다운로드 트리거
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // 클립보드 복사
  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      alert(" 클립보드에 복사되었습니다.");
    } catch {
      // 폴백: 오래된 브라우저
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      alert(" 클립보드에 복사되었습니다.");
    }
  };

  // 카카오톡 공유 (본인에게 보내기: 공유창에서 "나와의 채팅" 선택 가능)
  const handleKakaoShare = () => {
    if (!text) return;
    const kakaoKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;
    if (!kakaoKey) {
      alert(" 카카오톡 공유 기능이 아직 설정되지 않았습니다.\n\n관리자에게 문의해주세요.\n(환경 변수 NEXT_PUBLIC_KAKAO_JS_KEY 설정 필요)");
      return;
    }
    if (typeof window === "undefined") return;

    // Kakao SDK 동적 로드 (1회만)
    const loadKakao = () => new Promise((resolve, reject) => {
      if (window.Kakao && window.Kakao.isInitialized && window.Kakao.isInitialized()) {
        resolve(window.Kakao);
        return;
      }
      // 이미 스크립트는 있는데 init 안 된 경우
      if (window.Kakao) {
        try {
          window.Kakao.init(kakaoKey);
          resolve(window.Kakao);
          return;
        } catch (e) {
          reject(e);
          return;
        }
      }
      // 스크립트 신규 로드
      const script = document.createElement("script");
      script.src = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.2/kakao.min.js";
      script.integrity = "sha384-TiCUE00h649CAMonG018J2ujOgDKW/kVWlChEuu4jK2vxfAAD0eZxzCKakxg55G4";
      script.crossOrigin = "anonymous";
      script.onload = () => {
        try {
          window.Kakao.init(kakaoKey);
          resolve(window.Kakao);
        } catch (e) {
          reject(e);
        }
      };
      script.onerror = () => reject(new Error("Kakao SDK 로드 실패"));
      document.head.appendChild(script);
    });

    (async () => {
      try {
        const Kakao = await loadKakao();

        const dateStr = game.date || new Date(game.dateTime || Date.now()).toLocaleDateString("ko-KR");
        const tierLabel = meta.name.replace(/\s*\((?:[0-9,]+\s*원|\$\d+)\)/, "");

        // 카카오톡 메시지는 템플릿에 긴 본문을 직접 넣기 어려움 (1000자 제한)
        // → 요약 텍스트 + "디브리핑 전체 보기" 링크 방식이 표준
        const snippet = text.length > 200 ? text.substring(0, 200) + "..." : text;

        // 🆕 1단계: 공유 링크 생성 (Supabase에 저장)
        console.log("[MyHistoryTab 카카오 공유] 1단계: 공유 링크 생성 중...");
        // 🆕 createShareLink가 { url, error } 형식 반환 (2025-05)
        const shareResult = await createShareLink({
          gameKey: game.key || game.id || null,
          version: game.version || null,
          job: game.job || "캐쉬플로우",
          turnCount: game.turnCount || 0,
          escaped: game.escaped || false,
          datePlayed: dateStr.replace(/\./g, "-").replace(/\s/g, "").replace(/-$/, ""),
          analysis: game.debrief?.analysis || null,
          feedbackText: text,
          feedbackTier: meta.tier ?? null,
          personaKey: game.debrief?.personaKey || null,
          personaName: game.debrief?.personaName || null,
        });
        if (shareResult?.error) {
          console.warn("[MyHistoryTab 카카오 공유] 링크 생성 실패:", shareResult.error);
        }
        const shareUrl = shareResult?.url || null;

        // 🔧 카카오 공유 URL 결정:
        //   1순위: 공유 링크 (수신자가 클릭 시 디브리핑 직접 보기)
        //   2순위 (fallback): 메인 도메인
        const PROD_DOMAIN = "https://cashflow-coach.vercel.app";
        const finalUrl = shareUrl || PROD_DOMAIN;

        console.log("[MyHistoryTab 카카오 공유] 2단계: 카카오 전송, URL:", finalUrl);
        console.log("[MyHistoryTab 카카오 공유] 카카오 앱 키 등록됨:", !!kakaoKey);

        Kakao.Share.sendDefault({
          objectType: "feed",
          content: {
            title: `${meta.icon} ${tierLabel} - ${game.job || "캐쉬플로우"}`,
            description: ` ${dateStr} · ${game.version} · ${game.turnCount}턴${game.escaped ? " · 탈출" : ""}\n\n${snippet}`,
            imageUrl: `${PROD_DOMAIN}/og-image.png`,
            link: {
              mobileWebUrl: finalUrl,
              webUrl: finalUrl,
            },
          },
          buttons: [
            {
              title: shareUrl ? "디브리핑 전체 보기" : "캐쉬플로우 코치 열기",
              link: {
                mobileWebUrl: finalUrl,
                webUrl: finalUrl,
              },
            },
          ],
          // installTalk: true, // 카톡 앱 없을 때 설치 유도 (선택)
        });
      } catch (e) {
        console.error("카카오 공유 실패:", e);
        alert(" 카카오톡 공유에 실패했습니다.\n\n" + (e.message || "알 수 없는 오류") + "\n\n팝업 차단 또는 도메인 등록을 확인해주세요.");
      }
    })();
  };

  // PDF 다운로드 (브라우저 인쇄 다이얼로그 활용 - 한글 폰트 완벽 지원)
  const handlePrintPDF = () => {
    if (!text) return;

    const dateStr = game.date || new Date(game.dateTime || Date.now()).toLocaleDateString("ko-KR");
    const tierLabel = meta.name.replace(/\s*\((?:[0-9,]+\s*원|\$\d+)\)/, "");

    // 새 창 열어서 인쇄용 HTML 생성
    const printWindow = window.open("", "_blank", "width=800,height=900");
    if (!printWindow) {
      alert(" 팝업이 차단되었습니다. 브라우저 팝업 허용 후 다시 시도해주세요.");
      return;
    }

    // HTML 문자열 구성
    const escapeHtml = (s) => String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

    // 🆕 analysis(5단계 + Best/Worst 그래프 + 5가지 교훈)를 HTML로 변환
    const fmtNumLocal = (n) => new Intl.NumberFormat("en-US").format(n || 0);
    const turns = game?.turnCount || (game?.turnLog || []).length || 0;
    const phaseColors = ["#2E7D63", "#3A6EA5", "#6B5AA6", "#B87A14", "#C0392B"];

    let analysisHtml = "";
    if (analysis && (analysis.phases || analysis.lessons)) {
      // 1) 전 생애 자산 흐름 요약 (5단계 phases)
      if (Array.isArray(analysis.phases) && analysis.phases.length > 0) {
        analysisHtml += `<div class="section">
          <h2 class="section-title">전 생애 자산 흐름 요약</h2>
          <div class="phases">`;
        analysis.phases.forEach((p, i) => {
          const c = phaseColors[i] || "#666";
          analysisHtml += `
            <div class="phase">
              <div class="phase-header">
                <span class="phase-tag" style="background:${c}20;color:${c};">${escapeHtml(p.title || "")} (${escapeHtml(p.age || "")})</span>
                <span class="phase-turns">${escapeHtml(p.turns || "")}</span>
              </div>
              <div class="phase-cards">${escapeHtml(p.cards || "")}</div>
              <div class="phase-verdict" style="color:${c};">${escapeHtml(p.verdict || "")}</div>
            </div>`;
        });
        analysisHtml += `</div></div>`;
      }

      // 2) 최상의 선택 vs 최악의 선택 그래프
      const bp = analysis.bestPath || [];
      const wp = analysis.worstPath || [];
      if (bp.length > 0 && wp.length > 0) {
        const allTurns = Array.from(new Set([...bp.map(b => b.turn), ...wp.map(w => w.turn)])).sort((a, b) => a - b);
        const yearsPerTurn = Math.round(40 / Math.max(turns, 1) * 10) / 10;
        const ageAtTurn = (t) => Math.round(20 + (t - 0.5) * yearsPerTurn);
        const getValueAtTurn = (path, turn) => {
          let cf = 0, asset = 0, note = "";
          for (const p of path) {
            if (p.turn <= turn) { cf = p.cf || 0; asset = p.asset || 0; note = p.note || ""; }
            else break;
          }
          return { cf, asset, note };
        };
        const rows = allTurns.map(t => {
          const b = getValueAtTurn(bp, t);
          const w = getValueAtTurn(wp, t);
          const bEv = bp.find(p => p.turn === t);
          const wEv = wp.find(p => p.turn === t);
          return { turn: t, age: ageAtTurn(t), bCF: b.cf, wCF: w.cf, bNote: bEv?.note || "", wNote: wEv?.note || "" };
        });
        const maxCF = Math.max(...rows.flatMap(r => [Math.abs(r.bCF), Math.abs(r.wCF)]), 100);
        const lastRow = rows[rows.length - 1] || { bCF: 0, wCF: 0 };

        analysisHtml += `<div class="section">
          <h2 class="section-title">최상의 선택 vs 최악의 선택 (월 현금흐름)</h2>
          <div class="legend">
            <span class="legend-item"><span class="legend-bar" style="background:#2E7D63;"></span> 최상의 선택 (누적)</span>
            <span class="legend-item"><span class="legend-bar" style="background:#C0392B;"></span> 최악의 선택 (누적)</span>
          </div>
          <table class="graph-table">`;
        rows.forEach(r => {
          const bW = r.bCF === 0 ? 0 : Math.max(2, (Math.abs(r.bCF) / maxCF) * 100);
          const wW = r.wCF === 0 ? 0 : Math.max(2, (Math.abs(r.wCF) / maxCF) * 100);
          const fmtV = (v) => v === 0 ? "—" : (v >= 0 ? `+$${fmtNumLocal(Math.round(v))}` : `-$${fmtNumLocal(Math.abs(Math.round(v)))}`);
          analysisHtml += `
            <tr>
              <td class="g-turn">T${r.turn} ${r.age}세</td>
              <td class="g-bar">
                <div class="bar-row">
                  ${bW > 0 ? `<div class="bar best" style="width:${bW}%"></div>` : `<span class="bar-empty">—</span>`}
                  <span class="bar-val best-val">${fmtV(r.bCF)}</span>
                </div>
                <div class="bar-row">
                  ${wW > 0 ? `<div class="bar worst" style="width:${wW}%"></div>` : `<span class="bar-empty">—</span>`}
                  <span class="bar-val worst-val">${fmtV(r.wCF)}</span>
                </div>
                ${r.bNote ? `<div class="note best-note">▲ ${escapeHtml(r.bNote)}</div>` : ""}
                ${r.wNote ? `<div class="note worst-note">▼ ${escapeHtml(r.wNote)}</div>` : ""}
              </td>
            </tr>`;
        });
        analysisHtml += `</table>
          <div class="comparison">
            <div class="comp-box best-box"><div class="comp-label">최상의 선택</div><div class="comp-val">${lastRow.bCF >= 0 ? "+" : ""}$${fmtNumLocal(Math.round(lastRow.bCF))}/월</div></div>
            <div class="comp-vs">VS</div>
            <div class="comp-box worst-box"><div class="comp-label">최악의 선택</div><div class="comp-val">${lastRow.wCF >= 0 ? "+" : ""}$${fmtNumLocal(Math.round(lastRow.wCF))}/월</div></div>
          </div>
          <p class="comp-gap">같은 카드, 다른 선택 — 월 현금흐름 격차: <strong>$${fmtNumLocal(Math.abs(lastRow.bCF - lastRow.wCF))}</strong></p>
        </div>`;
      }

      // 3) 5가지 교훈
      if (Array.isArray(analysis.lessons) && analysis.lessons.length > 0) {
        analysisHtml += `<div class="section">
          <h2 class="section-title">이 게임이 가르쳐 준 5가지</h2>
          <ol class="lessons">`;
        analysis.lessons.forEach((lesson) => {
          analysisHtml += `<li>${escapeHtml(lesson)}</li>`;
        });
        analysisHtml += `</ol></div>`;
      }

      // 4) 부의 6계단 — 지금 내 위치 (2026-12-06 개편 · 웹 화면과 같은 구조)
      if (analysis.financialLevel) {
        const fl = analysis.financialLevel;
        const cur = Math.max(1, Math.min(6, Number(fl.level) || 1));
        const metaCur = WEALTH_LADDER[cur - 1];
        const tone = (fl.color && String(fl.color).startsWith("#")) ? fl.color : metaCur.color;
        const snap = fl.snapshot || null;
        const coverage = snap && snap.totalExpense > 0 ? snap.passiveIncome / snap.totalExpense : 0;

        const rows = [...WEALTH_LADDER].reverse().map((L) => {
          const isCurrent = L.n === cur;
          const isPast = L.n < cur;
          const indent = (L.n - 1) * 10;
          return `<div class="wl-row" style="margin-left:${indent}px;">
            <div class="wl-rail"><span class="wl-dot" style="color:${isCurrent ? "#FFFDF7" : (isPast ? "#FFFDF7" : L.color)};background:${isCurrent || isPast ? L.color : "#FFFFFF"};border-color:${isCurrent || isPast ? L.color : L.color + "55"};">${isPast ? "✓" : L.n}</span></div>
            <div class="wl-card ${isCurrent ? "current" : (isPast ? "past" : "future")}" style="${isCurrent ? `border:2px solid ${L.color};background:${L.soft};` : ""}">
              <div class="wl-name" style="${isCurrent ? `color:${L.color};` : ""}">${escapeHtml(L.easy)}${isCurrent ? ` <span class="wl-badge" style="background:${L.color};">● 지금 내 위치</span>` : ` <span class="wl-sub">${L.n}계단 · ${escapeHtml(L.official)}</span>`}</div>
              <div class="wl-plain">${escapeHtml(L.plain)}</div>
            </div>
          </div>`;
        }).join("");

        analysisHtml += `<div class="section wl-section">
          <h2 class="section-title">부의 6계단 — 지금 내 위치</h2>
          <p class="wl-lead">생활비를 ‘자산이 벌어다 주는 돈’이 얼마나 덮는지로 나눈 여섯 칸입니다. 위로 갈수록 자산이 더 많이 벌어다 줍니다.</p>
          <div class="wl-legend">✓ 지나온 칸 · ● 지금 · ○ 남은 칸</div>
          <div class="wl-ladder">${rows}</div>

          <div class="wl-now" style="border-left-color:${tone};background:${tone}0F;">
            <div class="wl-now-head"><span class="wl-now-label" style="color:${tone};">지금 내 위치</span><span class="wl-now-name">${cur}계단 · ${escapeHtml(metaCur.easy)}</span></div>
            <div class="wl-now-official">${escapeHtml(metaCur.official)}</div>
            ${snap ? `<div class="wl-metrics">
              <span>자산이 버는 돈 <b style="color:${tone};">$${fmtNumLocal(snap.passiveIncome)}</b>/월</span>
              <span>나가는 돈 <b>$${fmtNumLocal(snap.totalExpense)}</b>/월</span>
              <span>생활비의 <b style="color:${tone};">${Math.round(coverage * 100)}%</b></span>
            </div>` : ""}
            <p class="wl-status"><b>${escapeHtml(metaCur.plain)}</b>${fl.status && fl.status !== metaCur.plain ? `<br/>${escapeHtml(fl.status)}` : ""}</p>
          </div>

          <div class="wl-gate">
            <div class="wl-gate-label">다음 칸으로 가려면 — 이것 하나</div>
            <div class="wl-gate-text">${escapeHtml(metaCur.gate)}</div>
            ${cur < 6 && fl.kpi ? `<div class="wl-gate-now">지금: ${escapeHtml(fl.kpi.current)}</div>` : ""}
            ${fl.nextStep ? `<p class="wl-gate-next">${escapeHtml(String(fl.nextStep).replace(/\*\*/g, ""))}</p>` : ""}
          </div>

          ${Array.isArray(fl.guidance) && fl.guidance.length > 0 ? `<div class="wl-do">
            <div class="wl-do-label">이 계단에서 할 일</div>
            <ol>${fl.guidance.map(g => `<li>${escapeHtml(String(g).replace(/\*\*/g, ""))}</li>`).join("")}</ol>
          </div>` : ""}
        </div>`;

        // 5) 🛡️ 시장에 흔들리지 않는 3가지 원칙 (모든 단계 공통)
        analysisHtml += `<div class="section">
          <h2 class="section-title">시장에 흔들리지 않는 3가지 원칙</h2>
          <div class="principles">
            <div class="principle"><div class="p-num" style="color:#A9690F;">1. 기준점의 내재화</div><p>성공의 기준을 시장 지수나 친구의 수익률이 아니라, <strong>'어제의 나보다 얼마나 더 탄탄해졌는가'</strong>에 두세요.</p></div>
            <div class="principle"><div class="p-num" style="color:#276951;">2. 시간의 주권 되찾기</div><p>경제적 자유의 본질은 <strong>'하기 싫은 일을 하지 않아도 되는 상태'</strong>입니다. 내가 통제할 수 있는 범위(지출 관리, 자기 계발)에 집중하세요.</p></div>
            <div class="principle"><div class="p-num" style="color:#2F5F8F;">3. 자산보다 중요한 '시스템'</div><p>통장 잔고를 늘리는 것보다, 어떤 상황에서도 나를 지켜줄 <strong>재무적 시스템(보험·비상금·자동 저축)</strong>을 구축하세요.</p></div>
          </div>
        </div>`;
      }

      // 6) 최종 디브리핑 질문
      if (analysis.finalQuestion) {
        analysisHtml += `<div class="section final-q">
          <p class="final-label">최종 디브리핑 질문</p>
          <p class="final-text">${escapeHtml(analysis.finalQuestion)}</p>
        </div>`;
      }
    }

    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(tierLabel)} - ${escapeHtml(game.job || "")} ${escapeHtml(game.turnCount || 0)}턴</title>
  <style>
    @page {
      size: A4;
      margin: 20mm 18mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", -apple-system, sans-serif;
      color: #3a3a3a;
      line-height: 1.7;
      margin: 0;
      padding: 0;
      background: white;
    }
    .header {
      border-bottom: 3px solid ${meta.color};
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .title {
      font-size: 24px;
      font-weight: 900;
      color: ${meta.color};
      margin: 0 0 8px 0;
    }
    .subtitle {
      font-size: 12px;
      color: #666;
      margin: 0;
    }
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0 24px;
      font-size: 11px;
    }
    .meta-table td {
      padding: 6px 10px;
      border: 1px solid #ddd;
    }
    .meta-table td.label {
      background: #f5f5f5;
      font-weight: 700;
      width: 30%;
      color: #333;
    }
    .content {
      font-size: 13px;
      line-height: 1.85;
      white-space: pre-wrap;
      word-break: break-word;
      color: #222;
    }
    /* analysis 섹션 스타일 */
    .section { margin: 24px 0; padding: 16px; background: #f7f7f7; border-radius: 8px; page-break-inside: avoid; }
    .section-title { font-size: 14px; font-weight: 800; color: #222; margin: 0 0 12px; padding-bottom: 8px; border-bottom: 2px solid #e5e5e5; }
    .phases { display: flex; flex-direction: column; gap: 10px; }
    .phase { padding: 10px; background: white; border-radius: 6px; border-left: 3px solid #ddd; }
    .phase-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .phase-tag { padding: 3px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .phase-turns { font-size: 10px; color: #888; }
    .phase-cards { font-size: 11px; color: #555; margin-bottom: 4px; line-height: 1.6; }
    .phase-verdict { font-size: 11px; font-weight: 600; line-height: 1.6; }
    .legend { display: flex; gap: 16px; margin-bottom: 12px; font-size: 10px; }
    .legend-item { display: inline-flex; align-items: center; gap: 4px; }
    .legend-bar { display: inline-block; width: 14px; height: 8px; border-radius: 2px; }
    .graph-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    .graph-table td { padding: 6px 0; vertical-align: top; }
    .g-turn { font-size: 10px; color: #666; width: 70px; padding-right: 8px; font-weight: 600; }
    .g-bar { width: auto; }
    .bar-row { display: flex; align-items: center; gap: 6px; min-height: 12px; margin-bottom: 2px; }
    .bar { height: 8px; border-radius: 2px; }
    .bar.best { background: #2E7D63; }
    .bar.worst { background: #C0392B; }
    .bar-empty { display: inline-block; width: 14px; color: #999; font-size: 9px; }
    .bar-val { font-size: 9px; font-weight: 700; white-space: nowrap; }
    .best-val { color: #276951; }
    .worst-val { color: #AD3427; }
    .note { font-size: 9px; margin: 2px 0; padding-left: 4px; line-height: 1.4; }
    .best-note { color: #276951; }
    .worst-note { color: #AD3427; }
    .comparison { display: flex; align-items: center; justify-content: center; gap: 16px; margin: 12px 0; padding: 12px; background: white; border-radius: 6px; }
    .comp-box { text-align: center; padding: 8px 12px; }
    .comp-label { font-size: 10px; color: #888; margin-bottom: 4px; }
    .comp-val { font-size: 18px; font-weight: 800; }
    .best-box .comp-val { color: #276951; }
    .worst-box .comp-val { color: #AD3427; }
    .comp-vs { font-size: 14px; font-weight: 700; color: #999; }
    .comp-gap { text-align: center; font-size: 11px; color: #555; margin: 8px 0 0; }
    .lessons { padding-left: 20px; margin: 0; }
    .lessons li { font-size: 12px; line-height: 1.7; color: #333; margin-bottom: 8px; padding-left: 4px; }
    /* 부의 6계단 (wl-*) — 웹 화면과 같은 계단 구조, 인쇄에서도 안 깨지게 */
    .wl-section { background: #FFFDF8; border: 1px solid #EADFCB; }
    .wl-lead { font-size: 10.5px; color: #5E6A76; margin: 0 0 6px; line-height: 1.6; }
    .wl-legend { font-size: 8.5px; color: #8B95A0; margin-bottom: 8px; }
    .wl-ladder { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
    .wl-row { display: flex; align-items: stretch; gap: 6px; page-break-inside: avoid; }
    .wl-rail { width: 18px; flex: 0 0 18px; display: flex; justify-content: center; }
    .wl-dot { width: 17px; height: 17px; border-radius: 999px; border: 1.4px solid #ccc; font-size: 8.5px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
    .wl-card { flex: 1; min-width: 0; padding: 6px 9px; border-radius: 8px; border: 1px dashed #E4D8C5; }
    .wl-card.past { background: #FFFFFF99; opacity: 0.75; }
    .wl-card.future { background: transparent; }
    .wl-name { font-size: 10.5px; font-weight: 800; color: #23303B; line-height: 1.45; }
    .wl-card.current .wl-name { font-size: 12px; }
    .wl-sub { font-size: 8px; font-weight: 500; color: #8B95A0; }
    .wl-badge { color: #FFFDF7; font-size: 8px; font-weight: 800; padding: 1.5px 6px; border-radius: 999px; white-space: nowrap; }
    .wl-plain { font-size: 9.5px; color: #5E6A76; line-height: 1.5; margin-top: 1px; word-break: keep-all; }
    .wl-now { padding: 10px 12px; border-radius: 9px; border: 1px solid #E4D8C5; border-left-width: 4px; margin-bottom: 10px; page-break-inside: avoid; }
    .wl-now-head { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
    .wl-now-label { font-size: 9px; font-weight: 900; letter-spacing: 0.04em; }
    .wl-now-name { font-size: 13px; font-weight: 900; color: #23303B; }
    .wl-now-official { font-size: 8.5px; color: #8B95A0; margin-top: 1px; }
    .wl-metrics { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .wl-metrics span { font-size: 9px; color: #38434F; background: #FFFFFFB0; border: 1px solid #E4D8C5; border-radius: 5px; padding: 2.5px 6px; }
    .wl-status { font-size: 10px; color: #37444F; line-height: 1.6; margin: 6px 0 0; word-break: keep-all; }
    .wl-gate { padding: 10px 12px; border-radius: 9px; background: #FBF1DC; border: 1px solid #E6CB91; margin-bottom: 10px; page-break-inside: avoid; }
    .wl-gate-label { font-size: 8.5px; font-weight: 900; color: #8C6412; letter-spacing: 0.04em; }
    .wl-gate-text { font-size: 12.5px; font-weight: 900; color: #23303B; line-height: 1.45; margin-top: 3px; word-break: keep-all; }
    .wl-gate-now { font-size: 8.5px; color: #8A6A2E; margin-top: 2px; }
    .wl-gate-next { font-size: 9px; color: #6E5A33; line-height: 1.55; margin: 5px 0 0; word-break: keep-all; }
    .wl-do { margin-bottom: 2px; page-break-inside: avoid; }
    .wl-do-label { font-size: 9.5px; font-weight: 800; color: #23303B; margin-bottom: 4px; }
    .wl-do ol { padding-left: 18px; margin: 0; }
    .wl-do li { font-size: 9.5px; line-height: 1.6; color: #37444F; margin-bottom: 3px; word-break: keep-all; }

    .principles { display: flex; flex-direction: column; gap: 8px; }
    .principle { padding: 10px 12px; background: white; border-radius: 6px; border-left: 3px solid #e5e5e5; }
    .principle .p-num { font-size: 11px; font-weight: 700; margin-bottom: 4px; }
    .principle p { font-size: 10px; color: #444; margin: 0; line-height: 1.5; }
    .DUMMY_HOOK { display: none; }
    .final-q { background: #eff6ff; border-left: 4px solid #3A6EA5; }
    .final-label { font-size: 11px; font-weight: 700; color: #3A6EA5; margin: 0 0 6px; }
    .final-text { font-size: 14px; font-weight: 700; color: #222; line-height: 1.7; margin: 0; }
    .feedback-divider { margin: 30px 0 16px; padding-top: 16px; border-top: 2px solid #e5e5e5; font-size: 12px; font-weight: 700; color: ${meta.color}; }
    .footer {
      margin-top: 40px;
      padding-top: 16px;
      border-top: 1px solid #ddd;
      font-size: 10px;
      color: #888;
      text-align: center;
    }
    .print-btn {
      position: fixed;
      top: 16px;
      right: 16px;
      padding: 10px 20px;
      background: ${meta.color};
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    }
    .guide {
      position: fixed;
      top: 60px;
      right: 16px;
      padding: 10px 14px;
      background: #7A5A12;
      border: 1px solid #8C6412;
      border-radius: 6px;
      font-size: 11px;
      color: #78350f;
      max-width: 260px;
    }
    @media print {
      .print-btn, .guide { display: none !important; }
    }
  </style>
</head>
<body>
  <button class="print-btn" onclick="window.print()"> 인쇄 / PDF 저장</button>
  <div class="guide">
     <strong>PDF 저장 방법:</strong><br>
    인쇄 창에서 "대상"을 <strong>"PDF로 저장"</strong>으로 선택하세요.
  </div>

  <div class="header">
    <h1 class="title">${escapeHtml(meta.icon)} ${escapeHtml(tierLabel)}</h1>
    <p class="subtitle">캐쉬플로우 보드게임 디브리핑</p>
  </div>

  <table class="meta-table">
    <tr>
      <td class="label">게임 일시</td>
      <td>${escapeHtml(dateStr)}</td>
    </tr>
    <tr>
      <td class="label">버전</td>
      <td>${escapeHtml(game.version || "")}</td>
    </tr>
    <tr>
      <td class="label">직업</td>
      <td>${escapeHtml(game.job || "")}</td>
    </tr>
    <tr>
      <td class="label">턴 수</td>
      <td>${escapeHtml(game.turnCount || 0)}턴</td>
    </tr>
    ${game.escaped ? `
    <tr>
      <td class="label">결과</td>
      <td>탈출 성공${game.escapeTimeSec ? ` (${Math.floor(game.escapeTimeSec/60)}분 ${game.escapeTimeSec%60}초)` : ""}</td>
    </tr>` : ""}
    ${generatedAt ? `
    <tr>
      <td class="label">분석 생성일</td>
      <td>${escapeHtml(new Date(generatedAt).toLocaleString("ko-KR"))}</td>
    </tr>` : ""}
  </table>

  ${analysisHtml}

  ${analysisHtml ? `<div class="feedback-divider">코칭 메시지</div>` : ""}
  <div class="content">${escapeHtml(text)}</div>

  <div class="footer">
    국제캐쉬플로우강사협회 · 대표 정윤후 · 생성: Claude AI<br>
    Robert Kiyosaki Official Korea & Japan Partner
  </div>

  <script>
    // 페이지 로드 즉시 인쇄 다이얼로그 자동 표시 (선택사항)
    window.onload = () => {
      setTimeout(() => {
        // 자동 인쇄 다이얼로그는 주석 처리 - 사용자가 원할 때 버튼 클릭하도록
        // window.print();
      }, 500);
    };
  </script>
</body>
</html>`;

    printWindow.document.write(html);
    printWindow.document.close();
  };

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
          width: "100%", maxWidth: 540, background: "var(--surface)",
          borderRadius: 16, border: `1px solid ${meta.color}40`,
          padding: 20, maxHeight: "90vh", display: "flex", flexDirection: "column",
        }}
      >
        {/* 헤더 */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "flex-start",
          marginBottom: 14, paddingBottom: 14, borderBottom: "1px solid var(--border)",
        }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 900, color: meta.color, margin: 0 }}>
              {meta.icon} {meta.name}
            </h3>
            <p style={{ fontSize: 11, color: "var(--text-2)", margin: "4px 0 0" }}>
              {game.version} · {game.job} · {game.turnCount}턴
              {savedReplay && generatedAt && (
                <span style={{ marginLeft: 6, padding: "2px 6px", borderRadius: 4, background: "#3A6EA520", color: "#4A76A0", fontSize: 9, fontWeight: 700 }}>
                  저장본 · {new Date(generatedAt).toLocaleString("ko-KR")}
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

        {/* ═══ 3티어 선택 — 화면 맨 위에서 무엇을 볼지 고른다 ═══ */}
        {!loading && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 9.5, color: "var(--text-2)", marginBottom: 6, lineHeight: 1.5 }}>
              <strong style={{ color: "#2E7D63" }}>무료</strong> ⊂ <strong style={{ color: "#3A6EA5" }}>상세</strong> ⊂{" "}
              <strong style={{ color: "#B87A14" }}>프리미엄</strong> — 위 단계를 열면 앞 단계 내용이 모두 함께 나옵니다.
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {planCards.map((plan) => {
                const active = plan.key === (tier === "analysis" ? "free" : tier);
                return (
                  <button
                    key={plan.key}
                    type="button"
                    onClick={() => onSelectTier?.(plan.key)}
                    aria-pressed={active}
                    style={{
                      textAlign: "left", padding: "8px 8px 7px", borderRadius: 10,
                      border: `1.5px solid ${active ? plan.tone : plan.tone + "38"}`,
                      background: active ? plan.tone + "16" : "transparent",
                      cursor: onSelectTier ? "pointer" : "default",
                      display: "flex", flexDirection: "column", gap: 2,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <Doodle name={plan.icon} size={11} tone={plan.tone} />
                      <span style={{ fontSize: 10, fontWeight: 900, color: plan.tone }}>{plan.title}</span>
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 900, color: "var(--text-1)" }}>{plan.price}</span>
                    <span style={{ fontSize: 7.6, color: "var(--text-3)" }}>{plan.stack}</span>
                    <span style={{
                      alignSelf: "flex-start", marginTop: 1, padding: "1px 6px", borderRadius: 999,
                      fontSize: 7.4, fontWeight: 800,
                      color: active ? "#FFFDF7" : plan.tone,
                      background: active ? plan.tone : plan.tone + "14",
                      border: `1px solid ${plan.tone}40`,
                    }}>
                      {active ? "보는 중" : plan.included ? "보기" : "잠금 해제"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 🆕 성향 궤적 — 이 화면에서도 지난 판과의 위치를 바로 본다 */}
        {!loading && !error && trajectoryPoints.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <PersonaTrajectoryCard
              points={trajectoryPoints}
              summary={summarizeTrajectory(trajectoryPoints)}
              title="성향 궤적"
              subtitle="지난 판들과 이어서 그린 위치 · X축 안정 → 도전 · Y축 저성취 → 고성취"
              compact
              embedded
            />
          </div>
        )}

        {/* 본문 */}
        <div style={{ flex: 1, overflowY: "auto", minHeight: 100 }}>
          {loading && (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-3)" }}>
              <div style={{ fontSize: 24, marginBottom: 12 }}></div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>
                {tier === "free" ? "요약 생성 중..." : "AI 분석 중..."}
              </div>
              <div style={{ fontSize: 10, color: "var(--text-2)" }}>
                {tier !== "free" && "10~30초 정도 소요됩니다"}
              </div>
            </div>
          )}

          {error && (
            <div style={{
              padding: "16px 18px", borderRadius: 10,
              background: "#9E443620", border: "1px solid #AD342750",
              color: "#B4574A", fontSize: 12, lineHeight: 1.7,
              whiteSpace: "pre-wrap", wordBreak: "break-word",
            }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8, color: "#B4574A" }}>
                 총평 생성 불가
              </div>
              <div style={{ color: "#8C6412" }}>{error}</div>
            </div>
          )}

          {!loading && !error && (text || (tier === "analysis" && analysis) || freeSummary) && (
            <>
              {/* 🎟️ 무료(자동) 기본 브리핑 — 어떤 단계를 골라도 항상 표시 */}
              {freeSummary && (
                <div style={{
                  marginBottom: 16, padding: "14px 16px", borderRadius: 12,
                  background: "linear-gradient(160deg, #FFFDF7 0%, #F7F2E4 100%)",
                  border: "1px solid #2E7D6330",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#2E7D6318", color: "#2E7D63" }}>
                      무료 (자동)
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-2)" }}>기본 브리핑</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-1b)", lineHeight: 1.8, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {freeSummary}
                  </div>
                </div>
              )}
              {/* 풀 분석 (5단계 + Best/Worst 그래프 + 5가지 교훈 + 6 Levels + 3원칙) */}
              {analysis && (analysis.phases || analysis.lessons || analysis.financialLevel) && (
                <div style={{ marginBottom: 20 }}>
                  <AnalysisReport
                    analysis={analysis}
                    turns={game?.turnCount || (game?.turnLog || []).length || 0}
                    gameSnapshot={game}
                  />
                </div>
              )}

              {/* 🎟️ 누적: 프리미엄을 열면 상세 코칭도 함께 (있을 때) */}
              {tier === "premium" && detailText && (
                <div style={{
                  marginBottom: 16, padding: "13px 15px", borderRadius: 12,
                  background: "var(--bg)", border: "1px solid #3A6EA530",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#3A6EA514", color: "#3A6EA5" }}>
                      상세 (4,900원) · 포함
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-1b)", lineHeight: 1.75, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {detailText}
                  </div>
                </div>
              )}

              {/* 텍스트 피드백 (상세/프리미엄만, analysis·free는 위에서 표시) */}
              {tier !== "analysis" && tier !== "free" && text && (() => {
                // 🆕 프리미엄(premium)일 때만 페르소나 분리 + 카드형 시각화
                // (DebriefSection과 동일한 처리)
                const isPremium = tier === "premium";
                const { cleanedText, personaData } = isPremium
                  ? extractPersonaFromText(text)
                  : { cleanedText: text, personaData: null };

                return (
                  <div style={{
                    paddingTop: analysis ? 20 : 0,
                    borderTop: analysis ? "1px solid var(--border)" : "none",
                  }}>
                    {analysis && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: meta.color, marginBottom: 12 }}>
                         코칭 메시지
                      </div>
                    )}

                    {isPremium ? (
                      // 프리미엄: 카드형 시각화
                      <FeedbackSections text={cleanedText} />
                    ) : (
                      // 요약/상세: plain text
                      <div style={{
                        fontSize: 13, color: "var(--text-1b)", lineHeight: 1.7,
                        whiteSpace: "pre-wrap", wordBreak: "break-word",
                      }}>
                        {cleanedText}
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
                  </div>
                );
              })()}
            </>
          )}
        </div>

        {/* 다운로드/복사 버튼 (결과 있을 때만) */}
        {!loading && !error && (text || (tier === "analysis" && analysis)) && (
          <div style={{
            marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border)",
          }}>
            {/* 1줄: PDF (가장 추천) */}
            <button
              onClick={handlePrintPDF}
              style={{
                width: "100%", padding: "10px 14px", borderRadius: 8,
                border: `1px solid ${meta.color}`,
                background: `linear-gradient(135deg, ${meta.color}30, ${meta.color}20)`,
                color: meta.color,
                cursor: "pointer", fontSize: 13, fontWeight: 800,
                marginBottom: 6,
              }}
            > PDF로 저장 (인쇄 → PDF)</button>

            {/* 2줄: 통합 공유 버튼 (URL 복사 우선 + 카카오 보조) */}
            <div style={{ marginBottom: 6 }}>
              <ShareButtonGroup
                context="MyHistory"
                shareData={{
                  gameKey: game?.key || game?.id || null,
                  version: game?.version || null,
                  job: game?.job || "캐쉬플로우",
                  turnCount: game?.turnCount || 0,
                  escaped: game?.escaped || false,
                  datePlayed: (() => {
                    // 날짜를 항상 ISO 형식 (YYYY-MM-DD)로 변환
                    // Supabase DATE 컬럼은 ISO 형식만 허용
                    try {
                      // 1순위: dateTime이 있으면 그걸로 ISO 변환
                      if (game?.dateTime) {
                        return new Date(game.dateTime).toISOString().slice(0, 10);
                      }
                      // 2순위: game.date가 있으면 파싱 시도
                      if (game?.date) {
                        // "2026. 4. 30. " 같은 한국식 포맷 정리
                        const cleaned = game.date.replace(/\s/g, "").replace(/\.$/, "");
                        // "2026.4.30" → "2026-04-30"
                        const parts = cleaned.split(".").filter(Boolean);
                        if (parts.length === 3) {
                          const [y, m, d] = parts;
                          return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
                        }
                        // 그냥 Date로 파싱 시도
                        const parsed = new Date(game.date);
                        if (!isNaN(parsed.getTime())) {
                          return parsed.toISOString().slice(0, 10);
                        }
                      }
                      // 3순위: 오늘 날짜 폴백
                      return new Date().toISOString().slice(0, 10);
                    } catch {
                      return new Date().toISOString().slice(0, 10);
                    }
                  })(),
                  analysis: game?.debrief?.analysis || analysis || null,
                  feedbackText: text,
                  feedbackTier: meta?.tier ?? null,
                  personaKey: game?.debrief?.personaKey || null,
                  personaName: game?.debrief?.personaName || null,
                }}
                kakaoTemplate={{
                  title: `${meta?.icon || ""} ${(meta?.name || "디브리핑").replace(/\s*\(\$\d+\)/, "")} - ${game?.job || "캐쉬플로우"}`,
                  description: ` ${game?.date || "최근"} · ${game?.version || ""} · ${game?.turnCount || 0}턴${game?.escaped ? " · 탈출" : ""}`,
                }}
              />
            </div>

            {/* 3줄: 보조 다운로드 */}
            <div style={{ display: "flex", gap: 6 }}>
              <button
                onClick={() => handleDownload("txt")}
                style={{
                  flex: 1, padding: "7px 10px", borderRadius: 8,
                  border: `1px solid ${meta.color}40`,
                  background: `${meta.color}10`, color: meta.color,
                  cursor: "pointer", fontSize: 10, fontWeight: 700,
                }}
              > TXT</button>
              <button
                onClick={() => handleDownload("md")}
                style={{
                  flex: 1, padding: "7px 10px", borderRadius: 8,
                  border: `1px solid ${meta.color}40`,
                  background: `${meta.color}10`, color: meta.color,
                  cursor: "pointer", fontSize: 10, fontWeight: 700,
                }}
              ><Doodle name="memo" size={13} /> MD</button>
              <button
                onClick={handleCopy}
                style={{
                  flex: 1, padding: "7px 10px", borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)", color: "var(--text-3)",
                  cursor: "pointer", fontSize: 10, fontWeight: 700,
                }}
              ><Doodle name="clipboard" size={13} /> 복사</button>
            </div>
          </div>
        )}

        {/* 하단 안내 */}
        {!loading && !error && text && savedReplay && (
          <div style={{
            marginTop: 10, fontSize: 10, color: "var(--text-2)", textAlign: "center",
          }}>
            ℹ 저장된 결과입니다. 언제든 다시 불러올 수 있습니다.
          </div>
        )}
        {!loading && !error && text && !savedReplay && (
          <div style={{
            marginTop: 10, fontSize: 10, color: "#3F7C61", textAlign: "center",
          }}>
             디브리핑 결과가 저장되었습니다. 이후에는 API 재호출 없이 즉시 표시됩니다.
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════
   🎮 게임 기록 모달 - 턴 로그 + 자산 + 자금 상세 표시
═══════════════════════════════════════════════════ */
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
