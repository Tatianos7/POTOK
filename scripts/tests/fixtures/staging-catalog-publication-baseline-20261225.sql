CREATE OR REPLACE FUNCTION potok_nutrition.publish_candidate_manifest_v2(p_manifest_canonical bytea, p_expected_head_revision uuid, p_new_head_revision uuid, p_publication_operation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_manifest jsonb := potok_nutrition.require_canonical_json_v2(p_manifest_canonical);
  v_revision uuid;
  v_supersedes uuid;
  v_existing_head potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2%ROWTYPE;
  v_entry jsonb;
  v_index integer;
  v_had_head boolean;
  v_updated integer;
BEGIN
  IF SESSION_USER <> 'postgres' OR CURRENT_USER <> 'postgres' THEN
    RAISE EXCEPTION 'owner-controlled manifest publication required' USING ERRCODE = '42501';
  END IF;
  IF p_new_head_revision IS NULL OR p_publication_operation_id IS NULL THEN
    RAISE EXCEPTION 'publication identities required' USING ERRCODE = '22023';
  END IF;
  IF v_manifest ->> 'contract' <> 'potok-adaptive-candidate-manifest-v2'
     OR v_manifest ->> 'encoding' <> 'potok-adaptive-candidate-manifest-v2-canonical-json-v1'
     OR NOT potok_nutrition.jsonb_has_exact_keys_v1(v_manifest, ARRAY[
       'contract','encoding','manifestRevision','supersedesManifestRevision',
       'publicationState','publishedAt','entries'
     ])
     OR v_manifest ->> 'publicationState' <> 'PUBLISHED'
     OR pg_catalog.jsonb_typeof(v_manifest -> 'entries') <> 'array'
     OR pg_catalog.jsonb_array_length(v_manifest -> 'entries') = 0 THEN
    RAISE EXCEPTION 'only non-empty reviewed PUBLISHED manifest v2 may be published' USING ERRCODE = '22023';
  END IF;
  v_revision := (v_manifest ->> 'manifestRevision')::uuid;
  v_supersedes := NULLIF(v_manifest ->> 'supersedesManifestRevision', '')::uuid;
  SELECT * INTO v_existing_head FROM potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2
   WHERE singleton FOR UPDATE;
  v_had_head := FOUND;
  IF v_had_head THEN
    IF v_existing_head.head_revision <> p_expected_head_revision
       OR v_existing_head.current_manifest_revision IS DISTINCT FROM v_supersedes THEN
      RAISE EXCEPTION 'manifest head CAS conflict' USING ERRCODE = '40001';
    END IF;
  ELSIF p_expected_head_revision IS NOT NULL OR v_supersedes IS NOT NULL THEN
    RAISE EXCEPTION 'initial manifest publication requires null predecessor/head' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (
      SELECT e.value ->> 'recipeId' recipe_id, e.value ->> 'recipeRevisionId' recipe_revision_id,
             e.value ->> 'portionRevisionId' portion_revision_id,
             e.value ->> 'eligibilityRevisionId' eligibility_revision_id,
             pg_catalog.count(*) OVER (PARTITION BY e.value ->> 'recipeId', e.value ->> 'recipeRevisionId',
               e.value ->> 'portionRevisionId', e.value ->> 'eligibilityRevisionId') duplicates
        FROM pg_catalog.jsonb_array_elements(v_manifest -> 'entries') e(value)
    ) x WHERE x.duplicates > 1
  ) THEN
    RAISE EXCEPTION 'duplicate manifest component identity' USING ERRCODE = '23505';
  END IF;
  INSERT INTO potok_nutrition.adaptive_nutrition_candidate_manifests_v2 (
    manifest_revision, supersedes_manifest_revision, publication_state, canonical_bytes,
    manifest_snapshot, canonical_digest, published_at, publication_operation_id, published_by_role
  ) VALUES (
    v_revision, v_supersedes, 'PUBLISHED', p_manifest_canonical, v_manifest,
    extensions.digest(p_manifest_canonical, 'sha256'),
    (v_manifest ->> 'publishedAt')::timestamptz, p_publication_operation_id, SESSION_USER::name
  );
  FOR v_entry, v_index IN
    SELECT e.value, (e.ordinality - 1)::integer
      FROM pg_catalog.jsonb_array_elements(v_manifest -> 'entries') WITH ORDINALITY e(value, ordinality)
  LOOP
    IF v_entry ->> 'publicationStatus' <> 'PUBLISHED'
       OR (v_entry ? 'audience' AND (
         v_entry->>'audience' IS DISTINCT FROM 'STAGING_UNRESTRICTED_ONLY'
         OR (SELECT system_identifier FROM pg_catalog.pg_control_system()) <> 7642734024280108049
         OR md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure)) <> 'a75102ee9331dabcff785ea068f9381f'
         OR md5(pg_get_functiondef('public.adaptive_nutrition_read_graph_v2(uuid,uuid,text)'::regprocedure)) <> 'aae80b14dcc065e07e701e07662fc15f'))
       OR NOT potok_nutrition.jsonb_has_exact_keys_v1(v_entry - 'audience', ARRAY[
         'recipeId','recipeRevisionId','portionRevisionId','eligibilityRevisionId',
         'publicationRevision','publicationStatus','canonicalEvidenceRevision',
         'canonicalEvidenceDigest','nutritionEvidenceRevision','nutritionEvidenceDigest',
         'allergenEvidenceRevision','dietaryEvidenceRevision','ingredientIds','allergenCodes',
         'intoleranceCodes','dietaryCodes','allowedMealTypes','role','anchorKind',
         'requiredCompanionRoleSets','pairingTags','incompatiblePairingTags','repeatFamily',
         'energyClass','beverageClass','dominantIngredientFamily','accessibility','specialty',
         'expensive','portionRules','recipeSnapshot','recipeSnapshotDigest'
       ])
       OR v_entry #>> '{portionRules,mode}' <> 'HYBRID'
       OR pg_catalog.jsonb_typeof(v_entry -> 'recipeSnapshot') <> 'object'
       OR pg_catalog.jsonb_typeof(v_entry -> 'allowedMealTypes') <> 'array'
       OR NOT (v_entry ->> 'canonicalEvidenceDigest' ~ '^[0-9a-f]{64}$')
       OR NOT (v_entry ->> 'nutritionEvidenceDigest' ~ '^[0-9a-f]{64}$')
       OR NOT (v_entry ->> 'recipeSnapshotDigest' ~ '^[0-9a-f]{64}$') THEN
      RAISE EXCEPTION 'invalid manifest entry at index %', v_index USING ERRCODE = '22023';
    END IF;
    IF extensions.digest(pg_catalog.convert_to(
         potok_nutrition.canonical_jsonb_text_v1(v_entry -> 'recipeSnapshot'), 'UTF8'
       ), 'sha256') <> pg_catalog.decode(v_entry ->> 'recipeSnapshotDigest', 'hex') THEN
      RAISE EXCEPTION 'recipe snapshot digest mismatch at index %', v_index USING ERRCODE = '22023';
    END IF;
    INSERT INTO potok_nutrition.adaptive_nutrition_candidate_manifest_entries_v2 (
      manifest_revision, entry_index, recipe_id, recipe_revision_id, portion_revision_id,
      eligibility_revision_id, publication_revision, canonical_evidence_revision,
      canonical_evidence_digest, nutrition_evidence_revision, nutrition_evidence_digest,
      allergen_evidence_revision, dietary_evidence_revision, ingredient_ids, allergen_codes,
      intolerance_codes, dietary_codes, allowed_meal_types, component_role, anchor_kind,
      required_companion_role_sets, pairing_tags, incompatible_pairing_tags, repeat_family,
      dominant_ingredient_family, energy_class, beverage_class, accessibility_class,
      specialty, expensive, portion_rules, recipe_snapshot, recipe_snapshot_digest, entry_snapshot
    ) VALUES (
      v_revision, v_index, (v_entry ->> 'recipeId')::uuid, (v_entry ->> 'recipeRevisionId')::uuid,
      (v_entry ->> 'portionRevisionId')::uuid, (v_entry ->> 'eligibilityRevisionId')::uuid,
      (v_entry ->> 'publicationRevision')::uuid, (v_entry ->> 'canonicalEvidenceRevision')::uuid,
      pg_catalog.decode(v_entry ->> 'canonicalEvidenceDigest', 'hex'),
      (v_entry ->> 'nutritionEvidenceRevision')::uuid,
      pg_catalog.decode(v_entry ->> 'nutritionEvidenceDigest', 'hex'),
      (v_entry ->> 'allergenEvidenceRevision')::uuid, (v_entry ->> 'dietaryEvidenceRevision')::uuid,
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'ingredientIds')::uuid ORDER BY 1),
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'allergenCodes') ORDER BY 1),
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'intoleranceCodes') ORDER BY 1),
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'dietaryCodes') ORDER BY 1),
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'allowedMealTypes') ORDER BY 1),
      v_entry ->> 'role', v_entry ->> 'anchorKind', v_entry -> 'requiredCompanionRoleSets',
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'pairingTags') ORDER BY 1),
      ARRAY(SELECT jsonb_array_elements_text(v_entry -> 'incompatiblePairingTags') ORDER BY 1),
      v_entry ->> 'repeatFamily', v_entry ->> 'dominantIngredientFamily',
      v_entry ->> 'energyClass', v_entry ->> 'beverageClass', v_entry ->> 'accessibility',
      (v_entry ->> 'specialty')::boolean, (v_entry ->> 'expensive')::boolean,
      v_entry -> 'portionRules', v_entry -> 'recipeSnapshot',
      pg_catalog.decode(v_entry ->> 'recipeSnapshotDigest', 'hex'), v_entry
    );
  END LOOP;
  IF v_had_head THEN
    UPDATE potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2
       SET current_manifest_revision = v_revision, head_revision = p_new_head_revision,
           updated_at = pg_catalog.statement_timestamp(), publication_operation_id = p_publication_operation_id
     WHERE singleton AND head_revision = p_expected_head_revision;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'manifest head CAS lost' USING ERRCODE = '40001';
    END IF;
  ELSE
    INSERT INTO potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 (
      singleton, current_manifest_revision, head_revision, publication_operation_id
    ) VALUES (true, v_revision, p_new_head_revision, p_publication_operation_id);
  END IF;
  RETURN pg_catalog.jsonb_build_object('manifest_revision', v_revision,
    'digest', pg_catalog.encode(extensions.digest(p_manifest_canonical, 'sha256'), 'hex'),
    'entry_count', pg_catalog.jsonb_array_length(v_manifest -> 'entries'),
    'head_revision', p_new_head_revision);
END
$function$
