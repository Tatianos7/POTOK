# Residual Free server permissions review (2026-12-21)

**Scope:** reviewed deployed function definitions and grants, no user rows or hosted
writes. Repository base `095e3f9d043a0a248ba447f287374839ac1ddab0`. Production
advisory count: seven mutable function paths, 31 authenticated-executable
SECURITY DEFINER functions, and one leaked-password setting. All 31 inspected
functions denied anonymous execution and were owned by postgres. The 44
informational RLS-without-policy entries are not authorization failures: closed or
disabled tables may deliberately have no client policy.

## Concrete changes

Migration draft `20261221_free_residual_server_permissions_v1.sql` is forward-only
and modifies only exact reviewed signatures. It pins the seven **invoker trigger
functions** (the six updated-at helpers below and
`ensure_public_exercise_definition_target()`); the reviewed bodies need only
pg_catalog or the explicitly qualified public.exercises table. It also pins the
provider event helper `rls_auto_enable()`, removes its unnecessary authenticated
and public/anonymous direct EXECUTE grant, and keeps its service role and event
binding intact. Trigger/event execution continues normally.

| Trigger helper | Action |
|---|---|
| update_workout_day_notes_updated_at | pin |
| update_workout_entry_notes_updated_at | pin |
| update_recipe_notes_updated_at | pin |
| update_food_search_review_queue_updated_at | pin |
| update_food_missing_review_queue_updated_at | pin |
| update_food_missing_food_drafts_updated_at | pin |
| ensure_public_exercise_definition_target | pin |

One actual weakness was found in the legacy administrator alias RPC:
`apply_admin_approved_food_alias` already verifies server administrator entitlement
but on **permission denial** the SECURITY DEFINER function inserts the caller's
arbitrary alias, comment, guessed review ID and user identity into the privileged
audit table. This both bypasses the intended privacy-minimized write path and
permits log spam by ordinary signed-in users. The change returns the same
permission-denied result without persisting payloads, and explicitly fails
closed on NULL entitlement or missing identity. Authorized application and its
existing history and audit are unchanged. Existing denied historical rows are
NOT deleted; their retention needs an approved decision and separate migration.
There is no evidence from this review that another user's private records were
disclosed.

All nine target functions were absent in Staging at review time. Do not silently
install missing legacy functions. The migration checks owner, signature, return
type and exact reviewed body hashes; on unexpected drift it aborts, rather than
overwriting different code. The optional alias patch changes only a precisely
matched branch, preserving the existing function object, signature, search path,
defaults and grants.

## Remaining authenticated-executable functions

The warning is expected when a client-facing SECDEF function serves as a closed
database gateway. Removing EXECUTE broadly would break legitimate features.
The still-executable 30 public functions after the event grant change have the
following reviewed admission/owner boundaries (this is a targeted source review,
not independent complete attack coverage of all Premium behaviors):

| Functions | Boundary / treatment |
|---|---|
| ack_own_measurement_photo_cleanup_v1 | Auth UID required, service-only cleanup helper called with that UID; retirement update owner-scoped. Retain. |
| adaptive_nutrition_current_preference_v1, adaptive_nutrition_current_safety_v1 | On own account ID (auth.uid); non-initialized fallback. Retain. |
| adaptive_nutrition_discover_current_v1, adaptive_nutrition_provision_current_week_v1 | Own selection/goal/replay; trusted entitlement controls new provisioning. Retain. |
| adaptive_nutrition_generation_status_v2, adaptive_nutrition_read_generation_plan_v2 | Authenticated request owner; read-plan also verifies entitlement/current revisions. Retain. |
| adaptive_nutrition_request_generation_v2 | Auth actor, owner-scoped operation replay, trusted entitlement/selection/head checks. Retain. |
| adaptive_nutrition_read_graph_v2, adaptive_nutrition_read_v1 | Own selection and owner-scoped graph/event retrieval; entitlement gate where contract requires. Retain. |
| adaptive_nutrition_list_graph_history_v2, adaptive_nutrition_lookup_operation_v2, adaptive_nutrition_lookup_v1 | Owned historical/replay records via UID. Retain. |
| adaptive_nutrition_mutate_v1 | Auth actor is bound to submitted account and selection, requires owned graph and validated offer, private commit helper rechecks entitlement; replay is owned. Retain. |
| add_saved_recipe_portion_v1, save_personal_recipe_v1 | Owner-scoped attempts, recipes and diary writes; ingredient check only shared or own food. Retain. |
| apply_admin_approved_food_alias | Verified admin helper; denial audit fix above. Retain. |
| apply_owner_approved_missing_food_draft | Verified admin helper before access/write, approved draft state. Retain. |
| get_entitlements, has_verified_entitlement_v1, has_verified_entitlement_v2 | Caller identity only; private trusted entitlement ledger. Retain. |
| potok_diary_metadata_read_v1, potok_diary_metadata_write_v1 | Requested owner must match auth.uid; owner/day read and revision-checked writes. Retain. |
| replace_measurement_photo_assets_v2 | Auth UID, owned album CAS and photo path plus Storage owner verification; retirement owner-scoped. Retain. |
| support_can_staff_v1, support_create_case_v1, support_get_case_v1, support_list_cases_v1, support_reply_v1, support_set_status_v1 | Closed helpers require active account, staff entitlement/assignment where applicable, owner-scoped user operations. Retain. |

Auth leaked-password warning is a provider setting and not changed by SQL.
The existing app uses email OTP, not passwords. Password-flow settings/usage
need separate read-only confirmation and provider configuration approval;
do not change Auth settings as part of this migration.

Staging differs in three unrelated adaptive nutrition function bodies
(discovery, mutation, request generation). They are not touched by this patch.
Full Premium activation and account lifecycle write fences are separate work.

## Verification and release

- `PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node --test scripts/tests/free-residual-permissions-db.test.mjs`
- The tests apply real PostgreSQL DDL to synthetic fixtures, including an actual
  event-trigger binding. They reproduce the old unauthorized insert, verify that
  ordinary/stale-admin/missing/NULL-authorization callers cannot add raw audit
  rows or aliases, that guests cannot invoke, and that verified admin success
  and replay still work. Existing history is unchanged. All seven pins,
  timestamp/exercise trigger behavior, event enforcement, service grant,
  idempotence, absent legacy Staging and drift rejection are tested.
- Only a subsequently authorized Staging apply (expected no-op) and exact
  production apply may alter hosted metadata. After production, inspect all nine
  optional targets and advisory counts. Expected reduction if unchanged: mutable
  search paths 7 → 0, authenticated-executable warning 31 → 30. The remaining
  warning count alone does not mean leakage.
- Do not exercise denial using real user data, do not delete stored audit rows,
  do not apply or publish without environment-specific owner authorization.
