"use client";

import React from "react";

/**
 * AppErrorBoundary — 화면 한 곳에서 예외가 나도 앱 전체가 멈추지 않게 잡아 준다.
 *
 * 2026-12-06: 디브리핑 결과를 그리다 예외가 한 번 나면 React가 트리 전체를 내려
 * 화면이 그대로 얼어붙었다(클릭·스크롤 모두 안 됨). 그 자리에 복구 카드를 띄우고,
 * 나머지 화면은 그대로 쓸 수 있게 감싼다.
 *
 * 사용:
 *   <AppErrorBoundary title="디브리핑 화면을 그리지 못했어요" onReset={...}>
 *     <InlineDebriefSection ... />
 *   </AppErrorBoundary>
 */
export default class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleReset = this.handleReset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    try {
      console.error("[AppErrorBoundary]", this.props.context || "", error, info?.componentStack);
    } catch { /* ignore */ }
  }

  handleReset() {
    this.setState({ error: null });
    try { this.props.onReset?.(); } catch { /* ignore */ }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const compact = this.props.compact !== false;
    return (
      <div
        style={{
          margin: compact ? "16px 0" : "40px auto",
          maxWidth: 520,
          padding: "18px 16px",
          borderRadius: 14,
          background: "linear-gradient(160deg, #FFFDF7 0%, #F8F2E4 100%)",
          border: "1px solid #E7DCC6",
          textAlign: "left",
        }}
      >
        <div style={{ fontSize: 13.5, fontWeight: 900, color: "#8C6412", marginBottom: 6 }}>
          {this.props.title || "이 화면을 그리는 중 문제가 생겼어요"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-2)", lineHeight: 1.6, marginBottom: 12 }}>
          저장된 기록은 그대로 있습니다. 아래 버튼을 누르면 다시 그려 보고,
          계속 그러면 새로고침해 주세요.
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            onClick={this.handleReset}
            style={{
              flex: 1, padding: "10px 12px", borderRadius: 10, border: "none",
              background: "linear-gradient(135deg, #2E7D63, #3A6EA5)", color: "#fff",
              fontSize: 12, fontWeight: 800, cursor: "pointer",
            }}
          >
            다시 그리기
          </button>
          <button
            type="button"
            onClick={() => {
              try { window.location.reload(); } catch { /* ignore */ }
            }}
            style={{
              flex: 1, padding: "10px 12px", borderRadius: 10,
              border: "1px solid var(--border)", background: "transparent",
              color: "var(--text-2)", fontSize: 12, fontWeight: 700, cursor: "pointer",
            }}
          >
            새로고침
          </button>
        </div>
      </div>
    );
  }
}
