/**
 * 웹앱 매니페스트 — 홈 화면에 추가(안드로이드/크롬)할 때 쓰는 아이콘·이름·색.
 * 아이폰은 layout.js의 metadata.icons.apple(/apple-touch-icon.png)을 사용한다.
 */
export default function manifest() {
  return {
    name: "캐쉬플로우 AI 코칭 · 디브리핑",
    short_name: "캐쉬플로우",
    description:
      "캐쉬플로우 보드게임을 24턴으로 압축해 굴려 보고, AI 코치와 함께 현금흐름·자산·습관을 되짚는 코칭 시뮬레이터.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF6EE",
    theme_color: "#FAF6EE",
    lang: "ko",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
