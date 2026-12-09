# Slabhold

A social app for sports card collectors, live at [slabhold.app](https://slabhold.app).

- **Collection:** add cards (type them in or scan them), see recent sold prices, an estimated value and how the collection's value moves over time.
- **Social:** a timeline of posts and pickups, replies, follows, profiles, direct messages, notifications and leaderboards.
- **Scanner:** point the camera at a card or a slab, tap to take the photo, confirm the match and save.

Sports cards only. The package name is `cardflip`.

## Stack

- Next.js 16 (App Router), React 19, Tailwind CSS v4, TypeScript.
- Supabase: Postgres, Auth, Storage and RPCs. Migrations are in `supabase/migrations/`.
- Hosted on Vercel. Scheduled jobs are listed in `vercel.json`.
- The iPhone app is a Capacitor shell in `ios-app/`. It loads the same web app.
- Recent sold prices come from Trawl (`lib/comps/`, `lib/value/`). Calls are rate-limited and cost money.

This Next.js version has breaking changes. Read `AGENTS.md` before using an API you aren't sure of.

## Run it locally

Use Node 22 (`.nvmrc`).

```bash
nvm use
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The app starts with no environment variables: without Supabase values it keeps data in the browser only. To use a Supabase project, copy `.env.example` to `.env.local` and fill it in. `.env.example` explains every value. Never commit `.env.local` or any key.

Sold prices stay on sample data unless `COMPS_SOURCE=trawl` and a Trawl key are set. Leave that off for local work.

For a new, empty database: run `supabase/schema.sql` once, then the files in `supabase/migrations/` in order. Never run either against production, and never re-run `schema.sql` on a database that already has data.

## Where things are

| Path | What's in it |
| --- | --- |
| `app/` | Routes: pages, layouts and API routes (`app/api/`) |
| `components/` | React components |
| `lib/` | Logic with no UI: comps, scanner, social, auth and more |
| `supabase/` | `schema.sql` and migrations |
| `scripts/` | Checks CI runs, data import tools and browser walk-throughs (`*.e2e.mjs`) |
| `public/` | Static files: icons, badge art, landing photos |
| `ios-app/` | The Capacitor iPhone shell |
| `docs/` | Screenshots and notes from past PRs, scanner plans, reviews |
| `proxy.ts` | Request proxy: serves the signed-out home at `/` and answers missing pages early |

## Tests and checks

```bash
npm test               # every *.test.ts and *.test.tsx file (node:test through tsx)
npx tsc --noEmit       # typecheck
npm run lint:ci        # ESLint against eslint-baseline.json; the count must not go up
npm run build          # needs no environment variables
npm run bundle:check   # first-load JS per route against bundle-baseline.json (run after build)
```

- Add a test by adding a `*.test.ts` file next to the code. Nothing needs registering.
- A few tests need Postgres 17. `lib/deals/deals-rls.test.ts` and `lib/social/likes.pg.test.ts` read `DEAL_TEST_DATABASE_URL` and `LIKES_TEST_DATABASE_URL`; the `*.postgres.test.ts` files start a throwaway local Postgres themselves. Without Postgres installed those fail or skip locally. CI runs all of them.
- The scanner bake-off is part of `npm test` (`lib/scan/bakeoff.test.ts`). It replays saved scans and scores each one right, open or wrong. A scanner change must leave 0 wrong.
- `scripts/*.e2e.mjs` are browser walk-throughs with Playwright. They are not part of `npm test`; each file's header says how to run it.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`, with a Postgres 17 service:

1. `npm ci`
2. `npm test`
3. `npm run lint:ci`
4. `npm run build`
5. `npm run bundle:check`

The bundle check fails when a guarded route's first-load JS grows more than 10% over its baseline.

## Working rules

`CLAUDE.md` has the standing rules (brand, copy, what is on hold) and `CONTRIBUTING.md` has the detail on Node, lint baselines and the build. The short version: one small PR per task against `main`, tests first, SQL only as an unapplied migration file for review, and no keys in code, tests, PRs or logs.
