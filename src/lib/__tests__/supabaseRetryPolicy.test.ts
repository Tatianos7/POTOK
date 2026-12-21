import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { POTOK_POSTGREST_OPTIONS } from '../supabaseClient';

test('transient PostgREST failure returns to POTOK recovery without hidden SDK retries', async () => {
  let requests = 0;
  const client = createClient('https://potok-security-fixture.invalid', 'fixture-public-key', {
    db: POTOK_POSTGREST_OPTIONS,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async () => {
      requests += 1;
      return new Response(JSON.stringify({ code: 'PGRST002', message: 'Fixture unavailable' }), {
        status: 503, headers: { 'content-type': 'application/json' },
      });
    } },
  });
  const result = await client.from('user_profiles').select('user_id');
  assert.equal(result.status, 503);
  assert.equal(result.error?.code, 'PGRST002');
  assert.equal(requests, 1);
});
