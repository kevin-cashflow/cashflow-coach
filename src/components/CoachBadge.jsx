"use client";

import { Doodle } from "./Drawings";

/**
 * 🎓 코칭딜러 자격 뱃지 (Phase B Day 2)
 *
 * credential 종류:
 * - 'master': 🎓 마스터 코칭딜러 (금색)
 * - 'dealer': 🎯 코칭딜러 (블루)
 *
 * Props:
 * - credential: 'master' | 'dealer' | null
 * - size: "xs" | "sm" | "md" | "lg"
 * - showName: 이름도 표시할지 (기본 true)
 */
export default function CoachBadge({ credential, size = "sm", showName = true }) {
  if (!credential) return null;

  const configs = {
    master: {
      icon: "cap",
      name: "마스터 강사",
      color: "#6F4A05",
      bgColor: "#F2DFA8",
      borderColor: "#B8860B70",
      glow: "none",
    },
    dealer: {
      icon: "briefcase",
      name: "코칭딜러",
      color: "#1F4E7A",
      bgColor: "#D8E7F6",
      borderColor: "#3A6EA560",
      glow: "none",
    },
  };

  const cfg = configs[credential];
  if (!cfg) return null;

  const sizes = {
    xs: { fontSize: 10, padding: "1px 4px", gap: 2 },
    sm: { fontSize: 11, padding: "2px 7px", gap: 3 },
    md: { fontSize: 14, padding: "4px 10px", gap: 4 },
    lg: { fontSize: 18, padding: "6px 14px", gap: 5 },
  };
  const style = sizes[size] || sizes.sm;

  return (
    <span style={{
      ...style,
      display: "inline-flex",
      alignItems: "center",
      borderRadius: 6,
      background: cfg.bgColor,
      border: `1px solid ${cfg.borderColor}`,
      color: cfg.color,
      fontWeight: 800,
      whiteSpace: "nowrap",
      lineHeight: 1,
      boxShadow: cfg.glow,
    }}>
      <Doodle name={cfg.icon} size={13} tone={cfg.color} />
      {showName && <span style={{ fontSize: style.fontSize - 1 }}>{cfg.name}</span>}
    </span>
  );
}

// 자격 이름 (외부에서 사용)
export const CREDENTIAL_NAMES = {
  master: "🎓 마스터 강사",
  dealer: "🎯 코칭딜러",
};

export function getCredentialConfig(credential) {
  const configs = {
    master: { icon: "cap", name: "마스터 강사", color: "#6F4A05" },
    dealer: { icon: "briefcase", name: "코칭딜러", color: "#1F4E7A" },
  };
  return configs[credential] || null;
}
