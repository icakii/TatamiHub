# TatamiHub

Internal admin app for the Tatami platform, used only by the two platform admins: clubs, members, groups, schedule, payments, billing, orders, finance, team board and announcements. This repo also owns the shared Supabase database and Edge Functions that every Tatami repo uses.

## Commands

- `npm install` then `npm run dev` to run locally (needs `.env`, see `.env.example`)
- `npm run build` type-checks (`tsc -b`) and builds. Run it before every push: a type error breaks the deploy.
- `npm run lint` runs oxlint. There are no automated tests.

## Stack

React 18, TypeScript (strict), Vite, React Router 7, TanStack Query, Tailwind 4, Supabase (Postgres, Auth, Row Level Security).

## Working rules

- Small fixes go straight to `main`. Hristo has approved this for the Tatami projects.
- Keep commits small, with a plain one-line message describing what changed for the user.
- Never put a service-role key or any other secret in a `VITE_*` variable or in the repo. Only the Supabase anon key and the Paddle client token belong in the client.
- All four Tatami repos share one Supabase project. The schema, RLS policies, migrations and Edge Functions live in the `TatamiHub` repo under `supabase/`. A change that needs a new column or policy is a new numbered migration there, not an edit here.
- Data access goes through hooks in `src/hooks/` (one per table or feature, built on TanStack Query). Add to the matching hook before querying Supabase from a component.

## Database and functions

- `supabase/migrations/`: numbered SQL files, the source of truth for the schema. Never edit an old migration. Add the next number (`00NN_short_name.sql`).
- Every table has Row Level Security. A new table or column needs its policy in the same migration. `supabase/tests/rls_test.sql` checks that clubs cannot see each other's data and should still end with `ALL RLS CHECKS PASSED`.
- `supabase/functions/`: Edge Functions (member accounts, club signup, join codes, Paddle webhook, announcements, dues reminders, push). Shared helpers are in `_shared/`. The service-role key exists only here, as a function secret.
- Pushing to GitHub does not change the database or deploy functions. Migrations and `supabase functions deploy` are run separately against the live project, so say clearly when a change needs one of those steps.
- `supabase/README.md` covers first-time setup, but only the early migrations. Later ones changed things it describes (for example, self-registration with join codes now exists).

## Paddle

- `scripts/` holds one-off Paddle and seeding scripts, run with `tsx`. They use secret API keys from the environment. Do not run them against live without being asked.
- `.claude/skills/paddle-*` are Paddle's own guides. They assume Next.js, and this project is Vite plus Supabase Edge Functions, so use them for Paddle behaviour, not for file layout.
- `.mcp.json` connects Paddle's docs and sandbox. The sandbox needs `PADDLE_SANDBOX_API_KEY` in the environment.

## Where things are

- `src/pages/`: Clubs, ClubDetail (tabs from `src/components/<area>/`), Orders, Billing, Finance, Board, Calendar.
- No translations here. The Hub is single-language.

## Sibling repos

- `icakii/Tatami`: marketing and ordering site (tatamistudio.net)
- `icakii/TatamiApp`: the one member app for every club, at `/<club-slug>/...`
- `icakii/KimeClub`: public club website for the demo club, Kime Karate Club
- `icakii/TatamiHub`: internal admin hub, plus the shared database and Edge Functions

