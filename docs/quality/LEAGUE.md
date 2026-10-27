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

## Family desks

Playwright Chromium on the same dev server, after the eight desks were added. `node --experimental-strip-types --test lib/family/read.test.ts lib/league/flight.test.ts` — 7 passed. `tsc --noEmit` — exit 0.

- Live title `Standread Live`. First row: IPS 1–1 NFO, full time, 90 minutes, “Published score.”
- Scout shortlist changed one row to Shortlisted.
- Reel stepped to the next card and downloaded `standread-fpl-1.svg`.
- Agents selected Scout and read a season-gap sentence from the public list.
- Studio score bug read IPS 1–1 NFO. The lower third accepted typed text.
- Pro opened the player-manager seat and showed 10 Captain controls.
- Play still opened Night League.
- Anonymous `/app?context=reality` went to sign-up.
- Overflow 0 at 390 and 1280. No page errors on those steps.
- A headset session was not available in this browser, so the stadium’s headset and room buttons were not clicked.

## Local sign-in and the season-gap numbers

Same day, still local. No deploy. `.env.local` is gitignored and holds the session secret plus a local Postgres URL. The secret is not written here.

- `node --experimental-strip-types --test lib/league/flight.test.ts lib/family/read.test.ts` — 7 passed. The form lens names the high and low form.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- `/sign-up` no longer shows the setup notice. Choosing Professional shows that membership authority grants it, and the form continues as Supporter.
- A Supporter account reached `/app`, then `/app?context=reality` stayed on Standread Reality.
- Night League, Gap, Form: the heading is “Form published on the Fantasy list”. The first row read `1. Erling Haaland · FWD · MCI` and `9.0`. Overflow 0 at 390 and 1280. No page errors.
- The check account was removed from the local database afterwards.
- Q10 and Q17 were not run. A headset session was still not available.

## Kick desk layout

The wide kick view left the pitch in the middle and put the neon streak through the preset names. The flight model was not changed.

- Into the wall still reads wall at power 0.70, place 0.00, curl 0.00. Far post still reads goal.
- Far post, Into the wall, and Floated are outline buttons. The matching kick is solid.
- At 1440 the pitch and the panel sit together. Overflow 0 at 1440 and 390. No page errors.

## God View node label

The graph no longer moves the clock or a momentum number on the client. Opening a node asks for that fixture’s published timeline and counts.

- `node --experimental-strip-types --test lib/server/providers/timeline-read.test.ts` — 3 passed. A missing minute stays missing. A stat without both numbers is dropped.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- `/api/graph` answered `REAL_DATA` with 24 fixtures after the retired test key was replaced.
- `/api/fixtures/tsdb-2494078/brief` returned Ethan Ampadu at 29', a yellow card, and shots inside the box 8–7.
- Playwright on `/app` at 1440 and 390: the node label named Técnico Universitario v Mushuc Runa, 3–0, and said the timeline had not published an event. Overflow 0. No page errors.
- A second pass fed the label a published row. It showed Ethan Ampadu, 29', Yellow Card, and Shots insidebox 8 and 7, and said the feed does not send where a player ran.

## Match emblems and readings

A Live row, a gameweek card, and a season-gap row highlight on hover and open an opaque reading on click. The emblem is the club code already on the Fantasy list, drawn from the same Premier League host as the portraits. No new feed was added. A row does not ask the network again. The fixture it already holds names the player and the action, and it does not name the minute.

- `node --experimental-strip-types --test lib/league/badge.test.ts lib/family/read.test.ts lib/league/flight.test.ts` — 12 passed. A club code becomes an https emblem. A missing code stays blank. A non-https portrait is dropped.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright on `/app?context=live` at 1440: the first row was Ipswich Town versus Nott'm Forest, 1–1, full time. Hover opened the reading and moving away closed it. Click pinned it. The reading named Julio Enciso, a goal, and said the list does not name the minute or a ball path. Twenty club emblems loaded at 70 pixels. Escape closed it. Overflow 0 with the reading open and after it closed.
- At 390 the same reading was 366 pixels wide and started 12 pixels in. Overflow 0.
- The gameweek list on `/app?context=league` opened the same reading for that match.
- Gap: Pascal Groß, Brighton, portrait loaded, +5.3, Fantasy price 6.2. Harbour Street said it is a name on the table, not a club on the public list, so it has no emblem. Overflow 0 at 1280 and 390.
- Agents: Scout read the whole public list, Pascal Groß at +5.3 and Gonzalo García at −3.3, with both emblems. Pro seat named Ada Keel and said the seat does not grant a membership. The choice stays in `standread.agent.v1` on this browser. No page errors on those steps.
- Q10 and Q17 were not run.

Screenshots: `standread-live-popup-desktop.png`, `standread-live-popup-mobile.png`, `standread-gap-popup-desktop.png`, `standread-agents-desktop.png`.

## Account plan change

Choosing Professional on the account page called `changeTier`, and the authority refusal came back as an uncaught server error.

The account page no longer sends a paid tier. Choosing Professional or Enterprise shows that membership authority grants it, and the plan stays Supporter. `changeTier` still refuses a paid tier before it touches a session.

Playwright opened a Supporter account, reached `/account`, and chose both paid plans. The status line named the authority. The throw text did not appear. The plan line stayed Supporter. Overflow 0 at 1280 and 390. No page errors. The check account was removed afterwards.

## God View emblems

A God View node draws the club emblem already on the SportsDB event. The node label and the selected match use the same emblem. An address that is not https is dropped. A missing emblem stays the short code. A synthetic side has no emblem. The graph does not look up each club again.

- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- `node --experimental-strip-types --test lib/contracts/match-lineage.test.ts` — 11 passed.
- `/api/graph` returned `REAL_DATA` from `live:fixtures`. All 24 nodes had an https emblem for both clubs.
- Playwright on `/app` at 1440: 48 emblems loaded, one at 512 pixels. Deportivo Capiatá v Tacuary showed both emblems on the label and on the selected match. The missing-emblem sentence did not appear. Overflow 0 with the label open. No page errors.
- At 390 the emblems stayed loaded and overflow was 0.
- Q10 and Q17 were not run.

Screenshots: `standread-god-badges-desktop.png`, `standread-god-badges-mobile.png`.

## Fact file

The Live desk lists named correspondents: Fabrizio Romano, David Ornstein, Alasdair Gold, Gianluca Di Marzio, and Liam Twomey. An anonymous account is not on the file. A post is kept only when it belongs to one of those correspondents. Reposts and replies are left out. Redis stores the snapshot when `REDIS_URL` is set. Twitch is asked only for a channel on the file. None of these five has one.

- `node --experimental-strip-types --test lib/news/fact-file.test.ts` — 5 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- This environment has no `X_BEARER_TOKEN`, `TWITTER_BEARER_TOKEN`, `REDIS_URL`, `TWITCH_CLIENT_ID`, or `TWITCH_CLIENT_SECRET`. Nothing is listening on Redis port 6379.
- `/api/wire` returned `UNAVAILABLE` from `fact-file`. Five correspondents, 0 posts, 0 streams. The note says the instant wire is not connected, correspondents do not post to Redis, and there is no Twitch channel to show.
- Playwright on `/app?context=live` at 1440 and 390: overflow 0. David Ornstein’s line names The Athletic. Hand of Arsenal is absent. No console errors on that pass.
- “Show David Ornstein on X” requests X’s own timeline embed. `syndication.twitter.com` returned 429. That is X’s widget, not an app route.
- Q10 was not forced against a live X token. Q17 was not run.

Screenshots: `standread-fact-file-desktop.png`, `standread-fact-file-mobile.png`.

## Landing copy and Professional gates

The landing claimed a walkthrough that plays the tactical board, the 3D stadium, the recorder, and the hypothesis desk, plus VR, AI valuation, player video, challenges, and sign-up for any tier. Those desks do open. The sentences did not match them.

A Supporter can open Reality and Investigation after sign-up. `tactical.edit`, `tactical.3d`, `recorder`, and `intel.generate` stay on Professional. The 3D stadium chip and the recorder button are disabled without those capabilities. The hypothesis desk returns the same gate and does not submit a brief. The account link says “See membership”. It does not say the page can upgrade the plan. A pre-match score on the Reality header reads `v`. The published-data badge reads Published.

- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright on `http://127.0.0.1:3210/` at 1440, 768, and 390. Overflow 0. The old claims (any tier, frame-accurate, xThreat, standread.com in the trailer chrome) were absent. The account caption read in full.
- Family links: Live, Scout, Reel, Play, Agents, Studio, and Pro stayed on their desks. Reality and Investigation, logged out, landed on `/sign-up`.
- God View opened a node label. A Live row opened a dialog. Scout selected FWD. Reel downloaded `standread-fpl-1.svg`. Play opened Kick. Studio accepted a lower third. No page errors on those steps.
- A Supporter account opened Reality. Sassuolo v Lazio read `v`, PRE, PUBLISHED. Tactical showed the Professional gate. 3D Stadium and Recorder were disabled. The check account was removed afterwards.
- The hypothesis desk sits inside the 3D stadium, so that gate was not opened in the browser. Headset and room sessions were not started. Q10 and Q17 were not run.

Screenshots: `standread-landing-copy-desktop.png`, `standread-landing-copy-mobile.png`, `standread-tactical-gate.png`.

## Product family heading

The family section heading now reads “The product family”. The line under it says the eight desks are in the app and each card opens its desk.

Playwright on `http://127.0.0.1:3210/#family`. Overflow 0 at 1440 and 390. “could look” was absent. Each card link resolved: Live showed `2026/27 · Gameweek 8` and Update matches; Scout, Reel, Play, Agents, Studio, and Pro showed their desk headings; Reality, logged out, landed on `/sign-up`. No page errors.

Screenshots: `standread-family-heading-desktop.png`, `standread-family-heading-mobile.png`.

## Landing headings

The family heading is “Eight desks”. The roadmap word “Open” is off the cards. The tools heading is “Tools on the command bar”. The access heading names Supporter, Professional, and Enterprise. The nav and footer call `/app` God View.

Playwright on `http://127.0.0.1:3210/`. The new headings were present. “View-only demo” and “could look” were absent. Overflow 0 at 1440 and 390. The eight card hrefs are the eight desks. God View opened `/app`. Open Standread Live opened `2026/27 · Gameweek 8`. No page errors.

Screenshot: `standread-eight-desks.png`.

## Boot splash

The boot screen stays up for 10 seconds. It is a full-bleed field of dim monospace glyphs. The footballer is a filled human silhouette: head, neck, chest, waist, hips, thighs, calves, and feet. The motion follows the bicycle in order. He dips, swings the arms, leaves the ground, lays the body back, chambers one leg, and whips the other through the ball. A goal frame with a net stands on the same ground line. The keeper holds his line through contact, then dives. The held frame has the ball in the top corner, short of his hands. On a narrow screen the same scene is smaller and sits above the wordmark. The glyphs keep changing until the boot ends. Reduced motion draws the held frame once.

The wordmark is Standread, with “Feel the game. Read the game.” The calibrating line is unchanged: `CALIBRATING TRUTH LAYERS…`. There is no Inception wordmark, no kit mark, and no player likeness.

- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright Chromium on `http://127.0.0.1:3210/app`. No page errors.
- At 1440×900, about 1.4 s after the calibrating line, the kicker is in a crouch with the ball still in the air and the keeper is set in the goal. At about 4.3 s the kicker is laid out backward with a leg up at the ball and the keeper is still set. At about 9.2 s the ball is in the top corner and the keeper is diving short of it.
- The boot clock fired at 10.0 s. The shell was already underneath while the splash faded. No page errors.
- At 390×844 that held scene is clear of the wordmark.
- The boot then leaves. An earlier pass showed the God View shell, including Live, Reality, Scout, Reel, Play, Agents, Studio, Pro, and Graph. Q10 and Q17 were not run.

Screenshots: `standread-splash-early.png`, `standread-splash-strike.png`, `standread-splash-score.png`, `standread-splash-mobile.png`.

## Reality positional reading

The positional view no longer moves unnamed dots. No optical feed is connected, so the pitch stays empty and the badge stays Unavailable. A published lineup role or a timeline name is shown beside the pitch, with an https portrait when that row sent one. A name is not given a pitch coordinate. The match reading lists the requested headings. A heading the feed did not send says not in the feed. Record keeps the reading in this browser. Download writes JSON and HTML. Share copies the text when the browser has no share sheet.

- `node --experimental-strip-types --test lib/reality/reading.test.ts lib/server/providers/lineup-read.test.ts` — 9 passed. An empty feed does not invent a placement percentage. A published possession count stays out of placement. A named goalkeeper does not gain a dive preference. An unavailable scene is not drawn as tracking.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright Chromium, fresh profile, signed in as a Supporter and then the account was deleted. `http://127.0.0.1:3210/app`, Reality. The open match was Kyoto Sanga 5–2 Newcastle Jets, 90 minutes, real data. The pitch said no player is drawn. Five timeline names were listed, including Zane Schreiber and Patrick Wood, with role not published. The lineup had not named a player. Placement was not in the feed. Playback was not in the feed.
- Record reading, Download JSON, and Download HTML ran. The JSON document is `standread.match-reading` and `positionsRecorded` is false. The HTML contains the gap line. Share copied the reading. Remove cleared the recorded list.
- No page errors and no console errors. Horizontal overflow was 0 at 1440×900 and 390×844.
- Q10 was not forced beyond the feed’s own empty and timeline answers. Q17 was not measured.

Screenshots: `standread-reality-desktop.png` (the reading’s gap index), `standread-reality-mobile.png` (the empty pitch and the timeline names).

## Reality reading pane

The match reading scrolls inside its own pane. The pitch stays on screen while that list moves. The two clubs from the open fixture are drawn on their halves, with the https badge when the fixture already has one. A player is not given a place. A lineup name stays in the reading.

- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright Chromium, fresh profile, signed in as a Supporter and then the account was deleted. `http://127.0.0.1:3210/app`, Reality.
- At 1440×900 the open match was Górnik Łęczna 1–0 GKS Katowice, 67 minutes, Published. Both names were on the pitch. No player mark was drawn. The lineup request did not answer. The reading pane moved to Goalkeeper while the page scroll stayed at 0 and the pitch stayed fully in view. A wheel over the pane moved the list and left the page still. Horizontal overflow was 0. No page errors.
- At 390×844 the same match stayed on screen: the pitch under the heading, the reading pane beneath it at about 296px, Goalkeeper reached inside that pane, page scroll unchanged by that move. Horizontal overflow was 0.
- Q10 was not forced. Q17 was not measured.

Screenshots: `standread-reality-layout-desktop.png`, `standread-reality-layout-mobile.png`.

## Reality panel resize

The pitch, the match reading, and the decision rail can be dragged, collapsed, or hidden. The choice is kept in this browser under `standread.reality.layout.v1`. Hiding the pitch and the reading together is refused. A player is still drawn only from a tracking coordinate.

- `node --experimental-strip-types --test lib/reality/layout.test.ts` — 5 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright Chromium, fresh profile, signed in as a Supporter and then the account was deleted. `http://127.0.0.1:3210/app`, Reality. The open match was Górnik Łęczna 1–0 GKS Katowice.
- At 1440×900 a drag on the bar widened the pitch from 521px to 604px and the page scroll stayed at 0. Home narrowed the pitch to 281px. Collapse removed the grass and left the reading. Expand put both clubs back. Hide and Show removed and restored the reading. End narrowed the decision rail from 340px to 240px. Hide and Show removed and restored that rail. Horizontal overflow was 0. No page errors.
- At 390×844 the pitch and the reading were both on screen, the resize bar was present, and horizontal overflow was 0.
- Q10 was not forced. Q17 was not measured.

Screenshots: `standread-reality-panels-desktop.png`, `standread-reality-panels-collapsed.png`, `standread-reality-panels-mobile.png`.

## Account plan sync

The account page, the plan label, and the shell gates read one row, `standread_seat`. Choosing Supporter, Professional, or Enterprise on `/account` writes that row. No charge is taken. The prices on the cards are labels. `profile.tier` stays `free`. `changeTier` and `completeOnboarding` still refuse a paid write onto the profile.

- `node --experimental-strip-types --test lib/seat.test.ts lib/seat-sync.test.ts lib/tier-authority.test.ts lib/profile-tier-writers.test.ts` — 23 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright Chromium, fresh account, then the account was deleted. `http://127.0.0.1:3210/account`.
- Title `Account — Standread`. The description does not name the member. `robots` is `noindex, nofollow`.
- Supporter locked board editing. On Reality, the 3D Stadium control was disabled and Choose a plan was present.
- Enter on Use Professional opened board editing and the 3D stadium, left API locked, and the shell chip read PROFESSIONAL. The 3D Stadium control was enabled and Choose a plan was gone.
- Use Enterprise opened API, multi-seat, and governance.
- Use Supporter, then a reload, put the locks back.
- Horizontal overflow was 0 at 1440×900 and 390×844. The Current plan button was 36px tall. No page errors.
- Q01 is N/A: this is the local server, not a public release. Q10 was not forced. Q17 was not measured.

Screenshots: `standread-account-pro-desktop.png`, `standread-account-mobile.png`.

## Tactical portraits and pitch tools

The tactical board shows a published portrait on a formation slot when the portrait URL is already on that squad or lineup row. Drag moves the piece across the pitch. The marks are labeled: Move, Ball, Arrow, Dash, Line, Zone, Draw, Erase, Clear, Undo, and Redo. Spots stay a formation hypothesis. No tracking coordinate is invented. A player without an https portrait stays initials. Staff rows are not placed.

- `node --experimental-strip-types --test lib/tactical/portrait.test.ts lib/tactical/lineup-board.test.ts` — 11 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright, Professional seat, then the account was deleted. `http://127.0.0.1:3210/app?context=reality`, Tactical, match Le Havre v Paris Saint-Germain.
- The scene source was `published-squad-on-formation`, 14 players, 12 https portraits. The banner says the fixture has not named the starters and each spot is a formation hypothesis.
- At 1440×900 the board showed the portraits through `/api/tactical/portrait`. Arnaud Bodart moved from `5%` to `27.6516%`. Zone drew one ellipse and Erase removed it. Horizontal overflow was 0. The tool strip read Move, Ball, Arrow, Dash, Line, Zone, Draw, Erase, Clear, Undo, Redo. No page errors.
- At 390×844 the same tool strip was on screen and horizontal overflow was 0. Move was 64×27px.
- The 3D stadium in headless Chrome dropped its graphics context once. Restore brought the pitch back. Eagle-eye then showed the published portraits on the chips. Aliou Thiare and Adams Diabaté have no published cutout, so those two chips stay initials. The shirt-number tint on a 3D chip is the existing demo rating, not a published stat.
- Q01 is N/A: this is the local server, not a public release. Q10 was not forced. Q17 was not measured.

Screenshots: `standread-tactical-portraits-desktop.png`, `standread-tactical-portraits-3d.png`, `standread-tactical-portraits-mobile.png`.

## OpenRouter model link

The hypothesis desk can ask OpenRouter to read the board packet. The key stays in `.env.local`. An empty key leaves the reasoning scaffold and does not call a model. A reading is told to use only that packet and is labelled as a hypothesis, not an observation.

- `node --experimental-strip-types --test lib/intelligence/openrouter.test.ts` — 5 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- `GET /api/intelligence/link` without a session returned 401, `Sign in to use the model link.`
- `POST /api/intelligence/read` without a session returned 401.
- The hypothesis desk itself was not opened in the browser. It sits on the Professional 3D stadium. Q10 was not forced. Q17 was not measured.

## Studio board and Night League training

The tactics tools are buttons. The line under them changes with the tool. A pass is a solid arrow and a run is dashed. Moving a player keeps that arrow on them. Taking them off lifts it. Home and away can be added from the public list. An empty pitch says to place the eleven. Lines are the marks you placed. They are not a tracked passing network, a shot map, or a ball path from the feed.

Night League Kick has Match, Training, and Recovery on the existing flight model. Training and recovery do not score the gameweek and do not invent a fitness number. The six angles are the existing spots. The first match strike of a gameweek still scores. A later match strike is a friendly. The pitch Play view shows the squad portraits. There is no second physics engine.

- `node --experimental-strip-types --test lib/league/board.test.ts lib/league/kick-session.test.ts lib/league/flight.test.ts` — 11 passed. Far post 0.86 / 0.72 / 0.05 is still a goal. A straight 0.7 / 0 / 0 kick still meets the wall.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright, Chrome, `http://127.0.0.1:3210`. No account.
- Studio at 1440×900. Pass had a 1px border. The line read “Click the passer, then the receiver.” Place the eleven drew 11 names. Take off removed one. Away add placed Kepa Arrizabalaga Revuelta. Clear marks showed “The pitch is empty.” The selected card read that Sindre Walle Egeli had the pass.
- Kick. Training from Left: “Training. Erling Haaland from Left. The flight model reads wide. The gameweek stays.” Far post in Match then scored, “and the side add”. Recovery read “not a fitness number.” The next Match strike read “Friendly. This gameweek is already settled, so the score stays.”
- A later Training strike from Corner L read short, and the gameweek stayed. Strike was on screen: 287×36 at y 617 on 1440×900, and 332×36 at y 338 on 390×844 once the flight heading was at the top.
- Pitch. Play became Playing. The pitch had 11 portraits.
- Horizontal overflow was 0 at 1440×900 and 390×844 on the studio board and on Kick. Pass was about 62×38. Training was about 85×38. That is the shared button height.
- The first pass logged one console resource 404 and did not record the URL. A later pass of Pitch, Kick, and Studio recorded no 404 responses. The Strike check had no page errors.
- Q01 is N/A: this is the local server, not a public release. Q10 was not forced. Q17 was not measured.

Screenshots: `standread-studio-board-desktop.png`, `standread-studio-board-mobile.png`, `standread-pitch-play-desktop.png`, `standread-kick-training-desktop.png`, `standread-kick-training-mobile.png`, `standread-kick-friendly-desktop.png`.

## Tactical playback and news keys

A playback clock that steps backwards now stays inside the stored frames. A frame without players is skipped. A news link that arrives twice, including a re-headline, stays as one row. The newer dated row is the one kept.

- `node --experimental-strip-types --test lib/tactical/playback.test.ts lib/news/dedupe.test.ts` — 5 passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- `GET /api/news` and `GET /api/news?q=` for the open fixture each returned 24 `REAL_DATA` rows and no repeated id.
- Playwright opened `http://127.0.0.1:3210/app?context=live&watch=tsdb-2617656` and pressed News. The console had no duplicate-key warning and no `players` TypeError. It did log one 404 and one 429. The URLs were not captured. The tactical Play control was not pressed in the browser.
- Q01 is N/A: this is the local server, not a public release. Q10 was not forced. Q17 was not measured.

## Squad list with no portrait

Səbail v Zirə, `tsdb-2617656`, is a published squad on formation slots. The players on those spots have no https portrait on the squad list or on their player records. The discs stay initials and shirt numbers. The board says the list did not include a portrait. No face was drawn.

- `GET /api/tactical/tsdb-2617656/scene` returned `published-squad-on-formation`, 13 players, and 0 `imageRef` values. Home numbers are formation slots (`numberPublished` false). Away numbers that the list sent stay on the shirt.
- The SportsDB squad for Səbail (`138338`) and Zirə (`138340`) was read with the test key. The placed players have empty cutout, thumb, and render fields. Three player records (Eren Aydın, Amin Seydiyev, Fuad Bayramov) are empty on those fields too. One Səbail row has a thumbnail and no position, so that person is not placed.
- `./node_modules/.bin/tsc --noEmit --incremental false` — exit 0.
- Playwright, Chrome, a temporary Professional seat, then the account was deleted. Leftover count 0. `http://127.0.0.1:3210/app?context=reality`, Tactical, Səbail v Zirə.
- The banner read: “Names are the published squad list, in squad-number order. The players on these spots have no published portrait. This fixture has not named the starters. Each spot is a formation hypothesis.”
- At 1440×900 the 2D discs were initials for the home side and shirt numbers for the away side. Horizontal overflow was 0. At 390×844 the same sentence was on screen and horizontal overflow was 0.
- The 3D customize panel read “The players on the pitch have no published portrait. The shirts stay numbers.” Headless Chrome then lost the WebGL context. Restore was clicked and the context was lost again, so the stadium paint was not verified in this pass.
- The first pass logged one 404 and did not capture the URL. The later passes logged no 404.
- Q01 is N/A: this is the local server, not a public release. Q10 was not forced. Q17 was not measured.

Screenshots: `standread-squad-no-portrait-2d.png`, `standread-squad-no-portrait-mobile.png`.
