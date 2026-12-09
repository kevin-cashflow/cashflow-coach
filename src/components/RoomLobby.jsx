"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  checkMasterHostStatus,
  createRoom,
  fetchRoomState,
  joinRoomAsHost,
  joinRoomByCode,
  leaveRoom,
  startRoom,
  subscribeRoom,
  toggleRoomReady,
} from "@/lib/roomClient";
import { createDemoWatchRooms } from "@/lib/demoRooms";

export default function RoomLobby({
  authUser,
  version = "101",
  initialCode = "",
  activeRoom = null,
  activePlayer = null,
  onEnterHostDashboard,
  onStartAsPlayer,
  onLeaveRoomState,
}) {
  const [tab, setTab] = useState(initialCode ? "join" : "join"); // "join" | "create" | "hostJoin"
  const [roomTitle, setRoomTitle] = useState("캐쉬플로우 테이블");
  const [joinCode, setJoinCode] = useState(initialCode || "");
  const [hostJoinCode, setHostJoinCode] = useState(initialCode || "");
  const [playerName, setPlayerName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const [isMasterHost, setIsMasterHost] = useState(false);
  const [room, setRoom] = useState(activeRoom);
  const [players, setPlayers] = useState([]);
  const [hosts, setHosts] = useState([]);
  const [myPlayer, setMyPlayer] = useState(activePlayer);
  const [qrUrl, setQrUrl] = useState("");

  useEffect(() => {
    if (initialCode && !joinCode) setJoinCode(initialCode);
    if (initialCode && !hostJoinCode) setHostJoinCode(initialCode);
  }, [initialCode, joinCode, hostJoinCode]);

  useEffect(() => {
    let alive = true;
    if (!authUser?.id) {
      setIsMasterHost(false);
      return;
    }
    checkMasterHostStatus().then((res) => {
      if (alive) setIsMasterHost(Boolean(res?.isMasterHost));
    });
    return () => {
      alive = false;
    };
  }, [authUser?.id]);

  const isHost = Boolean(
    room &&
      authUser &&
      (room.host_user_id === authUser.id || hosts.some((h) => h.user_id === authUser.id))
  );

  // 방이 열려 있으면 QR 코드 생성
  useEffect(() => {
    if (!room?.code || typeof window === "undefined") {
      setQrUrl("");
      return;
    }
    const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(room.code)}`;
    QRCode.toDataURL(inviteUrl, { width: 180, margin: 1 })
      .then((url) => setQrUrl(url))
      .catch(() => setQrUrl(""));
  }, [room?.code]);

  // 실시간 대기실 동기화 (Realtime + 3초 폴백 폴링)
  useEffect(() => {
    if (!room?.id) return;
    let alive = true;

    const refresh = async () => {
      try {
        const state = await fetchRoomState(room.id);
        if (!alive || !state.room) return;
        setRoom(state.room);
        setPlayers(state.players || []);
        setHosts(state.hosts || []);
        const mine = (state.players || []).find((p) => p.user_id === authUser?.id) || null;
        if (mine) setMyPlayer(mine);

        const amIHost =
          state.room.host_user_id === authUser?.id ||
          (state.hosts || []).some((h) => h.user_id === authUser?.id);

        if (state.room.status === "playing") {
          if (amIHost) {
            onEnterHostDashboard?.(state.room, state.players || []);
          } else if (mine) {
            onStartAsPlayer?.(state.room, mine);
          }
        }
      } catch {
        /* ignore transient poll error */
      }
    };

    refresh();
    const unsub = subscribeRoom(room.id, refresh);
    const iv = setInterval(refresh, 3000);
    return () => {
      alive = false;
      unsub();
      clearInterval(iv);
    };
  }, [room?.id, authUser?.id, onEnterHostDashboard, onStartAsPlayer]);

  const handleCreateRoom = async () => {
    setError("");
    setBusy(true);
    try {
      const displayName =
        authUser?.user_metadata?.name ||
        (authUser?.email ? String(authUser.email).split("@")[0] : "방장");
      const created = await createRoom({
        title: roomTitle,
        version,
        hostUserId: authUser?.id,
        hostName: displayName,
      });
      setRoom(created);
      setPlayers([]);
      setHosts([{ user_id: authUser?.id, host_name: displayName, role: "owner" }]);
      setMyPlayer(null);
    } catch (e) {
      setError(e?.message || "방을 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleJoinAsHost = async (e) => {
    if (e) e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await joinRoomAsHost({ code: hostJoinCode });
      setRoom(res.room);
      setHosts(res.hosts || []);
      setMyPlayer(null);
      onEnterHostDashboard?.(res.room, []);
    } catch (err) {
      setError(err?.message || "관제 입장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await joinRoomByCode({
        code: joinCode,
        playerName,
        userId: authUser?.id,
      });
      setRoom(res.room);
      setMyPlayer(res.player);
      if (res.room.status === "playing") {
        onStartAsPlayer?.(res.room, res.player);
      }
    } catch (e) {
      setError(e?.message || "방에 입장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleReady = async () => {
    if (!room?.id || !myPlayer) return;
    setBusy(true);
    setError("");
    try {
      const updated = await toggleRoomReady({
        roomId: room.id,
        userId: authUser.id,
        isReady: !myPlayer.is_ready,
      });
      setMyPlayer(updated);
    } catch (e) {
      setError(e?.message || "준비 상태를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleStartGame = async () => {
    if (!room?.id || !isHost) return;
    setBusy(true);
    setError("");
    try {
      const started = await startRoom({ roomId: room.id });
      setRoom(started);
      onEnterHostDashboard?.(started, players);
    } catch (e) {
      setError(e?.message || "게임을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (room?.id && myPlayer && !isHost) {
      try {
        await leaveRoom({ roomId: room.id, userId: authUser.id });
      } catch {
        /* ignore */
      }
    }
    setRoom(null);
    setPlayers([]);
    setMyPlayer(null);
    onLeaveRoomState?.();
  };

  const handleCopyInvite = async () => {
    if (!room?.code || typeof window === "undefined") return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(room.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  // ── 1. 대기실에 이미 들어온 상태 ──
  if (room) {
    const readyCount = players.filter((p) => p.is_ready).length;
    return (
      <div style={{
        padding: 20, borderRadius: 16, background: "var(--surface)",
        border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 16,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#2E6F5E", letterSpacing: 1 }}>
              {isHost ? "방장 대기실 · 관제 전용 (게임 미참여)" : "테이블 대기실 · 로그인 회원 전용"}
            </div>
            <div style={{ fontSize: 18, fontWeight: 900, color: "var(--text-1)", marginTop: 4 }}>
              {room.title}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 2 }}>
              방 코드 <strong style={{ color: "#2E6F5E", fontSize: 15, letterSpacing: 1.5 }}>{room.code}</strong> · {room.version} 버전 · 참여자 {players.length}/6명 · 관제 강사 {Math.max(1, hosts.length)}/3명
            </div>
            {hosts.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                {hosts.map((h) => (
                  <span key={h.user_id} style={{
                    fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999,
                    background: h.role === "owner" ? "#2E6F5E18" : "#FAF6EE",
                    border: "1px solid #2E6F5E44", color: "#2E6F5E",
                  }}>
                    🎓 {h.host_name}{h.role === "owner" ? " (방장)" : " (공동관제)"}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleLeave}
            style={{
              padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)",
              background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 700, cursor: "pointer",
            }}
          >나가기</button>
        </div>

        {isHost && (
          <div style={{
            display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16,
            padding: 14, borderRadius: 12, background: "#FAF6EE", border: "1px solid #E2D9C8",
          }}>
            {qrUrl && (
              <img
                src={qrUrl}
                alt={`방 ${room.code} QR`}
                style={{ width: 112, height: 112, borderRadius: 8, border: "1px solid #ddd" }}
              />
            )}
            <div style={{ flex: 1, minWidth: 180, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#1F2933" }}>
                참여자(2~6명)에게 QR 또는 방 코드를 공유하세요
              </div>
              <div style={{ fontSize: 12, color: "#52606D", lineHeight: 1.5 }}>
                로그인한 회원만 각자 이름을 넣고 들어올 수 있어요. 방장은 플레이하지 않고 전체 타임라인을 실시간으로 봅니다.
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  style={{
                    padding: "8px 12px", borderRadius: 8, border: "1px solid #2E6F5E55",
                    background: "#2E6F5E12", color: "#2E6F5E", fontSize: 12, fontWeight: 800, cursor: "pointer",
                  }}
                >{copied ? "초대 링크 복사됨" : "초대 링크 복사"}</button>
              </div>
            </div>
          </div>
        )}

        <div>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-2)", marginBottom: 8 }}>
            모인 참여자 ({players.length}명 · 준비 {readyCount}명)
          </div>
          {players.length === 0 ? (
            <div style={{
              padding: 18, borderRadius: 10, border: "1px dashed var(--border)",
              textAlign: "center", fontSize: 12, color: "var(--text-3)",
            }}>
              아직 입장한 참여자가 없습니다. 방 코드 <strong>{room.code}</strong>로 들어오길 기다리는 중...
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
              {players.map((p, idx) => (
                <div key={p.id} style={{
                  padding: "10px 12px", borderRadius: 10,
                  background: p.is_ready ? "#2E6F5E12" : "var(--bg-2, #f8fafc)",
                  border: `1px solid ${p.is_ready ? "#2E6F5E55" : "var(--border)"}`,
                  display: "flex", justifyContent: "space-between", alignItems: "center",
                }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text-1)" }}>
                      {idx + 1}. {p.player_name}
                    </div>
                    <div style={{ fontSize: 10, color: "var(--text-3)", marginTop: 2 }}>
                      {p.user_id === authUser?.id ? "나" : "참여자"}
                    </div>
                  </div>
                  <span style={{
                    fontSize: 10, fontWeight: 800, padding: "3px 7px", borderRadius: 999,
                    background: p.is_ready ? "#2E6F5E" : "#e5e7eb",
                    color: p.is_ready ? "#fff" : "#4b5563",
                  }}>
                    {p.is_ready ? "준비됨" : "대기"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>
        )}

        {isHost ? (
          <button
            type="button"
            disabled={busy || players.length === 0}
            onClick={handleStartGame}
            style={{
              padding: "13px 16px", borderRadius: 12, border: "none",
              background: players.length === 0 ? "#cbd5e1" : "#2E6F5E",
              color: "#fff", fontSize: 14, fontWeight: 900,
              cursor: players.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            {busy ? "시작 중..." : `게임 시작 (${players.length}명 · 방장 관제 열기)`}
          </button>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleReady}
              style={{
                padding: "13px 16px", borderRadius: 12, border: "none",
                background: myPlayer?.is_ready ? "#475569" : "#2E6F5E",
                color: "#fff", fontSize: 14, fontWeight: 900, cursor: "pointer",
              }}
            >
              {myPlayer?.is_ready ? "준비 취소하기" : "준비 완료 누르기"}
            </button>
            <div style={{ fontSize: 11, textAlign: "center", color: "var(--text-3)" }}>
              방장이 게임을 시작하면 자동으로 내 플레이 화면이 열려요. (게임 중에는 내 화면만 보입니다)
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── 2. 방 만들기 / 방 코드 입장 선택 화면 ──
  return (
    <div style={{
      padding: 20, borderRadius: 16, background: "var(--surface)",
      border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 16,
    }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, color: "#2E6F5E", letterSpacing: 1 }}>
          한 테이블 2~6명 실시간 연동
        </div>
        <div style={{ fontSize: 18, fontWeight: 900, color: "var(--text-1)", marginTop: 4 }}>
          함께 플레이 대기실
        </div>
        <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 4, lineHeight: 1.5 }}>
          방장은 서버·관제 역할로 전체 타임라인을 보고, 참가자는 각자 이름을 넣어 로그인 입장한 뒤 본인 화면만 보며 플레이해요.
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: isMasterHost ? "1fr 1fr 1fr" : "1fr 1fr", gap: 8 }}>
        <button
          type="button"
          onClick={() => { setTab("join"); setError(""); }}
          style={{
            padding: "10px 10px", borderRadius: 10,
            border: `1.5px solid ${tab === "join" ? "#2E6F5E" : "var(--border)"}`,
            background: tab === "join" ? "#2E6F5E12" : "transparent",
            color: tab === "join" ? "#2E6F5E" : "var(--text-2)",
            fontSize: 12, fontWeight: 800, cursor: "pointer",
          }}
        >참여자로 입장</button>
        <button
          type="button"
          onClick={() => { setTab("create"); setError(""); }}
          style={{
            padding: "10px 10px", borderRadius: 10,
            border: `1.5px solid ${tab === "create" ? "#2E6F5E" : "var(--border)"}`,
            background: tab === "create" ? "#2E6F5E12" : "transparent",
            color: tab === "create" ? "#2E6F5E" : "var(--text-2)",
            fontSize: 12, fontWeight: 800, cursor: "pointer",
          }}
        >방 만들기 (방장)</button>
        {isMasterHost && (
          <button
            type="button"
            onClick={() => { setTab("hostJoin"); setError(""); }}
            style={{
              padding: "10px 10px", borderRadius: 10,
              border: `1.5px solid ${tab === "hostJoin" ? "#8C6412" : "#E2D9C8"}`,
              background: tab === "hostJoin" ? "#FAF6EE" : "transparent",
              color: tab === "hostJoin" ? "#8C6412" : "var(--text-2)",
              fontSize: 12, fontWeight: 800, cursor: "pointer",
            }}
          >🎓 마스터 관제</button>
        )}
      </div>

      {tab === "hostJoin" ? (
        <form onSubmit={handleJoinAsHost} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{
            padding: 12, borderRadius: 10, background: "#FAF6EE", border: "1px solid #E2D9C8",
            fontSize: 12, color: "#52606D", lineHeight: 1.5,
          }}>
            <strong style={{ color: "#8C6412" }}>🎓 마스터강사 PC 멀티 관제 입장</strong><br />
            방 코드로 들어가면 관제 화면 상단에서 최대 3개 방을 동시에 나란히 띄워 실시간 타임라인을 보고 어디에나 바로 코멘트할 수 있어요.
          </div>
          <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)" }}>
            방 코드 (6자리)
            <input
              type="text"
              value={hostJoinCode}
              onChange={(e) => setHostJoinCode(e.target.value.toUpperCase())}
              placeholder="예: CF7K2M"
              maxLength={8}
              style={{
                width: "100%", marginTop: 4, padding: "11px 12px", borderRadius: 10,
                border: "1.5px solid #E2D9C8", fontSize: 15, fontWeight: 900,
                letterSpacing: 2, textTransform: "uppercase", boxSizing: "border-box",
              }}
            />
          </label>
          {error && <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>}
          <button
            type="submit"
            disabled={busy}
            style={{
              padding: "13px 16px", borderRadius: 12, border: "none",
              background: "#8C6412", color: "#fff", fontSize: 14, fontWeight: 900, cursor: "pointer",
            }}
          >{busy ? "관제실 연결 중..." : "방 코드로 바로 관제 들어가기"}</button>

          <div style={{
            marginTop: 6, padding: 12, borderRadius: 10, background: "#F8FAFC",
            border: "1px dashed #CBD5E1", display: "flex", flexDirection: "column", gap: 8,
          }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#475569" }}>
              🧪 혼자서 UI 미리보기 · 코멘트 연습 (가상 4인 × 3턴 시뮬레이션)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button
                type="button"
                onClick={() => onEnterHostDashboard?.(createDemoWatchRooms(1))}
                style={{
                  padding: "9px 10px", borderRadius: 9, border: "1px solid #2E6F5E55",
                  background: "#fff", color: "#2E6F5E", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}
              >1방 4인×3턴 체험</button>
              <button
                type="button"
                onClick={() => onEnterHostDashboard?.(createDemoWatchRooms(3))}
                style={{
                  padding: "9px 10px", borderRadius: 9, border: "1px solid #8C641255",
                  background: "#fff", color: "#8C6412", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}
              >3방 동시 4인×3턴 체험</button>
            </div>
          </div>
        </form>
      ) : tab === "join" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)" }}>
            방 코드 (6자리)
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="예: CF7K2M"
              maxLength={8}
              style={{
                width: "100%", marginTop: 4, padding: "10px 12px", borderRadius: 10,
                border: "1px solid var(--border)", fontSize: 14, fontWeight: 800,
                letterSpacing: 1.5, textTransform: "uppercase", boxSizing: "border-box",
              }}
            />
          </label>
          <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)" }}>
            내 이름 (같은 판 사람들과 디브리핑에 표시될 이름)
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="예: 정윤후"
              maxLength={20}
              style={{
                width: "100%", marginTop: 4, padding: "10px 12px", borderRadius: 10,
                border: "1px solid var(--border)", fontSize: 14, boxSizing: "border-box",
              }}
            />
          </label>
          {error && <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>}
          <button
            type="button"
            disabled={busy}
            onClick={handleJoinRoom}
            style={{
              padding: "13px 16px", borderRadius: 12, border: "none",
              background: "#2E6F5E", color: "#fff", fontSize: 14, fontWeight: 900, cursor: "pointer",
            }}
          >{busy ? "입장 중..." : "대기실 입장하기"}</button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-2)" }}>
            테이블 방 이름
            <input
              type="text"
              value={roomTitle}
              onChange={(e) => setRoomTitle(e.target.value)}
              placeholder="예: 12/10 원데이 1테이블"
              maxLength={40}
              style={{
                width: "100%", marginTop: 4, padding: "10px 12px", borderRadius: 10,
                border: "1px solid var(--border)", fontSize: 14, boxSizing: "border-box",
              }}
            />
          </label>
          <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
            방장은 게임에 참여하지 않고, 참가자 2~6명의 실시간 타임라인과 마켓·기회 흐름을 한눈에 관제합니다.
          </div>
          {error && <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>}
          <button
            type="button"
            disabled={busy}
            onClick={handleCreateRoom}
            style={{
              padding: "13px 16px", borderRadius: 12, border: "none",
              background: "#2E6F5E", color: "#fff", fontSize: 14, fontWeight: 900, cursor: "pointer",
            }}
          >{busy ? "방 만드는 중..." : `대기실 만들기 (${version} 버전)`}</button>

          <div style={{
            marginTop: 6, padding: 12, borderRadius: 10, background: "#F8FAFC",
            border: "1px dashed #CBD5E1", display: "flex", flexDirection: "column", gap: 8,
          }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#475569" }}>
              🤖 AI 가상 플레이어 4인 × 3턴 시뮬레이션 체험 (혼자 테스트)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button
                type="button"
                onClick={() => onEnterHostDashboard?.(createDemoWatchRooms(1))}
                style={{
                  padding: "9px 10px", borderRadius: 9, border: "1px solid #2E6F5E55",
                  background: "#fff", color: "#2E6F5E", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}
              >1방 4인×3턴 체험</button>
              <button
                type="button"
                onClick={() => onEnterHostDashboard?.(createDemoWatchRooms(3))}
                style={{
                  padding: "9px 10px", borderRadius: 9, border: "1px solid #8C641255",
                  background: "#fff", color: "#8C6412", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}
              >3방 동시 4인×3턴 체험</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
