import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  OPENAI_CHAT_URL,
  allowedOpenAiModels,
  buildOpenAiPayload,
  normalizeOpenAiResponse,
} from "@/lib/llmProviders";

/**
 * POST /api/feedback
 *
 * LLM API 프록시. 로그인한 Supabase 사용자만 호출할 수 있습니다.
 *
 * 2026-12-06: 두 제공자를 함께 받는다.
 *   provider: "anthropic"(기본) | "openai"
 *   - 디브리핑은 GPT(분석) → Claude(집필) 2단으로 돈다. 이 라우트는 한 번에 한 단계만
 *     호출하고, 순서·폴백은 화면 코드(src/lib/feedbackPipeline.js)가 정한다.
 *   - OpenAI 응답은 Anthropic 응답과 같은 모양({ content: [{ type: "text" }] })으로
 *     정규화해 돌려준다. 그래서 부르는 쪽 파서는 제공자를 구분하지 않는다.
 *   - OPENAI_API_KEY가 없으면 503 + code "OPENAI_KEY_MISSING"으로 알리고,
 *     화면은 Claude 단독으로 계속한다(키 값은 읽지도, 남기지도 않는다).
 *
 * 보안 (2026-11):
 * - Authorization: Bearer <supabase access_token> 필수 검증 → 무인증 크레딧 소진 차단
 * - 모델 화이트리스트 / max_tokens 상한 / messages 구조·길이 검증
 * - CORS: 와이드 오픈 제거. 동일 출처 또는 허용된 도메인만 preflight 통과
 */

// ─── 허용 모델 ───
//  기본 허용 목록은 그대로 두고, 필요할 때 모델을 바꿀 수 있도록
//  환경변수(NEXT_PUBLIC_CLAUDE_SONNET_MODEL / NEXT_PUBLIC_CLAUDE_OPUS_MODEL)로
//  지정된 모델을 허용 목록에 자동으로 더한다. (기본값이 그대로면 동작은 예전과 같다)
//
// 2026-12-05: claude-sonnet-4-5는 2026-11-30부로 은퇴(404). 권장 대체 모델로 교체.
//   Sonnet 4.5 → claude-sonnet-5-5 / Opus 4.5 → claude-opus-5-5
const BASE_ALLOWED_MODELS = [
  "claude-sonnet-5-5",
  "claude-sonnet-5",
  "claude-opus-5-5",
  "claude-opus-5",
  // 구 모델 — 이미 은퇴했지만 예전 클라이언트가 보내면 404 사유가 그대로 전달되도록 남겨 둔다
  "claude-sonnet-4-5",
  "claude-sonnet-4-5-20250929",
  "claude-opus-4-5",
  "claude-opus-4-5-20251101",
];

function getAllowedModels() {
  const set = new Set(BASE_ALLOWED_MODELS);
  for (const v of [
    process.env.NEXT_PUBLIC_CLAUDE_SONNET_MODEL,
    process.env.NEXT_PUBLIC_CLAUDE_OPUS_MODEL,
  ]) {
    if (typeof v === "string" && v.trim()) set.add(v.trim());
  }
  return set;
}

const ALLOWED_PROVIDERS = new Set(["anthropic", "openai"]);

const MAX_TOKENS_LIMIT = 8192;      // 코드상 최대 사용치 (프런트엔드 8192)
const DEFAULT_MAX_TOKENS = 2500;
const MAX_MESSAGES = 8;
const ALLOWED_MESSAGE_ROLES = new Set(["user", "assistant"]);
const MAX_SYSTEM_CHARS = 60000;          // 시스템 프롬프트 상한
const MAX_TOTAL_CONTENT_CHARS = 300000;  // system + messages 전체 텍스트 상한

// ─── CORS 허용 출처 ───
function allowedOrigins() {
  const list = new Set(["https://cashflow-coach.vercel.app"]);
  const prodDomain = process.env.NEXT_PUBLIC_PROD_DOMAIN;
  if (prodDomain) {
    prodDomain
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((domain) => {
        if (domain.startsWith("http://") || domain.startsWith("https://")) {
          list.add(domain.replace(/\/$/, ""));
        } else {
          list.add(`https://${domain.replace(/\/$/, "")}`);
        }
      });
  }
  return list;
}

function resolveOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const normalized = origin.replace(/\/$/, "");
  const list = allowedOrigins();
  // 로컬 개발(localhost / 127.0.0.1)은 허용
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
    return normalized;
  }
  return list.has(normalized) ? normalized : "DENIED";
}

// ─── messages 구조 검증 ───
function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return "messages는 1개 이상의 배열이어야 합니다.";
  }
  if (messages.length > MAX_MESSAGES) {
    return `messages는 최대 ${MAX_MESSAGES}개까지 허용됩니다.`;
  }

  let totalChars = 0;
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") {
      return "messages 항목이 올바르지 않습니다.";
    }
    if (!ALLOWED_MESSAGE_ROLES.has(msg.role)) {
      return "messages의 role은 user 또는 assistant만 허용됩니다.";
    }

    const content = msg.content;
    if (typeof content === "string") {
      totalChars += content.length;
      continue;
    }
    if (Array.isArray(content)) {
      if (content.length === 0 || content.length > 20) {
        return "messages content 블록 개수가 올바르지 않습니다.";
      }
      for (const block of content) {
        if (!block || typeof block !== "object" || block.type !== "text") {
          return "messages content는 text 블록만 허용됩니다.";
        }
        if (typeof block.text !== "string") {
          return "messages content의 text가 올바르지 않습니다.";
        }
        totalChars += block.text.length;
      }
      continue;
    }
    return "messages의 content 형식이 올바르지 않습니다.";
  }

  if (totalChars > MAX_TOTAL_CONTENT_CHARS) {
    return "요청 본문이 허용 크기를 초과했습니다.";
  }
  return null;
}

// ─── 로그인 사용자 검증 ───
async function authenticate(request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!token) {
    return { error: "인증 토큰 없음. 로그인 후 이용해주세요.", status: 401 };
  }
  if (!supabaseUrl || !anonKey) {
    console.error("[feedback] Supabase 환경변수 누락");
    return { error: "서버 설정 오류", status: 500 };
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    return { error: "유효하지 않은 인증입니다. 다시 로그인해주세요.", status: 401 };
  }
  return { user };
}

function corsHeaders(request) {
  const origin = resolveOrigin(request);
  if (!origin || origin === "DENIED") return {};
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
  };
}

function jsonError(request, message, status, extra = {}) {
  return NextResponse.json(
    { error: { message, ...extra } },
    { status, headers: corsHeaders(request) }
  );
}

// ─── OpenAI 호출 ───
async function callOpenAi({ model, maxTokens, system, messages, json = false }) {
  const send = (useJson) => fetch(OPENAI_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(buildOpenAiPayload({ model, maxTokens, system, messages, json: useJson })),
  });

  let response = await send(json);
  let data = null;
  try {
    data = await response.json();
  } catch (_) {
    data = null;
  }

  // 모델이 response_format을 지원하지 않으면(보통 400) 그 옵션만 빼고 한 번 더 부른다.
  // json 형식 강제는 "있으면 좋은" 보조 수단이라, 없다고 호출을 실패시키지 않는다.
  if (json && !response.ok && response.status === 400
    && /response_format|json_object|json mode/i.test(String(data?.error?.message || ""))) {
    console.warn("[feedback] 모델이 response_format을 지원하지 않아 옵션 없이 재시도합니다");
    response = await send(false);
    data = null;
    try {
      data = await response.json();
    } catch (_) {
      data = null;
    }
  }

  if (!response.ok) {
    // 401은 제공자 쪽 키 오류다. 우리 서버의 로그인 401과 섞이지 않게 502로 올린다.
    const status = response.status === 401 ? 502 : response.status;
    console.error("[feedback] OpenAI API error:", response.status, data?.error?.message || "");
    return {
      ok: false,
      status,
      message: response.status === 401
        ? "OpenAI 인증 오류 (서버 키 확인 필요)"
        : (data?.error?.message || `OpenAI API 오류 (${response.status})`),
    };
  }

  return { ok: true, data: normalizeOpenAiResponse(data, model) };
}

export async function POST(request) {
  try {
    // 1) 인증 (본문 파싱 전에 수행 → 무인증 요청은 항상 401)
    const auth = await authenticate(request);
    if (auth.error) {
      return jsonError(request, auth.error, auth.status);
    }

    // 2) 본문 파싱
    let body;
    try {
      body = await request.json();
    } catch (_) {
      return jsonError(request, "요청 본문이 올바른 JSON이 아닙니다.", 400);
    }

    const { model, max_tokens, system, messages } = body || {};
    const provider = body?.provider === undefined || body?.provider === null
      ? "anthropic"
      : String(body.provider);

    // 3-0) 제공자 확인
    if (!ALLOWED_PROVIDERS.has(provider)) {
      return jsonError(request, "허용되지 않은 provider입니다.", 400);
    }

    // 3) 모델 화이트리스트 (기본 목록 + 환경변수 모델)
    const allowed = provider === "openai" ? allowedOpenAiModels(process.env) : getAllowedModels();
    if (!model || typeof model !== "string" || !allowed.has(model)) {
      return jsonError(request, "허용되지 않은 model입니다.", 400);
    }

    // 4) max_tokens 상한
    let tokens = DEFAULT_MAX_TOKENS;
    if (max_tokens !== undefined && max_tokens !== null) {
      if (!Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > MAX_TOKENS_LIMIT) {
        return jsonError(request, `max_tokens는 1~${MAX_TOKENS_LIMIT} 사이의 정수여야 합니다.`, 400);
      }
      tokens = max_tokens;
    }

    // 5) system 검증
    if (system !== undefined && system !== null) {
      if (typeof system !== "string") {
        return jsonError(request, "system은 문자열이어야 합니다.", 400);
      }
      if (system.length > MAX_SYSTEM_CHARS) {
        return jsonError(request, "system 프롬프트가 허용 크기를 초과했습니다.", 400);
      }
    }

    // 6) messages 검증
    const msgError = validateMessages(messages);
    if (msgError) {
      return jsonError(request, msgError, 400);
    }

    // 7) 제공자별 API 키 확인 — OpenAI 키가 없으면 화면이 Claude 단독으로 이어 갈 수 있게 알린다
    if (provider === "openai") {
      if (!process.env.OPENAI_API_KEY) {
        return jsonError(
          request,
          "OpenAI 키가 아직 설정되지 않았습니다. Claude 단독으로 계속합니다.",
          503,
          { code: "OPENAI_KEY_MISSING", provider: "openai" }
        );
      }
      const result = await callOpenAi({ model, maxTokens: tokens, system, messages, json: body?.json === true });
      if (!result.ok) {
        return jsonError(request, result.message, result.status, { provider: "openai" });
      }
      return NextResponse.json(result.data, { headers: corsHeaders(request) });
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      console.error("ANTHROPIC_API_KEY 환경변수가 설정되지 않았습니다.");
      return jsonError(
        request,
        "서버 설정 오류: API 키 없음",
        500,
        { code: "ANTHROPIC_KEY_MISSING", provider: "anthropic" }
      );
    }

    // 8) Anthropic API 호출
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: tokens,
        system: system || undefined,
        messages,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Anthropic API error:", response.status, data);
      return NextResponse.json(
        { error: data.error || { message: `API 오류 (${response.status})` } },
        { status: response.status, headers: corsHeaders(request) }
      );
    }

    // 성공 응답 반환
    return NextResponse.json(data, { headers: corsHeaders(request) });
  } catch (e) {
    console.error("Proxy error:", e);
    return NextResponse.json(
      { error: { message: e.message || "서버 오류" } },
      { status: 500 }
    );
  }
}

export async function GET() {
  // 제공자 키가 서버에 준비돼 있는지만 알려 준다 (키 값은 절대 내보내지 않음).
  // 화면은 이걸로 "GPT부터 부를지, Claude로 바로 갈지"를 첫 요청 전에 정한다.
  return NextResponse.json(
    {
      ok: true,
      providers: {
        openai: !!process.env.OPENAI_API_KEY,
        anthropic: !!process.env.ANTHROPIC_API_KEY,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// CORS preflight — 허용된 출처만 통과
export async function OPTIONS(request) {
  const origin = resolveOrigin(request);
  if (origin === "DENIED") {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "600",
    },
  });
}
