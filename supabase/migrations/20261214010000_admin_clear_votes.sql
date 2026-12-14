-- 관리자: 여러 명을 참여 목록에서 한 번에 빼기 (투표 기록 삭제 + 명단에서도 삭제)
create or replace function public.admin_clear_votes(p_token uuid, p_season text, p_tags text[])
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _admin_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from cwl_votes where season = p_season and player_tag = any (p_tags);
  get diagnostics n = row_count;
  delete from cwl_roster where season = p_season and player_tag = any (p_tags);
  insert into cwl_vote_log (season, player_tag, vote, source)
  select p_season, t, 'clear', 'admin' from unnest(p_tags) t;
  return n;
end $$;

grant execute on function public.admin_clear_votes(uuid, text, text[]) to anon, authenticated;
