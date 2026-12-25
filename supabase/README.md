# Supabase project setup

This folder holds the SQL and Edge Functions for the one shared Supabase
project used by all four Tatami repos (`TatamiHub`, `TatamiApp`, `KimeClub` and
`Tatami`). Steps 1-5 need no tooling — paste straight into the dashboard's
SQL Editor. Steps 6 and 7 (the Edge Functions) need the Supabase CLI, since
they deploy code rather than SQL.

## 1. Create the project

1. Go to [supabase.com](https://supabase.com) and sign in (or create a free account).
2. **New project** -> pick your organization -> name it (e.g. `tatami`) -> set a database password (save it somewhere, you'll want it later for direct Postgres access) -> pick a region close to Bulgaria (e.g. Frankfurt) -> **Create new project**. Free tier, no card required.
3. Once it's done provisioning, go to **Project Settings -> API**. You need two values from that page for both repos' `.env`:
   - **Project URL** -> `VITE_SUPABASE_URL`
   - **anon public** key (under Project API keys) -> `VITE_SUPABASE_ANON_KEY`

Never copy the `service_role` key into either app's `.env` — that key bypasses RLS entirely and must only ever live in an Edge Function secret.

## 2. Run the migrations

Open **SQL Editor** in the dashboard and run every file in `migrations/` in numeric order, from `0001_schema.sql` to the highest number (paste contents, click Run). Each file starts with a comment saying what it changes. Never skip one or change the order: later files build on earlier ones.

## 3. Load the demo data (optional but recommended)

Run `seed.sql`. It creates:

- Kime Karate Club (`localhost` domain, 7 belts, 3 classes, one schedule-change notice)
- 12 fictional members with a mix of belts, statuses and payment states
- A second, minimal "RLS Test Club B" used only by the test script below to prove cross-club isolation

Everything in it is fictional and marked as such in the file.

## 4. Prove the RLS policies actually work

Run `tests/rls_test.sql` after the migrations and seed. It impersonates a Kime student, a Club B student, the Kime coach, an anonymous visitor, and a platform admin (by faking the JWT `sub` claim the same way PostgREST does), and asserts each one can only see what they should. A clean run ends with `ALL RLS CHECKS PASSED`; any violation raises an exception naming exactly which check failed.

## 5. Make yourself a platform admin

Create an account at `/signup` in the TatamiHub app (this only creates a login, it doesn't grant access by itself), then find your user id under **Authentication -> Users** in the dashboard and run:

```sql
insert into platform_admins (user_id) values ('YOUR-AUTH-USER-UUID');
```

## 6. Deploy the account-creation Edge Function

A coach or owner can create a login for a member from the admin panel,
which calls `functions/create-member-account`. Students and parents can also
register themselves in the app with their club's join code
(`functions/register-with-code`, added in migration 0039). Both need the
`service_role` key to create a login, so they have to run on Supabase's
servers, not in the browser — deploying them needs the CLI:

No install needed — `npx` runs it on demand:

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>   # found in the dashboard URL, e.g. oosgutqxpnvkfslxatyx
npx supabase functions deploy create-member-account
npx supabase functions deploy register-with-code
```

The other folders in `functions/` deploy the same way, one command per
function name.

Supabase automatically gives every Edge Function `SUPABASE_URL`,
`SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` as environment variables.
The function itself checks the caller is an owner/coach of the target club
(via `is_club_staff()`) before creating anything, so it's safe to leave
publicly reachable. CORS is locked to TatamiHub's own origin via
`_shared/cors.ts` — set the one manual secret below once you know the
production URL (local dev works with no secret set):

```bash
npx supabase secrets set ALLOWED_ORIGINS=https://your-tatamihub-domain.com
```

Comma-separate multiple origins if you ever need more than one (e.g. a
staging URL alongside production).

## 7. Deploy the announcement-email Edge Function

Announcements are written and sent from TatamiHub (not the club site).
In-app delivery is a plain database write, but the email channel needs a
[Resend](https://resend.com) account (free tier) since sending mail needs an
API key that can't live in the browser:

1. Sign up at resend.com (free), create an API key.
2. Deploy the function and set the secret:

```bash
npx supabase functions deploy send-announcement
npx supabase secrets set RESEND_API_KEY=<your-resend-api-key>
```

Sends come from `onboarding@resend.dev` until you verify your own domain in
Resend — fine for testing, but Resend's sandbox mode only delivers to your
own verified email address until a domain is verified, so real delivery to
students needs that step first.

## Re-running after schema changes

Every migration file uses `create table if not exists` / `create or replace function` / `drop policy if exists` so they're safe to re-run. `seed.sql` is also safe to re-run in full, top to bottom: rows with a fixed demo UUID use `on conflict (id) do nothing`, `club_billing`'s prices use an upsert (so pricing changes actually apply on re-run, without resetting `paid_until`), and the few tables with no fixed id (`payments`, `notifications`, `class_notices`, `member_notes`) delete their own demo rows right before re-inserting them.
