-- STAGING ONLY: owner approved explicit smaller cut offer; the preview/save
-- RPCs still independently validate the selected intensity and exact nutrition.
-- All existing goal receipts, targets, account access and menu bands are retained.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V60_WRONG_CLUSTER'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='potok_nutrition.staging_special_goal_preview_v19(jsonb,integer[])'::regprocedure
  AND md5(prosrc)='6c96dac3a16625dbf3b53c6267d61563' AND NOT prosecdef AND provolatile='i'
  AND proacl::text='{postgres=X/postgres}' AND proconfig=ARRAY['search_path=pg_catalog']) THEN RAISE EXCEPTION 'V60_UNEXPECTED_BASE'; END IF;
END $$;
CREATE OR REPLACE FUNCTION potok_nutrition.staging_special_goal_preview_v19(p jsonb,manual integer[] DEFAULT NULL) RETURNS jsonb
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
 OR b<ceil(2*w) OR b>round(2.2*w) OR f*.9<.8*w OR f*.9*9<(cal+50)*.20 OR f*1.1*9>(cal-50)*.35 OR c*.85<2*w THEN RAISE EXCEPTION 'V19_REVIEW';END IF;
 RETURN jsonb_build_object('goal',mode,'intensity',intensity,'bmr',round(bmr),'tdee',round(tdee),'calories',cal,'protein',b,'fat',f,'carbs',c);
END $$;
COMMIT;
