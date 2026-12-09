import { NextResponse } from "next/server";
import { authenticateUser } from "@/lib/apiAuth";

/**
 * POST /api/rooms/[roomId]/host-comment
 * DELETE /api/rooms/[roomId]/host-comment?eventId=...
 *
 * 방장이 관제 화면에서 특정 플레이어 또는 특정 행동(타임라인 이벤트)에
 * 현장 관찰 코멘트를 남기거나 삭제한다.
 * 저장된 코멘트는 game_room_events(event_type='host_comment')에 기록되어
 * 디브리핑 생성 시 프롬프트에 자동 반영된다.
 */
async function verifyHostAccess(supabaseAdmin, room, user) {
  const isOwner = room.host_user_id === user.id;
  const { data: hostRow } = await supabaseAdmin
    .from("game_room_hosts")
    .select("id, host_name, role")
    .eq("room_id", room.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!isOwner && !hostRow) {
    return { allowed: false };
  }

  let authorName = hostRow?.host_name || "";
  if (!authorName) {
    const { data: profileRow } = await supabaseAdmin
      .from("profiles")
      .select("nickname, full_name")
      .eq("id", user.id)
      .maybeSingle();
    authorName =
      profileRow?.nickname ||
      profileRow?.full_name ||
      user?.user_metadata?.name ||
      (user?.email ? String(user.email).split("@")[0] : "") ||
      (isOwner ? "방장" : "마스터강사");
  }

  return {
    allowed: true,
    authorRole: isOwner ? "owner" : hostRow?.role || "co_host",
    authorName: String(authorName).trim() || "관제강사",
  };
}

export async function POST(request, context) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth.error;

  const { user, supabaseAdmin } = auth;
  const params = await context?.params;
  const roomId = params?.roomId;

  if (!roomId) {
    return NextResponse.json({ success: false, error: "roomId가 필요합니다." }, { status: 400 });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "잘못된 요청 본문입니다." }, { status: 400 });
  }

  const playerId = String(body.playerId || "").trim();
  const comment = String(body.comment || "").trim();
  const turnNumber = Number.isFinite(Number(body.turnNumber)) ? Number(body.turnNumber) : 0;
  const targetEventId = body.targetEventId ? String(body.targetEventId).trim() : null;
  const targetSummary = String(body.targetSummary || "").trim();

  if (!playerId) {
    return NextResponse.json({ success: false, error: "대상 플레이어를 선택해 주세요." }, { status: 400 });
  }
  if (!comment) {
    return NextResponse.json({ success: false, error: "코멘트 내용을 입력해 주세요." }, { status: 400 });
  }
  if (comment.length > 500) {
    return NextResponse.json({ success: false, error: "코멘트는 500자 이내로 입력해 주세요." }, { status: 400 });
  }

  try {
    const { data: room, error: roomErr } = await supabaseAdmin
      .from("game_rooms")
      .select("id, host_user_id, started_at")
      .eq("id", roomId)
      .maybeSingle();

    if (roomErr || !room) {
      return NextResponse.json({ success: false, error: "방을 찾을 수 없습니다." }, { status: 404 });
    }
    const access = await verifyHostAccess(supabaseAdmin, room, user);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: "방장 또는 공동 관제 마스터강사만 코멘트를 남길 수 있습니다." }, { status: 403 });
    }

    const { data: player, error: playerErr } = await supabaseAdmin
      .from("game_room_players")
      .select("id, user_id, player_name, current_turn")
      .eq("id", playerId)
      .eq("room_id", roomId)
      .maybeSingle();

    if (playerErr || !player) {
      return NextResponse.json({ success: false, error: "대상 플레이어를 찾을 수 없습니다." }, { status: 404 });
    }

    let elapsedSec = Number.isFinite(Number(body.elapsedSec)) ? Math.max(0, Math.round(Number(body.elapsedSec))) : null;
    if (elapsedSec == null) {
      const startedMs = room.started_at ? new Date(room.started_at).getTime() : Date.now();
      elapsedSec = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
    }

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from("game_room_events")
      .insert({
        room_id: roomId,
        player_id: player.id,
        user_id: player.user_id,
        player_name: player.player_name,
        turn_number: turnNumber || Number(player.current_turn || 0),
        elapsed_sec: elapsedSec,
        event_type: "host_comment",
        card_category: "host_comment",
        card_name: targetSummary.slice(0, 120),
        action: "comment",
        amount: 0,
        cashflow_delta: 0,
        summary: comment,
        payload: {
          authorRole: access.authorRole,
          authorName: access.authorName,
          hostUserId: user.id,
          targetEventId,
          targetSummary,
        },
      })
      .select("*")
      .single();

    if (insertErr) {
      return NextResponse.json({ success: false, error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, event: inserted });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e?.message || "코멘트 저장에 실패했습니다." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, context) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth.error;

  const { user, supabaseAdmin } = auth;
  const params = await context?.params;
  const roomId = params?.roomId;
  const url = new URL(request.url);
  const eventId = url.searchParams.get("eventId");

  if (!roomId || !eventId) {
    return NextResponse.json({ success: false, error: "roomId와 eventId가 필요합니다." }, { status: 400 });
  }

  try {
    const { data: room, error: roomErr } = await supabaseAdmin
      .from("game_rooms")
      .select("id, host_user_id")
      .eq("id", roomId)
      .maybeSingle();

    if (roomErr || !room) {
      return NextResponse.json({ success: false, error: "방을 찾을 수 없습니다." }, { status: 404 });
    }
    const access = await verifyHostAccess(supabaseAdmin, room, user);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: "방장 또는 공동 관제 마스터강사만 코멘트를 삭제할 수 있습니다." }, { status: 403 });
    }

    const { error: delErr } = await supabaseAdmin
      .from("game_room_events")
      .delete()
      .eq("id", eventId)
      .eq("room_id", roomId)
      .eq("event_type", "host_comment");

    if (delErr) {
      return NextResponse.json({ success: false, error: delErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e?.message || "코멘트 삭제에 실패했습니다." },
      { status: 500 }
    );
  }
}
