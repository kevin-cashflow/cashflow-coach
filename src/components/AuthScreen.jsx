"use client";

import { useState } from "react";
import { signIn, signUp, sendPasswordReset } from "@/lib/auth";
import { BrandMark, Illustration } from "./Illustration";
import styles from "./AuthScreen.module.css";

/**
 * 로그인 / 회원가입 / 게스트 선택 화면
 *
 * Props:
 * - onGuestMode: 게스트로 진행 시 호출
 * - onAuthSuccess: 로그인/가입 성공 시 호출
 */
export default function AuthScreen({ onGuestMode, onAuthSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "signup" | "reset"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [resetSent, setResetSent] = useState(false);

  const resetMessages = () => {
    setError("");
    setInfo("");
  };

  const handleSubmit = async () => {
    resetMessages();

    // 기본 유효성 검사
    if (!email || !password) {
      setError("이메일과 비밀번호를 입력해주세요.");
      return;
    }
    if (password.length < 6) {
      setError("비밀번호는 최소 6자 이상이어야 합니다.");
      return;
    }
    if (mode === "signup" && !displayName.trim()) {
      setError("닉네임을 입력해주세요.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        await signUp({ email, password, displayName });
        setInfo("가입이 완료되었습니다! 자동으로 로그인됩니다.");
        // 회원가입 직후 자동 로그인 (Confirm email OFF 상태 기준)
        await signIn({ email, password });
      } else {
        await signIn({ email, password });
      }
      onAuthSuccess?.();
    } catch (e) {
      console.error("Auth error:", e);
      const msg = e.message || "";
      if (
        msg.includes("Failed to fetch") ||
        msg.includes("NetworkError") ||
        msg.includes("타임아웃") ||
        msg.includes("fetch")
      ) {
        setError(
          "서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요. (문제가 계속되면 관리자에게 문의해주세요)"
        );
      } else if (msg.includes("Invalid login credentials")) {
        setError("이메일 또는 비밀번호가 일치하지 않습니다.");
      } else if (msg.includes("already registered") || msg.includes("User already")) {
        setError("이미 가입된 이메일입니다. 로그인을 시도해주세요.");
      } else if (msg.includes("Email not confirmed")) {
        setError("이메일 인증이 필요합니다. 메일함을 확인해주세요.");
      } else if (msg.includes("weak password") || msg.includes("Password should")) {
        setError("비밀번호가 너무 약합니다. 6자 이상 입력해주세요.");
      } else {
        setError(msg || "오류가 발생했습니다. 다시 시도해주세요.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    resetMessages();
    if (!email.trim()) {
      setError("가입한 이메일을 입력해주세요.");
      return;
    }
    setLoading(true);
    try {
      await sendPasswordReset(email.trim());
      setResetSent(true);
      setInfo("재설정 메일을 보냈습니다. 메일함을 확인해 주세요.");
    } catch (e) {
      const msg = e?.message || "";
      if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("fetch")) {
        setError("서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.");
      } else if (msg.includes("rate limit") || msg.includes("too many")) {
        setError("요청이 너무 잦습니다. 잠시 후 다시 시도해주세요.");
      } else {
        setError(msg || "재설정 메일을 보내지 못했습니다. 이메일 주소를 확인해주세요.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key !== "Enter" || loading) return;
    if (mode === "reset") handleReset();
    else handleSubmit();
  };

  const goLogin = () => {
    setMode("login");
    setResetSent(false);
    resetMessages();
  };

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        {/* ── 데스크톱 왼쪽 패널 ── */}
        <aside className={styles.hero}>
          <div className={styles.heroTop}>
            <BrandMark size={36} />
            <div>
              <div className={styles.brandName}>캐쉬플로우 코칭</div>
              <div className={styles.brandSub}>국제캐쉬플로우강사협회</div>
            </div>
          </div>

          <div className={styles.heroArt}>
            <Illustration src="/illustrations/hero-path.webp" className="cf-illust--fade" alt="쥐경주를 벗어나 패스트트랙으로 향하는 보드게임 말" priority />
          </div>

          <div className={styles.heroCopy}>
            <h1>
              쥐경주에서,
              <br />
              패스트트랙으로.
            </h1>
            <p>
              24칸을 20턴 동안 굴려 보며 내 선택이 현금흐름을 어떻게 바꾸는지 확인하고,
              마지막에 AI 코치와 함께 되짚어 봅니다.
            </p>
          </div>
        </aside>

        {/* ── 폼 카드 ── */}
        <div className={styles.card}>
          <div className={styles.banner}>
            <Illustration src="/illustrations/hero-path.webp" alt="" />
          </div>

          <div className={styles.head}>
            <div className={styles.badge}>COACHING SIMULATOR</div>
            <div className={styles.title}>
              {mode === "reset" ? "비밀번호 재설정" : "캐쉬플로우 코칭"}
            </div>
            <div className={styles.subtitle}>
              {mode === "reset"
                ? "가입한 이메일로 재설정 링크를 보내 드립니다"
                : "로버트 기요사키 공식 한국 파트너"}
            </div>
          </div>

          {mode === "reset" ? (
            <>
              <button type="button" onClick={goLogin} className={styles.backLink}>
                ← 로그인으로
              </button>

              <div className={styles.field}>
                <label className={styles.label}>가입한 이메일</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className={styles.input}
                />
              </div>

              {error && <div className={`${styles.alert} ${styles.alertError}`}>{error}</div>}
              {info && <div className={`${styles.alert} ${styles.alertInfo}`}>{info}</div>}

              <button
                type="button"
                onClick={handleReset}
                disabled={loading}
                className={`${styles.primary} ${loading ? styles.primaryDisabled : ""}`}
              >
                {loading ? "보내는 중..." : resetSent ? "재설정 메일 다시 받기" : "재설정 메일 받기"}
              </button>

              {resetSent && (
                <div className={styles.note}>
                   메일의 링크를 누르면 새 비밀번호를 정할 수 있어요. 메일이 보이지 않으면 스팸함도
                  함께 확인해 주세요.
                </div>
              )}
            </>
          ) : (
            <>
              <div className={styles.tabs}>
                <button
                  type="button"
                  onClick={() => { setMode("login"); resetMessages(); }}
                  className={`${styles.tab} ${mode === "login" ? styles.tabActive : ""}`}
                >
                  로그인
                </button>
                <button
                  type="button"
                  onClick={() => { setMode("signup"); resetMessages(); }}
                  className={`${styles.tab} ${mode === "signup" ? styles.tabActive : ""}`}
                >
                  회원가입
                </button>
              </div>

              {mode === "signup" && (
                <div className={styles.field}>
                  <label className={styles.label}>닉네임</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="랭킹에 표시될 이름"
                    className={styles.input}
                  />
                </div>
              )}

              <div className={styles.field}>
                <label className={styles.label}>이메일</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <div className={styles.labelRow}>
                  <label className={styles.label}>비밀번호 (6자 이상)</label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => { setMode("reset"); setResetSent(false); resetMessages(); }}
                      className={styles.linkButton}
                    >
                      비밀번호를 잊으셨나요?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="••••••••"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  className={styles.input}
                />
              </div>

              {error && <div className={`${styles.alert} ${styles.alertError}`}>{error}</div>}
              {info && <div className={`${styles.alert} ${styles.alertInfo}`}>{info}</div>}

              <button
                type="button"
                onClick={handleSubmit}
                disabled={loading}
                className={`${styles.primary} ${loading ? styles.primaryDisabled : ""}`}
              >
                {loading ? "처리 중..." : mode === "signup" ? "가입하고 시작" : "로그인"}
              </button>

              <div className={styles.divider}>
                <div className={styles.dividerLine} />
                <span className={styles.dividerText}>또는</span>
                <div className={styles.dividerLine} />
              </div>

              <button type="button" onClick={() => onGuestMode?.()} className={styles.guest}>
                 게스트로 체험하기 (시뮬레이션만)
              </button>

              <div className={styles.note}>
                 게스트 모드는 시뮬레이션만 체험 가능하며 기록이 저장되지 않습니다. 플레이·대회
                모드와 랭킹 참여를 위해서는 회원가입해주세요.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
