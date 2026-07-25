import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';
import { initials } from '../../core/format.js';

interface AvatarData { label: string; size?: 'small' | 'medium' | 'large'; status?: 'online' | 'busy' | 'none'; }

export class WmAvatar extends WerseeElement<AvatarData> {
  protected render(): void {
    const data = this.value ?? { label: '' };
    this.innerHTML = `<span class="wm-avatar wm-avatar--${data.size ?? 'medium'}">${escapeHtml(initials(data.label))}${data.status && data.status !== 'none' ? `<i class="wm-avatar__status wm-avatar__status--${data.status}"></i>` : ''}</span>`;
  }
}
defineElement('wm-avatar', WmAvatar);
