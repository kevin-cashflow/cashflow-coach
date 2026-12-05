"use client";

import { TIERS, getTierByCount, getNextTierProgress } from "@/lib/tier";
import { Doodle } from "./Drawings";

/**
 * 🏆 티어 배지 (Phase B Day 3 - 10단계 확장)
 *
 * Props:
 * - playCount: 플레이 횟수 (count로 자동 티어 결정)
 * - tierKey: 직접 tier 키 지정 (brown, silver, ...)
 * - size: "xs" | "sm" | "md" | "lg"
 * - showName: 이름도 표시할지
 */
export default function TierBadge({ playCount, tierKey, size = "sm", showName = true }) {
  let tier;
  if (tierKey) {
    tier = TIERS.find(t => t.key === tierKey) || TIERS[0];
  } else if (typeof playCount === "number") {
    if (playCount < 1) return null; // 플레이 기록 없으면 표시 안 함
    tier = getTierByCount(playCount);
  } else {
    return null;
  }

  const sizes = {
    xs: { fontSize: 10, padding: "1px 4px", gap: 2 },
    sm: { fontSize: 11, padding: "2px 7px", gap: 3 },
    md: { fontSize: 14, padding: "4px 10px", gap: 4 },
    lg: { fontSize: 18, padding: "6px 14px", gap: 5 },
  };
  const style = sizes[size] || sizes.sm;
  // 뱃지 글자는 밝은 배지 바탕(연노랑·연회색)에서도 읽히도록 진한 톤을 쓴다.
  const ink = tier.textColor || tier.color;

  return (
    <span style={{
      ...style,
      display: "inline-flex",
      alignItems: "center",
      borderRadius: 6,
      background: tier.bgColor,
      border: `1px solid ${ink}55`,
      color: ink,
      fontWeight: 800,
      whiteSpace: "nowrap",
      lineHeight: 1,
    }}>
      <Doodle name={tier.doodle || "medal"} size={style.fontSize + 3} tone={ink} />
      {showName && <span style={{ fontSize: style.fontSize - 1 }}>{tier.name}</span>}
    </span>
  );
}

// ─── 티어 진행도 카드 (프로필/랭킹에서 사용) ───
export function TierProgressCard({ playCount }) {
  const { current, next, remaining, percentInTier } = getNextTierProgress(playCount || 0);
  
  return (
    <div style={{
      padding: 16,
      borderRadius: 12,
      background: `linear-gradient(135deg, ${current.bgColor}, var(--surface))`,
      border: `1px solid ${current.color}40`,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <div style={{ display: "flex", justifyContent: "center" }}><Doodle name={current.doodle || "medal"} size={36} tone={current.textColor || current.color} /></div>
        <div>
          <div style={{ fontSize: 18, fontWeight: 900, color: current.textColor || current.color }}>
            {current.name}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
            {playCount || 0}회 플레이
          </div>
        </div>
      </div>
      
      {/* 진행 바 */}
      {next && (
        <>
          <div style={{
            height: 6,
            borderRadius: 3,
            background: "var(--border)",
            overflow: "hidden",
            marginBottom: 8,
          }}>
            <div style={{
              height: "100%",
              width: `${percentInTier}%`,
              background: `linear-gradient(90deg, ${current.color}, ${next.color})`,
              transition: "width 0.3s",
            }} />
          </div>
          <div style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 6,
            fontSize: 11,
            color: "var(--text-3)",
          }}>
            <Doodle name={next.doodle || "medal"} size={14} tone={next.color} />
            <span>{next.name}까지 <strong style={{ color: "var(--text-1)" }}>{remaining}회</strong> 남음</span>
          </div>
        </>
      )}
      
      {!next && (
        <div style={{ fontSize: 11, color: "#7A5A00", textAlign: "center" }}>
           최고 티어 달성!
        </div>
      )}
    </div>
  );
}
