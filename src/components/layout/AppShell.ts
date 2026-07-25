import { WerseeElement, defineElement } from '../../core/base-component.js';
import type { AppState, View } from '../../types/domain.js';

const screenTags: Record<View, string> = {
  inbox: 'wm-inbox-screen',
  priority: 'wm-priority-screen',
  support: 'wm-support-screen',
  finance: 'wm-finance-screen',
  creators: 'wm-creators-screen',
  security: 'wm-security-screen',
  archive: 'wm-archive-screen',
  trash: 'wm-trash-screen',
  sent: 'wm-sent-screen',
  drafts: 'wm-drafts-screen',
  automations: 'wm-automations-screen',
  summaries: 'wm-summaries-screen',
  accounts: 'wm-accounts-screen',
  settings: 'wm-settings-screen',
};

export class WmAppShell extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<div class="wm-workspace-shell"><wm-app-rail></wm-app-rail><wm-folder-sidebar></wm-folder-sidebar><section class="wm-screen-host"></section></div>`;
    const rail = this.querySelector('wm-app-rail') as HTMLElement & { data: AppState };
    const sidebar = this.querySelector('wm-folder-sidebar') as HTMLElement & { data: AppState };
    rail.data = state;
    sidebar.data = state;
    const host = this.querySelector<HTMLElement>('.wm-screen-host');
    if (!host) return;
    const screen = document.createElement(screenTags[state.view]) as HTMLElement & { data: AppState };
    screen.data = state;
    host.replaceChildren(screen);
  }
}
defineElement('wm-app-shell', WmAppShell);
