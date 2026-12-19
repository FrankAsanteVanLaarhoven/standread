# STANDREAD NEXT — Global Player Intelligence Passport & Matchup Schema

**Implemented Reference:** `services/scouting/passport.py`, `services/tacticalmind/matchups.py`

---

## 1. 14-Category Global Player Intelligence Passport

Every field group carries a mandatory `EvidenceStamp`: `source`, `observed_at`, `confidence` (`0..1`), `processing_version`, `rights_scope`, and `data_class` (`OBSERVED` | `DERIVED` | `MODELLED` | `HYPOTHESIS` | `SYNTHETIC`).

1. **Identity:** Canonical `player_id` (namespace `sr-plr-*`), name, date of birth/age, nationality, height (cm), preferred foot.
2. **Career:** Clubs, leagues, seasons, appearances, minutes, verified transfers.
3. **Position:** Primary position, secondary positions, tactical role tags.
4. **Technical:** Passing, dribbling, shooting, first touch, ball retention (traced calculations).
5. **Physical:** Top speed, acceleration, distance covered, high-speed runs, sprint frequency.
6. **Defensive:** Interceptions, tackles, pressing actions, aerial duels, recovery actions.
7. **Tactical:** Positioning, off-ball movement, spatial awareness, transition discipline.
8. **Attacking:** xG, xA, chance creation, progressive carries/passes, box entries.
9. **Consistency:** Historical trend, recent form window, variance/volatility bounds.
10. **Financial:** Reported market valuation (`OBSERVED`), model-estimated valuation w/ CI (`MODELLED`), reported wages/contract expiry.
11. **Availability (Public Non-Clinical Only):** `available` | `injured_public` | `suspended` | `ineligible` | `unknown`, plus expected return date if publicly reported. **Zero clinical diagnoses or treatment notes.**
12. **Video:** Licensed clip IDs, full matches, action playlists, showcase/balanced/complete reel refs.
13. **Recruitment:** Club suitability score, tactical compatibility, development potential w/ uncertainty.
14. **Evidence:** Source list, observation window, data coverage ratio (`0..1`), overall confidence.

---

## 2. Restricted Medical Information Quarantine

Clinical medical data is stored in a **completely separate domain model** (`RestrictedMedicalRecord`) and endpoint (`/api/v1/medical/restricted`). Access requires ALL of:
- `lawful_basis` ∈ `{ "explicit-consent", "club-medical-duty" }`
- `actor_role` === `"club-medical-officer"`
- Non-empty `audit_actor_id` (immutable access audit record emitted)

Any missing or invalid parameter **fails closed (`403` / `PermissionError`)**. Publicly reported injury absences are never promoted into clinical records, and clinical records are never returned to standard Scout/Fan/Director APIs.

---

## 3. Player Matchup Schema (Man-for-Man + Collective)

Covers all 7 tactical interaction pairs:
- `striker_vs_cb` (acceleration, finishing, aerial, movement, recovery)
- `winger_vs_fb` (dribbling, sprint speed, crossing, 1v1 defending)
- `am_vs_dm` (creativity, press resistance, interceptions, spatial control)
- `cm_vs_cm` (passing, tempo, retention, physical intensity)
- `cb_vs_striker` (marking, positioning, aerial duels, recovery speed)
- `gk_vs_attackers` (shot placement tendencies, finishing profiles, save profile)
- `set_piece_vs_org` (delivery accuracy, aerial matchups, marking patterns)

Every `MatchupEvaluation` attaches `collective_support_adjustment` (defensive cover, passing links, numerical overload, pressing coordination), `uncertainty_ci95`, `supporting_clip_ids`, and `visualization_mode`.

