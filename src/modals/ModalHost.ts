import { WerseeElement, defineElement } from '../core/base-component.js';
import type { AppState, ComposePayload } from '../types/domain.js';

export class WmModalHost extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state?.modal.name) { this.innerHTML = ''; return; }
    const mapping: Record<string, string> = {
      auth: 'wm-auth-modal',
      compose: 'wm-compose-modal',
      account: 'wm-account-modal',
      automation: 'wm-automation-modal',
      summary: 'wm-summary-modal',
    };
    const tag = mapping[state.modal.name];
    if (!tag) { this.innerHTML = ''; return; }
    this.innerHTML = '';
    const modal = document.createElement(tag) as HTMLElement & { data: unknown };
    if (state.modal.name === 'auth') modal.data = { state, mode: (state.modal.payload as { mode?: string } | undefined)?.mode };
    else if (state.modal.name === 'compose') modal.data = { state, payload: state.modal.payload as ComposePayload };
    else modal.data = state;
    this.append(modal);
  }
}
defineElement('wm-modal-host', WmModalHost);
