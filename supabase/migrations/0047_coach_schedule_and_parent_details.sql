-- 2026-12-02: clubs run themselves day to day.
--   1) Coaches create their groups and the weekly schedule (until now only
--      we could, from the Hub).
--   2) Parents (or the student) keep the child's sizes up to date: height,
--      weight, kimono size and phone numbers. Nothing else: belt, group,
--      fee and status stay with the coach.

-- 1) Groups and schedule ---------------------------------------------------------
drop policy if exists groups_staff_write on groups;
create policy groups_staff_write on groups for all
using (is_club_staff(club_id)) with check (is_club_staff(club_id));

drop policy if exists classes_staff_write on classes;
create policy classes_staff_write on classes for all
using (is_club_staff(club_id)) with check (is_club_staff(club_id));

-- Sane values whoever writes them.
alter table classes drop constraint if exists classes_weekday_check;
alter table classes add constraint classes_weekday_check check (weekday between 0 and 6) not valid;
alter table classes drop constraint if exists classes_duration_check;
alter table classes add constraint classes_duration_check check (duration_min between 10 and 300) not valid;
alter table classes drop constraint if exists classes_title_check;
alter table classes add constraint classes_title_check check (char_length(title) between 1 and 80) not valid;
alter table groups drop constraint if exists groups_name_check;
alter table groups add constraint groups_name_check check (char_length(name) between 1 and 80) not valid;

-- A class's group must belong to the same club.
create or replace function classes_check_group()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.group_id is not null and not exists (select 1 from groups g where g.id = new.group_id and g.club_id = new.club_id) then
    raise exception 'group not in this club';
  end if;
  return new;
end;
$$;
drop trigger if exists classes_check_group on classes;
create trigger classes_check_group before insert or update on classes
for each row execute function classes_check_group();
revoke execute on function classes_check_group() from public, anon, authenticated;

-- 2) Child's details from the family ---------------------------------------------
alter table members add column if not exists gi_size text check (char_length(gi_size) <= 12);

-- The only way a parent or student writes to a members row: these fields,
-- on a profile that belongs to their own login.
create or replace function update_my_member(
  p_member_id uuid,
  p_height_cm int,
  p_weight_kg int,
  p_gi_size text,
  p_phone text,
  p_guardian_phone text,
  p_guardian_email text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not owns_member(p_member_id) then
    raise exception 'not your profile';
  end if;
  if p_height_cm is not null and (p_height_cm < 50 or p_height_cm > 230) then raise exception 'height'; end if;
  if p_weight_kg is not null and (p_weight_kg < 10 or p_weight_kg > 200) then raise exception 'weight'; end if;
  update members set
    height_cm = p_height_cm,
    weight_kg = p_weight_kg,
    gi_size = nullif(left(trim(coalesce(p_gi_size, '')), 12), ''),
    phone = nullif(left(trim(coalesce(p_phone, '')), 40), ''),
    guardian_phone = nullif(left(trim(coalesce(p_guardian_phone, '')), 40), ''),
    guardian_email = nullif(left(trim(coalesce(p_guardian_email, '')), 200), '')
  where id = p_member_id;
end;
$$;
revoke execute on function update_my_member(uuid, int, int, text, text, text, text) from public, anon;
grant execute on function update_my_member(uuid, int, int, text, text, text, text) to authenticated;
