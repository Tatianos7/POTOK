-- Read-only compatibility gate for migrating the weekly generator to POTOK Production.
-- Inspect statuses before choosing a migration path. This file never mutates data.
WITH required(kind, object_name, present) AS (
  VALUES
    ('base', 'public.user_goals', to_regclass('public.user_goals') IS NOT NULL),
    ('base', 'public.food_diary_entries', to_regclass('public.food_diary_entries') IS NOT NULL),
    ('premium', 'public.premium_plans', to_regclass('public.premium_plans') IS NOT NULL),
    ('premium', 'public.premium_plan_days', to_regclass('public.premium_plan_days') IS NOT NULL),
    ('premium', 'public.premium_meal_slots', to_regclass('public.premium_meal_slots') IS NOT NULL),
    ('premium', 'public.premium_recipes', to_regclass('public.premium_recipes') IS NOT NULL),
    ('premium', 'public.premium_recipe_ingredients', to_regclass('public.premium_recipe_ingredients') IS NOT NULL),
    ('premium', 'public.premium_recipe_steps', to_regclass('public.premium_recipe_steps') IS NOT NULL),
    ('premium', 'public.premium_recipe_hints', to_regclass('public.premium_recipe_hints') IS NOT NULL),
    ('premium', 'public.premium_meal_recipe_options', to_regclass('public.premium_meal_recipe_options') IS NOT NULL),
    ('premium', 'public.user_premium_plan_selections', to_regclass('public.user_premium_plan_selections') IS NOT NULL),
    ('premium', 'public.user_premium_meal_selections', to_regclass('public.user_premium_meal_selections') IS NOT NULL),
    ('adaptive', 'public.adaptive_nutrition_operations', to_regclass('public.adaptive_nutrition_operations') IS NOT NULL),
    ('adaptive', 'public.adaptive_nutrition_graph_revisions', to_regclass('public.adaptive_nutrition_graph_revisions') IS NOT NULL),
    ('adaptive', 'potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2',
      to_regclass('potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_preparation_sources_v1',
      to_regclass('potok_nutrition.generation_preparation_sources_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_preparation_source_revocations_v1',
      to_regclass('potok_nutrition.generation_preparation_source_revocations_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_validation_inputs_v1',
      to_regclass('potok_nutrition.generation_validation_inputs_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_validation_warnings_v1',
      to_regclass('potok_nutrition.generation_validation_warnings_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_validation_receipt_bindings_v1',
      to_regclass('potok_nutrition.generation_validation_receipt_bindings_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_validation_receipt_revocations_v1',
      to_regclass('potok_nutrition.generation_validation_receipt_revocations_v1') IS NOT NULL),
    ('recipe_evidence', 'potok_food_evidence.exact_heads_v2',
      to_regclass('potok_food_evidence.exact_heads_v2') IS NOT NULL),
    ('recipe_evidence', 'potok_food_evidence.exact_revisions_v2',
      to_regclass('potok_food_evidence.exact_revisions_v2') IS NOT NULL),
    ('recipe_evidence', 'potok_nonfood.heads_v1',
      to_regclass('potok_nonfood.heads_v1') IS NOT NULL),
    ('recipe_evidence', 'potok_nonfood.nutrition_v1',
      to_regclass('potok_nonfood.nutrition_v1') IS NOT NULL),
    ('worker_source', 'potok_nutrition.read_admitted_generation_preparation_source_v1',
      to_regprocedure('potok_nutrition.read_admitted_generation_preparation_source_v1(uuid)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.read_admitted_generation_goal_preparation_source_v1',
      to_regprocedure('potok_nutrition.read_admitted_generation_goal_preparation_source_v1(uuid)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.read_admitted_generation_producer_source_v1',
      to_regprocedure('potok_nutrition.read_admitted_generation_producer_source_v1(uuid,text,bytea,uuid,bytea,bytea,bytea)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.read_admitted_generation_validation_source_v1',
      to_regprocedure('potok_nutrition.read_admitted_generation_validation_source_v1(uuid,bytea)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.read_generation_validation_source_v1',
      to_regprocedure('potok_nutrition.read_generation_validation_source_v1(uuid,bytea)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.generation_producer_context_v1',
      to_regprocedure('potok_nutrition.generation_producer_context_v1(uuid)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.assert_generation_source_current_v1',
      to_regprocedure('potok_nutrition.assert_generation_source_current_v1(uuid,bytea)') IS NOT NULL),
    ('worker_source', 'potok_nutrition.guard_generation_producer_source_v1',
      to_regprocedure('potok_nutrition.guard_generation_producer_source_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.guard_generation_producer_revocation_v1',
      to_regprocedure('potok_nutrition.guard_generation_producer_revocation_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.guard_generation_receipt_insert_v1',
      to_regprocedure('potok_nutrition.guard_generation_receipt_insert_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.guard_generation_receipt_revocation_v1',
      to_regprocedure('potok_nutrition.guard_generation_receipt_revocation_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.validation_store_immutable_v1',
      to_regprocedure('potok_nutrition.validation_store_immutable_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.validation_store_insert_binding_v1',
      to_regprocedure('potok_nutrition.validation_store_insert_binding_v1()') IS NOT NULL),
    ('worker_source', 'potok_nutrition.validation_store_json_has_duplicates_v1',
      to_regprocedure('potok_nutrition.validation_store_json_has_duplicates_v1(json)') IS NOT NULL),
    ('authority', 'potok_control.is_effective_entitlement_v2',
      to_regprocedure('potok_control.is_effective_entitlement_v2(uuid,text,timestamp with time zone)') IS NOT NULL),
    ('api', 'public.adaptive_nutrition_provision_current_week_v1',
      to_regprocedure('public.adaptive_nutrition_provision_current_week_v1(text,uuid)') IS NOT NULL),
    ('api', 'public.adaptive_nutrition_request_generation_v2',
      to_regprocedure('public.adaptive_nutrition_request_generation_v2(text,uuid)') IS NOT NULL),
    ('api', 'public.adaptive_nutrition_read_generation_plan_v2',
      to_regprocedure('public.adaptive_nutrition_read_generation_plan_v2(uuid)') IS NOT NULL)
)
SELECT kind, object_name, present FROM required ORDER BY kind, object_name;

-- The first Adaptive migration creates this schema unconditionally. An
-- existing schema needs a reviewed migration variant, even if empty.
SELECT 'schema_conflict' AS kind, 'potok_nutrition' AS object_name,
       to_regnamespace('potok_nutrition') IS NOT NULL AS present;

-- These are restricted worker credentials, not generic service_role access.
-- Existence alone does not prove grants or live TLS admission.
SELECT 'worker_role' AS kind, role_name AS object_name,
       to_regrole(role_name) IS NOT NULL AS present
FROM (VALUES ('potok_generation_reader_v1'), ('potok_generation_gateway_v1')) AS roles(role_name)
ORDER BY role_name;

-- Role existence is not worker connectivity. Production starts with NOLOGIN.
SELECT 'worker_login' AS kind, rolname AS object_name, rolcanlogin AS present
FROM pg_catalog.pg_roles
WHERE rolname IN ('potok_generation_reader_v1', 'potok_generation_gateway_v1')
ORDER BY rolname;

-- Publication is a separate gate: tables and RPCs can exist while the
-- requested week remains unavailable. This query is read-only.
SELECT 'published_content' AS kind, 'premium_recipes' AS object_name,
       count(*) AS rows_present FROM public.premium_recipes
UNION ALL
SELECT 'published_content', 'candidate_manifest_heads', count(*)
  FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2
UNION ALL
SELECT 'published_content', 'generation_policy_heads', count(*)
  FROM potok_nutrition.adaptive_nutrition_generation_policy_head_v2;
