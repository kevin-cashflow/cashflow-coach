"use client";

/**
 * PersonaQuadrant.jsx — 다회 플레이 성향 궤적 (성향 지도 · 기본 8칸 + 경고 4종 + 스페셜 기업가)
 *
 * Drawings.jsx와 같은 손그림 톤(크림 종이, 에메랄드·황토·테라코타 잉크)으로 그린 SVG 차트.
 *  · X축 = 안정(0) → 도전(100)   · Y축 = 저성취(0) → 고성취(100)
 *  · 8개 성향 각각의 파스텔 바운더리 영역 + 아이콘·이름을 차트 위에 그린다.
 *  · 점 = 한 판. 진단된 성향(personaDiagnosis)의 바운더리 안에만 찍는다
 *    → 점 위치와 성향 이름이 어긋나지 않는다. 영역 안 상대 위치는 도전성·성취도로 정한다.
 *  · 점 크기 = 행동력(활동성)
 *  · 점들을 부드러운 베지어 점선 화살표로 이어 "1회차 → 2회차 → 3회차…" 변화를 한눈에 본다
 *  · 점을 누르면 그 판의 요약 말풍선이 뜬다.
 *
 * 사용:
 *   <PersonaTrajectoryCard points={points} summary={...} />
 *   <PersonaQuadrantChart points={points} />
 */

import { useEffect, useId, useRef, useState } from "react";
import { Doodle, INK } from "./Drawings";
import { PERSONAS, PERSONA_MAP_ZONES, personaMapPosition, zoneKeyOf } from "./pdf/personaDiagnosis";

/* ── 8대 성향 바운더리 (좌표는 personaDiagnosis.PERSONAS.map 이 원본) ── */
const ZONE_LABEL = {
  DILIGENT_SAVER: ["성실한 저축가"],
  SAFE_HAVEN_KEEPER: ["안정 중심", "자산가"],
  ANXIOUS_ACHIEVER: ["신중한 성취자"],
  MASTER_ARCHITECT: ["완성형 설계자"],
  OPTIMISTIC_EXPLORER: ["여유로운 탐험가"],
  SENSITIVE_CHALLENGER: ["성장이 필요한", "도전가"],
  STRATEGIC_BUILDER: ["전략적 레버리지", "전문가"],
  ACTIVE_RISK_TAKER: ["열정적인 행동파"],
};

const ZONE_ICON = {
  DILIGENT_SAVER: "piggy",
  SAFE_HAVEN_KEEPER: "bank",
  ANXIOUS_ACHIEVER: "shield",
  MASTER_ARCHITECT: "crown",
  OPTIMISTIC_EXPLORER: "compass",
  SENSITIVE_CHALLENGER: "sprout",
  STRATEGIC_BUILDER: "rocket",
  ACTIVE_RISK_TAKER: "fire",
};

/* ── 캔버스 · 여백 ──────────────────────────────────────── */
const W = 360;
const H = 362;
const PAD = { left: 44, right: 16, top: 44, bottom: 70 };
const PLOT_W = W - PAD.left - PAD.right; // 300
const PLOT_H = H - PAD.top - PAD.bottom; // 248
const PLOT_RIGHT = PAD.left + PLOT_W;
const PLOT_BOTTOM = PAD.top + PLOT_H;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const px = (s) => PAD.left + (clamp(s, 0, 100) / 100) * PLOT_W;
const py = (a) => PAD.top + (1 - clamp(a, 0, 100) / 100) * PLOT_H;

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

/* ── 페르소나별 미니 드로잉 (말풍선·칩) ─────────────────── */
const PERSONA_ICON = {
  MASTER_ARCHITECT: "crown",
  OPTIMISTIC_EXPLORER: "compass",
  ANXIOUS_ACHIEVER: "shield",
  SENSITIVE_CHALLENGER: "sprout",
  STRATEGIC_BUILDER: "rocket",
  ACTIVE_RISK_TAKER: "fire",
  SAFE_HAVEN_KEEPER: "bank",
  DILIGENT_SAVER: "piggy",
  // ⚠️ 경고 4종
  PARALYZED_OBSERVER: "hourglass",
  IMPULSIVE_TRADER: "refresh",
  DEBT_TRAP_DRIFTER: "warning",
  CASHFLOW_BLIND_BUYER: "chart-up",
  // 💼 스페셜 1종
  ENTREPRENEUR: "sparkle",
};

const personaIconOf = (p) =>
  PERSONA_ICON[String(p?.personaKey || "")] || PERSONA_ICON[String(p?.personaId || "")] || "sparkle";

const challengeOf = (p) => {
  const v = Number(p?.challenge);
  if (Number.isFinite(v)) return Math.round(v);
  return Math.round(100 - (Number(p?.S) || 0));
};

/* ── 성향 바운더리 영역 (파스텔 + 점선 경계) ── */
function PersonaZone({ zone }) {
  const { map } = zone;
  const x = px(map.x0);
  const y = py(map.y1);
  const w = px(map.x1) - px(map.x0);
  const h = py(map.y0) - py(map.y1);
  const tone = zone.color;

  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={tone} opacity="0.075" />
      <rect
        x={x + 0.6}
        y={y + 0.6}
        width={w - 1.2}
        height={h - 1.2}
        fill="none"
        stroke={tone}
        strokeOpacity="0.34"
        strokeWidth="0.9"
        strokeDasharray="3 3"
      />
    </g>
  );
}

/* ── 성향 이름표 (점 위에 얹어 항상 읽히게) ── */
function PersonaZoneLabels() {
  return (
    <g pointerEvents="none">
      {PERSONA_MAP_ZONES.map((zone) => {
        const { map } = zone;
        const cx = (px(map.x0) + px(map.x1)) / 2;
        const isTop = map.y0 >= 50;
        const tone = zone.color;
        const lines = ZONE_LABEL[zone.key] || [zone.name];
        const chipW = Math.max(...lines.map((l) => l.length * 6.4)) + 24;
        const chipH = lines.length * 7.8 + 6;
        const chipTop = isTop ? py(map.y1) + 6 : py(map.y0) - 6 - chipH;
        const iconX = cx - chipW / 2 + 5;
        const iconY = chipTop + 2;
        const textX = iconX + 13;

        return (
          <g key={zone.key} opacity="0.94">
            <rect
              x={cx - chipW / 2}
              y={chipTop}
              width={chipW}
              height={chipH}
              rx="4"
              fill="#FBF4E5"
              opacity="0.84"
              stroke={tone}
              strokeOpacity="0.28"
              strokeWidth="0.7"
            />
            <g transform={`translate(${iconX} ${iconY})`} opacity="0.85">
              <Doodle name={ZONE_ICON[zone.key] || "sparkle"} size={10} tone={deepen(tone, 0.18)} />
            </g>
            {lines.map((line, i) => (
              <text
                key={i}
                x={textX}
                y={chipTop + 11.4 + i * 7.8}
                textAnchor="start"
                fontSize="6.4"
                fontWeight="800"
                fill={deepen(tone, 0.3)}
                style={{ letterSpacing: "-0.15px" }}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </g>
  );
}

/* ── 차트 ──────────────────────────────────────────────── */
export function PersonaQuadrantChart({ points = [], height, defaultActiveIndex }) {
  const raw = Array.isArray(points) ? points : [];

  // 진단된 성향의 바운더리 안에서만 움직인다.
  // 같은 위치가 겹치면 조금씩 비켜 그리되, 절대 바운더리 밖으로 나가지 않는다.
  const placed = [];
  const pts = raw.map((p) => {
    const pos =
      p.map && Number.isFinite(p.map.x) && Number.isFinite(p.map.y)
        ? { x: p.map.x, y: p.map.y }
        : personaMapPosition(p.personaKey, { A: p.A, S: p.S, challenge: challengeOf(p) });
    const zone = PERSONA_MAP_ZONES.find((z) => z.key === zoneKeyOf(p.personaKey || ""))?.map || null;
    const bounds = zone
      ? { x0: zone.x0 + 1.4, x1: zone.x1 - 1.4, y0: zone.y0 + 10, y1: zone.y1 - 10 }
      : { x0: 2, x1: 98, y0: 2, y1: 98 };
    let { x, y } = pos;
    let shift = 0;
    while (
      placed.some((q) => Math.abs(q.x - x) < 4.2 && Math.abs(q.y - y) < 4.2) &&
      shift < 30
    ) {
      shift += 1;
      x = clamp(pos.x + 4.6 * Math.cos(shift * 1.9), bounds.x0, bounds.x1);
      y = clamp(pos.y + 4.6 * Math.sin(shift * 1.9), bounds.y0, bounds.y1);
    }
    placed.push({ x, y });
    return { ...p, _x: x, _y: y };
  });

  const nodes = pts.map((p) => ({ ...p, x: px(p._x), y: py(p._y) }));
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
      aria-label="다회 플레이 성향 궤적 — 성향 지도(기본 8 + 경고 4 + 스페셜 기업가) 차트"
      style={{ display: "block", width: "100%", height: height || "auto", overflow: "visible" }}
    >
      <defs>
        <linearGradient id={`${uid}-paper`} x1="0" y1="0" x2="0.65" y2="1">
          <stop offset="0%" stopColor="#FFFEF9" />
          <stop offset="52%" stopColor="#FBF4E5" />
          <stop offset="100%" stopColor="#F5EAD6" />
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

        <clipPath id={`${uid}-plot`}>
          <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} rx="14" />
        </clipPath>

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

      {/* ── 8개 성향 바운더리 영역 ── */}
      <g clipPath={`url(#${uid}-plot)`}>
        <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} fill="#FFFDF6" opacity="0.72" />
        {PERSONA_MAP_ZONES.map((zone) => (
          <PersonaZone key={zone.key} zone={zone} />
        ))}

        {/* ── 바운더리 경계선 (25 / 30 / 50 / 75 · 성취 50) ── */}
        <g stroke={INK.ink} strokeOpacity="0.28" strokeWidth="0.9" strokeDasharray="3 3">
          <line x1={px(50)} y1={PAD.top} x2={px(50)} y2={PLOT_BOTTOM} />
          <line x1={PAD.left} y1={midY} x2={PLOT_RIGHT} y2={midY} />
          <line x1={px(25)} y1={midY} x2={px(25)} y2={PLOT_BOTTOM} />
          <line x1={px(30)} y1={PAD.top} x2={px(30)} y2={midY} />
          <line x1={px(75)} y1={PAD.top} x2={px(75)} y2={PLOT_BOTTOM} />
        </g>
      </g>

      {/* ── 차트 테두리 ── */}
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
      <path
        d={`M${midX - 3.2} ${midY}L${midX} ${midY - 3.2}L${midX + 3.2} ${midY}L${midX} ${midY + 3.2}Z`}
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
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={`x${v}`} opacity={v === 25 || v === 75 ? 0.32 : 0.6}>
          <text x={px(v)} y={PLOT_BOTTOM + 12} textAnchor="middle" fontSize="8.2" fill={INK.ink} opacity="0.85">
            {v}
          </text>
          <line x1={px(v)} y1={PLOT_BOTTOM} x2={px(v)} y2={PLOT_BOTTOM + 3.5} stroke={INK.ink} strokeWidth="0.8" opacity="0.5" />
        </g>
      ))}

      {/* ── 축 이름 ── */}
      <text x={(PAD.left + PLOT_RIGHT) / 2} y={H - 8} textAnchor="middle" fontSize="10" fontWeight="700" fill={INK.ink} opacity="0.72">
        안정 → 도전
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
        저성취 → 고성취
      </text>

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
        const r = 4.6 + (Math.min(100, Math.max(0, p.activityScore || 0)) / 100) * 3.0;
        const isLast = i === nodes.length - 1;
        const isActive = activeIdx === i;
        const tint = soften(p.color, isLast ? 0.08 : 0.2);
        return (
          <g
            key={`pt-${i}`}
            role="button"
            tabIndex={0}
            aria-label={`${p.roundLabel} ${p.personaName}${p.isWarning ? " (주의 신호)" : p.isSpecial ? " (스페셜)" : ""} · 성취 ${p.A} · 도전 ${challengeOf(p)}`}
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
            {p.isSpecial && (
              <g style={{ pointerEvents: "none" }}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r + 3.6}
                  fill="none"
                  stroke="#C08A00"
                  strokeWidth="1.3"
                  opacity="0.95"
                />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r + 6.4}
                  fill="none"
                  stroke="#C08A00"
                  strokeWidth="0.8"
                  strokeDasharray="2.4 2.2"
                  opacity="0.8"
                />
              </g>
            )}
            {p.isWarning && (
              <circle
                cx={p.x}
                cy={p.y}
                r={r + 3.8}
                fill="none"
                stroke="#B5553F"
                strokeWidth="1.15"
                strokeDasharray="2.2 1.9"
                opacity="0.9"
              />
            )}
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
            {p.isSpecial && (
              <g style={{ pointerEvents: "none" }}>
                <circle cx={p.x + r * 0.82} cy={p.y - r * 0.82} r="4.1" fill="#C08A00" stroke="#FFFDF7" strokeWidth="1" />
                <text
                  x={p.x + r * 0.82}
                  y={p.y - r * 0.82 + 2.4}
                  textAnchor="middle"
                  fontSize="5.8"
                  fontWeight="900"
                  fill="#FFFDF7"
                >
                  ★
                </text>
              </g>
            )}
            {p.isWarning && (
              <g style={{ pointerEvents: "none" }}>
                <circle cx={p.x + r * 0.82} cy={p.y - r * 0.82} r="4.1" fill="#B5553F" stroke="#FFFDF7" strokeWidth="1" />
                <text
                  x={p.x + r * 0.82}
                  y={p.y - r * 0.82 + 2.3}
                  textAnchor="middle"
                  fontSize="5.6"
                  fontWeight="900"
                  fill="#FFFDF7"
                >
                  !
                </text>
              </g>
            )}
            <title>
              {`${p.roundLabel}${p.job ? ` · ${p.job}` : ""} · ${p.turnCount}턴\n${p.personaName}${p.isWarning ? " (주의 신호)" : p.isSpecial ? " (스페셜)" : ""}\n성취 ${p.A} · 도전 ${challengeOf(p)}`}
            </title>
            {/* 탭 영역 — 작은 점도 손가락으로 누를 수 있게 투명 원을 덮는다 */}
            <circle cx={p.x} cy={p.y} r={Math.max(r + 9, 15)} fill="transparent" stroke="none" />
          </g>
        );
      })}

      {/* ── 8개 성향 이름표 ── */}
      <PersonaZoneLabels />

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

              {/* 성취 · 도전 칩 */}
              <g>
                <rect x={boxX + PAD_X + 2} y={boxY + 51} width="68" height="14.5" rx="7.25" fill={accent} opacity="0.1" />
                <text x={boxX + PAD_X + 36} y={boxY + 61} textAnchor="middle" fontSize="8" fontWeight="700" fill={INK.ink} opacity="0.78">
                  {`성취 A ${activePoint.A}`}
                </text>
                <rect x={boxX + PAD_X + 73} y={boxY + 51} width="68" height="14.5" rx="7.25" fill={INK.ink} opacity="0.06" />
                <text x={boxX + PAD_X + 109} y={boxY + 61} textAnchor="middle" fontSize="8" fontWeight="700" fill={INK.ink} opacity="0.78">
                  {`도전 X ${challengeOf(activePoint)}`}
                </text>
              </g>
            </g>
          );
        })()}

      {nodes.length === 0 && (
        <g>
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
  subtitle = "X축 안정 → 도전 · Y축 저성취 → 고성취 · 점 크기 = 행동력",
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
            {last.isWarning ? " · 주의" : last.isSpecial ? " · 스페셜" : ""}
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
              {p.isWarning && (
                <span style={{ fontWeight: 800, color: "#B5553F" }}>주의</span>
              )}
              {p.isSpecial && (
                <span style={{ fontWeight: 800, color: "#A97600" }}>스페셜</span>
              )}
              <span>
                성취 {p.A} · 도전 {challengeOf(p)}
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
