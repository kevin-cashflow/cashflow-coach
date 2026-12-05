"use client";

import { useState } from "react";
import { supabase, clearAuthLinkIntent } from "@/lib/supabase";
import { BrandMark } from "./Illustration";
import styles from "./PasswordRecoveryModal.module.css";

/**
 * 비밀번호 재설정 모달
 * - Supabase 메일의 재설정 링크로 돌아왔을 때 표시
 *   (implicit 흐름이므로 어떤 브라우저/기기에서 열어도 동작)
 * - supabase.auth.updateUser({ password })로 새 비밀번호 저장
 * - 링크가 만료·사용됨이면 initialError로 안내 화면을 보여준다
 */

// Supabase(영문) 오류 문구를 사용자가 읽을 수 있는 말로 바꾼다
function friendlyLinkError(message) {
  const m = String(message || "").toLowerCase();
  if (
    m.includes("expired") ||
    m.includes("invalid") ||
    m.includes("already") ||
    m.includes("used")
  ) {
    return "링크가 만료됐거나 이미 사용됐어요. 로그인 화면에서 재설정 메일을 다시 받아 주세요.";
  }
  return "재설정 링크를 처리하지 못했어요. 로그인 화면에서 재설정 메일을 다시 받아 주세요.";
}

export default function PasswordRecoveryModal({ onDone, initialError = "" }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const linkError = initialError ? friendlyLinkError(initialError) : "";
  // 재설정 링크를 실제로 처리하지 못한 경우(만료·사용됨)에는 입력란을 보여주지 않는다
  const showLinkError = Boolean(initialError) && !done;

  const submit = async () => {
    setError("");
    if (!password || password.length < 6) {
      setError("비밀번호는 최소 6자 이상이어야 합니다.");
      return;
    }
    if (password !== confirm) {
      setError("두 비밀번호가 서로 다릅니다.");
      return;
    }
    setLoading(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) throw err;
      // 여기서부터는 세션이 정상이므로 링크 흔적을 지워도 된다
      clearAuthLinkIntent();
      setDone(true);
    } catch (e) {
      const msg = e?.message || "";
      if (msg.includes("session") || msg.includes("JWT") || msg.includes("missing")) {
        setError("재설정 세션이 만료되었습니다. 로그인 화면에서 재설정 메일을 다시 받아주세요.");
      } else if (msg.includes("weak") || msg.includes("Password should")) {
        setError("비밀번호가 너무 약합니다. 더 길게 입력해주세요.");
      } else {
        setError(msg || "비밀번호를 변경하지 못했습니다. 잠시 후 다시 시도해주세요.");
      }
    } finally {
      setLoading(false);
    }
  };

  const finish = () => {
    // 1) 앱이 남긴 흔적 정리 (이전 버전의 localStorage 표시 포함)
    try {
      localStorage.removeItem("cashflow:pwRecovery");
    } catch {
      /* ignore */
    }
    clearAuthLinkIntent();

    // 2) 주소창에 남은 재설정 파라미터 정리
    //    implicit: #access_token=…&type=recovery  /  PKCE(옛 링크): ?code=…
    try {
      const url = new URL(window.location.href);
      [
        "code",
        "error",
        "error_code",
        "error_description",
        "type",
        "access_token",
        "refresh_token",
        "expires_in",
        "expires_at",
        "token_type",
        "provider_token",
      ].forEach((k) => url.searchParams.delete(k));
      url.hash = "";
      window.history.replaceState({}, "", url.pathname + (url.search || ""));
    } catch {
      /* ignore */
    }
    onDone?.();
  };

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="비밀번호 재설정">
      <div className={styles.card}>
        <div className={styles.top}>
          <BrandMark size={34} />
          <div>
            <div className={styles.brand}>캐쉬플로우 코칭</div>
            <div className={styles.brandSub}>국제캐쉬플로우강사협회</div>
          </div>
        </div>

        {showLinkError ? (
          <>
            <div className={styles.badge}>PASSWORD RESET</div>
            <div className={styles.title}>재설정 링크를 열 수 없어요</div>
            <div className={styles.desc}>{linkError}</div>
            <div className={styles.error}>
              메일이 오래됐거나 이미 한 번 사용된 링크예요. 새 메일을 받으면 다시 바꿀 수 있습니다.
            </div>
            <button type="button" onClick={finish} className={styles.primary}>
              로그인 화면으로
            </button>
          </>
        ) : done ? (
          <>
            <div className={styles.title}>비밀번호를 바꿨어요</div>
            <div className={styles.desc}>
              새 비밀번호로 다시 로그인할 수 있습니다.
              <br />
              이제 코칭을 이어가 볼까요?
            </div>
            <button type="button" onClick={finish} className={styles.primary}>
              코칭 이어가기
            </button>
          </>
        ) : (
          <>
            <div className={styles.badge}>PASSWORD RESET</div>
            <div className={styles.title}>새 비밀번호를 정해 주세요</div>
            <div className={styles.desc}>앞으로 로그인할 때 쓸 비밀번호입니다.</div>

            <div className={styles.field}>
              <label className={styles.label}>새 비밀번호 (6자 이상)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                className={styles.input}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.label}>새 비밀번호 확인</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !loading) submit();
                }}
                placeholder="••••••••"
                autoComplete="new-password"
                className={styles.input}
              />
            </div>

            {error && <div className={styles.error}>{error}</div>}

            <button
              type="button"
              onClick={submit}
              disabled={loading}
              className={styles.primary}
            >
              {loading ? "변경 중..." : "비밀번호 변경"}
            </button>
            <button type="button" onClick={finish} className={styles.skip}>
              나중에 할게요
            </button>
          </>
        )}
      </div>
    </div>
  );
}
