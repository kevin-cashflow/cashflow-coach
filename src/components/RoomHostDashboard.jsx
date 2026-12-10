"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addHostComment,
  deleteHostComment,
  endRoom,
  fetchRoomState,
  joinRoomAsHost,
  startRoom,
  subscribeRoom,
} from "@/lib/roomClient";
import { formatElapsedLabel } from "@/lib/multiplayerAnalysis";
import { advanceAiTableOneRound } from "@/lib/demoRooms";

const MAX_WATCH_ROOMS = 3;

function fmtMoney(n) {
  return `$${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
}

function SingleRoomHostPanel({
  authUser,
  initialRoom,
  compact = false,
  onCloseRoom,
  onOpenPlayerDebrief,
}) {
  const demoData = initialRoom?.__demo || null;
  const isDemo = Boolean(demoData);
  const [room, setRoom] = useState(initialRoom);
  const [players, setPlayers] = useState(() => demoData?.players || []);
  const [events, setEvents] = useState(() => demoData?.events || []);
  const [hosts, setHosts] = useState(() => demoData?.hosts || []);
  const [elapsedCursor, setElapsedCursor] = useState(() => demoData?.elapsedCursor || 60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [codeCopied, setCodeCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [commentTarget, setCommentTarget] = useState(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentSaving, setCommentSaving] = useState(false);
  const [quickPlayerId, setQuickPlayerId] = useState("");
  const [quickComment, setQuickComment] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState("all"); // all | market | opportunity | comment
  const [playerFilter, setPlayerFilter] = useState("all");

  useEffect(() => {
    setRoom(initialRoom);
    if (initialRoom?.__demo) {
      setPlayers(initialRoom.__demo.players || []);
      setEvents(initialRoom.__demo.events || []);
      setHosts(initialRoom.__demo.hosts || []);
      setElapsedCursor(initialRoom.__demo.elapsedCursor || 60);
    }
  }, [initialRoom]);

  useEffect(() => {
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!room?.id || isDemo) return;
    let alive = true;

    const refresh = async () => {
      try {
        const state = await fetchRoomState(room.id);
        if (!alive) return;
        if (state.room) setRoom(state.room);
        setPlayers(state.players || []);
        setEvents(state.events || []);
        setHosts(state.hosts || []);
      } catch {
        /* ignore */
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
  }, [room?.id]);

  useEffect(() => {
    if (players.length > 0 && !players.some((p) => p.id === quickPlayerId)) {
      setQuickPlayerId(players[0].id);
    }
  }, [players, quickPlayerId]);

  const stats = useMemo(() => {
    let markets = 0;
    let smallDeals = 0;
    let bigDeals = 0;
    for (const ev of events) {
      if (ev.event_type === "market") markets += 1;
      if (ev.event_type === "opportunity") {
        const deal = String(ev.card_category || ev.payload?.dealType || "").toLowerCase();
        if (deal.includes("big") || deal === "deal2") bigDeals += 1;
        else smallDeals += 1;
      }
    }
    const escapedCount = players.filter((p) => p.escaped).length;
    return { markets, smallDeals, bigDeals, escapedCount };
  }, [events, players]);

  const elapsedSec = useMemo(() => {
    if (!room?.started_at) return 0;
    const endMs = room.ended_at ? new Date(room.ended_at).getTime() : nowMs;
    return Math.max(0, Math.floor((endMs - new Date(room.started_at).getTime()) / 1000));
  }, [room?.started_at, room?.ended_at, nowMs]);

  const commentCountByPlayer = useMemo(() => {
    const map = {};
    for (const ev of events) {
      if (ev.event_type === "host_comment" && ev.player_id) {
        map[ev.player_id] = (map[ev.player_id] || 0) + 1;
      }
    }
    return map;
  }, [events]);

  const filteredEvents = useMemo(() => {
    return [...events].reverse().filter((ev) => {
      if (playerFilter !== "all" && ev.player_id !== playerFilter) return false;
      if (timelineFilter === "market") return ev.event_type === "market";
      if (timelineFilter === "opportunity") return ev.event_type === "opportunity";
      if (timelineFilter === "comment") return ev.event_type === "host_comment";
      return true;
    });
  }, [events, playerFilter, timelineFilter]);

  const handleCopyCode = async () => {
    if (!room?.code || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  const handleStartRoom = async () => {
    if (!room?.id) return;
    if (isDemo) {
      setRoom((prev) => ({ ...prev, status: "playing", started_at: prev.started_at || new Date().toISOString() }));
      return;
    }
    if (!authUser?.id) return;
    setBusy(true);
    setError("");
    try {
      const updated = await startRoom({ roomId: room.id });
      setRoom(updated);
    } catch (e) {
      setError(e?.message || "게임 시작에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleEndRoom = async () => {
    if (!room?.id) return;
    if (isDemo) {
      setRoom((prev) => ({ ...prev, status: "ended", ended_at: new Date().toISOString() }));
      return;
    }
    if (!authUser?.id) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`[${room.title}] 판을 종료하고 참가자 디브리핑을 열까요?`)
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await endRoom({ roomId: room.id });
      setRoom(updated);
    } catch (e) {
      setError(e?.message || "방 종료 처리에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const openCommentFor = (target) => {
    setError("");
    setCommentTarget(target);
    setCommentDraft("");
  };

  const handleSaveComment = async (e) => {
    if (e) e.preventDefault();
    if (!room?.id || !commentTarget || !commentDraft.trim() || commentSaving) return;
    if (isDemo) {
      const targetPlayer = players.find((p) => p.id === commentTarget.playerId);
      setEvents((prev) => [
        ...prev,
        {
          id: `demo-c-${Date.now()}`,
          player_id: commentTarget.playerId,
          player_name: targetPlayer?.player_name || commentTarget.playerName || "참가자",
          turn_number: commentTarget.turnNumber || 0,
          elapsed_sec: commentTarget.elapsedSec ?? 430,
          event_type: "host_comment",
          card_name: commentTarget.targetSummary || "",
          summary: commentDraft.trim(),
          payload: { authorName: "케빈 마스터", authorRole: "master" },
        },
      ]);
      setCommentDraft("");
      setCommentTarget(null);
      return;
    }
    setCommentSaving(true);
    setError("");
    try {
      const created = await addHostComment({
        roomId: room.id,
        playerId: commentTarget.playerId,
        turnNumber: commentTarget.turnNumber || 0,
        elapsedSec: commentTarget.elapsedSec ?? null,
        targetEventId: commentTarget.targetEventId || null,
        targetSummary: commentTarget.targetSummary || "",
        comment: commentDraft.trim(),
      });
      if (created) {
        setEvents((prev) => [...prev, created]);
      }
      setCommentDraft("");
      setCommentTarget(null);
    } catch (err) {
      setError(err?.message || "코멘트를 저장하지 못했습니다.");
    } finally {
      setCommentSaving(false);
    }
  };

  const handleQuickSave = async (e) => {
    if (e) e.preventDefault();
    const targetPlayer = players.find((p) => p.id === quickPlayerId) || players[0];
    if (!room?.id || !targetPlayer || !quickComment.trim() || quickSaving) return;
    if (isDemo) {
      setEvents((prev) => [
        ...prev,
        {
          id: `demo-qc-${Date.now()}`,
          player_id: targetPlayer.id,
          player_name: targetPlayer.player_name,
          turn_number: targetPlayer.current_turn || 0,
          elapsed_sec: 430,
          event_type: "host_comment",
          card_name: `${targetPlayer.player_name} T${targetPlayer.current_turn || 0} 관찰`,
          summary: quickComment.trim(),
          payload: { authorName: "케빈 마스터", authorRole: "master" },
        },
      ]);
      setQuickComment("");
      return;
    }
    setQuickSaving(true);
    setError("");
    try {
      const created = await addHostComment({
        roomId: room.id,
        playerId: targetPlayer.id,
        turnNumber: targetPlayer.current_turn || 0,
        targetSummary: `${targetPlayer.player_name} T${targetPlayer.current_turn || 0} 관찰`,
        comment: quickComment.trim(),
      });
      if (created) {
        setEvents((prev) => [...prev, created]);
      }
      setQuickComment("");
    } catch (err) {
      setError(err?.message || "코멘트를 저장하지 못했습니다.");
    } finally {
      setQuickSaving(false);
    }
  };

  const handleDeleteComment = async (eventId) => {
    if (!room?.id || !eventId) return;
    if (isDemo) {
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
      return;
    }
    setError("");
    try {
      await deleteHostComment({ roomId: room.id, eventId });
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
    } catch (err) {
      setError(err?.message || "코멘트를 삭제하지 못했습니다.");
    }
  };

  const handleAdvanceAiTurn = () => {
    if (!isDemo || room?.status === "ended") return;
    const next = advanceAiTableOneRound({
      room,
      players,
      events,
      hosts,
      elapsedCursor,
    });
    setPlayers(next.players);
    setEvents(next.events);
    setElapsedCursor(next.elapsedCursor);
  };

  const statusBadge =
    room?.status === "ended"
      ? { label: "판 종료", bg: "#475569" }
      : room?.status === "waiting"
        ? { label: "대기 중", bg: "#8C6412" }
        : { label: "진행 중", bg: "#2E6F5E" };

  return (
    <div style={{
      display: "flex", flexDirection: "column", gap: compact ? 12 : 16,
      padding: compact ? 14 : 0,
      borderRadius: compact ? 16 : 0,
      background: compact ? "var(--surface)" : "transparent",
      border: compact ? "1.5px solid #D6CCBA" : "none",
      boxShadow: compact ? "0 4px 16px rgba(15,23,42,0.05)" : "none",
      minWidth: 0,
    }}>
      {/* 방 헤더 */}
      <div style={{
        padding: compact ? "12px 14px" : "16px 20px",
        borderRadius: 14, background: "#FAF6EE", border: "1px solid #E2D9C8",
        display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start", gap: 10,
      }}>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <span style={{
              fontSize: 10, fontWeight: 900, padding: "3px 8px", borderRadius: 999,
              background: statusBadge.bg, color: "#fff",
            }}>{statusBadge.label}</span>
            <button
              type="button"
              onClick={handleCopyCode}
              title="방 코드 복사"
              style={{
                fontSize: 11, fontWeight: 900, color: "#2E6F5E", padding: "2px 8px",
                borderRadius: 999, border: "1px solid #2E6F5E44", background: "#fff",
                cursor: "pointer", letterSpacing: 1,
              }}
            >
              {room?.code} {codeCopied ? "✓" : "📋"}
            </button>
            <span style={{
              fontSize: 10, fontWeight: 800, color: "#8C6412", padding: "2px 7px",
              borderRadius: 999, background: "#FEF3C7", border: "1px solid #F59E0B44",
            }}>
              강사 {Math.max(1, hosts.length)}/3
            </span>
          </div>
          <div style={{
            fontSize: compact ? 16 : 19, fontWeight: 900, color: "#1F2933", marginTop: 5,
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>
            {room?.title}
          </div>
          <div style={{ fontSize: 11, color: "#52606D", marginTop: 2 }}>
            경과 <strong>{formatElapsedLabel(elapsedSec)}</strong> · 참가 {players.length}명 · 기록 {events.length}건
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {isDemo && room?.status === "playing" && (
            <button
              type="button"
              onClick={handleAdvanceAiTurn}
              style={{
                padding: "7px 11px", borderRadius: 8, border: "1px solid #33587F",
                background: "#EFF6FF", color: "#1E40AF", fontSize: 11, fontWeight: 900, cursor: "pointer",
              }}
            >🎲 AI +1턴</button>
          )}
          {room?.status === "waiting" && (
            <button
              type="button"
              disabled={busy || players.length === 0}
              onClick={handleStartRoom}
              style={{
                padding: "7px 11px", borderRadius: 8, border: "none",
                background: players.length === 0 ? "#cbd5e1" : "#2E6F5E",
                color: "#fff", fontSize: 11, fontWeight: 800,
                cursor: players.length === 0 ? "not-allowed" : "pointer",
              }}
            >{busy ? "시작..." : "게임 시작"}</button>
          )}
          {room?.status === "playing" && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEndRoom}
              style={{
                padding: "7px 11px", borderRadius: 8, border: "none",
                background: "#9E4436", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer",
              }}
            >{busy ? "종료..." : "판 종료"}</button>
          )}
          {onCloseRoom && (
            <button
              type="button"
              onClick={() => onCloseRoom(room.id)}
              title="이 방만 관제 화면에서 닫기"
              style={{
                padding: "7px 10px", borderRadius: 8, border: "1px solid var(--border)",
                background: "#fff", color: "var(--text-3)", fontSize: 11, fontWeight: 800, cursor: "pointer",
              }}
            >✕</button>
          )}
        </div>
      </div>

      {error && <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>}

      {/* 시장 빈도 KPI */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
        {[
          { label: "마켓", val: `${stats.markets}회`, color: "#8C6412" },
          { label: "스몰딜", val: `${stats.smallDeals}회`, color: "#2E6F5E" },
          { label: "빅딜", val: `${stats.bigDeals}회`, color: "#33587F" },
          { label: "탈출", val: `${stats.escapedCount}/${players.length}`, color: "#9E4436" },
        ].map((k) => (
          <div key={k.label} style={{
            padding: compact ? "7px 6px" : "10px 12px", borderRadius: 10, background: "var(--surface)",
            border: "1px solid var(--border)", textAlign: "center",
          }}>
            <div style={{ fontSize: 10, color: "var(--text-3)", fontWeight: 700 }}>{k.label}</div>
            <div style={{ fontSize: compact ? 14 : 16, fontWeight: 900, color: k.color, marginTop: 1 }}>{k.val}</div>
          </div>
        ))}
      </div>

      <div className={compact ? "cf-host-stack" : "cf-host-grid"}>
        {/* 참여자 현황판 */}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-2)", marginBottom: 6 }}>
            참여자 현황 ({players.length}명)
          </div>
          <div style={{
            display: "grid",
            gridTemplateColumns: compact ? "repeat(auto-fill, minmax(175px, 1fr))" : "repeat(auto-fill, minmax(220px, 1fr))",
            gap: 8,
          }}>
            {players.map((p) => {
              const coverage = p.monthly_expense > 0
                ? Math.min(100, Math.round((Number(p.passive_income || 0) / Number(p.monthly_expense)) * 100))
                : 0;
              const heldList = Array.isArray(p.assets_snapshot) ? p.assets_snapshot : [];
              return (
                <div key={p.id} style={{
                  padding: compact ? 10 : 12, borderRadius: 11, background: "var(--surface)",
                  border: `1.5px solid ${p.escaped ? "#2E6F5E" : "var(--border)"}`,
                  display: "flex", flexDirection: "column", gap: 5,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                    <div style={{ fontSize: 13, fontWeight: 900, color: "var(--text-1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.player_name}
                    </div>
                    <span style={{
                      fontSize: 10, fontWeight: 800, padding: "2px 6px", borderRadius: 999, flexShrink: 0,
                      background: p.escaped ? "#2E6F5E" : "#f1f5f9",
                      color: p.escaped ? "#fff" : "#475569",
                    }}>
                      {p.escaped ? "탈출" : `T${p.current_turn || 0}`}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: "var(--text-3)" }}>
                    {p.job || "직업 선택 중"} · 충당률 {coverage}%
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, fontSize: 11 }}>
                    <div>현금 <strong>{fmtMoney(p.cash)}</strong></div>
                    <div>CF <strong style={{ color: "#2E6F5E" }}>{fmtMoney(p.total_cf)}</strong></div>
                    {!compact && <div>자산 <strong>{fmtMoney(p.total_assets)}</strong></div>}
                    {!compact && <div>부채 <strong style={{ color: "#9E4436" }}>{fmtMoney(p.total_debt)}</strong></div>}
                  </div>
                  {!compact && heldList.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 2 }}>
                      {heldList.slice(0, 4).map((a, i) => (
                        <span key={i} style={{
                          fontSize: 10, padding: "2px 6px", borderRadius: 6,
                          background: "#FAF6EE", border: "1px solid #E2D9C8", color: "#52606D",
                        }}>{a.name || a}</span>
                      ))}
                      {heldList.length > 4 && (
                        <span style={{ fontSize: 10, color: "var(--text-3)" }}>+{heldList.length - 4}</span>
                      )}
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4, marginTop: 2, paddingTop: 5, borderTop: "1px dashed var(--border)" }}>
                    <span style={{ fontSize: 10, color: "var(--text-3)" }}>
                      코멘트 {commentCountByPlayer[p.id] || 0}건
                    </span>
                    <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                      {room?.status === "ended" && onOpenPlayerDebrief && (
                        <button
                          type="button"
                          onClick={() => onOpenPlayerDebrief({ room, players, events, player: p })}
                          style={{
                            padding: "3px 8px", borderRadius: 6, border: "none",
                            background: "#33587F", color: "#fff", fontSize: 10, fontWeight: 800, cursor: "pointer",
                          }}
                        >
                          📋 디브리핑
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCommentFor({
                          type: "player",
                          playerId: p.id,
                          playerName: p.player_name,
                          turnNumber: p.current_turn || 0,
                          targetSummary: `${p.player_name} T${p.current_turn || 0} 관찰`,
                        })}
                        style={{
                          padding: "3px 8px", borderRadius: 6, border: "1px solid #2E6F5E55",
                          background: "#2E6F5E12", color: "#2E6F5E", fontSize: 10, fontWeight: 800, cursor: "pointer",
                        }}
                      >
                        + 코멘트
                      </button>
                    </div>
                  </div>
                  {commentTarget?.type === "player" && commentTarget.playerId === p.id && (
                    <form onSubmit={handleSaveComment} style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 3 }}>
                      <input
                        type="text"
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        placeholder={`${p.player_name} 행동 메모`}
                        maxLength={500}
                        autoFocus
                        style={{
                          width: "100%", padding: "6px 8px", borderRadius: 7,
                          border: "1px solid #2E6F5E", fontSize: 11, boxSizing: "border-box",
                        }}
                      />
                      <div style={{ display: "flex", gap: 5, justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          onClick={() => setCommentTarget(null)}
                          style={{
                            padding: "3px 8px", borderRadius: 5, border: "1px solid var(--border)",
                            background: "transparent", color: "var(--text-3)", fontSize: 10, cursor: "pointer",
                          }}
                        >취소</button>
                        <button
                          type="submit"
                          disabled={commentSaving || !commentDraft.trim()}
                          style={{
                            padding: "3px 9px", borderRadius: 5, border: "none",
                            background: "#2E6F5E", color: "#fff", fontSize: 10, fontWeight: 800, cursor: "pointer",
                          }}
                        >{commentSaving ? "저장..." : "저장"}</button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 실시간 타임라인 & 빠른 코멘트 */}
        <div style={{
          padding: compact ? 12 : 16, borderRadius: 12, background: compact ? "#FAFAFA" : "var(--surface)",
          border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8, minWidth: 0,
        }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 900, color: "var(--text-1)" }}>
              실시간 타임라인 ({filteredEvents.length}/{events.length})
            </div>
          </div>

          {/* 빠른 코멘트 입력 바 */}
          {players.length > 0 && (
            <form onSubmit={handleQuickSave} style={{
              display: "flex", flexWrap: "wrap", gap: 5, padding: 8, borderRadius: 9,
              background: "#FAF6EE", border: "1px solid #E2D9C8", alignItems: "center",
            }}>
              <select
                value={quickPlayerId}
                onChange={(e) => setQuickPlayerId(e.target.value)}
                style={{
                  padding: "6px 8px", borderRadius: 7, border: "1px solid #D6CCBA",
                  background: "#fff", fontSize: 11, fontWeight: 800, color: "#1F2933", maxWidth: 130,
                }}
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>{p.player_name} (T{p.current_turn || 0})</option>
                ))}
              </select>
              <input
                type="text"
                value={quickComment}
                onChange={(e) => setQuickComment(e.target.value)}
                placeholder="코멘트 입력 후 Enter"
                maxLength={500}
                style={{
                  flex: "1 1 140px", padding: "6px 9px", borderRadius: 7,
                  border: "1px solid #D6CCBA", background: "#fff", fontSize: 11, minWidth: 0,
                }}
              />
              <button
                type="submit"
                disabled={quickSaving || !quickComment.trim()}
                style={{
                  padding: "6px 11px", borderRadius: 7, border: "none",
                  background: "#2E6F5E", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer",
                }}
              >{quickSaving ? "저장" : "등록"}</button>
            </form>
          )}

          {/* 필터 바 */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
            {[
              { id: "all", label: "전체" },
              { id: "market", label: "마켓" },
              { id: "opportunity", label: "기회" },
              { id: "comment", label: "코멘트" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTimelineFilter(f.id)}
                style={{
                  padding: "3px 8px", borderRadius: 999, fontSize: 10, fontWeight: 800, cursor: "pointer",
                  border: `1px solid ${timelineFilter === f.id ? "#2E6F5E" : "var(--border)"}`,
                  background: timelineFilter === f.id ? "#2E6F5E" : "#fff",
                  color: timelineFilter === f.id ? "#fff" : "var(--text-2)",
                }}
              >{f.label}</button>
            ))}
            {players.length > 0 && (
              <select
                value={playerFilter}
                onChange={(e) => setPlayerFilter(e.target.value)}
                style={{
                  marginLeft: "auto", padding: "3px 7px", borderRadius: 999,
                  border: "1px solid var(--border)", background: "#fff",
                  fontSize: 10, fontWeight: 700, color: "var(--text-2)", maxWidth: 120,
                }}
              >
                <option value="all">전체 인원</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>{p.player_name}</option>
                ))}
              </select>
            )}
          </div>

          {filteredEvents.length === 0 ? (
            <div style={{ fontSize: 11, color: "var(--text-3)", textAlign: "center", padding: 16 }}>
              {events.length === 0 ? "턴 기록 대기 중..." : "필터에 맞는 기록 없음"}
            </div>
          ) : (
            <div className={compact ? "cf-host-timeline-compact" : "cf-host-timeline-list"}>
              {filteredEvents.map((ev) => {
                const isHostComment = ev.event_type === "host_comment";
                const isMarket = ev.event_type === "market";
                const isBought = ev.action === "bought";
                const isCommentingThis = commentTarget?.type === "event" && commentTarget.targetEventId === ev.id;
                const authorLabel = ev.payload?.authorName ? `${ev.payload.authorName}` : "강사";
                return (
                  <div key={ev.id} style={{
                    padding: "7px 9px", borderRadius: 8,
                    background: isHostComment ? "#FFFBEB" : isMarket ? "#FEF3C7" : isBought ? "#ECFDF5" : "#fff",
                    border: isHostComment ? "1px solid #D9770655" : "1px solid var(--border)",
                    display: "flex", flexDirection: "column", gap: 5, fontSize: 11,
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0, wordBreak: "break-word" }}>
                        {isHostComment && (
                          <span style={{
                            fontSize: 9, fontWeight: 900, padding: "2px 5px", borderRadius: 5,
                            background: "#B45309", color: "#fff", marginRight: 5,
                          }}>{authorLabel}</span>
                        )}
                        <span style={{ fontWeight: 800, color: "#1F2933" }}>{ev.player_name}</span>
                        <span style={{ color: "var(--text-3)", margin: "0 5px" }}>T{ev.turn_number}</span>
                        {isHostComment && ev.card_name ? (
                          <span style={{ color: "#78350F", fontSize: 10, marginRight: 5 }}>[{ev.card_name}]</span>
                        ) : null}
                        <span style={{ color: isHostComment ? "#78350F" : "#334155", fontWeight: isHostComment ? 700 : 400 }}>{ev.summary}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                        <span style={{ fontSize: 10, color: "var(--text-3)", whiteSpace: "nowrap" }}>
                          {formatElapsedLabel(ev.elapsed_sec)}
                        </span>
                        {isHostComment ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(ev.id)}
                            style={{
                              padding: "2px 5px", borderRadius: 4, border: "1px solid #DC262644",
                              background: "transparent", color: "#B91C1C", fontSize: 10, cursor: "pointer",
                            }}
                          >삭제</button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openCommentFor({
                              type: "event",
                              playerId: ev.player_id,
                              playerName: ev.player_name,
                              turnNumber: ev.turn_number || 0,
                              elapsedSec: ev.elapsed_sec ?? null,
                              targetEventId: ev.id,
                              targetSummary: ev.summary || "",
                            })}
                            style={{
                              padding: "2px 6px", borderRadius: 5, border: "1px solid #2E6F5E44",
                              background: "#fff", color: "#2E6F5E", fontSize: 10, fontWeight: 800, cursor: "pointer",
                            }}
                          >코멘트</button>
                        )}
                      </div>
                    </div>
                    {isCommentingThis && (
                      <form onSubmit={handleSaveComment} style={{ display: "flex", gap: 5, alignItems: "center" }}>
                        <input
                          type="text"
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder={`${ev.player_name} 행동 코멘트`}
                          maxLength={500}
                          autoFocus
                          style={{
                            flex: 1, padding: "5px 8px", borderRadius: 6,
                            border: "1px solid #2E6F5E", fontSize: 11, minWidth: 0,
                          }}
                        />
                        <button
                          type="submit"
                          disabled={commentSaving || !commentDraft.trim()}
                          style={{
                            padding: "5px 9px", borderRadius: 6, border: "none",
                            background: "#2E6F5E", color: "#fff", fontSize: 10, fontWeight: 800, cursor: "pointer",
                          }}
                        >{commentSaving ? "..." : "저장"}</button>
                        <button
                          type="button"
                          onClick={() => setCommentTarget(null)}
                          style={{
                            padding: "5px 7px", borderRadius: 6, border: "1px solid var(--border)",
                            background: "#fff", color: "var(--text-3)", fontSize: 10, cursor: "pointer",
                          }}
                        >취소</button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function RoomHostDashboard({
  authUser,
  initialRoom = null,
  initialRooms = null,
  onRoomsChange,
  onOpenPlayerDebrief,
  onExit,
}) {
  const [rooms, setRooms] = useState(() => {
    if (Array.isArray(initialRooms) && initialRooms.length > 0) {
      return initialRooms.slice(0, MAX_WATCH_ROOMS);
    }
    return initialRoom ? [initialRoom] : [];
  });
  const [addCode, setAddCode] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [focusRoomId, setFocusRoomId] = useState("all"); // "all" (동시 보기) | roomId (1개 크게)

  useEffect(() => {
    if (Array.isArray(initialRooms) && initialRooms.length > 0) {
      setRooms(initialRooms.slice(0, MAX_WATCH_ROOMS));
    } else if (initialRoom) {
      setRooms((prev) => {
        if (prev.some((r) => r.id === initialRoom.id)) return prev;
        return [...prev, initialRoom].slice(0, MAX_WATCH_ROOMS);
      });
    }
  }, [initialRoom, initialRooms]);

  const syncParent = (next) => {
    setRooms(next);
    onRoomsChange?.(next);
  };

  const handleAddRoom = async (e) => {
    if (e) e.preventDefault();
    const clean = String(addCode || "").trim().toUpperCase();
    if (!clean) return;
    if (rooms.length >= MAX_WATCH_ROOMS) {
      setAddError(`한 화면에 최대 ${MAX_WATCH_ROOMS}개 방까지만 동시에 띄울 수 있습니다.`);
      return;
    }
    if (rooms.some((r) => String(r.code || "").toUpperCase() === clean)) {
      setAddError(`방 ${clean}은 이미 화면에 띄워져 있습니다.`);
      return;
    }

    setAddError("");
    setAdding(true);
    try {
      const res = await joinRoomAsHost({ code: clean });
      if (res?.room) {
        const next = [...rooms, res.room].slice(0, MAX_WATCH_ROOMS);
        syncParent(next);
        setAddCode("");
        setFocusRoomId("all");
      }
    } catch (err) {
      setAddError(err?.message || "관제 방을 추가하지 못했습니다.");
    } finally {
      setAdding(false);
    }
  };

  const handleCloseRoom = (roomId) => {
    const next = rooms.filter((r) => r.id !== roomId);
    if (focusRoomId === roomId) setFocusRoomId("all");
    if (next.length === 0) {
      syncParent([]);
      onExit?.();
      return;
    }
    syncParent(next);
  };

  const visibleRooms =
    focusRoomId === "all"
      ? rooms
      : rooms.filter((r) => r.id === focusRoomId);
  const isMulti = visibleRooms.length > 1;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{`
        .cf-host-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 16px;
          align-items: start;
        }
        .cf-host-stack {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cf-host-timeline-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
          max-height: 440px;
          overflow-y: auto;
        }
        .cf-host-timeline-compact {
          display: flex;
          flex-direction: column;
          gap: 5px;
          max-height: 390px;
          overflow-y: auto;
        }
        .cf-multi-rooms-2 {
          display: grid;
          grid-template-columns: 1fr;
          gap: 16px;
          align-items: start;
        }
        .cf-multi-rooms-3 {
          display: grid;
          grid-template-columns: 1fr;
          gap: 14px;
          align-items: start;
        }
        @media (min-width: 960px) {
          .cf-host-grid {
            grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.15fr);
            gap: 20px;
          }
          .cf-host-timeline-list {
            max-height: 640px;
          }
          .cf-multi-rooms-2 {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .cf-multi-rooms-3 {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (min-width: 1320px) {
          .cf-multi-rooms-3 {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }
      `}</style>

      {/* 상단 멀티-룸 관제 컨트롤 바 */}
      <div style={{
        padding: "12px 16px", borderRadius: 14, background: "#1F2933", color: "#fff",
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12,
      }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span style={{
            fontSize: 12, fontWeight: 900, padding: "4px 10px", borderRadius: 999,
            background: "#2E6F5E", color: "#fff",
          }}>
            🖥️ PC 멀티 관제 ({rooms.length}/{MAX_WATCH_ROOMS}방)
          </span>
          {rooms.length > 1 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <button
                type="button"
                onClick={() => setFocusRoomId("all")}
                style={{
                  padding: "5px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.22)",
                  background: focusRoomId === "all" ? "#FAF6EE" : "transparent",
                  color: focusRoomId === "all" ? "#1F2933" : "#E2E8F0",
                  fontSize: 11, fontWeight: 800, cursor: "pointer",
                }}
              >전체 {rooms.length}방 나란히</button>
              {rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setFocusRoomId(r.id)}
                  style={{
                    padding: "5px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.22)",
                    background: focusRoomId === r.id ? "#FAF6EE" : "transparent",
                    color: focusRoomId === r.id ? "#1F2933" : "#E2E8F0",
                    fontSize: 11, fontWeight: 700, cursor: "pointer",
                  }}
                >{r.code}</button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {rooms.length < MAX_WATCH_ROOMS && (
            <form onSubmit={handleAddRoom} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                type="text"
                value={addCode}
                onChange={(e) => setAddCode(e.target.value.toUpperCase())}
                placeholder="추가 방 코드 (예: CF7K2M)"
                maxLength={8}
                style={{
                  width: 155, padding: "6px 10px", borderRadius: 8,
                  border: "1px solid rgba(255,255,255,0.28)", background: "rgba(255,255,255,0.1)",
                  color: "#fff", fontSize: 12, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase",
                }}
              />
              <button
                type="submit"
                disabled={adding || !addCode.trim()}
                style={{
                  padding: "6px 12px", borderRadius: 8, border: "none",
                  background: "#D97706", color: "#fff", fontSize: 12, fontWeight: 800, cursor: "pointer",
                }}
              >{adding ? "연결..." : "+ 방 추가"}</button>
            </form>
          )}
          <button
            type="button"
            onClick={onExit}
            style={{
              padding: "7px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.25)",
              background: "transparent", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer",
            }}
          >← 홈으로</button>
        </div>
      </div>

      {addError && (
        <div style={{
          padding: "8px 12px", borderRadius: 10, background: "#FEF2F2",
          border: "1px solid #FCA5A5", fontSize: 12, color: "#B91C1C", fontWeight: 700,
        }}>{addError}</div>
      )}

      {/* 1~3방 동시 관제 그리드 */}
      <div
        className={
          visibleRooms.length >= 3
            ? "cf-multi-rooms-3"
            : visibleRooms.length === 2
              ? "cf-multi-rooms-2"
              : ""
        }
      >
        {visibleRooms.map((r) => (
          <SingleRoomHostPanel
            key={r.id}
            authUser={authUser}
            initialRoom={r}
            compact={isMulti}
            onCloseRoom={rooms.length > 1 ? handleCloseRoom : undefined}
            onOpenPlayerDebrief={onOpenPlayerDebrief}
          />
        ))}
      </div>
    </div>
  );
}
