-- 리그전 참여 신청 · 명단 배정 · 관리자 인증
-- 모든 쓰기는 security definer 함수(RPC)로만 해요. 테이블에 직접 쓰는 권한은 아무에게도 없어요.

create extension if not exists pgcrypto with schema extensions;

-- ---------- 참여 신청 ----------
create table public.cwl_votes (
  season      text not null check (season ~ '^\d{4}-\d{2}$'),
  player_tag  text not null check (player_tag ~ '^#[0-9A-Z]{3,12}$'),
  player_name text not null default '',
  vote        text not null check (vote in ('in', 'out')),
  source      text not null default 'self' check (source in ('self', 'admin')),
  updated_at  timestamptz not null default now(),
  primary key (season, player_tag)
);

-- 누가 언제 바꿨는지 남겨요 (장난 방지용)
create table public.cwl_vote_log (
  id          bigint generated always as identity primary key,
  season      text not null,
  player_tag  text not null,
  vote        text not null,
  source      text not null,
  device      text,
  created_at  timestamptz not null default now()
);
create index on public.cwl_vote_log (season, player_tag, created_at desc);

-- ---------- 명단 배정 ----------
create table public.cwl_roster (
  season      text not null check (season ~ '^\d{4}-\d{2}$'),
  player_tag  text not null check (player_tag ~ '^#[0-9A-Z]{3,12}$'),
  player_name text not null default '',
  clan_tag    text check (clan_tag is null or clan_tag ~ '^#[0-9A-Z]{3,12}$'),
  position    text not null default 'main' check (position in ('main', 'sub')),
  sort_order  int  not null default 0,
  reason      text not null default '',
  updated_at  timestamptz not null default now(),
  primary key (season, player_tag)
);

-- ---------- 관리자 ----------
create table public.admin_config (
  id         int primary key default 1 check (id = 1),
  code_hash  text,
  fails      int not null default 0,
  locked_until timestamptz
);
insert into public.admin_config (id) values (1);

create table public.admin_sessions (
  token      uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days'
);

-- ---------- 권한 ----------
alter table public.cwl_votes      enable row level security;
alter table public.cwl_vote_log   enable row level security;
alter table public.cwl_roster     enable row level security;
alter table public.admin_config   enable row level security;
alter table public.admin_sessions enable row level security;

-- 참여 현황과 명단은 누구나 볼 수 있어요
create policy "votes readable" on public.cwl_votes for select to anon, authenticated using (true);
create policy "roster readable" on public.cwl_roster for select to anon, authenticated using (true);
-- vote_log, admin_* 는 정책이 없어서 API로 읽을 수 없어요

revoke insert, update, delete on public.cwl_votes, public.cwl_vote_log, public.cwl_roster, public.admin_config, public.admin_sessions from anon, authenticated;

-- ---------- 함수 ----------
-- 클랜원 본인 참여 신청 (로그인 없음)
create or replace function public.cast_vote(p_season text, p_tag text, p_name text, p_vote text, p_device text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_vote not in ('in', 'out') then raise exception 'invalid vote'; end if;
  -- 같은 기기에서 1분에 20번 넘게 바꾸면 막아요
  if p_device is not null and (select count(*) from cwl_vote_log where device = p_device and created_at > now() - interval '1 minute') >= 20 then
    raise exception '너무 자주 바꿨어요. 잠시 뒤에 다시 해 주세요.';
  end if;
  insert into cwl_votes (season, player_tag, player_name, vote, source, updated_at)
  values (p_season, upper(p_tag), left(coalesce(p_name, ''), 40), p_vote, 'self', now())
  on conflict (season, player_tag) do update set vote = excluded.vote, player_name = excluded.player_name, source = 'self', updated_at = now();
  insert into cwl_vote_log (season, player_tag, vote, source, device) values (p_season, upper(p_tag), p_vote, 'self', left(p_device, 64));
end $$;

create or replace function public._admin_ok(p_token uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from admin_sessions where token = p_token and expires_at > now());
$$;

create or replace function public.admin_login(p_code text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare c admin_config; t uuid;
begin
  select * into c from admin_config where id = 1 for update;
  if c.code_hash is null then return json_build_object('ok', false, 'error', 'not_configured'); end if;
  if c.locked_until is not null and c.locked_until > now() then return json_build_object('ok', false, 'error', 'locked'); end if;
  if crypt(p_code, c.code_hash) = c.code_hash then
    update admin_config set fails = 0, locked_until = null where id = 1;
    delete from admin_sessions where expires_at < now();
    insert into admin_sessions default values returning token into t;
    return json_build_object('ok', true, 'token', t);
  end if;
  update admin_config set fails = fails + 1, locked_until = case when fails + 1 >= 5 then now() + interval '10 minutes' end where id = 1;
  if c.fails + 1 >= 5 then
    update admin_config set fails = 0 where id = 1;
    return json_build_object('ok', false, 'error', 'locked');
  end if;
  return json_build_object('ok', false, 'error', 'wrong', 'left', 5 - (c.fails + 1));
end $$;

create or replace function public.admin_check(p_token uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select public._admin_ok(p_token);
$$;

create or replace function public.admin_logout(p_token uuid)
returns void language sql security definer set search_path = public as $$
  delete from admin_sessions where token = p_token;
$$;

-- 관리자가 대신 참여/불참 입력 (p_vote null 이면 기록 삭제)
create or replace function public.admin_set_vote(p_token uuid, p_season text, p_tag text, p_name text, p_vote text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_vote is null then
    delete from cwl_votes where season = p_season and player_tag = upper(p_tag);
  else
    insert into cwl_votes (season, player_tag, player_name, vote, source, updated_at)
    values (p_season, upper(p_tag), left(coalesce(p_name, ''), 40), p_vote, 'admin', now())
    on conflict (season, player_tag) do update set vote = excluded.vote, player_name = excluded.player_name, source = 'admin', updated_at = now();
  end if;
  insert into cwl_vote_log (season, player_tag, vote, source) values (p_season, upper(p_tag), coalesce(p_vote, 'clear'), 'admin');
end $$;

-- 시즌 명단 전체 저장 (덮어쓰기)
-- p_rows: [{"tag":"#..","name":"..","clan":"#..|null","position":"main|sub","order":1,"reason":".."}]
create or replace function public.admin_save_roster(p_token uuid, p_season text, p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from cwl_roster where season = p_season;
  insert into cwl_roster (season, player_tag, player_name, clan_tag, position, sort_order, reason, updated_at)
  select p_season, upper(r->>'tag'), left(coalesce(r->>'name', ''), 40), nullif(r->>'clan', ''),
         coalesce(r->>'position', 'main'), coalesce((r->>'order')::int, 0), left(coalesce(r->>'reason', ''), 200), now()
  from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  return n;
end $$;

-- 관리자 코드 설정은 대시보드/CLI에서 직접: select public.admin_set_code('새코드');
create or replace function public.admin_set_code(p_code text)
returns void language sql security definer set search_path = public, extensions as $$
  update admin_config set code_hash = crypt(p_code, gen_salt('bf')), fails = 0, locked_until = null where id = 1;
$$;

-- 함수 실행 권한: 공개 RPC 와 관리자 RPC 만 열고 내부 함수는 닫아요
revoke execute on function public.admin_set_code(text) from public, anon, authenticated;
revoke execute on function public._admin_ok(uuid) from public, anon, authenticated;
grant execute on function public.cast_vote(text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_login(text) to anon, authenticated;
grant execute on function public.admin_check(uuid) to anon, authenticated;
grant execute on function public.admin_logout(uuid) to anon, authenticated;
grant execute on function public.admin_set_vote(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_save_roster(uuid, text, jsonb) to anon, authenticated;
