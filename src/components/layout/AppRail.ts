import { WerseeElement, defineElement } from '../../core/base-component.js';
import { emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { icon } from '../../icons.js';
import type { AppState, View } from '../../types/domain.js';

const railItems: Array<{ view: View; icon: string; label: string }> = [
  { view: 'inbox', icon: 'inbox', label: 'Inbox' },
  { view: 'sent', icon: 'send', label: 'Sent' },
  { view: 'automations', icon: 'automation', label: 'Automations' },
  { view: 'summaries', icon: 'summary', label: 'Summaries' },
  { view: 'accounts', icon: 'link', label: 'Accounts' },
];

export class WmAppRail extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<aside class="wm-app-rail">
      <button class="wm-rail-logo" type="button" data-view="inbox" aria-label="Wersee Mail home">W</button>
      <nav>${railItems.map((item) => `<button class="wm-rail-button ${state.view === item.view ? 'is-active' : ''}" type="button" data-view="${item.view}" aria-label="${item.label}" title="${item.label}">${icon(item.icon, 19)}<i></i></button>`).join('')}</nav>
      <span class="wm-rail-spacer"></span>
      <button class="wm-rail-button" type="button" data-theme aria-label="Change theme" title="Change theme">${icon(state.theme === 'light' ? 'moon' : 'sun', 19)}</button>
      <button class="wm-rail-button ${state.view === 'settings' ? 'is-active' : ''}" type="button" data-view="settings" aria-label="Settings" title="Settings">${icon('settings', 19)}</button>
    </aside>`;
    this.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((button) => button.addEventListener('click', () => emit(events.navigate, { view: button.dataset.view as View })));
    this.querySelector('[data-theme]')?.addEventListener('click', () => emit(events.theme, { theme: state.theme === 'light' ? 'dark' : 'light' }));
  }
}
defineElement('wm-app-rail', WmAppRail);
