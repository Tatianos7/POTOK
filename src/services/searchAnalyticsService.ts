import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../lib/supabaseClient';

export type FoodSearchAnalyticsContext = 'diary' | 'recipe' | 'favorites' | 'barcode' | 'admin' | 'other';
export type FoodSearchMetricChannel = 'text' | 'barcode';
type MetricsClient = Pick<SupabaseClient, 'rpc'>;

export class SearchAnalyticsService {
  constructor(private readonly client: MetricsClient | null = defaultSupabase) {}

  async recordOutcome(channel: FoodSearchMetricChannel, found: boolean): Promise<void> {
    // Whitelist the two coarse fields. The input, account, product IDs, barcode,
    // timestamp and session are not part of this event contract.
    if (!this.client || (channel !== 'text' && channel !== 'barcode') || typeof found !== 'boolean') return;
    try {
      await this.client.rpc('record_food_search_metric_v1', { p_channel: channel, p_found: found });
    } catch {
      // Analytics is best-effort. Never fall back to writing raw search logs,
      // and never put a network error or request payload in the console.
    }
  }
}

export const searchAnalyticsService = new SearchAnalyticsService();
