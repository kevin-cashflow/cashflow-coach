/**
 * ═══════════════════════════════════════════════════════════════
 * 🃏 카드 본문 / 정보칸 분리 유틸
 * ═══════════════════════════════════════════════════════════════
 *
 * 실제 보드게임 카드처럼
 *   - 본문(desc) : 스토리 설명만
 *   - 점선 아래 정보칸(cardFieldsFor) : 주당 가격 · 시장 거래가 · 배당금
 * 으로 나눠 보여주기 위한 순수 함수 모음.
 *
 * 카드 원본 데이터(desc)는 그대로 두고, 화면에 그릴 때만
 * "시장 거래가 $5~$30. 배당금 없음. ROI 0%." 같은 문구를 걷어낸다.
 * (desc는 매도·시세 계산 등 게임 로직의 원본 소스라서 건드리지 않는다)
 */

// ── 주식 카드 판별 (기회 카드 중 종목 카드) ──
export const RE_STOCK = /주식|테슬라|디즈니|머크|모더나|애플|MRNA|AAPL/i;
export const RE_NOT_STOCK = /부동산|주택|콘도|아파트|땅/;

export function isStockCard(card) {
  if (!card) return false;
  const s = (card.sub || "") + (card.desc || "");
  return RE_STOCK.test(s) && !RE_NOT_STOCK.test(s);
}

// ── 무상증자 / 감자 카드 (특수 안내 문장은 본문에 그대로 둔다) ──
export function isStockSplitCard(card) {
  if (!card) return false;
  return /무상증자|감자/.test(`${card.special || ""}${card.desc || ""}`);
}

// ── 본문에서 정보칸으로 내릴 문구 추출 ──
// "시장 거래가 $5~$30" / "시장가 $45,000~$65,000" / "배당금 없음" / "배당금 $1"
const RE_MARKET = /시장\s*(?:거래가|가격|가)\s*(\$[0-9,]+\s*(?:[~∼-]\s*\$[0-9,]+\s*)?)/;
const RE_DIVIDEND = /배당금\s*(없음|\$[0-9,]+)/;

export function stockMetaFromText(text) {
  const t = String(text || "");
  const market = t.match(RE_MARKET);
  const dividend = t.match(RE_DIVIDEND);
  return {
    market: market ? market[1].replace(/\s*[~∼-]\s*/, "~").trim() : null,
    dividend: dividend ? dividend[1].trim() : null,
  };
}

// ── 본문에서 걷어낼 문구 (주식 카드 전용) ──
// 문장 단위로 끊어서 지우고, 앞뒤 공백·마침표가 겹치지 않게 정리한다.
const STOCK_META_SENTENCES = [
  /시장\s*(?:거래가|가격|가)\s*\$[0-9,]+\s*(?:[~∼-]\s*\$[0-9,]+\s*)?\.?/g,
  /배당금\s*(?:없음|\$[0-9,]+)\.?/g,
  /ROI\s*[0-9.]+\s*%\.?/g,
];

/**
 * 화면에 그릴 본문 텍스트.
 * 주식 카드면 시장 거래가·배당금·ROI 문구를 걷어내고 스토리만 남긴다.
 * 주식이 아니거나 무상증자·감자 카드면 원문 그대로 (다른 정보 문장을 건드리지 않는다).
 */
export function storyOnlyText(card) {
  const desc = String((card && card.desc) || "");
  if (!desc) return "";
  if (!isStockCard(card) || isStockSplitCard(card)) return desc;

  let out = desc;
  for (const re of STOCK_META_SENTENCES) out = out.replace(re, " ");

  // 남은 공백·군더더기 마침표 정리
  out = out
    .replace(/\s+/g, " ")
    .replace(/\s+([.?!,])/g, "$1")
    .replace(/([.?!])\s*(?:[.?!]\s*)+/g, "$1")
    .replace(/^[\s.·]+/, "")
    .trim();

  // 지우다가 문장이 통째로 사라졌다면(예: 특수 카드) 원문을 그대로 쓴다
  return out || desc;
}
