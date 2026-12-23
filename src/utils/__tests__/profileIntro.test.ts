import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExerciseVisualSex, normalizeProfileIntroStatus, shouldShowProfileIntro } from '../profileIntro';
import { validateProfileFieldPatch } from '../profileFieldValidation';
import { buildOrdinaryProfileWritePayload, buildProfileDetailsPatch } from '../../services/profileService';

const at='2026-12-23T12:52:00Z';
test('intro shows only for pending accounts created from actual activation, after server support',()=>{
  assert.equal(shouldShowProfileIntro(at,'pending',at),true);
  assert.equal(shouldShowProfileIntro('2026-12-23T12:51:59Z','pending',at),false);
  for(const s of ['completed','skipped',null,undefined] as const) assert.equal(shouldShowProfileIntro(at,s,at),false);
  assert.equal(shouldShowProfileIntro(undefined,'pending',at),false);
  assert.equal(shouldShowProfileIntro(at,'pending',null),false);
  assert.equal(shouldShowProfileIntro('invalid','pending',at),false);
});
test('unknown or absent preference never infers sex',()=>{
  assert.equal(normalizeExerciseVisualSex(undefined),undefined);
  assert.equal(normalizeExerciseVisualSex('x'),undefined);
  assert.equal(normalizeExerciseVisualSex(null),null);
  assert.equal(normalizeExerciseVisualSex('male'),'male');
  assert.equal(normalizeExerciseVisualSex('female'),'female');
  assert.equal(normalizeProfileIntroStatus('unknown'),undefined);
});
test('private visual preference is separate from diet gender, protected flags, intro activation/status',()=>{
  assert.deepEqual(buildProfileDetailsPatch({firstName:'Анна',age:30,exerciseVisualSex:'female'}),{first_name:'Анна',age:30,exercise_visual_sex:'female'});
  assert.deepEqual(buildProfileDetailsPatch({exerciseVisualSex:null}),{exercise_visual_sex:null});
  assert.deepEqual(buildOrdinaryProfileWritePayload({exercise_visual_sex:'female',gender:'male',is_admin:true,profile_intro_status:'completed',profile_intro_activation_at:at}),{exercise_visual_sex:'female'});
  assert.throws(()=>validateProfileFieldPatch({exerciseVisualSex:'bogus'}));
  assert.doesNotThrow(()=>validateProfileFieldPatch({exerciseVisualSex:'female'}));
});
