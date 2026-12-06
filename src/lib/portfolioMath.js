/**
 * portfolioMath.js — 한 판의 자산·부채·현금흐름·턴 수를 한곳에서 센다.
 *
 * 왜 필요한가 (2026-12-06)
 *  - 자산 저장 형태가 두 가지다.
 *      · 진행 화면/엔진(gameStateEngine): [{ name, type, cf, shares, price, downPay, loan, card }]
 *      · 예전 저장본·샘플: { realEstate: [...], business: [...], stocks: [...] }
 *  - 이 차이를 모르고 Object.values(assets).reduce(...)로 세면 배열 저장본이 0이 된다.
 *    그 결과 스토리북 PDF 3쪽 "자산이 버는 돈 $0", 5쪽 "+$0/월", 13쪽 부동산 누락이 났다.
 *  - 부채도 bankLoan만 세면 자산에 붙은 모기지(예: 4가구 주택 대출 $80,000)가 빠져,
 *    사실 블록이 "부채 $0"이 되고 이야기가 "빚이 없습니다"라고 쓰게 된다.
 *
 * 순수 함수만 둔다(React 없음). PDF 어댑터·스토리 사실 계산기·6계단 스냅샷이 함께 쓴다.
 */

import { parseMoneyValue } from "./freeDebrief";

const isStock = (a) =>
  /주식|stock/i.test(String(a?.type || "")) ||
  (!!a?.shares && Number(a.shares) > 0 && !isNaN(Number(a?.price)));

/** 숫자로 안전하게 (문자열 "$120,000"도 읽는다) */
export const num = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const parsed = Number(v);
  if (Number.isFinite(parsed)) return parsed;
  return parseMoneyValue(v);
};

/** 자산 저장본을 평평한 배열로 — 배열이든 { realEstate, business, stocks } 묶음이든 */
export function normalizeAssetList(assets) {
  if (!assets) return [];
  if (Array.isArray(assets)) return assets.filter(Boolean);
  if (typeof assets !== "object") return [];
  return Object.values(assets)
    .flatMap((list) => (Array.isArray(list) ? list : [list]))
    .filter(Boolean);
}

/**
 * 자산 하나의 시장가치.
 *  1) value가 있으면 그 값 (예전 저장본)
 *  2) 주식이면 주당 가격 × 주식 수
 *  3) 부동산·사업이면 카드의 매매가(price). 카드가 없으면 착수금 + 대출
 */
export function assetMarketValue(asset) {
  if (!asset) return 0;
  const explicit = num(asset.value);
  if (explicit > 0) return explicit;

  if (isStock(asset)) {
    const shares = num(asset.shares);
    const unit = num(asset.price) || num(asset.card?.price);
    if (shares > 0 && unit > 0) return unit * shares;
  }

  const cardPrice = num(asset.card?.price ?? asset.card?.cost);
  if (cardPrice > 0) return cardPrice;

  const down = num(asset.downPay) || num(asset.card?.down) || num(asset.cost);
  const loan = num(asset.loan);
  return down + loan;
}

/** 자산에 붙은 대출(모기지) */
export function assetLoanAmount(asset) {
  if (!asset) return 0;
  return num(asset.loan) || num(asset.card?.loan) || 0;
}

export const sumAssetValue = (assets) =>
  normalizeAssetList(assets).reduce((sum, a) => sum + assetMarketValue(a), 0);

export const sumAssetCF = (assets) =>
  normalizeAssetList(assets).reduce((sum, a) => sum + num(a.cf), 0);

export const sumAssetDebt = (assets) =>
  normalizeAssetList(assets).reduce((sum, a) => sum + assetLoanAmount(a), 0);

/**
 * 게임의 진짜 턴(주사위를 굴린 턴)만 센다.
 * 보조 행위(PAYDAY_PASS, STOCK_SELL, EXT_SELL, EXTRA_*, DEBT_REPAY)는 턴이 아니다.
 * 저장본의 turnCount는 turnLog.length라서 보조 행위가 섞이면 15턴처럼 하나 더 세진다.
 */
const MAIN_TURN_TYPES = new Set([
  "OPPORTUNITY",
  "MARKET",
  "DOODAD",
  "PAYDAY",
  "CHARITY",
  "BABY",
  "DOWNSIZED",
  "DOWNSIZED_REST",
]);

export function normalizeTurnLog(turnLog, results = null) {
  const raw = Array.isArray(turnLog) && turnLog.length > 0
    ? turnLog
    : Array.isArray(results)
      ? results.map((r) => ({
          turn: r.turn,
          cellType: r.cell?.type || r.cellType,
          dealType: r.dealType,
          card: r.card || null,
          action: r.card?._action || r.action,
          shares: r.card?._shares || r.shares,
          time: r.time ?? r.decisionSec ?? null,
          transaction: r.transaction,
        }))
      : [];

  return raw.map((t, i) => ({
    ...t,
    turn: Number(t.turn) || i + 1,
    cellType: t.cellType || t.cell?.type || "",
    dealType: t.dealType || "",
    card: t.card || null,
    action: t.card?._action || t.action || "",
    time: t.time ?? t.decisionSec ?? null,
  }));
}

export function countCompletedTurns(turnLog) {
  const turns = normalizeTurnLog(turnLog)
    .filter((t) => MAIN_TURN_TYPES.has(String(t.cellType)))
    .map((t) => Number(t.turn))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (turns.length === 0) return 0;
  // 번호가 비어도(삭제 후 재입력) 실제로 남은 턴 수를 센다
  return new Set(turns).size;
}

/**
 * 시뮬레이션 턴 수 입력칸 — 타이핑 중에는 숫자만 남기고, 확정할 때만 1~100으로 맞춘다.
 *   onChange에서 바로 1~100으로 밀면, 기존 값 뒤에 "14"를 처서 "2014"가 된 순간
 *   100으로 튄다 (2026-12-06 라이브 확인).
 */
export const sanitizeTurnDraft = (raw) => String(raw ?? "").replace(/[^0-9]/g, "").slice(0, 3);

export const normalizeTurnInput = (raw, fallback = 20) => {
  const n = parseInt(sanitizeTurnDraft(raw), 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(100, n));
};

/** 카드 이름 — sub(짧은 이름) 우선 */
export const cardNameOf = (card) => {
  const raw = String(card?.sub || card?.desc || "").split(/\s+[-–—]\s+|\s*[(\[]/)[0].trim();
  return raw.length > 28 ? `${raw.slice(0, 28)}…` : raw;
};

/** 카드의 착수금(부동산·사업) 또는 주당 가격(주식) */
export const cardNeedCash = (card) => {
  if (!card) return 0;
  const down = num(card.down);
  if (down > 0) return down;
  return num(card.price);
};

/** 사람이 읽는 한 줄 — 저장본의 transaction이 있으면 그것을 쓴다 */
export function describeTurn(t) {
  const raw = String(t?.transaction || "").trim();
  if (raw) return raw;

  const card = t?.card || {};
  const name = cardNameOf(card) || String(t?.cellType || "카드");
  const action = String(t?.action || "").toLowerCase();
  const down = num(card.down);
  const price = num(card.price);
  const cf = num(card.cf);
  const shares = num(t?.shares);

  if (action === "buy") {
    if (shares > 0) {
      return `${name} ${shares.toLocaleString("en-US")}주 매수 — $${num(price * shares).toLocaleString("en-US")}`;
    }
    const bits = [`${name} 매수`];
    if (down > 0) bits.push(`착수금 $${down.toLocaleString("en-US")}`);
    if (cf !== 0) bits.push(`월 ${cf > 0 ? "+" : "−"}$${Math.abs(cf).toLocaleString("en-US")}`);
    return bits.join(" · ");
  }
  if (action === "sell") {
    return `${name} 매도${price > 0 ? ` — $${price.toLocaleString("en-US")}` : ""}`;
  }
  if (action === "pass") {
    return `${name} 패스${down > 0 ? ` — 필요 착수금 $${down.toLocaleString("en-US")}` : ""}`;
  }
  if (action === "rights") {
    return `${name} 권리 판매`;
  }
  if (String(t?.cellType) === "DOODAD") {
    const amount = num(t?._amount) || num(card.amount) || num(card.cost);
    return `${name}${amount > 0 ? ` — $${amount.toLocaleString("en-US")} 지출` : ""}`;
  }
  if (String(t?.cellType) === "BABY") return "아이가 태어남 — 고정지출 증가";
  if (String(t?.cellType) === "CHARITY") {
    return t?.donated === false ? "기부 — 하지 않음" : "기부 — 수입의 10%를 나눔";
  }
  if (String(t?.cellType) === "DOWNSIZED") return "다운사이즈 — 자산 정리";
  if (String(t?.cellType) === "MARKET") return name;
  return name;
}
