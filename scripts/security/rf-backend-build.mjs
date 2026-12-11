// Validation for isolated, explicitly requested builds. Legacy modes stay unchanged.
const modes = new Map([
  ['rf-staging-web', 'staging'], ['rf-production-web', 'production'],
  ['rf-staging-mobile', 'staging'], ['rf-production-mobile', 'production'],
]);
export const rfBackendTierForMode = mode => modes.get(mode) ?? null;
const fail = reason => { throw new Error('POTOK RF build configuration: ' + reason); };

function requireCustomOrigin(value) {
  if (typeof value !== 'string' || value.trim() !== value) fail('missing or malformed backend origin');
  let url;
  try { url = new URL(value); } catch { fail('invalid backend origin'); }
  if (url.protocol !== 'https:' || url.origin !== value || !url.hostname.includes('.') ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(url.hostname) ||
      /^\d+(?:\.\d+){3}$/.test(url.hostname) ||
      /(?:^|\.)supabase\.(?:co|com|net)$/.test(url.hostname)) {
    fail('use a canonical dedicated HTTPS hostname (no path or hosted Supabase domain)');
  }
  return value;
}
function checkPublicKey(key) {
  if (typeof key === 'string' && /^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) return;
  if (typeof key === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) {
    try {
      if (JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'anon') return;
    } catch { /* Do not print key material. */ }
  }
  fail('a public/anon client key is required; no server or service-role key');
}
export function validateRfBackendBuild(mode, env) {
  const tier = rfBackendTierForMode(mode);
  if (!tier) return null;
  const staging = requireCustomOrigin(env.POTOK_RF_STAGING_ORIGIN);
  const production = requireCustomOrigin(env.POTOK_RF_PRODUCTION_ORIGIN);
  if (staging === production) fail('staging and production must have distinct origins');
  const expected = tier === 'staging' ? staging : production;
  if (requireCustomOrigin(env.VITE_SUPABASE_URL) !== expected) fail('backend does not match the selected environment');
  checkPublicKey(env.VITE_SUPABASE_ANON_KEY);
  return tier;
}
