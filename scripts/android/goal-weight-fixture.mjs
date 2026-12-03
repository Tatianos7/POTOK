// Runs only in the debug WebView controlled by CI. No app code or real session is changed.
export function installGoalWeightFixture(stagingHost) {
  const id = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const user = { id, aud: 'authenticated', role: 'authenticated', email: 'android-ci@example.invalid',
    app_metadata: {}, user_metadata: {}, created_at: '2020-01-01T00:00:00Z' };
  const enc = (obj) => btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const expires = Math.floor(Date.now() / 1000) + 3600;
  localStorage.setItem('sb-' + stagingHost.split('.')[0] + '-auth-token', JSON.stringify({
    access_token: enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ sub: id, exp: expires }) + '.Y2ktb25seQ',
    refresh_token: 'android-ci-offline', expires_at: expires, expires_in: 3600, token_type: 'bearer', user,
  }));
  localStorage.setItem('pin_offer_skipped_v1', 'true');
  const orig = window.fetch.bind(window);
  const state = { current: [], history: [], currentWrites: 0, historyWrites: 0, goalWrites: 0 };
  window.__potokAndroidGoalFixture = state;
  const goal = {
    user_id: id, goal_type: 'Похудение', current_weight: 80, target_weight: 70, start_date: '2020-01-01',
    bmr: 1550, tdee: 2100, calories: 1760, protein: 120, fat: 56, carbs: 194,
  };
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    // Never let a CI request hit Supabase (including Production).
    if (!url.hostname.endsWith('.supabase.co')) return orig(input, init);
    if (url.hostname !== stagingHost) return json({ message: 'Unexpected Supabase host' }, 403);
    if (url.pathname === '/auth/v1/user' && req.method === 'GET') return json(user);
    if (!url.pathname.startsWith('/rest/v1/')) return json({ message: 'Not part of Android fixture' }, 404);
    const table = url.pathname.slice('/rest/v1/'.length);
    const reply = (rows) => json(req.headers.get('accept')?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows);

    if (req.method === 'GET') {
      if (table === 'user_goals') return reply([goal]);
      if (table === 'user_measurements') return reply([{ user_id: id, measurements: state.current, photos: [], additional_photos: [] }]);
      if (table === 'measurement_history') return reply(state.history);
      return reply([]);
    }

    if (table === 'user_goals') state.goalWrites++;
    if (req.method === 'POST' && ['user_measurements', 'measurement_history'].includes(table)) {
      const row = await req.json();
      if (row.user_id !== id || !Array.isArray(row.measurements)) return json({ message: 'Unexpected measurement write' }, 422);
      if (table === 'user_measurements') {
        state.current = row.measurements;
        state.currentWrites++;
      } else {
        state.history = [row, ...state.history.filter((previous) => previous.id !== row.id)];
        state.historyWrites++;
      }
      return reply([{ user_id: id }]);
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}
