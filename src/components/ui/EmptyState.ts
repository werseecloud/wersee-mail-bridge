import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';
import { icon } from '../../icons.js';

interface EmptyData { icon?: string; title: string; description: string; action?: string; event?: string; eventDetail?: unknown; }
export class WmEmptyState extends WerseeElement<EmptyData> {
  protected render(): void {
    const data = this.value ?? { title: 'Nothing here', description: '' };
    this.innerHTML = `<div class="wm-empty-state view-enter"><span class="wm-empty-state__icon">${icon(data.icon ?? 'inbox', 26)}</span><h3>${escapeHtml(data.title)}</h3><p>${escapeHtml(data.description)}</p>${data.action ? `<button class="wm-button wm-button--primary" type="button" data-empty-action>${escapeHtml(data.action)}</button>` : ''}</div>`;
    this.querySelector('[data-empty-action]')?.addEventListener('click', () => {
      if (data.event) window.dispatchEvent(new CustomEvent(data.event, { detail: data.eventDetail }));
    });
  }
}
defineElement('wm-empty-state', WmEmptyState);
