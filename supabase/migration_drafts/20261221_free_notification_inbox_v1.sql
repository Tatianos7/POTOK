-- Additive draft, no data change. Older environments can lack this legacy
-- notification table. Do not create or enable an inbox there implicitly.
DO $install$
BEGIN
  IF to_regclass('public.notification_history') IS NULL THEN
    RAISE NOTICE 'notification_history absent: skip inbox RPC';
    RETURN;
  END IF;
  -- Fail closed instead of silently adapting a different table shape or
  -- broadening privileges to make the new entry point work.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.notification_history'::regclass
      AND relkind IN ('r','p') AND relrowsecurity)
    OR 7 <> (SELECT count(*) FROM pg_catalog.pg_attribute a
      JOIN (VALUES ('id','uuid'::regtype),('user_id','uuid'::regtype),('message','text'::regtype),
        ('created_at','timestamptz'::regtype),('channel','text'::regtype),('explainability','jsonb'::regtype),('status','text'::regtype))
        expected(name,typ) ON a.attname=expected.name AND a.atttypid=expected.typ
      WHERE a.attrelid='public.notification_history'::regclass AND a.attnum>0 AND NOT a.attisdropped)
    OR NOT pg_catalog.has_table_privilege('authenticated','public.notification_history','SELECT')
    OR NOT pg_catalog.has_table_privilege('authenticated','public.notification_history','UPDATE') THEN
    RAISE EXCEPTION 'notification inbox preflight failed: expected protected phase8 shape and existing permissions';
  END IF;
  EXECUTE $rpc$
    CREATE OR REPLACE FUNCTION public.update_own_notification_flags_v1(
      p_notification_id uuid, p_action text,
      p_expected_read boolean, p_expected_deleted boolean, p_expected_archived boolean
    ) RETURNS jsonb
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
    AS $body$
    DECLARE
      v_owner uuid := auth.uid();
      v_row record;
      v_meta jsonb;
      v_flags jsonb;
      v_expected jsonb;
      v_patch jsonb;
    BEGIN
      IF current_user <> 'authenticated' OR v_owner IS NULL THEN
        RAISE insufficient_privilege;
      END IF;
      IF p_notification_id IS NULL OR p_expected_read IS NULL OR p_expected_deleted IS NULL
          OR p_expected_archived IS NULL OR p_action IS NULL
          OR p_action NOT IN ('read','unread','trash','restore') THEN
        RAISE invalid_parameter_value;
      END IF;
      -- RLS remains active: this function does not elevate privileges. The
      -- lock serializes flag changes with all ordinary writes to this row.
      SELECT id,user_id,message,created_at,channel,explainability,status INTO v_row
        FROM public.notification_history
       WHERE id=p_notification_id AND user_id=v_owner FOR UPDATE;
      IF NOT FOUND THEN RETURN NULL; END IF;
      v_meta := coalesce(v_row.explainability, '{}'::jsonb);
      IF jsonb_typeof(v_meta) <> 'object' THEN RAISE data_exception; END IF;
      v_flags := jsonb_build_object(
        'isRead', CASE WHEN jsonb_typeof(v_meta->'isRead')='boolean'
          THEN (v_meta->>'isRead')::boolean ELSE v_row.status='opened' END,
        'isDeleted',coalesce(v_meta->'isDeleted'='true'::jsonb,false),
        'isArchived',coalesce(v_meta->'isArchived'='true'::jsonb,false)
      );
      v_expected := jsonb_build_object('isRead',p_expected_read,'isDeleted',p_expected_deleted,'isArchived',p_expected_archived);
      v_patch := CASE p_action
        WHEN 'read' THEN '{"isRead":true}'::jsonb
        WHEN 'unread' THEN '{"isRead":false}'::jsonb
        WHEN 'trash' THEN '{"isDeleted":true,"isArchived":false}'::jsonb
        WHEN 'restore' THEN '{"isDeleted":false}'::jsonb
      END;
      -- An identical completed action is safe to confirm without repeating.
      -- Do not write a newer conflicting value of another field in the patch.
      -- Explicit desired flag changes are idempotent; this is not a full row
      -- revision counter and cannot distinguish an intervening ABA value.
      -- All unrequested fields always come from the locked current row.
      IF NOT v_flags @> v_patch THEN
        IF EXISTS(SELECT 1 FROM jsonb_each(v_patch) p WHERE v_flags->p.key <> v_expected->p.key AND v_flags->p.key <> p.value) THEN
          RAISE serialization_failure;
        END IF;
        UPDATE public.notification_history SET explainability=v_meta || v_patch
          WHERE id=p_notification_id AND user_id=v_owner
          RETURNING id,user_id,message,created_at,channel,explainability,status INTO v_row;
        IF NOT FOUND THEN RETURN NULL; END IF;
      END IF;
      -- Do not return or receive private thread contents for flag changes.
      RETURN jsonb_build_object('id',v_row.id,'user_id',v_row.user_id,'message',v_row.message,
        'created_at',v_row.created_at,'channel',v_row.channel,'status',v_row.status,
        'explainability',jsonb_strip_nulls(jsonb_build_object('title',v_row.explainability->'title',
          'category',v_row.explainability->'category','isRead',v_row.explainability->'isRead',
          'isDeleted',v_row.explainability->'isDeleted','isArchived',v_row.explainability->'isArchived')));
    END;
    $body$;
    REVOKE ALL ON FUNCTION public.update_own_notification_flags_v1(uuid,text,boolean,boolean,boolean) FROM PUBLIC, anon, service_role;
    GRANT EXECUTE ON FUNCTION public.update_own_notification_flags_v1(uuid,text,boolean,boolean,boolean) TO authenticated;
  $rpc$;
END;
$install$;
