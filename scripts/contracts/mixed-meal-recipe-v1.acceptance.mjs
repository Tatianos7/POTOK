/** Disposable PostgreSQL only. No configured database or network access. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { day, firstIngredient, installRecipePilotFixture, makeRecipeCaptureFixture, owner, prepareRecipeCaptureOwner } from './recipe-analyzer-capture-v1.acceptance.mjs';
import { installPersonalRecipeFixture, personalRecipeRpc } from './personal-recipe-integrity-v1.acceptance.mjs';

export const fixtureId = (n) => '00000000-9000-4000-8000-' + String(n).padStart(12, '0');
export async function installMixedMealRecipeFixture(db) {
  await installPersonalRecipeFixture(db);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261207_mixed_meal_recipe_v1.sql', import.meta.url), 'utf8'));
}

export async function seedMixedMealRecipe(db, mealDay) {
  await db.query(
    `insert into public.food_diary_entries(id,user_id,date,meal_type,canonical_food_id,product_name,
      weight,calories,protein,fat,carbs,fiber,display_unit,display_amount)
     values ($1,$2,$3,'lunch',$4,'Яблоко',100,75.5,2,3,4,0.5,'г',100)`,
    [fixtureId(601),owner,mealDay,firstIngredient.canonical_food_id]);
  await prepareRecipeCaptureOwner(db);
  const items = [
    [fixtureId(603),fixtureId(602),'Тестовый напиток','PER_100_ML','ml','200',{calories:'75.5',protein:'2',fat:'3',carbs:'4',fiber:null}],
    [fixtureId(605),fixtureId(604),'Тестовый батончик','PER_PORTION','portion','0.5',{calories:'80',protein:'6',fat:'4',carbs:'10',fiber:'1'}],
  ];
  for (const [label,id,name,basis,unit,amount,values] of items) {
    await db.query(`select public.save_native_manual_food_diary_v1($1,$2,$3,'lunch',$4,$5,$6,$7,$8::jsonb)`,
      [label,id,mealDay,name,basis,unit,amount,JSON.stringify(values)]);
  }
}

export async function mixedMealRecipeRpc(db, args) {
  return (await db.query(`select public.save_mixed_meal_recipe_v1($1::uuid,$2::text,$3::date,$4::text,
    $5::uuid[],$6::numeric[],$7::uuid[],$8::numeric[]) as result`,
    [args.p_attempt_id,args.p_name,args.p_day,args.p_meal_type,
      args.p_gram_ids,args.p_gram_amounts,args.p_native_ids,args.p_native_amounts])).rows[0].result;
}

async function run(PGlite) {
  const db = await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true});
  try {
    await installMixedMealRecipeFixture(db);
    await seedMixedMealRecipe(db,day);
    await db.exec('reset role');
    await installRecipePilotFixture(db);
    const intent = {p_attempt_id:fixtureId(611),p_name:'Смешанный обед',p_day:day,p_meal_type:'lunch',
      p_gram_ids:[fixtureId(601)],p_gram_amounts:[100],
      p_native_ids:[fixtureId(602),fixtureId(604)],p_native_amounts:['200','0.5']};
    const save = (changes={}) => mixedMealRecipeRpc(db,{...intent,p_attempt_id:crypto.randomUUID(),...changes});
    await db.exec('set role anon');
    await assert.rejects(save(), {code:'42501'});
    await db.exec('reset role');
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(save(), {code:'42501'});
    await db.exec(`set potok_test.pilot='${owner}'`);
    await assert.rejects(save({p_gram_ids:[],p_gram_amounts:[]}), {code:'40001'});
    await assert.rejects(save({p_native_ids:[fixtureId(602),fixtureId(602)]}), {code:'40001'});
    await assert.rejects(save({p_native_amounts:['199','0.5']}), {code:'40001'});
    await assert.rejects(save({p_meal_type:'snack'}), {code:'40001'});
    const saved = await mixedMealRecipeRpc(db,intent);
    assert.deepEqual(await mixedMealRecipeRpc(db,intent),saved);
    assert.equal(saved.yield_g,null);
    assert.deepEqual([saved.total_calories,saved.protein,saved.fat,saved.carbs,saved.fiber],[266.5,9,11,17,1]);
    assert.deepEqual(saved.ingredients.map(r=>[r.name,r.quantity,r.unit,r.grams,r.calories]),[
      ['Яблоко',100,'г',100,75.5],['Тестовый напиток',200,'мл',null,151],['Тестовый батончик',0.5,'порц.',null,40]]);
    assert.equal((await db.query('select count(*)::int as n from public.recipe_ingredients where recipe_id=$1',[saved.id])).rows[0].n,0);
    await assert.rejects(mixedMealRecipeRpc(db,{...intent,p_name:'Другое название'}),{code:'23505'});
    await assert.rejects(db.exec('select * from potok_recipe_capture_v1.attempts'),{code:'42501'});
    const portion = {p_attempt_id:fixtureId(612),p_recipe_id:saved.id,p_expected_updated_at:saved.updated_at,
      p_day:day,p_meal_type:'snack',p_weight_g:100,p_time_zone:'UTC'};
    await assert.rejects(personalRecipeRpc(db,'add_saved_recipe_portion_v1',portion), {code:'22023'});
    const cooked = await personalRecipeRpc(db,'set_personal_recipe_yield_v1',
      {p_recipe_id:saved.id,p_expected_updated_at:saved.updated_at,p_yield_g:250});
    const diary = await personalRecipeRpc(db,'add_saved_recipe_portion_v1',{...portion,p_expected_updated_at:cooked.updated_at});
    assert.equal(diary.calories,106.6);
    await db.exec('reset role');
    await db.query('update potok_native_manual_v1.entries set deleted_at=now() where id=$1',[fixtureId(602)]);
    await prepareRecipeCaptureOwner(db);
    await assert.rejects(save(),{code:'40001'});
    assert.deepEqual((await mixedMealRecipeRpc(db,intent)).ingredients,saved.ingredients);
    const other=fixtureId(100000000002);
    await db.exec('reset role');
    await prepareRecipeCaptureOwner(db,other);
    await db.exec(`set potok_test.pilot='${other}'`);
    await assert.rejects(mixedMealRecipeRpc(db,intent), {code:'40001'});
    assert.equal((await db.query('select count(*)::int as n from public.recipes')).rows[0].n,0);
    console.log('PASS mixed meal SQL: owner, exact scope and quantities, all units, totals, retry, no graph, measured yield and history');
  } finally { await db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {PGlite}=await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
  await run(PGlite);
}
