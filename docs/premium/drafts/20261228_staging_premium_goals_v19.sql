-- STAGING DRAFT ONLY. No activation/FACT. Owner approved trial policy, separate apply approval required.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V19_WRONG_CLUSTER'; END IF;
END $$;
ALTER TABLE public.user_goals ADD COLUMN premium_training_kind text, ADD COLUMN premium_body_fat numeric, ADD COLUMN premium_goal_policy_revision uuid;
CREATE TABLE potok_nutrition.staging_premium_goal_receipts_v19(
 account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 goal_revision uuid NOT NULL, policy_revision uuid NOT NULL CHECK(policy_revision='b793f6a4-d7aa-4ac4-86af-66c8001f9019'),
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(), PRIMARY KEY(account_id,goal_revision)
);
ALTER TABLE potok_nutrition.staging_premium_goal_receipts_v19 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_premium_goal_receipts_v19 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_premium_goal_receipts_v19 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION potok_nutrition.staging_special_goal_preview_v19(p jsonb,manual integer[] DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE mode text:=p->>'goal';gender text:=p->>'gender';age numeric:=(p->>'age')::numeric;w numeric:=(p->>'weight')::numeric;h numeric:=(p->>'height')::numeric;life text:=p->>'lifestyle';place text:=p->>'trainingPlace';training text:=p->>'trainingKind';intensity numeric:=(p->>'intensity')::numeric;bf numeric:=(p->>'bodyFat')::numeric;
 bmr numeric;tdee numeric;cal integer;b integer;f integer;c integer;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(p))<>10 OR NOT (p ?& ARRAY['goal','gender','age','weight','height','lifestyle','trainingPlace','trainingKind','intensity','bodyFat'])
 OR mode IS NULL OR mode NOT IN ('cut','recomposition') OR gender IS NULL OR gender NOT IN ('male','female')
 OR age IS NULL OR age<>trunc(age) OR age NOT BETWEEN 19 AND 64 OR w IS NULL OR w NOT BETWEEN 30 AND 300 OR h IS NULL OR h NOT BETWEEN 120 AND 250
 OR life IS NULL OR life NOT IN ('sedentary','light','moderate','high','very-high')
 OR place IS NULL OR place NOT IN ('none','home','gym') OR training IS NULL OR training NOT IN ('none','cardio','strength','mixed')
 OR (place='none')<>(training='none') OR bf IS NOT NULL AND bf NOT BETWEEN 0.000001 AND 99.999999 THEN RAISE EXCEPTION 'V19_PROFILE';END IF;
 IF mode='recomposition' AND training NOT IN ('strength','mixed') THEN RAISE EXCEPTION 'V19_STRENGTH_REQUIRED';END IF;
 IF intensity IS NULL OR mode='cut' AND intensity NOT IN (10,15) OR mode='recomposition' AND intensity NOT IN (0,5) THEN RAISE EXCEPTION 'V19_INTENSITY';END IF;
 IF w/(h/100)^2<18.5 OR life='very-high' THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
 bmr:=CASE gender WHEN 'male' THEN 88.362+13.397*w+4.799*h-5.677*age ELSE 447.593+9.247*w+3.098*h-4.33*age END;
 tdee:=bmr*CASE life WHEN 'sedentary' THEN 1.2 WHEN 'light' THEN 1.375 WHEN 'moderate' THEN 1.55 WHEN 'high' THEN 1.725 ELSE 1.9 END;
 cal:=round(tdee*(1-intensity/100));b:=ceil(w*2);f:=ceil(greatest(w*.8/.9,cal*.25/9));c:=round((cal-4*b-9*f)::numeric/4);
 IF manual IS NOT NULL THEN
  IF cardinality(manual)<>4 OR EXISTS (SELECT FROM unnest(manual) x WHERE x IS NULL OR x<0 OR x>99999) THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
  cal:=manual[1];b:=manual[2];f:=manual[3];c:=manual[4];
 END IF;
 IF abs(cal-4*b-9*f-4*c)>2 OR cal-50<greatest(1000,bmr) OR tdee-(cal-50)>w*.005*7700/7+1 OR cal>round(tdee) OR cal<round(tdee*(1-intensity/100))
 OR mode='cut' AND cal>round(tdee*.9) OR mode='recomposition' AND intensity=0 AND cal<>round(tdee)
 OR b<ceil(2*w) OR b>round(2.2*w) OR f*.9<.8*w OR f*.9*9<(cal+50)*.20 OR f*1.1*9>(cal-50)*.35 OR c*.85<2*w THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
 RETURN jsonb_build_object('goal',mode,'intensity',intensity,'bmr',round(bmr),'tdee',round(tdee),'calories',cal,'protein',b,'fat',f,'carbs',c);
END $$;

CREATE FUNCTION potok_nutrition.staging_special_input_v19(g public.user_goals) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('goal',CASE g.goal_type WHEN 'Сушка' THEN 'cut' WHEN 'Рекомпозиция тела' THEN 'recomposition' ELSE NULL END,
 'gender',g.gender,'age',g.age,'weight',g.current_weight,'height',g.height,'lifestyle',g.lifestyle,'trainingPlace',g.training_place,
 'trainingKind',g.premium_training_kind,'intensity',g.intensity::numeric,'bodyFat',g.premium_body_fat)
$$;

CREATE FUNCTION public.staging_premium_goal_scope_v19() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;mode text;
BEGIN
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor;
 mode:=CASE g.goal_type WHEN 'Сушка' THEN 'cut' WHEN 'Рекомпозиция тела' THEN 'recomposition' ELSE NULL END;
 RETURN jsonb_build_object('revision',g.goal_revision,'goal',mode,'trainingKind',CASE WHEN g.premium_training_kind IN ('none','cardio','strength','mixed') AND (g.training_place='none')=(g.premium_training_kind='none') THEN g.premium_training_kind ELSE NULL END,'bodyFat',CASE WHEN g.premium_body_fat>0 AND g.premium_body_fat<100 THEN g.premium_body_fat ELSE NULL END);
END $$;
CREATE FUNCTION public.staging_premium_goal_preview_v19(p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM potok_nutrition.staging_personal_goal_actor_v5();
 RETURN potok_nutrition.staging_special_goal_preview_v19(p_input);
END $$;
CREATE FUNCTION public.staging_premium_goal_save_v19(p_revision uuid,p_input jsonb,p_preview jsonb,p_zone text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;pr jsonb;rev uuid;day date;confirmed jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor FOR UPDATE;
 IF g.goal_revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'V19_STALE_GOAL'; END IF;
 pr:=potok_nutrition.staging_special_goal_preview_v19(p_input);
 IF pr IS DISTINCT FROM p_preview THEN RAISE EXCEPTION 'V19_PREVIEW_MISMATCH'; END IF;
 day:=potok_nutrition.staging_calendar_today_v17(p_zone);
 INSERT INTO public.user_goals(user_id,calories,protein,fat,carbs,goal_type,current_weight,target_weight,start_date,end_date,months_to_goal,bmr,tdee,training_place,gender,age,height,lifestyle,intensity,premium_training_kind,premium_body_fat,premium_goal_policy_revision)
 VALUES(actor,(pr->>'calories')::integer,(pr->>'protein')::numeric,(pr->>'fat')::numeric,(pr->>'carbs')::numeric,CASE pr->>'goal' WHEN 'cut' THEN 'Сушка' ELSE 'Рекомпозиция тела' END,(p_input->>'weight')::numeric,NULL,day,NULL,NULL,(pr->>'bmr')::integer,(pr->>'tdee')::integer,p_input->>'trainingPlace',p_input->>'gender',(p_input->>'age')::integer,(p_input->>'height')::numeric,p_input->>'lifestyle',p_input->>'intensity',p_input->>'trainingKind',(p_input->>'bodyFat')::numeric,'b793f6a4-d7aa-4ac4-86af-66c8001f9019')
 ON CONFLICT(user_id) DO UPDATE SET calories=EXCLUDED.calories,protein=EXCLUDED.protein,fat=EXCLUDED.fat,carbs=EXCLUDED.carbs,goal_type=EXCLUDED.goal_type,current_weight=EXCLUDED.current_weight,target_weight=NULL,start_date=EXCLUDED.start_date,end_date=NULL,months_to_goal=NULL,bmr=EXCLUDED.bmr,tdee=EXCLUDED.tdee,training_place=EXCLUDED.training_place,gender=EXCLUDED.gender,age=EXCLUDED.age,height=EXCLUDED.height,lifestyle=EXCLUDED.lifestyle,intensity=EXCLUDED.intensity,premium_training_kind=EXCLUDED.premium_training_kind,premium_body_fat=EXCLUDED.premium_body_fat,premium_goal_policy_revision=EXCLUDED.premium_goal_policy_revision,updated_at=statement_timestamp()
 WHERE public.user_goals.goal_revision IS NOT DISTINCT FROM p_revision
 RETURNING goal_revision INTO rev;
 IF rev IS NULL THEN RAISE EXCEPTION 'V19_STALE_GOAL';END IF;
 INSERT INTO potok_nutrition.staging_premium_goal_receipts_v19(account_id,goal_revision,policy_revision) VALUES(actor,rev,'b793f6a4-d7aa-4ac4-86af-66c8001f9019') ON CONFLICT DO NOTHING;
 confirmed:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED' OR confirmed#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM rev::text THEN RAISE EXCEPTION 'V19_SAVE_UNCONFIRMED';END IF;
 RETURN confirmed;
END $$;
CREATE FUNCTION public.staging_premium_goal_manual_v19(p_revision uuid,p_values integer[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();g public.user_goals%ROWTYPE;pr jsonb;rev uuid;confirmed jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 SELECT * INTO g FROM public.user_goals WHERE user_id=actor FOR UPDATE;
 IF g.goal_revision IS DISTINCT FROM p_revision OR p_revision IS NULL OR p_values IS NULL OR NOT EXISTS(SELECT FROM potok_nutrition.staging_premium_goal_receipts_v19 r WHERE r.account_id=actor AND r.goal_revision=p_revision) THEN RAISE EXCEPTION 'V19_STALE_GOAL';END IF;
 pr:=potok_nutrition.staging_special_goal_preview_v19(potok_nutrition.staging_special_input_v19(g),p_values);
 UPDATE public.user_goals SET calories=(pr->>'calories')::integer,protein=(pr->>'protein')::numeric,fat=(pr->>'fat')::numeric,carbs=(pr->>'carbs')::numeric,updated_at=statement_timestamp() WHERE user_id=actor RETURNING goal_revision INTO rev;
 INSERT INTO potok_nutrition.staging_premium_goal_receipts_v19(account_id,goal_revision,policy_revision) VALUES(actor,rev,'b793f6a4-d7aa-4ac4-86af-66c8001f9019') ON CONFLICT DO NOTHING;
 confirmed:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF confirmed->>'status' IS DISTINCT FROM 'CONFIRMED' OR confirmed#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM rev::text THEN RAISE EXCEPTION 'V19_SAVE_UNCONFIRMED';END IF;
 RETURN confirmed;
END $$;

CREATE OR REPLACE FUNCTION potok_nutrition.advance_goal_revision_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_semantic_change boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.goal_revision := pg_catalog.gen_random_uuid();
    RETURN NEW;
  END IF;

  v_semantic_change := ROW(
    NEW.calories, NEW.protein, NEW.fat, NEW.carbs, NEW.goal_type,
    NEW.current_weight, NEW.target_weight, NEW.start_date, NEW.end_date,
    NEW.months_to_goal, NEW.bmr, NEW.tdee, NEW.training_place,
    NEW.gender, NEW.age, NEW.height, NEW.lifestyle, NEW.intensity,
    NEW.premium_training_kind, NEW.premium_body_fat, NEW.premium_goal_policy_revision
  ) IS DISTINCT FROM ROW(
    OLD.calories, OLD.protein, OLD.fat, OLD.carbs, OLD.goal_type,
    OLD.current_weight, OLD.target_weight, OLD.start_date, OLD.end_date,
    OLD.months_to_goal, OLD.bmr, OLD.tdee, OLD.training_place,
    OLD.gender, OLD.age, OLD.height, OLD.lifestyle, OLD.intensity,
    OLD.premium_training_kind, OLD.premium_body_fat, OLD.premium_goal_policy_revision
  );
  NEW.goal_revision := CASE
    WHEN v_semantic_change THEN pg_catalog.gen_random_uuid()
    ELSE OLD.goal_revision
  END;
  RETURN NEW;
END
$function$;


CREATE OR REPLACE FUNCTION potok_nutrition.staging_personal_goal_current_v5(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE g public.user_goals%ROWTYPE;mode text;s jsonb;dig text;policy uuid;
BEGIN
 IF p_actor IS DISTINCT FROM auth.uid() OR p_actor IS NULL THEN RAISE EXCEPTION 'V5_ACCESS' USING ERRCODE='42501';END IF;
 SELECT * INTO g FROM public.user_goals WHERE user_id=p_actor FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','NO_GOAL');END IF;
 mode:=CASE g.goal_type WHEN 'Похудение' THEN 'loss' WHEN 'weight-loss' THEN 'loss' WHEN 'Поддержка формы' THEN 'maintain' WHEN 'maintain' THEN 'maintain' WHEN 'Набор массы' THEN 'gain' WHEN 'gain' THEN 'gain' WHEN 'Сушка' THEN 'cut' WHEN 'Рекомпозиция тела' THEN 'recomposition' ELSE NULL END;
 policy:='55b89e33-34dc-5ba9-a356-939de8f1b120';
 IF mode IN ('cut','recomposition') THEN
  IF g.premium_goal_policy_revision IS DISTINCT FROM 'b793f6a4-d7aa-4ac4-86af-66c8001f9019'::uuid OR NOT EXISTS (SELECT FROM potok_nutrition.staging_premium_goal_receipts_v19 r WHERE r.account_id=p_actor AND r.goal_revision=g.goal_revision) THEN RETURN jsonb_build_object('status','GOAL_REVIEW_REQUIRED');END IF;
  BEGIN PERFORM potok_nutrition.staging_special_goal_preview_v19(potok_nutrition.staging_special_input_v19(g),ARRAY[g.calories,g.protein::int,g.fat::int,g.carbs::int]); EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('status','GOAL_REVIEW_REQUIRED');END;
  policy:='b793f6a4-d7aa-4ac4-86af-66c8001f9019';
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
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_personal_goal_validate_v5(w jsonb,catalog jsonb,goal text,unavailable text[],confirmed_target numeric[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE target numeric[]; lower_bounds numeric[]; upper_bounds numeric[];
 axes text[]:=ARRAY['calories','protein','fat','carbs','fiber'];types text[]:=ARRAY['breakfast','lunch','dinner','snack'];
 lows numeric[]:=ARRAY[.25,.20,.20,.10];highs numeric[]:=ARRAY[.35,.35,.35,.20];
 d jsonb;p jsonb;c jsonb;r jsonb;first_r jsonb;second_r jsonb;main_id text;main_family text;id text;f integer;
 k text;i integer;j integer:=0;s integer;day_size integer;side_count integer;veg_count integer;usable_produce boolean;
 n numeric[];dayn numeric[];days jsonb:='[]';meals jsonb;plate_sig text;plate_sigs text[];day_sig text;
 used_days text[]:=ARRAY[]::text[];used_plates text[]:=ARRAY[]::text[];used_mains text[]:=ARRAY[]::text[];used_families text[]:=ARRAY[]::text[];
 used_day_ids text[];factor text;expected integer[];fid text;
BEGIN
 target:=confirmed_target; IF goal IS NULL OR goal NOT IN ('loss','maintain','gain','cut','recomposition') OR target IS NULL OR cardinality(target)<>4 OR EXISTS(SELECT FROM unnest(target) x WHERE x IS NULL OR x::text IN ('NaN','Infinity','-Infinity') OR x<0 OR x>999999999 OR x<>trunc(x)) OR target[1]-50<1000 OR abs(target[1]-4*target[2]-9*target[3]-4*target[4])>2 THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED'; END IF;
 IF target IS NULL OR w IS NULL OR pg_column_size(w)>32768 OR jsonb_typeof(w)<>'array' OR jsonb_array_length(w)<>7 OR jsonb_typeof(catalog)<>'array' OR jsonb_array_length(catalog) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'V4_SCOPE'; END IF;
 IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(catalog))<>jsonb_array_length(catalog) OR EXISTS(SELECT FROM unnest(unavailable) x WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) y WHERE y->>'id'=x)) THEN RAISE EXCEPTION 'V4_CATALOG';END IF;
 lower_bounds:=ARRAY[target[1]-50,target[2]*.9,target[3]*.9,target[4]*.85]; upper_bounds:=ARRAY[target[1]+50,target[2]*1.1,target[3]*1.1,target[4]*1.15];
 FOR d IN SELECT value FROM jsonb_array_elements(w) LOOP
  j:=j+1;s:=0;dayn:=ARRAY[0,0,0,0,0]::numeric[];meals:='[]';plate_sigs:=ARRAY[]::text[];used_day_ids:=ARRAY[]::text[];main_family:=NULL;
  IF jsonb_typeof(d)<>'array' OR jsonb_array_length(d)<>4 THEN RAISE EXCEPTION 'V4_DAY';END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(d) LOOP
   s:=s+1;n:=ARRAY[0,0,0,0,0]::numeric[];i:=0;side_count:=0;veg_count:=0;usable_produce:=false;first_r:=NULL;second_r:=NULL;
   IF jsonb_typeof(p)<>'array' OR jsonb_array_length(p) NOT BETWEEN 1 AND 3 OR (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p))<>jsonb_array_length(p) THEN RAISE EXCEPTION 'V4_PLATE';END IF;
   SELECT string_agg(value->>'id','|' ORDER BY value->>'id') INTO plate_sig FROM jsonb_array_elements(p);
   IF plate_sig=ANY(plate_sigs) THEN RAISE EXCEPTION 'V4_IDENTICAL_PLATE';END IF;plate_sigs:=array_append(plate_sigs,plate_sig);used_plates:=array_append(used_plates,plate_sig);
   FOR c IN SELECT value FROM jsonb_array_elements(p) LOOP
    i:=i+1;id:=c->>'id';factor:=c->>'twelfths';
    IF id IS NULL OR id=ANY(unavailable) OR factor IS NULL OR factor !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;f:=factor::int;
    SELECT value INTO STRICT r FROM jsonb_array_elements(catalog) WHERE value->>'id'=id;
    IF r->>'specialty'<>'false' OR r->>'expensive'<>'false' OR goal='cut' AND r->>'cutEligible'<>'true' THEN RAISE EXCEPTION 'V4_INELIGIBLE';END IF;
    expected:=CASE r->>'portionKind' WHEN 'fixed' THEN ARRAY[12] WHEN 'grain' THEN ARRAY[12,15,18,21,24] WHEN 'fruit' THEN ARRAY[12,15,18] WHEN 'cookedProtein' THEN ARRAY[10,12,14,16] ELSE NULL END;
    IF expected IS NULL OR NOT(f=ANY(expected)) THEN RAISE EXCEPTION 'V4_UNADMITTED_PORTION';END IF;
    IF (SELECT count(*) FROM unnest(used_day_ids) x WHERE x=id)>=2 OR id=ANY(used_day_ids) AND r->>'reusable'<>'true' THEN RAISE EXCEPTION 'V4_SAME_DAY_REPEAT';END IF;
    used_day_ids:=array_append(used_day_ids,id);
    IF i=1 THEN first_r:=r;ELSIF i=2 THEN second_r:=r;END IF;
    usable_produce:=usable_produce OR coalesce((r->>'produceSource')::boolean,false);
    IF s IN (2,3) AND i>1 THEN
     IF r->>'anchor'<>'NONE' OR NOT (r->'allowedMealTypes' ? types[s]) THEN RAISE EXCEPTION 'V4_SIDE';END IF;
     IF r->>'role'='CARB_SIDE' THEN side_count:=side_count+1;ELSIF r->>'role' IN ('VEGETABLE_SIDE','SALAD') THEN veg_count:=veg_count+1;ELSE RAISE EXCEPTION 'V4_SIDE';END IF;
    END IF;
    FOR day_size IN 1..5 LOOP
     k:=axes[day_size];IF r#>>ARRAY['nutrition',k] IS NULL OR (r#>>ARRAY['nutrition',k]) !~ '^(0|[1-9][0-9]{0,5})\.[0-9]{3}$' THEN RAISE EXCEPTION 'V4_NUTRIENT';END IF;
     -- Keep exact integer twelfths of milliunits until totals are validated.
     n[day_size]:=n[day_size]+(r#>>ARRAY['nutrition',k])::numeric*1000*f;
    END LOOP;
   END LOOP;
   IF s=4 THEN
    IF i<>1 OR first_r->>'snackEligible'<>'true' OR NOT(first_r->'allowedMealTypes'?'snack') OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7' THEN RAISE EXCEPTION 'V4_SNACK';END IF;
   ELSIF s=1 THEN
    IF first_r->>'role'<>'MAIN_COMPONENT' OR first_r->>'anchor'<>'COMPLETE' OR NOT(first_r->'allowedMealTypes'?'breakfast') THEN RAISE EXCEPTION 'V4_BREAKFAST';END IF;
    IF first_r->>'porridge'='true' THEN
     IF i<>2 OR second_r->>'breakfastCompanion'<>'true' OR p#>>'{1,twelfths}'<>'12' THEN RAISE EXCEPTION 'V4_BREAKFAST_COMPANION';END IF;
    ELSIF i<>1 OR first_r->>'proteinSource'<>'true' OR first_r->>'produceSource'<>'true' THEN RAISE EXCEPTION 'V4_BREAKFAST';END IF;
   ELSE
    IF first_r->>'role'<>'MAIN_COMPONENT' OR first_r->>'proteinSource'<>'true' OR NOT(first_r->'allowedMealTypes'?types[s] OR first_r->>'id'='59718a40-3152-5196-919c-aabeabae2fa7') THEN RAISE EXCEPTION 'V4_MAIN';END IF;
    IF first_r->>'anchor'='COMPLETE' THEN IF i<>1 OR first_r->>'produceSource'<>'true' THEN RAISE EXCEPTION 'V4_MAIN';END IF;
    ELSIF first_r->>'anchor'='PARTIAL' THEN IF i<2 OR side_count>1 OR veg_count>1 OR NOT usable_produce THEN RAISE EXCEPTION 'V4_SIDE';END IF;
    ELSE RAISE EXCEPTION 'V4_MAIN';END IF;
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
END $$;
CREATE OR REPLACE FUNCTION public.staging_personal_goal_save_v5(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();cur jsonb;t jsonb;blocked text[];prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;saved jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);t:=cur->'target';
 SELECT array(SELECT jsonb_array_elements_text(potok_nutrition.staging_exclusion_current_v12(actor)->'blocked')) INTO blocked;
 IF cur->>'status'<>'CONFIRMED' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_REVIEW_REQUIRED';END IF;
 IF p_goal_revision IS DISTINCT FROM (t#>>'{snapshot,goalRevision}')::uuid OR p_target_digest IS DISTINCT FROM t->>'targetDigest' THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 IF p_catalog_digest IS DISTINCT FROM '4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF FOUND THEN IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t OR prior.target_digest IS DISTINCT FROM p_target_digest THEN RAISE EXCEPTION 'V5_DRAFT_EXISTS';END IF;RETURN prior.draft;END IF;
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_multi_goal_catalog_v4(),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',1,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,1,p_catalog_digest,p_week,saved);RETURN saved;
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
 catalog:=potok_nutrition.staging_multi_goal_catalog_v4();
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(catalog) r WHERE r->>'id'=p_new_side AND r->>'role'='CARB_SIDE') THEN RAISE EXCEPTION 'V5_SWAP_SIDE';END IF;
 path:=ARRAY[(p_day-1)::text,(p_slot-1)::text];plate:=prior.week#>path;
 SELECT (e.ordinality-1)::int,e.value->>'id' INTO STRICT ix,old_id FROM jsonb_array_elements(plate) WITH ORDINALITY e(value,ordinality) JOIN jsonb_array_elements(catalog) r ON r->>'id'=e.value->>'id' WHERE r->>'role'='CARB_SIDE';
 IF old_id=p_new_side THEN RAISE EXCEPTION 'V5_SWAP_SIDE';END IF;
 updated:=jsonb_set(prior.week,path||ARRAY[ix::text,'id'],to_jsonb(p_new_side),false);
 saved:=potok_nutrition.staging_personal_goal_validate_v5(updated,catalog,t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',prior.catalog_digest,'target',t,'version',prior.version+1,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,prior.version+1,prior.catalog_digest,updated,saved);RETURN saved;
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
 IF p_catalog_digest IS DISTINCT FROM '4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e' THEN RAISE EXCEPTION 'V5_CATALOG_CHANGED';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF coalesce(prior.version,0) IS DISTINCT FROM p_base_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF prior.version IS NOT NULL AND NOT potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN
  IF prior.week IS DISTINCT FROM p_week OR prior.target IS DISTINCT FROM t THEN RAISE EXCEPTION 'V12_DRAFT_EXISTS';END IF;
  RETURN prior.draft;
 END IF;
 next_version:=coalesce(prior.version,0)+1;
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_multi_goal_catalog_v4(),t#>>'{snapshot,goal}',CASE WHEN t#>>'{snapshot,goal}'='cut' THEN blocked ELSE array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G') END,potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,next_version,p_catalog_digest,p_week,saved);
 RETURN saved;
END $$;
REVOKE ALL ON FUNCTION potok_nutrition.staging_special_goal_preview_v19(jsonb,integer[]),potok_nutrition.staging_special_input_v19(public.user_goals),public.staging_premium_goal_scope_v19(),public.staging_premium_goal_preview_v19(jsonb),public.staging_premium_goal_save_v19(uuid,jsonb,jsonb,text),public.staging_premium_goal_manual_v19(uuid,integer[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_premium_goal_scope_v19(),public.staging_premium_goal_preview_v19(jsonb),public.staging_premium_goal_save_v19(uuid,jsonb,jsonb,text),public.staging_premium_goal_manual_v19(uuid,integer[]) TO authenticated;
COMMIT;
