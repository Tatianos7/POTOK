/** SQL compiler for disposable synthetic tests only, not a deployment migration.
 * Each supplied relation must be explicitly classified in the checked-in
 * metadata manifest. No arbitrary SQL identifiers are passed by a caller.
 * A closed/missing owner fails even for privileged writers, but auth-provider,
 * actor-not-owner callbacks, catalog and support paths require separate gates.
 * No deletes of real account data are implemented here.
 */
import {manifest} from './account-erasure-schema-coverage.mjs';
const m=new Map(manifest.relations.map(x=>[x.name,x]));
const ident=s=>{if(!/^[a-z][a-z0-9_]*$/.test(s))throw Error('invalid_identifier');return '"'+s+'"';};
const relation=s=>s.split('.').map(ident).join('.');
export const syntheticFencePrerequisites = `
create schema closure_rehearsal_only;
create table closure_rehearsal_only.accounts(id uuid primary key,state text not null check(state in ('ACTIVE','CLOSING')));
revoke all on schema closure_rehearsal_only from public;
create function closure_rehearsal_only.lock_active(p_owner uuid) returns void language plpgsql security definer set search_path='' as $$
declare s text;
begin
 select state into s from closure_rehearsal_only.accounts where id=p_owner for update;
 if s is distinct from 'ACTIVE' then raise exception 'CLOSURE_OWNER_NOT_ACTIVE' using errcode='42501';end if;
end $$;
revoke all on function closure_rehearsal_only.lock_active(uuid) from public;
`;
export function compileSyntheticRelationFences(names) {
 if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length)throw Error('explicit_unique_fixture_relations_required');
 const generated=[];
 for(const name of names) {
  const x=m.get(name);
  if(!x||!['direct_owner_candidate','linked_owner_candidate'].includes(x.classification))throw Error('relation_requires_review');
  const fn=relation('closure_rehearsal_only.'+name.replaceAll('.','_'));
  function resolve(alias,target){
   if(x.owner)return target+' := '+alias+'.'+ident(x.owner)+';';
   const [key,parent,pkey]=x.link;
   if(!names.includes(parent))throw Error('linked_parent_fence_required');
   return 'select '+ident(m.get(parent).owner)+' into '+target+' from '+relation(parent)+' where '+ident(pkey)+'='+alias+'.'+ident(key)+';';
  }
  generated.push(`create function ${fn}() returns trigger language plpgsql security definer set search_path='' as $$
declare prev_owner uuid; next_owner uuid;
begin
 if tg_op <> 'INSERT' then ${resolve('old','prev_owner')} perform closure_rehearsal_only.lock_active(prev_owner); end if;
 if tg_op <> 'DELETE' then ${resolve('new','next_owner')} perform closure_rehearsal_only.lock_active(next_owner); end if;
 if tg_op='UPDATE' and prev_owner is distinct from next_owner then raise exception 'CLOSURE_OWNER_TRANSFER_DENIED' using errcode='42501'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function ${fn}() from public;
create trigger closure_rehearsal_guard before insert or update or delete on ${relation(name)}
for each row execute function ${fn}();`);
 }
 return generated.join('\n');
}
