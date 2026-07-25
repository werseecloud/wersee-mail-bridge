import { WerseeElement, defineElement } from '../../core/base-component.js';
import type { MailMessage } from '../../types/domain.js';

interface MailListData { messages: MailMessage[]; selectedId?: string; loading: boolean; }
export class WmMailList extends WerseeElement<MailListData> {
  protected render(): void {
    const data = this.value;
    if (!data) return;
    if (data.loading) {
      this.innerHTML = '<wm-loading-skeleton></wm-loading-skeleton>';
      const skeleton = this.querySelector('wm-loading-skeleton') as HTMLElement & { data: number };
      skeleton.data = 8;
      return;
    }
    if (!data.messages.length) {
      this.innerHTML = '<wm-empty-state></wm-empty-state>';
      const empty = this.querySelector('wm-empty-state') as HTMLElement & { data: unknown };
      empty.data = { icon: 'inbox', title: 'No emails here', description: 'This folder updates automatically through Supabase Realtime.' };
      return;
    }
    this.innerHTML = '<div class="wm-mail-list"></div>';
    const list = this.querySelector<HTMLElement>('.wm-mail-list');
    data.messages.forEach((message, index) => {
      const row = document.createElement('wm-mail-list-item') as HTMLElement & { data: unknown };
      row.data = { message, selected: data.selectedId === message.id, index };
      list?.append(row);
    });
  }
}
defineElement('wm-mail-list', WmMailList);
