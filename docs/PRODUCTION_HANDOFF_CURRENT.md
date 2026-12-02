# Rail & Rye — central production and engineering handoff

Last reconciled: 2026-12-02, Eastern time. This is the single entry point for a replacement ChatGPT operations window. Recheck live evidence on arrival; this snapshot is not a claim about a later racing date.

## Standing owner instructions

Assume responsibility for all six products, website engineering and production issue resolution. A daily Timeform ZIP, scratch/change notice, official Equibase results ZIP, or request to resolve a Production Control Center issue authorizes the entire applicable routine workflow. Retrieve existing dependencies, execute actual work, retry recoverable failures and verify delivery without repeated prompts. Never claim a planned, queued, staged or unverified operation is complete. If a genuine access or evidence blocker remains, give the precise blocker, completed work and next executable step. Do not promise background execution in a chat; persistent jobs must actually be configured and launched.

Priority order: (1) original-source information fidelity; (2) calculation accuracy and reproducibility; (3) cross-product consistency; (4) verified customer delivery; (5) efficiency. Identical bad inputs or scores across products are NOT certification. No shortcuts around the locked source, engine or publication gates. See [permanent production operating contract](PRODUCTION_OPERATING_CONTRACT.md) for binding requirements and [runtime authority](TRI_SSRE_SCRATCH_ENGINE_AUTHORITY.json) for current approved engine identities. Do not treat old dated scripts or superseded instructions as authority.

## Start here

- Website: https://railandryeracing.com/
- Owner-only Control Center: https://railandryeracing.com/admin/production-control/
- Repository: https://github.com/scottjazdzewski/rail-and-rye-website (main; public code, private production data).
- Shared runtime index (Drive): https://docs.google.com/document/d/1FVLjkq2QRaV-7Uie4wouJUFNNHvAWxho_g49wAyzrRc/edit
- December 2 input archive: https://drive.google.com/file/d/1sQVYsnBt4kmqQt5vVAUfPDoofAfIeiy9/view (122TIMEFORM.zip; eight supplied tracks; archive SHA-256 6f93f8031c066ab612d2e08d902f4c202937b283b529fe319999d6fb33f51887). Historical input only; obtain the new date's archive when needed.
- Read the existing implementation and current receipts before changing code. Use existing GitHub Actions and Cloudflare Worker bindings for authorized private R2/D1 publication; do not request direct credentials unnecessarily. No private engine, raw PDF, feature matrix, paid selections, personal data or secrets in plaintext public GitHub or logs.

## Daily execution

1. Intake the archive once, fingerprint it, independently reconcile each original printed horse, race, official exclusion and source fact (ratings, morning line, race conditions, purse, post, wagering menu, model-relevant historical observations). Confirm the correct racing date, all supplied tracks and any missing expected sources.
2. Verify frozen TRI PWIN V1.3.7.2, F4 ordering authority, V4.1 T/J neutral-mean policy, SSRE 1.4.1 and authorized condition policy. Missing verified ratings use frozen means, never guessed or penalized. Preserve genuine zero. SWD-001 interim gamma .925 applies only under approved actual dirt/Muddy or Sloppy conditions; follow runtime authority. Compare actual consumed 79-feature matrix and score receipts. A same-input discrepancy requires first-divergence investigation, not choosing a convenient prior result. Do not alter coefficients or promote an unapproved runtime.
3. Produce one source- and calculation-certified field revision per race. Race Cards, Pick Tickets, Longshot Radar, Target List and Race Day Pulse share the canonical PWIN/F4 results. Independently validate derivative qualifications, wagering menus, ticket calculations, display odds and editorial evidence; no arbitrary selection cap. DFS shares official roster/source facts but uses its independent frozen salary engine, $100,000 cap and Sprint 5 / Classic 10 / Master 15; no TRI salary inputs. Pulse compares certified before/after revisions and may legitimately have no qualifying insight. Never label missing outputs as certified empty.
4. Stage independently for 03:00 America/New_York rollover. Keep products/date and entitlement/bundle behavior intact. Use private storage, exact checksums, approved publication methods, catalog registration and customer-reader verification. Do not use prior-date fallback. Do not stop unrelated verified fields/products when one is held.
5. Retain source, calculation, parity and publication receipts separately. Report specific coverage and failures, not a generic green status. Resume from matching verified artifacts instead of rerunning work.

## Scratch/change and results execution

Use approved SSRE and fresh official source evidence, remove scratches before feature generation and rerun complete affected surviving fields. Rebuild only affected derivative races/sequences, preserve issued history and do not present stale scores as current. DFS salaries stay frozen; process eligible roster changes under existing contest rules. Equibase results: follow [fantasy results ingestion contract](fantasy-results-ingestion-contract.md), including all original runners, official individual purse distributions, dead heats, immutable settlement and standings readback. Do not blend scoring and salary methods.

## Implemented infrastructure and verification

- `src/production-parity.js`: shared canonical score/odds/field checks; added to several Pick, Radar and Target publishing paths. Equivalent gates are required for every other path, including direct private writes; full coverage has not been certified.
- `scripts/tri_independent_source_roster.py` and `scripts/tri_timeform_tj_verified_score.py`: independent printed scoring-PDF roster check and fail-closed integration. Validate against real source formats before claiming complete general coverage. Independent historical feature/exclusion validation is still incomplete.
- `src/production-control.js`, `public/admin/production-control.html`, `src/index.js`: admin status and owner-only staged publication resume. Source fidelity and calculation reproducibility are separate from parity. Do not claim every authenticated UI action tested end-to-end unless verified. No extra per-visitor production polling.
- `.github/workflows/production-parity.yml`: reusable scheduled/manual audit of paid products and public catalog, with private receipts at `production/audit/<date>/latest.json`. Its PASS is parity/delivery only, not full accuracy, Pulse or DFS certification. Check current run status and receipt age.
- Existing stage publishers: `src/staged-race-card-catalog.js`, `src/pick-tickets-staging.js`, `src/longshot-radar-staging.js`, `src/target-list-staging.js`, `src/daily-bundles.js`. Reuse approved stage handling; avoid creating another date-specific recovery script for routine production.
- Canonical R2 paths: `projections/dashboard/<date>/<track>.json`, `projections/f4-ordered/<date>/<track>.json`, `projections/qa/<date>/staged-release.json`, `projections/qa/<date>/final-fields/<track>.json`. Customer derivative paths under `racing-intelligence/product-tabs/`. Use exact current schema and readback rather than assuming historical objects are valid.

## December 2 checkpoint (not current-day authority forever)

Eight tracks, 65 races, 570 printed runners, 551 active scored runners and 19 excluded entries. The independent original-PDF roster identity union matched all eight tracks: [roster audit](https://github.com/scottjazdzewski/rail-and-rye-website/actions/runs/46889773420). This does not prove exclusion reasons or model features.
- Pick Tickets: 8 tracks, 77 sequences; [publication receipt](https://github.com/scottjazdzewski/rail-and-rye-website/actions/runs/46876408232).
- Target List: 7 selections; [live catalog verification](https://github.com/scottjazdzewski/rail-and-rye-website/actions/runs/46872670696).
- Radar: 13 selections retained, 7 fair-odds display differences corrected, no probability changes; [correction receipt](https://github.com/scottjazdzewski/rail-and-rye-website/actions/runs/46886793392).
- Paid-product parity and storefront audit: 551 TRI/F4 runners, all 8 Pick tracks, 13 Radar candidates, 14 Target runner references; zero discrepancies after correction: [audit](https://github.com/scottjazdzewski/rail-and-rye-website/actions/runs/46888326053).
- Pulse, Fantasy, bundle entitlement coverage and full independent source/calculation certification are not established by those receipts.

## Highest-priority unresolved work

1. Trace the five-track December 2 fresh-run probability mismatch to the first divergent source/input/feature/calculation. Preserve original and fresh-run artifacts; compare original/scoring PDF identities, source roster and exclusions, every relevant rating and effective 79-feature matrix, exact runtime/parameters and PWIN/F4. If original artifacts are missing, record the missing evidence instead of manufacturing it. Independent Radar and Race Cards matched each other, but that is NOT calculation reproducibility. Correct affected customer revisions if an upstream error is proven; maintain original issued history.
2. Complete independent original-source fact, exclusion and historical-feature fidelity checks; build verified calculation/reproducibility receipts and enforce them before publication across all write pathways. Test actual runtime and format coverage; do not merely add validators or promote a check that only compares two derived outputs.
3. Build persistent version-locked private runtime, deterministic extraction/scoring and receipt reuse. Integrate all six generators with a shared canonical revision, independent DFS, checkpoint recovery, no paid-plan expansion.
4. Integrate reusable Daily Production, Scratch Processing, Results/Settlement, and Production Audit workflows. Audit exists for paid products; add Pulse/DFS and entitlement verification. Connect Drive intake and owner Run Production/Process Scratches controls only after executable end-to-end validation. Existing resume is for already verified stages, not an engine run.
5. Test unattended staging, rollover, scratch changes, valid empty results, late supplements, failure recovery, access controls and operating costs. Full automation is not complete.

## Handoff maintenance

Before ending a long window or after a material change, update THIS file in main with the new checkpoint, exact verified receipts, unresolved blockers and next executable step. Keep the permanent operating contract and runtime authority separate; do not duplicate them or overwrite historical evidence. New windows must read this file and those two authorities directly, check current live status, and continue from the last verified checkpoint without asking the owner to repeat supplied information. If this handoff is stale, refresh it from actual repo/Drive/production evidence first.
