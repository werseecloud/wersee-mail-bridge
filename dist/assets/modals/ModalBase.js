import { WerseeElement } from '../core/base-component.js';
import { emit } from '../core/dom.js';
import { events } from '../core/events.js';
export class ModalBase extends WerseeElement {
    bindModalBehaviour() {
        const overlay = this.querySelector('.wm-modal-overlay');
        overlay?.addEventListener('mousedown', (event) => {
            if (event.target === overlay)
                emit(events.modalClose, {});
        });
        this.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', () => emit(events.modalClose, {})));
    }
}
//# sourceMappingURL=ModalBase.js.map