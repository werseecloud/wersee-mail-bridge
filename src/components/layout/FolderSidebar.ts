import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml, emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { firstName, initials } from '../../core/format.js';
import { icon } from '../../icons.js';
import type { AppState, View } from '../../types/domain.js';

const coreItems: Array<{ view: View; icon: string; label: string; count?: keyof AppState['status'] }> = [
  { view: 'inbox', icon: 'inbox', label: 'Inbox', count: 'unread' },
  { view: 'priority', icon: 'star', label: 'Important' },
  { view: 'sent', icon: 'send', label: 'Sent' },
  { view: 'drafts', icon: 'edit', label: 'Drafts' },
  { view: 'archive', icon: 'archive', label: 'Archive' },
  { view: 'trash', icon: 'trash', label: 'Trash' },
];

const smartIcons: Record<string, string> = {
  support: 'mail',
  finance: 'summary',
  creators: 'user',
  security: 'shield',
  legal: 'building',
  quarantine: 'warning',
};

export class WmFolderSidebar extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    const email = state.session?.user.email ?? '';
    const excluded = new Set(['inbox', 'priority', 'sent', 'drafts', 'archive', 'trash', 'general', 'system']);
    const smartFolders = state.meta.folders.filter((folder) => !excluded.has(folder.key));
    this.innerHTML = `<aside class="wm-folder-sidebar">
      <header class="wm-folder-sidebar__header">
        <div><strong>Mail</strong><small>${escapeHtml(email)}</small></div>
        <button class="wm-circle-button" type="button" data-compose aria-label="Compose">${icon('edit', 16)}</button>
      </header>
      <nav class="wm-folder-nav">
        ${coreItems.map((item) => this.navItem(state, item.view, item.icon, item.label, item.count ? Number(state.status[item.count] ?? 0) : 0)).join('')}
        <span class="wm-nav-label">SMART FOLDERS</span>
        ${smartFolders.map((folder) => this.navItem(state, folder.key as View, smartIcons[folder.key] ?? 'inbox', folder.display_name, 0)).join('')}
      </nav>
      <footer class="wm-account-mini">
        <span class="wm-account-mini__avatar">${escapeHtml(initials(email))}<i></i></span>
        <div><strong>${escapeHtml(firstName(email))}</strong><small>${escapeHtml(email)}</small></div>
        <button type="button" data-view="accounts" aria-label="Connected accounts">${icon('chevron', 15)}</button>
      </footer>
    </aside>`;
    this.querySelector('[data-compose]')?.addEventListener('click', () => emit(events.composeOpen, { mode: 'new' }));
    this.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => button.addEventListener('click', () => emit(events.navigate, { view: button.dataset.view as View })));
  }

  private navItem(state: AppState, view: View, iconName: string, label: string, count: number): string {
    return `<button class="wm-folder-item ${state.view === view ? 'is-active' : ''}" type="button" data-view="${view}">${icon(iconName, 16)}<span>${escapeHtml(label)}</span>${count > 0 ? `<b>${count > 999 ? '999+' : count}</b>` : ''}</button>`;
  }
}
defineElement('wm-folder-sidebar', WmFolderSidebar);
