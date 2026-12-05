"use client";

import { useEffect, useRef } from "react";
import { Doodle } from "./Drawings";

/**
 * ActionConfirmDialog — 시뮬레이션 "실행" 직전 확인 팝업
 *
 * 턴 확정·매수·매각·대출·상환처럼 게임 상태가 바뀌는 실행 버튼을 누르면
 * 바로 반영하지 않고 한 번 더 묻는다. [실행]을 눌렀을 때만 onConfirm이 불린다.
 *
 * Props:
 * - title: 실행 이름 (예: "턴 12 기록 · 매수")
 * - summary: [{ label, value, tone }] 실행 요약 행
 * - note: 강조 안내 문구 (선택)
 * - warning: 주의 문구 (선택)
 * - confirmLabel: 실행 버튼 문구 (기본 "실행")
 * - onConfirm / onCancel
 */
export default function ActionConfirmDialog({
  title = "실행 확인",
  summary = [],
  note,
  warning,
  confirmLabel = "실행",
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);

  useEffect(() => {
    // 실수로 Enter를 눌러도 바로 실행되지 않도록 취소 버튼에 초점을 둔다.
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const rows = (summary || []).filter((r) => r && r.value !== undefined && r.value !== null && r.value !== "");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel?.();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(48, 36, 20, 0.42)",
        backdropFilter: "blur(2px)",
        WebkitBackdropFilter: "blur(2px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 18,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 380,
          borderRadius: 18,
          padding: "20px 20px 16px",
          background: "linear-gradient(160deg, #FFFDF8 0%, #FBF4E4 100%)",
          border: "1px solid #E9DFCF",
          boxShadow: "0 26px 60px -28px rgba(48, 36, 20, 0.65)",
          maxHeight: "86vh",
          overflowY: "auto",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            fontSize: 10,
            fontWeight: 800,
            letterSpacing: 1.4,
            color: "#8C6412",
            marginBottom: 8,
          }}
        >
          <Doodle name="check-simple" size={12} tone="#8C6412" /> 한 번 더 확인
        </div>

        <h2 style={{ fontSize: 17, fontWeight: 900, color: "var(--text-1)", margin: "0 0 4px" }}>
          정말 실행하시겠습니까?
        </h2>
        <p style={{ fontSize: 11.5, color: "var(--text-3)", margin: "0 0 12px", lineHeight: 1.5 }}>
          {title}
        </p>

        {rows.length > 0 && (
          <div
            style={{
              borderRadius: 12,
              border: "1px solid #EADFC8",
              background: "rgba(255, 255, 255, 0.62)",
              padding: "10px 12px",
              marginBottom: 12,
            }}
          >
            {rows.map((r, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: i === 0 ? "0 0 6px" : "6px 0",
                  borderTop: i === 0 ? "none" : "1px dashed #E7DAC0",
                  fontSize: 11.5,
                }}
              >
                <span style={{ color: "var(--text-3)", flex: "0 0 auto" }}>{r.label}</span>
                <span
                  style={{
                    fontWeight: 800,
                    color: r.tone || "var(--text-1)",
                    textAlign: "right",
                    wordBreak: "keep-all",
                  }}
                >
                  {r.value}
                </span>
              </div>
            ))}
          </div>
        )}

        {warning && (
          <div
            style={{
              padding: "8px 10px",
              borderRadius: 10,
              background: "#9E443615",
              border: "1px solid #C0392B35",
              color: "#9E4436",
              fontSize: 11,
              fontWeight: 700,
              lineHeight: 1.5,
              marginBottom: 12,
            }}
          >
            {warning}
          </div>
        )}

        {note && (
          <div style={{ fontSize: 10, color: "var(--text-2)", lineHeight: 1.5, marginBottom: 12 }}>
            {note}
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button
            ref={cancelRef}
            type="button"
            onClick={() => onCancel?.()}
            style={{
              flex: 1,
              padding: "12px",
              borderRadius: 10,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text-2)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => onConfirm?.()}
            style={{
              flex: 2,
              padding: "12px",
              borderRadius: 10,
              border: "none",
              background: "linear-gradient(135deg, #3A6EA5, #6B5AA6)",
              color: "#fff",
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
              boxShadow: "0 10px 20px -14px rgba(58, 110, 165, 0.9)",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
