/** Only this exact isolated preview exposes the Premium preference editor on Goals.
 * Free builds do not load its component, query, store, or mutate preferences. */
export function isStagingGoalPreferencesEnabledV18(env:Record<string,string|undefined>=import.meta.env){
 return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'
 &&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'
 &&env.VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT==='true'
 &&env.VITE_POTOK_STAGING_PERSONAL_CALENDAR==='true'
 &&env.VITE_POTOK_STAGING_GOAL_PREFERENCES==='true';
}
