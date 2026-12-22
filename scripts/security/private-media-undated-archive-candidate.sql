-- DRAFT ONLY. Disposable PostgreSQL rehearsal: exact original bytes, no date.
-- This is intentionally not an automatic migration. Copy only; caller must
-- later prove the original source is retired and full account erasure covers
-- this archive before enabling delivery. No write permission for app clients.
create table potok_closure.undated_progress_archive_v1(
 id uuid primary key,
 account_id uuid not null references auth.users(id) on delete restrict,
 slot text not null check(slot ~ '^(main|extra)_[1-3]$'),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 original_bytes bytea not null check(octet_length(original_bytes) between 4 and 10485760),
 source_revision text not null check(source_revision ~ '^[0-9a-f]{64}$'),
 byte_digest text generated always as (encode(sha256(original_bytes),'hex')) stored,
 -- Publication is a separate verified cutover operation, never implicit.
 source_retired boolean not null default false,
 unique(account_id,slot),
 check(case mime
 when 'image/png' then substring(original_bytes from 1 for 8)=decode('89504e470d0a1a0a','hex')
 when 'image/jpeg' then substring(original_bytes from 1 for 3)=decode('ffd8ff','hex')
 when 'image/webp' then substring(original_bytes from 1 for 4)=decode('52494646','hex') and substring(original_bytes from 9 for 4)=decode('57454250','hex')
 else false end)
);
alter table potok_closure.undated_progress_archive_v1 enable row level security;
revoke all on potok_closure.undated_progress_archive_v1 from public,anon,authenticated,service_role;
-- Keep the private schema closed. Public RPCs below enforce live owner explicitly.
create policy undated_progress_owner_live_v1 on potok_closure.undated_progress_archive_v1
for select to authenticated using (account_id=(select auth.uid()) and source_retired
 and (select potok_closure.private_media_stage_self_enrolled_v1()) is true
 and (select potok_closure.private_media_stage_live_session_v1()) is true);

-- No path, public URL, date or foreign account identifier is returned.
create function public.undated_progress_list_v1()
returns table(id uuid,slot text,mime text,bytes integer) language sql stable security definer set search_path='pg_catalog' as $$
 select a.id,a.slot,a.mime,octet_length(a.original_bytes)
 from potok_closure.undated_progress_archive_v1 a
 where a.account_id=auth.uid() and a.source_retired and potok_closure.private_media_stage_self_enrolled_v1() is true and potok_closure.private_media_stage_live_session_v1() is true
 order by a.slot,a.id
$$;
revoke all on function public.undated_progress_list_v1() from public,anon,authenticated,service_role;
grant execute on function public.undated_progress_list_v1() to authenticated;
create function public.undated_progress_read_v1(p_id uuid)
returns table(mime text,original_base64 text,bytes integer) language sql stable security definer set search_path='pg_catalog' as $$
 select a.mime,encode(a.original_bytes,'base64'),octet_length(a.original_bytes)
 from potok_closure.undated_progress_archive_v1 a where a.id=p_id and a.account_id=auth.uid() and a.source_retired
 and potok_closure.private_media_stage_self_enrolled_v1() is true and potok_closure.private_media_stage_live_session_v1() is true
$$;
revoke all on function public.undated_progress_read_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.undated_progress_read_v1(uuid) to authenticated;

-- Trusted migration operator only. This copies the exact original from
-- the currently locked owner slot and does not change or clear the source.
-- The supplied SHA-256 binds both the complete serialized slot and its bytes.
create function potok_closure.copy_undated_progress_draft_v1(
 p_owner uuid,p_id uuid,p_slot text,p_source_sha text,p_byte_sha text
) returns text language plpgsql security invoker set search_path='pg_catalog' as $$
declare src text; raw bytea; mime_type text; j jsonb; prior potok_closure.undated_progress_archive_v1%rowtype;
begin
 if p_owner is null or p_id is null or p_slot is null or p_slot !~ '^(main|extra)_[1-3]$'
 or coalesce(p_source_sha,'') !~ '^[0-9a-f]{64}$' or coalesce(p_byte_sha,'') !~ '^[0-9a-f]{64}$'
 then raise exception 'UNDATED_SCOPE_INVALID'; end if;
 if exists(select from auth.sessions where user_id=p_owner)
 or not exists(select from potok_closure.accounts_v1 where account_id=p_owner and state='ACTIVE')
 then raise exception 'UNDATED_NOT_QUIESCED'; end if;
 select case when p_slot like 'main_%' then photos else additional_photos end into j
 from public.user_measurements where user_id=p_owner for update;
 if not found or jsonb_typeof(j) is distinct from 'array' then raise exception 'UNDATED_SOURCE_MISSING'; end if;
 src:=j->>(right(p_slot,1)::integer-1);
 if src is null or length(src)>14000000 or encode(sha256(convert_to(src,'UTF8')),'hex')<>p_source_sha
 then raise exception 'UNDATED_SOURCE_CHANGED'; end if;
 if src !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
 then raise exception 'UNDATED_FORMAT_INVALID'; end if;
 mime_type:=split_part(split_part(src,';',1),':',2);
 raw:=decode(split_part(src,',',2),'base64');
 if encode(sha256(raw),'hex')<>p_byte_sha then raise exception 'UNDATED_BYTES_CHANGED'; end if;
 select * into prior from potok_closure.undated_progress_archive_v1 where id=p_id;
 if found then
   if prior.account_id=p_owner and prior.slot=p_slot and prior.source_revision=p_source_sha
   and prior.byte_digest=p_byte_sha and prior.mime=mime_type and prior.original_bytes=raw
   then return 'already_copied'; end if;
   raise exception 'UNDATED_DESTINATION_CONFLICT';
 end if;
 insert into potok_closure.undated_progress_archive_v1(id,account_id,slot,mime,original_bytes,source_revision)
 values(p_id,p_owner,p_slot,mime_type,raw,p_source_sha);
 return 'copied_source_retained';
end $$;
revoke all on function potok_closure.copy_undated_progress_draft_v1(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;

-- Owner deletion is atomic with a small receipt. No image content or path in
-- the receipt; the original row must already have been retired before deletion.
-- An independent backup-erasure journal is still required before activation.
create table potok_closure.undated_progress_deletions_v1(
 id uuid primary key,
 account_id uuid not null references auth.users(id) on delete restrict,
 slot text not null check(slot ~ '^(main|extra)_[1-3]$'),
 source_revision text not null check(source_revision ~ '^[0-9a-f]{64}$'),
 deleted_at timestamptz not null default clock_timestamp(),
 unique(account_id,slot,source_revision)
);
alter table potok_closure.undated_progress_deletions_v1 enable row level security;
revoke all on potok_closure.undated_progress_deletions_v1 from public,anon,authenticated,service_role;

create function potok_closure.undated_progress_no_resurrection_v1()
returns trigger language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(select from potok_closure.undated_progress_deletions_v1 d
 where d.id=new.id or (d.account_id=new.account_id and d.slot=new.slot and d.source_revision=new.source_revision))
 then raise exception 'UNDATED_SOURCE_ALREADY_DELETED'; end if;
 return new;
end $$;
revoke all on function potok_closure.undated_progress_no_resurrection_v1() from public,anon,authenticated,service_role;
create trigger undated_progress_no_resurrection_v1 before insert or update on potok_closure.undated_progress_archive_v1
for each row execute function potok_closure.undated_progress_no_resurrection_v1();

create function public.undated_progress_delete_v1(p_id uuid)
returns text language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); row_owner potok_closure.undated_progress_archive_v1%rowtype;
begin
 if a is null or p_id is null or potok_closure.private_media_stage_live_session_v1() is not true
 or potok_closure.private_media_stage_enrolled_v1(a) is not true
 then raise exception 'UNDATED_SESSION_REQUIRED'; end if;
 select * into row_owner from potok_closure.undated_progress_archive_v1 where id=p_id and account_id=a and source_retired for update;
 if not found then
   if exists(select from potok_closure.undated_progress_deletions_v1 where id=p_id and account_id=a)
   then return 'already_deleted'; end if;
   raise exception 'UNDATED_NOT_FOUND';
 end if;
 insert into potok_closure.undated_progress_deletions_v1(id,account_id,slot,source_revision)
 values(row_owner.id,a,row_owner.slot,row_owner.source_revision);
 delete from potok_closure.undated_progress_archive_v1 where id=p_id and account_id=a;
 return 'deleted';
end $$;
revoke all on function public.undated_progress_delete_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.undated_progress_delete_v1(uuid) to authenticated;

-- Local rehearsal operator only. Atomic replacement of the exact old slot
-- with a verified archive pointer. Managed release must first install the
-- owner write fence and verify independent recovery; never call this draft
-- directly on production. No guessed date, no deletion of other slots.
create function potok_closure.retire_undated_progress_source_draft_v1(p_owner uuid,p_id uuid,p_source_sha text,p_byte_sha text)
returns text language plpgsql security invoker set search_path='pg_catalog' as $$
declare archived potok_closure.undated_progress_archive_v1%rowtype; j jsonb; src text; idx integer;
begin
 if p_owner is null or p_id is null or coalesce(p_source_sha,'') !~ '^[0-9a-f]{64}$'
 or coalesce(p_byte_sha,'') !~ '^[0-9a-f]{64}$' then raise exception 'UNDATED_SCOPE_INVALID'; end if;
 if exists(select from auth.sessions where user_id=p_owner)
 or not exists(select from potok_closure.accounts_v1 where account_id=p_owner and state='ACTIVE')
 or potok_closure.private_media_stage_enrolled_v1(p_owner) is true
 then raise exception 'UNDATED_NOT_QUIESCED'; end if;
 select * into archived from potok_closure.undated_progress_archive_v1 where id=p_id and account_id=p_owner for update;
 if not found or archived.source_revision<>p_source_sha or archived.byte_digest<>p_byte_sha
 then raise exception 'UNDATED_COPY_UNVERIFIED'; end if;
 idx:=right(archived.slot,1)::integer-1;
 select case when archived.slot like 'main_%' then photos else additional_photos end into j
 from public.user_measurements where user_id=p_owner for update;
 if not found or jsonb_typeof(j) is distinct from 'array' then raise exception 'UNDATED_SOURCE_MISSING'; end if;
 src:=j->>idx;
 if archived.source_retired then
   if src='' then return 'already_retired'; end if;
   raise exception 'UNDATED_SOURCE_REAPPEARED';
 end if;
 if src is null or encode(sha256(convert_to(src,'UTF8')),'hex')<>p_source_sha
 or src !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
 or decode(split_part(src,',',2),'base64')<>archived.original_bytes
 then raise exception 'UNDATED_SOURCE_CHANGED'; end if;
 if exists(select from public.measurement_photo_deletions where user_id=p_owner)
 or exists(select from public.measurement_history h where h.user_id=p_owner and
 (h.photos @> jsonb_build_array(src) or h.additional_photos @> jsonb_build_array(src)))
 or exists(select from public.measurement_photo_history h where h.user_id=p_owner and
 (h.photos @> jsonb_build_array(src) or h.additional_photos @> jsonb_build_array(src)))
 then raise exception 'UNDATED_SOURCE_AMBIGUOUS'; end if;
 if archived.slot like 'main_%' then
 update public.user_measurements set photos=jsonb_set(photos,array[idx::text],to_jsonb(''::text),false) where user_id=p_owner;
 else
 update public.user_measurements set additional_photos=jsonb_set(additional_photos,array[idx::text],to_jsonb(''::text),false) where user_id=p_owner;
 end if;
 update potok_closure.undated_progress_archive_v1 set source_retired=true where id=p_id and account_id=p_owner;
 return 'retired_archive_verified';
end $$;
revoke all on function potok_closure.retire_undated_progress_source_draft_v1(uuid,uuid,text,text) from public,anon,authenticated,service_role;
