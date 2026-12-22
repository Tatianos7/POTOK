/** Draft only; exact synthetic scope and bounded lifetime. No automatic apply. */
import {readFileSync} from 'node:fs';
import {planStagingStorageProbe} from './staging-storage-session-probe-plan.mjs';
const source=readFileSync(new URL('../../supabase/migration_drafts/20261222_measurement_private_media_gateway_candidate_v1.sql',import.meta.url),'utf8');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function planMeasurementGatewayProbe(args){
 const {run,a,b,assetA,assetB,expiresAt}=args;
 if(![run,a,b,assetA,assetB].every(x=>uuid.test(x??''))||new Set([run,a,b,assetA,assetB]).size!==5)throw Error('invalid_gateway_probe_scope');
 const base=planStagingStorageProbe(args);
 const suffix=run.replaceAll('-','').slice(0,12),rpc='measurement_probe_grant_'+suffix;
 const expiry=new Date(expiresAt).toISOString();
 const entry="if current_setting('transaction_isolation')<>'read committed'";
 if(source.split(entry).length!==2||!base.sql.endsWith('COMMIT;')||!base.cleanup.endsWith('COMMIT;'))throw Error('gateway_candidate_drift');
 const scoped=source.replaceAll('measurement_private_media_read_grant_v1',rpc).replace(entry,
 "if not ((p_owner='"+a+"'::uuid and p_asset='"+assetA+"'::uuid) or (p_owner='"+b+"'::uuid and p_asset='"+assetB+"'::uuid)) or clock_timestamp()>='"+expiry+"'::timestamptz then return null; end if;\n "+entry);
 const scope="bucket_id='measurements-photos' and (select auth.uid()) in ('"+a+"'::uuid,'"+b+"'::uuid)";
 const prefix='gateway_probe_'+suffix;
 const sel="storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update','storage.object.delete_many','storage.object.list','storage.object.list_v2','object.get_authenticated_info'"+(args.s3Diagnostic===true?",'storage.s3.object.get'":"")+" ])";
 const wr="storage.allow_any_operation(array['storage.object.upload','storage.object.upload_update'])";
 const only="storage.allow_only_operation('storage.object.upload')";
 const direct="create policy "+prefix+"_select on storage.objects as restrictive for select to authenticated using (case when "+scope+" then "+sel+" else true end);\n"
 +"create policy "+prefix+"_insert on storage.objects as restrictive for insert to authenticated with check (case when "+scope+" then "+only+" else true end);\n"
 +"create policy "+prefix+"_update on storage.objects as restrictive for update to authenticated using (case when "+scope+" then "+wr+" else true end) with check (case when "+scope+" then "+wr+" else true end);\n"
 +"create policy "+prefix+"_delete on storage.objects as restrictive for delete to authenticated using (case when "+scope+" then storage.allow_only_operation('storage.object.delete_many') else true end);\n";
 const preflight="DO $$ BEGIN IF EXISTS(select 1 from public.measurement_photo_assets where id in ('"+assetA+"','"+assetB+"') or user_id in ('"+a+"','"+b+"')) THEN RAISE EXCEPTION 'PROBE_ASSETS_ALREADY_EXIST'; END IF; END $$;\n";
 const sql=base.sql.slice(0,-7)+preflight+scoped+direct+"COMMIT;";
 const cleanup=base.cleanup.slice(0,-7)+['select','insert','update','delete'].map(s=>'drop policy '+prefix+'_'+s+' on storage.objects;').join('\n')+"\ndrop function public."+rpc+"(uuid,uuid,bigint,uuid,text);\nCOMMIT;";
 return {...base,sql,cleanup,assetA,assetB,rpc,directPolicyPrefix:prefix};
}
