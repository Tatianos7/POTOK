/** A separately admitted balance-policy revision can reuse a prepared component.
 * Complete dishes and beverages retain the old exactly-once-per-day rule.
 * The same combined plate is never accepted twice merely by changing gram weights.
 * Nutrition and quantities are not deduplicated: each occurrence is consumed separately.
 */
export const preparationReuseBalancePolicyContractV1 = 'potok-adaptive-balance-policy-v1.1' as const;

export function isReusablePreparationV1(eligibility: Readonly<{role:string;anchorKind:string}>): boolean {
  return (eligibility.role === 'MAIN_COMPONENT' && eligibility.anchorKind === 'PARTIAL')
    || (eligibility.anchorKind === 'NONE'
      && ['CARB_SIDE','VEGETABLE_SIDE','SALAD','SAUCE','EXTRA'].includes(eligibility.role));
}

export interface PreparationOccurrenceV1 { readonly recipeRevision:string; readonly reusable?:boolean }

/** Reject ambiguity, duplicates within a meal, more than two occurrences of a
 * reusable component in a day, and identical plate composition. No quantity or
 * calorie arithmetic occurs here. The old policy remains exactly one occurrence.
 */
export function dayPreparationReuseV1(
  meals: readonly (readonly PreparationOccurrenceV1[])[],
  allowReuse: boolean,
): boolean {
  const counts=new Map<string,number>(), eligibility=new Map<string,boolean>(), signatures=new Set<string>();
  for (const meal of meals) {
    const ids=meal.map(r=>r.recipeRevision);
    if(new Set(ids).size!==ids.length)return false;
    const signature=JSON.stringify([...ids].sort());
    if(signatures.has(signature))return false;
    signatures.add(signature);
    for(const entry of meal){
      const reusable=allowReuse&&entry.reusable===true;
      const previous=eligibility.get(entry.recipeRevision);
      if(previous!==undefined&&previous!==reusable)return false;
      eligibility.set(entry.recipeRevision,reusable);
      const n=(counts.get(entry.recipeRevision)??0)+1;
      if(n>(reusable?2:1))return false;
      counts.set(entry.recipeRevision,n);
    }
  }
  return true;
}

/** Count *daily uses* of allowed reusable preparations; a second portion in a
 * different slot on the same day is not an extra variety/repetition count.
 * The original complete-recipe and all other limits are unchanged.
 */
export function dayRepeatOccurrencesV1<T extends PreparationOccurrenceV1>(
  meals:readonly (readonly T[])[],
  allowReuse:boolean,
): T[] {
  const seen=new Set<string>();
  return meals.flatMap(meal=>meal.filter(item=>{
    if(!allowReuse||item.reusable!==true)return true;
    if(seen.has(item.recipeRevision))return false;
    seen.add(item.recipeRevision);return true;
  }));
}
