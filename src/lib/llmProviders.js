/**
 * llmProviders.js — 두 LLM 제공자(Anthropic·OpenAI)를 같은 모양으로 다루는 순수 헬퍼
 *
 * 이 파일은 서버(`/api/feedback`)에서만 쓴다. 키 값은 절대 읽거나 로그로 남기지 않는다.
 *
 * 2026-12-06 확정 구조 (케빈 님):
 *   무료(거울)        gpt-6-luna                     → 실패하면 Claude Sonnet 폴백
 *   상세(지도)        1단계 gpt-6.2-sol → 2단계 Claude Sonnet 집필
 *   프리미엄(처방·동행) 1단계 gpt-6.2-sol → 2단계 Claude Opus 집필
 *
 * OpenAI 호출은 Chat Completions 한 가지 형태만 쓴다. 응답은 Anthropic 응답과 같은
 * 모양(`{ content: [{ type: 'text', text }] }`)으로 정규화해, 프런트엔드가 제공자를
 * 구분하지 않고 같은 파서를 쓰게 한다.
 */

export const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";

// 기본 허용 모델 — 환경변수로 바꾸면 그 모델도 함께 허용된다.
export const BASE_OPENAI_MODELS = ["gpt-6-luna", "gpt-6.2-sol"];

/** 허용할 OpenAI 모델 집합 (기본 2종 + 환경변수 지정분) */
export function allowedOpenAiModels(env = {}) {
  const set = new Set(BASE_OPENAI_MODELS);
  for (const v of [
    env.OPENAI_FREE_MODEL,
    env.OPENAI_ANALYSIS_MODEL,
    env.NEXT_PUBLIC_OPENAI_FREE_MODEL,
    env.NEXT_PUBLIC_OPENAI_ANALYSIS_MODEL,
    env.OPENAI_MODEL,
  ]) {
    if (typeof v === "string" && v.trim()) set.add(v.trim());
  }
  return set;
}

/** system + messages(Anthropic 모양) → OpenAI messages 배열 */
export function toOpenAiMessages({ system, messages }) {
  const out = [];
  if (typeof system === "string" && system.trim()) {
    out.push({ role: "system", content: system });
  }
  for (const msg of Array.isArray(messages) ? messages : []) {
    const content =
      typeof msg?.content === "string"
        ? msg.content
        : (Array.isArray(msg?.content) ? msg.content : [])
            .filter((b) => b && b.type === "text" && typeof b.text === "string")
            .map((b) => b.text)
            .join("\n");
    if (!content) continue;
    out.push({ role: msg.role === "assistant" ? "assistant" : "user", content });
  }
  return out;
}

/** OpenAI 요청 본문 — 새 모델은 max_completion_tokens를 쓴다 */
export function buildOpenAiPayload({ model, maxTokens, system, messages, json = false }) {
  const payload = {
    model,
    max_completion_tokens: maxTokens,
    messages: toOpenAiMessages({ system, messages }),
  };
  // JSON만 받아야 하는 호출 — 모델이 지원하면 형식을 강제한다.
  // (지원하지 않는 모델이면 라우트에서 이 옵션만 빼고 한 번 더 부른다)
  if (json) payload.response_format = { type: "json_object" };
  return payload;
}

/** OpenAI 응답 → Anthropic 모양으로 정규화 */
export function normalizeOpenAiResponse(data, fallbackModel = "") {
  const choice = Array.isArray(data?.choices) ? data.choices[0] : null;
  const text = choice?.message?.content ?? "";
  return {
    id: data?.id || null,
    type: "message",
    role: "assistant",
    model: data?.model || fallbackModel,
    provider: "openai",
    content: [{ type: "text", text: String(text || "") }],
    stop_reason: choice?.finish_reason || null,
    usage: data?.usage || null,
  };
}

/** 이 실패가 'OpenAI 키가 아예 없다'인지 — 있으면 이후 호출은 건너뛴다 */
export function isOpenAiKeyMissing(status, errorCode) {
  return status === 503 || errorCode === "OPENAI_KEY_MISSING";
}

/**
 * 이 실패에서 Claude 단독으로 넘어가도 되는지.
 * 401은 우리 서버의 로그인 인증 실패이므로 폴백하지 않고 그대로 알린다.
 */
export function canFallbackToClaude(status) {
  return Number(status) !== 401;
}
