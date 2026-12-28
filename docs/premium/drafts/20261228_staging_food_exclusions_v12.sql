-- Staging-only personal ingredient preferences. Not an allergy service.
-- Existing saved plans remain immutable; only a new valid plan is appended.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' OR (SELECT system_identifier::text FROM pg_control_system())<>'7642734024280108049' THEN RAISE EXCEPTION 'V12_WRONG_CLUSTER'; END IF;
END $$;
CREATE TABLE potok_nutrition.staging_personal_exclusions_v12 (
 account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 revision int NOT NULL CHECK(revision>0), excluded_keys text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(),PRIMARY KEY(account_id,revision));
ALTER TABLE potok_nutrition.staging_personal_exclusions_v12 ENABLE ROW LEVEL SECURITY;
ALTER TABLE potok_nutrition.staging_personal_exclusions_v12 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON potok_nutrition.staging_personal_exclusions_v12 FROM PUBLIC,anon,authenticated,service_role;

-- Exact manually reviewed group membership from V6 source identity evidence
-- for the pinned 99-recipe V4 catalog, including raw/cooked variants and sauces.
CREATE FUNCTION potok_nutrition.staging_exclusion_mapping_v12() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT $map${"avocado":["2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","D34"],"egg":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","B14","D18","D27","D34","OLD022","OLD024","OLD025","OLD122","P03","S09","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"chicken":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","827dbbbf-980e-435d-803a-fec2378fac35","D13","D26","OLD044","OLD070","OLD083","P01","P03","P16","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"turkey":["225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","6ad719f0-be77-5501-b22b-0be3bcfd1a02","D21","D35","OLD045","OLD066","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"beef":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","53da7aa9-a31c-5e7c-b618-bc671550f7ff","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","OLD043","P02","P14","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"fish":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D22","D23","D24","D25","D36","OLD056","OLD076","P20","d004887e-5563-5868-9506-0da017962464"],"cod":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","59718a40-3152-5196-919c-aabeabae2fa7","D23","OLD076","d004887e-5563-5868-9506-0da017962464"],"herring":["D25"],"mackerel":["D24","P20"],"pollock":["D22"],"tuna":["OLD056"],"pink_salmon":["D36"],"dairy":["B14","B20","G09","G13","OLD013","OLD015","OLD016","OLD017","OLD019","OLD020","OLD042"],"milk":["B14","B20","OLD013","OLD015","OLD016","OLD017","OLD019","OLD042"],"butter":["B14","G09","G13","OLD017","OLD019","OLD020"],"nuts":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"almond":["448e0ba3-30ab-53ee-b288-99e699d8e23f","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"walnut":["B20","D30","D31","OLD015","REFERENCE_SINGLE_WALNUT_30G"],"flax":["B06"],"buckwheat":["D01","D29","G09","OLD017","OLD040","OLD045","OLD066","OLD083","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"oats":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","B17","B20","D02","D30","OLD013","OLD015","OLD016","a5ac2c45-909a-51ce-b91e-885ed1b7ee64"],"rice":["D03","OLD044","d004887e-5563-5868-9506-0da017962464"],"bulgur":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03"],"barley":["225e698e-5029-5b09-b977-cfd8ec4f9335","53da7aa9-a31c-5e7c-b618-bc671550f7ff","D05","G04","G07","OLD020"],"millet":["D28","D32","OLD019","OLD042"],"pasta":["OLD056"],"wheat":["827dbbbf-980e-435d-803a-fec2378fac35","D04","G03","G15","OLD056","OLD083","P01","P02","P16"],"flour":["P01","P02"],"breadcrumbs":["OLD083"],"chickpeas":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3"],"lentils":["9a15ba0f-d03a-5a1a-a60f-eb837adc85bb"],"beans":["D09","G13"],"potato":["0955b6f4-95a9-5443-adf8-df27f7e3079c","5776339f-7b1b-5df6-bb97-76624be939ac","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D06","G05","OLD043","OLD066","OLD070","OLD076"],"carrot":["0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","5776339f-7b1b-5df6-bb97-76624be939ac","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","D11","G04","G07","G10","G11","G17","OLD045","OLD066","OLD076","P01","P14","S03","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"tomato":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","34bd3772-0428-5690-998d-36b4a9cd53e3","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","G03","G07","G10","G13","G17","OLD022","OLD056","P01","P02","P16","S02","S09","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a99a71af-9857-5c43-ab95-ea916b2d2ade","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"cucumber":["0c4bf1a0-a55f-5b45-a5bc-480c628b5044","2625d36f-2671-5f16-b50e-333f87a6b4fb","59718a40-3152-5196-919c-aabeabae2fa7","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","OLD122","S02","S03"],"onion":["53da7aa9-a31c-5e7c-b618-bc671550f7ff","6ad719f0-be77-5501-b22b-0be3bcfd1a02","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G04","G07","G10","G13","G17","OLD040","OLD043","OLD045","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"garlic":["D13","G03","G05","G07","G11","G13","G15","G16","G17","P14","P16","S09"],"mushrooms":["225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","OLD025","OLD040","a99a71af-9857-5c43-ab95-ea916b2d2ade"],"cabbage":["4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","G10","G17","S02","S03"],"broccoli":["8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","D07","G15","OLD024","d004887e-5563-5868-9506-0da017962464"],"cauliflower":["D08","G16"],"brussels":["D10"],"zucchini":["827dbbbf-980e-435d-803a-fec2378fac35","D12","OLD076","S09","a8960ad1-cf81-5ffc-94fe-0394dc75b17f"],"eggplant":["G04","G17"],"beet":["G14","OLD070"],"pumpkin":["D28","OLD016","OLD019"],"sweet_pepper":["34bd3772-0428-5690-998d-36b4a9cd53e3","G03"],"apple":["832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","D30","OLD013","OLD020","S03","e73bd691-ae63-5583-b4c5-cc00a11c9e1f","fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca"],"pear":["448e0ba3-30ab-53ee-b288-99e699d8e23f","OLD015","OLD042"],"banana":["B06","B17","B20","D29","D31"],"lemon":["G15","P20","S02"],"honey":["B20","G14","P16","S03"],"olive_oil":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","0c4bf1a0-a55f-5b45-a5bc-480c628b5044","225e698e-5029-5b09-b977-cfd8ec4f9335","34bd3772-0428-5690-998d-36b4a9cd53e3","4f8589d5-eee9-539f-8f0b-700cc3c8c980","53da7aa9-a31c-5e7c-b618-bc671550f7ff","5776339f-7b1b-5df6-bb97-76624be939ac","5bcd8e31-53f4-5f25-a81e-8d1b87c5336b","6ad719f0-be77-5501-b22b-0be3bcfd1a02","827dbbbf-980e-435d-803a-fec2378fac35","832ed7a7-a3d7-56a1-82e3-0c6c08dadbee","8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb","9a15ba0f-d03a-5a1a-a60f-eb837adc85bb","G15","OLD022","OLD024","OLD025","OLD040","OLD043","OLD044","OLD045","OLD056","OLD066","OLD070","OLD076","OLD083","S02","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","a99a71af-9857-5c43-ab95-ea916b2d2ade","d004887e-5563-5868-9506-0da017962464","ea472747-0761-57c4-8b93-ff5c3e1b370f"],"sunflower_oil":["G03","G04","G05","G07","G10","G11","G13","G14","G16","G17","P01","P02","P14","P16","S03","S09"],"salt":["0955b6f4-95a9-5443-adf8-df27f7e3079c","0b2c9ce7-c5e5-4b5e-b89f-67acfbfc2f32","225e698e-5029-5b09-b977-cfd8ec4f9335","4f8589d5-eee9-539f-8f0b-700cc3c8c980","6ad719f0-be77-5501-b22b-0be3bcfd1a02","B14","B17","G03","G04","G05","G07","G09","G10","G11","G13","G14","G16","G17","OLD066","OLD070","OLD076","OLD083","P01","P02","P03","P14","P20","S02","S03","S09","a5ac2c45-909a-51ce-b91e-885ed1b7ee64","a8960ad1-cf81-5ffc-94fe-0394dc75b17f","d004887e-5563-5868-9506-0da017962464"],"basil":["G03","G09"],"cinnamon":["D29","OLD013","OLD015","OLD016","OLD020"],"curry":["G16"],"oregano":["G03","G11","G16"],"black_pepper":["D21","D22","D23","D24","D25","D26","D35","D36","G07","G10","G13","G14","G16","G17","P01","P02","P03","P14"],"dill":["G13","S02","S03"],"mustard":["G14","G16"],"vinegar":["G14","S03"],"thyme":["G14"],"vanilla":["B17","B20"],"rosemary":["P20"],"parsley":["G03","G05","G10","G17","S09"],"soy_sauce":["G15","P16"]}$map$::jsonb
$$;
CREATE FUNCTION potok_nutrition.staging_exclusion_blocked_v12(keys text[]) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE mapping jsonb:=potok_nutrition.staging_exclusion_mapping_v12(); result text[];
BEGIN
 IF keys IS NULL OR cardinality(keys)>69 OR array_position(keys,NULL) IS NOT NULL OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys) OR EXISTS(SELECT FROM unnest(keys) k WHERE NOT(mapping?k)) THEN RAISE EXCEPTION 'V12_EXCLUSIONS'; END IF;
 SELECT coalesce(array_agg(DISTINCT id COLLATE "C" ORDER BY id COLLATE "C"),ARRAY[]::text[]) INTO result FROM unnest(keys) k CROSS JOIN LATERAL jsonb_array_elements_text(mapping->k) id;
 RETURN result;
END $$;
CREATE FUNCTION potok_nutrition.staging_exclusion_current_v12(actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE r int; k text[];
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'V12_ACCESS' USING ERRCODE='42501';END IF;
 SELECT revision,excluded_keys INTO r,k FROM potok_nutrition.staging_personal_exclusions_v12 WHERE account_id=actor ORDER BY revision DESC LIMIT 1;
 k:=coalesce(k,ARRAY[]::text[]);
 RETURN jsonb_build_object('revision',coalesce(r,0),'keys',k,'blocked',potok_nutrition.staging_exclusion_blocked_v12(k));
END $$;
CREATE FUNCTION potok_nutrition.staging_exclusion_contains_v12(w jsonb,blocked text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM jsonb_array_elements(w) d CROSS JOIN LATERAL jsonb_array_elements(d) m CROSS JOIN LATERAL jsonb_array_elements(m) p WHERE p->>'id'=ANY(blocked))
$$;
CREATE FUNCTION public.staging_personal_exclusion_read_v12() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); state jsonb; ctx jsonb; saved potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE; rev uuid; blocked text[]; incompatible boolean:=false;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 ctx:=public.staging_personal_goal_read_v5();rev:=(ctx#>>'{target,snapshot,goalRevision}')::uuid;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF rev IS NOT NULL THEN
  SELECT * INTO saved FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=rev ORDER BY version DESC LIMIT 1;
  IF FOUND THEN
   IF (ctx#>>'{draft,version}')::int IS DISTINCT FROM saved.version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
   incompatible:=potok_nutrition.staging_exclusion_contains_v12(saved.week,blocked);
   IF incompatible THEN ctx:=jsonb_set(ctx,'{draft}','null'::jsonb);END IF;
  END IF;
 END IF;
 RETURN ctx||jsonb_build_object('exclusions',state,'baseVersion',coalesce(saved.version,0),'previousPlanIncompatible',incompatible);
END $$;

CREATE FUNCTION public.staging_personal_exclusion_set_v12(p_revision int,p_keys text[]) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); state jsonb; ordered text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 PERFORM potok_nutrition.staging_exclusion_blocked_v12(p_keys);
 SELECT coalesce(array_agg(k COLLATE "C" ORDER BY k COLLATE "C"),ARRAY[]::text[]) INTO ordered FROM unnest(p_keys) k;
 IF to_jsonb(ordered) IS DISTINCT FROM state->'keys' THEN
  INSERT INTO potok_nutrition.staging_personal_exclusions_v12(account_id,revision,excluded_keys) VALUES(actor,p_revision+1,ordered);
 END IF;
 RETURN public.staging_personal_exclusion_read_v12();
END $$;

CREATE FUNCTION public.staging_personal_exclusion_save_v12(p_goal_revision uuid,p_target_digest text,p_catalog_digest text,p_week jsonb,p_exclusion_revision int,p_base_version int) RETURNS jsonb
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
 saved:=potok_nutrition.staging_personal_goal_validate_v5(p_week,potok_nutrition.staging_multi_goal_catalog_v4(),t#>>'{snapshot,goal}',array_append(blocked,'REFERENCE_SINGLE_WALNUT_30G'),potok_nutrition.staging_personal_goal_values_v5(t))||jsonb_build_object('contract','potok-staging-personal-goal-draft-v5','catalogDigest',p_catalog_digest,'target',t,'version',next_version,'createdAt',statement_timestamp());
 INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5(account_id,goal_revision,target_digest,target,version,catalog_digest,week,draft) VALUES(actor,p_goal_revision,p_target_digest,t,next_version,p_catalog_digest,p_week,saved);
 RETURN saved;
END $$;

CREATE FUNCTION public.staging_personal_exclusion_swap_v12(p_goal_revision uuid,p_target_digest text,p_version int,p_day int,p_slot int,p_new_side text,p_exclusion_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5(); state jsonb; cur jsonb; prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;blocked text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_exclusion_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);
 IF cur->>'status' IS DISTINCT FROM 'CONFIRMED' OR cur#>>'{target,snapshot,goalRevision}' IS DISTINCT FROM p_goal_revision::text THEN RAISE EXCEPTION 'GOAL_NUTRITION_TARGET_STALE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF p_new_side=ANY(blocked) OR potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN RAISE EXCEPTION 'V12_EXCLUDED_RECIPE';END IF;
 RETURN public.staging_personal_goal_swap_v5(p_goal_revision,p_target_digest,p_version,p_day,p_slot,p_new_side);
END $$;

-- Existing goal history is unchanged; current shopping cannot use a newly excluded plan.
CREATE FUNCTION public.staging_personal_exclusion_shopping_v12(p_goal_revision uuid,p_version int,p_from_day int,p_day_count int,p_exclusion_revision int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=potok_nutrition.staging_personal_goal_actor_v5();state jsonb;cur jsonb;prior potok_nutrition.staging_personal_goal_drafts_v5%ROWTYPE;blocked text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-exclusion-v12:'||actor::text,0));
 state:=potok_nutrition.staging_exclusion_current_v12(actor);
 IF p_exclusion_revision IS DISTINCT FROM (state->>'revision')::int THEN RAISE EXCEPTION 'V12_STALE_EXCLUSIONS';END IF;
 cur:=potok_nutrition.staging_personal_goal_current_v5(actor);
 PERFORM pg_advisory_xact_lock(hashtextextended('stage-personal-goal-v5:'||actor::text||':'||p_goal_revision::text,0));
 SELECT * INTO STRICT prior FROM potok_nutrition.staging_personal_goal_drafts_v5 WHERE account_id=actor AND goal_revision=p_goal_revision ORDER BY version DESC LIMIT 1;
 IF prior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'V12_STALE_PLAN';END IF;
 SELECT array(SELECT jsonb_array_elements_text(state->'blocked')) INTO blocked;
 IF cur#>>'{target,snapshot,goalRevision}'=p_goal_revision::text AND potok_nutrition.staging_exclusion_contains_v12(prior.week,blocked) THEN RAISE EXCEPTION 'V12_EXCLUDED_RECIPE';END IF;
 RETURN public.staging_personal_shopping_read_v6(p_goal_revision,p_version,p_from_day,p_day_count);
END $$;

REVOKE ALL ON FUNCTION potok_nutrition.staging_exclusion_mapping_v12(),potok_nutrition.staging_exclusion_blocked_v12(text[]),potok_nutrition.staging_exclusion_current_v12(uuid),potok_nutrition.staging_exclusion_contains_v12(jsonb,text[]),public.staging_personal_exclusion_read_v12(),public.staging_personal_exclusion_set_v12(int,text[]),public.staging_personal_exclusion_save_v12(uuid,text,text,jsonb,int,int),public.staging_personal_exclusion_swap_v12(uuid,text,int,int,int,text,int),public.staging_personal_exclusion_shopping_v12(uuid,int,int,int,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staging_personal_exclusion_read_v12(),public.staging_personal_exclusion_set_v12(int,text[]),public.staging_personal_exclusion_save_v12(uuid,text,text,jsonb,int,int),public.staging_personal_exclusion_swap_v12(uuid,text,int,int,int,text,int),public.staging_personal_exclusion_shopping_v12(uuid,int,int,int,int) TO authenticated;
COMMIT;
