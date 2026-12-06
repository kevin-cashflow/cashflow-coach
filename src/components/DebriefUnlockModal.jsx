"use client";

import { useState, useEffect, useRef } from "react";

// ─────────────────────────────────────────────────────────────
// 디브리핑 잠금 해제 팝업
//
// 디브리핑을 새로 생성할 때 4자리 진행 비밀번호를 확인한다.
// (2026-12-06 단일 스토리형 개편 — 티어가 없어져 이름·가격 없이 한 번만 확인한다)
//   · 비밀번호 = 현재 시각 24시간제 HHMM 을 2자리씩 만든 뒤 뒤집은 4자리
//     (예: 14:45 → "1445" → "5441", 09:05 → "0905" → "5090")
//   · 화면에는 규칙을 힌트로 노출하지 않는다.
//   · 분이 바뀌는 순간에 막 입력한 경우를 위해 직전 분까지 허용한다.
// ─────────────────────────────────────────────────────────────

const toCode = (date) => {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}${mm}`.split("").reverse().join("");
};

export const isValidDebriefCode = (input, now = new Date()) => {
  const value = String(input || "").trim();
  if (!/^\d{4}$/.test(value)) return false;
  const prev = new Date(now.getTime() - 60 * 1000);
  return value === toCode(now) || value === toCode(prev);
};

export default function DebriefUnlockModal({
  tier = {},
  submitting = false,
  onConfirm,
  onCancel,
}) {
  const {
    name = "유료 디브리핑",
    price = "",
    model = "",
    chars = "",
    time = "",
    desc = "",
  } = tier;

  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [shake, setShake] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onEsc = (e) => { if (e.key === "Escape") onCancel?.(); };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onCancel]);

  const submit = () => {
    const value = code.trim();
    if (!value) {
      setError("비밀번호를 입력해주세요.");
      return;
    }
    if (!isValidDebriefCode(value)) {
      setError("비밀번호가 맞지 않습니다. 다시 확인해 주세요.");
      setCode("");
      setShake(true);
      setTimeout(() => setShake(false), 400);
      inputRef.current?.focus();
      return;
    }
    setError("");
    onConfirm?.();
  };

  const handleChange = (e) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
    setCode(digits);
    if (error) setError("");
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  const chips = [
    model && { label: model, tone: "#3A6EA5" },
    chars && { label: chars, tone: "#2E6F5E" },
    time && { label: time, tone: "#8A6410" },
  ].filter(Boolean);

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onCancel?.(); }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(40, 32, 20, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 18,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 404,
          borderRadius: 20,
          border: "1px solid #E6DDC8",
          background: "linear-gradient(165deg, #FFFDF7 0%, #F8F2E4 100%)",
          boxShadow: "0 24px 60px rgba(50, 40, 20, 0.28)",
          padding: "22px 20px 20px",
          transform: shake ? "translateX(0)" : "none",
          animation: shake ? "cfDebriefShake 0.36s ease-in-out" : "none",
        }}
      >
        <style>{`
          @keyframes cfDebriefShake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-7px); }
            40% { transform: translateX(6px); }
            60% { transform: translateX(-4px); }
            80% { transform: translateX(3px); }
          }
        `}</style>

        <div style={{
          fontSize: 9.5, fontWeight: 800, letterSpacing: 2,
          color: "#B87A14", marginBottom: 6,
        }}>
          DEBRIEF
        </div>

        <div style={{
          fontSize: 18, fontWeight: 900, color: "#2E2A22",
          letterSpacing: -0.3, marginBottom: 10,
        }}>
          {name}
        </div>

        {price && (
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 22, fontWeight: 900, color: "#2E6F5E", letterSpacing: -0.5 }}>
              {price}
            </span>
            <span style={{ fontSize: 10, color: "#8A8272" }}>1회 생성</span>
          </div>
        )}

        {chips.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
            {chips.map((c) => (
              <span
                key={c.label}
                style={{
                  fontSize: 9.5, fontWeight: 700, color: c.tone,
                  background: `${c.tone}14`,
                  border: `1px solid ${c.tone}30`,
                  borderRadius: 999,
                  padding: "3px 8px",
                }}
              >
                {c.label}
              </span>
            ))}
          </div>
        )}

        {desc && (
          <div style={{
            fontSize: 11.5, lineHeight: 1.75, color: "#5B5446",
            whiteSpace: "pre-line", marginBottom: 14,
          }}>
            {desc}
          </div>
        )}

        <div style={{ marginBottom: 6 }}>
          <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: "#7A7364", marginBottom: 6 }}>
            진행 비밀번호 (4자리)
          </label>
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={code}
            onChange={handleChange}
            onKeyDown={onKeyDown}
            placeholder=""
            aria-label="진행 비밀번호 4자리"
            disabled={submitting}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "12px 14px",
              borderRadius: 12,
              border: `1.5px solid ${error ? "#C86D51" : "#DCD2BC"}`,
              background: "#FFFEFA",
              color: "#2E2A22",
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: 10,
              textAlign: "center",
              outline: "none",
            }}
          />
        </div>

        <div style={{ fontSize: 9.5, color: "#8A8272", lineHeight: 1.6, marginBottom: 12 }}>
          비밀번호는 진행 코치가 안내합니다.
        </div>

        {error && (
          <div style={{
            marginBottom: 12,
            padding: "9px 12px",
            borderRadius: 10,
            background: "#C86D5114",
            border: "1px solid #C86D5150",
            color: "#A9533A",
            fontSize: 11,
            lineHeight: 1.5,
          }}>
            {error}
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={onCancel}
            disabled={submitting}
            style={{
              flex: 1,
              padding: "12px 0",
              borderRadius: 12,
              border: "1px solid #DCD2BC",
              background: "transparent",
              color: "#7A7364",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: submitting ? "not-allowed" : "pointer",
            }}
          >
            취소
          </button>
          <button
            onClick={submit}
            disabled={submitting}
            style={{
              flex: 2,
              padding: "12px 0",
              borderRadius: 12,
              border: "none",
              background: submitting
                ? "#A9B7AE"
                : "linear-gradient(135deg, #2E6F5E, #3F8C75)",
              color: "#fff",
              fontSize: 12.5,
              fontWeight: 800,
              cursor: submitting ? "not-allowed" : "pointer",
              boxShadow: "0 6px 16px rgba(46, 111, 94, 0.22)",
            }}
          >
            {submitting ? "생성 중..." : "확인"}
          </button>
        </div>
      </div>
    </div>
  );
}
