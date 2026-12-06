"use client";

/**
 * 부의 6계단 — 지금 내 위치 (2026-12-06 개편)
 *
 * 원칙
 *  - 처음 보는 사람이 3초 안에 이해한다: 쉬운 이름 + 한 줄 뜻
 *  - '지금 내 위치' 배지와 '다음 칸으로 가는 한 가지 기준'을 가장 크게
 *  - 한 칸씩 올라가는 계단이 눈에 보이게 (아래 1계단 → 위 6계단, 오른쪽으로 한 칸씩)
 *  - 375px에서 글자 겹침·잘림 없이, PDF·인쇄에서도 같은 구조
 *
 * diagnoseFinancialLevel()의 단계 이름·판정 기준과 짝을 맞춘다.
 */

export const WEALTH_LADDER = [
  {
    n: 1,
    key: "depend",
    easy: "월급에 기대는 삶",
    official: "경제적 의존",
    plain: "일해서 번 돈으로 삽니다. 일을 멈추면 바로 멈춥니다.",
    gate: "생활비 3개월치 비상금 만들기",
    color: "#B5654A",
    soft: "#F8E9E2",
  },
  {
    n: 2,
    key: "survive",
    easy: "비상금이 있는 삶",
    official: "경제적 생존",
    plain: "몇 달은 버틸 수 있는 현금이 있습니다.",
    gate: "그 현금으로 첫 자산 사기",
    color: "#B98A2E",
    soft: "#FAF0D9",
  },
  {
    n: 3,
    key: "first-asset",
    easy: "첫 자산이 있는 삶",
    official: "재정적 안정",
    plain: "돈을 벌어다 주는 물건을 하나 가졌습니다. 아직 일에 기댑니다.",
    gate: "자산이 버는 돈을 생활비의 절반까지 키우기",
    color: "#7C8F5B",
    soft: "#EEF1E0",
  },
  {
    n: 4,
    key: "half-covered",
    easy: "반은 자산이 버는 삶",
    official: "금융 안정성",
    plain: "생활비의 절반을 자산이 벌어다 줍니다.",
    gate: "자산이 버는 돈을 생활비의 2배까지 키우기",
    color: "#2E6F5E",
    soft: "#E4EFE9",
  },
  {
    n: 5,
    key: "choice",
    easy: "일이 선택이 되는 삶",
    official: "경제적 자유",
    plain: "일을 안 해도 생활비가 나옵니다.",
    gate: "생활비의 5배까지 키우기",
    color: "#2F4C6B",
    soft: "#E6ECF3",
  },
  {
    n: 6,
    key: "give",
    easy: "남기는 삶",
    official: "재정적 풍요",
    plain: "자산이 버는 돈이 생활비를 크게 넘습니다.",
    gate: "지키기, 그리고 남기는 일로 넓히기",
    color: "#1F3A54",
    soft: "#DEE7F0",
  },
];

const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")}`;

export function WealthLevelSection({ financialLevel }) {
  const fl = financialLevel;
  if (!fl) return null;

  const current = Math.max(1, Math.min(6, Number(fl.level) || 1));
  const meta = WEALTH_LADDER[current - 1];
  const color = fl.color && fl.color.startsWith("#") ? fl.color : meta.color;
  const snap = fl.snapshot || null;
  const coverage = snap && snap.totalExpense > 0 ? snap.passiveIncome / snap.totalExpense : 0;

  return (
    <section
      style={{
        borderRadius: 18,
        border: "1px solid var(--border)",
        background: "linear-gradient(180deg, #FFFDF8 0%, #FAF6EE 100%)",
        boxShadow: "var(--shadow-card)",
        padding: "18px 16px 16px",
        marginBottom: 16,
      }}
    >
      {/* 머리말 */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span
          style={{
            width: 26, height: 26, borderRadius: 9, background: "#F3E7C9",
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            fontSize: 14, color: "#8C6412", flex: "0 0 auto",
          }}
          aria-hidden
        >
          ▤
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 900, color: "var(--text-1)", letterSpacing: "-0.3px" }}>
            부의 6계단 — 지금 내 위치
          </div>
          <div style={{ fontSize: 10.5, color: "var(--text-2)", lineHeight: 1.5, marginTop: 1 }}>
            생활비를 ‘자산이 벌어다 주는 돈’이 얼마나 덮는지로 나눈 여섯 칸입니다.
          </div>
        </div>
      </div>

      <div style={{
        display: "flex", flexDirection: "column", gap: 2,
        margin: "10px 0 8px", fontSize: 9, color: "var(--text-3)",
      }}>
        <span style={{ fontWeight: 700 }}>↑ 위로 갈수록 자산이 더 많이 벌어다 줍니다</span>
        <span>✓ 지나온 칸 · ● 지금 내 위치 · ○ 남은 칸</span>
      </div>

      {/* 계단 — 아래가 1계단, 위가 6계단. 오른쪽으로 한 칸씩 올라간다 */}
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {[...WEALTH_LADDER].reverse().map((L) => {
          const isCurrent = L.n === current;
          const isPast = L.n < current;
          const indent = (L.n - 1) * 8;
          return (
            <div
              key={L.n}
              style={{
                marginLeft: indent,
                display: "flex",
                alignItems: "stretch",
                gap: 7,
                minWidth: 0,
              }}
            >
              {/* 번호 기둥 */}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 20, flex: "0 0 auto" }}>
                <span
                  style={{
                    width: isCurrent ? 22 : 19,
                    height: isCurrent ? 22 : 19,
                    borderRadius: 999,
                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                    fontSize: isCurrent ? 10.5 : 9,
                    fontWeight: 900,
                    color: isCurrent ? "#FFFDF7" : isPast ? "#FFFFFF" : L.color,
                    background: isCurrent ? L.color : isPast ? L.color : "#FFFFFF",
                    border: `1.5px solid ${isCurrent || isPast ? L.color : L.color + "55"}`,
                    boxShadow: isCurrent ? `0 0 0 3px ${L.color}22` : "none",
                  }}
                >
                  {isPast ? "✓" : L.n}
                </span>
                {L.n !== 6 && (
                  <span style={{ flex: 1, minHeight: 6, width: 1.5, background: isPast || isCurrent ? L.color + "55" : "var(--border)", marginTop: 2 }} />
                )}
              </div>

              {/* 계단 카드 */}
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: isCurrent ? "10px 11px" : "7px 10px",
                  borderRadius: 11,
                  background: isCurrent ? L.soft : isPast ? "#FFFFFF99" : "transparent",
                  border: isCurrent ? `2px solid ${L.color}` : `1px solid ${isPast ? "var(--border)" : "var(--border-soft)"}`,
                  borderStyle: isCurrent ? "solid" : isPast ? "solid" : "dashed",
                  opacity: isPast ? 0.72 : L.n > current ? 0.88 : 1,
                  boxShadow: isCurrent ? `0 8px 18px -16px ${L.color}` : "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{
                    fontSize: isCurrent ? 13 : 11.5,
                    fontWeight: isCurrent ? 900 : 700,
                    color: isCurrent ? L.color : isPast ? "var(--text-2)" : "var(--text-1)",
                    letterSpacing: "-0.2px",
                  }}>
                    {L.easy}
                  </span>
                  {isCurrent && (
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 3,
                      padding: "2px 7px", borderRadius: 999,
                      background: L.color, color: "#FFFDF7",
                      fontSize: 8.5, fontWeight: 900, lineHeight: 1.4,
                      whiteSpace: "nowrap",
                    }}>
                      <span style={{ fontSize: 7 }}>●</span> 지금 내 위치
                    </span>
                  )}
                  {!isCurrent && (
                    <span style={{ fontSize: 8.5, color: "var(--text-3)", fontWeight: 600 }}>
                      {L.official}
                    </span>
                  )}
                  {!isCurrent && L.n === current + 1 && (
                    <span style={{
                      padding: "1.5px 6px", borderRadius: 999,
                      border: "1px solid #C9A24B", color: "#8C6412",
                      background: "#FBF1DC", fontSize: 8, fontWeight: 900,
                      whiteSpace: "nowrap",
                    }}>
                      다음 목표
                    </span>
                  )}
                </div>
                <div style={{
                  fontSize: isCurrent ? 11.5 : 10.5,
                  color: isCurrent ? "var(--text-1b)" : "var(--text-2)",
                  lineHeight: 1.55,
                  marginTop: 2,
                  wordBreak: "keep-all",
                }}>
                  {L.plain}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 지금 내 위치 — 한눈에 */}
      <div style={{
        marginTop: 14,
        padding: "13px 14px",
        borderRadius: 14,
        background: `${color}0F`,
        border: `1px solid ${color}40`,
        borderLeft: `4px solid ${color}`,
      }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 10, fontWeight: 900, color, letterSpacing: "0.04em" }}>지금 내 위치</span>
          <span style={{ fontSize: 15, fontWeight: 900, color: "var(--text-1)", letterSpacing: "-0.3px" }}>
            {current}계단 · {meta.easy}
          </span>
        </div>
        <div style={{ fontSize: 10, color: "var(--text-2)", marginTop: 2 }}>
          {meta.official} · {fl.english || meta.official}
        </div>

        {snap ? (
          <div style={{
            display: "flex", flexWrap: "wrap", gap: 6, marginTop: 9,
            fontSize: 10.5, color: "var(--text-1b)", lineHeight: 1.6,
          }}>
            <span style={{ padding: "4px 8px", borderRadius: 7, background: "#FFFFFFB0", border: "1px solid var(--border)" }}>
              자산이 버는 돈 <b style={{ color }}>${fmt(snap.passiveIncome)}</b>/월
            </span>
            <span style={{ padding: "4px 8px", borderRadius: 7, background: "#FFFFFFB0", border: "1px solid var(--border)" }}>
              나가는 돈 <b>${fmt(snap.totalExpense)}</b>/월
            </span>
            <span style={{ padding: "4px 8px", borderRadius: 7, background: `${color}14`, border: `1px solid ${color}33`, color }}>
              생활비의 <b>{Math.round(coverage * 100)}% 충당</b>
            </span>
          </div>
        ) : null}

        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-1)", marginTop: 9, lineHeight: 1.55, wordBreak: "keep-all" }}>
          {meta.plain}
        </div>
        {fl.status && fl.status !== meta.plain && (
          <p style={{ fontSize: 10.5, color: "var(--text-2)", margin: "4px 0 0", lineHeight: 1.65, wordBreak: "keep-all" }}>
            {fl.status}
          </p>
        )}
      </div>

      {/* 다음 칸으로 가는 한 가지 기준 — 가장 크게 */}
      <div style={{
        marginTop: 10,
        padding: "13px 14px 12px",
        borderRadius: 14,
        background: "linear-gradient(135deg, #FBF1DC 0%, #F7E7C6 100%)",
        border: "1px solid #E6CB91",
        boxShadow: "0 10px 22px -20px rgba(140,100,18,0.8)",
      }}>
        <div style={{ fontSize: 9.5, fontWeight: 900, color: "#8C6412", letterSpacing: "0.04em" }}>
          다음 칸으로 가려면 — 이것 하나
        </div>
        <div style={{
          fontSize: 14.5, fontWeight: 900, color: "#23303B",
          lineHeight: 1.45, marginTop: 4, letterSpacing: "-0.3px", wordBreak: "keep-all",
        }}>
          {meta.gate}
        </div>
        {current < 6 && (
          <div style={{ fontSize: 9.5, color: "#8A6A2E", marginTop: 3 }}>
            지금: {fl.kpi?.current || `${meta.plain}`}
          </div>
        )}
        {fl.nextStep && (
          <p style={{ fontSize: 10.5, color: "#6E5A33", margin: "7px 0 0", lineHeight: 1.65, wordBreak: "keep-all" }}>
            {String(fl.nextStep).replace(/\*\*/g, "")}
          </p>
        )}
      </div>

      {/* 이 계단에서 할 일 */}
      {Array.isArray(fl.guidance) && fl.guidance.length > 0 && (
        <div style={{ marginTop: 13 }}>
          <div style={{ fontSize: 10.5, fontWeight: 900, color: "var(--text-1)", marginBottom: 6 }}>
            이 계단에서 할 일
          </div>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            {fl.guidance.map((g, i) => (
              <li
                key={i}
                style={{ fontSize: 11, color: "var(--text-body)", lineHeight: 1.7, marginBottom: 4, wordBreak: "keep-all" }}
                dangerouslySetInnerHTML={{
                  __html: String(g)
                    .replace(/\*\*(.+?)\*\*/g, '<b style="color:#23303B">$1</b>')
                    .replace(/\n/g, "<br/>"),
                }}
              />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

export default WealthLevelSection;
