CREATE OR REPLACE FUNCTION potok_closure.register_new_auth_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
 IF TG_TABLE_SCHEMA<>'auth' OR TG_TABLE_NAME<>'users' OR TG_OP<>'INSERT' THEN
  RAISE EXCEPTION 'AUTH_INSERT_EVENT_REQUIRED';
 END IF;
 IF NEW.is_anonymous IS DISTINCT FROM false THEN RETURN NEW; END IF;
 IF NEW.created_at IS NULL THEN RAISE EXCEPTION 'AUTH_CREATION_BINDING_REQUIRED'; END IF;
 -- A genuinely new Auth row has no committed live session/reviewer yet.
 -- Do not invert the existing-account entitlement -> Auth-row lock order here.
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||NEW.id::text,0));
 INSERT INTO potok_closure.registration_records_v1 VALUES(NEW.id,'NEW_AUTH_INSERT',NEW.created_at,NULL);
 INSERT INTO potok_closure.accounts_v1(account_id,state) VALUES(NEW.id,'ACTIVE');
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION potok_closure.register_reviewed_existing_v1(p_permit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE permit potok_closure.registration_permits_v1%ROWTYPE;
 registration potok_closure.registration_records_v1%ROWTYPE;
 state_row potok_closure.accounts_v1%ROWTYPE;
 created timestamptz; anonymous_user boolean;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'READ_COMMITTED_TRANSACTION_REQUIRED' USING ERRCODE='25000';
 END IF;
 SELECT * INTO permit FROM potok_closure.registration_permits_v1 WHERE permit_id=p_permit;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVIEWED_REGISTRATION_PERMIT_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||permit.account_id::text||':admin',0));
 SELECT created_at,is_anonymous INTO created,anonymous_user FROM auth.users WHERE id=permit.account_id FOR SHARE;
 IF NOT FOUND OR created IS DISTINCT FROM permit.expected_created_at OR anonymous_user IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'REGISTRATION_AUTH_BINDING_MISMATCH' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||permit.account_id::text,0));
 SELECT * INTO state_row FROM potok_closure.accounts_v1 WHERE account_id=permit.account_id FOR UPDATE;
 IF FOUND AND state_row.state<>'ACTIVE' THEN RAISE EXCEPTION 'ACCOUNT_NOT_ACTIVE' USING ERRCODE='42501'; END IF;
 SELECT * INTO registration FROM potok_closure.registration_records_v1 WHERE account_id=permit.account_id;
 IF permit.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'REGISTRATION_PERMIT_EXPIRED' USING ERRCODE='42501'; END IF;
 IF registration.account_id IS NOT NULL THEN
  IF registration.origin<>'REVIEWED_EXISTING' OR registration.permit_id IS DISTINCT FROM p_permit OR state_row.account_id IS NULL THEN
   RAISE EXCEPTION 'REGISTRATION_CONFLICT' USING ERRCODE='PT409';
  END IF;
 ELSE
  IF state_row.account_id IS NOT NULL THEN RAISE EXCEPTION 'EXISTING_STATE_REVIEW_REQUIRED' USING ERRCODE='42501'; END IF;
  INSERT INTO potok_closure.registration_records_v1 VALUES(permit.account_id,'REVIEWED_EXISTING',created,p_permit);
  INSERT INTO potok_closure.accounts_v1(account_id,state) VALUES(permit.account_id,'ACTIVE') RETURNING * INTO state_row;
 END IF;
 RETURN jsonb_build_object('contract','potok-account-registration-receipt-v1','accountId',permit.account_id,
  'permitId',p_permit,'state',state_row.state,'revision',state_row.revision::text);
END $function$
;
CREATE OR REPLACE FUNCTION potok_closure.registration_commit_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE permit potok_closure.registration_permits_v1%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM potok_closure.accounts_v1 WHERE account_id=NEW.account_id) THEN
  RAISE EXCEPTION 'REGISTRATION_STATE_BINDING_REQUIRED';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=NEW.account_id AND created_at=NEW.auth_created_at AND is_anonymous IS false) THEN
  RAISE EXCEPTION 'REGISTRATION_AUTH_BINDING_MISMATCH' USING ERRCODE='42501';
 END IF;
 IF NEW.origin='REVIEWED_EXISTING' THEN
  SELECT * INTO STRICT permit FROM potok_closure.registration_permits_v1 WHERE permit_id=NEW.permit_id;
  IF permit.account_id<>NEW.account_id OR permit.expected_created_at IS DISTINCT FROM NEW.auth_created_at
     OR permit.expires_at<=clock_timestamp() THEN
   RAISE EXCEPTION 'REGISTRATION_PERMIT_EXPIRED_OR_CHANGED' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NULL;
END $function$
;
CREATE OR REPLACE FUNCTION potok_closure.reject_registration_mutation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN RAISE EXCEPTION 'IMMUTABLE_ACCOUNT_REGISTRATION'; END $function$
;
