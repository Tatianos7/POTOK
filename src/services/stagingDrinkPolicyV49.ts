/** A beverage policy describes preferences, not a medical/allergen guarantee.
 * Unknown identities are excluded rather than inferred from names. */
export type DrinkPreferencesV49 = {
  enabled: boolean;
  noAddedMilk: boolean;
  avoidCaffeine: boolean;
  lactoseFree: boolean;
};
type DrinkTraits = {addedMilk:boolean; dairy:boolean; lactoseFree:boolean; caffeine:'regular'|'decaf'|'none'};
const traits = (caffeine:DrinkTraits['caffeine'],addedMilk=false,dairy=addedMilk,lactoseFree=false):DrinkTraits=>({addedMilk,dairy,lactoseFree,caffeine});
export const drinkTraitsV49:Readonly<Record<string,DrinkTraits>> = Object.freeze({
  V35_BD01:traits('regular'),
  V35_BD02:traits('regular'),
  V35_BD03:traits('none',false,true),
  V35_BD04:traits('regular',true),
  V35_BD05:traits('regular',true),
  V35_B07:traits('regular',true),
  V49_COCOA_WATER:traits('regular'),
  V49_DECAF:traits('decaf'),
  V49_DECAF_MILK:traits('decaf',true),
  V49_CHAMOMILE:traits('none'),
  V49_RYAZHENKA:traits('none',false,true),
  V49_YOGURT:traits('none',false,true),
  V49_TEA_LF:traits('regular',true,true,true),
  V49_COFFEE_LF:traits('regular',true,true,true),
  V49_DECAF_LF:traits('decaf',true,true,true),
  V49_COCOA_LF:traits('regular',true,true,true),
  V49_KEFIR_LF:traits('none',false,true,true),
  V49_RYAZHENKA_LF:traits('none',false,true,true),
  V49_YOGURT_LF:traits('none',false,true,true),
});
export const drinkPreferenceKeysV49=['enabled','noAddedMilk','avoidCaffeine','lactoseFree'] as const;
export function decodeDrinkPreferencesV49(raw:unknown):DrinkPreferencesV49 {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V49_DRINK_POLICY');
 const v=raw as Record<string,unknown>;
 if(Object.keys(v).length!==drinkPreferenceKeysV49.length||drinkPreferenceKeysV49.some(k=>typeof v[k]!=='boolean'))throw Error('V49_DRINK_POLICY');
 return Object.fromEntries(drinkPreferenceKeysV49.map(k=>[k,v[k]])) as DrinkPreferencesV49;
}
export function drinkAllowedByPolicyV49(id:string,p:DrinkPreferencesV49):boolean {
 const t=Object.prototype.hasOwnProperty.call(drinkTraitsV49,id)?drinkTraitsV49[id]:undefined;
 return !!t&&p.enabled&&(!p.noAddedMilk||!t.addedMilk)&&(!p.avoidCaffeine||t.caffeine!=='regular')&&(!t.dairy||t.lactoseFree===p.lactoseFree);
}
export function allowedDrinkIdsByPolicyV49(catalog:readonly {id:string;role:string}[],policy:DrinkPreferencesV49):string[]{
 return catalog.filter(r=>r.role==='BEVERAGE'&&drinkAllowedByPolicyV49(r.id,policy)).map(r=>r.id).sort();
}
/** For legacy preferences, derive a display proposal only; saving is explicit. */
export function proposedDrinkPreferencesV49(legacyIds:readonly string[]):DrinkPreferencesV49 {
 const admitted=legacyIds.map(id=>Object.prototype.hasOwnProperty.call(drinkTraitsV49,id)?drinkTraitsV49[id]:undefined).filter((t):t is DrinkTraits=>!!t);
 return {enabled:legacyIds.length>0,noAddedMilk:admitted.length>0&&admitted.every(t=>!t.addedMilk),
 avoidCaffeine:admitted.length>0&&admitted.every(t=>t.caffeine!=='regular'),lactoseFree:admitted.some(t=>t.dairy&&t.lactoseFree)&&!admitted.some(t=>t.dairy&&!t.lactoseFree)};
}
