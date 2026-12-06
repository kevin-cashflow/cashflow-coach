"use client";

// 페르소나 배지·지도 — 미리보기 (2026-12-06 A안 확인용)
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
            A안 적용 후 화면입니다. 배지(지키는 형 / 움직이는 형)와 지도 가로축이 같은 말을 씁니다.
            모바일 375px 폭 그대로입니다.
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
            }}
          >
            여덟 성향의 배지
          </div>
          {ORDER.map((key) => {
            const p = PERSONAS[key];
            const parts = String(p.classification || "").split("/").map((s) => s.trim());
            const badge = parts[1] || "";
            const moveSide = badge === "움직이는 형";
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
                  <div style={{ fontSize: 9.5, color: "var(--text-3)" }}>{p.nameEn}</div>
                </div>
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 800,
                    padding: "3px 8px",
                    borderRadius: 999,
                    whiteSpace: "nowrap",
                    color: moveSide ? "#8A4B12" : "#2E6F5E",
                    background: moveSide ? "#F3E3CF" : "#E4EFE9",
                    border: `1px solid ${moveSide ? "#E3C9A8" : "#C6DED2"}`,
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
          카드 이미지 8장에 인쇄된 글자는 다음 단계에서 맞춥니다.
        </div>
      </div>
    </main>
  );
}
