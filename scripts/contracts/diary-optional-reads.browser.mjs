import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const {default: runtime}=await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const root=new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4685');
assert.equal(root.hostname,'127.0.0.1');
const origin=root.origin;
const host='ozidryfvhkcbtpnulakq.supabase.co';
const owner='0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const day=new Date().toISOString().slice(0,10);

const check=async(mode)=>{
  const br=await chromium.launch({executablePath:await runtime.executablePath(),args:runtime.args});
  try {
  const pg=await br.newPage({viewport:{width:360,height:800},timezoneId:'UTC'});
  const faults=[];
  pg.on('pageerror', e=>faults.push(e.name));
  await pg.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  if(mode!=='signed-out') {
    await pg.addInitScript({content:`
    (${installGoalWeightFixture.toString()})(${JSON.stringify(host)});
    const regular=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      const req=new Request(input,init), u=new URL(req.url);
      const json=(data,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}}));
      if(u.hostname!==${JSON.stringify(host)})return regular(input,init);
      const mode=${JSON.stringify(mode)};
      const endpoint=u.pathname.split('/').pop();
      if(endpoint==='food_diary_entries'&&mode==='diary-rejected')return json({message:'fixture unavailable'},503);
      if(endpoint==='food_diary_entries')return json([{id:'b4ef3017-ef14-49b0-8ca6-19cbbe106520',user_id:${JSON.stringify(owner)},date:${JSON.stringify(day)},meal_type:'lunch',canonical_food_id:null,product_name:'Яблоко QA',weight:100,calories:75,protein:2,fat:3,carbs:4,created_at:'2026-01-01T00:00:00Z'}]);
      if(endpoint==='meal_entry_notes'){
        if(mode==='notes-stall')return new Promise(()=>{});
        if(mode==='notes-rejected')return json({message:'fixture unavailable'},503);
        return json([]);
      }
      if(endpoint==='user_goals'&&mode==='goal-stall')return new Promise(()=>{});
      if(['read_native_manual_food_diary_day_v1','read_free_diary_forward_day_v1'].includes(endpoint))return json([]);
      return regular(input,init);
    };`});
  }
  await pg.goto(origin+'/nutrition?diag='+Date.now(),{waitUntil:'domcontentloaded'});
  const totals=pg.getByLabel('Итого за день');
  if(mode==='diary-rejected'){
    await pg.getByText('Полные итоги временно недоступны.',{exact:false}).waitFor({timeout:15000});
    assert.equal(await totals.count(),0);
  } else {
    await totals.getByText('75',{exact:false}).first().waitFor({timeout:10000});
    if (mode.startsWith('notes-')) {
      await pg.getByText(/Не удалось обновить заметки/).waitFor();
    }
    if (mode==='goal-stall') {
      await pg.getByText(/Не удалось обновить дневную норму/).waitFor();
      assert.equal(await pg.getByRole('heading',{name:'осталось',exact:false}).count(),0);
    }
    assert.equal(await pg.getByText('Полные итоги временно недоступны.',{exact:false}).count(),0);
  }
  assert.deepEqual(faults,[]);
  console.log('PASS diary load:',mode);
  } finally { await br.close(); }
};
for (const mode of (process.argv[2] ? [process.argv[2]] : ['normal','notes-stall','notes-rejected','goal-stall','diary-rejected'])) await check(mode);
