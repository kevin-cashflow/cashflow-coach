import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAssetList,
  assetMarketValue,
  sumAssetValue,
  sumAssetCF,
  sumAssetDebt,
  countCompletedTurns,
  normalizeTurnLog,
  normalizeTurnInput,
  sanitizeTurnDraft,
} from '../src/lib/portfolioMath.js';
import { game } from '../scripts/fixtures/sim14turns.js';

test('자산 저장 형태 두 가지를 모두 평탄화한다', () => {
  const asArray = [{ name: '집', cf: 120, loan: 47000, card: { price: '$50,000' } }];
  const asGroups = { realEstate: [{ name: '집', value: 50000, cf: 120, loan: 47000 }], stocks: [] };
  assert.equal(normalizeAssetList(asArray).length, 1);
  assert.equal(normalizeAssetList(asGroups).length, 1);
  assert.equal(normalizeAssetList(null).length, 0);
});

test('자산 가치는 매매가 → 주식 수량×주당 → 착수금+대출 순으로 센다', () => {
  assert.equal(assetMarketValue({ card: { price: '$100,000' }, downPay: 20000, loan: 80000 }), 100000);
  assert.equal(assetMarketValue({ type: '주식', shares: 300, price: 5 }), 1500);
  assert.equal(assetMarketValue({ value: 70000, card: { price: '$50,000' } }), 70000);
  assert.equal(assetMarketValue({ downPay: 3000, loan: 47000 }), 50000);
  assert.equal(assetMarketValue({ type: '주식', shares: 0, price: 5 }), 0);
});

test('14턴 fixture: 자산 2채 · CF $920 · 부채 $127,000', () => {
  assert.equal(sumAssetValue(game.assets), 150000);
  assert.equal(sumAssetCF(game.assets), 920);
  assert.equal(sumAssetDebt(game.assets), 127000);
});

test('완료 턴은 보조 행위(주식 매도 행)를 빼고 센다', () => {
  assert.equal(game.turnLog.length, 15); // 진짜 턴 14 + 보조 행위(주식 매도) 1
  assert.equal(countCompletedTurns(game.turnLog), 14);
  assert.equal(countCompletedTurns(normalizeTurnLog(game.turnLog)), 14);
});

test('턴 수 입력칸 — 타이핑 중에는 자유롭게, 확정할 때만 1~100', () => {
  assert.equal(sanitizeTurnDraft('14'), '14');
  assert.equal(sanitizeTurnDraft('2014'), '201'); // 세 자리까지만 — 입력 중에 100으로 튀지 않는다
  assert.equal(sanitizeTurnDraft('1a4'), '14');
  assert.equal(normalizeTurnInput('14'), 14);
  assert.equal(normalizeTurnInput('2014'), 100); // 확정할 때만 위아래로 맞춘다
  assert.equal(normalizeTurnInput(''), 20);
  assert.equal(normalizeTurnInput('0'), 20);
  assert.equal(normalizeTurnInput('7'), 7);
});
