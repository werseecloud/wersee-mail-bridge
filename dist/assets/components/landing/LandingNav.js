import { WerseeElement, defineElement } from '../../core/base-component.js';
import { emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { icon } from '../../icons.js';
export class WmLandingNav extends WerseeElement {
    render() {
        this.innerHTML = `<header class="wm-landing-nav"><a class="wm-wordmark" href="/" aria-label="Wersee Mail home"><span>W</span><b>Wersee Mail</b></a><nav><a href="#workspace">Workspace</a><a href="#automation">Automation</a><a href="#security">Security</a></nav><div><button class="wm-button wm-button--ghost" type="button" data-signin>Sign in</button><button class="wm-button wm-button--primary wm-button--compact" type="button" data-signup>Start using Mail ${icon('chevron', 15)}</button></div></header>`;
        this.querySelector('[data-signin]')?.addEventListener('click', () => emit(events.modalOpen, { name: 'auth', payload: { mode: 'signin' } }));
        this.querySelector('[data-signup]')?.addEventListener('click', () => emit(events.modalOpen, { name: 'auth', payload: { mode: 'signup' } }));
    }
}
defineElement('wm-landing-nav', WmLandingNav);
//# sourceMappingURL=LandingNav.js.map