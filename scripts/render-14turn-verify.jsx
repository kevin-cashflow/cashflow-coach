// scripts/render-14turn-verify.jsx
// 2026-12-06 라이브 14턴 판(교사) 재현 fixture로 스토리북 PDF를 렌더해
//   1쪽 턴 수 · 3쪽 요약 · 5쪽 6계단 · 6~10쪽 PHASE · 13쪽 시나리오가
//   실제 기록(현금 $5,718 · 패시브 $920/월 · 지출 $2,100 · 자산 2채)과 맞는지 눈으로 확인한다.
//
// 사용:
//   npx esbuild scripts/render-14turn-verify.jsx --bundle --platform=node --format=esm \
//     --outfile=.tmp/render14.mjs --external:@react-pdf/renderer --external:react \
//     --external:react/jsx-runtime --external:qrcode --alias:@=./src
//   node .tmp/render14.mjs ../../downloads/sim_14turns_debrief_fixed.pdf

import fs from 'node:fs/promises';
import path from 'node:path';
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import QRCode from 'qrcode';
import { StorybookDocument } from '../src/components/pdf/DebriefStorybookPDF.jsx';
import { adaptGameToStorybook } from '../src/components/pdf/debriefDataAdapter.js';
import { game as fixture } from './fixtures/sim14turns.js';

const game = { ...fixture };

const body = await fs
  .readFile(path.resolve(process.cwd(), '../../downloads/sim_14turns_story_2026-12-06.md'), 'utf8')
  .then((t) => t.split('## 아래에 함께 나온 것')[0].split('\n---\n')[1]?.trim() || '')
  .catch(() => '');
if (body) game.coaching = { text: body, label: '디브리핑' };
game.financialLevel = {
  level: 3,
  levelName: '재정적 안정',
  status: '아직 살아가는 힘의 대부분이 내 시간에서 나옵니다.',
  guidance: ['남는 돈으로 나 대신 벌어다 주는 돈을 만드는 구조를 짜세요.'],
  kpi: { current: '벌어다 주는 자산 2개', target: '생활비의 절반 → 4계단' },
};

const data = adaptGameToStorybook(game);

console.log('[verify] turnCount =', data.turnCount);
console.log('[verify] metrics =', JSON.stringify(data.metrics));
console.log('[verify] phases =', data.phases.map((p) => `${p.turnRange} ${p.ageRange} [${p.events.map((e) => `T${e.turn} ${e.text}`).join(' | ')}]`).join('\n           '));
console.log('[verify] comparison last =', JSON.stringify({
  actual: data.comparison.actual.at(-1),
  best: data.comparison.best.at(-1),
  worst: data.comparison.worst.at(-1),
}));

const qr = (text) => QRCode.toDataURL(text, { margin: 1, width: 240, color: { dark: '#2C2A25', light: '#FFFDF9' } });
const [qrCoaching, qrNextGame] = await Promise.all([qr('https://cashflow-coach.vercel.app'), qr('https://cashflow-coach.vercel.app')]);

const outPath = process.argv[2] || 'sim-14turn-verify.pdf';
const buffer = await pdf(React.createElement(StorybookDocument, { data, qrCoaching, qrNextGame })).toBuffer();
await fs.mkdir(path.dirname(path.resolve(outPath)), { recursive: true });
await fs.writeFile(outPath, buffer);
console.log(`[verify] wrote ${path.resolve(outPath)} (${Math.round((buffer.byteLength || 0) / 1024)} KB)`);
