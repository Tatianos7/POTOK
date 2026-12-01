/** Premium generation stays unavailable in the main app until a separately reviewed release. */
export function isGenerationEnabled(env: Record<string, string | undefined> = import.meta.env): boolean {
  return env.MODE === 'staging-preview'
    && env.VITE_POTOK_STAGING_PREVIEW === 'true'
    && env.VITE_SUPABASE_URL === 'https://ozidryfvhkcbtpnulakq.supabase.co'
    && env.VITE_POTOK_STAGING_GENERATION_ENABLED === 'true';
}
