# Rail & Rye Daily Fantasy — career profiles and salary research
Owner direction, 2026-11-29: permanent career profiles; sortable daily, weekly, monthly and calendar-year standings; days played, money won (fantasy purse earnings, not cash prizes), and salary efficiency standardized across days of different purse sizes. Keep all data separate from TRI; public prices use morning line only.
## Production requirements
Unique public username linked to private authenticated account. One daily entry per account is a proposed baseline, not yet approved. Record versioned slate, eligible starters, daily cap, published salaries, price conversion factor, actual official purse payments, native currency/locked exchange rate, paid finish and settlement version. Public endpoints must omit other players' unstarted selections and pre-lock ownership. Career records aggregate completed, valid entered days only, zero earnings included, canceled days excluded. Daily rank by actual purse earnings, no cash prizes. Calendar periods ET, proposed Monday–Sunday weeks. Persist history; period sort ascending/descending for earnings, days played, salary efficiency and full-cap efficiency. Career profile should also include contests won, top-ten finishes, horses rostered, individual winners. Minimum days for efficiency rankings and tie rules not yet approved.
## Provisional normalized ratings
For day d, R_d = published expected purse USD per salary dollar before rounding (currently advertised USD purse pool / eligible runner count × roster slots × price scale / cap). Let E_d = official fantasy earnings USD, S_d = charged salary, C_d = cap. Salary efficiency index = 100 E_d/(S_d R_d). Full-cap efficiency index = 100 E_d/(C_d R_d). Report equal-weight average over settled days, not ratio of raw earnings summed across unequal slates. 100 is benchmark, not percentile or proof of skill. Freeze day multiplier at contest publication; do not use revised results to set it. Compare alternative expected-purse and purse-share normalizations in multi-day validation; avoid rewarding underspending alone. Do not publish ratings as certified until scratch, FX, entry validity, and settlement rules are defined.
## Initial salary balance experiment
November 29 design slate: 76 races, 697 listed entries, estimated advertised purse USD 5,012,368. 5,000 seeded uniform random 15-horse rosters per scenario; exact 0/1 15-slot knapsack maximizing public expected purse under 100,000 cap, multiple horses per race allowed. Same V0.3 schedules; not actual-result backtest.
| Floor | Price scale | Random rosters within cap | Median random cost | Three highest salaries plus 12 cheapest | Optimal expected earnings |
|---:|---:|---:|---:|---:|---:|
|100|1.8|99.36%|52200|95500|195546|
|500|1.8|99.32%|52300|99500|195546|
|1000|1.8|99.22%|53300|105500|195546|
|2000|1.8|98.92%|58400|117500|195546|
|1000|1.5|95.78%|63500|124200|162986|
|1000|1.2|79.98%|78900|152300|130377|
The 1000/1.2 candidate makes budget a meaningful constraint on this slate, but one-day simulated affordability does not establish fairness. Need historical paired ML/Equibase race-day rosters with actual earnings, chronological holdouts, track concentration, small/large slates and alternate salary floors. Do not change live prices based on this single-slate test. Actual production account storage, result scoring and profile persistence not yet implemented. Website demo fixtures are fictional and must not become real career records.

## Owner-approved competition roster rule — November 29, 2026
A valid entry contains 1–15 distinct eligible horses, total frozen salary <= $100,000. Empty slots are optional. No minimum salary spend, no minimum distinct race count, and no per-race selection limit. Multiple selections in the same race are permitted. Drafts may exceed cap but cannot be submitted. Zero-horse entries are invalid. Preserve individual scheduled post locks, except official scratches can be removed after post with their original salary refunded; replacement additions must be unlocked. Raw earnings remain the daily competition ranking; salary efficiency and full-cap efficiency must both be shown because a very small high-return stable can lead salary efficiency without leading overall earnings. Retest pricing over optional roster sizes, including concentrated stakes selections and unused budget; do not treat old 15-slot simulations as final evidence. Account-authenticated contest submission remains disabled until authoritative server validation and entry persistence are verified.

## November 4 paired historical pilot — November 29
Read original 1104 TIMEFORM.zip (Drive 1OAEWWJqDrVZaHTdYUX9B9d3P0e-XBdnz) and NOVEMBER 1 TO NOVEMBER 10 EQUIBASE.zip (Drive 1dviMgarXRSOtOjBa2kGNG5oP3CmPMZUL). Matching date/track/race/program/name and reconciling official position payouts to Value of Race admitted 49 of 87 chart race headers; 358 listed, 316 starters, 42 listed scratches matched by name in chart scratch lines. 38 held: 18 runner mismatches, 9 missing extracted TF race headers, 7 unpaid/ambiguous finishes, 4 payout/dead-heat inconsistencies. Eight tracks plus CD (9 represented); no DED admitted. Chart advertised purse used as historical pricing proxy; no final tote odds, no TRI features. V0.3 baseline payout schedules on represented tracks, frozen listed field and only surviving starters eligible for random selections. Subset pool $1,355,100, not a complete nationwide slate. All USD. 5,000 seeded uniform random rosters per size (3, 8, 15); exact optional 15-slot 0/1 knapsack maximized expected purse, not realized results. Research-only.
| Floor | Scale | Median 15-horse cost | Legal 3 | Legal 8 | Legal 15 | Expected-max roster actual earnings |
|---:|---:|---:|---:|---:|---:|---:|
|100|1.8|55800|100%|100%|99.68%|173338|
|1000|1.5|67100|100%|100%|95.98%|81045|
|1000|1.2|83700|100%|99.78%|77.70%|35671|
|2000|1.2|84700|100%|99.74%|76.18%|35671|
|1000|1.0|100400|100%|98.14%|49.60%|57569|
The V0.3 scale 1.8 leaves most random full rosters under cap on both observed slates. Candidate floor $1,000/scale 1.2 has ~78% legal random full rosters in this subset and ~80% in Nov 29 design test. It is a candidate, not approved: one partial historical day cannot establish skill separation or optimal difficulty; the actual one-day optimized return varies substantially, and a previously calibrated schedule may leak across dates if used before its calibration cutoff. Expand complete independent days, chronological holdouts, and 1–15 horse strategies, high-purse concentration, risk, efficiency and scratch effects before any change. No production price change.
## Individual career profiles
Authenticated My Career Profile and leaderboard profile actions show settled earnings, days, selections, actual starters (excludes scratched horses), winners, horse win rate, beta first places, top-ten finishes, contest win rate, average daily earnings, salary/full-cap efficiency, best day, late-test flags and expandable dated horse results. Live daily scores are separately labeled provisional. Explicit Update Entry remains the commitment action; no automatic entry changes.

## Three-day salary calibration extension — November 29, 2026
Matched November 1 and 6 original Timeform archives (Drive IDs 15GyBlWsWN24zGnc6RGWcuLBu5Rne0S0a, 1LrGdd07M--RMmRjog4ePUjmI9WID27ey) against NOVEMBER 1 TO NOVEMBER 10 EQUIBASE.zip. Recomputed November 4 and both added days using V0.3's exact current US track payout rules (including GP/LRL overrides and BEL baseline), frozen listed-field Plackett-Luce expectation, identical $100k cap, 5,000 seeded uniform rosters per size (3/8/15), and $100 salary increments. Only matched starters eligible for the simulation; scratches excluded with chart evidence, listed scratches retained in price normalization. Chart advertised purse is a historical proxy; matched subsets, not full national slates; no Canadian cards included. No TRI features, final odds, or realized returns enter pricing. Present-day payout rules used retrospectively; not a chronological out-of-sample certification.

| Racing date | Accepted races | Listed horses | Starters | Held US races | Subset advertised purse |
|---|---:|---:|---:|---:|---:|
| Nov 1 |32|246|209|26|2248800|
| Nov 4 |49|358|316|38|1355100|
| Nov 6 |36|260|243|49|1339400|
| Total |117|864|768|113|4943300|

Nov 6 Woodbine and Nov 1 Woodbine excluded; holds exclude missing/unpaired track data. No incomplete race enters research. Holds are runner identity, extraction, unpaid or payout/dead-heat ambiguity. Reconcile separately, do not fill with guessed earnings.

| Date | V0.3 legal 15 | A legal 15 | B legal 15 | C legal 15 | D legal 15 | B median 15 cost | B legal 3 | B legal 8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Nov 1 |98.76%|92.12%|70.36%|66.76%|44.18%|87200|100%|98.92%|
| Nov 4 |99.68%|95.98%|77.70%|76.18%|49.60%|83700|100%|99.78%|
| Nov 6 |99.50%|95.64%|78.94%|76.44%|55.66%|80000|100%|99.76%|

A=$1000/1.5, B=$1000/1.2, C=$2000/1.2, D=$1000/1.0; equal-weight day means for V0.3 99.31%, B 75.67%. B expected-max legal roster actual earnings were $161,948/$35,671/$92,997 versus legal random mean $143,097/$59,898/$74,229 respectively. This shows variability and does not prove skill separation. B remains the leading affordability candidate, not an approved price change. Next gate: complete slate coverage and independent holdout including stakes-heavy days, plus 1–15 horse strategy/risk tests. No production salaries changed; do not alter already entered rosters.

Career profile accessibility: My Stable includes an explicit My Career Profile shortcut; account-panel and leaderboard entry points remain.

## Owner-approved automatic commitment — November 29 beta
Supersedes the prior manual Update Entry decision. A signed-in, named player's legal Add, Remove or Move to Watchlist action commits immediately through the authoritative entry endpoint. The last confirmed roster is preserved if a request fails, the cap or 15-horse maximum is exceeded, or a post lock prevents the action. Previously committed runners stay entered until explicitly removed before scheduled post (scratched runners may be removed after post). A retained scratch does not invalidate an existing entry; removal releases its salary. Empty roster withdrawal is allowed only if no locked starter would be removed; it is excluded from standings and career settlement. Draft storage is secondary and never overrides the committed entry on reload. The private November 29 Rail_Rye Overspent recovery is a specific authorized late beta exception, appends Laurel Park R6 #9 at the frozen $3,000 salary, and preserves all other committed horses. Recovery remains subject to roster legality; no other dates or horses are exempt. Server confirmation is required before displaying recovery as successful.

## Reproducible source re-extraction — November 29 (research only)
Fresh local run from original November 1, 4 and 6 Timeform archives and NOVEMBER 1 TO NOVEMBER 10 EQUIBASE.zip. This independent extraction supersedes the earlier pilot counts for decision-making: previous totals were not reproduced exactly. Accepted only matched track/race/program/normalized horse identities, sequential payout amounts summing to official Value of Race, and verified named scratches for listed nonstarters. Excluded CAD, ambiguous payout/finish order, duplicate program, missing race and unsupported ML. 141 accepted races, 1,247 listed horses, 1,033 starters, 89 held races. Chart advertised purse is a proxy, present payout schedules retrospectively applied; incomplete US subsets, not national slate or prospective certification. 5,000 uniform random unique rosters per date, same draw across salary candidates, seeded NumPy RNG. Exact expected-purse 0/1 knapsack under $100k/15 slots uses no actual returns in selection.
| Date | Races | Listed | Starters | V0.3 legal 15 | $1000/1.2 legal 15 | $1000/1.2 median cost |
|---|---:|---:|---:|---:|---:|---:|
| Nov 1 |45|412|345|97.92%|69.44%|86550|
| Nov 4 |52|448|357|98.32%|67.54%|88600|
| Nov 6 |44|387|331|99.06%|74.10%|84700|
Equal-day historical subset means: baseline 98.43%, $1000/1.2 candidate 70.36%. Candidate legal 3 was 100% each date; legal 8 was 98.78%, 99.00%, 99.48%. Expected-max candidate roster actual purse earnings $191025/$83016/$90326 versus random legal mean $118762/$56767/$77920. All three expected-max rosters filled 15 slots at $100k, spanning 12/12/13 distinct races. Retrospective selection does not establish real player skill separation. Full paired coverage and additional independent dates remain needed.
Separate full listed-slate affordability-only audit (5,000 seeded draws per date, JS LCG; no outcome inference): Nov 29 76 races/697 listed/595 not scratched, USD pool 5012368; Nov 30 35 races/282 listed, USD pool 932100, no results yet.
| Full slate | V0.3 legal 15 / median | $1000/1.2 legal 15 / median | candidate legal 8 | candidate maximum |
|---|---|---|---:|---:|
| Nov 29 |98.74% / 54400|75.76% / 82300|98.76%|53000|
| Nov 30 |99.86% / 54500|81.34% / 81900|99.94%|25200|
Source slate blob SHA: Nov29 fe5a73b410375469b26332aa1c7e9ad111a2085e; Nov30 dee5dd44392cae05a05e69d1b464ee1905e1d5bb. The $1000/1.2 candidate remains research-only; high-purse favorites may become costly, and there is no approved change. No production pricing modified. Fresh evidence archive rail_rye_salary_calibration_20261129.zip contains run.py, strategies.py, results.json with source hashes, reconciliation holds, runner rows, simulations and strategy selections. 


## Owner-directed purse concentration calibration — November 29, 2026
Supersedes random-lineup affordability as the decision objective. Maintain the $100,000 cap, 1–15 distinct horses, no per-race or track restriction, public morning line only, and no TRI exposure. A player may concentrate in one stakes race if salary allows, but the cap should force a real tradeoff when acquiring several likely earners across the richest races. Compare (1) cost of the top three expected purse earners in each rich race, (2) total salary of the highest expected earner in each of the five largest races, (3) maximum count purchasable from the 15 top-three earners of those races and (4) cheapest access to those races (longshot concentration). Use complete listed, pre-scratch fields to audit frozen price exposure; actual availability can be lower after scratches. No random rosters or actual finish data are needed for this price exposure audit.

Recomputed V0.3 expected purse model from canonical dated slate files using all listed fields, coupled-entry ML weights, current track-specific payout rules, frozen native currency conversion. November 29: 76 races / 697 listed / USD $5,012,368; November 30: 35 races / 282 listed / USD $932,100. Stage blob hashes are in the preceding audit.
| Date | Floor / scale | Cost of five richest-race highest expected earners | Maximum top-three horses affordable | Maximum cheapest rich-race horses affordable |
|---|---|---:|---:|---:|
| Nov 29 | $100 / 1.8 current | $119,000 | 7 | 15 ($65,200) |
| Nov 29 | $1,000 / 1.2 | $178,500 | 5 | 15 ($97,400) |
| Nov 29 | $1,000 / 1.0 | $214,200 | 4 | 13 ($97,100) |
| Nov 30 | $100 / 1.8 current | $78,500 | 9 | 15 ($79,700) |
| Nov 30 | $1,000 / 1.2 | $117,900 | 6 | 13 ($99,100) |
| Nov 30 | $1,000 / 1.0 | $141,300 | 5 | 11 ($96,100) |

Examples: Churchill R11 $300,000 purse, top three cost $76,400 current versus $137,400 at 1.0; Del Mar R7 $300,000, $57,500 versus $103,500. Zia R8 $62,000 on Nov 30, $40,100 versus $72,100. A 25%-of-race-average-purse floor added to the 1.0 or 1.2 scenarios did not affect these displayed concentration metrics. The 1.0 scale / $1,000 floor is the stronger next research candidate for the owner's actual objective, not a promoted salary version; retain longshot affordability and ability to select multiple horses in one race. Exact counts are cheapest-first cardinality under the cap, not an optimization of actual results or a forecast of player behavior. November 29 and staged November 30 prices remain unchanged. Future release requires explicit pricing approval and a dated version before the competition opens.

## Leaderboard and retention feature audit — November 29
Existing dated competition route and immutable settlement revisions support past daily standings. The week (Monday-start), month, calendar year and career aggregations already existed; frontend omitted career. Added All Time tab and a competition date selector, preserving dated read-only routes and date-specific cache keys. Ownership already appears only after scheduled post and career profiles already use settled records behind authenticated access. Added read-only Daily Stable Recap from the owner's official leaderboard row: earnings, rank, scored count, winners, top-four, scored starters, salary net of officially scored scratches, leading earner, salary efficiency only after all roster results are recorded. Added seven explicit beta milestones (1/10 competition days, 1/10/100 winners, $100k/$1m earnings), computed from latest settled career snapshots; late beta days are identified and not ranked-season awards. These are provisional milestone thresholds, not a separate reward system. No roster, score, salary or entry rules changed. Shareable results cards, unrestricted public-profile access policy and multiplayer/rollover live validation remain outstanding.

## Owner-directed leaderboard retention simplification — November 29
Supersedes historical daily browsing. Visible leaderboard periods: Today, Weekly, Monthly, Calendar Year, All Time. Remove the historical date picker, previous-day navigation, and links from career profiles to dated competition pages; legacy dated views direct leaderboard visitors to today. Keep existing internal dated settlements, source results, roster revisions and personal career history intact for accurate cumulative statistics, corrections and auditability. No automatic deletion or compaction of existing source files or settlement snapshots is authorized by this UI change. A later storage-retention design should preserve aggregate totals and correction provenance before pruning detailed records.


## Shareable stable recap and public profiles — November 29
Daily Stable Recap can generate a 1080×1350 PNG locally in the browser using the navy, gold and cream brand palette and Tinos/Inter fonts. Includes score, rank, result count, winners, top four, highest verified earner, salary efficiency when complete, date and beta/provisional/late-exception/stale labels. No upload, database mutation or unscored selections included. Native image sharing on supporting devices, save PNG fallback. User explicitly initiates sharing. Public profile URL /fantasy/profile/?username=NAME loads independent of slate using anonymous GET /api/fantasy/account/public-profile; explicit allowlist of settled career aggregates only, no daily history, account ID, email, current roster or watchlist. Existing detailed account profile remains authenticated. Public pages remain noindex during beta. Private competition data and membership access policies unchanged.

## Available-first browsing — owner-directed November 29
All browse modes prioritize availability using actual server-synchronized scheduled post time. By Track puts tracks with remaining races first and unlocked races first within track; By Post Time and By Purse partition open/locked races then apply selected ordering within each group; horse salary ascending/descending, saddlecloth, search, stable and watchlist sort available runners ahead of post-locked runners and unavailable future scratches/field holds. At end of day the post-locked partition contains the entire slate and the ordinary sort order is restored. Locked races stay reviewable and never become selectable again via preview clock. At a post boundary the currently viewed newly locked race advances to an available race when one exists; manually reviewing older locked races remains possible. Display-only rule; no repricing, entry changes or result mutations.