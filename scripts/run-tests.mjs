// scripts/run-tests.mjs — 단위 테스트 실행기
//
// 앱 소스는 ESM(.js)·JSX이고 `@/` 경로 별칭을 쓴다. Node가 그대로 읽을 수 없으므로
// esbuild로 tests/*.test.mjs를 번들한 뒤 `node --test`로 돌린다. (앱 빌드와 같은 해석)
//
// 사용: npm test

import { build } from 'esbuild';
import { readdir, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = process.cwd();
const testsDir = path.join(root, 'tests');
const outDir = path.join(root, '.tmp', 'tests');

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const files = (await readdir(testsDir)).filter((f) => f.endsWith('.test.mjs'));
if (files.length === 0) {
  console.error('tests/*.test.mjs 가 없습니다.');
  process.exit(1);
}

for (const file of files) {
  await build({
    entryPoints: [path.join(testsDir, file)],
    outfile: path.join(outDir, file),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    alias: { '@': path.join(root, 'src') },
    logLevel: 'warning',
  });
}

const child = spawn(process.execPath, ['--test', ...files.map((f) => path.join(outDir, f))], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
