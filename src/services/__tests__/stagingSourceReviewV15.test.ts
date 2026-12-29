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
