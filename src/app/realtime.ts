import { senderName, truncate } from '../core/format.js';
import { notifications } from '../core/notification-center.js';
import { AppStore } from '../core/store.js';
import { supabase, type RealtimeChannel, type RealtimePayload } from '../services/supabase.js';
import type { MailMessage } from '../types/domain.js';
import type { MailController } from './controller.js';

export class MailRealtime {
  private channels: RealtimeChannel[] = [];
  private refreshTimer: number | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly controller: MailController,
  ) {}

  start(): void {
    this.stop();
    const session = this.store.get().session;
    if (!session) return;
    const userId = session.user.id;
    this.store.set({ realtimeStatus: 'connecting' });

    const inbox = supabase
      .channel(`wersee-mail-inbox-${userId}`)
      .on<MailMessage>('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'resend_inbound_emails',
        filter: `owner_user_id=eq.${userId}`,
      }, (payload) => this.handleInbound(payload))
      .subscribe((status) => this.updateStatus(status));

    const outbound = supabase
      .channel(`wersee-mail-outbound-${userId}`)
      .on<Record<string, unknown>>('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'mail_bridge_outbound_messages',
        filter: `created_by=eq.${userId}`,
      }, (payload) => this.handleOutbound(payload))
      .subscribe((status) => this.updateStatus(status));

    const operational = supabase
      .channel(`wersee-mail-operations-${userId}`)
      .on<Record<string, unknown>>('postgres_changes', {
        event: '*', schema: 'public', table: 'mail_bridge_ai_jobs', filter: `owner_user_id=eq.${userId}`,
      }, (payload) => this.handleOperational('AI', payload))
      .on<Record<string, unknown>>('postgres_changes', {
        event: '*', schema: 'public', table: 'mail_bridge_automation_runs', filter: `owner_user_id=eq.${userId}`,
      }, (payload) => this.handleOperational('Automation', payload))
      .on<Record<string, unknown>>('postgres_changes', {
        event: '*', schema: 'public', table: 'mail_bridge_summary_runs', filter: `owner_user_id=eq.${userId}`,
      }, (payload) => this.handleOperational('Summary', payload))
      .subscribe((status) => this.updateStatus(status));

    this.channels = [inbox, outbound, operational];
  }

  stop(): void {
    for (const channel of this.channels) void supabase.removeChannel(channel);
    this.channels = [];
    this.store.set({ realtimeStatus: 'offline' });
  }

  private handleInbound(payload: RealtimePayload<MailMessage>): void {
    const message = payload.new;
    if (payload.eventType === 'INSERT' && message?.id) {
      notifications.mail({
        messageId: message.id,
        sender: senderName(message.sender || 'New email'),
        subject: message.subject || '(no subject)',
        preview: truncate(message.ai_summary || message.category || 'A new message arrived in Wersee Mail.', 100),
      });
    }
    this.scheduleRefresh();
  }

  private handleOutbound(payload: RealtimePayload<Record<string, unknown>>): void {
    const currentStatus = String(payload.new?.status ?? '');
    const previousStatus = String(payload.old?.status ?? '');
    if (payload.eventType === 'UPDATE' && currentStatus && currentStatus !== previousStatus) {
      if (currentStatus === 'delivered') notifications.toast('Email delivered.', 'success');
      if (currentStatus === 'failed') notifications.toast('An email delivery failed. Open Sent for details.', 'error');
      if (currentStatus === 'sent') notifications.toast('Email sent.', 'success');
    }
    this.scheduleRefresh();
  }

  private handleOperational(label: string, payload: RealtimePayload<Record<string, unknown>>): void {
    const status = String(payload.new?.status ?? '');
    if (payload.eventType === 'UPDATE' && status === 'completed') notifications.toast(`${label} task completed.`, 'success');
    if (payload.eventType === 'UPDATE' && status === 'failed') notifications.toast(`${label} task failed.`, 'error');
    this.scheduleRefresh(500);
  }

  private updateStatus(status: string): void {
    if (status === 'SUBSCRIBED') this.store.set({ realtimeStatus: 'connected' });
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') this.store.set({ realtimeStatus: 'degraded' });
    else if (status === 'CLOSED') this.store.set({ realtimeStatus: 'offline' });
  }

  private scheduleRefresh(delay = 220): void {
    if (this.refreshTimer) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => void this.controller.refresh(), delay);
  }
}
