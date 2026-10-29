# M2.1 local benchmark quality record

Classification: autonomous loopback-only development experiment, not a public site or production release. Existing product routes/components are unmodified. Base `5a520b25a32373c17c19a928939974f2a65b2f1d`; exact experimental identity is recorded in the source manifest and browser bundle hash. Production release holds are recorded in RELEASE-AUDIT.md and remain in effect.

Scope: Node prototype and esbuild-bundled reuse of M1.3 PlayStadium at 1920×1080 DPR1, plus 390×844 mobile screenshots. Desktop and mobile screenshots were visually inspected. Portrait is intentionally letterboxed to preserve the full pitch; its small figures are not a usable mobile football interface. No manual-control accessibility or mobile gameplay acceptance is claimed.

| Check | Status | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | Binds 127.0.0.1 only; no public domain or release. |
| Q02 titles | PASS | Local HTML title “Standread — Local M2.1 Benchmark”; descriptive H1, screenshot. |
| Q03 metadata | PASS | Non-sensitive local description, noindex HTML and X-Robots-Tag. |
| Q04 icons | PASS | Serves existing branded public/icon.svg; browser harness verifies HTTP 200. No new logo asset. |
| Q05 OG image | N/A | Local unshareable experiment, no public social image required. |
| Q06 canonical | N/A | No public/indexable origin; no fabricated domain/canonical. |
| Q07 social previews | N/A | Loopback-only noindex tool; no crawler or public sharing surface. |
| Q08 404 | PASS | Actual unknown route returns404 with branded H1 and recovery link; harness checks status/body. |
| Q09 loading | PASS | Initial contextual preparing status is exercised with the bundle deliberately delayed; reused renderer also presents a graphics-support check. Script waits for active simulation and actual canvas before measuring. No remote data loading or auth in this harness. |
| Q10 errors | PASS | WebGL-disabled recovery page exercised; contextual Enable WebGL/retry message and working reload link. No secrets or backend errors in this scope. |
| Q11 headings | PASS | One descriptive H1; screenshot inspection at both sizes. |
| Q12 accessible names | PASS | Shared canvas retains “Playable 3D training stadium” accessible label. H1 describes 22 synthetic players; recovery link has explicit text. Full equivalent nonvisual live match experience is outside autonomous benchmark scope. |
| Q13 indexing | PASS | Loopback binding, noindex,nofollow HTML/header; no public sitemap. |
| Q14 console | PASS | Primary measured page rejects console errors, page exceptions and failed requests, including through negative controls. No unexplained browser errors in final run. |
| Q15 debug logs | PASS | No client console.log added. Window counters/fault flags are intentional local experiment instrumentation; excluded from every app route. CLI reports are deliberate evidence. |
| Q16 source maps | PASS | esbuild sourcemap:false; fixed-route server exposes no map endpoint. No new public artifacts. |
| Q17 bundle/performance | PASS | browser-benchmark.json records actual1920×1080 framebuffer, raw minified bundle bytes/hash, backend and draw-submission p50/p95/p99 across complete30s window. Local threshold60 draw submissions/s, p95≤16.7ms, ≤50ms simulation debt. Not production transfer budget, GPU completed FPS or user latency. Benchmark target is machine-specific. |
| Q18 mobile | PASS | 390×844 screenshot visually inspected; no horizontal overflow. Letterboxing preserves full pitch. Mobile input/latency not implemented or certified. |
| Q19 spacing | PASS | Existing pitch/rig/stadium reused; restrained title, consistent dark ground; responsive screenshots inspected. No application design-system changes. |
| Q20 controls/links | PASS | Autonomous measurement has no game controls. Local404 recovery points home; WebGL error reload link and keyboard focus exercised. Existing 2D/manual game controls unchanged and not recertified here. |

## Verification boundaries and attempts

Initial localhost bind failed under sandbox EPERM; rerun through approved escalation succeeded. Initial browser script lint found unqualified browser globals; replaced with globalThis and final scoped lint passes. Preliminary review found tied free-ball priority changing with actor side and a permissive progress gate; both were corrected and have discriminating regression/negative controls. Preserve initial review/logs as historical failed evidence, not final results. Module-type inference warning is emitted by Node's TS loader, not browser console or shipped code; package metadata was deliberately left unchanged.

A full Next production build was not repeated: no production source, dependency, workflow or configuration changed, and the isolated browser bundle was compiled and executed directly. The 264 legacy unit tests, focused prototype tests, mutations, TypeScript and scoped lint were run. Existing authentication/browser/product release evidence is not recertified by this experiment. Public release remains blocked.
