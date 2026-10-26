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
