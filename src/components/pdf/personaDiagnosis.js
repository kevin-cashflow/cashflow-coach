/**
 * 📊 13 페르소나 진단 시스템 (personaDiagnosis.js)
 *
 * Kevin Jung (정윤후) 강사님의 12년·5,000+ 세션 코칭 경험을 기반으로 설계된
 * 캐쉬플로우 게임 디브리핑용 재무 페르소나 자동 진단 알고리즘.
 *
 * 2026-12-06 케빈 님 확정(B안): 기존 8종 + 부정적/직설적 경고 4종 = 12종.
 *   · 기본 8종: 지도 위 8개 바운더리를 그대로 쓴다.
 *   · 경고 4종: 자기와 가까운 기본 성향 바운더리 안에 점을 찍고,
 *     화면·PDF에서 '경고 링/주의 신호'로 구분한다(지도 영역은 늘리지 않는다).
 *
 * 2026-12-06 晚 케빈 님 추가: 스페셜 성향 1종(💼 기업가) = 13종.
 *   · 저소득·작은 시드로 출발해 빅딜을 먼저 팔거나 남의 기회를 사서 차익을 만든
 *     기업가정신 패턴에만 붙는 '스페셜' 배지. 지도 칸은 늘리지 않는다.
 *
 * 경고 4종은 '치명적 실수 임계치'에 닿았을 때만 나온다. 임계치에 닿지 않은
 * 저성취 도전자는 🌱 성장이 필요한 도전가로 남는다(두 경계는 겹치지 않는다).
 *
 * 철학:
 * - 모든 선택에 옳고 그름은 없다.
 * - 정확한 진단이 경고보다 가치 있다.
 * - 학습자가 자기 위치를 알아야 다음 기회에 보완할 수 있다.
 *
 * 분류 결정 지표 10개 + 메시지 보강 지표 10개 + 경고 판정 지표 8개로 구성.
 *
 * 사용법:
 *   import { diagnosePersona, generatePersonaInsight } from './personaDiagnosis';
 *   const result = diagnosePersona(gameLog);
 *   const insight = generatePersonaInsight(result, gameLog, playerName);
 */

import { estimateSalary, estimateTotalExpense, findJob } from "@/lib/jobFinance";

// ═══════════════════════════════════════════════════════════════
// 1. 페르소나 메타데이터
// ═══════════════════════════════════════════════════════════════

//
// 🗺️ map: 성향 바운더리 맵 좌표 (0~100). 기본 8종이 지도 8칸을 채우고,
//    경고 4종과 스페셜 1종은 가까운 칸의 좌표를 그대로 쓴다(isWarning · isSpecial).
//    X축 = 안정(0) → 도전(100) · Y축 = 저성취(0) → 고성취(100)
//    PersonaQuadrant.jsx(웹 차트)·PDF가 이 좌표를 그대로 쓴다.
//    → 진단 결과(성향)와 화면의 점 위치가 어긋나지 않는다.
//
// 🏷️ 배지: classification의 가운데 값은 고안정 / 저안정 (2026-12-06 A안 배지는
//    케빈 님 지시로 이전 표기로 되돌림). 2026-12-06 15시, 지도는 그대로 두고
//    지도 X축과 어긋나 있던 4종(성실한 저축가·신중한 성취자·여유로운 탐험가·전략적
//    레버리지)의 배지만 지도 위치에 맞게 고쳤다 → 8종 모두 X축과 배지가 일치한다.
//    scripts/test-multillm-badges.mjs ④가 '반대 0건'을 검사한다.
//    (가운데 값 = X축: 안정 쪽이면 고안정, 도전 쪽이면 저안정
//     · 첫 값 = Y축: y0 ≥ 50이면 고성취, 아니면 저성취)
//
//    ┌ 신중한 성취자 0~30 │ 완성형 설계자 30~50 ┐  (안정 · 고성취)
//    ├ 전략적 레버리지 50~75 │ 열정적인 행동파 75~100 ┤ (도전 · 고성취)
//    ├ 여유로운 탐험가 50~75 │ 성장이 필요한 도전가 75~100 ┤ (도전 · 저성취)
//    └ 성실한 저축가 0~25 │ 안정 중심 자산가 25~50 ┘  (안정 · 저성취)
//
export const PERSONAS = {
  MASTER_ARCHITECT: {
    id: 1,
    key: 'MASTER_ARCHITECT',
    name: '완성형 설계자',
    nameEn: 'Master Architect',
    classification: '고성취 / 고안정 / 적극',
    icon: '👑',
    color: '#10b981', // emerald
    map: { x0: 30, x1: 50, y0: 50, y1: 100 },
  },
  OPTIMISTIC_EXPLORER: {
    id: 2,
    key: 'OPTIMISTIC_EXPLORER',
    name: '여유로운 탐험가',
    nameEn: 'Optimistic Explorer',
    classification: '저성취 / 저안정 / 적극',
    icon: '🧭',
    color: '#3b82f6', // blue
    map: { x0: 50, x1: 75, y0: 0, y1: 50 },
  },
  ANXIOUS_ACHIEVER: {
    id: 3,
    key: 'ANXIOUS_ACHIEVER',
    name: '신중한 성취자',
    nameEn: 'Anxious Achiever',
    classification: '고성취 / 고안정 / 적극',
    icon: '🛡️',
    color: '#f59e0b', // amber
    map: { x0: 0, x1: 30, y0: 50, y1: 100 },
  },
  SENSITIVE_CHALLENGER: {
    id: 4,
    key: 'SENSITIVE_CHALLENGER',
    name: '성장이 필요한 도전가',
    nameEn: 'Sensitive Challenger',
    classification: '저성취 / 저안정 / 적극',
    icon: '🌱',
    color: '#ef4444', // red
    map: { x0: 75, x1: 100, y0: 0, y1: 50 },
  },
  STRATEGIC_BUILDER: {
    id: 5,
    key: 'STRATEGIC_BUILDER',
    name: '전략적 레버리지 전문가',
    nameEn: 'Strategic Builder',
    classification: '고성취 / 저안정 / 큰 한방',
    icon: '🚀',
    color: '#8b5cf6', // violet
    map: { x0: 50, x1: 75, y0: 50, y1: 100 },
  },
  ACTIVE_RISK_TAKER: {
    id: 6,
    key: 'ACTIVE_RISK_TAKER',
    name: '열정적인 행동파',
    nameEn: 'Active Risk-Taker',
    classification: '고성취 / 저안정 / 매우 적극',
    icon: '🔥',
    color: '#ec4899', // pink
    map: { x0: 75, x1: 100, y0: 50, y1: 100 },
  },
  SAFE_HAVEN_KEEPER: {
    id: 7,
    key: 'SAFE_HAVEN_KEEPER',
    name: '안정 중심 자산가',
    nameEn: 'Safe-Haven Keeper',
    classification: '저성취 / 고안정 / 거의 안 함',
    icon: '🏦',
    color: '#06b6d4', // cyan
    map: { x0: 25, x1: 50, y0: 0, y1: 50 },
  },
  DILIGENT_SAVER: {
    id: 8,
    key: 'DILIGENT_SAVER',
    name: '성실한 저축가',
    nameEn: 'Diligent Saver',
    classification: '저성취 / 고안정 / 거의 안 함',
    icon: '🐷',
    color: '#f97316', // orange
    map: { x0: 0, x1: 25, y0: 0, y1: 50 },
  },

  // ─────────────────────────────────────────────────────────
  // ⚠️ 경고 4종 (B안 추가) — 케빈 님 확정
  //    isWarning: true · zone: 점을 찍을 기본 성향 바운더리
  //    (지도 영역(PERSONA_MAP_ZONES)에는 넣지 않는다 — 8칸을 그대로 쓴다)
  // ─────────────────────────────────────────────────────────
  PARALYZED_OBSERVER: {
    id: 9,
    key: 'PARALYZED_OBSERVER',
    name: '현금만 쥐고 망설이는 관망자',
    nameEn: 'Paralyzed Observer',
    classification: '저성취 / 고안정 / 회피',
    icon: '🧊',
    color: '#0284c7', // ice blue
    isWarning: true,
    zone: 'DILIGENT_SAVER',
    map: { x0: 0, x1: 25, y0: 0, y1: 50 },
  },
  IMPULSIVE_TRADER: {
    id: 10,
    key: 'IMPULSIVE_TRADER',
    name: '기준 없이 흔들리는 단타 추격자',
    nameEn: 'Impulsive Trader',
    classification: '저성취 / 저안정 / 충동 회전',
    icon: '🎰',
    color: '#e11d48', // rose
    isWarning: true,
    zone: 'SENSITIVE_CHALLENGER',
    map: { x0: 75, x1: 100, y0: 0, y1: 50 },
  },
  DEBT_TRAP_DRIFTER: {
    id: 11,
    key: 'DEBT_TRAP_DRIFTER',
    name: '빚에 쫓기는 과잉 도전자',
    nameEn: 'Debt-Trap Drifter',
    classification: '저성취 / 저안정 / 빚 함정',
    icon: '💸',
    color: '#b45309', // deep amber
    isWarning: true,
    zone: 'SENSITIVE_CHALLENGER',
    map: { x0: 75, x1: 100, y0: 0, y1: 50 },
  },
  CASHFLOW_BLIND_BUYER: {
    id: 12,
    key: 'CASHFLOW_BLIND_BUYER',
    name: '현금흐름 없는 거품 투자자',
    nameEn: 'Cashflow-Blind Buyer',
    classification: '저성취 / 저안정 / 현금흐름 부재',
    icon: '🫧',
    color: '#a21caf', // fuchsia
    isWarning: true,
    zone: 'OPTIMISTIC_EXPLORER',
    map: { x0: 50, x1: 75, y0: 0, y1: 50 },
  },

  // ─────────────────────────────────────────────────────────
  // 💼 스페셜 성향 (2026-12-06 케빈 님 지시) — 13번째
  //    "저소득인데 빅딜을 먼저 열어서 판매하는 패턴 … 기업가정신이 풍부하다"
  //    · 12종(지도 8칸 + 경고 4종)과 충돌하지 않게 '스페셜' 배지로만 표시한다.
  //    · 지도 칸은 늘리지 않고, 가장 가까운 칸(전략적 레버리지 = 도전·고성취)에
  //      금빛 별 링으로 찍는다. 점의 위치와 이름은 그대로 일치한다.
  // ─────────────────────────────────────────────────────────
  ENTREPRENEUR: {
    id: 13,
    key: 'ENTREPRENEUR',
    name: '기업가',
    nameEn: 'Entrepreneur',
    classification: '스페셜 / 저안정 / 기업가정신',
    icon: '💼',
    color: '#ca8a04', // gold
    isSpecial: true,
    zone: 'STRATEGIC_BUILDER',
    map: { x0: 50, x1: 75, y0: 50, y1: 100 },
  },
};

/** 경고 성향인지 */
export const isWarningPersona = (key) => !!PERSONAS[key]?.isWarning;

/* ── 13종 표시 순서 (지도 8존 → 경고 4종 → 스페셜 1종) ──────────────── */
export const PERSONA_LIST = [
  PERSONAS.DILIGENT_SAVER,
  PERSONAS.SAFE_HAVEN_KEEPER,
  PERSONAS.OPTIMISTIC_EXPLORER,
  PERSONAS.SENSITIVE_CHALLENGER,
  PERSONAS.ANXIOUS_ACHIEVER,
  PERSONAS.MASTER_ARCHITECT,
  PERSONAS.STRATEGIC_BUILDER,
  PERSONAS.ACTIVE_RISK_TAKER,
  PERSONAS.PARALYZED_OBSERVER,
  PERSONAS.IMPULSIVE_TRADER,
  PERSONAS.DEBT_TRAP_DRIFTER,
  PERSONAS.CASHFLOW_BLIND_BUYER,
  PERSONAS.ENTREPRENEUR,
];

/** 스페셜 성향인지 (12종 지도·분류와 별도 표시) */
export const isSpecialPersona = (key) => !!PERSONAS[key]?.isSpecial;

/** 성향이 찍히는 바운더리 key (경고 성향은 zone, 기본 성향은 자기 key) */
export const zoneKeyOf = (key) => PERSONAS[key]?.zone || key;

/** 8개 바운더리 목록 (그리기 순서: 왼쪽 아래 → 오른쪽 위) */
export const PERSONA_MAP_ZONES = [
  PERSONAS.DILIGENT_SAVER,
  PERSONAS.SAFE_HAVEN_KEEPER,
  PERSONAS.OPTIMISTIC_EXPLORER,
  PERSONAS.SENSITIVE_CHALLENGER,
  PERSONAS.ANXIOUS_ACHIEVER,
  PERSONAS.MASTER_ARCHITECT,
  PERSONAS.STRATEGIC_BUILDER,
  PERSONAS.ACTIVE_RISK_TAKER,
];

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

/**
 * 도전성(0~100) — X축 "안정 → 도전"의 근거 점수.
 * 활동 밀도·자산 회전·레버리지·주식 대담성을 합쳐 "얼마나 과감하게 움직였나"를 본다.
 * (성향 판정에는 쓰지 않고, 판정된 바운더리 안에서 점의 상대 위치만 정한다)
 *
 * 2026-12-06 케빈 님 추가 — '기회를 기다리지 않고 만든' 움직임(남의 턴 기회 인수 ·
 *   빅딜 권리 판매 · 기부)은 도전성에 더한다. 기존 4항목의 비중은 그대로 두고
 *   가산점만 얹어, 이 움직임이 없는 판의 점수는 예전과 똑같이 유지한다.
 */
export function calculateChallengeScore(m = {}) {
  const act = classifyActivity(m).score; // 0~100 (매수 밀도 + 기회 활용률)
  const lev = clamp01((m.leverageRatio || 0) / 0.7) * 100;
  const turn = clamp01((m.turnoverRate || 0) / 0.5) * 100;
  const boldLevel = { NONE: 0, TIMID: 20, CAUTIOUS: 45, BOLD: 75, AGGRESSIVE: 100 }[
    m.stockBoldness?.level || 'NONE'
  ];
  // 1,000주 기준 수량 비중도 '대담성'에 반영한다 (한 번에 1,000주를 채우면 만점)
  const bold = Math.max(boldLevel, Math.round(clamp01(m.stockQuantityRatio || 0) * 100));
  const score = act * 0.45 + lev * 0.25 + turn * 0.2 + bold * 0.1;

  // 스스로 만든 기회(남의 턴 인수·권리 판매) 최대 +8, 기부 최대 +6
  const selfMade = (m.otherTurnBuyCount || 0) + (m.rightsSaleCount || 0) + (m.bigDealFlipCount || 0);
  const proactive = clamp01(selfMade / 3) * 8;
  const giving = Math.min(6, (m.charityYesCount || 0) * 3);

  return Math.round(Math.max(0, Math.min(100, score + proactive + giving)));
}

/**
 * 진단된 성향 → 차트 좌표 (0~100).
 * 성향이 정해지면 그 바운더리 안에서만 움직인다 → 점과 이름이 100% 일치한다.
 *   · 가로: 도전성(0~100)을 바운더리 안쪽 18~82%로 매핑
 *   · 세로: 성취도 A를 저성취(0~60)/고성취(50~100) 구간 안쪽 16~84%로 매핑
 */
export function personaMapPosition(personaKey, scores = {}) {
  const zone = PERSONAS[personaKey]?.map;
  const A = Math.max(0, Math.min(100, Number(scores.A) || 0));
  const challenge = Math.max(0, Math.min(100, Number(scores.challenge) || 0));

  if (!zone) {
    // 성향을 모르는 기록은 중앙에 둔다 (바운더리 밖으로 나가지 않게)
    return { x: 50, y: Math.max(2, Math.min(98, A)) };
  }

  const tx = 0.18 + 0.64 * clamp01(challenge / 100);
  // 세로: 바운더리 안쪽 28~80%만 쓴다 — 맨 아래·위 가장자리의 영역 이름표와 점이 겹치지 않게
  const ty = zone.y0 >= 50
    ? 0.28 + 0.5 * clamp01((A - 50) / 50)
    : 0.28 + 0.52 * clamp01(A / 60);

  return {
    x: zone.x0 + (zone.x1 - zone.x0) * tx,
    y: zone.y0 + (zone.y1 - zone.y0) * ty,
  };
}

// ═══════════════════════════════════════════════════════════════
// 2. 메트릭 계산 함수 (분류 결정 지표 10개 + 메시지 보강 지표 10개)
// ═══════════════════════════════════════════════════════════════

/**
 * 핵심 메트릭을 turnLog에서 추출.
 * @param {Array} turnLog - 게임 턴 로그
 * @param {Object} gameData - 게임 메타데이터 (직업, 자산, 시작 자금 등)
 * @returns {Object} 모든 분류·메시지 지표를 포함한 객체
 */
export function calculateMetrics(turnLog, gameData = {}) {
  if (!Array.isArray(turnLog) || turnLog.length === 0) {
    return getEmptyMetrics();
  }

  // 기본 액션 분류
  const buyTurns = turnLog.filter(t => t.action === 'buy');
  const sellTurns = turnLog.filter(t => t.action === 'sell');
  const passTurns = turnLog.filter(t => t.action === 'pass');
  const rightsTurns = turnLog.filter(t => t.action === 'rights');
  const damageTurns = turnLog.filter(t => t.action === 'damage');
  const extraLoanTurns = turnLog.filter(t => t.cellType === 'EXTRA_LOAN');
  const debtRepayTurns = turnLog.filter(t => t.cellType === 'DEBT_REPAY');

  // ─────────────────────────────────────────────────────
  // 분류 결정 지표 (10개)
  // ─────────────────────────────────────────────────────

  // 1. 활용률 (직업별 차이를 정규화)
  const opportunityCount = buyTurns.length + passTurns.length + rightsTurns.length;
  const utilizationRate = opportunityCount > 0
    ? (buyTurns.length / opportunityCount)
    : 0;

  // 2. P/E Ratio
  const passiveIncome = gameData.passiveIncome || 0;
  const totalExpense = gameData.totalExpense || 1;
  const peRatio = passiveIncome / totalExpense;

  // 3. 쥐경주 탈출 여부
  const escaped = !!gameData.escaped;
  const escapeTurn = gameData.escapeTurn || null;

  // 4. 순자산 증식 배수 (시작 월급 × 12 기준)
  //    월급을 모르면 배수를 만들지 않는다(0). 예전처럼 1로 나누면 5,000배 같은 값이 나온다.
  const startSalary = Number(gameData.startSalary) || 0;
  const totalAssets = gameData.totalAssets || 0;
  const totalDebt = gameData.totalDebt || 0;
  const netWorth = totalAssets - totalDebt;
  const salaryBase = startSalary > 0 ? startSalary * 12 : 0;
  const wealthMultiple = salaryBase > 0 ? netWorth / salaryBase : 0;

  // 5. 자산 다각화 (보유 클래스 수)
  const assetClasses = countAssetClasses(gameData.assets || []);

  // 6. 결정 일관성 (비슷한 카드 그룹 내 동일 결정 비율)
  const consistencyRate = calculateConsistency(turnLog);

  // 7. 충동 매매 비율 (0~1턴 내 매도, 가중치 적용)
  const impulsiveTradeScore = calculateImpulsiveTradeScore(turnLog);

  // 8. 자산 회전율
  const turnoverRate = buyTurns.length > 0
    ? (sellTurns.length / buyTurns.length)
    : 0;

  // 9. 레버리지 비율
  const leverageRatio = totalAssets > 0
    ? (totalDebt / totalAssets)
    : 0;

  // 9-1. 매수 1건의 자산 규모 (착수금 + 대출) — "큰 한 방" 판정
  //      턴 로그의 필드는 _buyCost/_loan (이전 버전 buyCost/loan도 허용)
  const assetPriceOf = (t) => {
    const cost = Number(t._buyCost ?? t.buyCost ?? 0) || 0;
    const loan = Number(t._loan ?? t.loan ?? 0) || 0;
    return cost + loan;
  };
  const buyValues = buyTurns.map(assetPriceOf);
  const avgAssetPrice = buyValues.length
    ? buyValues.reduce((a, b) => a + b, 0) / buyValues.length
    : 0;
  const bigBetCount = buyValues.filter((v) => v >= 40000).length;

  // 10. 현금 비중
  const cash = gameData.cash || 0;
  const cashRatio = totalAssets > 0
    ? (cash / (totalAssets + cash))
    : 1;

  // ─────────────────────────────────────────────────────
  // 메시지 보강 지표 (10개)
  // ─────────────────────────────────────────────────────

  // M1. 주식 대담성
  const stockBoldness = calculateStockBoldness(buyTurns);

  // M2. 좋은 매물 카드 매수율
  const goodDealStats = calculateGoodDealStats(turnLog);

  // M3. 자산 클래스 매수 비중
  const assetClassRatio = calculateAssetClassRatio(buyTurns);

  // M4. 대출 활용 적극성
  const loanUsageStats = calculateLoanUsage(buyTurns);

  // M5. 평균 보유 기간
  const avgHoldingPeriod = calculateAvgHoldingPeriod(turnLog);

  // M6. 인플레이션 면역 자산 보유 (BIG DEAL #4)
  const hasInflationProof = checkInflationProofAsset(turnLog, gameData);

  // M7. 위기 카드 후 침착도
  const crisisResponse = analyzeCrisisResponse(turnLog);

  // M8. DOODAD 후 추가 대출
  const doodadLoanCount = countDoodadTriggeredLoans(turnLog);

  // M9. 매수 분포 (전반/중반/후반)
  const totalTurns = Math.max(...turnLog.map(t => Number(t.turn) || 0), turnLog.length, 1);
  const buyDistribution = calculateBuyDistribution(buyTurns, totalTurns);

  // M10. 사업체 보유 수
  const businessCount = countBusinesses(gameData.assets || []);

  // ─────────────────────────────────────────────────────
  // 2026-12-06 추가 — 게임 로그 기반 세밀 지표 + 경고 4지표
  //   (케빈 님 기준: 건당 현금흐름·ROI·나쁜 빚·놓친 호기·충동매도·무수익 편중)
  // ─────────────────────────────────────────────────────

  // W1. 매수 1건당 평균 월 현금흐름 / 평균 ROI
  const buyCashflows = buyTurns.map(cashflowOfTurn);
  const buyDowns = buyTurns.map(downPaymentOfTurn);
  const totalBuyCashflow = buyCashflows.reduce((a, b) => a + b, 0);
  const avgCashflowPerBuy = buyTurns.length
    ? totalBuyCashflow / buyTurns.length
    : 0;
  const roiSamples = buyTurns
    .map((t, i) => (buyDowns[i] > 0 ? (buyCashflows[i] * 12) / buyDowns[i] : null))
    .filter((v) => v != null && Number.isFinite(v));
  const avgBuyRoi = roiSamples.length
    ? roiSamples.reduce((a, b) => a + b, 0) / roiSamples.length
    : 0;

  // W2. 나쁜 빚 — 이자로 월 현금흐름이 깎인 매수 + 지출/위기 추가 대출
  const negativeCashflowBuyCount = buyTurns.filter((t) => cashflowOfTurn(t) < 0).length;
  const extraLoanBorrowCount = turnLog.filter(
    (t) => t.cellType === 'EXTRA_LOAN' && t._loanAction !== 'repay'
  ).length;
  const extraLoanRepayCount = turnLog.filter(
    (t) => t.cellType === 'EXTRA_LOAN' && t._loanAction === 'repay'
  ).length;
  const badDebtCount = negativeCashflowBuyCount + extraLoanBorrowCount;

  // W3. 현금이 있었는데 놓친 '꼭 사시오' 기회 — 매 턴 현금을 끝에서 거슬러 복원
  const cashAt = cashTimeline(turnLog, Number(gameData.cash) || 0);
  const missedGoodDealCount = turnLog.filter((t, i) => {
    if (t.action !== 'pass' || !isGoodDealCard(t.card)) return false;
    const down = downPaymentOfTurn(t);
    if (down <= 0) return false;
    return cashAt(i) >= down; // 살 수 있는 현금이 있었는데도 패스
  }).length;

  // W4. 충동 매도 — 매수 후 0~1턴 안에 판 횟수
  const impulsiveTradeCount = countImpulsiveTrades(turnLog);

  // W5. 현금흐름 0 이하 자산 비중 · 한 자산 집중도
  const holdingBasis = (Array.isArray(gameData.assets) ? gameData.assets.filter(Boolean) : [])
    .map((a) => ({
      cf: Number(a.cf ?? a._cf ?? 0) || 0,
      down: Number(a.downPay ?? a.down ?? a.value ?? 0) || 0,
    }))
    .filter((a) => a.down > 0 || a.cf !== 0);
  const basis = holdingBasis.length
    ? holdingBasis
    : buyTurns.map((t) => ({ cf: cashflowOfTurn(t), down: downPaymentOfTurn(t) }));
  const zeroCashflowRatio = basis.length
    ? basis.filter((a) => a.cf <= 0).length / basis.length
    : 0;
  const totalDownPayment = basis.reduce((s, a) => s + a.down, 0);
  const maxAssetShare = totalDownPayment > 0
    ? Math.max(...basis.map((a) => a.down)) / totalDownPayment
    : 0;

  // W6. 주식 매수 수량 비중 — 1회 최대 1,000주를 기준으로 본다
  //     (shares → 없으면 매수금액 ÷ 주당가격)
  const stockBuyTurns = buyTurns.filter((t) =>
    t._assetType === '주식' || t.assetType === '주식' ||
    (Number(t.shares ?? t._shares ?? 0) || 0) > 0 ||
    /주식/.test(t.card?.sub || '')
  );
  const stockSharesOf = (t) => {
    const shares = Number(t.shares ?? t._shares ?? 0) || 0;
    if (shares > 0) return shares;
    const price = Number(t._stockPrice) || parseMoney(t.card?.price);
    const cost = Number(t._buyCost ?? 0) || 0;
    return price > 0 ? cost / price : 0;
  };
  const stockShares = stockBuyTurns.map(stockSharesOf).filter((v) => v > 0);
  const maxStockShares = stockShares.length ? Math.max(...stockShares) : 0;
  const avgStockShares = stockShares.length
    ? stockShares.reduce((a, b) => a + b, 0) / stockShares.length
    : 0;
  const stockQuantityRatio = clamp01(maxStockShares / 1000); // 1,000주 = 1.0
  const stockInvestedCash = stockBuyTurns.reduce(
    (s, t) => s + (Number(t._buyCost ?? 0) || 0), 0
  );
  const stockCashShare = totalDownPayment > 0
    ? clamp01(stockInvestedCash / totalDownPayment)
    : 0;

  // W7. 대출 뒤 월 여유현금흐름 · 현금 여유율 (현금 ÷ 월 지출 = 몇 달치)
  const monthlyExpense = Number(gameData.totalExpense) || 0;
  const monthlySurplus = (Number(gameData.passiveIncome) || 0) - monthlyExpense;
  const postDebtCashflowMargin = monthlyExpense > 0 ? monthlySurplus / monthlyExpense : 0;
  const postDebtCashBuffer = monthlyExpense > 0
    ? (Number(gameData.cash) || 0) / monthlyExpense
    : 0;
  const monthlyDebtService = Math.round((Number(gameData.totalDebt) || 0) * 0.1);

  // W8. 저금리 기본 부채 상환 → 이후 고금리 추가대출 패턴
  const firstDebtRepayIdx = turnLog.findIndex((t) => t.cellType === 'DEBT_REPAY');
  const repayThenExtraLoanCount = firstDebtRepayIdx >= 0
    ? turnLog.slice(firstDebtRepayIdx + 1).filter(
        (t) => t.cellType === 'EXTRA_LOAN' && t._loanAction !== 'repay'
      ).length
    : 0;
  const repayThenExtraLoan = repayThenExtraLoanCount > 0;
  const inefficientDebtOrderCount = repayThenExtraLoanCount;

  // ─────────────────────────────────────────────────────
  // 2026-12-06 (2차) — 판의 환경 지표
  //   시장 온도 · 남의 턴 기회 인수 · 빅딜 권리 판매/되팔기 · 출산 · 기부
  //   (케빈 님: "마켓이 적게 나오면 시장이 잠잠·침체, 자주 나오면 과열")
  // ─────────────────────────────────────────────────────

  // E1. 시장 온도 — MARKET 계열 카드(타인 마켓 포함)가 몇 턴에 나왔나
  const marketTurnSet = new Set();
  let otherMarketCardCount = 0;
  for (const t of turnLog) {
    const dt = String(t?.dealType || '');
    if (
      t?.cellType === 'MARKET' || t?.cellType === 'EXT_SELL' ||
      dt === 'MARKET' || dt === '타인MARKET'
    ) {
      marketTurnSet.add(Number(t.turn) || 0);
    }
    if (dt === '타인MARKET') otherMarketCardCount += 1;
  }
  const marketTurns = marketTurnSet.size;
  const marketRatio = totalTurns > 0 ? marketTurns / totalTurns : 0;
  const marketTemperature = marketRatio >= 0.18 ? '과열' : marketRatio <= 0.06 ? '잠잠' : '보통';
  const marketTemperatureText = {
    과열: '시장 카드가 자주 떠서 시장이 과열된 판 — 팔 기회가 자주 왔다',
    보통: '시장 카드가 평소만큼 떠서 시장이 무난했던 판',
    잠잠: '시장 카드가 거의 뜨지 않아 시장이 잠잠했거나 침체된 판 — 팔 기회가 드물었다',
  }[marketTemperature];

  // E2. 다른 사람의 턴에 기회를 사들임 (권리금을 주고 인수한 EXTRA_BUY)
  const otherDealBuyTurns = turnLog.filter(
    (t) => t.cellType === 'EXTRA_BUY' && t.action === 'buy'
  );
  const otherTurnBuyCount = otherDealBuyTurns.length;
  const otherTurnBuyPaidCount = otherDealBuyTurns.filter(
    (t) => (Number(t._deposit) || 0) > 0
  ).length;
  const otherTurnBuySpend = otherDealBuyTurns.reduce(
    (s, t) => s + (Number(t._deposit) || 0) + (Number(t._buyCost) || 0),
    0
  );

  // E3. 빅딜을 먼저 열어 판매 — 권리 판매(action: rights) · 빅딜 되팔기
  const isBigDealTurn = (t) =>
    /BIG\s*DEAL|빅딜|deal2/i.test(String(t?.dealType || t?.card?.dealType || ''));
  const rightsSaleTurns = turnLog.filter((t) => t.action === 'rights');
  const rightsSaleCount = rightsSaleTurns.length;
  const rightsSaleTotal = rightsSaleTurns.reduce(
    (s, t) => s + (Number(t._rightsPrice) || 0),
    0
  );
  const bigDealRightsSaleTurns = rightsSaleTurns.filter(isBigDealTurn);
  const bigDealRightsSaleCount = bigDealRightsSaleTurns.length;

  const bigDealBuys = buyTurns.filter(isBigDealTurn);
  const bigDealFlips = [];
  for (const b of bigDealBuys) {
    const sell = sellTurns.find(
      (s) =>
        s.card?.sub && b.card?.sub && s.card.sub === b.card.sub &&
        (Number(s.turn) || 0) >= (Number(b.turn) || 0)
    );
    if (sell) bigDealFlips.push({ buy: b, sell });
  }
  const bigDealFlipCount = bigDealFlips.length;
  const bigDealFlipGain = bigDealFlips.reduce((sum, { buy: b, sell }) => {
    const inCost = Number(b._buyCost ?? b.buyCost ?? 0) || 0;
    const out = Number(sell._sellPrice ?? 0) || 0;
    const loan = Number(sell._assetLoan ?? 0) || 0;
    return sum + Math.max(0, out - loan - inCost);
  }, 0);

  // E4. 기업가정신의 첫 장면 + 작은 시드 출발
  const entrepreneurTurns = [
    ...bigDealRightsSaleTurns,
    ...otherDealBuyTurns,
    ...bigDealFlips.map(({ buy: b }) => b),
  ]
    .map((t) => Number(t.turn) || 0)
    .filter((n) => n > 0);
  const entrepreneurFirstTurn = entrepreneurTurns.length ? Math.min(...entrepreneurTurns) : null;
  const LOW_INCOME_JOBS = ['관리인', '비서', '정비공', '트럭운전사', '배송기사'];
  const jobNameText = String(gameData.jobName || gameData.jobLabel || '');
  const lowIncomeJob = LOW_INCOME_JOBS.some((j) => jobNameText.includes(j));
  const smallSeedStart = lowIncomeJob || (startSalary > 0 && startSalary <= 2900);

  // E5. 출산 — 예상치 못한 고정지출이지만 축복인 생활 변화
  const babyTurns = turnLog.filter((t) => t.cellType === 'BABY');
  const babyCount = babyTurns.length;
  const babiesTotal = Math.max(Number(gameData.babies) || 0, babyCount);
  const babyMonthlyCost = (findJob(jobNameText)?.childCost || 0) * babyCount;

  // E6. 기부 — charity_yes / charity_no 가중치 (기부 뒤 3턴 주사위 2개)
  const charityTurns = turnLog.filter((t) => t.cellType === 'CHARITY');
  const charityYesCount = charityTurns.filter(
    (t) => t._donated === true || t.action === 'charity_yes'
  ).length;
  const charityNoCount = charityTurns.length - charityYesCount;
  const charityDonatedAmount = charityTurns.reduce(
    (s, t) =>
      s + (t._donated === true || t.action === 'charity_yes' ? Number(t._donationAmount) || 0 : 0),
    0
  );
  const charityDiceTurns = Math.min(3 * charityYesCount, Math.max(0, totalTurns));

  return {
    // 분류 결정 지표
    utilizationRate,
    peRatio,
    escaped,
    escapeTurn,
    wealthMultiple,
    assetClasses,
    consistencyRate,
    impulsiveTradeScore,
    turnoverRate,
    leverageRatio,
    cashRatio,

    // 메시지 보강 지표
    stockBoldness,
    goodDealStats,
    assetClassRatio,
    loanUsageStats,
    avgHoldingPeriod,
    hasInflationProof,
    crisisResponse,
    doodadLoanCount,
    buyDistribution,
    businessCount,

    // 경고 판정 지표 (2026-12-06)
    avgCashflowPerBuy,
    avgBuyRoi,
    negativeCashflowBuyCount,
    extraLoanBorrowCount,
    extraLoanRepayCount,
    badDebtCount,
    missedGoodDealCount,
    impulsiveTradeCount,
    zeroCashflowRatio,
    maxAssetShare,
    totalBuyCashflow,
    stockQuantityRatio,
    maxStockShares,
    avgStockShares,
    stockCashShare,
    stockInvestedCash,
    postDebtCashflowMargin,
    postDebtCashBuffer,
    monthlyDebtService,
    monthlySurplus,
    repayThenExtraLoan,
    repayThenExtraLoanCount,
    inefficientDebtOrderCount,

    // 판의 환경 지표 (2026-12-06 2차)
    marketTurns,
    marketRatio,
    marketTemperature,
    marketTemperatureText,
    otherMarketCardCount,
    otherTurnBuyCount,
    otherTurnBuyPaidCount,
    otherTurnBuySpend,
    rightsSaleCount,
    rightsSaleTotal,
    bigDealRightsSaleCount,
    bigDealFlipCount,
    bigDealFlipGain,
    entrepreneurFirstTurn,
    smallSeedStart,
    lowIncomeJob,
    babyCount,
    babiesTotal,
    babyMonthlyCost,
    charityOffers: charityTurns.length,
    charityYesCount,
    charityNoCount,
    charityDonatedAmount,
    charityDiceTurns,

    // 기본 카운트
    buyCount: buyTurns.length,
    sellCount: sellTurns.length,
    passCount: passTurns.length,
    rightsCount: rightsTurns.length,
    totalTurns,
    opportunityCount,
    // 턴 보정 지표
    buyRate: buyTurns.length / Math.max(1, totalTurns),
    avgAssetPrice,
    bigBetCount,
  };
}

// ─────────────────────────────────────────────────────────────
// 헬퍼 함수들
// ─────────────────────────────────────────────────────────────

function getEmptyMetrics() {
  return {
    utilizationRate: 0, peRatio: 0, escaped: false, escapeTurn: null,
    wealthMultiple: 0, assetClasses: 0, consistencyRate: 0,
    impulsiveTradeScore: 0, turnoverRate: 0, leverageRatio: 0, cashRatio: 1,
    stockBoldness: { level: 'NONE', avgShares: 0, maxShares: 0, count: 0 },
    goodDealStats: { encountered: 0, bought: 0, rate: 0 },
    assetClassRatio: { realEstate: 0, stock: 0, business: 0, land: 0 },
    loanUsageStats: { loanedBuys: 0, totalBuys: 0, rate: 0 },
    avgHoldingPeriod: 0,
    hasInflationProof: false,
    crisisResponse: { encountered: 0, calmResponse: 0 },
    doodadLoanCount: 0,
    buyDistribution: { early: 0, middle: 0, late: 0 },
    businessCount: 0,
    avgCashflowPerBuy: 0, avgBuyRoi: 0, negativeCashflowBuyCount: 0,
    extraLoanBorrowCount: 0, extraLoanRepayCount: 0, badDebtCount: 0,
    missedGoodDealCount: 0, impulsiveTradeCount: 0,
    zeroCashflowRatio: 0, maxAssetShare: 0, totalBuyCashflow: 0,
    stockQuantityRatio: 0, maxStockShares: 0, avgStockShares: 0,
    stockCashShare: 0, stockInvestedCash: 0,
    postDebtCashflowMargin: 0, postDebtCashBuffer: 0, monthlyDebtService: 0, monthlySurplus: 0,
    repayThenExtraLoan: false, repayThenExtraLoanCount: 0, inefficientDebtOrderCount: 0,
    marketTurns: 0, marketRatio: 0, marketTemperature: '보통', marketTemperatureText: '',
    otherMarketCardCount: 0, otherTurnBuyCount: 0, otherTurnBuyPaidCount: 0, otherTurnBuySpend: 0,
    rightsSaleCount: 0, rightsSaleTotal: 0, bigDealRightsSaleCount: 0,
    bigDealFlipCount: 0, bigDealFlipGain: 0, entrepreneurFirstTurn: null,
    smallSeedStart: false, lowIncomeJob: false,
    babyCount: 0, babiesTotal: 0, babyMonthlyCost: 0,
    charityOffers: 0, charityYesCount: 0, charityNoCount: 0, charityDonatedAmount: 0, charityDiceTurns: 0,
    buyCount: 0, sellCount: 0, passCount: 0, rightsCount: 0, totalTurns: 0,
    opportunityCount: 0, buyRate: 0, avgAssetPrice: 0, bigBetCount: 0,
  };
}

/**
 * "$2K" "+$220" "- $150" "35,000" 같은 표기를 숫자로 바꾼다.
 * 카드 원문(card.cf / card.down)은 문자열이라 이 변환이 필요하다.
 */
export function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const s = String(value ?? '').replace(/,/g, '').trim();
  if (!s) return 0;
  // "-$150"처럼 마이너스가 $ 앞에 오는 표기도 음수로 읽는다
  const negative = /^-/.test(s) || /-\s*\$/.test(s);
  const m = s.match(/(\d+(?:\.\d+)?)\s*([kKmM])?/);
  if (!m) return 0;
  const n = Number(m[1]);
  const mult = /k/i.test(m[2] || '') ? 1000 : /m/i.test(m[2] || '') ? 1000000 : 1;
  return Math.round(n * mult) * (negative ? -1 : 1);
}

/** 매수 턴의 월 현금흐름 (신 스키마 _cf → 카드 원문 cf 순) */
function cashflowOfTurn(t) {
  if (!t) return 0;
  if (t._cf != null && Number.isFinite(Number(t._cf))) return Number(t._cf);
  return parseMoney(t.card?.cf);
}

/** 매수 턴의 착수금 (신 스키마 _buyCost → 카드 원문 down 순) */
function downPaymentOfTurn(t) {
  if (!t) return 0;
  if (t._buyCost != null && Number.isFinite(Number(t._buyCost))) return Number(t._buyCost);
  return parseMoney(t.card?.down);
}

/** '꼭 사시오' 성격의 카드인가 — special·ROI 100%↑·문구 */
export function isGoodDealCard(card) {
  if (!card) return false;
  if (card.special === '좋은 매물') return true;
  const roi = parseMoney(card.roi); // "132%" → 132
  if (roi >= 100) return true;
  return /꼭\s*사시오/.test(card.desc || '');
}

/**
 * 턴별 현금 증감액 — 끝 현금에서 거슬러 올라가 "그 턴 직전 현금"을 복원하는 데 쓴다.
 * (게임 상태 엔진과 같은 규칙: 매수 -착수금-권리금, 매도 +회수액, 페이데이 +기록된 금액 …)
 */
function cashDeltaOfTurn(t) {
  if (!t) return 0;
  const buyCost = Number(t._buyCost ?? 0) || 0;
  const deposit = Number(t._deposit ?? 0) || 0;
  switch (t.cellType) {
    case 'OPPORTUNITY':
      if (t.action === 'buy') return -(buyCost + deposit);
      if (t.action === 'sell') {
        return (Number(t._sellPrice ?? 0) || 0) * (Number(t._sellQty ?? t.shares ?? 0) || 0);
      }
      if (t.action === 'rights') return Number(t._rightsPrice ?? 0) || 0;
      return 0;
    case 'EXTRA_BUY':
      return -(buyCost + deposit);
    case 'MARKET':
    case 'EXT_SELL':
      if (t.action === 'sell') {
        return Math.max(0, (Number(t._sellPrice ?? 0) || 0) - (Number(t._assetLoan ?? 0) || 0));
      }
      if (t.action === 'damage') return -(Number(t._damageAmount ?? 0) || 0);
      return 0;
    case 'STOCK_SELL':
      return (Number(t._sellQty ?? 0) || 0) * (Number(t._sellPrice ?? 0) || 0);
    case 'DOODAD':
      return -(Number(t._amount ?? 0) || 0);
    case 'PAYDAY':
    case 'PAYDAY_PASS':
      return Number(t._payAmount ?? 0) || 0;
    case 'CHARITY':
      return t._donated ? -(Number(t._donationAmount ?? 0) || 0) : 0;
    case 'DOWNSIZED':
      return -(Number(t._expense ?? 0) || 0);
    case 'EXTRA_LOAN':
      return t._loanAction === 'repay'
        ? -(Number(t._loanAmount ?? 0) || 0)
        : (Number(t._loanAmount ?? 0) || 0);
    case 'EXTRA_CASH':
      return Number(t._cashDelta ?? 0) || 0;
    case 'DEBT_REPAY':
      return -(Number(t._principal ?? 0) || 0);
    default:
      return 0;
  }
}

/**
 * 각 턴 '직전'의 현금 잔액 배열.
 * 마지막 현금에서 이후 턴의 증감을 빼면 그 시점 현금이 된다.
 * 기록이 빠진 턴은 0으로 두므로 값은 근사치다(놓친 호기 판정에만 쓴다).
 */
export function cashTimeline(turnLog, finalCash = 0) {
  const list = Array.isArray(turnLog) ? turnLog : [];
  const len = list.length;
  const suffix = new Array(len + 1).fill(0);
  for (let i = len - 1; i >= 0; i--) {
    suffix[i] = suffix[i + 1] + cashDeltaOfTurn(list[i]);
  }
  return (i) => {
    const idx = Math.max(0, Math.min(len, Number(i) || 0));
    return (Number(finalCash) || 0) - suffix[idx];
  };
}

/** 매수 후 0~1턴 안에 매도한 횟수 (같은 카드 sub 기준) */
function countImpulsiveTrades(turnLog) {
  const buys = (turnLog || []).filter((t) => t.action === 'buy' && t.card);
  const sells = (turnLog || []).filter((t) => t.action === 'sell' && t.card);
  let count = 0;
  const used = new Set();
  sells.forEach((sellT) => {
    const idx = buys.findIndex(
      (b, bi) => !used.has(bi) && b.card?.sub === sellT.card?.sub && b.turn <= sellT.turn
    );
    if (idx < 0) return;
    used.add(idx);
    const holdTurns = (Number(sellT.turn) || 0) - (Number(buys[idx].turn) || 0);
    if (holdTurns <= 1) count++;
  });
  return count;
}

function countAssetClasses(assets) {
  const types = new Set();
  assets.forEach(a => {
    if (!a) return;
    if (a.type === '주식') types.add('stock');
    else if (a.type === '부동산') types.add('realEstate');
    else if (a.type === '사업체' || a.type === '동업') types.add('business');
    else if (a.type === '땅') types.add('land');
  });
  return types.size;
}

function calculateConsistency(turnLog) {
  // 비슷한 카드 그룹별 (콘도/주택3-2/사업체/주식 등) 동일 결정 비율
  const groups = {};
  turnLog.forEach(t => {
    if (!t.card || !t.card.sub) return;
    if (!['buy', 'pass', 'rights'].includes(t.action)) return;

    const subKey = (t.card.sub || '').replace(/\d/g, '').trim(); // 숫자 제거 (시장가 다른 같은 카드)
    if (!groups[subKey]) groups[subKey] = [];
    groups[subKey].push(t.action);
  });

  let totalGroups = 0;
  let consistentGroups = 0;
  Object.values(groups).forEach(actions => {
    if (actions.length < 2) return; // 1번만 등장하면 일관성 측정 불가
    totalGroups++;
    const dominantAction = mostFrequent(actions);
    const consistencyInGroup = actions.filter(a => a === dominantAction).length / actions.length;
    if (consistencyInGroup >= 0.7) consistentGroups++;
  });

  return totalGroups > 0 ? (consistentGroups / totalGroups) : 0.5; // 기본값 50%
}

function mostFrequent(arr) {
  const counts = {};
  arr.forEach(v => counts[v] = (counts[v] || 0) + 1);
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function calculateImpulsiveTradeScore(turnLog) {
  // 매수 → 매도 페어 추적, 0턴 가중치 ×3, 1턴 ×1, 2턴+ 충동 아님
  const buys = turnLog.filter(t => t.action === 'buy' && t.card);
  const sells = turnLog.filter(t => t.action === 'sell' && t.card);

  if (sells.length === 0) return 0; // 매도 없음 = 충동 0%

  let weightedImpulsive = 0;
  let total = 0;

  sells.forEach(sellT => {
    const matchedBuy = buys.find(b =>
      b.card?.sub === sellT.card?.sub &&
      b.turn <= sellT.turn
    );
    if (!matchedBuy) return;

    const holdTurns = sellT.turn - matchedBuy.turn;
    total++;
    if (holdTurns === 0) weightedImpulsive += 3;
    else if (holdTurns === 1) weightedImpulsive += 1;
    // 2턴 이상은 충동 아님 (가중치 0)
  });

  return total > 0 ? (weightedImpulsive / (total * 3)) : 0; // 정규화: 0~1
}

function calculateStockBoldness(buyTurns) {
  const stockBuys = buyTurns.filter(t =>
    t.card && t.shares != null && t.shares > 0
  );

  if (stockBuys.length === 0) {
    return { level: 'NONE', avgShares: 0, maxShares: 0, count: 0, quantityRatio: 0 };
  }

  const avgShares = stockBuys.reduce((s, t) => s + t.shares, 0) / stockBuys.length;
  const maxShares = Math.max(...stockBuys.map(t => t.shares));
  // 1회 최대 1,000주를 기준으로 한 수량 비중 (0~1)
  const quantityRatio = clamp01(maxShares / 1000);

  let level;
  if (maxShares >= 1000 || avgShares >= 201) level = 'AGGRESSIVE'; // 1,000주↑ 또는 평균 201주+
  else if (avgShares >= 101) level = 'BOLD';    // 101~200주 대담형
  else if (avgShares >= 11) level = 'CAUTIOUS'; // 11~100주 중간형
  else level = 'TIMID';                         // 1~10주 초보형

  return { level, avgShares: Math.round(avgShares), maxShares, count: stockBuys.length, quantityRatio };
}

function calculateGoodDealStats(turnLog) {
  // "좋은 매물" 카드 등장 횟수와 매수 횟수
  const encountered = turnLog.filter(t =>
    t.card && t.card.special === '좋은 매물'
  ).length;

  const bought = turnLog.filter(t =>
    t.card && t.card.special === '좋은 매물' && t.action === 'buy'
  ).length;

  return {
    encountered,
    bought,
    rate: encountered > 0 ? (bought / encountered) : 0,
  };
}

function calculateAssetClassRatio(buyTurns) {
  const counts = { realEstate: 0, stock: 0, business: 0, land: 0 };
  buyTurns.forEach(t => {
    if (!t.card) return;
    const sub = t.card.sub || '';
    if (sub.includes('주식') || t.shares != null) counts.stock++;
    else if (sub.includes('사업') || sub.includes('동업') || sub.includes('PC') || sub.includes('세탁') || sub.includes('도넛') || sub.includes('피자') || sub.includes('B&B') || sub.includes('쇼핑') || sub.includes('세차') || sub.includes('문구') || sub.includes('부업')) counts.business++;
    else if (sub.includes('땅')) counts.land++;
    else counts.realEstate++;
  });
  const total = buyTurns.length || 1;
  return {
    realEstate: counts.realEstate / total,
    stock: counts.stock / total,
    business: counts.business / total,
    land: counts.land / total,
  };
}

function calculateLoanUsage(buyTurns) {
  // 🐞 수정: 턴 로그는 대출을 _loan(신) / loan(구) 에 담는다. t.loan만 보면 항상 0이었다.
  const loanedBuys = buyTurns.filter(t => (Number(t._loan ?? t.loan ?? 0) || 0) > 0).length;
  const totalBuys = buyTurns.length;
  return {
    loanedBuys,
    totalBuys,
    rate: totalBuys > 0 ? (loanedBuys / totalBuys) : 0,
  };
}

function calculateAvgHoldingPeriod(turnLog) {
  const buys = turnLog.filter(t => t.action === 'buy' && t.card);
  const sells = turnLog.filter(t => t.action === 'sell' && t.card);

  if (sells.length === 0) return null; // 매도 없으면 측정 불가

  let totalHold = 0;
  let pairs = 0;
  sells.forEach(sellT => {
    const matchedBuy = buys.find(b =>
      b.card?.sub === sellT.card?.sub && b.turn <= sellT.turn
    );
    if (!matchedBuy) return;
    totalHold += sellT.turn - matchedBuy.turn;
    pairs++;
  });

  return pairs > 0 ? (totalHold / pairs) : null;
}

function checkInflationProofAsset(turnLog, gameData) {
  // BIG DEAL #4 (올캐시 매입 $60K 주택, inflationProof:true) 보유 여부
  // 매수 후 매도 안 했으면 보유 중
  const bought = turnLog.some(t =>
    t.action === 'buy' &&
    t.card &&
    (t.card.inflationProof === true || t.card.special === '올캐시 매입')
  );
  const sold = turnLog.some(t =>
    t.action === 'sell' &&
    t.card &&
    (t.card.inflationProof === true || t.card.special === '올캐시 매입')
  );
  return bought && !sold;
}

function analyzeCrisisResponse(turnLog) {
  // 위기 카드 (인플레이션, 국제 금융 위기) 등장 후 다음 턴의 행동 분석
  const crisisCards = turnLog.filter(t =>
    t.card && (
      /인플레이션|물가폭등/.test(t.card.desc || '') ||
      /국제 금융 위기|주식 상장 폐지/.test(t.card.desc || '')
    )
  );

  let calm = 0;
  crisisCards.forEach(crisis => {
    const nextTurn = turnLog.find(t => t.turn === crisis.turn + 1);
    if (!nextTurn) {
      calm++; // 위기 후 추가 행동 없음 = 침착
      return;
    }
    // 패닉성 매도가 아니면 침착
    if (nextTurn.action !== 'sell') calm++;
  });

  return {
    encountered: crisisCards.length,
    calmResponse: calm,
  };
}

function countDoodadTriggeredLoans(turnLog) {
  // DOODAD 직후 EXTRA_LOAN이 있으면 DOODAD가 트리거한 대출로 간주
  let count = 0;
  turnLog.forEach((t, idx) => {
    if (t.cellType === 'DOODAD') {
      const next = turnLog[idx + 1];
      if (next && next.cellType === 'EXTRA_LOAN') count++;
    }
  });
  return count;
}

function calculateBuyDistribution(buyTurns, totalTurns) {
  if (totalTurns === 0) return { early: 0, middle: 0, late: 0 };
  const early = Math.ceil(totalTurns / 3);
  const middle = Math.ceil(totalTurns * 2 / 3);

  let earlyCount = 0, middleCount = 0, lateCount = 0;
  buyTurns.forEach(t => {
    if (t.turn <= early) earlyCount++;
    else if (t.turn <= middle) middleCount++;
    else lateCount++;
  });

  const total = buyTurns.length || 1;
  return {
    early: earlyCount / total,
    middle: middleCount / total,
    late: lateCount / total,
  };
}

function countBusinesses(assets) {
  return assets.filter(a => {
    if (!a) return false;
    if (a.type === '사업체' || a.type === '동업') return true;
    const name = a.name || '';
    return /PC|세탁소|문구|빨래방|세차장|피자|도넛|B&B|쇼핑몰|동업/.test(name);
  }).length;
}

// ═══════════════════════════════════════════════════════════════
// 3. 페르소나 분류 알고리즘 (분류 결정 지표 10개 사용)
// ═══════════════════════════════════════════════════════════════

/**
 * 게임 로그를 기반으로 13 페르소나(기본 8 + 경고 4 + 스페셜 기업가 1) 중 하나로 진단.
 * @param {Array} turnLog - 게임 턴 로그
 * @param {Object} gameData - 게임 메타데이터
 * @returns {Object} { persona: string, metrics: Object, scores: Object }
 */
export function diagnosePersona(turnLog, gameData = {}) {
  const metrics = calculateMetrics(turnLog, gameData);

  // 3축 점수 계산
  const A = calculateAchievementScore(metrics); // 0~100
  const S = calculateStabilityScore(metrics);   // 0~100
  const challenge = calculateChallengeScore(metrics); // 0~100 (X축 안정 → 도전)
  const activityInfo = classifyActivity(metrics); // { level, score, buyRate, utilization }

  const isHighA = A >= 60;
  const isHighS = S >= 60;

  // 페르소나 결정
  const persona = classifyPersona({
    isHighA, isHighS, activity: activityInfo.level, metrics
  });

  return {
    persona,
    personaInfo: PERSONAS[persona],
    metrics,
    scores: {
      A, S,
      challenge,                      // 도전성 (차트 X축)
      map: personaMapPosition(persona, { A, S, challenge }),
      C: activityInfo.level,          // 호환: 활동성 LOW/MID/HIGH
      activity: activityInfo.level,
      activityScore: activityInfo.score,
      buyRate: activityInfo.buyRate,
      utilizationRate: activityInfo.utilization,
      isHighA, isHighS,
    },
  };
}

// ─────────────────────────────────────────────────────────────
// 활동성: 절대 매수 횟수 → "턴 수 대비 매수 밀도 + 기회 대비 활용률"
//
// 예전: 매수 6회 이상 HIGH / 3~5회 MID / 0~2회 LOW
//   → 10~15턴짜리 짧은 판은 구조적으로 6회를 채울 수 없어서 늘 LOW,
//     그래서 페르소나가 ⑦·⑧(거의 안 함)로 쏠렸다.
// 지금: 24턴에 6회(턴당 0.25)를 '매우 적극' 기준으로 두고 밀도로 판정한 뒤,
//       기회를 만났을 때 실제로 산 비율(활용률)로 한 단계 보정한다.
// ─────────────────────────────────────────────────────────────
export function classifyActivity(m) {
  const turns = Math.max(1, m.totalTurns || 0);
  const buyRate = (m.buyCount || 0) / turns;
  const utilization = m.utilizationRate || 0;

  let level =
    buyRate >= 0.22 ? 'HIGH' :
    buyRate >= 0.12 ? 'MID' : 'LOW';

  // 기회 대비 활용률 보정 (패스만 반복한 판은 한 단계 내린다)
  if (level === 'HIGH' && utilization < 0.25 && m.buyCount < 6) level = 'MID';
  if (level === 'MID' && utilization >= 0.7 && m.buyCount >= 2) level = 'HIGH';
  if (level === 'LOW' && utilization >= 0.7 && m.buyCount >= 2) level = 'MID';

  // 표시용 0~100 (사분면 점 크기 등)
  const densityScore = Math.min(1, buyRate / 0.3) * 70;
  const utilScore = Math.min(1, utilization / 0.7) * 30;
  return {
    level,
    score: Math.round(densityScore + utilScore),
    buyRate,
    utilization,
  };
}

// ─────────────────────────────────────────────────────────────
// 성취도 A (0~100)
//
// 예전: 쥐경주 탈출 35점 + P/E 30 + 순자산 25 + 다각화 10
//   → 탈출하지 못한 판은 65점 상한이라 거의 모두 '저성취'가 됐고,
//     탈출 여부가 사실상 유일한 판정 기준이었다.
// 지금: 탈출은 '보너스'로 낮추고(30 → 26), 탈출에 이르지 못해도
//       P/E 진행도·순자산 성장(턴 수 보정)·자산 구성의 질로 성취를 인정한다.
// ─────────────────────────────────────────────────────────────
function calculateAchievementScore(m) {
  const turns = Math.max(1, m.totalTurns || 0);

  // 1) 탈출/탈출 근접 (0~26)
  let escapeScore = 0;
  if (m.escaped) escapeScore = 26;
  else if (m.peRatio >= 0.9) escapeScore = 18;
  else if (m.peRatio >= 0.7) escapeScore = 12;
  else if (m.peRatio >= 0.5) escapeScore = 6;

  // 2) 패시브 인컴 진행도 (0~24) — 탈출 여부와 별개로 "얼마나 왔는가"
  //    짧은 판은 같은 P/E라도 도달 속도가 빠른 것이므로 턴 수로 나눠 보정한다.
  const pePace = Math.max(0.6, Math.min(1, turns / 24));
  const peNorm = Math.min(1, (m.peRatio || 0) / pePace);
  const peScore = 24 * peNorm;

  // 3) 순자산 성장 (0~20) — 시작 월급 1년치 대비 배수, 턴 수로 보정
  const turnNorm = Math.max(0.55, Math.min(1.4, turns / 24));
  const wealthAdj = (m.wealthMultiple || 0) / turnNorm;
  const wealthScore = Math.min(20, Math.max(0, wealthAdj) * 2);

  // 4) 자산 다각화 (0~10)
  const diversification = Math.min(10, (m.assetClasses || 0) * 2.5);

  // 5) 자산 구성의 질 (0~10) — 현금흐름 자산(부동산·사업체·땅) 비중
  const incomeAssetRatio =
    (m.assetClassRatio?.realEstate || 0) +
    (m.assetClassRatio?.business || 0) +
    (m.assetClassRatio?.land || 0);
  const qualityScore = Math.min(
    10,
    (m.businessCount || 0) * 2.5 + incomeAssetRatio * 7
  );

  // 6) "꼭 사시오" 카드 활용 (0~5)
  const goodDealScore = m.goodDealStats?.encountered > 0
    ? m.goodDealStats.rate * 5
    : 0;

  const total =
    escapeScore + peScore + wealthScore + diversification + qualityScore + goodDealScore;

  return Math.max(0, Math.min(100, Math.round(total)));
}

function calculateStabilityScore(m) {
  let score = 0;
  // 결정 일관성: 25점
  if (m.consistencyRate >= 0.8) score += 25;
  else if (m.consistencyRate >= 0.6) score += 15;
  else score += Math.round(m.consistencyRate * 18);

  // 충동 매매 (정규화된 비율 0~1): 25점
  score += Math.round((1 - m.impulsiveTradeScore) * 25);

  // 위기 카드 후 침착도: 20점
  if (m.crisisResponse.encountered > 0) {
    const calmRate = m.crisisResponse.calmResponse / m.crisisResponse.encountered;
    score += Math.round(calmRate * 20);
  } else {
    score += 15; // 위기 카드 안 나옴 = 중간값
  }

  // 레버리지 비율: 15점 (적정 30~50%가 만점, 너무 낮거나 높으면 감점)
  if (m.leverageRatio >= 0.3 && m.leverageRatio <= 0.5) score += 15;
  else if (m.leverageRatio >= 0.5 && m.leverageRatio <= 0.7) score += 10;
  else if (m.leverageRatio < 0.3) score += 8;
  else score += 5; // 70%+

  // DOODAD 후 추가 대출: 15점
  if (m.doodadLoanCount === 0) score += 15;
  else if (m.doodadLoanCount === 1) score += 8;
  else score += 0;

  // ⚠️ 저금리 부채를 갚고 다시 고금리 대출을 받은 순서: 금융지식 감점
  if (m.inefficientDebtOrderCount > 0) {
    score -= Math.min(15, 8 * m.inefficientDebtOrderCount);
  }
  // 대출 뒤 월 여유가 바닥나는데 레버리지를 계속 키운 경우: 감점
  if ((m.postDebtCashflowMargin || 0) < 0 && (m.leverageRatio || 0) >= 0.5) {
    score -= 5;
  }

  score = Math.min(100, Math.round(score));

  // 🔧 표본 보정: 결정 기회가 3~4번뿐이면 "안정적"이라고 단정하기 어렵다.
  //    근거가 적을수록 중립(50) 쪽으로 당겨, 짧은 판이 기본값으로 고안정 판정되는 것을 막는다.
  const decisions = (m.buyCount || 0) + (m.passCount || 0) + (m.rightsCount || 0);
  const confidence = Math.min(1, decisions / 8);   // 8번 이상이면 확신
  const adjusted = 50 + (score - 50) * (0.6 + 0.4 * confidence);

  return Math.max(0, Math.min(100, Math.round(adjusted)));
}

function classifyPersona({ isHighA, isHighS, activity, metrics }) {
  const m = metrics;

  // ─────────────────────────────────────────
  // 💼 스페셜 '기업가'를 먼저 판정한다 (2026-12-06 케빈 님 지시 · 13번째)
  //   저소득·작은 시드로 출발해 빅딜을 먼저 팔거나 남의 기회를 사서 차익을 만든 판.
  //   · 위험한 습관(단타·빚 늪·거품)이 함께 잡히면 아래에서 경고를 먼저 알린다.
  //   · 다만 기업가는 '결정을 미루는 회피'와 정반대이므로 관망자 판정은 건너뛴다.
  // ─────────────────────────────────────────
  const entrepreneur = classifyEntrepreneur(m);

  // ─────────────────────────────────────────
  // ⚠️ 경고 4종을 먼저 본다 (2026-12-06 B안)
  //   치명적 실수 임계치에 닿았을 때만 나온다. 닿지 않으면 아래 8종으로 간다.
  //   · 🧊 관망자   = 현금 여력이 있는데도 '좋은 기회'를 2회 이상 놓침 + 매수 0~1회
  //   · 💸 빚 늪    = 지출/위기 추가대출 반복 또는 나쁜 빚으로 현금흐름 악화
  //   · 🎰 단타     = 매수 후 0~1턴 내 매도 2회 이상
  //   · 🫧 거품     = 현금흐름 0 이하 자산에 60%↑ 몰림 (매수 3건↑)
  //   🌱 성장이 필요한 도전가는 이 네 임계치에 '안 걸린' 저성취 도전자만 남는다.
  // ─────────────────────────────────────────
  const warning = classifyWarningPersona({ isHighA, metrics: m, skipObserver: !!entrepreneur });
  if (warning) return warning;

  // 스페셜 기업가 — 경고가 없을 때만 (12종 지도·분류와 겹치지 않게 스페셜 배지로 표시)
  if (entrepreneur) return entrepreneur;

  // ─────────────────────────────────────────
  // 활동성 LOW — "거의 안 함"
  //   현금만 쌓았으면 ⑧ 성실한 저축가, 자산은 있지만 소극적이면 ⑦ 안정 중심 자산가.
  //   단, 큰 레버리지로 한두 번 크게 성공한 경우는 ⑤ 전략적 레버리지로 본다.
  // ─────────────────────────────────────────
  if (activity === 'LOW') {
    if (isHighA && (m.leverageRatio >= 0.35 || m.bigBetCount >= 1)) {
      return 'STRATEGIC_BUILDER';
    }
    if ((m.assetClasses || 0) === 0) return 'DILIGENT_SAVER';
    return isHighS ? 'SAFE_HAVEN_KEEPER' : 'DILIGENT_SAVER';
  }

  // ─────────────────────────────────────────
  // 활동성 HIGH — 매우 적극
  // ─────────────────────────────────────────
  if (activity === 'HIGH') {
    // 적은 판 수로 큰 베팅을 반복하고 안정적 = ⑤ 전략적 레버리지
    // (매수가 많고 자산이 고른 경우는 ① 완성형 설계자의 영역이므로 제외)
    if (isHighA && isHighS && m.buyCount <= 5 && m.turnoverRate < 0.2 &&
        (m.bigBetCount >= 1 || (m.avgAssetPrice >= 40000 && m.leverageRatio >= 0.3))) {
      return 'STRATEGIC_BUILDER';
    }

    // 자주 매매했고 회전율 높음 = ⑥ 열정적 행동파
    if (m.turnoverRate >= 0.25 && isHighA) return 'ACTIVE_RISK_TAKER';

    // 주식 매수가 매우 적극적이고 안정 낮음 = ⑥ 열정적 행동파
    if (m.stockBoldness.level === 'AGGRESSIVE' && !isHighS) return 'ACTIVE_RISK_TAKER';

    // 모든 면에서 우수 = ① 완성형 설계자
    if (isHighA && isHighS) return 'MASTER_ARCHITECT';

    // 적극적이지만 성과 부족
    if (!isHighA) return isHighS ? 'OPTIMISTIC_EXPLORER' : 'SENSITIVE_CHALLENGER';

    // 성과 좋고 활동적이지만 안정 낮음 = ③ 신중한 성취자
    return 'ANXIOUS_ACHIEVER';
  }

  // ─────────────────────────────────────────
  // 활동성 MID — 가장 흔한 분포
  // ─────────────────────────────────────────

  // ⑤ 전략적 레버리지 전문가
  //   예전 조건(사업체 1건 이상 AND 레버리지 40% 이상)은 사업체 카드가 안 나오는 판에서
  //   사실상 판정 불가였다. '큰 베팅(4만 달러 이상 자산)' 또는 레버리지 30% 이상으로 현실화.
  if (isHighA && isHighS) {
    const leveraged = m.leverageRatio >= 0.3 || m.bigBetCount >= 1;
    const bigPosition = m.businessCount >= 1 || m.avgAssetPrice >= 30000;
    if (leveraged && bigPosition) return 'STRATEGIC_BUILDER';
  }

  // ⑥ 열정적 행동파: 자주 사고팔며 회전 + 성과 좋음
  if (m.turnoverRate >= 0.25 && isHighA) return 'ACTIVE_RISK_TAKER';

  // 4사분면 기본 분류
  if (isHighA && isHighS) return 'MASTER_ARCHITECT';     // ①
  if (!isHighA && isHighS) return 'OPTIMISTIC_EXPLORER'; // ②
  if (isHighA && !isHighS) return 'ANXIOUS_ACHIEVER';    // ③
  return 'SENSITIVE_CHALLENGER';                          // ④
}

/**
 * 💼 스페셜 '기업가' 판정 — 2026-12-06 케빈 님 지시
 *
 * "저소득인데 빅딜을 먼저 열어서 판매하는 패턴 … 내가 기회를 기다리는 것보다
 *  찾아서 판매하고 그 차익으로 빠르게 부를 일구는데 기업가정신이 풍부하다"
 *
 * 조건 (모두 만족):
 *   ① 작은 시드 출발 — 저소득 직업군(관리인·비서·정비공·트럭운전사·배송기사)이거나
 *      시작 월급 $2,900 이하.
 *   ② 스스로 만든 기회 — 빅딜 권리 판매 · 다른 사람의 턴 기회 인수 · 빅딜 되팔기 중 1건 이상.
 *   ③ 차익이나 반복 — 권리 판매액 $3,000 이상 / 되팔아 남긴 차익·탈출 / 2건 이상의 움직임 중 하나.
 *   ④ 판 초반(앞 40%)에 시작 — 2건 이상이면 늦어도 인정(후반에 반복한 경우).
 *
 * 반환값이 있으면 그 성향으로 확정한다(경고 3종이 먼저, 관망자는 건너뛴다).
 */
export function classifyEntrepreneur(m = {}) {
  if (!m) return null;
  if (!m.smallSeedStart) return null;

  const moves =
    (m.bigDealRightsSaleCount || 0) +
    (m.otherTurnBuyCount || 0) +
    (m.bigDealFlipCount || 0);
  if (moves < 1) return null;

  const gained =
    (m.rightsSaleTotal || 0) >= 3000 ||
    (m.bigDealFlipGain || 0) >= 5000 ||
    (m.escaped && moves >= 1);
  if (!(moves >= 2 || gained)) return null;

  const turns = Math.max(1, m.totalTurns || 0);
  const earlyWindow = Math.max(3, Math.ceil(turns * 0.4));
  const early = m.entrepreneurFirstTurn != null && m.entrepreneurFirstTurn <= earlyWindow;
  if (!early && moves < 2) return null;

  return 'ENTREPRENEUR';
}

/**
 * 경고 4종 판정 — 케빈 님 확정 경계 (2026-12-06)
 *
 * skipObserver: 기업가정신 패턴이 잡힌 판에서 관망자 판정을 건너뛴다
 *               (기회를 만들어 낸 사람에게 '결정을 미뤘다'는 표시는 맞지 않는다).
 *
 * 반환값이 있으면 그 성향으로 확정하고, null이면 기본 8종 로직이 이어진다.
 * 두 쌍의 경계를 절대 겹치지 않게 고정한다.
 *
 *  A) 🐷 성실한 저축가  vs  🧊 현금만 쥐고 망설이는 관망자
 *     · 관망자: 살 수 있는 '좋은 기회'를 2회 이상 눈앞에서 패스(missedGoodDealCount>=2)
 *               + 매수 0~1회 → 회피다.
 *     · 저축가: 그런 반복 포기가 아니라 시드 부족·초기 저축 단계(현금만 쌓임).
 *       → missedGoodDealCount 0~1이면 관망자로 보지 않는다.
 *
 *  B) 🌱 성장이 필요한 도전가  vs  🎰 단타 / 💸 빚 늪 / 🫧 거품
 *     · 세 경고는 명확한 결함 임계치(충동매도 2회↑, 추가대출·나쁜 빚 적자,
 *       현금흐름 0 이하 편중)로 먼저 판정한다.
 *     · 도전가는 그 임계치에 안 걸린 채 과감하게 도전(challenge↑)하다
 *       아직 저성취(A<60)에 머문 경우에만 남는다.
 */
export function classifyWarningPersona({ isHighA, metrics, skipObserver = false }) {
  const m = metrics || {};

  // 저성취에서만 경고가 나온다 — 잘 하고 있는 사람에게 경고를 붙이지 않는다.
  if (isHighA) return null;

  // 🧊 현금만 쥐고 망설이는 관망자 — '살 수 있었던 좋은 기회' 2회 이상 포기
  if (!skipObserver && (m.buyCount || 0) <= 1 && (m.missedGoodDealCount || 0) >= 2) {
    return 'PARALYZED_OBSERVER';
  }

  // 💸 빚에 쫓기는 과잉 도전자 — 추가대출 반복 또는 나쁜 빚으로 적자
  //    · 대출 뒤 월 여유(현금흐름)와 현금 버퍼를 함께 본다.
  //      여유를 남기고 쓴 레버리지는 경고가 아니고, 여유가 바닥났는데 또 빚을 냈을 때만 경고다.
  const doodadLoans = m.doodadLoanCount || 0;
  const extraLoans = m.extraLoanBorrowCount || 0;
  const badDebt = m.badDebtCount || 0;
  const leverage = m.leverageRatio || 0;
  const margin = m.postDebtCashflowMargin || 0;        // 월 여유 / 월 지출 (음수면 적자)
  const buffer = m.postDebtCashBuffer || 0;            // 현금 ÷ 월 지출 (몇 달치)
  const thinMargin = margin < 0.02;                    // 사실상 여유 없음
  const thinBuffer = buffer < 0.25;                    // 현금이 한 달치도 안 됨
  // '추가로 빚을 낸' 흔적 — 카드 자체 대출(모기지)만으로는 경고하지 않는다.
  const borrowedExtra = extraLoans >= 1 || doodadLoans >= 1 || badDebt >= 1;
  const debtTrap =
    doodadLoans >= 2 ||
    extraLoans >= 2 ||
    (badDebt >= 2 && leverage >= 0.55) ||
    ((m.negativeCashflowBuyCount || 0) >= 1 && leverage >= 0.75) ||
    (borrowedExtra && thinMargin && thinBuffer) ||
    ((m.inefficientDebtOrderCount || 0) >= 1 && thinMargin);
  if (debtTrap) return 'DEBT_TRAP_DRIFTER';

  // 🎰 기준 없이 흔들리는 단타 추격자 — 0~1턴 충동매도 2회 이상
  if ((m.impulsiveTradeCount || 0) >= 2) return 'IMPULSIVE_TRADER';

  // 🫧 현금흐름 없는 거품 투자자 — 무수익 자산 편중 + 건당 현금흐름 낮음
  //    · 주식 풀매수(stockCashShare 높음)도 무수익 편중으로 본다.
  const zeroShare = m.zeroCashflowRatio || 0;
  const thinCashflow = (m.avgCashflowPerBuy || 0) < 120;
  const concentrated = (m.maxAssetShare || 0) >= 0.5 || (m.stockCashShare || 0) >= 0.7;
  if ((m.buyCount || 0) >= 2 && zeroShare >= 0.6 && (thinCashflow || concentrated)) {
    return 'CASHFLOW_BLIND_BUYER';
  }

  return null;
}

// ═══════════════════════════════════════════════════════════════
// 4. 페르소나별 메시지 템플릿 (12개 — 기본 8 + 경고 4)
// ═══════════════════════════════════════════════════════════════
// 메시지 보강 지표 10개를 동적으로 삽입하여 개인화된 디브리핑 생성.
// 모든 메시지는 Kevin Jung 강사님의 코칭 철학을 반영함:
// - 정확한 진단 (좋고 나쁨이 아닌 현재 위치)
// - 시야 확장 (다른 관점 제시)
// - 선택권 존중 (지시/경고 대신 제안)

const MESSAGE_TEMPLATES = {
  MASTER_ARCHITECT: {
    diagnosis: (m, name) => {
      const escapeText = m.escaped ? `${m.escapeTurn}턴째에 쥐경주를 탈출하셨네요` : `쥐경주 탈출 직전까지 가셨네요`;
      const peText = m.peRatio.toFixed(1);
      const consistency = Math.round(m.consistencyRate * 100);
      const classes = m.assetClasses;
      const goodDealText = m.goodDealStats.encountered > 0
        ? `"꼭 사시오" 카드 ${m.goodDealStats.encountered}건 중 ${m.goodDealStats.bought}건을 매수하셨고, `
        : '';

      return `${name}님은 이번 게임에서 **${escapeText}**. 캐쉬플로우 게임에서 쥐경주 탈출은 패시브 인컴이 월 지출을 넘어서는 순간을 의미하는데, 이건 단순한 게임 결과가 아니라 **현실에서도 똑같이 일어나야 할 재무적 변곡점**이에요.

게임 내내 보여주신 패턴을 살펴보면, 매수 결정 **${m.buyCount}건이 거의 일관된 기준**으로 이루어졌습니다. 즉, "이 카드는 사고, 저 카드는 패스한다"는 의사결정이 즉흥적이지 않았다는 뜻이에요. 같은 종류의 카드(예: 콘도 vs 사업체)가 여러 번 나왔을 때 **${consistency}%의 일관된 결정**을 보여주신 게 그 증거예요.

가장 인상적인 건 **위기 카드 대응**이에요. ${goodDealText}위기 카드가 떴을 때도 패닉성 매도나 즉흥적 자산 처분 없이 **차분하게 자산을 지키셨습니다**. 이런 침착함은 보통 게임을 여러 번 해본 분들에게서 나오는 패턴이에요. P/E Ratio **${peText}**로 패시브 인컴이 월 지출을 안정적으로 넘어선 상태이고, 자산도 **${classes}개 클래스**에 분산되어 있어서 한쪽이 흔들려도 다른 쪽이 받쳐주는 구조를 만드셨어요.`;
    },

    meaning: (m, name) => {
      return `이번 게임에서 보여주신 모습은 캐쉬플로우가 보여주려는 **"안정 위에 쌓는 부"**의 모범적인 흐름이에요. 부자아빠 책에서 강조하는 세 가지 — **현금흐름 창출**, **자산 클래스 다각화**, **위기 대응력** — 을 한 게임 안에서 모두 보여주셨거든요.

그런데 한 가지 꼭 짚고 넘어가고 싶은 게 있어요. **이게 "정답"이라는 뜻은 아니에요.** 시뮬레이션이라는 환경에서 잘 통한 전략이 현실의 모든 상황에 그대로 들어맞지는 않거든요. 현실에서는 카드가 무작위로 나오지 않고, 자녀 출산이 게임처럼 정해진 카드로 오지 않으며, 이자율 폭등도 항상 같은 방식으로 오지 않아요. 그래서 **이번에 잘 통한 전략을 "내 유일한 방법"으로 굳혀버리면 오히려 위험**할 수 있습니다.

다만 분명한 건, **적극성과 안정성을 동시에 갖춘 의사결정 감각**을 이번에 잘 보여주셨다는 거예요. 많은 사람들이 둘 중 하나만 갖고 있어서 적극적이면 불안하거나, 안정적이면 정체되는데, ${name}님은 그 균형을 잘 잡으셨어요. 이건 코칭 현장에서도 흔치 않은 패턴이에요.`;
    },

    nextStep: (m, name) => {
      return `이미 한 번 탈출 패턴은 검증되셨으니, 다음 게임에서는 **의도적으로 다른 길을 걸어보시는 걸** 추천드려요. 같은 패턴 안에 머물면 "내가 가진 강점이 정말 강점인지, 아니면 운이 좋았던 건지" 구분하기 어렵거든요.

몇 가지 구체적인 시도를 제안드리면:

**첫째, 다른 직업으로 시도해보세요.** 만약 이번에 비즈니스 매니저처럼 현금흐름이 큰 직업으로 게임하셨다면, 다음엔 간호사나 학교 선생님처럼 시작 자금이 적은 직업으로 한번 도전해보세요. 같은 의사결정 감각이 다른 조건에서도 작동하는지 확인할 수 있어요.

**둘째, 사업체 위주로 자산을 구성해보세요.** 이번 게임에서 부동산 비중이 컸다면, 다음엔 PC 게임방·세탁소·도넛 프랜차이즈 같은 사업체 카드를 의도적으로 매수해보세요. 부동산보다 카드 수가 적고 착수금이 높아서 매수 기회가 적지만, 한 번 잡으면 큰 현금흐름을 만들어요.

**셋째, 일부러 "꼭 사시오" 카드(132% ROI, 150% ROI)가 안 나왔을 때 어떻게 자산을 만드는지** 시도해보세요. 행운에 의존하지 않는 자산 운용 능력을 키울 수 있어요.

마지막으로 한 가지만 더. 이번 게임의 성공은 분명 박수받을 만하지만, **시간이 지나서 돌이켜보면 "아 그때 이런 결정도 한번 해볼 걸 그랬구나" 싶은 순간**도 있을 거예요. 그게 바로 다음 단계로 가는 신호예요. 캐쉬플로우는 한 번 잘 한 사람보다 **여러 번 다양하게 해본 사람**이 진짜 감각을 익히는 게임이거든요.`;
    },
  },

  OPTIMISTIC_EXPLORER: {
    diagnosis: (m, name) => {
      const utilization = Math.round(m.utilizationRate * 100);
      const peText = m.peRatio.toFixed(1);
      const stockText = m.stockBoldness.level !== 'NONE'
        ? `주식도 평균 ${m.stockBoldness.avgShares}주 정도로 매수하셨고, `
        : '주식은 매수하지 않으셨고, ';
      const goodDealText = m.goodDealStats.encountered > 0
        ? `"꼭 사시오" 카드 ${m.goodDealStats.encountered}건 중 ${m.goodDealStats.bought}건만 매수하시고 나머지는 망설이신 패턴`
        : `큰 현금흐름 카드를 만났을 때 망설이신 패턴`;

      return `${name}님은 이번 게임에서 **매수를 ${m.buyCount}건 시도**하셨고, 활용률 **${utilization}%**로 적극적으로 카드 기회를 살펴보셨어요. 그런데 흥미로운 건, 이렇게 활발하게 움직이셨는데도 **쥐경주 탈출에는 이르지 못하셨다**는 점이에요. P/E Ratio **${peText}**로, 패시브 인컴이 월 지출의 절반 수준에서 멈춰 있어요.

게임 내내 의사결정 패턴을 보면, **위기 카드가 떠도 큰 충격 없이 넘어가셨고**, 충동 매매도 거의 없으셨어요. 자산 손실 없이 안전하게 운영하셨다는 뜻이에요. ${stockText}매수 결정에 큰 흔들림 없이 차분하게 다음 턴을 이어가셨네요.

다만 자세히 보면, 매수하신 자산들이 **현금흐름이 작은 카드들 위주**였어요. 예를 들어 월 +$100~$200 정도 나오는 안전한 카드들은 매수하셨지만, **월 +$500 이상의 큰 현금흐름 카드(좋은 매물 카드, 다가구 주택 등)를 만났을 때는 ${goodDealText}**이 보여요. 그래서 자산 클래스는 **${m.assetClasses}개**로 다양했지만, 각각의 임팩트가 작아서 합쳐도 큰 흐름이 만들어지지 않은 거예요.`;
    },

    meaning: (m, name) => {
      return `이 페르소나는 캐쉬플로우 코칭 현장에서 **자주 보이는 유형**이에요. 학습 의지도 높고 게임도 즐기시는데, 결과가 잘 안 나오는 경우. 특징은 "**잘못한 게 아닌데 결과가 미흡한**" 상태라는 점이에요. 보통 위기에 약한 분들은 결과도 나쁘고 마음도 불안한데, ${name}님은 **마음은 정말 평안한 상태**예요. 그게 이 페르소나의 장점이자 동시에 **변화를 가로막는 벽**이기도 해요.

부자아빠 책에서 강조하는 "**현금흐름 = 자유**"라는 메시지를 떠올려보면, 안정적이지만 정체된 상태가 사실은 **"천천히 후퇴하는 자유"**일 수 있어요. 인플레이션이 매년 자산의 가치를 깎아먹는 현실에서, 자산이 정체되어 있다는 건 사실 줄어들고 있다는 뜻이거든요.

한 가지 위로드릴 게 있어요. **이 패턴을 이미 인지하셨다는 것 자체**가 큰 변화의 출발점이에요. 많은 사람들이 게임 결과를 보면서도 "재미있었네" 하고 넘어가는데, 이 디브리핑을 읽고 계신다는 건 이미 한 발 다른 곳을 보고 계신 거예요.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 가장 효과적인 건 **"구체적인 수치 목표"**를 정하고 시작하시는 거예요. 추상적인 "잘 해야지"가 아니라, **숫자로 정의된 미션**이 안전 영역을 벗어나는 동력을 만들어줍니다.

몇 가지 구체적인 미션을 제안드리면:

**첫째, "패시브 인컴 $1,000 미션"이에요.** 이번 게임이 끝났을 때 패시브 인컴이 얼마였는지 확인해보세요. 만약 $400 정도였다면, 다음 게임의 목표는 무조건 **$1,000 이상 도달**로 잡으세요. 그러려면 작은 카드 5개보다 큰 카드 1~2개가 효율적이라는 걸 자연스럽게 깨닫게 됩니다.

**둘째, "좋은 매물 카드는 무조건 매수" 규칙이에요.** SMALL DEAL의 132% ROI, 150% ROI 카드는 이름 그대로 "꼭 사시오"라고 적혀 있어요. 현금이 부족하면 대출을 받아서라도 사야 하는 카드들이거든요. 이런 카드를 한 번이라도 매수해보시면, **"좋은 빚"이 무엇인지 직접 체감**하실 수 있어요. Kevin 강사님이 5,000번 넘는 코칭에서 가장 많이 짚으시는 깨달음의 순간이 바로 이 카드예요.

**셋째, "큰 한 방"을 한 번 시도해보세요.** 4가구·8가구 주택이나 사업체 카드는 착수금이 큰 만큼 부담스럽지만, 한 번 매수하면 월 $1,000 이상의 현금흐름을 만들어요. 이런 큰 거래를 한 번 경험하시면 작은 카드들의 한계가 명확하게 보입니다.

캐쉬플로우 게임은 **여러 번 해보면서 감각이 쌓이는 게임**이에요. 이번 게임의 안정성을 잃지 않으면서도, 다음에는 한 발 더 나아가보세요. 안전하게 정체되는 것보다 **"위험을 안고 성장하는 패턴"**을 한 번 경험해보시는 게 다음 단계로 가는 다리가 될 거예요.`;
    },
  },

  ANXIOUS_ACHIEVER: {
    diagnosis: (m, name) => {
      const peText = m.peRatio.toFixed(1);
      const wealthText = m.wealthMultiple.toFixed(1);
      const inconsistency = Math.round((1 - m.consistencyRate) * 100);
      const impulsiveCount = Math.round(m.impulsiveTradeScore * m.sellCount * 3); // 추정치
      const crisisText = m.crisisResponse.encountered > 0
        ? `${m.crisisResponse.encountered}건의 위기 카드 후 ${m.crisisResponse.encountered - m.crisisResponse.calmResponse}건은 즉각적인 자산 처분으로 대응`
        : '위기 카드는 등장하지 않았';

      return `${name}님은 이번 게임에서 결과적으로 **좋은 재무 성과**를 만드셨어요. 매수 결정 **${m.buyCount}건**으로 적극적으로 자산을 쌓으셨고, P/E Ratio **${peText}**로 쥐경주 탈출 조건에 가까이 가셨거나 이미 도달하셨네요. 순자산도 시작 시점 대비 **${wealthText}배** 성장을 이루셨어요.

그런데 게임 진행 과정을 자세히 들여다보면, 결과 뒤에 **상당한 심리적 동요**가 있었던 것 같아요. 매수 후 **${m.sellCount}건이 매도**로 이어졌는데, 그중 일부는 짧은 시간 안에 결정을 번복하셨다는 뜻이에요. 또 ${crisisText}하셨네요.

결정 일관성도 살펴봤어요. 비슷한 종류의 카드가 여러 번 나왔을 때 매번 다른 결정을 하신 비율이 **${inconsistency}%**였어요. 예를 들어 처음 콘도 카드가 떴을 때는 매수, 두 번째는 패스, 세 번째는 다시 매수 같은 패턴이요. **결과는 좋았지만 그 과정이 매끄럽지 않았던** 게임이었어요.`;
    },

    meaning: (m, name) => {
      return `이 페르소나의 가장 큰 특징은 "**성과는 나는데 과정이 힘든**" 상태예요. 캐쉬플로우 코칭 현장에서 보면, 이 유형의 분들은 보통 **결과 지향이 강하고 책임감도 높지만, 동시에 손실에 대한 두려움도 큰** 분들이에요. 그래서 매수도 매도도 빠르고, 위기가 오면 즉각 대응하시죠.

사실 캐쉬플로우 게임에서 이런 패턴은 **"좋은 결과의 함정"**이 될 수 있어요. 결과가 좋으니까 자기 패턴이 옳다고 믿게 되거든요. 그런데 실제로는 **운이 좋아서 결과가 났을 가능성**도 함께 고려해봐야 해요. 같은 패턴으로 게임을 5번 더 한다면, 이번처럼 좋은 결과가 매번 나올까요?

부자아빠가 강조하는 핵심 중 하나는 "**감정이 아니라 데이터로 결정한다**"는 점이에요. 빠른 매매와 즉각적인 위기 대응은 감정에서 나오는 결정인 경우가 많아요. 결과는 잘 나왔어도, 매번 그 결정의 순간마다 마음이 흔들리셨을 거예요. 그게 누적되면 게임이 끝났을 때 **"잘했다"는 만족감보다 "휴 다행이다"라는 안도감**이 더 큰 상태가 됩니다.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 권해드리고 싶은 건 **"감정 결정"을 줄이고 "규칙 기반 결정"을 늘리는 연습**이에요. 결과의 질은 유지하되, 그 과정의 흔들림을 줄이는 거죠.

몇 가지 구체적인 규칙을 제안드리면:

**첫째, "비상금 비율 20% 규칙"이에요.** 매수하기 전에 항상 "이 매수 후에도 현금이 전체 자산의 20% 이상 남는가?"를 확인하세요. 그렇지 않으면 그 매수는 패스. 이 규칙 하나만 있어도 위기 카드가 떴을 때 패닉성 매도를 안 하셔도 돼요. **이미 비상금이 있으니까요.**

**둘째, "매수 후 3턴은 보유" 규칙이에요.** 매수하신 자산은 최소 3턴(현실 6년)은 보유해보세요. 자주 사고팔면 거래 비용(현실에서는 세금·중개수수료)이 누적되고, 자산이 진짜 가치를 발휘할 시간이 부족해요. 부동산은 특히 보유 기간이 길수록 임대 수입이 누적되거든요.

**셋째, "위기 카드 후 한 턴 관망" 규칙이에요.** 인플레이션이나 국제 금융 위기 카드가 떴을 때, 즉시 대응하지 마시고 **한 턴은 그냥 지나가보세요.** 게임 내 메커니즘을 보면, 이런 위기 카드는 정해진 영향 외에 추가 손실을 일으키지 않아요. 즉각 매도해서 손실을 키우는 경우가 더 많아요.

마지막으로 한 가지 권해드리면, **다음 게임을 시작하기 전에 "이번에는 어떤 결정 원칙을 시험해볼지" 미리 정하고 시작**하세요. 그리고 게임이 끝난 후 **그 원칙을 얼마나 지켰는지 스스로 평가**해보시면, 결과보다 의사결정의 질이 높아지는 게 보일 거예요. 좋은 결과는 좋은 의사결정의 부산물이지, 그 반대가 아니거든요.`;
    },
  },

  SENSITIVE_CHALLENGER: {
    diagnosis: (m, name) => {
      const turnover = Math.round(m.turnoverRate * 100);
      const peText = m.peRatio.toFixed(1);
      const stockText = m.stockBoldness.level === 'TIMID'
        ? `주식도 평균 ${m.stockBoldness.avgShares}주로 매우 적은 수량만 매수하셔서, 게임을 처음 해보시는 분들에게서 자주 보이는 패턴이 나타났어요`
        : '';
      const loanText = m.doodadLoanCount > 0
        ? `DOODAD 카드 때문에 추가 대출이 발생한 게 **${m.doodadLoanCount}회**였어요. 이건 현금 흐름 관리가 빡빡했다는 신호예요. 매수에 자금을 많이 쓰셔서 예비 자금이 부족했던 거죠.`
        : '';

      return `${name}님은 이번 게임에서 **매수를 ${m.buyCount}건 시도**하셨고, 그중 **${m.sellCount}건은 다시 매도**하셨어요. 자산 회전율 **${turnover}%**로 활발하게 움직이셨네요. 그런데 결과를 보면, P/E Ratio **${peText}**로 쥐경주 탈출에는 이르지 못하셨고, 순자산도 큰 성장을 이루지 못했어요. ${stockText}

게임 진행 패턴을 보면, **결정의 흐름이 일관되지 않았던 것**이 가장 두드러져요. 비슷한 종류의 카드인데 정반대 결정을 하시거나, 위기 카드 후 큰 폭의 매도 같은 패턴이 보여요. **시장 상황과 다른 사람의 행동에 따라 결정이 자주 바뀌신 것** 같아요.

${loanText} 종합하면, 활발하게 시도는 했지만 **자신만의 기준이 아직 정립되지 않은 상태**로 게임이 진행됐어요.`;
    },

    meaning: (m, name) => {
      return `이 페르소나는 **"학습의 한가운데"** 있는 상태예요. 절대 부정적인 게 아니에요. 캐쉬플로우 게임이 가르치려는 가장 중요한 메시지 중 하나가 "**어떤 결정이든 스스로 내릴 수 있는 능력**"인데, 그 능력은 처음부터 완성되지 않거든요. **여러 번 흔들려보면서 자신만의 기준이 생기는 거예요.**

사실 캐쉬플로우 게임은 **5,000번 넘는 코칭에서도 첫 번째 게임에서 좋은 결과가 나오는 경우가 드물어요**. 처음 게임을 하면 카드 의미도 헷갈리고, 보드 위치도 익숙하지 않고, 다른 사람의 결정에 휘둘리기 쉽거든요. ${name}님이 이번에 보여주신 흔들림은 사실 **"열심히 했다는 증거"**이기도 해요. 패스만 하고 가만히 있었다면 흔들리지도 않았을 테니까요.

Kevin 강사님이 늘 강조하시는 말씀이 있어요. "**우리는 늘 최선의 선택을 하려고 노력하다가 기회를 놓치기도 한다. 하지만 때론 최선의 선택이 아니었지만, 시간이 지나고 보면 그게 최선의 선택이었구나 하며 뒤돌아 볼 수 있다.**" 이번 게임의 흔들림 중에는 분명 그런 결정도 있었을 거예요. 지금은 후회되지만 시간이 지나면 그 경험 덕분에 다음 결정이 단단해지는, 그런 결정이요.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 가장 효과적인 건 **"단순한 규칙 하나"**부터 시작하는 거예요. 여러 가지를 한꺼번에 잘하려고 하지 마시고, **한 가지에 집중**하는 게 다음 단계로 가는 가장 빠른 길이에요.

몇 가지 단순한 규칙을 제안드리면:

**첫째, "월 현금흐름 +$200 이상 카드만 매수" 규칙이에요.** 이 규칙 하나만 있어도 결정이 많이 단순해져요. 카드가 나오면 현금흐름만 보고 결정. +$200 이상이면 매수, 미만이면 패스. 이렇게 단순한 기준 안에서 게임을 끝까지 진행해보세요. 결과가 어떻든, **한 가지 원칙을 지키는 경험**이 다음 게임의 출발점이 됩니다.

**둘째, "다른 사람 결정 신경 쓰지 않기" 규칙이에요.** 게임 중에 다른 플레이어가 무엇을 사는지, 어떤 결정을 하는지 보지 마세요. 오로지 내 카드와 내 자금만 보고 결정하세요. 다른 사람의 성공이 내 결정의 기준이 되면 안 되거든요. **각자 처한 상황이 다르기 때문**이에요.

**셋째, "비상금 $500 유지" 규칙이에요.** ${m.doodadLoanCount > 0 ? 'DOODAD 카드 때문에 추가 대출이 났던 건 예비 자금 부족 때문이에요. ' : ''}매수할 때 항상 현금 $500 이상은 남겨두세요. 그러면 갑작스런 지출이 와도 흔들리지 않게 됩니다.

그리고 한 가지 정말 중요한 말씀을 드리고 싶어요. **캐쉬플로우 게임을 3~5번 정도 더 해보시면**, 흔들림이 자연스럽게 줄어드는 걸 직접 느끼실 거예요. 첫 게임의 흔들림은 누구에게나 있어요. 중요한 건 **이번 게임에서 무엇이 흔들렸는지 인지하셨다는 것**이고, 다음 게임에서는 그 부분을 의식하면서 진행해보실 수 있다는 거예요. **흔들림은 약점이 아니라, 자신의 성향을 알아가는 과정**이에요.`;
    },
  },

  STRATEGIC_BUILDER: {
    diagnosis: (m, name) => {
      const peText = m.peRatio.toFixed(1);
      const leverage = Math.round(m.leverageRatio * 100);
      const consistency = Math.round(m.consistencyRate * 100);
      const realEstateBuys = Math.round(m.assetClassRatio.realEstate * m.buyCount);
      const inflationProofText = m.hasInflationProof
        ? '\n\n특히 BIG DEAL #4 "대출 없는 완벽한 집"(올캐시 매입 $60,000)을 보유하셨다는 점이 인상적이에요. 이 카드는 인플레이션 카드의 영향에서 면제되는 유일한 자산이거든요. 이런 안전 자산을 포트폴리오에 넣어두신 건 위기 대응까지 고려한 깊이 있는 전략이라는 신호예요.'
        : '';

      return `${name}님은 이번 게임에서 **매수는 ${m.buyCount}건으로 신중하셨지만**, 한 번 한 번이 묵직했어요. 작은 카드들을 여러 번 사기보다 큰 카드 몇 장에 집중하셨어요. 그 결과, 사업체 **${m.businessCount}건**, 부동산 **${realEstateBuys}건**을 보유하면서 P/E Ratio **${peText}**로 쥐경주 탈출 또는 그에 가까운 성과를 이루셨어요.

가장 인상적인 건 **레버리지 활용**이에요. 평균 레버리지 비율 **${leverage}%**로, 자기 자본보다 훨씬 큰 자산을 운용하셨어요. 예를 들어 8가구 주택은 가격이 $200,000인데 착수금은 $40,000(20%)만 내고 나머지는 은행 대출로 매수하는 카드인데, 이런 카드들을 적극적으로 활용하셨네요. **부자아빠가 강조하는 "좋은 빚"의 정의에 가장 가까운 플레이**였어요.

위기 대응 측면에서도 침착하셨어요. 결정 일관성도 **${consistency}%**로 높았어요. 적게 움직였지만 움직일 때마다 확신을 갖고 행동하신 거죠.${inflationProofText}`;
    },

    meaning: (m, name) => {
      return `이 페르소나는 **부자아빠 코칭에서 가장 권장하는 자산 운용 방식**에 가까워요. "**좋은 빚을 활용해서 큰 자산을 만들고, 그 자산이 더 큰 현금흐름을 만든다**"는 사이클을 직접 보여주신 거니까요. 매수 빈도가 적다는 건 **신중하다는 뜻이지 소극적이라는 뜻이 아니에요**. 한 번 결정할 때 충분히 분석하고, 그 분석에 확신이 있을 때만 움직이는 패턴이거든요.

그런데 한 가지 꼭 짚고 넘어가고 싶은 게 있어요. **이 방식의 약점도 함께 인지하셔야 해요**. 대출 비중이 높은 자산은 **인플레이션이나 이자율 폭등 같은 외부 충격에 가장 크게 흔들립니다**. 이번 게임에서 그런 카드가 안 떴거나, 떴어도 운 좋게 비켜갔을 수 있어요. 만약 인플레이션 카드가 떴는데 그때 보유하신 자산이 모두 대출로 산 3/2 주택이었다면, **순식간에 자산의 큰 부분을 잃을 수도 있었어요**.

2008년 서브프라임 모기지 사태가 정확히 이 시나리오였어요. 무리한 대출로 집을 산 사람들이 이자율이 오르자 도미노처럼 무너졌거든요. 캐쉬플로우 게임의 인플레이션 카드는 이 사태를 정확히 재현한 거예요. 한 가지 흥미로운 점은, **같은 3/2 주택이라도 "대출 없는 완벽한 집"(BIG DEAL의 올캐시 매입 카드)은 이 카드의 영향에서 면제된다는 점**이에요.${m.hasInflationProof ? ' 그래서 이 카드를 보유하신 ' + name + '님의 전략이 더 의미 있어요.' : ''}`;
    },

    nextStep: (m, name) => {
      return `${name}님의 전략은 이미 매우 효과적이지만, **외부 충격에 대한 회복탄력성**을 추가하면 더 단단한 자산 운용이 가능해져요. 큰 한 방의 매력만큼 큰 충격에 대비하는 안전장치를 같이 가져가는 거죠.

몇 가지 구체적인 시도를 제안드리면:

**첫째, "현금 보유 비중 20% 룰"이에요.** 아무리 좋은 매수 기회가 와도 전체 자산의 20%는 현금으로 남겨두세요. 인플레이션 카드가 떠서 일부 자산을 잃어도 이 현금이 있으면 다시 일어설 여력이 생깁니다. 부동산과 사업체에 모든 자금을 다 넣지 마시고, 항상 일정 비중은 유보하세요.

${m.hasInflationProof
  ? '**둘째, "올캐시 자산을 한 종류 더 추가" 시도예요.** 이미 BIG DEAL #4를 보유하고 계시지만, 다음 게임에서는 다른 자산도 일부는 올캐시로 매입해보세요. 다양한 자산 클래스에 면역력을 분산시키면 더 견고한 포트폴리오가 됩니다.'
  : '**둘째, "한 번은 올캐시 매수" 시도예요.** SMALL DEAL의 "대출 없는 완벽한 집"(BIG DEAL #4) 카드가 나오면, 다른 매수 기회를 미루더라도 이 카드를 매수해보세요. 이 카드는 인플레이션 카드의 면역력을 갖춘 유일한 자산이에요. 포트폴리오 안에 **"위기에도 흔들리지 않는 자산" 하나**를 넣어두면 전체의 안정성이 크게 올라가요.'
}

**셋째, "매수 전 최악 시나리오 한 번 떠올리기" 습관이에요.** 큰 매수 직전에 "지금 이걸 사고 나서 다음 턴에 인플레이션 카드가 뜨면?"을 한 번 생각해보세요. 그래도 감당할 수 있는 매수면 진행, 감당이 어려우면 잠시 보류. 이 한 박자가 충동적인 큰 베팅을 거르는 안전장치가 됩니다.

마지막으로 한 가지 더. ${name}님처럼 큰 한 방을 노리는 분들은 **다른 직업으로도 같은 전략이 통하는지** 시험해보시면 좋아요. 만약 이번에 비즈니스 매니저처럼 현금흐름이 큰 직업으로 게임하셨다면, 다음엔 시작 자금이 적은 직업으로 한번 도전해보세요. 자원이 제한된 상황에서도 같은 전략이 통하는지 확인하는 거예요. **진짜 강한 전략은 어떤 조건에서도 통하는 전략**이거든요.`;
    },
  },

  ACTIVE_RISK_TAKER: {
    diagnosis: (m, name) => {
      const turnover = Math.round(m.turnoverRate * 100);
      const peText = m.peRatio.toFixed(1);
      const stockText = m.stockBoldness.level === 'BOLD' || m.stockBoldness.level === 'AGGRESSIVE'
        ? `\n\n주식 매수에서도 대담함을 보여주셨네요. **평균 ${m.stockBoldness.avgShares}주, 최대 ${m.stockBoldness.maxShares}주**까지 한 번에 매수하셨어요. 이런 큰 베팅은 결과가 좋으면 자산을 빠르게 키우지만, 동시에 **잘못된 베팅 한 번이 큰 손실**로 이어질 수도 있어요.`
        : '';
      const impulsiveCount = Math.round(m.impulsiveTradeScore * m.sellCount * 3);

      return `${name}님은 이번 게임에서 **매수 ${m.buyCount}건과 매도 ${m.sellCount}건**으로 자산 회전율 **${turnover}%**의 매우 활발한 매매 패턴을 보여주셨어요. 한 자리에 머물기보다 끊임없이 움직이는 스타일이었네요. 그 결과 P/E Ratio **${peText}**로 쥐경주 탈출 조건에 가까이 가셨거나 도달하셨어요.

결과는 좋았는데, 그 과정의 패턴을 보면 **결정 속도가 매우 빠르고**, **매수 후 짧은 시간 안에 매도로 전환**하는 경우가 많았어요. 매수 후 1턴 이내 매도 같은 즉각적인 결정 변경이 있었네요.

위기 카드가 떴을 때도 즉각적으로 대응하셨어요. 위기 카드가 뜨면 바로 자산 처분, 매수 기회가 오면 바로 매수. 한 호흡 쉬는 패턴이 거의 없었어요. **분석보다 직감으로 움직이는 경향**이 강하셨고, 그래서 자산 변동 폭도 컸지만 결과적으로는 좋은 흐름을 만드셨어요.${stockText}`;
    },

    meaning: (m, name) => {
      return `이 페르소나의 가장 큰 특징은 **"행동력이 강점이자 약점"**이라는 점이에요. 빠른 의사결정과 적극적인 매매는 분명 자산을 빠르게 키우는 동력이 돼요. 캐쉬플로우 게임 같은 시뮬레이션에서는 특히 효과적이죠. 짧은 시간 안에 많은 카드를 만나니까, 빠르게 움직일수록 더 많은 기회를 잡을 수 있거든요.

그런데 **현실의 자산 시장은 게임보다 훨씬 느리게 움직여요**. 부동산을 사고 1년 만에 파는 건 거래 비용(취득세·양도세·중개수수료)이 누적되어서 수익성이 크게 떨어져요. 주식도 단기 매매를 반복하면 거래 수수료와 세금이 누적돼서 장기 보유자보다 수익이 적어지는 경우가 많아요. **게임에서 통한 빠른 회전 전략이 현실에서는 오히려 부의 누수**를 만들 수 있다는 거예요.

또 한 가지, 빠른 결정은 **"분석을 건너뛰는"** 결정이 되기 쉬워요. 이번 게임에서 결과가 좋았던 건 운이 좋아서 그 직감이 맞았을 가능성도 있어요. 같은 패턴으로 5번 더 게임을 한다면, 매번 좋은 결과가 나올까요? **반복 가능한 전략**과 **운에 의존한 전략**은 결과가 같아 보여도 본질이 다르거든요. 부자아빠가 강조하는 건 "감각이 아니라 시스템"이에요.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 권해드리고 싶은 건 **"속도를 늦추는 연습"**이에요. 행동력은 그대로 유지하되, 그 행동에 한 박자의 사고를 끼워 넣는 거죠.

몇 가지 구체적인 시도를 제안드리면:

**첫째, "결정 전 3가지 질문" 습관이에요.** 매수든 매도든 결정 전에 세 가지를 자문해보세요. (1) 이 자산이 매달 얼마의 현금흐름을 만드는가? (2) 이 매수/매도 후에 내 현금이 얼마 남는가? (3) 다음 턴에 인플레이션 카드가 뜨면 이 결정이 어떻게 될까? 이 세 가지만 한번 떠올려도 충동적인 결정이 절반은 걸러져요.

**둘째, "매수 후 3턴 보유" 규칙이에요.** 매수하신 자산은 최소 3턴(현실 6년)은 보유해보세요. 자산은 시간이 지나면서 진짜 가치를 발휘해요. 부동산은 임대 수입이 누적되고, 사업체는 사업 가치가 성장하거든요. 회전 자체가 목적이 되면 안 돼요.

**셋째, "한 게임에 한 가지만" 실험이에요.** 다음 게임에서는 한 가지 자산 클래스(예: 부동산만)에 집중해보세요. 매수도 매도도 부동산 안에서만. 자산을 다양하게 회전시키는 대신 한 가지를 깊이 있게 운영해보는 거예요. 그러면 자산 회전이 어떻게 임대 수입의 누적을 방해하는지 직접 느끼실 수 있어요.

마지막으로 한 가지. ${name}님의 행동력은 **분명한 강점이에요**. 많은 사람들이 결정을 미루다가 기회를 놓치는데, ${name}님은 그 반대니까요. 다만 그 행동력이 **"빠른 회전"이 아니라 "확신 있는 큰 결정"으로 방향을 바꾸면**, 같은 에너지로 훨씬 큰 결과를 만드실 수 있어요. 빠르게 많이 사고팔기보다, **한 번에 큰 결정을 내리고 오래 보유**하는 패턴 — 이게 다음 단계예요.`;
    },
  },

  SAFE_HAVEN_KEEPER: {
    diagnosis: (m, name) => {
      const utilization = Math.round(m.utilizationRate * 100);
      const peText = m.peRatio.toFixed(1);
      const cashRatio = Math.round(m.cashRatio * 100);
      const stockCount = Math.round(m.assetClassRatio.stock * m.buyCount);
      const realEstateCount = Math.round(m.assetClassRatio.realEstate * m.buyCount);
      const goodDealText = m.goodDealStats.encountered > 0
        ? `${m.goodDealStats.encountered}건 중 ${m.goodDealStats.bought}건만 매수`
        : '카드가 등장하지 않았';

      return `${name}님은 이번 게임에서 **매수 시도가 ${m.buyCount}건**에 그치셨고, 활용률 **${utilization}%**로 대부분의 매수 기회를 패스하셨어요. 매수보다 패스가 압도적으로 많았던 게임이었네요. 그 결과 P/E Ratio **${peText}**로 패시브 인컴은 작은 수준에서 멈춰 있어요.

게임 내내 보여주신 패턴을 보면, **현금이 차곡차곡 쌓이는 동안 자산은 거의 늘지 않았어요**. 게임 종료 시 현금 보유 비중 **${cashRatio}%**로 매우 안전한 상태였습니다. 자산이 부동산 **${realEstateCount}건**, 주식 **${stockCount}건** 정도로 작은 규모였고, 사업체는 ${m.businessCount > 0 ? m.businessCount + '건 보유하셨어요' : '보유하지 않으셨네요'}.

흥미로운 건 **"좋은 매물 카드"를 만났을 때의 패턴**이에요. SMALL DEAL의 132% ROI, 150% ROI 카드 같은 명백히 매력적인 카드가 ${goodDealText}하셨어요. "꼭 사시오"라고 적혀 있는 카드도 망설이고 패스하신 거죠. 위기 카드가 떠도 영향이 없었던 건 이 보수성의 결과였지만, 그만큼 성장의 기회도 흘려보내신 거예요.`;
    },

    meaning: (m, name) => {
      return `이 페르소나의 가장 큰 특징은 **"안전함과 정체"가 동시에 있는** 상태라는 점이에요. 현금을 모으는 건 절대 잘못된 게 아니에요. 오히려 **재무의 가장 든든한 기초**거든요. 갑작스런 지출이 와도 흔들리지 않고, 위기 카드가 떠도 영향이 없어요. 그게 안정성의 가치예요.

그런데 **인플레이션이 매년 자산의 가치를 깎아먹는 현실**에서, 자산이 정체되어 있다는 건 사실 줄어들고 있다는 뜻이에요. 게임에서는 시간이 빠르게 지나가서 잘 안 보이지만, 현실에서 30년이 지나면 같은 $1,000도 가치가 절반 이하로 떨어질 수 있어요. **현금만 모으는 건 "천천히 후퇴하는 자유"**일 수 있다는 거죠.

부자아빠 책에서 가장 강조하는 메시지 중 하나가 "**자산이 일하게 하라**"예요. 현금은 지갑 안에서 가만히 있는 한 일하지 않아요. 자산으로 바꿔야 매달 현금흐름을 만들어내거든요. 이번 게임에서 매수 기회를 패스하실 때마다, 그 기회는 다른 누군가의 현금흐름이 됐어요. **기회비용**이라고 부르는 게 그거예요.

한 가지 위로드릴 게 있어요. 이 패턴은 **신중함의 또 다른 모습**이에요. 잘못된 결정으로 잃을 위험이 큰 사람일수록 보수적이 되는 건 자연스러운 반응이거든요. 다만 그 신중함이 너무 강해지면, **결정하지 않는 것이 가장 위험한 결정**이 되는 순간이 와요.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 권해드리고 싶은 건 **"안전한 본진을 유지하면서 작은 도전을 분리"**하는 방식이에요. 모든 자산을 한꺼번에 적극적으로 운용하지 말고, 일부만 따로 떼어 실험해보는 거죠.

몇 가지 구체적인 시도를 제안드리면:

**첫째, "10~20% 성장 자산 분리" 규칙이에요.** 다음 게임에서는 게임 시작 시점에 "전체 자산의 10~20%는 적극적인 매수에 사용한다"고 정해두세요. 나머지 80~90%는 평소처럼 안전하게 보유하시고, 그 작은 영역 안에서만 적극적으로 행동하시는 거예요. 안전한 본진은 그대로 두니까 전체 위험은 크지 않아요. **하지만 그 작은 영역의 자산이 만들어낼 현금흐름은 분명한 차이를 만들어줍니다.**

**둘째, "좋은 매물 카드는 무조건 매수" 규칙이에요.** SMALL DEAL의 132% ROI, 150% ROI 카드는 이름 그대로 "꼭 사시오"라고 적혀 있어요. 현금이 부족하면 대출을 받아서라도 사야 하는 카드들이거든요. Kevin 강사님이 12년간 5,000번 넘게 코칭하시면서 가장 자주 짚으시는 깨달음의 순간이 바로 이 카드예요. **현금 없이 대출만으로 산 자산이 매달 현금흐름을 만들어내는 경험** — 이걸 한 번 해보시면 "좋은 빚"이 무엇인지 직접 체감하실 수 있어요.

**셋째, "낮은 착수금 카드부터" 시작 규칙이에요.** 큰 매수가 두려우시다면, SMALL DEAL의 "낮은 착수금" 카드(주택 3/2 #7, #8)부터 시작해보세요. 착수금 $3,000으로 월 $100~$120의 현금흐름을 만드는 작은 매수예요. 잃어도 큰 타격이 없는 규모니까 부담 없이 시도할 수 있어요. 하지만 그 한 번의 매수가 **노동 수입을 자본 수입으로 바꾸는 첫 경험**이 됩니다.

마지막으로 한 가지. ${name}님의 안정성은 분명한 **강점**이에요. 위기에 흔들리지 않는 마음이 있으시거든요. 다만 그 안정성이 **"행동하지 않는 핑계"**가 되지 않도록, 다음 게임에서는 한 번만 다른 시도를 해보세요. **작은 한 발이 시작이에요.** 그 작은 시도가 잘 되면 그게 다음의 더 큰 시도로 이어지고, 결국 안전과 성장이 함께 가는 패턴이 만들어집니다.`;
    },
  },

  DILIGENT_SAVER: {
    diagnosis: (m, name) => {
      const cashRatio = Math.round(m.cashRatio * 100);
      const peText = m.peRatio.toFixed(1);
      const stockText = m.stockBoldness.level === 'TIMID'
        ? `\n\n주식을 매수하실 때도 평균 **${m.stockBoldness.avgShares}주**로 매우 적은 수량만 매수하셨어요. 캐쉬플로우 게임을 처음 해보시는 분들에게서 가장 자주 보이는 패턴이에요. **"혹시 잃으면 어쩌지?" 하는 마음**이 자연스럽게 작은 수량으로 이어지거든요.`
        : (m.stockBoldness.level === 'NONE' ? '\n\n주식은 한 번도 매수하지 않으셨네요. 이것도 신중함의 한 모습이에요.' : '');
      const loanText = m.doodadLoanCount > 0
        ? `또 게임 진행 중에 DOODAD 카드 때문에 추가 대출이 발생한 것도 **${m.doodadLoanCount}회** 있었어요. 이건 보유 현금이 충분하지 않았던 순간이 있었다는 뜻이에요.`
        : '';

      return `${name}님은 이번 게임에서 **매수 시도가 ${m.buyCount}건**에 그치셨어요. 게임 내내 현금이 차곡차곡 쌓였고, 게임 종료 시 현금 보유 비중 **${cashRatio}%**로 매우 안전한 상태였습니다. 부채도 거의 없으셨고, 위기 카드가 떠도 직접적인 피해는 없었어요. **준비를 정말 단단히 하신 게임**이었어요.${stockText}

그런데 결과를 보면, P/E Ratio가 **${peText}**로 패시브 인컴이 거의 만들어지지 않은 상태예요. 자산도 매우 적게 보유하셨고, 사업체나 임대 부동산 같은 현금흐름 자산은 거의 없으셨어요. ${loanText}

종합하면, **노동 수입(월급)에서 자본 수입(자산이 만드는 현금흐름)으로 전환되는 단계에 아직 도달하지 못하신 상태**예요. 매수 결정 자체가 적었기 때문에, 자본 수입을 만들 자산이 부족한 거죠. 안전하지만 정체된, 그리고 가끔 흔들리는 패턴이었어요.`;
    },

    meaning: (m, name) => {
      return `이 페르소나는 캐쉬플로우 게임을 처음 접하시는 분들에게서 **가장 흔하게 나타나는 유형**이에요. 게임 자체가 익숙하지 않고, 카드 의미도 헷갈리고, 매수 결정의 결과가 어떻게 될지 예측하기 어려우니까 자연스럽게 보수적이 되거든요. 그래서 "**준비 중인 학습자**"라는 표현이 정확해요. 잘못된 게 아니라, **아직 시작점에 있는** 거예요.

다만 한 가지 꼭 짚고 넘어가고 싶은 게 있어요. 캐쉬플로우 게임이 가르치려는 핵심 메시지 중 하나가 "**노동 수입에서 자본 수입으로의 전환**"인데, 현금만 모으는 패턴으로는 이 전환이 일어나지 않아요. **현금은 일하지 않거든요.** 매달 월급을 받아서 모으기만 하면, 일을 그만두는 순간 수입도 멈춰요. 자산이 일하게 만들어야 일을 그만둬도 수입이 계속 들어오는 거예요. 그게 부자아빠가 말하는 "**자유**"의 본질이에요.

${m.doodadLoanCount > 0
  ? '또 하나, DOODAD 카드 때문에 추가 대출이 발생한 건 의미 있는 신호예요. **현금만 모았는데도 가끔 흔들렸다**는 뜻이거든요. 이건 현금만 가지고 있는 게 안전하지 않을 수 있다는 걸 보여줘요. 인플레이션 같은 외부 요인 외에도, 갑작스런 지출이 누적되면 현금이 부족해질 수 있다는 거죠. **현금흐름을 만들어내는 자산이 있으면 이런 순간에 더 강해져요.**'
  : '한 가지 흥미로운 점은, 현금만 모으는 패턴은 단기적으로는 안전해 보이지만, 인플레이션이 누적되면 결국 자산 가치가 줄어든다는 거예요. **현금흐름을 만들어내는 자산이 있어야 진짜 안전**해진다는 게 부자아빠의 핵심 메시지 중 하나예요.'
}

한 가지 위로드릴 게 있어요. 이 패턴을 **이미 인지하셨다는 것 자체**가 큰 변화의 출발점이에요. 디브리핑을 읽고 계신다는 건 다음 게임에서는 다르게 해보고 싶다는 뜻이거든요. 그게 가장 중요한 첫걸음이에요.`;
    },

    nextStep: (m, name) => {
      return `${name}님께 가장 효과적인 건 **"가장 작은 첫걸음"**부터 시작하는 거예요. 부담스러운 큰 결정이 아니라, 잃어도 큰 타격 없는 작은 매수 한 번. 그게 노동 수입에서 자본 수입으로 전환되는 다리가 됩니다.

몇 가지 구체적인 시도를 제안드리면:

**첫째, "낮은 착수금 카드 한 장만 매수" 미션이에요.** 다음 게임에서 SMALL DEAL의 "낮은 착수금" 카드(주택 3/2 #7, #8)가 나오면 무조건 매수해보세요. 착수금 $3,000으로 월 $100~$120의 현금흐름을 만드는 카드예요. 게임 전체 자금에서 차지하는 비중이 작아서 잃어도 큰 타격이 없어요. **하지만 그 한 번의 매수가 자본 수입을 만드는 첫 경험**이 됩니다. 매달 게임 시간이 지날 때마다 그 자산이 현금을 만들어내는 걸 직접 보시게 될 거예요.

**둘째, "좋은 매물 카드는 무조건 매수" 규칙이에요.** SMALL DEAL의 132% ROI, 150% ROI 카드는 이름 그대로 "꼭 사시오"라고 적혀 있어요. 이런 카드는 현금이 부족해도 대출을 받아서 사야 하는 카드예요. 처음에는 대출이 무서울 수 있지만, **이 카드들은 매달 현금흐름을 만들어주기 때문에 대출 이자보다 수입이 더 크거든요**. 이게 바로 "좋은 빚"이에요. 한 번 매수해보시면 직접 체감하실 수 있어요.

**셋째, "비상금 $500 유지" 규칙이에요.** 매수를 시작하시되 항상 현금 $500 이상은 남겨두세요. 그러면 DOODAD 카드 같은 갑작스런 지출이 와도 추가 대출 없이 흡수할 수 있어요. 안전과 성장의 균형을 맞추는 거죠.

마지막으로 한 가지 정말 중요한 말씀을 드리고 싶어요. **캐쉬플로우 게임은 한 번에 잘하는 게임이 아니에요.** Kevin 강사님이 12년간 5,000번 넘는 코칭을 하시면서 보신 바로는, 보통 **3~5번 정도 게임을 해보면** 카드의 의미와 의사결정의 흐름이 자연스럽게 익숙해진다고 해요. 그러면 매수가 두렵지 않게 되고, 자산이 늘어나는 흐름이 보이기 시작하거든요. 이번 게임의 신중함을 잃지 않으면서도, **다음 게임에서는 단 한 번만 다른 시도**를 해보세요. 그 한 번의 시도가 다음 게임의 자신감이 됩니다. **작은 한 발이 시작이에요.**`;
    },
  },

  // ── ⚠️ 경고 4종 (2026-12-06 B안 · 직설적 경고 톤) ──
  PARALYZED_OBSERVER: {
    diagnosis: (m, name) => {
      const cashRatio = Math.round(m.cashRatio * 100);
      const missed = m.missedGoodDealCount || 0;
      const pass = m.passCount || 0;

      return `${name}님, 이번 판은 조금 불편하게 말씀드릴게요. **현금은 충분했는데, 살 수 있는 좋은 기회를 ${missed}번 그냥 지나쳤습니다.** "꼭 사시오"라고 적힌 카드였고, 착수금도 통장에 있었어요. 그런데 매수는 **${m.buyCount}건**뿐이고, 패스는 **${pass}번**이었습니다.

게임이 끝난 지금 현금 비중은 **${cashRatio}%**. 통장은 두둑합니다. 그런데 자산은 거의 그대로예요. 이 현금은 일하지 않고 있습니다.

이건 신중함이 아닙니다. **결정을 미루는 습관**입니다. 안 사면 잃을 일이 없다고 느끼지만, 그동안 인플레이션은 계속 깎고 있고, 그 카드는 다른 사람의 현금흐름이 됐어요.`;
    },

    meaning: (m, name) => {
      return `이 성향의 핵심은 "**할 수 있었는데 안 했다**"는 점이에요. 돈이 없어서 못 산 게 아니에요. 현금은 있었고, 기회도 눈앞에 있었고, 결정만 하지 않았습니다.

게임에서 기회는 같은 카드로 다시 오지 않습니다. 현실도 같아요. 좋은 매물은 한 번 지나가면 다음 사람이 사 갑니다. ${name}님이 패스한 그 순간, 그 자산의 월 현금흐름은 0이 아니라 **다른 사람의 몫**이 된 거예요.

한 가지 분명히 해 둘게요. 이건 겁이 많아서가 아니에요. **판단을 미루는 쪽이 더 안전하다고 배워서** 그런 경우가 많아요. 하지만 재무에서는 "하지 않은 결정"도 결정입니다. 그리고 그 결정의 값은 조용히, 매달 청구됩니다.`;
    },

    nextStep: (m, name) => {
      return `${name}님에게 필요한 건 더 많은 공부가 아니라 **결정 규칙 하나**입니다. 고민이 길어질수록 좋은 기회는 사라져요.

**첫째, "꼭 사시오 카드는 무조건 매수" 규칙이에요.** SMALL DEAL의 132%·150% ROI 카드는 이름 그대로 "꼭 사시오"예요. 현금이 모자라면 대출을 받아서라도 사는 카드입니다. 이 카드가 보이면 3초 안에 "산다"를 먼저 말해보세요.

**둘째, 한 판에 매수 1건은 꼭 하기예요.** 작은 카드 하나로 충분해요. 착수금 $3,000짜리 집 한 채도 자산이 일하는 첫 경험이 됩니다.

**셋째, 패스할 때는 이유를 한 줄로 적기예요.** "현금 부족"이면 패스가 맞습니다. 이유가 안 떠오르면 그건 회피예요. 그때는 사세요.

기회를 지나치는 습관은 한 판만 바꿔도 끊깁니다. 다음 판에서는 **매수 1건, 그리고 좋은 카드 1건** — 두 번만 해보세요.`;
    },
  },

  IMPULSIVE_TRADER: {
    diagnosis: (m, name) => {
      const turnover = Math.round((m.turnoverRate || 0) * 100);

      return `${name}님, 이번 판에서 **매수 ${m.buyCount}건 중 ${m.sellCount}건을 다시 팔았고, 그중 ${m.impulsiveTradeCount}건은 산 지 1턴 안에 팔았습니다.** 회전율은 **${turnover}%**. 사자마자 되파는 흐름이 반복됐어요.

그런데 기록 어디에도 "왜 팔았는지"가 없습니다. 다른 사람이 팔아서, 시장 카드가 뜨고 값이 올라 보여서, 그냥 손이 먼저 움직여서 — 결정의 근거가 카드가 아니라 **분위기**였습니다.

결과가 어땠든 이건 전략이 아니에요. **기준 없이 흔들린 기록**입니다.`;
    },

    meaning: (m, name) => {
      return `단타 자체가 나쁜 건 아닙니다. 문제는 **내 기준이 아니라 남의 움직임을 따라 샀다 팔았다**는 점이에요. 그렇게 하면 잘 돼도 실력이 아니고, 잘못돼도 배우는 게 없어요.

게임에서는 사고팔아도 비용이 없지만, 현실은 다릅니다. 부동산을 사고 1년 만에 팔면 취득세·양도세·중개수수료가 붙어요. 주식을 자주 사고팔면 수수료와 세금이 쌓입니다. **빠른 회전은 현실에서 조용한 누수**가 돼요.

그리고 한 가지 더. 이 패턴이 반복되면 실력이 늘지 않아요. 매번 처음 보는 카드처럼 느껴지거든요. 기준을 세우려면 **한 번은 들고 있어야** 그 자산이 맞는지 틀린지 알 수 있습니다.`;
    },

    nextStep: (m, name) => {
      return `${name}님에게는 속도를 줄이는 규칙 세 개가 필요합니다.

**첫째, 매수 전 3가지 질문이에요.** (1) 이 자산이 매달 얼마를 주나? (2) 사고 나면 현금이 얼마 남나? (3) 3턴 뒤에도 들고 있을 이유가 있나? 세 답이 안 나오면 사지 마세요.

**둘째, "매수 후 3턴 보유" 규칙이에요.** 산 자산은 3턴은 팔지 않습니다. 급한 일이 아니면요. 그동안 그 자산이 현금을 만들어주는 걸 직접 보세요.

**셋째, 매도는 미리 정한 숫자에만 하기예요.** "-20%면 판다", "시장가가 두 배면 판다"처럼 시작 전에 정하고, 그 숫자에 닿을 때만 팝니다. 옆 사람이 팔아도 내 숫자가 아니면 안 파는 거예요.

기준이 생기면 회전은 줄고, 남는 게 생깁니다. 다음 판에서는 **매도 2건 이하**를 목표로 해보세요.`;
    },
  },

  DEBT_TRAP_DRIFTER: {
    diagnosis: (m, name) => {
      const leverage = Math.round((m.leverageRatio || 0) * 100);
      const extra = m.extraLoanBorrowCount || 0;
      const doodad = m.doodadLoanCount || 0;

      return `${name}님, 이번 판은 **빚이 앞서간 판**이었습니다. 지출·위기 때문에 추가 대출을 **${extra}번** 받았고, 그중 두댓 카드 직후에 생긴 대출이 **${doodad}번**이에요. 레버리지 비율은 **${leverage}%**까지 올라갔습니다.

빚을 내서 산 자산 중에는 **월 현금흐름이 마이너스**인 것도 ${m.negativeCashflowBuyCount}건 있었어요. 산 것이 빚을 갚아주기는커녕 매달 이자를 더 만드는 구조입니다.

이자로 나가는 돈은 매달 똑같이 나갑니다. 그 돈은 자산을 사는 게 아니라, 이미 산 빚을 유지하는 데 쓰이고 있어요.`;
    },

    meaning: (m, name) => {
      return `부자아빠는 빚을 나눠서 봅니다. **나에게 돈을 갖다주는 좋은 빚**과 **내 주머니에서 돈을 꺼내가는 나쁜 빚**. 판단 기준은 하나예요. "이 빚이 만든 자산의 월 현금흐름이 이자보다 큰가?"

이번 판은 그 반대였습니다. 빚이 만든 것이 현금흐름이 아니라 **매달 나가는 이자**였어요. 이런 빚은 버티는 동안에도 계속 나를 깎습니다. 위기 카드가 한 번 더 오면 그때는 팔아서 막을 자산도 부족해져요.

그리고 두댓 대출은 특히 조심해야 합니다. 예상하지 못한 지출을 빚으로 넘긴 거라, 다음 달에도 같은 일이 생기면 또 빚이 늘어요. **비상금이 없으면 빚이 비상금 역할을 대신하게 됩니다.** 그때는 이자라는 이자를 내고 있는 거예요.`;
    },

    nextStep: (m, name) => {
      return `${name}님에게는 "더 많이 사는 법"보다 **빚을 끊는 순서**가 먼저입니다.

**첫째, 비상금 $1,000을 먼저 만들고 시작하세요.** 매수 전에 현금 $1,000은 손대지 않는 돈으로 두는 거예요. 두댓·아이 카드가 와도 대출 없이 넘어갈 수 있습니다.

**둘째, 대출은 "월 현금흐름이 이자보다 큰 자산"에만 쓰세요.** 매수 화면에서 월 CF와 이자를 나란히 놓고, CF가 더 클 때만 대출 버튼을 누르는 겁니다.

**셋째, 두댓 직후 대출 0회를 목표로 하세요.** 두댓이 나오면 무조건 현금으로 내고, 모자라면 그달은 아무것도 사지 마세요. 한 판에 두댓 대출이 0번이면 이 성향은 바로 벗어납니다.

빚은 줄이는 데 시간이 걸리지만, 끊는 데는 한 판이면 충분해요.`;
    },
  },

  CASHFLOW_BLIND_BUYER: {
    diagnosis: (m, name) => {
      const zeroShare = Math.round((m.zeroCashflowRatio || 0) * 100);
      const avgCf = Math.round(m.avgCashflowPerBuy || 0);
      const count = Math.max(1, Math.round((m.zeroCashflowRatio || 0) * m.buyCount));

      return `${name}님은 이번 판에서 자산을 **${m.buyCount}건** 샀습니다. 그런데 그중 **${count}건(${zeroShare}%)이 월 현금흐름 0원 이하**예요. 건당 평균 현금흐름은 **월 $${avgCf}**입니다.

산 이유는 아마 "오를 것 같아서"였을 거예요. 시세차익을 노린 거죠. 그런데 그 자산은 오르기를 기다리는 동안 **${name}님에게 한 푼도 주지 않습니다.** 그동안 월급은 계속 나가고, 생활비도 그대로예요.

자산은 늘었는데 통장은 그대로입니다. 이게 이 성향의 정확한 모습이에요.`;
    },

    meaning: (m, name) => {
      return `가격이 오르는 걸 기다리는 투자와, 매달 돈을 주는 투자는 다릅니다. 전자는 **팔아야만** 돈이 되고, 후자는 **들고만 있어도** 돈이 됩니다. 캐쉬플로우가 가르치는 건 두 번째예요.

무수익 자산만 모으면 쥐경주에서 나올 수 없습니다. 자산이 아무리 많아도 월 현금흐름이 0이면, 회사에 나가지 않는 순간 수입도 0이에요. 지금 가진 것이 "자산"처럼 보이지만, 사실은 **팔아야만 쓸 수 있는 물건**입니다.

한 종목이나 한 매물에 몰아둔 것도 같은 문제예요. 그 하나가 흔들리면 전체가 흔들립니다.`;
    },

    nextStep: (m, name) => {
      return `${name}님에게는 매수 직전 **한 줄 확인**이 필요합니다.

**첫째, "이 자산이 매달 얼마를 주나?"를 먼저 물으세요.** 답이 0이면 시세차익용입니다. 그런 자산은 한 판에 1건까지만 사세요.

**둘째, P/E 1% 룰을 쓰세요.** 월 현금흐름 × 12가 착수금의 12% 이상이면 좋은 자산이에요. 예를 들어 착수금 $3,000에 월 $120이면 48%로 아주 좋습니다.

**셋째, 자산을 살 때는 "이자보다 현금흐름이 큰가"를 보세요.** 대출 이자를 CF가 못 넘으면, 그건 사는 게 아니라 빚을 떠안는 거예요.

다음 판에서는 **현금흐름이 있는 자산 2건**을 먼저 만들어 보세요. 그것이 쥐경주 탈출의 시작입니다.`;
    },
  },

  // ── 💼 스페셜 '기업가' (2026-12-06 케빈 님 지시) ──
  ENTREPRENEUR: {
    diagnosis: (m, name) => {
      const rightsCount = m.bigDealRightsSaleCount || 0;
      const rightsTotal = Math.round(m.rightsSaleTotal || 0);
      const otherBuys = m.otherTurnBuyCount || 0;
      const otherSpend = Math.round(m.otherTurnBuySpend || 0);
      const flipCount = m.bigDealFlipCount || 0;
      const flipGain = Math.round(m.bigDealFlipGain || 0);
      const firstTurn = m.entrepreneurFirstTurn;

      const dealLines = [];
      if (rightsCount > 0) {
        dealLines.push(`빅딜 카드를 직접 사지 않고 **먼저 팔았습니다**. 권리 판매 ${rightsCount}건, $${rightsTotal.toLocaleString("en-US")}입니다.`);
      }
      if (otherBuys > 0) {
        dealLines.push(`다른 사람의 턴에 기회를 **${otherBuys}건 사들였습니다**. 권리금과 착수금으로 $${otherSpend.toLocaleString("en-US")}을 썼어요.`);
      }
      if (flipCount > 0) {
        dealLines.push(`빅딜 ${flipCount}건은 사서 되팔아 $${flipGain.toLocaleString("en-US")}의 차익을 남겼습니다.`);
      }

      const head =
        `${name}님은 이번 판에서 **판 위의 카드를 기다리지 않았습니다**. ` +
        `${m.smallSeedStart ? "작은 시드로 시작했는데, " : ""}` +
        (firstTurn ? `첫 움직임이 T${firstTurn}이었습니다. ` : "") +
        "그 자리에서 이름이 하나 붙습니다. **💼 기업가**입니다.";

      return `${head}

${dealLines.join(" ")}

기본 열두 성향은 카드가 왔을 때 **사느냐 마느냐**로 사람을 읽습니다. 이 판은 그 앞 단계가 달랐어요. **카드가 오기 전에 기회를 만들었습니다.** 빅딜을 열어 판 권리금, 남의 턴에 사들인 물건, 사서 되판 차익 — 모두 내 통장에서 나온 돈이 아니라 **판에서 만든 돈**입니다.`;
    },

    meaning: (m, name) => {
      return `기업가의 자산은 부동산이 아니라 **거래 그 자체**입니다. 같은 카드가 와도 기업가는 "내가 살 수 있나"를 먼저 묻지 않고 "누구에게 팔 수 있나"를 먼저 묻죠. 그래서 시드가 작아도 판이 커집니다.

이건 운이 아닙니다. 상대가 이 카드를 얼마에 살지 계산하고, 그 계산이 맞을 때 손을 내미는 일이에요. 대부분의 사람은 카드를 받으면 자기 통장부터 봅니다. ${name}님은 상대의 통장을 봤습니다.

다만 한 가지는 분명히 짚어 둘게요. 이 방식은 **현금이 묶이지 않는다는 게 장점이고, 남는 자산이 없다는 게 약점**입니다. 판이 끝났을 때 손에 현금과 현금흐름 자산이 남아 있지 않으면, 만든 차익은 다음 판의 시드로만 쓰입니다.`;
    },

    nextStep: (m, name) => {
      return `${name}님에게 필요한 건 속도를 줄이라는 말이 아닙니다. **만든 차익을 자산으로 바꾸는 순서**입니다.

**첫째, 차익의 절반은 현금흐름 자산으로 바꾸세요.** 권리금이나 차익으로 $10,000이 들어오면 그중 절반은 매달 돈을 주는 자산에 넣습니다. 나머지 절반은 다음 기회의 시드로 남겨요. 만든 돈이 다시 만들어지는 구조가 여기서 생깁니다.

**둘째, 판 초반의 한 번을 일부러 남겨 두세요.** 지금은 기회가 보이면 바로 팔아 현금을 만드는데, 그 현금이 필요한 자산이 아직 안 왔을 때는 조금 기다리는 것도 전략입니다. "판다"와 "들고 있는다"를 카드마다 정해 두면 흔들리지 않아요.

**셋째, 현실에서는 계약서가 카드를 대신합니다.** 게임에서는 권리금이 바로 들어오지만, 현실에서는 미수금·중도금이 남습니다. 다음 판에서는 "이 돈이 언제 들어오는가"를 한 줄로 적어 보세요.

기업가정신은 이 세계에서 드문 이름입니다. **그 드문 이름을 오래 가져가는 방법은, 만든 돈을 자산으로 남기는 것입니다.**`;
    },
  },
};

// ═══════════════════════════════════════════════════════════════
// 5. 메시지 생성 함수
// ═══════════════════════════════════════════════════════════════

/**
 * 진단 결과를 기반으로 개인화된 메시지 생성
 * @param {Object} diagnosis - diagnosePersona() 결과
 * @param {string} playerName - 플레이어 이름 (옵셔널, 기본값 "당신")
 * @returns {Object} { diagnosis, meaning, nextStep, persona, evidence }
 */
export function generatePersonaInsight(diagnosis, playerName = '당신') {
  const { persona, metrics } = diagnosis;
  const template = MESSAGE_TEMPLATES[persona];
  if (!template) {
    return {
      diagnosis: '진단 데이터가 부족합니다.',
      meaning: '게임 데이터가 충분히 모이면 더 정확한 진단이 가능해집니다.',
      nextStep: '한 게임을 끝까지 완료한 후 다시 디브리핑을 진행해보세요.',
      persona: 'UNKNOWN',
      evidence: [],
    };
  }

  return {
    diagnosis: template.diagnosis(metrics, playerName),
    meaning: template.meaning(metrics, playerName),
    nextStep: template.nextStep(metrics, playerName),
    persona,
    personaInfo: PERSONAS[persona],
    evidence: extractEvidence(metrics, !!PERSONAS[persona]?.isWarning, persona),
    metrics,
  };
}

/**
 * 페르소나 진단의 핵심 증거 데이터 추출 (PDF 진단 근거 박스용)
 */
function extractEvidence(m, isWarning = false, personaKey = null) {
  const evidence = [];
  const warningEvidence = [];

  // 💼 스페셜 기업가 — 이 이름이 나온 이유를 맨 앞에 둔다
  if (personaKey === 'ENTREPRENEUR') {
    if (m.smallSeedStart) {
      evidence.push(
        m.lowIncomeJob
          ? '저소득 직업군에서 출발 (시드가 작은 판)'
          : '시작 월급이 작은 판 (작은 시드 출발)'
      );
    }
    if (m.bigDealRightsSaleCount > 0) {
      evidence.push(
        `빅딜 카드를 먼저 팔아 권리금 $${Math.round(m.rightsSaleTotal).toLocaleString('en-US')} 확보 (${m.bigDealRightsSaleCount}건)`
      );
    }
    if (m.otherTurnBuyCount > 0) {
      evidence.push(
        `다른 사람의 턴에 기회 ${m.otherTurnBuyCount}건 인수 (권리금 포함 $${Math.round(m.otherTurnBuySpend).toLocaleString('en-US')})`
      );
    }
    if (m.bigDealFlipCount > 0) {
      evidence.push(
        `빅딜 ${m.bigDealFlipCount}건을 사서 되팔아 차익 $${Math.round(m.bigDealFlipGain).toLocaleString('en-US')}`
      );
    }
    if (m.entrepreneurFirstTurn) {
      evidence.push(`첫 기업가 행동 T${m.entrepreneurFirstTurn} (판 초반)`);
    }
  }

  // ⚠️ 경고 성향은 근거를 앞에 둔다 (PDF는 앞 6개만 보여준다)
  if (m.missedGoodDealCount > 0) {
    warningEvidence.push(`현금이 있었는데 놓친 '꼭 사시오' 기회 ${m.missedGoodDealCount}건`);
  }
  if (m.impulsiveTradeCount > 0) {
    warningEvidence.push(`매수 후 0~1턴 안에 매도 ${m.impulsiveTradeCount}건`);
  }
  if (m.badDebtCount > 0) {
    warningEvidence.push(`나쁜 빚·추가 대출 ${m.badDebtCount}건 (두댓 대출 ${m.doodadLoanCount}회)`);
  }
  if (m.zeroCashflowRatio > 0) {
    warningEvidence.push(`현금흐름 0 이하 자산 비중 ${Math.round(m.zeroCashflowRatio * 100)}%`);
  }
  if (m.buyCount > 0) {
    warningEvidence.push(`매수 1건당 평균 월 현금흐름 $${Math.round(m.avgCashflowPerBuy)}`);
  }
  if (m.inefficientDebtOrderCount > 0) {
    warningEvidence.push(`저금리 부채 상환 뒤 고금리 추가대출 ${m.inefficientDebtOrderCount}회`);
  }
  if (m.postDebtCashflowMargin < 0) {
    warningEvidence.push(`대출 뒤 월 여유현금흐름 ${Math.round(m.postDebtCashflowMargin * 100)}% (적자)`);
  }
  if (m.maxStockShares >= 100) {
    warningEvidence.push(`한 번에 산 최대 주식 ${m.maxStockShares}주 (1,000주 기준 ${Math.round(m.stockQuantityRatio * 100)}%)`);
  }
  if (isWarning) evidence.push(...warningEvidence);
  if (!isWarning && m.inefficientDebtOrderCount > 0) {
    evidence.push(`저금리 부채 상환 뒤 고금리 추가대출 ${m.inefficientDebtOrderCount}회`);
  }

  if (m.escaped) evidence.push(`쥐경주 탈출 ${m.escapeTurn}턴`);
  evidence.push(`P/E Ratio ${m.peRatio.toFixed(1)} (탈출 기준: 1.0)`);
  evidence.push(`매수 결정 ${m.buyCount}건 / 매도 ${m.sellCount}건`);
  evidence.push(`결정 일관성 ${Math.round(m.consistencyRate * 100)}%`);

  if (m.assetClasses > 0) {
    evidence.push(`자산 다각화: ${m.assetClasses}개 클래스`);
  }
  if (m.businessCount > 0) {
    evidence.push(`사업체 보유 ${m.businessCount}건`);
  }
  if (m.stockBoldness.count > 0) {
    const levelMap = {
      TIMID: '초보형 (1~10주)',
      CAUTIOUS: '중간형 (11~100주)',
      BOLD: '대담형 (101~200주)',
      AGGRESSIVE: '적극형 (201주+)',
    };
    evidence.push(`주식 매수: ${levelMap[m.stockBoldness.level]}, 평균 ${m.stockBoldness.avgShares}주`);
  }
  if (m.goodDealStats.encountered > 0) {
    evidence.push(`"꼭 사시오" 카드 ${m.goodDealStats.encountered}건 중 ${m.goodDealStats.bought}건 매수`);
  }
  if (m.hasInflationProof) {
    evidence.push('인플레이션 면역 자산(올캐시 매입) 보유');
  }

  // ── 판의 환경 (2026-12-06 2차) — 시장 온도 · 남의 턴 · 출산 · 기부 ──
  if (m.marketTurns > 0) {
    evidence.push(`시장 온도: ${m.marketTemperature} — 시장 카드 ${m.marketTurns}번 (판의 ${Math.round((m.marketRatio || 0) * 100)}%)`);
  }
  if (personaKey !== 'ENTREPRENEUR' && m.otherTurnBuyCount > 0) {
    evidence.push(`다른 사람의 턴에 기회 인수 ${m.otherTurnBuyCount}건 (적극적 투자자)`);
  }
  if (m.babyCount > 0) {
    evidence.push(
      m.babyMonthlyCost > 0
        ? `아이 카드 ${m.babyCount}번 — 고정지출 월 $${m.babyMonthlyCost.toLocaleString('en-US')} 늘고, 돌봄이 필요한 생활 변화`
        : `아이 카드 ${m.babyCount}번 — 고정지출이 늘고 돌봄이 필요한 생활 변화`
    );
  }
  if ((m.charityOffers || 0) > 0) {
    evidence.push(
      `기부 카드 ${m.charityOffers}번 중 ${m.charityYesCount}번 기부` +
        (m.charityDiceTurns > 0 ? ` (주사위 2개 ${m.charityDiceTurns}턴)` : '')
    );
  }

  evidence.push(`레버리지 비율 ${Math.round(m.leverageRatio * 100)}%`);
  evidence.push(`현금 비중 ${Math.round(m.cashRatio * 100)}%`);

  return evidence;
}

// ═══════════════════════════════════════════════════════════════
// 6. 통합 진단 함수 (외부 사용 진입점)
// ═══════════════════════════════════════════════════════════════

/**
 * 게임 데이터로부터 페르소나 진단 + 메시지 생성을 한 번에 수행.
 * @param {Object} game - 게임 객체 (turnLog, assets, cash, etc.)
 * @returns {Object} 완성된 인사이트
 */
export function diagnoseAndGenerate(game) {
  const turnLog = game.turnLog || [];
  const playerName = game.playerName || '당신';

  const assets = game.assets || game.finalAssets || [];
  const bankLoan = game.bankLoan || 0;
  const babies = game.babies || 0;
  const jobName = game.job || game.jobAtEscape || game.jobData?.name || '';

  // 🔧 저장된 게임에는 totalExpense/startSalary가 없는 경우가 많다.
  //    예전에는 1로 대체해 P/E·순자산 배수가 수십 배로 부풀었다(전원 '고성취').
  //    이제 직업표(jobFinance)로 월급·총지출을 복원한다.
  const derivedSalary = Number(game.startSalary || game.salary || 0) || estimateSalary(jobName) || 0;
  const derivedExpense =
    Number(game.totalExpense || game.monthlyExpense || 0) ||
    estimateTotalExpense({
      jobName,
      babies,
      bankLoan,
      loanInterest: game.loanInterest != null ? game.loanInterest : null,
    }) ||
    1;

  const gameData = {
    escaped: !!game.escaped || !!game.gameEnded,
    escapeTurn: game.escapeTurn || (game.gameEnded ? turnLog.length : null),
    passiveIncome: game.totalCF || game.passiveIncome || 0,
    totalExpense: derivedExpense,
    startSalary: derivedSalary || 1,
    totalAssets:
      game.totalAssets ||
      assets.reduce((s, a) => s + (a.value || a.price || 0), 0) + (game.cash || 0),
    totalDebt: game.totalDebt || bankLoan,
    cash: game.cash || 0,
    assets,
    jobName,
    jobLabel: jobName,
  };

  const diagnosis = diagnosePersona(turnLog, gameData);
  const insight = generatePersonaInsight(diagnosis, playerName);

  return insight;
}
