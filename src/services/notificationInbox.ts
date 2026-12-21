import type { SupabaseClient } from '@supabase/supabase-js';

export type NotificationCategory = 'support' | 'messages' | 'news';
export interface ThreadMessage { id: string; text: string; isUser: boolean; date: string }
export interface AppNotification {
  id: string;
  title: string;
  message: string;
  date: string;
  category: NotificationCategory;
  isRead: boolean;
  isDeleted: boolean;
  isArchived: boolean;
}

export type NotificationAction = 'read' | 'unread' | 'trash' | 'restore';
type Flags = Pick<AppNotification, 'isRead' | 'isDeleted' | 'isArchived'>;
type Metadata = Record<string, unknown>;
type NotificationRow = {
  id: string; user_id: string; message: string | null; created_at: string;
  channel: string; explainability: Metadata | null; status: string;
};

export class NotificationInboxError extends Error {
  constructor(public readonly code: 'session' | 'unavailable' | 'conflict' | 'invalid') {
    super('Не удалось подтвердить действие с уведомлением');
  }
}
const ROW_FIELDS = 'id,user_id,message,created_at,channel,explainability,status';
const record = (value: unknown): value is Metadata => value !== null && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
function rowFor(value: unknown, owner: string, id?: string): NotificationRow {
  if (!record(value) || typeof value.id !== 'string' || value.user_id !== owner ||
      (id !== undefined && value.id !== id) || !date(value.created_at) ||
      typeof value.channel !== 'string' || typeof value.status !== 'string' ||
      (value.message !== null && typeof value.message !== 'string') ||
      (value.explainability !== null && !record(value.explainability))) {
    throw new NotificationInboxError('invalid');
  }
  return value as unknown as NotificationRow;
}
function flags(row: NotificationRow): Flags {
  const metadata = row.explainability;
  return {
    isRead: typeof metadata?.isRead === 'boolean' ? metadata.isRead : row.status === 'opened',
    isDeleted: metadata?.isDeleted === true,
    isArchived: metadata?.isArchived === true,
  };
}
function toNotification(row: NotificationRow): AppNotification {
  const category = row.explainability?.category ?? row.channel;
  return {
    id: row.id,
    title: typeof row.explainability?.title === 'string' ? row.explainability.title : 'Уведомление',
    message: row.message ?? '', date: row.created_at,
    category: category === 'support' || category === 'news' ? category : 'messages',
    ...flags(row),
  };
}
function actionPatch(action: NotificationAction): Partial<Flags> {
  switch (action) {
    case 'read': return { isRead: true };
    case 'unread': return { isRead: false };
    case 'trash': return { isDeleted: true, isArchived: false };
    case 'restore': return { isDeleted: false };
  }
}

/** Server authentication and an auth-change fence cover even A -> B -> A.
 * The row filter and RLS remain the authoritative backend boundary. */
async function withOwner<T>(client: SupabaseClient | null, owner: string, signal: AbortSignal | undefined,
  work: (client: SupabaseClient, verify: () => Promise<void>) => Promise<T>): Promise<T> {
  if (!client) throw new NotificationInboxError('unavailable');
  if (!owner || owner === 'null' || owner === 'undefined') throw new NotificationInboxError('session');
  let changed = false;
  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    // Check the event only; do not make auth API calls inside this callback.
    if (event === 'SIGNED_OUT' || session?.user.id !== owner) changed = true;
  });
  const ensureCurrent = () => {
    if (changed || signal?.aborted) throw new NotificationInboxError('session');
  };
  const verify = async () => {
    ensureCurrent();
    const { data, error } = await client.auth.getUser();
    ensureCurrent();
    if (error || data.user?.id !== owner) throw new NotificationInboxError('session');
  };
  try {
    await verify();
    const result = await work(client, verify);
    await verify();
    return result;
  } finally {
    subscription.unsubscribe();
  }
}

export function createNotificationInbox(client: SupabaseClient | null) {
  async function getRow(db: SupabaseClient, owner: string, id: string, signal?: AbortSignal): Promise<NotificationRow> {
    let query = db.from('notification_history').select(ROW_FIELDS).eq('id', id).eq('user_id', owner);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.maybeSingle();
    if (error) throw new NotificationInboxError('unavailable');
    if (!data) throw new NotificationInboxError('conflict');
    return rowFor(data, owner, id);
  }
  return {
    async getNotifications(owner: string, signal?: AbortSignal): Promise<AppNotification[]> {
      return withOwner(client, owner, signal, async db => {
        let query = db.from('notification_history').select(ROW_FIELDS).eq('user_id', owner).order('created_at', { ascending: false });
        if (signal) query = query.abortSignal(signal);
        const { data, error } = await query;
        if (error) throw new NotificationInboxError('unavailable');
        if (!Array.isArray(data)) throw new NotificationInboxError('invalid');
        return data.map(value => toNotification(rowFor(value, owner)));
      });
    },
    async changeNotification(owner: string, shown: AppNotification, action: NotificationAction, signal?: AbortSignal): Promise<AppNotification> {
      return withOwner(client, owner, signal, async db => {
        const patch = actionPatch(action);
        const keys = Object.keys(patch) as (keyof Flags)[];
        // The server locks the owner's row, checks expected flags and merges
        // only the requested flags. No private metadata is sent in a URL or
        // put back into the row from a stale browser snapshot.
        let rpc = db.rpc('update_own_notification_flags_v1', {
          p_notification_id: shown.id, p_action: action,
          p_expected_read: shown.isRead, p_expected_deleted: shown.isDeleted, p_expected_archived: shown.isArchived,
        });
        if (signal) rpc = rpc.abortSignal(signal);
        const { data, error } = await rpc;
        if (error?.code === '40001') throw new NotificationInboxError('conflict');
        if (error) throw new NotificationInboxError('unavailable');
        if (!data) throw new NotificationInboxError('conflict');
        const confirmed = toNotification(rowFor(data, owner, shown.id));
        if (!keys.every(key => confirmed[key] === patch[key])) throw new NotificationInboxError('invalid');
        return confirmed;
      });
    },
    async getThread(owner: string, id: string, signal?: AbortSignal): Promise<ThreadMessage[]> {
      return withOwner(client, owner, signal, async db => {
        const row = await getRow(db, owner, id, signal);
        if (toNotification(row).category !== 'support') throw new NotificationInboxError('invalid');
        const thread = row.explainability?.thread;
        if (thread !== undefined && thread !== null && !Array.isArray(thread)) throw new NotificationInboxError('invalid');
        if (Array.isArray(thread) && thread.length > 0) {
          if (!thread.every(item => record(item) && typeof item.id === 'string' && typeof item.text === 'string' &&
              typeof item.isUser === 'boolean' && date(item.date))) throw new NotificationInboxError('invalid');
          return thread as ThreadMessage[];
        }
        // Legacy histories can lack a separate thread. Show only the original
        // persisted notification; never create a message by opening a page.
        return row.message ? [{ id: row.id, text: row.message, isUser: false, date: row.created_at }] : [];
      });
    },
    async addNotification(owner: string, input: Omit<AppNotification, 'id' | 'date' | keyof Flags>, signal?: AbortSignal): Promise<AppNotification> {
      return withOwner(client, owner, signal, async db => {
        let query = db.from('notification_history').insert({
          user_id: owner, channel: input.category, message: input.message, status: 'delivered',
          explainability: { title: input.title, category: input.category, isRead: false, isDeleted: false, isArchived: false, thread: [] },
        }).select(ROW_FIELDS);
        if (signal) query = query.abortSignal(signal);
        const { data, error } = await query.single();
        if (error) throw new NotificationInboxError('unavailable');
        return toNotification(rowFor(data, owner));
      });
    },
  };
}
