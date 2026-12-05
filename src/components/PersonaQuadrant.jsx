"use client";

/**
 * PersonaQuadrant.jsx — 다회 플레이 성향 궤적 (사분면 차트)
 *
 * Drawings.jsx와 같은 손그림 톤(크림 종이, 에메랄드·황토·테라코타 잉크)으로 그린 SVG 차트.
 *  · X축 = 안정성(S), Y축 = 성취도(A) 0~100
 *  · 점 = 한 판, 점 크기 = 행동력(활동성)
 *  · 점들을 화살표로 이어 "1회차 → 2회차 → 3회차…" 변화를 한눈에 본다
 *
 * 사용:
 *   <PersonaTrajectoryCard points={points} summary={...} />
 *   <PersonaQuadrantChart points={points} />
 */

import { useEffect, useRef, useState } from "react";
import { INK } from "./Drawings";

const QUADRANTS = [
  { key: "MASTER", x: "right", y: "top", short: "완성형 설계자", tone: INK.emerald },
  { key: "EXPLORER", x: "left", y: "top", short: "여유로운 탐험가", tone: INK.blue },
  { key: "ANXIOUS", x: "right", y: "bottom", short: "신중한 성취자", tone: INK.gold },
  { key: "CHALLENGER", x: "left", y: "bottom", short: "성장이 필요한 도전가", tone: INK.clay },
];

const PAD = { left: 30, right: 12, top: 14, bottom: 30 };
const W = 330;
const H = 300;
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

const px = (s) => PAD.left + (Math.max(0, Math.min(100, s)) / 100) * PLOT_W;
const py = (a) => PAD.top + (1 - Math.max(0, Math.min(100, a)) / 100) * PLOT_H;

function ArrowHead({ from, to, color = INK.ink }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 3) return null; // 같은 자리의 연속 기록 — 화살표 생략
  const ux = dx / len;
  const uy = dy / len;
  const tip = { x: to.x - ux * 10, y: to.y - uy * 10 };
  const size = 4.6;
  const baseX = tip.x - ux * size * 1.6;
  const baseY = tip.y - uy * size * 1.6;
  const nx = -uy;
  const ny = ux;
  return (
    <path
      d={`M${tip.x.toFixed(2)} ${tip.y.toFixed(2)} L${(baseX + nx * size).toFixed(2)} ${(baseY + ny * size).toFixed(2)} L${(baseX - nx * size).toFixed(2)} ${(baseY - ny * size).toFixed(2)} Z`}
      fill={color}
      opacity="0.55"
      stroke="none"
    />
  );
}

export function PersonaQuadrantChart({ points = [], height }) {
  const raw = Array.isArray(points) ? points : [];
  // 같은 점수(A·S 동일)가 겹치면 보이지 않으므로, 겹친 만큼 조금씩 비켜 그린다.
  const placed = [];
  const clamp = (v) => Math.max(2, Math.min(98, v));
  const pts = raw.map((p) => {
    let s = clamp(p.S);
    let a = clamp(p.A);
    let shift = 0;
    while (placed.some((q) => Math.abs(q.S - s) < 3.5 && Math.abs(q.A - a) < 3.5)) {
      shift += 1;
      s = clamp(p.S + 3.2 * shift);
      a = clamp(p.A + 3.2 * shift);
    }
    placed.push({ S: s, A: a });
    return { ...p, _S: s, _A: a };
  });
  const midX = px(50);
  const midY = py(50);

  // ─── 모바일 말풍선: 점(회차)을 탭하면 아래 요약 박스가 토글로 뜨다 ───
  const svgRef = useRef(null);
  const [activeIdx, setActiveIdx] = useState(null);
  // 기록이 다시 로드되어 점 수가 줄면 자동으로 닫힌 것으로 본다 (인덱스 범위 밖 → null)
  const activePoint = activeIdx != null && activeIdx < pts.length ? pts[activeIdx] || null : null;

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
      } catch { /* ignore */ }
    }
    return p.label || "";
  };

  const clip = (text, max) => {
    const s = String(text ?? "");
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  };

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
      {/* 종이 바탕 */}
      <rect x="0.5" y="0.5" width={W - 1} height={H - 1} rx="10" fill={INK.paper} opacity="0.55" />

      {/* 사분면 옅은 워시 */}
      <rect x={midX} y={midY} width={PAD.left + PLOT_W - midX} height={PAD.top + PLOT_H - midY}
        fill={INK.emerald} opacity="0.05" />
      <rect x={PAD.left} y={PAD.top} width={midX - PAD.left} height={midY - PAD.top}
        fill={INK.blue} opacity="0.045" />
      <rect x={midX} y={PAD.top} width={PAD.left + PLOT_W - midX} height={midY - PAD.top}
        fill={INK.gold} opacity="0.05" />
      <rect x={PAD.left} y={midY} width={midX - PAD.left} height={PAD.top + PLOT_H - midY}
        fill={INK.clay} opacity="0.045" />

      {/* 사분면 이름 */}
      {QUADRANTS.map((q) => {
        const x = q.x === "right" ? PAD.left + PLOT_W - 2 : PAD.left + 2;
        const y = q.y === "top" ? PAD.top + 9 : PAD.top + PLOT_H - 3;
        return (
          <text
            key={q.key}
            x={x}
            y={y}
            textAnchor={q.x === "right" ? "end" : "start"}
            fontSize="8.5"
            fill={q.tone}
            opacity="0.7"
            style={{ letterSpacing: 0.1 }}
          >
            {q.short}
          </text>
        );
      })}

      {/* 프레임 · 중앙선 */}
      <rect
        x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H}
        fill="none" stroke={INK.ink} strokeWidth="1.3" opacity="0.35" rx="3"
      />
      <line x1={midX} y1={PAD.top} x2={midX} y2={PAD.top + PLOT_H}
        stroke={INK.ink} strokeWidth="0.9" strokeDasharray="3 4" opacity="0.35" />
      <line x1={PAD.left} y1={midY} x2={PAD.left + PLOT_W} y2={midY}
        stroke={INK.ink} strokeWidth="0.9" strokeDasharray="3 4" opacity="0.35" />

      {/* 눈금 */}
      {[0, 50, 100].map((v) => (
        <g key={`y${v}`} opacity="0.55">
          <text x={PAD.left - 5} y={py(v) + 3} textAnchor="end" fontSize="8" fill={INK.ink}>{v}</text>
          <line x1={PAD.left - 3} y1={py(v)} x2={PAD.left} y2={py(v)} stroke={INK.ink} strokeWidth="0.8" />
        </g>
      ))}
      {[0, 50, 100].map((v) => (
        <g key={`x${v}`} opacity="0.55">
          <text x={px(v)} y={PAD.top + PLOT_H + 10} textAnchor="middle" fontSize="8" fill={INK.ink}>{v}</text>
          <line x1={px(v)} y1={PAD.top + PLOT_H} x2={px(v)} y2={PAD.top + PLOT_H + 3} stroke={INK.ink} strokeWidth="0.8" />
        </g>
      ))}

      {/* 축 이름 */}
      <text x={PAD.left + PLOT_W / 2} y={H - 4} textAnchor="middle" fontSize="9.5" fill={INK.ink} opacity="0.85">
        안정성 →
      </text>
      <text
        x={11} y={PAD.top + PLOT_H / 2} textAnchor="middle" fontSize="9.5" fill={INK.ink} opacity="0.85"
        transform={`rotate(-90 11 ${PAD.top + PLOT_H / 2})`}
      >
        성취도 →
      </text>

      {/* 궤적 선 + 화살표 */}
      {pts.slice(1).map((p, i) => {
        const prev = pts[i];
        const from = { x: px(prev._S), y: py(prev._A) };
        const to = { x: px(p._S), y: py(p._A) };
        return (
          <g key={`seg-${i}`}>
            <line
              x1={from.x} y1={from.y} x2={to.x} y2={to.y}
              stroke={INK.ink} strokeWidth="1.2" strokeDasharray="5 3" opacity="0.45"
              strokeLinecap="round"
            />
            <ArrowHead from={from} to={to} />
          </g>
        );
      })}

      {/* 점 */}
      {pts.map((p, i) => {
        const cx = px(p._S);
        const cy = py(p._A);
        const r = 4.6 + (Math.min(100, Math.max(0, p.activityScore || 0)) / 100) * 3.4;
        const isLast = i === pts.length - 1;
        return (
          <g
            key={`pt-${i}`}
            role="button"
            aria-label={`${p.roundLabel} ${p.personaName} · 성취 ${p.A} · 안정 ${p.S}`}
            onClick={(e) => {
              e.stopPropagation();
              setActiveIdx((prev) => (prev === i ? null : i));
            }}
            style={{ cursor: "pointer" }}
          >
            {isLast && (
              <circle cx={cx} cy={cy} r={r + 4} fill={p.color} opacity="0.14" />
            )}
            {activeIdx === i && (
              <circle cx={cx} cy={cy} r={r + 7} fill="none" stroke={p.color} strokeWidth="1.2" opacity="0.75" />
            )}
            <circle
              cx={cx} cy={cy} r={r}
              fill={p.color} fillOpacity={isLast ? 0.92 : 0.72}
              stroke={INK.paper} strokeWidth="1.4"
            />
            <text
              x={cx} y={cy + 2.6} textAnchor="middle" fontSize="6.8" fontWeight="700"
              fill="#FFFDF7" style={{ pointerEvents: "none" }}
            >
              {p.index}
            </text>
            <title>
              {`${p.roundLabel}${p.job ? ` · ${p.job}` : ""} · ${p.turnCount}턴\n성취 ${p.A} · 안정 ${p.S} · ${p.personaName}`}
            </title>
            {/* 탭 영역 — 작은 점도 손가락으로 누를 수 있게 투명 원을 덮는다 */}
            <circle cx={cx} cy={cy} r={Math.max(r + 10, 16)} fill="transparent" stroke="none" />
          </g>
        );
      })}

      {/* 탭한 점의 요약 말풍선 (모바일) — hover <title>은 데스크톱용으로 그대로 둔다 */}
      {activePoint && (() => {
        const BOX_W = 158;
        const LINE_H = 12;
        const PAD_X = 7;
        const PAD_Y = 6;
        const lines = [
          { text: clip(`${activePoint.roundLabel}${activePoint.isCurrent ? " · 이번 판" : ""} · ${pointDateLabel(activePoint)}`, 24), bold: false },
          { text: clip(`${activePoint.job || "직업 미기록"} · ${activePoint.turnCount}턴`, 24), bold: false },
          { text: clip(activePoint.personaName, 20), bold: true },
          { text: `성취 A ${activePoint.A} · 안정 S ${activePoint.S}`, bold: false },
        ];
        const BOX_H = PAD_Y * 2 + lines.length * LINE_H;
        const dotX = px(activePoint._S);
        const dotY = py(activePoint._A);
        const boxX = Math.max(2, Math.min(W - BOX_W - 2, dotX - BOX_W / 2));
        let boxY = dotY - BOX_H - 12;
        if (boxY < 2) boxY = dotY + 12;
        boxY = Math.max(2, Math.min(H - BOX_H - 2, boxY));
        const tailY = boxY + BOX_H < dotY ? boxY + BOX_H : boxY;

        return (
          <g pointerEvents="none">
            <line
              x1={dotX} y1={dotY} x2={Math.max(boxX + 8, Math.min(boxX + BOX_W - 8, dotX))} y2={tailY}
              stroke={activePoint.color} strokeWidth="0.9" opacity="0.45" strokeDasharray="2 2"
            />
            <rect
              x={boxX} y={boxY} width={BOX_W} height={BOX_H} rx="7"
              fill={INK.paper} fillOpacity="0.98" stroke={activePoint.color} strokeWidth="1.1"
            />
            {lines.map((line, li) => (
              <text
                key={`tip-${li}`}
                x={boxX + PAD_X}
                y={boxY + PAD_Y + LINE_H * (li + 1) - 3}
                fontSize={line.bold ? 8.4 : 7.8}
                fontWeight={line.bold ? 800 : 600}
                fill={line.bold ? activePoint.color : INK.ink}
              >
                {line.text}
              </text>
            ))}
          </g>
        );
      })()}

      {pts.length === 0 && (
        <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="9" fill={INK.ink} opacity="0.5">
          아직 그릴 기록이 없습니다
        </text>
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 4 }}>
        <div style={{ fontSize: compact ? 12 : 13, fontWeight: 900, color: "var(--text-1)" }}>
          {title}
        </div>
        {last && (
          <div style={{ fontSize: 10, fontWeight: 700, color: last.color }}>
            {last.isCurrent ? "이번 판" : last.roundLabel} · {last.personaName}
          </div>
        )}
      </div>
      <div style={{ fontSize: 9.5, color: "var(--text-2)", marginBottom: 6, lineHeight: 1.4 }}>
        {subtitle}
      </div>

      <PersonaQuadrantChart points={pts} />

      {summary && (
        <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 4, lineHeight: 1.5 }}>
          {summary}
        </div>
      )}

      {/* 최근 3판 요약 목록 */}
      {pts.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {pts.slice(-3).map((p) => (
            <div
              key={`${p.index}-${p.ts || p.label}`}
              style={{
                display: "flex", alignItems: "center", gap: 5,
                padding: "3px 7px", borderRadius: 999,
                background: "var(--surface-2)", border: `1px solid ${p.color}40`,
                fontSize: 9, color: "var(--text-2)",
              }}
            >
              <span
                style={{
                  width: 12, height: 12, borderRadius: 999, background: p.color,
                  color: "#FFFDF7", fontSize: 7.5, fontWeight: 800,
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                }}
              >
                {p.index}
              </span>
              <span style={{ fontWeight: 700, color: p.color }}>{p.personaName}</span>
              <span>A {p.A} · S {p.S}</span>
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
        borderRadius: 12,
        background: "var(--surface)",
        border: "1px solid var(--border)",
        marginBottom: 12,
      }}
    >
      {body}
    </div>
  );
}
