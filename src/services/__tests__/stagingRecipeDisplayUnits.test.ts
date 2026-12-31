import assert from 'node:assert/strict';
import test from 'node:test';
import {recipeIngredientAmount} from '../stagingRecipeDisplayUnits';
const egg={name:'Яйцо куриное, целое, без скорлупы',unit:'g',state:'raw',amount:'100.000'};
const legacy={id:'2625d36f-2671-5f16-b50e-333f87a6b4fb',referenceOnly:false};
const reference={id:'P03',referenceOnly:true};
test('legacy whole raw eggs display approximate pieces while preserving exact edible grams',()=>{
 assert.equal(recipeIngredientAmount(legacy,egg,12),'≈ 2 шт. (100 г)');
 assert.equal(recipeIngredientAmount(legacy,egg,9),'≈ 1,5 шт. (75 г)');
 assert.equal(recipeIngredientAmount(legacy,egg,6),'≈ 1 шт. (50 г)');
 assert.equal(recipeIngredientAmount(legacy,{...egg,amount:'50.000'},12),'≈ 1 шт. (50 г)');
 assert.equal(recipeIngredientAmount(legacy,{...egg,amount:'150.000'},12),'≈ 3 шт. (150 г)');
});
test('whole egg only with verified source or whitelisted exact legacy record; no inferred measure for whites or unknown records',()=>{
 assert.equal(recipeIngredientAmount(reference,{...egg,sourceKey:'01123'},12),'≈ 2 шт. (100 г)');
 assert.equal(recipeIngredientAmount(reference,{...egg,sourceKey:'01129',state:'cooked'},12),'≈ 2 шт. (100 г)');
 assert.equal(recipeIngredientAmount(reference,{...egg,sourceKey:'01124'},12),'100 г');
 assert.equal(recipeIngredientAmount(reference,{...egg,sourceKey:'01123',state:'cooked'},12),'100 г');
 assert.equal(recipeIngredientAmount(reference,egg,12),'100 г');
 assert.equal(recipeIngredientAmount({...legacy,id:'foreign'},egg,12),'100 г');
 assert.equal(recipeIngredientAmount(legacy,{...egg,name:'Белок яичный сырой'},12),'100 г');
 assert.equal(recipeIngredientAmount(legacy,{...egg,state:'cooked'},12),'100 г');
 assert.equal(recipeIngredientAmount(legacy,{...egg,unit:'piece',amount:'2.000'},12),'2 шт.');
});

test('new exact white-only component expresses approximate egg whites and original grams',()=>{
 assert.equal(recipeIngredientAmount({id:'V59_EGG_WHITE',referenceOnly:true},{...egg,sourceKey:'01124',amount:'132.000'},12),'≈ 4 белк. (132 г)');
 assert.equal(recipeIngredientAmount({id:'V59_EGG_WHITE',referenceOnly:true},{...egg,sourceKey:'01124',amount:'132.000'},6),'≈ 2 белк. (66 г)');
 assert.equal(recipeIngredientAmount({id:'V62_SHAKSHUKA',referenceOnly:true},{...egg,sourceKey:'01124',amount:'132.000'},12),'≈ 4 белк. (132 г)');
});
