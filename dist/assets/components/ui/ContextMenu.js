import { WerseeElement, defineElement } from '../../core/base-component.js';
import { emit, on } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { icon } from '../../icons.js';
export class WmContextMenu extends WerseeElement {
    payload = null;
    cleanups = [];
    connectedCallback() {
        this.cleanups.push(on(events.contextMenu, (detail) => {
            this.payload = detail;
            this.render();
        }));
        this.cleanups.push(on(events.contextMenuClose, () => {
            this.payload = null;
            this.render();
        }));
        window.addEventListener('click', this.close);
        window.addEventListener('blur', this.close);
        this.render();
    }
    disconnectedCallback() {
        for (const cleanup of this.cleanups)
            cleanup();
        window.removeEventListener('click', this.close);
        window.removeEventListener('blur', this.close);
    }
    close = () => {
        if (!this.payload)
            return;
        this.payload = null;
        this.render();
    };
    render() {
        if (!this.payload) {
            this.innerHTML = '';
            return;
        }
        const left = Math.min(this.payload.x, window.innerWidth - 230);
        const top = Math.min(this.payload.y, window.innerHeight - 350);
        this.innerHTML = `<nav class="wm-context-menu" style="left:${left}px;top:${top}px" role="menu">
      ${this.item('reply', 'Reply', 'reply')}
      ${this.item('replyAll', 'Reply all', 'reply-all')}
      ${this.item('forward', 'Forward', 'forward')}
      <span></span>
      ${this.item('star', 'Mark important', 'important')}
      ${this.item('mail', this.payload.read ? 'Mark unread' : 'Mark read', this.payload.read ? 'mark_unread' : 'mark_read')}
      ${this.item('archive', 'Archive', 'archive')}
      ${this.item('trash', 'Move to trash', 'trash', true)}
    </nav>`;
        this.querySelectorAll('[data-context-action]').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                const action = button.dataset.contextAction ?? '';
                const id = this.payload?.messageId;
                if (!id)
                    return;
                emit(events.selectMessage, { id, silent: true });
                window.setTimeout(() => {
                    if (action === 'reply')
                        emit(events.reply, { replyAll: false });
                    else if (action === 'reply-all')
                        emit(events.reply, { replyAll: true });
                    else if (action === 'forward')
                        emit(events.forward, {});
                    else if (action === 'important')
                        emit(events.messageAction, { operation: 'add_label', label: 'important' });
                    else if (action === 'archive')
                        emit(events.messageAction, { operation: 'move_folder', folder: 'archive' });
                    else if (action === 'trash')
                        emit(events.messageAction, { operation: 'move_folder', folder: 'trash' });
                    else
                        emit(events.messageAction, { operation: action });
                }, 0);
                this.close();
            });
        });
    }
    item(iconName, label, action, destructive = false) {
        return `<button type="button" role="menuitem" data-context-action="${action}" class="${destructive ? 'is-destructive' : ''}">${icon(iconName, 16)}<span>${label}</span></button>`;
    }
}
defineElement('wm-context-menu', WmContextMenu);
//# sourceMappingURL=ContextMenu.js.map