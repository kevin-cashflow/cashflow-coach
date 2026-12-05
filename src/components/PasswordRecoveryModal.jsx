"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { BrandMark } from "./Illustration";
import styles from "./PasswordRecoveryModal.module.css";

/**
 * 비밀번호 재설정 모달
 * - Supabase 메일의 재설정 링크로 돌아왔을 때(PASSWORD_RECOVERY) 표시
 * - supabase.auth.updateUser({ password })로 새 비밀번호 저장
 */
export default function PasswordRecoveryModal({ onDone }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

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
    try {
      localStorage.removeItem("cashflow:pwRecovery");
    } catch {
      /* ignore */
    }
    // 주소창에 남은 재설정 코드 정리
    try {
      const url = new URL(window.location.href);
      ["code", "error", "error_description", "type"].forEach((k) => url.searchParams.delete(k));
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

        {done ? (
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
