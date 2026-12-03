// Wraps the existing isolated emulator fixture. No traffic is sent to Supabase.
export function installDiaryBasketFixture(stagingHost) {
  const request = window.fetch.bind(window);
  const storageKey = 'potok-android-ci-diary-rows';
  const userId = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const foodA = '10000000-1000-4000-8000-100000000001';
  const foodB = '10000000-1000-4000-8000-100000000002';
  const foods = [
    { id: foodA, canonical_food_id: foodA, name: 'Тестовое яблоко', calories: 60, protein: 1, fat: 2, carbs: 10, fiber: null },
    { id: foodB, canonical_food_id: foodB, name: 'Тестовая овсянка', calories: 360, protein: 12, fat: 8, carbs: 60, fiber: 5 },
  ].map((food) => ({ ...food, source: 'core', is_verified: true, is_searchable: true, unit: 'г' }));
  const state = {
    read: () => JSON.parse(sessionStorage.getItem(storageKey) ?? '[]'),
    writes: [], edits: 0, mode: 'reject', failReadback: false,
  };
  window.__potokAndroidBasketFixture = state;
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const table = url.pathname;
    if (url.hostname !== stagingHost ||
      !['/rest/v1/foods', '/rest/v1/food_diary_entries'].includes(table)) return request(input, init);
    const reply = (rows) => json(req.headers.get('accept')?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows);
    const value = (key) => url.searchParams.get(key)?.replace(/^eq\./, '');
    if (table.endsWith('/foods') && ['GET', 'HEAD'].includes(req.method)) {
      if (value('source') === 'user') return reply([]);
      let rows = foods;
      if (value('id')) rows = rows.filter((food) => food.id === value('id'));
      const search = url.searchParams.get('search_vector')?.split('.').pop()?.toLowerCase();
      if (search) rows = rows.filter((food) => food.name.toLowerCase().includes(search));
      return reply(rows);
    }
    const rows = state.read();
    if (table.endsWith('/food_diary_entries') && req.method === 'GET') {
      if (value('user_id') !== userId) return json({ message: 'Unexpected diary owner' }, 403);
      if (state.failReadback) return json({ message: 'Simulated offline' }, 503);
      const keyFilter = url.searchParams.get('idempotency_key');
      return reply(rows.filter((row) =>
        (!value('date') || row.date === value('date')) && (!keyFilter || keyFilter.includes(row.idempotency_key))));
    }
    if (table.endsWith('/food_diary_entries') && req.method === 'POST') {
      const body = await req.json();
      state.writes.push(Array.isArray(body) ? body.length : -1);
      if (!Array.isArray(body) || body.length !== 2 ||
        body.some((row) => row.user_id !== userId || row.meal_type !== 'breakfast')) {
        return json({ message: 'Basket must be submitted as a single two-row write' }, 422);
      }
      if (state.mode === 'reject') return json({ code: '23514', message: 'Simulated rejection of second row' }, 400);
      if (body.some((item) => rows.some((row) => row.idempotency_key === item.idempotency_key))) {
        return json({ code: '23505', message: 'Duplicate basket write' }, 409);
      }
      const inserted = body.map((row, i) => ({ ...row, id: '20000000-2000-4000-8000-20000000000' + (i + 1), created_at: new Date().toISOString() }));
      sessionStorage.setItem(storageKey, JSON.stringify([...rows, ...inserted]));
      if (state.mode === 'lose-response') {
        state.failReadback = true;
        throw new TypeError('Simulated network loss after commit');
      }
      return reply(inserted);
    }
    if (table.endsWith('/food_diary_entries') && req.method === 'PATCH') {
      const patch = await req.json();
      const index = rows.findIndex((row) => row.id === value('id') && row.user_id === value('user_id'));
      if (index < 0 || patch.user_id !== userId || patch.idempotency_key !== rows[index].idempotency_key) {
        return json({ message: 'Unexpected diary edit scope or key' }, 422);
      }
      rows[index] = { ...rows[index], ...patch };
      sessionStorage.setItem(storageKey, JSON.stringify(rows));
      state.edits++;
      return reply([rows[index]]);
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}
