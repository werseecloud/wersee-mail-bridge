import { defineElement } from '../core/base-component.js';
import { escapeHtml, emit, queryRequired } from '../core/dom.js';
import { events } from '../core/events.js';
import { icon } from '../icons.js';
import type { AppState } from '../types/domain.js';
import { ModalBase } from './ModalBase.js';

export class WmAccountModal extends ModalBase<AppState> {
  private provider: 'gmail' | 'microsoft' | 'imap' = 'gmail';

  protected render(): void {
    const state = this.value;
    if (!state) return;
    const email = state.session?.user.email ?? '';
    this.innerHTML = `<div class="wm-modal-overlay"><section class="wm-modal wm-account-modal" role="dialog" aria-modal="true"><button class="wm-modal-close" type="button" data-modal-close>${icon('close',16)}</button><header><span>CONNECTED EMAIL</span><h2>Connect a business inbox</h2><p>Choose a provider. Wersee verifies the connection server-side before synchronisation starts.</p></header><div class="wm-provider-choice"><button type="button" class="${this.provider === 'gmail' ? 'is-selected' : ''}" data-provider="gmail"><b>G</b><span>Gmail<small>Google OAuth</small></span>${icon('chevron',15)}</button><button type="button" class="${this.provider === 'microsoft' ? 'is-selected' : ''}" data-provider="microsoft"><b>M</b><span>Microsoft 365<small>Microsoft Graph</small></span>${icon('chevron',15)}</button><button type="button" class="${this.provider === 'imap' ? 'is-selected' : ''}" data-provider="imap"><b>@</b><span>Other provider<small>IMAP + SMTP</small></span>${icon('chevron',15)}</button></div><form id="wm-account-form">
      ${this.provider === 'imap' ? this.imapFields(email) : `<label class="wm-field"><span>Email address</span><div class="wm-input-shell">${icon('mail',16)}<input name="email" type="email" value="${escapeHtml(email)}" required></div></label><div class="wm-provider-note">${icon('shield',17)}<p>You will continue to ${this.provider === 'gmail' ? 'Google' : 'Microsoft'} and approve scoped email access through OAuth PKCE.</p></div>`}
      <button class="wm-button wm-button--primary wm-button--full wm-button--large" type="submit">${this.provider === 'imap' ? 'Test and connect account' : `Continue to ${this.provider === 'gmail' ? 'Google' : 'Microsoft'}`} ${icon('chevron',16)}</button>
    </form><small>OAuth tokens and mailbox passwords are encrypted in Supabase Vault and never exposed to the static frontend.</small></section></div>`;
    this.bindModalBehaviour();
    this.querySelectorAll<HTMLButtonElement>('[data-provider]').forEach((button) => button.addEventListener('click', () => { this.provider = button.dataset.provider as typeof this.provider; this.render(); }));
    this.querySelector<HTMLFormElement>('#wm-account-form')?.addEventListener('submit', (event) => { event.preventDefault(); this.submit(); });
  }

  private imapFields(email: string): string {
    return `<label class="wm-field"><span>Email address</span><div class="wm-input-shell">${icon('mail',16)}<input name="email" type="email" value="${escapeHtml(email)}" required></div></label><div class="wm-form-grid"><label class="wm-field"><span>Username</span><div class="wm-input-shell">${icon('user',16)}<input name="username" type="text" required></div></label><label class="wm-field"><span>App password</span><div class="wm-input-shell">${icon('lock',16)}<input name="password" type="password" required></div></label></div><div class="wm-form-grid"><label class="wm-field"><span>IMAP host</span><div class="wm-input-shell"><input name="imapHost" type="text" placeholder="imap.example.com" required></div></label><label class="wm-field"><span>IMAP port</span><div class="wm-input-shell"><input name="imapPort" type="number" value="993" min="1" max="65535" required></div></label></div><div class="wm-form-grid"><label class="wm-field"><span>SMTP host</span><div class="wm-input-shell"><input name="smtpHost" type="text" placeholder="smtp.example.com" required></div></label><label class="wm-field"><span>SMTP port</span><div class="wm-input-shell"><input name="smtpPort" type="number" value="465" min="1" max="65535" required></div></label></div>`;
  }

  private submit(): void {
    const values = new FormData(queryRequired<HTMLFormElement>(this, '#wm-account-form'));
    const email = String(values.get('email') ?? '').trim();
    if (this.provider === 'imap') {
      emit(events.accountSubmit, { provider: 'imap', email, username: String(values.get('username') ?? ''), password: String(values.get('password') ?? ''), imapHost: String(values.get('imapHost') ?? ''), imapPort: Number(values.get('imapPort') ?? 993), smtpHost: String(values.get('smtpHost') ?? ''), smtpPort: Number(values.get('smtpPort') ?? 465) });
    } else {
      emit(events.accountSubmit, { provider: this.provider, email, redirectUri: `${window.location.origin}/auth/callback` });
    }
  }
}
defineElement('wm-account-modal', WmAccountModal);
