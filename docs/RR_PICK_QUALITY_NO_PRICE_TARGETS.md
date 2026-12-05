# RR-PICK 1.1 — no arbitrary price targets

Owner reaffirmation, 2026-12-05. Applies to every Pick 3, 4, 5 and 6, every denomination, morning construction, scratch revision, supplemental track and correction.

- No fixed ticket-dollar target, minimum spend, maximum spend, fixed combination count, or desired number of horses/singles. Do not add or remove horses to hit a predetermined price.
- Enumerate the full admissible probability/cost frontier. Preserve all certified active betting interests in the input and ticket builder; use the same exact TRI probabilities for every overlapping race. Retain the approved continuity, coverage, strong-single and compound-single safeguards.
- The current RR-PICK 1.1 objective uses provisional soft cost preferences, not dollar budgets: length scales 15/30/60/120, denomination reference 1.00 for P3 and 0.50 for longer sequences, denomination exponent 0.25. These affect trade-offs and are not payout-calibrated. Do not silently change them or present them as target ticket prices.
- Report exact actual cost = combinations times official denomination; modeled hit = product of selected leg probability masses. A same-or-lower-combination counterfactual for a marginal omission is a comparative test, not a budget cap.
- Independent quality QA must pass on every sequence before release. Reject legacy constructors and do not manufacture a reference ticket from old logic. Keep prior issued bytes and actual release timestamps in private history.
- Private authority: RR_PRIVATE_PICK_1_1_QUALITY_AUTHORITY.zip. Receiver: src/pick-quality-gate.js. Morning: scripts/build_daily_pick_stage.mjs and src/pick-tickets-staging.js. Scratch: scripts/publish_scratch_products.mjs.
- December 5 full-slate production customer-reader verification: run 47554403823, 13 tracks, 155 sequences, 1322 overlap comparisons. This is construction/source/delivery QA, not a profitability certification.
