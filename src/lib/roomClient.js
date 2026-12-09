"use client";

import { supabase } from "@/lib/supabase";
import { normalizeTurnEntryToRoomEvent } from "@/lib/multiplayerAnalysis";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode() {
  let out = "CF";
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export async function createRoom({ title = "캐쉬플로우 테이블", version = "101", hostUserId, hostName = "방장" }) {
  if (!hostUserId) throw new Error("로그인이 필요합니다.");

  let lastError = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    const { data, error } = await supabase
      .from("game_rooms")
      .insert({
        code,
        title: String(title || "캐쉬플로우 테이블").trim() || "캐쉬플로우 테이블",
        version: version === "202" ? "202" : "101",
        host_user_id: hostUserId,
        status: "waiting",
      })
      .select("*")
      .single();

    if (!error && data) {
      await supabase
        .from("game_room_hosts")
        .upsert(
          {
            room_id: data.id,
            user_id: hostUserId,
            host_name: String(hostName || "방장").trim() || "방장",
            role: "owner",
          },
          { onConflict: "room_id,user_id" }
        )
        .then(() => {})
        .catch(() => {});
      return data;
    }
    lastError = error;
    if (!String(error?.message || "").toLowerCase().includes("duplicate")) {
      break;
    }
  }
  throw new Error(lastError?.message || "방을 만들지 못했습니다.");
}

export async function checkMasterHostStatus() {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return { isMasterHost: false, isAdmin: false, credential: null };

    const res = await fetch("/api/rooms/join-host", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { isMasterHost: false, isAdmin: false, credential: null };
    }
    return {
      isMasterHost: Boolean(json.isMasterHost),
      isAdmin: Boolean(json.isAdmin),
      credential: json.credential || null,
    };
  } catch {
    return { isMasterHost: false, isAdmin: false, credential: null };
  }
}

export async function joinRoomAsHost({ code }) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("로그인이 필요합니다.");

  const res = await fetch("/api/rooms/join-host", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ code }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "관제 입장에 실패했습니다.");
  }
  return {
    room: json.room,
    hosts: json.hosts || [],
    isOwner: Boolean(json.isOwner),
  };
}

export async function findRoomByCode(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) throw new Error("방 코드를 입력해 주세요.");

  const { data, error } = await supabase
    .from("game_rooms")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error(`방 코드(${code})를 찾을 수 없습니다.`);
  return data;
}

export async function joinRoomByCode({ code, playerName, userId }) {
  if (!userId) throw new Error("로그인이 필요합니다.");
  const cleanName = String(playerName || "").trim();
  if (!cleanName) throw new Error("참여자 이름을 입력해 주세요.");

  const room = await findRoomByCode(code);
  if (room.host_user_id === userId) {
    throw new Error("방장은 관제 전용이므로 플레이어로 입장하지 않습니다.");
  }

  // 이미 입장한 기록이 있는지 확인
  const { data: existing } = await supabase
    .from("game_room_players")
    .select("*")
    .eq("room_id", room.id)
    .eq("user_id", userId)
    .maybeSingle();

  if (existing) {
    const { data: updated, error: updErr } = await supabase
      .from("game_room_players")
      .update({ player_name: cleanName, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (updErr) throw new Error(updErr.message);
    return { room, player: updated };
  }

  if (room.status !== "waiting") {
    throw new Error("이미 시작됐거나 종료된 방입니다.");
  }

  const { data: currentPlayers, error: listErr } = await supabase
    .from("game_room_players")
    .select("id")
    .eq("room_id", room.id);

  if (listErr) throw new Error(listErr.message);
  if ((currentPlayers || []).length >= 6) {
    throw new Error("정원(최대 6명)이 모두 찼습니다.");
  }

  const { data: joined, error: joinErr } = await supabase
    .from("game_room_players")
    .insert({
      room_id: room.id,
      user_id: userId,
      player_name: cleanName,
      is_ready: false,
    })
    .select("*")
    .single();

  if (joinErr) throw new Error(joinErr.message);
  return { room, player: joined };
}

export async function toggleRoomReady({ roomId, userId, isReady }) {
  const { data, error } = await supabase
    .from("game_room_players")
    .update({ is_ready: Boolean(isReady), updated_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function leaveRoom({ roomId, userId }) {
  const { error } = await supabase
    .from("game_room_players")
    .delete()
    .eq("room_id", roomId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
}

export async function startRoom({ roomId }) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("game_rooms")
    .update({ status: "playing", started_at: now })
    .eq("id", roomId)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function endRoom({ roomId }) {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("game_rooms")
    .update({ status: "ended", ended_at: now })
    .eq("id", roomId)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchRoomState(roomId) {
  const [roomRes, playersRes, eventsRes, hostsRes] = await Promise.all([
    supabase.from("game_rooms").select("*").eq("id", roomId).maybeSingle(),
    supabase
      .from("game_room_players")
      .select("*")
      .eq("room_id", roomId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("game_room_events")
      .select("*")
      .eq("room_id", roomId)
      .order("elapsed_sec", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("game_room_hosts")
      .select("*")
      .eq("room_id", roomId)
      .order("joined_at", { ascending: true }),
  ]);

  if (roomRes.error) throw new Error(roomRes.error.message);
  return {
    room: roomRes.data || null,
    players: playersRes.data || [],
    events: eventsRes.data || [],
    hosts: hostsRes.data || [],
  };
}

export async function fetchRoomDebriefContext(roomId) {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (token) {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/debrief-context`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.success) {
          return {
            room: json.room,
            players: json.players || [],
            events: json.events || [],
          };
        }
      }
    }
  } catch {
    /* fallback to direct supabase query */
  }
  return fetchRoomState(roomId);
}

export async function publishRoomEvent({ roomId, playerId, userId, playerName, entry, elapsedSec = 0 }) {
  if (!roomId || !playerId || !userId || !entry) return null;
  const normalized = normalizeTurnEntryToRoomEvent(entry, { playerName, elapsedSec });
  if (!normalized) return null;

  const { data, error } = await supabase
    .from("game_room_events")
    .insert({
      room_id: roomId,
      player_id: playerId,
      user_id: userId,
      ...normalized,
    })
    .select("*")
    .single();

  if (error) {
    console.warn("[roomClient] 이벤트 전송 실패(무시):", error.message);
    return null;
  }
  return data;
}

export async function updateMyRoomSnapshot({ roomId, userId, snapshot }) {
  if (!roomId || !userId || !snapshot) return null;
  const { data, error } = await supabase
    .from("game_room_players")
    .update({
      job: snapshot.job || null,
      current_turn: Number(snapshot.currentTurn || 0),
      cash: Number(snapshot.cash || 0),
      total_cf: Number(snapshot.totalCF || 0),
      monthly_expense: Number(snapshot.monthlyExpense || 0),
      passive_income: Number(snapshot.passiveIncome || 0),
      total_assets: Number(snapshot.totalAssets || 0),
      total_debt: Number(snapshot.totalDebt || 0),
      escaped: Boolean(snapshot.escaped),
      assets_snapshot: Array.isArray(snapshot.assetsSnapshot) ? snapshot.assetsSnapshot : [],
      updated_at: new Date().toISOString(),
    })
    .eq("room_id", roomId)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();

  if (error) {
    console.warn("[roomClient] 스냅샷 갱신 실패(무시):", error.message);
    return null;
  }
  return data;
}

export function subscribeRoom(roomId, onChange) {
  if (!roomId || typeof onChange !== "function") return () => {};
  const channel = supabase
    .channel(`room:${roomId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_rooms", filter: `id=eq.${roomId}` },
      () => onChange("room")
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_room_players", filter: `room_id=eq.${roomId}` },
      () => onChange("players")
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_room_events", filter: `room_id=eq.${roomId}` },
      () => onChange("events")
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_room_hosts", filter: `room_id=eq.${roomId}` },
      () => onChange("hosts")
    )
    .subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      /* ignore */
    }
  };
}

export async function addHostComment({
  roomId,
  playerId,
  turnNumber = 0,
  elapsedSec = null,
  targetEventId = null,
  targetSummary = "",
  comment,
}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("로그인이 필요합니다.");

  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/host-comment`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      playerId,
      turnNumber,
      elapsedSec,
      targetEventId,
      targetSummary,
      comment,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "코멘트를 저장하지 못했습니다.");
  }
  return json.event;
}

export async function deleteHostComment({ roomId, eventId }) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error("로그인이 필요합니다.");

  const res = await fetch(
    `/api/rooms/${encodeURIComponent(roomId)}/host-comment?eventId=${encodeURIComponent(eventId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "코멘트를 삭제하지 못했습니다.");
  }
  return true;
}
