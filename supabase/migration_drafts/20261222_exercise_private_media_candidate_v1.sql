-- DRAFT ONLY. Requires separate authorization, client rollout, old URL expiry,
-- real S3 Range and cache/session diagnostics. Never apply to production as-is.
create function public.exercise_private_media_read_grant_v1(
 p_owner uuid,p_session uuid,p_exp bigint,p_media uuid
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare m public.user_exercise_media%rowtype;
 o storage.objects%rowtype; mime text; sz integer;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_owner is null
 or p_session is null or p_media is null or p_exp is null
 or p_exp<=extract(epoch from clock_timestamp()) then return null; end if;
 if not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=p_session
   join potok_closure.accounts_v1 c on c.account_id=u.id
   where u.id=p_owner and not u.is_anonymous and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<=clock_timestamp())
     and (s.not_after is null or s.not_after>clock_timestamp()) and c.state='ACTIVE'
 ) then return null; end if;
 select * into m from public.user_exercise_media where id=p_media and user_id=p_owner;
 if not found or m.file_type not in ('image','video') or m.file_path !~
 ('^'||p_owner::text||'/'||m.exercise_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|mov)$')
 then return null; end if;
 select * into o from storage.objects where bucket_id='user-exercise-media' and name=m.file_path;
 if not found or o.version is null or o.updated_at is null
 or (o.owner is null and o.owner_id is null)
 or (o.owner is not null and o.owner<>p_owner)
 or (o.owner_id is not null and o.owner_id<>p_owner::text)
 or coalesce(o.metadata->>'size','') !~ '^[0-9]{1,8}$'
 or coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
 then return null; end if;
 mime:=o.metadata->>'mimetype'; sz:=(o.metadata->>'size')::integer;
 if mime is null or not (
    m.file_type='image' and sz between 4 and 10485760 and
      ((mime='image/jpeg' and m.file_path ~ '[.](jpg|jpeg)$') or
       (mime='image/png' and m.file_path ~ '[.]png$') or
       (mime='image/webp' and m.file_path ~ '[.]webp$'))
    or m.file_type='video' and sz between 4 and 52428800 and
      ((mime='video/mp4' and m.file_path ~ '[.]mp4$') or
       (mime='video/quicktime' and m.file_path ~ '[.]mov$'))
 ) then return null; end if;
 return jsonb_build_object('bucket','user-exercise-media','path',m.file_path,'mediaId',m.id,
   'objectId',o.id,'version',o.version,'updatedAt',o.updated_at,'bytes',sz,'mime',mime,
   'etag',trim(both '"' from o.metadata->>'eTag'));
end $$;
revoke all on function public.exercise_private_media_read_grant_v1(uuid,uuid,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.exercise_private_media_read_grant_v1(uuid,uuid,bigint,uuid) to service_role;

-- Checks only the current authenticated caller's canonical state and session.
-- Granting EXECUTE does not expose IDs or session details; returns own boolean.
create function public.exercise_private_media_live_session_v1()
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select exists(
 select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 join potok_closure.accounts_v1 c on c.account_id=u.id
 where current_setting('transaction_isolation')='read committed'
 and u.id=auth.uid() and auth.jwt()->>'role'='authenticated'
 and s.id::text=auth.jwt()->>'session_id'
 and case when coalesce(auth.jwt()->>'exp','') ~ '^[0-9]{1,12}$'
 then (auth.jwt()->>'exp')::bigint > extract(epoch from statement_timestamp()) else false end
 and not u.is_anonymous and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and (s.not_after is null or s.not_after>statement_timestamp()) and c.state='ACTIVE'
 );
$$;
revoke all on function public.exercise_private_media_live_session_v1() from public,anon,authenticated,service_role;
grant execute on function public.exercise_private_media_live_session_v1() to authenticated;

-- Preserve existing owner policies. The direct S3 operation still checks the
-- exact attached media row, an active session, and storage owner evidence.
-- Keep upload and delete_many operations working before/after row persistence.
create policy exercise_media_gateway_select_only_v1 on storage.objects as restrictive
for select to authenticated using (bucket_id<>'user-exercise-media' or (
 (select public.exercise_private_media_live_session_v1()) and
 (storage.allow_any_operation(array['storage.object.upload','storage.object.delete_many'])
 or (storage.allow_only_operation('storage.s3.object.get')
   and (owner is not null or owner_id is not null)
   and (owner is null or owner=(select auth.uid()))
   and (owner_id is null or owner_id=(select auth.uid())::text)
   and exists(select 1 from public.user_exercise_media m
      where m.user_id=(select auth.uid()) and m.file_path=storage.objects.name)))));
create policy exercise_media_gateway_insert_only_v1 on storage.objects as restrictive
for insert to authenticated with check (bucket_id<>'user-exercise-media' or
 ((select public.exercise_private_media_live_session_v1()) and storage.allow_only_operation('storage.object.upload')));
create policy exercise_media_gateway_update_deny_v1 on storage.objects as restrictive
for update to authenticated using (bucket_id<>'user-exercise-media') with check (bucket_id<>'user-exercise-media');
create policy exercise_media_gateway_delete_only_v1 on storage.objects as restrictive
for delete to authenticated using (bucket_id<>'user-exercise-media' or
 ((select public.exercise_private_media_live_session_v1()) and storage.allow_only_operation('storage.object.delete_many')));
create policy exercise_media_gateway_anon_deny_v1 on storage.objects as restrictive
for all to anon using (bucket_id<>'user-exercise-media') with check (bucket_id<>'user-exercise-media');
create policy exercise_media_row_live_v1 on public.user_exercise_media as restrictive
for all to authenticated using ((select public.exercise_private_media_live_session_v1()))
with check ((select public.exercise_private_media_live_session_v1()));
