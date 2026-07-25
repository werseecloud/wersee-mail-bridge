import { WerseeElement, defineElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { formatDateTime } from '../core/format.js';
import { icon } from '../icons.js';
import type { AppState } from '../types/domain.js';

export class WmSummariesScreen extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<section class="wm-management-screen view-enter">
      <header class="wm-management-header"><div><span>${icon('summary', 20)}</span><div><h1>Email summaries</h1><p>Receive a calm briefing with unread mail, priority conversations and delivery issues.</p></div></div><button class="wm-button wm-button--primary" type="button" data-create>${icon('plus', 15)} Schedule summary</button></header>
      <div class="wm-summary-hero"><div><span>YOUR NEXT BRIEFING</span><h2>${state.summaries[0] ? escapeHtml(formatDateTime(state.summaries[0].next_run_at)) : 'Not scheduled'}</h2><p>Summaries are generated server-side and delivered through Resend with STRATO fallback.</p></div><span class="wm-summary-orbit">${icon('sparkles', 25)}</span></div>
      <div class="wm-summary-list">${state.loading ? '<wm-loading-skeleton></wm-loading-skeleton>' : state.summaries.length ? state.summaries.map((summary, index) => `<article class="wm-summary-card" style="--row-delay:${Math.min(index, 12) * 40}ms"><span>${icon('calendar', 19)}</span><div><header><strong>${escapeHtml(summary.recipient)}</strong><span class="wm-status-pill wm-status-pill--${summary.enabled ? 'success' : 'neutral'}">${summary.enabled ? 'active' : 'paused'}</span></header><p>${escapeHtml(summary.frequency)} at ${escapeHtml(summary.local_time)} · ${escapeHtml(summary.timezone)}</p><footer><span>${summary.ai_enabled ? `${icon('sparkles', 13)} AI enrichment enabled` : 'Rules-only summary'}</span><span>Last sent: ${escapeHtml(formatDateTime(summary.last_sent_at))}</span></footer></div></article>`).join('') : '<wm-empty-state></wm-empty-state>'}</div>
    </section>`;
    if (!state.loading && !state.summaries.length) {
      const empty = this.querySelector('wm-empty-state') as HTMLElement & { data: unknown };
      empty.data = { icon: 'summary', title: 'No summary schedule', description: 'Add a daily, weekday or weekly briefing for your business inbox.', action: 'Schedule summary', event: events.modalOpen, eventDetail: { name: 'summary' } };
    }
    this.querySelector('[data-create]')?.addEventListener('click', () => emit(events.modalOpen, { name: 'summary' }));
  }
}
defineElement('wm-summaries-screen', WmSummariesScreen);
