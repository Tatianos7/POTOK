/**
 * Browser storage is not encrypted. On a confirmed logout we remove private
 * snapshots; mixed legacy stores may contain the only copy of offline edits.
 * Never silently discard them on session expiry or a cross-tab account change.
 */
type StorageLike = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;
type CacheKind = 'snapshot' | 'may-contain-local-work';
type CacheMatch = { kind: CacheKind; owner: string | null };

// Only known POTOK keys. Do not clear the origin wholesale (public catalog,
// theme, Supabase's auth state, PIN enrollment and cleanup receipts are separate).
const snapshots = [
  'profile_cache_v1_', 'potok_user_avatar_', 'potok_measurement_history_',
  'potok_progress_snapshot_', 'potok_progress_trends_',
  'potok_coach_settings_confirmed_v1_', 'recent_food_searches_', 'workout_pr_',
  'custom_exercises_',
  'profile_privilege_quarantine_v1_',
];
const mixed = [
  'potok_daily_meals_', 'potok_workout_entries_', 'potok_measurements_',
  'goal_', 'potok_goal_macro_draft_v1_', 'profile_pending_v1_', 'potok_user_products_v1_',
  'potok_voice_settings_', 'potok_recipe_notes_', 'potok_recipe_images_',
  'potok_recipe_local_draft_images_v1_',
  'potok_legacy_day_metadata_', 'payment_history_',
  'potok_progress_daily_goal_preferences_',
  'potok:recipe-analyzer-draft:v1:', 'potok:manual-food:pending:v1:',
  'potok:workout-add:v1:', 'potok:workout-repeat:v1:', 'potok:workout-complete-plan:v1:',
  'potok:label-reuse:v1:',
];
const unscopedSnapshots = new Set([
  'potok_user', 'potok_token', 'potok_cross_tab_event', 'potok_food_diary_changed',
  'coach_decision_history', 'coach_ignore_count', 'coach_silence_until', 'coach_last_nudge_at',
  'voice_silence_until', 'voice_last_spoken_at', 'voice_ignore_count', 'voice_demo_week', 'voice_demo_used',
  'coach_request_last_at',
]);
let activeOwner: string | null | undefined;

export function getPrivateDeviceOwner(): string | null { return activeOwner ?? null; }

/** Before an AuthProvider is bound, stand-alone service/test callers work as before. */
export function canAccessPrivateDeviceCache(owner: string): boolean {
  return activeOwner === undefined || activeOwner === owner;
}

const ownerFrom = (rest: string): string => rest.split(/[_:]/, 1)[0];
const snapshotSpecial = (key: string) => {
  const match = key.match(/^potok_progress_dashboard_[^_]+_([^_]+)_/);
  if (match) return match[1];
  const support = key.match(/^potok_measurements_day_support_(?:measurement_history|measurement_photo_history)_(.+)$/);
  return support?.[1] ?? null;
};
function classify(key: string): CacheMatch | null {
  if (unscopedSnapshots.has(key) || /^program_(?:delivery|ux)_/.test(key) ||
      /^(?:voice_daily_count_|coach_nudge_count_|coach_request_count_)/.test(key)) {
    return { kind: 'snapshot', owner: null };
  }
  // An operation key contains raw owner/portion details as well as a replay ID;
  // treat it as pending, not a disposable cache.
  if (key.startsWith('potok_diary_add_intent_v1:')) {
    try {
      const owner: unknown = JSON.parse(key.slice('potok_diary_add_intent_v1:'.length))[0];
      if (typeof owner === 'string') return { kind: 'may-contain-local-work', owner };
    } catch { /* unknown key must not be deleted */ }
  }
  const special = snapshotSpecial(key);
  if (special) return { kind: 'snapshot', owner: special };
  // Match exact prefixes first; e.g. potok_measurements_day_support is not a measurement value.
  for (const prefix of snapshots) if (key.startsWith(prefix)) return { kind: 'snapshot', owner: ownerFrom(key.slice(prefix.length)) };
  for (const prefix of mixed) if (key.startsWith(prefix)) return { kind: 'may-contain-local-work', owner: ownerFrom(key.slice(prefix.length)) };
  return null;
}

function availableStores(): StorageLike[] {
  const stores: StorageLike[] = [];
  try { if (typeof localStorage !== 'undefined') stores.push(localStorage); } catch { /* unavailable */ }
  try { if (typeof sessionStorage !== 'undefined' && !stores.includes(sessionStorage)) stores.push(sessionStorage); } catch { /* unavailable */ }
  return stores;
}
function keys(storage: StorageLike): string[] {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key !== null);
}
function potentiallyNonempty(value: string | null): boolean {
  return value !== null && !['', '[]', '{}', 'null'].includes(value.trim());
}

/** Conservative inspection: legacy mixed snapshots are not known to be synced. */
export function hasPossiblyUnsyncedDeviceWork(owner: string, stores = availableStores()): boolean {
  try {
    return stores.some(store => keys(store).some(key => {
      const match = classify(key);
      return match?.owner === owner && match.kind === 'may-contain-local-work' && potentiallyNonempty(store.getItem(key));
    }));
  } catch {
    // An unreadable store cannot establish that all data are safely synced.
    return true;
  }
}

/** Called synchronously before authenticated UI is displayed for a new owner. */
export function bindPrivateDeviceAccount(nextOwner: string | null, discardOwner?: string, stores = availableStores()): void {
  if (activeOwner === nextOwner && !discardOwner) return;
  activeOwner = nextOwner;
  for (const store of stores) {
    try {
      for (const key of keys(store)) {
        const match = classify(key);
        if (!match) continue;
        if (match.kind === 'snapshot' && (match.owner === null || match.owner !== nextOwner)) {
          store.removeItem(key);
        } else if (match.kind === 'may-contain-local-work' && match.owner === discardOwner) {
          store.removeItem(key);
        }
      }
      // Shared exercise categories from older builds could contain a custom row.
      // Keep public rows, never another owner's custom exercise in a global cache.
      if ('setItem' in store) for (const key of keys(store).filter(k => k.startsWith('exercises_'))) {
        const raw = store.getItem(key);
        if (!raw) continue;
        try {
          const values: unknown = JSON.parse(raw);
          if (!Array.isArray(values)) continue;
          const safe = values.filter(item => item && item.is_custom === false && !item.created_by_user_id);
          if (safe.length !== values.length) (store as Storage).setItem(key, JSON.stringify(safe));
        } catch { store.removeItem(key); }
      }
    } catch { /* do not block secure server session revocation if storage unavailable */ }
  }
}
