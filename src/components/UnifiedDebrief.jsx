"use client";

/**
 * UnifiedDebrief.jsx — 단일 스토리형 디브리핑 (2026-12-06 케빈 님 지시)
 *
 * 무료·상세·프리미엄 3티어와 선택 카드, 건조한 구간 박스, '이 게임이 가르쳐준 5가지'를
 * 모두 걷어낸 자리에 놓이는 하나의 화면이다.
 *
 *   [디브리핑 시작] → 4자리 역순 비밀번호(DebriefUnlockModal) → 이야기 한 편
 *
 * 이 컴포넌트는 '보여 주기'와 '진행 상태'만 맡는다.
 *  - 실제 생성(LLM 호출)은 호출한 화면이 `generate` 함수로 넘긴다.
 *    (게임 데이터·성향 진단·6계단 진단은 그쪽에만 있기 때문)
 *  - 성향 카드·궤적 지도·공유·PDF는 `renderPersona` / `trajectoryNode` / `shareNode` /
 *    `onDownloadPdf` 로 받아 그린다.
 *  - 작업은 lib/debriefJobs의 모듈 레지스트리에서 돌아간다. 화면을 떠나도 계속되고,
 *    돌아오면 진행 중/완료 상태가 그대로 이어진다.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import DebriefUnlockModal from "./DebriefUnlockModal";
import { Doodle } from "./Drawings";
import { useDebriefJob, startDebriefJob, clearDebriefJob, retryDebriefJob, setDebriefJobPhase } from "@/lib/debriefJobs";
import { expandMoneyAbbreviations } from "@/lib/moneyFormat";
import { WealthLevelSection } from "./WealthLevelSection";

const INK_GOLD = "#8C6412";
const INK_GREEN = "#2E6F5E";

/** 스토리 본문 파서 — "## 제목"은 장, 나머지는 문단. 목록·표는 만들지 않는다. */
export function parseStory(text) {
  const clean = expandMoneyAbbreviations(String(text || ""))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\*\*/g, "")
    .replace(/^\s*-{3,}\s*$/gm, "");
  const blocks = [];
  for (const raw of clean.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,3}\s+/.test(line)) {
      blocks.push({ type: "h", text: line.replace(/^#{1,3}\s+/, "") });
    } else if (/^>\s?/.test(line)) {
      blocks.push({ type: "q", text: line.replace(/^>\s?/, "") });
    } else {
      blocks.push({ type: "p", text: line });
    }
  }
  return blocks;
}

export function StoryText({ text, maxHeight = null }) {
  const blocks = useMemo(() => parseStory(text), [text]);
  if (!blocks.length) return null;
  return (
    <div style={maxHeight ? { maxHeight, overflow: "auto" } : undefined}>
      {blocks.map((b, i) => {
        if (b.type === "h") {
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 7, margin: i === 0 ? "2px 0 8px" : "20px 0 8px" }}>
              <span style={{ width: 3, height: 16, borderRadius: 2, background: INK_GOLD, opacity: 0.55, flexShrink: 0 }} />
              <span style={{ fontSize: 14.5, fontWeight: 900, color: "var(--text-1)", letterSpacing: -0.3, lineHeight: 1.45 }}>
                {b.text}
              </span>
            </div>
          );
        }
        if (b.type === "q") {
          return (
            <div key={i} style={{
              margin: "10px 0", padding: "10px 14px", borderRadius: 10,
              background: "#8C641208", borderLeft: `3px solid ${INK_GOLD}55`,
              fontSize: 12.5, lineHeight: 1.85, color: "var(--text-1b)",
            }}>
              {b.text}
            </div>
          );
        }
        return (
          <p key={i} style={{ margin: "0 0 11px", fontSize: 13, lineHeight: 1.95, color: "var(--text-1b)", wordBreak: "keep-all" }}>
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

const STEP_LINES = [
  { until: 15, text: "한 판을 처음부터 다시 읽고 있습니다" },
  { until: 45, text: "산 것과 넘긴 것, 그 사이의 시간을 맞추고 있습니다" },
  { until: 999, text: "부자 아빠의 목소리로 이야기를 쓰고 있습니다" },
];

export default function UnifiedDebrief({
  gameKey,
  storedStory = null,
  generate,
  onStorySaved = null,
  renderPersona = null,
  trajectoryNode = null,
  shareNode = null,
  onDownloadPdf = null,
  pdfLoading = false,
  bare = false,
  title = "디브리핑",
  subline = "당신의 한 판을, 게임이 기억한 시간까지 읽어 이야기 한 편으로 씁니다.",
}) {
  const job = useDebriefJob(gameKey);
  const running = job?.status === "running";
  const jobStory = job?.status === "done" && job?.analysis?.text ? job.analysis : null;

  const [saved, setSaved] = useState(null);
  const story = jobStory || saved || storedStory;
  const [gateOpen, setGateOpen] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);

  // 이 화면이 지금 어느 게임의 디브리핑을 보여 주고 있는지 앱 전체에 알린다.
  //  완료 알림 창이 "이미 보고 있는 중"인지 판단하는 데 쓴다.
  useEffect(() => {
    if (typeof window === "undefined" || !gameKey) return;
    window.__cf_debrief_view_key__ = gameKey;
    return () => {
      if (window.__cf_debrief_view_key__ === gameKey) {
        window.__cf_debrief_view_key__ = null;
      }
    };
  }, [gameKey]);

  // 화면이 사라졌다 다시 붙었을 때, 이미 끝난 작업의 결과가 아직 저장되지 않았다면
  // 한 번만 저장을 다시 시도한다. (뒤로 가기·탭 전환으로 저장 콜백이 유실된 경우 대비)
  const recoveredRef = useRef(null);
  useEffect(() => {
    if (!jobStory?.text || !gameKey) return;
    if (storedStory?.text || saved?.text) return;
    if (recoveredRef.current === gameKey) return;
    recoveredRef.current = gameKey;
    try { onStorySaved?.(jobStory); } catch (e) {
      console.warn("[UnifiedDebrief] 완료본 복구 저장 실패:", e?.message);
    }
  }, [jobStory, gameKey, storedStory, saved, onStorySaved]);

  // 진행 시간 — 화면에 "몇 초째"를 보여 주기만 한다 (상태 변경은 타이머 콜백에서만)
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [running]);
  const elapsed = running && job?.startedAt && now
    ? Math.max(0, Math.round((now - job.startedAt) / 1000))
    : (running && job?.startedAt ? 0 : 0);
  const errorText = error || (job?.status === "error" ? (job?.error || "") : "");
  const canRetry = job?.status === "error" && !!job?.errorRetryable;

  const begin = () => {
    if (!gameKey || running) return;
    setError("");
    clearDebriefJob(gameKey);
    setNow(Date.now());
    const p = startDebriefJob(gameKey, async () => {
      // 화면이 사라진 뒤에도 계속 돌아야 하므로, 이 함수는 컴포넌트 상태가 아니라
      // 모듈 레지스트리(debriefJobs)가 붙들고 실행한다.
      const result = await generate({ onPhase: (phase) => setDebriefJobPhase(gameKey, phase) });
      setSaved(result);
      try { onStorySaved?.(result); } catch (e) { console.warn("[UnifiedDebrief] 저장 실패:", e?.message); }
      return result;
    });
    p.catch((e) => setError(e?.message || "디브리핑을 쓰지 못했습니다."));
  };

  // 실패한 작업을 사용자가 직접 다시 시도
  const retry = () => {
    if (!gameKey) return;
    setError("");
    setNow(Date.now());
    const p = retryDebriefJob(gameKey, { auto: false });
    p?.catch?.(() => {});
  };

  // ─── 결과가 있을 때 ───
  if (story?.text) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Doodle name="memo" size={14} tone={INK_GOLD} />
            <span style={{ fontSize: 13, fontWeight: 900, color: "var(--text-1)" }}>{title}</span>
          </div>
          {story.generatedAt && (
            <span style={{ fontSize: 9, color: "var(--text-3b)" }}>
              {new Date(story.generatedAt).toLocaleDateString("ko-KR")} 저장
            </span>
          )}
        </div>

        <section style={{
          padding: "18px 16px 14px", borderRadius: 16,
          background: "linear-gradient(168deg, #FFFDF7 0%, #F8F2E4 100%)",
          border: "1px solid #E7DCC6",
        }}>
          <StoryText text={story.text} />
        </section>

        {story.level && (
          <section style={{ padding: "4px 2px" }}>
            <WealthLevelSection financialLevel={story.level} />
          </section>
        )}

        {renderPersona ? renderPersona(story) : null}
        {trajectoryNode}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={pdfLoading}
              style={{
                flex: "1 1 150px", padding: "11px 12px", borderRadius: 12,
                border: `1px solid ${INK_GOLD}55`, background: `${INK_GOLD}12`,
                color: INK_GOLD, fontSize: 11.5, fontWeight: 800,
                cursor: pdfLoading ? "wait" : "pointer",
              }}
            >
              {pdfLoading ? "PDF 만드는 중…" : "스토리북 PDF로 저장"}
            </button>
          )}
          {shareNode}
        </div>

        <div style={{ fontSize: 9, color: "var(--text-3b)", lineHeight: 1.6 }}>
          한 번 쓰면 이 기기와 계정에 저장됩니다. 프로필 → 내 이력에서 언제든 다시 볼 수 있습니다.
        </div>
      </div>
    );
  }

  // ─── 진행 중 ───
  if (running) {
    const step = STEP_LINES.find((s) => elapsed < s.until) || STEP_LINES[STEP_LINES.length - 1];
    return (
      <div style={{
        padding: "22px 18px", borderRadius: 16, textAlign: "center",
        background: "linear-gradient(165deg, #FFFDF7 0%, #F7F2E4 100%)",
        border: `1px solid ${INK_GOLD}33`,
      }}>
        <div style={{ fontSize: 15, fontWeight: 900, color: INK_GOLD, marginBottom: 6 }}>{title}을 쓰고 있습니다</div>
        <div style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.7, marginBottom: 10 }}>
          {step.text} · {elapsed}초
        </div>
        <div style={{ fontSize: 10.5, color: "var(--text-3)", lineHeight: 1.7 }}>
          {job?.phase ? `${job.phase} · ` : ""}보통 2~4분 걸립니다.<br />
          화면을 닫거나 후기를 쓰러 가도 계속 진행되고, 돌아오면 결과로 안내합니다.
        </div>
      </div>
    );
  }

  // ─── 아직 없을 때 — 시작 버튼 ───
  return (
    <div style={{
      padding: "20px 18px 18px", borderRadius: 18,
      background: "linear-gradient(165deg, #FFFDF7 0%, #F8F2E4 100%)",
      border: "1px solid var(--border)", boxShadow: "var(--shadow-card)",
      textAlign: bare ? "left" : "center",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: bare ? "flex-start" : "center", marginBottom: 8 }}>
        <Doodle name="gem" size={15} tone={INK_GOLD} />
        <span style={{ fontSize: 15, fontWeight: 900, color: "var(--text-1)" }}>{title}</span>
      </div>
      <div style={{ fontSize: 12, color: "var(--text-2)", lineHeight: 1.8, marginBottom: 14 }}>
        {subline}
      </div>

      {errorText && (
        <div style={{
          marginBottom: 12, padding: "9px 12px", borderRadius: 8,
          background: "#AD342715", border: "1px solid #AD342750",
          color: "#B4574A", fontSize: 11, lineHeight: 1.55, textAlign: "left",
        }}>
          {errorText}
          {canRetry && (
            <button
              type="button"
              onClick={retry}
              style={{
                display: "block", marginTop: 8, padding: "7px 12px", borderRadius: 8,
                border: "1px solid #B4574A60", background: "#AD34270F",
                color: "#B4574A", fontSize: 11, fontWeight: 800, cursor: "pointer",
              }}
            >끊긴 곳부터 다시 시도</button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setGateOpen(true)}
        style={{
          width: "100%", padding: "14px 20px", borderRadius: 14, border: "none",
          background: `linear-gradient(135deg, ${INK_GREEN}, #3F8C75)`,
          color: "#FFFDF7", fontSize: 14, fontWeight: 900, cursor: "pointer",
          boxShadow: "0 8px 20px rgba(46,111,94,0.22)",
        }}
      >
        {errorText ? "다시 디브리핑 쓰기" : "디브리핑 시작"}
      </button>
      <div style={{ fontSize: 9, color: "var(--text-3b)", marginTop: 9, lineHeight: 1.55 }}>
        진행 비밀번호를 확인한 뒤 시작합니다. 한 번 쓰면 저장되어 다시 결제·재호출이 없습니다.
      </div>

      {gateOpen && (
        <DebriefUnlockModal
          tier={{ name: "디브리핑", desc: "게임이 기억한 시간·자산·현금흐름을 읽어, 부자 아빠의 목소리로 이야기 한 편을 씁니다." }}
          onCancel={() => setGateOpen(false)}
          onConfirm={() => { setGateOpen(false); begin(); }}
        />
      )}
    </div>
  );
}
