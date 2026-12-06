// scripts/fixtures/sim14turns.js
// 2026-12-06 라이브 검증에서 실제로 플레이한 14턴 판(교사)의 기록.
//
// 근거: downloads/sim_14turns_story_2026-12-06.md (라이브 생성 이야기) +
//       앱 화면(현금 $5,718 · 패시브 $920/월 · 지출 $2,100 · 자산 2채)
//   T2 월트디즈니 300주 매수 · T6 콘도 매수 · T8 주택 매수 · T14 4가구 매수
//   콘도·주식 매도, 좋은 매물 주택 2번 패스, 기부 1번
//
// 기록에 금액이 남지 않은 생활 지출만, 마지막 현금이 $5,718이 되도록 맞췄다.
// 턴 수 계산(14)과 지출·현금흐름·자산 값은 엔진 재생으로 확인된다.

const T = (turn, cellType, o = {}) => ({ turn, cellType, dice: [3, 4], total: 7, pos: turn, ...o });

export const card = {
  disney: { sub: '월트디즈니', price: '$5', cf: '0' },
  condo: { sub: '콘도 방2/욕실1', price: '$40,000', down: '$5,000', cf: '+$220', loan: '$35,000' },
  house: { sub: '주택 3/2', price: '$50,000', down: '$3,000', cf: '+$120' },
  quad: { sub: '4가구 주택', price: '$100,000', down: '$20,000', cf: '+$800' },
  goodHouse: { sub: '좋은 매물 주택 3/2', price: '$50,000', down: '$2,000', cf: '+$250', roi: '132%' },
  eight: { sub: '8가구 주택', price: '$240,000', down: '$40,000', cf: '+$950' },
};

export const turnLog = [
  T(1, 'PAYDAY', { action: 'auto' }),
  T(2, 'OPPORTUNITY', {
    dealType: 'SMALL_DEAL', card: card.disney, action: 'buy',
    _buyCost: 1500, _cf: 0, _assetType: '주식', _assetName: '월트디즈니',
    _assetId: 'a1', _shares: 300, _stockPrice: 5, _card: card.disney,
    transaction: '월트디즈니 300주 구매 @$5 → -$1,500',
  }),
  T(3, 'DOODAD', {
    action: 'buy', card: { sub: '생활 지출', amount: 122 }, _amount: 122,
    transaction: '생활 지출 -$122',
  }),
  T(4, 'PAYDAY', { action: 'auto' }),
  T(5, 'OPPORTUNITY', {
    dealType: 'SMALL_DEAL', card: card.goodHouse, action: 'pass',
    transaction: '좋은 매물 주택 3/2 패스 — 필요 착수금 $2,000',
  }),
  // 주식 매도는 보조 행위 — 턴 수에 들어가지 않는다
  {
    ...T(6, 'STOCK_SELL', { action: 'sell', card: card.disney }),
    _sellAssetId: 'a1', _stockName: '월트디즈니', _sellQty: 300, _sellPrice: 30,
    transaction: '월트디즈니 300주 매각 @$30 → +$9,000',
  },
  T(6, 'OPPORTUNITY', {
    dealType: 'SMALL_DEAL', card: card.condo, action: 'buy',
    _buyCost: 5000, _cf: 220, _assetType: '부동산', _assetName: '콘도 방2/욕실1',
    _assetId: 'a2', _loan: 35000, _card: card.condo,
    transaction: '콘도 방2/욕실1 구매 착수금 -$5,000 / CF +$220/월',
  }),
  T(7, 'OPPORTUNITY', {
    dealType: 'SMALL_DEAL', card: card.goodHouse, action: 'pass',
    transaction: '좋은 매물 주택 3/2 패스 — 필요 착수금 $2,000',
  }),
  T(8, 'OPPORTUNITY', {
    dealType: 'SMALL_DEAL', card: card.house, action: 'buy',
    _buyCost: 3000, _cf: 120, _assetType: '부동산', _assetName: '주택 3/2',
    _assetId: 'a3', _loan: 47000, _card: card.house,
    transaction: '주택 3/2 구매 착수금 -$3,000 / CF +$120/월',
  }),
  T(9, 'MARKET', {
    dealType: 'MARKET', card: { sub: '주택 시장 호황', desc: '시장 카드' }, action: 'sell',
    _sellAssetId: 'a2', _sellPrice: 60000, _assetLoan: 40000, _assetCF: 220,
    transaction: '콘도 방2/욕실1 매각 @$60,000 → +$20,000',
  }),
  T(10, 'PAYDAY', { action: 'auto' }),
  T(11, 'CHARITY', { action: 'charity_yes', donated: true, transaction: '기부 — 수입의 10%를 나눔' }),
  T(12, 'PAYDAY', { action: 'auto' }),
  T(13, 'DOODAD', {
    action: 'buy', card: { sub: '가족 외식', amount: 300 }, _amount: 300,
    transaction: '가족 외식 -$300',
  }),
  T(14, 'OPPORTUNITY', {
    dealType: 'BIG_DEAL', card: card.quad, action: 'buy',
    _buyCost: 20000, _cf: 800, _assetType: '부동산', _assetName: '4가구 주택',
    _assetId: 'a4', _loan: 80000, _card: card.quad,
    transaction: '4가구 주택 구매 착수금 -$20,000 / CF +$800/월',
  }),
];

export const assets = [
  { id: 'a3', turn: 8, name: '주택 3/2', type: '부동산', cf: 120, downPay: 3000, loan: 47000, card: card.house },
  { id: 'a4', turn: 14, name: '4가구 주택', type: '부동산', cf: 800, downPay: 20000, loan: 80000, card: card.quad },
];

export const game = {
  playerName: '플레이어',
  job: '교사',
  version: '101',
  turnCount: turnLog.length, // 저장본과 같은 값(16행) — 어댑터가 실제 완료 턴 14로 고쳐야 한다
  date_time: '2026-12-06T22:50:00+09:00',
  cash: 5718,
  totalCF: 920,
  totalExpense: 2100,
  bankLoan: 0,
  babies: 0,
  escaped: false,
  assets,
  turnLog,
};
