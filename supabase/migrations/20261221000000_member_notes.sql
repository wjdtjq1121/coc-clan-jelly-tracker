-- 클랜원별 운영 메모 (공격 조합 · 메모). 관리자만 읽고 쓸 수 있어요.
-- 태그 기준이라 클랜을 옮기거나 나갔다 돌아와도 메모가 남아요.
create table if not exists public.member_notes (
  player_tag  text primary key check (player_tag ~ '^#[0-9A-Z]{3,12}$'),
  player_name text not null default '',
  combo       text not null default '',
  memo        text not null default '',
  updated_at  timestamptz not null default now()
);

-- 정책이 없어서 API로 직접 읽거나 쓸 수 없어요. 아래 관리자 RPC로만 다뤄요.
alter table public.member_notes enable row level security;
revoke all on public.member_notes from anon, authenticated;

create or replace function public.admin_get_member_notes(p_token uuid)
returns table (player_tag text, combo text, memo text, updated_at timestamptz)
language plpgsql security definer set search_path = public stable as $$
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  return query select n.player_tag, n.combo, n.memo, n.updated_at from member_notes n;
end $$;

-- 둘 다 비우면 기록을 지워요
create or replace function public.admin_save_member_note(p_token uuid, p_tag text, p_name text, p_combo text, p_memo text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_combo text := left(btrim(coalesce(p_combo, '')), 200);
  v_memo  text := left(btrim(coalesce(p_memo, '')), 2000);
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  if v_combo = '' and v_memo = '' then
    delete from member_notes where player_tag = upper(p_tag);
  else
    insert into member_notes (player_tag, player_name, combo, memo, updated_at)
    values (upper(p_tag), left(coalesce(p_name, ''), 40), v_combo, v_memo, now())
    on conflict (player_tag) do update
      set player_name = excluded.player_name, combo = excluded.combo, memo = excluded.memo, updated_at = now();
  end if;
  return now();
end $$;

revoke execute on function public.admin_get_member_notes(uuid) from public;
revoke execute on function public.admin_save_member_note(uuid, text, text, text, text) from public;
grant execute on function public.admin_get_member_notes(uuid) to anon, authenticated;
grant execute on function public.admin_save_member_note(uuid, text, text, text, text) to anon, authenticated;
