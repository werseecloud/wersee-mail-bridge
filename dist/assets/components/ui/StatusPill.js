import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';
export class WmStatusPill extends WerseeElement {
    render() {
        const data = this.value ?? { label: '' };
        this.innerHTML = `<span class="wm-status-pill wm-status-pill--${escapeHtml(data.tone ?? 'neutral')} ${data.pulse ? 'is-pulsing' : ''}">${escapeHtml(data.label)}</span>`;
    }
}
defineElement('wm-status-pill', WmStatusPill);
//# sourceMappingURL=StatusPill.js.map