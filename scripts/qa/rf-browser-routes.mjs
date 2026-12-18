import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const app = new URL('https://web.potok.invalid/');
const endpoint = new URL(process.env.POTOK_RF_FIXTURE || 'https://qa-api.potok.invalid');
assert.ok(endpoint.hostname.endsWith('.invalid'), 'never use a real backend');
const dist = resolve(process.env.POTOK_QA_DIST || 'dist');
const types = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png'};
const custom = process.env.POTOK_CHROMIUM_MODULE ? (await import(process.env.POTOK_CHROMIUM_MODULE)).default : null;
const browser = await chromium.launch({executablePath: custom ? await custom.executablePath() : process.env.POTOK_CHROMIUM_PATH,
  args: custom?.args, headless: true});
const seen = [], denied = [], errors = [];
let registrationSent = false;
const id = 'c0de0000-0000-4000-8000-000000000001';
const user = {id, role:'authenticated', aud:'authenticated', email:'rf-qa@example.invalid', user_metadata:{},
  app_metadata:{provider:'email'}, created_at:'2026-01-01T00:00:00Z'};
const jwt = [JSON.stringify({alg:'HS256',typ:'JWT'}),JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600}), 'fixture'].map(x=>Buffer.from(x).toString('base64url')).join('.');
try {
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url());
    if (url.origin===app.origin) {
      const ext=extname(url.pathname);
      const file=ext ? resolve(dist, '.'+decodeURIComponent(url.pathname)) : resolve(dist,'index.html');
      if(!file.startsWith(dist+sep)) return route.abort();
      try { return await route.fulfill({body:await readFile(file),contentType:types[ext || '.html'] || 'application/octet-stream'}); }
      catch { return route.fulfill({status:404}); }
    }
    if(url.origin!==endpoint.origin){denied.push(url.origin);return route.abort();}
    seen.push([req.method(),url.pathname]);
    let value=[];
    if(url.pathname==='/auth/v1/otp') {
      const sent=req.postDataJSON();
      if(sent.email==='new-rf-qa@example.invalid') registrationSent=sent.create_user===true && sent.data?.first_name==='Тестовый профиль';
      value={};
    }
    if(url.pathname==='/auth/v1/verify') value={access_token:jwt,refresh_token:'fixture-refresh',expires_in:3600,token_type:'bearer',user};
    if(url.pathname==='/auth/v1/user') value=user;
    if(url.pathname==='/auth/v1/logout') return route.fulfill({status:204});
    if(url.pathname==='/rest/v1/user_profiles') value=[{id_user:id,first_name:'Тест',last_name:'Перенос',coach_settings:{support:false},voice_settings:{}}];
    if(url.pathname==='/rest/v1/rpc/has_verified_entitlement_v1') value=false;
    if(req.headers().accept?.includes('vnd.pgrst.object') && Array.isArray(value)) value=value[0]??null;
    return route.fulfill({json:value,headers:{'access-control-allow-origin':'*'}});
  });
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(id=>localStorage.setItem('pin_offer_skipped_v2_'+id,'true'),id);
  async function login() {
    await page.goto(new URL('/login',app).href);
    await page.getByLabel('Email',{exact:true}).fill(user.email);
    await page.getByRole('button',{name:'Получить код',exact:true}).click();
    await page.getByLabel('Код из письма',{exact:true}).fill('123456');
    await page.getByRole('button',{name:'Войти',exact:true}).click();
    await page.waitForURL(u=>u.pathname==='/',{timeout:15000});
    await page.getByRole('button',{name:'Меню',exact:true}).waitFor();
  }
  await login();
  for(const [path,title] of [['/profile',/Профиль/],['/nutrition',/питани|Калории|Завтрак/i],['/workouts',/Тренировк/i],['/measurements',/Замеры/i]]){
    await page.goto(new URL(path,app).href);
    await page.getByText(title).first().waitFor({state:'visible'});
    assert.equal(new URL(page.url()).pathname,path);
  }
  await page.goto(app.href);
  await page.getByRole('button',{name:'Меню',exact:true}).click();
  await page.getByRole('button',{name:'ВЫХОД',exact:true}).click();
  await page.waitForURL(u=>['/login','/auth'].includes(u.pathname));
  await page.evaluate(()=>sessionStorage.setItem('otp_cooldown_until_v1', String(Date.now()-1000)));
  await login();
  assert.equal(seen.filter(([m,p])=>m==='POST' && p==='/auth/v1/verify').length,2);
  assert.ok(seen.some(([,p])=>p==='/auth/v1/logout'));
  for(const name of ['user_profiles','food_diary_entries','workout_days','measurement_history']) {
    assert.ok(seen.some(([,p])=>p==='/rest/v1/'+name),name);
  }
  const fresh=await ctx.newPage();
  await fresh.goto(app.href);
  await fresh.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  await fresh.goto(new URL('/register',app).href);
  await fresh.locator('#firstName').fill('Тестовый профиль');
  await fresh.locator('#contact').fill('new-rf-qa@example.invalid');
  await fresh.getByRole('button',{name:'Получить код',exact:true}).click();
  await fresh.locator('#otpCode').waitFor();
  assert.ok(registrationSent);
  assert.ok(!seen.some(([m,p])=>m==='POST' && p==='/rest/v1/ai_training_plans'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(denied,[]);
  console.log('PASS offline auth, profile, diaries, measurements, registration and no unexpected network destinations');
} finally { await browser.close(); }
