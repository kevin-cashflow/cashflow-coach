"use client";

import { useEffect, useMemo, useState } from "react";
import { endRoom, fetchRoomState, subscribeRoom } from "@/lib/roomClient";
import { formatElapsedLabel } from "@/lib/multiplayerAnalysis";

function fmtMoney(n) {
  return `$${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
}

export default function RoomHostDashboard({ authUser, initialRoom, onExit }) {
  const [room, setRoom] = useState(initialRoom);
  const [players, setPlayers] = useState([]);
  const [events, setEvents] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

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

  const handleEndRoom = async () => {
    if (!room?.id || !authUser?.id) return;
    if (typeof window !== "undefined" && !window.confirm("이 판을 종료하고 참가자들이 전체 판 타임라인으로 디브리핑을 뽑을 수 있게 할까요?")) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await endRoom({ roomId: room.id, hostUserId: authUser.id });
      setRoom(updated);
    } catch (e) {
      setError(e?.message || "방 종료 처리에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* 상단 관제 헤더 */}
      <div style={{
        padding: 16, borderRadius: 14, background: "#FAF6EE",
        border: "1px solid #E2D9C8", display: "flex", flexWrap: "wrap",
        justifyContent: "space-between", alignItems: "center", gap: 12,
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{
              fontSize: 10, fontWeight: 900, padding: "3px 8px", borderRadius: 999,
              background: room?.status === "ended" ? "#475569" : "#2E6F5E", color: "#fff",
            }}>
              {room?.status === "ended" ? "판 종료 · 디브리핑 열림" : "방장 실시간 관제 중"}
            </span>
            <span style={{ fontSize: 12, fontWeight: 800, color: "#2E6F5E" }}>
              방 코드 {room?.code}
            </span>
          </div>
          <div style={{ fontSize: 17, fontWeight: 900, color: "#1F2933", marginTop: 4 }}>
            {room?.title}
          </div>
          <div style={{ fontSize: 11, color: "#52606D", marginTop: 2 }}>
            경과 {formatElapsedLabel(elapsedSec)} · 참가자 {players.length}명 · 기록 {events.length}건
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
              </div>
            );
          })}
        </div>
      </div>

      {/* 실시간 전체 타임라인 */}
      <div style={{
        padding: 14, borderRadius: 14, background: "var(--surface)",
        border: "1px solid var(--border)",
      }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "var(--text-1)", marginBottom: 10 }}>
          판 전체 실시간 타임라인 ({events.length}건)
        </div>
        {events.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--text-3)", textAlign: "center", padding: 16 }}>
            참가자들이 첫 턴을 기록하면 여기에 실시간으로 쌓입니다.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 380, overflowY: "auto" }}>
            {[...events].reverse().map((ev) => {
              const isMarket = ev.event_type === "market";
              const isBought = ev.action === "bought";
              return (
                <div key={ev.id} style={{
                  padding: "8px 10px", borderRadius: 9,
                  background: isMarket ? "#FEF3C7" : isBought ? "#ECFDF5" : "#F8FAFC",
                  border: "1px solid var(--border)",
                  display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10,
                  fontSize: 12,
                }}>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontWeight: 800, color: "#1F2933" }}>{ev.player_name}</span>
                    <span style={{ color: "var(--text-3)", margin: "0 6px" }}>T{ev.turn_number}</span>
                    <span style={{ color: "#334155" }}>{ev.summary}</span>
                  </div>
                  <span style={{ fontSize: 10, color: "var(--text-3)", whiteSpace: "nowrap" }}>
                    {formatElapsedLabel(ev.elapsed_sec)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
