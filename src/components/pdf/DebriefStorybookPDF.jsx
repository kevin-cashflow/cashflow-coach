// DebriefStorybookPDF.jsx
// 캐쉬플로우 디브리핑 리포트 — 밝은 크림 스케치풍 (웹앱과 같은 톤)
// 의존성: @react-pdf/renderer, qrcode
//
// 디자인 원칙 (2026-12 개편)
// - 종이(#FAF6EE) + 카드(#FFFDF9) 위에 손그림 느낌의 선·도형·낙서를 얹는다.
// - 포인트: 에메랄드 #2E6F5E · 테라코타 #C86D51 · 황토 골드 #B87A14
// - 둥근 모서리, 점선 테두리, 살짝 기울인 테이프/스티커로 종이 스크랩북 느낌.
// - 겹침·잘림 방지를 위해 모든 카드는 flex 기반 고정 폭 + 넉넉한 여백 사용.

import React from 'react';
import {
  Document, Page, Text, View, StyleSheet, Font,
  Svg, Path, Circle, Rect, Line, Polyline, Polygon, G,
  pdf, Image,
} from '@react-pdf/renderer';
import QRCode from 'qrcode';
import { LOGO_ASSOCIATION, LOGO_CLUBS_KOREA, KIYOSAKI } from './assets';
import { getPersonaCardImage } from './personaImages';
import { expandMoneyAbbreviations } from '@/lib/moneyFormat';

// ─────────────────────────────────────────────────────────────
// 폰트
// - Pretendard: 본문·표·수치 (모던 산세리프)
// - Gaegu: 제목·라벨·낙서 캡션 (손글씨 느낌)
// ─────────────────────────────────────────────────────────────
Font.register({
  family: 'Pretendard',
  fonts: [
    { src: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/public/static/Pretendard-Light.otf', fontWeight: 300 },
    { src: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/public/static/Pretendard-Regular.otf', fontWeight: 400 },
    { src: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/public/static/Pretendard-Medium.otf', fontWeight: 500 },
    { src: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/public/static/Pretendard-SemiBold.otf', fontWeight: 600 },
    { src: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/public/static/Pretendard-Bold.otf', fontWeight: 700 },
  ],
});

Font.register({
  family: 'Gaegu',
  fonts: [
    { src: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/gaegu/Gaegu-Regular.ttf', fontWeight: 400 },
    { src: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/gaegu/Gaegu-Bold.ttf', fontWeight: 700 },
  ],
});

Font.registerHyphenationCallback((word) => [word]);

// ─────────────────────────────────────────────────────────────
// 디자인 토큰 — 밝은 크림 스케치
// ─────────────────────────────────────────────────────────────
const C = {
  paper: '#FAF6EE',        // 종이
  paperDeep: '#F3ECDF',    // 살짝 그늘진 종이
  card: '#FFFDF9',         // 카드
  cardWarm: '#FFF9EF',     // 따뜻한 카드
  ink: '#2C2A25',          // 제목 잉크
  inkSoft: '#413B32',      // 본문 진한
  text: '#5C5346',         // 본문
  muted: '#8A7F6E',        // 보조
  faint: '#A99C88',        // 흐린 글씨
  border: '#E6DAC4',       // 기본 테두리
  borderSoft: '#EFE6D5',   // 연한 테두리
  dash: '#D8C6A9',         // 점선

  emerald: '#2E6F5E',
  emeraldSoft: '#E6F0EA',
  emeraldLine: '#B9D4C8',

  terracotta: '#C86D51',
  terracottaSoft: '#F8E5DD',
  terracottaLine: '#E7B9A6',

  gold: '#B87A14',
  goldSoft: '#FBEFD3',
  goldLine: '#E8CE95',

  sky: '#5C7F9B',
  skySoft: '#E8F0F5',

  danger: '#B5553F',
};

const S = StyleSheet.create({
  page: {
    backgroundColor: C.paper,
    paddingTop: 58,
    paddingBottom: 52,
    paddingHorizontal: 48,
    fontFamily: 'Pretendard',
    fontSize: 10.5,
    lineHeight: 1.72,
    color: C.inkSoft,
  },
  // 상단 고정 헤더
  topBar: {
    position: 'absolute',
    top: 22,
    left: 48,
    right: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topBarLeft: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brandMark: { width: 18, height: 18, borderRadius: 9, backgroundColor: C.emeraldSoft },
  brandText: { fontFamily: 'Gaegu', fontSize: 10, color: C.muted, letterSpacing: 0.3 },
  topBarLabel: {
    fontFamily: 'Gaegu',
    fontSize: 9.5,
    color: C.terracotta,
    letterSpacing: 0.6,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 0.8,
    borderStyle: 'dashed',
    borderColor: C.terracottaLine,
    backgroundColor: C.terracottaSoft,
  },
  topRule: {
    position: 'absolute',
    top: 44,
    left: 48,
    right: 48,
    height: 1,
  },
  // 하단 고정 푸터
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 48,
    right: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerText: { fontSize: 7.5, color: C.faint, letterSpacing: 0.6 },
  pagePill: {
    paddingVertical: 2,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 0.8,
    borderColor: C.dash,
    backgroundColor: C.card,
  },
  pagePillText: { fontFamily: 'Gaegu', fontSize: 9, color: C.muted },

  // 섹션 머리
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  sectionKicker: { fontFamily: 'Gaegu', fontSize: 10.5, color: C.terracotta, letterSpacing: 0.5 },
  sectionTitle: { fontSize: 19, fontWeight: 700, color: C.ink, letterSpacing: -0.2 },
  underline: { height: 3, width: 46, borderRadius: 2, backgroundColor: C.goldLine, marginBottom: 16 },

  h2: { fontSize: 12.5, fontWeight: 700, color: C.ink, marginBottom: 6 },
  h3: { fontSize: 10.5, fontWeight: 700, color: C.emerald, marginBottom: 4 },
  body: { fontSize: 10.2, lineHeight: 1.85, color: C.inkSoft },
  bodySoft: { fontSize: 10, lineHeight: 1.8, color: C.text },
  small: { fontSize: 9, lineHeight: 1.65, color: C.muted },
  tiny: { fontSize: 8, color: C.faint },

  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  cardWarm: {
    backgroundColor: C.cardWarm,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  cardDashed: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.dash,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  chip: {
    paddingVertical: 2.5,
    paddingHorizontal: 8,
    borderRadius: 999,
    fontSize: 8.5,
    fontWeight: 600,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
});

// ─────────────────────────────────────────────────────────────
// 6 Levels of Wealth — 크림 톤 팔레트
// ─────────────────────────────────────────────────────────────
const LEVELS = [
  { idx: 0, en: 'Dependence', ko: '경제적 의존', easy: '월급에 기대는 삶', plain: '일해서 번 돈으로 삽니다. 일을 멈추면 바로 멈춥니다.', gate: '생활비 3개월치 비상금 만들기', desc: '수입이 지출과 비슷하거나 적어, 소득이 생기면 곧장 비용으로 나가는 상태', threshold: '노동 100%', fill: '#B5654A', tint: '#F8E9E2' },
  { idx: 1, en: 'Survival', ko: '경제적 생존', easy: '비상금이 있는 삶', plain: '몇 달은 버틸 수 있는 현금이 있습니다.', gate: '그 현금으로 첫 자산 사기', desc: '근로소득으로 지출을 충당하나 자산 형성은 아직 미진한 단계', threshold: '비상금 3개월', fill: '#B98A2E', tint: '#FAF0D9' },
  { idx: 2, en: 'Stability', ko: '재정적 안정', easy: '첫 자산이 있는 삶', plain: '돈을 벌어다 주는 물건을 하나 가졌습니다. 아직 일에 기댑니다.', gate: '자산이 버는 돈을 생활비의 절반까지 키우기', desc: '첫 자산이 있고 매달 잉여가 조금씩 쌓이는 단계', threshold: '첫 자산', fill: '#7C8F5B', tint: '#EEF1E0' },
  { idx: 3, en: 'Security', ko: '금융 안정성', easy: '반은 자산이 버는 삶', plain: '생활비의 절반을 자산이 벌어다 줍니다.', gate: '자산이 버는 돈을 생활비의 2배까지 키우기', desc: '자산이 버는 돈이 월 지출의 절반 이상을 덮는 단계', threshold: '지출의 0.5배', fill: '#2E6F5E', tint: '#E4EFE9' },
  { idx: 4, en: 'Freedom', ko: '경제적 자유', easy: '일이 선택이 되는 삶', plain: '일을 안 해도 생활비가 나옵니다.', gate: '생활비의 5배까지 키우기', desc: '자산이 버는 돈이 월 지출의 두 배 이상인 단계. 일이 선택이 된다', threshold: '지출의 2배', fill: '#2F4C6B', tint: '#E6ECF3' },
  { idx: 5, en: 'Abundance', ko: '재정적 풍요', easy: '남기는 삶', plain: '자산이 버는 돈이 생활비를 크게 넘습니다.', gate: '지키기, 그리고 남기는 일로 넓히기', desc: '잉여 자본으로 사회적 환원과 유산 설계가 가능한 단계', threshold: '지출의 5배', fill: '#1F3A54', tint: '#DEE7F0' },
];

const diagnoseLevelIndex = (metrics) => {
  const m = metrics || {};
  const passive = Number(m.passiveIncome) || 0;
  const expense = Number(m.expense) || 0;
  const cash = Number(m.cash) || 0;
  const assetCount = Number(m.assetCount) || 0;
  const cfAssetCount = Number(m.cfAssetCount) || (passive > 0 && assetCount > 0 ? assetCount : 0);
  const ratio = expense > 0 ? passive / expense : 0;
  const savingMonths = expense > 0 ? cash / expense : 0;
  // 앱의 diagnoseFinancialLevel()과 같은 기준 — PDF만 다른 계단을 고르면 안 된다.
  if (ratio >= 5) return 5;
  if (ratio >= 2) return 4;
  if (ratio >= 1 || (cfAssetCount > 0 && ratio >= 0.5)) return 3;
  if (cfAssetCount > 0 || (assetCount > 0 && savingMonths >= 6)) return 2;
  if (savingMonths >= 3 || cash >= 3000) return 1;
  return 0;
};


// ─────────────────────────────────────────────────────────────
// 유틸
// ─────────────────────────────────────────────────────────────
// 금액은 축약하지 않는다 — `$100K`·`$1.2M` 대신 `$100,000`·`$1,200,000` (2026-12-06 케빈 님 지시)
const fmtMoney = (n) => {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
};

const fmtCF = (n) => {
  const v = Number(n) || 0;
  return `${v >= 0 ? '+' : '−'}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
};

const fmtPct = (n) => `${Math.round((Number(n) || 0) * 100)}%`;

// 자동 생성 문장에 남은 마크다운 별표는 PDF에서 글자로 보인다 — 지운다
const plainMd = (s) => String(s == null ? '' : s).replace(/\*\*/g, '').replace(/`/g, '');

const generateQRDataUrl = async (text) => {
  try {
    return await QRCode.toDataURL(text, {
      margin: 1,
      width: 220,
      color: { dark: '#2C2A25', light: '#FFFDF9' },
    });
  } catch {
    return null;
  }
};

// AI 코칭 텍스트 → 블록 배열 (제목/소제목/인용/불릿/문단)
const toCoachingBlocks = (raw) => {
  if (!raw || typeof raw !== 'string') return [];
  const clean = expandMoneyAbbreviations(raw)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')          // 이미지 문법 제거
    .replace(/<!--[\s\S]*?-->/g, '')                // 주석 제거
    .replace(/\*\*/g, '')                           // 굵게 표기 제거
    .replace(/^\s*-{3,}\s*$/gm, '')                 // 구분선 제거
    .replace(/[ \t]+\n/g, '\n');

  const blocks = [];
  for (const rawLine of clean.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{2,}\s+/.test(line)) {
      blocks.push({ type: 'h2', text: line.replace(/^#{2,}\s+/, '') });
    } else if (/^#{1}\s+/.test(line)) {
      blocks.push({ type: 'h1', text: line.replace(/^#\s+/, '') });
    } else if (/^>\s?/.test(line)) {
      blocks.push({ type: 'quote', text: line.replace(/^>\s?/, '') });
    } else if (/^[•·\-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      blocks.push({ type: 'bullet', text: line.replace(/^([•·\-*]|\d+[.)])\s+/, '') });
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }
  return blocks;
};

// 블록을 페이지에 고르게 나눈다 (넘침 방지 + 빈 페이지 방지)
const paginateBlocks = (blocks, targetPerPage = 1750) => {
  const weightOf = (b) => b.text.length + (b.type === 'h2' ? 80 : b.type === 'h1' ? 90 : 0);
  const isHeading = (b) => b.type === 'h1' || b.type === 'h2';
  const total = blocks.reduce((sum, b) => sum + weightOf(b), 0);
  const pageCount = Math.max(1, Math.ceil(total / targetPerPage));
  const perPage = Math.ceil(total / pageCount) + 30;

  const pages = [];
  let current = [];
  let count = 0;
  for (const b of blocks) {
    const weight = weightOf(b);
    if (count + weight > perPage && current.length > 0) {
      // 페이지 끝에 제목만 남기지 않는다 — 제목은 본문과 함께 다음 페이지로
      const carry = [];
      while (current.length > 1 && isHeading(current[current.length - 1])) {
        carry.unshift(current.pop());
      }
      pages.push(current);
      current = [...carry];
      count = current.reduce((sum, x) => sum + weightOf(x), 0);
    }
    current.push(b);
    count += weight;
  }
  if (current.length > 0) pages.push(current);
  return pages.length > 0 ? pages : [[]];
};

// ═════════════════════════════════════════════════════════════
// 손그림 낙서 (Drawings.jsx 스타일을 Svg 프리미티브로)
// ═════════════════════════════════════════════════════════════
const doodleProps = (size, color) => ({
  width: size,
  height: size,
  viewBox: '0 0 64 64',
  fill: 'none',
});

const Stroke = { strokeLinecap: 'round', strokeLinejoin: 'round' };

const DSprout = ({ size = 28, color = C.emerald, accent = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Path d="M32 57 C32 46 32 40 32 32" stroke={color} strokeWidth={2.4} fill="none" {...Stroke} />
    <Path d="M32 38 C22 39 16.5 32 16 24 C25 23 31 28 32 36" stroke={color} strokeWidth={2.2} {...Stroke} fill={C.emeraldSoft} />
    <Path d="M32 34 C41 34 47 28 48 20 C39 19 33 24 32 31" stroke={accent} strokeWidth={2.2} {...Stroke} fill={C.goldSoft} />
    <Path d="M20 56 H44" stroke={C.dash} strokeWidth={1.6} fill="none" {...Stroke} />
  </Svg>
);

const DCompass = ({ size = 28, color = C.emerald, accent = C.terracotta }) => (
  <Svg {...doodleProps(size)}>
    <Circle cx="32" cy="32" r="19" stroke={color} strokeWidth={2.2} fill="none" />
    <Circle cx="32" cy="32" r="14.5" stroke={C.emeraldLine} strokeWidth={0.8} strokeDasharray="2 4" fill="none" />
    <Polygon points="32,19 35.5,32 32,30.5 28.5,32" fill={accent} />
    <Polygon points="32,45 28.5,32 32,33.5 35.5,32" fill={C.gold} opacity={0.35} />
    <Circle cx="32" cy="32" r="1.4" fill={C.card} />
    <Line x1="32" y1="9" x2="32" y2="13" stroke={color} strokeWidth={1.4} {...Stroke} />
    <Line x1="32" y1="51" x2="32" y2="55" stroke={color} strokeWidth={1.4} {...Stroke} />
  </Svg>
);

const DPiggy = ({ size = 28, color = C.terracotta, accent = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Path
      d="M14 36 C14 28 22 23 32 23 C42 23 50 28 50 36 C50 44 42 49 32 49 C22 49 14 44 14 36 Z"
      stroke={color} strokeWidth={2.2} {...Stroke} fill={C.terracottaSoft}
    />
    <Circle cx="49" cy="34" r="7" stroke={color} strokeWidth={2} fill={C.card} />
    <Circle cx="48" cy="32.5" r="1" fill={color} />
    <Circle cx="51" cy="35.5" r="1" fill={color} />
    <Circle cx="22" cy="33" r="1.6" fill={C.ink} />
    <Path d="M27 25 L27 21 L37 21 L37 25" stroke={accent} strokeWidth={2} fill="none" {...Stroke} />
    <Path d="M18 49 L18 54 M27 49 L27 54 M39 49 L39 54 M46 49 L46 54" stroke={color} strokeWidth={2} fill="none" {...Stroke} />
    <Path d="M12 32 C8 33 8 38 12 39" stroke={color} strokeWidth={1.8} fill="none" {...Stroke} />
    <Circle cx="50" cy="14" r="6" stroke={accent} strokeWidth={1.8} fill={C.goldSoft} />
  </Svg>
);

const DCrown = ({ size = 28, color = C.gold, accent = C.terracotta }) => (
  <Svg {...doodleProps(size)}>
    <Path d="M13 46 L15 22 L25 32 L32 17 L39 32 L49 22 L51 46 Z" stroke={color} strokeWidth={2.2} {...Stroke} fill={C.goldSoft} />
    <Path d="M13 46 H51" stroke={color} strokeWidth={2.2} fill="none" {...Stroke} />
    <Circle cx="32" cy="17" r="2.4" fill={accent} />
    <Circle cx="15" cy="22" r="2" fill={accent} opacity={0.8} />
    <Circle cx="49" cy="22" r="2" fill={accent} opacity={0.8} />
    <Circle cx="32" cy="38" r="2.2" stroke={color} strokeWidth={1.4} fill={C.card} />
  </Svg>
);

const DWarning = ({ size = 28, color = C.danger, accent = C.terracotta }) => (
  <Svg {...doodleProps(size)}>
    <Polygon points="32,12 55,51 9,51" stroke={color} strokeWidth={2.2} fill={C.terracottaSoft} strokeLinejoin="round" />
    <Line x1="32" y1="26" x2="32" y2="39" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
    <Circle cx="32" cy="45.2" r="1.9" fill={color} />
    <Circle cx="52" cy="16" r="5.4" stroke={accent} strokeWidth="1.6" fill={C.goldSoft} />
  </Svg>
);

const DDice = ({ size = 28, color = C.emerald, accent = C.terracotta }) => (
  <Svg {...doodleProps(size)}>
    <Rect x="14" y="14" width="36" height="36" rx="9" stroke={color} strokeWidth={2.2} fill={C.card} />
    <Circle cx="24" cy="24" r="2.6" fill={accent} />
    <Circle cx="40" cy="24" r="2.6" fill={C.gold} />
    <Circle cx="32" cy="32" r="2.6" fill={color} />
    <Circle cx="24" cy="40" r="2.6" fill={C.gold} />
    <Circle cx="40" cy="40" r="2.6" fill={accent} />
  </Svg>
);

const DStar = ({ size = 20, color = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Polygon
      points="32,10 37.5,25 53,26 41,36 45,51 32,42.5 19,51 23,36 11,26 26.5,25"
      stroke={color} strokeWidth={2} {...Stroke} fill={C.goldSoft}
    />
  </Svg>
);

const DArrow = ({ size = 24, color = C.terracotta }) => (
  <Svg {...doodleProps(size)}>
    <Path d="M8 40 C18 22 34 16 52 22" stroke={color} strokeWidth={2.2} fill="none" {...Stroke} />
    <Path d="M44 18 L53 22 L45 27" stroke={color} strokeWidth={2.2} fill="none" {...Stroke} />
  </Svg>
);

const DSun = ({ size = 30, color = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Circle cx="32" cy="32" r="12" stroke={color} strokeWidth={2.2} fill={C.goldSoft} />
    {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
      const rad = (a * Math.PI) / 180;
      return (
        <Line
          key={a}
          x1={32 + Math.cos(rad) * 17}
          y1={32 + Math.sin(rad) * 17}
          x2={32 + Math.cos(rad) * 22}
          y2={32 + Math.sin(rad) * 22}
          stroke={color}
          strokeWidth={1.8}
          {...Stroke}
        />
      );
    })}
  </Svg>
);

const DFlag = ({ size = 24, color = C.terracotta, accent = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Line x1="18" y1="10" x2="18" y2="54" stroke={C.emerald} strokeWidth={2.2} {...Stroke} />
    <Path d="M18 12 L46 20 L18 28 Z" fill={accent} stroke={color} strokeWidth={1.6} {...Stroke} />
    <Path d="M12 54 H26" stroke={C.emerald} strokeWidth={2} fill="none" {...Stroke} />
  </Svg>
);

const DBook = ({ size = 24, color = C.sky, accent = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Path d="M10 16 C18 12 26 13 32 17 C38 13 46 12 54 16 L54 48 C46 44 38 45 32 49 C26 45 18 44 10 48 Z" stroke={color} strokeWidth={2.1} {...Stroke} fill={C.skySoft} />
    <Line x1="32" y1="17" x2="32" y2="49" stroke={color} strokeWidth={1.6} {...Stroke} />
    <Line x1="17" y1="24" x2="27" y2="24" stroke={accent} strokeWidth={1.4} {...Stroke} />
    <Line x1="17" y1="30" x2="27" y2="30" stroke={accent} strokeWidth={1.4} {...Stroke} />
    <Line x1="37" y1="24" x2="47" y2="24" stroke={accent} strokeWidth={1.4} {...Stroke} />
  </Svg>
);

const DCoin = ({ size = 22, color = C.gold }) => (
  <Svg {...doodleProps(size)}>
    <Circle cx="32" cy="32" r="18" stroke={color} strokeWidth={2.2} fill={C.goldSoft} />
    <Path d="M32 22 L32 42 M26 27 H38 M26 37 H38" stroke={color} strokeWidth={1.8} fill="none" {...Stroke} />
  </Svg>
);

const DPathDots = ({ width = 260, height = 26, color = C.dash }) => (
  <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none">
    <Path
      d={`M2 ${height / 2} C ${width * 0.3} 4, ${width * 0.55} ${height - 4}, ${width - 2} ${height / 2}`}
      stroke={color}
      strokeWidth={1.4}
      strokeDasharray="4 5"
      fill="none"
      {...Stroke}
    />
  </Svg>
);

const DWave = ({ width = 120, height = 10, color = C.goldLine }) => (
  <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none">
    <Path
      d={`M2 ${height - 2} C ${width * 0.2} 0, ${width * 0.35} ${height}, ${width * 0.5} ${height / 2} S ${width * 0.8} 0, ${width - 2} ${height - 2}`}
      stroke={color}
      strokeWidth={1.6}
      fill="none"
      {...Stroke}
    />
  </Svg>
);

// ═════════════════════════════════════════════════════════════
// 공통 조각
// ═════════════════════════════════════════════════════════════
const Chip = ({ children, color = C.emerald, bg, border, style }) => (
  <View
    style={[
      {
        paddingVertical: 2.5,
        paddingHorizontal: 8,
        borderRadius: 999,
        backgroundColor: bg || C.card,
        borderWidth: 0.8,
        borderColor: border || C.border,
      },
      style,
    ]}
  >
    <Text style={{ fontSize: 8.5, fontWeight: 600, color }}>{children}</Text>
  </View>
);

const SectionHead = ({ kicker, title, doodle }) => (
  <View>
    <View style={S.sectionHead}>
      {doodle}
      <View>
        <Text style={S.sectionKicker}>{kicker}</Text>
        <Text style={S.sectionTitle}>{title}</Text>
      </View>
    </View>
    <View style={S.underline} />
  </View>
);

// 살짝 기울인 마스킹 테이프
const Tape = ({ width = 54, color = C.goldSoft, rotate = -6, style }) => (
  <View
    style={[
      {
        position: 'absolute',
        width,
        height: 12,
        backgroundColor: color,
        opacity: 0.75,
        transform: `rotate(${rotate}deg)`,
      },
      style,
    ]}
  />
);

const PageFrame = ({ children, label, pageNumber, totalPages, playerName }) => (
  <Page size="A4" style={S.page} wrap={false}>
    <View style={S.topBar} fixed>
      <View style={S.topBarLeft}>
        <Image src={LOGO_ASSOCIATION} style={{ width: 16, height: 16, borderRadius: 8 }} />
        <Text style={S.brandText}>국제캐쉬플로우강사협회 · CASHFLOW DEBRIEF</Text>
      </View>
      {label ? <Text style={S.topBarLabel}>{label}</Text> : <Text style={S.brandText}> </Text>}
    </View>
    <View style={S.topRule} fixed>
      <DWave width={499} height={6} color={C.border} />
    </View>

    {children}

    <View style={S.footer} fixed>
      <Text style={S.footerText}>{playerName}님의 디브리핑 · 개인 진단 자료</Text>
      <View style={S.pagePill}>
        <Text style={S.pagePillText}>
          {String(pageNumber).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
        </Text>
      </View>
    </View>
  </Page>
);

// ═════════════════════════════════════════════════════════════
// 1. 표지
// ═════════════════════════════════════════════════════════════
const CoverPage = ({ playerName, job, turnCount, date, level, reportNo }) => (
  <Page size="A4" style={[S.page, { paddingHorizontal: 52, paddingTop: 40 }]}>
    {/* 배경 낙서 */}
    <View style={{ position: 'absolute', top: 64, right: 34, opacity: 0.9 }}>
      <DSun size={64} color={C.goldLine} />
    </View>
    <View style={{ position: 'absolute', top: 150, right: 40, opacity: 0.85 }}>
      <DCompass size={42} color={C.emeraldLine} accent={C.goldLine} />
    </View>
    <View style={{ position: 'absolute', bottom: 128, left: 30, opacity: 0.85 }}>
      <DSprout size={40} color={C.emeraldLine} accent={C.goldLine} />
    </View>

    {/* 상단 브랜드 */}
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: C.border,
        marginBottom: 26,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Image src={LOGO_ASSOCIATION} style={{ width: 24, height: 24, borderRadius: 12 }} />
        <Text style={{ fontFamily: 'Gaegu', fontSize: 11, color: C.text }}>
          국제캐쉬플로우강사협회
        </Text>
      </View>
      <Text style={{ fontSize: 7.5, color: C.faint, letterSpacing: 0.8 }}>{reportNo}</Text>
    </View>

    {/* 타이틀 카드 */}
    <View style={{ position: 'relative', marginBottom: 18 }}>
      <Tape width={64} color={C.goldSoft} rotate={-5} style={{ top: -10, left: 34 }} />
      <View
        style={{
          backgroundColor: C.card,
          borderRadius: 18,
          borderWidth: 1.2,
          borderColor: C.border,
          paddingVertical: 26,
          paddingHorizontal: 24,
        }}
      >
        <Text style={{ fontFamily: 'Gaegu', fontSize: 12, color: C.terracotta, letterSpacing: 0.8, marginBottom: 6 }}>
          CASHFLOW SIMULATION · DEBRIEFING
        </Text>
        <Text style={{ fontSize: 31, fontWeight: 700, color: C.ink, lineHeight: 1.28, letterSpacing: -0.6 }}>
          40년을 미리 살아본 기록
        </Text>
        <Text style={{ fontSize: 21, fontWeight: 700, color: C.emerald, lineHeight: 1.35, marginTop: 2 }}>
          캐쉬플로우 디브리핑 리포트
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
          <DArrow size={22} />
          <Text style={{ fontSize: 10.5, color: C.text, lineHeight: 1.7, flex: 1 }}>
            게임 위에서 내린 선택을 숫자와 이야기로 풀어, 지금 내 재무 습관이 어디에 서 있는지 봅니다.
          </Text>
        </View>
      </View>
    </View>

    {/* 요약 정보 */}
    <View style={[S.card, { paddingVertical: 6, paddingHorizontal: 18, marginBottom: 16 }]}>
      {[
        ['이름', playerName],
        ['직업', job],
        ['플레이', `${turnCount}턴 · 40년 환산`],
        ['부의 6계단', `${level.idx + 1}계단 · ${level.ko}`],
        ['발행일', date],
      ].map(([k, v], i, arr) => (
        <View
          key={k}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 9,
            borderBottomWidth: i === arr.length - 1 ? 0 : 0.8,
            borderBottomColor: C.borderSoft,
            borderStyle: 'dashed',
          }}
        >
          <Text style={{ width: 62, fontSize: 9, color: C.muted }}>{k}</Text>
          <Text
            style={{
              flex: 1,
              fontSize: 11,
              fontWeight: k === '진단' ? 700 : 500,
              color: k === '진단' ? C.emerald : C.ink,
            }}
          >
            {v}
          </Text>
        </View>
      ))}
    </View>

    {/* 공식 파트너십 */}
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: C.cardWarm,
        borderRadius: 14,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: C.goldLine,
        paddingVertical: 12,
        paddingHorizontal: 14,
        marginBottom: 20,
      }}
    >
      <Image src={KIYOSAKI} style={{ width: 38, height: 50, borderRadius: 6, objectFit: 'cover' }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: 'Gaegu', fontSize: 9.5, color: C.gold, marginBottom: 2 }}>
          OFFICIAL PARTNERSHIP · 공식 파트너십
        </Text>
        <Text style={{ fontSize: 9.5, fontWeight: 600, color: C.ink }}>Robert T. Kiyosaki</Text>
        <Text style={{ fontSize: 8.5, color: C.muted }}>「부자아빠 가난한아빠」 저자 · 한국·일본 공식 파트너</Text>
      </View>
      <Image src={LOGO_CLUBS_KOREA} style={{ width: 56, height: 38, objectFit: 'contain' }} />
    </View>

    {/* 낙서 4종 캡션 */}
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 }}>
      {[
        { d: <DSprout size={26} />, t: '시작' },
        { d: <DCompass size={26} />, t: '방향' },
        { d: <DPiggy size={26} />, t: '현금흐름' },
        { d: <DCrown size={26} />, t: '자유' },
      ].map((x, i) => (
        <View key={i} style={{ alignItems: 'center', width: 70 }}>
          <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>{x.d}</View>
          <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.muted, marginTop: 2 }}>{x.t}</Text>
        </View>
      ))}
    </View>

    <View
      style={{
        position: 'absolute',
        bottom: 30,
        left: 52,
        right: 52,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: 8,
        borderTopWidth: 0.8,
        borderTopColor: C.border,
      }}
    >
      <Text style={{ fontSize: 7.5, color: C.faint }}>CONFIDENTIAL · 개인 진단용 자료</Text>
      <Text style={{ fontFamily: 'Gaegu', fontSize: 9, color: C.muted }}>page 01</Text>
    </View>
  </Page>
);

// ═════════════════════════════════════════════════════════════
// 2. 리포트를 열며
// ═════════════════════════════════════════════════════════════
const IntroPage = ({ playerName, pageNum, total }) => (
  <PageFrame label="리포트를 열며" pageNumber={pageNum} totalPages={total} playerName={playerName}>
    <SectionHead kicker="PROLOGUE" title="리포트를 열며" doodle={<DBook size={26} />} />

    <Text style={{ fontSize: 13, fontWeight: 700, color: C.emerald, marginBottom: 12 }}>
      {playerName} 님께,
    </Text>

    <Text style={[S.body, { marginBottom: 10 }]}>
      이 리포트는 캐쉬플로우 시뮬레이션에서 내린 선택들을 처음부터 끝까지 다시 펼쳐 본 기록입니다.
      40년에 걸친 가상의 자산 운용을 숫자로만 정리하지 않고, 왜 그 선택을 했는지까지 함께 짚어 보았습니다.
    </Text>

    <Text style={[S.body, { marginBottom: 10 }]}>
      순서는 이렇습니다. 먼저 한눈에 보는 핵심 지표와 6단계의 부의 단계 진단, 그다음 다섯 구간으로 나눈
      인생 흐름, 마지막으로 이번 판에서 발견된 나만의 재무 페르소나와 다음에 시도해 볼 것들입니다.
    </Text>

    <Text style={[S.body, { marginBottom: 10 }]}>
      게임은 한 번으로 끝나지 않습니다. 같은 카드가 나와도 사람마다 다르게 선택하고, 그 차이가 몇 년 뒤 자산의
      모양을 바꿉니다. 이 리포트를 읽고 “다음 판에서는 이렇게 해보자”는 한 가지가 남는다면 충분합니다.
    </Text>

    {/* 인용 카드 */}
    <View style={{ position: 'relative', marginTop: 18, marginBottom: 18 }}>
      <Tape width={46} color={C.emeraldSoft} rotate={4} style={{ top: -8, left: 26 }} />
      <View style={[S.cardWarm, { paddingVertical: 16 }]}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Image src={KIYOSAKI} style={{ width: 46, height: 60, borderRadius: 6, objectFit: 'cover' }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, color: C.inkSoft, lineHeight: 1.8, marginBottom: 6 }}>
              “부자는 자산을 매수하고, 가난한 사람은 부채를 사고, 중산층은 부채를 자산이라고 믿으며 산다.”
            </Text>
            <Text style={{ fontSize: 8.5, color: C.gold, fontWeight: 600 }}>— Robert T. Kiyosaki</Text>
            <Text style={{ fontSize: 7.5, color: C.faint, marginTop: 1 }}>
              「Rich Dad Poor Dad」 · 본 협회 한국·일본 공식 파트너
            </Text>
          </View>
        </View>
      </View>
    </View>

    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
      <View>
        <Text style={{ fontSize: 9, color: C.muted, marginBottom: 2 }}>이번 판의 기록을 정리하며</Text>
        <Text style={{ fontSize: 11.5, fontWeight: 600, color: C.ink }}>국제캐쉬플로우강사협회 코칭팀</Text>
      </View>
      <DSprout size={30} />
    </View>

    {/* 리포트 지도 */}
    <View style={{ marginTop: 18 }}>
      <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.terracotta, marginBottom: 6 }}>
        이 리포트의 지도
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {[
          ['한눈에 보기', '핵심 지표와 현재 위치'],
          ['생애 흐름', '다섯 구간으로 본 선택'],
          ['재무 페르소나', '나의 선택 습관'],
          ['코칭 노트', '다음 판을 위한 조언'],
        ].map(([t, d], i) => (
          <View
            key={i}
            style={{
              width: '48.6%',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: C.card,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: C.borderSoft,
              paddingVertical: 8,
              paddingHorizontal: 10,
              marginBottom: 6,
            }}
          >
            <Text style={{ fontFamily: 'Gaegu', fontSize: 12, color: C.gold }}>{String(i + 1).padStart(2, '0')}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink }}>{t}</Text>
              <Text style={{ fontSize: 7.5, color: C.muted }}>{d}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>

    <View style={[S.cardDashed, { marginTop: 18 }]}>
      <Text style={S.tiny}>
        * 이 리포트의 모든 수치는 저장된 게임 로그를 기준으로 계산되었습니다. 시뮬레이션의 한계 안에서
        읽어 주시고, 실제 재무 결정의 참고 자료로 활용해 주세요.
      </Text>
    </View>
  </PageFrame>
);

// ═════════════════════════════════════════════════════════════
// 3. 한눈에 보기
// ═════════════════════════════════════════════════════════════
const SummaryPage = ({ playerName, metrics, level, turns, pageNum, total }) => {
  const { totalAsset, monthlyCF, passiveIncome, expense, escaped } = metrics;
  const coverage = expense > 0 ? passiveIncome / expense : 0;

  const kpis = [
    { icon: <DCoin size={20} />, label: '총자산', value: fmtMoney(totalAsset), unit: '자산 + 현금', color: C.emerald, bg: C.emeraldSoft },
    { icon: <DPiggy size={20} />, label: '월 캐쉬플로우', value: fmtCF(monthlyCF), unit: '매달 남는 돈', color: monthlyCF >= 0 ? C.emerald : C.danger, bg: monthlyCF >= 0 ? C.emeraldSoft : C.terracottaSoft },
    { icon: <DSun size={20} />, label: '자산이 버는 돈', value: fmtMoney(passiveIncome), unit: '일하지 않아도 들어오는 돈', color: C.gold, bg: C.goldSoft },
    { icon: <DArrow size={20} />, label: '생활비 충당률', value: fmtPct(coverage), unit: '자산이 버는 돈 ÷ 나가는 돈', color: C.terracotta, bg: C.terracottaSoft },
  ];

  return (
    <PageFrame label="한눈에 보기" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="OVERVIEW" title="한눈에 보기" doodle={<DCompass size={26} />} />

      {/* KPI 2x2 */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {kpis.map((k, i) => (
          <View
            key={i}
            style={{
              width: '48.6%',
              backgroundColor: k.bg,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: C.border,
              paddingVertical: 15,
              paddingHorizontal: 14,
              marginBottom: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              {k.icon}
              <Text style={{ fontSize: 8.5, color: C.muted, letterSpacing: 0.3 }}>{k.label}</Text>
            </View>
            <Text style={{ fontSize: 20, fontWeight: 700, color: k.color, letterSpacing: -0.4, lineHeight: 1.3 }}>{k.value}</Text>
            <Text style={{ fontSize: 7.5, color: C.faint, marginTop: 7, lineHeight: 1.35 }}>{k.unit}</Text>
          </View>
        ))}
      </View>

      {/* 현재 위치 */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: C.card,
          borderRadius: 16,
          borderWidth: 1.2,
          borderColor: level.fill,
          paddingVertical: 12,
          paddingHorizontal: 14,
          marginTop: 2,
          marginBottom: 16,
        }}
      >
        <View style={{ alignItems: 'center', width: 54 }}>
          <Text style={{ fontSize: 22, fontWeight: 700, color: level.fill }}>L{level.idx + 1}</Text>
          <Text style={{ fontSize: 7, color: C.faint }}>LEVEL</Text>
        </View>
        <View style={{ width: 1, height: 34, backgroundColor: C.borderSoft }} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11.5, fontWeight: 700, color: C.ink }}>
            {level.ko} <Text style={{ fontSize: 9, color: C.muted, fontWeight: 400 }}>({level.en})</Text>
          </Text>
          <Text style={{ fontSize: 8.5, color: C.text, lineHeight: 1.55 }}>{level.desc}</Text>
        </View>
        <DFlag size={26} />
      </View>

      {/* 세 가지 장면 */}
      <Text style={{ fontFamily: 'Gaegu', fontSize: 11, color: C.terracotta, marginBottom: 8 }}>
        이번 판의 세 가지 장면
      </Text>

      {[
        {
          t: '어디서 출발했나',
          b: `총 ${turns}턴, 40년을 압축한 시간 동안 ${passiveIncome > 0 ? '자산이 버는 돈이라는 첫 물줄기를 만들었습니다' : '아직 자산이 버는 돈의 물줄기는 만들지 못했습니다'}. 출발점의 선택이 뒤의 속도를 정합니다.`,
        },
        {
          t: '무엇이 남았나',
          b: `마지막 턴 기준 월 캐쉬플로우는 ${fmtCF(monthlyCF)}입니다. ${monthlyCF > 0 ? '돈이 나를 위해 일하기 시작한 상태' : '아직 돈이 나가고 있는 상태'}로, 다음 판에서 가장 먼저 손댈 지점입니다.`,
        },
        {
          t: '탈출했나',
          b: escaped
            ? '쥐경주 탈출에 성공해 패스트트랙으로 넘어갔습니다. 이제 질문은 "얼마나 벌까"가 아니라 "무엇을 남길까"입니다.'
            : `자산이 버는 돈이 나가는 돈의 ${fmtPct(coverage)}를 덮고 있습니다. 100%에 닿는 순간이 이 게임의 결승선입니다.`,
        },
      ].map((x, i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            gap: 10,
            backgroundColor: C.card,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: C.borderSoft,
            paddingVertical: 10,
            paddingHorizontal: 12,
            marginBottom: 8,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: i === 0 ? C.emeraldSoft : i === 1 ? C.goldSoft : C.terracottaSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 8.5, fontWeight: 700, color: i === 0 ? C.emerald : i === 1 ? C.gold : C.terracotta }}>
              {String(i + 1).padStart(2, '0')}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10, fontWeight: 700, color: C.ink, marginBottom: 1 }}>{x.t}</Text>
            <Text style={{ fontSize: 9, color: C.text, lineHeight: 1.65 }}>{x.b}</Text>
          </View>
        </View>
      ))}

      {/* 한 문장 정리 */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: C.cardWarm,
          borderRadius: 14,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: C.goldLine,
          paddingVertical: 11,
          paddingHorizontal: 13,
          marginTop: 6,
        }}
      >
        <DStar size={18} />
        <Text style={{ flex: 1, fontSize: 9.2, color: C.inkSoft, lineHeight: 1.7 }}>
          {metrics.assetCount > 0
            ? `이번 판의 결론은 간단합니다. “첫 자산을 산 뒤에 멈추지 않았다”는 것. 그 한 걸음이 마지막까지 남은 자산 ${metrics.assetCount}개를 만들었습니다.`
            : '이번 판의 결론은 간단합니다. 아직 손에 남은 자산은 없지만, 다음 판에서 첫 자산 하나를 사는 순간 뒤의 흐름이 달라집니다.'}
        </Text>
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 4. 생애 단계별 흐름
// ═════════════════════════════════════════════════════════════
const LifeFlowPage = ({ playerName, phases, pageNum, total }) => (
  <PageFrame label="생애 단계별 흐름" pageNumber={pageNum} totalPages={total} playerName={playerName}>
    <SectionHead kicker="LIFE FLOW" title="생애 단계별 흐름" doodle={<DPathDots width={30} height={16} />} />

    <Text style={[S.bodySoft, { fontSize: 9.5, marginBottom: 10 }]}>
      한 판의 게임은 다섯 구간으로 나뉩니다. 각 구간에서 어떤 카드가 왔고 무엇을 남겼는지 한 줄로 정리했습니다.
    </Text>

    <View style={{ position: 'relative' }}>
      {/* 세로 점선 */}
      <View
        style={{
          position: 'absolute',
          left: 13,
          top: 10,
          bottom: 10,
          width: 1,
        }}
      >
        <View style={{ flex: 1, borderLeftWidth: 1.2, borderStyle: 'dashed', borderColor: C.dash }} />
      </View>

      {phases.map((p, i) => {
        const tint = [C.emeraldSoft, C.goldSoft, C.terracottaSoft, C.skySoft, C.emeraldSoft][i % 5];
        const accent = [C.emerald, C.gold, C.terracotta, C.sky, C.emerald][i % 5];
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 9, marginBottom: 7 }}>
            <View
              style={{
                width: 27,
                height: 27,
                borderRadius: 14,
                backgroundColor: C.card,
                borderWidth: 1.4,
                borderColor: accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: 700, color: accent }}>{i + 1}</Text>
            </View>

            <View style={{ flex: 1, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingVertical: 8, paddingHorizontal: 11 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 10, fontWeight: 700, color: C.ink, flex: 1 }}>{p.title}</Text>
                <Chip color={accent} bg={tint} border={C.borderSoft} style={{ paddingVertical: 1.5, paddingHorizontal: 6 }}>
                  {p.ageRange}
                </Chip>
              </View>
              <Text style={{ fontSize: 7.5, color: C.faint, marginBottom: 2 }}>{p.turnRange}</Text>
              <Text style={{ fontSize: 8.8, color: C.text, lineHeight: 1.5 }}>{p.headline}</Text>

              {p.events && p.events.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                  {p.events.slice(0, 2).map((ev, k) => (
                    <Chip key={k} color={C.muted} bg={C.paper} border={C.borderSoft} style={{ paddingVertical: 1.5, paddingHorizontal: 6 }}>
                      T{String(ev.turn).padStart(2, '0')} · {plainMd(String(ev.text)).slice(0, 20)}
                      {String(ev.text).length > 20 ? '…' : ''}
                    </Chip>
                  ))}
                </View>
              )}
            </View>
          </View>
        );
      })}
    </View>

    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
      <DArrow size={20} />
      <Text style={{ fontSize: 9, color: C.muted, flex: 1 }}>
        각 구간의 자세한 이야기는 뒤의 챕터에서 하나씩 펼쳐집니다.
      </Text>
    </View>
  </PageFrame>
);

// ═════════════════════════════════════════════════════════════
// 5. 6 Levels of Wealth — 단계 바
// ═════════════════════════════════════════════════════════════
const SixLevelsPage = ({ playerName, level, metrics, financialLevel, pageNum, total }) => {
  const coverage = metrics.expense > 0 ? metrics.passiveIncome / metrics.expense : 0;
  const guidance = financialLevel?.guidance || [];
  const kpi = financialLevel?.kpi;
  const cur = level.idx + 1;
  const tone = level.fill;

  return (
    <PageFrame label="부의 6계단" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="부의 6계단" title="지금 내 위치" doodle={<DCrown size={26} />} />

      <Text style={[S.bodySoft, { marginBottom: 3 }]}>
        생활비를 ‘자산이 벌어다 주는 돈’이 얼마나 덮는지로 나눈 여섯 칸입니다.
      </Text>
      <Text style={{ fontSize: 8, color: C.faint, marginBottom: 12 }}>
        위로 갈수록 자산이 더 많이 벌어다 줍니다 · 채운 칸은 지나온 계단, 테두리로 강조된 칸은 지금
      </Text>

      {/* 계단 — 아래가 1계단, 위가 6계단. 오른쪽으로 한 칸씩 올라간다 */}
      <View style={{ marginBottom: 12 }}>
        {[...LEVELS].reverse().map((lv) => {
          const n = lv.idx + 1;
          const isCurrent = n === cur;
          const isPast = n < cur;
          return (
            <View
              key={lv.idx}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                marginLeft: (n - 1) * 9,
                marginBottom: 4,
              }}
            >
              <Text
                style={{
                  width: 18, height: 18, borderRadius: 9, marginRight: 6,
                  paddingTop: 4, textAlign: 'center', lineHeight: 1,
                  fontSize: 7.5, fontWeight: 700,
                  color: isPast || isCurrent ? '#FFFFFF' : lv.fill,
                  backgroundColor: isPast || isCurrent ? lv.fill : '#FFFFFF',
                  borderWidth: 1.3,
                  borderColor: isPast || isCurrent ? lv.fill : lv.fill + '66',
                }}
              >
                {String(n)}
              </Text>

              <View
                style={{
                  flex: 1,
                  borderRadius: 9,
                  paddingVertical: isCurrent ? 7 : 5,
                  paddingHorizontal: 9,
                  backgroundColor: isCurrent ? lv.tint : isPast ? '#FFFFFF' : 'transparent',
                  borderWidth: isCurrent ? 1.8 : 1,
                  borderColor: isCurrent ? lv.fill : C.borderSoft,
                  borderStyle: isCurrent || isPast ? 'solid' : 'dashed',
                  opacity: isPast ? 0.74 : 1,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ fontSize: isCurrent ? 10.5 : 9, fontWeight: 700, color: isCurrent ? lv.fill : isPast ? C.muted : C.text }}>
                    {lv.easy}
                  </Text>
                  {isCurrent ? (
                    <Text style={{ marginLeft: 6, fontSize: 6.8, fontWeight: 700, lineHeight: 1.15, color: '#FFFFFF', backgroundColor: lv.fill, paddingVertical: 1.6, paddingHorizontal: 5, borderRadius: 4 }}>
                      지금 내 위치
                    </Text>
                  ) : (
                    <Text style={{ marginLeft: 5, fontSize: 6.5, color: C.faint }}>
                      {lv.ko}
                    </Text>
                  )}
                  {!isCurrent && n === cur + 1 && (
                    <Text style={{ marginLeft: 5, fontSize: 6.2, fontWeight: 700, lineHeight: 1.15, color: '#8C6412', backgroundColor: '#FBF1DC', borderWidth: 0.8, borderColor: '#C9A24B', borderRadius: 4, paddingVertical: 1.4, paddingHorizontal: 4 }}>
                      다음 목표
                    </Text>
                  )}
                </View>
                <Text style={{ fontSize: isCurrent ? 8.4 : 7.6, color: isCurrent ? C.inkSoft : C.muted, lineHeight: 1.45, marginTop: 1 }}>
                  {lv.plain}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {/* 지금 내 위치 */}
      <View
        style={{
          backgroundColor: level.tint,
          borderRadius: 14,
          borderWidth: 1.2,
          borderColor: tone,
          borderLeftWidth: 4,
          paddingVertical: 10,
          paddingHorizontal: 12,
          marginBottom: 9,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text style={{ fontSize: 8, fontWeight: 700, color: tone, letterSpacing: 0.4 }}>지금 내 위치</Text>
          <Text style={{ marginLeft: 6, fontSize: 12.5, fontWeight: 700, color: C.ink }}>
            {cur}계단 · {level.easy}
          </Text>
          <Text style={{ marginLeft: 6, fontSize: 7.5, color: C.muted }}>
            {level.ko}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', marginTop: 6 }}>
          {[
            { label: '자산이 버는 돈', value: `${fmtCF(metrics.passiveIncome)}/월`, color: tone },
            { label: '나가는 돈', value: `${fmtMoney(metrics.expense)}/월`, color: C.ink },
            { label: '생활비의', value: `${Math.round(coverage * 100)}%`, color: tone },
          ].map((m) => (
            <View
              key={m.label}
              style={{
                flex: 1, marginRight: 5, paddingVertical: 4, paddingHorizontal: 7,
                backgroundColor: '#FFFFFFAA', borderRadius: 6, borderWidth: 1, borderColor: C.borderSoft,
              }}
            >
              <Text style={{ fontSize: 6.5, color: C.muted }}>{m.label}</Text>
              <Text style={{ fontSize: 9.5, fontWeight: 700, color: m.color }}>{m.value}</Text>
            </View>
          ))}
        </View>

        <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink, lineHeight: 1.5, marginTop: 5 }}>
          {level.plain}
        </Text>
        {financialLevel?.status && financialLevel.status !== level.plain && (
          <Text style={{ fontSize: 8, color: C.muted, lineHeight: 1.55, marginTop: 2 }}>
            {financialLevel.status}
          </Text>
        )}
      </View>

      {/* 다음 칸으로 가는 한 가지 기준 */}
      <View
        style={{
          backgroundColor: '#FBF1DC',
          borderRadius: 14,
          borderWidth: 1.2,
          borderColor: '#E6CB91',
          paddingVertical: 10,
          paddingHorizontal: 12,
          marginBottom: 10,
        }}
      >
        <Text style={{ fontSize: 7.6, fontWeight: 700, color: '#8C6412', letterSpacing: 0.4 }}>
          다음 칸으로 가려면 — 이것 하나
        </Text>
        <Text style={{ fontSize: 12, fontWeight: 700, color: C.ink, lineHeight: 1.4, marginTop: 2 }}>
          {level.gate}
        </Text>
        {cur < 6 && (
          <Text style={{ fontSize: 7.6, color: '#8A6A2E', marginTop: 2 }}>
            지금: {kpi?.current || '이번 판 기록 기준'}
          </Text>
        )}
        {financialLevel?.nextStep && (
          <Text style={{ fontSize: 8, color: '#6E5A33', lineHeight: 1.55, marginTop: 4 }}>
            {String(financialLevel.nextStep).replace(/\*\*/g, '')}
          </Text>
        )}
      </View>

      {/* 이 계단에서 할 일 */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={[S.card, { flex: 1.4, paddingVertical: 9, paddingHorizontal: 11 }]}>
          <Text style={{ fontFamily: 'Gaegu', fontSize: 9.5, color: C.emerald, marginBottom: 4 }}>
            이 계단에서 할 일
          </Text>
          {(guidance.length > 0 ? guidance.slice(0, 3) : [level.plain]).map((g, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 4, marginBottom: 2 }}>
              <Text style={{ fontSize: 7.5, color: C.emerald }}>·</Text>
              <Text style={{ flex: 1, fontSize: 8, color: C.text, lineHeight: 1.55 }}>
                {String(g).replace(/\*\*/g, '')}
              </Text>
            </View>
          ))}
        </View>

        <View style={[S.card, { flex: 1, paddingVertical: 9, paddingHorizontal: 11 }]}>
          <Text style={{ fontFamily: 'Gaegu', fontSize: 9.5, color: C.gold, marginBottom: 4 }}>
            다음 관문
          </Text>
          <Text style={{ fontSize: 8.2, color: C.text, lineHeight: 1.55 }}>
            {cur >= 6 ? level.gate : (kpi?.target || level.gate)}
          </Text>
        </View>
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 6. 챕터 (구간별)
// ═════════════════════════════════════════════════════════════
const ChapterPage = ({ phase, playerName, sectionNum, pageNum, total }) => (
  <PageFrame label={`PHASE ${phase.num}`} pageNumber={pageNum} totalPages={total} playerName={playerName}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 19, fontWeight: 700, color: C.ink, letterSpacing: -0.3 }}>{phase.title}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Chip color={C.emerald} bg={C.emeraldSoft} border={C.emeraldLine}>{phase.ageRange}</Chip>
        <Text style={{ fontSize: 7.5, color: C.faint, marginTop: 3 }}>{phase.turnRange}</Text>
      </View>
    </View>
    <View style={{ height: 3, width: 40, borderRadius: 2, backgroundColor: C.goldLine, marginBottom: 14 }} />

    <Text style={{ fontSize: 12, fontWeight: 600, color: C.emerald, lineHeight: 1.6, marginBottom: 12 }}>
      {phase.headline}
    </Text>

    {phase.epigraph && (
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          backgroundColor: C.cardWarm,
          borderRadius: 12,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: C.goldLine,
          paddingVertical: 10,
          paddingHorizontal: 12,
          marginBottom: 14,
        }}
      >
        <DStar size={16} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 9.5, color: C.inkSoft, lineHeight: 1.7 }}>“{phase.epigraph.quote}”</Text>
          <Text style={{ fontSize: 8, color: C.gold, marginTop: 2 }}>— {phase.epigraph.source}</Text>
        </View>
      </View>
    )}

    <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.terracotta, marginBottom: 4 }}>구간 이야기</Text>
    <Text style={[S.body, { marginBottom: 14 }]}>{plainMd(phase.narrative)}</Text>

    {phase.events && phase.events.length > 0 && (
      <View style={{ marginBottom: 12 }}>
        <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.terracotta, marginBottom: 6 }}>
          이 구간의 주요 결정
        </Text>
        {phase.events.map((ev, i) => (
          <View
            key={i}
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 8,
              backgroundColor: C.card,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: C.borderSoft,
              paddingVertical: 7,
              paddingHorizontal: 10,
              marginBottom: 5,
            }}
          >
            <Chip color={C.emerald} bg={C.emeraldSoft} border={C.emeraldLine}>
              T{String(ev.turn).padStart(2, '0')}
            </Chip>
            <Text style={{ flex: 1, fontSize: 9, color: C.text, lineHeight: 1.6 }}>{plainMd(ev.text)}</Text>
          </View>
        ))}
      </View>
    )}

    {phase.insight && (
      <View
        style={{
          backgroundColor: C.emeraldSoft,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: C.emeraldLine,
          paddingVertical: 11,
          paddingHorizontal: 13,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 }}>
          <DSprout size={18} />
          <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.emerald }}>구간 통찰</Text>
        </View>
        <Text style={{ fontSize: 9.2, color: C.inkSoft, lineHeight: 1.75 }}>{plainMd(phase.insight)}</Text>
      </View>
    )}

    {/* 구간 메모 — 남는 여백을 손글씨 메모로 채운다 */}
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: C.borderSoft,
        borderStyle: 'dashed',
      }}
    >
      <DStar size={18} />
      <Text style={{ flex: 1, fontFamily: 'Gaegu', fontSize: 12, color: C.text, lineHeight: 1.5 }}>
        한 줄 메모 — 이 구간에서 '그때 그 선택'을 다시 한다면?
      </Text>
      <DPathDots width={70} height={14} />
    </View>
  </PageFrame>
);

// ═════════════════════════════════════════════════════════════
// 7. 페르소나 (2페이지 — 진단 / 해석)
// ═════════════════════════════════════════════════════════════
const renderRich = (text, size = 9.4) => {
  if (!text) return null;
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <Text key={i} style={{ fontSize: size, fontWeight: 700, color: C.ink }}>{part.slice(2, -2)}</Text>
      ) : (
        <Text key={i} style={{ fontSize: size, color: C.text }}>{part}</Text>
      )
    );
};

const clipText = (text, max = 600) => {
  const t = String(text || '').replace(/\*\*/g, '').trim();
  if (t.length <= max) return t;
  // 문장이 끊기는 지점에서 자른다 (마지막 마침표/다./요. 기준)
  const slice = t.slice(0, max);
  const lastStop = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('다.'),
    slice.lastIndexOf('요.'),
    slice.lastIndexOf('\n')
  );
  const cut = lastStop > max * 0.55 ? slice.slice(0, lastStop + 1) : slice;
  return `${cut.trim()}…`;
};

const PersonaEmptyPage = ({ playerName, pageNum, total }) => (
  <PageFrame label="재무 페르소나" pageNumber={pageNum} totalPages={total} playerName={playerName}>
    <SectionHead kicker="PERSONA" title="당신의 재무 페르소나" doodle={<DCompass size={26} />} />
    <View style={S.cardDashed}>
      <Text style={S.bodySoft}>
        아직 페르소나를 진단할 만큼의 데이터가 모이지 않았습니다. 게임을 끝까지 진행한 뒤 다시 디브리핑을 열면
        조금 더 정확한 진단을 받을 수 있습니다.
      </Text>
    </View>
  </PageFrame>
);

const PersonaPage = ({ playerName, persona, pageNum, total }) => {
  const { personaInfo, evidence = [], diagnosis } = persona;
  const { name, nameEn, classification, isWarning, isSpecial } = personaInfo;
  // 13종(기본 8 + 경고 4 + 스페셜 기업가) 모두 캐릭터 삽화를 이름 카드 오른쪽에 넣는다.
  const avatar = getPersonaCardImage(personaInfo);
  const label = isWarning
    ? '재무 페르소나 1/2 · 주의 신호'
    : isSpecial
      ? '재무 페르소나 1/2 · 스페셜'
      : '재무 페르소나 1/2';

  return (
    <PageFrame label={label} pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="PERSONA" title="당신의 재무 페르소나" doodle={isWarning ? <DWarning size={26} /> : <DCompass size={26} />} />

      {/* 이름 카드 */}
      <View style={{ position: 'relative', marginBottom: 12 }}>
        <Tape width={52} color={C.terracottaSoft} rotate={-4} style={{ top: -8, left: 30 }} />
        <View
          style={{
            backgroundColor: C.card,
            borderRadius: 18,
            borderWidth: 1.4,
            borderColor: C.terracottaLine,
            paddingVertical: 12,
            paddingHorizontal: 16,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 7.5, color: C.faint, letterSpacing: 1.2, marginBottom: 2 }}>
              {String(nameEn || '').toUpperCase()}
            </Text>
            <Text style={{ fontSize: 22, fontWeight: 700, color: C.ink, letterSpacing: -0.4 }}>{name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5 }}>
              <Chip color={C.terracotta} bg={C.terracottaSoft} border={C.terracottaLine}>
                {classification}
              </Chip>
              {isWarning && (
                <Chip color={C.danger} bg={C.terracottaSoft} border={C.terracottaLine}>
                  주의 신호
                </Chip>
              )}
              {isSpecial && (
                <Chip color={C.gold} bg={C.cardWarm} border={C.goldLine}>
                  스페셜
                </Chip>
              )}
              {isWarning ? (
                <DWarning size={18} />
              ) : (
                <DCrown size={18} color={C.goldLine} accent={C.terracottaLine} />
              )}
            </View>
          </View>
          {avatar ? (
            <Image
              src={avatar}
              style={{
                width: 64,
                height: 64,
                borderRadius: 14,
                borderWidth: 1.2,
                borderColor: C.terracottaLine,
              }}
            />
          ) : null}
        </View>
      </View>

      {/* 진단 근거 */}
      {evidence.length > 0 && (
        <View style={[S.card, { backgroundColor: C.cardWarm, marginBottom: 10, paddingVertical: 11 }]}>
          <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.gold, marginBottom: 5 }}>
            진단 근거 · 게임 데이터에서
          </Text>
          {evidence.slice(0, 6).map((e, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 6, marginBottom: 2 }}>
              <Text style={{ fontSize: 8, color: C.gold }}>•</Text>
              <Text style={{ flex: 1, fontSize: 8.8, color: C.text, lineHeight: 1.55 }}>{String(e).replace(/\*\*/g, '')}</Text>
            </View>
          ))}
        </View>
      )}

      {/* 진단 */}
      <View
        style={{
          borderRadius: 14,
          borderWidth: 1,
          borderColor: C.borderSoft,
          borderLeftWidth: 3,
          borderLeftColor: C.emerald,
          backgroundColor: C.card,
          paddingVertical: 11,
          paddingHorizontal: 13,
        }}
      >
        <Text style={{ fontSize: 10, fontWeight: 700, color: C.emerald, marginBottom: 3 }}>이렇게 보였어요</Text>
        <Text>{renderRich(clipText(diagnosis, 720), 9.2)}</Text>
      </View>

      <Text style={[S.tiny, { marginTop: 8 }]}>
        * 페르소나는 절대적 평가가 아니라 지금의 위치를 비추는 거울입니다. 다음 페이지에서 이 페르소나를
        어떻게 쓰면 좋을지 이어집니다.
      </Text>
    </PageFrame>
  );
};

const PersonaInsightPage = ({ playerName, persona, pageNum, total }) => {
  const { meaning, nextStep } = persona;

  return (
    <PageFrame label="재무 페르소나 2/2" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="PERSONA" title="그래서, 어떻게 쓸까" doodle={<DSprout size={26} />} />

      {meaning && (
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.borderSoft,
            borderLeftWidth: 3,
            borderLeftColor: C.terracotta,
            backgroundColor: C.card,
            paddingVertical: 11,
            paddingHorizontal: 13,
            marginBottom: 10,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: 700, color: C.terracotta, marginBottom: 3 }}>이 페르소나의 의미</Text>
          <Text>{renderRich(clipText(meaning, 640), 9.2)}</Text>
        </View>
      )}

      {nextStep && (
        <View
          style={{
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.borderSoft,
            borderLeftWidth: 3,
            borderLeftColor: C.gold,
            backgroundColor: C.card,
            paddingVertical: 11,
            paddingHorizontal: 13,
          }}
        >
          <Text style={{ fontSize: 10, fontWeight: 700, color: C.gold, marginBottom: 3 }}>다음 판에서 시도해 볼 것</Text>
          <Text>{renderRich(clipText(nextStep, 900), 9.2)}</Text>
        </View>
      )}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: C.emeraldSoft,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: C.emeraldLine,
          paddingVertical: 11,
          paddingHorizontal: 13,
          marginTop: 14,
        }}
      >
        <DSprout size={22} />
        <Text style={{ flex: 1, fontSize: 9, color: C.inkSoft, lineHeight: 1.7 }}>
          이 진단은 “당신은 이런 사람이다”가 아니라 “이번 판에서 당신은 이렇게 움직였다”는 기록입니다.
          다음 판에서 한 가지만 바꿔도 페르소나는 달라집니다.
        </Text>
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 8. 시나리오 비교
// ═════════════════════════════════════════════════════════════
const ScenarioPage = ({ playerName, comparison, turns, sectionNum, pageNum, total }) => {
  const best = comparison?.best || [];
  const actual = comparison?.actual || [];
  const worst = comparison?.worst || [];
  const maxVal = Math.max(...best, ...actual, ...worst, 1);
  const W = 480;
  const H = 210;
  // 좌측 금액 눈금이 `$1,200,000`처럼 길어지므로 축 여백을 넓게 둔다 (축약 표기 제거)
  const padX = 62;
  const padY = 26;
  const len = Math.max(actual.length - 1, 1);
  const xStep = (W - padX * 2) / len;
  const toY = (v) => H - padY - (v / maxVal) * (H - padY * 2);
  const toX = (i) => padX + i * xStep;
  const pts = (arr) => arr.map((v, i) => `${toX(i)},${toY(v)}`).join(' ');
  const grid = [0, 0.25, 0.5, 0.75, 1];
  const lastBest = best[best.length - 1] || 0;
  const lastActual = actual[actual.length - 1] || 0;
  const lastWorst = worst[worst.length - 1] || 0;

  return (
    <PageFrame label="시나리오 비교" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="WHAT IF" title="같은 카드, 다른 선택" doodle={<DDice size={26} />} />

      <Text style={[S.bodySoft, { marginBottom: 12 }]}>
        같은 순서로 카드가 왔다고 가정하고, 매수 기회를 모두 잡았을 때(최선)와 모두 흘려보냈을 때(최악)를
        내 실제 흐름(실제)과 겹쳐 그렸습니다. 선 하나하나가 선택의 값입니다.
      </Text>

      <View style={[S.card, { paddingVertical: 10, paddingHorizontal: 10, marginBottom: 12 }]}>
        <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height={230}>
          {/* 점선 그리드 */}
          {grid.map((g, i) => (
            <Line
              key={i}
              x1={padX}
              y1={H - padY - g * (H - padY * 2)}
              x2={W - padX}
              y2={H - padY - g * (H - padY * 2)}
              stroke={C.borderSoft}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
          ))}
          <Line x1={padX} y1={H - padY} x2={W - padX} y2={H - padY} stroke={C.dash} strokeWidth={1} />
          <Line x1={padX} y1={padY - 6} x2={padX} y2={H - padY} stroke={C.dash} strokeWidth={1} />

          <Polyline points={pts(worst)} fill="none" stroke={C.terracotta} strokeWidth={1.8} strokeDasharray="5 3" strokeLinecap="round" />
          <Polyline points={pts(best)} fill="none" stroke={C.gold} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          <Polyline points={pts(actual)} fill="none" stroke={C.emerald} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />

          {actual.length > 0 && (
            <Circle cx={toX(actual.length - 1)} cy={toY(lastActual)} r={4} fill={C.emerald} stroke={C.card} strokeWidth={2} />
          )}

          <Text x={padX} y={H - padY + 12} style={{ fontSize: 7.5, fill: C.faint }}>T-01</Text>
          <Text x={W - padX} y={H - padY + 12} style={{ fontSize: 7.5, fill: C.faint }} textAnchor="end">
            T-{String(turns || actual.length || 0).padStart(2, '0')}
          </Text>
          <Text x={padX - 5} y={padY} style={{ fontSize: 7.5, fill: C.faint }} textAnchor="end">{fmtMoney(maxVal)}</Text>
          <Text x={padX - 5} y={H - padY} style={{ fontSize: 7.5, fill: C.faint }} textAnchor="end">$0</Text>
        </Svg>

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 4 }}>
          {[
            { c: C.emerald, t: `실제 ${fmtMoney(lastActual)}` },
            { c: C.gold, t: `최선 ${fmtMoney(lastBest)}` },
            { c: C.terracotta, t: `최악 ${fmtMoney(lastWorst)}` },
          ].map((l, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 12, height: 2.4, borderRadius: 2, backgroundColor: l.c }} />
              <Text style={{ fontSize: 8, color: C.text }}>{l.t}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* 차이 박스 */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View
          style={{
            flex: 1,
            backgroundColor: C.emeraldSoft,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.emeraldLine,
            paddingVertical: 10,
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ fontSize: 8.5, color: C.muted, marginBottom: 2 }}>최선과의 차이</Text>
          <Text style={{ fontSize: 15, fontWeight: 700, color: C.emerald }}>
            {fmtMoney(Math.max(0, lastBest - lastActual))}
          </Text>
          <Text style={{ fontSize: 7.5, color: C.text }}>같은 카드로 더 만들 수 있었던 자산</Text>
        </View>

        <View
          style={{
            flex: 1,
            backgroundColor: C.terracottaSoft,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.terracottaLine,
            paddingVertical: 10,
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ fontSize: 8.5, color: C.muted, marginBottom: 2 }}>최악과의 차이</Text>
          <Text style={{ fontSize: 15, fontWeight: 700, color: C.terracotta }}>
            {fmtMoney(Math.max(0, lastActual - lastWorst))}
          </Text>
          <Text style={{ fontSize: 7.5, color: C.text }}>흘려보내지 않아서 지킨 자산</Text>
        </View>
      </View>

      {/* 선택이 갈린 지점 — 턴별 증가분의 차이가 큰 순서 */}
      {(() => {
        const n = Math.min(best.length, actual.length);
        const marginal = [];
        for (let i = 1; i < n; i++) {
          const gapDelta = (best[i] - best[i - 1]) - (actual[i] - actual[i - 1]);
          if (gapDelta > 0) marginal.push({ turn: i + 1, gapDelta });
        }
        const top = marginal.sort((a, b) => b.gapDelta - a.gapDelta).slice(0, 3);
        if (top.length === 0) return null;
        return (
          <View style={{ marginTop: 12 }}>
            <Text style={{ fontFamily: 'Gaegu', fontSize: 10.5, color: C.terracotta, marginBottom: 5 }}>
              기회가 컸던 지점 — 최선과 실제가 가장 크게 벌어진 턴
            </Text>
            {top.map((g, k) => (
              <View
                key={k}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: C.card,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: C.borderSoft,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  marginBottom: 4,
                }}
              >
                <Chip color={C.gold} bg={C.goldSoft} border={C.goldLine}>
                  T{String(g.turn).padStart(2, '0')}
                </Chip>
                <Text style={{ flex: 1, fontSize: 8.8, color: C.text }}>
                  이 턴의 선택 차이
                </Text>
                <Text style={{ fontSize: 9.5, fontWeight: 700, color: C.gold }}>{fmtMoney(g.gapDelta)}</Text>
              </View>
            ))}
          </View>
        );
      })()}

      <View style={[S.cardDashed, { marginTop: 10 }]}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <DStar size={16} />
          <Text style={{ flex: 1, fontSize: 8.8, color: C.text, lineHeight: 1.7 }}>
            “복리는 세상 8번째 불가사의다. 아는 사람은 벌고, 모르는 사람은 치른다.” — 이 곡선의 기울기는
            결국 시간을 얼마나 내 편으로 만들었는지의 기록입니다.
          </Text>
        </View>
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 9. AI 코칭 (총평)
// ═════════════════════════════════════════════════════════════
const CoachingPage = ({ playerName, blocks, part, partCount, label, pageNum, total }) => (
  <PageFrame
    label={partCount > 1 ? `AI 코칭 ${part}/${partCount}` : 'AI 코칭'}
    pageNumber={pageNum}
    totalPages={total}
    playerName={playerName}
  >
    {part === 1 && (
      <>
        <SectionHead kicker="COACHING NOTE" title="코치의 한마디" doodle={<DBook size={26} />} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 }}>
          <Chip color={C.terracotta} bg={C.terracottaSoft} border={C.terracottaLine}>{label || 'AI 코칭 리포트'}</Chip>
          <Text style={{ fontSize: 8, color: C.faint }}>게임 로그를 읽고 쓴 코칭 노트</Text>
        </View>
      </>
    )}

    {blocks.map((b, i) => {
      if (b.type === 'h1' || b.type === 'h2') {
        return (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: i === 0 ? 0 : 8, marginBottom: 4 }}>
            <View style={{ width: 4, height: 12, borderRadius: 2, backgroundColor: C.goldLine }} />
            <Text style={{ fontSize: 11.5, fontWeight: 700, color: C.ink }}>{b.text}</Text>
          </View>
        );
      }
      if (b.type === 'quote') {
        return (
          <View
            key={i}
            style={{
              backgroundColor: C.cardWarm,
              borderRadius: 10,
              borderLeftWidth: 2.5,
              borderLeftColor: C.goldLine,
              paddingVertical: 7,
              paddingHorizontal: 10,
              marginBottom: 5,
            }}
          >
            <Text style={{ fontSize: 9, color: C.text, lineHeight: 1.7 }}>{b.text}</Text>
          </View>
        );
      }
      if (b.type === 'bullet') {
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 5, marginBottom: 3, paddingLeft: 2 }}>
            <Text style={{ fontSize: 8.5, color: C.emerald }}>•</Text>
            <Text style={{ flex: 1, fontSize: 9.3, color: C.inkSoft, lineHeight: 1.75 }}>{b.text}</Text>
          </View>
        );
      }
      return (
        <Text key={i} style={{ fontSize: 9.5, color: C.inkSoft, lineHeight: 1.85, marginBottom: 7 }}>
          {b.text}
        </Text>
      );
    })}

    {part === partCount && (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          marginTop: 18,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: C.borderSoft,
          borderStyle: 'dashed',
        }}
      >
        <View>
          <Text style={{ fontSize: 8, color: C.muted, marginBottom: 1 }}>이번 판의 기록을 함께 읽으며</Text>
          <Text style={{ fontSize: 10.5, fontWeight: 600, color: C.ink }}>국제캐쉬플로우강사협회 코칭팀</Text>
        </View>
        <DSprout size={28} />
      </View>
    )}
  </PageFrame>
);

// ═════════════════════════════════════════════════════════════
// 10. 세 가지 원칙
// ═════════════════════════════════════════════════════════════
const PrinciplesPage = ({ playerName, sectionNum, pageNum, total }) => {
  const principles = [
    {
      n: '1',
      title: '기준점을 내 안에 두기',
      en: 'Internal Standards',
      body: '성공의 기준을 시장 지수나 옆 사람의 수익률이 아니라 “어제의 나보다 얼마나 탄탄해졌는가”에 둡니다. 기준이 흔들리면 좋은 선택도 흔들립니다.',
      color: C.emerald,
      tint: C.emeraldSoft,
      icon: <DCompass size={26} />,
    },
    {
      n: '2',
      title: '시간의 주권 되찾기',
      en: 'Sovereignty over Time',
      body: '경제적 자유의 본질은 하기 싫은 일을 하지 않아도 되는 상태입니다. 통제할 수 있는 것 — 지출, 습관, 배움 — 에 먼저 집중합니다.',
      color: C.terracotta,
      tint: C.terracottaSoft,
      icon: <DSun size={26} color={C.terracotta} />,
    },
    {
      n: '3',
      title: '자산보다 시스템',
      en: 'System over Asset',
      body: '보험·비상금·자동 저축 같은 재무 시스템이 단단하면 하락장에서도 버틸 여유가 생깁니다. 자산은 하나지만 시스템은 다시 세울 수 있습니다.',
      color: C.gold,
      tint: C.goldSoft,
      icon: <DPiggy size={26} />,
    },
  ];

  return (
    <PageFrame label="세 가지 원칙" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="PRINCIPLES" title="시장에 흔들리지 않는 세 가지" doodle={<DStar size={24} />} />

      <Text style={[S.bodySoft, { marginBottom: 12 }]}>
        어느 단계에 있든 똑같이 적용되는 원칙입니다. 게임이 끝난 뒤 실제 돈을 다룰 때 꺼내 볼 기준이기도 합니다.
      </Text>

      {principles.map((p, i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            gap: 12,
            backgroundColor: C.card,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: C.border,
            borderLeftWidth: 4,
            borderLeftColor: p.color,
            paddingVertical: 12,
            paddingHorizontal: 14,
            marginBottom: 10,
          }}
        >
          {p.icon}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 7.5, color: C.faint, letterSpacing: 1 }}>PRINCIPLE {p.n} · {p.en.toUpperCase()}</Text>
            <Text style={{ fontSize: 12, fontWeight: 700, color: p.color, marginBottom: 3 }}>{p.title}</Text>
            <Text style={{ fontSize: 9.2, color: C.text, lineHeight: 1.75 }}>{p.body}</Text>
          </View>
        </View>
      ))}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          backgroundColor: C.cardWarm,
          borderRadius: 14,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: C.goldLine,
          paddingVertical: 12,
          paddingHorizontal: 14,
          marginTop: 6,
        }}
      >
        <DStar size={20} />
        <Text style={{ flex: 1, fontSize: 9, color: C.inkSoft, lineHeight: 1.7 }}>
          세 가지 모두 “돈이 아니라 나를 바꾸는 일”입니다. 자산은 시장이 흔들면 값이 바뀌지만,
          기준과 시스템은 한 번 세우면 내 편으로 남습니다.
        </Text>
      </View>

      <View style={{ alignItems: 'center', marginTop: 14 }}>
        <DPathDots width={180} height={18} />
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 11. 자기 진단 노트
// ═════════════════════════════════════════════════════════════
const WorkbookPage = ({ playerName, pageNum, total }) => {
  const questions = [
    '이번 판에서 가장 아까웠던 선택 하나와, 그때 망설인 이유는 무엇이었나요?',
    '지금 내 통장에서 새고 있는 돈(구독·습관·충동지출)을 한 가지 꼽는다면?',
    '다음 12개월 안에 실제로 해볼 수 있는 재무 행동 한 가지는 무엇인가요?',
  ];

  return (
    <PageFrame label="자기 진단 노트" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="WORKBOOK" title="내 손으로 적어보기" doodle={<DPiggy size={26} />} />

      <Text style={[S.bodySoft, { marginBottom: 14 }]}>
        읽기만 하면 남지 않습니다. 아래 세 문항에 짧게라도 적어 두면 다음 판이 달라집니다.
      </Text>

      {questions.map((q, i) => (
        <View key={i} style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
            <Text style={{ fontFamily: 'Gaegu', fontSize: 12, color: C.terracotta, width: 26 }}>
              Q{i + 1}
            </Text>
            <Text style={{ flex: 1, fontSize: 10, fontWeight: 600, color: C.ink, lineHeight: 1.6 }}>{q}</Text>
          </View>
          {[0, 1, 2].map((k) => (
            <View
              key={k}
              style={{
                marginLeft: 34,
                height: 24,
                borderBottomWidth: 0.9,
                borderBottomColor: C.dash,
                borderStyle: 'dashed',
              }}
            />
          ))}
        </View>
      ))}

      {/* 다음 판에 지킬 규칙 */}
      <View
        style={{
          backgroundColor: C.cardWarm,
          borderRadius: 14,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: C.goldLine,
          paddingVertical: 12,
          paddingHorizontal: 14,
          marginBottom: 12,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <DFlag size={18} />
          <Text style={{ fontFamily: 'Gaegu', fontSize: 11, color: C.gold }}>다음 판에 지킬 규칙 한 줄</Text>
        </View>
        {[0, 1].map((k) => (
          <View
            key={k}
            style={{
              height: 24,
              borderBottomWidth: 0.9,
              borderBottomColor: C.dash,
              borderStyle: 'dashed',
            }}
          />
        ))}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <DSprout size={24} />
        <Text style={{ fontSize: 8.8, color: C.muted, flex: 1 }}>
          적은 답은 모임에서 나눌수록 또렷해집니다. 다음 모임에 이 노트를 들고 오세요.
        </Text>
      </View>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 12. 마무리 · 다음 초대
// ═════════════════════════════════════════════════════════════
const ClosingPage = ({ playerName, qrCoaching, qrNextGame, pageNum, total }) => {
  const actions = [
    { n: '1', t: '다른 직업으로 한 판 더', b: '같은 사람이 다른 직업을 만나면 전혀 다른 선택을 합니다. 패턴이 보입니다.' },
    { n: '2', t: '실제 비율 계산해 보기', b: '이번 달 자산이 버는 돈 ÷ 나가는 돈을 직접 계산해 부의 6계단 중 어디인지 표시해 보세요.' },
    { n: '3', t: '모임에서 함께 복기하기', b: '같은 판을 한 사람들과 나누면 혼자서는 보이지 않던 선택이 보입니다.' },
  ];

  return (
    <PageFrame label="다음 초대" pageNumber={pageNum} totalPages={total} playerName={playerName}>
      <SectionHead kicker="NEXT STEP" title="그래서, 다음에" doodle={<DFlag size={26} />} />

      <Text style={[S.bodySoft, { marginBottom: 12 }]}>
        이 리포트는 결론이 아니라 출발점입니다. 한 판의 기록이 다음 판의 기준이 될 때 게임은 비로소 내 것이 됩니다.
      </Text>

      {actions.map((a, i) => (
        <View
          key={i}
          style={{
            flexDirection: 'row',
            gap: 10,
            alignItems: 'flex-start',
            backgroundColor: C.card,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: C.border,
            paddingVertical: 10,
            paddingHorizontal: 12,
            marginBottom: 8,
          }}
        >
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              backgroundColor: [C.emeraldSoft, C.goldSoft, C.terracottaSoft][i],
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: 700, color: [C.emerald, C.gold, C.terracotta][i] }}>{a.n}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, fontWeight: 700, color: C.ink, marginBottom: 1 }}>{a.t}</Text>
            <Text style={{ fontSize: 9, color: C.text, lineHeight: 1.65 }}>{a.b}</Text>
          </View>
        </View>
      ))}

      {/* QR + 브랜드 */}
      <View
        style={{
          marginTop: 12,
          backgroundColor: C.cardWarm,
          borderRadius: 16,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: C.goldLine,
          paddingVertical: 12,
          paddingHorizontal: 14,
        }}
      >
        <Text style={{ fontFamily: 'Gaegu', fontSize: 11, color: C.gold, marginBottom: 8 }}>
          다음 판, 여기서 이어서
        </Text>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[
            { qr: qrCoaching, label: '코칭 신청', sub: '1:1 코칭' },
            { qr: qrNextGame, label: '다시 플레이', sub: 'cashflow-coach' },
          ].map((x, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: C.card,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: C.borderSoft,
                paddingVertical: 8,
                paddingHorizontal: 10,
              }}
            >
              {x.qr ? (
                <Image src={x.qr} style={{ width: 46, height: 46 }} />
              ) : (
                <View style={{ width: 46, height: 46, borderRadius: 8, backgroundColor: C.paperDeep }} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 9, fontWeight: 700, color: C.ink }}>{x.label}</Text>
                <Text style={{ fontSize: 7.5, color: C.muted }}>{x.sub}</Text>
              </View>
            </View>
          ))}
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 10,
            paddingTop: 8,
            borderTopWidth: 0.8,
            borderTopColor: C.borderSoft,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Image src={LOGO_ASSOCIATION} style={{ width: 18, height: 18, borderRadius: 9 }} />
            <View>
              <Text style={{ fontSize: 8.5, fontWeight: 600, color: C.ink }}>국제캐쉬플로우강사협회</Text>
              <Text style={{ fontSize: 6.5, color: C.faint }}>CASHFLOW INSTRUCTOR ASSOCIATION</Text>
            </View>
          </View>
          <Image src={LOGO_CLUBS_KOREA} style={{ width: 46, height: 30, objectFit: 'contain' }} />
        </View>
      </View>

      <View style={{ alignItems: 'center', marginTop: 16 }}>
        <DWave width={170} height={10} color={C.goldLine} />
        <Text style={{ fontFamily: 'Gaegu', fontSize: 15, color: '#B85E43', marginTop: 6 }}>
          오늘의 한 판이 내일의 기준이 되기를.
        </Text>
        <Text style={{ fontSize: 8, color: C.faint, marginTop: 2 }}>
          캐쉬플로우 · 국제캐쉬플로우강사협회
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        {[
          { d: <DSprout size={24} />, t: '기록' },
          { d: <DCompass size={24} />, t: '방향' },
          { d: <DPiggy size={24} />, t: '현금흐름' },
          { d: <DCrown size={24} />, t: '자유' },
        ].map((x, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              alignItems: 'center',
              backgroundColor: C.card,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: C.borderSoft,
              paddingVertical: 8,
            }}
          >
            <View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>{x.d}</View>
            <Text style={{ fontFamily: 'Gaegu', fontSize: 9.5, color: C.muted, marginTop: 3 }}>{x.t}</Text>
          </View>
        ))}
      </View>

      <Text style={{ fontSize: 7.5, color: C.faint, textAlign: 'center', marginTop: 10, lineHeight: 1.6 }}>
        이 리포트는 저장된 게임 로그를 바탕으로 자동 생성되었습니다. 다시 보고 싶다면 앱의 내 이력에서
        언제든 열어볼 수 있습니다.
      </Text>
    </PageFrame>
  );
};

// ═════════════════════════════════════════════════════════════
// 메인 Document
// ═════════════════════════════════════════════════════════════
// 예전에 저장된 로그·카드 문구에 `$5K` 같은 축약이 남아 있어도 PDF에는 전체 금액으로 나가게 한다
const deepExpandMoney = (value) => {
  if (typeof value === 'string') return expandMoneyAbbreviations(value);
  if (Array.isArray(value)) return value.map(deepExpandMoney);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepExpandMoney(v);
    return out;
  }
  return value;
};

export const StorybookDocument = ({ data: rawData, qrCoaching, qrNextGame }) => {
  const data = deepExpandMoney(rawData);
  const {
    playerName = '플레이어',
    job = '직업',
    turnCount = 20,
    date = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }),
    metrics = { totalAsset: 0, monthlyCF: 0, passiveIncome: 0, expense: 3000, escaped: false },
    phases = [],
    comparison = { best: [], actual: [], worst: [] },
    persona = null,
    coaching = null,
    financialLevel = null,
  } = data || {};

  const levelIdx = data?.financialLevel?.level
    ? Math.max(1, Math.min(6, Number(data.financialLevel.level))) - 1
    : diagnoseLevelIndex(metrics);
  const level = LEVELS[levelIdx];

  const reportNo = `CF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(Math.floor(Math.random() * 9000) + 1000)}`;

  const coachingBlocks = toCoachingBlocks(coaching?.text || '');
  const coachingPages = coachingBlocks.length > 0 ? paginateBlocks(coachingBlocks) : [];

  // 페이지 계산
  const fixedBefore = 3;                       // 표지 + 인사말 + 요약
  const lifeFlow = 1;
  const chapterCount = phases.length;
  const personaPages = persona && persona.personaInfo ? 2 : 1;
  const fixedAfter = personaPages + 4;         // 페르소나 + 시나리오 + 원칙 + 노트 + 마무리
  const levelPages = 1;                        // 부의 6계단
  const totalPages = fixedBefore + lifeFlow + levelPages + chapterCount + coachingPages.length + fixedAfter;

  let pn = 0;
  const next = () => ++pn;

  return (
    <Document
      title={`${playerName}_캐쉬플로우_디브리핑`}
      author="국제캐쉬플로우강사협회"
      subject="캐쉬플로우 시뮬레이션 디브리핑 리포트"
      creator="cashflow-coach"
    >
      <CoverPage
        playerName={playerName}
        job={job}
        turnCount={turnCount}
        date={date}
        level={level}
        reportNo={reportNo}
      />
      {(() => { next(); return null; })()}

      <IntroPage playerName={playerName} pageNum={next()} total={totalPages} />
      <SummaryPage
        playerName={playerName}
        metrics={metrics}
        level={level}
        turns={turnCount}
        pageNum={next()}
        total={totalPages}
      />

      <LifeFlowPage playerName={playerName} phases={phases} pageNum={next()} total={totalPages} />

      <SixLevelsPage
        playerName={playerName}
        level={level}
        metrics={metrics}
        financialLevel={financialLevel}
        pageNum={next()}
        total={totalPages}
      />

      {phases.map((phase, i) => (
        <ChapterPage
          key={`ch-${i}`}
          phase={{ ...phase, num: i + 1 }}
          playerName={playerName}
          sectionNum={i + 4}
          pageNum={next()}
          total={totalPages}
        />
      ))}

      {persona && persona.personaInfo ? (
        <>
          <PersonaPage playerName={playerName} persona={persona} pageNum={next()} total={totalPages} />
          <PersonaInsightPage playerName={playerName} persona={persona} pageNum={next()} total={totalPages} />
        </>
      ) : (
        <PersonaEmptyPage playerName={playerName} pageNum={next()} total={totalPages} />
      )}

      <ScenarioPage playerName={playerName} comparison={comparison} turns={turnCount} sectionNum={phases.length + 5} pageNum={next()} total={totalPages} />

      {coachingPages.map((blocks, i) => (
        <CoachingPage
          key={`coach-${i}`}
          playerName={playerName}
          blocks={blocks}
          part={i + 1}
          partCount={coachingPages.length}
          label={coaching?.label}
          pageNum={next()}
          total={totalPages}
        />
      ))}

      <PrinciplesPage playerName={playerName} sectionNum={phases.length + 6} pageNum={next()} total={totalPages} />
      <WorkbookPage playerName={playerName} pageNum={next()} total={totalPages} />
      <ClosingPage
        playerName={playerName}
        qrCoaching={qrCoaching}
        qrNextGame={qrNextGame}
        pageNum={next()}
        total={totalPages}
      />
    </Document>
  );
};

// ─────────────────────────────────────────────────────────────
// 다운로드 헬퍼
// ─────────────────────────────────────────────────────────────
export const downloadStorybookPDF = async (gameData, options = {}) => {
  const {
    coachingUrl = 'https://cashflow-coach.vercel.app',
    nextGameUrl = 'https://cashflow-coach.vercel.app',
    filename,
  } = options;

  const [qrCoaching, qrNextGame] = await Promise.all([
    generateQRDataUrl(coachingUrl),
    generateQRDataUrl(nextGameUrl),
  ]);

  const blob = await pdf(
    <StorybookDocument data={gameData} qrCoaching={qrCoaching} qrNextGame={qrNextGame} />
  ).toBlob();

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.download = filename || `캐쉬플로우_디브리핑_${gameData.playerName || 'player'}_${dateStr}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export default StorybookDocument;
