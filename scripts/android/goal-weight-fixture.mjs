// Runs only in the debug WebView controlled by CI. No app code or real session is changed.
export function installGoalWeightFixture(stagingHost, id = '0bdf0804-0bdf-4080-a0bf-08040bdf0804') {
  const user = { id, aud: 'authenticated', role: 'authenticated', email: 'android-ci@example.invalid',
    app_metadata: {}, user_metadata: {}, created_at: '2020-01-01T00:00:00Z' };
  const enc = (obj) => btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const expires = Math.floor(Date.now() / 1000) + 3600;
  localStorage.setItem('sb-' + stagingHost.split('.')[0] + '-auth-token', JSON.stringify({
    access_token: enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ sub: id, exp: expires }) + '.Y2ktb25seQ',
    refresh_token: 'android-ci-offline', expires_at: expires, expires_in: 3600, token_type: 'bearer', user,
  }));
  localStorage.setItem('pin_offer_skipped_v2_' + id, 'true');
  const orig = window.fetch.bind(window);
  const day = new Date();
  const dayKey = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
  const waist = { id: 'waist', name: 'ТАЛИЯ', value: '81.25' };
  const existing = { id: 'fa15c091-26b8-4844-a9c5-c3a53381fb44', user_id: id, date: dayKey, day: dayKey, measurements: [waist] };
  const state = { current: [waist], history: [existing], rpcWrites: 0, currentWrites: 0, historyWrites: 0, goalWrites: 0, exportReads: 0 };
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
      if (table === 'measurement_history') {
        const after = url.searchParams.get('id')?.replace(/^gt\./, '');
        const limit = Number(url.searchParams.get('limit') ?? 200);
        return reply(state.history.filter((row) => !after || row.id > after)
          .sort((left, right) => left.id.localeCompare(right.id)).slice(0, limit));
      }
      return reply([]);
    }

    if (table === 'rpc/export_own_free_data_v1' && req.method === 'POST') {
      state.exportReads++;
      const sections = Object.fromEntries([
        'profile', 'goals', 'food_diary', 'native_food_diary', 'native_personal_labels',
        'future_diary', 'day_water_and_notes', 'food_entry_notes', 'personal_foods',
        'favorite_products', 'favorite_recipes', 'recipes', 'recipe_ingredients', 'recipe_notes',
        'workout_days', 'workout_entries', 'planned_workouts', 'workout_day_notes', 'workout_entry_notes',
        'personal_exercises', 'measurements', 'measurement_history', 'progress_photo_metadata',
        'exercise_media_metadata', 'habits', 'habit_history', 'support_cases', 'support_messages',
      ].map(section=>[section,{status:'ready',rows:[]}]));
      sections.profile.rows=[{name:'Проверка экспорта Android ★',fixture:'potok_android_export_fixture_v1'}];
      return json({version:1,ownerId:id,generatedAt:'2026-12-22T00:00:00Z',status:'ready',sections});
    }
    if (table === 'user_goals') state.goalWrites++;
    if (req.method === 'POST' && table === 'rpc/mutate_measurement_day_v1') {
      const row = await req.json();
      if (row.p_mode !== 'patch' || row.p_day !== dayKey || row.p_as_of !== dayKey ||
          row.p_expected_id !== null || row.p_expected_values !== null ||
          !Array.isArray(row.p_values) || row.p_values.length !== 1 || row.p_values[0]?.id !== 'weight' ||
          !Number.isFinite(Number(row.p_values[0]?.value)) || Number(row.p_values[0]?.value) <= 0) {
        return json({ message: 'Unexpected measurement patch' }, 422);
      }
      const patchIds = new Set(row.p_values.map((item) => item.id));
      const previous = state.history.find((item) => item.day === row.p_day);
      if (!previous) return json({ message: 'Expected one existing daily measurement' }, 422);
      const measurements = [...previous.measurements.filter((item) => !patchIds.has(item.id)), ...row.p_values];
      const saved = { ...previous, measurements };
      state.history = [saved, ...state.history.filter((item) => item.id !== saved.id)];
      state.current = [...state.current.filter((item) => !patchIds.has(item.id)), ...row.p_values];
      state.rpcWrites++;
      state.currentWrites++;
      state.historyWrites++;
      return json({ ...saved, current: state.current, deleted: false });
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}
