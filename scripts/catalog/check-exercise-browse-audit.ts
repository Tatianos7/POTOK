import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Exercise, ExerciseCategory} from '../../src/types/workout';
import {exerciseContentMap} from '../../src/data/exerciseContent';
import {isMuscleKey} from '../../src/data/muscles/types';
import {getExerciseContentForExercise} from '../../src/utils/exerciseContentLookup';
import {deriveAvailableMuscles, filterExercisesForList, matchesExerciseBrowseCategory} from '../../src/utils/exerciseListFilters';
import {deriveAvailableEquipment, getExerciseEquipmentProfile, matchesExerciseEquipment} from '../../src/data/exerciseEquipment';

const baseline = JSON.parse(readFileSync(new URL('./exercise-muscle-audit-baseline.json',import.meta.url),'utf8')) as {
 activeRows:{id:string;name:string;category:string;contentId:string;before:string[]}[];
};
const categories:ExerciseCategory[]=['Плечи','Руки','Грудь','Спина','Ноги','Пресс','Кардио'].map((name,order)=>({id:name,name,order}));
const exercises:Exercise[]=baseline.activeRows.map(row=>({id:row.id,canonical_exercise_id:row.id,catalog_content_id:row.contentId,name:row.name,category_id:row.category,category:categories.find(c=>c.id===row.category)!,is_custom:false,muscles:row.before.map(name=>({id:name,name}))}));
const reachable = new Set<string>();
for(const ex of exercises){
  const content=getExerciseContentForExercise(ex);
  assert.ok(content,ex.name+' content');
  assert.ok(content.primary_muscles.length,ex.name+' primary');
  assert.ok([...content.primary_muscles,...content.secondary_muscles].every(isMuscleKey),ex.name+' valid keys');
  assert.equal(content.primary_muscles.filter(k=>content.secondary_muscles.includes(k)).length,0,ex.name+' overlapping exact muscle roles');
  assert.equal(content.technique_image_url,exerciseContentMap[ex.catalog_content_id!].technique_image_url,ex.name+' original technique path');
  assert.ok(categories.some(category=>matchesExerciseBrowseCategory(ex,category,'primary')),ex.name+' visible primary group');
}
let totalMuscleChips=0,totalEquipmentChips=0;
for(const category of categories){
  const direct=filterExercisesForList(exercises,'',new Set(),category,{restrictToCategory:true,muscleScope:'primary'});
  const broad=filterExercisesForList(exercises,'',new Set(),category,{restrictToCategory:true,muscleScope:'all'});
  assert.ok(direct.length>0,category.name);
  assert.ok(direct.every(ex=>broad.some(row=>row.id===ex.id)),category.name+' expanded scope must include primary');
  direct.forEach(ex=>reachable.add(ex.id));
  for(const scope of ['primary','all'] as const){
    const options={restrictToCategory:true,muscleScope:scope};
    const list=filterExercisesForList(exercises,'',new Set(),category,options);
    assert.equal(new Set(list.map(ex=>ex.id)).size,list.length,category.name+' no duplicate IDs');
    const muscleChips=deriveAvailableMuscles(exercises,category,options);
    for(const chip of muscleChips){
      const filtered=filterExercisesForList(exercises,'',new Set([chip.name]),category,options);
      assert.ok(filtered.length>0,category.name+': '+chip.name+' should not be a dead filter');
      assert.ok(filtered.every(ex=>list.some(row=>row.id===ex.id)),category.name+' filtered rows belong to displayed list');
    }
    totalMuscleChips+=muscleChips.length;
    for(const equipment of deriveAvailableEquipment(list)){
      const equipmentSelection=new Set([equipment.id]);
      const expected=list.filter(ex=>matchesExerciseEquipment(ex,equipmentSelection));
      // A compound equipment setup may require a second selected item. Empty
      // result for one piece alone is permitted, but exact conjunction must hold.
      const actual=filterExercisesForList(exercises,'',new Set(),category,{...options,selectedEquipment:equipmentSelection});
      assert.deepEqual(actual.map(ex=>ex.id),expected.map(ex=>ex.id),category.name+' equipment '+equipment.id);
      totalEquipmentChips++;
    }
  }
  console.log(`${category.name}: ${direct.length} primary / ${broad.length} with supporting`);
}
const rdl=exercises.find(ex=>ex.catalog_content_id==='romanian_deadlift')!;
const back=categories.find(c=>c.name==='Спина')!,legs=categories.find(c=>c.name==='Ноги')!;
assert.equal(matchesExerciseBrowseCategory(rdl,back,'primary'),false);
assert.equal(matchesExerciseBrowseCategory(rdl,back,'all'),true);
assert.equal(matchesExerciseBrowseCategory(rdl,legs,'primary'),true);
assert.ok(filterExercisesForList(exercises,'',new Set(['Большая ягодичная мышца']),legs,{restrictToCategory:true,muscleScope:'primary'}).some(ex=>ex.id===rdl.id));
assert.ok(filterExercisesForList(exercises,'',new Set(['Задняя поверхность бедра']),legs,{restrictToCategory:true,muscleScope:'primary'}).some(ex=>ex.id===rdl.id));
const cardio=categories.find(c=>c.name==='Кардио')!;
for(const exercise of exercises.filter(ex=>ex.category_id==='Кардио')){
 assert.ok(matchesExerciseBrowseCategory(exercise,cardio,'primary'));
 assert.ok(categories.filter(c=>c.id!==cardio.id).every(c=>!matchesExerciseBrowseCategory(exercise,c,'all')),exercise.name+' cardio modality');
}
console.log(`Checked ${exercises.length} exact active exercise identities; ${reachable.size} unique visible primary IDs; ${totalMuscleChips} scoped muscle chips; ${totalEquipmentChips} equipment checks. Equipment profiles known ${exercises.filter(ex=>getExerciseEquipmentProfile(ex)!==undefined).length}/${exercises.length}.`);
