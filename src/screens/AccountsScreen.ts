import { WerseeElement, defineElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { formatDateTime, initials } from '../core/format.js';
import { icon } from '../icons.js';
import type { AppState, ConnectedAccount } from '../types/domain.js';

export class WmAccountsScreen extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<section class="wm-management-screen view-enter">
      <header class="wm-management-header"><div><span>${icon('link', 20)}</span><div><h1>Connected accounts</h1><p>Bring Gmail, Microsoft 365 and business IMAP/SMTP inboxes into Wersee Mail.</p></div></div><button class="wm-button wm-button--primary" type="button" data-connect>${icon('plus', 15)} Connect account</button></header>
      <div class="wm-provider-strip"><article><b>G</b><span>Gmail<small>OAuth 2.0 + Gmail API</small></span></article><article><b>M</b><span>Microsoft 365<small>OAuth 2.0 + Microsoft Graph</small></span></article><article><b>@</b><span>Business mail<small>Secure IMAP + SMTP</small></span></article></div>
      <div class="wm-account-list">${state.loading ? '<wm-loading-skeleton></wm-loading-skeleton>' : state.accounts.length ? state.accounts.map((account, index) => this.accountCard(account, index)).join('') : '<wm-empty-state></wm-empty-state>'}</div>
      <section class="wm-account-security"><span>${icon('lock', 19)}</span><div><strong>Provider secrets stay server-side</strong><p>OAuth tokens and IMAP passwords are encrypted in Supabase Vault. The static Render frontend receives no provider secrets.</p></div></section>
    </section>`;
    if (!state.loading && !state.accounts.length) {
      const empty = this.querySelector('wm-empty-state') as HTMLElement & { data: unknown };
      empty.data = { icon: 'link', title: 'No external inbox connected', description: 'Connect a provider to send and synchronise business email.', action: 'Connect account', event: events.modalOpen, eventDetail: { name: 'account' } };
    }
    this.querySelector('[data-connect]')?.addEventListener('click', () => emit(events.modalOpen, { name: 'account' }));
    this.querySelectorAll<HTMLButtonElement>('[data-authorize-id]').forEach((button) => button.addEventListener('click', () => emit(events.accountAuthorize, { id: button.dataset.authorizeId })));
  }

  private accountCard(account: ConnectedAccount, index: number): string {
    const needsAuthorization = account.status === 'authorization_required';
    const tone = account.status === 'connected' ? 'success' : account.status === 'error' ? 'error' : 'warning';
    return `<article class="wm-account-card" style="--row-delay:${Math.min(index, 12) * 38}ms"><span class="wm-account-card__avatar">${escapeHtml(initials(account.email))}<i class="provider-${account.provider}"></i></span><div><header><strong>${escapeHtml(account.display_name || account.email)}</strong><span class="wm-status-pill wm-status-pill--${tone}">${escapeHtml(account.status.replaceAll('_', ' '))}</span></header><p>${escapeHtml(account.email)}</p><footer><span>${account.sync_enabled ? 'Sync enabled' : 'Sync paused'}</span><span>${account.send_enabled ? 'Sending enabled' : 'Sending disabled'}</span><span>Last sync: ${escapeHtml(formatDateTime(account.last_synced_at))}</span></footer>${account.last_error ? `<em>${escapeHtml(account.last_error)}</em>` : ''}</div>${needsAuthorization ? `<button class="wm-button wm-button--compact wm-button--primary" type="button" data-authorize-id="${account.id}">Authorize</button>` : ''}</article>`;
  }
}
defineElement('wm-accounts-screen', WmAccountsScreen);
