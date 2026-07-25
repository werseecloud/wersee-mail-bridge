import { WerseeElement, defineElement } from '../../core/base-component.js';
const screenTags = {
    inbox: 'wm-inbox-screen',
    priority: 'wm-priority-screen',
    support: 'wm-support-screen',
    finance: 'wm-finance-screen',
    creators: 'wm-creators-screen',
    security: 'wm-security-screen',
    archive: 'wm-archive-screen',
    trash: 'wm-trash-screen',
    sent: 'wm-sent-screen',
    drafts: 'wm-drafts-screen',
    automations: 'wm-automations-screen',
    summaries: 'wm-summaries-screen',
    accounts: 'wm-accounts-screen',
    settings: 'wm-settings-screen',
};
export class WmAppShell extends WerseeElement {
    render() {
        const state = this.value;
        if (!state)
            return;
        this.innerHTML = `<div class="wm-workspace-shell"><wm-app-rail></wm-app-rail><wm-folder-sidebar></wm-folder-sidebar><section class="wm-screen-host"></section></div>`;
        const rail = this.querySelector('wm-app-rail');
        const sidebar = this.querySelector('wm-folder-sidebar');
        rail.data = state;
        sidebar.data = state;
        const host = this.querySelector('.wm-screen-host');
        if (!host)
            return;
        const screen = document.createElement(screenTags[state.view]);
        screen.data = state;
        host.replaceChildren(screen);
    }
}
defineElement('wm-app-shell', WmAppShell);
//# sourceMappingURL=AppShell.js.map