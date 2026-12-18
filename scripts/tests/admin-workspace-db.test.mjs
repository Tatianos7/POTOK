/** Run against an isolated embedded Postgres only. Set PGLITE_MODULE to the installed package's file URL or entry path. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const admin = '4aa00000-0000-4000-8000-000000000001';
const other = '4aa00000-0000-4000-8000-000000000003';
const person = '4aa00000-0000-4000-8000-000000000002';
const db = new PGlite();
const sql = async (q, args) => (await db.query(q, args)).rows;
const rpc = async (name, args = '', values) => (await sql('select public.admin_workspace_' + name + '_v1(' + args + ') as result', values))[0].result;
async function role(name, uid = '') {
  await db.exec('reset role');
  await sql("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[uid,name]);
  await db.exec('set role ' + name);
}
test('admin workspace: isolated roles, truthful metrics, private presence and duplicate-safe moderation', async t => {
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to authenticated,anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select jsonb_build_object('role',current_setting('request.jwt.claim.role',true))
    $$;
    create schema potok_control;
    create function potok_control.is_effective_entitlement_v2(uuid,text,timestamptz)
    returns boolean language sql stable as $$ select $1='${admin}' and $2 in ('admin','premium') $$;
    create function public.has_verified_entitlement_v1(text) returns boolean language sql stable security definer
    as $$ select potok_control.is_effective_entitlement_v2(auth.uid(),$1,statement_timestamp()) $$;
    create table auth.users(id uuid primary key, confirmed_at timestamptz, deleted_at timestamptz,
      is_anonymous boolean not null default false, created_at timestamptz default now(), last_sign_in_at timestamptz);
    create table auth.audit_log_entries(payload jsonb, created_at timestamptz);
    create table public.foods (id uuid primary key default gen_random_uuid(), name text, brand text,
      normalized_name text, normalized_brand text, barcode text, source text,
      calories numeric, protein numeric, fat numeric, carbs numeric, unit text,
      verified boolean not null default false, created_by_user_id uuid, source_version text,
      canonical_food_id uuid references public.foods(id) on delete set null);
    create unique index foods_normalized_unique on public.foods (normalized_name,coalesce(normalized_brand,''));
    alter table public.foods enable row level security;
    grant select on public.foods to authenticated;
    create policy can_read_foods on public.foods for select to authenticated
      using (source in ('core','brand') or (source='user' and created_by_user_id=auth.uid()));
    create function public.normalize_food_text(value text) returns text language sql immutable as $$
      select trim(regexp_replace(lower(coalesce(value,'')), '[^a-z0-9а-яё]+', ' ', 'g'))
    $$;
    create table public.food_diary_entries(user_id uuid, created_at timestamptz);
    create table public.workout_days(id uuid, user_id uuid);
    create table public.workout_entries(workout_day_id uuid, created_at timestamptz, deleted_at timestamptz);
    create table public.user_goals(user_id uuid, updated_at timestamptz);
    create table public.user_measurements(user_id uuid, updated_at timestamptz);
    insert into auth.users(id,confirmed_at,last_sign_in_at) values
      ('${admin}',now(),now()), ('${person}',now(),now()-interval '31 days'),
      ('4aa00000-0000-4000-8000-000000000003',null,null),
      ('4aa00000-0000-4000-8000-000000000004',now(),null);
    update auth.users set deleted_at=now() where id='4aa00000-0000-4000-8000-000000000004';
    insert into public.food_diary_entries values ('${person}',now()), ('${person}',now()), ('${admin}',now()-interval '31 days');
    insert into public.workout_days values ('4aa00000-0000-4000-8000-000000000005','${admin}'),
      ('4aa00000-0000-4000-8000-000000000006','${person}');
    insert into public.workout_entries values ('4aa00000-0000-4000-8000-000000000006',now(),now());
    insert into public.user_goals values ('${admin}',now());
    insert into public.foods(name,normalized_name,normalized_brand,barcode,source) values ('Печенье','печенье','',null,'core'), ('Своё','своё','',null,'user');
  `);
  const drafts = new URL('../../supabase/migration_drafts/', import.meta.url);
  await db.exec(await readFile(new URL('20261217_catalog_product_offer_v1.sql', drafts), 'utf8'));
  await db.exec(await readFile(new URL('20261218_admin_workspace_v1.sql', drafts), 'utf8'));

  await role('anon');
  await assert.rejects(rpc('overview'), e => e.code === '42501');
  await role('authenticated',person);
  await assert.rejects(rpc('overview'), e => e.code === '42501');
  await assert.rejects(rpc('accounts',"'all',0"), e => e.code === '42501');
  await assert.rejects(rpc('offers',"'pending',0"), e => e.code === '42501');
  await assert.rejects(rpc('review',"$1,'accepted'", [['a'.repeat(32)]]), e => e.code === '42501');
  await assert.rejects(sql('select * from potok_private_admin.presence_v1'), e => e.code === '42501');
  await assert.rejects(sql('select * from potok_private_catalog_intake.product_offers_v1'), e => e.code === '42501');
  await rpc('presence');
  const offer = (name, extra={}) => ({ name, brand:null, barcode:null, basis:'grams',calories:120,protein:3,fat:4,carbs:18,...extra });
  for (const p of [
    offer('Тест гречка'), offer('Тест чай',{barcode:'4606224128115'}),
    offer('Тест Чай',{calories:121,barcode:'04606224128115'}), offer('Печенье'),
    offer('Своё'), offer('Тест жидкость',{basis:'PER_100_ML'}), offer('Тест плохой код',{barcode:'4606224128114'}),
    offer('Тест невозможное КБЖУ',{protein:120}),
  ]) await sql('select public.submit_catalog_product_offer_v1($1)',[JSON.stringify(p)]);

  await db.exec('reset role');
  assert.equal((await sql('select count(*)::int as c from potok_private_admin.presence_v1'))[0].c,0);
  await role('authenticated',admin);
  const metrics = await rpc('overview');
  for (const [k,v] of Object.entries({registered:2,premiumAccess:1,online:null,inactive:1,deletions:null,nutrition:1,workouts:0,goals:1,measurements:0})) {
    assert.equal(metrics[k],v,k);
  }
  await db.exec(`reset role;
    insert into auth.audit_log_entries values ('{"action":"user_deleted","email":"private@example.invalid"}',now());
    update potok_private_admin.settings_v1 set presence_enabled=true;
  `);
  await role('authenticated',person);
  await rpc('presence');
  await rpc('presence');
  await role('authenticated',admin);
  const visible = await rpc('overview');
  assert.equal(visible.online,1);
  assert.equal(visible.deletions,1);
  assert.ok(!JSON.stringify(visible).includes('private@example.invalid'));
  for (const f of ['online','offline','inactive']) {
    const accounts = await rpc('accounts','$1,0',[f]);
    assert.equal(accounts.items.length,1);
    assert.deepEqual(Object.keys(accounts.items[0]).sort(),['code','lastSignInDay','online']);
  }
  const queue = await rpc('offers',"'pending',0");
  assert.equal(queue.items.length,8);
  assert.equal(queue.items.find(i=>i.issue==='duplicate_catalog').conflict.name,'Печенье');
  assert.deepEqual(queue.items.map(x=>x.issue).sort(),[null,null,'check_barcode','check_basis','check_nutrition','duplicate_catalog','duplicate_queue','duplicate_queue'].sort());
  assert.deepEqual(await rpc('review',"$1,'accepted'",[queue.items.map(i=>i.key)]),{changed:2,skipped:6});
  assert.deepEqual(await rpc('review',"$1,'accepted'",[queue.items.map(i=>i.key)]),{changed:0,skipped:8});
  const duplicate = queue.items.find(i=>i.product.name==='Тест Чай');
  assert.deepEqual(await rpc('review',"$1,'rejected'",[[duplicate.key]]),{changed:1,skipped:0});
  assert.equal((await rpc('offers',"'rejected',0")).items.length,1);
  const remaining = await rpc('offers',"'pending',0");
  assert.equal(remaining.items.find(i=>i.product.name==='Тест чай').issue,null);
  await db.exec(`reset role;
    update potok_private_admin.presence_v1 set seen_at=now()-interval '6 minutes';
  `);
  assert.equal(Number((await sql('select potok_private_admin.prune_presence_v1() as removed'))[0].removed),1);
  assert.equal((await sql('select count(*)::int as c from public.foods'))[0].c,2);

  const label = { name:'Тест мюсли', brand:'Тестовая марка', barcode:'4606224128122',
    basis:'grams',calories:348,protein:7,fat:8,carbs:62 };
  // Production identity: an owner already has this exact name, brand and GTIN.
  await sql(`insert into public.foods(name,brand,barcode,source,created_by_user_id,normalized_name,normalized_brand,calories)
    values ($1,$2,$3,'user',$4,public.normalize_food_text($1),public.normalize_food_text($2),$5)`,
    [label.name,label.brand,label.barcode,person,371]);
  await db.exec(await readFile(new URL('20261218_admin_catalog_publication_v1.sql', drafts), 'utf8'));
  const published = () => sql(`select id,name,barcode,source,created_by_user_id,calories,protein,fat,carbs,unit,verified,
      canonical_food_id from public.foods where barcode=$1`,[label.barcode]);

  await role('anon');
  await assert.rejects(rpc('publish_offers',"$1",[['a'.repeat(32)]]), e => e.code === '42501');
  await role('authenticated',person);
  assert.equal((await published()).length,1);
  await sql('select public.submit_catalog_product_offer_v1($1)',[JSON.stringify(label)]);
  await assert.rejects(rpc('publish_offers',"$1",[['a'.repeat(32)]]), e => e.code === '42501');
  await role('authenticated',other);
  assert.equal((await published()).length,0);
  await role('authenticated',admin);
  const oldAccepted = (await rpc('offers',"'accepted',0")).items;
  assert.ok(oldAccepted.length>0 && oldAccepted.every(i=>i.published===false));
  const pending = (await rpc('offers',"'pending',0")).items;
  const candidate = pending.find(i=>i.product.barcode===label.barcode);
  assert.equal(candidate.issue,null);
  assert.deepEqual(await rpc('publish_offers',"$1",[[candidate.key,candidate.key,...oldAccepted.map(i=>i.key)]]),{
    changed:1,skipped:oldAccepted.length,
  });
  const marked = (await rpc('offers',"'accepted',0")).items.find(i=>i.key===candidate.key);
  assert.equal(marked.published,true);
  assert.deepEqual(await rpc('publish_offers',"$1",[[candidate.key]]),{changed:0,skipped:1});

  await role('authenticated',other);
  const [shared,...duplicates] = await published();
  assert.equal(duplicates.length,0);
  assert.equal(shared.source,'brand');
  assert.equal(shared.created_by_user_id,null);
  assert.equal(shared.canonical_food_id,shared.id);
  assert.equal(shared.unit,'g');
  assert.equal(shared.verified,true);
  for (const k of ['calories','protein','fat','carbs']) assert.equal(Number(shared[k]),label[k],k);

  await role('authenticated',person);
  assert.deepEqual((await published()).map(p=>Number(p.calories)).sort(),[348,371]);
  await sql('select public.submit_catalog_product_offer_v1($1)',[JSON.stringify({...label,name:'Тест новые мюсли',barcode:'04606224128122',calories:400})]);
  await sql('select public.submit_catalog_product_offer_v1($1)',[JSON.stringify({...label,name:'Тест нулевое',barcode:null,calories:0,protein:0,fat:0,carbs:0})]);
  await role('authenticated',admin);
  const latest = (await rpc('offers',"'pending',0")).items;
  for (const [name,issue] of [['Тест новые мюсли','duplicate_queue'],['Тест нулевое','check_nutrition'],['Тест жидкость','check_basis']]) {
    const item = latest.find(i=>i.product.name===name);
    assert.equal(item.issue,issue);
    assert.deepEqual(await rpc('publish_offers',"$1",[[item.key]]),{changed:0,skipped:1});
  }
  await role('authenticated',other);
  assert.equal(Number((await published())[0].calories),348);
  // The runner validates the actual pruning command; scheduler integration is
  // separate, because pg_cron background workers are unavailable in PGlite.
  await db.exec(`reset role;
    create schema cron;
    create table cron.job_fixture(name text, schedule text, command text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.job_fixture values($1,$2,$3) returning 1::bigint
    $$;`);
  await db.exec(await readFile(new URL('20261218_admin_catalog_hardening_v1.sql', drafts), 'utf8'));
  const submit = p => sql('select public.submit_catalog_product_offer_v1($1)',[JSON.stringify(p)]);
  const correct = (k,p) => rpc('correct_offer','$1,$2',[k,JSON.stringify(p)]);
  const outlier = offer('Тест завышенное',{calories:360,protein:3,fat:4,carbs:18});
  const valid = offer('Тест согласованное');
  await role('authenticated',person);
  await submit(outlier);
  await submit(valid);
  await assert.rejects(correct('a'.repeat(32),valid), e=>e.code==='42501');
  await assert.rejects(sql('select * from potok_private_catalog_intake.daily_quota_v1'), e=>e.code==='42501');
  await role('authenticated',admin);
  const review = (await rpc('offers',"'pending',0")).items;
  const item = review.find(x=>x.product.name===outlier.name);
  assert.equal(item.issue,'check_nutrition');
  assert.equal(review.find(x=>x.product.name===valid.name).issue,null);
  assert.deepEqual(await rpc('publish_offers','$1',[[item.key]]),{changed:0,skipped:1});
  await assert.rejects(correct(item.key,{...valid,owner:person}), e=>e.code==='22023');
  await assert.rejects(correct(item.key,valid), e=>e.code==='23505');
  const corrected = {...outlier,calories:120};
  const replaced = await correct(item.key,corrected);
  assert.ok(replaced.changed && replaced.key!==item.key);
  await assert.rejects(correct(item.key,corrected), e=>e.code==='P0002');
  assert.deepEqual(await correct(replaced.key,corrected),{key:replaced.key,changed:false});
  assert.equal((await rpc('offers',"'pending',0")).items.find(x=>x.key===replaced.key).issue,null);
  assert.deepEqual(await rpc('publish_offers','$1',[[replaced.key]]),{changed:1,skipped:0});
  await assert.rejects(correct(replaced.key,corrected), e=>e.code==='P0002');

  await role('authenticated',person);
  for (let n=0;n<18;n++) await submit(valid);
  await assert.rejects(submit(offer('Лишняя заявка')),e=>e.code==='P0001');
  await role('authenticated',other);
  await submit(offer('Другой пользователь'));
  await db.exec('reset role');
  assert.deepEqual((await sql('select used from potok_private_catalog_intake.daily_quota_v1 order by used')).map(r=>r.used),[1,20]);
  await db.exec("insert into potok_private_catalog_intake.daily_quota_v1 values((now() at time zone 'UTC')::date-1,'expired',1)");
  const [job]=await sql('select * from cron.job_fixture');
  assert.equal(job.schedule,'*/15 * * * *');
  await db.exec(job.command);
  assert.equal((await sql("select count(*)::int as c from potok_private_catalog_intake.daily_quota_v1 where token='expired'"))[0].c,0);

  await db.exec(`
    alter table public.food_diary_entries add column canonical_food_id uuid references public.foods(id),
      add column product_name text, add column calories numeric;
    alter table public.food_diary_entries enable row level security;
    grant select on public.food_diary_entries to authenticated;
    create policy diary_owner_read on public.food_diary_entries for select to authenticated using (user_id=auth.uid());
    grant update,insert,delete on public.foods to authenticated;
    create policy fixture_legacy_food_insert on public.foods for insert to authenticated with check (true);
    create policy fixture_legacy_food_update on public.foods for update to authenticated using (true) with check (true);
    grant select on public.foods to anon;
    create policy fixture_public_food_read on public.foods for select to anon using (source in ('core','brand'));
  `);
  await db.exec(await readFile(new URL('20261218_admin_catalog_hide_audit_v1.sql', drafts), 'utf8'));
  const currentLabel = offer('Тест скрываемое',{barcode:'4606224128139'});
  const rejectedLabel = offer('Тест отклоняемое');
  await role('authenticated',admin);
  assert.deepEqual((await rpc('audit','0')).items,[]); // no history invented
  await submit(currentLabel);
  await submit(rejectedLabel);
  let rows = (await rpc('offers',"'pending',0")).items;
  const toReject=rows.find(i=>i.product.name===rejectedLabel.name);
  const toHide=rows.find(i=>i.product.name===currentLabel.name);
  const patched=await correct(toHide.key,{...currentLabel,calories:122});
  await rpc('review',"$1,'rejected'",[[toReject.key]]);
  await rpc('publish_offers','$1',[[patched.key]]);
  const [live] = await sql("select id,verified,calories from public.foods where barcode=$1",[currentLabel.barcode]);
  await db.exec('reset role');
  await sql('insert into public.food_diary_entries(user_id,created_at,canonical_food_id,product_name,calories) values($1,now(),$2,$3,184)',
    [person,live.id,currentLabel.name]);
  const history=()=>sql("select canonical_food_id,product_name,calories from public.food_diary_entries where canonical_food_id=$1",[live.id]);
  await role('authenticated',person);
  const original=await history();
  assert.equal(original.length,1);
  assert.equal(Number(original[0].calories),184);
  await assert.rejects(rpc('hide_offer','$1',[patched.key]),e=>e.code==='42501');
  await assert.rejects(rpc('audit','0'),e=>e.code==='42501');
  await assert.rejects(sql('select * from potok_private_admin.catalog_audit_v1'),e=>e.code==='42501');
  await assert.rejects(sql('update public.foods set catalog_hidden_at=now() where id=$1',[live.id]),e=>e.code==='42501');
  await role('authenticated',admin);
  await assert.rejects(rpc('hide_offer','$1',[toReject.key]),e=>e.code==='P0002');
  assert.deepEqual(await rpc('hide_offer','$1',[patched.key]),{changed:true});
  assert.deepEqual(await rpc('hide_offer','$1',[patched.key]),{changed:false});
  assert.equal((await rpc('offers',"'accepted',0")).items.find(i=>i.key===patched.key).hidden,true);
  const audit=(await rpc('audit','0')).items;
  assert.deepEqual(audit.map(i=>i.action),['hidden','published','rejected','corrected']);
  assert.ok(audit.every(i=>i.isCurrentActor && i.actorCode.includes('…') && !JSON.stringify(i).includes(admin)));
  assert.equal(audit[0].productName,currentLabel.name);
  await submit({...currentLabel,name:'Тест новый вариант скрытого',barcode:'04606224128139'});
  rows=(await rpc('offers',"'pending',0")).items;
  assert.equal(rows.find(i=>i.product.name==='Тест новый вариант скрытого').issue,'duplicate_queue');

  await role('authenticated',person);
  assert.deepEqual(await history(),original);
  assert.deepEqual(await sql('select id from public.foods where id=$1',[live.id]),[]);
  await role('anon');
  assert.deepEqual(await sql('select id from public.foods where id=$1',[live.id]),[]);
  await db.exec('reset role');
  const [hidden]=await sql('select id,verified,calories,catalog_hidden_at from public.foods where id=$1',[live.id]);
  assert.ok(hidden.catalog_hidden_at);
  assert.deepEqual({id:hidden.id,verified:hidden.verified,calories:hidden.calories},live);

});
