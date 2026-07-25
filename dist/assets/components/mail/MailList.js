import { WerseeElement, defineElement } from '../../core/base-component.js';
export class WmMailList extends WerseeElement {
    render() {
        const data = this.value;
        if (!data)
            return;
        if (data.loading) {
            this.innerHTML = '<wm-loading-skeleton></wm-loading-skeleton>';
            const skeleton = this.querySelector('wm-loading-skeleton');
            skeleton.data = 8;
            return;
        }
        if (!data.messages.length) {
            this.innerHTML = '<wm-empty-state></wm-empty-state>';
            const empty = this.querySelector('wm-empty-state');
            empty.data = { icon: 'inbox', title: 'No emails here', description: 'This folder updates automatically through Supabase Realtime.' };
            return;
        }
        this.innerHTML = '<div class="wm-mail-list"></div>';
        const list = this.querySelector('.wm-mail-list');
        data.messages.forEach((message, index) => {
            const row = document.createElement('wm-mail-list-item');
            row.data = { message, selected: data.selectedId === message.id, index };
            list?.append(row);
        });
    }
}
defineElement('wm-mail-list', WmMailList);
//# sourceMappingURL=MailList.js.map