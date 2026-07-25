import { WerseeElement } from '../core/base-component.js';
import { emit } from '../core/dom.js';
import { events } from '../core/events.js';

export abstract class ModalBase<T = unknown> extends WerseeElement<T> {
  protected bindModalBehaviour(): void {
    const overlay = this.querySelector<HTMLElement>('.wm-modal-overlay');
    overlay?.addEventListener('mousedown', (event) => {
      if (event.target === overlay) emit(events.modalClose, {});
    });
    this.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', () => emit(events.modalClose, {})));
  }
}
