"use client";

// 삽화 이미지 — 기본은 화면에 들어올 때 받아 온다(lazy).
// 첫 화면의 대표 그림처럼 바로 보여야 하는 것은 priority를 준다.
export function Illustration({ src, alt = "", style = {}, className = "", priority = false }) {
  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={alt ? undefined : "true"}
      className={`cf-illust ${className}`.trim()}
      style={style}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
    />
  );
}

export function BrandMark({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill="#E8F1EC" />
      <circle cx="24" cy="24" r="21" stroke="#2E6F5E" strokeOpacity="0.18" strokeWidth="1.5" />
      <path
        d="M14 30.5c3.2 0 5-1.3 6.6-4.2 1.9-3.4 3.5-6.9 6.1-8.6"
        stroke="#2E6F5E"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path d="M26.5 16.5h7v7" stroke="#C98A1E" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M33.5 16.5l-6.6 6.6" stroke="#C98A1E" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="14" cy="30.5" r="2.6" fill="#C98A1E" />
      <path d="M12 34.5h24" stroke="#2E6F5E" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.35" />
    </svg>
  );
}
