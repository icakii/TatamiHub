-- 2026-12-08: competitions after the day.
--   1) A student can sign up in several disciplines of the same competition
--      (one entry per discipline instead of one per competition).
--   2) After the competition date the medal is marked: by the club's coaches
--      on any entry, and by the student (or parent) on their own entries.
--      Only the medal (and, for coaches, the placement); nothing else.

alter table competition_entries drop constraint if exists competition_entries_competition_id_member_id_key;
alter table competition_entries drop constraint if exists competition_entries_one_per_discipline;
alter table competition_entries add constraint competition_entries_one_per_discipline unique (competition_id, member_id, category);

create or replace function set_competition_result(p_entry_id uuid, p_medal text, p_placement text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club uuid;
  v_member uuid;
  v_date date;
  v_staff boolean;
begin
  select c.club_id, e.member_id, c.event_date into v_club, v_member, v_date
  from competition_entries e
  join competitions c on c.id = e.competition_id
  where e.id = p_entry_id;

  if v_club is null then
    raise exception 'not allowed';
  end if;
  v_staff := is_club_staff(v_club);
  -- Families only for their own entries, and only once the day has come.
  if not v_staff and not (owns_member(v_member) and v_date <= current_date) then
    raise exception 'not allowed';
  end if;
  if p_medal is not null and p_medal not in ('gold', 'silver', 'bronze') then
    raise exception 'bad medal';
  end if;

  update competition_entries
  set medal = p_medal,
      placement = case when v_staff then nullif(left(trim(coalesce(p_placement, '')), 40), '') else placement end
  where id = p_entry_id;
end;
$$;

revoke execute on function set_competition_result(uuid, text, text) from public, anon;
grant execute on function set_competition_result(uuid, text, text) to authenticated;
