-- ═══════════════════════════════════════════════════════════════
-- 🎓 마스터강사 공동 관제 (방당 최대 3명) 스키마 & RLS 업데이트
-- ═══════════════════════════════════════════════════════════════

create table if not exists public.game_room_hosts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  host_name text not null,
  role text not null default 'co_host' check (role in ('owner', 'co_host')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (room_id, user_id)
);

create index if not exists idx_game_room_hosts_room on public.game_room_hosts(room_id, joined_at);

-- is_room_host: 방장(owner) + 등록된 공동 관제자(co_host) 모두 포함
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
  ) or exists (
    select 1 from public.game_room_hosts h
    where h.room_id = _room_id and h.user_id = auth.uid()
  );
$$;

-- game_rooms UPDATE 정책: 공동 관제자도 게임 시작/종료 가능
drop policy if exists rooms_update_host on public.game_rooms;
create policy rooms_update_host on public.game_rooms
  for update to authenticated
  using (public.is_room_host(id))
  with check (public.is_room_host(id));

-- game_room_hosts 권한 및 RLS
alter table public.game_room_hosts enable row level security;
revoke all on public.game_room_hosts from anon;
grant select, insert, update, delete on public.game_room_hosts to authenticated;

drop policy if exists room_hosts_select on public.game_room_hosts;
drop policy if exists room_hosts_insert_owner on public.game_room_hosts;
drop policy if exists room_hosts_update_own on public.game_room_hosts;
drop policy if exists room_hosts_delete_own on public.game_room_hosts;

create policy room_hosts_select on public.game_room_hosts
  for select to authenticated
  using (true);

create policy room_hosts_insert_owner on public.game_room_hosts
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.game_rooms r
      where r.id = room_id and r.host_user_id = auth.uid()
    )
  );

create policy room_hosts_update_own on public.game_room_hosts
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy room_hosts_delete_own on public.game_room_hosts
  for delete to authenticated
  using (user_id = auth.uid());

-- Realtime 활성화
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_room_hosts'
  ) then
    alter publication supabase_realtime add table public.game_room_hosts;
  end if;
end $$;
