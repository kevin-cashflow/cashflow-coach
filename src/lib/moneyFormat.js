/**
 * moneyFormat.js — 금액 표기 통일 (2026-12-06 케빈 님 지시)
 *
 * "100k 처럼 줄이지말고 전체 금액을 적어줘"
 *   → 화면·PDF·AI 디브리핑 어디에도 `$100K`, `$1.2M` 같은 축약 표기를 남기지 않는다.
 *     금액은 `$100,000`처럼 쉼표를 넣은 전체 숫자로 쓴다.
 *
 * 순수 함수만 둔다(React·JSX 없음).
 */

/** 숫자 → `$100,000` / `−$100,000` (쉼표 포함 전체 금액). 반올림한 정수로 쓴다. */
export const fmtMoneyFull = (n) => {
  const v = Number(n) || 0;
  const abs = Math.abs(Math.round(v));
  return `${v < 0 ? "−" : ""}$${abs.toLocaleString("en-US")}`;
};

/**
 * 문자열 안의 축약 금액을 전체 금액으로 펼친다.
 *   `$1.2M` → `$1,200,000`, `$100K`·`$100k` → `$100,000`
 * 이미 전체 금액인 `$100,000`은 건드리지 않는다.
 * `$`가 앞에 붙은 금액만 바꾼다(예: 주식 수량 `100K` 같은 표기를 잘못 건드리지 않기 위해).
 */
export function expandMoneyAbbreviations(text) {
  if (typeof text !== "string" || !text) return text;
  return text.replace(/\$\s?([\d,]+(?:\.\d+)?)\s?([MmKk])(?![A-Za-z0-9])/g, (full, num, unit) => {
    const value = parseFloat(String(num).replace(/,/g, ""));
    if (!Number.isFinite(value)) return full;
    const mult = unit.toLowerCase() === "m" ? 1000000 : 1000;
    return `$${Math.round(value * mult).toLocaleString("en-US")}`;
  });
}
