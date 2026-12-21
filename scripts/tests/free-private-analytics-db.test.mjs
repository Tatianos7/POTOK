/** Isolated Postgres security contract. PGLITE_MODULE may point to a local installation. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const admin = '4aa00000-0000-4000-8000-000000000001';
const ordinary = '4aa00000-0000-4000-8000-000000000002';
const expired = '4aa00000-0000-4000-8000-000000000003';
const migration = await readFile(new URL('../../supabase/migration_drafts/20261221_free_private_analytics_v1.sql', import.meta.url), 'utf8');

for (const legacy of [false, true]) {
  test('private analytics: ' + (legacy ? 'legacy telemetry frozen, historical rows preserved' : 'clean installation'), async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const sql = async (q,args) => (await db.query(q,args)).rows;
    const setRole = async (name, uid='') => {
      await db.exec('reset role');
      await sql("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
      await db.exec('set role '+name);
    };
    await db.exec(`
      create role authenticated; create role anon;
      create schema auth; grant usage on schema auth to authenticated,anon;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create function public.has_verified_entitlement_v1(text) returns boolean language sql stable security definer as $$
        select auth.uid()='${admin}' and $1='admin'
      $$;
      create table public.user_profiles(user_id uuid,is_admin boolean);
      insert into public.user_profiles values ('${admin}',true),('${expired}',true),('${ordinary}',false);
    `);
    if (legacy) {
      // Staging's already-installed counter must not be reset by this migration.
      await db.exec(`
        create schema potok_private_search_metrics;
        create table potok_private_search_metrics.food_search_daily_v1 (
          day date not null, channel text not null, found bigint not null, missed bigint not null, primary key(day,channel));
        insert into potok_private_search_metrics.food_search_daily_v1 values ((now() at time zone 'UTC')::date,'text',3,2);
        create table public.food_search_events (
          id uuid primary key default gen_random_uuid(), query text, normalized_query text,
          user_id uuid, context text, event_type text, result_count int,
          candidate_canonical_food_ids uuid[], created_at timestamptz, metadata jsonb);
        create table public.analytics_events (id uuid primary key default gen_random_uuid(), user_id uuid, event_name text, metadata jsonb);
        grant all on public.food_search_events,public.analytics_events to authenticated,anon;
        grant insert(query) on public.food_search_events to authenticated;
        alter table public.food_search_events enable row level security;
        create policy raw_allow on public.food_search_events for all to authenticated using (true) with check (true);
        insert into public.food_search_events(query,normalized_query,user_id,event_type,context)
          values ('old search','old search','${ordinary}','not_found','diary');
        insert into public.analytics_events(user_id,event_name,metadata)
          values ('${ordinary}','add_food','{"synthetic_private_data":"keep unchanged"}');
      `);
    }
    await db.exec(migration);
    await db.exec(migration); // idempotent application
    await setRole('anon');
    await assert.rejects(sql("select public.record_food_search_metric_v1('text',true)"), {code:'42501'});
    await assert.rejects(sql("select public.record_product_usage_metric_v1('add_food')"), {code:'42501'});
    await assert.rejects(sql("select public.admin_aggregate_usage_metrics_v1()"), {code:'42501'});
    await setRole('authenticated',ordinary);
    await sql("select public.record_food_search_metric_v1('text',true)");
    await sql("select public.record_food_search_metric_v1('text',false)");
    await sql("select public.record_food_search_metric_v1('barcode',true)");
    await sql("select public.record_food_search_metric_v1('barcode',false)");
    for (const event of ['add_food','save_recipe','create_habit','complete_habit']) {
      await sql('select public.record_product_usage_metric_v1($1)',[event]);
    }
    await assert.rejects(sql("select public.record_food_search_metric_v1('private query',true)"), {code:'22023'});
    await assert.rejects(sql("select public.record_food_search_metric_v1('text',null)"), {code:'22023'});
    await assert.rejects(sql("select public.record_product_usage_metric_v1('private meal name')"), {code:'22023'});
    await assert.rejects(sql("select public.admin_aggregate_usage_metrics_v1()"), {code:'42501'});
    await assert.rejects(sql("select * from potok_private_search_metrics.food_search_daily_v1"), {code:'42501'});
    await assert.rejects(sql("insert into potok_private_search_metrics.product_usage_daily_v1 values(current_date,'add_food',999)"), {code:'42501'});
    if (legacy) {
      await assert.rejects(sql("insert into public.food_search_events(query) values ('new private text')"), {code:'42501'});
      await assert.rejects(sql("insert into public.analytics_events(event_name,metadata) values ('add_food','{}')"), {code:'42501'});
      assert.deepEqual(await sql("select query from public.food_search_events"), []);
    }
    await setRole('authenticated',expired);
    await assert.rejects(sql("select public.admin_aggregate_usage_metrics_v1()"), {code:'42501'});
    if (legacy) assert.deepEqual(await sql("select query from public.food_search_events"), []);
    await setRole('authenticated',admin);
    const metrics=(await sql('select public.admin_aggregate_usage_metrics_v1() as result'))[0].result;
    assert.deepEqual(metrics,{
      textFound:legacy?4:1,textMissed:legacy?3:1,barcodeFound:1,barcodeMissed:1,
      usage:{addFood:1,saveRecipe:1,createHabit:1,completeHabit:1}
    });
    if (legacy) {
      assert.deepEqual(await sql("select query from public.food_search_events"), [{query:'old search'}]);
      await assert.rejects(sql("select user_id from public.food_search_events"), {code:'42501'});
      await assert.rejects(sql("delete from public.food_search_events"), {code:'42501'});
      await assert.rejects(sql("insert into public.food_search_events(query) values ('new admin text')"), {code:'42501'});
    }
    await db.exec('reset role');
    const cols = (await sql("select column_name from information_schema.columns where table_schema='potok_private_search_metrics' order by column_name")).map(x=>x.column_name);
    assert.deepEqual(cols,['channel','day','day','event_count','event_name','found','missed']);
    if (legacy) {
      assert.equal((await sql("select count(*)::int as c from public.analytics_events"))[0].c,1);
      assert.equal((await sql("select count(*)::int as c from public.food_search_events"))[0].c,1);
    }
  });
}
