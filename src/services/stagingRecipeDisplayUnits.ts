import type { MultiGoalRecipe } from './stagingMultiGoalPilotV4';

// The 24 legacy components have a verified catalog binding but no USDA sourceKey in
// their public ingredient projection. These eight immutable recipe IDs contain the
// exact whole, shell-free raw egg row. Keep this a display-only exception: grams,
// portion twelfths, nutrients, and shopping/fact identity are never rewritten.
const legacyWholeEggRecipes = new Set([
  '0955b6f4-95a9-5443-adf8-df27f7e3079c',
  '0c4bf1a0-a55f-5b45-a5bc-480c628b5044',
  '2625d36f-2671-5f16-b50e-333f87a6b4fb',
  '5bcd8e31-53f4-5f25-a81e-8d1b87c5336b',
  '832ed7a7-a3d7-56a1-82e3-0c6c08dadbee',
  '8de7f37b-1a2c-5f19-8d42-1094c8ffe3fb',
  'ea472747-0761-57c4-8b93-ff5c3e1b370f',
  'fdf5dbb5-c67c-5d9d-b1ee-136acd16c7ca',
]);
const units:Record<string,string>={g:'г',ml:'мл',piece:'шт.'};
const fmt=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
export function recipeIngredientAmount(recipe:Pick<MultiGoalRecipe,'id'|'referenceOnly'>,ingredient:MultiGoalRecipe['ingredients'][number],twelfths:number){
  const a=Number(ingredient.amount)*twelfths/12;
  // 50 g edible large egg is the same reference household measure used for
  // source-bound shopping display. Fractions are approximate, grams exact.
  const wholeEgg = ingredient.unit==='g' && (
    ingredient.sourceKey==='01123'&&ingredient.state==='raw' ||
    ingredient.sourceKey==='01129'&&ingredient.state==='cooked' ||
    !ingredient.sourceKey&&!recipe.referenceOnly&&legacyWholeEggRecipes.has(recipe.id)&&
      ingredient.name==='Яйцо куриное, целое, без скорлупы'&&ingredient.state==='raw'
  );
  const eggWhite=['V59_WHITE_OMELET','V59_EGG_WHITE','V59_OAT_WHITE','V59_CHICKEN_OAT','V62_SHAKSHUKA','V62_EGG_WHITE_TOAST'].includes(recipe.id)&&ingredient.sourceKey==='01124'&&ingredient.state==='raw'&&ingredient.unit==='g';
  if(eggWhite)return '≈ '+fmt(a/33)+' белк. ('+fmt(a)+' г)';
  return wholeEgg?'≈ '+fmt(a/50)+' шт. ('+fmt(a)+' г)':fmt(a)+' '+units[ingredient.unit];
}
