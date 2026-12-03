// Isolated diary rows representing yesterday's breakfast. The catalog fixture
// has different nutrition data, so recalculating the copy would fail the smoke test.
export function installDiaryCopyFixture(stagingHost) {
  const request = window.fetch.bind(window);
  const scope = 'potok-android-ci-copy-';
  const userId = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
  const dateKey = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const todayDate = dateKey(now);
  const sourceDate = dateKey(yesterday);
  const read = (key) => JSON.parse(sessionStorage.getItem(scope + key) ?? '[]');
  const write = (key, value) => sessionStorage.setItem(scope + key, JSON.stringify(value));
  const sources = ['Яблоко на завтрак', 'Овсянка на завтрак', 'Не выбранный продукт'].map((product_name, i) => ({
    id: '30000000-3000-4000-8000-30000000000' + (i + 1), user_id: userId, date: sourceDate,
    meal_type: 'breakfast', canonical_food_id: '10000000-1000-4000-8000-10000000000' + (i + 1),
    product_name, calories: [71, 151, 1][i], protein: [2, 6, 1][i], fat: [3, 5, 1][i], carbs: [13, 30, 1][i],
    fiber: i === 0 ? null : 6, weight: [125, 50, 20][i], base_unit: 'г', display_unit: i === 0 ? 'кг' : 'г',
    display_amount: [0.125, 50, 20][i], idempotency_key: 'original-' + i, created_at: sourceDate + 'T09:00:00Z',
  }));
  const otherMeal = {
    ...sources[2], id: '30000000-3000-4000-8000-300000000004', date: todayDate, meal_type: 'lunch',
    product_name: 'Уже записанный обед', idempotency_key: 'existing-lunch',
  };
  const state = {
    read: () => read('rows'), notes: () => read('notes'), sources, todayDate, sourceDate,
    mode: 'reject', failReadback: false, writes: [], noteWrites: 0,
    seed: () => {
      sessionStorage.setItem(scope + 'active', '1');
      write('rows', [...sources, otherMeal]);
      write('notes', [{ user_id: userId, meal_entry_id: sources[0].id, text: 'Моя заметка о завтраке' }]);
    },
  };
  window.__potokAndroidCopyFixture = state;
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const table = url.pathname;
    if (!sessionStorage.getItem(scope + 'active') || url.hostname !== stagingHost ||
      !['/rest/v1/food_diary_entries', '/rest/v1/meal_entry_notes'].includes(table)) return request(input, init);
    const eq = (key) => url.searchParams.get(key)?.replace(/^eq\./, '');
    const inFilter = (key, value) => !url.searchParams.has(key) || url.searchParams.get(key).includes(value);
    const rows = state.read();
    const notes = state.notes();
    if (table.endsWith('/meal_entry_notes')) {
      if (req.method === 'GET') return json(notes.filter((row) =>
        row.user_id === eq('user_id') && inFilter('meal_entry_id', row.meal_entry_id)));
      if (req.method === 'POST' && req.headers.get('prefer')?.includes('resolution=ignore-duplicates')) {
        const batch = await req.json();
        if (!Array.isArray(batch) || !batch.every((note) => note.user_id === userId && rows.some((row) =>
          row.id === note.meal_entry_id && row.date === todayDate))) {
          return json({ message: 'Unexpected copy note destination' }, 403);
        }
        state.noteWrites++;
        write('notes', [...notes, ...batch.filter((note) => !notes.some((old) => old.meal_entry_id === note.meal_entry_id))]);
        return new Response(null, { status: 201 });
      }
      return json({ message: 'Refused unexpected note request' }, 403);
    }
    if (req.method === 'GET') {
      if (eq('user_id') !== userId) return json({ message: 'Unexpected diary owner' }, 403);
      if (state.failReadback && url.searchParams.has('idempotency_key')) return json({ message: 'Simulated offline' }, 503);
      return json(rows.filter((row) => (!eq('date') || row.date === eq('date'))
        && (!eq('meal_type') || row.meal_type === eq('meal_type'))
        && inFilter('id', row.id) && inFilter('idempotency_key', row.idempotency_key)));
    }
    if (req.method === 'POST') {
      const body = await req.json();
      state.writes.push(Array.isArray(body) ? body.length : -1);
      if (!Array.isArray(body) || body.length !== 2 ||
        body.some((row) => row.user_id !== userId || row.meal_type !== 'breakfast' || row.date !== todayDate)) {
        return json({ message: 'Copy must insert just the two selected products together' }, 422);
      }
      if (state.mode === 'reject') return json({ code: '23514', message: 'Simulated rejection of second copy row' }, 400);
      if (body.some((item) => rows.some((row) => row.idempotency_key === item.idempotency_key))) {
        return json({ code: '23505', message: 'Duplicate copy write' }, 409);
      }
      const inserted = body.map((row, i) => ({ ...row, id: '40000000-4000-4000-8000-40000000000' + (i + 1), created_at: new Date().toISOString() }));
      write('rows', [...rows, ...inserted]);
      if (state.mode === 'lose-response') {
        state.failReadback = true;
        throw new TypeError('Simulated network loss after copy');
      }
      return json(inserted);
    }
    return json({ message: 'No network writes in Android CI' }, 403);
  };
}
