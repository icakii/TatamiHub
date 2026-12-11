-- 2026-12-11 plan ladder: Сайт / Сайт + приложение / Само приложение.
-- 'app' is new; 'club_pro' stays allowed so older orders keep validating.
alter table orders drop constraint if exists orders_plan_check;
alter table orders add constraint orders_plan_check
  check (plan in ('site', 'club', 'club_pro', 'app', 'store', 'custom'));
