import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../lib/supabaseClient';

export type FoodSearchAnalyticsContext = 'diary' | 'recipe' | 'favorites' | 'barcode' | 'admin' | 'other';
export type FoodSearchMetricChannel = 'text' | 'barcode';

// Retire the stable identifier persisted by legacy row-level telemetry. No
// replacement identifier, query, result IDs, or metadata is kept or transmitted.
try {
  globalThis.localStorage?.removeItem('potok_food_search_analytics_session_v1');
} catch {
  // A browser may disable access to local storage.
}

export class SearchAnalyticsService {
  private client: SupabaseClient | null;

  constructor(client: SupabaseClient | null = defaultSupabase) {
    this.client = client;
  }

  setClientForTests(client: SupabaseClient | null): void {
    this.client = client;
  }

  async recordOutcome(channel: FoodSearchMetricChannel, found: boolean): Promise<void> {
    const client = this.client;
    if (!client || (channel !== 'text' && channel !== 'barcode') || typeof found !== 'boolean') return;
    try {
      // The database API authenticates the aggregate write. The
      // payload intentionally contains no user/session/product/search identifiers.
      await client.rpc('record_food_search_metric_v1', { p_channel: channel, p_found: found });
    } catch {
      // Analytics is best-effort; do not obstruct search or retry into old tables.
    }
  }
}

export const searchAnalyticsService = new SearchAnalyticsService();
