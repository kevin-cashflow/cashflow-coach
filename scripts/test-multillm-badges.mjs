#!/usr/bin/env node
/**
 * test-multillm-badges.mjs — 2026-12-06 배포 전 단위 테스트
 *
 *  ① 2단 파이프라인 분기(무료/상세/프리미엄)와 프롬프트 조립
 *  ② 8대 성향 배지 '고안정 / 저안정' ↔ 지도 X좌표 (2026-12-06 A안 복원 후 상태)
 *     — 배지↔위치가 반대인 4종은 '밸런스 조정 대상'으로 목록을 고정한다.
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
const personas = await loadAsModule(
  "src/components/pdf/personaDiagnosis.js",
  "personaDiagnosis.mjs",
  (s) =>
    s.replace(
      'import { estimateSalary, estimateTotalExpense } from "@/lib/jobFinance";',
      "const estimateSalary = () => 0;\nconst estimateTotalExpense = () => 0;"
    )
);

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
   ④ 8대 성향 배지(고안정 / 저안정) ↔ 지도 X좌표
      — 2026-12-06 A안(지키는 형/움직이는 형)은 케빈 님 지시로 이전 표기로 복원했다.
        복원 상태에서 배지와 지도 위치가 반대인 4종은 '밸런스 조정 대상'으로 목록을 고정한다.
   ──────────────────────────────────────────────── */
console.log("\n[4] 배지 '고안정 / 저안정' ↔ 지도 X좌표 (복원 상태)");

const BADGE_KEEP = "고안정";
const BADGE_MOVE = "저안정";
const rows = Object.values(personas.PERSONAS);
check("성향 8종", rows.length === 8, String(rows.length));

for (const p of rows) {
  const parts = String(p.classification || "").split("/").map((s) => s.trim());
  const badge = parts[1] || "";
  check(`${p.name}: 배지 ${badge || "(없음)"} (X ${p.map.x0}~${p.map.x1})`, badge === BADGE_KEEP || badge === BADGE_MOVE);
}

const keepCount = rows.filter((p) => p.classification.includes(BADGE_KEEP)).length;
const moveCount = rows.filter((p) => p.classification.includes(BADGE_MOVE)).length;
check("고안정 4명 · 저안정 4명", keepCount === 4 && moveCount === 4, `${keepCount}/${moveCount}`);

// 지도 좌표 자체가 8명을 겹치지 않게 덮는지
const area = rows.reduce((sum, p) => sum + (p.map.x1 - p.map.x0) * (p.map.y1 - p.map.y0), 0);
check("바운더리 면적 10000 (겹침·빈틈 없음)", Math.round(area) === 10000, String(Math.round(area)));

// 복원 상태의 '배지 ↔ 지도 위치 반대' 목록 — 밸런스에서 하나씩 정할 대상
const badgeMapMismatch = rows
  .filter((p) => {
    const badge = String(p.classification || "").split("/").map((s) => s.trim())[1] || "";
    const midX = (p.map.x0 + p.map.x1) / 2;
    return (badge === BADGE_MOVE) !== (midX >= 50);
  })
  .map((p) => p.key)
  .sort();
const KNOWN_MISMATCH = [
  "ANXIOUS_ACHIEVER",
  "DILIGENT_SAVER",
  "OPTIMISTIC_EXPLORER",
  "STRATEGIC_BUILDER",
].sort();
check(
  "배지↔위치 반대 4종이 그대로 (성실한 저축가·여유로운 탐험가·신중한 성취자·전략적 레버리지)",
  JSON.stringify(badgeMapMismatch) === JSON.stringify(KNOWN_MISMATCH),
  badgeMapMismatch.join(", ") || "없음"
);
check(
  "나머지 4종은 배지와 위치가 일치",
  rows.filter((p) => !KNOWN_MISMATCH.includes(p.key)).every((p) => {
    const badge = String(p.classification || "").split("/").map((s) => s.trim())[1] || "";
    return (badge === BADGE_MOVE) === ((p.map.x0 + p.map.x1) / 2 >= 50);
  })
);

// 라벨 복원 확인 — 화면·PDF·프롬프트 소스 전체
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
check("카드 부제가 'X축 안정 → 도전'", (srcAll.match(/X축 안정 → 도전/g) || []).length >= 3, String((srcAll.match(/X축 안정 → 도전/g) || []).length));
check("PDF 칩은 classification을 그대로 씀", fs.readFileSync(path.join(ROOT, "src/components/pdf/DebriefStorybookPDF.jsx"), "utf8").includes("{classification}"));

console.log(`\n결과: ${pass} 통과 · ${failures.length} 실패`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
