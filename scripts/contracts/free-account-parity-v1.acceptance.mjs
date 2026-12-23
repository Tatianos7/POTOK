/** Disposable, production-shaped Free rollout, no hosted connection and no fake gate. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { day, firstIngredient, makeRecipeCaptureFixture, owner, prepareRecipeCaptureOwner } from './recipe-analyzer-capture-v1.acceptance.mjs';
import { fixtureId, installMixedMealRecipeFixture, mixedMealRecipeRpc } from './mixed-meal-recipe-v1.acceptance.mjs';

const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const db=await makeRecipeCaptureFixture(PGlite,{hostedRecompute:true,productionNative:true});
const other='00000000-9000-4000-8000-100000000002';
const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
const rpc=async (sql,params=[]) => (await db.query('select '+sql+' as data',params)).rows[0].data;
const gate=()=>rpc('public.native_manual_diary_web_pilot_access_v1()');
const become=async who=>{await db.exec('reset role');await prepareRecipeCaptureOwner(db,who)};
const byDay=()=>rpc('public.read_native_manual_food_diary_day_v1($1::date)',[day]);
const vals={calories:'75.5',protein:'2',fat:'3',carbs:'4',fiber:null};
const save=(n,name,basis='PER_100_ML',unit='ml',amount='200')=>rpc(
  "public.save_native_manual_food_diary_v1($1::uuid,$2::uuid,$3::date,'lunch',$4::text,$5::text,$6::text,$7::text,$8::jsonb,null,'UTC')",
  [fixtureId(n),fixtureId(n+1),day,name,basis,unit,amount,JSON.stringify(vals)]);
const mutate=(entry,oldQty,newQty)=>rpc('public.mutate_native_manual_food_diary_v1($1::date,$2::uuid,$3::text,$4::text)',[day,entry,oldQty,newQty]);
const capture=(n,ids)=>mixedMealRecipeRpc(db,{p_attempt_id:fixtureId(n),p_name:'Смешанный обед',p_day:day,p_meal_type:'lunch',
  p_gram_ids:[],p_gram_amounts:[],p_native_ids:ids,p_native_amounts:['200','0.5']});
const copy=(id)=>rpc("public.copy_free_diary_forward_meal_v1($1::date,'lunch',array[$2::date],'dinner',array[$3::text],'UTC')",[day,tomorrow,'n:'+id]);
try{
  await installMixedMealRecipeFixture(db);
  for(const user of [owner,other]){
    await become(user);assert.equal(await gate(),false);
    await assert.rejects(save(700,'No pilot'),{code:'42501'});
    await assert.rejects(db.exec('update potok_native_manual_v1.free_rollout set enabled=true'),{code:'42501'});
  }
  await db.exec('reset role; update potok_native_manual_v1.free_rollout set enabled=true');
  assert.equal((await db.query('select count(*)::int as n from potok_native_manual_v1.web_pilot')).rows[0].n,0);
  for(const [user,n] of [[owner,710],[other,730]]){
    await become(user);assert.equal(await gate(),true);
    assert.deepEqual(await byDay(),[]);
    const drink=await save(n,'Напиток '+n), bar=await save(n+2,'Порция '+n,'PER_PORTION','portion','0.5');
    assert.equal(drink.totals.calories,'151.000');
    assert.equal(bar.totals.calories,'37.750');
    assert.deepEqual(await save(n,'Напиток '+n),drink);
    const recipe=await capture(n+4,[drink.id,bar.id]);assert.equal(recipe.user_id,user);
    assert.equal(recipe.total_calories,188.75);
    assert.deepEqual(await capture(n+4,[drink.id,bar.id]),recipe);
    assert.equal(await copy(drink.id),1);assert.equal(await copy(drink.id),0);
    const updated=await mutate(drink.id,'200','150');assert.equal(updated.totals.calories,'113.250');
    const label=await rpc('public.reuse_native_manual_food_label_v1($1::uuid,$2::uuid,$3::date,$4::text,$5::text,$6::text)',[drink.food_id,fixtureId(n+5),day,'snack','100','UTC']);
    assert.equal(label.entry_id,fixtureId(n+5));
    assert.equal(label.replayed,false);
    const rows=await byDay();assert.equal(rows.length,3);
    assert.equal(rows.find(r=>r.id===label.entry_id).totals.calories,'75.500');
    assert.equal(rows.every(r=>r.name.endsWith(String(n))),true);
    assert.equal((await db.query('select count(*)::int as n from public.recipes')).rows[0].n,1);
    await assert.rejects(db.exec('select * from potok_native_manual_v1.entries'),{code:'42501'});
    await assert.rejects(db.exec('select * from potok_native_manual_v1.labels'),{code:'42501'});
  }
  await become(other);
  await assert.rejects(mutate(fixtureId(711),'150','300'),{code:'P0002'});
  await assert.rejects(copy(fixtureId(711)),{code:'P0002'});
  await assert.rejects(capture(751,[fixtureId(711),fixtureId(713)]),{code:'40001'});
  await assert.rejects(rpc('public.reuse_native_manual_food_label_v1($1::uuid,$2::uuid,$3::date,$4::text,$5::text,$6::text)',[fixtureId(710),fixtureId(750),day,'snack','100','UTC']),{code:'P0002'});
  await db.exec('reset role; set role anon;');
  await assert.rejects(gate(),{code:'42501'});
  await assert.rejects(save(760,'Anonymous'),{code:'42501'});
  await db.exec("reset role; set role authenticated; set request.jwt.claim.sub='';");
  assert.equal(await gate(),false);await assert.rejects(save(760,'Null owner'),{code:'42501'});
  await db.exec('reset role; update potok_native_manual_v1.free_rollout set enabled=false');
  for(const [user,n] of [[owner,710],[other,730]]){
    await become(user);assert.equal(await gate(),false);
    assert.equal((await byDay()).length,3); // rollback does not erase existing history
    await assert.rejects(save(n+20,'Rollout paused'),{code:'42501'});
    await assert.rejects(mutate(fixtureId(n+1),'150','300'),{code:'42501'});
    await assert.rejects(capture(n+20,[fixtureId(n+1),fixtureId(n+3)]),{code:'42501'});
  }
  console.log('PASS production-shaped parity: 2 non-pilot owners, ml/portion, mixed recipe, label reuse, forward copy, retries, foreign/anonymous denial, pause preserves history.');
}finally{await db.close()}
