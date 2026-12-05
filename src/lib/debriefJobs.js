"use client";

import { useSyncExternalStore } from "react";

/**
 * ═══════════════════════════════════════════════════════════════
 * 🧠 디브리핑 분석 작업 레지스트리 (앱 전역 · 화면 밖에서도 계속 실행)
 * ═══════════════════════════════════════════════════════════════
 *
 * AI 디브리핑 분석은 1~2분 걸린다. 이때 사용자가 후기를 쓰러 다른 화면으로
 * 이동하거나 탭을 바꾸면, 분석을 시작한 React 컴포넌트가 사라지면서
 * 진행 상태가 날아가던 문제를 막는다.
 *
 * - 분석 요청/상태를 컴포넌트 바깥(모듈 메모리)에 두고
 * - 화면은 그 상태를 구독(useDebriefJob)해서 보여주기만 한다
 * - 어느 화면에 있든 완료되면 알림 배너로 알려 준다
 */

const jobs = new Map(); // key -> { status, analysis, error, startedAt, finishedAt, promise }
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
    analysis: null,
    error: null,
    startedAt: Date.now(),
    finishedAt: null,
    promise: null,
  };
  jobs.set(key, job);
  emit();

  job.promise = Promise.resolve()
    .then(runner)
    .then(
      (analysis) => {
        job.status = "done";
        job.analysis = analysis || null;
        job.finishedAt = Date.now();
        emit();
        return analysis;
      },
      (err) => {
        job.status = "error";
        job.error = (err && err.message) || "분석 중 오류가 발생했습니다.";
        job.finishedAt = Date.now();
        emit();
        throw err;
      }
    );

  // unhandled rejection 방지 (화면에서 catch 하지 않아도 되게)
  job.promise.catch(() => {});
  return job.promise;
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
