export const isStagingSourceReviewEnabledV15=(env:Record<string,string|undefined>=import.meta.env)=>
 env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&
 env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_SOURCE_REVIEW==='true';
type SourceItemV15={key:string;name:string;state:string;nutrition:Record<'calories'|'protein'|'fat'|'carbs'|'fiber',string>};
export type SourceReviewV15={items:SourceItemV15[];contract:'potok-staging-source-review-v15';total:57;identities:number;dossiers:number;nutrition:number;identityPending:string[];nutritionPending:string[]};
export function decodeSourceReviewV15(raw:unknown):SourceReviewV15 {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V15_RESPONSE');
 const r=raw as Record<string,unknown>,i=r.identities,d=r.dossiers,n=r.nutrition;
 if(r.contract!=='potok-staging-source-review-v15'||r.total!==57||
 typeof i!=='number'||typeof d!=='number'||typeof n!=='number'||![i,d,n].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=57)||n>d||d>i||
 !Array.isArray(r.identityPending)||!Array.isArray(r.nutritionPending)||
 r.identityPending.length!==57-i||r.nutritionPending.length!==d-n)throw Error('V15_RESPONSE');
 for(const a of [r.identityPending,r.nutritionPending])if(a.some(k=>typeof k!=='string'||!/^\d{5}$/.test(k))||new Set(a).size!==a.length)throw Error('V15_RESPONSE');
 if(!Array.isArray(r.items)||r.items.length!==57||new Set(r.items.map(x=>x?.key)).size!==57||r.items.some(x=>!x||typeof x.key!=='string'||!/^\d{5}$/.test(x.key)||typeof x.name!=='string'||!x.name.startsWith('[ТЕСТ POTOK] ')||!['raw','dry','frozen','cooked','as-sold'].includes(x.state)||!x.nutrition||!['calories','protein','fat','carbs','fiber'].every(k=>typeof x.nutrition[k]==='string'&&/^\d+\.\d{3}$/.test(x.nutrition[k]))))throw Error('V15_ITEMS');
 const keys=new Set(r.items.map(x=>x.key));if([...r.identityPending,...r.nutritionPending].some(k=>!keys.has(k)))throw Error('V15_ITEMS');
 if(r.identityPending.some(k=>(r.nutritionPending as string[]).includes(k)))throw Error('V15_RESPONSE');
 return r as SourceReviewV15;
}
