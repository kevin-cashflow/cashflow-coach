"use client";

/**
 * personaTrajectory.js — 다회 플레이 사분면 궤적 데이터
 *
 * 저장된 게임(turnLog)에서 페르소나 3축 점수를 즉석 역산해
 * "1회차 → 2회차 → 3회차…" 위치를 한 선으로 잇기 위한 데이터를 만든다.
 *
 *  · 과거에 저장된 게임도 turnLog만 있으면 지금의 진단 알고리즘으로 다시 계산한다.
 *    (앱이 진단 로직을 개선하면 과거 기록도 새 기준으로 다시 찍힌다 — 저장된 점수를 쓰지 않는다)
 *  · 저장본에 없는 재무 필드(totalExpense, salary 등)는 직업표로 복원한다.
 */

import { diagnosePersona, personaMapPosition } from "@/components/pdf/personaDiagnosis";
import { estimateSalary, estimateTotalExpense, findJob } from "./jobFinance";

/** 저장된 게임 객체 → diagnosePersona 입력 */
export function gameToPersonaInput(game = {}) {
  const g = game || {};
  const turnLog = Array.isArray(g.turnLog) ? g.turnLog : [];
  const assets = Array.isArray(g.assets) ? g.assets : [];
  const jobName = g.job || g.jobAtEscape || g.jobData?.name || "";
  const job = g.jobData || findJob(jobName) || null;
  const babies = Number(g.babies) || 0;
  const bankLoan = Number(g.bankLoan) || 0;
  const loanInterest =
    g.loanInterest != null ? Number(g.loanInterest) : Math.round(bankLoan * 0.1);

  const passiveIncome = Number(g.totalCF ?? g.passiveIncome ?? 0) || 0;

  const totalExpense =
    Number(g.totalExpense) > 0
      ? Number(g.totalExpense)
      : Number(g.expense) > 0
        ? Number(g.expense)
        : estimateTotalExpense({ jobName, babies, bankLoan, loanInterest });

  const startSalary =
    Number(g.salary) || Number(g.startSalary) || estimateSalary(jobName) || 0;

  const assetValue = assets.reduce(
    (s, a) => s + (Number(a?.value) || Number(a?.price) || 0),
    0
  );
  const totalAssets =
    Number(g.totalAssets) > 0 ? Number(g.totalAssets) : assetValue + (Number(g.cash) || 0);

  return {
    turnLog,
    gameData: {
      escaped: !!g.escaped,
      escapeTurn: g.escapeTurn || (g.escaped ? turnLog.length : null),
      passiveIncome,
      totalExpense: totalExpense || 1,
      startSalary: startSalary || 1,
      totalAssets,
      totalDebt: Number(g.totalDebt) || bankLoan,
      cash: Number(g.cash) || 0,
      assets,
      jobName,
      jobLabel: job?.name || jobName,
    },
  };
}

function gameTimestamp(g) {
  const raw = g?.ts ?? g?.dateTime ?? g?.savedAt;
  if (typeof raw === "number") return raw;
  // DB id(ts)는 숫자 문자열로 저장된다 (예: "1764900000000")
  if (typeof raw === "string" && /^\d{10,}$/.test(raw)) return Number(raw);
  const t = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

function gameKeyOf(g) {
  return g?.key || (g?.ts != null ? `game:${g.playerId || "solo"}:${g.ts}` : null);
}

/**
 * 게임 배열 → 사분면 궤적 점 배열 (오래된 순)
 *
 * @param {Array} games 저장된 게임들 (MyHistoryTab의 games, localStorage 스냅샷 등)
 * @param {Object} [opts]
 * @param {number} [opts.limit=12] 최근 몇 판까지 그릴지
 * @param {Object} [opts.currentGame] 아직 저장 전인 현재 게임 (디브리핑 화면)
 * @param {Object} [opts.currentLabel] 현재 게임 라벨 (기본 "이번 판")
 * @returns {Array<{index,label,A,S,activity,activityScore,personaKey,personaName,personaId,color,turnCount,job,ts,A_breakdown}>}
 */
export function computeTrajectory(games = [], opts = {}) {
  const { limit = 12, currentGame = null, currentLabel = "이번 판" } = opts;

  // key/ts 중복 제거
  const seen = new Set();
  const list = [];
  for (const g of Array.isArray(games) ? games : []) {
    if (!g) continue;
    const turnLog = g.turnLog || g.game_state?.turnLog;
    if (!Array.isArray(turnLog) || turnLog.length === 0) continue; // 역산 불가한 기록은 건너뛴다
    const key = gameKeyOf(g) || `anon:${gameTimestamp(g)}:${turnLog.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(g);
  }

  list.sort((a, b) => gameTimestamp(a) - gameTimestamp(b));

  // 같은 플레이가 자동 저장 + "게임 저장"으로 두 번 기록되는 경우가 있다.
  // 턴 로그 지문이 같으면 한 판으로 보고 최신 기록만 남긴다 (궤적에 점이 겹쳐 보이지 않게).
  const fingerprint = (g) => {
    const tl = g.turnLog || [];
    return [
      g.job || g.jobData?.name || "",
      tl.length,
      g.cash ?? "",
      g.totalCF ?? "",
      JSON.stringify(tl.map((t) => [t.turn, t.cellType, t.action, t._assetName || t.card?.sub, t._buyCost, t.dice, t.boardPos])),
    ].join("|");
  };
  const byFp = new Map();
  for (const g of list) {
    byFp.set(fingerprint(g), g); // 뒤(최신)가 덮어쓴다
  }
  const deduped = Array.from(byFp.values()).sort((a, b) => gameTimestamp(a) - gameTimestamp(b));

  const withCurrent = [...deduped];
  if (currentGame) {
    const hasCurrent = currentGame.key && seen.has(currentGame.key);
    if (!hasCurrent) withCurrent.push({ ...currentGame, __isCurrent: true });
  }

  const sliced = withCurrent.slice(-limit);

  return sliced.map((g, i) => {
    const { turnLog, gameData } = gameToPersonaInput(g);
    const d = diagnosePersona(turnLog, gameData);
    const info = d.personaInfo || {};
    const ts = gameTimestamp(g);
    const dateLabel = ts
      ? new Date(ts).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })
      : null;

    return {
      index: i + 1,
      label: g.__isCurrent
        ? currentLabel
        : dateLabel
          ? `${dateLabel}`
          : `${i + 1}회차`,
      roundLabel: `${i + 1}회차`,
      A: d.scores.A,
      S: d.scores.S,
      challenge: d.scores.challenge,
      // 🗺️ 8대 성향 바운더리 안의 좌표 (성향과 점 위치를 일치시킨다)
      map: personaMapPosition(info.key, {
        A: d.scores.A,
        S: d.scores.S,
        challenge: d.scores.challenge,
      }),
      activity: d.scores.activity,
      activityScore: d.scores.activityScore,
      personaKey: info.key || null,
      personaId: info.id || null,
      personaName: info.name || "진단 불가",
      isWarning: !!info.isWarning,
      isSpecial: !!info.isSpecial,
      color: info.color || "#8C6412",
      turnCount: turnLog.length,
      job: gameData.jobLabel || "",
      ts,
      isCurrent: !!g.__isCurrent,
      metrics: d.metrics,
    };
  });
}

/**
 * localStorage에 백업된 game:* 기록에서 궤적용 게임 배열을 만든다.
 * (디브리핑 화면처럼 저장 목록을 불러오지 않은 곳에서 사용 — 동기, 즉답)
 */
export function gamesFromLocalStorage(max = 30, ownerId = null) {
  if (typeof localStorage === "undefined") return [];
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("game:")) continue;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const data = JSON.parse(raw);
        if (!Array.isArray(data?.turnLog) || data.turnLog.length === 0) continue;
        // 🔒 다른 계정이 이 브라우저에 남긴 기록은 궤적에 넣지 않는다
        const owner = data.user_id || data.saveLog?.savedByUserId || null;
        if (ownerId && owner && owner !== ownerId) continue;
        out.push({ key: k, ...data });
      } catch {}
    }
  } catch {}
  return out.slice(0, max);
}

/** 궤적 전체를 한 줄로 요약 (차트 아래 설명문) */
export function summarizeTrajectory(points = []) {
  if (!points.length) return "";
  if (points.length === 1) {
    const p = points[0];
    return `첫 기록: ${p.personaName} · 성취 ${p.A} · 도전 ${p.challenge ?? 100 - p.S}`;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const dA = last.A - first.A;
  const dC = (last.challenge ?? 100 - last.S) - (first.challenge ?? 100 - first.S);
  const trend = (v) => (v > 4 ? "상승" : v < -4 ? "하락" : "유지");
  return `${points.length}판 기록 · 성취도 ${trend(dA)}(${first.A}→${last.A}) · 도전성 ${trend(dC)}(${first.challenge ?? 100 - first.S}→${last.challenge ?? 100 - last.S})`;
}
