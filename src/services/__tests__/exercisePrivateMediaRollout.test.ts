import test from 'node:test';
import assert from 'node:assert/strict';
import { isExercisePrivateMediaPreview } from '../exercisePrivateMediaRollout';
test('protected workout route is explicit staging preview only',()=>{
 const stage={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_POTOK_EXERCISE_PRIVATE_MEDIA_V1:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co'};
 assert.equal(isExercisePrivateMediaPreview(stage),true);
 for(const e of [{...stage,MODE:'mobile'},{...stage,MODE:'production'},{...stage,VITE_POTOK_EXERCISE_PRIVATE_MEDIA_V1:undefined},{...stage,VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'},{...stage,VITE_POTOK_STAGING_PREVIEW:'false'}])assert.equal(isExercisePrivateMediaPreview(e),false);
});
