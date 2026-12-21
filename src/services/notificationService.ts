import { supabase } from '../lib/supabaseClient';
import { aiTrustService } from './aiTrustService';
import { aiNotificationScoringService } from './aiNotificationScoringService';

import { createNotificationInbox, type AppNotification, type NotificationAction } from './notificationInbox';
export type { AppNotification, NotificationCategory, ThreadMessage } from './notificationInbox';

const inbox = createNotificationInbox(supabase);

export interface NotificationRuleInput {
  name: string;
  triggerType: string;
  priorityWeight?: number;
  cooldownHours?: number;
  active?: boolean;
}

export interface AttentionStateInput {
  chronotype?: string | null;
  preferredHours?: string | null;
  timezone?: string | null;
  fatigueScore?: number | null;
}

export interface NotificationEventInput {
  scoreId?: string | null;
  channel: string;
  messageId?: string | null;
  message?: string | null;
  explainability?: Record<string, unknown> | null;
}

export type NotificationFeedback = 'positive' | 'neutral' | 'negative';

class NotificationService {
  private notificationHistoryAvailable = true;
  private notificationHistoryWarned = false; // warn once if history table missing

  private async isMissingTableError(error: any): Promise<boolean> {
    try {
      const { isTableMissingError } = await import('./dbUtils');
      return isTableMissingError(error);
    } catch (e) {
      // fallback to basic check
      return (
        error?.code === 'PGRST205' ||
        error?.code === 'PGRST204' ||
        error?.message?.includes('404') ||
        error?.message?.includes('not found')
      );
    }
  }

  private async getSessionUserId(userId?: string): Promise<string | null> {
    if (!supabase) {
      return null;
    }
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      return null;
    }
    if (userId !== undefined && userId !== data.user.id) return null;
    return data.user.id;
  }

  async upsertRule(userId: string, input: NotificationRuleInput): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const { error } = await supabase
      .from('notification_rules')
      .upsert(
        {
          user_id: sessionUserId,
          name: input.name,
          trigger_type: input.triggerType,
          priority_weight: input.priorityWeight ?? 1,
          cooldown_hours: input.cooldownHours ?? 24,
          active: input.active ?? true,
        },
        { onConflict: 'user_id,name,trigger_type' }
      );

    if (error) {
      throw error;
    }
  }

  async getActiveRules(userId: string): Promise<any[]> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return [];
    const { data, error } = await supabase
      .from('notification_rules')
      .select('*')
      .eq('user_id', sessionUserId)
      .eq('active', true)
      .order('priority_weight', { ascending: false });

    if (error) {
      throw error;
    }

    return data || [];
  }

  async upsertAttentionState(userId: string, input: AttentionStateInput): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const { error } = await supabase
      .from('user_attention_state')
      .upsert(
        {
          user_id: sessionUserId,
          chronotype: input.chronotype ?? null,
          preferred_hours: input.preferredHours ?? null,
          timezone: input.timezone ?? null,
          fatigue_score: input.fatigueScore ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );

    if (error) {
      throw error;
    }
  }

  async queueScore(userId: string, input: Parameters<typeof aiNotificationScoringService.queueScore>[1]): Promise<string> {
    return aiNotificationScoringService.queueScore(userId, input);
  }

  async scoreQueued(userId: string, period: { fromDate: string; toDate: string }) {
    return aiNotificationScoringService.scoreQueued(userId, period);
  }

  async createEvent(userId: string, input: NotificationEventInput): Promise<string> {
    if (!supabase) {
      return `event_local_${Date.now()}`;
    }
    if (!this.notificationHistoryAvailable) {
      return `event_local_${Date.now()}`;
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) {
      return `event_local_${Date.now()}`;
    }

    const { data, error } = await supabase
      .from('notification_history')
      .insert({
        user_id: sessionUserId,
        score_id: input.scoreId ?? null,
        channel: input.channel,
        message_id: input.messageId ?? null,
        message: input.message ?? null,
        status: 'queued',
        explainability: input.explainability ?? null,
      })
      .select('id')
      .single();

    if (error || !data) {
      if (await this.isMissingTableError(error)) {
        this.notificationHistoryAvailable = false;
        if (!this.notificationHistoryWarned) {
          console.warn('[notificationService] notification_history table missing in DB — silencing history queries');
          this.notificationHistoryWarned = true;
        }
        return `event_local_${Date.now()}`;
      }
      return `event_local_${Date.now()}`;
    }

    return data.id as string;
  }

  async markEventStatus(userId: string, eventId: string, status: string): Promise<void> {
    if (!supabase) {
      return;
    }
    if (!this.notificationHistoryAvailable) {
      return;
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const { error } = await supabase
      .from('notification_history')
      .update({ status, sent_at: status === 'sent' ? new Date().toISOString() : undefined })
      .eq('id', eventId)
      .eq('user_id', sessionUserId);

    if (error && (await this.isMissingTableError(error))) {
      this.notificationHistoryAvailable = false;
      if (!this.notificationHistoryWarned) {
        console.warn('[notificationService] notification_history table missing in DB — silencing history queries');
        this.notificationHistoryWarned = true;
      }
    }
  }

  async submitFeedback(userId: string, eventId: string, feedback: NotificationFeedback, reason?: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }
    const sessionUserId = await this.getSessionUserId(userId);
    if (!sessionUserId) return;

    const { error } = await supabase
      .from('notification_feedback')
      .insert({
        user_id: sessionUserId,
        history_id: eventId,
        feedback,
        reason: reason ?? null,
      });

    if (error) {
      throw error;
    }

    const delta = feedback === 'positive' ? 2 : feedback === 'negative' ? -5 : 0;
    if (delta !== 0) {
      await aiTrustService.updateTrustScore(sessionUserId, delta);
    }

    if (feedback === 'negative') {
      await this.applySuppressionIfNeeded(sessionUserId);
    }
  }

  private async applySuppressionIfNeeded(userId: string): Promise<void> {
    if (!supabase) return;
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const { count } = await supabase
      .from('notification_feedback')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('feedback', 'negative')
      .gte('created_at', since);

    if ((count ?? 0) < 3) return;

    const untilTs = new Date(Date.now() + 3 * 86400000).toISOString();
    await supabase
      .from('notification_suppression')
      .upsert(
        {
          user_id: userId,
          reason: 'negative_feedback_streak',
          until_ts: untilTs,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
  }

  getNotifications(owner: string, signal?: AbortSignal) {
    return inbox.getNotifications(owner, signal);
  }

  changeNotification(owner: string, shown: AppNotification, action: NotificationAction, signal?: AbortSignal) {
    return inbox.changeNotification(owner, shown, action, signal);
  }

  getThread(owner: string, id: string, signal?: AbortSignal) {
    return inbox.getThread(owner, id, signal);
  }

  addNotification(owner: string, input: Omit<AppNotification, 'id' | 'date' | 'isRead' | 'isDeleted' | 'isArchived'>) {
    return inbox.addNotification(owner, input);
  }

}

export const notificationService = new NotificationService();
