import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml, emit, stripHtml } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { emailAddress, formatDateTime, initials, senderName } from '../../core/format.js';
import { icon } from '../../icons.js';
import type { MailMessage } from '../../types/domain.js';

export class WmMailReader extends WerseeElement<MailMessage | null> {
  protected render(): void {
    const message = this.value;
    if (!message) {
      this.innerHTML = `<section class="wm-reader-empty view-enter"><span>${icon('mail', 31)}</span><h2>Select a conversation</h2><p>Read, reply, label and automate business email from one workspace.</p></section>`;
      return;
    }
    const body = message.text_body || stripHtml(message.html_body) || 'This email has no readable text content.';
    const recipients = (message.recipients ?? []).join(', ');
    this.innerHTML = `<article class="wm-mail-reader view-enter">
      <wm-reader-toolbar></wm-reader-toolbar>
      <div class="wm-mail-reader__scroll">
        <header class="wm-mail-reader__subject">
          <div><span>${escapeHtml(message.category || 'Email')}</span><h1>${escapeHtml(message.subject || '(no subject)')}</h1></div>
          <time>${escapeHtml(formatDateTime(message.received_at))}</time>
        </header>
        <section class="wm-mail-reader__sender">
          <span class="wm-reader-avatar">${escapeHtml(initials(message.sender))}</span>
          <div><strong>${escapeHtml(senderName(message.sender))}</strong><button type="button" data-sender-address>${escapeHtml(emailAddress(message.sender))} ${icon('down', 12)}</button><small>To ${escapeHtml(recipients || 'you')}</small></div>
          ${message.primary_label_key ? `<span class="wm-reader-score"><b>${escapeHtml(message.primary_label_key)}</b><em>${Math.round(Number(message.primary_label_score ?? 0))}</em></span>` : ''}
        </section>
        <section class="wm-mail-reader__body">${body.split(/\n{2,}/).map((paragraph: string) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`).join('')}</section>
        ${message.has_attachments ? `<section class="wm-reader-attachments"><header><strong>${icon('paperclip', 16)} Attachments</strong><span>${escapeHtml(message.attachment_security_status || 'scanning')}</span></header><p>Attachment access is released only after the Supabase security scanner records a clean verdict.</p></section>` : ''}
        <footer class="wm-reader-reply-card"><span>${icon('reply', 18)}</span><button type="button" data-inline-reply>Reply to ${escapeHtml(senderName(message.sender))}</button><button type="button" data-ai-draft>${icon('sparkles', 15)} Prepare with AI</button></footer>
      </div>
    </article>`;
    const toolbar = this.querySelector('wm-reader-toolbar') as HTMLElement & { data: MailMessage };
    toolbar.data = message;
    this.querySelector('[data-inline-reply]')?.addEventListener('click', () => emit(events.reply, { replyAll: false }));
    this.querySelector('[data-ai-draft]')?.addEventListener('click', () => emit(events.aiDraft, {}));
  }
}
defineElement('wm-mail-reader', WmMailReader);
