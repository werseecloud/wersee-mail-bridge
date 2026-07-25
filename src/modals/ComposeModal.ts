import { defineElement } from '../core/base-component.js';
import { escapeHtml, emit, parseAddresses, queryRequired } from '../core/dom.js';
import { events } from '../core/events.js';
import { icon } from '../icons.js';
import type { AppState, ComposePayload } from '../types/domain.js';
import { ModalBase } from './ModalBase.js';

interface ComposeModalData { state: AppState; payload: ComposePayload; }

export class WmComposeModal extends ModalBase<ComposeModalData> {
  private files: File[] = [];

  protected render(): void {
    const data = this.value;
    if (!data) return;
    const payload = data.payload;
    const identities = data.state.meta.identities.filter((identity) => identity.enabled);
    const title = payload.mode === 'reply-all' ? 'Reply all' : payload.mode === 'reply' ? 'Reply' : payload.mode === 'forward' ? 'Forward email' : 'New message';
    this.innerHTML = `<div class="wm-modal-overlay"><section class="wm-modal wm-compose-modal" role="dialog" aria-modal="true"><header class="wm-compose-header"><div><span>WERSEE MAIL</span><h2>${title}</h2></div><div><button type="button" class="wm-icon-button" data-minimise aria-label="Minimise">—</button><button type="button" class="wm-icon-button" data-modal-close aria-label="Close">${icon('close',16)}</button></div></header><form id="wm-compose-form">
      <label class="wm-compose-line"><span>From</span><div class="wm-select-shell"><select name="identity" required>${identities.map((identity) => `<option value="${escapeHtml(identity.email)}" ${payload.identity === identity.email || (!payload.identity && identity.is_default) ? 'selected' : ''}>${escapeHtml(identity.display_name)} &lt;${escapeHtml(identity.email)}&gt;</option>`).join('')}</select>${icon('down',14)}</div></label>
      <label class="wm-compose-line"><span>To</span><input name="to" type="text" value="${escapeHtml(payload.to?.join(', ') ?? '')}" placeholder="name@example.com" ${payload.inboundId ? '' : 'required'}></label>
      <details class="wm-compose-details"><summary>CC / BCC</summary><label class="wm-compose-line"><span>CC</span><input name="cc" type="text" value="${escapeHtml(payload.cc?.join(', ') ?? '')}"></label><label class="wm-compose-line"><span>BCC</span><input name="bcc" type="text" value="${escapeHtml(payload.bcc?.join(', ') ?? '')}"></label></details>
      <label class="wm-compose-line"><span>Subject</span><input name="subject" type="text" maxlength="998" value="${escapeHtml(payload.subject ?? '')}" placeholder="Subject"></label>
      <textarea class="wm-compose-editor" name="text" rows="13" required placeholder="Write your message…">${escapeHtml(payload.text ?? '')}</textarea>
      <div class="wm-compose-files">${this.files.map((file, index) => `<span>${icon('paperclip',13)}${escapeHtml(file.name)}<button type="button" data-remove-file="${index}">${icon('close',12)}</button></span>`).join('')}</div>
      <footer class="wm-compose-footer"><div><label class="wm-icon-button wm-file-picker" title="Attach files">${icon('paperclip',17)}<input type="file" multiple></label><button type="button" class="wm-icon-button" title="AI draft">${icon('sparkles',17)}</button></div><div><button class="wm-button wm-button--ghost" type="button" data-save-draft>Save draft</button><button class="wm-button wm-button--primary" type="submit">Send email ${icon('send',15)}</button></div></footer>
    </form></section></div>`;
    this.bindModalBehaviour();
    this.querySelector<HTMLInputElement>('input[type="file"]')?.addEventListener('change', (event) => {
      const input = event.target as HTMLInputElement;
      this.files = [...this.files, ...Array.from(input.files ?? [])].slice(0, 20);
      this.render();
    });
    this.querySelectorAll<HTMLButtonElement>('[data-remove-file]').forEach((button) => button.addEventListener('click', () => {
      this.files.splice(Number(button.dataset.removeFile), 1);
      this.render();
    }));
    this.querySelector('[data-save-draft]')?.addEventListener('click', () => this.submit(true));
    this.querySelector<HTMLFormElement>('#wm-compose-form')?.addEventListener('submit', (event) => { event.preventDefault(); this.submit(false); });
  }

  private submit(draft: boolean): void {
    const form = queryRequired<HTMLFormElement>(this, '#wm-compose-form');
    const values = new FormData(form);
    emit(events.composeSubmit, {
      draft,
      identity: String(values.get('identity') ?? ''),
      inboundId: this.value?.payload.inboundId,
      replyAll: this.value?.payload.replyAll,
      to: parseAddresses(String(values.get('to') ?? '')),
      cc: parseAddresses(String(values.get('cc') ?? '')),
      bcc: parseAddresses(String(values.get('bcc') ?? '')),
      subject: String(values.get('subject') ?? ''),
      text: String(values.get('text') ?? ''),
      files: this.files,
    });
  }
}
defineElement('wm-compose-modal', WmComposeModal);
