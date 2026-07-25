import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';
import { notifications } from '../../core/notification-center.js';
import { icon } from '../../icons.js';
export class WmToastCenter extends WerseeElement {
    unsubscribe;
    connectedCallback() {
        this.unsubscribe = notifications.subscribe(() => this.render());
    }
    disconnectedCallback() {
        this.unsubscribe?.();
    }
    render() {
        const notices = notifications.getToasts();
        this.innerHTML = `<div class="wm-toast-stack" aria-live="polite">${notices.map((notice) => `<article class="wm-toast wm-toast--${notice.tone}" data-toast-id="${notice.id}"><span>${icon(notice.tone === 'error' ? 'warning' : notice.tone === 'success' ? 'check' : 'bell', 17)}</span><p>${escapeHtml(notice.message)}</p><button type="button" aria-label="Dismiss">${icon('close', 15)}</button></article>`).join('')}</div>`;
        this.querySelectorAll('[data-toast-id]').forEach((row) => {
            row.querySelector('button')?.addEventListener('click', () => notifications.dismissToast(row.dataset.toastId ?? ''));
        });
    }
}
defineElement('wm-toast-center', WmToastCenter);
//# sourceMappingURL=ToastCenter.js.map