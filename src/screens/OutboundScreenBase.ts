import { WerseeElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { formatDateTime, initials, truncate } from '../core/format.js';
import { icon } from '../icons.js';
import type { AppState, OutboundMessage } from '../types/domain.js';

export abstract class OutboundScreenBase extends WerseeElement<AppState> {
  protected abstract screenTitle: string;
  protected abstract subtitle: string;
  protected abstract emptyTitle: string;

  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<section class="wm-management-screen view-enter">
      <header class="wm-management-header"><div><span>${icon(this.screenTitle === 'Drafts' ? 'edit' : 'send', 19)}</span><div><h1>${this.screenTitle}</h1><p>${this.subtitle}</p></div></div><button class="wm-button wm-button--primary" type="button" data-compose>${icon('plus', 15)} New email</button></header>
      <div class="wm-outbound-grid">${state.loading ? '<wm-loading-skeleton></wm-loading-skeleton>' : state.outbound.length ? state.outbound.map((message, index) => this.card(message, index)).join('') : `<wm-empty-state></wm-empty-state>`}</div>
    </section>`;
    if (!state.loading && !state.outbound.length) {
      const empty = this.querySelector('wm-empty-state') as HTMLElement & { data: unknown };
      empty.data = { icon: this.screenTitle === 'Drafts' ? 'edit' : 'send', title: this.emptyTitle, description: 'This view updates in realtime when email status changes.', action: 'Compose email', event: events.composeOpen };
    }
    this.querySelector('[data-compose]')?.addEventListener('click', () => emit(events.composeOpen, { mode: 'new' }));
  }

  private card(message: OutboundMessage, index: number): string {
    const recipient = message.to_addresses?.join(', ') || 'No recipient yet';
    const statusTone = ['delivered', 'sent'].includes(message.status) ? 'success' : message.status === 'failed' ? 'error' : message.status === 'draft' ? 'neutral' : 'warning';
    return `<article class="wm-outbound-card" style="--row-delay:${Math.min(index, 16) * 32}ms"><header><span>${escapeHtml(initials(recipient))}</span><div><strong>${escapeHtml(recipient)}</strong><time>${escapeHtml(formatDateTime(message.created_at))}</time></div></header><h3>${escapeHtml(message.subject || '(no subject)')}</h3><p>${escapeHtml(truncate(message.text_body || message.last_error || 'No content preview.', 180))}</p><footer><span class="wm-status-pill wm-status-pill--${statusTone}">${escapeHtml(message.status)}</span>${message.provider ? `<small>${escapeHtml(message.provider)}</small>` : ''}${message.last_error ? `<em>${escapeHtml(truncate(message.last_error, 80))}</em>` : ''}</footer></article>`;
  }
}
