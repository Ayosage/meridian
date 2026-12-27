# Meridian

Meridian is an online Catan implementation with original art and the full
base-game rules: snake-draft setup, dice production, the robber, building,
trades, and development cards. It is a portfolio piece, played in a browser
by three to eight people, or launched from Discord through the Steward bot.
A Vite and React Three Fiber client talks over a WebSocket to one Cloudflare
Durable Object per match, which runs a pure TypeScript rules engine and
sends each seat only what that player may see. Game and infrastructure are
done; art and UI polish are ongoing.

## Where it runs

| Component | Host | URL | Manage |
|---|---|---|---|
| Client | Vercel, team `ayo-b-dev`, project `meridian-client` | https://meridian-client-fawn.vercel.app | Vercel dashboard; root directory `apps/client`; rebuilds on every push to `main` |
| Worker `meridian` (API, Durable Objects) | Cloudflare Workers, Workers Free | https://meridian.aexbrandon.workers.dev/healthz | `wrangler` from `apps/worker`; Cloudflare dashboard, account `0d20e2c235e4e7c443546c886a634f15` |
| CI and Worker deploy | GitHub Actions | https://github.com/Ayosage/meridian/actions | `.github/workflows/ci.yml`, `deploy-worker.yml` |
| Secrets | per host | | `LAUNCH_TOKEN`: `wrangler secret put` (value in `~/.config/meridian-steward/LAUNCH_TOKEN` on Brandon's machine). `VITE_SERVER_URL`: Vercel env. `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`: GitHub repo secrets |
| Launcher | Steward bot on Fly, app `steward-bot` | Discord `/catan` | https://github.com/Ayosage/steward |
| Source | GitHub, public | https://github.com/Ayosage/meridian | default `main`; feature branches merge into `dev`, `dev` goes to `main` by PR |

Everything here is on a free tier. If a dashboard asks for a plan, stop and
ask. `meridian-client.vercel.app` without the suffix is someone else's site.

## Repo map

- `apps/client`: Vite + React Three Fiber client. Lobby, waiting room, the 3D board, HUD, trade and dev-card panels.
- `apps/worker`: the Cloudflare Worker. Abuse guards, then the match-core router; the Catan adapter, bot pilot, and event derivation under `src/catan/`.
- `packages/rules`: pure TypeScript Catan engine. No React, no three, no Workers APIs. Runs in every test layer.
- `packages/protocol`: zod schemas for client to server messages and the Catan intents.
- `@ayosage/match-core` (https://github.com/Ayosage/match-core, tag v0.1.4): the Durable Object engine, router, and browser socket, shared with Wordy Champions. Installed from GitHub in three workspaces.
- `assets/`: the Blender source for the tile slice and its export script.
- `docs/`: local planning docs, gitignored. Start with `docs/PROJECT.md`.

`apps/server/` and `packages/match-core/` hold only stale `node_modules`
and can be deleted.

## Prerequisites

    node --version    # 22 or newer
    pnpm --version    # 10.12.1 (corepack enable, or npm i -g pnpm@10.12.1)

No accounts are needed for local work. The Worker runs locally in
`wrangler dev`.

## First run

1. Install.

       pnpm install

   Ends with "Done" and no warnings.

2. Create the Worker's local env file.

       cp apps/worker/.dev.vars.example apps/worker/.dev.vars

   `TEST_KNOBS=1` lets you play alone with bots and turns off the rate
   limits. Leave `LAUNCH_TOKEN` as `change-me` locally.

3. Start the Worker in one terminal.

       pnpm --filter worker dev

   Ready when it prints `Ready on http://localhost:8787`.

4. Start the client in another.

       pnpm --filter client dev

   Ready when Vite prints `Local: http://localhost:5173/`. No env file is
   needed; the client dials `localhost:8787` by default.

5. Open http://localhost:5173, pick a player count, press Create. Share the
   four-letter code with a second browser or private window, or press Start
   now to fill the empty seats with bots and play alone. The first prompt is
   "Your turn: place a settlement".

## Everyday commands

| Command | What it does | When |
|---|---|---|
| `pnpm test` | every package's tests, one package at a time (rules, protocol, worker inside workerd, client) | before every push |
| `pnpm lint` | `tsc --noEmit` in every package | before every push |
| `pnpm --filter worker dev` | Worker on 8787 | local dev |
| `pnpm --filter client dev` | client on 5173 | local dev |
| `pnpm --filter @meridian/rules test` | rules only, the fastest loop | while changing rules |
| `pnpm --filter worker test` | Worker tests with real Durable Objects and sockets | after touching the adapter or guards |
| `pnpm --filter client test:e2e` | Playwright, two browsers through a match; needs `pnpm --filter client exec playwright install chromium` once and free ports | before merging a flow change |
| `pnpm build` | CI's build (client bundle, Worker dry run) | rarely |

Not for hand use: `pnpm --filter worker deploy` (see Deploy for the line
with the required flags).

## How it works

A browser presses Create and POSTs to `/matches/open` on the Worker. The
Worker (`apps/worker/src/index.ts`) caps the body, checks the per-IP rate
limit, then hands the request to match-core's router, which names a Durable
Object by a new four-letter code. That object is `CatanMatch`
(`apps/worker/src/match.ts`), match-core's match object built around the
Catan adapter in `apps/worker/src/catan/adapter.ts`.

The client (`apps/client/src/net/catan.ts`) opens a WebSocket to
`/matches/CODE/ws`, sends `hello` with a seat token, and gets `welcome` and
a `lobby` message. The host sets the player count and bots and presses
Start; every empty seat gets a bot.

From then on the client sends intents (`{ t: 'intent', intent: { type:
'build', ... } }`), validated by the schemas in `packages/protocol`. The
adapter calls `applyIntent` from `packages/rules`, which returns the next
state or a rule error. The object saves the state in its SQLite storage,
builds a per-seat view with the redaction in the rules package, and
broadcasts a `snapshot` to every socket. Secrets such as hands and dev
cards never leave the object for a seat that may not see them.

The client store (`apps/client/src/scene/catan/catanStore.ts`) ingests the
snapshot; the R3F scene (`apps/client/src/scene`) and the HUD
(`apps/client/src/ui`) render from it. Bots and deadlines run
from the object's single alarm through the pilot in
`apps/worker/src/catan/pilot.ts`. A Discord launch is the same flow started
by Steward's `POST /matches` with the bearer token and a host seat.

## Making a change

Branch from `dev`. Merge finished branches into `dev` locally, push `dev`,
and open the PR from `dev` to `main`. Never base one PR on another.

CI runs on every PR: install, `pnpm test`, `pnpm lint`, the client build,
and a Worker bundle dry run. The E2E suite is not in CI; run it yourself
before merging a change to the join, lobby, or turn flow.

A rule change, end to end:

1. Add the failing test in `packages/rules/test`, then change the source
   under `packages/rules/src/catan/`. `pnpm --filter @meridian/rules test`.
2. If the intent shape changed, update `packages/protocol/src/index.ts` and
   its tests.
3. If the change is visible over the wire, add a case in `apps/worker/test`
   (`test/ws.ts` has helpers to open a seat and read the next message).
   `pnpm --filter worker test`.
4. Update the HUD in `apps/client/src/ui`; keep decisions in the pure
   modules `apps/client/src/scene/catan/hudLogic.ts`, `tradeLogic.ts`, and
   `devCardLogic.ts`, which is where the unit tests are.
   `pnpm --filter client test`.
5. `pnpm test && pnpm lint` from the root, then the E2E suite on spare ports:

       PORT=8791 CLIENT_PORT=5191 pnpm --filter client test:e2e

## Deploy

The Worker deploys itself: a push to `main` that touches `apps/worker/**`,
`packages/**`, or the lockfile runs `deploy-worker.yml`. The client deploys
itself on every push to `main` through Vercel's GitHub integration.

Manual Worker deploy, from `apps/worker`, with both flags every time:

    pnpm exec wrangler deploy \
      --var APP_VERSION:$(git rev-parse --short HEAD) \
      --var CLIENT_ORIGIN:https://meridian-client-fawn.vercel.app

Verify: `curl -s https://meridian.aexbrandon.workers.dev/healthz` reports
the new commit. Roll back: `pnpm exec wrangler rollback` from `apps/worker`;
live matches keep their state. Client roll back: Vercel dashboard,
Deployments, previous deployment, Promote to Production. Logs:
`pnpm exec wrangler tail` from `apps/worker`. Runbook, smoke test, and
free-plan limits: `docs/DEPLOY.md` (local).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `EADDRINUSE` on 8787 or 5173 | another dev server or an E2E run holds the port | `lsof -ti:5173,8787 \| xargs kill -9`, or run on spare ports (below) |
| Worker still on 8787 after `pnpm --filter worker dev -- --port 8788` | pnpm inserts `--` and wrangler ignores what follows | `pnpm --filter worker exec wrangler dev --port 8788`, then `PORT=8788 CLIENT_PORT=5174 pnpm --filter client dev` |
| Deploy worker run is red on Verify but healthz shows the new commit | the edge served the old version inside the workflow's 5s sleep | nothing to redeploy; the deploy passed |
| CORS errors on the live client after a manual deploy | `--var CLIENT_ORIGIN` was omitted, so the file default (localhost) shipped | redeploy with both `--var` flags |
| `pnpm test` hangs or flakes | packages ran in parallel; workerd and real timers starve | keep `turbo run test --concurrency=1` as the root script |
| Worker tests break after bumping `wrangler` | `@cloudflare/vitest-pool-workers` pins its wrangler and workerd | keep `wrangler` 4.124.0 and compat date 2026-08-15 until the pool moves |
| A rate limiter never refuses | bindings are absent under vitest and `wrangler dev`; production counts per Cloudflare location | test against production, sequentially, on one connection |
| `docs/` disappeared after a checkout | an old commit tracked `docs/`; switching away deleted the ignored copy | `git checkout 7d6db85 -- docs && git reset -q docs` |
| The Worker comes back after you kill it, or `lsof` shows nothing while 8787 is busy | killing workerd leaves its wrangler parent, which respawns it; `lsof` misses these listeners | kill the `pnpm --filter worker dev` process and its children (`pkill -9 -P <pid>; kill -9 <pid>`), then confirm with `curl localhost:8787/healthz` |
| Component test sees an empty store | zustand 5 serves the initial state to static rendering | render in jsdom with `react-dom/client` and `act`, `// @vitest-environment jsdom` |

## Where to look

| To change | Open |
|---|---|
| A game rule | `packages/rules/src/catan/` (`apply.ts`, `build.ts`, `dev-cards.ts`, `board.ts`) |
| Client to server messages | `packages/protocol/src/index.ts` |
| What the Worker does with an intent | `apps/worker/src/catan/adapter.ts` |
| Bot behaviour | `packages/rules/src/catan/bot.ts`, `apps/worker/src/catan/pilot.ts` |
| Rate limits, body cap | `apps/worker/wrangler.jsonc` (`ratelimits`), `apps/worker/src/guard.ts` |
| Socket, join, reconnect | `apps/client/src/net/catan.ts`, `apps/client/src/net/socket.ts` |
| The 3D board and materials | `apps/client/src/scene/`, `docs/SHADERS.md` |
| HUD, trade, dev cards | `apps/client/src/ui/`, logic in `apps/client/src/scene/catan/hudLogic.ts`, `tradeLogic.ts`, `devCardLogic.ts` |
| Client state | `apps/client/src/scene/catan/catanStore.ts` |
| Lobby and waiting room | `apps/client/src/ui/Lobby.tsx`, `WaitingRoom.tsx`, `waitingRoomLogic.ts` |
| Dev-only screens (`/board`, `/dice`, `/slice`) | `apps/client/src/dev/`, wired in `apps/client/src/main.tsx` |
| E2E driver | `apps/client/e2e/driver.mjs` |
| CI and deploy | `.github/workflows/ci.yml`, `.github/workflows/deploy-worker.yml` |
| Engine internals | https://github.com/Ayosage/match-core |
| Everything above in more depth | `docs/PROJECT.md` (local, gitignored), then `docs/DEPLOY.md`, `docs/BRIEF.md`, `docs/BACKLOG.md` |
