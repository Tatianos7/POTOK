import type { SupabaseClient } from '@supabase/supabase-js';

const EVENT_NAMES = ['create_habit', 'complete_habit', 'add_food', 'save_recipe'] as const;
export type AnalyticsEventName = typeof EVENT_NAMES[number];

export async function recordProductUsageMetric(client: SupabaseClient, eventName: AnalyticsEventName): Promise<void> {
  if (!EVENT_NAMES.includes(eventName)) return;
  try {
    // The only event dimension is a closed enumeration. No food/recipe/habit
    // IDs, timestamps supplied by the user, metadata, or user ID are accepted.
    await client.rpc('record_product_usage_metric_v1', { p_event_name: eventName });
  } catch {
    // Fail closed; do not fall back to writing raw analytics_events.
  }
}
