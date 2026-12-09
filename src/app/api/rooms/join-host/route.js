import { NextResponse } from "next/server";
import { authenticateUser } from "@/lib/apiAuth";

const MAX_ROOM_HOSTS = 3;

async function checkMasterOrAdmin(supabaseAdmin, userId) {
  const [adminRes, credRes] = await Promise.all([
    supabaseAdmin.from("admins").select("user_id").eq("user_id", userId).maybeSingle(),
    supabaseAdmin
      .from("coach_credentials")
      .select("credential")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  const isAdmin = Boolean(adminRes.data);
  const credential = credRes.data?.credential || null;
  const isMaster = credential === "master";
  return { isMasterHost: isAdmin || isMaster, isAdmin, credential };
}

function resolveDisplayName(user, profileName) {
  if (profileName && String(profileName).trim()) return String(profileName).trim();
  const metaName = user?.user_metadata?.name || user?.user_metadata?.full_name;
  if (metaName && String(metaName).trim()) return String(metaName).trim();
  const email = String(user?.email || "").trim();
  if (email.includes("@")) return email.split("@")[0];
  return "마스터강사";
}

/**
 * GET /api/rooms/join-host
 * 현재 로그인 사용자가 마스터강사(또는 어드민) 관제 권한이 있는지 확인한다.
 */
export async function GET(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth.error;

  const { user, supabaseAdmin } = auth;
  try {
    const status = await checkMasterOrAdmin(supabaseAdmin, user.id);
    return NextResponse.json({ success: true, ...status });
  } catch (e) {
    return NextResponse.json(
      { success: false, isMasterHost: false, error: e?.message || "권한 확인 실패" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/rooms/join-host
 * Body: { code }
 * 마스터강사(또는 어드민)가 방 코드만으로 공동 관제자로 입장한다.
 * 한 방에 최대 3명까지 동시 관제 가능하며, 같은 계정이 여러 탭/PC에서 중복 입장하는 것도 허용된다.
 */
export async function POST(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return auth.error;

  const { user, supabaseAdmin } = auth;

  let body = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "잘못된 요청 본문입니다." }, { status: 400 });
  }

  const code = String(body.code || "").trim().toUpperCase();
  if (!code) {
    return NextResponse.json({ success: false, error: "방 코드를 입력해 주세요." }, { status: 400 });
  }

  try {
    const perm = await checkMasterOrAdmin(supabaseAdmin, user.id);
    if (!perm.isMasterHost) {
      return NextResponse.json(
        { success: false, error: "마스터강사 권한이 있는 계정만 방 코드로 관제 입장할 수 있습니다." },
        { status: 403 }
      );
    }

    const { data: room, error: roomErr } = await supabaseAdmin
      .from("game_rooms")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (roomErr) {
      return NextResponse.json({ success: false, error: roomErr.message }, { status: 500 });
    }
    if (!room) {
      return NextResponse.json({ success: false, error: `방 코드(${code})를 찾을 수 없습니다.` }, { status: 404 });
    }

    // 이미 플레이어로 참여 중인 방인지 확인
    const { data: playerRow } = await supabaseAdmin
      .from("game_room_players")
      .select("id")
      .eq("room_id", room.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (playerRow) {
      return NextResponse.json(
        { success: false, error: "이미 플레이어로 참가 중인 방이라 관제 모드로 전환할 수 없습니다." },
        { status: 400 }
      );
    }

    const { data: profileRow } = await supabaseAdmin
      .from("profiles")
      .select("nickname, full_name")
      .eq("id", user.id)
      .maybeSingle();
    const hostName = resolveDisplayName(user, profileRow?.nickname || profileRow?.full_name);

    const { data: hostsBefore } = await supabaseAdmin
      .from("game_room_hosts")
      .select("*")
      .eq("room_id", room.id)
      .order("joined_at", { ascending: true });

    const currentHosts = hostsBefore || [];
    const existingHost = currentHosts.find((h) => h.user_id === user.id);
    const isOwner = room.host_user_id === user.id;

    if (existingHost) {
      await supabaseAdmin
        .from("game_room_hosts")
        .update({ last_seen_at: new Date().toISOString(), host_name: hostName })
        .eq("id", existingHost.id);
    } else if (isOwner) {
      await supabaseAdmin.from("game_room_hosts").upsert(
        {
          room_id: room.id,
          user_id: user.id,
          host_name: hostName,
          role: "owner",
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: "room_id,user_id" }
      );
    } else {
      // owner가 아직 game_room_hosts에 없을 수 있으므로 실제 고유 관제자 수 계산
      const uniqueHostIds = new Set(currentHosts.map((h) => h.user_id));
      if (room.host_user_id) uniqueHostIds.add(room.host_user_id);

      if (uniqueHostIds.size >= MAX_ROOM_HOSTS) {
        return NextResponse.json(
          { success: false, error: `공동 관제자는 한 방에 최대 ${MAX_ROOM_HOSTS}명까지만 입장할 수 있습니다.` },
          { status: 409 }
        );
      }

      const { error: insErr } = await supabaseAdmin.from("game_room_hosts").insert({
        room_id: room.id,
        user_id: user.id,
        host_name: hostName,
        role: "co_host",
      });
      if (insErr) {
        return NextResponse.json({ success: false, error: insErr.message }, { status: 500 });
      }
    }

    const { data: hostsAfter } = await supabaseAdmin
      .from("game_room_hosts")
      .select("*")
      .eq("room_id", room.id)
      .order("joined_at", { ascending: true });

    return NextResponse.json({
      success: true,
      room,
      hosts: hostsAfter || [],
      isOwner,
    });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e?.message || "관제 입장에 실패했습니다." },
      { status: 500 }
    );
  }
}
