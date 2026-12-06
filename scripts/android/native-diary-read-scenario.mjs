import assert from 'node:assert/strict';

// WebView fixture only for the reader-first APK. All Supabase traffic remains
// local to the instrumented webview and never uses genuine account data.
export function installNativeDiaryReadFixture(host) {
  const original = window.fetch.bind(window);
  const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const now = new Date();
  const day = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
  const gram = {
    id:'0bdf0804-0bdf-4080-a0bf-08040bdf0881', user_id:owner, date:day, meal_type:'lunch',
    canonical_food_id:'0bdf0804-0bdf-4080-a0bf-08040bdf0882', product_name:'Граммы, проверка',
    weight:150, calories:100, protein:4, fat:4, carbs:10, fiber:null, base_unit:'г', display_unit:'г', display_amount:150,
  };
  const per = {calories:'75.500',protein:'2.000',fat:'3.000',carbs:'4.000',fiber:null};
  const common = {version:1,status:'ESTIMATE',day,meal_type:'lunch',brand:null,normalized_grams:null,created_at:now.toISOString(),per_basis:per};
  const rows = [
    {...common,id:'0bdf0804-0bdf-4080-a0bf-08040bdf0801',food_id:'0bdf0804-0bdf-4080-a0bf-08040bdf0811',
      name:'Веб-напиток',basis:'PER_100_ML',unit:'ml',amount:'200.000',totals:{calories:'151.000',protein:'4.000',fat:'6.000',carbs:'8.000',fiber:null}},
    {...common,id:'0bdf0804-0bdf-4080-a0bf-08040bdf0802',food_id:'0bdf0804-0bdf-4080-a0bf-08040bdf0812',
      name:'Веб-порция',basis:'PER_PORTION',unit:'portion',amount:'0.500',totals:{calories:'37.750',protein:'1.000',fat:'1.500',carbs:'2.000',fiber:null}},
  ];
  const state={day,failRead:false,dayReads:0,progressReads:0,mutations:0};
  window.__potokAndroidNativeDiaryReadFixture=state;
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
  window.fetch = async (input, init) => {
    const req=new Request(input,init), url=new URL(req.url);
    if(url.hostname!==host)return original(input,init);
    if(url.pathname==='/rest/v1/food_diary_entries' && req.method==='GET'){
      const filters=url.searchParams.getAll('date');
      return json(filters.includes('eq.'+day) ||
        (filters.some(f=>f.startsWith('gte.')&&day>=f.slice(4))&&filters.some(f=>f.startsWith('lte.')&&day<=f.slice(4))) ? [gram]:[]);
    }
    const rpc=url.pathname.split('/rest/v1/rpc/')[1];
    if(!rpc || !(/native_manual|copy_mixed_food_diary/.test(rpc))) return original(input,init);
    if(rpc==='read_native_manual_food_diary_day_v1'){
      state.dayReads++;
      const body=await req.json();
      return state.failRead ? json({message:'fixture unavailable'},503) : json(body.p_day===day ? rows:[]);
    }
    if(rpc==='read_native_manual_diary_progress_v1'){
      state.progressReads++;
      const body=await req.json();
      return json(body.p_from<=day && body.p_to>=day
        ? [{date:day,entry_count:2,calories:'188.750',protein:'5.000',fat:'7.500',carbs:'10.000'}] : []);
    }
    state.mutations++;
    return json({message:'No native writes in a reader APK'},403);
  };
}

export async function verifyNativeDiaryReader({ evaluate, waitFor, go }) {
  const state='window.__potokAndroidNativeDiaryReadFixture';
  const text=(s)=>evaluate('document.body?.innerText.includes('+JSON.stringify(s)+')');
  await go('/nutrition',{selectedDate:await evaluate(state+'.day'),mealType:'lunch'});
  await waitFor('full diary with records from web',async()=>await evaluate(
    "Boolean(document.querySelector('[aria-label=\"Итого за день\"]')?.innerText.includes('289'))") &&
     await text('Веб-напиток') && await text('200 мл') && await text('Веб-порция') && await text('0,5 порц.'));
  assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Изменить: Веб-напиток\"]'))"),false);
  assert.equal(await evaluate(`(() => {
    const trigger = document.querySelector('[aria-label="Меню приёма пищи: обед"]');
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`),true);
  await waitFor('read-only meal menu open', () => evaluate(
    `document.querySelector('[aria-label="Меню приёма пищи: обед"]')?.getAttribute('aria-expanded') === 'true'`));
  assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Копировать: обед\"]'))"),false);
  await go('/progress/nutrition');
  await waitFor('complete progress for diary day',()=>text('289 ккал/день'));
  await go('/nutrition/create-custom-product',{selectedDate:await evaluate(state+'.day'),mealType:'lunch'});
  await waitFor('custom food form rendered',()=>evaluate('Boolean(document.querySelector("input"))'));
  assert.equal(await text('На что указаны КБЖУ на этикетке?'),false);
  await evaluate(state+'.failRead=true');
  await go('/nutrition',{selectedDate:await evaluate(state+'.day'),mealType:'lunch'});
  await waitFor('incomplete diary is marked unavailable',()=>text('Полные итоги временно недоступны.'));
  assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Итого за день\"]'))"),false);
  assert.equal(await evaluate(state+'.mutations'),0);
  assert.equal(await evaluate(state+'.dayReads >= 2 && '+state+'.progressReads >= 1'),true);
  console.log('PASS: Android reader shows grams, millilitres and portions in Diary/Progress, never writes and hides incomplete sums');
}
