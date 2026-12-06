"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * RpgOpening — 직업을 고른 직후, 보드로 들어가기 전에 재생되는 RPG 오프닝 컷신 (3컷)
 *
 * 컷 1: 고른 직업으로 일해 온 30대 후반의 모습 (직업별 삽화)
 * 컷 2: 거시경제 폭풍 속에서 손에 남은 것 없이 허탈한 밤
 * 컷 3: 부자아빠의 제안 — [25살로 돌아가기]를 누르면 첫 턴이 시작된다
 *
 * - 대화창은 RPG처럼 한 줄씩 타이핑되고, 화면을 터치하면 다음 줄로 넘어간다.
 * - 오른쪽 위 [건너뛰기]로 언제든 보드를 바로 시작할 수 있다(2회차·원치 않는 사용자 배려).
 */

// 직업명 → 삽화 파일 (public/illustrations/jobs/*.webp)
const JOB_ILLUSTRATION = {
  "관리인": "janitor",
  "비서": "secretary",
  "정비공": "mechanic",
  "트럭운전사": "truckdriver",
  "배송기사": "courier",
  "경찰관": "police",
  "간호사": "nurse",
  "교사": "teacher",
  "비즈니스 매니저": "manager",
  "공학자": "engineer",
  "요리사": "chef",
  "변호사": "lawyer",
  "비행기 조종사": "pilot",
  "의사": "doctor",
  "운동선수": "athlete",
};

// 받침 유무에 따라 '로서 / 으로서' (요리사 → 로서, 관리인 → 으로서, 운전사 → 로서)
function roleParticle(word) {
  const last = word ? word[word.length - 1] : "";
  const code = last.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return "로서";
  const jong = (code - 0xac00) % 28;
  return jong === 0 || jong === 8 ? "로서" : "으로서"; // 8 = ㄹ 받침
}

// 소득 계층별 컷1·컷2 서사 (같은 게임이어도 직업에 따라 출발선이 다르게 느껴지도록)
const INCOME_TIERS = {
  low: ["관리인", "비서", "정비공", "트럭운전사", "배송기사"],
  mid: ["경찰관", "간호사", "교사", "비즈니스 매니저", "공학자", "요리사"],
  high: ["변호사", "비행기 조종사", "의사", "운동선수"],
};

// 고소득 직업은 직업별 승승장구 서사를 따로 쓴다 (3줄씩)
const HIGH_STORY = {
  운동선수: [
    "몇 년 만에 리그를 대표하는 선수가 됐다. 이름이 불리면 관중석이 환호했다.",
    "광고와 계약이 줄을 이었고, 사람들은 나를 최고의 스타라고 불렀다.",
    "그런데 큰 수입만큼 씀씀이도, 세금도 컸다. 남는 걸 챙겨 본 건 늘 마지막이었다.",
  ],
  "비행기 조종사": [
    "몇 년 만에 기장이 됐다. 하늘 위에서 세상을 내려다보는 일이 내 것이 됐다.",
    "연봉은 남부러울 게 없었고, 주변은 다 부러워했다.",
    "그런데 높은 소득만큼 세금과 생활비도 올라갔다. 손에 남는 건 생각보다 적었다.",
  ],
  의사: [
    "전공의를 거쳐 전문의가 됐다. 개원하고 나서는 환자가 끊이지 않았다.",
    "수입은 남들보다 훨씬 많았다. 사회적으로도 안정된 자리였다.",
    "그런데 높은 소득에는 높은 세금이 붙었다. 병원 대출과 가족 비용도 컸다.",
  ],
  변호사: [
    "로펌에 들어가 몇 년 만에 파트너가 됐다. 이름을 걸고 나서는 일이 전보다 많아졌다.",
    "수임료는 남부러울 게 없었고, 사람들은 나를 성공한 변호사라고 불렀다.",
    "그런데 큰 수입만큼 세금과 사무실 비용도 컸다. 정작 내 통장에 남는 건 작았다.",
  ],
};

function incomeTierOf(job) {
  if (INCOME_TIERS.low.includes(job)) return "low";
  if (INCOME_TIERS.high.includes(job)) return "high";
  return "mid";
}

function buildScenes(job) {
  const slug = JOB_ILLUSTRATION[job] || "secretary";
  const role = roleParticle(job);
  const tier = incomeTierOf(job);

  const openLine = `스물다섯. ${job}${role} 첫 직장 생활이 시작됐다.`;

  // ── 컷 1: 일하는 나 ──
  const cut1Lines =
    tier === "low"
      ? [
          openLine,
          "하고 싶어서 고른 일은 아니었다. 일단 먹고살아야 했으니까.",
          "새벽에 나가 밤에 돌아오는 날이 많았다. 그래도 하루하루 버텼다.",
          "그렇게 10년을 일했는데, 통장에 남는 건 늘 제자리였다.",
        ]
      : tier === "mid"
        ? [
            openLine,
            "꿈꾸던 자리였다. 원하던 곳에 들어갔고, 거기서 10년 넘게 일했다.",
            "열심히 했다. 그런데 일은 갈수록 늘고, 하루는 점점 길어졌다.",
            "바빠지기만 하는데 삶은 크게 나아지지 않았다...",
          ]
        : [
            openLine,
            ...(HIGH_STORY[job] || [
              "하고 싶은 일을 했고, 그 자리에서 오래 일했다.",
              "주변은 다들 성공했다고 말했다.",
              "그런데 높은 소득만큼 나가는 돈도 많았다. 손에 남는 건 생각보다 적었다.",
            ]),
          ];

  // ── 컷 2: 지나간 폭풍 ──
  const cut2Lines =
    tier === "low"
      ? [
          "그 사이 세상은 몇 번이나 뒤집혔다.",
          "일이 줄어도 월급은 그대로였고, 장바구니는 점점 가벼워졌다.",
          "새벽 일을 마치고 돌아와 계산기를 두드렸다. 남는 게 없었다.",
          "왜 이렇게 됐지? 그냥 열심히 살았을 뿐인데...",
        ]
      : tier === "mid"
        ? [
            "그 사이 세상은 몇 번이나 뒤집혔다.",
            "열심히 일할수록 일은 더 많아졌고, 삶은 그대로였다.",
            "월급은 그대로인데 물가는 올랐다. 집은 더 멀어졌다.",
            "왜 이렇게 됐지? 그냥 하라는 대로 했을 뿐인데...",
          ]
        : [
            "그 사이 세상은 몇 번이나 뒤집혔다.",
            "수입은 컸지만, 세금과 지출도 매해 같이 커졌다.",
            "금리가 오르고 시장이 흔들릴 때마다, 내 자산도 같이 흔들렸다.",
            "그렇게 잘나가던 일이었는데... 정작 손에 남은 건 없었다.",
          ];

  return [
    {
      key: "cut1",
      chapter: "CHAPTER 1",
      heading: "일하는 나",
      image: `/illustrations/jobs/${slug}.webp`,
      alt: `${job} 일하는 30대 후반 남자의 모습`,
      lines: cut1Lines.map((text, i) => ({
        who: i === 0 ? "narration" : i === cut1Lines.length - 1 && tier !== "mid" ? "narration" : "나",
        text,
      })),
    },
    {
      key: "cut2",
      chapter: "CHAPTER 2",
      heading: "지나간 폭풍",
      image: "/illustrations/opening/cut2-storm.webp",
      alt: "늦은 밤, 뉴스 화면과 서류더미 앞에 홀로 앉은 남자",
      chips: ["러시아 전쟁", "트럼프 당선", "금리 인상", "주가 폭락", "AI의 등장", "반도체 부족"],
      lines: cut2Lines.map((text, i) => ({
        who: i === 0 ? "narration" : "나",
        text,
      })),
    },
    {
      key: "cut3",
      chapter: "CHAPTER 3",
      heading: "부자아빠",
      image: "/illustrations/opening/cut3-mentor.webp",
      alt: "아침 안개가 걷히는 길에서, 노신사가 손을 열어 보이며 서 있다",
      lines: [
        { who: "narration", text: "그때, 어디서 본 듯한 노인이 곁에 서 있었다." },
        { who: "부자아빠", text: "돌아가고 싶다면, 언제든 돌아갈 수 있어." },
        { who: "부자아빠", text: "선택은 네 몫이지." },
        { who: "부자아빠", text: "금융지식을 배우는 것과 배우지 않는 것에는 큰 차이가 있지." },
        { who: "부자아빠", text: "자본주의 시장에서 너만 룰을 가르쳐 주지 않고 게임을 하고 있는데, 이길 수가 없지." },
        { who: "부자아빠", text: "자, 25살로 돌아가서 자본주의의 룰을 한 번 배워보렴." },
      ],
      cta: "25살로 돌아가기",
    },
  ];
}

export default function RpgOpening({ job = "", onFinish }) {
  const scenes = useMemo(() => buildScenes(job), [job]);
  const [cut, setCut] = useState(0);
  const [line, setLine] = useState(0);
  const [typed, setTyped] = useState("");
  const [showCta, setShowCta] = useState(false);
  const typingRef = useRef(null);

  const scene = scenes[cut];
  const current = scene.lines[line] || { who: "narration", text: "" };
  const isLastLine = line === scene.lines.length - 1;
  const isLastCut = cut === scenes.length - 1;
  const lineDone = typed.length >= current.text.length;

  // 배경 스크롤 잠금
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // 한 줄 타이핑
  useEffect(() => {
    if (typingRef.current) clearTimeout(typingRef.current);
    setTyped("");
    const text = current.text || "";
    let i = 0;
    const step = () => {
      i += 1;
      setTyped(text.slice(0, i));
      if (i < text.length) typingRef.current = setTimeout(step, 24);
    };
    typingRef.current = setTimeout(step, 140);
    return () => {
      if (typingRef.current) clearTimeout(typingRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cut, line]);

  // 마지막 컷의 마지막 대사가 다 찍히면 버튼을 잠시 뒤에 보여 준다.
  useEffect(() => {
    if (!isLastCut || !isLastLine || !lineDone) return;
    const t = setTimeout(() => setShowCta(true), 600);
    return () => clearTimeout(t);
  }, [isLastCut, isLastLine, lineDone]);

  const finish = useCallback(() => {    try {
      window.localStorage.setItem("cf_opening_seen", "1");
    } catch (e) {
      /* noop */
    }
    onFinish?.();
  }, [onFinish]);

  const advance = useCallback(() => {
    // 아직 타이핑 중이면 그 줄을 먼저 다 보여 준다.
    if (!lineDone) {
      if (typingRef.current) clearTimeout(typingRef.current);
      setTyped(current.text || "");
      return;
    }
    if (!isLastLine) {
      setLine((n) => n + 1);
      return;
    }
    if (!isLastCut) {
      setCut((n) => n + 1);
      setLine(0);
      return;
    }
    if (!showCta) {
      setShowCta(true);
      return;
    }
    finish();
  }, [lineDone, current.text, isLastLine, isLastCut, showCta, finish]);

  // 키보드: Enter/Space 다음 줄, Esc 건너뛰기
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance, finish]);

  const speaker = current.who === "narration" ? null : current.who;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${job} 오프닝`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 12000,
        display: "flex",
        justifyContent: "center",
        background: "#EFE7D8",
        color: "var(--text-1)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 560,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#FAF6EE",
          overflow: "hidden",
          boxShadow: "0 0 70px -24px rgba(60,45,20,.45)",
        }}
      >
      <style>{`
        @keyframes cfopen-chip { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes cfopen-fade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes cfopen-caret { 0%,100% { opacity: 1 } 50% { opacity: 0 } }
        @keyframes cfopen-breathe { 0%,100% { transform: translateY(0); opacity: .55 } 50% { transform: translateY(3px); opacity: 1 } }
        .cfopen-chip { animation: cfopen-chip .5s ease both; }
        .cfopen-caret { animation: cfopen-caret 1s step-end infinite; }
        .cfopen-hint { animation: cfopen-breathe 1.6s ease-in-out infinite; }
      `}</style>

      {/* 상단: 챕터 표시 · 건너뛰기 */}
      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "calc(env(safe-area-inset-top, 0px) + 14px) 16px 10px",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ display: "inline-flex", gap: 4 }}>
            {scenes.map((s, i) => (
              <span
                key={s.key}
                style={{
                  width: i === cut ? 18 : 6,
                  height: 6,
                  borderRadius: 3,
                  background: i <= cut ? "var(--emerald)" : "#DCD2C0",
                  transition: "width .3s ease, background .3s ease",
                }}
              />
            ))}
          </span>
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1.4, color: "var(--emerald)" }}>
            {scene.chapter}
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-3)" }}>{scene.heading}</span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          style={{
            padding: "7px 12px",
            borderRadius: 20,
            border: "1px solid #E4DAC8",
            background: "rgba(255,255,255,0.82)",
            color: "var(--text-2)",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            backdropFilter: "blur(6px)",
          }}
        >
          건너뛰기
        </button>
      </div>

      {/* 삽화 */}
      <div
        onClick={advance}
        style={{
          position: "relative",
          flex: "1 1 auto",
          minHeight: 0,
          margin: "0 14px",
          borderRadius: 18,
          overflow: "hidden",
          border: "1px solid #E9DFCF",
          boxShadow: "0 24px 48px -34px rgba(84,66,38,.6)",
          background: "#F3ECDF",
          cursor: "pointer",
        }}
      >
        {scenes.map((s, i) => (
          <img
            key={s.key}
            src={s.image}
            alt={i === cut ? s.alt : ""}
            aria-hidden={i === cut ? undefined : "true"}
            loading="lazy"
            decoding="async"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: i === cut ? 1 : 0,
              transition: "opacity .7s ease",
            }}
          />
        ))}

        {/* 아래쪽을 대화창과 이어지게 페이드 */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: "38%",
            background: "linear-gradient(to bottom, rgba(250,246,238,0) 0%, rgba(250,246,238,.55) 55%, #FAF6EE 100%)",
            pointerEvents: "none",
          }}
        />

        {/* 컷 2: 지나간 사건들 */}
        {scene.chips && (
          <div
            style={{
              position: "absolute",
              left: 14,
              right: 14,
              top: 14,
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
            }}
          >
            {scene.chips.map((c, i) => (
              <span
                key={c}
                className="cfopen-chip"
                style={{
                  animationDelay: `${0.15 + i * 0.22}s`,
                  padding: "5px 10px",
                  borderRadius: 20,
                  background: "rgba(35,48,59,.72)",
                  color: "#FBF7F0",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: -0.2,
                  backdropFilter: "blur(3px)",
                }}
              >
                {c}
              </span>
            ))}
          </div>
        )}

        {/* 터치 안내 */}
        {!showCta && (
          <div
            className="cfopen-hint"
            style={{
              position: "absolute",
              bottom: 8,
              left: 0,
              right: 0,
              textAlign: "center",
              fontSize: 11,
              fontWeight: 700,
              color: "#6B7A74",
              letterSpacing: 0.2,
            }}
          >
            화면을 터치하면 계속됩니다 ▼
          </div>
        )}
      </div>

      {/* 대화창 */}
      <div
        onClick={advance}
        style={{
          position: "relative",
          zIndex: 2,
          margin: "10px 14px calc(env(safe-area-inset-bottom, 0px) + 14px)",
          padding: speaker ? "20px 18px 18px" : "16px 18px 18px",
          borderRadius: 18,
          background: "rgba(255,255,255,0.96)",
          border: `1.5px solid ${speaker ? "#2E6F5E55" : "#E9DFCF"}`,
          boxShadow: "0 18px 36px -30px rgba(84,66,38,.7)",
          minHeight: 132,
          cursor: "pointer",
        }}
      >
        {speaker && (
          <div
            style={{
              position: "absolute",
              top: -13,
              left: 16,
              padding: "4px 12px",
              borderRadius: 10,
              background: speaker === "부자아빠" ? "linear-gradient(135deg,#2E6F5E,#24594B)" : "#FFFFFF",
              border: speaker === "부자아빠" ? "1px solid #24594B" : "1.5px solid #E9DFCF",
              color: speaker === "부자아빠" ? "#F7F1E4" : "var(--text-1)",
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: 0.2,
              boxShadow: "0 6px 14px -10px rgba(84,66,38,.8)",
            }}
          >
            {speaker}
          </div>
        )}

        <p
          style={{
            fontSize: speaker ? 16.5 : 15.5,
            lineHeight: 1.78,
            fontWeight: speaker === "부자아빠" ? 700 : 500,
            color: speaker ? "var(--text-1)" : "#4A5560",
            fontStyle: speaker ? "normal" : "normal",
            minHeight: 54,
            letterSpacing: -0.2,
            wordBreak: "keep-all",
          }}
        >
          {!speaker && <span style={{ color: "var(--emerald)", fontWeight: 800, marginRight: 6 }}>·</span>}
          {typed}
          {!lineDone && <span className="cfopen-caret" style={{ color: "var(--emerald)", fontWeight: 800 }}>|</span>}
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 10,
            gap: 10,
          }}
        >
          <span style={{ fontSize: 10.5, color: "var(--text-3b)", fontWeight: 600 }}>
            {cut + 1} / {scenes.length} · {line + 1} / {scene.lines.length}
          </span>

          {showCta ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                finish();
              }}
              style={{
                padding: "11px 18px",
                borderRadius: 12,
                border: "none",
                background: "linear-gradient(135deg,#2E6F5E,#24594B)",
                color: "#FBF7F0",
                fontSize: 13.5,
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: "0 12px 22px -16px rgba(46,111,94,.9)",
              }}
            >
              {scene.cta || "시작하기"}
            </button>
          ) : (
            <span style={{ fontSize: 11, fontWeight: 700, color: lineDone ? "var(--emerald)" : "var(--text-3b)" }}>
              {lineDone ? (isLastLine && isLastCut ? "준비됐어요" : "터치해서 계속") : "..."}
            </span>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
