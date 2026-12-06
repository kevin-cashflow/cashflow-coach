/**
 * 무료 디브리핑 — '거울' (세계관 바이블 9-2)
 *
 * 판단하지 않고 비추기만 한다.
 *  ① 이번 판에서 가장 결정적이었던 장면 하나 (카드 이름 + 착수금/금액)
 *  ② 그 장면에서 드러난 태도 하나 — 2026-12-06부터 13종 성향(기본 8 + 경고 4 + 스페셜 기업가)의 이름과
 *     그 이름이 나온 실제 게임 로그 근거가 여기에 함께 붙는다
 *  ③ 넘긴 이유와 쓴 이유가 어긋난 지점 (모순)
 *  ④ 스스로 곱씹을 질문 하나 — 성향마다 다른 문에서 나온다
 *
 * 전체를 풀지 않고, 채점하지 않고, 무엇을 하라고 지시하지 않는다.
 * 모임 권유·홍보 문구는 넣지 않는다 (세계관 12장 6항).
 * 처방·부의 6계단·다음 판 과제는 프리미엄의 몫이라 여기서는 쓰지 않는다.
 *
 * 2026-12-06 케빈 님 지시(2차)
 *   - 경고 성향이면 1·2·3문단이 "칭찬 → 경고"로 부딪히지 않게 처음부터 같은 어조로 잇는다.
 *   - `$9K`·`$120K`·`$1.2M` 같은 예전 저장본의 축약 금액을 9·120·1로 읽지 않는다.
 *   - 부동산 라벨은 매매가가 아니라 **착수금**을 붙인다 (`착수금 $9,000짜리 주택 3/2`).
 *   - "사는 사람과 넘기는 사람", "손이 움직였습니다" 같은 번역투·소설체를 일상어로 바꾼다.
 *   - `DEBT_TRAP_DRIFTER`의 이름은 **무리하게 빚내는 도전자**.
 *
 * 순수 함수만 둔다(React·JSX 없음). scripts/test-multillm-badges.mjs가 그대로 불러 쓴다.
 * (다른 모듈을 import하지 않는다 — 테스트가 이 파일 하나를 .mjs로 복사해 쓰기 때문)
 */

// ─── 유틸 ───
/**
 * 금액 문자열 → 숫자. 예전 저장본의 `$9K`·`$120K`·`$1.2M`도 정확히 읽는다.
 *   "$9K" → 9000 · "$120K" → 120000 · "$1.2M" → 1200000 · "-$100" → -100
 * 앞에 붙은 마이너스만 부호로 본다(`지분×3` 같은 표기는 3).
 */
export const parseMoneyValue = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const text = String(v == null ? "" : v).replace(/,/g, "").trim();
  if (!text) return 0;
  const m = text.match(/(-\s*)?\$?\s*(\d+(?:\.\d+)?)\s*([KkMm])?/);
  if (!m) return 0;
  const sign = m[1] ? -1 : 1;
  const unit = String(m[3] || "").toLowerCase();
  const mult = unit === "m" ? 1000000 : unit === "k" ? 1000 : 1;
  return sign * Number(m[2]) * mult;
};

const freeMoney = parseMoneyValue;

const freeCardName = (r) => {
  const raw = String(r?.card?.sub || r?.card?.desc || "")
    .split(/\s+[-–—]\s+|\s*[(\[]/)[0]
    .trim();
  return raw.length > 26 ? `${raw.slice(0, 26)}…` : raw;
};

// 받침에 따라 조사를 고른다 — "주택가" 같은 어색한 문장을 막는다
const freeJosa = (word, withFinal, withoutFinal) => {
  let w = String(word == null ? "" : word).trim();
  while (/[)\]}」』"'”’]$/.test(w)) w = w.slice(0, -1);
  const last = w.slice(-1);
  const code = last.charCodeAt(0);
  let hasFinal;
  if (code >= 0xac00 && code <= 0xd7a3) {
    hasFinal = (code - 0xac00) % 28 !== 0;
  } else if (/[0-9]/.test(last)) {
    hasFinal = ["0", "1", "3", "6", "7", "8"].includes(last);
  } else if (/[a-zA-Z]/.test(last)) {
    hasFinal = ["l", "m", "n", "r", "b", "k", "g", "d", "p", "t", "x", "c", "s", "j", "h"].includes(last.toLowerCase());
  } else {
    hasFinal = false;
  }
  return hasFinal ? withFinal : withoutFinal;
};

const money0 = (n) => `$${Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-US")}`;
const pct = (v) => Math.round((Number(v) || 0) * 100);

/**
 * 카드 → 장면에 붙일 이름.
 *   부동산·사업처럼 `down`(착수금)이 있는 카드는 **착수금**을 붙인다.
 *   (`$9,000짜리 주택`은 매매가로 읽혀서 틀린 말이 된다 → `착수금 $9,000짜리 주택`)
 *   주식처럼 `down`이 없는 카드는 주당 가격을 쓴다.
 */
const freeDealLabel = (r) => {
  const name = freeCardName(r) || "그 물건";
  const hasDownField = r?.card?.down != null && String(r.card.down).trim() !== "";
  const down = freeMoney(r?.card?.down);
  const price = freeMoney(r?.card?.price || r?.card?.cost);
  if (hasDownField && (down > 0 || price > 0)) {
    return `착수금 ${money0(down)}짜리 ${name}`;
  }
  if (price > 0) return `주당 ${money0(price)}짜리 ${name}`;
  return name;
};

// ─── 성향 목소리 (13종) ───────────────────────────────
// 각 성향은 ① 이 판에서 이름이 나온 이유(로그 근거) ② 그 성향의 문에서 나온 질문 하나를 갖는다.
// 문장은 세계관 바이블의 담담한 ~다체. 채점하지 않고, 시키지 않는다.
const buyPassLine = (m) => {
  const buy = m?.buyCount || 0;
  const pass = m?.passCount || 0;
  if (buy > 0 && pass > 0) return `기회 앞에서 산 것은 ${buy}번, 넘긴 것은 ${pass}번입니다.`;
  if (buy > 0) return `기회 앞에서 산 것은 ${buy}번입니다.`;
  if (pass > 0) return `기회 앞에서 넘긴 것은 ${pass}번입니다.`;
  return "";
};

const warnTail = "이 이름은 사람에게 붙는 것이 아니라, 이번 판의 움직임에 붙는 표시입니다.";

export const FREE_PERSONA_VOICE = {
  DILIGENT_SAVER: {
    attitude: (m) => `${buyPassLine(m)} 벌어서 아끼고 모으는 쪽에 오래 서 있었습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🐷 성실한 저축가입니다. 모은 돈은 있었지만, 그 돈이 일한 적은 없습니다.`,
    question: "한 가지만 물어 두겠습니다. 지금 당신 통장에 잠들어 있는 돈은, 마지막으로 언제 일을 했습니까?",
  },
  SAFE_HAVEN_KEEPER: {
    attitude: (m) => `자산은 있습니다. ${buyPassLine(m)} 지키는 쪽에 오래 서 있었습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🏦 안정 중심 자산가입니다. 있는 것을 지키는 일은 잘했습니다. 다만 지키는 것과 키우는 것은 다릅니다.`,
    question: "한 가지만 물어 두겠습니다. 지금 지키고 있는 것 중에서, 키우는 쪽으로 한 번도 넘겨 보지 않은 것은 무엇입니까?",
  },
  OPTIMISTIC_EXPLORER: {
    attitude: (m) => `이것저것 열어 봤습니다. ${buyPassLine(m)} 한 곳에 오래 머물지는 않았습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🧭 여유로운 탐험가입니다. 즐거웠습니다. 그런데 모이지는 않았습니다.`,
    question: "한 가지만 물어 두겠습니다. 요즘 벌여 둔 일 중에서 하나만 남긴다면, 무엇을 남기시겠습니까?",
  },
  SENSITIVE_CHALLENGER: {
    attitude: (m) => `부딪혔습니다. ${buyPassLine(m)} 넘어질 때마다 마음이 상했을 것입니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🌱 성장이 필요한 도전가입니다. 넘어진 횟수보다, 다시 일어난 횟수가 이 판의 기록입니다.`,
    question: "한 가지만 물어 두겠습니다. 넘어진 걸 세는 대신, 다음에 뭘 다르게 할지 하나만 적어 본다면 무엇입니까?",
  },
  ANXIOUS_ACHIEVER: {
    attitude: (m) => {
      const pe = Number(m?.peRatio) || 0;
      const peLine = pe > 0 ? `자산이 데려다주는 돈이 나가는 돈의 ${pe.toFixed(1)}배까지 왔습니다. ` : "";
      return `잘했습니다. ${peLine}그런데 편히 쉬지는 못했습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🛡️ 신중한 성취자입니다. 잘하고 있어도 잃을까 봐 계산기가 멈추지 않았습니다.`;
    },
    question: "한 가지만 물어 두겠습니다. 지금 가진 것으로 이미 충분한데도, 아직 모자라다고 느끼는 것은 무엇입니까?",
  },
  MASTER_ARCHITECT: {
    attitude: (m) => `구조를 짰습니다. ${buyPassLine(m)} 판이 흔들려도 손은 흔들리지 않았습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 👑 완성형 설계자입니다. 잘 짠 구조는 오래 갑니다. 다만 판이 바뀌면 늦습니다.`,
    question: "한 가지만 물어 두겠습니다. 잘 짜 둔 그 구조에서, 마지막으로 다시 계산해 본 칸은 언제였습니까?",
  },
  STRATEGIC_BUILDER: {
    attitude: (m) => {
      const big = m?.bigBetCount || 0;
      const bigLine = big > 0 ? `한 번에 $40,000이 넘는 자산을 ${big}건 샀습니다. ` : "";
      return `계산하고 크게 걸었습니다. ${bigLine}이 판의 당신에게는 이름이 하나 붙습니다. 🚀 전략적 레버리지 전문가입니다. 성공하면 멀리 갑니다. 위험은 통제 밖에 있을 때 옵니다.`;
    },
    question: "한 가지만 물어 두겠습니다. 당신이 통제하는 것과 시장이 정하는 것, 지금 그 경계는 어디입니까?",
  },
  ACTIVE_RISK_TAKER: {
    attitude: (m) => `일단 사고 나중에 생각했습니다. ${buyPassLine(m)} 이 판의 당신에게는 이름이 하나 붙습니다. 🔥 열정적인 행동파입니다. 속도는 무기가 됩니다. 속도만 있으면 구멍이 됩니다.`,
    question: "한 가지만 물어 두겠습니다. 속도가 무기가 된 순간과, 속도만 남은 순간을 가른 것은 무엇이었습니까?",
  },
  PARALYZED_OBSERVER: {
    attitude: (m) => {
      const missed = m?.missedGoodDealCount || 0;
      return `현금은 있었습니다. 그런데 '꼭 사시오' 기회를 ${missed}번 넘겼습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🧊 현금만 쥐고 망설이는 관망자입니다. 돈이 없어서가 아니었습니다. 결정을 미뤘습니다. ${warnTail}`;
    },
    question: "한 가지만 물어 두겠습니다. 넘긴 문 앞에서, 그때 이유를 한 줄로 적어 두었다면 무엇이라고 적혀 있었을까요?",
  },
  IMPULSIVE_TRADER: {
    attitude: (m) => {
      const n = m?.impulsiveTradeCount || 0;
      return `산 지 얼마 되지 않아 다시 팔았습니다. 그런 결정이 ${n}번이었습니다. 이 판의 당신에게는 이름이 하나 붙습니다. 🎰 기준 없이 흔들리는 단타 추격자입니다. 근거는 카드가 아니라 분위기였습니다. ${warnTail}`;
    },
    question: "한 가지만 물어 두겠습니다. 매도 버튼을 누르기 전에, 미리 정해 둔 숫자가 있었습니까?",
  },
  DEBT_TRAP_DRIFTER: {
    attitude: (m) => {
      const n = m?.badDebtCount || 0;
      const order = m?.inefficientDebtOrderCount || 0;
      const debtLine = n > 0
        ? `지출과 위기가 올 때마다 빚을 또 냈습니다. 그렇게 늘어난 빚이 ${n}건입니다. `
        : "";
      const orderLine = order > 0
        ? "저금리 빚을 갚은 뒤에 다시 고금리 빚을 연 순서도 있었습니다. "
        : "";
      const lead = debtLine || orderLine || "빚을 키운 쪽으로 기울었습니다. ";
      const tail = debtLine && orderLine ? orderLine : "";
      return `${lead}${tail}이 판의 당신에게는 이름이 하나 붙습니다. 💸 무리하게 빚내는 도전자입니다. 빚은 나쁜 말이 아닙니다. 방향이 없는 빚이 나쁜 말입니다. ${warnTail}`;
    },
    question: "한 가지만 물어 두겠습니다. 지금 당신의 빚은, 매달 얼마를 데려다주고 있습니까?",
  },
  CASHFLOW_BLIND_BUYER: {
    attitude: (m) => {
      const share = pct(m?.zeroCashflowRatio);
      const cf = Number(m?.avgCashflowPerBuy) || 0;
      const cfLine = cf > 0
        ? `산 것 한 건이 데려다주는 돈은 평균 ${money0(cf)}이었습니다. `
        : "산 것들이 데려다주는 돈은 거의 없었습니다. ";
      return `샀습니다. 그런데 산 것 중 ${share}%가 매달 데려다주는 돈이 0이었습니다. ${cfLine}이 판의 당신에게는 이름이 하나 붙습니다. 🫧 현금흐름 없는 거품 투자자입니다. 시세차익은 한 번이고, 흐름은 매달입니다. ${warnTail}`;
    },
    question: "한 가지만 물어 두겠습니다. 가진 자산 하나를 골라, 이번 달에 얼마를 데려다줬는지 말해 보시겠습니까?",
  },
  ENTREPRENEUR: {
    attitude: (m) => {
      const rights = m?.bigDealRightsSaleCount || 0;
      const others = m?.otherTurnBuyCount || 0;
      const flips = m?.bigDealFlipCount || 0;
      const moves = rights + others + flips;
      const parts = [];
      if (rights > 0) parts.push("빅딜을 먼저 팔았습니다");
      if (others > 0) parts.push("남의 턴에 기회를 사들였습니다");
      if (flips > 0) parts.push("사서 되팔았습니다");
      const what = parts.length ? parts.join(", ") : "기회를 직접 만들었습니다";
      return `기다리지 않았습니다. ${what}. 그렇게 카드 밖에서 만든 움직임이 ${moves}번입니다. 이 판의 당신에게는 이름이 하나 붙습니다. 💼 기업가입니다. 열세 갈래 밖에 있는 스페셜이고, 시드가 작아도 판이 넓어지는 쪽으로 움직인 사람입니다.`;
    },
    question: "한 가지만 물어 두겠습니다. 지금 당신 손에서, 사서 기다릴 것과 먼저 팔아 현금으로 바꿀 것을 가른다면 어느 쪽입니까?",
  },
};

/**
 * 성향 인사이트(diagnoseAndGenerate 결과) → 무료 디브리핑에 넣을 두 문장
 * 진단이 없거나 모르는 성향이면 null.
 */
export function freePersonaVoice(persona) {
  const key = persona?.personaInfo?.key || persona?.persona;
  const voice = key ? FREE_PERSONA_VOICE[key] : null;
  if (!voice) return null;
  const m = persona?.metrics || {};
  try {
    return {
      key,
      name: persona?.personaInfo?.name || "",
      icon: persona?.personaInfo?.icon || "",
      isWarning: !!persona?.personaInfo?.isWarning,
      attitude: voice.attitude(m),
      question: voice.question,
    };
  } catch (e) {
    return null;
  }
}

/**
 * 무료 디브리핑 본문 (4문단)
 * @param {Array} results 게임 결과 행 (디브리핑 프롬프트용 변환본)
 * @param {number} turns 총 턴 수
 * @param {Object|null} persona diagnoseAndGenerate() 결과 (선택)
 */
export function generateFreeFeedback(results, turns, persona = null) {
  const rows = Array.isArray(results) ? results : [];
  const actionOf = (r) => String(r?.card?._action || r?.action || "").toLowerCase();
  const isDeal = (r) => !!r?.card && /DEAL|Capital Gain|CashFlow/i.test(String(r?.dealType || ""));
  const isDoodad = (r) => String(r?.dealType || "") === "DOODAD" || r?.cell?.type === "DOODAD";
  const cfOf = (r) => freeMoney(r?.card?.cf);

  const deals = rows.filter(isDeal);
  const bought = deals.filter((r) => actionOf(r) === "buy" || r.bought === true);
  const passed = deals.filter((r) => (actionOf(r) === "pass" || actionOf(r) === "na" || actionOf(r) === "") && r.bought !== true);
  const doodads = rows.filter(isDoodad);
  const doodadTotal = doodads.reduce((sum, r) => sum + Math.abs(freeMoney(r?.card?.amount ?? r?.card?.cost ?? r?.card?.price)), 0);
  const biggestDoodad = doodads
    .slice()
    .sort((a, b) => Math.abs(freeMoney(b?.card?.amount ?? b?.card?.cost ?? b?.card?.price)) - Math.abs(freeMoney(a?.card?.amount ?? a?.card?.cost ?? a?.card?.price)))[0];
  const biggestDoodadGap = biggestDoodad
    ? Math.abs(freeMoney(biggestDoodad?.card?.amount ?? biggestDoodad?.card?.cost ?? biggestDoodad?.card?.price))
    : 0;

  // 성향 목소리 — 있으면 태도·질문 문단의 중심이 된다
  const voice = freePersonaVoice(persona);
  // 경고 성향이면 1·2·3문단을 처음부터 같은 어조로 잇는다 (칭찬 → 경고 충돌 방지)
  const warn = !!voice?.isWarning;

  // ① 가장 결정적인 장면 — 현금흐름이 붙은 문을 넘겼다면 그 문이 먼저다
  const passedGood = passed.filter((r) => cfOf(r) > 0).sort((a, b) => cfOf(b) - cfOf(a))[0];
  const boughtGood = bought.filter((r) => cfOf(r) > 0).sort((a, b) => cfOf(b) - cfOf(a))[0];

  const askTail = warn ? " 습관은 기록이지, 운명이 아닙니다." : "";

  if (!passedGood && !boughtGood && !biggestDoodad) {
    const scene = "이 판에는 손에 잡히는 장면이 남아 있지 않습니다. 카드를 받고도 계산기 앞에서 오래 머물렀다면, 그것도 하나의 장면입니다.";
    const attitude = voice
      ? `사람은 결론이 없을 때 가장 오래 생각합니다. 그 시간이 아깝지는 않았습니다. 다만 그 시간이 어디로 갔는지는 남습니다. ${voice.attitude}`
      : "사람은 결론이 없을 때 가장 오래 생각합니다. 그 시간이 아깝지는 않았습니다. 다만 그 시간이 어디로 갔는지는 남습니다.";
    const habit = warn
      ? "기회는 왔고, 결정은 남지 않았습니다. 이 판에서 가장 비싼 것은 아무것도 사지 않은 시간이었습니다."
      : "기회는 왔고, 결정은 남지 않았습니다. 다음 판에서 이 문 앞에 다시 서면 그때 무엇을 볼지가 달라질 수 있습니다.";
    const question = voice
      ? voice.question
      : "한 가지만 물어 두겠습니다. 지금 당신 삶에서, 결정을 미루고 있는 일은 무엇입니까?";
    return [scene, attitude, habit, question].join("\n\n");
  }

  let scene, attitude, mirror, question;

  if (passedGood) {
    const label = freeDealLabel(passedGood);
    scene = `처음 ${label}${freeJosa(label, "이", "가")} 눈앞에 왔을 때, 당신은 계산기를 두드리다 넘겼습니다. 그때 왜 멈췄는지가 이 판의 답입니다.`;
    attitude = "그때 망설인 건 그 물건이 아니라, 내가 이걸 감당할 수 있는 사람인지에 대한 두려움이었을 겁니다. 사람은 자기 능력보다 자기 이미지를 먼저 계산합니다.";
    mirror = biggestDoodad && biggestDoodadGap > 0
      ? `그 사이 ${freeCardName(biggestDoodad) || "다른 지출"}로 ${money0(biggestDoodadGap)}${freeJosa(String(Math.round(biggestDoodadGap)), "이", "가")} 나갔습니다. 넘긴 이유와 쓴 이유가 서로 다릅니다. 돈이 없어서 못 산 게 아니라는 뜻입니다.`
      : "넘길 때 필요한 돈은 그 문 앞에 적혀 있었습니다. 그 돈이 없어서였는지, 아까워서였는지 — 그 둘은 다릅니다.";
    question = "한 가지만 물어 두겠습니다. 지금 당신 통장에서, 당신이 넘긴 그 문과 가장 비슷한 문은 무엇입니까?";
  } else if (boughtGood) {
    const label = freeDealLabel(boughtGood);
    scene = warn
      ? `${label}${freeJosa(label, "이", "가")} 눈앞에 왔을 때, 당신은 계산하고 샀습니다. 그 뒤로 이 판의 흐름이 달라졌습니다.`
      : `${label}${freeJosa(label, "이", "가")} 눈앞에 왔을 때, 당신은 계산하고 샀습니다. 이 판에서 돈이 된 장면은 그 결정 하나입니다.`;
    attitude = warn
      ? "산 것 자체는 판단이었습니다. 다만 사고 난 뒤에 무엇이 남았는지가 더 중요합니다. 자산이 데려다주는 돈보다, 그 돈을 데려가 버리는 것이 크면 사는 순간에도 통장은 줄어듭니다."
      : "기회를 잡는 사람과 놓치는 사람의 차이는 용기가 아니라, 그 순간 무엇을 보느냐입니다. 당신은 그때 숫자보다 그 자산이 매달 데려다줄 돈을 먼저 봤습니다.";
    mirror = warn
      ? "그 선택 하나가 이 판의 방향을 정했습니다. 나머지 시간에 그 방향을 지킨 것인지, 흐트러뜨린 것인지가 다음 질문입니다."
      : passed.length > 0
        ? `그 뒤로도 문은 여러 번 왔습니다. 그중 ${["", "한", "두", "세", "네"][passed.length] || passed.length} 번은 계산만 하다 닫혔습니다. 산 사람도, 넘긴 사람도 같은 당신입니다.`
        : "산 뒤에도 계산은 계속됐습니다. 그 계산이 이 판에서 당신을 지켜 준 것입니다.";
    question = warn
      ? "한 가지만 물어 두겠습니다. 그때 산 것 하나가, 지금도 매달 당신 통장에 돈을 넣고 있습니까?"
      : "한 가지만 물어 두겠습니다. 지금 당신 삶에서, 그때처럼 계산기를 두드리게 만드는 문은 무엇입니까?";
  } else {
    const name = freeCardName(biggestDoodad) || "갖고 싶은 것";
    scene = `이 판에서 가장 큰 지출은 ${name}${freeJosa(name, "이었습니다", "였습니다")}. ${money0(doodadTotal)}${freeJosa(String(Math.round(doodadTotal)), "이 그렇게 나갔습니다.", "가 그렇게 나갔습니다.")}`;
    attitude = "돈이 나가는 방식은 두 가지입니다. 계산이 필요한 쪽과 계산이 필요 없는 쪽. 사람은 피곤하면 계산을 피합니다.";
    mirror = warn
      ? "기회는 판의 절반이었습니다. 그런데 손에 남은 것은 기회가 아니었습니다."
      : "기회는 판의 절반이었습니다. 그런데 손에 남은 것은 기회가 아니었습니다. 다음 판에서 같은 카드가 오면, 그때는 계산기를 먼저 꺼내 보시면 됩니다.";
    question = "한 가지만 물어 두겠습니다. 지금 당신 통장에서, 계산 없이 나가고 있는 돈은 무엇입니까?";
  }

  // ② 태도 문단 뒤에 성향의 이름과 근거를 붙인다 (문단 수는 그대로 4개)
  if (voice) attitude = `${attitude} ${voice.attitude}`;

  // ③ 경고 성향이면 모순 문단 끝에 "낙인이 아니다"라는 한 문장을 붙인다
  if (warn) mirror = `${mirror}${askTail}`;

  // ④ 질문 문단은 그 성향의 문에서 나온 질문으로 바꾼다
  if (voice) question = voice.question;

  return [scene, attitude, mirror, question].join("\n\n");
}
