"use client";

// ═══════════════════════════════════════════════════
// ElapsedTimer — 초시계 숫자만 스스로 다시 그리는 작은 컴포넌트
// ═══════════════════════════════════════════════════
//
// 왜 따로 뺐나 (2026-12-06 속도 개선):
//   예전에는 PlayMode 안에서 setElapsed(초)를 1초마다 불렀다.
//   그러면 1초마다 PlayMode 전체(보드·카드·자산표·기록·디브리핑, 4,700줄)가
//   다시 그려져서, 아이폰에서 스크롤이 끊기고 버튼 누른 반응이 늦었다.
//   이제 초 숫자는 이 컴포넌트 안에서만 state로 돌고,
//   PlayMode는 화면에 보이는 숫자가 바뀌어도 다시 그리지 않는다.
//   화면 밖에서 시간이 필요한 곳(턴 기록의 time, escapeTimeSec)은
//   PlayMode가 그 순간 Date.now() - startTime 으로 직접 계산한다(readElapsed).
//
// 표시 형식은 예전 fmtTime과 같다: "12:05"

import { memo, useEffect, useState } from "react";

export function formatElapsed(sec) {
  const total = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

/** 지금까지 흐른 초 — startTime(ms)이 없으면 0 */
export function readElapsedSeconds(startTime) {
  if (!startTime) return 0;
  const sec = Math.floor((Date.now() - startTime) / 1000);
  return sec > 0 ? sec : 0;
}

const ElapsedTimer = memo(function ElapsedTimer({
  startTime = null,
  running = true,
  style,
  className = "",
}) {
  // 첫 그림부터 실제 시간이 보이게 (0:00에서 튀지 않도록)
  const [seconds, setSeconds] = useState(() => readElapsedSeconds(startTime));

  useEffect(() => {
    if (!running || !startTime) return;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      setSeconds(readElapsedSeconds(startTime));
    };
    // 렌더 직후 바로 한 번 맞추고(탭을 되돌아왔을 때 밀린 시간 보정), 그 뒤 1초마다
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [startTime, running]);

  if (!running) return null;

  return (
    <span
      className={className}
      style={{
        fontSize: 14,
        fontWeight: 800,
        color: "#B87A14",
        fontVariantNumeric: "tabular-nums",
        ...style,
      }}
    >
      {" "}
      {formatElapsed(seconds)}
    </span>
  );
});

export default ElapsedTimer;
