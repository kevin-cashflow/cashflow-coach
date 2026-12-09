import { NextResponse } from "next/server";
import { authenticateUser } from "@/lib/apiAuth";

/**
 * GET /api/rooms/[roomId]/debrief-context
 *
 * 디브리핑 생성 시, 해당 방에 참여한 로그인 회원(또는 방장)이
 * 방장에게 모인 판 전체 타임라인 데이터를 가져간다.
 * (플레이 중 타인 화면을 훔쳐보는 용도가 아니라, 디브리핑 분석 전용)
 */
export async function GET(request, context) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth.error;

  const { user, supabaseAdmin } = auth;
  const params = await context?.params;
  const roomId = params?.roomId;

  if (!roomId) {
    return NextResponse.json({ success: false, error: "roomId가 필요합니다." }, { status: 400 });
  }

  try {
    const { data: room, error: roomErr } = await supabaseAdmin
      .from("game_rooms")
      .select("*")
      .eq("id", roomId)
      .maybeSingle();

    if (roomErr || !room) {
      return NextResponse.json({ success: false, error: "방을 찾을 수 없습니다." }, { status: 404 });
    }

    const { data: players, error: playersErr } = await supabaseAdmin
      .from("game_room_players")
      .select("*")
      .eq("room_id", roomId)
      .order("joined_at", { ascending: true });

    if (playersErr) {
      return NextResponse.json({ success: false, error: playersErr.message }, { status: 500 });
    }

    const isHost = room.host_user_id === user.id;
    const isMember = (players || []).some((p) => p.user_id === user.id);

    if (!isHost && !isMember) {
      return NextResponse.json({ success: false, error: "이 방의 참가자가 아닙니다." }, { status: 403 });
    }

    const { data: events, error: eventsErr } = await supabaseAdmin
      .from("game_room_events")
      .select("*")
      .eq("room_id", roomId)
      .order("elapsed_sec", { ascending: true })
      .order("created_at", { ascending: true });

    if (eventsErr) {
      return NextResponse.json({ success: false, error: eventsErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      room,
      players: players || [],
      events: events || [],
    });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e?.message || "방 데이터를 불러오지 못했습니다." },
      { status: 500 }
    );
  }
}
