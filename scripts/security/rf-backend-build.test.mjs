import assert from 'node:assert/strict';
import test from 'node:test';
import { validateRfBackendBuild as validate } from './rf-backend-build.mjs';

const staging = 'https://qa-api.potok.invalid', production = 'https://api.potok.invalid';
const env = {POTOK_RF_STAGING_ORIGIN: staging, POTOK_RF_PRODUCTION_ORIGIN: production,
  VITE_SUPABASE_URL: staging, VITE_SUPABASE_ANON_KEY: 'sb_publishable_ThisKeyIsForFixturesOnly'};
const jwt = role => 'a.' + Buffer.from(JSON.stringify({role})).toString('base64url') + '.c';

test('legacy modes preserve the original connection handling', () => {
  for (const mode of ['production', 'mobile', 'staging-preview', 'development']) assert.equal(validate(mode, {}), null);
});
for (const platform of ['web','mobile']) {
  test(platform + ': strict modes accept only the selected backend', () => {
    assert.equal(validate('rf-staging-' + platform, env), 'staging');
    assert.equal(validate('rf-production-' + platform, {...env,VITE_SUPABASE_URL:production}), 'production');
    assert.throws(() => validate('rf-production-' + platform, env), /backend does not match/);
    assert.throws(() => validate('rf-staging-' + platform, {...env,VITE_SUPABASE_URL:production}), /backend does not match/);
  });
}
test('rejects shared, missing, noncanonical and hosted-Supabase addresses', () => {
  assert.throws(() => validate('rf-staging-web', {...env,POTOK_RF_PRODUCTION_ORIGIN:staging}), /distinct/);
  for (const url of [undefined, 'http://api.potok.invalid','https://api.potok.invalid/',
    'https://api.potok.invalid?x=1', 'https://user@api.potok.invalid', 'https://127.0.0.1',
    'https://previous.supabase.co','https://previous-staging.supabase.co']) {
    assert.throws(() => validate('rf-staging-web', {...env,POTOK_RF_STAGING_ORIGIN:url,VITE_SUPABASE_URL:url}), /configuration/);
  }
});
test('public client keys accepted; privileged and malformed keys rejected without printing them', () => {
  assert.equal(validate('rf-staging-web', {...env,VITE_SUPABASE_ANON_KEY:jwt('anon')}), 'staging');
  for (const key of [jwt('service_role'),'sb_secret_this_cannot_appear','a.invalid.c',undefined]) {
    assert.throws(() => validate('rf-staging-web', {...env,VITE_SUPABASE_ANON_KEY:key}), /public\/anon client key/);
  }
});
