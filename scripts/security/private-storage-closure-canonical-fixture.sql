CREATE OR REPLACE FUNCTION potok_food_evidence.text_v1(v jsonb, nullable boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result text; spaces text:=E' \t\n\r\f\v'||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)
  ||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
BEGIN
  IF nullable AND v='null'::jsonb THEN RETURN NULL; END IF;
  IF jsonb_typeof(v) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'STRING_REQUIRED' USING ERRCODE='22023'; END IF;
  result:=v#>>'{}';
  IF length(btrim(result,spaces))=0 THEN RAISE EXCEPTION 'TEXT_REQUIRED' USING ERRCODE='22023'; END IF;
  RETURN result;
END $function$
;
CREATE OR REPLACE FUNCTION potok_food_evidence.uuid_v1(v jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE result text:=potok_food_evidence.text_v1(v);
BEGIN
  IF result !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
    RAISE EXCEPTION 'UUID_INVALID' USING ERRCODE='22023'; END IF;
  RETURN result::uuid;
END $function$
;
CREATE OR REPLACE FUNCTION potok_closure.assert_active_v1()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid; v potok_closure.accounts_v1%ROWTYPE;
BEGIN
 actor:=potok_closure.owner_v1();
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||actor::text,0));
 SELECT * INTO v FROM potok_closure.accounts_v1 WHERE account_id=actor FOR UPDATE;
 IF NOT FOUND OR v.state<>'ACTIVE' THEN
  RAISE EXCEPTION 'ACCOUNT_NOT_ACTIVE' USING ERRCODE='42501';
 END IF;
 RETURN v.revision;
END $function$
;
CREATE OR REPLACE FUNCTION potok_closure.owner_v1()
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); anonymous_user boolean;
 session_not_after timestamptz; now_at timestamptz;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'READ_COMMITTED_TRANSACTION_REQUIRED' USING ERRCODE='25000';
 END IF;
 IF actor IS NULL OR claims->>'role' IS DISTINCT FROM 'authenticated'
    OR claims->>'sub' IS DISTINCT FROM actor::text THEN
  RAISE EXCEPTION 'CLOSURE_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 -- Same shared gate/order as reviewer authority; this is NOT an admin permission check.
 -- Ordinary owners may close themselves without possessing admin entitlement.
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||actor::text||':admin',0));
 SELECT is_anonymous INTO anonymous_user FROM auth.users WHERE id=actor FOR SHARE;
 IF NOT FOUND OR anonymous_user IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'LIVE_AUTH_SESSION_REQUIRED' USING ERRCODE='42501';
 END IF;
 SELECT not_after INTO session_not_after FROM auth.sessions
  WHERE id=potok_food_evidence.uuid_v1(claims->'session_id') AND user_id=actor FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LIVE_AUTH_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 now_at:=clock_timestamp();
 IF coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
    OR (claims->>'exp')::numeric<=extract(epoch FROM now_at) THEN
  RAISE EXCEPTION 'JWT_EXPIRED' USING ERRCODE='42501';
 END IF;
 IF session_not_after IS NOT NULL AND session_not_after<=now_at THEN
  RAISE EXCEPTION 'LIVE_AUTH_SESSION_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN actor;
END $function$
;