import { WerseeElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { icon } from '../icons.js';
import type { AppState } from '../types/domain.js';

export interface MailScreenConfig {
  title: string;
  subtitle: string;
  accent: string;
  icon: string;
}

export abstract class SmartFolderScreen extends WerseeElement<AppState> {
  protected abstract config: MailScreenConfig;

  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<div class="wm-mail-screen" style="--screen-accent:${this.config.accent}">
      <section class="wm-list-panel">
        <header class="wm-list-header">
          <div><span>${icon(this.config.icon, 17)}</span><div><h1>${escapeHtml(this.config.title)}</h1><small>${escapeHtml(this.config.subtitle)}</small></div></div>
          <button class="wm-circle-button wm-mobile-compose" type="button" data-compose aria-label="Compose">${icon('edit', 16)}</button>
        </header>
        <div class="wm-search-bar">
          ${icon('search', 16)}
          <input type="search" value="${escapeHtml(state.query)}" placeholder="Search sender or subject" aria-label="Search mail">
          ${state.query ? `<button type="button" data-clear-search aria-label="Clear search">${icon('close', 14)}</button>` : ''}
          <button type="button" data-refresh aria-label="Refresh">${icon('refresh', 15)}</button>
        </div>
        <div class="wm-list-filters">
          <button type="button" class="${state.unreadOnly ? '' : 'is-active'}" data-filter-all>All</button>
          <button type="button" class="${state.unreadOnly ? 'is-active' : ''}" data-filter-unread>Unread</button>
          <span></span>
          <button type="button" data-accounts>${icon('link', 13)} ${state.accounts.filter((account) => account.status === 'connected').length} connected</button>
        </div>
        <wm-mail-list></wm-mail-list>
      </section>
      <wm-mail-reader></wm-mail-reader>
      <wm-mail-insight-panel></wm-mail-insight-panel>
    </div>`;
    const list = this.querySelector('wm-mail-list') as HTMLElement & { data: unknown };
    list.data = { messages: state.messages, selectedId: state.selected?.id, loading: state.loading };
    const reader = this.querySelector('wm-mail-reader') as HTMLElement & { data: unknown };
    reader.data = state.selected;
    const insight = this.querySelector('wm-mail-insight-panel') as HTMLElement & { data: unknown };
    insight.data = state;
    this.querySelector<HTMLInputElement>('input[type="search"]')?.addEventListener('input', (event) => emit(events.search, { query: (event.target as HTMLInputElement).value }));
    this.querySelector('[data-clear-search]')?.addEventListener('click', () => emit(events.search, { query: '' }));
    this.querySelector('[data-refresh]')?.addEventListener('click', () => emit(events.refresh, {}));
    this.querySelector('[data-filter-all]')?.addEventListener('click', () => state.unreadOnly && emit(events.unreadFilter, {}));
    this.querySelector('[data-filter-unread]')?.addEventListener('click', () => !state.unreadOnly && emit(events.unreadFilter, {}));
    this.querySelector('[data-accounts]')?.addEventListener('click', () => emit(events.navigate, { view: 'accounts' }));
    this.querySelector('[data-compose]')?.addEventListener('click', () => emit(events.composeOpen, { mode: 'new' }));
  }
}
