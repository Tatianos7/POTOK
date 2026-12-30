-- STAGING ONLY: ten additional source-bound snack positions after 12 exact V59 approvals; immutable V44 retained. V46 supersedes uninstalled V45.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v44 WHERE revision='dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a') THEN RAISE EXCEPTION 'V46_WRONG_CLUSTER'; END IF;
 IF EXISTS(SELECT FROM (VALUES
 ('potok_nutrition','staging_breakfast_catalog_v33','revision text','dab301d45e2ee4f44c0596c053729608'),
 ('potok_nutrition','staging_breakfast_heads_v33','revision text','6e7fbfeb3970d97612949323281a8271'),
 ('potok_nutrition','staging_breakfast_payload_v33','revision text','bf1896d45964374c6dad383480dfac5f'),
 ('potok_nutrition','staging_breakfast_verify_exact_v33','revision text, w jsonb, t jsonb','1eed5aa3a95d42d45240f4775a13083a'),
 ('potok_nutrition','staging_component_compile_v2','p jsonb, r jsonb','0b8174b06bb02506cf85f3b02f17a95e'),
 ('potok_nutrition','staging_exclusion_mapping_v12','','8123e2a742a6e4129e3db6c1eabb35dd'),
 ('potok_nutrition','staging_meal_structure_v35','rs jsonb, p jsonb, meal text, catalog_size integer','1f166b67c4cf4030da75acc46a339837'),
 ('potok_nutrition','staging_menu_cache_read_v44','p_revision text, p_verify_heads boolean','c6b313684b6362b487989ca78736147e'),
 ('potok_nutrition','staging_menu_pref_current_v36','a uuid','5bf524a343bb0c1b7e33d8f743b48b22'),
 ('potok_nutrition','staging_personal_goal_validate_v5','w jsonb, catalog jsonb, goal text, unavailable text[], confirmed_target numeric[]','1b2be1f8e7b7cb40aaf0b787af5915b4'),
 ('potok_nutrition','staging_shopping_facts_v6','catalog jsonb, manifest jsonb, sources jsonb','e0b2fb4104d2cf4cecb4e87afc7028a2'),
 ('potok_nutrition','staging_shopping_projection_v6','w jsonb, catalog jsonb, facts jsonb, from_day integer, day_count integer','6210afe5bc9a4e9dd80fda92fca2f7d8'),
 ('potok_nutrition','staging_snack_fruit_pair_v44','a jsonb, b jsonb','21c3a4956d748bdf341aeb94466cd49c'),
 ('public','staging_menu_calendar_save_v36','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_start_date date, p_time_zone text, p_preference_revision integer','475ea98088a8af1a6997c300d7ffcf3a'),
 ('public','staging_menu_next_week_v36','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_calendar_revision integer, p_start_date date, p_time_zone text, p_preference_revision integer','e9246e2c5dd0391c1fec58dccff246bd'),
 ('public','staging_menu_replace_v44','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','aacf7d58206c1fd7f05153472b3cc09b'),
 ('public','staging_personal_calendar_save_v17','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_start_date date, p_time_zone text','04a1afd0ccda9d5b2957967480d8710f'),
 ('public','staging_personal_exclusion_save_v12','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer','cb4a60e9d56174abdc4459a9888ed01d'),
 ('public','staging_personal_fact_record_v25','p_goal uuid, p_digest text, p_version integer, p_calendar integer, p_exclusion integer, p_day integer, p_slot integer, p_request uuid','ce6cb14fdf7eef5a3561d9e8bfccaf79'),
 ('public','staging_personal_goal_read_v5','','a55ca5cd6262e2591f8f780c16a0c782'),
 ('public','staging_personal_goal_save_v5','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb','5650da8cd6b4f0c26c911d8dfd098f0d'),
 ('public','staging_personal_next_week_v32','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_calendar_revision integer, p_start_date date, p_time_zone text','9677dbdd19fdcdcd71b92080dc1849ff'),
 ('public','staging_personal_shopping_read_v6','p_goal_revision uuid, p_version integer, p_from_day integer, p_day_count integer','88f5a4303000f164b49a5f51ff219769')
 ) x(ns,fn,args,hash) WHERE NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=x.ns AND p.proname=x.fn AND pg_get_function_identity_arguments(p.oid)=x.args AND md5(p.prosrc)=x.hash)) THEN RAISE EXCEPTION 'V46_BASE_CHANGED'; END IF;
END $$;

CREATE FUNCTION potok_nutrition.staging_snack_heads_v46() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE p jsonb;h jsonb;
BEGIN
 p:=potok_nutrition.staging_source_review_payload_v59();
 IF potok_food_evidence.digest_v1('potok-staging-source-review-v59',p)<>'7975ef65df3cc458f7d638c71fb5b8daf02c85a87d42f6a1f5dc847ef14d786c' OR (potok_nutrition.staging_source_review_status_v59(p)->>'nutrition')::int<>12 THEN RAISE EXCEPTION 'V46_SOURCE_REVIEW_REQUIRED';END IF;
 WITH ids AS (SELECT s,(s#>>'{proposal,canonicalFoodId}')::uuid id,s#>>'{proposal,foodState}' state FROM jsonb_array_elements(p->'newSources') s)
 SELECT jsonb_agg(jsonb_build_object('id',i.id,'state',i.state,'revision',e.revision_id,'digest',e.digest,'sourceDigest',e.source_digest,'canonicalRevision',c.revision_id,'canonicalDigest',c.digest,'per100',e.snapshot#>'{sourceProposal,numericInput,mappedDecimalText}') ORDER BY i.id,i.state)
 INTO h FROM ids i JOIN potok_food_evidence.exact_heads_v2 q ON q.canonical_food_id=i.id AND q.food_state=i.state
 JOIN potok_food_evidence.exact_revisions_v2 e ON e.revision_id=q.revision_id AND e.digest=q.digest
 JOIN potok_food_evidence.current_heads_v1 c ON c.canonical_food_id=i.id AND c.food_state=i.state AND c.target_kind='CANONICAL_REVIEWED_REVISION'
 JOIN potok_food_evidence.exact_sources_v2 x ON x.digest=e.source_digest AND x.canonical_revision_id=c.revision_id AND x.canonical_revision_digest=c.digest
 WHERE x.proposal->'numericInput'=i.s->'numericInput' AND x.proposal->'retainedSource'=i.s->'nutritionRetainedSource'
 AND potok_food_evidence.invalidated_v1('CANONICAL_REVIEWED_REVISION',c.revision_id) IS NULL
 AND NOT EXISTS(SELECT FROM potok_food_evidence.exact_events_v2 z WHERE z.kind='INVALIDATION' AND z.target_revision_id=e.revision_id);
 IF jsonb_array_length(h) IS DISTINCT FROM 12 THEN RAISE EXCEPTION 'V46_HEADS';END IF;
 RETURN h;
END $fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_snack_heads_v46() FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE potok_nutrition.staging_menu_catalog_cache_v46(
 revision text PRIMARY KEY CHECK(revision='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797'),
 catalog jsonb NOT NULL CHECK(jsonb_typeof(catalog)='array' AND jsonb_array_length(catalog)=192),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 new_heads jsonb NOT NULL CHECK(jsonb_typeof(new_heads)='array' AND jsonb_array_length(new_heads)=12),
 created_at timestamptz NOT NULL DEFAULT statement_timestamp());
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v46 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_menu_catalog_cache_v46 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_menu_catalog_cache_v46 FROM PUBLIC,anon,authenticated,service_role;
DO $build$
DECLARE delta jsonb:=$data${"catalog":[{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v45_veg_carrot","expensive":false,"id":"V45_VEG_CARROT","ingredients":[{"amount":"150.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw","unit":"g"}],"method":"Вымойте и очистите морковь, взвесьте съедобную часть и нарежьте брусочками.","name":"Морковь палочками","nutrition":{"calories":"61.500","carbs":"10.170","fat":"0.360","fiber":"4.200","protein":"1.395"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v45_veg_carrot","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v45_veg_cucumber","expensive":false,"id":"V45_VEG_CUCUMBER","ingredients":[{"amount":"150.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw","unit":"g"}],"method":"Вымойте огурец, удалите кончики, взвесьте и разрежьте вдоль на брусочки.","name":"Огурец палочками","nutrition":{"calories":"22.500","carbs":"4.695","fat":"0.165","fiber":"0.750","protein":"0.975"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v45_veg_cucumber","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v45_veg_celery","expensive":false,"id":"V45_VEG_CELERY","ingredients":[{"amount":"120.000","name":"Сельдерей стеблевой сырой, съедобная часть","sourceKey":"11143","state":"raw","unit":"g"}],"method":"Вымойте стебли, удалите жёсткие волокна и концы, взвесьте и нарежьте брусочками.","name":"Сельдерей палочками","nutrition":{"calories":"19.200","carbs":"1.644","fat":"0.204","fiber":"1.920","protein":"0.828"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v45_veg_celery","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":true,"dominantFamily":"v45_veg_mix","expensive":false,"id":"V45_VEG_MIX","ingredients":[{"amount":"80.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw","unit":"g"},{"amount":"80.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw","unit":"g"},{"amount":"80.000","name":"Сельдерей стеблевой сырой, съедобная часть","sourceKey":"11143","state":"raw","unit":"g"}],"method":"Вымойте овощи, очистите морковь, удалите жёсткие части сельдерея. Взвесьте каждый овощ и нарежьте брусочками.","name":"Овощные палочки: морковь, огурец и сельдерей","nutrition":{"calories":"57.600","carbs":"9.024","fat":"0.416","fiber":"3.920","protein":"1.816"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v45_veg_mix","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"3.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v45_toast_guac","expensive":false,"id":"V45_TOAST_GUAC","ingredients":[{"amount":"30.000","name":"Хлеб цельнозерновой пшеничный","sourceKey":"18075","state":"as-sold","unit":"g"},{"amount":"60.000","name":"Авокадо, мякоть","sourceKey":"09037","state":"raw","unit":"g"},{"amount":"50.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw","unit":"g"},{"amount":"10.000","name":"Сок лимона сырой","sourceKey":"09152","state":"raw","unit":"g"},{"amount":"2.000","name":"Чеснок очищенный","sourceKey":"11215","state":"raw","unit":"g"},{"amount":"2.000","name":"Перец чили красный, сырой","sourceKey":"11819","state":"raw","unit":"g"},{"amount":"5.000","name":"Кинза, свежие сырые листья","sourceKey":"11165","state":"raw","unit":"g"},{"amount":"0.500","name":"Соль","sourceKey":"02047","state":"as-sold","unit":"g"},{"amount":"0.200","name":"Перец чёрный молотый","sourceKey":"02030","state":"as-sold","unit":"g"}],"method":"Граммовки указаны на 1 тост. Для исходной партии на 3 порции умножьте их на три. Взвесьте продукты, разомните авокадо с соком лимона, добавьте мелко нарезанные чеснок, кинзу, чили, соль и перец. Подсушите хлеб без масла, выложите намазку и ломтики огурца на хлеб. При приготовлении партии разделите ингредиенты поровну.","name":"Цельнозерновой тост с гуакамоле и огурцом","nutrition":{"calories":"186.732","carbs":"15.222","fat":"9.976","fiber":"6.363","protein":"5.587"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v45_toast_guac","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["maintain","gain"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v45_omelet_roll","expensive":false,"id":"V45_OMELET_ROLL","ingredients":[{"amount":"75.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw","unit":"g"},{"amount":"60.000","name":"Красные томаты, сырые","sourceKey":"11529","state":"raw","unit":"g"},{"amount":"45.000","name":"Авокадо, мякоть","sourceKey":"09037","state":"raw","unit":"g"},{"amount":"6.000","name":"Сок лимона сырой","sourceKey":"09152","state":"raw","unit":"g"},{"amount":"8.000","name":"Петрушка свежая","sourceKey":"11297","state":"raw","unit":"g"},{"amount":"10.000","name":"Лук репчатый","sourceKey":"11282","state":"raw","unit":"g"},{"amount":"7.500","name":"Молоко 2%","sourceKey":"01174","state":"as-sold","unit":"g"},{"amount":"5.000","name":"Масло сливочное несолёное","sourceKey":"01145","state":"as-sold","unit":"g"},{"amount":"5.000","name":"Масло оливковое","sourceKey":"04053","state":"as-sold","unit":"g"},{"amount":"0.300","name":"Перец чёрный молотый","sourceKey":"02030","state":"as-sold","unit":"g"},{"amount":"0.900","name":"Соль","sourceKey":"02047","state":"as-sold","unit":"g"}],"method":"Граммовки указаны на один рулет. Для партии на два рулета удвойте их. Взбейте яйца с молоком, частью зелени, измельчённым репчатым луком, солью и перцем. Пожарьте тонкий омлет на небольшом огне с обоими видами масла. Если готовите партию, разделите массу и масло поровну. Полностью приготовьте яйца. Разложите помидор, авокадо, сбрызнутый лимонным соком, и оставшуюся петрушку на омлете, сверните рулетом.","name":"Ролл из омлета с авокадо и помидорами","nutrition":{"calories":"282.803","carbs":"4.859","fat":"23.151","fiber":"4.263","protein":"11.538"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":true,"referenceOnly":true,"repeatFamily":"v45_omelet_roll","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v46_fiber_bread","expensive":false,"id":"V46_FIBER_BREAD","ingredients":[{"amount":"20.000","name":"Клетчатка пшеничная (оболочка пшеничного зерна)","sourceKey":"RU_FIBER_WHEAT","state":"as-sold","unit":"g"},{"amount":"50.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw","unit":"g"},{"amount":"50.000","name":"Кефир натуральный 2,5%, справочный образец","sourceKey":"FINELI3858","state":"as-sold","unit":"g"},{"amount":"2.300","name":"Разрыхлитель теста фосфатный","sourceKey":"18370","state":"as-sold","unit":"g"}],"method":"Взвесьте яйцо без скорлупы, кефир, клетчатку и разрыхлитель. Размешайте до однородной массы. Переложите в подходящую для микроволновки чашку и готовьте около 3–3,5 минуты на высокой мощности, до полной готовности яйца и схватывания центра. Дайте остыть, выньте и нарежьте. Это одна порция; количество продуктов задано в граммах.","name":"ПП-хлеб с пшеничной клетчаткой в микроволновке","nutrition":{"calories":"127.173","carbs":"5.760","fat":"6.605","fiber":"10.205","protein":"10.837"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":true,"referenceOnly":true,"repeatFamily":"v46_fiber_bread","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v46_bean_roll","expensive":false,"id":"V46_BEAN_ROLL","ingredients":[{"amount":"49.000","name":"Тортилья пшеничная готовая","sourceKey":"18970","state":"as-sold","unit":"g"},{"amount":"40.000","name":"Фасоль красная консервированная, без жидкости","sourceKey":"16145","state":"as-sold","unit":"g"},{"amount":"70.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw","unit":"g"},{"amount":"60.000","name":"Красные томаты, сырые","sourceKey":"11529","state":"raw","unit":"g"},{"amount":"20.000","name":"Салат листовой зелёный, сырой","sourceKey":"11253","state":"raw","unit":"g"},{"amount":"20.000","name":"Лук красный сырой, съедобная часть","sourceKey":"FDC790577","state":"raw","unit":"g"},{"amount":"30.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw","unit":"g"},{"amount":"6.000","name":"Петрушка свежая","sourceKey":"11297","state":"raw","unit":"g"},{"amount":"3.000","name":"Чеснок очищенный","sourceKey":"11215","state":"raw","unit":"g"},{"amount":"0.500","name":"Соль","sourceKey":"02047","state":"as-sold","unit":"g"}],"method":"Граммовки на один ролл. Для двух порций удвойте их. Слейте жидкость с фасоли и взвесьте бобы. Разомните с чесноком и солью. Вымойте и нарежьте овощи, листья салата и петрушку. При необходимости прогрейте тортилью по инструкции упаковки, намажьте фасолевой пастой, выложите овощи и заверните.","name":"Постный ролл с красной фасолью и свежими овощами","nutrition":{"calories":"247.160","carbs":"38.172","fat":"4.516","fiber":"6.247","protein":"9.208"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":false,"referenceOnly":true,"repeatFamily":"v46_bean_roll","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"7.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v46_tuna_toast","expensive":false,"id":"V46_TUNA_TOAST","ingredients":[{"amount":"25.000","name":"Тунец светлый в воде, слитый","sourceKey":"15184","state":"as-sold","unit":"g"},{"amount":"12.000","name":"Морковь отварная","sourceKey":"11125","state":"cooked","unit":"g"},{"amount":"14.000","name":"Яйцо варёное, без скорлупы","sourceKey":"01129","state":"cooked","unit":"g"},{"amount":"12.000","name":"Огурцы маринованные в уксусе, без заливки","sourceKey":"FDC2666747","state":"as-sold","unit":"g"},{"amount":"2.000","name":"Укроп свежий","sourceKey":"02045","state":"raw","unit":"g"},{"amount":"32.000","name":"Хлеб ржаной, справочный образец","sourceKey":"18060","state":"as-sold","unit":"g"},{"amount":"2.000","name":"Сметана натуральная ~19,35%, справочный образец","sourceKey":"01056","state":"as-sold","unit":"g"},{"amount":"2.000","name":"Майонез пониженной калорийности","sourceKey":"42138","state":"as-sold","unit":"g"},{"amount":"1.000","name":"Горчица дижонская, справочный образец","sourceKey":"FDC2138853","state":"as-sold","unit":"g"}],"method":"Граммовки на один тост; для исходной партии на семь порций умножьте их на семь. Слейте жидкость с тунца, взвесьте и разомните вилкой. Сварите яйцо вкрутую и морковь, взвешивайте после приготовления. Нарежьте огурец, укроп, яйцо и морковь. Смешайте сметану, лёгкий майонез и дижонскую горчицу с начинкой. Подсушите хлеб без масла, намажьте. При готовке партии распределите намазку поровну на семь ломтиков.","name":"Ржаной тост с намазкой из тунца и яйца","nutrition":{"calories":"152.420","carbs":"14.949","fat":"3.843","fiber":"2.474","protein":"11.301"},"porridge":false,"portionKind":"fixed","produceSource":true,"proteinGroup":null,"proteinSource":true,"referenceOnly":true,"repeatFamily":"v46_tuna_toast","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false},{"allowedGoals":["maintain","gain"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","breakfastCompanion":false,"cutEligible":false,"dominantFamily":"v46_cheese_waffle","expensive":false,"id":"V46_CHEESE_WAFFLE","ingredients":[{"amount":"75.000","name":"Чеддер, справочный твёрдый сыр","sourceKey":"01009","state":"as-sold","unit":"g"},{"amount":"30.000","name":"Мука рисовая белая, необогащённая","sourceKey":"20061","state":"dry","unit":"g"},{"amount":"50.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw","unit":"g"},{"amount":"40.000","name":"Творог мягкий обезжиренный натуральный","sourceKey":"FDC2185735","state":"as-sold","unit":"g"},{"amount":"2.300","name":"Разрыхлитель теста фосфатный","sourceKey":"18370","state":"as-sold","unit":"g"},{"amount":"0.500","name":"Соль","sourceKey":"02047","state":"as-sold","unit":"g"}],"method":"Граммовки на одну порцию, для партии из двух порций удвойте. Натрите сыр, смешайте с яйцом, мягким творогом и солью, затем вмешайте рисовую муку с разрыхлителем. Разогрейте вафельницу с антипригарным покрытием, распределите тесто, готовьте около пяти минут до полной готовности и золотистой корочки без добавления масла. Разделите готовую партию пополам, если готовите две порции.","name":"Сырные вафли с мягким творогом","nutrition":{"calories":"506.673","carbs":"27.958","fat":"30.164","fiber":"0.725","protein":"29.220"},"porridge":false,"portionKind":"fixed","produceSource":false,"proteinGroup":null,"proteinSource":true,"referenceOnly":true,"repeatFamily":"v46_cheese_waffle","reusable":true,"role":"EXTRA","snackEligible":true,"specialty":false}],"recipes":[{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","cutEligible":true,"dominantFamily":"v45_veg_carrot","id":"V45_VEG_CARROT","ingredients":[{"grams":"150.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw"}],"method":"Вымойте и очистите морковь, взвесьте съедобную часть и нарежьте брусочками.","name":"Морковь палочками","nutrition":{"calories":"61.500","carbs":"10.170","fat":"0.360","fiber":"4.200","protein":"1.395"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v45_veg_carrot","role":"EXTRA","sourceUrl":"https://fdc.nal.usda.gov/fdc-datasets/SR-Legacy-Archive/sr28abbr.zip","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","cutEligible":true,"dominantFamily":"v45_veg_cucumber","id":"V45_VEG_CUCUMBER","ingredients":[{"grams":"150.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw"}],"method":"Вымойте огурец, удалите кончики, взвесьте и разрежьте вдоль на брусочки.","name":"Огурец палочками","nutrition":{"calories":"22.500","carbs":"4.695","fat":"0.165","fiber":"0.750","protein":"0.975"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v45_veg_cucumber","role":"EXTRA","sourceUrl":"https://fdc.nal.usda.gov/fdc-datasets/SR-Legacy-Archive/sr28abbr.zip","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","cutEligible":true,"dominantFamily":"v45_veg_celery","id":"V45_VEG_CELERY","ingredients":[{"grams":"120.000","name":"Сельдерей стеблевой сырой, съедобная часть","sourceKey":"11143","state":"raw"}],"method":"Вымойте стебли, удалите жёсткие волокна и концы, взвесьте и нарежьте брусочками.","name":"Сельдерей палочками","nutrition":{"calories":"19.200","carbs":"1.644","fat":"0.204","fiber":"1.920","protein":"0.828"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v45_veg_celery","role":"EXTRA","sourceUrl":"https://fdc.nal.usda.gov/fdc-datasets/SR-Legacy-Archive/sr28abbr.zip","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","cut","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","cutEligible":true,"dominantFamily":"v45_veg_mix","id":"V45_VEG_MIX","ingredients":[{"grams":"80.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw"},{"grams":"80.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw"},{"grams":"80.000","name":"Сельдерей стеблевой сырой, съедобная часть","sourceKey":"11143","state":"raw"}],"method":"Вымойте овощи, очистите морковь, удалите жёсткие части сельдерея. Взвесьте каждый овощ и нарежьте брусочками.","name":"Овощные палочки: морковь, огурец и сельдерей","nutrition":{"calories":"57.600","carbs":"9.024","fat":"0.416","fiber":"3.920","protein":"1.816"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v45_veg_mix","role":"EXTRA","sourceUrl":"https://fdc.nal.usda.gov/fdc-datasets/SR-Legacy-Archive/sr28abbr.zip","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"3.000","cutEligible":false,"dominantFamily":"v45_toast_guac","id":"V45_TOAST_GUAC","ingredients":[{"grams":"90.000","name":"Хлеб цельнозерновой пшеничный","sourceKey":"18075","state":"as-sold"},{"grams":"180.000","name":"Авокадо, мякоть","sourceKey":"09037","state":"raw"},{"grams":"150.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw"},{"grams":"30.000","name":"Сок лимона сырой","sourceKey":"09152","state":"raw"},{"grams":"6.000","name":"Чеснок очищенный","sourceKey":"11215","state":"raw"},{"grams":"6.000","name":"Перец чили красный, сырой","sourceKey":"11819","state":"raw"},{"grams":"15.000","name":"Кинза, свежие сырые листья","sourceKey":"11165","state":"raw"},{"grams":"1.500","name":"Соль","sourceKey":"02047","state":"as-sold"},{"grams":"0.600","name":"Перец чёрный молотый","sourceKey":"02030","state":"as-sold"}],"method":"Граммовки указаны на 1 тост. Для исходной партии на 3 порции умножьте их на три. Взвесьте продукты, разомните авокадо с соком лимона, добавьте мелко нарезанные чеснок, кинзу, чили, соль и перец. Подсушите хлеб без масла, выложите намазку и ломтики огурца на хлеб. При приготовлении партии разделите ингредиенты поровну.","name":"Цельнозерновой тост с гуакамоле и огурцом","nutrition":{"calories":"186.732","carbs":"15.222","fat":"9.976","fiber":"6.363","protein":"5.587"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v45_toast_guac","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/145709-tosty-s-guakamole-i-ogurtsom","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["maintain","gain"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","cutEligible":false,"dominantFamily":"v45_omelet_roll","id":"V45_OMELET_ROLL","ingredients":[{"grams":"150.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw"},{"grams":"120.000","name":"Красные томаты, сырые","sourceKey":"11529","state":"raw"},{"grams":"90.000","name":"Авокадо, мякоть","sourceKey":"09037","state":"raw"},{"grams":"12.000","name":"Сок лимона сырой","sourceKey":"09152","state":"raw"},{"grams":"16.000","name":"Петрушка свежая","sourceKey":"11297","state":"raw"},{"grams":"20.000","name":"Лук репчатый","sourceKey":"11282","state":"raw"},{"grams":"15.000","name":"Молоко 2%","sourceKey":"01174","state":"as-sold"},{"grams":"10.000","name":"Масло сливочное несолёное","sourceKey":"01145","state":"as-sold"},{"grams":"10.000","name":"Масло оливковое","sourceKey":"04053","state":"as-sold"},{"grams":"0.600","name":"Перец чёрный молотый","sourceKey":"02030","state":"as-sold"},{"grams":"1.800","name":"Соль","sourceKey":"02047","state":"as-sold"}],"method":"Граммовки указаны на один рулет. Для партии на два рулета удвойте их. Взбейте яйца с молоком, частью зелени, измельчённым репчатым луком, солью и перцем. Пожарьте тонкий омлет на небольшом огне с обоими видами масла. Если готовите партию, разделите массу и масло поровну. Полностью приготовьте яйца. Разложите помидор, авокадо, сбрызнутый лимонным соком, и оставшуюся петрушку на омлете, сверните рулетом.","name":"Ролл из омлета с авокадо и помидорами","nutrition":{"calories":"282.803","carbs":"4.859","fat":"23.151","fiber":"4.263","protein":"11.538"},"produceSource":true,"proteinGroup":null,"proteinSource":true,"repeatFamily":"v45_omelet_roll","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/125841-rolly-iz-omleta-s-avokado-pomidorami-i-zelenyu","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"1.000","cutEligible":false,"dominantFamily":"v46_fiber_bread","id":"V46_FIBER_BREAD","ingredients":[{"grams":"20.000","name":"Клетчатка пшеничная (оболочка пшеничного зерна)","sourceKey":"RU_FIBER_WHEAT","state":"as-sold"},{"grams":"50.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw"},{"grams":"50.000","name":"Кефир натуральный 2,5%, справочный образец","sourceKey":"FINELI3858","state":"as-sold"},{"grams":"2.300","name":"Разрыхлитель теста фосфатный","sourceKey":"18370","state":"as-sold"}],"method":"Взвесьте яйцо без скорлупы, кефир, клетчатку и разрыхлитель. Размешайте до однородной массы. Переложите в подходящую для микроволновки чашку и готовьте около 3–3,5 минуты на высокой мощности, до полной готовности яйца и схватывания центра. Дайте остыть, выньте и нарежьте. Это одна порция; количество продуктов задано в граммах.","name":"ПП-хлеб с пшеничной клетчаткой в микроволновке","nutrition":{"calories":"127.173","carbs":"5.760","fat":"6.605","fiber":"10.205","protein":"10.837"},"produceSource":false,"proteinGroup":null,"proteinSource":true,"repeatFamily":"v46_fiber_bread","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/150418-pp-hleb-v-mikrovolnovke","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","cutEligible":false,"dominantFamily":"v46_bean_roll","id":"V46_BEAN_ROLL","ingredients":[{"grams":"98.000","name":"Тортилья пшеничная готовая","sourceKey":"18970","state":"as-sold"},{"grams":"80.000","name":"Фасоль красная консервированная, без жидкости","sourceKey":"16145","state":"as-sold"},{"grams":"140.000","name":"Огурец сырой с кожурой","sourceKey":"11205","state":"raw"},{"grams":"120.000","name":"Красные томаты, сырые","sourceKey":"11529","state":"raw"},{"grams":"40.000","name":"Салат листовой зелёный, сырой","sourceKey":"11253","state":"raw"},{"grams":"40.000","name":"Лук красный сырой, съедобная часть","sourceKey":"FDC790577","state":"raw"},{"grams":"60.000","name":"Очищенная сырая морковь","sourceKey":"11124","state":"raw"},{"grams":"12.000","name":"Петрушка свежая","sourceKey":"11297","state":"raw"},{"grams":"6.000","name":"Чеснок очищенный","sourceKey":"11215","state":"raw"},{"grams":"1.000","name":"Соль","sourceKey":"02047","state":"as-sold"}],"method":"Граммовки на один ролл. Для двух порций удвойте их. Слейте жидкость с фасоли и взвесьте бобы. Разомните с чесноком и солью. Вымойте и нарежьте овощи, листья салата и петрушку. При необходимости прогрейте тортилью по инструкции упаковки, намажьте фасолевой пастой, выложите овощи и заверните.","name":"Постный ролл с красной фасолью и свежими овощами","nutrition":{"calories":"247.160","carbs":"38.172","fat":"4.516","fiber":"6.247","protein":"9.208"},"produceSource":true,"proteinGroup":null,"proteinSource":false,"repeatFamily":"v46_bean_roll","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/149381-postnyy-roll","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["loss","maintain","gain","recomposition"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"7.000","cutEligible":false,"dominantFamily":"v46_tuna_toast","id":"V46_TUNA_TOAST","ingredients":[{"grams":"175.000","name":"Тунец светлый в воде, слитый","sourceKey":"15184","state":"as-sold"},{"grams":"84.000","name":"Морковь отварная","sourceKey":"11125","state":"cooked"},{"grams":"98.000","name":"Яйцо варёное, без скорлупы","sourceKey":"01129","state":"cooked"},{"grams":"84.000","name":"Огурцы маринованные в уксусе, без заливки","sourceKey":"FDC2666747","state":"as-sold"},{"grams":"14.000","name":"Укроп свежий","sourceKey":"02045","state":"raw"},{"grams":"224.000","name":"Хлеб ржаной, справочный образец","sourceKey":"18060","state":"as-sold"},{"grams":"14.000","name":"Сметана натуральная ~19,35%, справочный образец","sourceKey":"01056","state":"as-sold"},{"grams":"14.000","name":"Майонез пониженной калорийности","sourceKey":"42138","state":"as-sold"},{"grams":"7.000","name":"Горчица дижонская, справочный образец","sourceKey":"FDC2138853","state":"as-sold"}],"method":"Граммовки на один тост; для исходной партии на семь порций умножьте их на семь. Слейте жидкость с тунца, взвесьте и разомните вилкой. Сварите яйцо вкрутую и морковь, взвешивайте после приготовления. Нарежьте огурец, укроп, яйцо и морковь. Смешайте сметану, лёгкий майонез и дижонскую горчицу с начинкой. Подсушите хлеб без масла, намажьте. При готовке партии распределите намазку поровну на семь ломтиков.","name":"Ржаной тост с намазкой из тунца и яйца","nutrition":{"calories":"152.420","carbs":"14.949","fat":"3.843","fiber":"2.474","protein":"11.301"},"produceSource":true,"proteinGroup":null,"proteinSource":true,"repeatFamily":"v46_tuna_toast","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/147360-zakuska-iz-tuntsa","status":"REFERENCE_REVIEW_ONLY","testEnabled":true},{"allowedGoals":["maintain","gain"],"allowedMealTypes":["snack"],"anchor":"NONE","baseServings":"2.000","cutEligible":false,"dominantFamily":"v46_cheese_waffle","id":"V46_CHEESE_WAFFLE","ingredients":[{"grams":"150.000","name":"Чеддер, справочный твёрдый сыр","sourceKey":"01009","state":"as-sold"},{"grams":"60.000","name":"Мука рисовая белая, необогащённая","sourceKey":"20061","state":"dry"},{"grams":"100.000","name":"Яйца сырые без скорлупы","sourceKey":"01123","state":"raw"},{"grams":"80.000","name":"Творог мягкий обезжиренный натуральный","sourceKey":"FDC2185735","state":"as-sold"},{"grams":"4.600","name":"Разрыхлитель теста фосфатный","sourceKey":"18370","state":"as-sold"},{"grams":"1.000","name":"Соль","sourceKey":"02047","state":"as-sold"}],"method":"Граммовки на одну порцию, для партии из двух порций удвойте. Натрите сыр, смешайте с яйцом, мягким творогом и солью, затем вмешайте рисовую муку с разрыхлителем. Разогрейте вафельницу с антипригарным покрытием, распределите тесто, готовьте около пяти минут до полной готовности и золотистой корочки без добавления масла. Разделите готовую партию пополам, если готовите две порции.","name":"Сырные вафли с мягким творогом","nutrition":{"calories":"506.673","carbs":"27.958","fat":"30.164","fiber":"0.725","protein":"29.220"},"produceSource":false,"proteinGroup":null,"proteinSource":true,"repeatFamily":"v46_cheese_waffle","role":"EXTRA","sourceUrl":"https://www.edimdoma.ru/retsepty/144798-dieticheskie-syrnye-vafli","status":"REFERENCE_REVIEW_ONLY","testEnabled":true}]}$data$::jsonb;b record;c jsonb;p jsonb;cp jsonb;r jsonb;a jsonb;compiled jsonb;new_heads jsonb;new_links jsonb;
BEGIN
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v44('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a',true);
 new_heads:=potok_nutrition.staging_snack_heads_v46();
 SELECT jsonb_agg(jsonb_build_object('key',n->>'key','kind','LINKED_CURRENT_SOURCE','state',h->>'state','foodId',h->>'id','digest',h->>'digest','revision',h->>'revision','canonicalDigest',h->>'canonicalDigest','canonicalRevision',h->>'canonicalRevision','values',h->'per100') ORDER BY n->>'key') INTO new_links FROM jsonb_array_elements(potok_nutrition.staging_source_review_payload_v59()->'newSources') n JOIN jsonb_array_elements(new_heads) h ON h->>'id'=n#>>'{proposal,canonicalFoodId}' AND h->>'state'=n#>>'{proposal,foodState}';
 IF jsonb_array_length(new_links) IS DISTINCT FROM 12 THEN RAISE EXCEPTION 'V46_LINKS';END IF;
 c:=b.catalog||(delta->'catalog');p:=jsonb_set(jsonb_set(b.payload,'{recipes}',(b.payload->'recipes')||(delta->'recipes')),'{linkedSources}',(b.payload->'linkedSources')||new_links);
 IF (SELECT count(DISTINCT k) FROM (SELECT value->>'key' k FROM jsonb_array_elements(p->'linkedSources') UNION ALL SELECT value->>'key' FROM jsonb_array_elements(p->'newSources')) x)<>jsonb_array_length(p->'linkedSources')+jsonb_array_length(p->'newSources') THEN RAISE EXCEPTION 'V46_DUPLICATE_SOURCE';END IF;
 IF jsonb_array_length(c)<>192 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(c))<>192 OR potok_food_evidence.digest_v1('potok-staging-full-catalog-v46',c)<>'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797' THEN RAISE EXCEPTION 'V46_CATALOG_DIGEST';END IF;
 -- Reuse exact food heads including the already approved Stage-only reference curd; no new source rows.
 cp:=jsonb_build_object('linkedSources',p->'linkedSources'||coalesce((SELECT jsonb_agg(jsonb_build_object('key',n->>'key','kind','LINKED_CURRENT_SOURCE','state',h->>'state','foodId',h->>'id','digest',h->>'digest','revision',h->>'revision','canonicalDigest',h->>'canonicalDigest','canonicalRevision',h->>'canonicalRevision','values',h->'per100')) FROM jsonb_array_elements(b.payload->'newSources') n JOIN jsonb_array_elements(b.heads) h ON h->>'id'=n#>>'{proposal,canonicalFoodId}' AND h->>'state'=n#>>'{proposal,foodState}' AND h->'per100'=n#>'{numericInput,mappedDecimalText}'),'[]'::jsonb),'newSources','[]'::jsonb);
 FOR r IN SELECT value FROM jsonb_array_elements(delta->'recipes') LOOP
  SELECT value INTO STRICT a FROM jsonb_array_elements(delta->'catalog') WHERE value->>'id'=r->>'id';compiled:=potok_nutrition.staging_component_compile_v2(cp,r);
  IF (SELECT jsonb_object_agg(k,a->k) FROM jsonb_object_keys(compiled) k) IS DISTINCT FROM compiled THEN RAISE EXCEPTION 'V46_COMPILE_MISMATCH %',r->>'id';END IF;
 END LOOP;
 INSERT INTO potok_nutrition.staging_menu_catalog_cache_v46(revision,catalog,payload,new_heads) VALUES('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',c,p,new_heads);
END $build$;
CREATE TRIGGER staging_menu_cache_seal_v46 BEFORE INSERT OR UPDATE OR DELETE ON potok_nutrition.staging_menu_catalog_cache_v46 FOR EACH ROW EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
CREATE TRIGGER staging_menu_cache_no_truncate_v46 BEFORE TRUNCATE ON potok_nutrition.staging_menu_catalog_cache_v46 FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.staging_menu_cache_seal_v34();
CREATE FUNCTION potok_nutrition.staging_menu_cache_read_v46(p_revision text,p_verify_heads boolean)
RETURNS TABLE(catalog jsonb,payload jsonb,heads jsonb) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r potok_nutrition.staging_menu_catalog_cache_v46%ROWTYPE;b record;h jsonb;
BEGIN
 IF p_verify_heads IS NULL THEN RAISE EXCEPTION 'V46_SCOPE';END IF;
 IF p_revision IS DISTINCT FROM 'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797' THEN RETURN QUERY SELECT x.catalog,x.payload,x.heads FROM potok_nutrition.staging_menu_cache_read_v44(p_revision,p_verify_heads) x;RETURN;END IF;
 SELECT * INTO STRICT r FROM potok_nutrition.staging_menu_catalog_cache_v46 x WHERE x.revision=p_revision;
 SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v44('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a',p_verify_heads);
 IF (SELECT jsonb_agg(x.val ORDER BY x.ix) FROM jsonb_array_elements(r.catalog) WITH ORDINALITY x(val,ix) WHERE x.ix<=182) IS DISTINCT FROM b.catalog THEN RAISE EXCEPTION 'V46_BASE_DRIFT';END IF;
 IF p_verify_heads THEN
  h:=potok_nutrition.staging_snack_heads_v46();
  IF h IS DISTINCT FROM r.new_heads THEN RAISE EXCEPTION 'V46_SOURCE_CHANGED';END IF;
  SELECT jsonb_agg(x ORDER BY x->>'id',x->>'state') INTO h FROM jsonb_array_elements(b.heads||h) x;
  IF jsonb_array_length(h) IS DISTINCT FROM 171 OR (SELECT count(DISTINCT (x->>'id',x->>'state')) FROM jsonb_array_elements(h) x)<>171 THEN RAISE EXCEPTION 'V46_HEAD_COUNT';END IF;
 END IF;
 RETURN QUERY SELECT r.catalog,r.payload,h;
END $fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_menu_cache_read_v46(text,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_snack_bread_fruit_v46(a jsonb,b jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(a->>'id'='V46_FIBER_BREAD' AND a->>'id'<>b->>'id' AND a->'allowedMealTypes'?'snack' AND a->>'snackEligible'='true' AND a->>'porridge'='false' AND a->>'role'='EXTRA' AND a->>'anchor'='NONE' AND COALESCE(a->>'dishKind','') NOT IN ('SOUP','SMOOTHIE') AND b->>'id' IN ('V44_FR_APPLE','V44_FR_PEAR','V44_FR_ORANGE','V44_FR_KIWI','V44_FR_BANANA','V44_FR_STRAWBERRY') AND b->>'role'='EXTRA' AND b->>'anchor'='NONE' AND b->'allowedMealTypes'='["snack"]'::jsonb AND b->>'produceSource'='true' AND b->>'proteinSource'='false' AND b->>'snackEligible'='true' AND b->>'porridge'='false' AND COALESCE(b->>'dishKind','') NOT IN ('SOUP','SMOOTHIE'),false)
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_snack_bread_fruit_v46(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_snack_vegetable_pair_v45(a jsonb,b jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $fn$
 SELECT COALESCE(a->>'id' IN ('D18','Q1','Q2','Q6','Q10','Q11','OLD122','B14','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','2625d36f-2671-5f16-b50e-333f87a6b4fb','V45_OMELET_ROLL','V46_TUNA_TOAST','V46_BEAN_ROLL','V46_FIBER_BREAD') AND a->>'id'<>b->>'id' AND a->'allowedMealTypes'?'snack' AND a->>'snackEligible'='true' AND a->>'porridge'='false' AND COALESCE(a->>'dishKind','') NOT IN ('SOUP','SMOOTHIE') AND ((a->>'role'='EXTRA' AND a->>'anchor'='NONE') OR (a->>'role'='MAIN_COMPONENT' AND a->>'anchor'='COMPLETE'))
 AND b->>'id' IN ('V45_VEG_CARROT','V45_VEG_CUCUMBER','V45_VEG_CELERY','V45_VEG_MIX') AND b->>'role'='EXTRA' AND b->>'anchor'='NONE' AND b->'allowedMealTypes'='["snack"]'::jsonb AND b->>'produceSource'='true' AND b->>'proteinSource'='false' AND b->>'snackEligible'='true' AND b->>'porridge'='false' AND COALESCE(b->>'dishKind','') NOT IN ('SOUP','SMOOTHIE')
 AND NOT (a->>'id' IN ('Q2','V46_TUNA_TOAST','V46_BEAN_ROLL') AND b->>'id' IN ('V45_VEG_CARROT','V45_VEG_MIX') OR a->>'id' IN ('Q6','Q10','Q11','OLD122','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','2625d36f-2671-5f16-b50e-333f87a6b4fb','V46_TUNA_TOAST','V46_BEAN_ROLL') AND b->>'id' IN ('V45_VEG_CUCUMBER','V45_VEG_MIX')),false)
$fn$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_snack_vegetable_pair_v45(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_catalog_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT catalog FROM potok_nutrition.staging_menu_cache_read_v46(revision,false)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_heads_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT heads FROM potok_nutrition.staging_menu_cache_read_v46(revision,true)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_breakfast_payload_v33(revision text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT payload FROM potok_nutrition.staging_menu_cache_read_v46(revision,false)
$function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_meal_structure_v35(rs jsonb, p jsonb, meal text, catalog_size integer)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE n integer:=jsonb_array_length(rs); first_r jsonb:=rs->0; second_r jsonb:=rs->1; r jsonb; i integer; s integer:=0; v integer:=0; soups integer:=0; salads integer:=0; prod boolean:=false; main_soup boolean:=false; sm jsonb; companion jsonb;
BEGIN
 IF meal='breakfast' THEN
  -- One trailing drink may enrich a valid food plate, not define its identity.
  IF rs->(n-1)->>'role'='BEVERAGE' THEN
   r:=rs->(n-1);
   IF n<2 OR p->(n-1)->>'twelfths' IS DISTINCT FROM '12' OR r->>'portionKind' IS DISTINCT FROM 'fixed' OR r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes' ? 'breakfast',false) OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR COALESCE(r->>'dishKind','') IN ('SOUP','SMOOTHIE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
   n:=n-1;
  END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(rs) WITH ORDINALITY a(x,idx) WHERE idx<=n AND x->>'role'='BEVERAGE') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'anchor' IS DISTINCT FROM 'COMPLETE' OR NOT COALESCE(first_r->'allowedMealTypes'?'breakfast',false) THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  IF first_r->>'porridge'='true' THEN
   IF n<>2 OR second_r->>'breakfastCompanion' IS DISTINCT FROM 'true' OR p#>>'{1,twelfths}' IS DISTINCT FROM '12' THEN RAISE EXCEPTION 'V4_BREAKFAST_COMPANION'; END IF;
  ELSIF n=2 THEN
   IF first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'proteinSource' IS DISTINCT FROM 'true'::jsonb OR NOT (first_r->>'id' IN ('0c4bf1a0-a55f-5b45-a5bc-480c628b5044','a99a71af-9857-5c43-ab95-ea916b2d2ade','ea472747-0761-57c4-8b93-ff5c3e1b370f','225e698e-5029-5b09-b977-cfd8ec4f9335','a5ac2c45-909a-51ce-b91e-885ed1b7ee64','B14','D34','OLD022','OLD024','OLD025') OR COALESCE(first_r->'savoryBreakfast'='true'::jsonb,false)) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'breakfast') THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
  ELSIF n<>1 OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_BREAKFAST'; END IF;
 ELSIF meal='snack' THEN
  IF n=1 THEN
   IF first_r->>'snackEligible' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7' OR first_r->>'role'='BEVERAGE' THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   IF first_r->>'dishKind'='SMOOTHIE' AND (NOT potok_nutrition.staging_smoothie_v35(first_r) OR first_r->'companionRequired' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
  ELSIF n=2 THEN
   IF first_r->>'dishKind'='SMOOTHIE' OR second_r->>'dishKind'='SMOOTHIE' THEN
    IF first_r->>'dishKind'='SMOOTHIE' THEN sm:=first_r;companion:=second_r; ELSE sm:=second_r;companion:=first_r; END IF;
    IF NOT potok_nutrition.staging_smoothie_v35(sm) OR companion->>'id' IN ('OLD066','Q9') OR COALESCE(companion->>'dishKind','') IN ('SOUP','SMOOTHIE') OR NOT COALESCE(companion->'allowedMealTypes'?'snack',false) OR companion->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR companion->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((companion->>'role'='EXTRA' AND companion->>'anchor'='NONE') OR (companion->>'role'='MAIN_COMPONENT' AND companion->>'anchor'='COMPLETE'),false) OR NOT (CASE sm->>'smoothieKind' WHEN 'fruit' THEN companion->>'id' IN ('Q3','Q4','Q5','Q8','V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD','e73bd691-ae63-5583-b4c5-cc00a11c9e1f','448e0ba3-30ab-53ee-b288-99e699d8e23f','REFERENCE_SINGLE_WALNUT_30G','D18') WHEN 'savory' THEN companion->>'id' IN ('D18','OLD122','B14','Q2','Q6','Q10','Q11','REFERENCE_SINGLE_WALNUT_30G') ELSE false END) THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   ELSIF potok_nutrition.staging_snack_fruit_pair_v44(first_r,second_r) OR potok_nutrition.staging_snack_vegetable_pair_v45(first_r,second_r) OR potok_nutrition.staging_snack_bread_fruit_v46(first_r,second_r) THEN NULL;
   ELSE
    IF first_r->>'id' NOT IN ('2625d36f-2671-5f16-b50e-333f87a6b4fb','5bcd8e31-53f4-5f25-a81e-8d1b87c5336b','B14','D18','OLD122','Q2','Q6','Q10','Q11') OR NOT COALESCE(first_r->'allowedMealTypes'?'snack',false) OR first_r->'snackEligible' IS DISTINCT FROM 'true'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE((first_r->>'role'='EXTRA' AND first_r->>'anchor'='NONE') OR (first_r->>'role'='MAIN_COMPONENT' AND first_r->>'anchor'='COMPLETE'),false) OR NOT potok_nutrition.staging_salad_companion_v35(second_r,'snack') THEN RAISE EXCEPTION 'V4_SNACK'; END IF;
   END IF;
  ELSE RAISE EXCEPTION 'V4_SNACK'; END IF;
 ELSE
  IF first_r->>'role' IS DISTINCT FROM 'MAIN_COMPONENT' OR first_r->>'proteinSource' IS DISTINCT FROM 'true' OR NOT COALESCE(first_r->'allowedMealTypes'?meal OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7',false) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  main_soup:=COALESCE(first_r->>'dishKind'='SOUP',false);
  IF main_soup AND (meal<>'lunch' OR first_r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR first_r->'snackEligible' IS DISTINCT FROM 'false'::jsonb) THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  prod:=COALESCE(first_r->'produceSource'='true'::jsonb,false);
  IF n>1 THEN
   FOR i IN 1..n-1 LOOP
    r:=rs->i;
    IF r->>'anchor' IS DISTINCT FROM 'NONE' OR NOT COALESCE(r->'allowedMealTypes'?meal,false) OR r->>'dishKind'='SMOOTHIE' THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
    prod:=prod OR COALESCE(r->'produceSource'='true'::jsonb,false);
    IF r->>'dishKind'='SOUP' THEN
     IF meal<>'lunch' OR main_soup OR first_r->>'id'='OLD066' OR first_r->'porridge' IS DISTINCT FROM 'false'::jsonb OR NOT COALESCE(first_r->'allowedMealTypes'?'lunch',false) OR r->'allowedMealTypes' IS DISTINCT FROM '["lunch"]'::jsonb OR r->>'role' IS DISTINCT FROM 'VEGETABLE_SIDE' OR r->'produceSource' IS DISTINCT FROM 'true'::jsonb OR r->'proteinSource' IS DISTINCT FROM 'false'::jsonb OR r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     soups:=soups+1; v:=v+1;
    ELSIF r->>'role'='CARB_SIDE' THEN
     IF (main_soup OR EXISTS(SELECT FROM jsonb_array_elements(rs) x WHERE x->>'dishKind'='SOUP')) AND (r->'porridge' IS DISTINCT FROM 'false'::jsonb OR r->'snackEligible' IS DISTINCT FROM 'false'::jsonb OR r->>'id' IN ('OLD066','Q9')) THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     s:=s+1;
    ELSIF r->>'role' IN ('VEGETABLE_SIDE','SALAD') THEN
     IF main_soup AND NOT potok_nutrition.staging_salad_companion_v35(r,'lunch') THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
     v:=v+1;
    ELSE RAISE EXCEPTION 'V4_SIDE'; END IF;
   END LOOP;
  END IF;
  IF first_r->>'anchor'='COMPLETE' THEN IF n<>1 OR first_r->>'produceSource' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'V4_MAIN'; END IF;
  ELSIF first_r->>'anchor'='PARTIAL' THEN IF n<2 OR s>1 OR v>1 OR soups>1 OR NOT prod THEN RAISE EXCEPTION 'V4_SIDE'; END IF;
  ELSE RAISE EXCEPTION 'V4_MAIN'; END IF;
 END IF;
END $function$;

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
 IF jsonb_array_length(catalog) NOT IN (182,192) THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V44_FR_APPLE','V44_FR_PEAR','V44_FR_ORANGE','V44_FR_KIWI','V44_FR_BANANA','V44_FR_STRAWBERRY','V44_SN_PEAR_CURD','V44_SN_KIWI_CURD','V44_SN_ORANGE_CURD');END IF;
 IF jsonb_array_length(catalog)<>192 THEN SELECT coalesce(array_agg(x),ARRAY[]::text[]) INTO unavailable FROM unnest(unavailable) x WHERE x NOT IN ('V45_VEG_CARROT','V45_VEG_CUCUMBER','V45_VEG_CELERY','V45_VEG_MIX','V45_TOAST_GUAC','V45_OMELET_ROLL','V46_FIBER_BREAD','V46_BEAN_ROLL','V46_TUNA_TOAST','V46_CHEESE_WAFFLE');END IF;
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
    expected:=CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] ELSE NULL END;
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

CREATE OR REPLACE FUNCTION potok_nutrition.staging_exclusion_mapping_v12()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$ SELECT $map${"almond":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","V35_USAL05A","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"apple":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","D30","H1","H2","H3","H4","H5","OLD013","OLD020","Q5","S03","V35_B02","V35_B03","V35_SM02","V35_SM03","V35_SM07","V35_SM10","V35_SM11","V35_USAL12","V35_USAL12C","V35_USAL18","V35_USAL20","V35_USAL20C","V44_FR_APPLE","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"arugula":["V35_SM10","V35_USAL01A","V35_USAL03A","V35_USAL03C"],"avocado":["2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","D34","V35_SM12","V35_USAL17","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"banana":["B06","B17","B20","D29","D31","H2","H4","H6","Q7","V35_B03","V35_B05","V35_B06","V35_SM04","V35_SM07","V44_FR_BANANA"],"barley":["225e698e-5029-5b09-b977-cfd8ec4f9335","53da7aa9-a31c-5e7c-b618-bc671550f7ff","D05","G04","G07","H5","OLD020","V35_P03"],"basil":["G03","G09","V35_P12","V35_UMAIN01A","V35_USAL06","V35_USAL07A","V35_USAL08A"],"beans":["D09","G13","V46_BEAN_ROLL"],"beef":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","53da7aa9-a31c-5e7c-b618-bc671550f7ff","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","OLD043","P02","P14","V35_P01","V35_P03","V35_P08","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"beet":["G14","OLD070","V35_P01","V35_SM04","V35_USAL01A","V35_USAL02","V35_USAL11","V35_USAL11C","V35_USAL13C"],"black_pepper":["D21","D22","D23","D24","D25","D26","D35","D36","G07","G10","G13","G14","G16","G17","P01","P02","P03","P14","V35_P01","V35_P03","V35_P04","V35_P07","V35_P08","V35_P11","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL12","V35_USAL12C","V35_USAL15C","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"breadcrumbs":["OLD083"],"broccoli":["8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D07","G15","OLD024","Q2","V35_USAL16","V35_USAL16C","d004887e-5563-5868-9506-0da017962464"],"broth":["V35_P11"],"brussels":["D10"],"buckwheat":["D01","D29","G09","OLD017","OLD040","OLD045","OLD066","OLD083","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"bulgur":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","H3","V35_P10"],"butter":["B14","G09","G13","OLD017","OLD019","OLD020","V45_OMELET_ROLL"],"cabbage":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","G10","G17","S02","S03","V35_P01","V35_USAL09","V35_USAL09C","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL15C"],"carrot":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","5776339f-7b1b-5df6-bb97-76624be939ac","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","D11","G04","G07","G10","G11","G17","OLD045","OLD066","OLD076","P01","P14","Q2","S03","V35_B02","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P15","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL15C","V35_USAL18","V35_USAL20","V35_USAL20C","V45_VEG_CARROT","V45_VEG_MIX","V46_BEAN_ROLL","V46_TUNA_TOAST","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"cauliflower":["D08","G16","V35_P05"],"celery":["V35_B01","V35_P04","V35_P15","V35_SM01","V35_SM02","V35_SM10","V35_SM11","V35_USAL20","V35_USAL20C","V45_VEG_CELERY","V45_VEG_MIX"],"cheese":["V35_P11","V35_USAL01A","V35_USAL02","V35_USAL08A","V46_CHEESE_WAFFLE"],"cherry":["V35_B05","V35_B06"],"chicken":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","827dbbbf-980e-435d-803a-fec2378fac35","D13","D26","OLD044","OLD070","OLD083","P01","P03","P16","Q6","V35_P11","V35_UMAIN01A","V35_USAL17","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"chickpeas":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3"],"cilantro":["V35_SM12","V35_USAL06","V45_TOAST_GUAC"],"cinnamon":["D29","H2","H3","H5","H6","OLD013","OLD015","OLD016","OLD020"],"cocoa":["V35_B07"],"cod":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D23","OLD076","d004887e-5563-5868-9506-0da017962464"],"coffee":["V35_BD02","V35_BD05"],"coriander":["V35_SM12","V35_USAL05A","V35_USAL06","V45_TOAST_GUAC"],"corn":["V35_USAL14"],"cranberry":["V35_USAL01A"],"cream_cheese":["Q11"],"crispbread":["Q11","Q6"],"cucumber":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","OLD122","Q10","Q11","Q6","S02","S03","V35_B01","V35_P03","V35_P12","V35_SM01","V35_SM05","V35_SM10","V35_UMAIN01A","V35_USAL06","V35_USAL09","V35_USAL09C","V35_USAL14","V35_USAL15C","V35_USAL17","V35_USAL19A","V35_USAL19C","V45_TOAST_GUAC","V45_VEG_CUCUMBER","V45_VEG_MIX","V46_BEAN_ROLL","V46_TUNA_TOAST"],"cumin":["V35_USAL05A"],"curd":["Q3","Q4","Q5","Q8","V35_USAL13C","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD","V44_SN_PEAR_CURD","V46_CHEESE_WAFFLE"],"currant":["V35_B06"],"curry":["G16"],"dairy":["B14","B20","G09","G13","OLD013","OLD015","OLD016","OLD017","OLD019","OLD020","OLD042","Q11","Q3","Q4","Q5","Q7","Q8","Q9","V35_B05","V35_B06","V35_B07","V35_BD03","V35_BD04","V35_BD05","V35_P11","V35_SM03","V35_SM05","V35_SM12","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL08A","V35_USAL13C","V35_USAL14","V35_USAL17","V35_USAL18","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD","V44_SN_PEAR_CURD","V45_OMELET_ROLL","V46_CHEESE_WAFFLE","V46_FIBER_BREAD","V46_TUNA_TOAST"],"date":["V35_USAL18"],"dill":["G13","S02","S03","V35_P03","V35_P05","V35_P07","V35_P10","V35_P11","V35_SM12","V35_USAL09","V35_USAL09C","V35_USAL15C","V35_USAL16","V35_USAL16C","V35_USAL17","V35_USAL19A","V35_USAL19C","V46_TUNA_TOAST"],"egg":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","B14","D18","D27","D34","H6","OLD022","OLD024","OLD025","OLD122","P03","Q1","Q11","Q2","Q4","S09","V35_P07","V35_P11","V35_USAL14","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V46_CHEESE_WAFFLE","V46_FIBER_BREAD","V46_TUNA_TOAST","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"eggplant":["G04","G17"],"fish":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D22","D23","D24","D25","D36","OLD056","OLD076","P20","V35_P04","V35_SM10","V46_TUNA_TOAST","d004887e-5563-5868-9506-0da017962464"],"flax":["B06","V35_SM03","V35_USAL20","V35_USAL20C"],"flour":["P01","P02","V35_P11","V35_UMAIN01A","V46_BEAN_ROLL","V46_CHEESE_WAFFLE"],"garlic":["D13","G03","G05","G07","G11","G13","G15","G16","G17","P14","P16","S09","V35_P01","V35_P04","V35_P08","V35_P12","V35_P13","V35_P15","V35_USAL01A","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL09C","V35_USAL16","V35_USAL16C","V35_USAL17","V45_TOAST_GUAC","V46_BEAN_ROLL"],"ginger":["V35_SM05"],"hazelnut":["V35_USAL05A"],"herring":["D25"],"honey":["B20","G14","H6","P16","S03","V35_SM01","V35_USAL07A"],"hot_pepper":["V35_P15","V35_SM10","V35_USAL03A","V35_USAL03C","V35_USAL05A","V45_TOAST_GUAC"],"kale":["V35_SM03"],"kefir":["Q9","V35_BD03","V46_FIBER_BREAD"],"kiwi":["V35_SM01","V35_SM02","V35_SM07","V44_FR_KIWI","V44_SN_KIWI_CURD"],"leaf_lettuce":["Q6","V35_UMAIN01A","V35_USAL03A","V35_USAL03C","V35_USAL16","V35_USAL16C","V46_BEAN_ROLL"],"lemon":["G15","P20","S02","V35_B01","V35_P12","V35_SM01","V35_SM07","V35_SM10","V35_SM11","V35_SM12","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03C","V35_USAL05A","V35_USAL09","V35_USAL09C","V35_USAL11","V35_USAL11C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL16","V35_USAL16C","V35_USAL17","V35_USAL18","V35_USAL19A","V35_USAL19C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V45_TOAST_GUAC"],"lentils":["9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","V35_P10","V35_P15"],"lime":["V35_SM02"],"mackerel":["D24","P20"],"mango":["V35_SM07"],"milk":["B14","B20","OLD013","OLD015","OLD016","OLD017","OLD019","OLD042","V35_B06","V35_B07","V35_BD04","V35_BD05","V45_OMELET_ROLL"],"millet":["D28","D32","H2","OLD019","OLD042"],"mint":["V35_SM02","V35_SM12","V35_USAL03A","V35_USAL03C"],"mushrooms":["225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","OLD025","OLD040","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"mustard":["G14","G16","V35_UMAIN01A","V35_USAL01A","V35_USAL07A","V35_USAL17","V46_TUNA_TOAST"],"napa_cabbage":["V35_USAL14","V35_USAL18"],"nuts":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","V35_USAL01A","V35_USAL02","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL20","V35_USAL20C","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"oats":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B17","B20","D02","D30","H4","H6","OLD013","OLD015","OLD016","Q1","Q4","Q7","V35_B05","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"olive_oil":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","5776339f-7b1b-5df6-bb97-76624be939ac","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","6ad719f0-be77-5501-b22b-0be3bcfd1a02","827dbbbf-980e-435d-803a-fec2378fac35","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G15","OLD022","OLD024","OLD025","OLD040","OLD043","OLD044","OLD045","OLD056","OLD066","OLD070","OLD076","OLD083","S02","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL05A","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL16","V35_USAL19A","V45_OMELET_ROLL","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","a99a71af-9857-5c43-ab95-ea916b2d2ade","d004887e-5563-5868-9506-0da017962464","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"onion":["53da7aa9-a31c-5e7c-b618-bc671550f7ff","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G04","G07","G10","G13","G17","OLD040","OLD043","OLD045","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P12","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL03A","V35_USAL03C","V35_USAL06","V35_USAL12","V35_USAL12C","V35_USAL16","V35_USAL16C","V35_USAL19A","V35_USAL19C","V45_OMELET_ROLL","V46_BEAN_ROLL","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"orange":["V35_B02","V35_B03","V35_SM04","V44_FR_ORANGE","V44_SN_ORANGE_CURD"],"oregano":["G03","G11","G16","V35_UMAIN01A"],"parsley":["G03","G05","G10","G17","S09","V35_P07","V35_P08","V35_P15","V35_SM02","V35_SM12","V35_USAL02","V35_USAL06","V35_USAL09","V35_USAL09C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V46_BEAN_ROLL"],"pasta":["OLD056"],"peach":["V35_SM05"],"pear":["448e0ba3-30ab-53ee-b288-99e699d8e23f","OLD015","OLD042","V35_USAL02","V44_FR_PEAR","V44_SN_PEAR_CURD"],"peas":["V35_P05"],"pecan":["V35_USAL01A"],"pickles":["V35_P03"],"pike":["V35_P04"],"pine_nut":["V35_USAL07A","V35_USAL08A"],"pink_salmon":["D36"],"pistachio":["V35_USAL05A"],"pollock":["D22"],"potato":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D06","G05","OLD043","OLD066","OLD070","OLD076","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P11"],"pumpkin":["D28","H1","H3","OLD016","OLD019","V35_P13"],"pumpkin_seed":["V35_USAL16","V35_USAL16C"],"radish":["V35_USAL16","V35_USAL16C"],"rice":["D03","H1","OLD044","V35_P11","V35_USAL08A","V46_CHEESE_WAFFLE","d004887e-5563-5868-9506-0da017962464"],"rosemary":["P20"],"rye":["Q11","Q6","V46_TUNA_TOAST"],"salt":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","B14","B17","G03","G04","G05","G07","G09","G10","G11","G13","G14","G16","G17","H1","H2","H3","H4","H5","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","Q1","Q2","Q7","S02","S03","S09","V35_P01","V35_P03","V35_P04","V35_P05","V35_P07","V35_P08","V35_P10","V35_P11","V35_P12","V35_P13","V35_P15","V35_UMAIN01A","V35_USAL01A","V35_USAL02","V35_USAL03A","V35_USAL03C","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V35_USAL09","V35_USAL09C","V35_USAL12","V35_USAL12C","V35_USAL13C","V35_USAL14","V35_USAL15C","V35_USAL17","V35_USAL19A","V35_USAL19C","V35_USAL20","V35_USAL20C","V45_OMELET_ROLL","V45_TOAST_GUAC","V46_BEAN_ROLL","V46_CHEESE_WAFFLE","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","d004887e-5563-5868-9506-0da017962464"],"seafood":["V35_P13"],"sesame":["V35_USAL02","V35_USAL05A"],"shrimp":["V35_P13"],"sour_cream":["V35_USAL14","V35_USAL18","V46_TUNA_TOAST"],"soy_sauce":["G15","P16"],"spinach":["V35_B01","V35_SM03","V35_SM05","V35_SM07","V35_SM10","V35_SM11","V35_USAL07A"],"strawberry":["Q3","Q8","Q9","V35_B06","V44_FR_STRAWBERRY"],"sugar":["V35_P01"],"sunflower_oil":["G03","G04","G05","G07","G10","G11","G13","G14","G16","G17","P01","P02","P14","P16","S03","S09","V35_P01","V35_P03","V35_P08","V35_P11","V35_P13","V35_USAL11","V35_USAL12","V35_USAL20"],"sweet_pepper":["34bd3772-0428-5690-998d-36b4a9cd53e3","G03","V35_P10","V35_P12","V35_P15","V35_UMAIN01A","V35_USAL03A","V35_USAL03C"],"tea":["V35_BD01","V35_BD04"],"thyme":["G14","V35_P15"],"tomato":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","G03","G07","G10","G13","G17","OLD022","OLD056","P01","P02","P16","Q6","S02","S09","V35_P01","V35_P04","V35_P05","V35_P08","V35_P10","V35_P12","V35_P15","V35_UMAIN01A","V35_USAL05A","V35_USAL06","V35_USAL07A","V35_USAL08A","V45_OMELET_ROLL","V46_BEAN_ROLL","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"tuna":["OLD056","V46_TUNA_TOAST"],"turkey":["225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","6ad719f0-be77-5501-b22b-0be3bcfd1a02","D21","D35","OLD045","OLD066","Q10","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"vanilla":["B17","B20"],"vinegar":["G14","S03","V35_P01","V35_USAL06","V35_USAL07A","V35_USAL15C","V46_TUNA_TOAST"],"walnut":["B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","V35_USAL02","V35_USAL06","V35_USAL20","V35_USAL20C"],"wheat":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","G15","H3","OLD056","OLD083","P01","P02","P16","Q10","V35_P10","V35_P11","V35_P12","V35_SM10","V35_UMAIN01A","V45_TOAST_GUAC","V46_BEAN_ROLL","V46_FIBER_BREAD","V46_TUNA_TOAST"],"white_bread":["V35_P12"],"wholegrain_bread":["Q10","V45_TOAST_GUAC"],"worcestershire":["V35_SM10"],"yogurt":["Q7","V35_B05","V35_B06","V35_SM03","V35_SM05","V35_SM12","V35_UMAIN01A","V35_USAL17"],"zucchini":["827dbbbf-980e-435d-803a-fec2378fac35","D12","OLD076","S09","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"]}$map$::jsonb $function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_shopping_facts_v6(catalog jsonb, manifest jsonb, sources jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE r jsonb; e jsonb; i jsonb; a jsonb; s jsonb; ident text; kind text; result jsonb:='[]'; items jsonb; idx int; n numeric; st text; u text; nm text; source_count int;
BEGIN
 IF jsonb_array_length(catalog) NOT IN (99,104,110,116,173,182,192) OR jsonb_array_length(manifest->'entries')<>24 THEN RAISE EXCEPTION 'V6_CATALOG';END IF;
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
 IF from_day NOT BETWEEN 1 AND 7 OR day_count NOT IN (1,2,3,7) OR from_day+day_count-1>7 OR from_day IS NULL OR day_count IS NULL OR jsonb_array_length(w)<>7 OR jsonb_array_length(catalog) NOT IN (99,104,110,116,173,182,192) OR jsonb_array_length(facts) IS DISTINCT FROM jsonb_array_length(catalog) THEN RAISE EXCEPTION 'V6_PERIOD';END IF;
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
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF coalesce(prior.version,0) IS DISTINCT FROM p_base_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF prior.version IS NOT NULL AND NOT potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN
  IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V12_DRAFT_EXISTS';END IF;
  RETURN prior.draft;
 END IF;
 next_version:=coalesce(prior.version,0)+1;
 IF p_catalog_digest IS DISTINCT FROM 'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,next_version,p_catalog_digest,p_week,saved);
 RETURN saved;
END $function$;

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
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.target_digest IS DISTINCT FROM p_target_digest OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V5_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 IF p_catalog_digest IS DISTINCT FROM 'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,1,p_catalog_digest,p_week,saved);RETURN saved;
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
 RETURN jsonb_build_object('contract','potok-staging-personal-goal-pilot-v5','catalogDigest','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','status',cur->>'status','target',t,'draft',saved,'history',history,'catalog',potok_nutrition.staging_breakfast_catalog_v33('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797'));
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
 IF saved.catalog_digest IN ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') THEN PERFORM potok_nutrition.staging_breakfast_heads_v33(saved.catalog_digest); s:=potok_nutrition.staging_breakfast_payload_v33(saved.catalog_digest);END IF;
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $function$;

CREATE OR REPLACE FUNCTION potok_nutrition.staging_menu_pref_current_v36(a uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE p potok_nutrition.staging_menu_preferences_v36%ROWTYPE;w jsonb;drink text;
BEGIN
 SELECT * INTO p FROM potok_nutrition.staging_menu_preferences_v36 WHERE account_id=a;
 IF FOUND THEN RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',p.revision,'excludeSoup',p.exclude_soup,'excludeSmoothie',p.exclude_smoothie,'breakfastDrinkId',p.breakfast_drink_id);END IF;
 -- Preserve a previously selected uniform beverage, without rewriting the saved plan.
 SELECT week INTO w FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND catalog_digest IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') ORDER BY created_at DESC LIMIT 1;
 SELECT CASE WHEN count(*)=7 AND count(DISTINCT x->>'id')=1 THEN min(x->>'id') END INTO drink FROM jsonb_array_elements(w) d CROSS JOIN LATERAL jsonb_array_elements(d->0) x WHERE x->>'id' ~ '^V35_(BD0[1-5]|B07)$';
 RETURN jsonb_build_object('contract','potok-staging-menu-preferences-v36','revision',0,'excludeSoup',false,'excludeSmoothie',false,'breakfastDrinkId',drink);
END $function$;

ALTER TABLE potok_nutrition.staging_personal_goal_drafts_v5 DROP CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check, ADD CONSTRAINT staging_personal_goal_drafts_v5_catalog_digest_check CHECK(catalog_digest IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797'));

CREATE FUNCTION public.staging_menu_replace_v46(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;drink text;old_ids text[];new_ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V46_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V46_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797');
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 -- Require an actual change of dish identity, not a reordered or rescaled copy.
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO old_ids FROM jsonb_array_elements(prior.week#>path) x;
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO new_ids FROM jsonb_array_elements(p_plate) x;
 IF new_ids IS NOT DISTINCT FROM old_ids THEN RAISE EXCEPTION 'V46_NO_CHANGE';END IF;
 -- Current preferences govern only the selected replacement, not historical meals.
 IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,2)
 OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,4) THEN RAISE EXCEPTION 'V46_EXCLUDED_CATEGORY';END IF;
 IF p_slot=1 THEN
   drink:=p->>'breakfastDrinkId';
   IF drink IS NOT NULL AND NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=drink AND r->>'role'='BEVERAGE' AND NOT(drink=ANY(blocked)) AND (t#>>'{snapshot,goal}'<>'cut' OR r->>'cutEligible'='true') AND (NOT(r?'allowedGoals') OR (r->'allowedGoals')?(t#>>'{snapshot,goal}'))) THEN drink:=NULL;END IF;
   IF (SELECT array_agg(x->>'id') FROM jsonb_array_elements(p_plate) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE r->>'role'='BEVERAGE') IS DISTINCT FROM (CASE WHEN drink IS NULL THEN NULL::text[] ELSE ARRAY[drink] END) THEN RAISE EXCEPTION 'V46_DRINK_MISMATCH';END IF;
 END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v5(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;

REVOKE ALL ON FUNCTION public.staging_menu_replace_v46(uuid,text,int,int,int,jsonb,int,int,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_menu_replace_v46(uuid,text,int,int,int,jsonb,int,int,int) TO authenticated;

DO $$ DECLARE b record;BEGIN SELECT * INTO STRICT b FROM potok_nutrition.staging_menu_cache_read_v46('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',true);IF jsonb_array_length(b.catalog)<>192 OR jsonb_array_length(b.heads)<>171 THEN RAISE EXCEPTION 'V46_CACHE_READY';END IF;END $$;
COMMIT;
