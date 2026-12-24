import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exerciseExpansionCandidates as candidates, exerciseExpansionV1Candidates, exerciseExpansionV2Candidates, exerciseExpansionV3Candidates, exerciseExpansionV4Candidates, exerciseExpansionV5Candidates } from '../../data/exerciseExpansion/candidates';
import { bandEquipmentProfiles, matchesBandEquipment } from '../../data/exerciseExpansion/bandEquipment';
import { exerciseContentMap } from '../../data/exerciseContent';
import { exerciseContentMap as legacyExerciseContentMap } from '../../data/exerciseContentBase';
import { appendExerciseExpansionContent } from '../../data/exerciseExpansion/content';
import { reviewedExerciseMuscles } from '../../data/exerciseMuscleReview';
import { getExerciseContentForExercise } from '../exerciseContentLookup';
import { deriveAvailableMuscles, filterExercisesForList } from '../exerciseListFilters';
import { createDefaultSelectedExercise } from '../../components/SelectedExercisesEditor';
import { normalizeExerciseMuscleNames, normalizeMuscleNames } from '../muscleNormalizer';
import type { Exercise } from '../../types/workout';
import { hasMuscleMapPresentation } from '../../data/muscles/muscleMapRegions';
import { isMuscleKey } from '../../data/muscles/types';

function bound(id: string): Exercise {
  const c=candidates.find(x=>x.id===id)!;
  return {id:'01234567-1111-4111-8111-'+String(candidates.indexOf(c)).padStart(12,'0'),
    name:c.name, category_id:c.category, catalog_content_id:c.id, is_custom:false, muscles:[]};
}

test('every expansion card bound, unique, deliberately does not claim names in legacy lookup, images and muscles supported',()=>{
  assert.equal(exerciseExpansionV1Candidates.length,16);
  assert.equal(exerciseExpansionV2Candidates.length,41);
  assert.equal(exerciseExpansionV3Candidates.length,25);
  assert.equal(exerciseExpansionV4Candidates.length,12);
  assert.equal(exerciseExpansionV5Candidates.length,1);
  assert.equal(candidates.length,95);
  assert.equal(new Set(candidates.map(c=>c.id)).size,candidates.length);
  const names=candidates.flatMap(c=>[c.name,...c.aliases]).map(x=>x.trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' '));
  assert.equal(new Set(names).size,names.length,'new names and aliases must not duplicate across packages');
  const historical = appendExerciseExpansionContent({});
  for(const c of candidates) {
    // Historical candidate inputs still drive immutable migration generation.
    assert.deepEqual(historical[c.id].primary_muscles,c.primaryMuscles);
    assert.deepEqual(historical[c.id].secondary_muscles,c.secondaryMuscles);
    const card = getExerciseContentForExercise(bound(c.id));
    assert.equal(card?.exercise_id,c.id);
    const reviewed = reviewedExerciseMuscles[c.id];
    assert.deepEqual(card.primary_muscles,reviewed?.primary_muscles ?? c.primaryMuscles);
    assert.deepEqual(card.secondary_muscles,reviewed?.secondary_muscles ?? c.secondaryMuscles);
    assert.ok(card.primary_muscles.every(k=>!card.secondary_muscles.includes(k)));
    assert.ok([...card.primary_muscles,...card.secondary_muscles].every(k=>isMuscleKey(k)&&(k==='cardio'||hasMuscleMapPresentation(k))));
    assert.equal(card.default_metric_type,c.metricType);
    assert.ok(card.equipment && card.equipment!==c.equipment);
    assert.ok(c.sourceUrls.every(url=>url.startsWith('https://')));
    assert.ok(readFileSync('public'+c.techniqueImageUrl).subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
    assert.ok([...c.primaryMuscles,...c.secondaryMuscles].every(key=>isMuscleKey(key)&&hasMuscleMapPresentation(key)));
    const wrong={...bound(c.id), catalog_content_id:null};
    assert.equal(getExerciseContentForExercise(wrong),undefined);
    assert.equal(getExerciseContentForExercise({...bound(c.id), is_custom:true}),undefined);
  }
  assert.equal(exerciseContentMap.glute_bridge.exercise_id,'glute_bridge');
});

test('general grouping includes reviewed legacy and detailed glutes while exact filters distinguish primary targets',()=>{
  const ex=bound('side_lying_hip_abduction'), clamshell=bound('side_lying_clamshell'), thrust=bound('barbell_hip_thrust');
  const old:Exercise={id:'legacy',name:'Ягодичный мост',category_id:'legs',is_custom:false,catalog_content_id:'glute_bridge',muscles:[]};
  const items=[ex,clamshell,thrust,old];
  const cat={id:'legs',name:'Ноги',order:0};
  const names=deriveAvailableMuscles(items,cat).map(x=>x.name);
  assert.ok(names.includes('Большая ягодичная мышца') && names.includes('Средняя ягодичная мышца') && names.includes('Малая ягодичная мышца'));
  assert.deepEqual(filterExercisesForList(items,'',new Set(['Ягодичные мышцы']),cat).map(x=>x.id),items.map(x=>x.id));
  assert.deepEqual(filterExercisesForList(items,'',new Set(['Средняя ягодичная мышца']),cat).map(x=>x.id),[ex.id,clamshell.id]);
  assert.deepEqual(filterExercisesForList(items,'',new Set(['Большая ягодичная мышца']),cat).map(x=>x.id),[thrust.id,old.id]);
  assert.deepEqual(filterExercisesForList(items,'',new Set(['Малая ягодичная мышца']),cat).map(x=>x.id),[ex.id]);
});

test('explicit alias search and safe default metrics for new rows, no custom borrowing',()=>{
  const hip=bound('barbell_hip_thrust'), clam=bound('side_lying_clamshell'), press=bound('supine_single_leg_abdominal_press');
  assert.deepEqual(filterExercisesForList([hip,clam],'хип-траст',new Set()).map(x=>x.id),[hip.id]);
  assert.equal(filterExercisesForList([{...hip,is_custom:true}],'хип-траст',new Set()).length,0);
  assert.equal(createDefaultSelectedExercise(hip).metricType,'weight');
  assert.equal(createDefaultSelectedExercise(hip).weight,0);
  assert.equal(createDefaultSelectedExercise(clam).metricType,'bodyweight');
  assert.equal(createDefaultSelectedExercise(press).metricType,'time');
  assert.equal(createDefaultSelectedExercise(press).sets,1);
});

test('explicit deep muscle label survives new exercise reads while legacy normalizer stays compatible',()=>{
  assert.deepEqual(normalizeMuscleNames(['Поперечная мышца живота']),['Поперечная']);
  assert.deepEqual(normalizeExerciseMuscleNames(['Поперечная мышца живота','transversus_abdominis','Большая ягодичная мышца']),
    ['Поперечная мышца живота','Большая ягодичная мышца']);
});

test('v2 exact names and aliases find one own card each; equipment, muscle mapping, technique and zero-load defaults are coherent',()=>{
  const ex=exerciseExpansionV2Candidates.map(c=>bound(c.id));
  for (const c of exerciseExpansionV2Candidates) {
    const row=bound(c.id), card=getExerciseContentForExercise(row)!;
    assert.ok(card.start_position && card.execution && card.mistakes?.length && card.breathing && card.safety);
    assert.ok(c.primaryMuscles.length && c.primaryMuscles.every(k=>!c.secondaryMuscles.includes(k)));
    assert.ok(filterExercisesForList(ex,c.name,new Set()).some(e=>e.id===row.id),c.name);
    for(const alias of c.aliases) {
      assert.ok(filterExercisesForList(ex,alias,new Set()).some(e=>e.id===row.id),alias);
    }
    const selected=createDefaultSelectedExercise(row);
    assert.equal(selected.metricType,c.metricType,c.id);
    assert.equal(selected.weight,0,c.id);
  }
  assert.equal(createDefaultSelectedExercise(bound('farmer_walk')).metricType,'distance');
  assert.equal(createDefaultSelectedExercise(bound('assisted_pull_up')).metricType,'bodyweight');
  assert.equal(createDefaultSelectedExercise(bound('assisted_dip')).metricType,'bodyweight');
  assert.equal(createDefaultSelectedExercise(bound('side_plank_knees')).metricType,'time');
  assert.equal(getExerciseContentForExercise(bound('hannibal_push_up'))?.primary_muscles[0],'triceps');
  assert.ok(filterExercisesForList(ex,'отжимания каннибала',new Set()).some(e=>e.catalog_content_id==='hannibal_push_up'));
});

test('band expansion has distinct exact identities and usable equipment profiles',()=>{
  const bandCards=candidates.filter(c=>c.equipment==='resistance_band');
  assert.equal(bandCards.length,34);
  assert.equal(Object.keys(bandEquipmentProfiles).length,34);
  const items=exerciseExpansionV3Candidates.map(c=>bound(c.id));
  for (const c of bandCards) {
    const card=getExerciseContentForExercise(bound(c.id));
    assert.deepEqual(card?.band_equipment,bandEquipmentProfiles[c.id]);
    assert.ok(card?.equipment?.toLowerCase().includes('резинка'));
    assert.equal(card?.default_metric_type,'bodyweight');
  }
  for(const c of exerciseExpansionV3Candidates) {
    const ex=bound(c.id);
    assert.ok(filterExercisesForList(items,c.name,new Set()).some(row=>row.id===ex.id));
    for (const alias of c.aliases) assert.ok(filterExercisesForList(items,alias,new Set()).some(row=>row.id===ex.id),alias);
    assert.ok(c.primaryMuscles.length && c.primaryMuscles.every(k=>!c.secondaryMuscles.includes(k)));
  }
  const eligible=(kinds: ('mini_loop'|'long_band')[],externalAnchor:boolean,stableSeat:boolean)=>
    bandCards.filter(c=>matchesBandEquipment(bandEquipmentProfiles[c.id],{kinds,externalAnchor,stableSeat})).map(c=>c.id);
  const self=eligible(['long_band'],false,false);
  assert.ok(self.includes('seated_band_row') && self.includes('long_band_romanian_deadlift'));
  assert.ok(!self.includes('band_lat_pulldown') && !self.includes('band_face_pull'));
  assert.ok(eligible(['long_band'],true,false).includes('band_lat_pulldown'));
  const miniOnly=eligible(['mini_loop'],false,false);
  assert.ok(miniOnly.includes('band_glute_bridge') && miniOnly.includes('mini_band_monster_walk'));
  assert.ok(!miniOnly.includes('seated_mini_band_hip_abduction') && !miniOnly.includes('band_lat_pulldown'));
  assert.ok(eligible(['mini_loop'],false,true).includes('seated_mini_band_hip_abduction'));
  assert.equal(matchesBandEquipment(undefined,{kinds:['long_band'],externalAnchor:true,stableSeat:true}),false);
});

test('cardio expansion defaults to actual time or distance, binds media and distinguishes legacy stair and bicycle cards',()=>{
  const ex=exerciseExpansionV4Candidates.map(c=>bound(c.id));
  for (const c of exerciseExpansionV4Candidates) {
    const row=bound(c.id), card=getExerciseContentForExercise(row)!;
    assert.equal(card.category,'cardio');
    assert.ok(card.technique_image_url.endsWith('/exercises/cardio/'+c.id+'.png'));
    assert.ok(card.start_position && card.execution && card.mistakes?.length && card.breathing && card.safety);
    assert.ok(c.primaryMuscles.length && c.primaryMuscles.every(k=>!c.secondaryMuscles.includes(k)));
    assert.ok(filterExercisesForList(ex,c.name,new Set()).some(e=>e.id===row.id),c.name);
    for(const alias of c.aliases) assert.ok(filterExercisesForList(ex,alias,new Set()).some(e=>e.id===row.id),alias);
    const selected=createDefaultSelectedExercise(row);
    assert.equal(selected.metricType,c.metricType,c.id);
    assert.ok(c.metricType==='distance' || c.metricType==='time',c.id);
    assert.equal(selected.metricUnit,c.metricType==='distance'?'км':'мин',c.id);
    assert.equal(selected.weight,0,c.id);
    assert.equal(selected.sets,1,c.id);
    assert.equal(selected.reps,1,c.id);
  }
  assert.equal(getExerciseContentForExercise(bound('stair_climbing'))?.exercise_id,'stair_climbing');
  assert.equal(getExerciseContentForExercise({name:'Ходьба по лестнице',category:'cardio'})?.exercise_id,'stepper');
  assert.equal(getExerciseContentForExercise({name:'Велосипед',category:'abs'})?.exercise_id,'bicycle_crunch');
  assert.equal(getExerciseContentForExercise({name:'Бег на дорожке',category:'cardio'})?.technique_image_url,'');
  assert.ok(getExerciseContentForExercise(bound('skater_steps'))?.technique_image_url.endsWith('/exercises/cardio/skater_steps.png'));
});

test('gymnastics bridge is a distinct reviewed back mobility card, not the legacy glute bridge or old unbound identity',()=>{
  const ex=bound('gymnastics_bridge');
  const card=getExerciseContentForExercise(ex)!;
  assert.equal(card.category,'back');
  assert.equal(card.exercise_id,'gymnastics_bridge');
  assert.equal(card.default_metric_type,'time');
  assert.match(card.safety!,/Продвинутый/);
  assert.match(card.safety!,/не упражнение для лечения спины/);
  assert.equal(getExerciseContentForExercise({name:'Мостик',category:'legs'})?.exercise_id,'glute_bridge');
  assert.equal(getExerciseContentForExercise({...ex,catalog_content_id:null}),undefined);
  const category={id:'back',name:'Спина',order:1};
  assert.ok(deriveAvailableMuscles([ex],category).some(m=>m.name==='Разгибатели спины'));
  assert.ok(filterExercisesForList([ex],'Гимнастический мостик',new Set(['Разгибатели спины']),category).some(e=>e.id===ex.id));
  const selected=createDefaultSelectedExercise(ex);
  assert.equal(selected.metricType,'time');
  assert.equal(selected.weight,0);
});


test('reviewed training classification is separate from unchanged media identity and no role is duplicated',()=> {
  const rdl = getExerciseContentForExercise({catalog_content_id:'romanian_deadlift'})!;
  assert.equal(rdl.category,'back');
  assert.equal(rdl.reviewed_training_category,'legs');
  assert.equal(rdl.technique_image_url,'/exercises/back/romanian_deadlift.png');
  assert.deepEqual(rdl.primary_muscles,['hamstrings','gluteus_maximus']);
  assert.ok(rdl.secondary_muscles.includes('erectors'));
  assert.ok(!rdl.primary_muscles.includes('erectors'));
  const historical = appendExerciseExpansionContent(legacyExerciseContentMap);
  assert.deepEqual(Object.keys(exerciseContentMap).sort(),Object.keys(historical).sort());
  for(const [id, old] of Object.entries(historical)) {
    const {primary_muscles: _p, secondary_muscles: _s, reviewed_training_category: _c, ...rest} = exerciseContentMap[id];
    const {primary_muscles: _oldP, secondary_muscles: _oldS, ...oldRest} = old;
    assert.deepEqual(rest,oldRest,id+' identity, equipment, technique and media unchanged');
  }
  for(const [id, review] of Object.entries(reviewedExerciseMuscles)) {
    const card=exerciseContentMap[id];
    assert.ok(card,id);
    assert.deepEqual(card.primary_muscles,review.primary_muscles,id);
    assert.deepEqual(card.secondary_muscles,review.secondary_muscles,id);
    assert.equal(card.reviewed_training_category,review.reviewed_training_category,id);
    assert.ok(card.primary_muscles.length,id);
    assert.equal(new Set(card.primary_muscles).size,card.primary_muscles.length,id);
    assert.equal(new Set(card.secondary_muscles).size,card.secondary_muscles.length,id);
    assert.ok(card.primary_muscles.every(k=>!card.secondary_muscles.includes(k)),id);
  }
  for(const id of ['dumbbell_romanian_deadlift','smith_romanian_deadlift','long_band_romanian_deadlift']) {
    assert.ok(exerciseContentMap[id].primary_muscles.includes('hamstrings'));
    assert.ok(exerciseContentMap[id].primary_muscles.includes('gluteus_maximus'));
    assert.ok(exerciseContentMap[id].secondary_muscles.includes('erectors'));
  }
  for(const id of ['treadmill_running','outdoor_cycling','ski_erg']) {
    assert.ok(exerciseContentMap[id].primary_muscles.includes('cardio'),id);
    assert.ok(exerciseContentMap[id].primary_muscles.length>1,id);
  }
});
