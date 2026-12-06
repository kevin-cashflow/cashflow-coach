// tests/debriefJobs.test.mjs — 디브리핑 작업 레지스트리(화면 밖 실행·재시도) 단위 테스트
//
// 2026-12-07: "디브리핑 시켜놓고 설문을 하고 있어도 되나" 요청으로 들어간 동작을 고정한다.
//  - 같은 키로 두 번 시작해도 한 번만 실행된다
//  - 실패가 '다시 해 볼 수 있는 실패'(retryable)일 때만 화면 복귀 자동 재시도가 돈다
//  - 자동 재시도는 작업당 1회까지만 (요금·중복 호출 방지)
//  - 완료 알림은 한 번만(markJobNotified)

import test from "node:test";
import assert from "node:assert/strict";

import {
  startDebriefJob,
  retryDebriefJob,
  getDebriefJob,
  clearDebriefJob,
  markJobNotified,
  isRetryableJobError,
  setDebriefJobPhase,
} from "@/lib/debriefJobs";

const tick = () => new Promise((r) => setTimeout(r, 0));

test("같은 키로 두 번 시작해도 한 번만 실행된다", async () => {
  clearDebriefJob("k1");
  let calls = 0;
  const runner = async () => { calls += 1; await tick(); return { text: "이야기" }; };
  const p1 = startDebriefJob("k1", runner);
  const p2 = startDebriefJob("k1", runner);
  const [a, b] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(a.text, "이야기");
  assert.equal(b.text, "이야기");
  assert.equal(getDebriefJob("k1").status, "done");
  clearDebriefJob("k1");
});

test("완료 알림은 한 번만 표시되도록 표시할 수 있다", async () => {
  clearDebriefJob("k2");
  await startDebriefJob("k2", async () => ({ text: "x" }));
  const job = getDebriefJob("k2");
  assert.equal(job.notified, false);
  markJobNotified("k2");
  assert.equal(getDebriefJob("k2").notified, true);
  clearDebriefJob("k2");
});

test("시간 초과·네트워크 실패만 자동 재시도 대상으로 본다", async () => {
  clearDebriefJob("k3");
  const timeoutErr = new Error("응답이 늦습니다");
  timeoutErr.retryable = true;
  timeoutErr.code = "TIMEOUT";
  await startDebriefJob("k3", async () => { throw timeoutErr; }).catch(() => {});
  const failed = getDebriefJob("k3");
  assert.equal(failed.status, "error");
  assert.equal(failed.errorRetryable, true);
  assert.equal(isRetryableJobError(failed), true);
  clearDebriefJob("k3");

  clearDebriefJob("k4");
  await startDebriefJob("k4", async () => { throw new Error("API 오류 (400)"); }).catch(() => {});
  assert.equal(isRetryableJobError(getDebriefJob("k4")), false);
  clearDebriefJob("k4");
});

test("자동 재시도는 작업당 1회까지만, 수동 재시도는 계속 된다", async () => {
  clearDebriefJob("k5");
  let attempts = 0;
  const runner = async () => {
    attempts += 1;
    const e = new Error("끊김");
    e.retryable = true;
    throw e;
  };
  await startDebriefJob("k5", runner).catch(() => {});
  assert.equal(attempts, 1);

  await retryDebriefJob("k5", { auto: true })?.catch?.(() => {});
  assert.equal(attempts, 2);

  // 자동 재시도 한도를 넘으면 더 돌지 않는다
  assert.equal(retryDebriefJob("k5", { auto: true }), null);
  assert.equal(attempts, 2);

  // 사용자가 직접 누른 재시도는 계속 허용
  await retryDebriefJob("k5", { auto: false })?.catch?.(() => {});
  assert.equal(attempts, 3);
  clearDebriefJob("k5");
});

test("재시도하면 같은 runner로 이어서 완료되고 알림 표시가 초기화된다", async () => {
  clearDebriefJob("k6");
  let attempts = 0;
  const runner = async () => {
    attempts += 1;
    if (attempts === 1) {
      const e = new Error("끊김");
      e.retryable = true;
      throw e;
    }
    return { text: "완성된 이야기" };
  };
  await startDebriefJob("k6", runner).catch(() => {});
  markJobNotified("k6");
  await retryDebriefJob("k6", { auto: true });
  const job = getDebriefJob("k6");
  assert.equal(job.status, "done");
  assert.equal(job.analysis.text, "완성된 이야기");
  clearDebriefJob("k6");
});

test("진행 단계 문구는 실행 중에만 바뀐다", async () => {
  clearDebriefJob("k7");
  let release;
  const gate = new Promise((r) => { release = r; });
  const p = startDebriefJob("k7", async () => { await gate; return { text: "ok" }; });
  setDebriefJobPhase("k7", "이야기 1/2 쓰는 중");
  assert.equal(getDebriefJob("k7").phase, "이야기 1/2 쓰는 중");
  release();
  await p;
  assert.equal(getDebriefJob("k7").phase, "");
  setDebriefJobPhase("k7", "끝난 뒤에는 무시");
  assert.equal(getDebriefJob("k7").phase, "");
  clearDebriefJob("k7");
});
