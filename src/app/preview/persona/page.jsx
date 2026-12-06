"use client";

// 페르소나 배지·지도 — 미리보기 (2026-12-06 · 13종 성향 반영: 12종 + 스페셜 기업가)
// 실제 앱과 같은 컴포넌트(PersonaTrajectoryCard)와 성향 데이터를 그대로 씁니다.
// 검색 노출은 하지 않습니다(robots noindex는 layout에서).

import { PERSONAS, PERSONA_LIST } from "@/components/pdf/personaDiagnosis";
import { PersonaTrajectoryCard } from "@/components/PersonaQuadrant";

// 한 판씩 13종 성향을 모두 지나간 예시 (각 판의 성향은 personaDiagnosis가 낸 값이라고 가정)
const SAMPLE = [
  ["DILIGENT_SAVER", 28, 18],
  ["SAFE_HAVEN_KEEPER", 41, 36],
  ["OPTIMISTIC_EXPLORER", 47, 63],
  ["STRATEGIC_BUILDER", 68, 72],
  ["ANXIOUS_ACHIEVER", 66, 44],
  ["MASTER_ARCHITECT", 82, 46],
  ["ACTIVE_RISK_TAKER", 74, 85],
  ["SENSITIVE_CHALLENGER", 42, 78],
  ["PARALYZED_OBSERVER", 24, 12],
  ["IMPULSIVE_TRADER", 31, 88],
  ["DEBT_TRAP_DRIFTER", 26, 92],
  ["CASHFLOW_BLIND_BUYER", 35, 58],
  ["ENTREPRENEUR", 71, 76],
];

const SAMPLE_POINTS = SAMPLE.map(([key, A, challenge], i) => ({
  index: i + 1,
  roundLabel: `${i + 1}회차`,
  personaKey: key,
  personaName: PERSONAS[key].name,
  isWarning: !!PERSONAS[key].isWarning,
  isSpecial: !!PERSONAS[key].isSpecial,
  A,
  challenge,
  label: `${i + 1}회차`,
  isCurrent: i === SAMPLE.length - 1,
}));

const ORDER = PERSONA_LIST.map((p) => p.key);

// 배지(classification 가운데 값)와 지도 X축이 같은 쪽인지 — 12종 전부 true여야 한다(스페셜은 별도).
function badgeMatchesMapLedger(p) {
  const badge = String(p.classification || "").split("/").map((s) => s.trim())[1] || "";
  const challengeSide = (p.map.x0 + p.map.x1) / 2 >= 50;
  return (badge === "저안정") === challengeSide;
}

export default function PersonaPreviewPage() {
  const matchCount = ORDER.filter((k) => badgeMatchesMapLedger(PERSONAS[k])).length;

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
            13대 성향 지도 · 배지 미리보기
          </h1>
          <p style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.65, margin: 0 }}>
            기본 8종 + 경고 4종 + 스페셜 기업가 1종입니다. 지도 가로축은 안정 → 도전, 배지는 고안정 / 저안정입니다.
            경고 4종은 붉은 점선 링과 ! 표시로, 기업가는 금빛 별 링과 ★ 표시로 구분합니다. 지도 칸은 늘리지 않습니다.
          </p>
        </div>

        <PersonaTrajectoryCard
          points={SAMPLE_POINTS}
          title="성향 궤적 · 13판"
          summary="열세 판을 지나며 저축가에서 시작해, 경고 4종(관망·단타·빚 늪·거품)을 거쳐 스페셜 기업가와 완성형 설계자까지 이동한 예시입니다."
        />

        {/* 13종 캐릭터 삽화 — SD 만화풍으로 전체 교체 (2026-12-06) */}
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
            <span>13종 캐릭터 삽화</span>
            <span style={{ fontSize: 9.5, fontWeight: 800, color: "#B5553F" }}>
              경고 4종 = 셋째 줄 · 기업가 = 마지막 칸
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 8,
              padding: 10,
            }}
          >
            {ORDER.map((key) => {
              const p = PERSONAS[key];
              return (
                <div key={key} style={{ textAlign: "center" }}>
                  <img
                    src={`/personas/${key.toLowerCase()}.webp`}
                    alt={p.name}
                    loading="lazy"
                    decoding="async"
                    style={{
                      width: "100%",
                      aspectRatio: "1 / 1",
                      borderRadius: 10,
                      border: p.isWarning ? "2px solid #E0A0A0" : p.isSpecial ? "2px solid #E4C46A" : "1px solid var(--border)",
                      display: "block",
                    }}
                  />
                  <div
                    style={{
                      fontSize: 8.5,
                      lineHeight: 1.35,
                      marginTop: 4,
                      fontWeight: p.isWarning ? 900 : 700,
                      color: p.isWarning ? "#B5553F" : p.isSpecial ? "#8A6200" : "var(--text-2)",
                      wordBreak: "keep-all",
                    }}
                  >
                    {p.icon} {p.name}
                  </div>
                </div>
              );
            })}
          </div>
          <div
            style={{
              padding: "0 13px 11px",
              fontSize: 9.5,
              color: "var(--text-3)",
              lineHeight: 1.6,
            }}
          >
            /public/personas/&#123;key&#125;.png · 512×512 · 13종 모두 같은 그림체의 귀여운 SD(데포르메) 만화풍
            삽화입니다. 배경은 성향 톤에 맞춘 파스텔 단색이고, 글자·숫자는 넣지 않았습니다.
          </div>
        </div>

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
            <span>13종 성향의 배지 · 지도 위치</span>
            <span style={{ fontSize: 9.5, fontWeight: 800, color: "#2E6F5E" }}>
              배지 ↔ 지도 {matchCount}/{ORDER.length} 일치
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
                  background: p.isWarning ? "#FFF8F4" : "transparent",
                }}
              >
                <span style={{ width: 4, height: 26, borderRadius: 2, background: p.color, flex: "0 0 auto" }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--text-1)" }}>
                    {p.icon} {p.name}
                    {p.isWarning ? (
                      <span style={{ marginLeft: 5, fontSize: 8.5, fontWeight: 800, color: "#B5553F" }}>주의 신호</span>
                    ) : p.isSpecial ? (
                      <span style={{ marginLeft: 5, fontSize: 8.5, fontWeight: 800, color: "#8A6200" }}>스페셜</span>
                    ) : null}
                  </div>
                  <div style={{ fontSize: 9.5, color: "var(--text-3)" }}>
                    X {p.map.x0}~{p.map.x1} · Y {p.map.y0}~{p.map.y1} · {parts[0]}
                    {p.isWarning || p.isSpecial ? ` · ${PERSONAS[p.zone]?.name || p.zone} 칸` : ""}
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
          배지는 앱 화면·PDF 리포트·프리미엄 코칭 리포트에 같은 글자로 들어갑니다. 경고 4종은
          치명적 실수 기준(충분한 현금 속 좋은 기회 2회 이상 포기 / 1턴 내 매도 2회 이상 /
          추가대출·나쁜 빚 반복 / 현금흐름 0 이하 자산 60% 이상)에 닿았을 때만 나오고,
          그 기준에 닿지 않은 저성취 도전자는 🌱 성장이 필요한 도전가로 남습니다.
          스페셜 💼 기업가는 저소득·작은 시드로 출발해 빅딜을 먼저 팔거나 남의 기회를 사서
          차익을 만든 판에만 붙습니다(12종 지도·분류는 그대로).
        </div>
      </div>
    </main>
  );
}
