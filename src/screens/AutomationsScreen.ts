import { WerseeElement, defineElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { formatDateTime } from '../core/format.js';
import { icon } from '../icons.js';
import type { AppState } from '../types/domain.js';

export class WmAutomationsScreen extends WerseeElement<AppState> {
  protected render(): void {
    const state = this.value;
    if (!state) return;
    this.innerHTML = `<section class="wm-management-screen view-enter">
      <header class="wm-management-header"><div><span>${icon('automation', 20)}</span><div><h1>Automations</h1><p>Build deterministic mail workflows and optional AI actions.</p></div></div><button class="wm-button wm-button--primary" type="button" data-create>${icon('plus', 15)} New automation</button></header>
      <div class="wm-automation-overview"><article><b>${state.automations.length}</b><span>Rules</span></article><article><b>${state.automations.reduce((sum, item) => sum + Number(item.run_count ?? 0), 0)}</b><span>Total runs</span></article><article><b>${state.automations.reduce((sum, item) => sum + Number(item.success_count ?? 0), 0)}</b><span>Successful</span></article></div>
      <div class="wm-automation-list">${state.loading ? '<wm-loading-skeleton></wm-loading-skeleton>' : state.automations.length ? state.automations.map((automation, index) => `<article class="wm-automation-card" style="--row-delay:${Math.min(index, 16) * 35}ms"><span class="wm-automation-card__icon">${icon('automation', 18)}</span><div><header><strong>${escapeHtml(automation.name)}</strong><label class="wm-switch"><input type="checkbox" data-toggle-id="${automation.id}" ${automation.enabled ? 'checked' : ''}><span></span></label></header><p>${escapeHtml(automation.description || this.descriptionFor(automation.trigger_type))}</p><footer><span>Trigger: ${escapeHtml(automation.trigger_type.replaceAll('_', ' '))}</span><span>${automation.actions.length} action${automation.actions.length === 1 ? '' : 's'}</span><span>Last run: ${escapeHtml(formatDateTime(automation.last_run_at))}</span></footer></div></article>`).join('') : '<wm-empty-state></wm-empty-state>'}</div>
    </section>`;
    if (!state.loading && !state.automations.length) {
      const empty = this.querySelector('wm-empty-state') as HTMLElement & { data: unknown };
      empty.data = { icon: 'automation', title: 'No automations yet', description: 'Create a rule for support, finance, security or any scored label.', action: 'Create automation', event: events.modalOpen, eventDetail: { name: 'automation' } };
    }
    this.querySelector('[data-create]')?.addEventListener('click', () => emit(events.modalOpen, { name: 'automation' }));
    this.querySelectorAll<HTMLInputElement>('[data-toggle-id]').forEach((input) => input.addEventListener('change', () => emit(events.automationToggle, { id: input.dataset.toggleId, enabled: input.checked })));
  }

  private descriptionFor(trigger: string): string {
    return trigger === 'schedule' ? 'Runs on the configured schedule.' : `Runs when ${trigger.replaceAll('_', ' ')} occurs.`;
  }
}
defineElement('wm-automations-screen', WmAutomationsScreen);
