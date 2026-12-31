import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeSourceReviewV15,isStagingSourceReviewEnabledV15} from '../stagingSourceReviewV15';
const items=Array.from({length:57},(_,i)=>({key:String(i).padStart(5,'0'),name:'[ТЕСТ POTOK] Продукт '+i,state:'raw',nutrition:{calories:'100.000',protein:'8.000',fat:'1.000',carbs:'15.000',fiber:'1.000'}}));
const good={contract:'potok-staging-source-review-v15',total:57,identities:0,dossiers:0,nutrition:0,items,identityPending:items.map(x=>x.key),nutritionPending:[]};
test('real review status requires exact counts, allowed keys and entire review list',()=>{
 assert.equal(decodeSourceReviewV15(good).identityPending.length,57);
 assert.throws(()=>decodeSourceReviewV15({...good,identities:57}));
 assert.throws(()=>decodeSourceReviewV15({...good,identityPending:['00000']}));
 assert.throws(()=>decodeSourceReviewV15({...good,items:items.slice(1)}));
 assert.throws(()=>decodeSourceReviewV15({...good,identityPending:['99999',...good.identityPending.slice(1)]}));
 assert.throws(()=>decodeSourceReviewV15({...good,nutrition:1}));
 const ready={...good,identities:57,dossiers:57,nutrition:57,identityPending:[],nutritionPending:[]};assert.equal(decodeSourceReviewV15(ready).nutrition,57);
});
test('review route is disabled in production, without opt-in or without exact Stage host',()=>{
 const env={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co',VITE_POTOK_STAGING_SOURCE_REVIEW:'true'};
 assert.equal(isStagingSourceReviewEnabledV15(env),true);assert.equal(isStagingSourceReviewEnabledV15({...env,MODE:'production'}),false);assert.equal(isStagingSourceReviewEnabledV15({...env,VITE_POTOK_STAGING_SOURCE_REVIEW:'false'}),false);assert.equal(isStagingSourceReviewEnabledV15({...env,VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}),false);
});
test('snack-source review uses its own exact count and never accepts prior review receipt',()=>{
 const eight=items.slice(0,8),p={...good,contract:'potok-staging-source-review-v27',total:8,items:eight,identityPending:eight.map(x=>x.key)};
 assert.equal(decodeSourceReviewV15(p,'v27').total,8);
 assert.throws(()=>decodeSourceReviewV15(p));
 assert.throws(()=>decodeSourceReviewV15(good,'v27'));
 assert.throws(()=>decodeSourceReviewV15({...p,nutrition:1},'v27'));
 assert.throws(()=>decodeSourceReviewV15({...p,items:eight.slice(1)},'v27'));
});
test('dairy source review requires four exact source identities, including explicit non-SR28 keys',()=>{
 const keys=['01289','43274','FDC2129273','RU_MGAU_2030_T1'];
 const four=keys.map((key,i)=>({...items[i],key}));const p={...good,contract:'potok-staging-source-review-v29',total:4,items:four,identityPending:keys};
 assert.equal(decodeSourceReviewV15(p,'v29').total,4);
 assert.throws(()=>decodeSourceReviewV15(p,'v27'));
 assert.throws(()=>decodeSourceReviewV15({...p,items:four.map((x,i)=>i===0?{...x,key:'99999'}:x)},'v29'));
 assert.throws(()=>decodeSourceReviewV15({...p,identityPending:['99999',...keys.slice(1)]},'v29'));
});
test('menu package review requires all exact V57 keys and cannot reuse older receipts',async()=>{
 const {default:keys}=await import('../stagingSourceReviewV57Keys.json');const rows=keys.map((key,i)=>({...items[i%items.length],key}));const payload={...good,contract:'potok-staging-source-review-v57',total:keys.length,items:rows,identityPending:keys};
 assert.equal(decodeSourceReviewV15(payload,'v57').total,61);assert.throws(()=>decodeSourceReviewV15({...payload,items:rows.slice(1)},'v57'));assert.throws(()=>decodeSourceReviewV15({...payload,items:[{...rows[0],key:'00000'},...rows.slice(1)]},'v57'));assert.throws(()=>decodeSourceReviewV15(payload,'v29'));
});

import v58Keys from '../stagingSourceReviewV58Keys.json';
test('V58 uses exact eleven extra keys, never all V57 rows',()=>{const items=v58Keys.map((key,i)=>({...good.items[i],key}));const raw={...good,contract:'potok-staging-source-review-v58',total:11,items,identityPending:v58Keys};assert.equal(decodeSourceReviewV15(raw,'v58').total,11);assert.throws(()=>decodeSourceReviewV15({...raw,identityPending:[...v58Keys.slice(0,10),'09021']},'v58'));assert.throws(()=>decodeSourceReviewV15(raw,'v57'));});
import v59Keys from '../stagingSourceReviewV59Keys.json';
test('V59 review is restricted to the 12 exact snack-source keys',()=>{
 const items=v59Keys.map(key=>({...good.items[0],key}));
 const raw={...good,contract:'potok-staging-source-review-v59',total:12,identities:0,dossiers:0,nutrition:0,items,identityPending:v59Keys,nutritionPending:[]};
 assert.equal(decodeSourceReviewV15(raw,'v59').items.length,12);
 assert.throws(()=>decodeSourceReviewV15({...raw,identityPending:[...v59Keys.slice(1),'UNREVIEWED']},'v59'));
 assert.throws(()=>decodeSourceReviewV15(raw,'v58'));
});
test('V60 beverage source review is exact to the seven prepared identities',()=>{
 const keys=['FDC171889','FDC174156','FDC2441892','FDC2473905','FDC2705391','RU_LF_RYAZHENKA','RU_LF_YOGURT'];
 const payload={contract:'potok-staging-source-review-v60',total:7,identities:0,dossiers:0,nutrition:0,identityPending:keys,nutritionPending:[],items:keys.map(key=>({key,name:'[ТЕСТ POTOK] '+key,state:key==='FDC171889'||key==='FDC174156'?'cooked':'as-sold',nutrition:{calories:'0.000',protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'}}))};
 assert.equal(decodeSourceReviewV15(payload,'v60').total,7);
 assert.throws(()=>decodeSourceReviewV15(payload,'v59'));
 assert.throws(()=>decodeSourceReviewV15({...payload,identityPending:['FDC777',...keys.slice(1)]},'v60'));
});
test('V61 only five specific new test food identities',()=>{
 const keys=['20035','20124','05064','16050','09193'];
 const raw={contract:'potok-staging-source-review-v61',total:5,identities:0,dossiers:0,nutrition:0,identityPending:keys,nutritionPending:[],items:keys.map(key=>({key,name:'[ТЕСТ POTOK] '+key,state:'dry',nutrition:{calories:'0.000',protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'}}))};
 assert.equal(decodeSourceReviewV15(raw,'v61').total,5);assert.throws(()=>decodeSourceReviewV15({...raw,identityPending:['00000',...keys.slice(1)]},'v61'));assert.throws(()=>decodeSourceReviewV15(raw,'v60'));
});

test('V62 admits only the two exact raw seafood identities; V61 also rejects substituted items',()=>{
 const keys=['15066','15175'];
 const raw={contract:'potok-staging-source-review-v62',total:2,identities:0,dossiers:0,nutrition:0,identityPending:keys,nutritionPending:[],items:keys.map(key=>({key,name:'[ТЕСТ POTOK] '+key,state:'raw',nutrition:{calories:'0.000',protein:'0.000',fat:'0.000',carbs:'0.000',fiber:'0.000'}}))};
 assert.equal(decodeSourceReviewV15(raw,'v62').total,2);
 const bad={...raw,identityPending:['15065','15175'],items:[{...raw.items[0],key:'15065'},raw.items[1]]};
 assert.throws(()=>decodeSourceReviewV15(bad,'v62'));
 assert.throws(()=>decodeSourceReviewV15(raw,'v61'));
});
