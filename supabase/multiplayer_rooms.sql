-- ═══════════════════════════════════════════════════════════════
-- 🎲 캐쉬플로우 코치 — 한 테이블(2~6명) 실시간 멀티플레이 & 방장 관제 스키마
-- ═══════════════════════════════════════════════════════════════
-- 실행 위치: Supabase Dashboard → SQL Editor
-- 특징:
--   1. 로그인한 사용자(authenticated)만 접근 가능 (anon 전부 차단)
--   2. 방장(host_user_id)은 플레이어로 참여하지 않고 대기실·타임라인 관제 허브 역할
--   3. 게임 중(status = 'playing')에는 참가자가 본인 화면만 보고, 방장만 전원/타임라인 조회 가능
--   4. 게임 종료(status = 'ended') 후 참가자도 방장의 판 전체 타임라인을 받아 디브리핑에 활용 가능
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null default '캐쉬플로우 테이블',
  host_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'ended')),
  version text not null default '101' check (version in ('101', '202')),
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_game_rooms_code on public.game_rooms(code);
create index if not exists idx_game_rooms_host on public.game_rooms(host_user_id, created_at desc);

create table if not exists public.game_room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_name text not null,
  job text,
  is_ready boolean not null default false,
  current_turn integer not null default 0,
  cash integer not null default 0,
  total_cf integer not null default 0,
  monthly_expense integer not null default 0,
  passive_income integer not null default 0,
  total_assets integer not null default 0,
  total_debt integer not null default 0,
  escaped boolean not null default false,
  assets_snapshot jsonb not null default '[]'::jsonb,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (room_id, user_id)
);

create index if not exists idx_game_room_players_room on public.game_room_players(room_id, joined_at);

create table if not exists public.game_room_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id uuid not null references public.game_room_players(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_name text not null,
  turn_number integer not null default 0,
  elapsed_sec integer not null default 0,
  event_type text not null default 'turn',
  card_category text not null default '',
  card_name text not null default '',
  action text not null default 'triggered',
  amount integer not null default 0,
  cashflow_delta integer not null default 0,
  cash_after integer,
  total_cf_after integer,
  summary text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_game_room_events_room_time on public.game_room_events(room_id, elapsed_sec, created_at);

-- ── RLS 순환 참조 방지를 위한 SECURITY DEFINER Helper ──
create or replace function public.is_room_host(_room_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.game_rooms r
    where r.id = _room_id and r.host_user_id = auth.uid()
  );
$$;

create or replace function public.is_room_member(_room_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.game_room_players p
    where p.room_id = _room_id and p.user_id = auth.uid()
  );
$$;

create or replace function public.room_status_of(_room_id uuid)
returns text
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select r.status from public.game_rooms r where r.id = _room_id limit 1;
$$;

revoke all on function public.is_room_host(uuid) from public, anon;
revoke all on function public.is_room_member(uuid) from public, anon;
revoke all on function public.room_status_of(uuid) from public, anon;
grant execute on function public.is_room_host(uuid) to authenticated;
grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.room_status_of(uuid) to authenticated;

-- ── 권한 및 RLS 활성화 ──
alter table public.game_rooms enable row level security;
alter table public.game_room_players enable row level security;
alter table public.game_room_events enable row level security;

revoke all on public.game_rooms from anon;
revoke all on public.game_room_players from anon;
revoke all on public.game_room_events from anon;

grant select, insert, update, delete on public.game_rooms to authenticated;
grant select, insert, update, delete on public.game_room_players to authenticated;
grant select, insert on public.game_room_events to authenticated;

-- game_rooms 정책
drop policy if exists rooms_select_authenticated on public.game_rooms;
drop policy if exists rooms_insert_host on public.game_rooms;
drop policy if exists rooms_update_host on public.game_rooms;
drop policy if exists rooms_delete_host on public.game_rooms;

create policy rooms_select_authenticated on public.game_rooms
  for select to authenticated using (true);
create policy rooms_insert_host on public.game_rooms
  for insert to authenticated with check (host_user_id = auth.uid());
create policy rooms_update_host on public.game_rooms
  for update to authenticated using (host_user_id = auth.uid()) with check (host_user_id = auth.uid());
create policy rooms_delete_host on public.game_rooms
  for delete to authenticated using (host_user_id = auth.uid());

-- game_room_players 정책
drop policy if exists room_players_select on public.game_room_players;
drop policy if exists room_players_insert on public.game_room_players;
drop policy if exists room_players_update_own on public.game_room_players;
drop policy if exists room_players_delete_own_or_host on public.game_room_players;

-- 게임 중(playing)에는 본인 행과 방장만 조회 가능! 대기실(waiting)·종료(ended) 시에만 멤버끼리 조회 가능
create policy room_players_select on public.game_room_players
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_room_host(room_id)
    or (public.room_status_of(room_id) in ('waiting', 'ended') and public.is_room_member(room_id))
  );

-- 방장은 플레이어로 입장하지 않음 (host_user_id <> auth.uid())
create policy room_players_insert on public.game_room_players
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and not public.is_room_host(room_id)
    and public.room_status_of(room_id) = 'waiting'
  );

create policy room_players_update_own on public.game_room_players
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy room_players_delete_own_or_host on public.game_room_players
  for delete to authenticated
  using (user_id = auth.uid() or public.is_room_host(room_id));

-- game_room_events 정책
drop policy if exists room_events_select on public.game_room_events;
drop policy if exists room_events_insert_own on public.game_room_events;

-- 게임 중에는 본인 이벤트와 방장만 조회 가능, 방 종료 후에는 멤버도 방장의 전체 타임라인 조회 가능
create policy room_events_select on public.game_room_events
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_room_host(room_id)
    or (public.room_status_of(room_id) = 'ended' and public.is_room_member(room_id))
  );

create policy room_events_insert_own on public.game_room_events
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_room_member(room_id)
  );

-- ── Realtime 활성화 ──
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_rooms'
  ) then
    alter publication supabase_realtime add table public.game_rooms;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_room_players'
  ) then
    alter publication supabase_realtime add table public.game_room_players;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_room_events'
  ) then
    alter publication supabase_realtime add table public.game_room_events;
  end if;
end $$;
