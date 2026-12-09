// 마스터강사 / 어드민 UI 미리보기 및 혼자 테스트용 4인 × 3턴 가상 시뮬레이션 데이터

function buildDemoRoom(idx, title, code, offsetSec) {
  const now = Date.now();
  const startedAt = new Date(now - (420 + offsetSec) * 1000).toISOString();
  const roomId = `demo-room-${idx}`;

  const playersByTable = [
    [
      { id: `${roomId}-p1`, player_name: "김민수", job: "엔지니어", current_turn: 3, cash: 4200, passive_income: 850, monthly_expense: 3200, total_cf: 1450, total_assets: 55000, total_debt: 112000, escaped: false, assets_snapshot: [{ name: "3Br/2Ba 주택" }, { name: "ON2U 주식 200주" }] },
      { id: `${roomId}-p2`, player_name: "이지은", job: "간호사", current_turn: 3, cash: 6800, passive_income: 420, monthly_expense: 2100, total_cf: 1120, total_assets: 28000, total_debt: 68000, escaped: false, assets_snapshot: [{ name: "2Plex 임대" }] },
      { id: `${roomId}-p3`, player_name: "박서준", job: "파일럿", current_turn: 3, cash: 1900, passive_income: 1600, monthly_expense: 4900, total_cf: 2200, total_assets: 120000, total_debt: 190000, escaped: false, assets_snapshot: [{ name: "8Plex 아파트" }] },
      { id: `${roomId}-p4`, player_name: "최유나", job: "교사", current_turn: 3, cash: 9400, passive_income: 2250, monthly_expense: 2150, total_cf: 2450, total_assets: 78000, total_debt: 42000, escaped: true, assets_snapshot: [{ name: "소형 상가" }, { name: "MYT4U 500주" }] },
    ],
    [
      { id: `${roomId}-p1`, player_name: "정태훈", job: "의사", current_turn: 3, cash: 3100, passive_income: 1100, monthly_expense: 6100, total_cf: 1850, total_assets: 90000, total_debt: 240000, escaped: false, assets_snapshot: [{ name: "코인워시 사업" }] },
      { id: `${roomId}-p2`, player_name: "한소희", job: "변호사", current_turn: 3, cash: 8200, passive_income: 780, monthly_expense: 4300, total_cf: 1520, total_assets: 62000, total_debt: 145000, escaped: false, assets_snapshot: [{ name: "3Br/2Ba 주택" }] },
      { id: `${roomId}-p3`, player_name: "오지호", job: "경찰관", current_turn: 3, cash: 5400, passive_income: 520, monthly_expense: 1950, total_cf: 980, total_assets: 35000, total_debt: 58000, escaped: false, assets_snapshot: [{ name: "OK4U 주식 300주" }] },
      { id: `${roomId}-p4`, player_name: "윤서연", job: "비서", current_turn: 3, cash: 4700, passive_income: 940, monthly_expense: 1650, total_cf: 1340, total_assets: 48000, total_debt: 39000, escaped: false, assets_snapshot: [{ name: "4Plex 임대" }] },
    ],
    [
      { id: `${roomId}-p1`, player_name: "강동원", job: "트럭운전사", current_turn: 3, cash: 2600, passive_income: 640, monthly_expense: 1700, total_cf: 1090, total_assets: 32000, total_debt: 47000, escaped: false, assets_snapshot: [{ name: "중고차 매매" }] },
      { id: `${roomId}-p2`, player_name: "송지효", job: "디자이너", current_turn: 3, cash: 7100, passive_income: 1250, monthly_expense: 2400, total_cf: 1680, total_assets: 72000, total_debt: 84000, escaped: false, assets_snapshot: [{ name: "소프트웨어 회사" }] },
      { id: `${roomId}-p3`, player_name: "이광수", job: "세무사", current_turn: 3, cash: 1400, passive_income: 310, monthly_expense: 2800, total_cf: 820, total_assets: 18000, total_debt: 95000, escaped: false, assets_snapshot: [] },
      { id: `${roomId}-p4`, player_name: "전소민", job: "점원", current_turn: 3, cash: 6300, passive_income: 1420, monthly_expense: 1380, total_cf: 1710, total_assets: 65000, total_debt: 29000, escaped: true, assets_snapshot: [{ name: "4Plex 임대" }, { name: "피자 프랜차이즈" }] },
    ],
  ];

  const players = playersByTable[idx - 1] || playersByTable[0];
  const [p1, p2, p3, p4] = players;

  const events = [
    { id: `${roomId}-e1`, player_id: p1.id, player_name: p1.player_name, turn_number: 1, elapsed_sec: 28, event_type: "opportunity", card_category: "small", card_name: "ON2U 주식 $5", action: "bought", summary: "스몰딜 · ON2U 주식 200주 $1,000 매수" },
    { id: `${roomId}-e2`, player_id: p2.id, player_name: p2.player_name, turn_number: 1, elapsed_sec: 54, event_type: "opportunity", card_category: "small", card_name: "2Plex 임대", action: "bought", summary: "스몰딜 · 2Plex 계약금 $4,000 (CF +$220) 매수" },
    { id: `${roomId}-e3`, player_id: p3.id, player_name: p3.player_name, turn_number: 1, elapsed_sec: 89, event_type: "doodad", card_category: "doodad", card_name: "명품 시계", action: "paid", summary: "두댓 · 명품 시계 구매 -$1,200 지출" },
    { id: `${roomId}-e4`, player_id: p4.id, player_name: p4.player_name, turn_number: 1, elapsed_sec: 118, event_type: "opportunity", card_category: "big", card_name: "소형 상가", action: "bought", summary: "빅딜 · 소형 상가 계약금 $15,000 (CF +$950) 매수" },
    { id: `${roomId}-e5`, player_id: p1.id, player_name: p1.player_name, turn_number: 2, elapsed_sec: 162, event_type: "market", card_category: "market", card_name: "주식 급등 $30", action: "triggered", summary: "마켓 · ON2U 주식 $30 매수자 등장 (보유자 200주 매도 가능)" },
    {
      id: `${roomId}-c1`,
      player_id: p1.id,
      player_name: p1.player_name,
      turn_number: 2,
      elapsed_sec: 175,
      event_type: "host_comment",
      card_name: "마켓 · ON2U 주식",
      summary: "저점 매수 후 마켓 타이밍을 정확히 잡아 현금흐름 기반 마련",
      payload: { authorName: "케빈 마스터", authorRole: "master" },
    },
    { id: `${roomId}-e6`, player_id: p2.id, player_name: p2.player_name, turn_number: 2, elapsed_sec: 205, event_type: "opportunity", card_category: "small", card_name: "3Br/2Ba 주택", action: "passed", summary: "스몰딜 · 3Br/2Ba 현금 부족으로 패스" },
    { id: `${roomId}-e7`, player_id: p3.id, player_name: p3.player_name, turn_number: 2, elapsed_sec: 248, event_type: "opportunity", card_category: "big", card_name: "8Plex 아파트", action: "bought", summary: "빅딜 · 8Plex 아파트 은행 대출 병행 매수 (CF +$1,400)" },
    { id: `${roomId}-e8`, player_id: p4.id, player_name: p4.player_name, turn_number: 2, elapsed_sec: 289, event_type: "market", card_category: "market", card_name: "상가 매입 제안", action: "triggered", summary: "마켓 · 소형 상가 시세 +$25,000 매입자 등장" },
    { id: `${roomId}-e9`, player_id: p1.id, player_name: p1.player_name, turn_number: 3, elapsed_sec: 326, event_type: "opportunity", card_category: "small", card_name: "3Br/2Ba 주택", action: "bought", summary: "스몰딜 · 3Br/2Ba 주택 계약금 $5,000 (CF +$450) 매수" },
    { id: `${roomId}-e10`, player_id: p2.id, player_name: p2.player_name, turn_number: 3, elapsed_sec: 358, event_type: "charity", card_category: "charity", card_name: "자선 기부", action: "paid", summary: "자선 · 월소득 10% 기부 후 3턴간 주사위 2개 선택" },
    { id: `${roomId}-e11`, player_id: p3.id, player_name: p3.player_name, turn_number: 3, elapsed_sec: 392, event_type: "market", card_category: "market", card_name: "금리 인상", action: "triggered", summary: "마켓 · 변동금리 이자 부담 증가 (부채 관리 주의)" },
    { id: `${roomId}-e12`, player_id: p4.id, player_name: p4.player_name, turn_number: 3, elapsed_sec: 418, event_type: "escape", card_category: "escape", card_name: "쥐경주 탈출", action: "escaped", summary: "패스트트랙 진입 · 비근로소득이 총지출을 초과해 쥐경주 탈출!" },
    {
      id: `${roomId}-c2`,
      player_id: p4.id,
      player_name: p4.player_name,
      turn_number: 3,
      elapsed_sec: 425,
      event_type: "host_comment",
      card_name: "쥐경주 탈출",
      summary: "빅딜 레버리지와 자선 주사위 활용으로 3턴 만에 빠르게 탈출",
      payload: { authorName: "케빈 마스터", authorRole: "master" },
    },
  ];

  return {
    isDemo: true,
    room: {
      id: roomId,
      code,
      title,
      status: "playing",
      started_at: startedAt,
      ended_at: null,
      version: "101",
    },
    players,
    events,
    hosts: [
      { id: `${roomId}-h1`, host_name: "케빈 마스터", host_role: "master" },
    ],
  };
}

export function createDemoWatchRooms(count = 3) {
  const all = [
    buildDemoRoom(1, "12/10 원데이 1테이블 (A조)", "DEMO01", 0),
    buildDemoRoom(2, "12/10 원데이 2테이블 (B조)", "DEMO02", 45),
    buildDemoRoom(3, "12/10 원데이 3테이블 (C조)", "DEMO03", 90),
  ];
  return all.slice(0, Math.max(1, Math.min(3, count))).map((item) => ({
    ...item.room,
    __demo: item,
  }));
}
