"use client";

import { useEffect, useMemo, useState } from "react";
import { addHostComment, deleteHostComment, endRoom, fetchRoomState, subscribeRoom } from "@/lib/roomClient";
import { formatElapsedLabel } from "@/lib/multiplayerAnalysis";

function fmtMoney(n) {
  return `$${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
}

export default function RoomHostDashboard({ authUser, initialRoom, onExit }) {
  const [room, setRoom] = useState(initialRoom);
  const [players, setPlayers] = useState([]);
  const [events, setEvents] = useState([]);
  const [hosts, setHosts] = useState([]);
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
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!room?.id) return;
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

  useEffect(() => {
    if (!quickPlayerId && players.length > 0) {
      setQuickPlayerId(players[0].id);
    }
  }, [players, quickPlayerId]);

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

  const handleEndRoom = async () => {
    if (!room?.id || !authUser?.id) return;
    if (typeof window !== "undefined" && !window.confirm("이 판을 종료하고 참가자들이 전체 판 타임라인으로 디브리핑을 뽑을 수 있게 할까요?")) {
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
    setError("");
    try {
      await deleteHostComment({ roomId: room.id, eventId });
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
    } catch (err) {
      setError(err?.message || "코멘트를 삭제하지 못했습니다.");
    }
  };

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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* 상단 관제 헤더 */}
      <div style={{
        padding: "16px 20px", borderRadius: 16, background: "#FAF6EE",
        border: "1px solid #E2D9C8", display: "flex", flexWrap: "wrap",
        justifyContent: "space-between", alignItems: "center", gap: 12,
      }}>
        <div style={{ flex: "1 1 320px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <span style={{
              fontSize: 11, fontWeight: 900, padding: "4px 10px", borderRadius: 999,
              background: room?.status === "ended" ? "#475569" : "#2E6F5E", color: "#fff",
            }}>
              {room?.status === "ended" ? "판 종료 · 디브리핑 열림" : "실시간 공동 관제 중"}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              title="클릭해서 방 코드 복사"
              style={{
                fontSize: 12, fontWeight: 900, color: "#2E6F5E", padding: "3px 10px",
                borderRadius: 999, border: "1px solid #2E6F5E44", background: "#fff",
                cursor: "pointer", letterSpacing: 1,
              }}
            >
              방 코드 {room?.code} {codeCopied ? "✓ 복사됨" : "📋"}
            </button>
            <span style={{
              fontSize: 11, fontWeight: 800, color: "#8C6412", padding: "3px 9px",
              borderRadius: 999, background: "#FEF3C7", border: "1px solid #F59E0B44",
            }}>
              🎓 관제 강사 {Math.max(1, hosts.length)}/3명
            </span>
          </div>
          <div style={{ fontSize: 19, fontWeight: 900, color: "#1F2933", marginTop: 6 }}>
            {room?.title}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 }}>
            <span style={{ fontSize: 12, color: "#52606D" }}>
              경과 <strong>{formatElapsedLabel(elapsedSec)}</strong> · 참가자 <strong>{players.length}명</strong> · 기록 <strong>{events.length}건</strong>
            </span>
            {hosts.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {hosts.map((h) => (
                  <span key={h.user_id} style={{
                    fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 999,
                    background: h.user_id === authUser?.id ? "#2E6F5E18" : "#fff",
                    border: `1px solid ${h.user_id === authUser?.id ? "#2E6F5E" : "#D6CCBA"}`,
                    color: "#334155",
                  }}>
                    {h.host_name}{h.role === "owner" ? "·방장" : "·마스터"}{h.user_id === authUser?.id ? "(나)" : ""}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          {room?.status !== "ended" && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEndRoom}
              style={{
                padding: "9px 14px", borderRadius: 10, border: "none",
                background: "#9E4436", color: "#fff", fontSize: 12, fontWeight: 800, cursor: "pointer",
              }}
            >{busy ? "종료 중..." : "게임 종료 & 디브리핑 열기"}</button>
          )}
          <button
            type="button"
            onClick={onExit}
            style={{
              padding: "9px 12px", borderRadius: 10, border: "1px solid var(--border)",
              background: "#fff", color: "var(--text-2)", fontSize: 12, fontWeight: 700, cursor: "pointer",
            }}
          >나가기</button>
        </div>
      </div>

      {error && <div style={{ fontSize: 12, color: "#B91C1C", fontWeight: 700 }}>{error}</div>}

      <style>{`
        .cf-host-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 16px;
          align-items: start;
        }
        .cf-host-timeline-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
          max-height: 420px;
          overflow-y: auto;
        }
        @media (min-width: 960px) {
          .cf-host-grid {
            grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.15fr);
            gap: 20px;
          }
          .cf-host-timeline-list {
            max-height: 640px;
          }
        }
      `}</style>

      {/* 시장 빈도 KPI */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        {[
          { label: "마켓 카드", val: `${stats.markets}회`, color: "#8C6412" },
          { label: "스몰딜", val: `${stats.smallDeals}회`, color: "#2E6F5E" },
          { label: "빅딜", val: `${stats.bigDeals}회`, color: "#33587F" },
          { label: "쥐트랙 탈출", val: `${stats.escapedCount}/${players.length}명`, color: "#9E4436" },
        ].map((k) => (
          <div key={k.label} style={{
            padding: "10px 12px", borderRadius: 12, background: "var(--surface)",
            border: "1px solid var(--border)", textAlign: "center",
          }}>
            <div style={{ fontSize: 10, color: "var(--text-3)", fontWeight: 700 }}>{k.label}</div>
            <div style={{ fontSize: 16, fontWeight: 900, color: k.color, marginTop: 2 }}>{k.val}</div>
          </div>
        ))}
      </div>

      <div className="cf-host-grid">
      {/* 참여자 현황판 */}
      <div>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text-1)", marginBottom: 8 }}>
          참여자 실시간 현황 ({players.length}명)
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
          {players.map((p) => {
            const coverage = p.monthly_expense > 0
              ? Math.min(100, Math.round((Number(p.passive_income || 0) / Number(p.monthly_expense)) * 100))
              : 0;
            const heldList = Array.isArray(p.assets_snapshot) ? p.assets_snapshot : [];
            return (
              <div key={p.id} style={{
                padding: 12, borderRadius: 12, background: "var(--surface)",
                border: `1.5px solid ${p.escaped ? "#2E6F5E" : "var(--border)"}`,
                display: "flex", flexDirection: "column", gap: 6,
              }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontSize: 14, fontWeight: 900, color: "var(--text-1)" }}>
                    {p.player_name}
                  </div>
                  <span style={{
                    fontSize: 10, fontWeight: 800, padding: "2px 7px", borderRadius: 999,
                    background: p.escaped ? "#2E6F5E" : "#f1f5f9",
                    color: p.escaped ? "#fff" : "#475569",
                  }}>
                    {p.escaped ? "탈출" : `T${p.current_turn || 0}`}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-3)" }}>
                  {p.job || "직업 선택 중"} · 충당률 {coverage}%
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 11 }}>
                  <div>현금 <strong>{fmtMoney(p.cash)}</strong></div>
                  <div>월 CF <strong style={{ color: "#2E6F5E" }}>{fmtMoney(p.total_cf)}</strong></div>
                  <div>총자산 <strong>{fmtMoney(p.total_assets)}</strong></div>
                  <div>부채 <strong style={{ color: "#9E4436" }}>{fmtMoney(p.total_debt)}</strong></div>
                </div>
                {heldList.length > 0 && (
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
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4, paddingTop: 6, borderTop: "1px dashed var(--border)" }}>
                  <span style={{ fontSize: 10, color: "var(--text-3)" }}>
                    방장 코멘트 {commentCountByPlayer[p.id] || 0}건
                  </span>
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
                      padding: "4px 9px", borderRadius: 7, border: "1px solid #2E6F5E55",
                      background: "#2E6F5E12", color: "#2E6F5E", fontSize: 11, fontWeight: 800, cursor: "pointer",
                    }}
                  >
                    + 코멘트
                  </button>
                </div>
                {commentTarget?.type === "player" && commentTarget.playerId === p.id && (
                  <form onSubmit={handleSaveComment} style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                    <input
                      type="text"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder={`${p.player_name} 님 행동 메모 (디브리핑 반영)`}
                      maxLength={500}
                      autoFocus
                      style={{
                        width: "100%", padding: "7px 9px", borderRadius: 8,
                        border: "1px solid #2E6F5E", fontSize: 12, boxSizing: "border-box",
                      }}
                    />
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        onClick={() => setCommentTarget(null)}
                        style={{
                          padding: "4px 10px", borderRadius: 6, border: "1px solid var(--border)",
                          background: "transparent", color: "var(--text-3)", fontSize: 11, cursor: "pointer",
                        }}
                      >취소</button>
                      <button
                        type="submit"
                        disabled={commentSaving || !commentDraft.trim()}
                        style={{
                          padding: "4px 10px", borderRadius: 6, border: "none",
                          background: "#2E6F5E", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer",
                        }}
                      >{commentSaving ? "저장 중..." : "저장"}</button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 실시간 전체 타임라인 */}
      <div style={{
        padding: 16, borderRadius: 14, background: "var(--surface)",
        border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 10,
      }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 900, color: "var(--text-1)" }}>
            판 전체 실시간 타임라인 ({filteredEvents.length}/{events.length}건)
          </div>
          <div style={{ fontSize: 11, color: "var(--text-3)" }}>
            코멘트는 모든 강사에게 실시간 공유되며 디브리핑에 자동 반영됩니다
          </div>
        </div>

        {/* PC 빠른 코멘트 입력 바 */}
        {players.length > 0 && (
          <form onSubmit={handleQuickSave} style={{
            display: "flex", flexWrap: "wrap", gap: 6, padding: 10, borderRadius: 10,
            background: "#FAF6EE", border: "1px solid #E2D9C8", alignItems: "center",
          }}>
            <select
              value={quickPlayerId}
              onChange={(e) => setQuickPlayerId(e.target.value)}
              style={{
                padding: "7px 10px", borderRadius: 8, border: "1px solid #D6CCBA",
                background: "#fff", fontSize: 12, fontWeight: 800, color: "#1F2933",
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
              placeholder="현장 코멘트 빠른 입력 후 Enter (예: 기회 카드 망설이다 패스)"
              maxLength={500}
              style={{
                flex: "1 1 220px", padding: "7px 10px", borderRadius: 8,
                border: "1px solid #D6CCBA", background: "#fff", fontSize: 12,
              }}
            />
            <button
              type="submit"
              disabled={quickSaving || !quickComment.trim()}
              style={{
                padding: "7px 14px", borderRadius: 8, border: "none",
                background: "#2E6F5E", color: "#fff", fontSize: 12, fontWeight: 800, cursor: "pointer",
              }}
            >{quickSaving ? "저장..." : "코멘트 등록"}</button>
          </form>
        )}

        {/* 타임라인 필터 바 */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          {[
            { id: "all", label: "전체" },
            { id: "market", label: "마켓" },
            { id: "opportunity", label: "기회" },
            { id: "comment", label: "강사 코멘트" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTimelineFilter(f.id)}
              style={{
                padding: "4px 10px", borderRadius: 999, fontSize: 11, fontWeight: 800, cursor: "pointer",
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
                marginLeft: "auto", padding: "4px 9px", borderRadius: 999,
                border: "1px solid var(--border)", background: "#fff",
                fontSize: 11, fontWeight: 700, color: "var(--text-2)",
              }}
            >
              <option value="all">전체 참여자 보기</option>
              {players.map((p) => (
                <option key={p.id} value={p.id}>{p.player_name} 만 보기</option>
              ))}
            </select>
          )}
        </div>

        {filteredEvents.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--text-3)", textAlign: "center", padding: 20 }}>
            {events.length === 0
              ? "참가자들이 첫 턴을 기록하면 여기에 실시간으로 쌓입니다."
              : "선택한 필터에 해당하는 기록이 없습니다."}
          </div>
        ) : (
          <div className="cf-host-timeline-list">
            {filteredEvents.map((ev) => {
              const isHostComment = ev.event_type === "host_comment";
              const isMarket = ev.event_type === "market";
              const isBought = ev.action === "bought";
              const isCommentingThis = commentTarget?.type === "event" && commentTarget.targetEventId === ev.id;
              const authorLabel = ev.payload?.authorName ? `${ev.payload.authorName} 코멘트` : "강사 코멘트";
              return (
                <div key={ev.id} style={{
                  padding: "8px 10px", borderRadius: 9,
                  background: isHostComment ? "#FFFBEB" : isMarket ? "#FEF3C7" : isBought ? "#ECFDF5" : "#F8FAFC",
                  border: isHostComment ? "1px solid #D9770655" : "1px solid var(--border)",
                  display: "flex", flexDirection: "column", gap: 6, fontSize: 12,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      {isHostComment && (
                        <span style={{
                          fontSize: 10, fontWeight: 900, padding: "2px 6px", borderRadius: 6,
                          background: "#B45309", color: "#fff", marginRight: 6,
                        }}>{authorLabel}</span>
                      )}
                      <span style={{ fontWeight: 800, color: "#1F2933" }}>{ev.player_name}</span>
                      <span style={{ color: "var(--text-3)", margin: "0 6px" }}>T{ev.turn_number}</span>
                      {isHostComment && ev.card_name ? (
                        <span style={{ color: "#78350F", fontSize: 11, marginRight: 6 }}>[{ev.card_name}]</span>
                      ) : null}
                      <span style={{ color: isHostComment ? "#78350F" : "#334155", fontWeight: isHostComment ? 700 : 400 }}>{ev.summary}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <span style={{ fontSize: 10, color: "var(--text-3)", whiteSpace: "nowrap" }}>
                        {formatElapsedLabel(ev.elapsed_sec)}
                      </span>
                      {isHostComment ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(ev.id)}
                          style={{
                            padding: "2px 6px", borderRadius: 5, border: "1px solid #DC262644",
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
                            padding: "2px 7px", borderRadius: 6, border: "1px solid #2E6F5E44",
                            background: "#fff", color: "#2E6F5E", fontSize: 10, fontWeight: 800, cursor: "pointer",
                          }}
                        >코멘트</button>
                      )}
                    </div>
                  </div>
                  {isCommentingThis && (
                    <form onSubmit={handleSaveComment} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        type="text"
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        placeholder={`${ev.player_name} 님의 이 행동에 대한 코멘트 (예: 망설이다가 대출로 매수)`}
                        maxLength={500}
                        autoFocus
                        style={{
                          flex: 1, padding: "6px 9px", borderRadius: 7,
                          border: "1px solid #2E6F5E", fontSize: 12,
                        }}
                      />
                      <button
                        type="submit"
                        disabled={commentSaving || !commentDraft.trim()}
                        style={{
                          padding: "6px 11px", borderRadius: 7, border: "none",
                          background: "#2E6F5E", color: "#fff", fontSize: 11, fontWeight: 800, cursor: "pointer",
                        }}
                      >{commentSaving ? "저장..." : "저장"}</button>
                      <button
                        type="button"
                        onClick={() => setCommentTarget(null)}
                        style={{
                          padding: "6px 9px", borderRadius: 7, border: "1px solid var(--border)",
                          background: "#fff", color: "var(--text-3)", fontSize: 11, cursor: "pointer",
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
