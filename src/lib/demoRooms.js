// 인간과 동일한 24칸 보드 · 랜덤 직업 · 주사위 · 카드 오픈 · 행동 AI 가상 플레이어 시뮬레이터

const AI_NAMES_POOL = [
  ["김민수", "이지은", "박서준", "최유나"],
  ["정태훈", "한소희", "오지호", "윤서연"],
  ["강동원", "송지효", "이광수", "전소민"],
];

const JOBS = [
  { title: "엔지니어", salary: 4900, expense: 3210, savings: 400, debt: 112000 },
  { title: "간호사", salary: 3100, expense: 1980, savings: 480, debt: 68000 },
  { title: "교사", salary: 3300, expense: 2190, savings: 400, debt: 49000 },
  { title: "파일럿", salary: 9500, expense: 6900, savings: 400, debt: 215000 },
  { title: "의사", salary: 13200, expense: 9650, savings: 400, debt: 295000 },
  { title: "변호사", salary: 7500, expense: 5420, savings: 400, debt: 185000 },
  { title: "경찰관", salary: 3000, expense: 1880, savings: 520, debt: 58000 },
  { title: "비서", salary: 2500, expense: 1620, savings: 710, debt: 39000 },
  { title: "트럭운전사", salary: 2500, expense: 1620, savings: 750, debt: 47000 },
  { title: "관리자", salary: 4600, expense: 2930, savings: 400, debt: 98000 },
  { title: "정비사", salary: 2000, expense: 1280, savings: 670, debt: 31000 },
  { title: "도어맨", salary: 1600, expense: 950, savings: 560, debt: 19000 },
];

// 24칸 쥐경주 보드 (실제 101 배치 기반)
const BOARD_SPACES = [
  "기회", "두댓", "기회", "자선", "기회", "월급날",
  "기회", "마켓", "기회", "두댓", "기회", "축소",
  "기회", "월급날", "기회", "마켓", "기회", "두댓",
  "기회", "아기", "기회", "월급날", "기회", "마켓",
];

const SMALL_DEALS = [
  { name: "ON2U 주식 $5", category: "stock", symbol: "ON2U", price: 5, shares: 200, cost: 1000, cf: 0, assetVal: 1000, debtAdd: 0 },
  { name: "MYT4U 주식 $10", category: "stock", symbol: "MYT4U", price: 10, shares: 150, cost: 1500, cf: 0, assetVal: 1500, debtAdd: 0 },
  { name: "OK4U 주식 $1", category: "stock", symbol: "OK4U", price: 1, shares: 500, cost: 500, cf: 0, assetVal: 500, debtAdd: 0 },
  { name: "3Br/2Ba 주택", category: "real_estate", cost: 5000, cf: 220, assetVal: 55000, debtAdd: 50000 },
  { name: "2Plex 임대", category: "real_estate", cost: 4000, cf: 200, assetVal: 45000, debtAdd: 41000 },
  { name: "콘도 2Br/1Ba", category: "real_estate", cost: 3500, cf: 160, assetVal: 40000, debtAdd: 36500 },
  { name: "희귀 금화 10개", category: "collectible", cost: 1500, cf: 0, assetVal: 1500, debtAdd: 0 },
];

const BIG_DEALS = [
  { name: "8Plex 아파트", category: "real_estate", cost: 20000, cf: 1400, assetVal: 220000, debtAdd: 200000 },
  { name: "4Plex 임대", category: "real_estate", cost: 12000, cf: 750, assetVal: 140000, debtAdd: 128000 },
  { name: "소형 상가", category: "business", cost: 15000, cf: 950, assetVal: 150000, debtAdd: 135000 },
  { name: "세차장 사업", category: "business", cost: 18000, cf: 1100, assetVal: 175000, debtAdd: 157000 },
  { name: "피자 프랜차이즈", category: "business", cost: 10000, cf: 650, assetVal: 95000, debtAdd: 85000 },
];

const DOODADS = [
  { name: "최신 스마트폰", cost: 1100 },
  { name: "가족 주말 여행", cost: 900 },
  { name: "명품 시계", cost: 1200 },
  { name: "자동차 타이어 교체", cost: 650 },
  { name: "고급 저녁 식사", cost: 350 },
];

const MARKETS = [
  { name: "ON2U 주식 급등 $30", matchType: "stock", symbol: "ON2U", offerPrice: 30, desc: "ON2U 주식 주당 $30 매수자 등장" },
  { name: "3Br/2Ba 주택 매수자", matchType: "real_estate", keyword: "3Br/2Ba", bonus: 25000, desc: "3Br/2Ba 주택 시세 +$25,000 매수 제안" },
  { name: "소형 상가 매입 제안", matchType: "real_estate", keyword: "상가", bonus: 35000, desc: "상가/사업체 프리미엄 매수자 등장" },
  { name: "금리 인상·임대 수요 증가", matchType: "none", bonus: 0, desc: "전체 시장 임대료 상승 기조" },
];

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

export function createAiTableState(idx, title, code, initialTurns = 3) {
  const roomId = `demo-room-${idx}`;
  const names = AI_NAMES_POOL[(idx - 1) % AI_NAMES_POOL.length];
  const shuffledJobs = [...JOBS].sort(() => Math.random() - 0.5);

  const players = names.map((name, pIdx) => {
    const job = shuffledJobs[pIdx % shuffledJobs.length];
    const cash = job.savings + (job.salary - job.expense) * 2; // 첫 출발 시드
    return {
      id: `${roomId}-p${pIdx + 1}`,
      player_name: name,
      job: job.title,
      salary: job.salary,
      current_turn: 0,
      pos: 0,
      cash,
      passive_income: 0,
      monthly_expense: job.expense,
      total_cf: job.salary - job.expense,
      total_assets: 0,
      total_debt: job.debt,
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

    // 월급날 통과 체크 (6, 14, 22번 칸)
    let passedPayday = 0;
    for (let step = 1; step <= dice; step += 1) {
      if (BOARD_SPACES[(prevPos + step) % BOARD_SPACES.length] === "월급날") {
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
      // 현금 $7,000 이상이면 빅딜 도전, 아니면 스몰딜 선택
      const chooseBig = p.cash >= 10000 && Math.random() < 0.65;
      const deal = chooseBig ? pickRandom(BIG_DEALS) : pickRandom(SMALL_DEALS);
      const dealTag = chooseBig ? "빅딜" : "스몰딜";
      const dealCat = chooseBig ? "big" : "small";

      if (p.cash >= deal.cost) {
        p.cash -= deal.cost;
        p.passive_income += deal.cf;
        p.total_cf = p.salary + p.passive_income - p.monthly_expense;
        p.total_assets += deal.assetVal;
        p.total_debt += deal.debtAdd;
        p.assets_snapshot.push({ name: deal.name, symbol: deal.symbol, shares: deal.shares || 0, cf: deal.cf });

        newEvents.push({
          id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
          player_id: p.id,
          player_name: p.player_name,
          turn_number: nextTurn,
          elapsed_sec: elapsed,
          event_type: "opportunity",
          card_category: dealCat,
          card_name: deal.name,
          action: "bought",
          summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${deal.name}」매수 (-$${deal.cost.toLocaleString()}${deal.cf ? `, CF +$${deal.cf}` : ""})`,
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
          card_name: deal.name,
          action: "passed",
          summary: `🎲${dice} → ${spaceLabel} · ${dealTag}「${deal.name}」현금 부족 패스`,
        });
      }
    } else if (landedSpace === "마켓") {
      const mkt = pickRandom(MARKETS);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "market",
        card_category: "market",
        card_name: mkt.name,
        action: "triggered",
        summary: `🎲${dice} → ${spaceLabel} · 마켓「${mkt.desc}」`,
      });
    } else if (landedSpace === "두댓") {
      const dd = pickRandom(DOODADS);
      p.cash = Math.max(0, p.cash - dd.cost);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "doodad",
        card_category: "doodad",
        card_name: dd.name,
        action: "paid",
        summary: `🎲${dice} → ${spaceLabel} · 두댓「${dd.name}」지출 (-$${dd.cost.toLocaleString()})`,
      });
    } else if (landedSpace === "자선") {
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
          card_name: "자선 기부",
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
          card_name: "자선 기부",
          action: "passed",
          summary: `🎲${dice} → ${spaceLabel} · 자선 기부 패스`,
        });
      }
    } else if (landedSpace === "아기") {
      p.monthly_expense += 240;
      p.total_cf = p.salary + p.passive_income - p.monthly_expense;
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "baby",
        card_category: "baby",
        card_name: "아기 탄생",
        action: "paid",
        summary: `🎲${dice} → ${spaceLabel} · 아기 탄생! 월 양육비 +$240 증가`,
      });
    } else if (landedSpace === "축소") {
      p.cash = Math.max(0, p.cash - p.monthly_expense);
      newEvents.push({
        id: `${roomId}-t${nextTurn}-${p.id}-${Math.random().toString(36).slice(2, 6)}`,
        player_id: p.id,
        player_name: p.player_name,
        turn_number: nextTurn,
        elapsed_sec: elapsed,
        event_type: "downsized",
        card_category: "downsized",
        card_name: "실직/축소",
        action: "paid",
        summary: `🎲${dice} → ${spaceLabel} · 축소! 월 지출(-$${p.monthly_expense.toLocaleString()}) 납부`,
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
        card_name: "월급날",
        action: "collected",
        summary: `🎲${dice} → ${spaceLabel} · 월급날 통과 (+$${Math.max(200, p.total_cf).toLocaleString()})`,
      });
    }

    // 쥐경주 탈출 판정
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
