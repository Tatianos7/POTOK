import legacyMethods from './stagingLegacyRecipeMethodsV40.json';
import type { MultiGoalRecipe } from './stagingMultiGoalPilotV4';

// Display-only recovery of existing recipe instructions, not a catalog revision.
// Each method is bound to the exact legacy recipe identity and ingredient list.
// The provenance refers to already retained recipe documents, not invented methods.
type LegacyMethod = {name:string;ingredients:string[][];source:string;sourceId:string;batchServings:number;steps:string[]};
const legacy:Record<string,LegacyMethod> = legacyMethods;
const signature = (ingredients:MultiGoalRecipe['ingredients']) => JSON.stringify(ingredients.map(i=>[i.name,i.amount,i.unit,i.state]));

export function recipeMethodV40(recipe:Pick<MultiGoalRecipe,'id'|'name'|'ingredients'|'method'>):string|null {
 if(recipe.method?.trim()) return recipe.method;
 const existing=legacy[recipe.id];
 if(!existing || existing.name!==recipe.name || signature(recipe.ingredients)!==JSON.stringify(existing.ingredients))return null;
 const preparation=existing.steps.join(' ');
 return existing.batchServings===2 ? 'Приготовление на 2 порции (в перечне выше указана 1 порция). '+preparation : preparation;
}
