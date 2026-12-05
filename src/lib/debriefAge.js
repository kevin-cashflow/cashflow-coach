"use client";

/**
 * 디브리핑 나이 기준
 *
 * 2026-12-06 사용자 지시:
 *   "디브리핑나이는 모두 25세에서 동일하게 시작하는 것으로… 25살로 돌아온 거니까!"
 *
 * 캐쉬플로우 게임은 '25세로 돌아가 다시 40년을 사는' 설정이므로
 * 디브리핑·PDF·사분면·AI 프롬프트가 모두 이 나이에서 시작한다.
 * (예전 20세/28세/입력값 분기를 없애고 한 곳에서만 관리한다)
 */
export const DEBRIEF_START_AGE = 25;

/** 디브리핑 1턴당 경과 연수 (20턴 = 40년 매핑) */
export const DEBRIEF_YEARS_PER_TURN = 2;

/** 시작 나이 — 어디서 불러도 항상 25 */
export function getDebriefStartAge() {
  return DEBRIEF_START_AGE;
}
