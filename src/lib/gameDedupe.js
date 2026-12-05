"use client";

/**
 * gameDedupe.js — 한 플레이 = 한 기록 (중복 기록 병합)
 *
 * 배경
 *  · 예전에는 자동저장(gameSession)과 "게임 저장" 버튼이 각각 다른 키
 *    (`game:<playerId>:<Date.now()>`)로 저장해, 한 판이 목록에 2건으로 보였다.
 *  · 저장 키를 플레이 세션 단위(playSessionId의 시작 시각)로 고정한 뒤에도,
 *    그 전에 쌓인 중복 기록은 남아 있다.
 *
 * 이 모듈은 목록에 보이기 직전에 같은 판의 기록을 하나로 합친다.
 *  · 병합은 "보여 주기"만 한다 — 원본 키를 지우지 않는다(되돌릴 수 없는 삭제 금지).
 *  · 기준: 턴 수가 더 많은(= 더 최신) 쪽을 대표로, 디브리핑(총평·티어별 피드백)은
 *    양쪽에서 살아있는 값을 합친다.
 */

// 같은 판으로 볼 최대 시간 차 (세션 ID가 없는 옛 기록용)
const SAME_PLAY_WINDOW_MS = 12 * 60 * 60 * 1000;

function timeOf(g) {
  const raw = g?.ts ?? g?.dateTime ?? g?.savedAt ?? g?.createdAt;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string" && /^\d{10,}$/.test(raw)) return Number(raw);
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t : 0;
}

function sessionOf(g) {
  const raw = g?.playSessionId || g?.sessionId || null;
  return typeof raw === "string" && raw ? raw : null;
}

// 실제 저장·활동 시각 (ts는 이제 세션 시작 시각이므로 dateTime도 함께 본다)
function activityOf(g) {
  const dt = g?.dateTime ? Date.parse(g.dateTime) : NaN;
  return Math.max(timeOf(g), Number.isFinite(dt) ? dt : 0);
}

function ownerOf(g) {
  const raw =
    g?.user_id ||
    g?.userId ||
    (g?.playerId && g.playerId !== "solo" ? g.playerId : null) ||
    g?.saveLog?.savedByUserId ||
    null;
  return raw ? String(raw) : null;
}

function turnsOf(g) {
  return Array.isArray(g?.turnLog) ? g.turnLog.filter(Boolean) : [];
}

function jobOf(g) {
  return g?.job || g?.jobData?.name || g?.jobAtEscape || "";
}

function turnSignature(t) {
  if (!t || typeof t !== "object") return "";
  return JSON.stringify([
    t.turn ?? null,
    t.cellType ?? null,
    t.boardPos ?? null,
    t.passedPaydays ?? null,
    t.dealType ?? null,
    t.action ?? null,
    t.card?.name ?? t.card?.title ?? t.card?.sub ?? t._assetName ?? null,
    t.dice ?? null,
  ]);
}

function commonPrefixLength(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && turnSignature(a[i]) === turnSignature(b[i])) i += 1;
  return i;
}

function generatedTsOf(entry) {
  const raw = entry?.generatedAt || entry?.at || null;
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * 디브리핑 데이터 병합 — 티어별로 더 최신(generatedAt) 값을 살린다.
 * 총평(analysis)은 analysisAt이 더 최신인 쪽을 쓴다.
 */
export function mergeDebriefData(a, b) {
  if (!a) return b || null;
  if (!b) return a;

  const feedback = { ...(a.feedback || {}), ...(b.feedback || {}) };
  for (const tier of ["free", "detail", "premium"]) {
    const x = a?.feedback?.[tier] || null;
    const y = b?.feedback?.[tier] || null;
    if (!x) feedback[tier] = y;
    else if (!y) feedback[tier] = x;
    else feedback[tier] = generatedTsOf(y) > generatedTsOf(x) ? y : x;
  }

  const ax = a?.analysis || null;
  const ay = b?.analysis || null;
  let analysis = ax || ay;
  let analysisAt = a?.analysisAt || b?.analysisAt || null;
  if (ax && ay) {
    const tx = Date.parse(a.analysisAt || "") || 0;
    const ty = Date.parse(b.analysisAt || "") || 0;
    if (ty > tx) {
      analysis = ay;
      analysisAt = b.analysisAt || analysisAt;
    } else {
      analysis = ax;
      analysisAt = a.analysisAt || analysisAt;
    }
  }

  return {
    ...a,
    ...b,
    analysis,
    analysisAt,
    feedback,
    editHistory: [...(a.editHistory || []), ...(b.editHistory || [])].slice(-50),
  };
}

/**
 * 두 기록이 같은 판인지 판정한다.
 *  · 둘 다 playSessionId가 있으면 그것만 믿는다.
 *  · 없으면: 같은 사용자 + 같은 직업·버전 + 턴 로그가 한쪽이 다른 쪽의 앞부분(prefix)
 *    이고, 턴 시각(타이머 경과초) 또는 저장 시각이 가까워야 한다.
 */
export function isSamePlay(a, b) {
  if (!a || !b) return false;
  if (a.key && b.key && a.key === b.key) return true;

  const sa = sessionOf(a);
  const sb = sessionOf(b);
  if (sa && sb) return sa === sb;

  const oa = ownerOf(a);
  const ob = ownerOf(b);
  if (oa && ob && oa !== ob) return false;

  const ja = jobOf(a);
  const jb = jobOf(b);
  if (!ja || !jb || ja !== jb) return false;

  const va = a.version || "";
  const vb = b.version || "";
  if (va && vb && va !== vb) return false;

  const ta = turnsOf(a);
  const tb = turnsOf(b);
  if (!ta.length || !tb.length) return false;

  const prefix = commonPrefixLength(ta, tb);
  if (prefix < Math.min(ta.length, tb.length)) return false;

  // 턴 시각 대조 — 같은 판이면 같은 턴의 타이머 경과초가 거의 같다.
  const checks = [];
  for (let i = 0; i < Math.min(ta.length, tb.length); i += 1) {
    const x = ta[i]?.time;
    const y = tb[i]?.time;
    if (typeof x === "number" && typeof y === "number") {
      checks.push(Math.abs(x - y) <= 2);
    }
  }
  if (checks.length >= 1) {
    return checks.filter(Boolean).length * 2 >= checks.length;
  }

  // 시각 정보가 없으면 저장 시각이 가까운지로 판단
  const da = timeOf(a);
  const db = timeOf(b);
  if (!da || !db) return false;
  return Math.abs(da - db) <= SAME_PLAY_WINDOW_MS;
}

/**
 * 같은 판의 기록 묶음 → 대표 기록 1건.
 * 대표는 턴 수가 가장 많은 기록(동률이면 더 최근 저장), 디브리핑은 합친다.
 */
function mergeGroup(group) {
  if (group.length === 1) return group[0];

  const sorted = [...group].sort((a, b) => {
    const byTurns = turnsOf(b).length - turnsOf(a).length;
    if (byTurns !== 0) return byTurns;
    return activityOf(b) - activityOf(a);
  });

  const base = sorted[0];
  // 카드에 보이는 날짜는 "가장 최근에 저장된" 기록 기준
  const latest = [...group].sort((a, b) => activityOf(b) - activityOf(a))[0];
  let debrief = null;
  for (const g of sorted) {
    debrief = mergeDebriefData(debrief, g.debriefData || null);
  }

  const keys = group.map((g) => g.key).filter(Boolean);

  return {
    ...base,
    dateTime: latest?.dateTime || base.dateTime,
    date: latest?.date ?? base.date,
    time: latest?.time ?? base.time,
    debriefData: debrief || base.debriefData,
    // 병합으로 사라진 기록의 키 (삭제·이어쓰기 때 참고용)
    _mergedKeys: keys,
    _mergedCount: group.length,
  };
}

/**
 * 게임 목록에서 같은 판의 중복 기록을 하나로 합친다.
 * @param {Array} list MyHistoryTab의 games 등 저장 기록 배열
 * @returns {Array} 중복이 제거된 새 배열 (입력은 변경하지 않는다)
 */
export function dedupeGameRecords(list = []) {
  const arr = (Array.isArray(list) ? list : []).filter(Boolean);
  if (arr.length < 2) return arr.slice();

  const used = new Array(arr.length).fill(false);
  const out = [];

  for (let i = 0; i < arr.length; i += 1) {
    if (used[i]) continue;
    const group = [arr[i]];
    for (let j = i + 1; j < arr.length; j += 1) {
      if (used[j]) continue;
      if (isSamePlay(group[0], arr[j]) || isSamePlay(group[group.length - 1], arr[j])) {
        used[j] = true;
        group.push(arr[j]);
      }
    }
    out.push(mergeGroup(group));
  }

  return out;
}
