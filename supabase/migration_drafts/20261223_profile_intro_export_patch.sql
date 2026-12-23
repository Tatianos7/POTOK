-- Draft only; optional follow-on to approved profile intro migration.
-- Matches the exact preflight function on Stage and Production as of 23 Dec.
-- Add only two user-owned scalar fields, retaining the existing owner/session
-- verification and all function ownership, permissions and export limits.
begin;
set local lock_timeout='5s';
do $patch$
declare
  before_definition text := pg_get_functiondef('potok_private_data_export.read_own_free_data_v1()'::regprocedure);
  old_allowlist text := $s$'first_name','last_name','middle_name','birth_date','age','height','goal','email','phone','created_at','updated_at'$s$;
  new_allowlist text := old_allowlist || $s$,'exercise_visual_sex','profile_intro_status'$s$;
begin
  if md5(before_definition) = 'dff8a0b4180ec847ffa72eee00dc2ccf' then
    return; -- exactly the reviewed new definition
  end if;
  if md5(before_definition) <> '87305b1c3645e9b2465f24d0fd2f47f4' then
    raise exception 'export_definition_changed_review_required';
  end if;
  execute replace(before_definition,old_allowlist,new_allowlist);
  if md5(pg_get_functiondef('potok_private_data_export.read_own_free_data_v1()'::regprocedure))
     <> 'dff8a0b4180ec847ffa72eee00dc2ccf' then
    raise exception 'export_definition_mismatch';
  end if;
end
$patch$;
commit;
