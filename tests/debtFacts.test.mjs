import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGameStory, buildStoryFactsText } from '../src/lib/debriefStory.js';
import { buildLevelContext, WEALTH_LADDER_PROMPT, STORY_SYSTEM_PROMPT } from '../src/lib/debriefPrompts.js';
import { game } from '../scripts/fixtures/sim14turns.js';

const facts = analyzeGameStory({
  turnLog: game.turnLog,
  turns: game.turnCount,
  gameSnapshot: game,
  startAge: 25,
});

test('사실 블록 — 14턴으로 읽고, 자산 2채·월 $920를 담는다', () => {
  assert.equal(facts.totalTurns, 14);
  assert.equal(facts.finalCF, 920);
  assert.equal(facts.finalExpense, 2100);
  assert.equal(facts.finalAssets, 150000);
  assert.equal(facts.assetCount, 2);
});

test('사실 블록 — 부동산 대출 $80,000을 부채로 세고 "빚이 없다"는 문장을 막는다', () => {
  assert.equal(facts.finalDebt, 127000);
  assert.equal(facts.assetDebt, 127000);
  assert.deepEqual(
    facts.debtAssets.map((d) => d.name).sort(),
    ['4가구 주택', '주택 3/2'].sort()
  );

  const text = buildStoryFactsText(facts);
  assert.match(text, /부채: 총 \$127,000/);
  assert.match(text, /4가구 주택 대출 \$80,000/);
  assert.match(text, /'빚이 없습니다'라고 쓰지 않는다/);
});

test('부채가 0인 판 — 없다고 말해도 된다고 안내한다', () => {
  const noDebt = analyzeGameStory({
    turnLog: game.turnLog,
    turns: game.turnCount,
    gameSnapshot: { ...game, assets: [] },
    startAge: 25,
  });
  assert.equal(noDebt.finalDebt, 0);
  const text = buildStoryFactsText(noDebt);
  assert.match(text, /부채: 없음/);
  assert.doesNotMatch(text, /'빚이 없습니다'라고 쓰지 않는다/);
});

test('계단 컨텍스트 — 이 판의 부채를 함께 건네고 빚 없다는 말을 막는다', () => {
  const withDebt = buildLevelContext({
    level: 3,
    levelName: '재정적 안정',
    status: '아직 살아가는 힘의 대부분이 내 시간에서 나옵니다.',
    kpi: { current: '벌어다 주는 자산 2개', target: '생활비의 절반 → 4계단' },
    snapshot: { totalDebt: 127000, bankLoan: 0, assetDebt: 127000 },
  });
  assert.match(withDebt, /부채: 총 127,000달러/);
  assert.match(withDebt, /이 판에는 빚이 있다/);

  const noDebt = buildLevelContext({
    level: 2,
    levelName: '경제적 생존',
    kpi: {},
    snapshot: { totalDebt: 0, bankLoan: 0, assetDebt: 0 },
  });
  assert.match(noDebt, /부채: 없음/);
});

test('3계단 설명과 이야기 규칙에도 같은 조건이 걸려 있다', () => {
  assert.match(WEALTH_LADDER_PROMPT, /3계단[\s\S]*부채가 있는지 사실 블록에서 확인/);
  assert.match(STORY_SYSTEM_PROMPT, /부채가 0보다 크면[\s\S]*빚이 없습니다/);
});
