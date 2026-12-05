/** Disposable PostgreSQL contract; never reads or modifies a hosted database. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { firstIngredient, installRecipePilotFixture, makeRecipeCaptureFixture, owner, day, targetDay, prepareRecipeCaptureOwner } from './recipe-analyzer-capture-v1.acceptance.mjs';

export async function installPersonalRecipeFixture(db) {
  await db.exec(`grant usage on schema auth to authenticated;
    grant select on public.foods to authenticated;
    alter table public.recipes add column yield_g numeric(10,2);
    create policy recipes_update_fixture on public.recipes for update to authenticated
      using(auth.uid()=user_id) with check(auth.uid()=user_id);
    grant update on public.recipes to authenticated;`);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261205_personal_recipe_integrity_v1.sql', import.meta.url), 'utf8'));
}

export async function personalRecipeRpc(db, name, args) {
  const functions = {
    save_personal_recipe_v1: ['$1::uuid,$2::text,$3::jsonb', [args.p_attempt_id,args.p_name,JSON.stringify(args.p_ingredients)]],
    set_personal_recipe_yield_v1: ['$1::uuid,$2::timestamptz,$3::numeric', [args.p_recipe_id,args.p_expected_updated_at,args.p_yield_g]],
    add_saved_recipe_portion_v1: ['$1::uuid,$2::uuid,$3::timestamptz,$4::date,$5::text,$6::numeric,$7::text',
      [args.p_attempt_id,args.p_recipe_id,args.p_expected_updated_at,args.p_day,args.p_meal_type,args.p_weight_g,args.p_time_zone]],
  };
  if (!Object.hasOwn(functions, name)) throw new Error('Unrecognized fixture RPC');
  const [signature, params] = functions[name];
  return (await db.query('select public.' + name + '(' + signature + ') as result',params)).rows[0].result;
}

async function run(PGlite) {
  const db = await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true});
  try {
    await installPersonalRecipeFixture(db);
    await installRecipePilotFixture(db);
    await db.exec(`alter table public.recipe_ingredients add constraint reject_graph_fixture check (amount_g <> 601)`);
    const save = args => personalRecipeRpc(db,'save_personal_recipe_v1',args);
    const setYield = args => personalRecipeRpc(db,'set_personal_recipe_yield_v1',args);
    const add = args => personalRecipeRpc(db,'add_saved_recipe_portion_v1',args);
    const id = n => '00000000-9000-4000-8000-' + String(n).padStart(12,'0');
    const ingredient = { ...firstIngredient, grams:600, calories:900, proteins:60, fats:30, carbs:120,
      unit:'чашка', quantity:3, display_amount:'3', display_unit:'чашки' };
    const intent = { p_attempt_id:id(400), p_name:'Рецепт без потерь QA', p_ingredients:[ingredient] };
    await db.exec('set role anon');
    await assert.rejects(save(intent), {code:'42501'});
    await db.exec('reset role');
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(save({...intent,p_ingredients:[{...ingredient,grams:601}]}),{code:'23514'});
    assert.equal((await db.query('select count(*)::int as n from public.recipes')).rows[0].n,0);
    const saved = await save(intent);
    assert.deepEqual(await save(intent),saved);
    assert.equal(saved.total_calories,900);
    assert.equal(saved.ingredients[0].display_unit,'чашки');
    assert.equal((await db.query('select count(*)::int as n from public.recipe_ingredients')).rows[0].n,1);
    await assert.rejects(save({...intent,p_name:'Другое название'}),{code:'23505'});
    await assert.rejects(save({...intent,p_attempt_id:id(405),p_ingredients:[{...ingredient,canonical_food_id:id(100000000012)}]}),{code:'22023'});
    const portion = {p_attempt_id:id(401),p_recipe_id:saved.id,p_expected_updated_at:saved.updated_at,
      p_day:day,p_meal_type:'lunch',p_weight_g:150,p_time_zone:'UTC'};
    const raw = await add(portion);
    assert.equal(raw.calories,225);
    assert.equal(raw.weight,150);
    const yieldRequest = {p_recipe_id:saved.id,p_expected_updated_at:saved.updated_at,p_yield_g:450};
    const cooked = await setYield(yieldRequest);
    assert.equal(cooked.yield_g,450);
    assert.equal(cooked.total_calories,900);
    assert.deepEqual(cooked.ingredients,saved.ingredients);
    assert.deepEqual(await setYield(yieldRequest), cooked);
    await assert.rejects(setYield({...yieldRequest,p_yield_g:460}),{code:'40001'});
    assert.deepEqual(await add(portion),raw);
    await assert.rejects(add({...portion,p_attempt_id:id(402)}),{code:'40001'});
    const exact = await add({...portion,p_attempt_id:id(402),p_expected_updated_at:cooked.updated_at});
    assert.equal(exact.calories,300);
    assert.equal(exact.protein,20);
    const copied = (await db.query(`select public.copy_mixed_food_diary_v1($1,'lunch',$2,'lunch',array[$3]::uuid[],
      array['150']::text[],array[]::uuid[],array[]::text[],'UTC') as result`,[day,targetDay,exact.id])).rows[0].result;
    assert.equal(copied,1);
    assert.equal((await db.query('select calories from public.food_diary_entries where date=$1',[targetDay])).rows[0].calories,'300.00');
    assert.deepEqual(await add({...portion,p_attempt_id:id(402),p_expected_updated_at:cooked.updated_at}),exact);
    await assert.rejects(add({...portion,p_attempt_id:id(402),p_expected_updated_at:cooked.updated_at,p_weight_g:155}),{code:'23505'});
    await prepareRecipeCaptureOwner(db,id(100000000002));
    await assert.rejects(setYield(yieldRequest),{code:'P0002'});
    await assert.rejects(add({...portion,p_attempt_id:id(403)}),{code:'P0002'});
    await prepareRecipeCaptureOwner(db,owner);
    const reset = await setYield({...yieldRequest,p_expected_updated_at:cooked.updated_at,p_yield_g:null});
    assert.equal(reset.yield_g,null);
    assert.equal((await add({...portion,p_attempt_id:id(404),p_expected_updated_at:reset.updated_at})).calories,225);
    assert.equal((await db.query('select calories from public.food_diary_entries where id=$1',[exact.id])).rows[0].calories,'300.00');
    console.log('PASS personal recipes SQL: graph rollback, exact raw/cooked portions, retries, copy, isolation, history');
  } finally { await db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {PGlite}=await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
  await run(PGlite);
}
