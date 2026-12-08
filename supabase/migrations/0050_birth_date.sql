-- 2026-12-08: registration and the coach's form ask for the date of birth
-- (day, month, year) instead of the ЕГН. ЕГН stays for students who already
-- gave one; new ones get birth_date. "Already in the club" is name + birth date.

alter table members add column if not exists birth_date date
  check (birth_date is null or (birth_date >= date '1920-01-01' and birth_date <= current_date));

-- Fill it in for everyone who has a valid ЕГН already.
update members m
set birth_date = make_date(
  case when substr(egn, 3, 2)::int > 40 then 2000 when substr(egn, 3, 2)::int > 20 then 1800 else 1900 end + substr(egn, 1, 2)::int,
  substr(egn, 3, 2)::int - case when substr(egn, 3, 2)::int > 40 then 40 when substr(egn, 3, 2)::int > 20 then 20 else 0 end,
  substr(egn, 5, 2)::int
)
where birth_date is null and egn ~ '^[0-9]{10}$'
  and (substr(egn, 3, 2)::int - case when substr(egn, 3, 2)::int > 40 then 40 when substr(egn, 3, 2)::int > 20 then 20 else 0 end) between 1 and 12
  and substr(egn, 5, 2)::int between 1 and 28;

create index if not exists members_club_birth_idx on members (club_id, birth_date);
