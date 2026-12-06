// scripts/render-sample-debrief.jsx
// 디브리핑 PDF 샘플 렌더 스크립트 (Node)
//
// 사용:
//   npx esbuild scripts/render-sample-debrief.jsx --bundle --platform=node --format=esm \
//     --outfile=.tmp/render.mjs --external:@react-pdf/renderer --external:react \
//     --external:react/jsx-runtime --external:qrcode --alias:@=./src
//   node .tmp/render.mjs ../../downloads/캐쉬플로우_디브리핑_스케치풍_샘플.pdf
//
// 실제 플레이 1판을 그대로 옮긴 샘플 데이터로 DebriefStorybookPDF를 렌더한다.

import fs from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import QRCode from 'qrcode';
import { StorybookDocument } from '../src/components/pdf/DebriefStorybookPDF.jsx';
import { adaptGameToStorybook } from '../src/components/pdf/debriefDataAdapter.js';

// ─────────────────────────────────────────────────────────────
// 샘플 게임 — 직업 '비서', 24턴, 쥐경주 탈출
// ─────────────────────────────────────────────────────────────
const T = (turn, cellType, o) => ({
  turn,
  cellType,
  dice: [3, 4],
  total: 7,
  pos: turn,
  ...o,
});

const turnLog = [
  T(1, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(2, 'DOODAD', {
    cardType: 'DOODAD', action: 'buy', amount: 180, assetDelta: 0,
    card: { sub: '주말 외식과 커피', price: 180 },
    summary: 'DOODAD $180 — 주말 외식과 커피',
  }),
  T(3, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'SMALL_DEAL', action: 'buy', assetDelta: 40000,
    card: { sub: '콘도 방2/욕실1', price: 40000, down: 5000, cf: 200, roi: '48%', loan: 35000, special: '' },
    summary: '콘도 2/1 매수 — 착수금 $5,000, 월 +$200',
  }),
  T(4, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(5, 'MARKET', {
    cardType: 'MARKET', action: 'pass',
    card: { sub: '주택 시장 호황', desc: '시장의 3/2 주택 가격이 오른다.' },
    summary: '시장 카드 — 주택 시장 호황(보유 자산에는 영향 없음)',
  }),
  T(6, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'SMALL_DEAL', action: 'buy', assetDelta: 70000,
    card: { sub: '주택 3/2', price: 70000, down: 20000, cf: 500, roi: '30%', loan: 50000, special: '' },
    summary: '주택 3/2 매수 — 착수금 $20,000, 월 +$500',
  }),
  T(7, 'BABY', { cardType: 'BABY', action: 'auto', summary: '아이 이름이 태어났다 — 월 지출 증가' }),
  T(8, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(9, 'DOODAD', {
    cardType: 'DOODAD', action: 'buy', amount: 420, assetDelta: 0,
    card: { sub: '새 노트북', price: 420 },
    summary: 'DOODAD $420 — 새 노트북',
  }),
  T(10, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'BIG_DEAL', action: 'buy', assetDelta: 200000,
    card: { sub: '8가구 주택', price: 200000, down: 40000, cf: 950, roi: '48%', loan: 160000, special: '' },
    summary: '8가구 주택 매수 — 착수금 $40,000, 월 +$950',
  }),
  T(11, 'MARKET', {
    cardType: 'MARKET', action: 'pass',
    card: { sub: '이자율 하락', desc: '이자율 하락. 3/2 주택을 시장가보다 $50,000 더 받고 팔 수 있다.' },
    summary: '시장 카드 — 이자율 하락, 3/2 주택 매각 기회(보유 유지)',
  }),
  T(12, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(13, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'BIG_DEAL', action: 'buy', assetDelta: 100000,
    card: { sub: '세탁소', price: 100000, down: 30000, cf: 500, roi: '36%', loan: 70000, special: '' },
    summary: '세탁소 매수 — 착수금 $30,000, 월 +$500',
  }),
  T(14, 'DOODAD', {
    cardType: 'DOODAD', action: 'buy', amount: 900, assetDelta: 0,
    card: { sub: '가족 여행', price: 900 },
    summary: 'DOODAD $900 — 가족 여행',
  }),
  T(15, 'CHARITY', { cardType: 'CHARITY', action: 'auto', summary: '기부 — 수입의 10%를 나눔(기회의 폭 확대)' }),
  T(16, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'SMALL_DEAL', action: 'buy', assetDelta: 4000,
    card: { sub: '월트디즈니', price: 20, cf: 0, roi: '0%', special: '' },
    shares: 200,
    summary: '월트디즈니 주식 200주 매수 — $4,000',
  }),
  T(17, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(18, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'BIG_DEAL', action: 'pass',
    card: { sub: '좋은 매물 주택 3/2', price: 60000, down: 2000, cf: 240, roi: '132%', loan: 58000, special: '좋은 매물' },
    summary: '좋은 매물(132% ROI) 카드 — 패스',
  }),
  T(19, 'MARKET', {
    cardType: 'MARKET', action: 'pass',
    card: { sub: '임차인 손상', desc: '임대 부동산마다 $300의 수리비가 발생한다.' },
    summary: '시장 카드 — 임차인 손상, 임대 부동산 4채 수리비 $1,200',
  }),
  T(20, 'MARKET', {
    cardType: 'MARKET', action: 'pass',
    card: { sub: '국제 금융 위기', desc: '국제 금융 위기 — 모든 주식이 상장 폐지된다.' },
    summary: '국제 금융 위기 — 보유 주식 전량 폐지',
  }),
  T(21, 'DOODAD', {
    cardType: 'DOODAD', action: 'buy', amount: 650, assetDelta: 0,
    card: { sub: '생일 파티', price: 650 },
    summary: 'DOODAD $650 — 생일 파티',
  }),
  T(22, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 급여 $2,500 입금' }),
  T(23, 'OPPORTUNITY', {
    cardType: 'OPPORTUNITY', dealType: 'SMALL_DEAL', action: 'buy', assetDelta: 45000,
    card: { sub: '콘도 방2/욕실1', price: 45000, down: 8000, cf: 300, roi: '40%', loan: 37000, special: '' },
    summary: '콘도 2/1 추가 매수 — 착수금 $8,000, 월 +$300',
  }),
  T(24, 'PAYDAY', { cardType: 'PAYDAY', action: 'auto', summary: '월급일 — 패시브 인컴이 지출을 넘어 쥐경주 탈출' }),
];

const game = {
  playerName: '케빈',
  job: '비서',
  version: '101',
  turnCount: 24,
  date_time: '2026-12-05T09:30:00+09:00',
  escaped: true,
  escape_turn: 24,
  cash: 32600,
  totalCF: 2800,
  passiveIncome: 2450,
  totalExpense: 2150,
  startSalary: 2500,
  bankLoan: 0,
  babies: 1,
  assets: {
    realEstate: [
      { name: '콘도 2/1', value: 40000, cf: 200, loan: 35000 },
      { name: '주택 3/2', value: 70000, cf: 500, loan: 50000 },
      { name: '8가구 주택', value: 200000, cf: 950, loan: 160000 },
      { name: '콘도 2/1 (2)', value: 45000, cf: 300, loan: 37000 },
    ],
    business: [{ name: '세탁소', value: 100000, cf: 500, loan: 70000 }],
    stocks: [],
  },
  turnLog,
  coaching: {
    label: '프리미엄 코칭 리포트',
    text: `## 24턴을 한 장씩 넘기면

케빈 님의 이번 판은 "작게 시작해서 크게 굴린" 기록입니다. 3턴째 $5,000짜리 콘도 하나로 출발해, 10턴째 8가구 주택까지 손을 뻗었어요. 24턴 동안 부동산 4채와 사업체 1곳을 세웠고, 마지막 턴에 월 패시브 인컴 $2,450이 월 지출 $2,150을 넘어서며 쥐경주를 빠져나갔습니다. 숫자만 보면 화려하지만, 그 안에는 두 번의 아쉬운 순간과 한 번의 값진 결정이 함께 있었습니다.

## 가장 값진 선택, 가장 아쉬운 선택

이번 판의 하이라이트는 10턴의 8가구 주택이었습니다. 착수금 $40,000으로 월 +$950의 현금흐름을 만들었는데, 이 한 채가 전체 패시브 인컴의 39%를 담당합니다. 반대로 가장 아쉬웠던 장면은 18턴의 "좋은 매물" 카드였어요. 132% ROI, 착수금 $2,000, 월 +$240짜리 카드를 패스하셨습니다. 그때 $2,000만 있었어도 월 현금흐름은 $2,690까지 올라갔을 겁니다. 최선의 경로와 비교하면 이번 판의 자산 격차는 약 $148,000, 그 차이의 절반 이상이 이 한 장에서 나옵니다.

## 지금 당신은 L5, 경제적 자유

패시브 인컴이 월 지출의 114%를 덮고 있습니다. 6단계 중 L5(경제적 자유)에 해당하는 위치예요. L6 경제적 풍요까지는 패시브 인컴이 지출의 3배, 즉 월 $6,450이 필요합니다. 지금 속도라면 8가구 주택 한 채를 더 세우는 시점이 그 문턱입니다. 다만 L5에서 조심할 것이 있습니다. 자산이 늘수록 임차인 손상 같은 운영 리스크도 함께 커진다는 점이에요. 19턴에 보셨듯 임대 4채에 수리비 $1,200이 한 번에 나갔습니다. 보험과 예비 자금을 미리 떼어두는 습관이 이 단계의 핵심입니다.

## 월급쟁이의 현실로 옮기면

이번 판의 패턴은 실제 생활에서도 그대로 반복됩니다. 첫 자산을 산 뒤 6개월 안에 두 번째 자산을 사는 사람은 거의 없습니다. 대부분 첫 자산의 대출 이자가 무서워서 다음 카드를 그냥 흘려보내죠. 케빈 님도 18턴에서 같은 선택을 하셨어요. 좋은 빚과 나쁜 빚을 가르는 기준은 단 하나입니다. 그 빚이 만든 자산이 매달 이자보다 더 큰 현금을 만드는가. 이 질문 하나를 카드 앞에서 3초 안에 답할 수 있으면, 다음 판은 훨씬 빨라집니다.

## 다음 판에서 딱 하나만

다음 판에서는 "월 +$200 이상이면 일단 계산해 본다"는 규칙 하나만 가져가 보세요. 매수 여부를 바로 정하지 않아도 됩니다. 착수금, 대출 이자, 월 현금흐름을 종이에 적는 것만으로 결정의 질이 달라집니다. 케빈 님은 이미 자산을 세우는 감각을 가지고 있습니다. 이제 그 감각에 숫자로 확인하는 습관만 얹으면 됩니다.`,
  },
};

// 패시브 인컴/지출/자산으로 6 Levels 진단값도 함께 넘긴다
game.financialLevel = {
  level: 5,
  levelName: '경제적 자유',
  english: 'Financial Freedom',
  status:
    '패시브 인컴이 월 지출을 넘어섰습니다. 일을 그만두어도 생활이 유지되는 첫 단계로, 이제 선택의 자유가 생깁니다.',
  guidance: [
    '**자산 다각화**: 부동산에 몰린 비중을 사업·주식으로 넓혀 한 시장의 충격을 나눕니다.',
    '**운영 리스크 방어**: 임대 자산이 늘수록 보험과 예비 자금(6개월분)을 먼저 떼어 둡니다.',
    '**다음 판의 목표**: 패시브 인컴 $4,300(지출의 2배)을 넘겨 L6의 문턱에 서 봅니다.',
  ],
  kpi: { current: 'P/E 1.14', target: 'P/E 2.0 → L6 준비' },
};

const data = adaptGameToStorybook(game);

const qr = async (text) =>
  QRCode.toDataURL(text, { margin: 1, width: 240, color: { dark: '#2C2A25', light: '#FFFDF9' } });

const main = async () => {
  const outPath = process.argv[2] || 'debrief-sample.pdf';
  const [qrCoaching, qrNextGame] = await Promise.all([
    qr('https://cashflow-coach.vercel.app'),
    qr('https://cashflow-coach.vercel.app'),
  ]);

  const instance = pdf(
    React.createElement(StorybookDocument, { data, qrCoaching, qrNextGame })
  );
  const buffer = await instance.toBuffer();

  await fs.mkdir(path.dirname(path.resolve(outPath)), { recursive: true });
  await fs.writeFile(outPath, buffer);
  console.log(`[sample] wrote ${path.resolve(outPath)} (${(buffer.length / 1024).toFixed(0)} KB)`);
  console.log('[sample] phases:', data.phases.map((p) => `${p.turnRange} ${p.ageRange}`).join(' | '));
  console.log('[sample] persona:', data.persona?.personaInfo?.name, '/ level:', data.financialLevel?.level);
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
