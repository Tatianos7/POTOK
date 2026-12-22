/** Builds, but never executes, a one-account Staging legacy-registration
 * transaction. Caller must obtain and verify separate owner authorization for
 * actual execution. Only the canonical reviewed permit path is used; no
 * deletion, Auth password/ban/session changes, or app-data changes.
 * Marked draft; not a migration or a runtime registration API.
 */
import {createHash} from 'node:crypto';
const uid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const time=/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(?:\+00(?::00)?|Z)$/;
const hex=/^[0-9a-f]{64}$/;
const check=(x,e)=>{if(!x)throw Error(e);};
export const STAGING_PROJECT='ozidryfvhkcbtpnulakq';
export function draftOneReviewedRegistration({projectId,candidate,permitId,reviewedFunctionSHA256,approvalId}){
 check(projectId===STAGING_PROJECT,'staging_only');
 check(candidate&&uid.test(candidate.accountId??'')&&time.test(candidate.expectedCreatedAt??'')&&candidate.nonanonymous===true&&candidate.banned===false&&candidate.providerDeleted===false&&candidate.priorPermits===0&&candidate.missingBoth===true,'unreviewed_candidate');
 check(uid.test(permitId??'')&&permitId!==candidate.accountId&&hex.test(reviewedFunctionSHA256??'')&&typeof approvalId==='string'&&/^Sentinel_[0-9a-f]{32}$/.test(approvalId),'external_review_binding_required');
 // Preserve six-digit provider timestamp; no JS Date millisecond truncation.
 const account=candidate.accountId,created=candidate.expectedCreatedAt;
 const reviewedSourceSHA256=createHash('sha256').update(JSON.stringify(['potok-stage-reviewed-legacy-v1',projectId,account,created,permitId,reviewedFunctionSHA256,approvalId])).digest('hex');
 const sql=`BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $registration$
DECLARE a constant uuid:='${account}';
 expected constant timestamptz:='${created}';
 permit constant uuid:='${permitId}';
 receipt jsonb;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'READ_COMMITTED_REQUIRED'; END IF;
 IF encode(sha256(convert_to(pg_get_functiondef('potok_closure.register_reviewed_existing_v1(uuid)'::regprocedure),'UTF8')),'hex') <> '${reviewedFunctionSHA256}' THEN
   RAISE EXCEPTION 'REGISTRATION_FUNCTION_CHANGED';
 END IF;
 -- Canonical existing-account lock order: entitlement, Auth shared, closure.
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||a::text||':admin',0));
 PERFORM 1 FROM auth.users WHERE id=a AND created_at=expected AND is_anonymous IS FALSE
  AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVIEWED_AUTH_BINDING_CHANGED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 IF (SELECT count(*) FROM auth.users u
      LEFT JOIN potok_closure.accounts_v1 c ON c.account_id=u.id
      LEFT JOIN potok_closure.registration_records_v1 r ON r.account_id=u.id
      WHERE u.is_anonymous IS FALSE AND c.account_id IS NULL AND r.account_id IS NULL)<>1
 OR EXISTS(SELECT 1 FROM potok_closure.accounts_v1 WHERE account_id=a)
 OR EXISTS(SELECT 1 FROM potok_closure.registration_records_v1 WHERE account_id=a)
 OR EXISTS(SELECT 1 FROM potok_closure.registration_permits_v1 WHERE account_id=a OR permit_id=permit) THEN
  RAISE EXCEPTION 'REGISTRATION_INVENTORY_CHANGED';
 END IF;
 INSERT INTO potok_closure.registration_permits_v1(permit_id,account_id,expected_created_at,reviewed_source_sha256,expires_at)
 VALUES(permit,a,expected,'${reviewedSourceSHA256}',clock_timestamp()+interval '5 minutes');
 receipt:=potok_closure.register_reviewed_existing_v1(permit);
 IF receipt->>'contract' IS DISTINCT FROM 'potok-account-registration-receipt-v1'
 OR receipt->>'accountId' IS DISTINCT FROM a::text OR receipt->>'permitId' IS DISTINCT FROM permit::text
 OR receipt->>'state' IS DISTINCT FROM 'ACTIVE' THEN RAISE EXCEPTION 'REGISTRATION_RECEIPT_MISMATCH'; END IF;
 IF NOT EXISTS(SELECT 1 FROM potok_closure.accounts_v1 WHERE account_id=a AND state='ACTIVE' AND revision=1 AND closure_key IS NULL)
 OR NOT EXISTS(SELECT 1 FROM potok_closure.registration_records_v1 WHERE account_id=a AND origin='REVIEWED_EXISTING' AND permit_id=permit AND auth_created_at=expected) THEN
  RAISE EXCEPTION 'REGISTRATION_READBACK_MISMATCH';
 END IF;
END
$registration$;
SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;`;
 return {projectId,scope:'single-reviewed-legacy-registration-only',reviewedSourceSHA256,sql,hostedActivationAllowed:false};
}
