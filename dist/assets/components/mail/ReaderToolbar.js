import { WerseeElement, defineElement } from '../../core/base-component.js';
import { emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { icon } from '../../icons.js';
export class WmReaderToolbar extends WerseeElement {
    render() {
        const message = this.value;
        if (!message)
            return;
        this.innerHTML = `<div class="wm-reader-toolbar">
      <button class="wm-reader-back" type="button" data-mobile-back>${icon('arrowLeft', 17)}<span>Messages</span></button>
      <div class="wm-reader-toolbar__primary">
        <button type="button" data-reply>${icon('reply', 15)}<span>Reply</span></button>
        <button type="button" data-reply-all>${icon('replyAll', 15)}<span>Reply all</span></button>
        <button type="button" data-forward>${icon('forward', 15)}<span>Forward</span></button>
      </div>
      <div class="wm-reader-toolbar__secondary">
        <button type="button" data-important title="Mark important">${icon('star', 16)}</button>
        <button type="button" data-archive title="Archive">${icon('archive', 16)}</button>
        <button type="button" data-trash title="Move to trash">${icon('trash', 16)}</button>
        <button type="button" data-more title="More actions">${icon('more', 18)}</button>
      </div>
    </div>`;
        this.querySelector('[data-reply]')?.addEventListener('click', () => emit(events.reply, { replyAll: false }));
        this.querySelector('[data-reply-all]')?.addEventListener('click', () => emit(events.reply, { replyAll: true }));
        this.querySelector('[data-forward]')?.addEventListener('click', () => emit(events.forward, {}));
        this.querySelector('[data-important]')?.addEventListener('click', () => emit(events.messageAction, { operation: 'add_label', label: 'important' }));
        this.querySelector('[data-archive]')?.addEventListener('click', () => emit(events.messageAction, { operation: 'move_folder', folder: 'archive' }));
        this.querySelector('[data-trash]')?.addEventListener('click', () => emit(events.messageAction, { operation: 'move_folder', folder: 'trash' }));
        this.querySelector('[data-mobile-back]')?.addEventListener('click', () => emit(events.selectMessage, { id: null }));
        this.querySelector('[data-more]')?.addEventListener('click', (event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            emit(events.contextMenu, { x: rect.right - 220, y: rect.bottom + 8, messageId: message.id, read: Boolean(message.read_at) });
        });
    }
}
defineElement('wm-reader-toolbar', WmReaderToolbar);
//# sourceMappingURL=ReaderToolbar.js.map