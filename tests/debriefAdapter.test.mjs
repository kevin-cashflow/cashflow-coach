import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptGameToStorybook } from '../src/components/pdf/debriefDataAdapter.js';
import { game } from '../scripts/fixtures/sim14turns.js';

const data = adaptGameToStorybook({ ...game });

test('1쪽 턴 수 — 저장본의 16행이 아니라 실제 완료 14턴', () => {
  assert.equal(data.turnCount, 14);
});

test('3쪽 요약 — 총자산·월 캐시플로우·자산이 버는 돈·충당률', () => {
  assert.equal(data.metrics.totalAsset, 155718); // 자산 $150,000 + 현금 $5,718
  assert.equal(data.metrics.monthlyCF, 2120);
  assert.equal(data.metrics.passiveIncome, 920);
  assert.equal(data.metrics.expense, 2100);
  assert.equal(Math.round((data.metrics.passiveIncome / data.metrics.expense) * 100), 44);
  assert.equal(data.metrics.assetCount, 2);
});

test('부채 — 은행 대출 0 + 자산 담보 대출 $127,000을 함께 센다', () => {
  assert.equal(data.metrics.debt, 127000);
});

test('6~10쪽 PHASE — T2 주식 · T6 콘도 · T8 주택 · T14 4가구가 구간에 들어간다', () => {
  const all = data.phases.flatMap((p) => p.events.map((e) => `T${e.turn} ${e.text}`));
  assert.ok(all.some((t) => t.startsWith('T2 ') && t.includes('월트디즈니')));
  assert.ok(all.some((t) => t.startsWith('T6 ') && t.includes('콘도')));
  assert.ok(all.some((t) => t.startsWith('T8 ') && t.includes('주택 3/2')));
  assert.ok(all.some((t) => t.startsWith('T14 ') && t.includes('4가구')));
  assert.equal(data.phases.length, 5);
  // '별다른 자산 결정이 없음'이 반복되지 않는다
  for (const p of data.phases) {
    assert.notEqual(p.narrative.includes('별다른 자산 결정이 없'), true);
  }
});

test('13쪽 시나리오 — 실제 마지막 값이 자산 2채를 포함한 $155,718', () => {
  assert.equal(data.comparison.actual.at(-1), 155718);
  assert.equal(data.comparison.best.at(-1), 255718); // 넘긴 $2,000 주택 2채(각 $50,000)
  assert.equal(data.comparison.worst.at(-1), 5718);  // 하나도 안 샀다면 남는 현금
  assert.equal(data.comparison.actual.length, game.turnLog.length);
});

test('assets가 빠진 예전 저장본은 턴 로그 재생으로 자산을 되살린다', () => {
  const noAssets = adaptGameToStorybook({ ...game, assets: [] });
  assert.equal(noAssets.metrics.assetCount, 2);
  assert.equal(noAssets.metrics.totalAsset, 155718);
  assert.equal(noAssets.metrics.passiveIncome, 920);
});

test('앱이 저장한 성향이 있으면 PDF가 다시 진단해 다른 이름을 붙이지 않는다', () => {
  const saved = { personaInfo: { key: 'OPTIMISTIC_EXPLORER', name: '여유로운 탐험가' }, metrics: {} };
  const withPersona = adaptGameToStorybook({ ...game, persona: saved });
  assert.equal(withPersona.persona.personaInfo.name, '여유로운 탐험가');
});
