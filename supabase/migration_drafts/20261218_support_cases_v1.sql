-- Private POTOK support workspace; apply only to an approved environment.
begin;
set local lock_timeout='2s';
create schema potok_private_support;
revoke all on schema potok_private_support from public,anon,authenticated;
create table potok_private_support.staff_v1 (
 account_id uuid primary key references auth.users(id) on delete cascade,
 issued_at timestamptz not null default statement_timestamp(),
 valid_until timestamptz check(valid_until is null or valid_until>issued_at)
);
create table potok_private_support.cases_v1 (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 assignee_id uuid references auth.users(id) on delete set null,
 category text not null check(category in ('login','barcode','app','other')),
 subject text not null check(char_length(btrim(subject)) between 4 and 120),
 status text not null default 'new' check(status in ('new','in_progress','waiting_user','closed')),
 diagnostics jsonb not null default '{}' check(jsonb_typeof(diagnostics)='object'),
 created_at timestamptz not null default statement_timestamp(),
 updated_at timestamptz not null default statement_timestamp()
);
create index support_cases_owner_updated_v1 on potok_private_support.cases_v1(owner_id,updated_at desc,id desc);
create index support_cases_owner_created_v1 on potok_private_support.cases_v1(owner_id,created_at desc);
create index support_cases_status_updated_v1 on potok_private_support.cases_v1(status,updated_at desc,id desc);
create index support_cases_updated_v1 on potok_private_support.cases_v1(updated_at desc,id desc);
create index support_cases_assignee_v1 on potok_private_support.cases_v1(assignee_id) where assignee_id is not null;
create table potok_private_support.messages_v1 (
 id bigint generated always as identity primary key,
 case_id uuid not null references potok_private_support.cases_v1(id) on delete cascade,
 author text not null check(author in ('user','support')),
 body text not null check(char_length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default statement_timestamp()
);
create index support_messages_case_id_v1 on potok_private_support.messages_v1(case_id,id desc);
create index support_messages_rate_v1 on potok_private_support.messages_v1(case_id,author,created_at desc);
create table potok_private_support.events_v1 (
 id bigint generated always as identity primary key,
 case_id uuid not null references potok_private_support.cases_v1(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('created','replied','assigned','status_changed')),
 status text not null check(status in ('new','in_progress','waiting_user','closed')),
 created_at timestamptz not null default statement_timestamp()
);
create index support_events_case_order_v1 on potok_private_support.events_v1(case_id,id desc);
create index support_events_actor_v1 on potok_private_support.events_v1(actor_id) where actor_id is not null;
alter table potok_private_support.staff_v1 enable row level security;
alter table potok_private_support.cases_v1 enable row level security;
alter table potok_private_support.messages_v1 enable row level security;
alter table potok_private_support.events_v1 enable row level security;
revoke all on all tables in schema potok_private_support from public,anon,authenticated;
revoke all on all sequences in schema potok_private_support from public,anon,authenticated;

create function potok_private_support.active_account_v1(p_uid uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=p_uid and u.confirmed_at is not null
  and u.deleted_at is null and not u.is_anonymous);
$$;
create function potok_private_support.require_account_v1()
returns uuid language plpgsql stable security invoker set search_path='' as $$
declare uid uuid := auth.uid();
begin
 if (auth.jwt()->>'role') is distinct from 'authenticated' or not potok_private_support.active_account_v1(uid) then
  raise exception 'Active account required' using errcode='42501';
 end if;
 return uid;
end;
$$;
create function potok_private_support.is_staff_v1(p_uid uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select (auth.jwt()->>'role') is not distinct from 'authenticated' and p_uid=auth.uid()
  and potok_private_support.active_account_v1(p_uid) and (
   coalesce(public.has_verified_entitlement_v1('admin'),false) or exists (
    select 1 from potok_private_support.staff_v1 s where s.account_id=p_uid
     and s.issued_at<=statement_timestamp() and (s.valid_until is null or s.valid_until>statement_timestamp())));
$$;
create function potok_private_support.require_staff_v1()
returns uuid language plpgsql stable security invoker set search_path='' as $$
declare uid uuid := potok_private_support.require_account_v1();
begin
 if not coalesce(potok_private_support.is_staff_v1(uid),false) then
  raise exception 'Support permission required' using errcode='42501';
 end if;
 return uid;
end;
$$;
create function potok_private_support.actor_code_v1(p_uid uuid)
returns text language sql immutable strict security invoker set search_path='' as $$
 select 'P-' || left(md5('potok-support-v1:'||p_uid::text),12);
$$;
create function potok_private_support.case_json_v1(p_row potok_private_support.cases_v1,p_staff boolean)
returns jsonb language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('id',p_row.id,'category',p_row.category,'subject',p_row.subject,'status',p_row.status,
   'createdAt',p_row.created_at,'updatedAt',p_row.updated_at,
   'assigneeCode',case when p_staff then potok_private_support.actor_code_v1(p_row.assignee_id) end);
$$;
create function potok_private_support.diagnostics_v1(p_category text,p_value jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
begin
 if p_value is null then return '{}'::jsonb; end if;
 if jsonb_typeof(p_value) is distinct from 'object' or octet_length(p_value::text)>256 then
  raise exception 'Invalid diagnostics' using errcode='22023';
 end if;
 if p_category='barcode' then
  if (p_value-'barcodeState') <> '{}'::jsonb or (p_value?'barcodeState' and
   (jsonb_typeof(p_value->'barcodeState') is distinct from 'string' or
    p_value->>'barcodeState' not in ('not_read','not_found','submitted'))) then
   raise exception 'Invalid barcode diagnostic' using errcode='22023';
  end if;
 elsif p_category='app' then
  if (p_value-'appVersion'-'errorCode') <> '{}'::jsonb or
    (p_value?'appVersion' and (jsonb_typeof(p_value->'appVersion') is distinct from 'string' or
       p_value->>'appVersion' !~ '^[0-9]{1,4}(\.[0-9]{1,4}){1,3}$')) or
    (p_value?'errorCode' and (jsonb_typeof(p_value->'errorCode') is distinct from 'string' or
       p_value->>'errorCode' !~ '^[A-Z][A-Z_]{1,30}(_[0-9]{1,4})?$')) then
    raise exception 'Invalid app diagnostic' using errcode='22023';
  end if;
 elsif p_value <> '{}'::jsonb then
  raise exception 'Diagnostics not available in this category' using errcode='22023';
 end if;
 return p_value;
end;
$$;
create function potok_private_support.log_event_v1(p_id uuid,p_actor uuid,p_action text,p_status text)
returns void language sql volatile security invoker set search_path='' as $$
 insert into potok_private_support.events_v1(case_id,actor_id,action,status) values(p_id,p_actor,p_action,p_status);
$$;
create function potok_private_support.claim_v1(p_row potok_private_support.cases_v1,p_uid uuid)
returns uuid language plpgsql volatile security invoker set search_path='' as $$
begin
 if p_row.assignee_id=p_uid then return p_uid; end if;
 if p_row.assignee_id is not null and not coalesce(public.has_verified_entitlement_v1('admin'),false)
  and potok_private_support.active_account_v1(p_row.assignee_id)
  and (coalesce(potok_control.is_effective_entitlement_v2(p_row.assignee_id,'admin',statement_timestamp()),false)
     or exists(select 1 from potok_private_support.staff_v1 s where s.account_id=p_row.assignee_id
       and s.issued_at<=statement_timestamp() and (s.valid_until is null or s.valid_until>statement_timestamp()))) then
  raise exception 'Case has an assignee' using errcode='55000';
 end if;
 perform potok_private_support.log_event_v1(p_row.id,p_uid,'assigned',p_row.status);
 return p_uid;
end;
$$;

create function public.support_can_staff_v1()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(potok_private_support.is_staff_v1(auth.uid()),false);
$$;
create function public.support_list_cases_v1(p_staff boolean,p_status text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid;
declare result jsonb;
begin
 uid:=case when p_staff then potok_private_support.require_staff_v1() else potok_private_support.require_account_v1() end;
 if p_staff is null or p_status is null or p_status not in ('all','new','in_progress','waiting_user','closed')
    or p_page is null or p_page not between 0 and 1000 then
  raise exception 'Invalid case filter' using errcode='22023';
 end if;
 with selected as materialized (
  select c as item,c.updated_at,c.id from potok_private_support.cases_v1 c
   where (p_staff or c.owner_id=uid) and (p_status='all' or c.status=p_status)
   order by c.updated_at desc,c.id desc limit 26 offset (p_page*25)
 ), page as (select * from selected order by updated_at desc,id desc limit 25)
 select jsonb_build_object('items',coalesce(
   (select jsonb_agg(potok_private_support.case_json_v1(item,p_staff) order by updated_at desc,id desc) from page),'[]'::jsonb),
   'hasMore',(select count(*)>25 from selected)) into result;
 return result;
end;
$$;
create function public.support_get_case_v1(p_case_id uuid,p_staff boolean,p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid;
declare c potok_private_support.cases_v1;
declare result jsonb;
declare entries jsonb := '[]'::jsonb;
begin
 uid:=case when p_staff then potok_private_support.require_staff_v1() else potok_private_support.require_account_v1() end;
 if p_staff is null or p_case_id is null or p_before<=0 then raise exception 'Invalid case request' using errcode='22023'; end if;
 select x.* into c from potok_private_support.cases_v1 x where x.id=p_case_id and (p_staff or x.owner_id=uid);
 if not found then raise exception 'Case not found' using errcode='P0002'; end if;
 if p_staff then
  select coalesce(jsonb_agg(jsonb_build_object('action',e.action,'at',e.created_at,
   'actorCode',potok_private_support.actor_code_v1(e.actor_id),'status',e.status) order by e.id desc),'[]'::jsonb)
   into entries from (select * from potok_private_support.events_v1 a where a.case_id=c.id order by a.id desc limit 100) e;
 end if;
 with selected as materialized (
  select m.* from potok_private_support.messages_v1 m where m.case_id=c.id and
   (p_before is null or m.id<p_before) order by m.id desc limit 51
 ), page as (select * from selected order by id desc limit 50)
 select jsonb_build_object('ticket',potok_private_support.case_json_v1(c,p_staff),
   'diagnostics',c.diagnostics,'events',entries,
   'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id::text,'author',m.author,
     'text',m.body,'at',m.created_at) order by m.id) from page m),'[]'::jsonb),
   'nextBefore',case when (select count(*)>50 from selected) then (select min(m.id)::text from page m) else null end)
   into result;
 return result;
end;
$$;
create function public.support_create_case_v1(p_category text,p_subject text,p_message text,p_diagnostics jsonb)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=potok_private_support.require_account_v1();
declare case_id uuid;
declare diagnostics jsonb;
begin
 if p_category is null or p_category not in ('login','barcode','app','other')
  or p_subject is null or octet_length(p_subject)>480 or char_length(btrim(p_subject)) not between 4 and 120
  or p_message is null or octet_length(p_message)>8000 or char_length(btrim(p_message,E' \r\n\t')) not between 1 and 2000 then
  raise exception 'Invalid case text' using errcode='22023';
 end if;
 diagnostics:=potok_private_support.diagnostics_v1(p_category,p_diagnostics);
 perform set_config('lock_timeout','2s',true);
 perform pg_advisory_xact_lock(hashtextextended('potok-support-create-v1:'||uid::text,0));
 if (select count(*) from (select 1 from potok_private_support.cases_v1 c where c.owner_id=uid
      and c.created_at>statement_timestamp()-interval '24 hours' limit 5) recent)>=5 then
  raise exception 'Case rate limit reached' using errcode='54000';
 end if;
 insert into potok_private_support.cases_v1(owner_id,category,subject,diagnostics)
   values(uid,p_category,btrim(p_subject),diagnostics) returning id into case_id;
 insert into potok_private_support.messages_v1(case_id,author,body) values(case_id,'user',btrim(p_message,E' \r\n\t'));
 perform potok_private_support.log_event_v1(case_id,uid,'created','new');
 return case_id;
end;
$$;
create function public.support_reply_v1(p_case_id uuid,p_staff boolean,p_message text)
returns void language plpgsql volatile security definer set search_path='' as $$
declare uid uuid;
declare c potok_private_support.cases_v1;
declare author_type text:=case when p_staff then 'support' else 'user' end;
declare next_status text;
declare next_assignee uuid;
begin
 uid:=case when p_staff then potok_private_support.require_staff_v1() else potok_private_support.require_account_v1() end;
 if p_staff is null or p_case_id is null or p_message is null or octet_length(p_message)>8000
    or char_length(btrim(p_message,E' \r\n\t')) not between 1 and 2000 then raise exception 'Invalid reply' using errcode='22023'; end if;
 perform set_config('lock_timeout','2s',true);
 select x.* into c from potok_private_support.cases_v1 x where x.id=p_case_id and (p_staff or x.owner_id=uid) for update;
 if not found then raise exception 'Case not found' using errcode='P0002'; end if;
 if c.status='closed' then raise exception 'Case is closed' using errcode='55000'; end if;
 if (select count(*) from (select 1 from potok_private_support.messages_v1 m where m.case_id=c.id limit 500) total)>=500
   or (select count(*) from (select 1 from potok_private_support.messages_v1 m where m.case_id=c.id and m.author=author_type
     and m.created_at>statement_timestamp()-interval '1 hour' limit 20) recent)>=20 then
  raise exception 'Reply rate limit reached' using errcode='54000';
 end if;
 next_assignee:=case when p_staff then potok_private_support.claim_v1(c,uid) else c.assignee_id end;
 next_status:=case when p_staff then 'waiting_user' when c.status='waiting_user' then 'in_progress' else c.status end;
 insert into potok_private_support.messages_v1(case_id,author,body) values(c.id,author_type,btrim(p_message,E' \r\n\t'));
 update potok_private_support.cases_v1 x set updated_at=clock_timestamp(),status=next_status,assignee_id=next_assignee where x.id=c.id;
 perform potok_private_support.log_event_v1(c.id,uid,'replied',next_status);
 if next_status<>c.status then perform potok_private_support.log_event_v1(c.id,uid,'status_changed',next_status); end if;
end;
$$;
create function public.support_set_status_v1(p_case_id uuid,p_status text)
returns void language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=potok_private_support.require_staff_v1();
declare c potok_private_support.cases_v1;
declare next_assignee uuid;
begin
 if p_case_id is null or p_status is null or p_status not in ('in_progress','waiting_user','closed') then raise exception 'Invalid case status' using errcode='22023'; end if;
 perform set_config('lock_timeout','2s',true);
 select x.* into c from potok_private_support.cases_v1 x where x.id=p_case_id for update;
 if not found then raise exception 'Case not found' using errcode='P0002'; end if;
 if c.status=p_status then return; end if;
 if c.status='closed' and p_status<>'in_progress' then raise exception 'Case is closed' using errcode='55000'; end if;
 next_assignee:=potok_private_support.claim_v1(c,uid);
 update potok_private_support.cases_v1 x set updated_at=clock_timestamp(),status=p_status,assignee_id=next_assignee where x.id=c.id;
 perform potok_private_support.log_event_v1(c.id,uid,'status_changed',p_status);
end;
$$;
revoke all on all functions in schema potok_private_support from public,anon,authenticated;
revoke all on function public.support_can_staff_v1(),public.support_list_cases_v1(boolean,text,integer),
 public.support_get_case_v1(uuid,boolean,bigint),public.support_create_case_v1(text,text,text,jsonb),
 public.support_reply_v1(uuid,boolean,text),public.support_set_status_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.support_can_staff_v1(),public.support_list_cases_v1(boolean,text,integer),
 public.support_get_case_v1(uuid,boolean,bigint),public.support_create_case_v1(text,text,text,jsonb),
 public.support_reply_v1(uuid,boolean,text),public.support_set_status_v1(uuid,text) to authenticated;
commit;
