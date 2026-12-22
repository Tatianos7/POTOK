/** Staging-only, read-only provider constraint evidence. No generic DELETE,
 * no migrations, no direct Auth or Storage mutation. Exact 17 RESTRICT/NO ACTION
 * constraints observed via pg_catalog 2026-12-21. Policies aren't inferred
 * from FK existence; a nonzero row blocks provider deletion until canonical
 * owner/retention cleanup is reviewed and independently proven.
 */
export const stagingRestrictManifest = Object.freeze([
  [
    "potok_closure.accounts_v1",
    "accounts_v1_account_id_fkey",
    "account_id",
    "r",
    "closure_fence_and_receipt"
  ],
  [
    "potok_closure.registration_permits_v1",
    "registration_permits_v1_account_id_fkey",
    "account_id",
    "r",
    "registration_evidence"
  ],
  [
    "potok_closure.registration_records_v1",
    "registration_records_v1_account_id_fkey",
    "account_id",
    "r",
    "registration_evidence"
  ],
  [
    "potok_control.access_attestations",
    "access_attestations_account_fk",
    "account_id",
    "r",
    "audit_attestation"
  ],
  [
    "potok_food_evidence.exact_events_v2",
    "exact_events_v2_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_food_evidence.exact_requests_v2",
    "exact_requests_v2_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_food_evidence.review_events_v1",
    "review_events_v1_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_food_evidence.review_requests_v1",
    "review_requests_v1_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_nonfood.events_v1",
    "events_v1_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_nonfood.receipts_v1",
    "receipts_v1_actor_id_fkey",
    "actor_id",
    "r",
    "shared_evidence_history"
  ],
  [
    "potok_nutrition.adaptive_nutrition_generation_requests_v2",
    "adaptive_nutrition_generation_requests_v2_account_id_fkey",
    "account_id",
    "r",
    "private_nutrition_dependent_review"
  ],
  [
    "potok_nutrition.adaptive_nutrition_goal_targets_v1",
    "adaptive_nutrition_goal_targets_v1_account_id_fkey",
    "account_id",
    "r",
    "private_nutrition_dependent_review"
  ],
  [
    "potok_nutrition.nutrition_authority_heads_v1",
    "nutrition_authority_heads_v1_account_id_fkey",
    "account_id",
    "r",
    "private_nutrition_dependent_review"
  ],
  [
    "potok_nutrition.nutrition_preference_snapshots_v1",
    "nutrition_preference_snapshots_v1_account_id_fkey",
    "account_id",
    "r",
    "private_nutrition_dependent_review"
  ],
  [
    "potok_nutrition.nutrition_safety_snapshots_v1",
    "nutrition_safety_snapshots_v1_account_id_fkey",
    "account_id",
    "r",
    "private_nutrition_dependent_review"
  ],
  [
    "potok_recipe_review.decisions_v1",
    "decisions_v1_reviewer_id_fkey",
    "reviewer_id",
    "a",
    "shared_evidence_history"
  ],
  [
    "public.adaptive_nutrition_operations",
    "adaptive_nutrition_operations_user_fk",
    "user_id",
    "r",
    "private_nutrition_dependent_review"
  ]
].map(([relation,constraint,ownerColumn,deleteAction,review])=>Object.freeze({relation,constraint,ownerColumn,deleteAction,review})));
export const restrictMetadataSql = `select ns.nspname||'.'||rel.relname relation,
 c.conname "constraint", c.confdeltype::text "deleteAction",
 pg_get_constraintdef(c.oid) definition
 from pg_constraint c join pg_class rel on rel.oid=c.conrelid
 join pg_namespace ns on ns.oid=rel.relnamespace
 where c.contype='f' and c.confrelid='auth.users'::regclass
 and c.confdeltype in ('a','r') order by 1,2`;
// Explicit constants from reviewed manifest, never identifiers from requests or database.
export const restrictCountsSql = `select 'potok_closure.accounts_v1'::text relation,count(*)::text remaining from potok_closure.accounts_v1 where account_id=$1::uuid
union all
select 'potok_closure.registration_permits_v1'::text relation,count(*)::text remaining from potok_closure.registration_permits_v1 where account_id=$1::uuid
union all
select 'potok_closure.registration_records_v1'::text relation,count(*)::text remaining from potok_closure.registration_records_v1 where account_id=$1::uuid
union all
select 'potok_control.access_attestations'::text relation,count(*)::text remaining from potok_control.access_attestations where account_id=$1::uuid
union all
select 'potok_food_evidence.exact_events_v2'::text relation,count(*)::text remaining from potok_food_evidence.exact_events_v2 where actor_id=$1::uuid
union all
select 'potok_food_evidence.exact_requests_v2'::text relation,count(*)::text remaining from potok_food_evidence.exact_requests_v2 where actor_id=$1::uuid
union all
select 'potok_food_evidence.review_events_v1'::text relation,count(*)::text remaining from potok_food_evidence.review_events_v1 where actor_id=$1::uuid
union all
select 'potok_food_evidence.review_requests_v1'::text relation,count(*)::text remaining from potok_food_evidence.review_requests_v1 where actor_id=$1::uuid
union all
select 'potok_nonfood.events_v1'::text relation,count(*)::text remaining from potok_nonfood.events_v1 where actor_id=$1::uuid
union all
select 'potok_nonfood.receipts_v1'::text relation,count(*)::text remaining from potok_nonfood.receipts_v1 where actor_id=$1::uuid
union all
select 'potok_nutrition.adaptive_nutrition_generation_requests_v2'::text relation,count(*)::text remaining from potok_nutrition.adaptive_nutrition_generation_requests_v2 where account_id=$1::uuid
union all
select 'potok_nutrition.adaptive_nutrition_goal_targets_v1'::text relation,count(*)::text remaining from potok_nutrition.adaptive_nutrition_goal_targets_v1 where account_id=$1::uuid
union all
select 'potok_nutrition.nutrition_authority_heads_v1'::text relation,count(*)::text remaining from potok_nutrition.nutrition_authority_heads_v1 where account_id=$1::uuid
union all
select 'potok_nutrition.nutrition_preference_snapshots_v1'::text relation,count(*)::text remaining from potok_nutrition.nutrition_preference_snapshots_v1 where account_id=$1::uuid
union all
select 'potok_nutrition.nutrition_safety_snapshots_v1'::text relation,count(*)::text remaining from potok_nutrition.nutrition_safety_snapshots_v1 where account_id=$1::uuid
union all
select 'potok_recipe_review.decisions_v1'::text relation,count(*)::text remaining from potok_recipe_review.decisions_v1 where reviewer_id=$1::uuid
union all
select 'public.adaptive_nutrition_operations'::text relation,count(*)::text remaining from public.adaptive_nutrition_operations where user_id=$1::uuid`;

const expectedDef=x=>`FOREIGN KEY (${x.ownerColumn}) REFERENCES auth.users(id)${x.deleteAction==='r'?' ON DELETE RESTRICT':''}`;
export function evaluateStagingRestrictReadback({metadata,counts,accountId,expectedAccountId}) {
 const blocked=reason=>({zeroRestrictReferences:false,reason,hostedActivationAllowed:false});
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(accountId??'')||accountId!==expectedAccountId) return blocked('owner_binding_mismatch');
 if(!Array.isArray(metadata)||metadata.length!==stagingRestrictManifest.length) return blocked('restrict_schema_drift');
 const live=new Map(metadata.map(x=>[x?.relation,x]));
 if(live.size!==stagingRestrictManifest.length||!stagingRestrictManifest.every(x=>{
   const m=live.get(x.relation);return m?.constraint===x.constraint&&m.deleteAction===x.deleteAction&&m.definition===expectedDef(x);
 })) return blocked('restrict_schema_drift');
 if(!Array.isArray(counts)||counts.length!==stagingRestrictManifest.length) return blocked('restrict_readback_incomplete');
 const actual=new Map(counts.map(x=>[x?.relation,x?.remaining]));
 if(actual.size!==stagingRestrictManifest.length||!stagingRestrictManifest.every(x=>typeof actual.get(x.relation)==='string'&&/^(0|[1-9][0-9]*)$/.test(actual.get(x.relation)))) return blocked('restrict_readback_invalid');
 const remaining=stagingRestrictManifest.filter(x=>actual.get(x.relation)!=='0').map(x=>({relation:x.relation,review:x.review}));
 return {zeroRestrictReferences:remaining.length===0,reason:remaining.length?'canonical_cleanup_required':'restrict_references_absent',remaining,hostedActivationAllowed:false};
}
