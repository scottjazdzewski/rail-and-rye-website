# Rail & Rye: zero-cost engineering policy

Target: $0/month. Never upgrade or enable a billable service without explicit owner approval. Operational targets: R2 Class A <500k/month, Class B <5M/month, storage <5 GB-month; D1 reads <2.5M/day, writes <50k/day; Workers <50k requests/day; build minutes <1500/month. These are internal targets, not guaranteed spending caps.

- Preserve 03:00 America/New_York daily rollover, certified scratch freshness, current access checks, customer records, Stripe webhooks, Fantasy settlement and public Pulse safety.
- Use scoped dated listings, version-keyed private JSON caches, authoritative dashboard-first reads and legacy fallback only when necessary. No cache of user-specific authorization or checkout. Never remove certification checks to save operations.
- Avoid repeated no-op catalog writes; reject expired products before source verification; deduplicate readiness checks within a catalog request; prefer indexes on proven query predicates.
- Pause hidden-tab polling; refresh when visible.
- Keep data publication separate from code deployment where possible. Configure Cloudflare build watch paths only after auditing all deployed asset and source paths. Do not exclude Fantasy assets until their publisher/reader supports independent verified storage publication.
- Measure actual dashboard usage and D1 query plans before expanding indexes or changing read consistency. A manifest must be adopted by all direct-to-R2 publishers before being used as authority. Never delete active or certified source data solely for efficiency.
