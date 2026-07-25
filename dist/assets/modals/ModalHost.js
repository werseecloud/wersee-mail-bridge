import { WerseeElement, defineElement } from '../core/base-component.js';
export class WmModalHost extends WerseeElement {
    render() {
        const state = this.value;
        if (!state?.modal.name) {
            this.innerHTML = '';
            return;
        }
        const mapping = {
            auth: 'wm-auth-modal',
            compose: 'wm-compose-modal',
            account: 'wm-account-modal',
            automation: 'wm-automation-modal',
            summary: 'wm-summary-modal',
        };
        const tag = mapping[state.modal.name];
        if (!tag) {
            this.innerHTML = '';
            return;
        }
        this.innerHTML = '';
        const modal = document.createElement(tag);
        if (state.modal.name === 'auth')
            modal.data = { state, mode: state.modal.payload?.mode };
        else if (state.modal.name === 'compose')
            modal.data = { state, payload: state.modal.payload };
        else
            modal.data = state;
        this.append(modal);
    }
}
defineElement('wm-modal-host', WmModalHost);
//# sourceMappingURL=ModalHost.js.map