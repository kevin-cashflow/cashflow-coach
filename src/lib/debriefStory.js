/**
 * debriefStory.js — 단일 스토리형 디브리핑의 '사실 계산기' (2026-12-06)
 *
 * 왜 필요한가
 *  - 케빈 님 지시: 무료·상세·프리미엄으로 나누지 말고, 게임이 저장한 턴별 시간·자산
 *    매수/매도·순서·재정상황을 정밀하게 읽어 **부자 아빠 화자의 긴 스토리** 하나로 쓴다.
 *  - 숫자는 LLM이 지어내면 안 된다. 판에서 실제로 계산되는 값(시간·현금·현금흐름·
 *    놓친 자산의 필요 자금)을 여기서 확정하고, 프롬프트에는 이 사실만 건넨다.
 *
 * 시간의 법칙 (세계관 3장)
 *  - 게임 1분 = 현실 1년. 턴 기록의 `time`(경과 초)이 있으면 매수~매도 사이 초를
 *    60으로 나눠 '몇 년 보유'였는지 계산한다. 시간이 없는 옛 저장본은 턴 수로 환산한다.
 *
 * 순수 함수만 둔다(React 없음). 단위 테스트에서 그대로 불러 쓸 수 있다.
 */

import { parseMoneyValue } from "./freeDebrief";
import { computeGameState } from "./gameStateEngine";
import { JOBS } from "./jobFinance";
import {
  normalizeAssetList,
  sumAssetValue,
  sumAssetDebt,
  assetLoanAmount,
  countCompletedTurns,
} from "./portfolioMath";

export const DEBRIEF_STORY_KEY = "story";
export const SECONDS_PER_YEAR = 60; // 1분 = 1년

const money0 = (n) => {
  const v = Math.round(Math.abs(Number(n) || 0));
  return `$${v.toLocaleString("en-US")}`;
};

const signedMoney = (n) => {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? "−" : ""}${money0(v)}`;
};

/** 카드 이름 — sub(짧은 이름) 우선, 없으면 desc 앞부분 */
export const storyCardName = (card) => {
  const raw = String(card?.sub || card?.desc || "")
    .split(/\s+[-–—]\s+|\s*[(\[]/)[0]
    .trim();
  return raw.length > 28 ? `${raw.slice(0, 28)}…` : raw;
};

/** 부동산·사업은 착수금(down), 주식은 주당 가격(price) — 라벨을 정확히 붙인다 */
export const storyDealLabel = (card) => {
  const name = storyCardName(card) || "그 물건";
  const hasDown = card?.down != null && String(card.down).trim() !== "";
  const down = parseMoneyValue(card?.down);
  const price = parseMoneyValue(card?.price);
  if (hasDown && (down > 0 || price > 0)) return `착수금 ${money0(down)}짜리 ${name}`;
  if (price > 0) return `주당 ${money0(price)}짜리 ${name}`;
  return name;
};

const isDealOffer = (t) => {
  const dt = String(t?.dealType || "");
  const ct = String(t?.cellType || "");
  if (!t?.card) return false;
  if (/MARKET/i.test(dt) || ct === "MARKET") return false;
  return /DEAL|Capital Gain|CashFlow/i.test(dt)
    || ["OPPORTUNITY", "SMALL_DEAL", "BIG_DEAL", "DEAL1", "DEAL2"].includes(ct);
};

const isBuy = (t) => String(t?.action || "").toLowerCase() === "buy";
const isPass = (t) => {
  const a = String(t?.action || "").toLowerCase();
  return !a || a === "pass" || a === "na" || a === "hold";
};

/** 필요한 현금 — 착수금이 있으면 착수금, 없으면 1주 가격 */
const requiredCash = (card) => {
  const hasDown = card?.down != null && String(card.down).trim() !== "";
  const down = parseMoneyValue(card?.down);
  if (hasDown && down > 0) return down;
  const price = parseMoneyValue(card?.price || card?.cost);
  return price > 0 ? price : 0;
};

const jobOf = (gameSnapshot) => {
  if (gameSnapshot?.jobData && gameSnapshot.jobData.salary != null) return gameSnapshot.jobData;
  const name = gameSnapshot?.job;
  return JOBS.find((j) => j.name === name) || null;
};

const jobNameOf = (job, gameSnapshot) => job?.name || gameSnapshot?.job || "";

const sumAssets = (assets) => sumAssetValue(assets);

/**
 * 한 판의 사실을 정밀하게 계산한다.
 * @param {{turnLog?:Array, results?:Array, turns?:number, gameSnapshot?:Object, startAge?:number}} input
 */
export function analyzeGameStory({ turnLog = null, results = null, turns = 0, gameSnapshot = null, startAge = 25 } = {}) {
  const rawLog = Array.isArray(turnLog) && turnLog.length > 0
    ? turnLog
    : (Array.isArray(results) ? results.map((r) => ({
        turn: r.turn,
        cellType: r.cell?.type || r.cellType,
        dealType: r.dealType,
        card: r.card || null,
        action: r.card?._action || r.action,
        shares: r.card?._shares || r.shares,
        time: r.time ?? r.decisionSec ?? null,
      })) : []);

  const totalTurns = countCompletedTurns(rawLog) || Number(turns) || rawLog.reduce((m, t) => Math.max(m, Number(t?.turn) || 0), 0) || rawLog.length;
  const start = Number.isFinite(Number(startAge)) ? Number(startAge) : 25;
  const yearsPerTurn = totalTurns > 0 ? Math.round((40 / totalTurns) * 10) / 10 : 2;

  // ── 턴별 현금·현금흐름 재계산 (엔진과 같은 규칙) ──
  const job = jobOf(gameSnapshot);
  const initialLoan = Number(gameSnapshot?.initialLoan) || 0;
  const states = [];
  try {
    for (let i = 0; i < rawLog.length; i++) {
      const s = computeGameState(job, rawLog.slice(0, i), { initialLoan });
      states.push({
        cash: Number(s?.cash) || 0,
        totalCF: Number(s?.totalCF) || 0,
        totalExpense: Number(s?.totalExpense) || 0,
        assetsCount: Array.isArray(s?.assets) ? s.assets.length : 0,
      });
    }
  } catch {
    /* 엔진 계산 실패 시 빈 상태 — 나머지 계산은 계속 */
  }
  const stateAt = (i) => states[i] || { cash: 0, totalCF: 0, totalExpense: 0, assetsCount: 0 };

  // ── 시간 축 ──
  // ⚠️ Number(null) === 0 이다. 초시계를 켜지 않은 판(time=null)을
  //    "0초"로 읽으면 모든 판이 '0분 0초'가 된다 — null/빈 값은 반드시 걸러 낸다.
  const rawTimes = rawLog.map((t) => {
    const v = t?.time;
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  });
  // ⏱ 자리를 비운 시간은 판의 시간이 아니다.
  //    초시계는 게임을 시작한 순간부터 흐르므로, 중간에 앱을 닫아 두면
  //    "1177분" 같은 값이 남는다. 결정과 결정 사이는 최대 5분까지만 센다.
  const MAX_GAP_SEC = 300;
  let acc = 0;
  const times = rawTimes.map((v, i) => {
    if (v == null) return null;
    if (i === 0) { acc = 0; return 0; }
    const prev = rawTimes[i - 1];
    const gap = prev == null ? 0 : Math.max(0, Math.min(v - prev, MAX_GAP_SEC));
    acc += gap;
    return acc;
  });
  const hasTime = times.some((v) => v != null && v > 0) || (rawTimes.filter((v) => v != null).length > 1);
  const lastTime = hasTime ? Math.max(...times.filter((v) => v != null)) : null;

  const ageAtTurn = (turn) => Math.round(start + ((Number(turn) || 1) - 0.5) * yearsPerTurn);

  // ── 매수·매도 짝 ──
  const buys = [];
  const sells = [];
  rawLog.forEach((t, i) => {
    if (isBuy(t)) {
      const cf = Number(t?._cf) || parseMoneyValue(t?.card?.cf);
      const cost = Number(t?._buyCost) || parseMoneyValue(t?.card?.down) || parseMoneyValue(t?.card?.price);
      buys.push({
        index: i,
        turn: Number(t.turn) || i + 1,
        age: ageAtTurn(t.turn),
        time: times[i],
        name: storyCardName(t.card) || String(t?._assetName || "자산"),
        label: storyDealLabel(t.card),
        type: String(t?._assetType || (/\b주식\b|stock/i.test(String(t?.dealType)) ? "주식" : "부동산")),
        cost,
        cf,
        loan: Number(t?._loan) || 0,
        shares: Number(t?._shares) || null,
        stockPrice: parseMoneyValue(t?._stockPrice ?? t?.card?.price),
        assetId: t?._assetId || null,
        cashBefore: Math.max(0, stateAt(i).cash),
        cfBefore: stateAt(i).totalCF,
      });
    }
    const sellish = String(t?.action || "").toLowerCase() === "sell"
      || ["STOCK_SELL", "EXT_SELL"].includes(String(t?.cellType || ""));
    if (sellish) {
      sells.push({
        index: i,
        turn: Number(t.turn) || i + 1,
        time: times[i],
        name: storyCardName(t.card) || String(t?._stockName || t?._assetName || "자산"),
        assetId: t?._sellAssetId || null,
        qty: Number(t?._sellQty ?? t?._shares ?? t?.shares) || null,
        sellPrice: parseMoneyValue(t?._sellPrice ?? t?.card?.price),
        cf: Number(t?._assetCF) || 0,
      });
    }
  });

  // 매도와 매수 연결 (assetId 우선, 없으면 이름)
  const held = [];
  const usedSells = new Set();
  for (const b of buys) {
    let match = sells.find((s) => !usedSells.has(s.index) && s.assetId && b.assetId && s.assetId === b.assetId);
    if (!match) match = sells.find((s) => !usedSells.has(s.index) && s.name && b.name && s.name === b.name && s.index > b.index);
    if (match) usedSells.add(match.index);

    const endSec = match?.time ?? lastTime;
    const startSec = b.time;
    // 매도 기록이 없으면 '끝까지 들고 있었다' — 마지막 턴까지의 시간으로 센다.
    // 마지막 턴에 산 경우 초 차이가 0이 되므로, 그때는 턴 수로 환산한다.
    const heldSecondsRaw = (Number.isFinite(startSec) && Number.isFinite(endSec) && endSec > startSec)
      ? endSec - startSec
      : null;
    const heldSeconds = heldSecondsRaw;
    const turnSpan = match
      ? Math.max(1, match.turn - b.turn)
      : Math.max(1, totalTurns - b.turn + 1);
    const heldYears = heldSeconds != null
      ? Math.max(0, Math.round((heldSeconds / SECONDS_PER_YEAR) * 10) / 10)
      : Math.max(0, Math.round((turnSpan * yearsPerTurn) * 10) / 10);

    const realizedGain = match && b.stockPrice > 0 && match.sellPrice > 0
      ? (match.sellPrice - b.stockPrice) * (match.qty || b.shares || 1)
      : null;

    held.push({
      ...b,
      sold: !!match,
      sellTurn: match?.turn ?? null,
      sellTime: match?.time ?? null,
      heldSeconds,
      heldYears,
      holdBasis: heldSeconds != null ? "time" : "turns",
      realizedGain,
      sellPrice: match?.sellPrice ?? null,
      qty: match?.qty ?? b.shares,
    });
  }

  // ── 가장 좋았던 선택 ──
  const bestBuy = held.slice().sort((a, b) => {
    const score = (h) => (h.cf * 10) + (h.heldYears > 0 ? Math.min(h.heldYears, 40) : 0) + ((h.realizedGain || 0) / 5000);
    return score(b) - score(a);
  })[0] || null;

  // ── 놓친 자산 ──
  const missedAll = [];
  rawLog.forEach((t, i) => {
    if (!isDealOffer(t) || !isPass(t)) return;
    const needed = requiredCash(t.card);
    // 현금이 마이너스로 남은 옛 기록도 있다 — 사람에게 보이는 값은 0으로 둔다
    const cash = Math.max(0, stateAt(i).cash);
    const cf = parseMoneyValue(t.card?.cf);
    const price = parseMoneyValue(t.card?.price);
    missedAll.push({
      turn: Number(t.turn) || i + 1,
      age: ageAtTurn(t.turn),
      time: times[i],
      name: storyCardName(t.card) || "자산",
      label: storyDealLabel(t.card),
      kind: String(t.dealType || ""),
      needed,
      cash,
      shortfall: Math.max(0, needed - cash),
      affordable: needed > 0 && cash >= needed,
      cfAfter: stateAt(i).totalCF + cf,
      cf,
      assetValue: price || parseMoneyValue(t.card?.down),
      cashAfter: needed > 0 ? cash - needed : cash,
    });
  });

  // 현금이 없어서 못 산 것 — 가장 큰 기회(현금흐름)부터
  const missedUnaffordable = missedAll
    .filter((m) => !m.affordable && m.needed > 0)
    .sort((a, b) => (b.cf - a.cf) || (b.shortfall - a.shortfall))
    .slice(0, 4);
  // 살 돈이 있었는데 넘긴 것 — 현금흐름이 큰 순
  const missedAffordable = missedAll
    .filter((m) => m.affordable)
    .sort((a, b) => (b.cf - a.cf) || (b.needed - a.needed))
    .slice(0, 4);

  // ── 소비·시장 온도 ──
  const doodads = [];
  rawLog.forEach((t) => {
    if (String(t?.cellType || "") !== "DOODAD" && String(t?.dealType || "") !== "DOODAD") return;
    const amount = Number(t?._amount) || parseMoneyValue(t?.card?.amount || t?.card?.cost);
    if (amount > 0) doodads.push({ turn: Number(t.turn), name: storyCardName(t.card) || "지출", amount });
  });
  const doodadTotal = doodads.reduce((s, d) => s + d.amount, 0);
  const biggestDoodad = doodads.slice().sort((a, b) => b.amount - a.amount)[0] || null;

  const marketTurns = rawLog.filter((t) => String(t?.cellType || "") === "MARKET" || /MARKET/i.test(String(t?.dealType || ""))).length;
  const charityYes = rawLog.filter((t) => t?.cellType === "CHARITY" && t?.donated === true).length;
  const charityNo = rawLog.filter((t) => t?.cellType === "CHARITY" && t?.donated === false).length;
  const babies = rawLog.filter((t) => t?.cellType === "BABY").length;

  // ── 마지막 재정상황 ──
  const lastState = states[states.length - 1] || stateAt(rawLog.length);
  const finalCash = Number(gameSnapshot?.cash ?? lastState.cash) || 0;
  const finalCF = Number(gameSnapshot?.totalCF ?? lastState.totalCF) || 0;
  const finalExpense = Number(gameSnapshot?.totalExpense ?? lastState.totalExpense) || 0;
  const finalAssets = sumAssets(gameSnapshot?.assets);
  const bankLoan = Number(gameSnapshot?.bankLoan) || 0;
  const assetDebt = sumAssetDebt(gameSnapshot?.assets);
  const finalDebt = bankLoan + assetDebt;
  // 자산별 대출 — '빚이 없다'는 말이 나오지 않도록 무엇에 붙은 빚인지 사실로 남긴다
  const debtAssets = normalizeAssetList(gameSnapshot?.assets)
    .filter((a) => assetLoanAmount(a) > 0)
    .map((a) => ({
      name: String(a?.name || a?.card?.sub || "자산"),
      loan: assetLoanAmount(a),
    }));
  const escaped = !!gameSnapshot?.escaped;
  const peRatio = finalExpense > 0 ? Math.round((finalCF / finalExpense) * 100) / 100 : 0;

  return {
    startAge: start,
    totalTurns,
    yearsPerTurn,
    totalYears: 40,
    job: jobNameOf(job, gameSnapshot),
    hasTime,
    lastTime,
    elapsedMinutes: lastTime != null ? Math.round((lastTime / 60) * 10) / 10 : null,
    buys: held,
    sells,
    bestBuy,
    missedAll,
    missedUnaffordable,
    missedAffordable,
    missedCount: missedAll.length,
    offersSeen: rawLog.filter(isDealOffer).length,
    boughtCount: buys.length,
    doodads,
    doodadTotal,
    biggestDoodad,
    marketTurns,
    charityYes,
    charityNo,
    babies,
    finalCash,
    finalCF,
    finalExpense,
    finalAssets,
    assetCount: normalizeAssetList(gameSnapshot?.assets).length,
    bankLoan,
    assetDebt,
    finalDebt,
    debtAssets,
    peRatio,
    escaped,
    lastState,
  };
}

/**
 * 사실 → 프롬프트에 넣는 한국어 블록.
 * LLM은 이 값만 쓴다. 없는 값은 문장에서 뺀다.
 */
export function buildStoryFactsText(facts) {
  if (!facts) return "";
  const f = facts;
  const lines = [];

  lines.push(`[판의 뼈대]`);
  lines.push(`- ${f.startAge}세에서 시작해 40년을 산 판. ${f.totalTurns}턴, 1턴 = ${f.yearsPerTurn}년.`);
  if (f.hasTime && f.lastTime != null) {
    lines.push(`- 실제로는 ${Math.floor(f.lastTime / 60)}분 ${f.lastTime % 60}초 동안 진행됐다. 이 앱의 규칙으로 1분이 1년이다.`);
  } else {
    lines.push(`- 이 판은 초시계 기록이 남지 않아 시간은 턴 수로만 계산한다(1턴 = ${f.yearsPerTurn}년).`);
  }
  lines.push(`- 마지막 재정: 현금 ${signedMoney(f.finalCash)} · 자산이 데려다주는 돈 월 ${money0(f.finalCF)} · 월 지출 ${money0(f.finalExpense)}`);
  if (f.finalDebt > 0) {
    const parts = [];
    if (f.bankLoan > 0) parts.push(`은행·신용대출 ${money0(f.bankLoan)}`);
    if (f.assetDebt > 0) parts.push(`부동산·사업 자산에 붙은 대출 ${money0(f.assetDebt)}`);
    lines.push(`- 부채: 총 ${money0(f.finalDebt)} (${parts.join(" + ")}).`);
    for (const d of f.debtAssets || []) {
      lines.push(`  · ${d.name} 대출 ${money0(d.loan)}`);
    }
    lines.push("- 이 판에는 실제로 빚이 있다. '빚이 없습니다'라고 쓰지 않는다. 위 부채를 무엇에 쓴 빚인지 사실대로 말한다.");
  } else {
    lines.push(`- 부채: 없음 (은행 대출·자산 담보 대출 모두 0).`);
  }
  lines.push(`- 보유 자산 ${f.assetCount ?? 0}개 · 자산 매매가 합계 ${money0(f.finalAssets)}`);
  lines.push(`- 기회 카드 ${f.offersSeen}번 중 ${f.boughtCount}번 샀다. ${f.missedCount}번은 넘겼다.`);
  if (f.escaped) lines.push(`- 이 판에서 쥐경주를 탈출했다.`);
  lines.push("");

  if (f.buys.length > 0) {
    lines.push(`[산 자산과 보유 시간]`);
    for (const h of f.buys) {
      const timeBit = h.heldSeconds != null
        ? `${h.heldSeconds}초 = ${h.heldYears}년 보유`
        : `약 ${h.heldYears}년 보유(턴 기준)`;
      const stateBit = h.sold
        ? `매도함${h.realizedGain != null ? `, 차익 ${signedMoney(h.realizedGain)}` : ""}`
        : `끝까지 보유`;
      const cfBit = h.cf > 0 ? `월 ${money0(h.cf)}를 데려다줌` : `월 현금흐름 0`;
      const loanBit = h.loan > 0 ? `, 대출 ${money0(h.loan)}` : "";
      lines.push(`- ${h.turn}턴 · ${h.age}세 · ${h.label} — ${cfBit}${loanBit}. ${timeBit}. ${stateBit}.`);
    }
    lines.push("");
  }

  if (f.bestBuy) {
    const b = f.bestBuy;
    lines.push(`[가장 좋았던 선택 — 앱이 계산한 1순위]`);
    lines.push(`- ${b.turn}턴 · ${b.age}세 · ${b.label}. 월 ${money0(b.cf)}. ${b.heldSeconds != null ? `${b.heldSeconds}초 = ${b.heldYears}년 보유` : `약 ${b.heldYears}년 보유`}. ${b.sold ? "매도함" : "끝까지 보유"}.`);
    lines.push("");
  }

  if (f.missedUnaffordable.length > 0) {
    lines.push(`[현금이 없어서 못 산 자산]`);
    for (const m of f.missedUnaffordable) {
      lines.push(`- ${m.turn}턴 · ${m.age}세 · ${m.label} — 필요 ${money0(m.needed)}, 그때 현금 ${money0(m.cash)}, ${money0(m.shortfall)} 모자랐다. 월 ${money0(m.cf)}가 붙는 자산이었다.`);
    }
    lines.push("");
  }

  if (f.missedAffordable.length > 0) {
    lines.push(`[살 돈이 있었는데 넘긴 자산 — 샀다면 달라졌을 숫자]`);
    for (const m of f.missedAffordable) {
      lines.push(`- ${m.turn}턴 · ${m.age}세 · ${m.label} — 필요 ${money0(m.needed)}, 그때 현금 ${money0(m.cash)}. 샀다면 현금은 ${signedMoney(m.cashAfter)}, 현금흐름은 월 ${money0(m.cfAfter)}가 됐다.`);
    }
    lines.push("");
  }

  if (f.marketTurns > 0) lines.push(`[시장] 시장 카드 ${f.marketTurns}번.`);
  if (f.babies > 0) lines.push(`[가족] 아이 카드 ${f.babies}번 — 고정지출이 늘고 돌봄이 필요한 큰 변화.`);
  if (f.charityYes + f.charityNo > 0) lines.push(`[기부] 기부 카드 ${f.charityYes + f.charityNo}번 중 ${f.charityYes}번 기부.`);
  if (f.doodadTotal > 0) {
    lines.push(`[지출] 두댓(소비) 합계 ${money0(f.doodadTotal)}${f.biggestDoodad ? `, 가장 큰 것은 ${f.biggestDoodad.name} ${money0(f.biggestDoodad.amount)}` : ""}.`);
  }
  lines.push("");

  return lines.join("\n");
}
