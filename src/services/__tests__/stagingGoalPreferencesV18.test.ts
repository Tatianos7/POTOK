import test from 'node:test';
import assert from 'node:assert/strict';
import {isStagingGoalPreferencesEnabledV18} from '../stagingGoalPreferencesV18';
const env={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co',VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT:'true',VITE_POTOK_STAGING_PERSONAL_CALENDAR:'true',VITE_POTOK_STAGING_GOAL_PREFERENCES:'true'};
test('preferences editor only on exact opted-in staging preview',()=>{
 assert(isStagingGoalPreferencesEnabledV18(env));
 for(const k of Object.keys(env))assert(!isStagingGoalPreferencesEnabledV18({...env,[k]:'false'}));
 assert(!isStagingGoalPreferencesEnabledV18({...env,VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}));
 assert(!isStagingGoalPreferencesEnabledV18({...env,MODE:'mobile'}));
 assert(!isStagingGoalPreferencesEnabledV18({}));
});
