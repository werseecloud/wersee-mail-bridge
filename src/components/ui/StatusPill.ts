import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';

interface StatusData { label: string; tone?: string; pulse?: boolean; }
export class WmStatusPill extends WerseeElement<StatusData> {
  protected render(): void {
    const data = this.value ?? { label: '' };
    this.innerHTML = `<span class="wm-status-pill wm-status-pill--${escapeHtml(data.tone ?? 'neutral')} ${data.pulse ? 'is-pulsing' : ''}">${escapeHtml(data.label)}</span>`;
  }
}
defineElement('wm-status-pill', WmStatusPill);
