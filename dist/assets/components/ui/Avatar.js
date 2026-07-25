import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';
import { initials } from '../../core/format.js';
export class WmAvatar extends WerseeElement {
    render() {
        const data = this.value ?? { label: '' };
        this.innerHTML = `<span class="wm-avatar wm-avatar--${data.size ?? 'medium'}">${escapeHtml(initials(data.label))}${data.status && data.status !== 'none' ? `<i class="wm-avatar__status wm-avatar__status--${data.status}"></i>` : ''}</span>`;
    }
}
defineElement('wm-avatar', WmAvatar);
//# sourceMappingURL=Avatar.js.map