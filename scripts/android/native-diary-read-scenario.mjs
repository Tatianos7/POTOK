import assert from 'node:assert/strict';

// WebView fixture only for the reader-first APK. All Supabase traffic remains
// local to the instrumented webview and never uses genuine account data.
export function installNativeDiaryReadFixture(host, writer = false) {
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
    if (writer && rpc === 'read_free_diary_forward_day_v1') return json([]);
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
        ? [{date:day,entry_count:rows.length,...Object.fromEntries(['calories','protein','fat','carbs'].map(k=>
          [k,rows.reduce((n,x)=>n+Number(x.totals[k]),0).toFixed(3)]))}] : []);
    }
    if (writer && rpc === 'native_manual_diary_web_pilot_access_v1') return json(true);
    const writerInputs = {
      'Напиток Android': {basis:'PER_100_ML',unit:'ml',amount:200,edited:150,calories:75.5},
      'Порция Android': {basis:'PER_PORTION',unit:'portion',amount:0.5,edited:0.75,calories:80},
    };
    const scaled = (values,input,amount) => ({
      ...Object.fromEntries(['calories','protein','fat','carbs'].map(k =>
        [k,(Number(values[k])*amount/(input.unit==='ml'?100:1)).toFixed(3)])), fiber:null,
    });
    if (writer && rpc === 'save_native_manual_food_diary_v1') {
      const body=await req.json(), p=body.p_per_basis, input=writerInputs[body.p_name];
      if (!input || body.p_basis!==input.basis || body.p_unit!==input.unit || Number(body.p_amount)!==input.amount
          || Number(p.calories)!==input.calories || Number(p.protein)!==2 || Number(p.fat)!==3 || Number(p.carbs)!==4 || body.p_day!==day)
        return json({ message:'Unexpected native save fixture payload' },422);
      const values={...per,calories:input.calories.toFixed(3)};
      const row={...common,id:body.p_entry_id,food_id:body.p_food_id,day,meal_type:body.p_meal_type,
        name:body.p_name,basis:input.basis,unit:input.unit,amount:input.amount.toFixed(3),per_basis:values,
        totals:scaled(values,input,input.amount)};
      rows.push(row);
      state.mutations++;
      return json(row);
    }
    if (writer && rpc==='mutate_native_manual_food_diary_v1') {
      const body=await req.json(), row=rows.find(x=>x.id===body.p_entry_id), input=writerInputs[row?.name];
      if (!input || Number(row.amount)!==Number(body.p_expected_amount) || Number(body.p_amount)!==input.edited)
        return json({message:'Unexpected native edit fixture payload'},422);
      row.amount=input.edited.toFixed(3);
      row.totals=scaled(row.per_basis,input,input.edited);
      state.mutations++;
      return json(row);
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


export async function verifyNativeDiaryWriter({ evaluate, waitFor, go }) {
  const state='window.__potokAndroidNativeDiaryReadFixture';
  const text=(s)=>evaluate('document.body?.innerText.includes('+JSON.stringify(s)+')');
  const click=(label)=>evaluate(`(() => {
    const control=[...document.querySelectorAll('button,label')].find(el=>
      (el.getAttribute('aria-label')===${JSON.stringify(label)} || el.textContent.trim()===${JSON.stringify(label)}) && !el.disabled);
    if (!control) return false;
    control.click();
    return true;
  })()`);
  const input=(selector,value)=>evaluate(`(() => {
    const control=document.querySelector(${JSON.stringify(selector)});
    if (!control) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(control,${JSON.stringify(value)});
    control.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
  })()`);
  assert.equal(await evaluate('window.Capacitor.getPlatform()'),'android');
  await go('/nutrition',{selectedDate:await evaluate(state+'.day'),mealType:'lunch'});
  await waitFor('web-native rows and old gram total on Android',()=>text('Веб-напиток'));
  for (const step of [
    {label:'На 100 мл',name:'Напиток Android',kcal:'75,5',unit:'Объём для дневника (мл)',start:'200',edited:'150',preview:'113,25 ккал',result:'150 мл'},
    {label:'На 1 порцию',name:'Порция Android',kcal:'80',unit:'Количество порций для дневника',start:'0,5',edited:'0,75',preview:'60 ккал',result:'0,75 порц.'},
  ]) {
    await waitFor('add product button',()=>click('ДОБАВИТЬ ПРОДУКТ'));
    await waitFor('manual entry entry point',()=>click('Ввод продукта'));
    await waitFor('select label '+step.label,()=>click(step.label));
    for (const [selector,value] of [
      ['[placeholder="Введите название продукта"]',step.name],
      ['#manual-calories',step.kcal],['#manual-protein','2'],['#manual-fat','3'],['#manual-carbs','4'],
      ['[aria-label="'+step.unit+'"]',step.start],
    ]) assert.equal(await input(selector,value),true);
    await waitFor('submit '+step.label,()=>click('СОХРАНИТЬ'));
    await waitFor('edit native quantity',()=>click('Изменить: '+step.name));
    await waitFor('editor amount input',()=>input('[aria-label="Новое количество"]',step.edited));
    await waitFor('edited exact calories in Android',()=>text(step.preview));
    await waitFor('save edited amount',()=>click('Сохранить'));
    await waitFor('edited amount read back',()=>text(step.result));
  }
  await go('/progress/nutrition');
  await waitFor('daily total includes both web and app records',()=>text('462 ккал/день'));
  assert.equal(await evaluate(state+'.mutations'),4);
  console.log('PASS: Android APK reads web entries and saves, edits and aggregates native millilitres and portions');
}
