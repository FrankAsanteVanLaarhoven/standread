# Night League merge check

Local development on 26 October 2026. Host checkout:
`/Users/favl/Desktop/untitled folder 4/nq-fin-ui`. No deploy. No commit.

Preview: `pnpm exec next dev -p 3210 -H 127.0.0.1`, then
`http://127.0.0.1:3210/app?context=league`.

## Commands

- `node --experimental-strip-types --test lib/league/flight.test.ts` — 4 passed.
  Far post 0.86 / 0.72 / 0.05 from the central free kick is a goal. A straight
  0.7 / 0 / 0 kick meets the wall. A blank score stays `v`. A 0–0 that has
  started is `0–0`. The season-gap sentence matches the Haaland / Alex Smith case.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
  `backend/` is excluded because that untracked tree is a separate checkout.

## Browser

Playwright Chromium, fresh profile, against the dev server.

- Title became `NQ·FIN — Night League`.
- Play toggled to Playing.
- Place the eleven drew the eleven plus the pitch-marking group (12 svg groups).
- Market listed 15 players.
- Far post left power at 0.86. ArrowDown moved it to 0.80. Strike read
  `goal` and scored the gameweek. The next strike read
  `Friendly. This gameweek is already settled, so the score stays.`
- Gap showed the public-list sentence and the Night League table.
- Update matches received HTTP 200 from `/api/fpl/fixtures`.
- The public list on that pass included 2026/27 Gameweek 8, IPS 1–1 NFO,
  AVL 2–1 MCI, and ARS 2–0 EVE, full time, 90 minutes.
- No page errors and no browser console errors on those steps.
- Horizontal overflow was 0 at 390, 768, and 1280. The Remove control for
  Harbour Street ended at x 352, 722, and 1234 on those widths.

Screenshots from that pass: `nq-league-mobile.png`, `nq-league-desktop.png`,
`nq-league-gap-desktop.png`.

A gamepad was not attached. A forced feed failure was not simulated.

## Gate

| Check | Result | Evidence |
| --- | --- | --- |
| Q01 Domain | N/A | Local preview only. No domain was chosen or deployed. |
| Q02 Titles | PASS | `NQ·FIN — Night League` after the league view mounted. |
| Q03–Q07, Q13 | N/A | The app shell is local. This change does not add an indexable public page, a canonical origin, or a sitemap. |
| Q08 404 | N/A | Document 404 was not part of this change. |
| Q09 Loading | PASS | Opening line, then the public list, then Gameweek 8. Update matches returned 200. |
| Q10 Errors | BLOCKED | Failure copy is in the desk. A down feed was not forced. |
| Q11 Headings | PASS | One h1, Night League, with section h2s on Market, Kick, and Gap. |
| Q12 Alt text | PASS | Squad photos use empty alt. The name is the button text. Workspace tabs have accessible names. |
| Q14 Console | PASS | No browser console errors or page errors on the exercised flow. |
| Q15 Debug | PASS | No `console.log` in `components/os/league` or `lib/league`. |
| Q16 Source maps | N/A | Dev server only. No release artifact. |
| Q17 Bundle | BLOCKED | Production bundle was not measured. |
| Q18 Mobile | PASS | Overflow 0 at 390, 768, and 1280. Play and Remove stayed inside the width. |
| Q19 Spacing | PASS | Glass, NeonButton, and the existing type scale. |
| Q20 Controls | PASS | Play, place eleven, market count, Far post, ArrowDown, Strike, second Strike, Gap, Update matches. |

## Brand name, later the same day

The visible product name is now Standread. The rows above are the earlier pass, when the title was `NQ·FIN — Night League`. That evidence is unchanged.

A registry check on 26 October 2026 returned no match for `standread.com`. The domain was not purchased and it is not configured. The trailer address bar is a picture of that name. Q01 stays N/A.

Playwright Chromium against the same dev server, after the rename:

- Landing title: `Standread — The match, as read`. Nav reads Standread. Footer reads `STANDREAD · THE MATCH, AS READ`. Overflow 0 at 390 and 1280.
- Boot h1 reads Standread, subtitle `THE MATCH, AS READ`. On a 390px width the word sat inside the viewport (x 103, width 184).
- League title after mount: `Standread — Night League`. The desk label is Standread. The public-list note says Standread is not the league. Night League stays the heading. Overflow 0 at 390, 768, and 1280. The command-bar caption stays on one line.
- Sign-in title uses the same metadata. The back link reads Standread.
- No page errors and no console errors on those steps.

Screenshots: `standread-boot-mobile.png`, `standread-landing-mobile.png`, `standread-league-mobile.png`, `standread-league-desktop.png`.

Q10 and Q17 stay BLOCKED. A down feed was not forced, and the production bundle was not measured.

## Domain, later the same day

The "no match" sentence above is the check from before the purchase. Frank then said standread.com had been bought. A registry check after that showed the domain registered on 26 October 2026 at 19:52:42Z through Hostinger, with expiry 26 October 2027. The local app is not served from that host. Q01 stays N/A until a release is actually on it.

## Family lockup

The landing lockup is now "Feel the game. Read the game." with the line Football Intelligence · Live Experiences · Immersive Reality. The family section names Live, Reality, Scout, Reel, Play, Agents, Studio, and Pro.

Playwright Chromium on the same dev server:

- Title: `Standread — Feel the game. Read the game.` The h1 is the two-line lockup.
- At 390px the category is three lines: Football Intelligence, Live Experiences, Immersive Reality. Overflow 0. The footer reads `STANDREAD · FEEL THE GAME. READ THE GAME.` and stays inside the width.
- At 1280px the category is one line. Overflow 0.
- The family lists all eight names. Open links are God View (`/app`), Night League (`/app?context=league`), and sign-up for Reality Engine (`/sign-up`). The four Named cards have no link. A settled load of `/app?context=league` keeps the title `Standread — Night League`.
- No page errors and no console errors on that pass.

Screenshots: `standread-family-mobile.png`, `standread-family-desktop.png`, `standread-shell-desktop.png`.
