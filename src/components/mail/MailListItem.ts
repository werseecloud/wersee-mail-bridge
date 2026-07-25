import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml, emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { formatDate, initials, senderName, truncate } from '../../core/format.js';
import { icon } from '../../icons.js';
import type { MailMessage } from '../../types/domain.js';

interface MailListItemData { message: MailMessage; selected: boolean; index: number; }
export class WmMailListItem extends WerseeElement<MailListItemData> {
  protected render(): void {
    const data = this.value;
    if (!data) return;
    const { message, selected, index } = data;
    const score = Math.round(Number(message.primary_label_score ?? 0));
    const preview = message.ai_summary || message.text_body || message.category || 'Open this message to read it.';
    this.innerHTML = `<article class="wm-mail-row ${selected ? 'is-selected' : ''} ${message.read_at ? '' : 'is-unread'}" tabindex="0" role="button" aria-label="${escapeHtml(message.subject || 'Email')}" style="--row-delay:${Math.min(index, 14) * 32}ms">
      <span class="wm-mail-row__avatar">${escapeHtml(initials(message.sender))}${message.read_at ? '' : '<i></i>'}</span>
      <div class="wm-mail-row__content">
        <div class="wm-mail-row__sender"><strong>${escapeHtml(senderName(message.sender))}</strong><time>${escapeHtml(formatDate(message.received_at))}</time></div>
        <b>${escapeHtml(message.subject || '(no subject)')}</b>
        <p>${escapeHtml(truncate(preview, 112))}</p>
        <div class="wm-mail-row__meta">
          ${message.primary_label_key ? `<span class="wm-mini-label"><i></i>${escapeHtml(message.primary_label_key)} <em>${score}</em></span>` : ''}
          ${message.has_attachments ? `<span>${icon('paperclip', 12)} attachment</span>` : ''}
          ${message.quarantined ? `<span class="is-risk">${icon('warning', 12)} quarantined</span>` : ''}
        </div>
      </div>
    </article>`;
    const article = this.querySelector<HTMLElement>('article');
    article?.addEventListener('click', () => emit(events.selectMessage, { id: message.id }));
    article?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        emit(events.selectMessage, { id: message.id });
      }
    });
    article?.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      emit(events.contextMenu, { x: event.clientX, y: event.clientY, messageId: message.id, read: Boolean(message.read_at) });
    });
  }
}
defineElement('wm-mail-list-item', WmMailListItem);
