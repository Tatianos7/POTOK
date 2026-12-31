-- STAGING ONLY: adaptive cut policy for new receipts; immutable prior receipts and drafts.
-- Retains the old policy for old goals and recomposition. No tolerance widening.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049'
 OR NOT EXISTS(SELECT FROM potok_nutrition.staging_menu_catalog_cache_v62 WHERE revision='c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9')
 OR EXISTS(SELECT FROM (VALUES
('potok_nutrition','staging_fact_week_preview_v25','c jsonb, p jsonb, m jsonb, h jsonb, w jsonb, t jsonb','9f096913427127394c2a82325d296f7d'),
('potok_nutrition','staging_personal_goal_current_v5','p_actor uuid','8251d210d5a2d791f5a0856bb5bb93de'),
('potok_nutrition','staging_special_goal_preview_v19','p jsonb, manual integer[]','39fd3a19a1380dc87c548f09b6868d4f'),
('public','staging_menu_replace_v36','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','66c12490b56e801a1b07584eb41de3cc'),
('public','staging_menu_replace_v41','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','2215a0d0d3d77b4180c893b654fe682b'),
('public','staging_menu_replace_v44','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','aacf7d58206c1fd7f05153472b3cc09b'),
('public','staging_menu_replace_v46','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','ffd4cd0f7cc671931e77b2c0b68c36eb'),
('public','staging_menu_replace_v49','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','5f90f87c07db1f86638e8fb74d8fa2a3'),
('public','staging_menu_replace_v51','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','a2df5c28644884466d63c215b70d3742'),
('public','staging_menu_replace_v59','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','e225951b24c46d3a273e8c63102e0296'),
('public','staging_menu_replace_v62','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer','d87cb78edfdddef71800524eed0e306e'),
('public','staging_personal_exclusion_save_v12','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer','1de06c05dbfbb55178cfa45178516747'),
('public','staging_personal_goal_save_v5','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb','a6a8b133bdc8cb4caa4753550031e995'),
('public','staging_personal_goal_swap_v5','p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_new_side text','d093696bde27fe68e383684b101842d3'),
('public','staging_personal_next_week_v32','p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_calendar_revision integer, p_start_date date, p_time_zone text','9677dbdd19fdcdcd71b92080dc1849ff'),
('public','staging_personal_shopping_read_v6','p_goal_revision uuid, p_version integer, p_from_day integer, p_day_count integer','d19b4b8b499a5ab52c1d431d7c2b6c70'),
('public','staging_premium_goal_manual_v19','p_revision uuid, p_values integer[]','ccb21091f0f1fec295c94dd264b401d7'),
('public','staging_premium_goal_preview_v19','p_input jsonb','8939ab21d9f6e942a5913c1d7849b4ae'),
('public','staging_premium_goal_save_v19','p_revision uuid, p_input jsonb, p_preview jsonb, p_zone text','615b720f90f41e7d7c2c3b5c68658598') ) v(ns,n,args,h) WHERE NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=v.ns AND p.proname=v.n AND pg_get_function_identity_arguments(p.oid)=v.args AND md5(p.prosrc)=v.h))
 THEN RAISE EXCEPTION 'V63_BASE_CHANGED'; END IF;
END $$;
ALTER TABLE potok_nutrition.staging_premium_goal_receipts_v19 DROP CONSTRAINT staging_premium_goal_receipts_v19_policy_revision_check;
ALTER TABLE potok_nutrition.staging_premium_goal_receipts_v19 ADD CONSTRAINT staging_premium_goal_receipts_v19_policy_revision_check CHECK(policy_revision IN ('b793f6a4-d7aa-4ac4-86af-66c8001f9019','63d8b210-59c4-4ca6-962f-c4ac210fa6d3'));
CREATE OR REPLACE FUNCTION potok_nutrition.staging_special_goal_preview_v63(p jsonb, manual integer[] DEFAULT NULL::integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE mode text:=p->>'goal';gender text:=p->>'gender';age numeric:=(p->>'age')::numeric;w numeric:=(p->>'weight')::numeric;h numeric:=(p->>'height')::numeric;life text:=p->>'lifestyle';place text:=p->>'trainingPlace';training text:=p->>'trainingKind';intensity numeric:=(p->>'intensity')::numeric;bf numeric:=(p->>'bodyFat')::numeric;
 bmr numeric;tdee numeric;cal integer;b integer;f integer;c integer;
BEGIN
 IF mode IS DISTINCT FROM 'cut' THEN RETURN potok_nutrition.staging_special_goal_preview_v19(p,manual); END IF;
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(p))<>10 OR NOT (p ?& ARRAY['goal','gender','age','weight','height','lifestyle','trainingPlace','trainingKind','intensity','bodyFat'])
 OR mode IS NULL OR mode NOT IN ('cut','recomposition') OR gender IS NULL OR gender NOT IN ('male','female')
 OR age IS NULL OR age<>trunc(age) OR age NOT BETWEEN 19 AND 64 OR w IS NULL OR w NOT BETWEEN 30 AND 300 OR h IS NULL OR h NOT BETWEEN 120 AND 250
 OR life IS NULL OR life NOT IN ('sedentary','light','moderate','high','very-high')
 OR place IS NULL OR place NOT IN ('none','home','gym') OR training IS NULL OR training NOT IN ('none','cardio','strength','mixed')
 OR (place='none')<>(training='none') OR bf IS NOT NULL AND bf NOT BETWEEN 0.000001 AND 99.999999 THEN RAISE EXCEPTION 'V19_PROFILE';END IF;
 IF mode='recomposition' AND training NOT IN ('strength','mixed') THEN RAISE EXCEPTION 'V19_STRENGTH_REQUIRED';END IF;
 IF intensity IS NULL OR mode='cut' AND (intensity*10<>trunc(intensity*10) OR intensity NOT BETWEEN 1 AND 15) OR mode='recomposition' AND intensity NOT IN (0,5) THEN RAISE EXCEPTION 'V19_INTENSITY';END IF;
 IF w/(h/100)^2<18.5 OR life='very-high' THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
 bmr:=CASE gender WHEN 'male' THEN 88.362+13.397*w+4.799*h-5.677*age ELSE 447.593+9.247*w+3.098*h-4.33*age END;
 tdee:=bmr*CASE life WHEN 'sedentary' THEN 1.2 WHEN 'light' THEN 1.375 WHEN 'moderate' THEN 1.55 WHEN 'high' THEN 1.725 ELSE 1.9 END;
 cal:=round(tdee*(1-intensity/100));b:=ceil(w*2);f:=ceil(greatest(w*.8/.9,cal*.25/9));c:=round((cal-4*b-9*f)::numeric/4);
 IF manual IS NOT NULL THEN
  IF cardinality(manual)<>4 OR EXISTS (SELECT FROM unnest(manual) x WHERE x IS NULL OR x<0 OR x>99999) THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
  cal:=manual[1];b:=manual[2];f:=manual[3];c:=manual[4];
 END IF;
 IF abs(cal-4*b-9*f-4*c)>2 OR cal-50<greatest(1000,bmr) OR tdee-(cal-50)>w*.005*7700/7+1 OR cal>round(tdee) OR cal<round(tdee*(1-intensity/100))
 OR mode='cut' AND (cal>round(tdee*(1-(CASE WHEN intensity IN (10,15) THEN 10 ELSE intensity END)/100)) OR intensity NOT IN (10,15) AND cal+50>tdee) OR mode='recomposition' AND intensity=0 AND cal<>round(tdee)
 OR b<ceil(2*w) OR b>round(2.2*w) OR f*.9<.8*w OR f*9<cal*.20 OR f*9>cal*.35 OR c<130
 OR (CASE WHEN life IN ('sedentary','light') AND training IN ('none','strength') THEN greatest(130,c*.85)<1.5*w ELSE c*.85<greatest(130,2*w) END) THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
 RETURN jsonb_build_object('goal',mode,'intensity',intensity,'bmr',round(bmr),'tdee',round(tdee),'calories',cal,'protein',b,'fat',f,'carbs',c);
END $function$;
CREATE OR REPLACE FUNCTION public.staging_premium_goal_preview_v63(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
 PERFORM potok_nutrition.staging_personal_goal_actor_v5();
 RETURN potok_nutrition.staging_special_goal_preview_v63(p_input);
END $function$;
CREATE OR REPLACE FUNCTION public.staging_premium_goal_save_v63(p_revision uuid, p_input jsonb, p_preview jsonb, p_zone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;pr jsonb;rev uuid;day date;confirmed jsonb;
BEGIN
 IF p_input->>'goal' IS DISTINCT FROM 'cut' THEN RETURN public.staging_premium_goal_save_v19(p_revision,p_input,p_preview,p_zone); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor FOR UPDATE;
 IF g.goal_revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'V19_STALE_GOAL'; END IF;
 pr:=potok_nutrition.staging_special_goal_preview_v63(p_input);
 IF pr IS DISTINCT FROM p_preview THEN RAISE EXCEPTION 'V19_PREVIEW_MISMATCH'; END IF;
 day:=potok_nutrition.staging_calendar_today_v17(p_zone);
 INSERT INTO public.user_goals(user_id,calories,protein,fat,carbs,goal_type,current_weight,target_weight,start_date,end_date,months_to_goal,bmr,tdee,training_place,gender,age,height,lifestyle,intensity,premium_training_kind,premium_body_fat,premium_goal_policy_revision)
 VALUES(actor,(pr->>'calories')::integer,(pr->>'protein')::numeric,(pr->>'fat')::numeric,(pr->>'carbs')::numeric,CASE pr->>'goal' WHEN 'cut' THEN 'Сушка' ELSE 'Рекомпозиция тела' END,(p_input->>'weight')::numeric,NULL,day,NULL,NULL,(pr->>'bmr')::integer,(pr->>'tdee')::integer,p_input->>'trainingPlace',p_input->>'gender',(p_input->>'age')::integer,(p_input->>'height')::numeric,p_input->>'lifestyle',p_input->>'intensity',p_input->>'trainingKind',(p_input->>'bodyFat')::numeric,'63d8b210-59c4-4ca6-962f-c4ac210fa6d3')
 ON CONFLICT(user_id) DO UPDATE SET calories=EXCLUDED.calories,protein=EXCLUDED.protein,fat=EXCLUDED.fat,carbs=EXCLUDED.carbs,goal_type=EXCLUDED.goal_type,current_weight=EXCLUDED.current_weight,target_weight=NULL,start_date=EXCLUDED.start_date,end_date=NULL,months_to_goal=NULL,bmr=EXCLUDED.bmr,tdee=EXCLUDED.tdee,training_place=EXCLUDED.training_place,gender=EXCLUDED.gender,age=EXCLUDED.age,height=EXCLUDED.height,lifestyle=EXCLUDED.lifestyle,intensity=EXCLUDED.intensity,premium_training_kind=EXCLUDED.premium_training_kind,premium_body_fat=EXCLUDED.premium_body_fat,premium_goal_policy_revision=EXCLUDED.premium_goal_policy_revision,updated_at=statement_timestamp()
 WHERE public.user_goals.goal_revision IS NOT DISTINCT FROM p_revision
 RETURNING goal_revision INTO rev;
 IF rev IS NULL THEN RAISE EXCEPTION 'V19_STALE_GOAL';END IF;
 INSERT INTO potok_nutrition.staging_premium_goal_receipts_v19(account_id,goal_revision,policy_revision) VALUES(actor,rev,'63d8b210-59c4-4ca6-962f-c4ac210fa6d3') ON CONFLICT DO NOTHING;
 confirmed:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED' OR confirmed#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM rev::text THEN RAISE EXCEPTION 'V19_SAVE_UNCONFIRMED';END IF;
 RETURN confirmed;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_premium_goal_manual_v19(p_revision uuid, p_values integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;pr jsonb;rev uuid;confirmed jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor FOR UPDATE;
 IF g.premium_goal_policy_revision IS DISTINCT FROM 'b793f6a4-d7aa-4ac4-86af-66c8001f9019'::uuid OR g.goal_revision IS DISTINCT FROM p_revision OR p_revision IS NULL OR p_values IS NULL OR NOT EXISTS(SELECT FROM potok_nutrition.staging_premium_goal_receipts_v19 r WHERE r.account_id=actor AND r.goal_revision=p_revision) THEN RAISE EXCEPTION 'V19_STALE_GOAL';END IF;
 pr:=potok_nutrition.staging_special_goal_preview_v19(potok_nutrition.staging_special_input_v19(g),p_values);
 UPDATE public.user_goals SET calories=(pr->>'calories')::integer,protein=(pr->>'protein')::numeric,fat=(pr->>'fat')::numeric,carbs=(pr->>'carbs')::numeric,updated_at=statement_timestamp() WHERE user_id=actor RETURNING goal_revision INTO rev;
 INSERT INTO potok_nutrition.staging_premium_goal_receipts_v19(account_id,goal_revision,policy_revision) VALUES(actor,rev,'b793f6a4-d7aa-4ac4-86af-66c8001f9019') ON CONFLICT DO NOTHING;
 confirmed:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED' OR confirmed#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM rev::text THEN RAISE EXCEPTION 'V19_SAVE_UNCONFIRMED';END IF;
 RETURN confirmed;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_premium_goal_manual_v63(p_revision uuid, p_values integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;pr jsonb;rev uuid;confirmed jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor FOR UPDATE;
 IF g.premium_goal_policy_revision IS DISTINCT FROM '63d8b210-59c4-4ca6-962f-c4ac210fa6d3'::uuid THEN RETURN public.staging_premium_goal_manual_v19(p_revision,p_values); END IF;
 IF g.goal_type IS DISTINCT FROM 'Сушка' OR g.goal_revision IS DISTINCT FROM p_revision OR p_revision IS NULL OR p_values IS NULL OR NOT EXISTS(SELECT FROM potok_nutrition.staging_premium_goal_receipts_v19 r WHERE r.account_id=actor AND r.goal_revision=p_revision AND r.policy_revision=g.premium_goal_policy_revision) THEN RAISE EXCEPTION 'V19_STALE_GOAL';END IF;
 pr:=potok_nutrition.staging_special_goal_preview_v63(potok_nutrition.staging_special_input_v19(g),p_values);
 UPDATE public.user_goals SET calories=(pr->>'calories')::integer,protein=(pr->>'protein')::numeric,fat=(pr->>'fat')::numeric,carbs=(pr->>'carbs')::numeric,updated_at=statement_timestamp() WHERE user_id=actor RETURNING goal_revision INTO rev;
 INSERT INTO potok_nutrition.staging_premium_goal_receipts_v19(account_id,goal_revision,policy_revision) VALUES(actor,rev,'63d8b210-59c4-4ca6-962f-c4ac210fa6d3') ON CONFLICT DO NOTHING;
 confirmed:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED' OR confirmed#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM rev::text THEN RAISE EXCEPTION 'V19_SAVE_UNCONFIRMED';END IF;
 RETURN confirmed;
END $function$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_personal_goal_current_v5(p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE g public.user_goals%ROWTYPE;mode text;s jsonb;dig text;policy uuid;
BEGIN
 IF p_actor IS DISTINCT FROM auth.uid() OR p_actor IS NULL THEN RAISE EXCEPTION 'V5_ACCESS' USING ERRCODE='42501';END IF;
 SELECT * INTO g FROM public.user_goals WHERE user_id=p_actor FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','NO_GOAL');END IF;
 mode:=CASE g.goal_type WHEN 'Похудение' THEN 'loss' WHEN 'weight-loss' THEN 'loss' WHEN 'Поддержка формы' THEN 'maintain' WHEN 'maintain' THEN 'maintain' WHEN 'Набор массы' THEN 'gain' WHEN 'gain' THEN 'gain' WHEN 'Сушка' THEN 'cut' WHEN 'Рекомпозиция тела' THEN 'recomposition' ELSE NULL END;
 policy:='55b89e33-34dc-5ba9-a356-939de8f1b120';
 IF mode IN ('cut','recomposition') THEN
  IF (g.premium_goal_policy_revision IS DISTINCT FROM 'b793f6a4-d7aa-4ac4-86af-66c8001f9019'::uuid AND (mode IS DISTINCT FROM 'cut' OR g.premium_goal_policy_revision IS DISTINCT FROM '63d8b210-59c4-4ca6-962f-c4ac210fa6d3'::uuid)) OR NOT EXISTS (SELECT FROM potok_nutrition.staging_premium_goal_receipts_v19 r WHERE r.account_id=p_actor AND r.goal_revision=g.goal_revision AND r.policy_revision=g.premium_goal_policy_revision) THEN RETURN jsonb_build_object('status','GOAL_REVIEW_REQUIRED');END IF;
  BEGIN
   IF g.premium_goal_policy_revision='63d8b210-59c4-4ca6-962f-c4ac210fa6d3'::uuid THEN PERFORM potok_nutrition.staging_special_goal_preview_v63(potok_nutrition.staging_special_input_v19(g),ARRAY[g.calories,g.protein::int,g.fat::int,g.carbs::int]);
   ELSE PERFORM potok_nutrition.staging_special_goal_preview_v19(potok_nutrition.staging_special_input_v19(g),ARRAY[g.calories,g.protein::int,g.fat::int,g.carbs::int]); END IF;
  EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('status','GOAL_REVIEW_REQUIRED');END;
  policy:=g.premium_goal_policy_revision;
 END IF;
 IF mode IS NULL OR g.goal_revision IS NULL OR g.age IS NULL OR g.age NOT BETWEEN 18 AND 100 OR g.calories IS NULL OR g.calories::numeric-50<1000
 OR g.protein IS NULL OR g.fat IS NULL OR g.carbs IS NULL
 OR g.protein::text IN ('NaN','Infinity','-Infinity') OR g.fat::text IN ('NaN','Infinity','-Infinity') OR g.carbs::text IN ('NaN','Infinity','-Infinity')
 OR least(g.protein,g.fat,g.carbs)<0 OR greatest(g.calories::numeric,g.protein,g.fat,g.carbs)>999999999
 OR g.protein<>trunc(g.protein) OR g.fat<>trunc(g.fat) OR g.carbs<>trunc(g.carbs)
 OR abs(g.calories::numeric-4*g.protein-9*g.fat-4*g.carbs)>2
 THEN RETURN jsonb_build_object('status','GOAL_REVIEW_REQUIRED');END IF;
 s:=jsonb_build_object('contract','potok-staging-personal-goal-target-v5','goalRevision',g.goal_revision::text,'goal',mode,'targetPolicyRevision',policy::text,'calories',g.calories::text,'protein',trunc(g.protein)::text,'fat',trunc(g.fat)::text,'carbs',trunc(g.carbs)::text);
 dig:=potok_food_evidence.digest_v1('potok-staging-personal-goal-target-v5',s);
 RETURN jsonb_build_object('status','CONFIRMED','target',jsonb_build_object('snapshot',s,'targetDigest',dig));
END $function$;

-- Shared day-level validator applies to both catalog and exact rounded fact totals.
CREATE FUNCTION potok_nutrition.staging_cut_day_v63(n jsonb,t jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE cal numeric:=(n->>'calories')::numeric;f numeric:=(n->>'fat')::numeric;c numeric:=(n->>'carbs')::numeric;
BEGIN
 IF t#>>'{snapshot,targetPolicyRevision}' IS DISTINCT FROM '63d8b210-59c4-4ca6-962f-c4ac210fa6d3' THEN RETURN; END IF;
 IF t#>>'{snapshot,goal}' IS DISTINCT FROM 'cut' OR cal IS NULL OR f IS NULL OR c IS NULL OR c<130 OR 9*f<.20*cal OR 9*f>.35*cal THEN RAISE EXCEPTION 'V63_DAILY_CUT_BOUNDS'; END IF;
END $$;
CREATE FUNCTION potok_nutrition.staging_personal_goal_validate_v63(w jsonb,catalog jsonb,goal text,unavailable text[],t jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r jsonb;d jsonb;
BEGIN
 r:=potok_nutrition.staging_personal_goal_validate_v5(w,catalog,goal,unavailable,potok_nutrition.staging_personal_goal_values_v5(t));
 FOR d IN SELECT value FROM jsonb_array_elements(r->'days') LOOP PERFORM potok_nutrition.staging_cut_day_v63(d->'totals',t); END LOOP;
 RETURN r;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_fact_week_preview_v25(c jsonb, p jsonb, m jsonb, h jsonb, w jsonb, t jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE d jsonb;plate jsonb;calculated jsonb;days jsonb:='[]';meals jsonb;daily jsonb;day_index int:=0;slot_index int;k text;v numeric;target numeric;tol numeric;
BEGIN
 IF jsonb_array_length(w) IS DISTINCT FROM 7 THEN RAISE EXCEPTION 'V25_WEEK';END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  day_index:=day_index+1;slot_index:=0;meals:='[]';daily:='{"calories":0,"protein":0,"fat":0,"carbs":0,"fiber":0}';
  IF jsonb_array_length(d) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'V25_WEEK';END IF;
  FOR plate IN SELECT value FROM jsonb_array_elements(d) LOOP
   slot_index:=slot_index+1;calculated:=potok_nutrition.staging_fact_plate_v25(c,p,m,h,plate);
   FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs','fiber'] LOOP daily:=jsonb_set(daily,ARRAY[k],to_jsonb((daily->>k)::numeric+(calculated#>>ARRAY['nutrition',k])::numeric));END LOOP;
   meals:=meals||jsonb_build_array(jsonb_build_object('mealType',(ARRAY['breakfast','lunch','dinner','snack'])[slot_index],'nutrition',calculated->'nutrition','parts',calculated->'parts'));
  END LOOP;
  FOREACH k IN ARRAY ARRAY['calories','protein','fat','carbs'] LOOP
   target:=(t#>>ARRAY['snapshot',k])::numeric;v:=(daily->>k)::numeric;
   tol:=CASE k WHEN 'calories' THEN 50 WHEN 'carbs' THEN target*.15 ELSE target*.10 END;
   IF abs(v-target)>tol THEN RAISE EXCEPTION 'V25_EXACT_TARGET_BAND';END IF;
  END LOOP;
  PERFORM potok_nutrition.staging_cut_day_v63(daily,t);
  days:=days||jsonb_build_array(jsonb_build_object('day',day_index,'totals',daily,'meals',meals));
 END LOOP;
 RETURN days;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v36(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;new_optional boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V36_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT IN (2,4) OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V36_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest<>'63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63' THEN RAISE EXCEPTION 'V36_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V36_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=CASE WHEN p_slot=2 THEN 'lunch' ELSE 'snack' END AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V36_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33(prior.catalog_digest);
 PERFORM potok_nutrition.staging_breakfast_heads_v33(prior.catalog_digest);
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 new_optional:=potok_nutrition.staging_menu_optional_v36(c,p_plate,p_slot);
 IF new_optional=potok_nutrition.staging_menu_optional_v36(c,prior.week#>path,p_slot) OR new_optional AND (CASE WHEN p_slot=2 THEN (p->>'excludeSoup')::boolean ELSE (p->>'excludeSmoothie')::boolean END) THEN RAISE EXCEPTION 'V36_SWAP_CATEGORY';END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(prior.catalog_digest,updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,prior.catalog_digest,updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v41(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;drink text;old_ids text[];new_ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V41_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V41_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest<>'63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63' THEN RAISE EXCEPTION 'V41_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V41_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V41_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33(prior.catalog_digest);
 PERFORM potok_nutrition.staging_breakfast_heads_v33(prior.catalog_digest);
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 -- Require an actual change of dish identity, not a reordered or rescaled copy.
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO old_ids FROM jsonb_array_elements(prior.week#>path) x;
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO new_ids FROM jsonb_array_elements(p_plate) x;
 IF new_ids IS NOT DISTINCT FROM old_ids THEN RAISE EXCEPTION 'V41_NO_CHANGE';END IF;
 -- Current preferences govern only the selected replacement, not historical meals.
 IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,2)
 OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,4) THEN RAISE EXCEPTION 'V41_EXCLUDED_CATEGORY';END IF;
 IF p_slot=1 THEN
   drink:=p->>'breakfastDrinkId';
   IF drink IS NOT NULL AND NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=drink AND r->>'role'='BEVERAGE' AND NOT(drink=ANY(blocked)) AND (t#>>'{snapshot,goal}'<>'cut' OR r->>'cutEligible'='true') AND (NOT(r?'allowedGoals') OR (r->'allowedGoals')?(t#>>'{snapshot,goal}'))) THEN drink:=NULL;END IF;
   IF (SELECT array_agg(x->>'id') FROM jsonb_array_elements(p_plate) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE r->>'role'='BEVERAGE') IS DISTINCT FROM (CASE WHEN drink IS NULL THEN NULL::text[] ELSE ARRAY[drink] END) THEN RAISE EXCEPTION 'V41_DRINK_MISMATCH';END IF;
 END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(prior.catalog_digest,updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,prior.catalog_digest,updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v44(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE a uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;s jsonb;p jsonb;b jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;c jsonb;blocked text[];path text[];updated jsonb;d jsonb;v int;drink text;old_ids text[];new_ids text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||a::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(a);t:=cur->'target';s:=potok_nutrition.staging_exclusion_current_v12(a);p:=potok_nutrition.staging_menu_pref_current_v36(a);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' OR p_exclusion_revision IS DISTINCT FROM (s->>'revision')::int OR p_preference_revision IS DISTINCT FROM (p->>'revision')::int THEN RAISE EXCEPTION 'V44_STALE_TARGET';END IF;
 IF p_day IS NULL OR p_day NOT BETWEEN 1 AND 7 OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 4 OR p_plate IS NULL OR jsonb_typeof(p_plate)<>'array' OR jsonb_array_length(p_plate) NOT BETWEEN 1 AND 3 OR pg_column_size(p_plate)>2048 THEN RAISE EXCEPTION 'V44_SWAP_SCOPE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||a::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=a AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a') THEN RAISE EXCEPTION 'V44_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V44_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V44_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a');
 SELECT ARRAY(SELECT jsonb_array_elements_text(s->'blocked')) INTO blocked;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];
 -- Require an actual change of dish identity, not a reordered or rescaled copy.
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO old_ids FROM jsonb_array_elements(prior.week#>path) x;
 SELECT array_agg(x->>'id' ORDER BY x->>'id') INTO new_ids FROM jsonb_array_elements(p_plate) x;
 IF new_ids IS NOT DISTINCT FROM old_ids THEN RAISE EXCEPTION 'V44_NO_CHANGE';END IF;
 -- Current preferences govern only the selected replacement, not historical meals.
 IF (p->>'excludeSoup')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,2)
 OR (p->>'excludeSmoothie')::boolean AND potok_nutrition.staging_menu_optional_v36(c,p_plate,4) THEN RAISE EXCEPTION 'V44_EXCLUDED_CATEGORY';END IF;
 IF p_slot=1 THEN
   drink:=p->>'breakfastDrinkId';
   IF drink IS NOT NULL AND NOT EXISTS(SELECT FROM jsonb_array_elements(c) r WHERE r->>'id'=drink AND r->>'role'='BEVERAGE' AND NOT(drink=ANY(blocked)) AND (t#>>'{snapshot,goal}'<>'cut' OR r->>'cutEligible'='true') AND (NOT(r?'allowedGoals') OR (r->'allowedGoals')?(t#>>'{snapshot,goal}'))) THEN drink:=NULL;END IF;
   IF (SELECT array_agg(x->>'id') FROM jsonb_array_elements(p_plate) x JOIN jsonb_array_elements(c) r ON x->>'id'=r->>'id' WHERE r->>'role'='BEVERAGE') IS DISTINCT FROM (CASE WHEN drink IS NULL THEN NULL::text[] ELSE ARRAY[drink] END) THEN RAISE EXCEPTION 'V44_DRINK_MISMATCH';END IF;
 END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v46(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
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
 IF p_slot=1 AND NOT potok_nutrition.staging_drink_plate_allowed_v48(c,p_plate,p,t#>>'{snapshot,goal}',blocked,true) THEN RAISE EXCEPTION 'V46_DRINK_MISMATCH';END IF;
 updated:=jsonb_set(prior.week,path,p_plate,false);v:=prior.version+1;
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v49(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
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
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v51(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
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
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','ec18fafcf546e3291f679ac9aa56f3599dc6c35f8d51f6c8cbb48e952c9f8e60','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e');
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
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v59(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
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
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','ec18fafcf546e3291f679ac9aa56f3599dc6c35f8d51f6c8cbb48e952c9f8e60','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e');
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
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
END $function$;
CREATE OR REPLACE FUNCTION public.staging_menu_replace_v62(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_plate jsonb, p_exclusion_revision integer, p_calendar_revision integer, p_preference_revision integer)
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
 IF prior.version IS DISTINCT FROM p_version OR prior.target IS DISTINCT FROM t OR prior.catalog_digest NOT IN ('c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9','35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','ec18fafcf546e3291f679ac9aa56f3599dc6c35f8d51f6c8cbb48e952c9f8e60','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e') THEN RAISE EXCEPTION 'V46_STALE_DRAFT';END IF;
 b:=potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,p_version);
 IF b IS NULL OR (b->>'revision')::int IS DISTINCT FROM p_calendar_revision OR (b->>'startDate')::date+p_day-1<potok_nutrition.staging_calendar_today_v17(b->>'timeZone') THEN RAISE EXCEPTION 'V46_STALE_CALENDAR';END IF;
 IF EXISTS(SELECT FROM potok_nutrition.staging_personal_fact_v25 f WHERE f.account_id=a AND f.local_date=(b->>'startDate')::date+p_day-1 AND f.meal_type=(ARRAY['breakfast','lunch','dinner','snack'])[p_slot] AND f.retraction_event_id IS NULL) THEN RAISE EXCEPTION 'V46_RECORDED';END IF;
 c:=potok_nutrition.staging_breakfast_catalog_v33('c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9');
 PERFORM potok_nutrition.staging_breakfast_heads_v33('c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9');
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
 d:=potok_nutrition.staging_personal_goal_validate_v63(updated,c,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest','c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9','target',t,'version',v,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33('c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9',updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,'c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9',updated,d);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,(b->>'startDate')::date,b->>'timeZone');
 RETURN jsonb_build_object('draft',d,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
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
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e','35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF coalesce(prior.version,0) IS DISTINCT FROM p_base_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF prior.version IS NOT NULL AND NOT potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN
  IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V12_DRAFT_EXISTS';END IF;
  RETURN prior.draft;
 END IF;
 next_version:=coalesce(prior.version,0)+1;
 IF p_catalog_digest IS DISTINCT FROM 'c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v63(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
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
 IF p_catalog_digest IS NULL OR p_catalog_digest NOT IN ('4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e','c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e','35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9') THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.target_digest IS DISTINCT FROM p_target_digest OR prior.catalog_digest IS DISTINCT FROM p_catalog_digest THEN RAISE EXCEPTION 'V5_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 IF p_catalog_digest IS DISTINCT FROM 'c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM potok_nutrition.staging_breakfast_heads_v33(p_catalog_digest);
 saved:=potok_nutrition.staging_personal_goal_validate_v63(p_week,potok_nutrition.staging_breakfast_catalog_v33(p_catalog_digest),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(p_catalog_digest,p_week,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,1,p_catalog_digest,p_week,saved);RETURN saved;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_personal_goal_swap_v5(p_goal_revision uuid, p_target_digest text, p_version integer, p_day integer, p_slot integer, p_new_side text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
 saved:=potok_nutrition.staging_personal_goal_validate_v63(updated,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t)||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',prior.version+1,'createdAt',statement_timestamp());
 PERFORM potok_nutrition.staging_breakfast_verify_exact_v33(prior.catalog_digest,updated,t);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
END $function$;
CREATE OR REPLACE FUNCTION public.staging_personal_next_week_v32(p_goal_revision uuid, p_target_digest text, p_catalog_digest text, p_week jsonb, p_exclusion_revision integer, p_base_version integer, p_calendar_revision integer, p_start_date date, p_time_zone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
 validated:=potok_nutrition.staging_personal_goal_validate_v63(p_week,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,t);
 SELECT manifest_snapshot INTO STRICT manifest FROM potok_nutrition.adaptive_nutrition_candidate_manifests_v2 WHERE manifest_revision='74ee605a-eb33-4997-a35e-181573650000' AND publication_state='PUBLISHED' AND encode(canonical_digest,'hex')='46a2848bc3cf0e163b9b6a1a7b969dd72eafc6217c0148711fa1d04c06430be4';
 PERFORM potok_nutrition.staging_fact_week_preview_v25(catalog,payload,manifest,heads,p_week,t);
 v:=prior.version+1;
 validated:=validated||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',v,'createdAt',statement_timestamp());
 -- Deferred FK and transaction ensure the marker and draft are inseparable.
 INSERT INTO potok_nutrition.staging_personal_periods_v32(account_id,goal_revision,first_version) VALUES(a,p_goal_revision,v);
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(a,p_goal_revision,p_target_digest,t,v,p_catalog_digest,p_week,validated);
 INSERT INTO potok_nutrition.staging_personal_calendar_v17(account_id,goal_revision,version,calendar_revision,start_day,time_zone) VALUES(a,p_goal_revision,v,1,p_start_date,p_time_zone);
 RETURN jsonb_build_object('draft',validated,'calendar',potok_nutrition.staging_calendar_binding_v17(a,p_goal_revision,v));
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
 PERFORM potok_nutrition.staging_personal_goal_validate_v63(saved.week,c,saved.target#>>'{snapshot,goal}',CASE WHEN saved.target#>>'{snapshot,goal}'='cut' THEN ARRAY[]::text[] ELSE ARRAY['REFERENCE_SINGLE_WALNUT_30G'] END,saved.target);
 IF saved.catalog_digest IN ('c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f','13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e','7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d','63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63','dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a','ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797','63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d','3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e','35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e','c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9') THEN PERFORM potok_nutrition.staging_breakfast_heads_v33(saved.catalog_digest); s:=potok_nutrition.staging_breakfast_payload_v33(saved.catalog_digest);END IF;
 facts:=potok_nutrition.staging_shopping_facts_v6(c,m,s);
 RETURN potok_nutrition.staging_shopping_projection_v6(saved.week,c,facts,p_from_day,p_day_count)||jsonb_build_object('contract','potok-staging-personal-shopping-v6','goalRevision',saved.goal_revision,'version',saved.version,'catalogDigest',saved.catalog_digest,'targetDigest',saved.target_digest,'facts',facts);
END $function$;

REVOKE ALL ON FUNCTION potok_nutrition.staging_special_goal_preview_v63(jsonb,integer[]),potok_nutrition.staging_cut_day_v63(jsonb,jsonb),potok_nutrition.staging_personal_goal_validate_v63(jsonb,jsonb,text,text[],jsonb),public.staging_premium_goal_preview_v63(jsonb),public.staging_premium_goal_save_v63(uuid,jsonb,jsonb,text),public.staging_premium_goal_manual_v63(uuid,integer[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_premium_goal_preview_v63(jsonb),public.staging_premium_goal_save_v63(uuid,jsonb,jsonb,text),public.staging_premium_goal_manual_v63(uuid,integer[]) TO authenticated;
COMMIT;
