import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
const origin='https://potok-profile-ui.invalid';
const host='potok-profile-fixture.supabase.co';
const dist=resolve('dist');
const mime={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.png':'image/png'};
const launch=process.env.POTOK_CHROMIUM_MODULE ? await import(process.env.POTOK_CHROMIUM_MODULE).then(async({default:m})=>({executablePath:await m.executablePath(),args:m.args})):{};
const browsers=[];
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const activation='2026-12-23T12:52:00Z';
const intro= 'Расскажите о себе';
async function session({created='2026-12-23T13:00:00Z',profile={},stage=true,pin=true,failMode=''}) {
  const browser=await chromium.launch({...launch,headless:true});browsers.push(browser);
  const context=await browser.newContext({viewport:{width:320,height:568},isMobile:true,serviceWorkers:'block'});
  const ownerColumn=stage?'user_id':'id_user';
  const state={writes:[],fail:failMode,profile:{[ownerColumn]:owner,first_name:null,age:null,
    exercise_visual_sex:null,profile_intro_status:'pending',profile_intro_activation_at:activation,...profile}};
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||!url.pathname.startsWith('/POTOK/'))return route.abort();
    const candidate=route.request().isNavigationRequest()?join(dist,'index.html'):resolve(dist,url.pathname.slice(7));
    if(!candidate.startsWith(dist+sep))return route.abort();
    try {await route.fulfill({contentType:mime[extname(candidate)]??(route.request().isNavigationRequest()?'text/html':'application/octet-stream'),body:await readFile(candidate)});}
    catch{await route.abort();}
  });
  const user={id:owner,aud:'authenticated',role:'authenticated',email:'qa@example.invalid',app_metadata:{},user_metadata:{},created_at:created};
  await context.exposeFunction('__profileFixture',({url,method,body})=>{
    const u=new URL(url),table=u.pathname.slice('/rest/v1/'.length);
    if(u.pathname==='/auth/v1/user')return {data:user};
    if(table==='user_profiles'){
      if(u.searchParams.has(stage?'id_user':'user_id'))return {status:400,data:{code:'42703',message:'column missing'}};
      if(method==='GET')return {data:state.profile};
      if(method==='PATCH'){
        state.writes.push({body,query:Object.fromEntries(u.searchParams)});
        if(state.fail==='error')return {status:503,data:{message:'failure'}};
        if(state.fail==='unconfirmed')return {data:null};
        if(u.searchParams.get(ownerColumn)!=='eq.'+owner|| (u.searchParams.get('profile_intro_status')==='eq.pending'&&state.profile.profile_intro_status!=='pending'))return {data:null};
        state.profile={...state.profile,...body};return {data:state.profile};
      }
      return {data:[]};
    }
    if(table==='user_goals'&&method!=='GET')throw Error('profile intro must never write goals');
    return {data:[]};
  });
  const init=({host,user,pin})=>{
    const enc=o=>btoa(JSON.stringify(o)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
    const expires=Math.floor(Date.now()/1000)+3600;
    localStorage.setItem('sb-'+host.split('.')[0]+'-auth-token',JSON.stringify({access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user.id,exp:expires})+'.Y2ktb25seQ',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,token_type:'bearer',user}));
    if(pin)localStorage.setItem('pin_offer_skipped_v2_'+user.id,'true');
    const orig=window.fetch.bind(window);
    window.fetch=async (input,opts)=>{
      const req=new Request(input,opts),u=new URL(req.url);
      if(!u.hostname.endsWith('.supabase.co'))return orig(input,opts);
      if(u.hostname!==host)return new Response('blocked',{status:403});
      const result=await window.__profileFixture({url:req.url,method:req.method,body:req.method==='GET'?null:await req.json().catch(()=>null)});
      let data=result.data;
      if(u.pathname.endsWith('/user_profiles')&&!req.headers.get('accept')?.includes('vnd.pgrst.object') && data&&!Array.isArray(data)&&!result.status)data=[data];
      return new Response(JSON.stringify(data),{status:result.status??200,headers:{'content-type':'application/json'}});
    };
  };
  await context.addInitScript(`(${init.toString()})(${JSON.stringify({host,user,pin})})`);
  const page=await context.newPage();
  const go=async path=>page.goto(origin+'/POTOK/'+path);
  return {browser,context,state,page,go};
}
const title=page=>page.getByRole('heading',{name:intro,exact:true});
try {
  const s=await session({pin:false});
  await s.go('');
  await s.page.getByRole('heading',{name:'Создать PIN-код?'}).waitFor();
  await s.page.getByRole('button',{name:'Пропустить',exact:true}).click();
  await title(s.page).waitFor();
  assert.equal(await s.page.getByRole('navigation',{name:'Основная навигация'}).count(),0);
  assert.equal(await s.page.locator('body').evaluate(e=>e.scrollWidth<=320),true);
  await s.page.getByLabel('Имя',{exact:true}).fill('Анна');
  await s.page.getByLabel('Возраст',{exact:true}).fill('32');
  await s.page.getByLabel('Пол для иллюстраций',{exact:true}).selectOption('female');
  s.state.fail='error';
  await s.page.getByRole('button',{name:'Сохранить и продолжить'}).click();
  await s.page.getByRole('alert').waitFor();
  assert.equal(s.state.profile.profile_intro_status,'pending');
  assert.equal(await title(s.page).isVisible(),true);
  s.state.fail='unconfirmed';
  await s.page.getByRole('button',{name:'Сохранить и продолжить'}).click();
  await s.page.getByRole('alert').waitFor();
  assert.equal(s.state.profile.profile_intro_status,'pending');
  s.state.fail='';
  await s.page.getByRole('button',{name:'Сохранить и продолжить'}).click();
  await s.page.waitForURL(origin+'/POTOK/');
  assert.deepEqual(s.state.writes.at(-1).body,{first_name:'Анна',age:32,exercise_visual_sex:'female',profile_intro_status:'completed'});
  assert.equal(s.state.writes.at(-1).query.profile_intro_status,'eq.pending');
  await s.go('profile/edit');
  await s.page.getByLabel('Пол для иллюстраций',{exact:true}).waitFor();
  assert.equal(await s.page.getByLabel('Имя',{exact:true}).inputValue(),'Анна');
  assert.equal(await s.page.getByLabel('Пол для иллюстраций',{exact:true}).inputValue(),'female');
  await s.page.getByLabel('Пол для иллюстраций',{exact:true}).selectOption('male');
  await s.page.getByRole('button',{name:'Подтвердить изменения',exact:true}).click();
  await s.page.waitForURL(origin+'/POTOK/profile');
  assert.deepEqual(s.state.writes.at(-1).body,{exercise_visual_sex:'male'});
  await s.go('profile/edit');
  await s.page.getByLabel('Пол для иллюстраций',{exact:true}).waitFor();
  assert.equal(await s.page.getByLabel('Пол для иллюстраций',{exact:true}).inputValue(),'male');
  await s.browser.close();
  console.log('PASS new account PIN then intro, mobile layout, no false success, owner confirmed save, edit, reload; no goal writes');

  const skip=await session({profile:{first_name:'Существующее имя',age:37,exercise_visual_sex:'male'},stage:false});
  await skip.go('');
  await title(skip.page).waitFor();
  await skip.page.getByRole('button',{name:'Пропустить',exact:true}).click();
  await skip.page.waitForURL(origin+'/POTOK/');
  assert.deepEqual(skip.state.writes.at(-1).body,{profile_intro_status:'skipped'});
  assert.equal(skip.state.profile.first_name,'Существующее имя');assert.equal(skip.state.profile.age,37);
  assert.equal(skip.state.profile.exercise_visual_sex,'male');
  await skip.go('profile/edit');await skip.page.getByLabel('Пол для иллюстраций',{exact:true}).waitFor();
  assert.equal(await skip.page.getByLabel('Пол для иллюстраций',{exact:true}).inputValue(),'male');
  await skip.browser.close();
  console.log('PASS skip persists without changing any prior fields (id_user schema)');

  for (const [label,opts] of [
    ['older auth, lazy pending profile',{created:'2020-01-01T00:00:00Z'}],
    ['legacy row',{profile:{profile_intro_status:null,profile_intro_activation_at:null}}],
    ['schema not installed',{profile:{profile_intro_status:undefined,profile_intro_activation_at:undefined,exercise_visual_sex:undefined}}],
    ['already complete',{profile:{profile_intro_status:'completed'}}]
  ]) {
    const old=await session(opts);
    await old.go('profile/edit');
    await old.page.getByLabel('Имя',{exact:true}).waitFor();
    assert.equal(await title(old.page).count(),0,label);
    assert.equal(old.state.writes.length,0,label);
    if(label==='schema not installed')assert.equal(await old.page.getByLabel('Пол для иллюстраций',{exact:true}).count(),0);
    await old.browser.close();
    console.log('PASS no forced questionnaire for '+label);
  }
} finally { await Promise.allSettled(browsers.map(b=>b.close())); }
