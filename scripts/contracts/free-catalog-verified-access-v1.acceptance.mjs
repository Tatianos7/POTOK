import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Isolated PostgreSQL via PGlite only. No hosted credentials or live writes.
assert.ok(process.env.POTOK_PGLITE_MODULE, 'Set POTOK_PGLITE_MODULE to your local PGlite module');
const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const db = await PGlite.create();
const load = path => readFile(new URL('../../' + path, import.meta.url), 'utf8');
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ordinary=uuid(1), expired=uuid(2), valid=uuid(3), revoked=uuid(4);
const core=uuid(10), hidden=uuid(11), personal=uuid(12), foreign=uuid(13);
const sharedAlias=uuid(20), hiddenAlias=uuid(21), foreignAlias=uuid(22), personalAlias=uuid(23), adminAlias=uuid(24), verifiedAlias=uuid(25);
let passed=0;
const pass = label => { passed++; console.log('PASS', label); };
async function as(role, uid, fn) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid ?? ''}',false); select set_config('request.jwt.claim.role','${role}',false);`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
async function deny(label, statement) {
  await assert.rejects(() => db.query(statement), e => e.code === '42501', label);
  pass(label);
}
async function count(label, statement, expected) {
  const result=await db.query(statement);
  assert.equal(result.rows.length,expected,label);
  pass(label);
}

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${ordinary}'),('${expired}'),('${valid}'),('${revoked}');
    create function auth.uid() returns uuid language sql stable set search_path=pg_catalog
     as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated,service_role;
    create table public.user_profiles(user_id uuid primary key, is_admin boolean);
    insert into public.user_profiles values ('${ordinary}',false),('${expired}',true),('${valid}',false),('${revoked}',true);
    grant select on public.user_profiles to anon,authenticated;
  `);
  // Reuse actual trusted entitlement table and reader definitions, not a stub
  // boolean; only the irrelevant full application preflight/writer endpoints
  // are omitted in this fixture.
  const entitlement=await load('docs/premium/drafts/20260921_trusted_entitlement_v2.sql');
  const startTable=entitlement.indexOf('CREATE SCHEMA potok_control;');
  const endTable=entitlement.indexOf('CREATE FUNCTION potok_control.validate_access_attestation_insert_v2()');
  const startReader=entitlement.indexOf('CREATE FUNCTION potok_control.is_effective_entitlement_v2(');
  const endReader=entitlement.indexOf('ALTER TABLE public.premium_plans ENABLE ROW LEVEL SECURITY;');
  assert.ok(startTable>=0 && endTable>startTable && startReader>endTable && endReader>startReader);
  await db.exec(entitlement.slice(startTable,endTable));
  await db.exec(entitlement.slice(startReader,endReader));
  await db.exec(`
    insert into potok_control.access_attestations values
     ('${uuid(100)}','${expired}','admin','GRANT',null,1,now()-interval '2 hours',now()-interval '1 hour',current_user,'fixture-expired','fixture'),
     ('${uuid(101)}','${valid}','admin','GRANT',null,1,now()-interval '1 hour',now()+interval '1 hour',current_user,'fixture-valid','fixture'),
     ('${uuid(102)}','${revoked}','admin','GRANT',null,1,now()-interval '2 hours',now()+interval '1 hour',current_user,'fixture-grant','fixture'),
     ('${uuid(103)}','${revoked}','admin','REVOKE','${uuid(102)}',2,now()-interval '1 hour',null,current_user,'fixture-revoke','fixture');
  `);
  const foods=await load('supabase/foods_schema.sql');
  // PGlite fixture does not install pg_trgm; the unrelated search index is
  // the only omitted line from the legacy catalog schema.
  await db.exec(foods.replace(/^create index if not exists foods_name_trgm_idx[^\n]*\n/m,''));
  await db.exec(`
    grant select,insert,update,delete on public.foods,public.food_aliases to anon,authenticated;
    alter table public.foods add column catalog_hidden_at timestamptz;
    create policy foods_hidden_read_boundary_v1 on public.foods as restrictive
      for select to anon,authenticated using(catalog_hidden_at is null);
    create policy foods_hidden_insert_boundary_v1 on public.foods as restrictive
      for insert to anon,authenticated with check(catalog_hidden_at is null);
    create policy foods_hidden_update_boundary_v1 on public.foods as restrictive
      for update to anon,authenticated using(catalog_hidden_at is null) with check(catalog_hidden_at is null);
    create policy foods_hidden_delete_boundary_v1 on public.foods as restrictive
      for delete to anon,authenticated using(catalog_hidden_at is null);
    insert into public.foods(id,name,source,created_by_user_id,catalog_hidden_at) values
     ('${core}','Core apple','core',null,null),
     ('${hidden}','Hidden apple','brand',null,now()),
     ('${personal}','My food','user','${ordinary}',null),
     ('${foreign}','Other user food','user','${expired}',null);
    insert into public.food_aliases(id,canonical_food_id,alias,source,verified,created_by_user_id) values
     ('${sharedAlias}','${core}','Apple imported','food_core_v02',false,null),
     ('${hiddenAlias}','${hidden}','Hidden synonym','core',true,null),
     ('${foreignAlias}','${foreign}','Other user secret','user',false,'${expired}'),
     ('${personalAlias}','${personal}','My private synonym','user',false,'${ordinary}'),
     ('${adminAlias}','${core}','Legacy reviewed term','core',true,'${expired}');
  `);
  // Load six remaining tracked invoker helper functions. The disposable
  // tables include the columns they actually read/write, and allow role tests.
  const helpers = [
    ['supabase/user_profiles_schema.sql', 'update_updated_at_column'],
    ['supabase/migrations/20260304_recipe_ingredients_and_recompute.sql', 'public.update_recipe_ingredients_updated_at'],
    ['supabase/migrations/20260304_recipe_ingredients_and_recompute.sql', 'public.recompute_recipe_totals'],
    ['supabase/migrations/20260311_recipe_ingredients_recompute_trigger.sql', 'public.recipe_ingredients_recompute_trigger'],
    ['supabase/migration_drafts/today-premium-data-model-draft-2026-08-23.sql', 'public.update_premium_updated_at'],
    ['supabase/migrations/20260409_exercise_definition_user_media_foundation.sql', 'public.validate_user_exercise_media'],
  ];
  for (const [file,name] of helpers) {
    const source=await load(file);
    const start=source.toLowerCase().indexOf('create or replace function '+name+'(');
    assert.ok(start>=0,name);
    const closing=source.indexOf('$$',source.indexOf('$$',start)+2);
    const end=source.indexOf(';',closing)+1;
    await db.exec(source.slice(start,end));
  }
  await db.exec(`
    create table public.fixture_timestamp(id integer primary key, updated_at timestamptz not null default now(), title text);
    create trigger fixture_updated before update on public.fixture_timestamp for each row execute function public.update_updated_at_column();
    create table public.fixture_premium_timestamp(id integer primary key, updated_at timestamptz not null default now(), title text);
    create trigger fixture_premium_updated before update on public.fixture_premium_timestamp for each row execute function public.update_premium_updated_at();
    insert into public.fixture_timestamp values(1,now()-interval '1 day','before');
    insert into public.fixture_premium_timestamp values(1,now()-interval '1 day','before');
    create table public.recipes(id uuid primary key,user_id uuid,total_calories numeric,protein numeric,fat numeric,carbs numeric,fiber numeric,updated_at timestamptz default now());
    create table public.recipe_ingredients(id uuid primary key,recipe_id uuid,food_id uuid,amount_g numeric,updated_at timestamptz default now());
    create trigger fixture_ingredient_timestamp before update on public.recipe_ingredients for each row execute function public.update_recipe_ingredients_updated_at();
    create trigger fixture_recipe_recompute after insert or update or delete on public.recipe_ingredients for each row execute function public.recipe_ingredients_recompute_trigger();
    create table public.user_exercise_media(id uuid primary key, user_id uuid, exercise_id uuid, file_path text);
    create trigger fixture_media_validate before insert or update on public.user_exercise_media for each row execute function public.validate_user_exercise_media();
    insert into public.recipes(id,user_id) values('${uuid(40)}','${ordinary}');
    grant select,insert,update,delete on public.recipes,public.recipe_ingredients,public.user_exercise_media to authenticated;
  `);
  // Demonstrate the unsafe pre-migration path in the disposable fixture.
  await as('authenticated',expired,async()=>{
    await count('legacy expired profile flag still authorizes catalog update before migration',`update public.foods set calories=7 where id='${core}' returning id`,1);
    await count('legacy personal policy promotes self-tagged alias to global before migration',`insert into public.food_aliases(id,canonical_food_id,alias,source,verified,created_by_user_id) values('${verifiedAlias}','${core}','Legacy unsafe term','core',false,'${expired}') returning id`,1);
  });
  await db.exec(await load('supabase/migration_drafts/20261221_free_catalog_verified_access_v1.sql'));
  // The working database has five extra permissive policies from an older
  // migration; reproduce their OR semantics after installing the first fix.
  await db.exec(`
    create policy food_aliases_select_catalog on public.food_aliases for select to authenticated
      using (exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.source in ('core','brand')));
    create policy food_aliases_select_own on public.food_aliases for select to authenticated using (created_by_user_id=auth.uid());
    create policy food_aliases_insert_own on public.food_aliases for insert to authenticated with check (created_by_user_id=auth.uid());
    create policy food_aliases_update_own on public.food_aliases for update to authenticated using (created_by_user_id=auth.uid()) with check (created_by_user_id=auth.uid());
    create policy food_aliases_delete_own on public.food_aliases for delete to authenticated using (created_by_user_id=auth.uid());
  `);
  await as('authenticated',ordinary,async()=>{
    await count('legacy duplicate policy leaks old owner-tagged unverified global alias',`select id from public.food_aliases where id='${verifiedAlias}'`,1);
    await count('legacy duplicate policy permits verified personal alias',`insert into public.food_aliases(id,canonical_food_id,alias,source,verified,created_by_user_id) values('${uuid(55)}','${core}','Legacy untrusted verification','user',true,'${ordinary}') returning id`,1);
  });
  await db.exec(await load('supabase/migration_drafts/20261221_free_catalog_legacy_boundary_v1.sql'));
  const leftover = await db.query("select policyname from pg_policies where schemaname='public' and tablename='food_aliases' and policyname in ('food_aliases_select_catalog','food_aliases_select_own','food_aliases_insert_own','food_aliases_update_own','food_aliases_delete_own')");
  assert.equal(leftover.rows.length,0);
  pass('reviewed legacy duplicates retired');
  // Simulate another broad permissive policy; restrictive guards must still win.
  await db.exec(`create policy fixture_broad_alias_allow on public.food_aliases for all to authenticated using (true) with check (true)`);
  await as('authenticated',ordinary,async()=>{
    await count('restrictive guard hides legacy unverified global alias',`select id from public.food_aliases where id='${verifiedAlias}'`,0);
    await deny('restrictive guard rejects forged verified alias despite permissive policy',`insert into public.food_aliases(canonical_food_id,alias,source,verified,created_by_user_id) values('${core}','New forged verification','user',true,'${ordinary}')`);
    await count('restrictive guard blocks updating reviewed alias despite permissive policy',`update public.food_aliases set alias='Bad update' where id='${adminAlias}' returning id`,0);
    await count('restrictive guard blocks deleting reviewed alias despite permissive policy',`delete from public.food_aliases where id='${adminAlias}' returning id`,0);
  });
  await db.exec('drop policy fixture_broad_alias_allow on public.food_aliases');
  // The working schema ALSO has older restrictive boundaries. Verify the
  // new policy intersects them without introducing a second access path.
  await db.exec(`
    create policy fixture_prod_alias_read on public.food_aliases as restrictive
      for select to anon,authenticated using ((source in ('core','brand') or (source='user' and created_by_user_id=auth.uid()))
        and exists(select 1 from public.foods f where f.id=food_aliases.canonical_food_id));
    create policy fixture_prod_alias_insert on public.food_aliases as restrictive
      for insert to anon,authenticated with check (((source='user' and created_by_user_id=auth.uid()) or (source in ('core','brand') and public.has_verified_entitlement_v1('admin')))
        and exists(select 1 from public.foods f where f.id=food_aliases.canonical_food_id));
  `);
  await as('authenticated',ordinary,async()=>{
    await count('working-style boundary keeps reviewed alias visible',`select id from public.food_aliases where id='${adminAlias}'`,1);
    await count('working-style boundary hides unverified global alias',`select id from public.food_aliases where id='${verifiedAlias}'`,0);
    await deny('working-style boundary blocks forged verified personal alias',`insert into public.food_aliases(canonical_food_id,alias,source,verified,created_by_user_id) values('${core}','Legacy boundary forged verification','user',true,'${ordinary}')`);
  });
  await db.exec('drop policy fixture_prod_alias_read on public.food_aliases; drop policy fixture_prod_alias_insert on public.food_aliases;');


  await as('authenticated',ordinary,async()=>{
    await count('ordinary own food visible',`select id from public.foods where id='${personal}'`,1);
    await count('ordinary foreign food hidden',`select id from public.foods where id='${foreign}'`,0);
    await count('ordinary can insert own food',`insert into public.foods(id,name,source,created_by_user_id) values('${uuid(30)}','My new product','user','${ordinary}') returning id`,1);
    await count('ordinary can update own food',`update public.foods set name='My edited product' where id='${uuid(30)}' returning id`,1);
    await count('ordinary can delete own food',`delete from public.foods where id='${uuid(30)}' returning id`,1);
    await deny('ordinary cannot add core food',`insert into public.foods(name,source,created_by_user_id) values('Spoof core','core','${ordinary}')`);
    await count('ordinary cannot update shared food',`update public.foods set calories=99 where id='${core}' returning id`,0);
    await deny('ordinary cannot promote own food to core',`update public.foods set source='core' where id='${personal}'`);
    await count('ordinary imported alias still visible',`select id from public.food_aliases where id='${sharedAlias}'`,1);
    await count('ordinary reviewed global alias still visible',`select id from public.food_aliases where id='${adminAlias}'`,1);
    await count('ordinary private alias visible',`select id from public.food_aliases where id='${personalAlias}'`,1);
    await count('ordinary foreign private alias hidden',`select id from public.food_aliases where id='${foreignAlias}'`,0);
    await count('ordinary hidden catalog alias invisible',`select id from public.food_aliases where id='${hiddenAlias}'`,0);
    await count('old unverified owner-tagged global alias no longer visible',`select id from public.food_aliases where id='${verifiedAlias}'`,0);
    await count('ordinary personal alias creation on own food works',`insert into public.food_aliases(id,canonical_food_id,alias,source,created_by_user_id) values('${uuid(31)}','${personal}','MY   Новая   Фраза','user','${ordinary}') returning id`,1);
    const norm=await db.query(`select normalized_alias from public.food_aliases where id='${uuid(31)}'`);
    assert.equal(norm.rows[0].normalized_alias,'my новая фраза');
    pass('normalization trigger preserves Russian and Latin terms with pinned search_path');
    await deny('ordinary cannot create global alias by own tag',`insert into public.food_aliases(canonical_food_id,alias,source,created_by_user_id) values('${core}','Spoof new term','core','${ordinary}')`);
    await deny('ordinary cannot create verified personal alias',`insert into public.food_aliases(canonical_food_id,alias,source,verified,created_by_user_id) values('${core}','Spoof verified term','user',true,'${ordinary}')`);
    await deny('ordinary cannot retarget private alias to other account food',`update public.food_aliases set canonical_food_id='${foreign}' where id='${uuid(31)}'`);
    await deny('ordinary cannot promote personal alias to global',`update public.food_aliases set source='core' where id='${uuid(31)}'`);
    await count('ordinary own alias edit works',`update public.food_aliases set alias='Edited personal alias' where id='${uuid(31)}' returning id`,1);
    await count('ordinary own alias delete works',`delete from public.food_aliases where id='${uuid(31)}' returning id`,1);
  });
  for (const [label,uid] of [['expired',expired],['revoked',revoked]]) {
    await as('authenticated',uid,async()=>{
      await deny(label+' profile flag cannot insert shared food',`insert into public.foods(name,source) values('${label} denied','brand')`);
      await count(label+' profile flag cannot update shared food',`update public.foods set calories=700 where id='${core}' returning id`,0);
      await deny(label+' profile flag cannot create global alias',`insert into public.food_aliases(canonical_food_id,alias,source,created_by_user_id) values('${core}','${label} denied alias','core','${uid}')`);
      await count(label+' profile flag cannot update shared alias',`update public.food_aliases set alias='${label} changed' where id='${sharedAlias}' returning id`,0);
      await count(label+' profile flag cannot delete reviewed shared alias',`delete from public.food_aliases where id='${adminAlias}' returning id`,0);
    });
  }
  await as('authenticated',valid,async()=>{
    await count('valid ledger admin with raw profile bit false can create shared food',`insert into public.foods(id,name,source) values('${uuid(32)}','Verified new food','brand') returning id`,1);
    await count('valid ledger admin can update shared food',`update public.foods set name='Verified edited food' where id='${uuid(32)}' returning id`,1);
    const norm=await db.query(`select normalized_name,search_vector::text as vector from public.foods where id='${uuid(32)}'`);
    assert.equal(norm.rows[0].normalized_name,'verified edited food');
    assert.match(norm.rows[0].vector,/verifi/);
    pass('food search-vector and normalization trigger works');
    await count('valid admin can create reviewed shared alias',`insert into public.food_aliases(id,canonical_food_id,alias,source,verified,created_by_user_id) values('${uuid(33)}','${uuid(32)}','Admin reviewed new synonym','core',true,'${valid}') returning id`,1);
    await count('valid admin can edit shared alias',`update public.food_aliases set alias='Admin updated synonym' where id='${uuid(33)}' returning id`,1);
    await count('valid admin cannot read other user private alias',`select id from public.food_aliases where id='${foreignAlias}'`,0);
    await deny('valid admin cannot create public alias for another private food',`insert into public.food_aliases(canonical_food_id,alias,source,verified) values('${foreign}','Admin bad private mapping','core',true)`);
    await count('valid admin cannot edit hidden food directly',`update public.foods set calories=700 where id='${hidden}' returning id`,0);
    await count('valid admin can delete shared alias',`delete from public.food_aliases where id='${uuid(33)}' returning id`,1);
  });
  await as('anon',null,async()=>{
    await count('guest retains public catalog search alias visibility',`select id from public.food_aliases where id='${sharedAlias}'`,1);
    await count('guest cannot read user or hidden aliases',`select id from public.food_aliases where id in ('${hiddenAlias}','${foreignAlias}','${personalAlias}','${verifiedAlias}')`,0);
    await deny('guest cannot insert alias',`insert into public.food_aliases(canonical_food_id,alias,source) values('${core}','Guest alias','core')`);
    await deny('guest cannot insert shared food',`insert into public.foods(name,source) values('Guest food','core')`);
  });
  for(const name of ['fixture_timestamp','fixture_premium_timestamp']) {
    await db.exec(`update public.${name} set title='after' where id=1`);
    const changed=await db.query(`select updated_at > now()-interval '1 hour' as updated from public.${name} where id=1`);
    assert.equal(changed.rows[0].updated,true);
    pass(name+' trigger works with pinned search_path');
  }
  await as('authenticated',ordinary,async()=>{
    await db.exec(`insert into public.recipe_ingredients(id,recipe_id,food_id,amount_g,updated_at) values('${uuid(41)}','${uuid(40)}','${core}',200,now()-interval '1 day')`);
    const totals=await db.query(`select total_calories::text as kcal from public.recipes where id='${uuid(40)}'`);
    assert.equal(Number(totals.rows[0].kcal),14);
    pass('recipe insert recomputes totals through pinned helper paths');
    await db.exec(`update public.recipe_ingredients set amount_g=100 where id='${uuid(41)}'`);
    const changed=await db.query(`select r.total_calories::text as kcal,ri.updated_at > now()-interval '1 hour' as updated from public.recipes r join public.recipe_ingredients ri on r.id=ri.recipe_id where ri.id='${uuid(41)}'`);
    assert.equal(Number(changed.rows[0].kcal),7);
    assert.equal(changed.rows[0].updated,true);
    pass('recipe update recomputes totals and updates ingredient timestamp');
    await db.exec(`delete from public.recipe_ingredients where id='${uuid(41)}'`);
    const empty=await db.query(`select total_calories::text as kcal from public.recipes where id='${uuid(40)}'`);
    assert.equal(Number(empty.rows[0].kcal),0);
    pass('deleting last recipe ingredient still zeroes totals');
    await count('exercise media validation with correct user folder works',`insert into public.user_exercise_media values('${uuid(42)}','${ordinary}','${uuid(43)}','${ordinary}/${uuid(43)}/example.png') returning id`,1);
    await assert.rejects(()=>db.query(`insert into public.user_exercise_media values('${uuid(44)}','${ordinary}','${uuid(43)}','${expired}/${uuid(43)}/example.png')`),/file_path must start with user_id/);
    pass('exercise media validation rejects foreign folder');
  });
  const sql=await db.query(`select proname,proconfig from pg_proc where pronamespace='public'::regnamespace and proname in ('normalize_food_text','update_foods_updated_at','foods_update_search_vector','food_aliases_normalize','update_updated_at_column','update_recipe_ingredients_updated_at','recompute_recipe_totals','recipe_ingredients_recompute_trigger','update_premium_updated_at','validate_user_exercise_media')`);
  assert.equal(sql.rows.length,10);
  for(const row of sql.rows) assert.ok(row.proconfig.some(value => value.startsWith('search_path=pg_catalog')),row.proname);
  pass('all ten reviewed helper search paths pinned');
  console.log(`TOTAL ${passed} checks passed, 0 failures`);
} finally { await db.close(); }
