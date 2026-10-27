# Standread

Feel the game. Read the game.

Standread is a football workspace. It keeps a published score, a labelled hypothesis, and the Night League game as different kinds of information. Football intelligence, live experience, and immersive reality are the three lines of the product. Night League is the competition inside the app. The default club is Northstand, and the league name can be edited.

Standread is not affiliated with Slam Dunk, the Premier League, TheSportsDB, or any real club. Prices and scores taken from the public Fantasy list stay labelled as that list.

The domain [standread.com](https://standread.com) is registered. This repository is not deployed to it. The source lives at [github.com/FrankAsanteVanLaarhoven/standread](https://github.com/FrankAsanteVanLaarhoven/standread).

The evidence transport and the membership authority still use the NQ-FIN engineering name. That name is not the public wordmark.

## Product family

| Name | Route | What it does |
| --- | --- | --- |
| Standread Live | `?context=live` | Published scores, the match clock, and a hypothesis only before kickoff. |
| Standread Reality | `?context=reality` | The 3D stadium. An account is required. A headset or room session uses that same stadium when the browser offers one. |
| Standread Scout | `?context=scout` | Ranks the public Fantasy list and keeps a shortlist. The price is not a transfer fee. The gap is a season count. |
| Standread Reel | `?context=reel` | Steps through player cards and downloads one. It is not match footage. |
| Standread Play | `?context=league` | Night League: the squad, the pitch, and the kick. No account is required. |
| Standread Agents | `?context=agents` | Choose the live reader, the scout, the studio, or the pro seat. Each reading is counted from the desk. |
| Standread Studio | `?context=studio` | The tactics board, a score bug from the public list, and a lower third. |
| Standread Pro | `?context=pro` | Club, analyst, and player-manager seats. Not the Professional access tier. |

## Workspaces

The shell is one desktop. God View and Night League open without an account. Reality Engine and Investigation ask for one.

| Surface | Route | What it is |
| --- | --- | --- |
| God View | `/app` | Live fixtures, entities, and the relationship graph. |
| Night League | `/app?context=league` | A 15-player squad, budget of 100.0, formations, the pitch, tactics marks, the kick, and the season gap. |
| Reality Engine | `/app?context=reality` | One fixture: live state, the 2D and 3D tactical board, the recorder, and the intelligence desk. |
| Investigation | `/app?context=investigation` | A relationship graph for entities and claims. |
| Match Theatre | `?watch=` | A watch window for one fixture. |
| Entity dossier | `?entity=kind:id` | A profile for a player, club, or official. |
| Registry | Cmd/Ctrl+K | Search across entities. |

Audiences and the longer walkthrough are in [MANUAL.md](./MANUAL.md). The Night League check record is in [docs/quality/LEAGUE.md](./docs/quality/LEAGUE.md).

## Principle

Every derived or hypothetical surface is labelled. A simulation, a projection, or an analyst hypothesis is not shown as an observed fact. The public feed does not send a shot map or a ball path. Stats rows are counts. A score is shown only when the list has published one. A hypothesis is offered only before kickoff.

## Stack

- Next.js 16.3 App Router, React 19, TypeScript 5.7
- Tailwind CSS v4, Space Grotesk, Geist Mono
- SWR for the client read model
- Neon Postgres, Drizzle, Better Auth
- react-three-fiber, drei, and three for the analyst stadium
- Framer Motion
- Package manager: pnpm

`pnpm build` does not fail on TypeScript errors. `typescript.ignoreBuildErrors` is set in `next.config.mjs`. Use the check below when a type error matters.

## Layout

```
app/
  page.tsx                         Landing
  app/page.tsx                     Shell
  sign-in/  sign-up/  account/     Accounts
  api/auth/                        Better Auth
  api/fpl/                         Public Fantasy list proxy
  api/                             Fixtures, scene, entities, graph
components/
  landing/                         Landing, including the product family
  os/                              Shell, workspaces, tactical board, 3D
  os/league/                       Night League desk
  auth/                            Tier context and gates
lib/
  league/                          Night League engines and tests
  tactical/                        Recorder, report, intelligence scaffold
  nqfin/                           Evidence transport client
  auth.ts  session.ts  tiers.ts    Identity and the capability matrix
  db/                              Drizzle client and schema
```

The `backend/` directory is a separate checkout. It is not part of this application and it is not committed here.

## Run

```bash
pnpm install
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Night League is [http://127.0.0.1:3000/app?context=league](http://127.0.0.1:3000/app?context=league).

God View and Night League run without a database. Accounts, Reality Engine, and Investigation need the variables below.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | For accounts | Neon connection string. Shared by Drizzle and Better Auth. |
| `BETTER_AUTH_SECRET` | For accounts | At least 32 characters. `openssl rand -base64 32`. |
| `BETTER_AUTH_URL` | No | Set it only when the public origin cannot be inferred. |
| `NEXT_PUBLIC_APP_ENV` | No | `production` holds the process to production rules. A preview build would otherwise look like production because `next build` sets `NODE_ENV`. |
| `OPENROUTER_API_KEY` | No | Server key for the hypothesis desk model link. Empty leaves the reasoning scaffold and does not call a model. |
| `OPENROUTER_MODEL` | No | Default OpenRouter slug. The desk lists `~openai/gpt-sol-latest`, `~anthropic/claude-sonnet-latest`, and `~anthropic/claude-opus-latest`, plus this value when it is a slug. |
| `OPENROUTER_SITE_URL` | No | Sent as `HTTP-Referer` on a model call. |
| `THESPORTSDB_API_KEY` | No | Match and squad acquisition. Empty uses the free test key. |
| `X_BEARER_TOKEN` | No | Fact-file posts. Empty leaves that wire unavailable. |
| `REDIS_URL` | No | Cache for the fact-file wire. |
| `TWITCH_CLIENT_ID` | No | Live check for a correspondent channel on the fact file. |
| `TWITCH_CLIENT_SECRET` | No | Pairs with the Twitch client id. |
| `NEWS_RSS_EXTRA` | No | Extra https feeds, comma-separated. |

The names and the empty lines live in `.env.example`. Put real values in `.env.local`. Restart the dev server after a change. A model reading uses only the board packet it is given and is labelled as a hypothesis, not an observation.

In development, a missing `BETTER_AUTH_SECRET` leaves sign-in on a setup notice and the shell in view-only mode. In production the process refuses to start without that secret.

## Accounts and tiers

The capability matrix is `lib/tiers.ts`.

| Id | Name on screen | What it grants |
| --- | --- | --- |
| `free` | Supporter | View. God View is open without an account. With an account, Reality Engine and Investigation open read-only. |
| `pro` | Professional | Supporter, plus tactical editing, the 3D stadium, the recorder, intelligence briefs, export, and saved squads. Shown at $29 a month. |
| `enterprise` | Enterprise | Professional, plus organization seats, API access, and governance tools. Price is custom. |

Those prices are labels. No payment provider is connected. The account page writes the plan this server uses (`standread_seat`). The account locks and the shell read that same row. `profile.tier` stays a preference: `changeTier` and `completeOnboarding` still refuse a write of `pro` or `enterprise` onto the profile. NQ-FIN membership assignment is a separate service and is not what this page writes.

## Data

| Data | Direction | Path |
| --- | --- | --- |
| Match and entity reads | Server to browser | `lib/client/api` through `app/api/*`, cached with SWR |
| Public Fantasy list | Fantasy site to browser | `app/api/fpl/bootstrap-static` and `app/api/fpl/fixtures` |
| Session and plan | Server to browser | `getSessionInfo()` reads `standread_seat` into the tier provider |
| Profile writes | Browser to server | `app/actions/profile.ts`, scoped by user id. Paid tiers are not written here. |
| Plan choice | Browser to server | `app/actions/seat.ts` writes `standread_seat` |
| Sign-in | Browser to server | Better Auth at `/api/auth/*` |

Night League stores its squad in the browser under the existing `northstand.*` keys. The season programme is kept in memory and is not written there. Opposition ids are not written into the squad.

## Night League

The pitch is 105 by 68 metres. The league drawing uses that frame. The analyst stadium keeps its own 0–100 board and is a separate surface.

The kick is the flight model in `lib/league/flight.ts`. From the central free kick, power 0.86, place 0.72, and curl 0.05 is a goal. A straight 0.7 kick meets the wall. With the kick desk active and Play off, ArrowDown lowers power by 0.06. Space strikes. A and D curl. On the pitch, WASD moves only while Play is on.

The first kick of a gameweek scores. Later kicks are friendlies because the gameweek is settled. Live refresh is the Update matches control. It re-reads the fixture list and does not rebuild the squad.

## Checks

```bash
pnpm test
./node_modules/.bin/tsc --noEmit --incremental false
```

`pnpm test` runs `node --experimental-strip-types --test` on `lib/**/*.test.ts`. League imports inside that tree use a `.ts` suffix so the test runner can resolve them.

## Security

- User-scoped queries filter by `userId`. There is no row-level security policy on the database.
- Better Auth signs the session. The secret stays on the server.
- The client hides a tool the tier does not allow. A privileged server write has to check the tier again.
- `next.config.mjs` does not currently set a security-header block.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Auth pages say setup is required | Set `BETTER_AUTH_SECRET` and restart. |
| Production process exits at boot | The same secret is missing. Production will not run without it. |
| Paid tier does not stick | That refusal is intentional. Membership authority grants Professional and Enterprise. |
| Premier League list does not load | Night League still plays from the squad already on the desk. Use Update matches when the feed answers. |
| Type errors survive `pnpm build` | Run `tsc --noEmit`. The Next build is set to ignore type errors. |
