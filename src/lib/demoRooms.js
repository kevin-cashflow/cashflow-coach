// 인간과 동일한 24칸 보드 · 실제 12종 직업(jobFinance.js) · 실제 180장 카드(cards101.js) 기반 AI 가상 플레이어 시뮬레이터

import { JOBS } from "./jobFinance";
import { SMALL_DEALS, BIG_DEALS, MARKETS, DOODADS } from "./cards101";

const AI_NAMES_POOL = [
  ["김민수", "이지은", "박서준", "최유나"],
  ["정태훈", "한소희", "오지호", "윤서연"],
  ["강동원", "송지효", "이광수", "전소민"],
];

// CashflowCoachingSim.jsx의 BOARD 24칸과 동일한 배치 (1~24번 칸 -> 0~23 인덱스)
const BOARD_SPACES = Array.from({ length: 24 }, (_, idx) => {
  const pos = idx + 1;
  if (pos % 2 === 1) return "기회";
  if (pos === 2 || pos === 10 || pos === 18) return "두대드";
  if (pos === 4) return "기부";
  if (pos === 12) return "베이비";
  if (pos === 20) return "다운사이즈";
  if (pos === 8 || pos === 16 || pos === 24) return "마켓";
  return "페이데이"; // 6, 14, 22
});

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rollDice(count = 1) {
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    sum += 1 + Math.floor(Math.random() * 6);
  }
  return sum;
}

function parseDollar(str) {
  if (!str) return 0;
  const s = String(str).replace(/,/g, "");
  const m = s.match(/(-?)\s*\$?\s*(\d+)/);
  if (!m) return 0;
  const val = Number(m[2]);
  return m[1] === "-" ? -val : val;
}

function isStockDeal(card) {
  if (!card) return false;
  return /^(월트디즈니|테슬라|머크)/.test(card.sub || "");
}

function parseDealCard(card) {
  const isStock = isStockDeal(card);
  const priceNum = parseDollar(card.price);
  const downNum = card.down !== undefined ? parseDollar(card.down) : priceNum;
  const cfNum = card.cf ? parseDollar(card.cf) : 0;

  let loanNum = 0;
  const loanMatch = String(card.desc || "").match(/대출\s*\$([0-9,]+)/);
  if (loanMatch) {
    loanNum = Number(loanMatch[1].replace(/,/g, ""));
  } else if (!isStock && priceNum > downNum) {
    loanNum = priceNum - downNum;
  }

  return {
    isStock,
    isSpecialSplit: Boolean(card.special && /무상증자|감자/.test(card.special)),
    priceNum,
    downNum,
    cfNum,
    loanNum,
  };
}

function calcInitialDebt(job) {
  const liab = job?.liabilities || {};
  return Object.values(liab).reduce((sum, item) => sum + Number(item?.principal || 0), 0);
}

export function createAiTableState(idx, title, code, initialTurns = 3) {
  const roomId = `demo-room-${idx}`;
  const names = AI_NAMES_POOL[(idx - 1) % AI_NAMES_POOL.length];
  const shuffledJobs = [...JOBS].sort(() => Math.random() - 0.5);

  const players = names.map((name, pIdx) => {
    const job = shuffledJobs[pIdx % shuffledJobs.length];
    const cash = (job.savings || 400) + Math.max(400, (job.cashflow || 600) * 2);
    return {
      id: `${roomId}-p${pIdx + 1}`,
      player_name: name,
      job: job.name,
      salary: job.salary,
      child_cost: job.childCost || 200,
      children: 0,
      current_turn: 0,
      pos: 0,
      cash,
      passive_income: 0,
      monthly_expense: job.expense,
      total_cf: job.salary - job.expense,
      total_assets: 0,
      total_debt: calcInitialDebt(job),
      escaped: false,
      charityTurns: 0,
      assets_snapshot: [],
    };
  });

  let state = {
    isDemo: true,
    room: {
      id: roomId,
      code,
      title,
      status: "playing",
      started_at: new Date(Date.now() - initialTurns * 95 * 1000).toISOString(),
      ended_at: null,
      version: "101",
    },
    players,
    events: [],
    hosts: [{ id: `${roomId}-h1`, host_name: "케빈 마스터", host_role: "master" }],
    elapsedCursor: 15,
  };

  for (let t = 0; t < initialTurns; t += 1) {
    state = advanceAiTableOneRound(state);
  }
  return state;
}

export function advanceAiTableOneRound(prevState) {
  if (!prevState || prevState.room?.status === "ended") return prevState;

  const nextPlayers = prevState.players.map((p) => ({
    ...p,
    assets_snapshot: Array.isArray(p.assets_snapshot) ? [...p.assets_snapshot] : [],
  }));
  const newEvents = [];
  let elapsed = prevState.elapsedCursor || (prevState.events.length * 24 + 20);
  const roomId = prevState.room.id;

  for (const p of nextPlayers) {
    if (p.escaped) continue;
    const nextTurn = (p.current_turn || 0) + 1;
    p.current_turn = nextTurn;

    const diceCount = p.charityTurns > 0 ? 2 : 1;
    if (p.charityTurns > 0) p.charityTurns -= 1;
    const dice = rollDice(diceCount);

    const prevPos = p.pos || 0;
    const rawNextPos = prevPos + dice;
    const nextPos = rawNextPos % BOARD_SPACES.length;
    p.pos = nextPos;

    // 페이데이 통과 체크 (6, 14, 22번 칸)
    let passedPayday = 0;
    for (let step = 1; step <= dice; step += 1) {
      if (BOARD_SPACES[(prevPos + step) % BOARD_SPACES.length] === "페이데이") {
        passedPayday += 1;
      }
    }
    if (passedPayday > 0) {
      const paydayGain = Math.max(200, p.total_cf) * passedPayday;
      p.cash += paydayGain;
    }

    const landedSpace = BOARD_SPACES[nextPos];
    elapsed += 12 + Math.floor(Math.random() * 15);
    const spaceLabel = `${nextPos + 1}번(${landedSpace})`;

    if (landedSpace === "기회") {
      const chooseBig = p.cash >= 10000 && Math.random() < 0.6;
      const card = chooseBig ? pickRandom(BIG_DEALS) : pickRandom(SMALL_DEALS);
      const dealTag = chooseBig ? "빅딜" : "스몰딜";
      const dealCat = chooseBig ? "big" : "small";
      const parsed = parseDealCard(card);

      if (parsed.isSpecialSplit) {
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "opportunity",
          card_category: dealCat,
          card_name: `${card.sub} (${card.price})`,
          action: "triggered",
          summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${card.sub} ${card.price}」특수 이벤트`,
        });
      } else if (parsed.isStock) {
        const unitPrice = Math.max(1, parsed.priceNum);
        const affordableShares = Math.floor(p.cash / unitPrice);
        const targetShares = Math.min(affordableShares, unitPrice <= 10 ? 150 : 60);
        const totalCost = targetShares * unitPrice;

        if (targetShares >= 10 && totalCost > 0) {
          p.cash -= totalCost;
          p.total_assets += totalCost;
          p.assets_snapshot.push({
            name: `${card.sub} ${targetShares}주 (@$${unitPrice})`,
            symbol: card.sub,
            shares: targetShares,
            cf: 0,
          });
          newEvents.push({
            id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
            player_id: p.id,
            player_name: p.player_name,
            turn_number: nextTurn,
            elapsed_sec: elapsed,
            event_type: "opportunity",
            card_category: dealCat,
            card_name: `${card.sub} ${card.price}`,
            action: "bought",
            summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${card.sub} ${card.price}」${targetShares}주 매수 (-$${totalCost.toLocaleString()})`,
          });
        } else {
          newEvents.push({
            id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
            player_id: p.id,
            player_name: p.player_name,
            turn_number: nextTurn,
            elapsed_sec: elapsed,
            event_type: "opportunity",
            card_category: dealCat,
            card_name: `${card.sub} ${card.price}`,
            action: "passed",
            summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${card.sub} ${card.price}」패스`,
          });
        }
      } else if (p.cash >= parsed.downNum && parsed.cfNum >= 0) {
        p.cash -= parsed.downNum;
        p.passive_income += parsed.cfNum;
        p.total_cf = p.salary + p.passive_income - p.monthly_expense;
        p.total_assets += parsed.priceNum;
        p.total_debt += parsed.loanNum;
        p.assets_snapshot.push({
          name: `${card.sub} (${card.price})`,
          cf: parsed.cfNum,
        });
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "opportunity",
          card_category: dealCat,
          card_name: `${card.sub} (${card.price})`,
          action: "bought",
          summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${card.sub} ${card.price}」매수 (착수금 -$${parsed.downNum.toLocaleString()}${parsed.cfNum ? `, CF +$${parsed.cfNum}` : ""})`,
        });
      } else {
        const reason = parsed.cfNum < 0 ? "마이너스 CF 패스" : "현금 부족 패스";
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "opportunity",
          card_category: dealCat,
          card_name: `${card.sub} (${card.price})`,
          action: "passed",
          summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${card.sub} ${card.price}」${reason}`,
        });
      }
    } else if (landedSpace === "마켓") {
      const mkt = pickRandom(MARKETS);
      const shortTitle = (mkt.desc || "").split(/[:.!]/)[0].slice(0, 32);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "market",
        card_category: "market",
        card_name: mkt.sell ? `${shortTitle} (${mkt.sell})` : shortTitle,
        action: "triggered",
        summary: `🎲${dice} → ${spaceLabel} · 마켓「${shortTitle}${mkt.sell ? ` (${mkt.sell})` : ""}」`,
      });
    } else if (landedSpace === "두대드") {
      const dd = pickRandom(DOODADS);
      const shortTitle = (dd.desc || "").split(/[.!]/)[0].slice(0, 30);
      let cost = parseDollar(dd.amount);
      if (dd.condition === "자녀" && (p.children || 0) === 0) {
        cost = 0;
      } else if (dd.condition === "부채발생") {
        cost = /1,000/.test(dd.desc) ? 1000 : 0;
      }
      if (cost > 0) p.cash = Math.max(0, p.cash - cost);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "doodad",
        card_category: "doodad",
        card_name: shortTitle,
        action: cost > 0 ? "paid" : "passed",
        summary: cost > 0
          ? `🎲${dice} → ${spaceLabel} · 두대드「${shortTitle}」(-$${cost.toLocaleString()})`
          : `🎲${dice} → ${spaceLabel} · 두대드「${shortTitle}」(해당 없음)`,
      });
    } else if (landedSpace === "기부") {
      const gift = Math.round(p.salary * 0.1);
      if (p.cash >= gift) {
        p.cash -= gift;
        p.charityTurns = 3;
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "charity",
          card_category: "charity",
          card_name: "기부",
          action: "paid",
          summary: `🎲${dice} → ${spaceLabel} · 월급 10%(-$${gift}) 기부 (3턴간 주사위 2개)`,
        });
      } else {
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "charity",
          card_category: "charity",
          card_name: "기부",
          action: "passed",
          summary: `🎲${dice} → ${spaceLabel} · 기부 패스`,
        });
      }
    } else if (landedSpace === "베이비") {
      if ((p.children || 0) < 3) {
        p.children = (p.children || 0) + 1;
        const inc = p.child_cost || 200;
        p.monthly_expense += inc;
        p.total_cf = p.salary + p.passive_income - p.monthly_expense;
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "baby",
          card_category: "baby",
          card_name: "베이비",
          action: "paid",
          summary: `🎲${dice} → ${spaceLabel} · 베이비! 양육비 +$${inc}/월 증가 (${p.children}자녀)`,
        });
      } else {
        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "baby",
          card_category: "baby",
          card_name: "베이비",
          action: "passed",
          summary: `🎲${dice} → ${spaceLabel} · 베이비 (최대 3자녀 도달)`,
        });
      }
    } else if (landedSpace === "다운사이즈") {
      p.cash = Math.max(0, p.cash - p.monthly_expense);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "downsized",
        card_category: "downsized",
        card_name: "다운사이즈",
        action: "paid",
        summary: `🎲${dice} → ${spaceLabel} · 다운사이즈! 총지출(-$${p.monthly_expense.toLocaleString()}) 납부`,
      });
    } else {
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "payday",
        card_category: "payday",
        card_name: "페이데이",
        action: "collected",
        summary: `🎲${dice} → ${spaceLabel} · 페이데이 (+$${Math.max(200, p.total_cf).toLocaleString()})`,
      });
    }

    if (!p.escaped && p.passive_income > p.monthly_expense) {
      p.escaped = true;
      elapsed += 5;
      newEvents.push({
        id: `${roomId}-esc-${nextTurn}-${p.id}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "escape",
        card_category: "escape",
        card_name: "쥐경주 탈출",
        action: "escaped",
        summary: `🎉 비근로소득($${p.passive_income.toLocaleString()}) > 총지출($${p.monthly_expense.toLocaleString()}) · 쥐경주 탈출!`,
      });
    }
  }

  return {
    ...prevState,
    players: nextPlayers,
    events: [...prevState.events, ...newEvents],
    elapsedCursor: elapsed,
  };
}

export function createDemoWatchRooms(count = 3) {
  const specs = [
    [1, "12/10 원데이 1테이블 (A조)", "AI0001"],
    [2, "12/10 원데이 2테이블 (B조)", "AI0002"],
    [3, "12/10 원데이 3테이블 (C조)", "AI0003"],
  ];
  return specs.slice(0, Math.max(1, Math.min(3, count))).map(([idx, title, code]) => {
    const sim = createAiTableState(idx, title, code, 3);
    return {
      ...sim.room,
      __demo: sim,
    };
  });
}

export function buildDemoPlayerDebriefData({ room, players, events, player }) {
  if (!room || !player) return null;
  const myEvents = (events || []).filter(
    (e) =>
      e.event_type !== "host_comment" &&
      (e.player_id === player.id || (e.user_id && e.user_id === player.user_id))
  );

  const turnLog = myEvents.map((ev) => {
    let cellType = "PAYDAY";
    let dealType = null;
    if (ev.event_type === "opportunity") {
      cellType = "OPPORTUNITY";
      dealType = ev.card_category === "big" ? "BIG" : "SMALL";
    } else if (ev.event_type === "market") {
      cellType = "MARKET";
    } else if (ev.event_type === "doodad") {
      cellType = "DOODAD";
    } else if (ev.event_type === "charity") {
      cellType = "CHARITY";
    } else if (ev.event_type === "baby") {
      cellType = "BABY";
    } else if (ev.event_type === "downsize") {
      cellType = "DOWNSIZED";
    }

    return {
      turn: ev.turn_number || 1,
      cellType,
      dealType,
      card: {
        sub: ev.card_name || ev.summary || "",
        title: ev.card_name || ev.summary || "",
        desc: ev.summary || "",
      },
      action: ev.action === "bought" ? "buy" : "pass",
      bought: ev.action === "bought",
      time: ev.elapsed_sec ?? null,
    };
  });

  const jobObj = JOBS.find((j) => j.name === player.job) || null;
  const gameSnapshot = {
    job: jobObj ? { name: jobObj.name, salary: jobObj.salary, icon: jobObj.icon } : { name: player.job || "직업 미정" },
    cash: Number(player.cash || 0),
    passiveIncome: Number(player.passive_income || 0),
    totalExpense: Number(player.monthly_expense || 0),
    totalCF: Number(player.total_cf || 0),
    totalAssets: Number(player.total_assets || 0),
    totalDebt: Number(player.total_debt || 0),
    escaped: Boolean(player.escaped),
    assets: Array.isArray(player.assets_snapshot) ? player.assets_snapshot : [],
  };

  return {
    player,
    turns: Number(player.current_turn || turnLog.length || 3),
    turnLog,
    gameSnapshot,
    activeRoom: {
      room,
      player,
      demoContext: {
        room,
        players: players || [],
        events: events || [],
      },
    },
  };
}
