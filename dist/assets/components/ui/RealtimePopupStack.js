import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml, emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { notifications } from '../../core/notification-center.js';
import { icon } from '../../icons.js';
export class WmRealtimePopupStack extends WerseeElement {
    unsubscribe;
    connectedCallback() {
        this.unsubscribe = notifications.subscribe(() => this.render());
    }
    disconnectedCallback() {
        this.unsubscribe?.();
    }
    render() {
        const popups = notifications.getMailPopups();
        this.innerHTML = `<section class="wm-realtime-popups" aria-live="assertive">${popups.map((popup, index) => `<article class="wm-mail-popup" data-popup-id="${popup.id}" style="--popup-index:${index}"><div class="wm-mail-popup__icon">${icon('mail', 18)}</div><div class="wm-mail-popup__body"><span>NEW EMAIL · REALTIME</span><strong>${escapeHtml(popup.sender)}</strong><b>${escapeHtml(popup.subject)}</b><p>${escapeHtml(popup.preview)}</p><div><button type="button" class="wm-button wm-button--compact wm-button--primary" data-open>Open email</button><button type="button" class="wm-button wm-button--compact wm-button--ghost" data-dismiss>Dismiss</button></div></div><button type="button" class="wm-icon-button wm-mail-popup__close" data-dismiss aria-label="Dismiss">${icon('close', 15)}</button></article>`).join('')}</section>`;
        this.querySelectorAll('[data-popup-id]').forEach((element) => {
            const id = element.dataset.popupId ?? '';
            const popup = popups.find((item) => item.id === id);
            element.querySelector('[data-open]')?.addEventListener('click', () => {
                if (popup)
                    emit(events.notificationOpenMessage, { id: popup.messageId });
                notifications.dismissMail(id);
            });
            element.querySelectorAll('[data-dismiss]').forEach((button) => button.addEventListener('click', () => notifications.dismissMail(id)));
        });
    }
}
defineElement('wm-realtime-popup-stack', WmRealtimePopupStack);
//# sourceMappingURL=RealtimePopupStack.js.map