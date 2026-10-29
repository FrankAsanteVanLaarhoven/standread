**PASS — no new blocker found in this bounded addendum.** The handoff guard preserves V1 behavior and pure state authority, closes instantaneous stopping in realistic movement, and leaves the prior scoped correctness closure valid.

- **Handoff braking:** In [drive.ts](../../../lib/league/drive.ts:49), `if (!realistic)` retains legacy zeroing while allowing M1.3’s existing neutral-input deceleration path to run. An independent handoff probe measured **4.5 → 4.2 m/s** in one tick, matching **18 m/s²** braking, with continued positional movement. The new regression also verifies eventual rest.
- **V1 preserved:** `realistic` remains false for V1 and defaults to false for legacy callers. The independent V1 handoff probe still stopped immediately. The frozen historical V1 replay and legacy-adapter equivalence tests passed. This supports compatibility within the checked coverage.
- **Pure authority preserved:** Independent handoff probes for both versions accepted deeply frozen state/input, preserved the original state and hash, left a sentinel global body-cache entry untouched, and produced identical results on repeat execution. Renderer/profiler authority tests also passed.
- **Prior closure and precision remain valid:** Goal collisions, receiver recovery, possession/release ordering—including the exact pass reproduction—cancelled-kick toe continuity, non-cardinal precision, and replay regressions all passed.

Validation: `node --experimental-strip-types --test 'lib/league/*.test.ts'` — **66 passed, 0 failed**.

This is a local correctness addendum. Browser/mobile/desktop and the wider 20-check release gate were **not rerun or recertified**. No files were edited; no services, credentials, push, or deployment were used.
