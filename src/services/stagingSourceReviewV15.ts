const reviewKeysV62=['15066','15175'];
const reviewKeysV61=['20035','20124','05064','16050','09193'];
import reviewKeysV60 from './stagingSourceReviewV60Keys.json';
import reviewKeysV59 from './stagingSourceReviewV59Keys.json';
import reviewKeysV58 from './stagingSourceReviewV58Keys.json';
import reviewKeysV57 from './stagingSourceReviewV57Keys.json';
export const isStagingSourceReviewEnabledV15=(env:Record<string,string|undefined>=import.meta.env)=>
 env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&
 env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_SOURCE_REVIEW==='true';
type SourceItemV15={key:string;name:string;state:string;nutrition:Record<'calories'|'protein'|'fat'|'carbs'|'fiber',string>};
export type SourceReviewVersion='v15'|'v27'|'v29'|'v57'|'v58'|'v59'|'v60'|'v61'|'v62';
export type SourceReviewV15={items:SourceItemV15[];contract:'potok-staging-source-review-v15'|'potok-staging-source-review-v27'|'potok-staging-source-review-v29'|'potok-staging-source-review-v57'|'potok-staging-source-review-v58'|'potok-staging-source-review-v59'|'potok-staging-source-review-v60'|'potok-staging-source-review-v61'|'potok-staging-source-review-v62';total:number;identities:number;dossiers:number;nutrition:number;identityPending:string[];nutritionPending:string[]};
export const sourceReviewTotal=(version:SourceReviewVersion)=>version==='v62'?reviewKeysV62.length:version==='v61'?reviewKeysV61.length:version==='v60'?reviewKeysV60.length:version==='v59'?reviewKeysV59.length:version==='v58'?reviewKeysV58.length:version==='v57'?reviewKeysV57.length:version==='v29'?4:version==='v27'?8:57;
export function decodeSourceReviewV15(raw:unknown,version:SourceReviewVersion='v15'):SourceReviewV15 {
 const validKey=(key:string)=>version==='v62'?reviewKeysV62.includes(key):version==='v61'?reviewKeysV61.includes(key):version==='v60'?reviewKeysV60.includes(key):version==='v59'?reviewKeysV59.includes(key):version==='v58'?reviewKeysV58.includes(key):version==='v57'?reviewKeysV57.includes(key):version==='v29'?['01289','43274','FDC2129273','RU_MGAU_2030_T1'].includes(key):/^\d{5}$/.test(key);
 const total=sourceReviewTotal(version);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V15_RESPONSE');
 const r=raw as Record<string,unknown>,i=r.identities,d=r.dossiers,n=r.nutrition;
 if(r.contract!==('potok-staging-source-review-'+version)||r.total!==total||
 typeof i!=='number'||typeof d!=='number'||typeof n!=='number'||![i,d,n].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=total)||n>d||d>i||
 !Array.isArray(r.identityPending)||!Array.isArray(r.nutritionPending)||
 r.identityPending.length!==total-i||r.nutritionPending.length!==d-n)throw Error('V15_RESPONSE');
 for(const a of [r.identityPending,r.nutritionPending])if(a.some(k=>typeof k!=='string'||!validKey(k))||new Set(a).size!==a.length)throw Error('V15_RESPONSE');
 if(!Array.isArray(r.items)||r.items.length!==total||new Set(r.items.map(x=>x?.key)).size!==total||r.items.some(x=>!x||typeof x.key!=='string'||!validKey(x.key)||typeof x.name!=='string'||!x.name.startsWith('[ТЕСТ POTOK] ')||!['raw','dry','frozen','cooked','as-sold'].includes(x.state)||!x.nutrition||!['calories','protein','fat','carbs','fiber'].every(k=>typeof x.nutrition[k]==='string'&&/^\d+\.\d{3}$/.test(x.nutrition[k]))))throw Error('V15_ITEMS');
 const keys=new Set(r.items.map(x=>x.key));if([...r.identityPending,...r.nutritionPending].some(k=>!keys.has(k)))throw Error('V15_ITEMS');
 if(r.identityPending.some(k=>(r.nutritionPending as string[]).includes(k)))throw Error('V15_RESPONSE');
 return r as SourceReviewV15;
}
