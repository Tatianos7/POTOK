/** Disposable PostgreSQL only. No configured database or network access. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { gramLedgerFixture } from './native-manual-food-diary-v1.fixture.mjs';

export const owner = '00000000-9000-4000-8000-100000000001';
const other = '00000000-9000-4000-8000-100000000002';
const foodId = '00000000-9000-4000-8000-100000000011';
const foreignFood = '00000000-9000-4000-8000-100000000012';
const midpoint = '00000000-9000-4000-8000-100000000013';
export const day = new Date(Date.now() - 86400000).toISOString().slice(0,10);
export const targetDay = new Date(Date.now() - 2*86400000).toISOString().slice(0,10);
const recipeFixture = `
alter table public.foods add column name text, add column calories numeric, add column protein numeric,
  add column fat numeric, add column carbs numeric, add column fiber numeric;
create table public.recipes(
  id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users,
  name text not null, ingredients jsonb not null, total_calories numeric(10,2) not null default 0,
  protein numeric(10,2) not null default 0,fat numeric(10,2) not null default 0,carbs numeric(10,2) not null default 0,
  fiber numeric(10,2),updated_at timestamptz not null default now(),created_at timestamptz not null default now()
);
alter table public.recipes enable row level security;
create policy recipes_read_fixture on public.recipes for select to authenticated using(auth.uid()=user_id);
grant select on public.recipes to authenticated;
insert into public.foods values
  ('${foodId}','${foodId}','core',null,'Тестовое яблоко',75.5,2,3,4,0.5),
  ('${foreignFood}','${foreignFood}','user','${other}','Чужой продукт',75.5,2,3,4,0.5),
  ('${midpoint}','${midpoint}','core',null,'Граница округления',0.5,0,0,0,null);
`;
export async function makeRecipeCaptureFixture(PGlite, { hostedRecompute = false, productionNative = false } = {}) {
  const db = await PGlite.create();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    insert into auth.users values ('${owner}'),('${other}');`);
  await db.exec(gramLedgerFixture);
  await db.exec(recipeFixture);
  for (const migration of [
    'migrations/20260304_recipe_ingredients_and_recompute.sql',
    'migrations/20260311_recipe_ingredients_recompute_trigger.sql',
    ...(productionNative ? [
      'migration_drafts/20261204_native_diary_reader_only_v1.sql',
      'migration_drafts/20261204_native_diary_web_pilot_v1.sql',
      'migration_drafts/20261206_native_diary_free_rollout_v1.sql',
      'migration_drafts/20261207_native_manual_food_label_reuse_v1.sql',
    ] : [
      'migration_drafts/20261203_native_manual_food_diary_v1.sql',
      'migration_drafts/20261204_native_manual_diary_progress_v1.sql',
      'migration_drafts/20261204_native_manual_food_diary_copy_v1.sql',
      'migration_drafts/20261204_mixed_food_diary_copy_v1.sql',
    ]),
    'migration_drafts/20261204_recipe_analyzer_capture_v1.sql',
    'migration_drafts/20261204_recipe_analyzer_capture_graph_compat_v1.sql',
    'migration_drafts/20261204_free_diary_forward_copy_v1.sql',
  ]) await db.exec(await readFile(new URL('../../supabase/' + migration,import.meta.url), 'utf8'));
  if (hostedRecompute) {
    // Deployment drift: the March bootstrap in this repository requires fiber.
    // The deployed recompute contract consumes KБЖУ and not optional fiber.
    // Model its observable result here; this is fixture-only SQL.
    await db.exec(`alter table public.recipes alter column fiber set default 0,
      alter column fiber set not null;
      create or replace function public.recompute_recipe_totals(recipe_id uuid)
      returns void language plpgsql security invoker as $$
      begin
        update public.recipes r set (total_calories,protein,fat,carbs) = (
          select coalesce(sum(f.calories * i.amount_g / 100),0),
            coalesce(sum(f.protein * i.amount_g / 100),0),
            coalesce(sum(f.fat * i.amount_g / 100),0),
            coalesce(sum(f.carbs * i.amount_g / 100),0)
          from public.recipe_ingredients i join public.foods f on f.id=i.food_id
          where i.recipe_id=r.id
        ) where r.id=recompute_recipe_totals.recipe_id and r.user_id=auth.uid();
      end $$;`);
  }
  return db;
}
export async function installRecipePilotFixture(db) {
  await db.exec(`create function potok_native_manual_v1.web_pilot_access_v1() returns boolean
    language sql stable set search_path='' as
    $$ select coalesce(auth.uid()::text = pg_catalog.current_setting('potok_test.pilot', true),false) $$;`);
}
export async function runRecipeCapture(db, args) {
  return (await db.query('select public.save_recipe_analyzer_capture_v1($1::uuid,$2::text,$3::text,$4::jsonb,$5::date,$6::text,$7::numeric,$8::text) as data',
    [args.p_attempt_id,args.p_mode,args.p_name,JSON.stringify(args.p_ingredients),
     args.p_day,args.p_meal_type,args.p_weight_g,args.p_time_zone])).rows[0].data;
}
export async function prepareRecipeCaptureOwner(db, userId=owner) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}'`);
}
export const firstIngredient = {
  canonical_food_id:foodId,name:'Тестовое яблоко',grams:100,quantity:100,unit:'г',
  calories:75.5,proteins:2,fats:3,carbs:4,
};
async function run(PGlite) {
  const db = await makeRecipeCaptureFixture(PGlite);
  try {
    await db.exec("alter table public.food_diary_entries add constraint fixture_reject_diary check(product_name <> 'Reject after graph')");
    const request = {
      p_attempt_id:'00000000-9000-4000-8000-100000000100',
      p_mode:'both',p_name:'Рецепт QA',p_day:day,p_meal_type:'lunch',p_weight_g:150,p_time_zone:'UTC',
      p_ingredients:[firstIngredient],
    };
    await db.exec('set role anon');
    await assert.rejects(runRecipeCapture(db, request), {code:'42501'});
    await db.exec('reset role');
    await prepareRecipeCaptureOwner(db);
    const changed = (overrides) => ({...request, ...overrides, p_attempt_id:overrides.p_attempt_id ?? crypto.randomUUID()});
    await assert.rejects(runRecipeCapture(db, changed({p_name:'Reject after graph'})), {code:'23514'});
    assert.equal((await db.query("select count(*)::int as n from public.recipes")).rows[0].n,0);
    await assert.rejects(runRecipeCapture(db, changed({
      p_ingredients:[{...firstIngredient,canonical_food_id:foreignFood}],
    })),{code:'22023'});
    await assert.rejects(runRecipeCapture(db, changed({p_ingredients:[{...firstIngredient,calories:75.51}]})),{code:'40001'});
    const saved = await runRecipeCapture(db, request);
    assert.deepEqual(await runRecipeCapture(db, request),saved);
    assert.ok(saved.recipe_id && saved.entry_id);
    assert.equal((await db.query('select count(*)::int as n from public.recipes')).rows[0].n,1);
    assert.equal((await db.query('select count(*)::int as n from public.recipe_ingredients')).rows[0].n,1);
    assert.equal((await db.query('select calories from public.food_diary_entries where id=$1',[saved.entry_id])).rows[0].calories,'113.25');
    await assert.rejects(runRecipeCapture(db,{...request,p_weight_g:140}),{code:'23505'});
    await assert.rejects(db.exec('select * from potok_recipe_capture_v1.diary_entries'),{code:'42501'});
    await db.exec('reset role');
    const old = '00000000-9000-4000-8000-100000000199';
    await db.query("insert into public.food_diary_entries(id,user_id,date,meal_type,product_name,weight) values($1,$2,$3,'lunch','Old unverified recipe',150)",[old,owner,day]);
    await prepareRecipeCaptureOwner(db);
    const nativeId='00000000-9000-4000-8000-100000000101';
    await db.query("select public.save_native_manual_food_diary_v1($1,$2,$3,'lunch','Лимонад','PER_100_ML','ml','200',$4::jsonb)",
      ['00000000-9000-4000-8000-100000000102',nativeId,day,JSON.stringify({calories:'75.5',protein:'2',fat:'3',carbs:'4',fiber:null})]);
    const copy = async (id, amount = '200') => (await db.query(
      "select public.copy_mixed_food_diary_v1($1,'lunch',$2,'dinner',$3::uuid[],array['150'],$4::uuid[],$5::text[]) as n",
      [day,targetDay,[id],[nativeId],[amount]])).rows[0].n;
    await assert.rejects(copy(old),{code:'PM002'});
    await assert.rejects(copy(saved.entry_id,'199'),{code:'P0002'});
    assert.equal((await db.query("select count(*)::int as n from public.food_diary_entries where date=$1",[targetDay])).rows[0].n,0);
    assert.equal(await copy(saved.entry_id),2);
    assert.equal(await copy(saved.entry_id),2);
    assert.equal((await db.query("select sum(calories)::text as c,count(*)::int as n from public.food_diary_entries where date=$1",[targetDay])).rows[0].c,'113.25');
    const nativeCopy=(await db.query("select public.read_native_manual_food_diary_day_v1($1) as rows",[targetDay])).rows[0].rows;
    assert.equal(nativeCopy.length,1);
    assert.equal(nativeCopy[0].totals.calories,'151.000');
    const half=await runRecipeCapture(db,changed({p_mode:'diary',p_weight_g:1,p_name:'Midpoint',
      p_ingredients:[{...firstIngredient,canonical_food_id:midpoint,grams:3,quantity:3,calories:0.015,proteins:0,fats:0,carbs:0}]}));
    assert.equal(half.recipe_id,null);
    assert.deepEqual((await db.query("select calories,fiber from public.food_diary_entries where id=$1",[half.entry_id])).rows[0],{calories:'0.01',fiber:null});
    const recipeOnly=await runRecipeCapture(db,changed({p_mode:'recipe',p_day:null,p_meal_type:null,p_weight_g:null,p_name:'Recipe only',
      p_ingredients:[{...firstIngredient,display_amount:'100,0',display_unit:'г'}]}));
    assert.equal(recipeOnly.entry_id,null);
    const storedIngredient = (await db.query('select ingredients->0 as ingredient from public.recipes where id=$1', [recipeOnly.recipe_id])).rows[0].ingredient;
    assert.equal(storedIngredient.display_amount,'100,0');
    assert.equal(storedIngredient.display_unit,'г');
    assert.equal(storedIngredient.grams,100);
    await db.exec('reset role');
    await installRecipePilotFixture(db);
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(copy(saved.entry_id),{code:'42501'});
    await assert.rejects(db.query(
      "select public.copy_mixed_food_diary_v1($1,'lunch',$2,'lunch',$3::uuid[],array['150'],array[]::uuid[],array[]::text[],'UTC')",
      [day,targetDay,[saved.entry_id]]),{code:'42501'});
    const simple = await runRecipeCapture(db, changed({p_mode:'diary',p_meal_type:'snack',p_name:'Recipe to copy without a drink'}));
    assert.equal((await db.query(
      "select public.copy_mixed_food_diary_v1($1,'snack',$2,'lunch',$3::uuid[],array['150'],array[]::uuid[],array[]::text[],'UTC') as n",
      [day,targetDay,[simple.entry_id]])).rows[0].n,1);
    // The pilot still copies recipes and native units together.
    await db.query("select set_config('potok_test.pilot',$1,false)",[owner]);
    assert.equal(await copy(saved.entry_id),2);
    const futureDay=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
    const copiedFuture=(await db.query(
      "select public.copy_free_diary_forward_meal_v1($1,'lunch',$2::date[],'lunch',$3::text[],'UTC') as n",
      [day,[futureDay],['g:'+saved.entry_id,'n:'+nativeId]])).rows[0].n;
    assert.equal(copiedFuture,2);
    const planned=(await db.query("select public.read_free_diary_forward_day_v1($1) as rows",[futureDay])).rows[0].rows;
    assert.deepEqual(planned.map(row=>[row.amount,row.unit,row.calories]),[[150,'г',113.25],[200,'мл',151]]);
    assert.equal((await db.query("select count(*)::int as n from public.food_diary_entries where date=$1",[futureDay])).rows[0].n,0);
    assert.deepEqual((await db.query("select public.read_native_manual_food_diary_day_v1($1) as rows",[futureDay])).rows[0].rows,[]);

    await db.exec('reset role');
    // Simulate older editing behavior without regenerating the proof: never copy stale values.
    await db.query("update public.food_diary_entries set calories=999 where id=$1",[saved.entry_id]);
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(copy(saved.entry_id),{code:'PM002'});
    await db.exec('reset role');
    await db.query("delete from public.food_diary_entries where id=$1",[saved.entry_id]);
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(runRecipeCapture(db,request),{code:'P0002'});
    await prepareRecipeCaptureOwner(db,other);
    await assert.rejects(copy(saved.entry_id),{code:'42501'});
    await db.query("select set_config('potok_test.pilot',$1,false)",[other]);
    await assert.rejects(copy(saved.entry_id),{code:'P0002'});
    console.log('PASS recipe capture: three modes; exact totals; rollback after graph; replay and tamper; mixed native/recipe and rollback; immutable scoped snapshot');
  } finally { await db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
  await run(PGlite);
}
