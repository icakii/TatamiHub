-- 2026-12-09: push notifications. Each phone/browser that turned them on is
-- one row (a login can have several). Owners manage only their own rows; the
-- send-push function reads them with the service key.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own on push_subscriptions;
create policy push_subscriptions_own on push_subscriptions for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- The 8:00 "training today" reminder: pg_cron calls the function at 05:00 and
-- 06:00 UTC; the function only sends from the run that is 8:00 in Sofia.
-- The job itself (with the function's secret) is created outside this file.
create extension if not exists pg_net;
create extension if not exists pg_cron;
