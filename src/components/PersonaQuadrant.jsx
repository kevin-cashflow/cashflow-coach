"use client";

/**
 * PersonaQuadrant.jsx — 다회 플레이 성향 궤적 (사분면 차트)
 *
 * Drawings.jsx와 같은 손그림 톤(크림 종이, 에메랄드·황토·테라코타 잉크)으로 그린 SVG 차트.
 *  · X축 = 안정성(S), Y축 = 성취도(A) 0~100
 *  · 점 = 한 판, 점 크기 = 행동력(활동성)
 *  · 점들을 부드러운 베지어 점선 화살표로 이어 "1회차 → 2회차 → 3회차…" 변화를 한눈에 본다
 *  · 사분면마다 수채 워시 + 작은 손그림(새싹·저금통·나침반·열쇠), 모서리엔 이름 배지
 *
 * 사용:
 *   <PersonaTrajectoryCard points={points} summary={...} />
 *   <PersonaQuadrantChart points={points} />
 */

import { useEffect, useId, useRef, useState } from "react";
import { Doodle, INK } from "./Drawings";

/* ── 사분면 정의 ─────────────────────────────────────────── */
const QUADRANTS = [
  { key: "MASTER", corner: "tr", short: "완성형 설계자", tone: INK.emerald, icon: "crown" },
  { key: "EXPLORER", corner: "tl", short: "여유로운 탐험가", tone: INK.blue, icon: "compass" },
  { key: "ANXIOUS", corner: "br", short: "신중한 성취자", tone: INK.gold, icon: "shield" },
  { key: "CHALLENGER", corner: "bl", short: "성장이 필요한 도전가", tone: INK.clay, icon: "sprout" },
];

/* ── 캔버스 · 여백 ──────────────────────────────────────── */
const W = 360;
const H = 356;
const PAD = { left: 44, right: 16, top: 44, bottom: 68 };
const PLOT_W = W - PAD.left - PAD.right; // 300
const PLOT_H = H - PAD.top - PAD.bottom; // 244
const PLOT_RIGHT = PAD.left + PLOT_W;
const PLOT_BOTTOM = PAD.top + PLOT_H;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const px = (s) => PAD.left + (clamp(s, 0, 100) / 100) * PLOT_W;
const py = (a) => PAD.top + (1 - clamp(a, 0, 100) / 100) * PLOT_H;

const BADGE_POS = {
  tl: { x: PAD.left, y: 25, anchor: "start" },
  tr: { x: PLOT_RIGHT, y: 25, anchor: "end" },
  bl: { x: PAD.left, y: 316, anchor: "start" },
  br: { x: PLOT_RIGHT, y: 316, anchor: "end" },
};

const QUAD_BOX = {
  tl: { x: PAD.left, y: PAD.top, w: PLOT_W / 2, h: PLOT_H / 2 },
  tr: { x: PAD.left + PLOT_W / 2, y: PAD.top, w: PLOT_W / 2, h: PLOT_H / 2 },
  bl: { x: PAD.left, y: PAD.top + PLOT_H / 2, w: PLOT_W / 2, h: PLOT_H / 2 },
  br: { x: PAD.left + PLOT_W / 2, y: PAD.top + PLOT_H / 2, w: PLOT_W / 2, h: PLOT_H / 2 },
};

/* 수채 번짐 모양 (사분면별로 살짝 다른 손그림 얼룩) */
const WASH_BLOBS = {
  tl: [
    "M46 40c28 2 80-4 112 2 22 4 34 18 36 38 2 22-2 50-10 68-8 18-26 22-46 22-24 0-58 4-78-4-18-8-24-26-24-46 0-22 2-50 2-62 0-10 4-16 8-18Z",
    "M96 86c22-12 54-10 66 6 10 14 4 38-16 46-22 10-52 4-62-12-8-14-6-32 12-40Z",
  ],
  tr: [
    "M196 42c30-2 78-6 108 0 20 4 34 16 36 40 2 24 0 52-8 70-8 18-28 20-50 20-26 0-60 2-78-6-18-8-24-28-24-48 0-24 2-48 4-60 1-8 6-14 12-16Z",
    "M240 96c18-10 48-8 60 6 10 12 4 34-14 42-20 8-46 2-54-12-6-14-2-30 8-36Z",
  ],
  bl: [
    "M46 164c30-4 84-6 112 2 18 5 30 16 32 36 2 22-4 48-14 64-10 16-30 20-52 18-26-2-58 2-76-8-16-9-20-30-20-50 0-22 6-44 10-52 3-6 5-9 8-10Z",
    "M84 214c20-12 52-10 64 4 10 12 6 34-12 42-20 8-48 2-58-12-6-12-4-28 6-34Z",
  ],
  br: [
    "M196 164c28-4 78-4 106 4 18 5 30 18 32 38 2 22-4 46-14 62-10 16-30 18-52 16-26-2-56 2-74-8-16-9-20-28-20-48 0-22 6-44 12-54 3-5 6-9 10-10Z",
    "M240 212c18-10 46-8 58 4 10 10 8 32-8 40-18 10-46 6-56-8-8-12-4-28 6-36Z",
  ],
};

const SPECKLES = {
  tl: [[74, 148], [150, 68], [106, 96], [176, 142], [64, 92]],
  tr: [[214, 62], [302, 122], [326, 76], [250, 150], [330, 140]],
  bl: [[72, 202], [140, 268], [176, 216], [96, 258], [62, 240]],
  br: [[212, 268], [300, 216], [330, 250], [252, 194], [318, 274]],
};

/* ── 작은 색 계산 ───────────────────────────────────────── */
function hexToRgb(hex) {
  const h = String(hex || "").replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(f, 16);
  if (!Number.isFinite(n) || f.length !== 6) return { r: 58, g: 50, b: 38 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mix(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const to = (x, y) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${to(A.r, B.r)}${to(A.g, B.g)}${to(A.b, B.b)}`;
}

const soften = (color, t = 0.16) => mix(color, INK.paper, t);
const deepen = (color, t = 0.25) => mix(color, INK.ink, t);

/* ── 베지어 궤적 ────────────────────────────────────────── */
function controls(p0, p1, p2, p3) {
  const t = 0.18;
  return {
    c1: { x: p1.x + (p2.x - p0.x) * t, y: p1.y + (p2.y - p0.y) * t },
    c2: { x: p2.x - (p3.x - p1.x) * t, y: p2.y - (p3.y - p1.y) * t },
  };
}

function smoothPath(nodes) {
  if (!nodes || nodes.length < 2) return "";
  let d = `M${nodes[0].x.toFixed(2)} ${nodes[0].y.toFixed(2)}`;
  for (let i = 0; i < nodes.length - 1; i++) {
    const p0 = nodes[i - 1] || nodes[i];
    const p1 = nodes[i];
    const p2 = nodes[i + 1];
    const p3 = nodes[i + 2] || nodes[i + 1];
    const { c1, c2 } = controls(p0, p1, p2, p3);
    d += ` C${c1.x.toFixed(2)} ${c1.y.toFixed(2)} ${c2.x.toFixed(2)} ${c2.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

/** 베지어 위 한 점과 그 접선(단위벡터) — 화살표 촉 방향 계산용 */
function bezierAt(p0, c1, c2, p3, t) {
  const u = 1 - t;
  const x = u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x;
  const y = u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y;
  let dx = 3 * u * u * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * t * t * (p3.x - c2.x);
  let dy = 3 * u * u * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * t * t * (p3.y - c2.y);
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  return { x, y, dx, dy };
}

/* ── 사분면 일러스트 (64×64 로컬 좌표) ─────────────────── */
function IllusSprout({ tone }) {
  return (
    <g fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {/* 흙 언덕 */}
      <path d="M4 56c10-3 44-3 56 0" opacity="0.5" />
      {/* 동전 씨앗 */}
      <ellipse cx="32" cy="51.5" rx="8.6" ry="3.4" opacity="0.9" />
      <path d="M32 48.8v5.4" opacity="0.6" strokeWidth="1.2" />
      <path d="M35 50.4c-1-.9-3.5-1-3.5.7 0 1.6 3.5.9 3.5 2.5 0 1.4-2.5 1.3-3.7.6" opacity="0.5" strokeWidth="1.1" />
      {/* 줄기 */}
      <path d="M32 48.8c-1.4-6 1-11 0-17" strokeWidth="1.8" />
      {/* 잎 두 장 */}
      <path d="M32 38.6C25.6 37.4 21 33 20.6 27.6 26.4 27 31 31 32 37.2Z" fill={tone} fillOpacity="0.12" />
      <path d="M32 34.4c1.6-7 7-10.6 13-10.4 0 6.2-5.4 10.4-13 10.4Z" fill={tone} fillOpacity="0.12" />
      {/* 잔잔한 점 */}
      <circle cx="48" cy="20" r="1.2" fill={tone} stroke="none" opacity="0.45" />
      <circle cx="17" cy="18" r="0.9" fill={tone} stroke="none" opacity="0.35" />
      <path d="M50 44c1.6-1.4 3.4-1.6 5-.6" opacity="0.35" strokeWidth="1.2" />
    </g>
  );
}

function IllusPiggy({ tone }) {
  return (
    <g fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {/* 뿌리 */}
      <path d="M22 46c-2.6 4.4-7 6.2-11 6.4M42 46c2.6 4.4 7 6.2 11 6.4" opacity="0.45" />
      <path d="M15 51c-1.8 1-2.6 2.4-2.8 4M49 51c1.8 1 2.6 2.4 2.8 4" opacity="0.3" strokeWidth="1.3" />
      {/* 저금통 몸통 */}
      <path
        d="M14 30.5c0-7.4 7.6-12.4 18-12.4s18 5 18 12.4c0 6.4-6.6 10.6-15.4 10.6h-5.2C20.6 41.1 14 36.9 14 30.5Z"
        fill={tone}
        fillOpacity="0.1"
      />
      {/* 귀 */}
      <path d="M20.6 19.6 18 12.4l8 4.6" />
      {/* 코 */}
      <ellipse cx="47.4" cy="30" rx="4.4" ry="5" fill={tone} fillOpacity="0.14" />
      <circle cx="47.6" cy="28.6" r="0.9" fill={tone} stroke="none" />
      <circle cx="47.6" cy="31.6" r="0.9" fill={tone} stroke="none" />
      {/* 다리 */}
      <path d="M24 41v5M39 41v5" />
      {/* 동전 넣는 틈 + 동전 */}
      <path d="M27 21.6h9" opacity="0.85" />
      <circle cx="31.5" cy="8.6" r="3.2" opacity="0.85" />
      <path d="M31.6 7.2v2.8M33.2 8c-.5-.4-1.8-.5-1.8.4 0 .9 1.8.5 1.8 1.4 0 .8-1.4.7-2 .3" strokeWidth="1" opacity="0.6" />
      {/* 꼬리 */}
      <path d="M13 27.8c-4.4-.6-5.6 5.4.6 5" opacity="0.8" />
    </g>
  );
}

function IllusExplorer({ tone }) {
  return (
    <g fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {/* 나침반 */}
      <circle cx="21" cy="21" r="12" fill={tone} fillOpacity="0.08" />
      <path d="M21 6.6v2.6M21 32.8v2.6M6.6 21h2.6M32.8 21h2.6" opacity="0.45" strokeWidth="1.2" />
      <path d="M26.6 15.4 24 24l-8.6 2.6L18 18Z" fill={tone} fillOpacity="0.16" />
      <circle cx="21" cy="21" r="0.9" fill={tone} stroke="none" />
      {/* 비행 궤적 */}
      <path d="M31 31c5.4 2.2 3.4 8.6 9.4 10.4" strokeDasharray="2.4 3" opacity="0.55" strokeWidth="1.2" />
      {/* 종이비행기 */}
      <path d="M40 40.6 58 33 46 48.6l-3.4-5.6Z" fill={tone} fillOpacity="0.12" />
      <path d="M40 40.6 46 42.6 58 33" opacity="0.6" />
    </g>
  );
}

function IllusArchitect({ tone }) {
  return (
    <g fill="none" stroke={tone} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {/* 왕관 */}
      <path
        d="M17 24.6l4.4 6.2L31 15.6l9.6 15.2 4.4-6.2-2.6 16.8H19.6Z"
        fill={tone}
        fillOpacity="0.12"
      />
      <path d="M19.6 32.2h22.8" opacity="0.6" />
      <circle cx="31" cy="28.4" r="1.1" fill={tone} stroke="none" opacity="0.8" />
      {/* 황금 열쇠 */}
      <circle cx="24" cy="47" r="6.2" fill={tone} fillOpacity="0.1" />
      <circle cx="24" cy="47" r="2.2" opacity="0.7" />
      <path d="M30 49.6 49 54.6" strokeWidth="1.8" />
      <path d="M43.4 53.4v4.2M39.2 52.4v3.6" strokeWidth="1.5" />
      {/* 반짝임 */}
      <path d="M52 28l1.8 1.8M57 34l1.2 1.2" opacity="0.45" strokeWidth="1.2" />
      <circle cx="12" cy="40" r="1" fill={tone} stroke="none" opacity="0.4" />
    </g>
  );
}

const ILLUS = {
  CHALLENGER: IllusSprout,
  ANXIOUS: IllusPiggy,
  EXPLORER: IllusExplorer,
  MASTER: IllusArchitect,
};

/* ── 페르소나별 미니 드로잉 (말풍선·칩) ─────────────────── */
const PERSONA_ICON = {
  MASTER_ARCHITECT: "crown",
  OPTIMISTIC_EXPLORER: "compass",
  ANXIOUS_ACHIEVER: "shield",
  SENSITIVE_CHALLENGER: "sprout",
  STRATEGIC_BUILDER: "key",
  ACTIVE_RISK_TAKER: "fire",
  SAFE_HAVEN_KEEPER: "anchor",
  DILIGENT_SAVER: "piggy",
};

const personaIconOf = (p) =>
  PERSONA_ICON[String(p?.personaKey || "")] || PERSONA_ICON[String(p?.personaId || "")] || "sparkle";

/* ── 사분면 이름 배지 ──────────────────────────────────── */
function QuadBadge({ quadrant, uid }) {
  const pos = BADGE_POS[quadrant.corner];
  const label = quadrant.short;
  const width = label.length * 8.8 + 28;
  const h = 18;
  const rectX = pos.anchor === "end" ? pos.x - width : pos.x;
  const iconX = rectX + 7;
  const textX = rectX + 23;
  const tone = quadrant.tone;

  return (
    <g>
      <rect
        x={rectX}
        y={pos.y - h / 2}
        width={width}
        height={h}
        rx={h / 2}
        fill={`url(#${uid}-badge)`}
        stroke={tone}
        strokeOpacity="0.3"
        strokeWidth="0.9"
      />
      <g transform={`translate(${iconX} ${pos.y - 6.5})`} opacity="0.9">
        <Doodle name={quadrant.icon} size={13} tone={tone} />
      </g>
      <text
        x={textX}
        y={pos.y + 3}
        fontSize="8.6"
        fontWeight="800"
        fill={deepen(tone, 0.15)}
        style={{ letterSpacing: "-0.2px" }}
      >
        {label}
      </text>
    </g>
  );
}

/* ── 차트 ──────────────────────────────────────────────── */
export function PersonaQuadrantChart({ points = [], height, defaultActiveIndex }) {
  const raw = Array.isArray(points) ? points : [];

  // 같은 점수(A·S 동일)가 겹치면 보이지 않으므로, 겹친 만큼 조금씩 비켜 그린다.
  const placed = [];
  const pts = raw.map((p) => {
    let s = clamp(p.S, 2, 98);
    let a = clamp(p.A, 2, 98);
    let shift = 0;
    while (placed.some((q) => Math.abs(q.S - s) < 3.5 && Math.abs(q.A - a) < 3.5)) {
      shift += 1;
      s = clamp(p.S + 3.2 * shift, 2, 98);
      a = clamp(p.A + 3.2 * shift, 2, 98);
    }
    placed.push({ S: s, A: a });
    return { ...p, _S: s, _A: a };
  });

  const nodes = pts.map((p) => ({ ...p, x: px(p._S), y: py(p._A) }));
  const midX = px(50);
  const midY = py(50);

  // ─── 모바일 말풍선: 점(회차)을 탭하면 카드형 요약이 토글로 뜬다 ───
  const svgRef = useRef(null);
  const [activeIdx, setActiveIdx] = useState(defaultActiveIndex ?? null);
  const activePoint = activeIdx != null && activeIdx < nodes.length ? nodes[activeIdx] || null : null;

  // 차트 바깥을 누르면 닫기 (모바일에서 다른 곳 탭)
  useEffect(() => {
    if (activeIdx == null) return undefined;
    const handlePointerDown = (e) => {
      if (!svgRef.current || !svgRef.current.contains(e.target)) setActiveIdx(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [activeIdx]);

  const pointDateLabel = (p) => {
    if (!p) return "";
    if (p.ts) {
      try {
        return new Date(p.ts).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
      } catch {
        /* ignore */
      }
    }
    return p.label || "";
  };

  const clip = (text, max) => {
    const s = String(text ?? "");
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  };

  const rawId = useId();
  const uid = `pq-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg
      ref={svgRef}
      onClick={() => setActiveIdx(null)}
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={height || undefined}
      role="img"
      aria-label="다회 플레이 성향 궤적 사분면 차트"
      style={{ display: "block", width: "100%", height: height || "auto", overflow: "visible" }}
    >
      <defs>
        <linearGradient id={`${uid}-paper`} x1="0" y1="0" x2="0.65" y2="1">
          <stop offset="0%" stopColor="#FFFEF9" />
          <stop offset="52%" stopColor="#FBF4E5" />
          <stop offset="100%" stopColor="#F5EAD6" />
        </linearGradient>
        <linearGradient id={`${uid}-badge`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFEFA" />
          <stop offset="100%" stopColor="#FAF2E1" />
        </linearGradient>
        <linearGradient id={`${uid}-axisV`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={INK.ink} stopOpacity="0" />
          <stop offset="14%" stopColor={INK.ink} stopOpacity="0.34" />
          <stop offset="86%" stopColor={INK.ink} stopOpacity="0.34" />
          <stop offset="100%" stopColor={INK.ink} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-axisH`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={INK.ink} stopOpacity="0" />
          <stop offset="14%" stopColor={INK.ink} stopOpacity="0.34" />
          <stop offset="86%" stopColor={INK.ink} stopOpacity="0.34" />
          <stop offset="100%" stopColor={INK.ink} stopOpacity="0" />
        </linearGradient>

        {QUADRANTS.map((q) => (
          <radialGradient key={q.key} id={`${uid}-w-${q.key}`} cx="50%" cy="50%" r="62%">
            <stop offset="0%" stopColor={q.tone} stopOpacity="0.24" />
            <stop offset="55%" stopColor={q.tone} stopOpacity="0.12" />
            <stop offset="100%" stopColor={q.tone} stopOpacity="0" />
          </radialGradient>
        ))}

        <clipPath id={`${uid}-plot`}>
          <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} rx="14" />
        </clipPath>

        <filter id={`${uid}-blur`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="11" />
        </filter>
        <filter id={`${uid}-dot`} x="-90%" y="-90%" width="280%" height="280%">
          <feDropShadow dx="0" dy="1" stdDeviation="1.2" floodColor="#5C4A2E" floodOpacity="0.3" />
        </filter>
        <filter id={`${uid}-tip`} x="-40%" y="-40%" width="180%" height="190%">
          <feDropShadow dx="0" dy="2.2" stdDeviation="3.2" floodColor="#5C4A2E" floodOpacity="0.22" />
        </filter>
      </defs>

      {/* ── 크림 종이 카드 프레임 ── */}
      <rect x="5" y="5" width={W - 10} height={H - 10} rx="18" fill={`url(#${uid}-paper)`} stroke="#E7D8BE" strokeWidth="1" />
      <rect x="9.5" y="9.5" width={W - 19} height={H - 19} rx="14.5" fill="none" stroke="#F3E9D8" strokeWidth="1" />

      {/* ── 사분면 수채 워시 + 일러스트 (차트 영역 안쪽) ── */}
      <g clipPath={`url(#${uid}-plot)`}>
        <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} fill="#FFFDF6" opacity="0.6" />

        {QUADRANTS.map((q) => {
          const box = QUAD_BOX[q.corner];
          return (
            <g key={`wash-${q.key}`}>
              <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={q.tone} opacity="0.02" />
              <g filter={`url(#${uid}-blur)`}>
                {WASH_BLOBS[q.corner].map((d, i) => (
                  <path key={i} d={d} fill={q.tone} opacity={i === 0 ? 0.06 : 0.045} />
                ))}
              </g>
              {SPECKLES[q.corner].map(([sx, sy], i) => (
                <circle key={i} cx={sx} cy={sy} r={i % 2 ? 0.8 : 1.1} fill={q.tone} opacity="0.16" />
              ))}
            </g>
          );
        })}

        {/* 일러스트 — 은은하게, 데이터 점보다 뒤에 */}
        <g opacity="0.58">
          <g transform={`translate(${PAD.left + 12} ${PAD.top + 16}) scale(0.9)`}>
            <IllusExplorer tone={INK.blue} />
          </g>
          <g transform={`translate(${PLOT_RIGHT - 66} ${PAD.top + 16}) scale(0.9)`}>
            <IllusArchitect tone={INK.emerald} />
          </g>
          <g transform={`translate(${PAD.left + 12} ${PLOT_BOTTOM - 64}) scale(0.9)`}>
            <IllusSprout tone={INK.clay} />
          </g>
          <g transform={`translate(${PLOT_RIGHT - 66} ${PLOT_BOTTOM - 64}) scale(0.9)`}>
            <IllusPiggy tone={INK.gold} />
          </g>
        </g>
      </g>

      {/* ── 차트 테두리 · 중앙선 ── */}
      <rect
        x={PAD.left}
        y={PAD.top}
        width={PLOT_W}
        height={PLOT_H}
        rx="14"
        fill="none"
        stroke={INK.ink}
        strokeOpacity="0.22"
        strokeWidth="1.1"
      />
      <line x1={midX} y1={PAD.top + 6} x2={midX} y2={PLOT_BOTTOM - 6} stroke={`url(#${uid}-axisV)`} strokeWidth="1" strokeDasharray="2 4" />
      <line x1={PAD.left + 6} y1={midY} x2={PLOT_RIGHT - 6} y2={midY} stroke={`url(#${uid}-axisH)`} strokeWidth="1" strokeDasharray="2 4" />
      <path
        d={`M${midX - 3.4} ${midY}L${midX} ${midY - 3.4}L${midX + 3.4} ${midY}L${midX} ${midY + 3.4}Z`}
        fill={INK.paper}
        stroke={INK.ink}
        strokeOpacity="0.3"
        strokeWidth="0.9"
      />

      {/* ── 눈금 ── */}
      {[0, 50, 100].map((v) => (
        <g key={`y${v}`} opacity="0.6">
          <text x={PAD.left - 7} y={py(v) + 3} textAnchor="end" fontSize="8.2" fill={INK.ink} opacity="0.85">
            {v}
          </text>
          <line x1={PAD.left - 3.5} y1={py(v)} x2={PAD.left} y2={py(v)} stroke={INK.ink} strokeWidth="0.8" opacity="0.5" />
        </g>
      ))}
      {[0, 50, 100].map((v) => (
        <g key={`x${v}`} opacity="0.6">
          <text x={px(v)} y={PLOT_BOTTOM + 12} textAnchor="middle" fontSize="8.2" fill={INK.ink} opacity="0.85">
            {v}
          </text>
          <line x1={px(v)} y1={PLOT_BOTTOM} x2={px(v)} y2={PLOT_BOTTOM + 3.5} stroke={INK.ink} strokeWidth="0.8" opacity="0.5" />
        </g>
      ))}

      {/* ── 축 이름 ── */}
      <text x={midX} y={H - 8} textAnchor="middle" fontSize="10" fontWeight="700" fill={INK.ink} opacity="0.72">
        안정성 →
      </text>
      <text
        x={16}
        y={midY}
        textAnchor="middle"
        fontSize="10"
        fontWeight="700"
        fill={INK.ink}
        opacity="0.72"
        transform={`rotate(-90 16 ${midY})`}
      >
        성취도 →
      </text>

      {/* ── 사분면 모서리 배지 ── */}
      {QUADRANTS.map((q) => (
        <QuadBadge key={`badge-${q.key}`} quadrant={q} uid={uid} />
      ))}

      {/* ── 궤적: 부드러운 베지어 점선 + 촉 ── */}
      {nodes.length > 1 && (
        <g>
          <path
            d={smoothPath(nodes)}
            fill="none"
            stroke={INK.paper}
            strokeWidth="4.6"
            strokeLinecap="round"
            opacity="0.75"
          />
          <path
            d={smoothPath(nodes)}
            fill="none"
            stroke={INK.ink}
            strokeWidth="1.35"
            strokeDasharray="5.5 4"
            strokeLinecap="round"
            opacity="0.42"
          />
          {nodes.slice(1).map((p, i) => {
            const p0 = nodes[i - 1] || nodes[i];
            const p1 = nodes[i];
            const p2 = nodes[i + 1];
            const p3 = nodes[i + 2] || nodes[i + 1];
            const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            if (dist < 18) return null;
            const { c1, c2 } = controls(p0, p1, p2, p3);
            const at = bezierAt(p1, c1, c2, p2, 0.58);
            const nx = -at.dy;
            const ny = at.dx;
            const back = 3.6;
            const wide = 2.5;
            return (
              <path
                key={`chev-${i}`}
                d={`M${(at.x - at.dx * back + nx * wide).toFixed(2)} ${(at.y - at.dy * back + ny * wide).toFixed(2)}L${at.x.toFixed(2)} ${at.y.toFixed(2)}L${(at.x - at.dx * back - nx * wide).toFixed(2)} ${(at.y - at.dy * back - ny * wide).toFixed(2)}`}
                fill="none"
                stroke={INK.ink}
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.42"
              />
            );
          })}
        </g>
      )}

      {/* ── 점 (한 판 = 한 점) ── */}
      {nodes.map((p, i) => {
        const r = 4.8 + (Math.min(100, Math.max(0, p.activityScore || 0)) / 100) * 3.2;
        const isLast = i === nodes.length - 1;
        const isActive = activeIdx === i;
        const tint = soften(p.color, isLast ? 0.08 : 0.2);
        return (
          <g
            key={`pt-${i}`}
            role="button"
            tabIndex={0}
            aria-label={`${p.roundLabel} ${p.personaName} · 성취 ${p.A} · 안정 ${p.S}`}
            onClick={(e) => {
              e.stopPropagation();
              setActiveIdx((prev) => (prev === i ? null : i));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                setActiveIdx((prev) => (prev === i ? null : i));
              }
            }}
            style={{ cursor: "pointer", outline: "none" }}
          >
            {isLast && <circle cx={p.x} cy={p.y} r={r + 5.2} fill={p.color} opacity="0.12" />}
            {isActive && (
              <circle
                cx={p.x}
                cy={p.y}
                r={r + 7.4}
                fill="none"
                stroke={p.color}
                strokeWidth="1.1"
                strokeDasharray="2.4 2.6"
                opacity="0.8"
              />
            )}
            <g filter={`url(#${uid}-dot)`}>
              <circle cx={p.x} cy={p.y} r={r} fill={tint} stroke={INK.paper} strokeWidth="1.6" />
            </g>
            <ellipse cx={p.x - r * 0.3} cy={p.y - r * 0.42} rx={r * 0.42} ry={r * 0.28} fill="#FFFFFF" opacity="0.28" />
            <text
              x={p.x}
              y={p.y + 2.5}
              textAnchor="middle"
              fontSize="6.8"
              fontWeight="800"
              fill="#FFFDF7"
              style={{ pointerEvents: "none" }}
            >
              {p.index}
            </text>
            <title>
              {`${p.roundLabel}${p.job ? ` · ${p.job}` : ""} · ${p.turnCount}턴\n성취 ${p.A} · 안정 ${p.S} · ${p.personaName}`}
            </title>
            {/* 탭 영역 — 작은 점도 손가락으로 누를 수 있게 투명 원을 덮는다 */}
            <circle cx={p.x} cy={p.y} r={Math.max(r + 9, 15)} fill="transparent" stroke="none" />
          </g>
        );
      })}

      {/* ── 탭한 점의 카드형 말풍선 (모바일) — hover <title>은 데스크톱용으로 그대로 둔다 ── */}
      {activePoint &&
        (() => {
          const BOX_W = 182;
          const BOX_H = 74;
          const PAD_X = 11;
          const accent = activePoint.color;

          const dotX = activePoint.x;
          const dotY = activePoint.y;
          const boxX = clamp(dotX - BOX_W / 2, 6, W - BOX_W - 6);
          let boxY = dotY - BOX_H - 14;
          let tailUp = false; // 말풍선이 점 위에 있으면 꼬리는 아래로
          if (boxY < 6) {
            boxY = dotY + 14;
            tailUp = true; // 점 아래에 있으면 꼬리는 위로
          }
          boxY = clamp(boxY, 6, H - BOX_H - 6);

          const tailX = clamp(dotX, boxX + 16, boxX + BOX_W - 16);
          const edgeY = tailUp ? boxY : boxY + BOX_H;
          const tipY = tailUp ? boxY - 6 : boxY + BOX_H + 6;

          const headLine = clip(
            `${activePoint.roundLabel}${activePoint.isCurrent ? " · 이번 판" : ""} · ${pointDateLabel(activePoint)}`,
            26
          );
          const jobLine = clip(`${activePoint.job || "직업 미기록"} · ${activePoint.turnCount}턴`, 26);

          return (
            <g pointerEvents="none">
              {/* 점 → 말풍선 연결선 */}
              <line
                x1={dotX}
                y1={dotY}
                x2={tailX}
                y2={tipY}
                stroke={accent}
                strokeWidth="0.9"
                strokeDasharray="2 2.4"
                opacity="0.45"
              />
              <g filter={`url(#${uid}-tip)`}>
                <path
                  d={`M${tailX - 5.5} ${edgeY}L${tailX + 5.5} ${edgeY}L${tailX} ${tipY}Z`}
                  fill="#FFFDF8"
                  stroke={accent}
                  strokeOpacity="0.55"
                  strokeWidth="1"
                  strokeLinejoin="round"
                />
                <rect
                  x={boxX}
                  y={boxY}
                  width={BOX_W}
                  height={BOX_H}
                  rx="10"
                  fill="#FFFDF8"
                  stroke={accent}
                  strokeOpacity="0.55"
                  strokeWidth="1.05"
                />
              </g>

              {/* 페르소나 컬러 악센트 바 */}
              <rect x={boxX + 1} y={boxY + 9} width="3" height={BOX_H - 18} rx="1.5" fill={accent} opacity="0.85" />

              {/* 회차 · 날짜 */}
              <circle cx={boxX + PAD_X + 5} cy={boxY + 13} r="6.2" fill={accent} opacity="0.9" />
              <text
                x={boxX + PAD_X + 5}
                y={boxY + 15.2}
                textAnchor="middle"
                fontSize="6.6"
                fontWeight="800"
                fill="#FFFDF7"
              >
                {activePoint.index}
              </text>
              <text x={boxX + PAD_X + 16} y={boxY + 16} fontSize="8.2" fontWeight="600" fill={INK.ink} opacity="0.75">
                {headLine}
              </text>

              {/* 직업 · 턴수 */}
              <text x={boxX + PAD_X + 16} y={boxY + 28.6} fontSize="7.8" fontWeight="600" fill={INK.ink} opacity="0.6">
                {jobLine}
              </text>

              {/* 페르소나 이름 + 미니 아이콘 */}
              <g transform={`translate(${boxX + PAD_X + 1} ${boxY + 34.4})`} opacity="0.95">
                <Doodle name={personaIconOf(activePoint)} size={12} tone={deepen(accent, 0.12)} />
              </g>
              <text x={boxX + PAD_X + 17} y={boxY + 44} fontSize="9.6" fontWeight="800" fill={deepen(accent, 0.18)}>
                {clip(activePoint.personaName, 13)}
              </text>

              {/* 성취 · 안정 칩 */}
              <g>
                <rect x={boxX + PAD_X + 2} y={boxY + 51} width="68" height="14.5" rx="7.25" fill={accent} opacity="0.1" />
                <text x={boxX + PAD_X + 36} y={boxY + 61} textAnchor="middle" fontSize="8" fontWeight="700" fill={INK.ink} opacity="0.78">
                  {`성취 A ${activePoint.A}`}
                </text>
                <rect x={boxX + PAD_X + 73} y={boxY + 51} width="68" height="14.5" rx="7.25" fill={INK.ink} opacity="0.06" />
                <text x={boxX + PAD_X + 109} y={boxY + 61} textAnchor="middle" fontSize="8" fontWeight="700" fill={INK.ink} opacity="0.78">
                  {`안정 S ${activePoint.S}`}
                </text>
              </g>
            </g>
          );
        })()}

      {nodes.length === 0 && (
        <g>
          <g transform={`translate(${midX - 20} ${midY - 34}) scale(0.62)`} opacity="0.4">
            <IllusSprout tone={INK.emerald} />
          </g>
          <text x={midX} y={midY + 20} textAnchor="middle" fontSize="9.2" fill={INK.ink} opacity="0.5">
            아직 그릴 기록이 없습니다
          </text>
        </g>
      )}
    </svg>
  );
}

/**
 * 카드형 궤적 패널 — 차트 + 요약 + 최근 판 페르소나
 */
export function PersonaTrajectoryCard({
  points = [],
  summary = "",
  title = "성향 궤적",
  subtitle = "X축 안정성 · Y축 성취도 · 점 크기 = 행동력",
  footer = null,
  compact = false,
  embedded = false,
}) {
  const pts = Array.isArray(points) ? points : [];
  const last = pts[pts.length - 1] || null;

  const body = (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 3 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Doodle name="compass" size={compact ? 14 : 16} tone={INK.emerald} />
          <div style={{ fontSize: compact ? 12 : 13, fontWeight: 900, color: "var(--text-1)" }}>{title}</div>
        </div>
        {last && (
          <div
            style={{
              fontSize: 9.5,
              fontWeight: 800,
              color: deepen(last.color, 0.15),
              padding: "2px 8px",
              borderRadius: 999,
              background: `${last.color}14`,
              border: `1px solid ${last.color}33`,
              whiteSpace: "nowrap",
            }}
          >
            {last.isCurrent ? "이번 판" : last.roundLabel} · {last.personaName}
          </div>
        )}
      </div>
      <div style={{ fontSize: 9.5, color: "var(--text-2)", marginBottom: 7, lineHeight: 1.45 }}>{subtitle}</div>

      <PersonaQuadrantChart points={pts} />

      {pts.length > 0 && (
        <div style={{ fontSize: 8.6, color: "var(--text-3b)", marginTop: 4, textAlign: "center" }}>
          점을 누르면 그 판의 기록이 보입니다
        </div>
      )}

      {summary && (
        <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 5, lineHeight: 1.5 }}>{summary}</div>
      )}

      {/* 최근 3판 요약 목록 */}
      {pts.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {pts.slice(-3).map((p) => (
            <div
              key={`${p.index}-${p.ts || p.label}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "3px 8px",
                borderRadius: 999,
                background: "#FFFCF5",
                border: `1px solid ${p.color}38`,
                fontSize: 9,
                color: "var(--text-2)",
              }}
            >
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 999,
                  background: soften(p.color, 0.1),
                  color: "#FFFDF7",
                  fontSize: 7.5,
                  fontWeight: 800,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {p.index}
              </span>
              <span style={{ fontWeight: 800, color: deepen(p.color, 0.15) }}>{p.personaName}</span>
              <span>
                A {p.A} · S {p.S}
              </span>
            </div>
          ))}
        </div>
      )}

      {footer}
    </>
  );

  if (embedded) return <div>{body}</div>;

  return (
    <div
      style={{
        padding: 14,
        borderRadius: 16,
        background: "linear-gradient(165deg, #FFFDF8 0%, #FCF5E8 58%, #F7EDDB 100%)",
        border: "1px solid #EADDC6",
        boxShadow: "var(--shadow-soft)",
        marginBottom: 12,
      }}
    >
      {body}
    </div>
  );
}
