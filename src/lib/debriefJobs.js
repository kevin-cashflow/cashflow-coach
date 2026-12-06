"use client";

import { useSyncExternalStore } from "react";

/**
 * ═══════════════════════════════════════════════════════════════
 * 🧠 디브리핑 분석 작업 레지스트리 (앱 전역 · 화면 밖에서도 계속 실행)
 * ═══════════════════════════════════════════════════════════════
 *
 * AI 디브리핑 분석은 1~4분 걸린다. 이때 사용자가 후기를 쓰러 다른 화면으로
 * 이동하거나 탭을 바꾸면, 분석을 시작한 React 컴포넌트가 사라지면서
 * 진행 상태가 날아가던 문제를 막는다.
 *
 * - 분석 요청/상태를 컴포넌트 바깥(모듈 메모리)에 두고
 * - 화면은 그 상태를 구독(useDebriefJob)해서 보여주기만 한다
 * - 어느 화면에 있든 완료되면 "디브리핑이 나왔습니다" 창으로 알려 준다
 *
 * 2026-12-07 추가
 *  - phase: 지금 무엇을 쓰고 있는지("이야기 2/2 쓰는 중") 화면에 그대로 보여 준다
 *  - 중단된 작업 자동 재시도: 설문 창에 다녀오는 사이 iOS가 탭을 재우면서
 *    요청이 끊긴 경우, 화면으로 돌아왔을 때 같은 작업을 한 번만 다시 돌린다
 *    (retryDebriefJob). 실패 원인이 인증·요청 오류일 때는 재시도하지 않는다.
 */

const jobs = new Map(); // key -> { status, phase, analysis, error, startedAt, finishedAt, promise, runner }
const listeners = new Set();
let version = 0; // 구독자에게 변경을 알리는 카운터 (useSyncExternalStore 스냅샷)

function emit() {
  version += 1;
  for (const fn of Array.from(listeners)) {
    try { fn(); } catch { /* 구독자 오류는 무시 */ }
  }
}

export function subscribeDebriefJobs(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getDebriefJob(key) {
  if (!key) return null;
  return jobs.get(key) || null;
}

export function listDebriefJobs() {
  return Array.from(jobs.values());
}

/** 이 job이 다시 돌려도 되는 실패인지 (시간 초과·네트워크 끊김·탭 재우기) */
export function isRetryableJobError(job) {
  return !!job && job.status === "error" && !!job.errorRetryable;
}

/** 진행 단계 문구 갱신 — "이야기 1/2 쓰는 중"처럼 화면에 그대로 보인다 */
export function setDebriefJobPhase(key, phase) {
  const job = jobs.get(key);
  if (!job || job.status !== "running") return;
  if (job.phase === phase) return;
  job.phase = phase;
  emit();
}

/** 실제 실행 — 시작과 재시도가 같은 경로를 쓰도록 한 곳에 모은다 */
function runJob(job) {
  job.promise = Promise.resolve()
    .then(job.runner)
    .then(
      (analysis) => {
        job.status = "done";
        job.phase = "";
        job.analysis = analysis || null;
        job.error = null;
        job.errorCode = null;
        job.errorRetryable = false;
        job.finishedAt = Date.now();
        // 끝난 순간 화면이 뒤에 있었는지(설문·다른 탭) — 돌아왔을 때 안내 창을 띄울지 정한다
        try {
          job.finishedHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        } catch { job.finishedHidden = false; }
        emit();
        return analysis;
      },
      (err) => {
        job.status = "error";
        job.phase = "";
        job.error = (err && err.message) || "분석 중 오류가 발생했습니다.";
        job.errorCode = (err && err.code) || null;
        job.errorRetryable = !!(err && err.retryable);
        job.finishedAt = Date.now();
        emit();
        throw err;
      }
    );

  // unhandled rejection 방지 (화면에서 catch 하지 않아도 되게)
  job.promise.catch(() => {});
  return job.promise;
}

/**
 * 분석 시작. 이미 같은 키로 실행 중이면 그 작업을 그대로 돌려준다(중복 호출 방지).
 * runner는 분석 결과를 resolve 해야 한다.
 */
export function startDebriefJob(key, runner) {
  if (!key) return Promise.reject(new Error("분석 키가 없습니다"));

  const current = jobs.get(key);
  if (current && current.status === "running") return current.promise;

  const job = {
    key,
    status: "running",
    phase: "",
    analysis: null,
    error: null,
    errorCode: null,
    errorRetryable: false,
    startedAt: Date.now(),
    finishedAt: null,
    finishedHidden: false,
    notified: false,
    autoRetried: 0,
    autoRetry: 1,           // 자동 재시도는 작업당 1회까지만 (요금·중복 호출 방지)
    runner,
    promise: null,
  };
  jobs.set(key, job);
  emit();
  return runJob(job);
}

/**
 * 끊긴 작업을 다시 돌린다. (같은 runner를 그대로 재사용한다)
 *  - auto=true  : 화면 복귀 시 자동 재시도 — 작업당 autoRetry(1)회까지만
 *  - auto=false : 사용자가 '다시 시도'를 눌렀을 때 — 제한 없음
 */
export function retryDebriefJob(key, { auto = true } = {}) {
  const job = jobs.get(key);
  if (!job || !job.runner) return null;
  if (job.status === "running" || job.status === "done") return null;
  if (auto && job.autoRetried >= (job.autoRetry ?? 1)) return null;

  if (auto) job.autoRetried += 1;
  job.status = "running";
  job.phase = "";
  job.error = null;
  job.errorCode = null;
  job.errorRetryable = false;
  job.startedAt = Date.now();
  job.finishedAt = null;
  emit();
  return runJob(job);
}

/** 완료된 작업 정리 (같은 게임을 다시 분석할 때) */
export function clearDebriefJob(key) {
  if (!key) return;
  jobs.delete(key);
  emit();
}

/** 완료 알림을 한 번만 보여주기 위한 표시 */
export function markJobNotified(key) {
  const job = jobs.get(key);
  if (job) job.notified = true;
}

/**
 * React 훅: 특정 키의 분석 작업 상태를 구독한다.
 * (컴포넌트가 사라져도 작업은 계속되고, 다시 마운트하면 이어서 보인다)
 */
export function useDebriefJob(key) {
  // 버전 카운터를 구독해 변경 시 다시 렌더하고, 실제 작업 객체는 Map에서 읽는다
  useSyncExternalStore(subscribeDebriefJobs, () => version, () => 0);
  return getDebriefJob(key);
}
