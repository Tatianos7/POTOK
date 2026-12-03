# Nutrition Integrity #170 — privileged Supabase read preflight and atomic read boundary

Status: **isolated code, not a live database adapter**. No migrations, SQL execution, RLS modifications, diary writes, runtime imports or production deployment.

## Read-only inspection (2026-10-20)

Using the connected Supabase project `dtsdnhbcwpbfrhcazqkb`, a read-only table listing for `public` and `nutrition_integrity_private` returned existing `public.foods` and `public.food_diary_entries`, but **no private reviewed-evidence tables**. The response does not demonstrate any live source of authoritative canonical/nutrition revisions, immutable approval/invalidation events, their complete history, or actor-at-event-time authorization. No writes or schema changes were executed. This is a table-list preflight only, not a complete schema/grant/RLS audit.

## New isolated code

`src/server/nutritionIntegrityAtomicReadPortV1.ts` defines the interface `AtomicReviewedEvidenceStoreV1.readComplete(foodId)`. A privileged future implementation must return either `UNAVAILABLE` or a `COMPLETE` snapshot. The pure boundary rejects missing identity, unavailable storage, incomplete payloads, invalid chains, unauthorized events, incorrect food identity, and exceptions. It delegates raw artifact/digest/approval/invalidation validation to the merged evidence adapter.

**This interface cannot prove completeness, atomicity or event issuance itself.** A malicious or broken adapter could present two valid approvals while hiding a later invalidation. `COMPLETE` is a privileged server/store assertion, **not** a field permitted in a browser request. Even a positive result is not authorization to write a diary row.

## Blocking implementation gates — separate approval required

1. Design and approve **immutable** canonical and nutrition revision storage, retained raw bytes, approval/invalidation event persistence and append-only semantics, current head and food-state binding, reviewer authorization and trusted issuance/audit trail. Do not reuse `foods.verified` as confirmation.
2. Implement a **transaction-consistent, exhaustive** query for both revisions and all relevant events, with no pagination omissions; verify SQL privileges/RLS/service roles and evidence visibility. Establish event-time actor authority **independently of signed-looking event fields or hashes**. Inspect exact live schema before proposing executable migrations.
3. Prove change isolation: concurrent invalidation, supersession, admin updates and writes must not produce stale `CONFIRMED`. The diary write gate must revalidate inside the same enforceable DB boundary; a read result from this module is never a reusable approval token.
4. Resolve provenance and ownership for user-declared foods, curated legacy basis and food-specific density/measure conversions. Unknown or ambiguous data stay UNKNOWN, no default ml = g.
5. Before any rollout, test direct PostgREST bypass, old clients, all diary writer paths, immutable historical snapshots, RLS, admin recompute functions, idempotency and rollback. Keep Premium PLAN separated from verified FACT.

The new tests exercise fail-closed behavior through synthetic stores, not a live Supabase connection. This PR may be merged only as unused groundwork after successful CI and owner authorization.

## Private manual labels in ml and portions

Status: isolated arithmetic/snapshot contract only. This does not unlock write paths or count as a deployable feature.

- Reuse the decimal Nutrition Integrity calculation. A user-declared label is an `ESTIMATE` (the math is deterministic; the label is not independently verified). For the first version, support ml against per 100 ml and a decimal portion count against per portion. No density or gram input is assumed. Preserve unknown fiber separately from measured zero.
- Store the original label values, native quantity and unit, and computed totals on the entry. A quantity edit uses the original snapshot, not the current label. Copy uses that same captured snapshot; do not resolve from today's product. Retry identities compare the owner, product, destination and canonical native amount/unit with the captured label. Reject a different payload under the same retry key.
- The existing `food_diary_entries.weight` is required grams; `display_amount` alone only changes presentation. The `foods` nutrient fields are consumed as per-100-g data in search, basket, favorites, and generators. Do not put an ml/serving label into those fields, insert zero gram weight, or infer a historical label from the displayed unit. A null mass must not turn into zero in the diary or weight analysis.
- Proposed implementation: a versioned owner-scoped write contract around the canonical diary, with honest nullable gram mass only for versioned native rows. Keep label storage isolated from gram-only catalog consumers. Calculate totals in one server transaction and own the snapshot fields on the server. Provide explicit version-aware read/write routes instead of sending native fields through the gram fallback. Do not expose native rows to legacy edit/recompute paths, or enable new writes where an older client would silently drop a row or show incorrect totals. If retaining the current public ledger shape is mandatory during rollout, prove compatibility in staging before choosing a storage layout. No backfill or change to Premium enrollment/generation is part of this proposal.
- Release gates: ownership on every path; 200 ml and half a portion persisted and restored; native copy/edit/retry; totals count each record once; historical gram entries unchanged; account isolation, old clients, administrative recompute and PLAN/FACT separation verified before enabling production writes.

### Isolated persistence draft and compatibility boundary

The next step uses a separate **private** store for v1 native labels and their diary snapshots. Staging metadata confirmed `food_diary_entries.weight` is required and the table also protects Premium fact projections through a separate trigger. No hosted schema or data was modified. Do not put these entries in the gram table or expose the native schema through the Data API. The versioned, authenticated RPCs save the label and snapshot together, calculate nutrition on the server, and return a day of native entries. The app-side adapter combines their nutrition with legacy records without inventing gram weight. Do not expose overlapping copies in both streams.

The form and day reader are opt-in only for an explicitly flagged build pointing to the existing Staging project. Production builds cannot activate this path, and the draft SQL is not applied automatically. In the Staging-only diary, native rows appear in their own meal, count once in the day totals, and can be edited or deleted individually. Editing recalculates from the captured label. The server validates the requested local day against its own clock and a known IANA time zone. Deleted rows retain a private tombstone to prevent replay from resurrecting an entry; they do not appear in the diary or the totals. When native rows are present the old whole-meal copy, save-as-recipe and delete actions are not offered on that meal, because they only process gram-based entries. No legacy favorites/catalog entries are created from a native label.

Before broader rollout, keep diary and Progress totals consistent across devices and older clients, review data retention and implement full copy/recipe/catalog semantics rather than routing native amounts through gram writers. Premium projections and the gram-specific paths are unchanged. The SQL, TS and mobile-browser acceptance use fresh disposable PostgreSQL and never write any hosted backend.
