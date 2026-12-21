import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { createNotificationInbox, NotificationInboxError } from '../notificationInbox';

const A = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_2 = '33333333-3333-4333-8333-333333333333';
const date = '2026-12-21T12:00:00Z';
const message = { id: 'm1', text: 'История', isUser: false, date };
const metadata = { title: 'Проверка', category: 'support', isRead: false, isDeleted: false, isArchived: false,
  thread: [message], trace: { text: 'Сохраняем: запятая, кавычки " и скобки ()' } };
type Row = { id: string; user_id: string; created_at: string; status: string; channel: string; message: string; explainability: null | Record<string, unknown> };
const row = (id: string, owner: string, title: string): Row => ({ id, user_id: owner, created_at: date, status: 'delivered', channel: 'support', message: title,
  explainability: { ...structuredClone(metadata), title } });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Mode = 'ready' | 'error' | 'conflict' | 'foreign' | 'missing' | 'invalid';
function fixture() {
  const rows = new Map<string, Row>([[ID_A, row(ID_A, A, 'A')], [ID_B, row(ID_B, B, 'B')], [ID_2, row(ID_2, A, 'other')]]);
  let owner = A;
  let mode: Mode = 'ready';
  let hook: ((method: string) => void | Promise<void>) | undefined;
  const calls: { method: string; url: URL; body: any }[] = [];
  const listeners = new Set<(event: string, session: any) => void>();
  const client = createClient('https://notification.test', 'fake-test-key', { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }, db: { retry: false }, global: { fetch: async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const flagRpc = url.pathname === '/rest/v1/rpc/update_own_notification_flags_v1';
    assert.ok(flagRpc || url.pathname === '/rest/v1/notification_history');
    const body = req.method !== 'GET' ? await req.json() : null;
    calls.push({ method: req.method, url, body });
    await hook?.(flagRpc ? 'RPC' : req.method);
    const queryOwner = url.searchParams.get('user_id')?.replace(/^eq\./, '');
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    const select = [...rows.values()].filter(r => r.user_id === owner && r.user_id === queryOwner && (!id || r.id === id));
    const single = req.headers.get('accept')?.includes('vnd.pgrst.object');
    const reply = (list: Row[]) => response(single ? list[0] ?? null : list);
    if (mode === 'error') return response({ message: 'Unavailable' }, 503);
    if (mode === 'missing') return response({ code: 'PGRST205', message: 'Missing table' }, 404);
    if (mode === 'foreign') return flagRpc ? response(rows.get(ID_B)!) : reply([rows.get(ID_B)!]);
    if (mode === 'invalid') return response({ invalid: true });
    if (req.method === 'GET') return reply(select);
    if (flagRpc) {
      assert.deepEqual(Object.keys(body), ['p_notification_id', 'p_action', 'p_expected_read', 'p_expected_deleted', 'p_expected_archived']);
      assert.equal(url.searchParams.toString(), '');
      const existing = rows.get(body.p_notification_id);
      if (!existing || existing.user_id !== owner) return response(null);
      const current = existing.explainability ?? {};
      const flags = { isRead: current.isRead ?? existing.status==='opened', isDeleted: current.isDeleted ?? false, isArchived: current.isArchived ?? false };
      const change = { read: {isRead:true}, unread:{isRead:false}, trash:{isDeleted:true,isArchived:false}, restore:{isDeleted:false} }[body.p_action as 'read'|'unread'|'trash'|'restore'];
      if (mode === 'conflict') { existing.explainability = {...current, concurrent: 'new metadata from device B'}; return response({ code:'40001',message:'conflict' },409); }
      if (!Object.entries(change).every(([key,val])=>flags[key as keyof typeof flags]===val)) existing.explainability = { ...current, ...change };
      return response({ ...existing, explainability: Object.fromEntries(Object.entries(existing.explainability??{}).filter(([k])=>['title','category','isRead','isDeleted','isArchived'].includes(k))) });
    }
    if (req.method === 'POST') {
      assert.equal(body.user_id, owner);
      return reply([{ ...row(ID_2, owner, body.message), ...body }]);
    }
    throw new Error('unexpected method');
  } } });
  const currentUser = () => ({ id: owner });
  const session = () => ({ user: currentUser(), access_token: 'fixture' });
  client.auth.getUser = (async () => ({ data: { user: currentUser() }, error: null })) as typeof client.auth.getUser;
  client.auth.getSession = (async () => ({ data: { session: session() }, error: null })) as typeof client.auth.getSession;
  client.auth.onAuthStateChange = ((listener: (event: string, session: any) => void) => {
    listeners.add(listener); return { data: { subscription: { unsubscribe: () => { listeners.delete(listener); } } } };
  }) as typeof client.auth.onAuthStateChange;
  return { rows, calls, inbox: createNotificationInbox(client), listeners,
    setMode: (next: Mode) => { mode = next; }, setHook: (next: typeof hook) => { hook = next; },
    switchOwner: (next: string) => { owner = next; for (const listener of listeners) listener('SIGNED_IN', session()); },
  };
}
const code = (expected: string) => (error: unknown) => error instanceof NotificationInboxError && error.code === expected;

test('successful empty result is distinct from error or missing table and retries are not poisoned', async () => {
  const f = fixture();
  assert.deepEqual((await f.inbox.getNotifications(A)).map(r => r.title), ['A', 'other']);
  for (const mode of ['error', 'missing'] as const) {
    f.setMode(mode); await assert.rejects(f.inbox.getNotifications(A), code('unavailable'));
  }
  f.setMode('ready'); f.rows.delete(ID_A); f.rows.delete(ID_2);
  assert.deepEqual(await f.inbox.getNotifications(A), []);
  f.switchOwner(B); assert.deepEqual((await f.inbox.getNotifications(B)).map(r => r.title), ['B']);
  assert.equal(f.listeners.size, 0);
});

test('one confirmed row update merges only flags and preserves message, thread, unknown metadata and another row', async () => {
  const f = fixture();
  const [shown] = await f.inbox.getNotifications(A);
  f.rows.get(ID_A)!.explainability!.later = 'server-added after list';
  f.rows.get(ID_A)!.message = 'server-updated original';
  const result = await f.inbox.changeNotification(A, shown, 'read');
  assert.equal(result.isRead, true); assert.equal(result.message, 'server-updated original');
  assert.deepEqual(f.rows.get(ID_A)!.explainability, { ...shownMetadata('A'), later: 'server-added after list', isRead: true });
  assert.equal(f.rows.get(ID_2)!.explainability!.isRead, false);
  assert.equal(f.rows.get(ID_B)!.explainability!.isRead, false);
  assert.equal(f.calls.filter(c=>c.url.pathname.includes('/rpc/')).length,1);
  const noOp = await f.inbox.changeNotification(A, shown, 'read');
  assert.equal(noOp.isRead, true);
  assert.equal(f.calls.filter(c=>c.url.pathname.includes('/rpc/')).length,2);
});
const shownMetadata = (title: string) => ({ ...metadata, title });

test('CAS handles concurrent JSONB change without overwriting; explicit reload gives new state', async () => {
  const f = fixture();
  const [shown] = await f.inbox.getNotifications(A);
  f.setMode('conflict');
  await assert.rejects(f.inbox.changeNotification(A, shown, 'trash'), code('conflict'));
  assert.equal(f.rows.get(ID_A)!.explainability!.isDeleted, false);
  assert.equal(f.rows.get(ID_A)!.explainability!.concurrent, 'new metadata from device B');
  f.setMode('ready');
  const [fresh] = await f.inbox.getNotifications(A);
  const trashed = await f.inbox.changeNotification(A, fresh, 'trash');
  assert.equal(trashed.isDeleted, true);
  assert.deepEqual(f.rows.get(ID_A)!.explainability!.thread, [message]);
  assert.equal(f.rows.get(ID_A)!.explainability!.concurrent, 'new metadata from device B');
  assert.equal((await f.inbox.changeNotification(A, trashed, 'restore')).isDeleted, false);
});

test('nullable metadata CAS and current status fallback on read do not lose other values', async () => {
  const f = fixture();
  const current = f.rows.get(ID_A)!; current.explainability = null; current.status = 'opened';
  const [shown] = await f.inbox.getNotifications(A);
  assert.equal(shown.isRead, true);
  assert.equal((await f.inbox.changeNotification(A, shown, 'unread')).isRead, false);
  assert.deepEqual(current.explainability, { isRead: false });
  assert.equal(f.calls.find(c=>c.url.pathname.includes('/rpc/'))?.url.searchParams.toString(),'');
});

test('foreign account mismatch, invalid response, and A -> B -> A during list never return private data', async () => {
  const f = fixture();
  await assert.rejects(f.inbox.getNotifications(B), code('session'));
  assert.equal(f.calls.length, 0);
  for (const mode of ['foreign', 'invalid'] as const) {
    f.setMode(mode); await assert.rejects(f.inbox.getNotifications(A), code('invalid'));
  }
  f.setMode('ready');
  f.setHook(() => { f.switchOwner(B); f.switchOwner(A); });
  await assert.rejects(f.inbox.getNotifications(A), code('session'));
  assert.equal(f.listeners.size,0);
  f.setHook(undefined); f.switchOwner(B);
  assert.deepEqual((await f.inbox.getNotifications(B)).map(r=>r.title),['B']);
});

test('account change rejects an operation, and unknown write outcome is not returned as success', async () => {
  const f = fixture();
  const [shown] = await f.inbox.getNotifications(A);
  f.switchOwner(B);
  await assert.rejects(f.inbox.changeNotification(A, shown, 'read'), code('session'));
  assert.equal(f.calls.filter(c=>c.url.pathname.includes('/rpc/')).length,0);
  f.switchOwner(A);
  f.setHook(method => { if(method==='RPC') f.setMode('error'); });
  await assert.rejects(f.inbox.changeNotification(A, shown, 'read'), code('unavailable'));
  assert.equal(f.rows.get(ID_A)!.explainability!.isRead, false);
  f.setHook(undefined); f.setMode('ready');
  assert.equal((await f.inbox.changeNotification(A, shown, 'read')).isRead,true);
});

test('legacy support history uses persisted original only, never writes on opening, failed read is not empty', async () => {
  const f = fixture();
  assert.deepEqual(await f.inbox.getThread(A, ID_A), [message]);
  f.rows.get(ID_A)!.explainability = { title: 'Legacy', category: 'support', thread: [] };
  assert.deepEqual(await f.inbox.getThread(A, ID_A), [{ id: ID_A, text: 'A', isUser: false, date }]);
  assert.equal(f.calls.filter(c=>c.method!=='GET').length,0);
  f.setMode('error'); await assert.rejects(f.inbox.getThread(A, ID_A),code('unavailable'));
  f.setMode('ready'); await assert.rejects(f.inbox.getThread(A, ID_B), code('conflict'));
});

test('in-app addNotification does not invent local success when server rejects insert', async () => {
  const f = fixture(); const input = { title: 'Test', category: 'news' as const, message: 'x' };
  f.setMode('error'); await assert.rejects(f.inbox.addNotification(A,input),code('unavailable'));
  f.setMode('ready'); assert.equal((await f.inbox.addNotification(A,input)).title,'Test');
  await assert.rejects(createNotificationInbox(null).getNotifications(A), code('unavailable'));
});
