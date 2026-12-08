-- 2026-12-08: after a competition the club's coaches mark who won a medal.
-- Only the medal (and optional placement) of an entry in their own club;
-- everything else about entries stays as it was.

create or replace function set_competition_result(p_entry_id uuid, p_medal text, p_placement text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club uuid;
begin
  select c.club_id into v_club
  from competition_entries e
  join competitions c on c.id = e.competition_id
  where e.id = p_entry_id;

  if v_club is null or not is_club_staff(v_club) then
    raise exception 'not allowed';
  end if;
  if p_medal is not null and p_medal not in ('gold', 'silver', 'bronze') then
    raise exception 'bad medal';
  end if;

  update competition_entries
  set medal = p_medal,
      placement = nullif(left(trim(coalesce(p_placement, '')), 40), '')
  where id = p_entry_id;
end;
$$;

revoke execute on function set_competition_result(uuid, text, text) from public, anon;
grant execute on function set_competition_result(uuid, text, text) to authenticated;
