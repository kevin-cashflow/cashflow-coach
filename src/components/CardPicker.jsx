"use client";

import { useEffect, useMemo, useState } from "react";
import { Doodle } from "./Drawings";
import { storyOnlyText } from "@/lib/cardMeta";

/**
 * CardPicker.jsx — 실제 캐쉬플로우 보드게임 카드 모양의 선택 UI
 *
 * 네이티브 <select> 대신 카드가 종이 카드처럼 보이게 그려서
 * 스크롤하며 탭해 고른다. 카드 타입별 종이색으로 구분한다.
 */

const PALETTE = {
  deal1: {
    label: "SMALL DEAL · 작은 거래",
    bg: "#E3EFD9",
    bgDeep: "#D3E6C4",
    ink: "#2C5540",
    line: "#9DBF97",
    chip: "#C9DFBC",
  },
  deal2: {
    label: "BIG DEAL · 큰 거래",
    bg: "#DFE7F4",
    bgDeep: "#CFDBEE",
    ink: "#2B4568",
    line: "#9DB4D3",
    chip: "#C7D6EC",
  },
  market: {
    label: "MARKET · 시장",
    bg: "#EAE1F3",
    bgDeep: "#DFD2EC",
    ink: "#4E3A70",
    line: "#B7A5CE",
    chip: "#DED0EE",
  },
  doodad: {
    label: "DOODAD · 소비",
    bg: "#F8E1E4",
    bgDeep: "#F3D3D8",
    ink: "#7C3040",
    line: "#D9AEB6",
    chip: "#F3CFD5",
  },
  neutral: {
    label: "CARD",
    bg: "#FBF3E2",
    bgDeep: "#F4E8D2",
    ink: "#4A3C27",
    line: "#D9C7A6",
    chip: "#EFDFC2",
  },
};

export function cardPalette(kind) {
  return PALETTE[kind] || PALETTE.neutral;
}

/* ────────────────────────────────────────────────────────────
   카드 한 장
   ──────────────────────────────────────────────────────────── */
export function CashflowCard({ card, kind = "deal1", fields = [], selected = false, disabled = false, badge, footnote }) {
  const p = cardPalette(kind);
  // 본문은 스토리 설명만 — 시장 거래가·배당금·ROI 문구는 점선 아래 정보칸(fields)으로 내린다.
  const desc = storyOnlyText(card);
  const rawSub = card?.sub || card?.title || "";
  // 두다드 카드는 sub에 설명이 잘려 들어있는 경우가 많다 → 제목/본문을 나눈다
  const looksLikeDesc = !!rawSub && (rawSub.length > 26 || (desc && desc.startsWith(rawSub.slice(0, 8))));
  const m = desc.match(/^(.{2,42}?[.!?])\s*(.*)$/);
  const derivedTitle = looksLikeDesc || !rawSub;
  // 본문이 잘리지 않게: 첫 문장을 제목으로 쓰되, 문장 부호가 없거나 길면 나머지를 그대로 본문으로 넘긴다.
  let title;
  let body;
  if (derivedTitle) {
    if (m) {
      title = m[1].replace(/[.!?]$/, "");
      body = m[2];
    } else if (desc.length > 42) {
      title = desc.slice(0, 42);
      body = desc.slice(42);
    } else {
      title = desc || "카드";
      body = "";
    }
  } else {
    title = rawSub;
    body = desc;
  }
  // 정보칸 첫 칸이 종목명 같은 '제목역'이면 위의 큰 제목을 또 쓰지 않는다 (카드 이름 중복 방지)
  const hasHeadingField = fields.some((f) => f && f.heading);
  return (
    <div
      style={{
        position: "relative",
        borderRadius: 16,
        padding: "14px 16px 13px",
        background: `linear-gradient(160deg, ${p.bg} 0%, ${p.bgDeep} 100%)`,
        border: selected ? `2px solid ${p.ink}` : `1.5px solid ${p.line}`,
        boxShadow: selected
          ? `0 0 0 3px ${p.ink}22, 0 14px 26px -22px rgba(48,36,20,0.8)`
          : "0 10px 22px -20px rgba(48,36,20,0.75)",
        opacity: disabled ? 0.45 : 1,
        transition: "box-shadow .15s ease, border-color .15s ease",
        overflow: "hidden",
      }}
    >
      {/* 종이 결: 위쪽 아주 옅은 띠 */}
      <div style={{ position: "absolute", inset: "0 0 auto 0", height: 5, background: p.ink, opacity: 0.14 }} />

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.8, color: p.ink, opacity: 0.7 }}>
          {p.label}
        </span>
        {selected ? (
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: 4,
              padding: "2px 8px", borderRadius: 999, background: p.ink, color: "#fff",
              fontSize: 9.5, fontWeight: 800,
            }}
          >
            <Doodle name="check-simple" size={11} tone="#FFFFFF" /> 선택됨
          </span>
        ) : badge ? (
          <span style={{ fontSize: 9.5, fontWeight: 700, color: p.ink, opacity: 0.7 }}>{badge}</span>
        ) : null}
      </div>

      {!hasHeadingField && (
        <div style={{ fontSize: 15.5, fontWeight: 900, color: p.ink, textAlign: "center", lineHeight: 1.35 }}>
          {title}
        </div>
      )}

      {body && (
        <p
          style={{
            fontSize: 11.5, lineHeight: 1.65, color: p.ink, opacity: 0.92,
            margin: "8px 0 0", textAlign: "center", whiteSpace: "pre-line", wordBreak: "keep-all",
          }}
        >
          {body}
        </p>
      )}

      {card?.special && (
        <div
          style={{
            marginTop: 8, padding: "5px 9px", borderRadius: 8,
            background: "rgba(255,255,255,0.55)", border: `1px dashed ${p.line}`,
            fontSize: 10.5, fontWeight: 700, color: p.ink, textAlign: "center",
          }}
        >
          {card.special}
        </div>
      )}

      {fields.length > 0 && (
        <div
          style={{
            marginTop: 11, paddingTop: 9, borderTop: `1px dashed ${p.line}`,
            display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5px 12px",
          }}
        >
          {fields.map((f, i) => (
            <div
              key={i}
              style={{
                display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6,
                // 칸 수가 홀수면 마지막 항목이 한 줄을 넓게 쓴다 (빈 반쪽이 생기지 않게)
                gridColumn: fields.length % 2 === 1 && i === fields.length - 1 ? "1 / -1" : undefined,
              }}
            >
              {f.heading ? (
                <span style={{
                  fontSize: 13.5, fontWeight: 900, color: f.tone || p.ink,
                  letterSpacing: "-0.2px", whiteSpace: "nowrap",
                }}>
                  {f.value}
                </span>
              ) : (
                <>
                  <span style={{ fontSize: 10.5, color: p.ink, opacity: 0.72, whiteSpace: "nowrap" }}>{f.label}</span>
                  <span style={{
                    fontSize: 11.5, fontWeight: 800, color: f.tone || p.ink, whiteSpace: "nowrap",
                    fontVariantNumeric: "tabular-nums",
                  }}>
                    {f.value}
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {footnote && (
        <div style={{ marginTop: 8, fontSize: 9.5, color: p.ink, opacity: 0.6 }}>{footnote}</div>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   카드 목록 (스크롤 + 검색)
   ──────────────────────────────────────────────────────────── */
export function CardPicker({
  cards = [],
  selectedKey = null,
  onSelect,
  searchable = true,
  maxHeight = "min(60vh, 520px)",
  emptyText = "선택할 카드가 없습니다",
  usedCount = 0,
  hint,
  // 카드 장수(남은 장수·이미 뽑힌 장수)는 어드민(딜러)에게만 보인다.
  // 일반 사용자·게스트에게는 숫자·문구를 전혀 렌더링하지 않는다.
  isAdmin = false,
}) {
  const [q, setQ] = useState("");
  // 카드를 고르면 목록·검색창을 접고 그 카드만 남긴다. "다시 고르기"로 다시 펼친다.
  const [expanded, setExpanded] = useState(false);

  // 단계가 바뀌어 선택이 달라지면 항상 접힌 상태로 시작
  useEffect(() => {
    setExpanded(false);
  }, [selectedKey]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return cards;
    return cards.filter(({ card }) => {
      const hay = `${card?.sub || ""} ${card?.desc || ""} ${card?.special || ""} ${card?.cf || ""}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [cards, q]);

  const selectedEntry = useMemo(
    () => (selectedKey ? cards.find((c) => c.key === selectedKey) : null),
    [cards, selectedKey]
  );
  const collapsed = !!selectedEntry && !expanded;

  const handlePick = (card, key) => {
    setExpanded(false); // 다른 카드를 고르면 바로 다시 접힌다
    onSelect?.(card, key);
  };

  // ── 선택 완료: 그 카드 1장만 ──
  if (collapsed) {
    return (
      <div>
        <div
          style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            gap: 8, marginBottom: 8,
          }}
        >
          <span
            style={{
              display: "inline-flex", alignItems: "center", gap: 5,
              fontSize: 10.5, fontWeight: 800, color: "#2C5540",
            }}
          >
            <Doodle name="check-simple" size={13} tone="#2C5540" />
            선택한 카드
          </span>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={{
              display: "inline-flex", alignItems: "center", gap: 4,
              padding: "9px 15px", minHeight: 40, borderRadius: 999,
              border: "1.5px solid #4A76A0", background: "var(--surface-2)",
              color: "#4A76A0", fontSize: 12, fontWeight: 800, cursor: "pointer",
              touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
            }}
          >
            <Doodle name="refresh" size={13} tone="#4A76A0" />
            다시 고르기
          </button>
        </div>

        <CashflowCard
          card={selectedEntry.card}
          kind={selectedEntry.kind}
          fields={selectedEntry.fields}
          badge={selectedEntry.badge}
          footnote={selectedEntry.footnote}
          selected
        />

        <div
          style={{
            marginTop: 7, fontSize: 9.5, color: "var(--text-3b)",
            textAlign: "center", lineHeight: 1.5,
          }}
        >
          잘못 골랐다면 위의 <strong style={{ color: "#4A76A0" }}>다시 고르기</strong>를 누르면 전체 목록이 다시 열립니다.
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 10.5, fontWeight: 700, color: "var(--text-2)" }}>
          <Doodle name="briefcase" size={13} tone="#8C6412" />
          {isAdmin ? (
            <>
              {cards.length}장 남음
              {usedCount > 0 && (
                <span style={{ color: "var(--text-3b)", fontWeight: 600 }}>· 이미 뽑힌 {usedCount}장 제외</span>
              )}
            </>
          ) : (
            "카드 선택"
          )}
        </span>
        {hint && <span style={{ fontSize: 9.5, color: "var(--text-3b)" }}>{hint}</span>}
      </div>

      {searchable && cards.length > 6 && (
        <div style={{ position: "relative", marginBottom: 8 }}>
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="카드 찾기 (이름·설명)"
            style={{
              width: "100%", padding: "9px 12px 9px 32px", borderRadius: 10,
              border: "1px solid var(--border)", background: "var(--surface-2)",
              color: "var(--text-1)", fontSize: 12, outline: "none", boxSizing: "border-box",
            }}
          />
          <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}>
            <Doodle name="search" size={14} tone="#98a1ab" />
          </span>
        </div>
      )}

      {shown.length === 0 ? (
        <div style={{ padding: "22px 12px", textAlign: "center", fontSize: 11.5, color: "var(--text-3b)" }}>
          {cards.length === 0 ? emptyText : "검색 결과가 없습니다"}
        </div>
      ) : (
        <div
          role="listbox"
          aria-label="카드 선택"
          style={{
            maxHeight, overflowY: "auto", overscrollBehavior: "contain",
            display: "flex", flexDirection: "column", gap: 10,
            padding: "2px 2px 4px", WebkitOverflowScrolling: "touch",
          }}
        >
          {shown.map(({ key, card, kind, fields, badge, footnote }) => {
            const selected = key === selectedKey;
            return (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => handlePick(card, key)}
                style={{
                  display: "block", width: "100%", padding: 0, border: "none",
                  background: "transparent", cursor: "pointer", textAlign: "left",
                }}
              >
                <CashflowCard
                  card={card}
                  kind={kind}
                  fields={fields}
                  badge={badge}
                  footnote={footnote}
                  selected={selected}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
