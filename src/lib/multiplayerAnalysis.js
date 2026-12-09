/**
 * multiplayerAnalysis.js — 한 테이블(2~6명) 실시간 판 전체 타임라인 분석기
 *
 * 핵심 목적 (2026-12-10 케빈 님 설계):
 * 1. 판 전체에서 마켓·기회 카드가 몇 번 나왔는지 집계 (시장 유동성/기회 밀도).
 * 2. 다른 플레이어가 마켓 카드를 뽑았을 때, 그 시점에 내가 보유 중이던 자산이 있었는지
 *    시간별로 대조하고, 판매하지 않고 버틴(미매도) 횟수와 장면을 카운팅한다.
 * 3. 방장의 전체 타임라인 데이터를 받아 개인 디브리핑 프롬프트에 넣을 팩트 블록을 만든다.
 */

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function formatElapsedLabel(sec) {
  const s = Math.max(0, Math.round(toNum(sec, 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}분 ${String(r).padStart(2, "0")}초` : `${r}초`;
}

/**
 * PlayMode의 turnLog entry 1건을 방 타임라인 이벤트 형태로 정규화한다.
 */
export function normalizeTurnEntryToRoomEvent(entry, { playerName, elapsedSec = 0 } = {}) {
  if (!entry || typeof entry !== "object") return null;

  const cellType = String(entry.cellType || entry.type || "").toUpperCase();
  const actionRaw = String(entry.action || "").toLowerCase();
  const cardName =
    entry.card?.name ||
    entry.card?.title ||
    entry.cardName ||
    entry.soldAsset?.name ||
    entry.assetName ||
    "";
  const cardCategory =
    entry.cardCategory ||
    entry.dealType ||
    (cellType === "MARKET" ? "market" : cellType === "OPPORTUNITY" ? "opportunity" : cellType.toLowerCase());

  let eventType = "turn";
  let action = actionRaw || "triggered";

  if (cellType === "MARKET" || cardCategory === "market") {
    eventType = "market";
    if (entry.soldAsset || actionRaw === "sell") action = "sold";
    else action = "triggered";
  } else if (cellType === "OPPORTUNITY" || cellType === "DEAL" || entry.dealType) {
    eventType = "opportunity";
    if (actionRaw === "buy" || entry.bought) action = "bought";
    else if (actionRaw === "pass") action = "passed";
    else if (actionRaw === "sell_rights" || entry.rightsSold) action = "rights_sold";
  } else if (cellType === "ASSET_SELL" || actionRaw === "sell" || entry.soldAsset) {
    eventType = "asset_sell";
    action = "sold";
  } else if (cellType === "ASSET_BUY" || actionRaw === "buy") {
    eventType = "asset_buy";
    action = "bought";
  } else if (cellType === "DOODAD") {
    eventType = "doodad";
  } else if (cellType === "CHARITY") {
    eventType = "charity";
  } else if (cellType === "BABY") {
    eventType = "baby";
  } else if (cellType === "DOWNSIZED") {
    eventType = "downsize";
  } else if (cellType === "LOAN" || actionRaw === "loan") {
    eventType = "loan";
  } else if (cellType === "ESCAPE" || entry.escaped) {
    eventType = "escape";
  }

  const amount = toNum(
    entry.amount ??
      entry.price ??
      entry.downPayment ??
      entry.soldAsset?.sellPrice ??
      entry.card?.cost ??
      0,
    0
  );
  const cashflowDelta = toNum(entry.cfDelta ?? entry.cashflowDelta ?? entry.card?.cashflow ?? 0, 0);

  return {
    player_name: playerName || "참여자",
    turn_number: toNum(entry.turn, 0),
    elapsed_sec: Math.max(0, Math.round(toNum(elapsedSec, 0))),
    event_type: eventType,
    card_category: String(cardCategory || ""),
    card_name: String(cardName || ""),
    action,
    amount,
    cashflow_delta: cashflowDelta,
    cash_after: entry.cashAfter != null ? toNum(entry.cashAfter, 0) : null,
    total_cf_after: entry.totalCFAfter != null ? toNum(entry.totalCFAfter, 0) : null,
    summary: String(entry.transaction || entry.summary || `${cellType || "턴"} 진행`),
    payload: {
      cellType,
      dealType: entry.dealType || null,
      cardType: entry.card?.type || entry.assetType || null,
      soldAsset: entry.soldAsset || null,
      shares: entry.shares || null,
      escaped: Boolean(entry.escaped),
    },
  };
}

function inferAssetKind(ev) {
  const ct = String(ev?.payload?.cardType || ev?.card_category || "").toLowerCase();
  const name = String(ev?.card_name || "").toLowerCase();
  if (ct.includes("stock") || ct.includes("주식") || name.includes("주식") || ev?.payload?.shares) return "stock";
  if (ct.includes("gold") || name.includes("금화") || name.includes("코인")) return "commodity";
  return "realestate";
}

function doesMarketMatchAsset(marketEv, asset) {
  const mName = String(marketEv?.card_name || marketEv?.summary || "").toLowerCase();
  const aName = String(asset?.name || "").toLowerCase();
  if (!mName) return true; // 마켓 상세명이 없으면 일반 마켓 기회로 본다
  if (mName.includes("금화") || mName.includes("금")) return asset.kind === "commodity" || aName.includes("금");
  if (mName.includes("주식") || mName.includes("ok4u") || mName.includes("gro4us") || mName.includes("my2u") || mName.includes("on2u")) {
    return asset.kind === "stock" || (aName && mName.includes(aName.slice(0, 3)));
  }
  if (mName.includes("3br") || mName.includes("주택") || mName.includes("콘도") || mName.includes("아파트") || mName.includes("듀플렉스") || mName.includes("토지") || mName.includes("부동산")) {
    return asset.kind === "realestate";
  }
  return true;
}

/**
 * 방장의 전체 타임라인 데이터를 바탕으로 특정 플레이어(myUserId) 관점의
 * 시장 빈도, 타인 마켓 카드와 내 미매도 카운팅, 타인 턴 연관성을 분석한다.
 */
export function analyzeRoomTimelineForPlayer({ room = null, players = [], events = [], myUserId }) {
  const sorted = [...(Array.isArray(events) ? events : [])].sort((a, b) => {
    const dt = toNum(a.elapsed_sec, 0) - toNum(b.elapsed_sec, 0);
    if (dt !== 0) return dt;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });

  const me = (players || []).find((p) => p.user_id === myUserId) || null;
  const myName = me?.player_name || "나";

  let totalMarkets = 0;
  let myMarkets = 0;
  let otherMarkets = 0;

  let totalOpportunities = 0;
  let smallDeals = 0;
  let bigDeals = 0;
  let totalBought = 0;
  let totalPassed = 0;

  const myHeldAssets = []; // { name, kind, boughtSec, turnNumber }
  const mySellEvents = [];
  const otherMarketCandidates = []; // { ev, heldAssetsSnapshot }
  const otherHighlights = [];
  const myHostComments = [];
  const otherHostComments = [];

  for (const ev of sorted) {
    const isMe = ev.user_id === myUserId;
    const evType = String(ev.event_type || "");
    const act = String(ev.action || "");

    if (evType === "host_comment") {
      const targetSummary = ev.payload?.targetSummary || ev.card_name || "";
      const item = {
        elapsedSec: toNum(ev.elapsed_sec, 0),
        elapsedLabel: formatElapsedLabel(ev.elapsed_sec),
        turnNumber: toNum(ev.turn_number, 0),
        playerName: ev.player_name || "참여자",
        targetSummary,
        comment: String(ev.summary || "").trim(),
      };
      if (item.comment) {
        if (isMe) myHostComments.push(item);
        else otherHostComments.push(item);
      }
      continue;
    }

    if (evType === "market") {
      totalMarkets += 1;
      if (isMe) myMarkets += 1;
      else otherMarkets += 1;
    }

    if (evType === "opportunity") {
      totalOpportunities += 1;
      const deal = String(ev.card_category || ev.payload?.dealType || "").toLowerCase();
      if (deal.includes("big") || deal === "deal2") bigDeals += 1;
      else smallDeals += 1;
      if (act === "bought") totalBought += 1;
      else if (act === "passed") totalPassed += 1;
    }

    // 내 보유 자산 타임라인 추적
    if (isMe) {
      if ((evType === "opportunity" && act === "bought") || evType === "asset_buy") {
        const assetName = ev.card_name || ev.summary || "자산";
        myHeldAssets.push({
          name: assetName,
          kind: inferAssetKind(ev),
          boughtSec: toNum(ev.elapsed_sec, 0),
          turnNumber: toNum(ev.turn_number, 0),
        });
      }
      if (evType === "asset_sell" || (evType === "market" && act === "sold") || ev.payload?.soldAsset) {
        const soldName = ev.payload?.soldAsset?.name || ev.card_name || "";
        mySellEvents.push({
          sec: toNum(ev.elapsed_sec, 0),
          turnNumber: toNum(ev.turn_number, 0),
          name: soldName,
        });
        const idx = myHeldAssets.findIndex((a) => !soldName || a.name.includes(soldName) || soldName.includes(a.name));
        if (idx >= 0) myHeldAssets.splice(idx, 1);
      }
    } else {
      // 타인 마켓 카드 발생 시, 현재 내 보유 자산과 매칭되는 항목 스냅샷
      if (evType === "market" && myHeldAssets.length > 0) {
        const matching = myHeldAssets.filter((a) => doesMarketMatchAsset(ev, a));
        if (matching.length > 0) {
          otherMarketCandidates.push({
            elapsedSec: toNum(ev.elapsed_sec, 0),
            elapsedLabel: formatElapsedLabel(ev.elapsed_sec),
            actorName: ev.player_name || "다른 참가자",
            turnNumber: toNum(ev.turn_number, 0),
            cardName: ev.card_name || "마켓 카드",
            summary: ev.summary || "",
            heldAssetNames: matching.map((m) => m.name),
          });
        }
      }

      // 타인 주요 변곡점 (매수/권리판매/탈출)
      if (
        (evType === "opportunity" && (act === "bought" || act === "rights_sold")) ||
        evType === "escape" ||
        ev.payload?.escaped
      ) {
        otherHighlights.push({
          elapsedSec: toNum(ev.elapsed_sec, 0),
          elapsedLabel: formatElapsedLabel(ev.elapsed_sec),
          actorName: ev.player_name || "다른 참가자",
          turnNumber: toNum(ev.turn_number, 0),
          eventType: evType,
          action: act,
          cardName: ev.card_name || "",
          summary: ev.summary || "",
        });
      }
    }
  }

  // 타인 마켓 직후 120초 이내에 내가 매도했는지 대조하여 '매도' vs '미매도(보유 유지)' 구분
  let heldOnOtherMarketCount = 0;
  let soldOnOtherMarketCount = 0;
  const otherMarketTimeline = otherMarketCandidates.map((cand) => {
    const soldSoon = mySellEvents.some(
      (s) => s.sec >= cand.elapsedSec && s.sec <= cand.elapsedSec + 120
    );
    if (soldSoon) {
      soldOnOtherMarketCount += 1;
      return { ...cand, outcome: "sold" };
    }
    heldOnOtherMarketCount += 1;
    return { ...cand, outcome: "held" };
  });

  const participantSummaries = (players || []).map((p) => ({
    userId: p.user_id,
    name: p.player_name,
    job: p.job || "",
    turns: toNum(p.current_turn, 0),
    cash: toNum(p.cash, 0),
    totalCF: toNum(p.total_cf, 0),
    totalAssets: toNum(p.total_assets, 0),
    totalDebt: toNum(p.total_debt, 0),
    escaped: Boolean(p.escaped),
    isMe: p.user_id === myUserId,
  }));

  return {
    roomCode: room?.code || "",
    roomTitle: room?.title || "",
    playerCount: participantSummaries.length,
    myName,
    totalEvents: sorted.length,
    marketStats: {
      totalMarkets,
      myMarkets,
      otherMarkets,
      heldOnOtherMarketCount,
      soldOnOtherMarketCount,
    },
    opportunityStats: {
      totalOpportunities,
      smallDeals,
      bigDeals,
      totalBought,
      totalPassed,
    },
    otherMarketTimeline,
    otherHighlights: otherHighlights.slice(0, 12),
    myHostComments,
    otherHostComments: otherHostComments.slice(0, 12),
    participantSummaries,
  };
}

/**
 * 디브리핑 LLM 프롬프트에 넣을 '한 판 전체 타임라인' 팩트 블록.
 */
export function buildRoomContextPromptBlock(analysis) {
  if (!analysis || !analysis.playerCount) return "";

  const {
    marketStats,
    opportunityStats,
    otherMarketTimeline,
    otherHighlights,
    myHostComments = [],
    otherHostComments = [],
    participantSummaries,
  } = analysis;

  const lines = [
    "═══════════════════════════════════════════════════",
    ` 한 테이블 ${analysis.playerCount}명 실시간 연동 판 전체 데이터 (방장 관제 타임라인)`,
    "═══════════════════════════════════════════════════",
    `• 내 이름: ${analysis.myName}`,
    `• 판 전체 시장 흐름: 마켓 카드 총 ${marketStats.totalMarkets}회 (내 차례 ${marketStats.myMarkets}회 · 다른 참가자 차례 ${marketStats.otherMarkets}회)`,
    `• 판 전체 기회 흐름: 기회 카드 총 ${opportunityStats.totalOpportunities}회 (스몰딜 ${opportunityStats.smallDeals} · 빅딜 ${opportunityStats.bigDeals} / 전체 매수 ${opportunityStats.totalBought} · 패스 ${opportunityStats.totalPassed})`,
    `• 타인 마켓 카드 당시 내 보유 자산 대조: 매칭 기회 ${marketStats.heldOnOtherMarketCount + marketStats.soldOnOtherMarketCount}회 중 실제 매도 ${marketStats.soldOnOtherMarketCount}회 · 판매하지 않고 보유 유지(미매도) ${marketStats.heldOnOtherMarketCount}회`,
  ];

  if (otherMarketTimeline.length > 0) {
    lines.push("", "[타인이 뽑은 마켓 카드 × 내 보유 자산 시간순 대조]");
    for (const item of otherMarketTimeline.slice(0, 10)) {
      const statusText = item.outcome === "sold" ? "→ 이 시점에 매도 실행" : "→ 팔지 않고 보유 유지(미매도)";
      lines.push(
        `- ${item.elapsedLabel} · ${item.actorName} 님이 마켓(${item.cardName})을 뽑았을 때, 내가 보유 중이던 [${item.heldAssetNames.join(", ")}] ${statusText}`
      );
    }
  }

  if (otherHighlights.length > 0) {
    lines.push("", "[같은 판 다른 참가자들의 주요 변곡점]");
    for (const h of otherHighlights.slice(0, 8)) {
      lines.push(`- ${h.elapsedLabel} · ${h.actorName}: ${h.summary}`);
    }
  }

  if (participantSummaries.length > 0) {
    lines.push("", "[같은 테이블 참가자 최종 현황]");
    for (const p of participantSummaries) {
      const tag = p.isMe ? " (나)" : "";
      const esc = p.escaped ? " · 쥐트랙 탈출" : "";
      lines.push(
        `- ${p.name}${tag} (${p.job || "직업 미선택"}): ${p.turns}턴 · 월 현금흐름 $${p.totalCF.toLocaleString("en-US")} · 총자산 $${p.totalAssets.toLocaleString("en-US")}${esc}`
      );
    }
  }

  if (myHostComments.length > 0 || otherHostComments.length > 0) {
    lines.push("", "[방장(진행자)의 실시간 현장 관찰 코멘트]");
    for (const c of myHostComments) {
      const ctx = c.targetSummary ? ` (${c.targetSummary})` : "";
      lines.push(`- [나 · ${c.elapsedLabel} · T${c.turnNumber}${ctx}] 방장 코멘트: "${c.comment}"`);
    }
    for (const c of otherHostComments.slice(0, 6)) {
      const ctx = c.targetSummary ? ` (${c.targetSummary})` : "";
      lines.push(`- [${c.playerName} · ${c.elapsedLabel} · T${c.turnNumber}${ctx}] 방장 코멘트: "${c.comment}"`);
    }
  }

  lines.push(
    "",
    "[작성 규칙] 위 '판 전체 데이터'에 나온 횟수와 타인 이름, 미매도 횟수를 실제 근거로 녹여서, 같은 판 안에서 다른 사람들의 마켓·기회와 내 선택이 어떻게 맞물렸는지 설명해라. 방장의 '실시간 현장 관찰 코멘트'가 있다면 숫자·로그만으로 보이지 않는 현장 맥락(태도·망설임·판단 근거)으로 자연스럽게 반영해라. 지어내지 마라."
  );

  return lines.join("\n");
}
