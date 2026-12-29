-- STAGING ONLY. Six source-bound breakfast additions, old plan digests immutable.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V33_WRONG_CLUSTER'; END IF;
 IF to_regclass('potok_nutrition.staging_personal_periods_v32') IS NULL OR to_regprocedure('public.staging_personal_next_week_v32(uuid,text,text,jsonb,integer,integer,integer,date,text)') IS NULL THEN RAISE EXCEPTION 'V33_PERIODS_REQUIRED'; END IF;
END $$;
-- H1 https://www.iamcook.ru/showrecipe/26910 — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H2 https://www.daily-menu.ru/dailymenu/recipes/view/222155 — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H3 https://www.russianfood.com/recipes/recipe.php?rid=150006 — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H4 https://www.iamcook.ru/showrecipe/26464 — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H5 https://www.gastronom.ru/recipe/47314/perlovaya-kasha-s-zapechennymi-yablokami — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H6 https://sovkusom.ru/recept/bananovye-pankeyki/ — Справочная адаптация на тестовую порцию; граммовки и способ приготовлены на базе исходной рецептуры. Выход приготовленного блюда не подтверждён.
-- H6 additional source: https://www.inmyroom.ru/food/recipes/23510-bananovye-pankejki-s-ovsyanymi-hlopyami

CREATE FUNCTION potok_nutrition.staging_breakfast_additions_v33() RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT $data$[{"id":"H1","name":"Рисовая каша с тыквой и яблоком","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Промыть рис, варить вместе с нарезанной тыквой на воде до мягкости. Добавить яблоко кубиками ближе к концу, слегка посолить, дать настояться.","porridge":true,"reusable":false,"expensive":false,"nutrition":{"calories":"455.950","protein":"8.364","fat":"1.002","carbs":"99.033","fiber":"5.435"},"specialty":false,"cutEligible":true,"ingredients":[{"name":"Рис белый длиннозёрный","unit":"g","state":"dry","amount":"95.000","sourceKey":"20444"},{"name":"Тыква","unit":"g","state":"raw","amount":"120.000","sourceKey":"11422"},{"name":"Яблоко с кожурой","unit":"g","state":"raw","amount":"150.000","sourceKey":"09003"},{"name":"Вода","unit":"g","state":"as-sold","amount":"280.000","sourceKey":"14411"},{"name":"Соль","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02047"}],"portionKind":"grain","baseServings":"1.000","proteinGroup":null,"repeatFamily":"rice_porridge","produceSource":true,"proteinSource":false,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false},{"id":"H2","name":"Пшённая каша с яблоком и бананом","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Промыть пшено, сварить на воде до мягкости. Вмешать яблоко и корицу, сверху выложить нарезанный банан.","porridge":true,"reusable":false,"expensive":false,"nutrition":{"calories":"463.670","protein":"10.424","fat":"3.954","carbs":"87.453","fiber":"12.851"},"specialty":false,"cutEligible":true,"ingredients":[{"name":"Пшено","unit":"g","state":"dry","amount":"80.000","sourceKey":"20031"},{"name":"Банан без кожуры","unit":"g","state":"raw","amount":"120.000","sourceKey":"09040"},{"name":"Яблоко с кожурой","unit":"g","state":"raw","amount":"100.000","sourceKey":"09003"},{"name":"Вода","unit":"g","state":"as-sold","amount":"300.000","sourceKey":"14411"},{"name":"Корица","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02010"},{"name":"Соль","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02047"}],"portionKind":"grain","baseServings":"1.000","proteinGroup":null,"repeatFamily":"millet_porridge","produceSource":true,"proteinSource":false,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false},{"id":"H3","name":"Булгур с тыквой и яблоком","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Размягчить тыкву на воде. Всыпать булгур и варить под крышкой по инструкции на упаковке. Яблоко слегка потушить с водой и корицей, подать с кашей.","porridge":true,"reusable":false,"expensive":false,"nutrition":{"calories":"448.470","protein":"13.720","fat":"1.697","carbs":"86.760","fiber":"17.131"},"specialty":false,"cutEligible":true,"ingredients":[{"name":"Булгур сухой","unit":"g","state":"dry","amount":"100.000","sourceKey":"20012"},{"name":"Тыква","unit":"g","state":"raw","amount":"100.000","sourceKey":"11422"},{"name":"Яблоко с кожурой","unit":"g","state":"raw","amount":"150.000","sourceKey":"09003"},{"name":"Вода","unit":"g","state":"as-sold","amount":"260.000","sourceKey":"14411"},{"name":"Корица","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02010"},{"name":"Соль","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02047"}],"portionKind":"grain","baseServings":"1.000","proteinGroup":null,"repeatFamily":"bulgur_porridge","produceSource":true,"proteinSource":false,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false},{"id":"H4","name":"Овсяная каша с яблоком и бананом","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Варить хлопья на воде по инструкции на упаковке. При полуготовности добавить нарезанные яблоко и банан, довести до мягкости.","porridge":true,"reusable":false,"expensive":false,"nutrition":{"calories":"437.450","protein":"10.937","fat":"5.179","carbs":"79.054","fiber":"12.980"},"specialty":false,"cutEligible":true,"ingredients":[{"name":"Овсяные хлопья сухие","unit":"g","state":"dry","amount":"70.000","sourceKey":"08120"},{"name":"Банан без кожуры","unit":"g","state":"raw","amount":"135.000","sourceKey":"09040"},{"name":"Яблоко с кожурой","unit":"g","state":"raw","amount":"100.000","sourceKey":"09003"},{"name":"Вода","unit":"g","state":"as-sold","amount":"300.000","sourceKey":"14411"},{"name":"Соль","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02047"}],"portionKind":"grain","baseServings":"1.000","proteinGroup":null,"repeatFamily":"oat_porridge","produceSource":true,"proteinSource":false,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false},{"id":"H5","name":"Перловая каша с запечённым яблоком","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Перловку замочить заранее, воду слить. Сварить крупу в указанной свежей воде до мягкости. Яблоко запечь или отдельно потомить под крышкой, подать с кашей и корицей.","porridge":true,"reusable":false,"expensive":false,"nutrition":{"calories":"450.070","protein":"10.835","fat":"1.485","carbs":"82.616","fiber":"20.511"},"specialty":false,"cutEligible":true,"ingredients":[{"name":"Перловка сухая","unit":"g","state":"dry","amount":"105.000","sourceKey":"20005"},{"name":"Яблоко с кожурой","unit":"g","state":"raw","amount":"150.000","sourceKey":"09003"},{"name":"Вода","unit":"g","state":"as-sold","amount":"400.000","sourceKey":"14411"},{"name":"Корица","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02010"},{"name":"Соль","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02047"}],"portionKind":"grain","baseServings":"1.000","proteinGroup":null,"repeatFamily":"barley_porridge","produceSource":true,"proteinSource":false,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false},{"id":"H6","name":"Банановые овсяные панкейки","role":"MAIN_COMPONENT","anchor":"COMPLETE","method":"Размолоть хлопья, размять банан. Смешать с яйцом, белком, водой и корицей. Выпечь небольшие панкейки на сухой антипригарной сковороде до готовности с обеих сторон. Подать с мёдом.","porridge":false,"reusable":false,"expensive":false,"nutrition":{"calories":"858.700","protein":"36.418","fat":"13.912","carbs":"133.829","fiber":"19.680"},"specialty":false,"cutEligible":false,"ingredients":[{"name":"Овсяные хлопья сухие","unit":"g","state":"dry","amount":"125.000","sourceKey":"08120"},{"name":"Банан без кожуры","unit":"g","state":"raw","amount":"250.000","sourceKey":"09040"},{"name":"Яйца сырые без скорлупы","unit":"g","state":"raw","amount":"50.000","sourceKey":"01123"},{"name":"Белок сырого яйца","unit":"g","state":"raw","amount":"100.000","sourceKey":"01124"},{"name":"Корица","unit":"g","state":"as-sold","amount":"1.000","sourceKey":"02010"},{"name":"Мёд","unit":"g","state":"as-sold","amount":"12.000","sourceKey":"19296"},{"name":"Вода","unit":"g","state":"as-sold","amount":"30.000","sourceKey":"14411"}],"portionKind":"fixed","baseServings":"1.000","proteinGroup":"egg","repeatFamily":"oat_pancake","produceSource":true,"proteinSource":true,"referenceOnly":true,"snackEligible":false,"dominantFamily":"grain","allowedMealTypes":["breakfast"],"breakfastCompanion":false}]$data$::jsonb $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_catalog_v33(revision text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE c jsonb;
BEGIN
 IF revision IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e') THEN RETURN potok_nutrition.staging_snack_catalog_v30(revision);END IF;
 IF revision IS DISTINCT FROM '7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d' THEN RAISE EXCEPTION 'V33_CATALOG_REVISION';END IF;
 c:=potok_nutrition.staging_snack_catalog_v30('13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e')||potok_nutrition.staging_breakfast_additions_v33();
 IF jsonb_array_length(c)<>116 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(c))<>116 OR potok_food_evidence.digest_v1('potok-staging-full-catalog-v33',c) IS DISTINCT FROM revision THEN RAISE EXCEPTION 'V33_CATALOG_DIGEST';END IF;
 RETURN c;
END $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_payload_v33(revision text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE p jsonb;recipes jsonb;
BEGIN
 IF revision IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e') THEN RETURN potok_nutrition.staging_snack_payload_v30(revision);END IF;
 PERFORM potok_nutrition.staging_breakfast_catalog_v33(revision);
 p:=potok_nutrition.staging_snack_payload_v30('13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e');
 SELECT jsonb_agg(jsonb_build_object('id',r->>'id','name',r->>'name','baseServings',r->>'baseServings','method',r->>'method','ingredients',(SELECT jsonb_agg(jsonb_build_object('name',i->>'name','grams',i->>'amount','state',i->>'state','sourceKey',i->>'sourceKey') ORDER BY j) FROM jsonb_array_elements(r->'ingredients') WITH ORDINALITY t(i,j))) ORDER BY k) INTO recipes FROM jsonb_array_elements(potok_nutrition.staging_breakfast_additions_v33()) WITH ORDINALITY t(r,k);
 RETURN jsonb_set(p,'{recipes}',(p->'recipes')||recipes);
END $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_heads_v33(revision text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF revision IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e') THEN RETURN potok_nutrition.staging_snack_heads_v30(revision);END IF;
 PERFORM potok_nutrition.staging_breakfast_catalog_v33(revision);
 RETURN potok_nutrition.staging_snack_heads_v30('13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e');
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_breakfast_additions_v33(),potok_nutrition.staging_breakfast_catalog_v33(text),potok_nutrition.staging_breakfast_payload_v33(text),potok_nutrition.staging_breakfast_heads_v33(text) FROM PUBLIC,anon,authenticated,service_role;
-- Every new persisted V33 menu and side replacement must pass the same
-- source-rounded daily calculation used by the diary. Never weaken a band.
CREATE FUNCTION potok_nutrition.staging_breakfast_verify_exact_v33(revision text,w jsonb,t jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE c jsonb;p jsonb;h jsonb;m jsonb;
BEGIN
 c:=potok_nutrition.staging_breakfast_catalog_v33(revision);p:=potok_nutrition.staging_breakfast_payload_v33(revision);h:=potok_nutrition.staging_breakfast_heads_v33(revision);
 PERFORM 1 FROM potok_food_evidence.exact_heads_v2 q JOIN jsonb_array_elements(h) x ON q.canonical_food_id=(x->>'id')::uuid AND q.food_state=x->>'state' ORDER BY q.canonical_food_id,q.food_state FOR SHARE OF q;
 PERFORM 1 FROM potok_food_evidence.current_heads_v1 q JOIN jsonb_array_elements(h) x ON q.canonical_food_id=(x->>'id')::uuid AND q.food_state=x->>'state' AND q.target_kind='CANONICAL_REVIEWED_REVISION' ORDER BY q.canonical_food_id,q.food_state FOR SHARE OF q;
 IF potok_nutrition.staging_breakfast_heads_v33(revision) IS DISTINCT FROM h THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 SELECT manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 PERFORM potok_nutrition.staging_fact_week_preview_v25(c,p,m,h,w,t);
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_breakfast_verify_exact_v33(text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE potok_nutrition.staging_personal_goal_drafts_v5 DROP CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check, ADD CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check CHECK(catalog_digest IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d'));
CREATE OR REPLACE FUNCTION public.staging_personal_goal_read_v5() RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb:=potok_nutrition.staging_personal_goal_current_v5(actor);t jsonb:=cur->'target';saved jsonb;history jsonb;rev uuid;
BEGIN
 IF cur->>'status'='CONFIRMED' THEN
  rev:=(t#>>'{snapshot,goalRevision}')::uuid;
  SELECT draft INTO saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=rev ORDER BY version DESC LIMIT 1;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('goalRevision',goal_revision,'target',target,'version',version,'createdAt',created_at) ORDER BY created_at DESC),'[]'::jsonb) INTO history
 FROM (SELECT DISTINCT ON(goal_revision) goal_revision,target,version,created_at FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision IS DISTINCT FROM rev ORDER BY goal_revision,version DESC LIMIT 100) q;
 RETURN jsonb_build_object('contract','potok-staging-personal-goal-pilot-v5','catalogDigest','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','status',cur->>'status','target',t,'draft',saved,'history',history,'catalog',potok_nutrition.staging_breakfast_catalog_v33('7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d'));
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_goal_save_v5(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;saved jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 SELECT array(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(actor)->'blocked')) INTO blocked;
 IF cur->>'status'<>'CONFIRMED' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED';END IF;
 IF p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.target_digest IS DISTINCT FROM p_target_digest OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V5_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 IF p_catalog_digest IS DISTINCT FROM '7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,1,p_catalog_digest,p_week,saved);RETURN saved;
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_exclusion_save_v12(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); state jsonb; cur jsonb; t jsonb; prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;blocked text[]; saved jsonb; next_version int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_exclusion_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF coalesce(prior.version,0) IS DISTINCT FROM p_base_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF prior.version IS NOT NULL AND NOT potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN
  IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V12_DRAFT_EXISTS';END IF;
  RETURN prior.draft;
 END IF;
 next_version:=coalesce(prior.version,0)+1;
 IF p_catalog_digest IS DISTINCT FROM '7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,next_version,p_catalog_digest,p_week,saved);
 RETURN saved;
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_goal_swap_v5(p_goal_revision uuid,p_target_digest text,p_version int,p_day int,p_slot int,p_new_side text) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;catalog jsonb;plate jsonb;path text[];updated jsonb;saved jsonb;ix int;old_id text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 SELECT array(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(actor)->'blocked')) INTO blocked;
 IF cur->>'status'<>'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT IN (2,3) OR p_new_side IS NULL THEN RAISE EXCEPTION 'V5_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t THEN RAISE EXCEPTION 'V5_STALE_DRAFT';END IF;
 catalog:=potok_nutrition.staging_breakfast_catalog_v33(prior.catalog_digest);
 -- A newly excluded snack that never existed in the historical catalog must not block an unrelated legacy-side swap.
 SELECT ARRAY(SELECT x FROM unnest(blocked) x WHERE EXISTS(SELECT FROM jsonb_array_elements(catalog) r WHERE r->>'id'=x)) INTO blocked;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(prior.catalog_digest);
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) r WHERE r->>'id'=p_new_side AND r->>'role'='CARB_SIDE') THEN RAISE EXCEPTION 'V5_SWAP_SIDE';END IF;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];plate:=prior.week#>path;
 SELECT (e.ordinality-1)::int,e.value->>'id' INTO STRICT ix,old_id FROM jsonb_array_elements(plate) WITH ORDINALITY e(value,ordinality) JOIN jsonb_array_elements(catalog) r ON r->>'id'=e.value->>'id' WHERE r->>'role'='CARB_SIDE';
 IF old_id=p_new_side THEN RAISE EXCEPTION 'V5_SWAP_SIDE';END IF;
 updated:=jsonb_set(prior.week,path||ARRAY[ix::text,'id'],to_jsonb(p_new_side),false);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(updated,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',prior.version+1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(prior.catalog_digest,updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_shopping_facts_v6(catalog jsonb, manifest jsonb, sources jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r jsonb; e jsonb; i jsonb; a jsonb; s jsonb; ident text; kind text; result jsonb:='[]'; items jsonb; idx int; n numeric; st text; u text; nm text; source_count int;
BEGIN
 IF jsonb_array_length(catalog) NOT IN (99,104,110,116) OR jsonb_array_length(manifest->'entries')<>24 THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(catalog) LOOP
  items:='[]';idx:=0;
  IF r->>'referenceOnly'='false' THEN
   SELECT value INTO STRICT e FROM jsonb_array_elements(manifest->'entries') WHERE value->>'recipeRevisionId'=r->>'id';
   IF jsonb_array_length(e#>'{recipeSnapshot,ingredients}')<>jsonb_array_length(r->'ingredients') THEN RAISE EXCEPTION 'V6_OLD_COMPOSITION';END IF;
  ELSIF r->>'referenceOnly'<>'true' THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
  FOR a IN SELECT value FROM jsonb_array_elements(r->'ingredients') LOOP
   nm:=a->>'name'; st:=a->>'state';u:=a->>'unit';n:=(a->>'amount')::numeric;
   IF nm IS NULL OR st NOT IN ('raw','dry','frozen','cooked','as-sold') OR u NOT IN ('g','ml','piece') OR n<=0 OR n>100000 OR n<>round(n,3) THEN RAISE EXCEPTION 'V6_PORTION';END IF;
   IF r->>'referenceOnly'='false' THEN
    i:=e#>ARRAY['recipeSnapshot','ingredients',idx::text];
    IF i->>'displayNameSnapshot' IS DISTINCT FROM nm OR i->>'state' IS DISTINCT FROM st OR i#>>'{quantity,unit}' IS DISTINCT FROM u OR round((i#>>'{quantity,amount}')::numeric/(e#>>'{recipeSnapshot,baseYield,servings}')::numeric,3) IS DISTINCT FROM n THEN RAISE EXCEPTION 'V6_OLD_COMPOSITION'; END IF;
    IF i#>>'{identity,kind}'='canonical_food' THEN ident:='canonical:'||(i#>>'{identity,canonicalFoodId}');kind:='food';
    ELSIF i#>>'{identity,kind}'='approved_non_food' AND i#>>'{identity,componentDefinitionId}'='35ff5028-1446-4066-a3e1-80363b627a70' THEN ident:='water:35ff5028-1446-4066-a3e1-80363b627a70';kind:='water';
    ELSE RAISE EXCEPTION 'V6_IDENTITY';END IF;
   ELSE
    SELECT count(*) INTO source_count FROM jsonb_array_elements(sources->'linkedSources') WHERE value->>'key'=a->>'sourceKey';
    IF source_count=1 THEN
     SELECT value INTO STRICT s FROM jsonb_array_elements(sources->'linkedSources') WHERE value->>'key'=a->>'sourceKey';
     IF s->>'state' IS DISTINCT FROM st THEN RAISE EXCEPTION 'V6_SOURCE_STATE'; END IF;
     IF s->>'kind'='WATER' THEN ident:='water:'||(s->>'definitionId');kind:='water';
     ELSIF s->>'kind'='LINKED_CURRENT_SOURCE' THEN ident:='canonical:'||(s->>'foodId');kind:='food';ELSE RAISE EXCEPTION 'V6_SOURCE_KIND';END IF;
    ELSIF source_count=0 THEN
     SELECT value INTO STRICT s FROM jsonb_array_elements(sources->'newSources') WHERE value->>'key'=a->>'sourceKey';
     IF s#>>'{proposal,foodState}' IS DISTINCT FROM st OR s->>'stageOnly'<>'true' OR s->>'runtimePublishable'<>'false' THEN RAISE EXCEPTION 'V6_SOURCE_STATE';END IF;
     IF a->>'sourceKey' IN ('FDC2129273','RU_MGAU_2030_T1') THEN ident:='canonical:'||(s#>>'{proposal,canonicalFoodId}'); ELSE ident:='reference:'||(a->>'sourceKey');END IF;kind:='food';
    ELSE RAISE EXCEPTION 'V6_SOURCE_DUPLICATE';END IF;
   END IF;
   IF ident IS NULL OR ident !~ '^(canonical|water):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^reference:[0-9]{5}$' THEN RAISE EXCEPTION 'V6_IDENTITY'; END IF;
   items:=items||jsonb_build_array(jsonb_build_object('identity',ident,'name',nm,'kind',kind,'state',st,'unit',u,'milli',(n*1000)::bigint));idx:=idx+1;
  END LOOP;
  IF idx=0 THEN RAISE EXCEPTION 'V6_COMPOSITION';END IF;
  result:=result||jsonb_build_array(jsonb_build_object('id',r->>'id','ingredients',items));
 END LOOP;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_shopping_projection_v6(w jsonb,catalog jsonb,facts jsonb,from_day int,day_count int) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE lines jsonb; prep jsonb; cnt int;
BEGIN
 IF from_day NOT BETWEEN 1 AND 7 OR day_count NOT IN (1,2,3,7) OR from_day+day_count-1>7 OR from_day IS NULL OR day_count IS NULL OR jsonb_array_length(w)<>7 OR jsonb_array_length(catalog) NOT IN (99,104,110,116) OR jsonb_array_length(facts) IS DISTINCT FROM jsonb_array_length(catalog) THEN RAISE EXCEPTION 'V6_PERIOD';END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(facts)) IS DISTINCT FROM jsonb_array_length(catalog)::bigint OR EXISTS(SELECT FROM jsonb_array_elements(catalog) c WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(facts) f WHERE f->>'id'=c->>'id')) THEN RAISE EXCEPTION 'V28_SHOPPING_IDENTITIES';END IF;
 WITH occurrence AS (
  SELECT d.di::int AS day_no,m.mi::int AS slot_no,p.pi::int AS component_no,p.v->>'id' recipe,(p.v->>'twelfths')::int factor
  FROM jsonb_array_elements(w) WITH ORDINALITY d(v,di) CROSS JOIN LATERAL jsonb_array_elements(d.v) WITH ORDINALITY m(v,mi) CROSS JOIN LATERAL jsonb_array_elements(m.v) WITH ORDINALITY p(v,pi)
  WHERE d.di BETWEEN from_day AND from_day+day_count-1), exact AS (
  SELECT o.*,a.v->>'identity' ident,a.v->>'name' name,a.v->>'kind' kind,a.v->>'state' state,a.v->>'unit' unit,(a.v->>'milli')::bigint*o.factor amount12
  FROM occurrence o JOIN jsonb_array_elements(facts) f(v) ON f.v->>'id'=o.recipe CROSS JOIN LATERAL jsonb_array_elements(f.v->'ingredients') a(v)), grouped AS (
  SELECT ident,kind,state,unit,min(name COLLATE "C") name,sum(amount12)::bigint amount12,count(*) occurrence_count,array_agg(DISTINCT recipe COLLATE "C" ORDER BY recipe COLLATE "C") recipe_ids FROM exact GROUP BY ident,kind,state,unit)
 SELECT coalesce(jsonb_agg(jsonb_build_object('identity',ident,'kind',kind,'state',state,'unit',unit,'name',name,'amount12',amount12,'occurrences',occurrence_count,'recipeIds',to_jsonb(recipe_ids)) ORDER BY ident COLLATE "C",state COLLATE "C",unit COLLATE "C"),'[]') INTO lines FROM grouped;
 WITH RECURSIVE occurrence AS (
  SELECT d.di::int AS day_no,m.mi::int AS slot_no,p.pi::int AS component_no,p.v->>'id' recipe,(p.v->>'twelfths')::int factor
  FROM jsonb_array_elements(w) WITH ORDINALITY d(v,di) CROSS JOIN LATERAL jsonb_array_elements(d.v) WITH ORDINALITY m(v,mi) CROSS JOIN LATERAL jsonb_array_elements(m.v) WITH ORDINALITY p(v,pi)
  JOIN LATERAL jsonb_array_elements(catalog) c(v) ON c.v->>'id'=p.v->>'id' AND c.v->>'reusable'='true'
  WHERE d.di BETWEEN from_day AND from_day+day_count-1), starts AS (
  SELECT recipe,min(day_no) AS start_day FROM occurrence GROUP BY recipe
  UNION ALL SELECT g.recipe,n.start_day FROM starts g CROSS JOIN LATERAL (SELECT min(o.day_no) AS start_day FROM occurrence o WHERE o.recipe=g.recipe AND o.day_no>g.start_day+1) n WHERE n.start_day IS NOT NULL), candidates AS (
  SELECT o.recipe,g.start_day,min(c.v->>'name') name,sum(o.factor)::int portions12,jsonb_agg(jsonb_build_object('day',o.day_no,'slot',o.slot_no,'twelfths',o.factor) ORDER BY o.day_no,o.slot_no,o.component_no) occurrences
  FROM occurrence o JOIN starts g ON g.recipe=o.recipe AND o.day_no BETWEEN g.start_day AND g.start_day+1 JOIN jsonb_array_elements(catalog) c(v) ON c.v->>'id'=o.recipe GROUP BY o.recipe,g.start_day HAVING count(*)>=2)
 SELECT coalesce(jsonb_agg(jsonb_build_object('recipe',recipe,'startDay',start_day,'name',name,'portions12',portions12,'occurrences',occurrences) ORDER BY recipe COLLATE "C",start_day),'[]') INTO prep FROM candidates;
 SELECT count(*) INTO cnt FROM jsonb_array_elements(lines) v WHERE v->>'state'='cooked';
 RETURN jsonb_build_object('fromDay',from_day,'dayCount',day_count,'mealCount',day_count*4,'lines',lines,'prepCandidates',prep,'rawConversionRequired',cnt,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'claimsPreparedBatch',false,'purchaseListComplete',false,'rawQuantitiesComplete',cnt=0);
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_fact_record_v25(p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int,p_day int,p_slot int,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;heads jsonb;payload jsonb;manifest jsonb;plate jsonb;w jsonb;calculated jsonb;item jsonb;components jsonb:='[]';ids jsonb:='[]';totals jsonb:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';k text;
 start_day date;day_date date;zone text;meal text;prior potok_nutrition.staging_personal_fact_v25%ROWTYPE;op public.adaptive_nutrition_operations%ROWTYPE;req bytea;dig bytea;key text;v_event_id uuid:=gen_random_uuid();v_operation_id uuid:=gen_random_uuid();row_id uuid;seq bigint;pos int:=0;result jsonb;
BEGIN
 IF p_request IS NULL OR p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 THEN RAISE EXCEPTION 'V25_REQUEST';END IF;
 meal:=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot];
 key:='potok-stage-fact-v25:'||p_request::text;
 req:=convert_to(jsonb_build_object('contract','potok-staging-fact-v25','goal',p_goal,'targetDigest',p_digest,'version',p_version,'calendarRevision',p_calendar,'exclusionRevision',p_exclusion,'day',p_day,'slot',p_slot)::text,'UTF8');
 dig:=extensions.digest(req,'sha256');
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 -- Replay of the original request is deliberately read before mutable-plan checks.
 SELECT * INTO op FROM public.adaptive_nutrition_operations WHERE user_id=a AND idempotency_key=key;
 IF FOUND THEN
  IF op.canonical_request IS DISTINCT FROM req OR op.request_digest IS DISTINCT FROM dig OR op.action_type<>'FACT' OR op.contract_version<>'potok-staging-fact-v25' OR op.outcome<>'accepted' THEN RAISE EXCEPTION 'V25_IDEMPOTENCY_CONFLICT' USING ERRCODE='40001';END IF;
  RETURN op.result_references;
 END IF;
 c:=potok_nutrition.staging_fact_context_v25(a,p_goal,p_digest,p_version,p_calendar,p_exclusion);
 start_day:=(c#>>'{calendar,startDate}')::date;zone:=c#>>'{calendar,timeZone}';day_date:=start_day+p_day-1;
 IF day_date>potok_nutrition.staging_calendar_today_v17(zone) THEN RAISE EXCEPTION 'V25_FUTURE_MEAL';END IF;
 SELECT * INTO prior FROM potok_nutrition.staging_personal_fact_v25 WHERE account_id=a AND local_date=day_date AND meal_type=meal AND retraction_event_id IS NULL;
 IF FOUND THEN
  PERFORM potok_nutrition.staging_fact_verify_projection_v25(a,prior.event_id);
  result:=jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','ALREADY_RECORDED','date',day_date,'mealType',meal,'eventId',prior.event_id);
  INSERT INTO public.adaptive_nutrition_operations(user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,canonical_request,digest_version,request_digest,outcome,committed_at,result_references)
  VALUES(a,key,v_operation_id,NULL,'potok-staging-fact-v25','FACT',req,'potok-staging-fact-request-v25',dig,'accepted',statement_timestamp(),result);
  RETURN result;
 END IF;
 heads:=potok_nutrition.staging_breakfast_heads_v33(c#>>'{draft,catalogDigest}');
 -- Hold the authoritative current heads during projection, then recheck the full pin.
 PERFORM 1 FROM potok_food_evidence.exact_heads_v2 h JOIN jsonb_array_elements(heads) x
 ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state'
 ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 PERFORM 1 FROM potok_food_evidence.current_heads_v1 h JOIN jsonb_array_elements(heads) x
 ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' AND h.target_kind='CANONICAL_REVIEWED_REVISION'
 ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 heads:=potok_nutrition.staging_breakfast_heads_v33(c#>>'{draft,catalogDigest}');payload:=potok_nutrition.staging_breakfast_payload_v33(c#>>'{draft,catalogDigest}');
 SELECT manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 SELECT week INTO STRICT w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal AND version=p_version;
 PERFORM potok_nutrition.staging_fact_week_preview_v25(potok_nutrition.staging_breakfast_catalog_v33(c#>>'{draft,catalogDigest}'),payload,manifest,heads,w,c->'target');
 plate:=w#>ARRAY[(p_day-1)::text,(p_slot-1)::text];
 calculated:=potok_nutrition.staging_fact_plate_v25(potok_nutrition.staging_breakfast_catalog_v33(c#>>'{draft,catalogDigest}'),payload,manifest,heads,plate);
 components:=calculated->'components';totals:=calculated->'nutrition';
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-adaptive-v1:'||a::text,0));
 PERFORM potok_nutrition.staging_personal_goal_actor_v5();
 IF potok_nutrition.staging_breakfast_heads_v33(c#>>'{draft,catalogDigest}') IS DISTINCT FROM heads THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 INSERT INTO public.adaptive_nutrition_operations(user_id,idempotency_key,operation_id,selection_id,contract_version,action_type,canonical_request,digest_version,request_digest,outcome)
 VALUES(a,key,v_operation_id,NULL,'potok-staging-fact-v25','FACT',req,'potok-staging-fact-request-v25',dig,'in_progress');
 SELECT coalesce(max(e.event_sequence),0)+1 INTO seq FROM public.adaptive_nutrition_events e WHERE e.user_id=a;
 INSERT INTO public.adaptive_nutrition_events(user_id,selection_id,event_id,operation_id,stream_id,event_sequence,event_index,kind,local_date,slot_id,source_plan_revision,source_goal_revision,snapshot,component_manifest,supersedes_event_id)
 VALUES(a,NULL,v_event_id,v_operation_id,v_event_id,seq,0,'FACT',day_date,NULL,NULL,NULL,jsonb_build_object('contract','potok-staging-fact-v25','goalRevision',p_goal,'version',p_version,'calendarRevision',p_calendar,'day',p_day,'mealType',meal,'timeZone',zone,'nutrition',totals,'sourceHeadPin',CASE WHEN c#>>'{draft,catalogDigest}'='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e' THEN '49f3c1494f63347cc9b99cbc45c9edd421b739c9bcedd6cddc1545d1a3f076cd' WHEN c#>>'{draft,catalogDigest}'='c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f' THEN '9f221859213a83997a5f7ee91bc7f3b7aaf2f54af037586e46f4ba1a63bfc159' ELSE '1e4181ddde74cb204b96adbf15dbc1c64530a3bd407482d565e781bad31f7d4e' END,'referenceOnly',true),components,NULL);
 FOR item IN SELECT value FROM jsonb_array_elements(components) LOOP
  pos:=pos+1;
  INSERT INTO public.food_diary_entries(user_id,date,meal_type,product_name,canonical_food_id,weight,protein,fat,carbs,calories,fiber,base_unit,display_unit,display_amount,idempotency_key,nutrition_event_id,nutrition_component_id)
  VALUES(a,day_date,meal,item->>'name',(item->>'canonicalFoodId')::uuid,(item->>'weightGrams')::numeric,
  round((item#>>'{nutrition,protein}')::numeric,2),round((item#>>'{nutrition,fat}')::numeric,2),round((item#>>'{nutrition,carbs}')::numeric,2),round((item#>>'{nutrition,calories}')::numeric,2),round((item#>>'{nutrition,fiber}')::numeric,2),
  CASE WHEN item->>'kind'='recipe' THEN 'порция' ELSE 'г' END,CASE WHEN item->>'kind'='recipe' THEN 'порция' ELSE 'г' END,
  CASE WHEN item->>'kind'='recipe' THEN 1 ELSE (item->>'weightGrams')::numeric END,key||':'||pos,v_event_id,pos::text)
  RETURNING id INTO row_id;
  ids:=ids||jsonb_build_array(row_id);
 END LOOP;
 INSERT INTO potok_nutrition.staging_personal_fact_v25(account_id,event_id,goal_revision,version,calendar_revision,day_index,slot_index,start_day,time_zone,local_date,meal_type)
 VALUES(a,v_event_id,p_goal,p_version,p_calendar,p_day,p_slot,start_day,zone,day_date,meal);
 result:=jsonb_build_object('contract','potok-staging-fact-receipt-v25','status','RECORDED','date',day_date,'mealType',meal,'eventId',v_event_id,'entryIds',ids,'nutrition',totals);
 UPDATE public.adaptive_nutrition_operations SET outcome='accepted',committed_at=statement_timestamp(),result_references=result WHERE user_id=a AND idempotency_key=key;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_shopping_read_v6(p_goal_revision uuid,p_version int,p_from_day int,p_day_count int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();saved potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;m jsonb;s jsonb;facts jsonb;
BEGIN
 SELECT * INTO STRICT saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision AND version=p_version;
 IF potok_nutrition.staging_period_head_v32(actor,p_goal_revision,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V6_STALE_PLAN';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33(saved.catalog_digest);
 SELECT a.manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 a ON a.manifest_revision=h.current_manifest_revision WHERE a.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(a.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND a.publication_state='PUBLISHED';
 SELECT payload INTO STRICT s FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 PERFORM potok_nutrition.staging_personal_goal_validate_v5(saved.week,c,saved.target#>>'{snapshot,goal}',CASE WHEN saved.target#>>'{snapshot,goal}'='cut' THEN ARRAY[]::text[] ELSE ARRAY['REFERENCE_SINGLE_WALNUT_30G'] END,potok_nutrition.staging_personal_goal_values_v5(saved.target));
 IF saved.catalog_digest IN ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d') THEN PERFORM potok_nutrition.staging_breakfast_heads_v33(saved.catalog_digest); s:=potok_nutrition.staging_breakfast_payload_v33(saved.catalog_digest);END IF;
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_fact_status_v25(p_goal uuid,p_digest text,p_version int,p_calendar int,p_exclusion int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();c jsonb;v_start_day date;items jsonb;source_ready boolean:=true;preview jsonb;h jsonb;p jsonb;m jsonb;w jsonb;
BEGIN
 c:=potok_nutrition.staging_fact_context_v25(a,p_goal,p_digest,p_version,p_calendar,p_exclusion);
 v_start_day:=(c#>>'{calendar,startDate}')::date;
 PERFORM potok_nutrition.staging_fact_verify_projection_v25(a,f.event_id) FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 BEGIN
  h:=potok_nutrition.staging_breakfast_heads_v33(c#>>'{draft,catalogDigest}');p:=potok_nutrition.staging_breakfast_payload_v33(c#>>'{draft,catalogDigest}');
  SELECT manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
  SELECT week INTO STRICT w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal AND version=p_version;
  preview:=potok_nutrition.staging_fact_week_preview_v25(potok_nutrition.staging_breakfast_catalog_v33(c#>>'{draft,catalogDigest}'),p,m,h,w,c->'target');
 EXCEPTION WHEN OTHERS THEN source_ready:=false;preview:=NULL;END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('date',f.local_date,'mealType',f.meal_type,'eventId',f.event_id,'sameGoal',f.goal_revision=p_goal) ORDER BY f.local_date,f.slot_index),'[]') INTO items
 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date BETWEEN v_start_day AND v_start_day+6 AND f.retraction_event_id IS NULL;
 RETURN jsonb_build_object('contract','potok-staging-fact-status-v25','goalRevision',p_goal,'version',p_version,'calendarRevision',p_calendar,'sourceReady',source_ready,
 'today',c#>>'{calendar,today}','dateLocked',EXISTS(SELECT 1 FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.goal_revision=p_goal AND potok_nutrition.staging_period_first_v32(a,p_goal,f.version)=potok_nutrition.staging_period_first_v32(a,p_goal,p_version)),'recorded',items,'preview',preview);
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_next_week_v32(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int,p_calendar_revision int,p_start_date date,p_time_zone text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;b jsonb;
 catalog jsonb;validated jsonb;heads jsonb;payload jsonb;manifest jsonb;v int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int THEN RAISE EXCEPTION 'V32_STALE_TARGET';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_base_version OR prior.target IS DISTINCT FROM t THEN RAISE EXCEPTION 'V32_STALE_PERIOD' USING ERRCODE='40001';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_base_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR b->>'timeZone' IS DISTINCT FROM p_time_zone THEN RAISE EXCEPTION 'V32_STALE_CALENDAR';END IF;
 PERFORM potok_nutrition.staging_calendar_validate_start_v17(p_start_date,p_time_zone);
 IF p_start_date<>greatest((b->>'startDate')::date+7,potok_nutrition.staging_calendar_today_v17(p_time_zone)) THEN RAISE EXCEPTION 'V32_NEXT_START';END IF;
 -- Different portions or reordering alone do not qualify as a new menu.
 IF p_week IS NULL OR p_week=prior.week OR
 (SELECT jsonb_agg(sig ORDER BY sig) FROM (SELECT (SELECT jsonb_agg(p->>'id' ORDER BY p->>'id') FROM jsonb_array_elements(m) p) sig FROM jsonb_array_elements(prior.week) d CROSS JOIN LATERAL jsonb_array_elements(d) m) x)
 IS NOT DISTINCT FROM
 (SELECT jsonb_agg(sig ORDER BY sig) FROM (SELECT (SELECT jsonb_agg(p->>'id' ORDER BY p->>'id') FROM jsonb_array_elements(m) p) sig FROM jsonb_array_elements(p_week) d CROSS JOIN LATERAL jsonb_array_elements(d) m) x)
 THEN RAISE EXCEPTION 'V32_IDENTICAL_MENU';END IF;
 IF p_catalog_digest IS DISTINCT FROM (public.staging_personal_goal_read_v5()->>'catalogDigest') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 SELECT array(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 catalog:=potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest);
 heads:=potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);payload:=potok_nutrition.staging_breakfast_payload_v33(p_catalog_digest);
 PERFORM 1 FROM potok_food_evidence.exact_heads_v2 h JOIN jsonb_array_elements(heads) x ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 PERFORM 1 FROM potok_food_evidence.current_heads_v1 h JOIN jsonb_array_elements(heads) x ON h.canonical_food_id=(x->>'id')::uuid AND h.food_state=x->>'state' AND h.target_kind='CANONICAL_REVIEWED_REVISION' ORDER BY h.canonical_food_id,h.food_state FOR SHARE OF h;
 IF potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest) IS DISTINCT FROM heads THEN RAISE EXCEPTION 'V25_SOURCE_REVIEW_CHANGED';END IF;
 validated:=potok_nutrition.staging_personal_goal_validate_v5(p_week,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t));
 SELECT manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 PERFORM potok_nutrition.staging_fact_week_preview_v25(catalog,payload,manifest,heads,p_week,t);
 v:=prior.version+1;
 validated:=validated||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 -- Deferred FK and transaction ensure the marker and draft are inseparable.
 INSERT INTO potok_nutrition.staging_personal_periods_v32(account_id,goal_revision,first_version) VALUES(a,p_goal_revision,v);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,p_catalog_digest,p_week,validated);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,p_start_date,p_time_zone);
 RETURN jsonb_build_object('draft',validated,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_exclusion_mapping_v12() RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT $map${"avocado":["2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","D34"],"egg":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","B14","D18","D27","D34","H6","OLD022","OLD024","OLD025","OLD122","P03","Q1","Q11","Q2","Q4","S09","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"chicken":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","827dbbbf-980e-435d-803a-fec2378fac35","D13","D26","OLD044","OLD070","OLD083","P01","P03","P16","Q6","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"turkey":["225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","6ad719f0-be77-5501-b22b-0be3bcfd1a02","D21","D35","OLD045","OLD066","Q10","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"beef":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","53da7aa9-a31c-5e7c-b618-bc671550f7ff","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","OLD043","P02","P14","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"fish":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D22","D23","D24","D25","D36","OLD056","OLD076","P20","d004887e-5563-5868-9506-0da017962464"],"cod":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D23","OLD076","d004887e-5563-5868-9506-0da017962464"],"herring":["D25"],"mackerel":["D24","P20"],"pollock":["D22"],"tuna":["OLD056"],"pink_salmon":["D36"],"dairy":["B14","B20","G09","G13","OLD013","OLD015","OLD016","OLD017","OLD019","OLD020","OLD042","Q11","Q3","Q4","Q5","Q7","Q8","Q9"],"milk":["B14","B20","OLD013","OLD015","OLD016","OLD017","OLD019","OLD042"],"butter":["B14","G09","G13","OLD017","OLD019","OLD020"],"nuts":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"almond":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"walnut":["B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G"],"flax":["B06"],"buckwheat":["D01","D29","G09","OLD017","OLD040","OLD045","OLD066","OLD083","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"oats":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B17","B20","D02","D30","H4","H6","OLD013","OLD015","OLD016","Q1","Q4","Q7","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"rice":["D03","H1","OLD044","d004887e-5563-5868-9506-0da017962464"],"bulgur":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","H3"],"barley":["225e698e-5029-5b09-b977-cfd8ec4f9335","53da7aa9-a31c-5e7c-b618-bc671550f7ff","D05","G04","G07","H5","OLD020"],"millet":["D28","D32","H2","OLD019","OLD042"],"pasta":["OLD056"],"wheat":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","G15","H3","OLD056","OLD083","P01","P02","P16","Q10"],"flour":["P01","P02"],"breadcrumbs":["OLD083"],"chickpeas":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3"],"lentils":["9a15ba0f-d03a-5a1a-a60f-eb837adc85bb"],"beans":["D09","G13"],"potato":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D06","G05","OLD043","OLD066","OLD070","OLD076"],"carrot":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","5776339f-7b1b-5df6-bb97-76624be939ac","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","D11","G04","G07","G10","G11","G17","OLD045","OLD066","OLD076","P01","P14","Q2","S03","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"tomato":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","G03","G07","G10","G13","G17","OLD022","OLD056","P01","P02","P16","Q6","S02","S09","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"cucumber":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","OLD122","Q10","Q11","Q6","S02","S03"],"onion":["53da7aa9-a31c-5e7c-b618-bc671550f7ff","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G04","G07","G10","G13","G17","OLD040","OLD043","OLD045","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"garlic":["D13","G03","G05","G07","G11","G13","G15","G16","G17","P14","P16","S09"],"mushrooms":["225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","OLD025","OLD040","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"cabbage":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","G10","G17","S02","S03"],"broccoli":["8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D07","G15","OLD024","Q2","d004887e-5563-5868-9506-0da017962464"],"cauliflower":["D08","G16"],"brussels":["D10"],"zucchini":["827dbbbf-980e-435d-803a-fec2378fac35","D12","OLD076","S09","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"eggplant":["G04","G17"],"beet":["G14","OLD070"],"pumpkin":["D28","H1","H3","OLD016","OLD019"],"sweet_pepper":["34bd3772-0428-5690-998d-36b4a9cd53e3","G03"],"apple":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","D30","H1","H2","H3","H4","H5","OLD013","OLD020","Q5","S03","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"pear":["448e0ba3-30ab-53ee-b288-99e699d8e23f","OLD015","OLD042"],"banana":["B06","B17","B20","D29","D31","H2","H4","H6","Q7"],"lemon":["G15","P20","S02"],"honey":["B20","G14","H6","P16","S03"],"olive_oil":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","5776339f-7b1b-5df6-bb97-76624be939ac","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","6ad719f0-be77-5501-b22b-0be3bcfd1a02","827dbbbf-980e-435d-803a-fec2378fac35","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G15","OLD022","OLD024","OLD025","OLD040","OLD043","OLD044","OLD045","OLD056","OLD066","OLD070","OLD076","OLD083","S02","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","a99a71af-9857-5c43-ab95-ea916b2d2ade","d004887e-5563-5868-9506-0da017962464","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"sunflower_oil":["G03","G04","G05","G07","G10","G11","G13","G14","G16","G17","P01","P02","P14","P16","S03","S09"],"salt":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","B14","B17","G03","G04","G05","G07","G09","G10","G11","G13","G14","G16","G17","H1","H2","H3","H4","H5","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","Q1","Q2","Q7","S02","S03","S09","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","d004887e-5563-5868-9506-0da017962464"],"basil":["G03","G09"],"cinnamon":["D29","H2","H3","H5","H6","OLD013","OLD015","OLD016","OLD020"],"curry":["G16"],"oregano":["G03","G11","G16"],"black_pepper":["D21","D22","D23","D24","D25","D26","D35","D36","G07","G10","G13","G14","G16","G17","P01","P02","P03","P14"],"dill":["G13","S02","S03"],"mustard":["G14","G16"],"vinegar":["G14","S03"],"thyme":["G14"],"vanilla":["B17","B20"],"rosemary":["P20"],"parsley":["G03","G05","G10","G17","S09"],"soy_sauce":["G15","P16"],"rye":["Q11","Q6"],"crispbread":["Q11","Q6"],"leaf_lettuce":["Q6"],"yogurt":["Q7"],"wholegrain_bread":["Q10"],"curd":["Q3","Q4","Q5","Q8"],"kefir":["Q9"],"cream_cheese":["Q11"],"strawberry":["Q3","Q8","Q9"]}$map$::jsonb $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_exclusion_blocked_v12(keys text[]) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE mapping jsonb:=potok_nutrition.staging_exclusion_mapping_v12(); result text[];
BEGIN
 IF keys IS NULL OR cardinality(keys)>78 OR array_position(keys,NULL) IS NOT NULL OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys) OR EXISTS(SELECT FROM unnest(keys) k WHERE NOT(mapping?k)) THEN RAISE EXCEPTION 'V12_EXCLUSIONS'; END IF;
 SELECT coalesce(array_agg(DISTINCT id COLLATE "C" ORDER BY id COLLATE "C"),ARRAY[]::text[]) INTO result FROM unnest(keys) k CROSS JOIN LATERAL jsonb_array_elements_text(mapping->k) id;
 RETURN result;
END $$;
COMMIT;
