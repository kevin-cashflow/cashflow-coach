import "./globals.css";

export const metadata = {
  title: "캐쉬플로우 AI 코칭 · 디브리핑",
  description:
    "캐쉬플로우 보드게임을 24턴으로 압축해 굴려 보고, AI 코치와 함께 현금흐름·자산·습관을 되짚는 코칭 시뮬레이터.",
  applicationName: "캐쉬플로우 코칭",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "캐쉬플로우 코칭",
  },
  openGraph: {
    title: "캐쉬플로우 AI 코칭 · 디브리핑",
    description:
      "24칸 쥐경주를 굴려 보고, AI 코치와 함께 내 현금흐름을 되짚어 봅니다.",
    type: "website",
    locale: "ko_KR",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#faf6ee",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
