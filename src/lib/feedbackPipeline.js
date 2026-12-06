/**
 * feedbackPipeline.js — 디브리핑 LLM 파이프라인 설계도 (2026-12-06 확정)
 *
 * 케빈 님이 확정한 2단 협업 구조를 한 곳에 적어 두고, 화면 코드는 여기서
 * '어떤 모델로 어떤 순서로 부를지'만 받아 쓴다. 순수 함수라 단위 테스트로
 * 무료·상세·프리미엄 분기를 그대로 검증할 수 있다.
 *
 *   무료(거울)          gpt-6-luna                     ─┐ 총평 JSON
 *                       (실패 시 Claude Sonnet 폴백)    ─┘
 *   상세(지도)          1단계 gpt-6.2-sol → 2단계 Claude Sonnet
 *   프리미엄(처방·동행)  1단계 gpt-6.2-sol → 2단계 Claude Opus
 */

export const DEFAULT_GPT_FREE_MODEL = "gpt-6-luna";
export const DEFAULT_GPT_ANALYSIS_MODEL = "gpt-6.2-sol";
export const DEFAULT_SONNET_MODEL = "claude-sonnet-5-5";
export const DEFAULT_OPUS_MODEL = "claude-opus-5-5";

/** 1단계(분석가)가 쓸 최대 토큰 — 재료만 뽑으므로 2단계보다 작다 */
export const ANALYZER_MAX_TOKENS = { 1: 1800, 2: 2800 };

/** 티어를 1(상세)·2(프리미엄)로 정규화 — 그 밖의 값은 프리미엄 */
export function normalizePaidTier(tier) {
  return Number(tier) === 1 ? 1 : 2;
}

/**
 * 유료(상세·프리미엄) 2단 파이프라인.
 * @param {number} tier 1 = 상세, 2 = 프리미엄
 * @param {{analysis?:string, sonnet?:string, opus?:string}} models
 */
export function buildPaidPipeline(tier, models = {}) {
  const t = normalizePaidTier(tier);
  const isPremium = t === 2;
  return {
    tier: t,
    label: isPremium ? "프리미엄 (처방과 동행)" : "상세 (지도)",
    stage1: {
      role: "analyze",
      provider: "openai",
      model: models.analysis || DEFAULT_GPT_ANALYSIS_MODEL,
      maxTokens: ANALYZER_MAX_TOKENS[t],
    },
    stage2: {
      role: "write",
      provider: "anthropic",
      model: isPremium
        ? models.opus || DEFAULT_OPUS_MODEL
        : models.sonnet || DEFAULT_SONNET_MODEL,
    },
    fallback: {
      // 1단계가 없거나 실패하면 2단계만으로 쓴다 (Claude 단독 = 예전 동작)
      stage2Only: true,
    },
  };
}

/**
 * 단일 스토리형 디브리핑 파이프라인 (2026-12-06).
 *   무료·상세·프리미엄을 나누지 않고 긴 이야기 한 편을 쓴다.
 *   1단계 gpt-6.2-sol(사실 정리) → 2단계 Claude Opus(집필).
 *   1단계가 없거나 실패하면 Opus 단독, Opus가 막히면 Sonnet으로 한 번 더.
 */
export function buildStoryPipeline(models = {}) {
  return {
    tier: 2,
    label: "디브리핑 스토리",
    stage1: {
      role: "analyze",
      provider: "openai",
      model: models.analysis || DEFAULT_GPT_ANALYSIS_MODEL,
      maxTokens: 2800,
    },
    stage2: {
      role: "write",
      provider: "anthropic",
      model: models.opus || DEFAULT_OPUS_MODEL,
    },
    fallbackWriter: {
      provider: "anthropic",
      model: models.sonnet || DEFAULT_SONNET_MODEL,
    },
  };
}

/**
 * 무료 총평 JSON 파이프라인 — GPT 먼저, 실패하면 Claude Sonnet.
 * @param {{free?:string, sonnet?:string}} models
 */
export function buildFreePipeline(models = {}) {
  return {
    tier: 0,
    label: "무료 (거울)",
    stage1: {
      role: "analyze-json",
      provider: "openai",
      model: models.free || DEFAULT_GPT_FREE_MODEL,
    },
    fallback: {
      provider: "anthropic",
      model: models.sonnet || DEFAULT_SONNET_MODEL,
    },
  };
}

/**
 * 이 실패에서 Claude로 폴백해도 되는지 (클라이언트 판단).
 * 401은 로그인 세션 문제이므로 폴백하지 않고 로그인 안내를 띄운다.
 */
export function canFallbackToClaude(status) {
  return Number(status) !== 401;
}

/** 이 실패가 'OpenAI 키 없음'인지 — true면 탭이 살아 있는 동안 GPT 호출을 건너뛴다 */
export function isOpenAiKeyMissing(status, errorCode) {
  return status === 503 || errorCode === "OPENAI_KEY_MISSING";
}

/**
 * 서버에 어떤 제공자 키가 준비돼 있는지 미리 물어본다 (2026-12-06).
 *
 * 이유: 키가 없는데도 매번 GPT를 먼저 부르면 503 실패 왕복(요청 + 인증 + 응답)을
 * 한 번 거친 뒤에야 Claude로 넘어간다. 화면이 뜰 때 한 번만 물어보고,
 * 준비된 제공자가 아니면 처음부터 그 제공자로 직행하게 하려는 것.
 *
 * 반환: Promise<{openai:boolean, anthropic:boolean} | null> — 실패하면 null(예전 동작 그대로)
 */
let _capabilitiesPromise = null;
export function primeProviderCapabilities() {
  if (typeof fetch === "undefined") return Promise.resolve(null);
  if (_capabilitiesPromise) return _capabilitiesPromise;
  _capabilitiesPromise = fetch("/api/feedback", { method: "GET", cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d && d.providers ? d.providers : null))
    .catch(() => null);
  return _capabilitiesPromise;
}
