-- 시즌별 리그전 구성: 어떤 클랜을 몇 인(15/30)으로 쓸지. 관리자가 화면에서 바꿔요.
-- clans: [{"tag":"#..","size":15|30}, ...]  (배열 순서 = 채우는 순서)
create table if not exists public.cwl_roster_config (
  season     text primary key check (season ~ '^\d{4}-\d{2}$'),
  clans      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.cwl_roster_config enable row level security;
drop policy if exists "roster config readable" on public.cwl_roster_config;
create policy "roster config readable" on public.cwl_roster_config for select to anon, authenticated using (true);
grant select on public.cwl_roster_config to anon, authenticated;
revoke insert, update, delete on public.cwl_roster_config from anon, authenticated;

create or replace function public.admin_save_roster_config(p_token uuid, p_season text, p_clans jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  if jsonb_typeof(p_clans) <> 'array' or jsonb_array_length(p_clans) < 1 or jsonb_array_length(p_clans) > 20 then
    raise exception 'invalid clans';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_clans) c
    where coalesce(c->>'tag', '') !~ '^#[0-9A-Z]{3,12}$' or coalesce(c->>'size', '') not in ('15', '30')
  ) then
    raise exception 'invalid clans';
  end if;
  insert into cwl_roster_config (season, clans, updated_at)
  values (p_season, (select jsonb_agg(jsonb_build_object('tag', c->>'tag', 'size', (c->>'size')::int)) from jsonb_array_elements(p_clans) c), now())
  on conflict (season) do update set clans = excluded.clans, updated_at = now();
end $$;

revoke execute on function public.admin_save_roster_config(uuid, text, jsonb) from public;
grant execute on function public.admin_save_roster_config(uuid, text, jsonb) to anon, authenticated;
