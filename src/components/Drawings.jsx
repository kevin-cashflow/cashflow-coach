"use client";

/**
 * Drawings.jsx — 앱 전용 손그림풍 SVG 아이콘 모음
 *
 * 이모지 대신 쓰는 커스텀 드로잉. 크림(#FAF6EE) 종이 위에
 * 에메랄드(#2E6F5E)·황토(#C98A1E)·테라코타(#C36A4D) 잉크로
 * 살짝 삐뚤빼뚤하게 그린 느낌을 노린다.
 *
 * 사용:
 *   <Doodle name="dice" size={20} />
 *   <Doodle name="coin" tone="#8C6412" />
 *   <DoodleText text="🎲 주사위" size={13} />   ← 문자열 안 이모지를 드로잉으로
 *   <CellDoodle type="PAYDAY" />
 *   <DiceFace value={4} size={46} />
 */

export const INK = {
  emerald: "#2E6F5E",
  emeraldDeep: "#1F4A3F",
  gold: "#C98A1E",
  goldDeep: "#8C6412",
  clay: "#C36A4D",
  rose: "#B06C91",
  plum: "#7C5AA6",
  blue: "#3A6EA5",
  ink: "#3A3226",
  paper: "#FBF3E2",
};

const S = {
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
};

function Wash({ d, color = INK.gold, opacity = 0.14 }) {
  return <path d={d} fill={color} opacity={opacity} stroke="none" />;
}

/* ────────────────────────────────────────────────────────────
   아이콘 정의
   ──────────────────────────────────────────────────────────── */
const ICONS = {
  /* ── 돈 · 재무 ── */
  coin: (c) => (
    <>
      <Wash d="M24 7c9.4 0 16.5 6.6 16.5 17S33.4 41 24 41 7.5 34.4 7.5 24 14.6 7 24 7Z" color="#F0C25A" />
      <path d="M24 7.6c9.1-.3 15.9 6.3 16.1 16.4.2 10.2-6.6 16.9-16 16.9S8.1 34.2 8 24.2 14.9 7.9 24 7.6Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 14.5v19" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M28.8 18.6c-1.4-1.5-3.1-2-4.9-2-2.6 0-4.5 1.3-4.5 3.3 0 4.6 9.6 2.4 9.6 7.1 0 2.1-2 3.5-4.9 3.5-2.1 0-4-.7-5.4-2.2" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  cash: (c) => (
    <>
      <Wash d="M6 15h33l4 20H9z" color="#F0C25A" />
      <path d="M8.6 15.4h31.2c1 0 1.6.7 1.7 1.7l1.4 16.6c.1 1-.6 1.8-1.7 1.8H8.2c-1.1 0-1.8-.8-1.7-1.8l1.4-16.6c.1-1 .7-1.7 1.7-1.7Z" stroke={c} strokeWidth={2.2} {...S} />
      <circle cx="24" cy="25.5" r="5.2" stroke={c} strokeWidth={2} {...S} />
      <path d="M24 21.9v7.3M26.3 23.6c-.8-.7-3.9-1-3.9 1.1 0 2.2 4 1.2 4 3.3 0 1.9-2.9 1.7-4.1 1" stroke={c} strokeWidth={1.6} {...S} />
      <path d="M11.4 20.4c1.6.2 2.4 1 2.6 2.4M36.6 30.6c-1.6-.2-2.4-1-2.6-2.4" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  "money-bag": (c) => (
    <>
      <Wash d="M17 20c-6 5-8 10-7 15 1 5 6 7 14 7s13-2 14-7c1-5-1-10-7-15Z" color="#E4C98C" />
      <path d="M17.6 19.6c-5.6 4.6-8 10.2-7.1 15.3.9 5 6 7.4 13.5 7.4s12.6-2.4 13.5-7.4c.9-5.1-1.5-10.7-7.1-15.3" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M18.2 19.4c-1.3-4.6 1.4-7.4 5.8-7.4s7.1 2.8 5.8 7.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M24 24.5v10M27.3 27c-1.1-1-4.9-1.3-4.9 1.3 0 2.9 5 1.5 5 4.3 0 2.4-3.7 2.2-5.2 1.3" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),
  card: (c) => (
    <>
      <Wash d="M7 17h33l3 16H10z" color="#9BB7D4" />
      <path d="M9 14.5h30c1.3 0 2.2 1 2.2 2.2v14.6c0 1.2-.9 2.2-2.2 2.2H9c-1.3 0-2.2-1-2.2-2.2V16.7c0-1.2.9-2.2 2.2-2.2Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M7.4 20.6h33.4" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M11.6 28.4h7.2M11.6 31.6h4.4" stroke={c} strokeWidth={1.7} opacity={0.65} {...S} />
    </>
  ),
  wallet: (c) => (
    <>
      <Wash d="M8 16h29l4 17H11z" color="#C98A1E" />
      <path d="M9.4 13.4h27.4c1.3 0 2.1.9 2.1 2.1v17.2c0 1.2-.8 2.1-2.1 2.1H9.4c-1.3 0-2.1-.9-2.1-2.1V15.5c0-1.2.8-2.1 2.1-2.1Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M34.6 21.6h5.2c1 0 1.7.8 1.7 1.7v3.8c0 1-.7 1.7-1.7 1.7h-5.2c-2 0-3.4-1.6-3.4-3.6s1.4-3.6 3.4-3.6Z" stroke={c} strokeWidth={2} {...S} />
      <circle cx="35.4" cy="25.2" r="1.1" fill={c} />
    </>
  ),

  /* ── 그래프 ── */
  "chart-up": (c) => (
    <>
      <Wash d="M11 32l8-9 5 4 9-12 5 4v13H11z" color={INK.emerald} opacity={0.1} />
      <path d="M8.6 39.4V10.6M8.6 39.4h29.8" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M13.4 31.6l8.2-9.4 5.2 4.4 10-13" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M31.4 12.6l6.2-.8-.6 6.4" stroke={c} strokeWidth={2.4} {...S} />
    </>
  ),
  "chart-down": (c) => (
    <>
      <Wash d="M11 18l8 9 5-4 9 12 5-4v9H11z" color={INK.clay} opacity={0.1} />
      <path d="M8.6 39.4V10.6M8.6 39.4h29.8" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M13.4 18.4l8.2 9.4 5.2-4.4 10 13" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M31.4 37.4l6.2.8-.6-6.4" stroke={c} strokeWidth={2.4} {...S} />
    </>
  ),
  "chart-bars": (c) => (
    <>
      <Wash d="M14 28h5v10h-5zM23 20h5v18h-5zM32 24h5v14h-5z" color={INK.plum} opacity={0.12} />
      <path d="M8.6 39.4V10.6M8.6 39.4h29.8" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M14.4 38.6v-9.8M23.4 38.6V21.4M32.4 38.6V26" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),

  /* ── 자산 ── */
  house: (c) => (
    <>
      <Wash d="M10 24l14-12 14 12v15H10z" color={INK.emerald} opacity={0.09} />
      <path d="M9.4 23.2 24 10.6l14.6 12.6" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M12.4 21.4v17.4c0 .8.6 1.4 1.4 1.4h20.4c.8 0 1.4-.6 1.4-1.4V21.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M20.4 40.2V30c0-.9.7-1.6 1.6-1.6h4c.9 0 1.6.7 1.6 1.6v10.2" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M33.8 16.4v-5h3.4v8" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  apartment: (c) => (
    <>
      <Wash d="M14 12h20v28H14z" color={INK.blue} opacity={0.1} />
      <path d="M13.4 11.4h21.2c.7 0 1.2.5 1.2 1.2v28.2H12.2V12.6c0-.7.5-1.2 1.2-1.2Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M17.6 16.6h3.2M24 16.6h3.2M30.4 16.6h1.6M17.6 22.4h3.2M24 22.4h3.2M30.4 22.4h1.6M17.6 28.2h3.2M24 28.2h3.2M30.4 28.2h1.6" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M21.4 40.8V34h5.2v6.8" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),
  shop: (c) => (
    <>
      <Wash d="M10 18h28v20H10z" color={INK.clay} opacity={0.1} />
      <path d="M9.6 18.4h28.8c.6 0 1 .6.9 1.2l-1.5 6.2H10.2L8.7 19.6c-.1-.6.3-1.2.9-1.2Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M12.4 25V39h23.2V25" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M19.6 39v-7.4c0-.7.6-1.3 1.3-1.3h6.2c.7 0 1.3.6 1.3 1.3V39" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M14.6 12.4h6.2l-1 6M33.4 12.4h-6.2l1 6" stroke={c} strokeWidth={1.7} opacity={0.55} {...S} />
    </>
  ),
  bank: (c) => (
    <>
      <Wash d="M24 7l16 9v4H8v-4z" color={INK.emerald} opacity={0.12} />
      <path d="M8.6 20.6 24 9.4l15.4 11.2" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M9.4 20.4h29.2M11.6 20.6v18.2M18.6 20.6v18.2M29.4 20.6v18.2M36.4 20.6v18.2M8.4 39.4h31.2" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  "stock": (c) => (
    <>
      <path d="M10.4 38.4V12.6M10.4 38.4h27.2" stroke={c} strokeWidth={2} {...S} />
      <path d="M14.6 32.4c3-1.2 4.4-6 7.4-6.4 2.8-.4 3.4 4 6.2 2.6 3-1.5 4.4-9.4 8.4-11.4" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M30.6 16.4h6v6" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M14.6 35.4h22" stroke={c} strokeWidth={1.6} opacity={0.45} {...S} />
    </>
  ),
  gem: (c) => (
    <>
      <Wash d="M24 11l11 8-11 18-11-18z" color="#8FC4C9" />
      <path d="M13.4 19.4 24 10.6l10.6 8.8L24 39.4Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M13.4 19.4h21.2M24 10.6l-5.4 8.8L24 39.4l5.4-20Z" stroke={c} strokeWidth={1.6} opacity={0.7} {...S} />
    </>
  ),
  piggy: (c) => (
    <>
      <Wash d="M12 26c0-7 5.6-11 12.4-11 6.6 0 11.6 3.6 12.4 9.6l3.4 1.6v4.4l-3.6.8c-1 2-2.6 3.4-4.6 4.2l-.4 4.4h-4.4l-.6-3.2c-3 .4-6.2.2-9-.6L15 39h-4.2l-.6-4.6c-1.4-1.9-2.2-4.1-2.2-6.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M14.6 24.4c-.6-2.4.6-4.4 2.8-4.8 1.2-.2 2.2.2 3 1" stroke={c} strokeWidth={1.8} {...S} />
      <circle cx="34" cy="24.4" r="1.2" fill={c} />
      <path d="M21 15.8c.6-1.8 2-2.8 3.8-2.8" stroke={c} strokeWidth={1.8} {...S} />
    </>
  ),

  /* ── 사업 · 사람 ── */
  briefcase: (c) => (
    <>
      <Wash d="M8 18h32v20H8z" color={INK.gold} opacity={0.14} />
      <path d="M9.4 17.4h29.2c1.1 0 1.9.8 1.9 1.9v18.3c0 1.1-.8 1.9-1.9 1.9H9.4c-1.1 0-1.9-.8-1.9-1.9V19.3c0-1.1.8-1.9 1.9-1.9Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M18 17.2v-3.4c0-.9.7-1.6 1.6-1.6h8.8c.9 0 1.6.7 1.6 1.6v3.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M7.6 24.4h32.8M21.4 24.4v3.2h5.2v-3.2" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),
  factory: (c) => (
    <>
      <Wash d="M10 24l8-6v6l8-6v6l10-6v22H10z" color={INK.plum} opacity={0.1} />
      <path d="M9.6 40V22.6l8.2-5.6v5.4l8-5.4v5.6l9.8-5.4V40Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M15.4 34.4h4.2M23.6 34.4H28M32 34.4h4" stroke={c} strokeWidth={1.8} opacity={0.7} {...S} />
      <path d="M36.4 15.6c1.8-2.2 1-4.4-.6-5.6" stroke={c} strokeWidth={1.7} opacity={0.5} {...S} />
    </>
  ),
  handshake: (c) => (
    <>
      <Wash d="M10 22l8-5 7 4 7-4 6 3-8 12-6-3-4 2-10-9Z" color={INK.emerald} opacity={0.1} />
      <path d="M8.6 24.6l8-6.4 7.2 4.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M39.4 24.6l-8-6.4-6.4 4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M16.8 18.6l7.4 5.2c.9.6 1 1.8.3 2.6-.7.8-1.9.9-2.7.2l-1.6-1.3-3.4 4.2c-.7.9-.6 2.2.3 2.9l5.4 4.2c.9.7 2.2.6 2.9-.3l8.2-9.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M11.6 26.4l5.4 4.2M15 23.4l5.4 4.2" stroke={c} strokeWidth={1.6} opacity={0.55} {...S} />
    </>
  ),
  user: (c) => (
    <>
      <Wash d="M12 40c0-6.4 5-10.4 12-10.4S36 34 36 40Z" color={INK.blue} opacity={0.12} />
      <circle cx="24" cy="17.4" r="7.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M10.6 40.4c0-6.8 5.6-11 13.4-11s13.4 4.2 13.4 11" stroke={c} strokeWidth={2.2} {...S} />
    </>
  ),
  users: (c) => (
    <>
      <circle cx="19" cy="17.4" r="6.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M6.6 39.6c0-6.2 5-10 12.4-10s12.4 3.8 12.4 10" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M31 12.4c3.4.2 5.6 2.8 5.6 6.2 0 3-1.8 5.4-4.6 6M33.4 29.8c4.8.8 7.8 4 7.8 9" stroke={c} strokeWidth={1.9} opacity={0.65} {...S} />
    </>
  ),
  tie: (c) => (
    <>
      <Wash d="M21 18l3-3 3 3-1 6 3 12-5 5-5-5 3-12z" color={INK.clay} opacity={0.16} />
      <path d="M24 15.4l4.4 3-1.4 7.2 2.6 11.4L24 42l-2.6-5 2.6-11.4L22.6 18.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M18.4 10.6l5.6 5 5.6-5 2.4 4.8-8 4-8-4Z" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  baby: (c) => (
    <>
      <Wash d="M14 30c0-6 4.2-10 10-10s10 4 10 10-4.2 10-10 10-10-4-10-10Z" color={INK.rose} opacity={0.12} />
      <circle cx="24" cy="22.4" r="9.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M20.6 20.4c.6-.7 1.6-.7 2.2 0M27.8 20.4c-.6-.7-1.6-.7-2.2 0" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M24 24.4c.9 1.2 2.4 1.2 3.2 0" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M24 13c-.6-3 1-4.6 3.4-4.4" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M14.6 33c-2.6 1.6-3.8 4.2-3.4 7 2.4 1.2 5 .6 6.6-1.2M33.4 33c2.6 1.6 3.8 4.2 3.4 7-2.4 1.2-5 .6-6.6-1.2" stroke={c} strokeWidth={1.8} opacity={0.6} {...S} />
    </>
  ),
  footprint: (c) => (
    <>
      <path d="M18.6 36.4c-3 .6-5.4-1-6-4.2-.6-3.4 1.6-11 4-15.6 1.6-3 4.4-3.6 6.8-1.8 2.6 2 3 6.4 2.2 11.4-.8 5-3.4 9.6-7 10.2Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M32.6 41.4c-2.6.4-4.6-1.6-4.8-4.6-.2-3.8 1.8-9.2 3.6-12.6 1-2 3-2.4 4.6-1 1.8 1.6 2 5 1.4 8.8-.6 4.4-2.4 9-4.8 9.4Z" stroke={c} strokeWidth={1.8} opacity={0.65} {...S} />
    </>
  ),

  /* ── 목표 · 보상 ── */
  target: (c) => (
    <>
      <Wash d="M24 6.6c9.6 0 17.4 7.8 17.4 17.4S33.6 41.4 24 41.4 6.6 33.6 6.6 24 14.4 6.6 24 6.6Z" color={INK.clay} opacity={0.1} />
      <circle cx="24" cy="24" r="16.4" stroke={c} strokeWidth={2.2} {...S} />
      <circle cx="24" cy="24" r="9.6" stroke={c} strokeWidth={1.8} {...S} />
      <circle cx="24" cy="24" r="2.8" fill={c} />
      <path d="M24 24L35.4 12.6M35.4 12.4h-5.6M35.4 12.4v5.6" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  trophy: (c) => (
    <>
      <Wash d="M16 12h16v9c0 5.4-3.4 9-8 9s-8-3.6-8-9z" color="#F0C25A" />
      <path d="M16.4 11.6h15.2v9.8c0 5.2-3.2 8.6-7.6 8.6s-7.6-3.4-7.6-8.6Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M16.2 14.6h-4c-.6 0-1 .6-.8 1.4.9 4.2 2.6 6.4 5 7M31.8 14.6h4c.6 0 1 .6.8 1.4-.9 4.2-2.6 6.4-5 7" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M24 30v5.4M18.4 40.4h11.2l-1.6-5.2H20Z" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  medal: (c) => (
    <>
      <path d="M17 8.4l-4 12M31 8.4l4 12" stroke={c} strokeWidth={2.2} {...S} />
      <Wash d="M24 16.6c6 0 10.4 4.4 10.4 10.2S30 37.4 24 37.4 13.6 32.6 13.6 26.8 18 16.6 24 16.6Z" color="#F0C25A" />
      <circle cx="24" cy="26.6" r="10.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 21.6l1.6 3.4 3.6.4-2.6 2.6.8 3.8-3.4-1.8-3.4 1.8.8-3.8-2.6-2.6 3.6-.4Z" stroke={c} strokeWidth={1.7} {...S} />
    </>
  ),
  crown: (c) => (
    <>
      <Wash d="M9 20l7 5 8-11 8 11 7-5-3 17H12Z" color="#F0C25A" />
      <path d="M9.4 19.6l7.4 5.2L24 13.4l7.2 11.4 7.4-5.2-3.2 19H12.6Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M13.4 33.6h21.2" stroke={c} strokeWidth={1.8} {...S} />
      <circle cx="24" cy="28.4" r="1.6" fill={c} />
    </>
  ),
  star: (c) => (
    <>
      <Wash d="M24 8l4.8 10.4 11 1.4-8 7.6 2 11-9.8-5.4L14.2 38.4l2-11-8-7.6 11-1.4Z" color="#F0C25A" />
      <path d="M24 8.4l4.6 10 10.8 1.4-7.8 7.4 2 10.8L24 32.6 14.4 38l2-10.8L8.6 19.8l10.8-1.4Z" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  sparkle: (c) => (
    <>
      <path d="M24 8.4c1.8 7.4 4.2 9.8 11.6 11.6C28.2 21.8 25.8 24.2 24 31.6c-1.8-7.4-4.2-9.8-11.6-11.6C19.8 18.2 22.2 15.8 24 8.4Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M35.4 30.4c.7 2.8 1.6 3.7 4.4 4.4-2.8.7-3.7 1.6-4.4 4.4-.7-2.8-1.6-3.7-4.4-4.4 2.8-.7 3.7-1.6 4.4-4.4Z" stroke={c} strokeWidth={1.6} opacity={0.7} {...S} />
    </>
  ),
  party: (c) => (
    <>
      <Wash d="M10 38l8-22 14 14Z" color={INK.plum} opacity={0.14} />
      <path d="M9.4 39.4 18.6 15.6l14.8 14.8Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M15.6 26.4l5.4 5.6M20.4 22.4l-3.2 8.6" stroke={c} strokeWidth={1.5} opacity={0.55} {...S} />
      <path d="M33.4 12.4c.4-2.4 2-3.6 4.4-3.4M36.4 20.4c2.4-.6 4-.2 5.6 1M30.4 9.4c-1-2-2.8-2.8-5-2.4" stroke={c} strokeWidth={1.7} {...S} />
    </>
  ),
  gift: (c) => (
    <>
      <Wash d="M10 22h28v16H10z" color={INK.rose} opacity={0.12} />
      <path d="M9.4 21.6h29.2v6.6H9.4zM13.4 28.2h21.2v11.4H13.4z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 21.6v18M24 21.4c-2.4-4.6-4.4-6.6-6.6-6.6-1.9 0-2.9 1.4-2.7 3 .2 1.8 2 3.6 9.3 3.6Zm0 0c2.4-4.6 4.4-6.6 6.6-6.6 1.9 0 2.9 1.4 2.7 3-.2 1.8-2 3.6-9.3 3.6Z" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  balloon: (c) => (
    <>
      <Wash d="M24 7.6c6 0 9.6 4.6 9.6 10 0 5.8-4.4 11-8.4 13.4h-2.4C18.8 28.6 14.4 23.4 14.4 17.6c0-5.4 3.6-10 9.6-10Z" color={INK.clay} />
      <path d="M24 7.6c6 0 9.6 4.6 9.6 10 0 5.8-4.4 11-8.4 13.4h-2.4C18.8 28.6 14.4 23.4 14.4 17.6c0-5.4 3.6-10 9.6-10Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 31.4c-1.2 1.4-1 2.8 0 3.8 1-1 1.2-2.4 0-3.8ZM24 35.4c1.6 3 .6 5.6-1.4 8" stroke={c} strokeWidth={1.7} {...S} />
    </>
  ),

  /* ── 상태 · 표시 ── */
  check: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M16.4 24.6l5.4 5.6 10.4-12" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),
  "check-simple": (c) => <path d="M11 25.4l8.6 8.4L37 12.6" stroke={c} strokeWidth={3} {...S} />,
  cross: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M17.4 17.4l13.2 13.2M30.6 17.4 17.4 30.6" stroke={c} strokeWidth={2.4} {...S} />
    </>
  ),
  warning: (c) => (
    <>
      <Wash d="M24 8.6 43 39.4H5Z" color="#F0C25A" opacity={0.22} />
      <path d="M24 8.6 43 39.4H5Z" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 20v9" stroke={c} strokeWidth={2.4} {...S} />
      <circle cx="24" cy="34" r="1.5" fill={c} />
    </>
  ),
  bulb: (c) => (
    <>
      <Wash d="M24 9c6.4 0 11 4.6 11 10.6 0 4-2 6.4-4.2 8.6-1 1-1.4 1.8-1.4 3H18.6c0-1.2-.4-2-1.4-3-2.2-2.2-4.2-4.6-4.2-8.6C13 13.6 17.6 9 24 9Z" color="#F0C25A" />
      <path d="M24 9c6.4 0 11 4.6 11 10.6 0 4-2 6.4-4.2 8.6-1 1-1.4 1.8-1.4 3H18.6c0-1.2-.4-2-1.4-3-2.2-2.2-4.2-4.6-4.2-8.6C13 13.6 17.6 9 24 9Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M19.4 34.4h9.2M20.6 38.4h7" stroke={c} strokeWidth={2} {...S} />
      <path d="M20.4 20.4c1-2.4 3-3.6 5.4-3.4" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  question: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M18.6 19.4c.4-2.8 2.6-4.6 5.6-4.4 3 .2 5 2.2 5 4.8 0 3.4-4.6 3.8-4.6 7.4" stroke={c} strokeWidth={2.2} {...S} />
      <circle cx="24.4" cy="32.4" r="1.5" fill={c} />
    </>
  ),
  info: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 21.6v10" stroke={c} strokeWidth={2.4} {...S} />
      <circle cx="24" cy="16.6" r="1.5" fill={c} />
    </>
  ),
  "arrow-down": (c) => (
    <>
      <path d="M24 8.6v29.2" stroke={c} strokeWidth={2.6} {...S} />
      <path d="M13.4 27.4 24 38.6 34.6 27.4" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),
  "arrow-right": (c) => (
    <>
      <path d="M8.6 24h29.2" stroke={c} strokeWidth={2.6} {...S} />
      <path d="M27.4 13.4 38.6 24 27.4 34.6" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),
  "arrow-left": (c) => (
    <>
      <path d="M39.4 24H10.2" stroke={c} strokeWidth={2.6} {...S} />
      <path d="M20.6 13.4 9.4 24l11.2 10.6" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),
  undo: (c) => (
    <>
      <path d="M16.4 17.6H29c5.6 0 9.6 3.6 9.6 8.6s-4 8.6-9.6 8.6H19" stroke={c} strokeWidth={2.6} {...S} />
      <path d="M22.4 10.6 14.6 18l7.8 7.2" stroke={c} strokeWidth={2.6} {...S} />
    </>
  ),
  eyes: (c) => (
    <>
      <path d="M6.6 24c3.6-6.4 9.4-10 17.4-10s13.8 3.6 17.4 10c-3.6 6.4-9.4 10-17.4 10S10.2 30.4 6.6 24Z" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="24" r="4.4" stroke={c} strokeWidth={2} {...S} />
      <circle cx="24" cy="24" r="1.4" fill={c} />
    </>
  ),
  fire: (c) => (
    <>
      <Wash d="M24 8c6 6 12 10.6 12 18a12 12 0 0 1-24 0c0-5 2.6-8 5.4-11 .6 2.6 1.8 4 3.4 4.6C20.4 15.6 21.6 11.6 24 8Z" color="#F0902B" opacity={0.2} />
      <path d="M24 8.4c6 6 11.6 10.4 11.6 17.6a11.6 11.6 0 0 1-23.2 0c0-4.8 2.4-7.8 5.2-10.8.6 2.6 1.8 4 3.4 4.6C20.6 15.8 21.8 11.8 24 8.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 24.4c2.8 2.6 4.4 4.6 4.4 7a4.4 4.4 0 0 1-8.8 0c0-2 1-3.6 2.6-5" stroke={c} strokeWidth={1.8} {...S} />
    </>
  ),
  sprout: (c) => (
    <>
      <path d="M24 40V22.4" stroke={c} strokeWidth={2.4} {...S} />
      <path d="M24 27.4c-1.4-5-5-8-10.4-8.4-.4 6.4 3.4 10 10.4 8.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 24.4c.8-5.4 4.4-8.6 10-9.4.8 6.2-3 10.4-10 9.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M16.4 40.4c4.6-1.4 11.4-1.4 16 0" stroke={c} strokeWidth={1.8} opacity={0.6} {...S} />
    </>
  ),
  rocket: (c) => (
    <>
      <Wash d="M24 7c6 5 8.4 11.6 8.4 20L24 34l-8.4-7c0-8.4 2.4-15 8.4-20Z" color={INK.blue} opacity={0.12} />
      <path d="M24 7.4c6 5 8.6 11.6 8.6 20L24 34.4l-8.6-7c0-8.4 2.6-15 8.6-20Z" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="19" r="3.6" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M15.6 27.6c-3.4 1-5 3.6-5 8.8 4.6 0 7.4-1.6 8.6-4.6M32.4 27.6c3.4 1 5 3.6 5 8.8-4.6 0-7.4-1.6-8.6-4.6" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M24 35c1.4 2.6 1 5.2-1.4 7.4M24 35c-1.4 2.6-1 5.2 1.4 7.4" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  anchor: (c) => (
    <>
      <circle cx="24" cy="12.4" r="4.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 17v22M14.6 25.4c.4 8 4.4 12.6 9.4 12.6s9-4.6 9.4-12.6M11.6 25.4h6M30.4 25.4h6M18.6 20.4h10.8" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  tent: (c) => (
    <>
      <Wash d="M24 12 41 38H7Z" color={INK.emerald} opacity={0.12} />
      <path d="M24 12.4 41 38H7Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 24.4 30.4 38h-12.8Z" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),
  eagle: (c) => (
    <>
      <path d="M24 20c2.6-4 6-6 10.4-6 4 0 7 2.4 7 2.4s-4 .6-5.6 2.4c2.4.4 4 1.6 4 1.6s-4.6 1-6.6 3.6c-1.4 1.8-2.4 4-2.4 6.6" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M24 20c-2.6-4-6-6-10.4-6-4 0-7 2.4-7 2.4s4 .6 5.6 2.4c-2.4.4-4 1.6-4 1.6s4.6 1 6.6 3.6c1.4 1.8 2.4 4 2.4 6.6" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M24 18.4c2.4 2.6 3.6 6 3.6 10.4 0 5.4-1.4 9.6-3.6 12.6-2.2-3-3.6-7.2-3.6-12.6 0-4.4 1.2-7.8 3.6-10.4Z" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  compass: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M30.4 17.6 27 27l-9.4 3.4L21 21Z" stroke={c} strokeWidth={2} {...S} />
      <circle cx="24" cy="24" r="1.2" fill={c} />
    </>
  ),
  scales: (c) => (
    <>
      <path d="M24 9v28M15.4 37.6h17.2M24 14.6H12.4M24 14.6h11.6" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M8.4 24.4c0 2.8 1.8 4.6 4 4.6s4-1.8 4-4.6L12.4 15Zm23.2 0c0 2.8 1.8 4.6 4 4.6s4-1.8 4-4.6L35.6 15Z" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),

  /* ── 도구 · 파일 ── */
  clipboard: (c) => (
    <>
      <Wash d="M12 12h24v28H12z" color={INK.gold} opacity={0.1} />
      <path d="M13.4 12.4h21.2c.8 0 1.4.6 1.4 1.4v25.8c0 .8-.6 1.4-1.4 1.4H13.4c-.8 0-1.4-.6-1.4-1.4V13.8c0-.8.6-1.4 1.4-1.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M19.4 9.4h9.2c.8 0 1.4.6 1.4 1.4v3.4H18V10.8c0-.8.6-1.4 1.4-1.4Z" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M17.4 21.4h13.2M17.4 27.4h13.2M17.4 33.4h8.4" stroke={c} strokeWidth={1.8} opacity={0.75} {...S} />
    </>
  ),
  memo: (c) => (
    <>
      <Wash d="M11 11h26v26H11z" color={INK.gold} opacity={0.1} />
      <path d="M12.4 10.6h23.2v20.8L28.4 38.4H12.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M28.4 31.4h7.2l-7.2 7" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M17.4 18.4h13.2M17.4 24.4h9.2" stroke={c} strokeWidth={1.8} opacity={0.75} {...S} />
      <path d="M31.6 10.4 30 16.6l4.2-2Z" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  book: (c) => (
    <>
      <Wash d="M10 12c5.4-1.6 9.6-1.4 14 1.4V39c-4.4-2.8-8.6-3-14-1.4Z" color={INK.blue} opacity={0.1} />
      <path d="M24 13.4c4.4-2.8 8.6-3 14-1.4v25.6c-5.4-1.6-9.6-1.4-14 1.4-4.4-2.8-8.6-3-14-1.4V12c5.4-1.6 9.6-1.4 14 1.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 13.4v25.6M14.6 19.4h5.2M14.6 25.4h5.2M28.2 19.4h5.2M28.2 25.4h5.2" stroke={c} strokeWidth={1.6} opacity={0.7} {...S} />
    </>
  ),
  map: (c) => (
    <>
      <path d="M8.6 13.4 18 10.6l12 3.4 9.4-3v24l-9.4 3-12-3.4-9.4 3Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M18 10.6v24M30 14v24" stroke={c} strokeWidth={1.7} opacity={0.6} {...S} />
      <path d="M22.4 24.4c1.4 0 2.6-1 2.6-2.6s-1.2-2.6-2.6-2.6-2.6 1-2.6 2.6c0 2 2.6 5.2 2.6 5.2s2.6-3.2 2.6-5.2Z" stroke={c} strokeWidth={1.6} {...S} />
    </>
  ),
  calendar: (c) => (
    <>
      <Wash d="M10 16h28v22H10z" color={INK.clay} opacity={0.1} />
      <path d="M11.4 14.6h25.2c.8 0 1.4.6 1.4 1.4v22.6c0 .8-.6 1.4-1.4 1.4H11.4c-.8 0-1.4-.6-1.4-1.4V16c0-.8.6-1.4 1.4-1.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M9.6 21.4h28.8M16.4 10.6v6.4M31.6 10.6v6.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M16.4 27.4h3.2M23 27.4h3.2M29.6 27.4h3.2M16.4 33h3.2M23 33h3.2" stroke={c} strokeWidth={1.8} opacity={0.7} {...S} />
    </>
  ),
  clock: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 14.6V24l6.6 4" stroke={c} strokeWidth={2.2} {...S} />
    </>
  ),
  timer: (c) => (
    <>
      <circle cx="24" cy="26.4" r="13" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M24 26.4v-6.6M24 9.4h.2M19 9.4h10M33.4 14.6l2.6-2.6M14.6 14.6 12 12" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M20.4 30.4c2-1.6 5.2-1.6 7.2 0" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  hourglass: (c) => (
    <>
      <path d="M14.4 8.4h19.2M14.4 39.6h19.2" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M17 8.6v4.2c0 5 7 9.2 7 11.2s-7 6.2-7 11.2v4.2M31 8.6v4.2c0 5-7 9.2-7 11.2s7 6.2 7 11.2v4.2" stroke={c} strokeWidth={2} {...S} />
      <path d="M20 34.6c1-2.6 2.4-3.6 4-3.6s3 1 4 3.6Z" fill={c} opacity={0.35} stroke="none" />
    </>
  ),
  trash: (c) => (
    <>
      <path d="M12.4 14.6h23.2M19.4 14.4V10c0-.8.6-1.4 1.4-1.4h6.4c.8 0 1.4.6 1.4 1.4v4.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M15 14.6l1.6 22.6c0 1.2 1 2.2 2.2 2.2h10.4c1.2 0 2.2-1 2.2-2.2l1.6-22.6" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M20.4 21.4v11M27.6 21.4v11" stroke={c} strokeWidth={1.7} opacity={0.6} {...S} />
    </>
  ),
  pen: (c) => (
    <>
      <path d="M10.4 38.4 13 30l19.4-19.4c1.2-1.2 3-1.2 4.2 0l1.4 1.4c1.2 1.2 1.2 3 0 4.2L18.6 35.6Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M30.4 12.6l5.4 5.4M13 30l5.4 5.4" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M10.4 38.4l-1 3.6 3.6-1" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  search: (c) => (
    <>
      <circle cx="21.4" cy="21.4" r="11.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M29.6 29.6 39 39" stroke={c} strokeWidth={2.4} {...S} />
    </>
  ),
  folder: (c) => (
    <>
      <Wash d="M8 16h13l3 4h16v18H8z" color={INK.gold} opacity={0.12} />
      <path d="M8.6 15.4h11.8l3.4 4.2h16.2c.8 0 1.4.6 1.4 1.4v16.6c0 .8-.6 1.4-1.4 1.4H8.6c-.8 0-1.4-.6-1.4-1.4V16.8c0-.8.6-1.4 1.4-1.4Z" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  gear: (c) => (
    <>
      <circle cx="24" cy="24" r="6.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 7.4v4.2M24 36.4v4.2M7.4 24h4.2M36.4 24h4.2M12.2 12.2l3 3M32.8 32.8l3 3M35.8 12.2l-3 3M15.2 32.8l-3 3" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="24" r="12.4" stroke={c} strokeWidth={1.6} opacity={0.45} {...S} />
    </>
  ),
  wrench: (c) => (
    <>
      <path d="M31.6 8.6c-4.6-1-8 2.6-7.4 6.6.2 1.4.8 2.4 1.8 3.4l5.6-4 3 3-4 5.6c1 .8 2.2 1.4 3.6 1.6 4 .6 7.4-3 6.4-7.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M25.4 19.4 11 33.8c-1.2 1.2-1.2 3 0 4.2s3 1.2 4.2 0L29.6 23.6" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  save: (c) => (
    <>
      <path d="M11.4 10.6h22l4.2 4.2v22.6H11.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M17.4 10.6v9.8h13.2v-9.8M17.4 37.4v-10h13.2v10" stroke={c} strokeWidth={1.9} {...S} />
      <circle cx="24" cy="32.4" r="1.2" fill={c} opacity={0.5} />
    </>
  ),
  refresh: (c) => (
    <>
      <path d="M38.4 24c0 8-6.4 14.4-14.4 14.4S9.6 32 9.6 24 16 9.6 24 9.6c4.6 0 8.6 2 11.4 5.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M35.6 8.4v7.2h-7.2" stroke={c} strokeWidth={2.2} {...S} />
    </>
  ),
  link: (c) => (
    <>
      <path d="M20.4 27.6c-3.4-3.4-3.2-7.2.2-10.6l4.2-4.2c3.4-3.4 7.2-3.4 10.6 0 3.4 3.4 3.4 7.2 0 10.6L33 25.8" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M27.6 20.4c3.4 3.4 3.2 7.2-.2 10.6l-4.2 4.2c-3.4 3.4-7.2 3.4-10.6 0-3.4-3.4-3.4-7.2 0-10.6L15 22.2" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  mail: (c) => (
    <>
      <Wash d="M8 15h32v20H8z" color={INK.blue} opacity={0.1} />
      <path d="M9.4 13.6h29.2c1.1 0 1.9.8 1.9 1.9v18.8c0 1.1-.8 1.9-1.9 1.9H9.4c-1.1 0-1.9-.8-1.9-1.9V15.5c0-1.1.8-1.9 1.9-1.9Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M8.2 15.4 24 27.6l15.8-12.2" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  chat: (c) => (
    <>
      <Wash d="M8 12h32v20H20l-8 6v-6H8z" color={INK.emerald} opacity={0.1} />
      <path d="M9.4 11.4h29.2c1.1 0 1.9.8 1.9 1.9v17.2c0 1.1-.8 1.9-1.9 1.9H22l-7.6 5.6v-5.6H9.4c-1.1 0-1.9-.8-1.9-1.9V13.3c0-1.1.8-1.9 1.9-1.9Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M15.4 19.4h17.2M15.4 25h11.2" stroke={c} strokeWidth={1.8} opacity={0.7} {...S} />
    </>
  ),
  megaphone: (c) => (
    <>
      <Wash d="M9 20l26-9v23L9 26z" color={INK.clay} opacity={0.12} />
      <path d="M8.6 19.4c0-1 .6-1.8 1.6-2.1l24-8c1.4-.4 2.6.6 2.6 2v19.4c0 1.4-1.2 2.4-2.6 2l-24-8c-1-.3-1.6-1.1-1.6-2.1Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M14 28.4v6.2c0 1.4 1 2.4 2.4 2.4h2.4c1.4 0 2.4-1 2.4-2.4v-3.4" stroke={c} strokeWidth={1.9} {...S} />
      <path d="M38.4 17.4c2.4 1.6 2.4 6 0 7.6" stroke={c} strokeWidth={1.8} opacity={0.6} {...S} />
    </>
  ),
  share: (c) => (
    <>
      <path d="M24 28.4V8.6M15.6 16.4 24 8.2l8.4 8.2" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M13.4 24.4v12.2c0 1 .8 1.8 1.8 1.8h17.6c1 0 1.8-.8 1.8-1.8V24.4" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  globe: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M8.6 24h30.8M24 8.6c4.4 4 6.6 9.2 6.6 15.4S28.4 35.4 24 39.4c-4.4-4-6.6-9.2-6.6-15.4S19.6 12.6 24 8.6Z" stroke={c} strokeWidth={1.7} {...S} />
    </>
  ),
  phone: (c) => (
    <>
      <path d="M17.4 8.6h13.2c1.2 0 2.2 1 2.2 2.2v26.4c0 1.2-1 2.2-2.2 2.2H17.4c-1.2 0-2.2-1-2.2-2.2V10.8c0-1.2 1-2.2 2.2-2.2Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M21 12.4h6M22.4 36h3.2" stroke={c} strokeWidth={1.8} opacity={0.7} {...S} />
    </>
  ),
  apple: (c) => (
    <>
      <path d="M24 15.4c-4-3-11.4-2-11.4 6.6 0 8 6 16.4 11.4 16.4s11.4-8.4 11.4-16.4c0-8.6-7.4-9.6-11.4-6.6Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 15.4c0-4 1.4-6.4 4.6-7.4" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),

  /* ── 보호 · 열쇠 ── */
  lock: (c) => (
    <>
      <Wash d="M13 23h22v17H13z" color={INK.gold} opacity={0.14} />
      <path d="M14.4 22.6h19.2c.8 0 1.4.6 1.4 1.4v14.4c0 .8-.6 1.4-1.4 1.4H14.4c-.8 0-1.4-.6-1.4-1.4V24c0-.8.6-1.4 1.4-1.4Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M17.4 22.4v-6.2c0-3.8 2.8-6.6 6.6-6.6s6.6 2.8 6.6 6.6v6.2" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="29.4" r="2.2" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M24 31.6v3.4" stroke={c} strokeWidth={1.8} {...S} />
    </>
  ),
  key: (c) => (
    <>
      <circle cx="17.4" cy="18.4" r="7.4" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M22.6 23.4 38.4 39.2M33.4 34.2l4-4M29 29.8l3.4 3.4" stroke={c} strokeWidth={2.3} {...S} />
    </>
  ),
  shield: (c) => (
    <>
      <Wash d="M24 7.6c4.6 3 9 4.4 13.4 4.6.6 12-4 21-13.4 28.2C14.6 33.2 10 24.2 10.6 12.2c4.4-.2 8.8-1.6 13.4-4.6Z" color={INK.emerald} opacity={0.12} />
      <path d="M24 7.6c4.6 3 9 4.4 13.4 4.6.6 12-4 21-13.4 28.2C14.6 33.2 10 24.2 10.6 12.2c4.4-.2 8.8-1.6 13.4-4.6Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M18.4 22.4l4 4.2 7.6-8.4" stroke={c} strokeWidth={2} {...S} />
    </>
  ),

  /* ── 학습 · 자격 ── */
  cap: (c) => (
    <>
      <Wash d="M7 19 24 12l17 7-17 7Z" color={INK.plum} opacity={0.14} />
      <path d="M7.4 19.4 24 12.6l16.6 6.8L24 26.2Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M13.4 23.4v8.2c0 3.4 4.8 6 10.6 6s10.6-2.6 10.6-6v-8.2" stroke={c} strokeWidth={2} {...S} />
      <path d="M40.6 19.4v9.2" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M40.6 28.6c1 .6 1 2 .4 2.8" stroke={c} strokeWidth={1.6} {...S} />
    </>
  ),
  ribbon: (c) => (
    <>
      <circle cx="24" cy="20.4" r="10.4" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M17.4 28.6 13 40.4l11-4.4 11 4.4-4.4-11.8" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M24 15.4l1.4 3 3.2.4-2.4 2.2.8 3.2-3-1.6-3 1.6.8-3.2-2.4-2.2 3.2-.4Z" stroke={c} strokeWidth={1.5} {...S} />
    </>
  ),
  eye: (c) => (
    <>
      <path d="M6.6 24c4.2-7 10-10.6 17.4-10.6S37.2 17 41.4 24c-4.2 7-10 10.6-17.4 10.6S10.8 31 6.6 24Z" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="24" r="5" stroke={c} strokeWidth={1.9} {...S} />
    </>
  ),
  heart: (c) => (
    <>
      <Wash d="M24 39.4C13.4 32.2 8.4 26.6 8.4 20.6c0-4.6 3.4-8 7.8-8 3 0 5.8 1.6 7.8 4.4 2-2.8 4.8-4.4 7.8-4.4 4.4 0 7.8 3.4 7.8 8 0 6-5 11.6-15.6 18.8Z" color={INK.clay} opacity={0.16} />
      <path d="M24 39.4C13.4 32.2 8.4 26.6 8.4 20.6c0-4.6 3.4-8 7.8-8 3 0 5.8 1.6 7.8 4.4 2-2.8 4.8-4.4 7.8-4.4 4.4 0 7.8 3.4 7.8 8 0 6-5 11.6-15.6 18.8Z" stroke={c} strokeWidth={2.1} {...S} />
      <path d="M16.4 18.4c.6-1.6 1.8-2.4 3.2-2.2" stroke={c} strokeWidth={1.5} opacity={0.55} {...S} />
    </>
  ),
  flag: (c) => (
    <>
      <path d="M12.4 40.4V9.4" stroke={c} strokeWidth={2.3} {...S} />
      <path d="M12.6 10.2c6-2.4 10.8 2.4 16.8 0 2.6-1 4.6-1 6.2-.2v14.6c-1.6-.8-3.6-.8-6.2.2-6 2.4-10.8-2.4-16.8 0Z" stroke={c} strokeWidth={2.1} {...S} />
    </>
  ),
  ticket: (c) => (
    <>
      <Wash d="M7 18h34v13H7z" color={INK.rose} opacity={0.12} />
      <path d="M8.4 17.4h31.2v5.2c-2 0-3.4 1.4-3.4 3.4s1.4 3.4 3.4 3.4v5.2H8.4v-5.2c2 0 3.4-1.4 3.4-3.4s-1.4-3.4-3.4-3.4Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M20.4 21.4v13" stroke={c} strokeWidth={1.6} strokeDasharray="3 3" opacity={0.7} />
    </>
  ),
  coffee: (c) => (
    <>
      <path d="M12.4 18.4h20v10.4c0 4.2-3.4 7.6-7.6 7.6h-4.8c-4.2 0-7.6-3.4-7.6-7.6Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M32.4 21.4h2.4c2.6 0 4.4 1.8 4.4 4.2s-1.8 4.2-4.4 4.2h-2.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M18.4 9.4c-1 1.4-1 2.8 0 4.2M24.4 9.4c-1 1.4-1 2.8 0 4.2" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  "sleep": (c) => (
    <>
      <path d="M35.4 28.4c-8 3.6-16.4-.4-18.6-8.4-1.6 5.6 2.6 13.2 9.4 14.6 4.6 1 8.6-1.2 9.2-6.2Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M30.4 10.4h6.4l-6.4 5.6h6.4M19.4 6.4h4.6l-4.6 4h4.6" stroke={c} strokeWidth={1.6} opacity={0.7} {...S} />
    </>
  ),
  wave: (c) => (
    <>
      <path d="M14.6 24.4c1.6-2.4 3.6-3.4 5.4-2.4 1.6.9 1.4 2.8 1 4.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M20.6 26.4V13.4c0-1.4 1-2.4 2.2-2.4s2.2 1 2.2 2.4v8.6M25 22.4V10.4c0-1.4 1-2.4 2.2-2.4s2.2 1 2.2 2.4v11.6M29.4 23.4v-8.6c0-1.4 1-2.4 2.2-2.4s2.2 1 2.2 2.4v12.4c0 6.4-3.6 11.4-9.4 11.4-5 0-8.2-3-10.2-8.4" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  hands: (c) => (
    <>
      <path d="M24 36.4V22.4M24 22.4 18.4 14c-.8-1.2-.4-2.6.8-3.2 1.2-.6 2.4-.2 3.2 1l4.4 6.6M24 22.4 29.6 14c.8-1.2 2-1.6 3.2-1 1.2.6 1.6 2 .8 3.2l-5.6 8.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M14.4 26.4c.6 6.4 4.4 10.6 9.6 10.6s9-4.2 9.6-10.6" stroke={c} strokeWidth={1.8} opacity={0.6} {...S} />
    </>
  ),
  muscle: (c) => (
    <>
      <path d="M10 20.4c4.4-2 7.4-.4 9.4 3 1.6 2.8 3 4.6 6 4.6 4.6 0 8.6-3 12.6-8.6 1.4 6-2 12-8 13.6-4.6 1.2-8-.6-10.6-4-1.4-1.8-2.6-3-4.4-3.4-2.4-.6-4-.6-5-5.2Z" stroke={c} strokeWidth={2} {...S} />
      <path d="M28.6 22.4c1.6-2.6 3.6-4 6.2-4.4" stroke={c} strokeWidth={1.6} opacity={0.6} {...S} />
    </>
  ),
  camera: (c) => (
    <>
      <path d="M9.4 15.4h8l3-4.4h7.2l3 4.4h8c1.2 0 2 .8 2 2v17c0 1.2-.8 2-2 2H9.4c-1.2 0-2-.8-2-2v-17c0-1.2.8-2 2-2Z" stroke={c} strokeWidth={2.1} {...S} />
      <circle cx="24" cy="25.4" r="6.4" stroke={c} strokeWidth={2} {...S} />
    </>
  ),
  compassRose: (c) => (
    <>
      <circle cx="24" cy="24" r="15.4" stroke={c} strokeWidth={2} {...S} />
      <path d="M24 8.4v3M24 36.6v3M8.4 24h3M36.6 24h3" stroke={c} strokeWidth={1.8} {...S} />
      <path d="M29.6 18.4 26.8 26l-7.6 2.8 2.8-7.6Z" stroke={c} strokeWidth={1.8} {...S} />
    </>
  ),
  scaleup: (c) => (
    <>
      <path d="M11.4 36.6h25.2" stroke={c} strokeWidth={2.2} {...S} />
      <path d="M17.4 36.4V25.6M24 36.4V18.4M30.6 36.4V12.4" stroke={c} strokeWidth={2.8} {...S} />
      <path d="M27.4 12.4h6.4v6.4" stroke={c} strokeWidth={1.8} opacity={0.6} {...S} />
    </>
  ),
};

export const DOODLE_NAMES = Object.keys(ICONS);

/* ────────────────────────────────────────────────────────────
   Doodle — 기본 아이콘 컴포넌트
   ──────────────────────────────────────────────────────────── */
export function Doodle({ name = "sparkle", size = 18, tone, className = "", style = {}, title, strokeWidth }) {
  const draw = ICONS[name] || ICONS.sparkle;
  const color = tone || "currentColor";
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : "true"}
      aria-label={title || undefined}
      className={`cf-doodle ${className}`.trim()}
      style={{ display: "inline-block", verticalAlign: "-0.16em", flexShrink: 0, ...style }}
      strokeWidth={strokeWidth}
    >
      {title ? <title>{title}</title> : null}
      {draw(color)}
    </svg>
  );
}

/* ────────────────────────────────────────────────────────────
   DiceFace — 주사위 눈금
   ──────────────────────────────────────────────────────────── */
const PIP_MAP = {
  1: [[24, 24]],
  2: [[16.5, 16.5], [31.5, 31.5]],
  3: [[15.5, 15.5], [24, 24], [32.5, 32.5]],
  4: [[16.5, 16.5], [31.5, 16.5], [16.5, 31.5], [31.5, 31.5]],
  5: [[16.5, 16.5], [31.5, 16.5], [24, 24], [16.5, 31.5], [31.5, 31.5]],
  6: [[16.5, 15], [31.5, 15], [16.5, 24], [31.5, 24], [16.5, 33], [31.5, 33]],
};

export function DiceFace({ value = 1, size = 44, tone = INK.emerald, tilt = 0, wash = true }) {
  const pips = PIP_MAP[value] || PIP_MAP[1];
  const t = tilt || (value % 2 === 0 ? -2.5 : 2);
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" style={{ display: "block" }}>
      <g transform={`rotate(${t} 24 24)`}>
        {wash && (
          <path
            d="M11.4 8.6h24.4c1.6 0 2.8 1.2 2.9 2.8l.8 25.2c.1 1.6-1.2 2.9-2.8 2.9H11.6c-1.6 0-2.9-1.3-2.8-2.9l.8-25.2c.1-1.6 1.2-2.8 2.8-2.8Z"
            fill={tone}
            opacity="0.1"
          />
        )}
        <path
          d="M11.4 8.6h24.4c1.6 0 2.8 1.2 2.9 2.8l.8 25.2c.1 1.6-1.2 2.9-2.8 2.9H11.6c-1.6 0-2.9-1.3-2.8-2.9l.8-25.2c.1-1.6 1.2-2.8 2.8-2.8Z"
          fill="#FFFFFF"
          fillOpacity="0.55"
          stroke={tone}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {pips.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="3.4" fill={tone} />
        ))}
      </g>
    </svg>
  );
}

/* ────────────────────────────────────────────────────────────
   CellDoodle — 보드 칸 종류별 드로잉
   ──────────────────────────────────────────────────────────── */
const CELL_DOODLE = {
  OPPORTUNITY: "target",
  DOODAD: "gift",
  CHARITY: "handshake",
  BABY: "baby",
  DOWNSIZED: "arrow-down",
  MARKET: "chart-bars",
  PAYDAY: "money-bag",
};

export function CellDoodle({ type, size = 16, tone }) {
  const name = CELL_DOODLE[type] || "sparkle";
  const colors = {
    OPPORTUNITY: INK.emerald,
    DOODAD: INK.rose,
    CHARITY: INK.plum,
    BABY: INK.blue,
    DOWNSIZED: INK.clay,
    MARKET: INK.blue,
    PAYDAY: INK.goldDeep,
  };
  return <Doodle name={name} size={size} tone={tone || colors[type] || INK.emerald} />;
}

/* ────────────────────────────────────────────────────────────
   DoodleText — 문자열 안의 이모지를 드로잉으로 바꿔 렌더
   ──────────────────────────────────────────────────────────── */
const EMOJI_MAP = {
  "🎲": "dice",
  "🎯": "target",
  "🛍️": "gift",
  "🛍": "gift",
  "🤝": "handshake",
  "👶": "baby",
  "⬇️": "arrow-down",
  "⬇": "arrow-down",
  "📊": "chart-bars",
  "📈": "chart-up",
  "📉": "chart-down",
  "💰": "money-bag",
  "💵": "cash",
  "💸": "cash",
  "💳": "card",
  "🏦": "bank",
  "🏠": "house",
  "🏡": "house",
  "🏪": "shop",
  "🏢": "apartment",
  "🏭": "factory",
  "💼": "briefcase",
  "📋": "clipboard",
  "📝": "memo",
  "📖": "book",
  "📚": "book",
  "📅": "calendar",
  "🗺️": "map",
  "🧭": "compass",
  "🎓": "cap",
  "🏆": "trophy",
  "🥇": "medal",
  "🥈": "medal",
  "🥉": "medal",
  "🏅": "medal",
  "👑": "crown",
  "⭐": "star",
  "🌟": "star",
  "✨": "sparkle",
  "💎": "gem",
  "🎉": "party",
  "🎊": "party",
  "🎁": "gift",
  "🎈": "balloon",
  "✅": "check",
  "☑️": "check",
  "✓": "check-simple",
  "✔️": "check-simple",
  "❌": "cross",
  "❎": "cross",
  "✖️": "cross",
  "⚠️": "warning",
  "⚠": "warning",
  "💡": "bulb",
  "❓": "question",
  "❔": "question",
  "ℹ️": "info",
  "🔒": "lock",
  "🔐": "lock",
  "🔓": "key",
  "🔑": "key",
  "🛡️": "shield",
  "🛡": "shield",
  "👀": "eyes",
  "👁️": "eye",
  "👤": "user",
  "👥": "users",
  "👔": "tie",
  "👣": "footprint",
  "💬": "chat",
  "📣": "megaphone",
  "📤": "share",
  "🔗": "link",
  "🌐": "globe",
  "📱": "phone",
  "🍎": "apple",
  "📧": "mail",
  "📮": "mail",
  "📨": "mail",
  "🔄": "refresh",
  "💾": "save",
  "⚙️": "gear",
  "⚙": "gear",
  "🔧": "wrench",
  "🗑️": "trash",
  "🗑": "trash",
  "✏️": "pen",
  "✏": "pen",
  "🔍": "search",
  "📁": "folder",
  "⏱️": "timer",
  "⏱": "timer",
  "⏰": "clock",
  "⌛": "hourglass",
  "⏳": "hourglass",
  "💤": "sleep",
  "🚀": "rocket",
  "🌱": "sprout",
  "🔥": "fire",
  "🐷": "piggy",
  "💚": "heart",
  "💙": "heart",
  "❤️": "heart",
  "🫶": "hands",
  "🙌": "hands",
  "👋": "wave",
  "💪": "muscle",
  "⚓": "anchor",
  "⛺": "tent",
  "🦅": "eagle",
  "⚖️": "scales",
  "⚖": "scales",
  "🎟️": "ticket",
  "🎟": "ticket",
  "☕": "coffee",
  "🏁": "flag",
  "🚩": "flag",
  "🏷️": "ticket",
  "🏷": "ticket",
  "📌": "target",
  "📎": "link",
  "🆕": "sparkle",
  "🔔": "megaphone",
  "🛒": "shop",
  "🚗": "card",
  "🍀": "sprout",
  "🌈": "party",
  "🔮": "gem",
  "💭": "chat",
  "🗣️": "megaphone",
  "🙂": "user",
  "😕": "question",
  "🎮": "dice",
  "🎭": "users",
  "🎪": "party",
  "🥊": "muscle",
  "🚨": "warning",
  "⚡": "fire",
  "📢": "megaphone",
  "💜": "heart",
  "❤": "heart",
  "🌞": "star",
  "☀️": "star",
  "🕐": "clock",
  "🕑": "clock",
  "🦉": "compassRose",
  "🧩": "gem",
  "🏹": "target",
  "🧠": "bulb",
  "🪙": "coin",
  "💴": "cash",
  "🗓️": "calendar",
  "🗓": "calendar",
  "🔎": "search",
  "🖊️": "pen",
  "🖍️": "pen",
  "📏": "scaleup",
  "📐": "scaleup",
  "🏗️": "factory",
  "🧾": "memo",
  "🎫": "ticket",
  "🏨": "apartment",
  "🏬": "shop",
  "🏦": "bank",
};

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u;

export function hasEmoji(text) {
  return typeof text === "string" && EMOJI_RE.test(text);
}

export function stripEmoji(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/**
 * 문자열을 훑어 이모지 자리에 <Doodle>을 끼워 넣는다.
 * tone을 주면 아이콘 색을 통일한다.
 */
export function DoodleText({ text, children, size = 14, tone, className = "", style = {} }) {
  const source = text != null ? String(text) : children != null ? String(children) : "";
  if (!hasEmoji(source)) return <span className={className} style={style}>{source}</span>;

  const parts = [];
  let buf = "";
  let key = 0;
  const chars = Array.from(source);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (EMOJI_RE.test(ch)) {
      // 이모지 + 변형선택자 묶음
      const name = EMOJI_MAP[ch + (chars[i + 1] === "\uFE0F" ? "\uFE0F" : "")] || EMOJI_MAP[ch];
      if (chars[i + 1] === "\uFE0F") i += 1;
      if (buf) {
        parts.push(<span key={`t${key++}`}>{buf}</span>);
        buf = "";
      }
      if (name) {
        parts.push(
          <Doodle
            key={`d${key++}`}
            name={name}
            size={size}
            tone={tone}
            style={{ margin: "0 1px", verticalAlign: "-0.18em" }}
          />
        );
      }
    } else if (ch === "\u200D") {
      // ZWJ 는 무시
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push(<span key={`t${key++}`}>{buf}</span>);
  return <span className={className} style={style}>{parts}</span>;
}
