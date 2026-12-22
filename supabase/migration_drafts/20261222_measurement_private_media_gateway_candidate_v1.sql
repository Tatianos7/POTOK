-- DRAFT ONLY. Requires client migration, provider integration, CDN purge or
-- verified expiration of old access, legacy asset reconciliation and separate
-- deployment approval. The service-only resolver never exposes a public URL.
-- It deliberately does not enable any policy or runtime route by itself.
create function public.measurement_private_media_read_grant_v1(
 p_owner uuid,p_session uuid,p_exp bigint,p_asset uuid,p_variant text
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare a public.measurement_photo_assets%rowtype;
 o storage.objects%rowtype; target text; expected_prefix text; target_slot text;
begin
 if current_setting('transaction_isolation')<>'read committed'
   or p_owner is null or p_session is null or p_asset is null or p_exp is null
   or p_exp<=extract(epoch from clock_timestamp())
   or p_variant is null or p_variant not in ('original','thumbnail') then return null; end if;
 if not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=p_session
   join potok_closure.accounts_v1 c on c.account_id=u.id
   where u.id=p_owner and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and (s.not_after is null or s.not_after>clock_timestamp()) and c.state='ACTIVE'
 ) then return null; end if;
 select * into a from public.measurement_photo_assets where id=p_asset and user_id=p_owner;
 if not found or a.day is null or a.slot is null or a.slot !~ '^(main|extra)_[1-3]$' then return null; end if;
 target:=case when p_variant='thumbnail' then a.thumb_path else a.storage_path end;
 target_slot:=case when p_variant='thumbnail' then 'thumb_'||a.slot else a.slot end;
 expected_prefix:='user/'||p_owner::text||'/measurements/'||to_char(a.day,'YYYY-MM-DD')||'/';
 if target is null or not (
    target=expected_prefix||target_slot||'.jpg' or
    target ~ ('^'||expected_prefix||'v2/'||target_slot||'_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$')
 ) then return null; end if;
 if exists(select 1 from public.measurement_photo_retirements where user_id=p_owner and object_path=target) then return null; end if;
 select * into o from storage.objects where bucket_id='measurements-photos' and name=target;
 if not found or o.version is null or o.updated_at is null
    or (o.owner is null and o.owner_id is null)
    or (o.owner is not null and o.owner<>p_owner)
    or (o.owner_id is not null and o.owner_id<>p_owner::text)
    or coalesce(o.metadata->>'size','') !~ '^[0-9]{1,8}$'
    or coalesce(trim(both '"' from o.metadata->>'eTag'),'') !~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
    or o.metadata->>'mimetype' is distinct from 'image/jpeg' then return null; end if;
 if (o.metadata->>'size')::integer not between 4 and 10485760 then return null; end if;
 return jsonb_build_object('bucket','measurements-photos','path',target,'objectId',o.id,
   'version',o.version,'updatedAt',o.updated_at,'bytes',(o.metadata->>'size')::integer,
   'etag',trim(both '"' from o.metadata->>'eTag'));
end $$;
revoke all on function public.measurement_private_media_read_grant_v1(uuid,uuid,bigint,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.measurement_private_media_read_grant_v1(uuid,uuid,bigint,uuid,text) to service_role;
