#!/usr/bin/env node
/**
 * test-multillm-badges.mjs — 2026-12-06 배포 전 단위 테스트
 *
 *  ① 2단 파이프라인 분기(무료/상세/프리미엄)와 프롬프트 조립
 *  ② 13종 성향(기본 8 + 경고 4 + 스페셜 기업가) 메타·배지·지도 바운더리
 *     — 2026-12-06 케빈 님 B안: 기본 8종 + 경고 4종. 경고 4종은 지도 칸을 늘리지 않고
 *       가까운 바운더리 안에 찍힌다(8칸 면적 10000 그대로). 12종 전부 배지와 지도 축이 일치.
 *     — 같은 날 저녁 추가: 스페셜 💼 기업가(13번째). 지도 칸은 늘리지 않고 금빛 별 링.
 *  ③ 13종 성향별 실제 게임 로그 시나리오가 각 기대 성향으로 분기되는지
 *  ④ 두 경계 쌍(저축가 vs 관망자 / 도전가 vs 경고 3종)이 서로 다른 결과로 갈리는지
 *  ⑤ 케빈 님 추가 지시 3케이스 — 여유 있는 레버리지 vs 무리한 빚,
 *     저금리 상환 후 고금리 대출, 주식 1,000주 풀매수
 *  ⑥ 2026-12-06 2차 지시 — 시장 온도 · 남의 턴 기회 인수 · 출생 · 기부 가중치 ·
 *     스페셜 기업가(13번째)
 *
 * Next.js/JSX 없이 돌도록, 프롬프트·순수 모듈만 .tmp/ 에 .mjs 사본을 만들어 가져온다.
 * 실행: node scripts/test-multillm-badges.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const TMP = path.join(ROOT, ".tmp");
fs.mkdirSync(TMP, { recursive: true });

let pass = 0;
const failures = [];
function check(label, cond, detail = "") {
  if (cond) {
    pass += 1;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function loadAsModule(srcRel, outName, transform = (s) => s) {
  const src = fs.readFileSync(path.join(ROOT, srcRel), "utf8");
  const out = path.join(TMP, outName);
  fs.writeFileSync(out, transform(src), "utf8");
  return import(pathToFileURL(out).href);
}

/* ────────────────────────────────────────────────
   0) 모듈 로드
   ──────────────────────────────────────────────── */
const pipeline = await loadAsModule("src/lib/feedbackPipeline.js", "feedbackPipeline.mjs");
const providers = await loadAsModule("src/lib/llmProviders.js", "llmProviders.mjs");
const prompts = await loadAsModule("src/lib/debriefPrompts.js", "debriefPrompts.mjs");
// jobFinance 는 직업표(월급·자녀 양육비)를 쓰이므로 스텁 대신 실제 모듈을 같이 옮긴다.
await loadAsModule("src/lib/jobFinance.js", "jobFinance.mjs");
const personas = await loadAsModule(
  "src/components/pdf/personaDiagnosis.js",
  "personaDiagnosis.mjs",
  (s) =>
    s.replace(
      /import \{[^}]*\} from "@\/lib\/jobFinance";/,
      'import { estimateSalary, estimateTotalExpense, findJob } from "./jobFinance.mjs";'
    )
);
const personaImages = await loadAsModule("src/components/pdf/personaImages.js", "personaImages.mjs");

/* ────────────────────────────────────────────────
   ① 2단 파이프라인 분기
   ──────────────────────────────────────────────── */
console.log("\n[1] 2단 파이프라인 분기 (무료/상세/프리미엄)");

const free = pipeline.buildFreePipeline({});
check("무료 1단계 = openai / gpt-6-luna", free.stage1.provider === "openai" && free.stage1.model === "gpt-6-luna", JSON.stringify(free.stage1));
check("무료 폴백 = anthropic / Sonnet", free.fallback.provider === "anthropic" && free.fallback.model.includes("sonnet"), JSON.stringify(free.fallback));

const detail = pipeline.buildPaidPipeline(1, {});
check("상세 1단계 = gpt-6.2-sol 분석", detail.stage1.provider === "openai" && detail.stage1.model === "gpt-6.2-sol", JSON.stringify(detail.stage1));
check("상세 2단계 = Claude Sonnet 집필", detail.stage2.provider === "anthropic" && detail.stage2.model.includes("sonnet"), JSON.stringify(detail.stage2));
check("상세 1단계 토큰 = 1800", detail.stage1.maxTokens === 1800, String(detail.stage1.maxTokens));
check("상세는 2단계만으로도 쓸 수 있음(폴백 허용)", detail.fallback.stage2Only === true);

const premium = pipeline.buildPaidPipeline(2, {});
check("프리미엄 1단계 = gpt-6.2-sol 정밀 분석", premium.stage1.provider === "openai" && premium.stage1.model === "gpt-6.2-sol");
check("프리미엄 2단계 = Claude Opus 집필", premium.stage2.provider === "anthropic" && premium.stage2.model.includes("opus"), JSON.stringify(premium.stage2));
check("프리미엄 1단계 토큰 = 2800", premium.stage1.maxTokens === 2800, String(premium.stage1.maxTokens));
check("알 수 없는 tier는 프리미엄으로 정규화", pipeline.buildPaidPipeline("x", {}).tier === 2 && pipeline.buildPaidPipeline(undefined, {}).tier === 2);

const custom = pipeline.buildPaidPipeline(2, { analysis: "gpt-test-a", sonnet: "claude-test-s", opus: "claude-test-o" });
check("모델은 환경변수 값으로 교체 가능", custom.stage1.model === "gpt-test-a" && custom.stage2.model === "claude-test-o");
check("상세도 같은 오버라이드 규칙(Sonnet)", pipeline.buildPaidPipeline(1, { sonnet: "claude-test-s" }).stage2.model === "claude-test-s");

check("401은 Claude 폴백하지 않음(로그인 안내)", pipeline.canFallbackToClaude(401) === false);
check("503/400/500은 Claude 폴백", [503, 400, 500, 429].every((s) => pipeline.canFallbackToClaude(s)));
check("503 = OpenAI 키 없음", pipeline.isOpenAiKeyMissing(503, "") === true);
check("code OPENAI_KEY_MISSING = 키 없음", pipeline.isOpenAiKeyMissing(400, "OPENAI_KEY_MISSING") === true);
check("일반 500은 키 없음이 아님", pipeline.isOpenAiKeyMissing(500, "X") === false);

/* ────────────────────────────────────────────────
   ② 제공자 헬퍼 (서버 라우트가 쓰는 순수 함수)
   ──────────────────────────────────────────────── */
console.log("\n[2] 제공자 헬퍼 (OpenAI ↔ Anthropic 모양)");

const allowed = providers.allowedOpenAiModels({ NEXT_PUBLIC_OPENAI_ANALYSIS_MODEL: "gpt-x-sol" });
check("기본 모델 허용 목록", allowed.has("gpt-6-luna") && allowed.has("gpt-6.2-sol"));
check("환경변수 모델도 허용", allowed.has("gpt-x-sol"));
check("허용 목록에 없는 모델 거부", allowed.has("gpt-9-nope") === false);

const msgs = providers.toOpenAiMessages({
  system: "SYS",
  messages: [
    { role: "user", content: "hello" },
    { role: "assistant", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] },
  ],
});
check("system이 첫 메시지", msgs[0].role === "system" && msgs[0].content === "SYS");
check("text 블록은 이어 붙임", msgs[2].content === "a\nb", JSON.stringify(msgs[2]));

const payload = providers.buildOpenAiPayload({ model: "gpt-6.2-sol", maxTokens: 1234, system: "S", messages: [{ role: "user", content: "u" }] });
check("payload는 max_completion_tokens 사용", payload.max_completion_tokens === 1234 && payload.max_tokens === undefined);
check("payload 모델·메시지", payload.model === "gpt-6.2-sol" && payload.messages.length === 2);

const normalized = providers.normalizeOpenAiResponse({ id: "x", model: "gpt-6.2-sol", choices: [{ message: { content: "분석 결과" }, finish_reason: "stop" }] });
check("응답을 Anthropic 모양으로 정규화", normalized.content[0].type === "text" && normalized.content[0].text === "분석 결과");
check("정규화 응답 provider 표기", normalized.provider === "openai" && normalized.model === "gpt-6.2-sol");

/* ────────────────────────────────────────────────
   ③ 프롬프트 조립 (1단계 재료 / 2단계 집필)
   ──────────────────────────────────────────────── */
console.log("\n[3] 프롬프트 조립 (1단계 재료 → 2단계 집필)");

const guess = {
  version: "101",
  turns: 12,
  simText: "[T1] 시작 / [T2] SMALL DEAL 2/1 주택 구매",
  startAge: 25,
};

const detailAnalyzer = prompts.buildAnalyzerUserPrompt({ ...guess, tier: 1 });
check("상세 1단계에 로그가 들어감", detailAnalyzer.includes(guess.simText));
check("상세 1단계에 놓친 기회 항목", detailAnalyzer.includes("놓친 기회") || detailAnalyzer.includes("missedOpportunities"));
check("상세 1단계에 성향 궤적 항목", detailAnalyzer.includes("tendencyTrail"));
check("상세 1단계엔 계단·현실 적용 재료 없음", !detailAnalyzer.includes("levelMaterials") && !detailAnalyzer.includes("realWorldMaterials"));
check("상세 1단계 시작 나이 반영", detailAnalyzer.includes("25세"));

const premiumAnalyzer = prompts.buildAnalyzerUserPrompt({ ...guess, tier: 2 });
check("프리미엄 1단계엔 계단 재료", premiumAnalyzer.includes("levelMaterials"));
check("프리미엄 1단계엔 현실 적용·과제 재료", premiumAnalyzer.includes("realWorldMaterials") && premiumAnalyzer.includes("practiceTaskMaterial"));

check("분석가 시스템 프롬프트는 JSON만 요구", prompts.ANALYZER_SYSTEM_PROMPT.includes("오직 JSON 하나만"));
check("분석가 시스템 프롬프트는 집필 금지", prompts.ANALYZER_SYSTEM_PROMPT.includes("글을 쓰지 않는다"));

const analysisText = '{"decisiveScene":{"card":"2/1 주택","numbers":"$5,000"}}';
const detailWriter = prompts.buildPaidUserPrompt({ ...guess, tier: 1, analysisContext: analysisText });
check("2단계 프롬프트에 1단계 분석이 들어감", detailWriter.includes(analysisText));
check("2단계 프롬프트에 '사실은 바꾸지 않는다' 지시", detailWriter.includes("사실(카드 이름·턴·숫자)은 바꾸지 않는다"));
check("상세 2단계는 지도 프레임워크", detailWriter.includes("상세 리포트 — 지도") && !detailWriter.includes("프리미엄 리포트 — 처방과 동행"));
check("상세 2단계엔 6계단 진단 없음", !detailWriter.includes("부의 6계단 — 앱이 계산"));

const premiumWriter = prompts.buildPaidUserPrompt({ ...guess, tier: 2, analysisContext: analysisText, levelContext: "\n[6계단] 3계단" });
check("프리미엄 2단계는 처방 프레임워크", premiumWriter.includes("프리미엄 리포트 — 처방과 동행"));
check("프리미엄 2단계엔 6계단 컨텍스트", premiumWriter.includes("[6계단] 3계단"));
check("프리미엄 2단계도 1단계 분석 사용", premiumWriter.includes(analysisText));

const noAnalysis = prompts.buildPaidUserPrompt({ ...guess, tier: 1, analysisContext: "" });
check("1단계 분석이 없어도 프롬프트가 깨지지 않음", noAnalysis.includes("게임 로그") && !noAnalysis.includes("1단계 분석 (게임 로그에서"));


/* ────────────────────────────────────────────────
   ④ 12종 성향 메타 · 배지 · 지도 바운더리
      — 기본 8종이 8칸을 그대로 덮고(면적 10000), 경고 4종은 그 안에 찍힌다.
   ──────────────────────────────────────────────── */
console.log("\n[4] 13종 성향 메타 · 배지 · 지도 바운더리");

const BADGE_KEEP = "고안정";
const BADGE_MOVE = "저안정";
const badgeOf = (p) => String(p.classification || "").split("/").map((s) => s.trim())[1] || "";
const achievementOf = (p) => String(p.classification || "").split("/").map((s) => s.trim())[0] || "";
const isChallengeSide = (p) => (p.map.x0 + p.map.x1) / 2 >= 50;
const rows = Object.values(personas.PERSONAS);
const zones = personas.PERSONA_MAP_ZONES;
const warnings = rows.filter((p) => p.isWarning);
const specials = rows.filter((p) => p.isSpecial);

check("성향 13종 (기본 8 + 경고 4 + 스페셜 1)", rows.length === 13, String(rows.length));
check("기본 8종은 지도 존 8개와 같다", zones.length === 8 && rows.filter((p) => !p.isWarning && !p.isSpecial).length === 8);
check("경고 4종 표시", warnings.length === 4 && personas.PERSONA_LIST.length === 13, String(warnings.length));
check("스페셜 1종 = 💼 기업가(13번째)", specials.length === 1 && specials[0].key === "ENTREPRENEUR" && personas.PERSONA_LIST[12].key === "ENTREPRENEUR");

for (const p of rows) {
  const badge = badgeOf(p);
  const okBadge = badge === BADGE_KEEP || badge === BADGE_MOVE;
  check(`${p.name}: 배지 ${badge || "(없음)"} (X ${p.map.x0}~${p.map.x1})`, okBadge && (!p.isSpecial || badge === BADGE_MOVE));
}

const keepCount = rows.filter((p) => !p.isWarning && !p.isSpecial && badgeOf(p) === BADGE_KEEP).length;
const moveCount = rows.filter((p) => !p.isWarning && !p.isSpecial && badgeOf(p) === BADGE_MOVE).length;
check("기본 8종 고안정 4명 · 저안정 4명", keepCount === 4 && moveCount === 4, `${keepCount}/${moveCount}`);

// 지도 좌표 자체가 8명을 겹치지 않게 덮는지 (경고 4종은 여기에 포함하지 않는다)
const area = zones.reduce((sum, p) => sum + (p.map.x1 - p.map.x0) * (p.map.y1 - p.map.y0), 0);
check("바운더리 면적 10000 (겹침·빈틈 없음)", Math.round(area) === 10000, String(Math.round(area)));

// ① 배지(가운데 값) ↔ 지도 X좌표 — 12종 반대 0건
const xMismatch = rows
  .filter((p) => !p.isSpecial)
  .filter((p) => (badgeOf(p) === BADGE_MOVE) !== isChallengeSide(p))
  .map((p) => `${p.name}(${p.key})`);
check("12종 전부 배지와 지도 X좌표가 일치 (반대 0건)", xMismatch.length === 0, xMismatch.join(", "));

// ② 성취 배지(첫 값) ↔ 지도 Y좌표 — 12종 반대 0건 (스페셜은 '스페셜' 표기)
const yMismatch = rows
  .filter((p) => !p.isSpecial)
  .filter((p) => (achievementOf(p) === "고성취") !== (p.map.y0 >= 50))
  .map((p) => `${p.name}(${p.key})`);
check("12종 전부 성취 배지와 지도 Y좌표가 일치 (반대 0건)", yMismatch.length === 0, yMismatch.join(", "));

// ③ 경고 4종은 자기 zone 이 지도 8칸 안에 있고, 좌표도 그 칸과 같다
for (const p of warnings) {
  const zone = zones.find((z) => z.key === p.zone);
  check(
    `${p.name}: 지도 칸 ${p.zone} 안에 찍힘`,
    !!zone && zone.map.x0 === p.map.x0 && zone.map.x1 === p.map.x1 && zone.map.y0 === p.map.y0 && zone.map.y1 === p.map.y1
  );
  check(`${p.name}: classification 이 '저성취 / ... '`, achievementOf(p) === "저성취", p.classification);
}

// ③-2 스페셜 기업가도 지도 칸을 늘리지 않고 한 칸 안에 찍힌다
for (const p of specials) {
  const zone = zones.find((z) => z.key === p.zone);
  check(
    `💼 기업가: 지도 칸 ${p.zone} 안에 찍힘 (칸을 늘리지 않음)`,
    !!zone && zone.map.x0 === p.map.x0 && zone.map.x1 === p.map.x1 && zone.map.y0 === p.map.y0 && zone.map.y1 === p.map.y1
  );
  check("💼 기업가: classification 이 '스페셜 / ... '", achievementOf(p) === "스페셜", p.classification);
}

// ④ 확정된 성향 값 고정
const PINNED = {
  DILIGENT_SAVER: "저성취 / 고안정 / 거의 안 함",
  ANXIOUS_ACHIEVER: "고성취 / 고안정 / 적극",
  OPTIMISTIC_EXPLORER: "저성취 / 저안정 / 적극",
  STRATEGIC_BUILDER: "고성취 / 저안정 / 큰 한방",
  PARALYZED_OBSERVER: "저성취 / 고안정 / 회피",
  IMPULSIVE_TRADER: "저성취 / 저안정 / 충동 회전",
  DEBT_TRAP_DRIFTER: "저성취 / 저안정 / 빚 함정",
  CASHFLOW_BLIND_BUYER: "저성취 / 저안정 / 현금흐름 부재",
  ENTREPRENEUR: "스페셜 / 저안정 / 기업가정신",
};
for (const [key, want] of Object.entries(PINNED)) {
  check(
    `${personas.PERSONAS[key].name}: '${want}'`,
    personas.PERSONAS[key].classification === want,
    personas.PERSONAS[key].classification
  );
}

// ⑤ 소스 표기 확인
const srcFiles = [
  "src/components/pdf/personaDiagnosis.js",
  "src/components/pdf/DebriefStorybookPDF.jsx",
  "src/components/CashflowCoachingSim.jsx",
  "src/components/PersonaQuadrant.jsx",
  "src/components/MyHistoryTab.jsx",
  "src/lib/debriefPrompts.js",
];
const srcAll = srcFiles.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
check("A안 배지 '지키는 형'이 소스에 남아 있지 않음", !srcAll.includes("지키는 형") && !srcAll.includes("움직이는 형"));
check("지도 가로축 라벨이 '안정 → 도전'", fs.readFileSync(path.join(ROOT, "src/components/PersonaQuadrant.jsx"), "utf8").includes("안정 → 도전"));
check("PDF 칩은 classification을 그대로 씀", fs.readFileSync(path.join(ROOT, "src/components/pdf/DebriefStorybookPDF.jsx"), "utf8").includes("{classification}"));
check("PDF는 경고 성향에 '주의 신호' 칩을 붙인다", fs.readFileSync(path.join(ROOT, "src/components/pdf/DebriefStorybookPDF.jsx"), "utf8").includes("주의 신호"));
check("지도는 경고 점에 경고 링(isWarning)을 그린다", fs.readFileSync(path.join(ROOT, "src/components/PersonaQuadrant.jsx"), "utf8").includes("p.isWarning"));
check("지도는 스페셜 점에 금빛 별 링(isSpecial)을 그린다", fs.readFileSync(path.join(ROOT, "src/components/PersonaQuadrant.jsx"), "utf8").includes("p.isSpecial"));
check("PDF는 스페셜 성향에 '스페셜' 칩을 붙인다", fs.readFileSync(path.join(ROOT, "src/components/pdf/DebriefStorybookPDF.jsx"), "utf8").includes("스페셜"));

// 미리보기 화면도 13종 기준으로 바뀌었는지
const previewSrc = fs.readFileSync(path.join(ROOT, "src/app/preview/persona/page.jsx"), "utf8");
check("미리보기에 '배지와 위치가 반대' 문구가 남아 있지 않음", !previewSrc.includes("배지와 위치가 반대"));
check("미리보기는 배지↔지도 일치 개수를 보여줌", previewSrc.includes("badgeMatchesMapLedger") && previewSrc.includes("일치"));
check("미리보기는 13종 성향을 모두 보여줌 (스페셜 포함)", previewSrc.includes("PERSONA_LIST") && previewSrc.includes("13대 성향") && previewSrc.includes("ENTREPRENEUR"));

/* ────────────────────────────────────────────────
   ⑤ 13종 성향별 실제 게임 로그 시나리오
      — 각 시나리오가 기대 성향으로 정확히 분기되는지
   ──────────────────────────────────────────────── */
console.log("\n[5] 13종 성향 시나리오 분기");

const buy = (turn, name, cf, down, extra = {}) => ({
  turn, cellType: "OPPORTUNITY", action: "buy",
  card: { sub: name, cf: `+$${cf}`, down: `$${down}`, ...(extra.card || {}) },
  _buyCost: down, _cf: cf, _loan: extra.loan || 0,
  _assetType: extra.type || "부동산", _assetName: name,
});
const stockBuy = (turn, name, shares, price) => ({
  turn, cellType: "OPPORTUNITY", action: "buy",
  card: { sub: name, price: `$${price}`, cf: "$0" },
  shares, _shares: shares, _stockPrice: price, _buyCost: shares * price, _cf: 0,
  _assetType: "주식", _assetName: name,
});
const goodPass = (turn) => ({
  turn, cellType: "OPPORTUNITY", action: "pass",
  card: { sub: "주택 방3/욕실2", special: "좋은 매물", down: "$2K", cf: "+$220", roi: "132%", desc: "좋은 매물이다!! 꼭 사시오! 132% ROI" },
});
const passCard = (turn, name = "콘도") => ({ turn, cellType: "OPPORTUNITY", action: "pass", card: { sub: name } });
const sellTurn = (turn, name, cf = 100) => ({
  turn, cellType: "MARKET", action: "sell",
  card: { sub: name }, _sellPrice: 30000, _assetLoan: 0, _assetCF: cf,
});
const payday = (turn, amount = 2000) => ({ turn, cellType: "PAYDAY", action: null, _payAmount: amount });
const doodad = (turn, amount = 500) => ({ turn, cellType: "DOODAD", action: null, _amount: amount });
const extraLoan = (turn, amount = 2000) => ({ turn, cellType: "EXTRA_LOAN", action: null, _loanAction: "borrow", _loanAmount: amount });
const debtRepay = (turn) => ({ turn, cellType: "DEBT_REPAY", action: null, _debtType: "homeMortgage", _principal: 3000, _payment: 300 });
// 💼 기업가 시나리오용 — 빅딜 권리 판매 · 남의 턴 기회 인수 · 빅딜 되팔기
const rights = (turn, name, price, dealType = "BIG DEAL") => ({
  turn, cellType: "OPPORTUNITY", dealType, action: "rights",
  card: { sub: name }, _rightsPrice: price,
});
const extraBuy = (turn, name, deposit, down, cf, type = "사업체") => ({
  turn, cellType: "EXTRA_BUY", dealType: "EXTRA_BUY", action: "buy",
  card: { sub: name, cf: `+$${cf}`, down: `$${down}` },
  _deposit: deposit, _buyCost: down, _cf: cf, _assetType: type, _assetName: name,
});
const bigDealBuy = (turn, name, cf, down, extra = {}) => ({
  turn, cellType: "OPPORTUNITY", dealType: "BIG DEAL", action: "buy",
  card: { sub: name, cf: `+$${cf}`, down: `$${down}`, ...(extra.card || {}) },
  _buyCost: down, _cf: cf, _loan: extra.loan || 0,
  _assetType: extra.type || "부동산", _assetName: name,
});
const marketHold = (turn) => ({ turn, cellType: "MARKET", dealType: "MARKET", action: "hold", card: { sub: "시장" } });
const otherMarket = (turn) => ({ turn, cellType: "MARKET", dealType: "타인MARKET", action: "na", card: { sub: "타인 마켓" } });
const baby = (turn) => ({ turn, cellType: "BABY", dealType: "BABY", action: null, card: null });
const charity = (turn, yes, amount = 500) => ({
  turn, cellType: "CHARITY", dealType: "CHARITY",
  action: yes ? "charity_yes" : "charity_no", _donated: yes, _donationAmount: yes ? amount : 0,
});
const base = (over = {}) => ({
  escaped: false, escapeTurn: null, passiveIncome: 300, totalExpense: 2000,
  startSalary: 3000, totalAssets: 30000, totalDebt: 5000, cash: 5000, assets: [],
  ...over,
});

const SCENARIOS = {
  MASTER_ARCHITECT: [[
    buy(2, "2가구 주택", 320, 8000), buy(4, "PC 게임방", 500, 15000, { type: "사업체" }),
    buy(6, "주택 방3/욕실2", 220, 2000), buy(8, "땅 4에이커", 180, 10000, { type: "땅" }),
    buy(10, "주식 XYZ", 0, 3000, { type: "주식" }), payday(12), payday(16),
  ], base({
    escaped: true, escapeTurn: 16, passiveIncome: 2500, totalAssets: 120000, totalDebt: 20000, cash: 8000,
    assets: [
      { cf: 320, downPay: 8000, type: "부동산" }, { cf: 500, downPay: 15000, type: "사업체" },
      { cf: 220, downPay: 2000, type: "부동산" }, { cf: 180, downPay: 10000, type: "땅" },
    ],
  })],
  ANXIOUS_ACHIEVER: [[
    buy(2, "콘도", 200, 5000), passCard(3, "콘도"), buy(4, "콘도", 200, 5000), passCard(5, "콘도"),
    buy(6, "세탁소", 400, 12000, { type: "사업체" }), sellTurn(7, "세탁소", 400),
    buy(8, "주택 3/2", 120, 3000), buy(10, "콘도", 200, 4000), doodad(11), payday(13), payday(15), payday(18),
  ], base({
    escaped: true, escapeTurn: 16, passiveIncome: 2800, totalAssets: 100000, totalDebt: 20000, cash: 3000,
    assets: [
      { cf: 200, downPay: 5000 }, { cf: 200, downPay: 5000 }, { cf: 120, downPay: 3000 }, { cf: 200, downPay: 4000 },
    ],
  })],
  OPTIMISTIC_EXPLORER: [[
    buy(3, "콘도", 160, 5000), buy(5, "주택 3/2", 120, 3000), passCard(7, "사업체"),
    buy(9, "소형 상가", 200, 6000), passCard(13, "땅"), payday(11), payday(16),
  ], base({
    passiveIncome: 480, totalAssets: 45000, totalDebt: 6000, cash: 3000,
    assets: [{ cf: 160, downPay: 5000 }, { cf: 120, downPay: 3000 }, { cf: 200, downPay: 6000 }],
  })],
  SENSITIVE_CHALLENGER: [[
    buy(2, "주택 3/2", 120, 3000), buy(4, "PC 게임방", 450, 15000, { type: "사업체" }),
    passCard(6, "콘도"), buy(8, "콘도", 0, 9000), sellTurn(11, "주택 3/2", 120), doodad(12), payday(13), payday(17),
  ], base({
    passiveIncome: 570, totalAssets: 80000, totalDebt: 56000, cash: 1000,
    assets: [{ cf: 450, downPay: 15000 }, { cf: 0, downPay: 4000, type: "주식" }],
  })],
  STRATEGIC_BUILDER: [[
    buy(4, "8가구 주택", 1600, 40000, { loan: 160000 }), buy(9, "세탁소", 500, 25000, { type: "사업체" }),
    payday(13), payday(18),
  ], base({
    escaped: true, escapeTurn: 18, passiveIncome: 2100, totalAssets: 260000, totalDebt: 160000, cash: 9000,
    assets: [{ cf: 1600, downPay: 40000 }, { cf: 500, downPay: 25000 }],
  })],
  ACTIVE_RISK_TAKER: [[
    buy(2, "콘도", 200, 5000), buy(3, "주택 3/2", 120, 3000), buy(6, "사업체", 500, 15000),
    buy(7, "2가구 주택", 320, 8000), sellTurn(10, "콘도", 200), sellTurn(11, "주택 3/2", 120), payday(13), payday(16),
  ], base({
    escaped: true, escapeTurn: 16, passiveIncome: 1800, totalAssets: 120000, totalDebt: 20000, cash: 12000,
    assets: [{ cf: 500, downPay: 15000 }, { cf: 320, downPay: 8000 }],
  })],
  SAFE_HAVEN_KEEPER: [[
    buy(4, "주택 3/2", 120, 3000), passCard(7, "사업체"), passCard(11, "콘도"), payday(9), payday(14), payday(18),
  ], base({
    passiveIncome: 120, totalAssets: 15000, totalDebt: 2000, cash: 9000,
    assets: [{ cf: 120, downPay: 3000, type: "부동산" }],
  })],
  DILIGENT_SAVER: [[
    passCard(3), passCard(6), passCard(9), payday(5), payday(10), payday(15), payday(19),
  ], base({ passiveIncome: 0, totalAssets: 0, totalDebt: 0, cash: 18000, assets: [] })],
  PARALYZED_OBSERVER: [[
    goodPass(3), passCard(5), goodPass(7), passCard(9), payday(4), payday(8), payday(12), payday(16),
  ], base({ passiveIncome: 0, totalAssets: 0, totalDebt: 0, cash: 14000, assets: [] })],
  IMPULSIVE_TRADER: [[
    buy(3, "콘도", 200, 5000), sellTurn(4, "콘도", 200), buy(6, "주택 3/2", 120, 3000), sellTurn(7, "주택 3/2", 120),
    payday(9), payday(12), payday(15),
  ], base({ passiveIncome: 0, totalAssets: 5000, totalDebt: 0, cash: 4000, assets: [] })],
  DEBT_TRAP_DRIFTER: [[
    buy(2, "콘도", 150, 5000), doodad(4), extraLoan(5, 2000), doodad(8), extraLoan(9, 3000),
    payday(11), payday(14), payday(17),
  ], base({
    passiveIncome: 150, totalAssets: 20000, totalDebt: 8000, cash: 500,
    assets: [{ cf: 150, downPay: 5000 }],
  })],
  CASHFLOW_BLIND_BUYER: [[
    stockBuy(2, "테슬라", 20, 300), stockBuy(5, "애플", 30, 200), stockBuy(8, "비트코인", 5, 1000),
    passCard(10), payday(11), payday(14), payday(17),
  ], base({
    passiveIncome: 0, totalAssets: 20000, totalDebt: 0, cash: 2000,
    assets: [{ cf: 0, downPay: 6000, type: "주식" }, { cf: 0, downPay: 6000, type: "주식" }, { cf: 0, downPay: 5000, type: "주식" }],
  })],
  // 💼 스페셜 — 비서(시작 월급 $2,500)로 출발해 빅딜을 먼저 팔고, 남의 턴 기회를 사들이고,
  //    빅딜을 사서 되팔아 차익을 남긴 판.
  ENTREPRENEUR: [[
    rights(2, "8가구 주택", 12000),
    extraBuy(5, "세탁소", 3000, 500, 120),
    bigDealBuy(7, "2가구 주택", 320, 8000),
    sellTurn(9, "2가구 주택", 320),
    payday(11), payday(14),
  ], base({
    startSalary: 2500, jobName: "비서",
    passiveIncome: 320, totalAssets: 60000, totalDebt: 20000, cash: 20000,
    assets: [{ cf: 120, downPay: 500, type: "사업체" }],
  })],
};

const diagnosed = {};
for (const [want, [turnLog, gameData]] of Object.entries(SCENARIOS)) {
  const d = personas.diagnosePersona(turnLog, gameData);
  diagnosed[want] = { d, turnLog, gameData };
  check(
    `${want} 시나리오 → ${want}`,
    d.persona === want,
    `실제 ${d.persona} (A=${d.scores.A} S=${d.scores.S} act=${d.scores.activity})`
  );
}

/* ────────────────────────────────────────────────
   ⑥ 두 경계 쌍이 서로 다른 결과로 갈리는지
      A) 🐷 성실한 저축가  vs  🧊 현금만 쥐고 망설이는 관망자
      B) 🌱 성장이 필요한 도전가  vs  🎰 단타 / 💸 빚 늪 / 🫧 거품
   ──────────────────────────────────────────────── */
console.log("\n[6] 경계 쌍 분리 (저축가 vs 관망자 · 도전가 vs 경고 3종)");

// A) 같은 판, '살 수 있는 좋은 기회'를 2번 놓쳤는지만 다르다.
const missesLog = [goodPass(3), goodPass(7), passCard(5), passCard(9), payday(4), payday(8), payday(12)];
const savesLog = [passCard(3), passCard(7), passCard(5), passCard(9), payday(4), payday(8), payday(12)];
const cashRich = base({ passiveIncome: 0, totalAssets: 0, totalDebt: 0, cash: 14000, assets: [] });
const dObserve = personas.diagnosePersona(missesLog, cashRich);
const dSave = personas.diagnosePersona(savesLog, cashRich);
check("좋은 기회 2회 포기 + 현금 충분 → 🧊 관망자", dObserve.persona === "PARALYZED_OBSERVER", dObserve.persona);
check("같은 판에서 기회를 놓치지 않음 → 🐷 성실한 저축가", dSave.persona === "DILIGENT_SAVER", dSave.persona);
check("관망자와 저축가가 서로 다르다", dObserve.persona !== dSave.persona);
check("관망자 판정 근거: missedGoodDealCount>=2", dObserve.metrics.missedGoodDealCount >= 2, String(dObserve.metrics.missedGoodDealCount));
check("저축가 판정 근거: missedGoodDealCount<2", dSave.metrics.missedGoodDealCount < 2, String(dSave.metrics.missedGoodDealCount));

// B) 도전가는 결함 임계치에 안 걸린 저성취 도전자만 남는다.
const challenger = diagnosed.SENSITIVE_CHALLENGER.d;
check("🌱 도전가: 충동매도 2회 미만", challenger.metrics.impulsiveTradeCount < 2, String(challenger.metrics.impulsiveTradeCount));
check("🌱 도전가: 나쁜 빚·추가대출 경고 없음", challenger.metrics.badDebtCount === 0 && challenger.metrics.extraLoanBorrowCount === 0);
check("🌱 도전가: 무수익 자산 60% 미만", challenger.metrics.zeroCashflowRatio < 0.6, String(challenger.metrics.zeroCashflowRatio));
check("🌱 도전가: 과감한 도전(challenge>=50)", challenger.scores.challenge >= 50, String(challenger.scores.challenge));
const warningKeys = ["IMPULSIVE_TRADER", "DEBT_TRAP_DRIFTER", "CASHFLOW_BLIND_BUYER"];
for (const key of warningKeys) {
  check(`🌱 도전가 ≠ ${key}`, diagnosticallyDifferent(challenger.persona, diagnosed[key].d.persona), `${challenger.persona} / ${diagnosed[key].d.persona}`);
}
function diagnosticallyDifferent(a, b) {
  return a !== b;
}

/* ────────────────────────────────────────────────
   ⑦ 케빈 님 추가 지시 3케이스
      ① 여유 있는 레버리지 vs 무리한 빚 (postDebtCashflowMargin/Buffer)
      ② 저금리 부채 상환 뒤 고금리 추가대출 (inefficientDebtOrderCount)
      ③ 주식 1,000주 풀매수 (stockQuantityRatio)
   ──────────────────────────────────────────────── */
console.log("\n[7] 케빈 님 추가 지시 3케이스");

// ① 같은 레버리지 로그, 월 여유와 현금 버퍼만 다르다.
const leverageLog = [
  buy(2, "8가구 주택", 250, 20000, { loan: 100000 }), extraLoan(4, 3000), payday(8), payday(12),
];
const leverageAssets = [{ cf: 250, downPay: 20000, type: "부동산" }];
const comfort = base({ passiveIncome: 2600, totalExpense: 2000, totalAssets: 120000, totalDebt: 50000, cash: 6000, assets: leverageAssets });
const thin = base({ passiveIncome: 300, totalExpense: 2000, totalAssets: 120000, totalDebt: 50000, cash: 200, assets: leverageAssets });
const dComfort = personas.diagnosePersona(leverageLog, comfort);
const dThin = personas.diagnosePersona(leverageLog, thin);
check("① 여유 있는 레버리지 → 빚 늪 아님", dComfort.persona !== "DEBT_TRAP_DRIFTER", dComfort.persona);
check("① 무리한 빚(여유 없음) → 💸 빚에 쫓기는 과잉 도전자", dThin.persona === "DEBT_TRAP_DRIFTER", dThin.persona);
check("① 여유 있는 쪽 margin>0 · buffer>=1", dComfort.metrics.postDebtCashflowMargin > 0 && dComfort.metrics.postDebtCashBuffer >= 1,
  `${dComfort.metrics.postDebtCashflowMargin.toFixed(2)} / ${dComfort.metrics.postDebtCashBuffer.toFixed(2)}`);
check("① 무리한 쪽 margin<0 · buffer<0.25", dThin.metrics.postDebtCashflowMargin < 0 && dThin.metrics.postDebtCashBuffer < 0.25,
  `${dThin.metrics.postDebtCashflowMargin.toFixed(2)} / ${dThin.metrics.postDebtCashBuffer.toFixed(2)}`);

// ② 저금리 기본 부채 상환(DEBT_REPAY) 뒤 고금리 추가대출(EXTRA_LOAN)
const repayLog = [debtRepay(3), buy(6, "8가구 주택", 250, 20000, { loan: 100000 }), extraLoan(8, 3000), payday(11), payday(15)];
const noRepayLog = [passCard(3, "휴식"), buy(6, "8가구 주택", 250, 20000, { loan: 100000 }), extraLoan(8, 3000), payday(11), payday(15)];
const dRepay = personas.diagnosePersona(repayLog, thin);
const dNoRepay = personas.diagnosePersona(noRepayLog, thin);
check("② 상환 후 추가대출 패턴 탐지 = 1", dRepay.metrics.inefficientDebtOrderCount === 1 && dRepay.metrics.repayThenExtraLoan === true,
  String(dRepay.metrics.inefficientDebtOrderCount));
check("② 패턴이 없으면 0", dNoRepay.metrics.inefficientDebtOrderCount === 0 && dNoRepay.metrics.repayThenExtraLoan === false);
check("② 패턴이 있으면 안정성 점수가 더 낮다", dRepay.scores.S < dNoRepay.scores.S, `${dRepay.scores.S} < ${dNoRepay.scores.S}`);
check("② 여유 없는 상환 후 고금리 대출 → 💸 빚 늪", dRepay.persona === "DEBT_TRAP_DRIFTER", dRepay.persona);
check("② 근거 문장이 evidence에 들어감", personas.generatePersonaInsight(dRepay, "테스트").evidence.some((e) => e.includes("고금리 추가대출")));

// ③ 주식 1,000주 풀매수
const stock1000Log = [stockBuy(2, "테슬라", 1000, 10), stockBuy(5, "애플", 200, 20), payday(8), payday(12)];
const stock1000Gd = base({
  passiveIncome: 0, totalExpense: 2000, totalAssets: 14000, totalDebt: 0, cash: 500,
  assets: [{ cf: 0, downPay: 10000, type: "주식" }, { cf: 0, downPay: 4000, type: "주식" }],
});
const dStock = personas.diagnosePersona(stock1000Log, stock1000Gd);
check("③ 1,000주 풀매수 → stockQuantityRatio 1.0", dStock.metrics.stockQuantityRatio === 1, String(dStock.metrics.stockQuantityRatio));
check("③ 최대 매수 수량 1,000주 기록", dStock.metrics.maxStockShares === 1000, String(dStock.metrics.maxStockShares));
check("③ 주식 대담성 AGGRESSIVE", dStock.metrics.stockBoldness.level === "AGGRESSIVE", dStock.metrics.stockBoldness.level);
check("③ 현금 대비 주식 투입 비중 100%", dStock.metrics.stockCashShare === 1, String(dStock.metrics.stockCashShare));
check("③ 1,000주 풀매수는 🫧 거품 투자자로 판정", dStock.persona === "CASHFLOW_BLIND_BUYER", dStock.persona);

// ③-2 같은 로그에서 10주만 샀다면 수량 비중·도전성이 낮다
const stockSmallLog = [stockBuy(2, "테슬라", 10, 10), stockBuy(5, "애플", 20, 20), payday(8), payday(12)];
const dStockSmall = personas.diagnosePersona(stockSmallLog, stock1000Gd);
check("③ 수량 비중: 1,000주 > 10주", dStock.metrics.stockQuantityRatio > dStockSmall.metrics.stockQuantityRatio,
  `${dStock.metrics.stockQuantityRatio} > ${dStockSmall.metrics.stockQuantityRatio}`);
check("③ 도전성: 1,000주 판이 더 높다", dStock.scores.challenge >= dStockSmall.scores.challenge,
  `${dStock.scores.challenge} >= ${dStockSmall.scores.challenge}`);

// 지표 헬퍼
check("parseMoney '$2K' = 2000", personas.parseMoney("$2K") === 2000, String(personas.parseMoney("$2K")));
check("parseMoney '+$220' = 220", personas.parseMoney("+$220") === 220, String(personas.parseMoney("+$220")));
check("parseMoney '-$150' = -150", personas.parseMoney("-$150") === -150, String(personas.parseMoney("-$150")));
check("parseMoney '35,000' = 35000", personas.parseMoney("35,000") === 35000, String(personas.parseMoney("35,000")));
const cashAt = personas.cashTimeline([payday(1, 1000)], 5000);
check("cashTimeline: 마지막 현금에서 거슬러 복원", cashAt(0) === 4000 && cashAt(1) === 5000, `${cashAt(0)} / ${cashAt(1)}`);

/* ────────────────────────────────────────────────
   ⑧ 13종 성향 메시지 생성 (진단·의미·다음 시도)
   ──────────────────────────────────────────────── */
console.log("\n[8] 13종 성향 메시지 생성");

for (const [want, { d }] of Object.entries(diagnosed)) {
  const insight = personas.generatePersonaInsight(d, "테스트");
  const ok =
    insight.persona === want &&
    typeof insight.diagnosis === "string" && insight.diagnosis.length > 50 &&
    typeof insight.meaning === "string" && insight.meaning.length > 50 &&
    typeof insight.nextStep === "string" && insight.nextStep.length > 50 &&
    insight.evidence.length > 0;
  check(`${want}: 메시지 3종·근거 생성`, ok, `persona=${insight.persona} len=${insight.diagnosis.length}/${insight.meaning.length}/${insight.nextStep.length}`);
}
const warnInsight = personas.generatePersonaInsight(diagnosed.DEBT_TRAP_DRIFTER.d, "테스트");
check("경고 성향 근거는 경고 신호를 앞에 둔다", warnInsight.evidence[0].includes("추가 대출") || warnInsight.evidence[0].includes("현금이 있었는데"), warnInsight.evidence[0]);

/* ────────────────────────────────────────────────
   ⑨ 13종 캐릭터 삽화 (기본 8 + 경고 4 + 스페셜 1) — 2026-12-06
   ──────────────────────────────────────────────── */
console.log("\n[9] 13종 캐릭터 삽화 매핑");

// 13종 키 → 앱에서 쓰는 파일명(소문자)과 같아야 한다.
const PERSONA_KEYS = personas.PERSONA_LIST.map((p) => p.key);
check("성향 목록 = 13종", PERSONA_KEYS.length === 13, String(PERSONA_KEYS.length));

const personaDir = path.join(ROOT, "public/personas");
for (const key of PERSONA_KEYS) {
  const file = path.join(personaDir, `${key.toLowerCase()}.png`);
  const exists = fs.existsSync(file);
  const size = exists ? fs.statSync(file).size : 0;
  const isPng = exists && fs.readFileSync(file).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  check(`${key} → /personas/${key.toLowerCase()}.png`, exists && isPng && size > 5000, `exists=${exists} png=${isPng} ${Math.round(size / 1024)}KB`);
}

// PDF 삽화 맵(13종)도 같은 키를 모두 덮어야 한다.
check("PDF 삽화 맵 = 13종", personaImages.PERSONA_IMAGE_KEYS.length === 13, String(personaImages.PERSONA_IMAGE_KEYS.length));
for (const key of PERSONA_KEYS) {
  const uri = personaImages.getPersonaCardImage({ key });
  check(`PDF 삽화 ${key}`, typeof uri === "string" && uri.startsWith("data:image/jpeg;base64,"), uri ? `${Math.round(uri.length / 1024)}KB` : "없음");
}
check("PDF 삽화: 소문자 key·영문명·한글명 모두 매칭",
  !!personaImages.getPersonaCardImage({ key: "paralyzed_observer" }) &&
  !!personaImages.getPersonaCardImage({ nameEn: "Impulsive Trader" }) &&
  !!personaImages.getPersonaCardImage({ name: "빚에 쫓기는 과잉 도전자" }) &&
  !!personaImages.getPersonaCardImage({ key: "ENTREPRENEUR" }) &&
  !!personaImages.getPersonaCardImage({ name: "기업가" }));

// 앱 소스가 경고 4종을 이미지 없음으로 막고 있지 않은지(회귀 방지).
const simSrc = fs.readFileSync(path.join(ROOT, "src/components/CashflowCoachingSim.jsx"), "utf8");
check("PersonaCard가 경고 4종 이미지를 막지 않는다",
  !/meta\?\.isWarning\s*\?\s*null/.test(simSrc) && !/경고 4종은 이미지 없음/.test(simSrc));
check("공유 페이지가 소문자 파일명으로 찾는다",
  /String\(share\.persona_key\)\.toLowerCase\(\)/.test(fs.readFileSync(path.join(ROOT, "src/app/share/[token]/page.jsx"), "utf8")));

/* ────────────────────────────────────────────────
   ⑩ 13종 성향 중심화 — 무료(거울) 본문 · 상세(지도)/프리미엄(처방) 프롬프트
      (2026-12-06 케빈 님: "디브리핑 내용에도 이 성향이 중요하게 작용해야해")
     ① 무료 4문단이 일반/경고/스페셜 성향별로 다른 태도·질문을 반영하는지
     ② 상세·프리미엄 프롬프트 모두 persona 컨텍스트가 중심축으로 들어가는지
   ──────────────────────────────────────────────── */
console.log("\n[10] 13종 성향 중심화 (무료 본문 · 상세/프리미엄 프롬프트)");

const freeDebrief = await loadAsModule("src/lib/freeDebrief.js", "freeDebrief.mjs");

// 무료 디브리핑 테스트용 게임 로그 — 좋은 기회를 넘기고, 두댓으로 돈이 샌 판
const freeRows = [
  { turn: 2, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", card: { sub: "주택 방3/욕실2", down: "$5,000", cf: "+$220", desc: "좋은 매물이다!! 꼭 사시오!", _action: "pass" } },
  { turn: 3, cellType: "DOODAD", dealType: "DOODAD", card: { sub: "새 TV", amount: "$1,500" } },
  { turn: 5, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", card: { sub: "콘도", down: "$4,000", cf: "+$160", _action: "pass" } },
  { turn: 6, cellType: "PAYDAY", dealType: "PAYDAY", card: null },
  { turn: 8, cellType: "OPPORTUNITY", dealType: "BIG DEAL", card: { sub: "8가구 주택", down: "$20,000", cf: "+$1,250", _action: "pass" } },
  { turn: 10, cellType: "DOODAD", dealType: "DOODAD", card: { sub: "보트", amount: "$2,400" } },
];

const personaOf = (key, over = {}) => ({
  persona: key,
  personaInfo: personas.PERSONAS[key],
  metrics: {
    buyCount: 0, passCount: 4, missedGoodDealCount: 2, impulsiveTradeCount: 0,
    badDebtCount: 0, zeroCashflowRatio: 0, avgCashflowPerBuy: 0,
    peRatio: 0, bigBetCount: 0, ...over,
  },
});

const mirrorNone = freeDebrief.generateFreeFeedback(freeRows, 12, null);
check("무료(거울): 성향 없이도 장면을 비춘다", typeof mirrorNone === "string" && mirrorNone.includes("계산기를 두드리다 넘겼습니다"));
check("무료(거울): 성향 없으면 성향 이름이 없다", !/관망자|저축가|설계자/.test(mirrorNone));
check("무료(거울): 4문단 유지", mirrorNone.split("\n\n").length === 4, String(mirrorNone.split("\n\n").length));

const mirrorObserve = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf("PARALYZED_OBSERVER"));
check("무료(거울): 경고 성향이면 이름을 붙인다", mirrorObserve.includes("🧊") && mirrorObserve.includes("현금만 쥐고 망설이는 관망자"));
check("무료(거울): 성향이 나온 로그 근거를 붙인다", mirrorObserve.includes("'꼭 사시오' 기회를 2번"));
check("무료(거울): 경고는 사람이 아니라 이번 판의 움직임이라고 말한다", mirrorObserve.includes("이번 판의 움직임에 붙는 표시"));
check("무료(거울): 경고 성향의 문에서 질문이 나온다", mirrorObserve.includes("이유를 한 줄로 적어 두었다면"));
check("무료(거울): 그래도 4문단", mirrorObserve.split("\n\n").length === 4, String(mirrorObserve.split("\n\n").length));

const mirrorSaver = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf("DILIGENT_SAVER"));
check("무료(거울): 다른 성향은 다른 이름·다른 질문", mirrorSaver.includes("🐷 성실한 저축가") && !mirrorSaver.includes("현금만 쥐고 망설이는 관망자"));
check("무료(거울): 저축가 질문 ≠ 관망자 질문", !mirrorSaver.includes("이유를 한 줄로 적어 두었다면") && mirrorSaver.includes("마지막으로 언제 일을 했습니까"));

const mirrorBuilder = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf("STRATEGIC_BUILDER", { bigBetCount: 1, buyCount: 3, passCount: 1 }));
check("무료(거울): 고성취 성향도 이름·근거로 들어간다", mirrorBuilder.includes("🚀 전략적 레버리지 전문가") && mirrorBuilder.includes("$40,000이 넘는 자산을 1건"));
const mirrorOrder = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf("DEBT_TRAP_DRIFTER", { badDebtCount: 0, inefficientDebtOrderCount: 1 }));
check("무료(거울): 저금리 상환 뒤 고금리 대출 순서도 근거로 들어간다", mirrorOrder.includes("저금리 빚을 갚은 뒤에 다시 고금리 빚을 연 순서") && !mirrorOrder.includes("늘어난 빚이 0건"));
const mirrorBlind = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf("CASHFLOW_BLIND_BUYER", { zeroCashflowRatio: 0.75, avgCashflowPerBuy: 0, buyCount: 3 }));
check("무료(거울): 거품 성향은 무수익 비중을 숫자로 말한다", mirrorBlind.includes("🫧 현금흐름 없는 거품 투자자") && mirrorBlind.includes("75%"));

// 13종 전부: 이름·태도·질문이 서로 다르고, 모두 4문단
const allKeys = Object.keys(personas.PERSONAS);
const freeTexts = {};
for (const key of allKeys) {
  const t = freeDebrief.generateFreeFeedback(freeRows, 12, personaOf(key));
  freeTexts[key] = t;
  const p = personas.PERSONAS[key];
  check(`${p.name}: 무료 본문에 이름·아이콘`, t.includes(p.name) && t.includes(p.icon), t.slice(0, 40));
  check(`${p.name}: 무료 본문 4문단`, t.split("\n\n").length === 4, String(t.split("\n\n").length));
}
const questionSet = new Set(allKeys.map((k) => freeTexts[k].split("\n\n").slice(-1)[0]));
check("13종 질문이 모두 다르다", questionSet.size === 13, String(questionSet.size));
const attitudeSet = new Set(allKeys.map((k) => freeTexts[k].split("\n\n")[1]));
check("13종 태도 문단이 모두 다르다", attitudeSet.size === 13, String(attitudeSet.size));
check("무료 본문에 처방·6계단·과제가 없다", allKeys.every((k) => {
  const t = freeTexts[k];
  return !/부의 6계단|계단입니다|다음 판에서 실험|모임에 오세요/.test(t);
}), "처방 누출");

// 무료 본문은 세계관의 담담한 ~다체를 지킨다(요체·감탄 최소화)
check("무료 성향 문단은 ~다체(요체 '~어요' 없음)", allKeys.every((k) => !/(어요|에요|세요\.|하세요)/.test(freeTexts[k].split("\n\n")[1])));

// ── ② 상세·프리미엄 프롬프트에 persona 컨텍스트가 중심으로 들어간다 ──
const personaCtx = "[성향] 🧊 현금만 쥐고 망설이는 관망자 — 놓친 '꼭 사시오' 기회 2건";
const detailWithPersona = prompts.buildPaidUserPrompt({ ...guess, tier: 1, analysisContext: analysisText, personaContext: personaCtx });
check("상세(지도) 2단계 프롬프트에 persona 컨텍스트", detailWithPersona.includes(personaCtx));
check("상세(지도) 프레임워크가 성향을 중심축으로 지시", prompts.DETAIL_FRAMEWORK.includes("성향 — 이 지도의 중심축"));
check("상세(지도)는 성향 소개를 따로 쓰지 말라고 한다", prompts.DETAIL_FRAMEWORK.includes("성향 소개를 따로 쓰지 않는다"));
check("상세(지도)도 처방·6계단은 금지", prompts.DETAIL_FRAMEWORK.includes("부의 6계단 진단·처방·모임 권유는 쓰지 않는다"));
check("상세 본문 지침 ④가 성향 습관을 중심축으로", prompts.FEEDBACK_DETAIL[1].includes("성향(13종 중 하나)의 습관이 중심축"));

const premiumWithPersona = prompts.buildPaidUserPrompt({ ...guess, tier: 2, analysisContext: analysisText, personaContext: personaCtx, levelContext: "\n[6계단] 3계단" });
check("프리미엄 2단계 프롬프트에 persona 컨텍스트", premiumWithPersona.includes(personaCtx));
check("프리미엄 프레임워크에 성향 처방 블록", prompts.PREMIUM_FRAMEWORK.includes("[성향 처방"));
check("프리미엄: 경고 4종 → 치명 습관 하나를 끊는 처방", prompts.PREMIUM_FRAMEWORK.includes("경고 4종이면") && prompts.PREMIUM_FRAMEWORK.includes("90일"));
check("프리미엄: 고성취 → 다음 단계 확장", prompts.PREMIUM_FRAMEWORK.includes("고성취 4종이면") && prompts.PREMIUM_FRAMEWORK.includes("다음 단계로 넓히는"));
check("프리미엄: 저성취 → 첫 브레이크 해제", prompts.PREMIUM_FRAMEWORK.includes("저성취 4종(경고 아님)") && prompts.PREMIUM_FRAMEWORK.includes("첫 브레이크"));
check("프리미엄 본문 지침 ③이 성향 처방을 세 갈래로 나눈다", prompts.FEEDBACK_DETAIL[2].includes("경고 4종이면") && prompts.FEEDBACK_DETAIL[2].includes("고성취 4종이면") && prompts.FEEDBACK_DETAIL[2].includes("저성취 4종"));
check("프리미엄 90일 과제가 성향에서 나온다", prompts.FEEDBACK_DETAIL[2].includes("90일 과제") && prompts.FEEDBACK_DETAIL[2].includes("성향 ③에서 나온 것"));
check("PAID_SYSTEM_PROMPT: 상세의 중심축이 성향이다", prompts.PAID_SYSTEM_PROMPT.includes("그 설명의 중심축은 이 사람의 13종 성향"));
check("상세 본문 지침이 성향 소개 단락을 금지", prompts.FEEDBACK_DETAIL[1].includes("성향 소개 단락") && !prompts.FEEDBACK_DETAIL[1].includes("성향 진단, 처방"));

// ── 소스: 상세에도 성향 진단이 실행되는지(프리미엄 전용 게이트 제거) ──
const simSource = fs.readFileSync(path.join(ROOT, "src/components/CashflowCoachingSim.jsx"), "utf8");
check("상세에도 성향 진단 실행 (프리미엄 전용 게이트 제거)", !simSource.includes("if (isPremium && turnLog && Array.isArray(turnLog)"));
check("buildPersonaContext에 tier가 전달된다", simSource.includes("buildPersonaContext(persona, paidTier)"));
check("buildPersonaContext는 tier를 받는다", simSource.includes("function buildPersonaContext(persona, tier = 2)"));
check("무료 디브리핑 본문은 lib/freeDebrief로 분리·재노출", simSource.includes("export { generateFreeFeedback }") && simSource.includes("from \"@/lib/freeDebrief\""));
check("무료 디브리핑이 성향을 붙여 생성된다", simSource.includes("generateFreeFeedbackWithPersona"));

/* ────────────────────────────────────────────────
   ⑩ 금액은 축약하지 않는다 (2026-12-06 케빈 님 지시)
   ──────────────────────────────────────────────── */
console.log("\n[10] 금액 전체 표기 — K/M 축약 제거");
const money = await loadAsModule("src/lib/moneyFormat.js", "moneyFormat.mjs");
check("expand: $100K → $100,000", money.expandMoneyAbbreviations("$100K") === "$100,000", money.expandMoneyAbbreviations("$100K"));
check("expand: $100k → $100,000", money.expandMoneyAbbreviations("$100k") === "$100,000", money.expandMoneyAbbreviations("$100k"));
check("expand: $1.2M → $1,200,000", money.expandMoneyAbbreviations("$1.2M") === "$1,200,000", money.expandMoneyAbbreviations("$1.2M"));
check("expand: 이미 전체 금액은 그대로", money.expandMoneyAbbreviations("$100,000") === "$100,000", money.expandMoneyAbbreviations("$100,000"));
check("expand: 문장 속 금액도 펼친다", money.expandMoneyAbbreviations("착수금 $5K짜리 주택") === "착수금 $5,000짜리 주택", money.expandMoneyAbbreviations("착수금 $5K짜리 주택"));
check("expand: 주식 수량 같은 맨숫자 K는 건드리지 않는다", money.expandMoneyAbbreviations("1,000K 메모리") === "1,000K 메모리");
check("fmtMoneyFull: −$100,000", money.fmtMoneyFull(-100000) === "−$100,000", money.fmtMoneyFull(-100000));

const pdfSource = fs.readFileSync(path.join(ROOT, "src/components/pdf/DebriefStorybookPDF.jsx"), "utf8");
check("PDF fmtMoney에 K 축약 분기가 없다", !pdfSource.includes("Math.round(abs / 1000)}K") && !pdfSource.includes("abs / 1000000).toFixed"));
check("PDF AI 코칭 텍스트에 축약 펼침을 적용", pdfSource.includes("expandMoneyAbbreviations(raw)"));
check("시뮬 화면 인라인 렌더에 축약 펼침을 적용", simSource.includes("text = expandMoneyAbbreviations(text)"));
check("카드 데이터 down/sell에 K 축약이 남아 있지 않다", !/\b(down|sell|special|amount):"[^"]*\$[\d,]+(?:\.[\d]+)?[KkMm]\b/.test(simSource));
check("프롬프트가 전체 금액 표기를 지시한다", prompts.WORLDVIEW_RULES.includes("$100K") && prompts.WORLDVIEW_RULES.includes("줄여 쓰지 않는다"));

/* ────────────────────────────────────────────────
   ⑦ 2026-12-06 2차 지시 — 판의 환경과 스페셜 기업가
      시장 온도 · 남의 턴 매수 · 출산 · 기부 가중치
   ──────────────────────────────────────────────── */
console.log("\n[11] 판의 환경 — 시장 온도 · 남의 턴 · 출산 · 기부");

// 시장 온도 — 같은 판에서 MARKET 카드가 몇 번 나왔는지만 다르다
const quietLog = [buy(2, "콘도", 200, 5000), payday(4), passCard(6), payday(8), buy(10, "주택 3/2", 120, 3000), payday(12)];
const hotLog = [buy(2, "콘도", 200, 5000), marketHold(4), passCard(6), marketHold(8), buy(10, "주택 3/2", 120, 3000), otherMarket(12)];
const dQuiet = personas.diagnosePersona(quietLog, base());
const dHot = personas.diagnosePersona(hotLog, base());
check("시장 카드가 드물면 '잠잠'(침체)", dQuiet.metrics.marketTemperature === "잠잠", `${dQuiet.metrics.marketTemperature} ${dQuiet.metrics.marketTurns}/${dQuiet.metrics.totalTurns}`);
check("시장 카드가 잦으면 '과열'", dHot.metrics.marketTemperature === "과열", `${dHot.metrics.marketTemperature} ${dHot.metrics.marketTurns}/${dHot.metrics.totalTurns}`);
check("판의 환경 설명문에 잠잠·과열 뜻이 들어감", dQuiet.metrics.marketTemperatureText.includes("잠잠") && dHot.metrics.marketTemperatureText.includes("과열"));
check("타인 마켓 카드 수를 따로 센다", dHot.metrics.otherMarketCardCount === 1, String(dHot.metrics.otherMarketCardCount));

// 남의 턴 기회 인수 — EXTRA_BUY(권리금) 매수는 '적극적인 투자자'로 잡힌다
const otherTurnLog = [extraBuy(3, "세탁소", 4000, 1000, 250), extraBuy(7, "B&B", 2000, 500, 180), payday(5), payday(9)];
const dOther = personas.diagnosePersona(otherTurnLog, base());
check("남의 턴 기회 인수 2건 기록", dOther.metrics.otherTurnBuyCount === 2, String(dOther.metrics.otherTurnBuyCount));
check("권리금 지불 건수 기록", dOther.metrics.otherTurnBuyPaidCount === 2, String(dOther.metrics.otherTurnBuyPaidCount));
check("남의 턴 인수는 도전성을 올린다", dOther.scores.challenge > personas.diagnosePersona([payday(5), payday(9)], base()).scores.challenge, `${dOther.scores.challenge}`);

// 출산 — 고정지출 증가와 함께 잡힌다 (비서 childCost 100)
const babyLog = [baby(3), payday(5), baby(9), payday(11)];
const dBaby = personas.diagnosePersona(babyLog, base({ jobName: "비서", babies: 2 }));
check("아이 카드 2번 기록", dBaby.metrics.babyCount === 2 && dBaby.metrics.babiesTotal === 2);
check("아이로 늘어난 월 고정지출 $200", dBaby.metrics.babyMonthlyCost === 200, String(dBaby.metrics.babyMonthlyCost));
check("근거에 출산의 양면이 들어감", personas.generatePersonaInsight(dBaby, "테스트").evidence.some((e) => e.includes("돌봄")), "evidence");

// 기부 — charity_yes / charity_no 가중치와 주사위 2개 3턴
const charityLog = [charity(3, true, 500), payday(5), charity(9, false), payday(11)];
const dCharity = personas.diagnosePersona(charityLog, base());
check("기부 카드 2번 중 1번 기부", dCharity.metrics.charityOffers === 2 && dCharity.metrics.charityYesCount === 1 && dCharity.metrics.charityNoCount === 1);
check("기부 뒤 주사위 2개 3턴", dCharity.metrics.charityDiceTurns === 3, String(dCharity.metrics.charityDiceTurns));
check("기부는 도전성에 가산된다", dCharity.scores.challenge > personas.diagnosePersona([payday(5), payday(11)], base()).scores.challenge, `${dCharity.scores.challenge}`);
check("기부 금액 기록", dCharity.metrics.charityDonatedAmount === 500, String(dCharity.metrics.charityDonatedAmount));

// 프롬프트에 네 가지 환경 규칙이 들어간다
check("GAME_CONTEXT_RULES 내보냄", typeof prompts.GAME_CONTEXT_RULES === "string" && prompts.GAME_CONTEXT_RULES.includes("[판의 환경을 읽는 법]"));
check("시장 온도 규칙 (잠잠·침체 / 과열)", prompts.GAME_CONTEXT_RULES.includes("잠잠했거나 침체") && prompts.GAME_CONTEXT_RULES.includes("과열"));
check("남의 턴 규칙 (적극적인 투자자)", prompts.GAME_CONTEXT_RULES.includes("적극적인 투자자"));
check("출산 규칙 (축복임은 사실)", prompts.GAME_CONTEXT_RULES.includes("축복임은 사실"));
check("기부 규칙 (주사위 두 개)", prompts.GAME_CONTEXT_RULES.includes("주사위 두 개"));
check("상세·프리미엄 시스템 프롬프트에 환경 규칙 포함", prompts.PAID_SYSTEM_PROMPT.includes("[판의 환경을 읽는 법]") && prompts.ANALYSIS_SYSTEM_PROMPT.includes("[판의 환경을 읽는 법]"));
check("프리미엄 처방에 스페셜 기업가 갈래", prompts.FEEDBACK_DETAIL[2].includes("스페셜 기업가면") && prompts.PREMIUM_FRAMEWORK.includes("스페셜 기업가면"));
check("성향 규칙이 13종으로 적혀 있다", prompts.FEEDBACK_DETAIL[2].includes("13종") && prompts.DETAIL_FRAMEWORK.includes("13종"));
check("기업가 컨텍스트·환경 블록이 sim에 있다", simSource.includes("info.isSpecial") && simSource.includes("판의 환경"));

console.log("\n[12] 스페셜 기업가 — 판정 경계");
const ent = diagnosed.ENTREPRENEUR?.d;
check("💼 기업가 시나리오 → ENTREPRENEUR", ent?.persona === "ENTREPRENEUR", ent?.persona);
check("기업가 근거: 작은 시드", ent?.metrics.smallSeedStart === true);
check("기업가 근거: 빅딜 권리 판매 1건 $12,000", ent?.metrics.bigDealRightsSaleCount === 1 && ent?.metrics.rightsSaleTotal === 12000);
check("기업가 근거: 남의 턴 1건", ent?.metrics.otherTurnBuyCount === 1);
check("기업가 근거: 빅딜 되팔기 1건", ent?.metrics.bigDealFlipCount === 1);
check("기업가 첫 움직임 = T2", ent?.metrics.entrepreneurFirstTurn === 2, String(ent?.metrics.entrepreneurFirstTurn));
const entInsight = personas.generatePersonaInsight(ent, "테스트");
check("기업가 메시지에 스페셜 이름과 근거", entInsight.diagnosis.includes("기업가") && entInsight.evidence.some((e) => e.includes("권리금")));
check("기업가 근거가 맨 앞에 온다", entInsight.evidence[0].includes("저소득") || entInsight.evidence[0].includes("시작 월급"), entInsight.evidence[0]);

// ① 저소득이 아니면 기업가가 아니다
const entHighIncome = personas.diagnosePersona(diagnosed.ENTREPRENEUR.turnLog, base({
  startSalary: 4600, jobName: "비즈니스 매니저",
  passiveIncome: 320, totalAssets: 60000, totalDebt: 20000, cash: 20000,
  assets: [{ cf: 120, downPay: 500, type: "사업체" }],
}));
check("고소득 출발이면 기업가 아님", entHighIncome.persona !== "ENTREPRENEUR", entHighIncome.persona);

// ② 기회를 만든 기록이 없으면 기업가가 아니다
const noMoves = personas.diagnosePersona(
  [buy(2, "콘도", 200, 5000), buy(5, "주택 3/2", 120, 3000), payday(8), payday(11)],
  base({ startSalary: 2500, jobName: "비서" })
);
check("기회를 만든 기록이 없으면 기업가 아님", noMoves.persona !== "ENTREPRENEUR", noMoves.persona);

// ③ 기업가 패턴은 관망자(회피) 판정을 덮는다 — 기회를 만든 사람에게 회피는 틀리다
const observeEnt = personas.diagnosePersona([
  rights(2, "8가구 주택", 12000), goodPass(4), goodPass(7), payday(9), payday(12),
], base({ startSalary: 2500, jobName: "비서", passiveIncome: 0, totalAssets: 0, totalDebt: 0, cash: 16000, assets: [] }));
check("관망자 조건(매수 0~1 + 좋은 기회 2회 포기)이어도 기업가면 기업가", observeEnt.persona === "ENTREPRENEUR", observeEnt.persona);
check("같은 로그에서 권리 판매가 없으면 관망자", personas.diagnosePersona([
  goodPass(4), goodPass(7), payday(9), payday(12),
], base({ startSalary: 2500, jobName: "비서", passiveIncome: 0, totalAssets: 0, totalDebt: 0, cash: 16000, assets: [] })).persona === "PARALYZED_OBSERVER");

// ④ 그래도 빚 늪 같은 위험 신호가 있으면 경고가 먼저다
const entDebt = personas.diagnosePersona([
  rights(2, "8가구 주택", 12000), extraBuy(4, "세탁소", 3000, 500, 120),
  extraLoan(6, 3000), extraLoan(8, 2000), payday(10), payday(13),
], base({ startSalary: 2500, jobName: "비서", passiveIncome: 120, totalExpense: 2000, totalAssets: 60000, totalDebt: 50000, cash: 100, assets: [{ cf: 120, downPay: 500 }] }));
check("기업가여도 빚 늪 임계치면 경고가 먼저", entDebt.persona === "DEBT_TRAP_DRIFTER", entDebt.persona);

/* ────────────────────────────────────────────────
   ⑬ 단일 스토리형 디브리핑 — 사실 계산기 · 프롬프트 · 파이프라인
      (2026-12-06 케빈 님: "무료·상세·프리미엄으로 나누지 말고 하나로 통일,
       시간 왜곡 · 가장 좋았던 선택 · 놓친 자산 · 현실에서는 기다리지 않아도 된다")
   ──────────────────────────────────────────────── */
console.log("\n[13] 단일 스토리형 디브리핑 (사실 계산 · 프롬프트 · 파이프라인)");

await loadAsModule("src/lib/gameStateEngine.js", "gameStateEngine.mjs");
await loadAsModule("src/lib/freeDebrief.js", "freeDebrief2.mjs");
await loadAsModule(
  "src/lib/portfolioMath.js",
  "portfolioMath.mjs",
  (src) => src.replace(/from "\.\/freeDebrief"/, 'from "./freeDebrief2.mjs"')
);
const story = await loadAsModule(
  "src/lib/debriefStory.js",
  "debriefStory.mjs",
  (src) => src
    .replace(/from "\.\/freeDebrief"/, 'from "./freeDebrief2.mjs"')
    .replace(/from "\.\/gameStateEngine"/, 'from "./gameStateEngine.mjs"')
    .replace(/from "\.\/jobFinance"/, 'from "./jobFinance.mjs"')
    .replace(/from "\.\/portfolioMath"/, 'from "./portfolioMath.mjs"')
);

const jobStory = { name: "비서", salary: 2500, expense: 1700, savings: 700, cashflow: 800, childCost: 200 };
const storyLog = [
  { turn: 1, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", action: "pass", time: 40,
    card: { sub: "주택 3/2", down: "$5,000", price: "$50,000", cf: "+$220" } },
  { turn: 2, cellType: "PAYDAY", dealType: "PAYDAY", action: null, time: 55, card: null },
  { turn: 3, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", action: "buy", time: 70,
    _buyCost: 5000, _cf: 220, _assetType: "부동산", _assetName: "주택 3/2", _assetId: "a1", _loan: 45000,
    card: { sub: "주택 3/2", down: "$5,000", price: "$50,000", cf: "+$220" } },
  { turn: 4, cellType: "DOODAD", dealType: "DOODAD", action: null, time: 90, _amount: 1500,
    card: { sub: "새 TV", amount: "$1,500" } },
  { turn: 5, cellType: "OPPORTUNITY", dealType: "BIG DEAL", action: "pass", time: 110,
    card: { sub: "8가구 주택", down: "$20,000", price: "$200,000", cf: "+$1,250" } },
  { turn: 6, cellType: "MARKET", dealType: "MARKET", action: "sell", time: 300,
    _sellAssetId: "a1", _sellPrice: 65000, _assetCF: 220, card: { sub: "주택 3/2", price: "$65,000" } },
];
const storyGame = {
  job: "비서", jobData: jobStory, cash: 12000, totalCF: 0, totalExpense: 1700, bankLoan: 0,
  assets: [], escaped: false,
};
const facts = story.analyzeGameStory({ turnLog: storyLog, turns: 6, gameSnapshot: storyGame });
const factsText = story.buildStoryFactsText(facts);

check("사실: 초시계가 있으면 시간 기준으로 읽는다", facts.hasTime === true);
check("사실: 1분=1년 — 230초는 3.8년", facts.bestBuy && facts.bestBuy.heldSeconds === 230 && facts.bestBuy.heldYears === 3.8,
  JSON.stringify(facts.bestBuy && { s: facts.bestBuy.heldSeconds, y: facts.bestBuy.heldYears }));
check("사실: 가장 좋았던 선택은 현금흐름 $220 자산", facts.bestBuy && facts.bestBuy.cf === 220);
check("사실: 현금이 없어 못 산 자산의 모자란 돈을 계산", facts.missedUnaffordable.some((m) => m.shortfall === 20000 || m.shortfall === 3500),
  JSON.stringify(facts.missedUnaffordable.map((m) => m.shortfall)));
check("사실: 기회 카드 수와 매수 수", facts.offersSeen === 3 && facts.boughtCount === 1, `${facts.offersSeen}/${facts.boughtCount}`);
check("사실 문장에 초·년이 함께 나온다", factsText.includes("230초 = 3.8년"), factsText.slice(0, 80));
check("사실 금액은 K 축약 없이 전체 숫자", !/\$\d+(\.\d+)?[KkMm]\b/.test(factsText), "축약 발견");
check("사실 문장에 '과잉'이 없다", !factsText.includes("과잉"));
check("카드 라벨은 부동산이면 착수금", story.storyDealLabel({ sub: "주택 3/2", down: "$5,000", price: "$50,000" }) === "착수금 $5,000짜리 주택 3/2");

// 살 돈이 있었는데 넘긴 자산 — 샀다면 달라졌을 숫자
const affordLog = [
  { turn: 1, cellType: "PAYDAY", dealType: "PAYDAY", action: null, time: 30, _payAmount: 5000, card: null },
  { turn: 2, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", action: "pass", time: 60,
    card: { sub: "콘도", down: "$4,000", price: "$40,000", cf: "+$160" } },
];
const affordGame = { job: "의사", jobData: { name: "의사", salary: 13200, expense: 8300, savings: 3500, cashflow: 0, childCost: 300 },
  cash: 9000, totalCF: 0, totalExpense: 8300, bankLoan: 0, assets: [] };
const afford = story.analyzeGameStory({ turnLog: affordLog, turns: 2, gameSnapshot: affordGame });
check("살 돈이 있었는데 넘긴 자산을 따로 가른다", afford.missedAffordable.length === 1 && afford.missedAffordable[0].name === "콘도");
check("샀다면 달라졌을 현금·현금흐름을 숫자로 준다",
  afford.missedAffordable[0].cashAfter === afford.missedAffordable[0].cash - 4000 && afford.missedAffordable[0].cfAfter === 160,
  JSON.stringify(afford.missedAffordable[0]));

// 시간 기록이 없는 옛 저장본 — 턴 수로 환산하고 초를 지어내지 않는다
const noTime = story.analyzeGameStory({ turnLog: storyLog.map((t) => ({ ...t, time: null })), turns: 6, gameSnapshot: storyGame });
check("시간 기록이 없으면 턴 수로 환산", noTime.hasTime === false && noTime.bestBuy?.holdBasis === "turns" && noTime.bestBuy.heldYears > 0,
  JSON.stringify(noTime.bestBuy && { basis: noTime.bestBuy.holdBasis, y: noTime.bestBuy.heldYears }));
check("시간이 없으면 '초'를 만들지 않는다", !story.buildStoryFactsText(noTime).includes("초 = "), "");

// 자리를 비운 시간은 판의 시간이 아니다 — 결정 사이는 최대 5분까지만 센다
const idleLog = [
  { turn: 1, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", action: "pass", time: 30, card: { sub: "테슬라", price: "$20", cf: "0" } },
  { turn: 2, cellType: "PAYDAY", dealType: "PAYDAY", action: null, time: 90, card: null },
  { turn: 3, cellType: "OPPORTUNITY", dealType: "SMALL DEAL", action: "buy", time: 150, _buyCost: 20, _cf: 0, _assetId: "s1", _shares: 1, _stockPrice: 20, card: { sub: "테슬라", price: "$20" } },
  { turn: 4, cellType: "MARKET", dealType: "MARKET", action: "sell", time: 70100, _sellAssetId: "s1", _sellPrice: 30, card: { sub: "테슬라", price: "$30" } },
];
const idle = story.analyzeGameStory({ turnLog: idleLog, turns: 4, gameSnapshot: storyGame });
check("자리를 비운 시간(19시간)은 5분으로 자른다", idle.elapsedMinutes === 7, String(idle.elapsedMinutes));
check("그래도 보유 시간은 초·년으로 남는다", idle.buys[0].heldSeconds === 300 && idle.buys[0].heldYears === 5);

// 프롬프트 · 파이프라인
check("스토리 프롬프트를 내보낸다", typeof prompts.STORY_SYSTEM_PROMPT === "string" && prompts.STORY_SYSTEM_PROMPT.length > 2000);
check("스토리 프롬프트: 다섯 가지 뼈대", ["시간의 왜곡", "가장 좋았던 선택", "놓친 자산", "스쳐 간 기회", "현실에서는 기다리지 않아도 된다"]
  .every((k) => prompts.STORY_SYSTEM_PROMPT.includes(k)), "뼈대 누락");
check("스토리 프롬프트: 티어·가격 금지", prompts.STORY_SYSTEM_PROMPT.includes("가격·결제·무료·프리미엄 같은 말을 쓰지 않는다"));
check("스토리 프롬프트: 일상어 지시", prompts.STORY_SYSTEM_PROMPT.includes("기회를 잡는 사람과 놓치는 사람") && prompts.STORY_SYSTEM_PROMPT.includes("무리하게 빚내는 도전자"));
check("스토리 프롬프트: '과잉' 금지", prompts.STORY_SYSTEM_PROMPT.includes('"과잉"이라는 말은 쓰지 않는다'));
check("스토리 프롬프트: 전체 금액 표기", prompts.STORY_SYSTEM_PROMPT.includes("$100,000처럼 쉼표를 넣은 전체 숫자"));
check("세계관: 돈과 마음 규칙 내보냄", prompts.WORLDVIEW_RULES.includes("[돈과 마음]") && prompts.WORLDVIEW_RULES.includes("조금 더 인내한다"));
check("스토리 프롬프트: 여섯 번째 축 — 돈이 만드는 마음", prompts.STORY_SYSTEM_PROMPT.includes("돈이 만드는 마음"));
check("스토리 2회차: 마음의 축 포함", prompts.STORY_SYSTEM_PROMPT.includes("[반드시 담을 여섯 가지"));
const storyUser = prompts.buildStoryUserPrompt({ version: "2026", turns: 6, simText: "T1 ...", factsText, startAge: 25, part: 1 });
check("스토리는 두 회차로 나눠 쓴다 (1/2)", storyUser.includes("앞부분(1/2)"));
check("2회차는 이어서 시작한다 (2/2)", prompts.buildStoryUserPrompt({ version: "2026", turns: 6, simText: "T1", factsText, startAge: 25, part: 2, previousTail: "…마지막 문장" }).includes("뒷부분(2/2)"));
check("스토리 user 프롬프트에 계산된 사실이 들어간다", storyUser.includes(factsText) && storyUser.includes("230초 = 3.8년"));
const storyPlan = pipeline.buildStoryPipeline({});
check("스토리 파이프라인: 1단계 GPT → 2단계 Opus", storyPlan.stage1.provider === "openai" && storyPlan.stage2.model.includes("opus"));
check("스토리 파이프라인: Opus 막히면 Sonnet", storyPlan.fallbackWriter.model.includes("sonnet"));

const simStorySrc = fs.readFileSync(path.join(ROOT, "src/components/CashflowCoachingSim.jsx"), "utf8");
check("sim: 단일 스토리 생성 함수를 내보낸다", simStorySrc.includes("export async function generateUnifiedDebrief"));
check("sim: 사실 계산기를 쓴다", simStorySrc.includes("analyzeGameStory(") && simStorySrc.includes("buildStoryFactsText("));
check("성향 컨텍스트는 별도 페르소나 섹션을 만들지 말라고 한다", simStorySrc.includes("buildStoryPersonaContext") && simStorySrc.includes("별도 섹션·제목·이미지·카드·인용 블록을 만들지 않는다"));
check("sim: 인라인 디브리핑은 하나의 컴포넌트를 쓴다", simStorySrc.includes("<UnifiedDebrief"));
check("sim: 무료 요약·티어 카드 화면이 사라졌다", !simStorySrc.includes("DebriefUpgradeCards") && !simStorySrc.includes("FreeSummaryCard"));
const mySrc = fs.readFileSync(path.join(ROOT, "src/components/MyHistoryTab.jsx"), "utf8");
check("내 이력: 티어 3종 카드가 사라졌다", !mySrc.includes('label: "무료(자동)"') && !mySrc.includes('label: "프리미엄"'));
check("내 이력: 단일 스토리 생성기를 쓴다", mySrc.includes("generateUnifiedDebrief("));
const shareSrc = fs.readFileSync(path.join(ROOT, "src/app/share/[token]/page.jsx"), "utf8");
check("공유 화면: 단일 스토리 본문", shareSrc.includes("StoryText") && !shareSrc.includes("이 게임이 가르쳐 준 5가지"));
const adminSrc = fs.readFileSync(path.join(ROOT, "src/components/AdminPanel.jsx"), "utf8");
check("관리자: 디브리핑 티어 버튼이 사라졌다", !adminSrc.includes('label: "상세"') && adminSrc.includes("generateUnifiedDebrief("));
const unlockSrc = fs.readFileSync(path.join(ROOT, "src/components/UnifiedDebrief.jsx"), "utf8");
check("비밀번호 모달을 거쳐 시작한다", unlockSrc.includes("<DebriefUnlockModal"));

console.log(`\n결과: ${pass} 통과 · ${failures.length} 실패`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
