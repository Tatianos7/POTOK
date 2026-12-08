import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const {default: runtime}=await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';

const root=new URL(process.env.POTOK_TEST_ORIGIN ?? 'http://127.0.0.1:4685');
assert.equal(root.hostname,'127.0.0.1');
const origin=root.origin;
const pages = process.env.POTOK_TEST_PAGES === 'true';
const host=pages ? 'dtsdnhbcwpbfrhcazqkb.supabase.co' : 'ozidryfvhkcbtpnulakq.supabase.co';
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
    window.__diaryGoalRecovered = false;
    if (${JSON.stringify(mode)} === 'goal-rejected') {
      localStorage.setItem('goal_' + ${JSON.stringify(owner)}, JSON.stringify({calories:'1900',proteins:'100',fats:'70',carbs:'250'}));
    }
    window.fetch=(input,init)=>{
      const req=new Request(input,init), u=new URL(req.url);
      const json=(data,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}}));
      if(u.hostname!==${JSON.stringify(host)})return regular(input,init);
      const mode=${JSON.stringify(mode)};
      const endpoint=u.pathname.split('/').pop();
      if(endpoint==='food_diary_entries'&&mode==='diary-rejected')return json({message:'fixture unavailable'},503);
      if(endpoint==='food_diary_entries')return json(u.searchParams.get('date') !== 'eq.' + ${JSON.stringify(day)} ? [] : [{id:'b4ef3017-ef14-49b0-8ca6-19cbbe106520',user_id:${JSON.stringify(owner)},date:${JSON.stringify(day)},meal_type:'lunch',canonical_food_id:null,product_name:'Яблоко QA',weight:100,calories:75,protein:2,fat:3,carbs:4,created_at:'2026-01-01T00:00:00Z'}]);
      if(endpoint==='meal_entry_notes'){
        if(mode==='notes-stall')return new Promise(()=>{});
        if(mode==='notes-rejected')return json({message:'fixture unavailable'},503);
        return json([]);
      }
      if(endpoint==='user_goals'){
        if(mode==='goal-stall')return new Promise(()=>{});
        if(mode==='goal-rejected'&&!window.__diaryGoalRecovered)return json({code:'XX000',message:'fixture unavailable'},503);
        if(mode==='goal-none')return json([]);
        if(mode==='goal-over')return json([{user_id:${JSON.stringify(owner)},calories:70,protein:1.75,fat:2.9,carbs:3.7}]);
      }
      if(['read_native_manual_food_diary_day_v1','read_free_diary_forward_day_v1'].includes(endpoint))return json([]);
      return regular(input,init);
    };`});
  }
  await pg.goto(origin+(pages ? '/POTOK/nutrition' : '/nutrition')+'?diag='+Date.now(),{waitUntil:'domcontentloaded'});
  const totals=pg.getByLabel('Итого за день');
  if(mode==='diary-rejected'){
    await pg.getByText('Полные итоги временно недоступны.',{exact:false}).waitFor({timeout:15000});
    assert.equal(await totals.count(),0);
  } else {
    await totals.getByText('75',{exact:true}).waitFor({timeout:10000});
    const remaining = pg.getByLabel('Осталось по дневной норме');
    const water = pg.getByRole('group',{name:'Количество стаканов воды'});
    const waterCount = (n,l) => pg.getByText(n+' ст. · '+l+' л',{exact:true});
    const note = (text) => pg.getByText(text,{exact:true});
    const reload = async () => {
      await pg.reload({waitUntil:'domcontentloaded'});
      await totals.getByText('75',{exact:true}).waitFor();
    };
    const openMealNote = async (meal) => {
      await pg.getByRole('button',{name:'Меню приёма пищи: '+meal,exact:true}).click();
      await pg.getByRole('button',{name:'Заметка',exact:true}).click();
    };
    if (mode === 'device-metadata') {
      await water.getByRole('button',{name:'Стаканов: 3',exact:true}).click();
      await waterCount(3,'0.9').waitFor();
      await openMealNote('обед');
      await pg.getByPlaceholder('Заметка...').fill('Сохранённая заметка QA');
      await pg.getByRole('button',{name:'ОК',exact:true}).click();
      await note('Сохранённая заметка QA').waitFor();
      await reload();
      await note('Сохранённая заметка QA').waitFor();
      await waterCount(3,'0.9').waitFor();
      const browserToday = await pg.evaluate(() => new Date().getDate());
      await pg.getByRole('button',{name:/^Сегодня,/}).click();
      const calendar = pg.getByRole('button',{name:'Предыдущий месяц'}).locator('xpath=../..');
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate()-1);
      if (browserToday === 1) await pg.getByRole('button',{name:'Предыдущий месяц'}).click();
      await calendar.getByRole('button',{name:String(yesterday.getUTCDate()),exact:true}).click();
      await waterCount(0,'0.0').waitFor();
      assert.equal(await note('Сохранённая заметка QA').count(),0);
      await pg.getByRole('button',{name:/^Вчера,/}).click();
      if (browserToday === 1) await pg.getByRole('button',{name:'Следующий месяц'}).click();
      await calendar.getByRole('button',{name:String(browserToday),exact:true}).click();
      await waterCount(3,'0.9').waitFor();
      await note('Сохранённая заметка QA').waitFor();
      await openMealNote('ужин');
      assert.equal(await pg.getByPlaceholder('Заметка...').inputValue(),'');
      await pg.getByRole('button',{name:'ОТМЕНИТЬ',exact:true}).click();
      await note('Сохранённая заметка QA').click();
      await pg.getByRole('button',{name:'Изменить',exact:true}).click();
      assert.equal(await pg.getByPlaceholder('Заметка...').inputValue(),'Сохранённая заметка QA');
      await pg.getByPlaceholder('Заметка...').fill('Правка заметки QA');
      await pg.getByRole('button',{name:'ОК',exact:true}).click();
      await note('Правка заметки QA').waitFor();
      await reload();
      await note('Правка заметки QA').waitFor();
      await pg.getByRole('button',{name:'Сбросить воду до нуля',exact:true}).click();
      await waterCount(0,'0.0').waitFor();
      await reload();
      await note('Правка заметки QA').waitFor();
      await waterCount(0,'0.0').waitFor();
      await note('Правка заметки QA').click();
      await pg.getByRole('button',{name:'Удалить',exact:true}).click();
      await note('Правка заметки QA').waitFor({state:'hidden'});
      await reload();
      assert.equal(await note('Правка заметки QA').count(),0);
    }
    if (mode === 'goal-over') {
      const amounts = (label) => remaining.getByText(label,{exact:true}).locator('xpath=..').locator('p').allTextContents();
      assert.deepEqual(await amounts('Ккал'),['Ккал','0','Сверх нормы: +5']);
      assert.deepEqual(await amounts('Углеводы'),['Углеводы','0 г','Сверх нормы: +0,3 г']);
      assert.deepEqual(await amounts('Жиры'),['Жиры','0 г','Сверх нормы: +0,1 г']);
    }
    if (mode === 'goal-none') {
      await remaining.getByText('Общий ориентир, личная цель не задана').waitFor();
      await remaining.getByText('1925',{exact:true}).waitFor();
    }
    if (mode === 'goal-rejected') {
      await pg.getByText(/Не удалось обновить дневную норму/).waitFor();
      assert.equal(await remaining.count(),0);
      await pg.evaluate(() => { window.__diaryGoalRecovered = true; });
      await pg.getByRole('button',{name:'Повторить',exact:true}).click();
      await remaining.getByText('1685',{exact:true}).waitFor();
      assert.equal(await pg.getByText(/Не удалось обновить дневную норму/).count(),0);
    }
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
for (const mode of (process.argv[2] ? [process.argv[2]] : ['normal','notes-stall','notes-rejected','goal-stall','goal-rejected','goal-none','goal-over','device-metadata','diary-rejected'])) await check(mode);
