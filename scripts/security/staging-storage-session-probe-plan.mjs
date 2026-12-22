/** Draft only. Generates a narrowly scoped, temporary test policy for two NEW
 * synthetic users; never executes/deploys. The actual Stage retirement tables are
 * not installed, so this tests revocation of a live provider session, not erasure.
 * Approval must explicitly cover the temporary policies, test accounts, probe and cleanup.
 */
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../supabase/migration_drafts/20261222_private_storage_closure_session_candidate_v1.sql',import.meta.url),'utf8');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function planStagingStorageProbe({projectId,run,a,b,expiresAt,now=Date.now()}){
 if(projectId!=='ozidryfvhkcbtpnulakq'||![run,a,b].every(v=>uuid.test(v??''))||new Set([run,a,b]).size!==3||!Number.isSafeInteger(expiresAt)||expiresAt-now<180_000||expiresAt-now>30*60_000)throw Error('invalid_scoped_probe');
 const suffix=run.replaceAll('-','').slice(0,12);
 const read='storage_probe_read_'+suffix,write='storage_probe_write_'+suffix,policy='storage_probe_'+suffix;
 const expiry=new Date(expiresAt).toISOString();
 const block=source.split('-- A read-only predicate')[1].split('-- Restrictive policies compose')[0];
 let helper=block.slice(block.indexOf('create function')).replaceAll('private_storage_read_allowed_v1',read).replaceAll('private_storage_write_allowed_v1',write);
 const oldCheck="and not exists(select 1 from potok_closure.retirement_fences_v1 f where f.account_id=a)";
 if(helper.split(oldCheck).length!==2)throw Error('candidate_dependency_changed');
 helper=helper.replace(oldCheck,"and a in ('"+a+"'::uuid,'"+b+"'::uuid) and clock_timestamp()<'"+expiry+"'::timestamptz");
 const condition="bucket_id='measurements-photos' and (select auth.uid()) in ('"+a+"'::uuid,'"+b+"'::uuid)";
 // Exact identity scope. Every current/other account retains its existing policy.
 // After expiry the two probe accounts are denied until separately removed.
 const sql="BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';\n"
 +"DO $$ BEGIN IF EXISTS(select 1 from auth.users where id in ('"+a+"','"+b+"')) THEN RAISE EXCEPTION 'PROBE_IDENTITIES_ALREADY_EXIST'; END IF; END $$;\n"
 +helper+"\n"
 +"create policy "+policy+"_select on storage.objects as restrictive for select to authenticated using (case when "+condition+" then (select potok_closure."+read+"()) else true end);\n"
 +"create policy "+policy+"_insert on storage.objects as restrictive for insert to authenticated with check (case when "+condition+" then (select potok_closure."+write+"()) else true end);\n"
 +"create policy "+policy+"_update on storage.objects as restrictive for update to authenticated using (case when "+condition+" then (select potok_closure."+write+"()) else true end) with check (case when "+condition+" then (select potok_closure."+write+"()) else true end);\n"
 +"create policy "+policy+"_delete on storage.objects as restrictive for delete to authenticated using (case when "+condition+" then (select potok_closure."+write+"()) else true end);\nCOMMIT;";
 const cleanup="BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';\n"+['select','insert','update','delete'].map(s=>'drop policy '+policy+'_'+s+' on storage.objects;').join('\n')+"\ndrop function potok_closure."+write+"();\ndrop function potok_closure."+read+"();\nCOMMIT;";
 return {projectId,run,a,b,expiresAt,sql,cleanup,read,write,policy,hostedActivationAllowed:false,fullErasureVerified:false};
}
