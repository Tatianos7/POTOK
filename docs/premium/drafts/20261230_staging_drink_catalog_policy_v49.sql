-- STAGING ONLY: V49 drink policy and exact catalogue extension. No old plan or diary rewrites.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v46 WHERE revision='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797')
 OR EXISTS(SELECT FROM (VALUES
 ('potok_nutrition','staging_menu_pref_current_v36','a uuid','4f22b00bd27ca0a03393589380c94dbf'),
 ('potok_nutrition','staging_personal_goal_validate_v5','w jsonb, catalog jsonb, goal text, unavailable text[], confirmed_target numeric[]','e79adbe929e9b8c6cef50b16f8f47635'),
 ('potok_nutrition','staging_portion_choices_v47','r jsonb, catalog_size integer','2e4d6b91cdca602cf18e8d6d5775af43'),
 ('potok_nutrition','staging_shopping_facts_v6','catalog jsonb, manifest jsonb, sources jsonb','de2eb8ce8ffa37564b387637a560760e'),
 ('potok_nutrition','staging_shopping_projection_v6','w jsonb, catalog jsonb, facts jsonb, from_day integer, day_count integer','908de1af505c73e0879db2dd92df1e1b'),
 ('public','staging_menu_preferences_set_v48','p_revision integer, p_exclude_soup boolean, p_exclude_smoothie boolean, p_breakfast_drink_ids text[]','cc09a0a3527c3f6b378a5c5c08585724'),
 ('public','staging_menu_replace_v46','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','ffd4cd0f7cc671931e77b2c0b68c36eb'),
 ('public','staging_personal_exclusion_save_v12','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer','02064b37201ceedabbb5a66c19d3d6a4'),
 ('public','staging_personal_goal_read_v5','','174c47fdcfb39fd7fc36905d4d933b9e'),
 ('public','staging_personal_goal_save_v5','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb','f210b7822ab301e2947b24fc01362aff'),
 ('public','staging_personal_shopping_read_v6','p_goal_revision uuid, p_version integer, p_from_day integer, p_day_count integer','4cb10c81cbc2333fcef78d3612480cd7'),
 ('potok_nutrition','staging_breakfast_catalog_v33','revision text','c8ed744270a03095db254ce783e30dc1'),
 ('potok_nutrition','staging_breakfast_heads_v33','revision text','900b667c032c1b55ef8ae78266b99657'),
 ('potok_nutrition','staging_breakfast_payload_v33','revision text','96501b829306d1ef71b75e45adbc9f4e'),
 ('potok_nutrition','staging_exclusion_mapping_v12','','bac4da4ef5e6ac9a5a2d1ccfe607c907'),
 ('public','staging_menu_preferences_set_v36','p_revision integer, p_exclude_soup boolean, p_exclude_smoothie boolean, p_breakfast_drink_id text','d7e59c7487a517042de8520f11886d59')
 ) v(ns,n,args,h) WHERE NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=v.ns AND p.proname=v.n AND pg_get_function_identity_arguments(p.oid)=v.args AND md5(p.prosrc)=v.h))
 THEN RAISE EXCEPTION 'V49_WRONG_BASE';END IF;
END $$;

CREATE FUNCTION potok_nutrition.staging_drink_heads_v49() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE p jsonb;h jsonb;
BEGIN
 p:=potok_nutrition.staging_source_review_payload_v60();
 IF potok_food_evidence.digest_v1('potok-staging-source-review-v60',p)<>'6789719a19abd0a283fcc4aa99e015bdf9054a296c60b61dec2c8a604d66bede' OR (potok_nutrition.staging_source_review_status_v60(p)->>'nutrition')::int<>7 THEN RAISE EXCEPTION 'V49_SOURCE_REVIEW_REQUIRED';END IF;
 WITH ids AS (SELECT s,(s#>>'{proposal,canonicalFoodId}')::uuid id,s#>>'{proposal,foodState}' state FROM jsonb_array_elements(p->'newSources') s)
 SELECT jsonb_agg(jsonb_build_object('id',i.id,'state',i.state,'revision',e.revision_id,'digest',e.digest,'sourceDigest',e.source_digest,'canonicalRevision',c.revision_id,'canonicalDigest',c.digest,'per100',e.snapshot#>'{sourceProposal,numericInput,mappedDecimalText}') ORDER BY i.id,i.state)
 INTO h FROM ids i JOIN potok_food_evidence.exact_heads_v2 q ON q.canonical_food_id=i.id AND q.food_state=i.state
 JOIN potok_food_evidence.exact_revisions_v2 e ON e.revision_id=q.revision_id AND e.digest=q.digest
 JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=i.id AND c.food_state=i.state AND c.target_kind='CANONICAL_REVIEWED_REVISION'
 JOIN potok_food_evidence.exact_sources_v2 x ON x.digest=e.source_digest AND x.canonical_revision_id=c.revision_id AND x.canonical_revision_digest=c.digest
 WHERE x.proposal->'numericInput'=i.s->'numericInput' AND x.proposal->'retainedSource'=i.s->'nutritionRetainedSource'
 AND potok_food_evidence.invalidated_v1('CANONICAL_REVIEWED_REVISION',c.revision_id) IS NULL
 AND NOT EXISTS(SELECT FROM potok_food_evidence.exact_events_v2 z WHERE z.kind='INVALIDATION' AND z.target_revision_id=e.revision_id);
 IF jsonb_array_length(h) IS DISTINCT FROM 7 THEN RAISE EXCEPTION 'V49_HEADS';END IF;
 RETURN h;
END $fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_drink_heads_v49() FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE potok_nutrition.staging_menu_catalog_cache_v49(
 revision text PRIMARY KEY CHECK(revision='63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d'),
 catalog jsonb NOT NULL CHECK(jsonb_typeof(catalog)='array' AND jsonb_array_length(catalog)=205),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 new_heads jsonb NOT NULL CHECK(jsonb_typeof(new_heads)='array' AND jsonb_array_length(new_heads)=7),
 created_at timestamptz NOT NULL DEFAULT statement_timestamp());
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v49 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v49 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_menu_catalog_cache_v49 FROM PUBLIC,anon,authenticated,service_role;
DO $build$
DECLARE delta jsonb:=$data${"catalog":[{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v49_cocoa_water","expensive":false,"id":"V49_COCOA_WATER","ingredients":[{"amount":"250.000","name":"Вода","sourceKey":"14411","state":"as-sold","unit":"g"},{"amount":"7.000","name":"Какао-порошок несладкий, сухой","sourceKey":"19165","state":"dry","unit":"g"}],"method":"Разведите какао в небольшой части тёплой жидкости, влейте оставшуюся, прогрейте, помешивая. Без сахара.","name":"Какао на воде без сахара","nutrition":{"calories":"15.960","carbs":"1.463","fat":"0.959","fiber":"2.590","protein":"1.372"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_cocoa_water","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v49_decaf","expensive":false,"id":"V49_DECAF","ingredients":[{"amount":"250.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked","unit":"g"}],"method":"Заварите декофеинизированный кофе и отвесьте готовый напиток без добавок.","name":"Кофе декофеинизированный без молока и сахара","nutrition":{"calories":"0.000","carbs":"0.000","fat":"0.000","fiber":"0.000","protein":"0.250"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_decaf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_decaf_milk","expensive":false,"id":"V49_DECAF_MILK","ingredients":[{"amount":"220.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked","unit":"g"},{"amount":"30.000","name":"Молоко питьевое 2% без добавленных витаминов A и D","sourceKey":"01174","state":"as-sold","unit":"g"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе декофеинизированный с молоком 2% без сахара","nutrition":{"calories":"15.000","carbs":"1.440","fat":"0.594","fiber":"0.000","protein":"1.210"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_decaf_milk","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v49_chamomile","expensive":false,"id":"V49_CHAMOMILE","ingredients":[{"amount":"250.000","name":"Чай ромашковый заваренный на воде, без добавок","sourceKey":"FDC174156","state":"cooked","unit":"g"}],"method":"Заварите ромашку, процедите настой и отвесьте 250 г готового несладкого напитка.","name":"Ромашковый чай без сахара","nutrition":{"calories":"2.500","carbs":"0.500","fat":"0.000","fiber":"0.000","protein":"0.000"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_chamomile","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_ryazhenka","expensive":false,"id":"V49_RYAZHENKA","ingredients":[{"amount":"200.000","name":"Ряженка 3,33% (справочный образец Lifeway)","sourceKey":"FDC2473905","state":"as-sold","unit":"g"}],"method":"Отвесьте 200 г ряженки без вкусовых наполнителей.","name":"Ряженка натуральная 3,33%","nutrition":{"calories":"124.000","carbs":"10.000","fat":"6.660","fiber":"0.000","protein":"6.660"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_ryazhenka","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_yogurt","expensive":false,"id":"V49_YOGURT","ingredients":[{"amount":"200.000","name":"Йогурт питьевой натуральный 4,66%, без добавленного сахара (справочный образец Maple Hill)","sourceKey":"FDC2441892","state":"as-sold","unit":"g"}],"method":"Отвесьте 200 г питьевого йогурта, без сахара и наполнителей.","name":"Йогурт питьевой натуральный без сахара и наполнителей","nutrition":{"calories":"148.000","carbs":"9.320","fat":"9.320","fiber":"0.000","protein":"7.680"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_yogurt","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_tea_lf","expensive":false,"id":"V49_TEA_LF","ingredients":[{"amount":"220.000","name":"Чай чёрный заваренный на воде, без добавок","sourceKey":"14355","state":"cooked","unit":"g"},{"amount":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold","unit":"g"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Чай с безлактозным молоком 2% без сахара","nutrition":{"calories":"17.200","carbs":"2.130","fat":"0.570","fiber":"0.000","protein":"1.008"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_tea_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_coffee_lf","expensive":false,"id":"V49_COFFEE_LF","ingredients":[{"amount":"220.000","name":"Кофе чёрный заваренный на воде, без добавок","sourceKey":"14209","state":"cooked","unit":"g"},{"amount":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold","unit":"g"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе с безлактозным молоком 2% без сахара","nutrition":{"calories":"17.200","carbs":"1.470","fat":"0.614","fiber":"0.000","protein":"1.272"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_coffee_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_decaf_lf","expensive":false,"id":"V49_DECAF_LF","ingredients":[{"amount":"220.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked","unit":"g"},{"amount":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold","unit":"g"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе декофеинизированный с безлактозным молоком без сахара","nutrition":{"calories":"15.000","carbs":"1.470","fat":"0.570","fiber":"0.000","protein":"1.228"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_decaf_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_cocoa_lf","expensive":false,"id":"V49_COCOA_LF","ingredients":[{"amount":"250.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold","unit":"g"},{"amount":"7.000","name":"Какао-порошок несладкий, сухой","sourceKey":"19165","state":"dry","unit":"g"}],"method":"Разведите какао в небольшой части тёплой жидкости, влейте оставшуюся, прогрейте, помешивая. Без сахара.","name":"Какао с безлактозным молоком 2% без сахара","nutrition":{"calories":"140.960","carbs":"13.713","fat":"5.709","fiber":"2.590","protein":"9.772"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_cocoa_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_kefir_lf","expensive":false,"id":"V49_KEFIR_LF","ingredients":[{"amount":"200.000","name":"Кефир натуральный 2,5%, безлактозный (справочный образец Fineli 3858)","sourceKey":"FINELI3858","state":"as-sold","unit":"g"}],"method":"Отвесьте 200 г натурального кефира без вкусовых добавок.","name":"Кефир натуральный безлактозный 2,5%","nutrition":{"calories":"114.000","carbs":"9.000","fat":"5.000","fiber":"0.000","protein":"7.820"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_kefir_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_ryazhenka_lf","expensive":false,"id":"V49_RYAZHENKA_LF","ingredients":[{"amount":"200.000","name":"Ряженка безлактозная 2,5% (справочный образец ВкусВилл Маданир)","sourceKey":"RU_LF_RYAZHENKA","state":"as-sold","unit":"g"}],"method":"Отвесьте 200 г безлактозной ряженки без вкусовых добавок.","name":"Ряженка безлактозная натуральная 2,5%","nutrition":{"calories":"109.000","carbs":"10.000","fat":"5.000","fiber":"0.000","protein":"6.000"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_ryazhenka_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v49_yogurt_lf","expensive":false,"id":"V49_YOGURT_LF","ingredients":[{"amount":"200.000","name":"Йогурт питьевой безлактозный натуральный 1,5% (справочный образец ВкусВилл Пенза)","sourceKey":"RU_LF_YOGURT","state":"as-sold","unit":"g"}],"method":"Отвесьте 200 г натурального безлактозного питьевого йогурта.","name":"Йогурт питьевой безлактозный 1,5% без сахара и наполнителей","nutrition":{"calories":"95.800","carbs":"10.400","fat":"3.000","fiber":"0.000","protein":"6.800"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v49_yogurt_lf","reusable":true,"role":"BEVERAGE","snackEligible":false,"specialty":false}],"recipes":[{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_COCOA_WATER","companionRequired":false,"cutEligible":true,"dishKind":null,"dominantFamily":"v49_cocoa_water","id":"V49_COCOA_WATER","ingredients":[{"grams":"250.000","name":"Вода","sourceKey":"14411","state":"as-sold"},{"grams":"7.000","name":"Какао-порошок несладкий, сухой","sourceKey":"19165","state":"dry"}],"method":"Разведите какао в небольшой части тёплой жидкости, влейте оставшуюся, прогрейте, помешивая. Без сахара.","name":"Какао на воде без сахара","notes":"Адаптация без сахара; 250 г воды и 7 г порошка на порцию, не пересчитывать ложки в граммы.","nutrition":{"calories":"15.960","carbs":"1.463","fat":"0.959","fiber":"2.590","protein":"1.372"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_cocoa_water","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://povar.ru/recipes/kakao_na_vode-91532.html","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_DECAF","companionRequired":false,"cutEligible":true,"dishKind":null,"dominantFamily":"v49_decaf","id":"V49_DECAF","ingredients":[{"grams":"250.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked"}],"method":"Заварите декофеинизированный кофе и отвесьте готовый напиток без добавок.","name":"Кофе декофеинизированный без молока и сахара","notes":"Готовый вес 250 г; в декофеинизированном кофе остаётся небольшое количество кофеина.","nutrition":{"calories":"0.000","carbs":"0.000","fat":"0.000","fiber":"0.000","protein":"0.250"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_decaf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/171889/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_DECAF_MILK","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_decaf_milk","id":"V49_DECAF_MILK","ingredients":[{"grams":"220.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked"},{"grams":"30.000","name":"Молоко питьевое 2% без добавленных витаминов A и D","sourceKey":"01174","state":"as-sold"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе декофеинизированный с молоком 2% без сахара","notes":"Адаптация: 220 г заваренного декофеинизированного кофе и 30 г молока; возможны следы кофеина.","nutrition":{"calories":"15.000","carbs":"1.440","fat":"0.594","fiber":"0.000","protein":"1.210"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_decaf_milk","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/171889/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_CHAMOMILE","companionRequired":false,"cutEligible":true,"dishKind":null,"dominantFamily":"v49_chamomile","id":"V49_CHAMOMILE","ingredients":[{"grams":"250.000","name":"Чай ромашковый заваренный на воде, без добавок","sourceKey":"FDC174156","state":"cooked"}],"method":"Заварите ромашку, процедите настой и отвесьте 250 г готового несладкого напитка.","name":"Ромашковый чай без сахара","notes":"250 г заваренного чая; сухая ромашка не приравнивается к готовому настою.","nutrition":{"calories":"2.500","carbs":"0.500","fat":"0.000","fiber":"0.000","protein":"0.000"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_chamomile","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/174156/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_RYAZHENKA","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_ryazhenka","id":"V49_RYAZHENKA","ingredients":[{"grams":"200.000","name":"Ряженка 3,33% (справочный образец Lifeway)","sourceKey":"FDC2473905","state":"as-sold"}],"method":"Отвесьте 200 г ряженки без вкусовых наполнителей.","name":"Ряженка натуральная 3,33%","notes":"Справочный образец Lifeway, содержит пектин; не приравнивать к произвольной марке или 200 мл.","nutrition":{"calories":"124.000","carbs":"10.000","fat":"6.660","fiber":"0.000","protein":"6.660"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_ryazhenka","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/2473905/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_YOGURT","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_yogurt","id":"V49_YOGURT","ingredients":[{"grams":"200.000","name":"Йогурт питьевой натуральный 4,66%, без добавленного сахара (справочный образец Maple Hill)","sourceKey":"FDC2441892","state":"as-sold"}],"method":"Отвесьте 200 г питьевого йогурта, без сахара и наполнителей.","name":"Йогурт питьевой натуральный без сахара и наполнителей","notes":"Проверенный образец Maple Hill: цельное молоко и культуры, жирность 4,66%; естественные молочные сахара.","nutrition":{"calories":"148.000","carbs":"9.320","fat":"9.320","fiber":"0.000","protein":"7.680"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_yogurt","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/2441892/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_TEA_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_tea_lf","id":"V49_TEA_LF","ingredients":[{"grams":"220.000","name":"Чай чёрный заваренный на воде, без добавок","sourceKey":"14355","state":"cooked"},{"grams":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Чай с безлактозным молоком 2% без сахара","notes":"Адаптация обычного чая с молоком на точный безлактозный образец FNDDS.","nutrition":{"calories":"17.200","carbs":"2.130","fat":"0.570","fiber":"0.000","protein":"1.008"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_tea_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/2705391/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_COFFEE_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_coffee_lf","id":"V49_COFFEE_LF","ingredients":[{"grams":"220.000","name":"Кофе чёрный заваренный на воде, без добавок","sourceKey":"14209","state":"cooked"},{"grams":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе с безлактозным молоком 2% без сахара","notes":"Адаптация обычного кофе с молоком на точный безлактозный образец FNDDS.","nutrition":{"calories":"17.200","carbs":"1.470","fat":"0.614","fiber":"0.000","protein":"1.272"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_coffee_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/2705391/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_DECAF_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_decaf_lf","id":"V49_DECAF_LF","ingredients":[{"grams":"220.000","name":"Кофе декофеинизированный на воде, без добавок","sourceKey":"FDC171889","state":"cooked"},{"grams":"30.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold"}],"method":"В заваренный несладкий напиток добавьте взвешенную порцию молока. Не добавляйте сахар.","name":"Кофе декофеинизированный с безлактозным молоком без сахара","notes":"220 г декофеинизированного кофе и 30 г безлактозного молока; возможны следы кофеина.","nutrition":{"calories":"15.000","carbs":"1.470","fat":"0.570","fiber":"0.000","protein":"1.228"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_decaf_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fdc.nal.usda.gov/food-details/171889/nutrients","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_COCOA_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_cocoa_lf","id":"V49_COCOA_LF","ingredients":[{"grams":"250.000","name":"Молоко питьевое безлактозное 2% (справочный образец FNDDS)","sourceKey":"FDC2705391","state":"as-sold"},{"grams":"7.000","name":"Какао-порошок несладкий, сухой","sourceKey":"19165","state":"dry"}],"method":"Разведите какао в небольшой части тёплой жидкости, влейте оставшуюся, прогрейте, помешивая. Без сахара.","name":"Какао с безлактозным молоком 2% без сахара","notes":"Адаптация исходного какао: 250 г безлактозного молока, 7 г порошка; без сахара.","nutrition":{"calories":"140.960","carbs":"13.713","fat":"5.709","fiber":"2.590","protein":"9.772"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_cocoa_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://povar.ru/recipes/kakao_na_moloke-55096.html","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_KEFIR_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_kefir_lf","id":"V49_KEFIR_LF","ingredients":[{"grams":"200.000","name":"Кефир натуральный 2,5%, безлактозный (справочный образец Fineli 3858)","sourceKey":"FINELI3858","state":"as-sold"}],"method":"Отвесьте 200 г натурального кефира без вкусовых добавок.","name":"Кефир натуральный безлактозный 2,5%","notes":"Точный уже подтверждённый образец Fineli 3858, готовый напиток.","nutrition":{"calories":"114.000","carbs":"9.000","fat":"5.000","fiber":"0.000","protein":"7.820"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_kefir_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://fineli.fi/fineli/en/elintarvikkeet/3858","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_RYAZHENKA_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_ryazhenka_lf","id":"V49_RYAZHENKA_LF","ingredients":[{"grams":"200.000","name":"Ряженка безлактозная 2,5% (справочный образец ВкусВилл Маданир)","sourceKey":"RU_LF_RYAZHENKA","state":"as-sold"}],"method":"Отвесьте 200 г безлактозной ряженки без вкусовых добавок.","name":"Ряженка безлактозная натуральная 2,5%","notes":"Справочный образец 2,5%; КБЖУ по карточке товара, клетчатка 0 как согласованное значение для молочки без растительных добавок.","nutrition":{"calories":"109.000","carbs":"10.000","fat":"5.000","fiber":"0.000","protein":"6.000"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_ryazhenka_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://vkusvill.ru/goods/ryazhenka-bezlaktoznaya-2-116805/","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["breakfast"],"anchor":"NONE","baseServings":"1.000","candidateId":"V49_YOGURT_LF","companionRequired":false,"cutEligible":false,"dishKind":null,"dominantFamily":"v49_yogurt_lf","id":"V49_YOGURT_LF","ingredients":[{"grams":"200.000","name":"Йогурт питьевой безлактозный натуральный 1,5% (справочный образец ВкусВилл Пенза)","sourceKey":"RU_LF_YOGURT","state":"as-sold"}],"method":"Отвесьте 200 г натурального безлактозного питьевого йогурта.","name":"Йогурт питьевой безлактозный 1,5% без сахара и наполнителей","notes":"Справочный образец 1,5%; КБЖУ по карточке товара, клетчатка 0 как согласованное значение для молочки без растительных добавок.","nutrition":{"calories":"95.800","carbs":"10.400","fat":"3.000","fiber":"0.000","protein":"6.800"},"produceSource":false,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v49_yogurt_lf","role":"BEVERAGE","smoothieKind":null,"sourceUrl":"https://vkusvill.ru/goods/yogurt-pitevoy-bezlaktoznyy-1-110143/","status":"REFERENCE_REVIEW_ONLY","testEnabled":true}]}$data$::jsonb;b record;c jsonb;p jsonb;cp jsonb;r jsonb;a jsonb;compiled jsonb;new_heads jsonb;new_links jsonb;
BEGIN
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v46('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',true);
 new_heads:=potok_nutrition.staging_drink_heads_v49();
 SELECT jsonb_agg(jsonb_build_object('key',n->>'key','kind','LINKED_CURRENT_SOURCE','state',h->>'state','foodId',h->>'id','digest',h->>'digest','revision',h->>'revision','canonicalDigest',h->>'canonicalDigest','canonicalRevision',h->>'canonicalRevision','values',h->'per100') ORDER BY n->>'key') INTO new_links FROM jsonb_array_elements(potok_nutrition.staging_source_review_payload_v60()->'newSources') n JOIN jsonb_array_elements(new_heads) h ON h->>'id'=n#>>'{proposal,canonicalFoodId}' AND h->>'state'=n#>>'{proposal,foodState}';
 IF jsonb_array_length(new_links) IS DISTINCT FROM 7 THEN RAISE EXCEPTION 'V49_LINKS';END IF;
 c:=b.catalog||(delta->'catalog');p:=jsonb_set(jsonb_set(b.payload,'{recipes}',(b.payload->'recipes')||(delta->'recipes')),'{linkedSources}',(b.payload->'linkedSources')||new_links);
 IF (SELECT count(DISTINCT k) FROM (SELECT value->>'key' k FROM jsonb_array_elements(p->'linkedSources') UNION ALL SELECT value->>'key' FROM jsonb_array_elements(p->'newSources')) x)<>jsonb_array_length(p->'linkedSources')+jsonb_array_length(p->'newSources') THEN RAISE EXCEPTION 'V49_DUPLICATE_SOURCE';END IF;
 IF jsonb_array_length(c)<>205 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(c))<>205 OR potok_food_evidence.digest_v1('potok-staging-full-catalog-v49',c)<>'63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d' THEN RAISE EXCEPTION 'V49_CATALOG_DIGEST';END IF;
 -- Reuse exact food heads including the already approved Stage-only reference curd; no new source rows.
 cp:=jsonb_build_object('linkedSources',p->'linkedSources'||coalesce((SELECT jsonb_agg(jsonb_build_object('key',n->>'key','kind','LINKED_CURRENT_SOURCE','state',h->>'state','foodId',h->>'id','digest',h->>'digest','revision',h->>'revision','canonicalDigest',h->>'canonicalDigest','canonicalRevision',h->>'canonicalRevision','values',h->'per100')) FROM jsonb_array_elements(b.payload->'newSources') n JOIN jsonb_array_elements(b.heads) h ON h->>'id'=n#>>'{proposal,canonicalFoodId}' AND h->>'state'=n#>>'{proposal,foodState}' AND h->'per100'=n#>'{numericInput,mappedDecimalText}'),'[]'::jsonb),'newSources','[]'::jsonb);
 FOR r IN SELECT value FROM jsonb_array_elements(delta->'recipes') LOOP
  SELECT value INTO STRICT a FROM jsonb_array_elements(delta->'catalog') WHERE value->>'id'=r->>'id';compiled:=potok_nutrition.staging_component_compile_v2(cp,r);
  IF (SELECT jsonb_object_agg(k,a->k) FROM jsonb_object_keys(compiled) k) IS DISTINCT FROM compiled THEN RAISE EXCEPTION 'V49_COMPILE_MISMATCH %',r->>'id';END IF;
 END LOOP;
 INSERT INTO potok_nutrition.staging_menu_catalog_cache_v49(revision,catalog,payload,new_heads) VALUES('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',c,p,new_heads);
END $build$;
CREATE TRIGGER staging_menu_cache_seal_v49 BEFORE INSERT OR UPDATE OR DELETE ON potok_nutrition.staging_menu_catalog_cache_v49 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
CREATE TRIGGER staging_menu_cache_no_truncate_v49 BEFORE TRUNCATE ON potok_nutrition.staging_menu_catalog_cache_v49 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
CREATE FUNCTION potok_nutrition.staging_menu_cache_read_v49(p_revision text,p_verify_heads boolean)
RETURNS TABLE(catalog jsonb,payload jsonb,heads jsonb) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r potok_nutrition.staging_menu_catalog_cache_v49%ROWTYPE;b record;h jsonb;
BEGIN
 IF p_verify_heads IS NULL THEN RAISE EXCEPTION 'V49_SCOPE';END IF;
 IF p_revision IS DISTINCT FROM '63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d' THEN RETURN QUERY SELECT x.catalog,x.payload,x.heads FROM potok_nutrition.staging_menu_cache_read_v46(p_revision,p_verify_heads) x;RETURN;END IF;
 SELECT * INTO STRICT r FROM potok_nutrition.staging_menu_catalog_cache_v49 x WHERE x.revision=p_revision;
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v46('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',p_verify_heads);
 IF (SELECT jsonb_agg(x.val ORDER BY x.ix) FROM jsonb_array_elements(r.catalog) WITH ORDINALITY x(val,ix) WHERE x.ix<=192) IS DISTINCT FROM b.catalog THEN RAISE EXCEPTION 'V49_BASE_DRIFT';END IF;
 IF p_verify_heads THEN
  h:=potok_nutrition.staging_drink_heads_v49();
  IF h IS DISTINCT FROM r.new_heads THEN RAISE EXCEPTION 'V49_SOURCE_CHANGED';END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id',x->>'state') INTO h FROM jsonb_array_elements(b.heads||h) x;
  IF jsonb_array_length(h) IS DISTINCT FROM 178 OR (SELECT count(DISTINCT (x->>'id',x->>'state')) FROM jsonb_array_elements(h) x)<>178 THEN RAISE EXCEPTION 'V49_HEAD_COUNT';END IF;
 END IF;
 RETURN QUERY SELECT r.catalog,r.payload,h;
END $fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_menu_cache_read_v49(text,boolean) FROM PUBLIC,anon,authenticated,service_role;


ALTER TABLE potok_nutrition.staging_personal_goal_drafts_v5 DROP CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check;
ALTER TABLE potok_nutrition.staging_personal_goal_drafts_v5 ADD CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check CHECK(catalog_digest IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d'));

CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_catalog_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT catalog FROM potok_nutrition.staging_menu_cache_read_v49(revision,false)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_heads_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT heads FROM potok_nutrition.staging_menu_cache_read_v49(revision,true)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_payload_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT payload FROM potok_nutrition.staging_menu_cache_read_v49(revision,false)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_portion_choices_v47(r jsonb, catalog_size integer)
 RETURNS integer[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE
  WHEN r->>'role'='BEVERAGE' THEN ARRAY[12]
  WHEN catalog_size IN (192,205) THEN CASE r->>'portionKind'
   WHEN 'fixed' THEN ARRAY(SELECT generate_series(6,18))
   WHEN 'grain' THEN ARRAY(SELECT generate_series(6,24))
   WHEN 'fruit' THEN ARRAY(SELECT generate_series(6,18))
   WHEN 'cookedProtein' THEN ARRAY(SELECT generate_series(8,18))
  END
  ELSE CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] END
 END
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_personal_goal_validate_v5(w jsonb, catalog jsonb, goal text, unavailable text[], confirmed_target numeric[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE target numeric[]; lower_bounds numeric[]; upper_bounds numeric[];
 axes text[]:=ARRAY['calories','protein','fat','carbs','fiber'];types text[]:=ARRAY['breakfast','lunch','dinner','snack'];
 lows numeric[]:=ARRAY[.25,.20,.20,.10];highs numeric[]:=ARRAY[.35,.35,.35,.20];
 d jsonb;p jsonb;c jsonb;r jsonb;first_r jsonb;second_r jsonb;main_id text;main_family text;id text;f integer;
 k text;i integer;j integer:=0;s integer;day_size integer;side_count integer;veg_count integer;usable_produce boolean;
 n numeric[];dayn numeric[];days jsonb:='[]';meals jsonb;plate_sig text;plate_sigs text[];day_sig text;
 used_days text[]:=ARRAY[]::text[];used_plates text[]:=ARRAY[]::text[];used_mains text[]:=ARRAY[]::text[];used_families text[]:=ARRAY[]::text[];
 used_day_ids text[];factor text;expected integer[];fid text; rs jsonb;
BEGIN
 target:=confirmed_target; IF goal IS NULL OR goal NOT IN ('loss','maintain','gain','cut','recomposition') OR target IS NULL OR cardinality(target)<>4 OR EXISTS(SELECT FROM unnest(target) x WHERE x IS NULL OR x::text IN ('NaN','Infinity','-Infinity') OR x<0 OR x>999999999 OR x<>trunc(x)) OR target[1]-50<1000 OR abs(target[1]-4*target[2]-9*target[3]-4*target[4])>2 THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED'; END IF;
 IF target IS NULL OR w IS NULL OR pg_column_size(w)>32768 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR jsonb_typeof(catalog)<>'array' OR jsonb_array_length(catalog) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'V4_SCOPE'; END IF;
 -- New excluded ids must not block reading an immutable old catalogue revision. All other unknown ids still fail.
 IF jsonb_array_length(catalog) NOT IN (182,192,205) THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V44_FR_APPLE','V44_FR_PEAR','V44_FR_ORANGE','V44_FR_KIWI','V44_FR_BANANA','V44_FR_STRAWBERRY','V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD');END IF;
 IF jsonb_array_length(catalog) NOT IN (192,205) THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V45_VEG_CARROT','V45_VEG_CUCUMBER','V45_VEG_CELERY','V45_VEG_MIX','V45_TOAST_GUAC','V45_OMELET_ROLL','V46_FIBER_BREAD','V46_BEAN_ROLL','V46_TUNA_TOAST','V46_CHEESE_WAFFLE');END IF;
 IF jsonb_array_length(catalog)<>205 THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V49_COCOA_WATER','V49_DECAF','V49_DECAF_MILK','V49_CHAMOMILE','V49_RYAZHENKA','V49_YOGURT','V49_TEA_LF','V49_COFFEE_LF','V49_DECAF_LF','V49_COCOA_LF','V49_KEFIR_LF','V49_RYAZHENKA_LF','V49_YOGURT_LF');END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(catalog))<>jsonb_array_length(catalog) OR EXISTS(SELECT FROM unnest(unavailable) x WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) y WHERE y->>'id'=x)) THEN RAISE EXCEPTION 'V4_CATALOG';END IF;
 lower_bounds:=ARRAY[target[1]-50,target[2]*.9,target[3]*.9,target[4]*.85]; upper_bounds:=ARRAY[target[1]+50,target[2]*1.1,target[3]*1.1,target[4]*1.15];
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  j:=j+1;s:=0;dayn:=ARRAY[0,0,0,0,0]::numeric[];meals:='[]';plate_sigs:=ARRAY[]::text[];used_day_ids:=ARRAY[]::text[];main_family:=NULL;
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'V4_DAY';END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   s:=s+1;n:=ARRAY[0,0,0,0,0]::numeric[];i:=0;side_count:=0;veg_count:=0;usable_produce:=false;first_r:=NULL;second_r:=NULL;rs:='[]'::jsonb;
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 3 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   SELECT string_agg(x.value->>'id','|' ORDER BY x.value->>'id') INTO plate_sig FROM jsonb_array_elements(p) x JOIN LATERAL (SELECT y.value FROM jsonb_array_elements(catalog) y WHERE y.value->>'id'=x.value->>'id') rc ON true WHERE rc.value->>'role' IS DISTINCT FROM 'BEVERAGE';
   IF plate_sig IS NULL THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   IF plate_sig=ANY(plate_sigs) THEN RAISE EXCEPTION 'V4_IDENTICAL_PLATE';END IF;plate_sigs:=array_append(plate_sigs,plate_sig);used_plates:=array_append(used_plates,plate_sig);
   FOR c IN SELECT value FROM jsonb_array_elements(p) LOOP
    i:=i+1;id:=c->>'id';factor:=c->>'twelfths';
    IF id IS NULL OR id=ANY(unavailable) OR factor IS NULL OR factor !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;f:=factor::int;
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF r->>'specialty' IS DISTINCT FROM 'false' OR r->>'expensive' IS DISTINCT FROM 'false' OR goal='cut' AND r->>'cutEligible' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_INELIGIBLE';END IF;
    IF r ? 'allowedGoals' AND (jsonb_typeof(r->'allowedGoals') IS DISTINCT FROM 'array' OR NOT (r->'allowedGoals' ? goal) OR EXISTS(SELECT FROM jsonb_array_elements(r->'allowedGoals') g WHERE jsonb_typeof(g) IS DISTINCT FROM 'string' OR g#>>'{}' NOT IN ('loss','maintain','gain','cut','recomposition'))) THEN RAISE EXCEPTION 'V4_INELIGIBLE'; END IF;
    IF (r->>'dishKind'='SOUP' OR (jsonb_array_length(catalog)>116 AND id='OLD066')) AND s<>2 THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
    IF r->>'dishKind'='SMOOTHIE' AND s<>4 THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
    rs:=rs||jsonb_build_array(r);
    expected:=potok_nutrition.staging_portion_choices_v47(r,jsonb_array_length(catalog));
    IF expected IS NULL OR NOT(f=ANY(expected)) THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;
    IF (SELECT count(*) FROM unnest(used_day_ids) x WHERE x=id)>=2 OR id=ANY(used_day_ids) AND r->>'reusable'<>'true' THEN RAISE EXCEPTION 'V4_SAME_DAY_REPEAT';END IF;
    used_day_ids:=array_append(used_day_ids,id);
    IF i=1 THEN first_r:=r;ELSIF i=2 THEN second_r:=r;END IF;
    usable_produce:=usable_produce OR coalesce((r->>'produceSource')::boolean,false);
    FOR day_size IN 1..5 LOOP
     k:=axes[day_size];IF r#>>ARRAY['nutrition',k] IS NULL OR (r#>>ARRAY['nutrition',k]) !~ '^(0|[1-9][0-9]{0,5})\.[0-9]{3}$' THEN RAISE EXCEPTION 'V4_NUTRIENT';END IF;
     -- Keep exact integer twelfths of milliunits until totals are validated.
     n[day_size]:=n[day_size]+(r#>>ARRAY['nutrition',k])::numeric*1000*f;
    END LOOP;
   END LOOP;
   PERFORM potok_nutrition.staging_meal_structure_v35(rs,p,types[s],jsonb_array_length(catalog));
   IF s IN (2,3) THEN
    main_id:=first_r->>'id';fid:=first_r->>'repeatFamily';IF main_family=fid THEN RAISE EXCEPTION 'V4_SAME_MAIN';END IF;main_family:=fid;
    used_mains:=array_append(used_mains,main_id);used_families:=array_append(used_families,fid);
   END IF;
   IF n[1]<target[1]*12000*lows[s] OR n[1]>target[1]*12000*highs[s] THEN RAISE EXCEPTION 'V4_SLOT_ENERGY';END IF;
   FOR i IN 1..5 LOOP dayn[i]:=dayn[i]+n[i];END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',types[s],'portions',p,'nutrition',jsonb_build_object('calories',n[1]/12000,'protein',n[2]/12000,'fat',n[3]/12000,'carbs',n[4]/12000,'fiber',n[5]/12000)));
  END LOOP;
  FOR i IN 1..4 LOOP IF dayn[i]<lower_bounds[i]*12000 OR dayn[i]>upper_bounds[i]*12000 THEN RAISE EXCEPTION 'V4_DAILY_KBJU';END IF;END LOOP;
  SELECT string_agg(x,E'\n' ORDER BY x) INTO day_sig FROM unnest(plate_sigs) x;
  IF day_sig=ANY(used_days) THEN RAISE EXCEPTION 'V4_IDENTICAL_DAY';END IF;used_days:=array_append(used_days,day_sig);
  days:=days||jsonb_build_array(jsonb_build_object('day',j,'meals',meals,'totals',jsonb_build_object('calories',dayn[1]/12000,'protein',dayn[2]/12000,'fat',dayn[3]/12000,'carbs',dayn[4]/12000,'fiber',dayn[5]/12000)));
 END LOOP;
 IF EXISTS(SELECT FROM unnest(used_plates) x GROUP BY x HAVING count(*)>2) OR EXISTS(SELECT FROM unnest(used_mains) x GROUP BY x HAVING count(*)>2) OR EXISTS(SELECT FROM unnest(used_families) x GROUP BY x HAVING count(*)>3) THEN RAISE EXCEPTION 'V4_WEEK_REPEAT';END IF;
 RETURN jsonb_build_object('status','REFERENCE_ONLY','goal',goal,'days',days,'mayActivate',false,'createsDiaryFact',false,'createsCookEvent',false,'claimsPreparedBatch',false);
END $function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_shopping_facts_v6(catalog jsonb, manifest jsonb, sources jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r jsonb; e jsonb; i jsonb; a jsonb; s jsonb; ident text; kind text; result jsonb:='[]'; items jsonb; idx int; n numeric; st text; u text; nm text; source_count int;
BEGIN
 IF jsonb_array_length(catalog) NOT IN (99,104,110,116,173,182,192,205) OR jsonb_array_length(manifest->'entries')<>24 THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_shopping_projection_v6(w jsonb, catalog jsonb, facts jsonb, from_day integer, day_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE lines jsonb; prep jsonb; cnt int;
BEGIN
 IF from_day NOT BETWEEN 1 AND 7 OR day_count NOT IN (1,2,3,7) OR from_day+day_count-1>7 OR from_day IS NULL OR day_count IS NULL OR jsonb_array_length(w)<>7 OR jsonb_array_length(catalog) NOT IN (99,104,110,116,173,182,192,205) OR jsonb_array_length(facts) IS DISTINCT FROM jsonb_array_length(catalog) THEN RAISE EXCEPTION 'V6_PERIOD';END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_exclusion_mapping_v12()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$ SELECT $map${"almond":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","V35_USAL05A","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"apple":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","D30","H1","H2","H3","H4","H5","OLD013","OLD020","Q5","S03","V35_B02","V35_B03","V35_SM02","V35_SM03","V35_SM07","V35_SM10","V35_SM11","V35_USAL12","V35_USAL12C","V35_USAL18","V35_USAL20","V35_USAL20C","V44_FR_APPLE","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"arugula":["V35_SM10","V35_USAL01A","V35_USAL03A","V35_USAL03C"],"avocado":["2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","D34","V35_SM12","V35_USAL17","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"banana":["B06","B17","B20","D29","D31","H2","H4","H6","Q7","V35_B03","V35_B05","V35_B06","V35_SM04","V35_SM07","V44_FR_BANANA"],"barley":["225e698e-5029-5b09-b977-cfd8ec4f9335","53da7aa9-a31c-5e7c-b618-bc671550f7ff","D05","G04","G07","H5","OLD020","V35_P03"],"basil":["G03","G09","V35_P12","V35_UMAIN01A","V35_USAL06","V35_USAL07A","V35_USAL08A"],"beans":["D09","G13","V46_BEAN_ROLL"],"beef":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","53da7aa9-a31c-5e7c-b618-bc671550f7ff","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","OLD043","P02","P14","V35_P01","V35_P03","V35_P08","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"beet":["G14","OLD070","V35_P01","V35_SM04","V35_USAL01A","V35_USAL02","V35_USAL11","V35_USAL11C","V35_USAL13C"],"black_pepper":["D21","D22","D23","D24","D25","D26","D35","D36","G07","G10","G13","G14","G16","G17","P01","P02","P03","P14","V35_P01","V35_P03","V35_P04","V35_P07","V35_P08","V35_P11","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL12","V35_USAL12C","V35_USAL15C","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"breadcrumbs":["OLD083"],"broccoli":["8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D07","G15","OLD024","Q2","V35_USAL16","V35_USAL16C","d004887e-5563-5868-9506-0da017962464"],"broth":["V35_P11"],"brussels":["D10"],"buckwheat":["D01","D29","G09","OLD017","OLD040","OLD045","OLD066","OLD083","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"bulgur":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","H3","V35_P10"],"butter":["B14","G09","G13","OLD017","OLD019","OLD020","V45_OMELET_ROLL"],"cabbage":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","G10","G17","S02","S03","V35_P01","V35_USAL09","V35_USAL09C","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL15C"],"carrot":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","5776339f-7b1b-5df6-bb97-76624be939ac","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","D11","G04","G07","G10","G11","G17","OLD045","OLD066","OLD076","P01","P14","Q2","S03","V35_B02","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P15","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL15C","V35_USAL18","V35_USAL20","V35_USAL20C","V45_VEG_CARROT","V45_VEG_MIX","V46_BEAN_ROLL","V46_TUNA_TOAST","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"cauliflower":["D08","G16","V35_P05"],"celery":["V35_B01","V35_P04","V35_P15","V35_SM01","V35_SM02","V35_SM10","V35_SM11","V35_USAL20","V35_USAL20C","V45_VEG_CELERY","V45_VEG_MIX"],"cheese":["V35_P11","V35_USAL01A","V35_USAL02","V35_USAL08A","V46_CHEESE_WAFFLE"],"cherry":["V35_B05","V35_B06"],"chicken":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","827dbbbf-980e-435d-803a-fec2378fac35","D13","D26","OLD044","OLD070","OLD083","P01","P03","P16","Q6","V35_P11","V35_UMAIN01A","V35_USAL17","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"chickpeas":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3"],"cilantro":["V35_SM12","V35_USAL06","V45_TOAST_GUAC"],"cinnamon":["D29","H2","H3","H5","H6","OLD013","OLD015","OLD016","OLD020"],"cocoa":["V35_B07","V49_COCOA_LF","V49_COCOA_WATER"],"cod":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D23","OLD076","d004887e-5563-5868-9506-0da017962464"],"coffee":["V35_BD02","V35_BD05","V49_COFFEE_LF","V49_DECAF","V49_DECAF_LF","V49_DECAF_MILK"],"coriander":["V35_SM12","V35_USAL05A","V35_USAL06","V45_TOAST_GUAC"],"corn":["V35_USAL14"],"cranberry":["V35_USAL01A"],"cream_cheese":["Q11"],"crispbread":["Q11","Q6"],"cucumber":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","OLD122","Q10","Q11","Q6","S02","S03","V35_B01","V35_P03","V35_P12","V35_SM01","V35_SM05","V35_SM10","V35_UMAIN01A","V35_USAL06","V35_USAL09","V35_USAL09C","V35_USAL14","V35_USAL15C","V35_USAL17","V35_USAL19A","V35_USAL19C","V45_TOAST_GUAC","V45_VEG_CUCUMBER","V45_VEG_MIX","V46_BEAN_ROLL","V46_TUNA_TOAST"],"cumin":["V35_USAL05A"],"curd":["Q3","Q4","Q5","Q8","V35_USAL13C","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD","V44_SN_PEAR_CURD","V46_CHEESE_WAFFLE"],"currant":["V35_B06"],"curry":["G16"],"dairy":["B14","B20","G09","G13","OLD013","OLD015","OLD016","OLD017","OLD019","OLD020","OLD042","Q11","Q3","Q4","Q5","Q7","Q8","Q9","V35_B05","V35_B06","V35_B07","V35_BD03","V35_BD04","V35_BD05","V35_P11","V35_SM03","V35_SM05","V35_SM12","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL08A","V35_USAL13C","V35_USAL14","V35_USAL17","V35_USAL18","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD","V44_SN_PEAR_CURD","V45_OMELET_ROLL","V46_CHEESE_WAFFLE","V46_FIBER_BREAD","V46_TUNA_TOAST","V49_COCOA_LF","V49_COFFEE_LF","V49_DECAF_LF","V49_DECAF_MILK","V49_KEFIR_LF","V49_RYAZHENKA","V49_RYAZHENKA_LF","V49_TEA_LF","V49_YOGURT","V49_YOGURT_LF"],"date":["V35_USAL18"],"dill":["G13","S02","S03","V35_P03","V35_P05","V35_P07","V35_P10","V35_P11","V35_SM12","V35_USAL09","V35_USAL09C","V35_USAL15C","V35_USAL16","V35_USAL16C","V35_USAL17","V35_USAL19A","V35_USAL19C","V46_TUNA_TOAST"],"egg":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","B14","D18","D27","D34","H6","OLD022","OLD024","OLD025","OLD122","P03","Q1","Q11","Q2","Q4","S09","V35_P07","V35_P11","V35_USAL14","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V46_CHEESE_WAFFLE","V46_FIBER_BREAD","V46_TUNA_TOAST","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"eggplant":["G04","G17"],"fish":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D22","D23","D24","D25","D36","OLD056","OLD076","P20","V35_P04","V35_SM10","V46_TUNA_TOAST","d004887e-5563-5868-9506-0da017962464"],"flax":["B06","V35_SM03","V35_USAL20","V35_USAL20C"],"flour":["P01","P02","V35_P11","V35_UMAIN01A","V46_BEAN_ROLL","V46_CHEESE_WAFFLE"],"garlic":["D13","G03","G05","G07","G11","G13","G15","G16","G17","P14","P16","S09","V35_P01","V35_P04","V35_P08","V35_P12","V35_P13","V35_P15","V35_USAL01A","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL09C","V35_USAL16","V35_USAL16C","V35_USAL17","V45_TOAST_GUAC","V46_BEAN_ROLL"],"ginger":["V35_SM05"],"hazelnut":["V35_USAL05A"],"herring":["D25"],"honey":["B20","G14","H6","P16","S03","V35_SM01","V35_USAL07A"],"hot_pepper":["V35_P15","V35_SM10","V35_USAL03A","V35_USAL03C","V35_USAL05A","V45_TOAST_GUAC"],"kale":["V35_SM03"],"kefir":["Q9","V35_BD03","V46_FIBER_BREAD","V49_KEFIR_LF"],"kiwi":["V35_SM01","V35_SM02","V35_SM07","V44_FR_KIWI","V44_SN_KIWI_CURD"],"leaf_lettuce":["Q6","V35_UMAIN01A","V35_USAL03A","V35_USAL03C","V35_USAL16","V35_USAL16C","V46_BEAN_ROLL"],"lemon":["G15","P20","S02","V35_B01","V35_P12","V35_SM01","V35_SM07","V35_SM10","V35_SM11","V35_SM12","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03C","V35_USAL05A","V35_USAL09","V35_USAL09C","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL16","V35_USAL16C","V35_USAL17","V35_USAL18","V35_USAL19A","V35_USAL19C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"lentils":["9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","V35_P10","V35_P15"],"lime":["V35_SM02"],"mackerel":["D24","P20"],"mango":["V35_SM07"],"milk":["B14","B20","OLD013","OLD015","OLD016","OLD017","OLD019","OLD042","V35_B06","V35_B07","V35_BD04","V35_BD05","V45_OMELET_ROLL","V49_COCOA_LF","V49_COFFEE_LF","V49_DECAF_LF","V49_DECAF_MILK","V49_TEA_LF"],"millet":["D28","D32","H2","OLD019","OLD042"],"mint":["V35_SM02","V35_SM12","V35_USAL03A","V35_USAL03C"],"mushrooms":["225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","OLD025","OLD040","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"mustard":["G14","G16","V35_UMAIN01A","V35_USAL01A","V35_USAL07A","V35_USAL17","V46_TUNA_TOAST"],"napa_cabbage":["V35_USAL14","V35_USAL18"],"nuts":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","V35_USAL01A","V35_USAL02","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL20","V35_USAL20C","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"oats":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B17","B20","D02","D30","H4","H6","OLD013","OLD015","OLD016","Q1","Q4","Q7","V35_B05","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"olive_oil":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","5776339f-7b1b-5df6-bb97-76624be939ac","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","6ad719f0-be77-5501-b22b-0be3bcfd1a02","827dbbbf-980e-435d-803a-fec2378fac35","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G15","OLD022","OLD024","OLD025","OLD040","OLD043","OLD044","OLD045","OLD056","OLD066","OLD070","OLD076","OLD083","S02","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL05A","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL16","V35_USAL19A","V45_OMELET_ROLL","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","a99a71af-9857-5c43-ab95-ea916b2d2ade","d004887e-5563-5868-9506-0da017962464","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"onion":["53da7aa9-a31c-5e7c-b618-bc671550f7ff","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G04","G07","G10","G13","G17","OLD040","OLD043","OLD045","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P12","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL03A","V35_USAL03C","V35_USAL06","V35_USAL12","V35_USAL12C","V35_USAL16","V35_USAL16C","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V46_BEAN_ROLL","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"orange":["V35_B02","V35_B03","V35_SM04","V44_FR_ORANGE","V44_SN_ORANGE_CURD"],"oregano":["G03","G11","G16","V35_UMAIN01A"],"parsley":["G03","G05","G10","G17","S09","V35_P07","V35_P08","V35_P15","V35_SM02","V35_SM12","V35_USAL02","V35_USAL06","V35_USAL09","V35_USAL09C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V46_BEAN_ROLL"],"pasta":["OLD056"],"peach":["V35_SM05"],"pear":["448e0ba3-30ab-53ee-b288-99e699d8e23f","OLD015","OLD042","V35_USAL02","V44_FR_PEAR","V44_SN_PEAR_CURD"],"peas":["V35_P05"],"pecan":["V35_USAL01A"],"pickles":["V35_P03"],"pike":["V35_P04"],"pine_nut":["V35_USAL07A","V35_USAL08A"],"pink_salmon":["D36"],"pistachio":["V35_USAL05A"],"pollock":["D22"],"potato":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D06","G05","OLD043","OLD066","OLD070","OLD076","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P11"],"pumpkin":["D28","H1","H3","OLD016","OLD019","V35_P13"],"pumpkin_seed":["V35_USAL16","V35_USAL16C"],"radish":["V35_USAL16","V35_USAL16C"],"rice":["D03","H1","OLD044","V35_P11","V35_USAL08A","V46_CHEESE_WAFFLE","d004887e-5563-5868-9506-0da017962464"],"rosemary":["P20"],"rye":["Q11","Q6","V46_TUNA_TOAST"],"salt":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","B14","B17","G03","G04","G05","G07","G09","G10","G11","G13","G14","G16","G17","H1","H2","H3","H4","H5","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","Q1","Q2","Q7","S02","S03","S09","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P12","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL09C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL14","V35_USAL15C","V35_USAL17","V35_USAL19A","V35_USAL19C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V45_TOAST_GUAC","V46_BEAN_ROLL","V46_CHEESE_WAFFLE","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","d004887e-5563-5868-9506-0da017962464"],"seafood":["V35_P13"],"sesame":["V35_USAL02","V35_USAL05A"],"shrimp":["V35_P13"],"sour_cream":["V35_USAL14","V35_USAL18","V46_TUNA_TOAST"],"soy_sauce":["G15","P16"],"spinach":["V35_B01","V35_SM03","V35_SM05","V35_SM07","V35_SM10","V35_SM11","V35_USAL07A"],"strawberry":["Q3","Q8","Q9","V35_B06","V44_FR_STRAWBERRY"],"sugar":["V35_P01"],"sunflower_oil":["G03","G04","G05","G07","G10","G11","G13","G14","G16","G17","P01","P02","P14","P16","S03","S09","V35_P01","V35_P03","V35_P08","V35_P11","V35_P13","V35_USAL11","V35_USAL12","V35_USAL20"],"sweet_pepper":["34bd3772-0428-5690-998d-36b4a9cd53e3","G03","V35_P10","V35_P12","V35_P15","V35_UMAIN01A","V35_USAL03A","V35_USAL03C"],"tea":["V35_BD01","V35_BD04","V49_CHAMOMILE","V49_TEA_LF"],"thyme":["G14","V35_P15"],"tomato":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","G03","G07","G10","G13","G17","OLD022","OLD056","P01","P02","P16","Q6","S02","S09","V35_P01","V35_P04","V35_P05","V35_P08","V35_P10","V35_P12","V35_P15","V35_UMAIN01A","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V45_OMELET_ROLL","V46_BEAN_ROLL","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"tuna":["OLD056","V46_TUNA_TOAST"],"turkey":["225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","6ad719f0-be77-5501-b22b-0be3bcfd1a02","D21","D35","OLD045","OLD066","Q10","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"vanilla":["B17","B20"],"vinegar":["G14","S03","V35_P01","V35_USAL06","V35_USAL07A","V35_USAL15C","V46_TUNA_TOAST"],"walnut":["B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","V35_USAL02","V35_USAL06","V35_USAL20","V35_USAL20C"],"wheat":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","G15","H3","OLD056","OLD083","P01","P02","P16","Q10","V35_P10","V35_P11","V35_P12","V35_SM10","V35_UMAIN01A","V45_TOAST_GUAC","V46_BEAN_ROLL","V46_FIBER_BREAD","V46_TUNA_TOAST"],"white_bread":["V35_P12"],"wholegrain_bread":["Q10","V45_TOAST_GUAC"],"worcestershire":["V35_SM10"],"yogurt":["Q7","V35_B05","V35_B06","V35_SM03","V35_SM05","V35_SM12","V35_UMAIN01A","V35_USAL17","V49_YOGURT","V49_YOGURT_LF"],"zucchini":["827dbbbf-980e-435d-803a-fec2378fac35","D12","OLD076","S09","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"]}$map$::jsonb $function$;

CREATE OR REPLACE FUNCTION public.staging_personal_goal_save_v5(p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;saved jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 SELECT array(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(actor)->'blocked')) INTO blocked;
 IF cur->>'status'<>'CONFIRMED' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED';END IF;
 IF p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.target_digest IS DISTINCT FROM p_target_digest OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V5_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 IF p_catalog_digest IS DISTINCT FROM '63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,1,p_catalog_digest,p_week,saved);RETURN saved;
END $function$;

CREATE OR REPLACE FUNCTION public.staging_personal_exclusion_save_v12(p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); state jsonb; cur jsonb; t jsonb; prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;blocked text[]; saved jsonb; next_version int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_exclusion_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF coalesce(prior.version,0) IS DISTINCT FROM p_base_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF prior.version IS NOT NULL AND NOT potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN
  IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V12_DRAFT_EXISTS';END IF;
  RETURN prior.draft;
 END IF;
 next_version:=coalesce(prior.version,0)+1;
 IF p_catalog_digest IS DISTINCT FROM '63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,next_version,p_catalog_digest,p_week,saved);
 RETURN saved;
END $function$;

CREATE OR REPLACE FUNCTION public.staging_personal_shopping_read_v6(p_goal_revision uuid, p_version integer, p_from_day integer, p_day_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();saved potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;m jsonb;s jsonb;facts jsonb;
BEGIN
 SELECT * INTO STRICT saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision AND version=p_version;
 IF potok_nutrition.staging_period_head_v32(actor,p_goal_revision,p_version) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V6_STALE_PLAN';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33(saved.catalog_digest);
 SELECT a.manifest_snapshot INTO STRICT m FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 h JOIN potok_nutrition.adaptive_nutrition_candidate_manifests_v2 a ON a.manifest_revision=h.current_manifest_revision WHERE a.manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND encode(a.canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4' AND a.publication_state='PUBLISHED';
 SELECT payload INTO STRICT s FROM potok_nutrition.staging_component_reference_v2 WHERE singleton AND catalog_digest='1102c74f539147d40e29af025a5af96def98e5971ef20cd48a9c967536fac24b';
 PERFORM potok_nutrition.staging_personal_goal_validate_v5(saved.week,c,saved.target#>>'{snapshot,goal}',CASE WHEN saved.target#>>'{snapshot,goal}'='cut' THEN ARRAY[]::text[] ELSE ARRAY['REFERENCE_SINGLE_WALNUT_30G'] END,potok_nutrition.staging_personal_goal_values_v5(saved.target));
 IF saved.catalog_digest IN ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d') THEN PERFORM potok_nutrition.staging_breakfast_heads_v33(saved.catalog_digest); s:=potok_nutrition.staging_breakfast_payload_v33(saved.catalog_digest);END IF;
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $function$;

CREATE OR REPLACE FUNCTION public.staging_personal_goal_read_v5()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb:=potok_nutrition.staging_personal_goal_current_v5(actor);t jsonb:=cur->'target';saved jsonb;history jsonb;rev uuid;
BEGIN
 IF cur->>'status'='CONFIRMED' THEN
  rev:=(t#>>'{snapshot,goalRevision}')::uuid;
  SELECT draft INTO saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=rev ORDER BY version DESC LIMIT 1;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('goalRevision',goal_revision,'target',target,'version',version,'createdAt',created_at) ORDER BY created_at DESC),'[]'::jsonb) INTO history
 FROM (SELECT DISTINCT ON(goal_revision) goal_revision,target,version,created_at FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision IS DISTINCT FROM rev ORDER BY goal_revision,version DESC LIMIT 100) q;
 RETURN jsonb_build_object('contract','potok-staging-personal-goal-pilot-v5','catalogDigest','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','status',cur->>'status','target',t,'draft',saved,'history',history,'catalog',potok_nutrition.staging_breakfast_catalog_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d'));
END $function$;

CREATE FUNCTION potok_nutrition.staging_drink_policy_valid_v49(p jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(jsonb_typeof(p)='object' AND p ?& ARRAY['enabled','noAddedMilk','avoidCaffeine','lactoseFree']::text[] AND (p-'enabled'-'noAddedMilk'-'avoidCaffeine'-'lactoseFree')='{}'::jsonb AND jsonb_typeof(p->'enabled')='boolean' AND jsonb_typeof(p->'noAddedMilk')='boolean' AND jsonb_typeof(p->'avoidCaffeine')='boolean' AND jsonb_typeof(p->'lactoseFree')='boolean',false)
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_drink_policy_valid_v49(jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 ADD COLUMN drink_policy jsonb;
ALTER TABLE potok_nutrition.staging_menu_preferences_v36 ADD CONSTRAINT v49_drink_policy_check CHECK(drink_policy IS NULL OR potok_nutrition.staging_drink_policy_valid_v49(drink_policy));
CREATE FUNCTION potok_nutrition.staging_drink_policy_ids_v49(c jsonb,p jsonb) RETURNS text[] LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT coalesce(array_agg(r->>'id' ORDER BY r->>'id' COLLATE "C"),ARRAY[]::text[])
 FROM jsonb_array_elements(c) r JOIN (VALUES
 ('V35_BD01',false,false,false,'regular'),('V35_BD02',false,false,false,'regular'),('V35_BD03',false,true,false,'none'),
 ('V35_BD04',true,true,false,'regular'),('V35_BD05',true,true,false,'regular'),('V35_B07',true,true,false,'regular'),
 ('V49_COCOA_WATER',false,false,false,'regular'),('V49_DECAF',false,false,false,'decaf'),('V49_DECAF_MILK',true,true,false,'decaf'),
 ('V49_CHAMOMILE',false,false,false,'none'),('V49_RYAZHENKA',false,true,false,'none'),('V49_YOGURT',false,true,false,'none'),
 ('V49_TEA_LF',true,true,true,'regular'),('V49_COFFEE_LF',true,true,true,'regular'),('V49_DECAF_LF',true,true,true,'decaf'),
 ('V49_COCOA_LF',true,true,true,'regular'),('V49_KEFIR_LF',false,true,true,'none'),('V49_RYAZHENKA_LF',false,true,true,'none'),('V49_YOGURT_LF',false,true,true,'none')
 ) as tr(id,added_milk,dairy,lactose_free,caffeine) ON tr.id=r->>'id'
 WHERE r->>'role'='BEVERAGE' AND potok_nutrition.staging_drink_policy_valid_v49(p) AND (p->>'enabled')::boolean
 AND (NOT (p->>'noAddedMilk')::boolean OR NOT added_milk)
 AND (NOT (p->>'avoidCaffeine')::boolean OR caffeine<>'regular')
 AND (NOT dairy OR lactose_free=(p->>'lactoseFree')::boolean)
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_drink_policy_ids_v49(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_menu_pref_current_v36(a uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $fn$
DECLARE p potok_nutrition.staging_menu_preferences_v36%ROWTYPE;w jsonb;drink text;ids text[];policy jsonb;rev integer:=0;no_soup boolean:=false;no_smoothie boolean:=false;
BEGIN
 SELECT * INTO p FROM potok_nutrition.staging_menu_preferences_v36 WHERE account_id=a;
 IF FOUND THEN
  rev:=p.revision;no_soup:=p.exclude_soup;no_smoothie:=p.exclude_smoothie;policy:=p.drink_policy;
  ids:=coalesce(p.breakfast_drink_ids,CASE WHEN p.breakfast_drink_id IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p.breakfast_drink_id] END);
 ELSE
  SELECT d.week INTO w FROM potok_nutrition.staging_personal_goal_drafts_v5 d
  WHERE d.account_id=a AND d.catalog_digest IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d')
  AND (EXISTS(SELECT FROM potok_nutrition.staging_personal_periods_v32 i WHERE i.account_id=a AND i.goal_revision=d.goal_revision AND i.first_version=d.version)
    OR (NOT EXISTS(SELECT FROM potok_nutrition.staging_personal_periods_v32 i WHERE i.account_id=a AND i.goal_revision=d.goal_revision) AND d.version=(SELECT min(j.version) FROM potok_nutrition.staging_personal_goal_drafts_v5 j WHERE j.account_id=a AND j.goal_revision=d.goal_revision)))
  ORDER BY d.created_at DESC LIMIT 1;
  SELECT array_agg(DISTINCT x->>'id') INTO ids FROM jsonb_array_elements(w) d CROSS JOIN LATERAL jsonb_array_elements(d->0) x WHERE x->>'id' ~ '^V35_(BD0[1-5]|B07)$' OR x->>'id' IN ('V49_COCOA_WATER','V49_DECAF','V49_DECAF_MILK','V49_CHAMOMILE','V49_RYAZHENKA','V49_YOGURT','V49_TEA_LF','V49_COFFEE_LF','V49_DECAF_LF','V49_COCOA_LF','V49_KEFIR_LF','V49_RYAZHENKA_LF','V49_YOGURT_LF');
 END IF;
 -- Legacy specific choices convey only that drinks were enabled, not new dietary restrictions.
 IF policy IS NULL THEN policy:=jsonb_build_object('enabled',coalesce(cardinality(ids),0)>0,'noAddedMilk',false,'avoidCaffeine',false,'lactoseFree',false);END IF;
 ids:=potok_nutrition.staging_drink_policy_ids_v49(potok_nutrition.staging_breakfast_catalog_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d'),policy);
 RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',rev,'excludeSoup',no_soup,'excludeSmoothie',no_smoothie,'breakfastDrinkId',ids[1],'breakfastDrinkIds',to_jsonb(ids),'drinkPolicy',policy);
END $fn$;
CREATE FUNCTION public.staging_menu_preferences_set_v49(p_revision integer,p_exclude_soup boolean,p_exclude_smoothie boolean,p_drink_policy jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();p jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF p_revision IS DISTINCT FROM (p->>'revision')::int OR p_exclude_soup IS NULL OR p_exclude_smoothie IS NULL THEN RAISE EXCEPTION 'V49_STALE_PREF';END IF;
 IF NOT potok_nutrition.staging_drink_policy_valid_v49(p_drink_policy) THEN RAISE EXCEPTION 'V49_BAD_POLICY';END IF;
 IF p_exclude_soup IS DISTINCT FROM (p->>'excludeSoup')::boolean OR p_exclude_smoothie IS DISTINCT FROM (p->>'excludeSmoothie')::boolean OR p_drink_policy IS DISTINCT FROM p->'drinkPolicy' THEN
  INSERT INTO potok_nutrition.staging_menu_preferences_v36(account_id,revision,exclude_soup,exclude_smoothie,drink_policy) VALUES(a,p_revision+1,p_exclude_soup,p_exclude_smoothie,p_drink_policy)
  ON CONFLICT(account_id) DO UPDATE SET revision=EXCLUDED.revision,exclude_soup=EXCLUDED.exclude_soup,exclude_smoothie=EXCLUDED.exclude_smoothie,drink_policy=EXCLUDED.drink_policy;
 END IF;
 RETURN potok_nutrition.staging_menu_pref_current_v36(a);
END $fn$;
REVOKE ALL ON FUNCTION public.staging_menu_preferences_set_v49(integer,boolean,boolean,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_menu_preferences_set_v49(integer,boolean,boolean,jsonb) TO authenticated;
-- Older staging clients cannot overwrite a newly explicit general policy.

CREATE FUNCTION public.staging_menu_replace_v49(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;old_ids text[];new_ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V46_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V46_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','ec18fafcf546e3291f679ac9aa56f3599dc6c35f8d51f6c8cbb48e952c9f8e60','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d');
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 -- Require an actual change of dish identity, not a reordered or rescaled copy.
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO old_ids FROM jsonb_array_elements(prior.week#>path) x;
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO new_ids FROM jsonb_array_elements(p_plate) x;
 IF new_ids IS NOT DISTINCT FROM old_ids THEN RAISE EXCEPTION 'V46_NO_CHANGE';END IF;
 -- Current preferences govern only the selected replacement, not historical meals.
 IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,2)
 OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,4) THEN RAISE EXCEPTION 'V46_EXCLUDED_CATEGORY';END IF;
 IF p_slot=1 AND NOT potok_nutrition.staging_drink_plate_allowed_v48(c,p_plate,p,t#>>'{snapshot,goal}',blocked,true) THEN RAISE EXCEPTION 'V46_DRINK_MISMATCH';END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v5(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;

REVOKE ALL ON FUNCTION public.staging_menu_replace_v49(uuid,text,integer,integer,integer,jsonb,integer,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_menu_replace_v49(uuid,text,integer,integer,integer,jsonb,integer,integer,integer) TO authenticated;
-- Assert cache and verified heads, not a local fixture.
DO $$ DECLARE b record; BEGIN
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v49('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',true);
 IF jsonb_array_length(b.catalog)<>205 OR jsonb_array_length(b.heads)<>178 THEN RAISE EXCEPTION 'V49_PUBLISH_VERIFY';END IF;
END $$;
COMMIT;
