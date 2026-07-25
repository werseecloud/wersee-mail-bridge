import { WerseeElement, defineElement } from '../core/base-component.js';
import { escapeHtml, emit } from '../core/dom.js';
import { events } from '../core/events.js';
import { notifications } from '../core/notification-center.js';
import { icon } from '../icons.js';
export class WmSettingsScreen extends WerseeElement {
    render() {
        const state = this.value;
        if (!state)
            return;
        const sound = localStorage.getItem('wersee-mail-sound') !== 'off';
        this.innerHTML = `<section class="wm-management-screen view-enter">
      <header class="wm-management-header"><div><span>${icon('settings', 20)}</span><div><h1>Mail settings</h1><p>Interface, realtime notifications and Wersee account controls.</p></div></div></header>
      <div class="wm-settings-grid">
        ${this.setting('Theme', 'Choose the visual mode for this device.', state.theme === 'light' ? 'Light' : 'Dark', 'theme')}
        ${this.setting('Realtime connection', 'Supabase Postgres Changes keeps the inbox current.', state.realtimeStatus, 'realtime')}
        ${this.setting('Desktop notifications', 'Show a system notification when a new email arrives.', 'Configure', 'notifications')}
        ${this.setting('New email sound', 'Play a quiet custom tone for realtime messages.', sound ? 'On' : 'Off', 'sound')}
        ${this.setting('Wersee account', escapeHtml(state.session?.user.email ?? ''), 'Sign out', 'signout')}
      </div>
      <section class="wm-settings-architecture"><header><span>ARCHITECTURE</span><h2>Static frontend. Supabase server.</h2></header><div><article><b>Render</b><p>Publishes only the custom TypeScript <code>dist/</code> interface.</p></article><article><b>Supabase</b><p>Authentication, RLS, Realtime, Storage, queues and Edge Functions.</p></article><article><b>Resend + STRATO</b><p>Inbound receiving, primary sending and quota fallback.</p></article></div></section>
    </section>`;
        this.querySelector('[data-setting="theme"]')?.addEventListener('click', () => emit(events.theme, { theme: state.theme === 'light' ? 'dark' : 'light' }));
        this.querySelector('[data-setting="signout"]')?.addEventListener('click', () => emit(events.signOut, {}));
        this.querySelector('[data-setting="notifications"]')?.addEventListener('click', async () => {
            const permission = await notifications.requestSystemPermission();
            notifications.toast(permission === 'granted' ? 'Desktop notifications enabled.' : permission === 'unsupported' ? 'System notifications are not supported here.' : 'Notification permission was not granted.', permission === 'granted' ? 'success' : 'warning');
        });
        this.querySelector('[data-setting="sound"]')?.addEventListener('click', () => {
            localStorage.setItem('wersee-mail-sound', sound ? 'off' : 'on');
            notifications.toast(sound ? 'New email sound disabled.' : 'New email sound enabled.', 'success');
            this.render();
        });
    }
    setting(title, description, value, action) {
        return `<article class="wm-setting-card"><span>${icon(action === 'theme' ? 'sun' : action === 'realtime' ? 'refresh' : action === 'notifications' ? 'bell' : action === 'sound' ? 'mail' : 'user', 18)}</span><div><strong>${title}</strong><p>${description}</p></div><button type="button" data-setting="${action}" ${action === 'realtime' ? 'disabled' : ''}>${value}</button></article>`;
    }
}
defineElement('wm-settings-screen', WmSettingsScreen);
//# sourceMappingURL=SettingsScreen.js.map