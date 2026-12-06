"use client";

// 페르소나 배지·지도 — 미리보기 (2026-12-06 배지 4종 지도 일치 반영)
// 실제 앱과 같은 컴포넌트(PersonaTrajectoryCard)와 8대 성향 데이터를 그대로 씁니다.
// 검색 노출은 하지 않습니다(robots noindex는 layout에서).

import { PERSONAS } from "@/components/pdf/personaDiagnosis";
import { PersonaTrajectoryCard } from "@/components/PersonaQuadrant";

// 5판을 지나며 점이 움직인 예시 (각 판의 성향은 personaDiagnosis가 낸 값이라고 가정)
const SAMPLE_POINTS = [
  { index: 1, roundLabel: "1회차", personaKey: "DILIGENT_SAVER", personaName: "성실한 저축가", A: 28, challenge: 18, label: "1회차" },
  { index: 2, roundLabel: "2회차", personaKey: "SAFE_HAVEN_KEEPER", personaName: "안정 중심 자산가", A: 41, challenge: 36, label: "2회차" },
  { index: 3, roundLabel: "3회차", personaKey: "OPTIMISTIC_EXPLORER", personaName: "여유로운 탐험가", A: 47, challenge: 63, label: "3회차" },
  { index: 4, roundLabel: "4회차", personaKey: "STRATEGIC_BUILDER", personaName: "전략적 레버리지 전문가", A: 68, challenge: 72, label: "4회차" },
  { index: 5, roundLabel: "5회차", personaKey: "MASTER_ARCHITECT", personaName: "완성형 설계자", A: 82, challenge: 46, label: "5회차", isCurrent: true },
];

const ORDER = [
  "DILIGENT_SAVER",
  "SAFE_HAVEN_KEEPER",
  "ANXIOUS_ACHIEVER",
  "MASTER_ARCHITECT",
  "OPTIMISTIC_EXPLORER",
  "SENSITIVE_CHALLENGER",
  "STRATEGIC_BUILDER",
  "ACTIVE_RISK_TAKER",
];

// 배지(classification 가운데 값)와 지도 X축이 같은 쪽인지 — 8종 전부 true여야 한다.
function badgeMatchesMapLedger(p) {
  const badge = String(p.classification || "").split("/").map((s) => s.trim())[1] || "";
  const challengeSide = (p.map.x0 + p.map.x1) / 2 >= 50;
  return (badge === "저안정") === challengeSide;
}

export default function PersonaPreviewPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--bg)",
        padding: "18px 14px 40px",
      }}
    >
      <div style={{ maxWidth: 375, margin: "0 auto" }}>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.14em", color: "var(--text-3)" }}>
            CASHFLOW COACH · PREVIEW
          </div>
          <h1 style={{ fontSize: 21, fontWeight: 900, color: "var(--text-1)", letterSpacing: "-0.5px", margin: "3px 0 4px" }}>
            8대 성향 지도 · 배지 미리보기
          </h1>
          <p style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.65, margin: 0 }}>
            지도 가로축은 안정 → 도전, 배지는 고안정 / 저안정입니다. 여덟 성향 모두 배지가
            지도 위치와 맞습니다. 모바일 375px 폭 그대로입니다.
          </p>
        </div>

        <PersonaTrajectoryCard
          points={SAMPLE_POINTS}
          title="성향 궤적"
          summary="다섯 판을 지나며 성실한 저축가에서 완성형 설계자 쪽으로 이동했습니다."
        />

        <div
          style={{
            marginTop: 16,
            borderRadius: 14,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "9px 13px",
              borderBottom: "1px solid var(--border)",
              fontSize: 11,
              fontWeight: 900,
              color: "var(--text-1)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span>여덟 성향의 배지 · 지도 위치</span>
            <span style={{ fontSize: 9.5, fontWeight: 800, color: "#2E6F5E" }}>
              배지 ↔ 지도 {ORDER.filter((k) => badgeMatchesMapLedger(PERSONAS[k])).length}/{ORDER.length} 일치
            </span>
          </div>
          {ORDER.map((key) => {
            const p = PERSONAS[key];
            const parts = String(p.classification || "").split("/").map((s) => s.trim());
            const badge = parts[1] || "";
            const badgeMove = badge === "저안정";
            const mismatch = !badgeMatchesMapLedger(p);
            return (
              <div
                key={key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "9px 13px",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <span style={{ width: 4, height: 26, borderRadius: 2, background: p.color, flex: "0 0 auto" }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--text-1)" }}>{p.name}</div>
                  <div style={{ fontSize: 9.5, color: "var(--text-3)" }}>
                    X {p.map.x0}~{p.map.x1} · Y {p.map.y0}~{p.map.y1} · {parts[0]}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 800,
                    padding: "3px 8px",
                    borderRadius: 999,
                    whiteSpace: "nowrap",
                    color: badgeMove ? "#8A4B12" : "#2E6F5E",
                    background: badgeMove ? "#F3E3CF" : "#E4EFE9",
                    border: `1px solid ${mismatch ? "#E0A0A0" : badgeMove ? "#E3C9A8" : "#C6DED2"}`,
                  }}
                >
                  {badge}
                </span>
              </div>
            );
          })}
        </div>

        <div
          style={{
            marginTop: 14,
            padding: "11px 13px",
            borderRadius: 12,
            border: "1px dashed var(--border)",
            background: "var(--surface-2)",
            fontSize: 10.5,
            color: "var(--text-2)",
            lineHeight: 1.65,
          }}
        >
          배지는 앱 화면·PDF 리포트·프리미엄 코칭 리포트에 같은 글자로 들어갑니다.
          지도 좌표와 축은 그대로 두고, 위치와 반대였던 네 곳(성실한 저축가·신중한 성취자 → 고안정,
          여유로운 탐험가·전략적 레버리지 → 저안정)의 배지 글자만 지도에 맞췄습니다.
        </div>
      </div>
    </main>
  );
}
