-- Scope validation for new/changed typed links to the foods catalog.
-- Existing recipe/diary snapshots are not modified; unchanged historical links remain editable.
-- Invoker rights plus explicit owner comparison protect direct PostgREST and server-RPC writes.
CREATE OR REPLACE FUNCTION public.potok_guard_food_reference_scope_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  target_id uuid;
  reference_owner uuid;
  shared_reference boolean := false;
BEGIN
  IF TG_TABLE_SCHEMA <> 'public' THEN
    RAISE EXCEPTION 'unsupported food reference scope' USING ERRCODE='42501';
  END IF;
  IF TG_TABLE_NAME = 'recipe_ingredients' THEN
    IF TG_OP='UPDATE' AND NEW.recipe_id IS NOT DISTINCT FROM OLD.recipe_id
        AND NEW.food_id IS NOT DISTINCT FROM OLD.food_id THEN
      RETURN NEW;
    END IF;
    target_id:=NEW.food_id;
    SELECT r.user_id INTO reference_owner FROM public.recipes r WHERE r.id=NEW.recipe_id;
    IF reference_owner IS NULL THEN
      RAISE EXCEPTION 'food reference not available' USING ERRCODE='42501';
    END IF;
  ELSIF TG_TABLE_NAME IN ('food_diary_entries','favorite_products') THEN
    IF TG_OP='UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
        AND NEW.canonical_food_id IS NOT DISTINCT FROM OLD.canonical_food_id THEN
      RETURN NEW;
    END IF;
    target_id:=NEW.canonical_food_id;
    reference_owner:=NEW.user_id;
    IF target_id IS NULL THEN RETURN NEW; END IF;
    IF reference_owner IS NULL THEN
      RAISE EXCEPTION 'food reference not available' USING ERRCODE='42501';
    END IF;
  ELSIF TG_TABLE_NAME='foods' THEN
    IF TG_OP='UPDATE' AND NEW.id IS NOT DISTINCT FROM OLD.id
        AND NEW.source IS NOT DISTINCT FROM OLD.source
        AND NEW.created_by_user_id IS NOT DISTINCT FROM OLD.created_by_user_id
        AND NEW.canonical_food_id IS NOT DISTINCT FROM OLD.canonical_food_id THEN
      RETURN NEW;
    END IF;
    target_id:=NEW.canonical_food_id;
    -- The existing catalog trigger normalizes absent IDs to self before this trigger.
    IF target_id IS NULL OR target_id=NEW.id THEN RETURN NEW; END IF;
    IF NEW.source IN ('core','brand') THEN
      shared_reference:=true;
    ELSIF NEW.source='user' AND NEW.created_by_user_id IS NOT NULL THEN
      reference_owner:=NEW.created_by_user_id;
    ELSE
      RAISE EXCEPTION 'food reference not available' USING ERRCODE='42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'unsupported food reference scope' USING ERRCODE='42501';
  END IF;
  IF target_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.foods f WHERE f.id=target_id
       AND f.catalog_hidden_at IS NULL
       AND (f.source IN ('core','brand') OR (
          NOT shared_reference AND f.source='user' AND f.created_by_user_id=reference_owner
       ))
  ) THEN
    RAISE EXCEPTION 'food reference not available' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.potok_guard_food_reference_scope_v1() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_potok_food_reference_scope_v1 ON public.recipe_ingredients;
CREATE TRIGGER zz_potok_food_reference_scope_v1
  BEFORE INSERT OR UPDATE OF recipe_id,food_id ON public.recipe_ingredients
  FOR EACH ROW EXECUTE FUNCTION public.potok_guard_food_reference_scope_v1();
DROP TRIGGER IF EXISTS zz_potok_food_reference_scope_v1 ON public.food_diary_entries;
CREATE TRIGGER zz_potok_food_reference_scope_v1
  BEFORE INSERT OR UPDATE OF user_id,canonical_food_id ON public.food_diary_entries
  FOR EACH ROW EXECUTE FUNCTION public.potok_guard_food_reference_scope_v1();
DROP TRIGGER IF EXISTS zz_potok_food_reference_scope_v1 ON public.foods;
CREATE TRIGGER zz_potok_food_reference_scope_v1
  BEFORE INSERT OR UPDATE OF id,source,created_by_user_id,canonical_food_id ON public.foods
  FOR EACH ROW EXECUTE FUNCTION public.potok_guard_food_reference_scope_v1();
DROP TRIGGER IF EXISTS zz_potok_food_reference_scope_v1 ON public.favorite_products;
CREATE TRIGGER zz_potok_food_reference_scope_v1
  BEFORE INSERT OR UPDATE OF user_id,canonical_food_id ON public.favorite_products
  FOR EACH ROW EXECUTE FUNCTION public.potok_guard_food_reference_scope_v1();
