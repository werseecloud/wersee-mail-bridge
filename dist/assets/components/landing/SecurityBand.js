import { WerseeElement, defineElement } from '../../core/base-component.js';
import { icon } from '../../icons.js';
export class WmSecurityBand extends WerseeElement {
    render() {
        this.innerHTML = `<section id="security" class="wm-security-band"><div><span>PRIVATE BY DEFAULT</span><h2>Business email stays behind Wersee authentication and database policies.</h2><p>The Render site publishes only the interface. Supabase owns authentication, RLS, Realtime, encrypted provider secrets, queues and server-side email actions.</p></div><ul><li>${icon('shield', 18)} Row Level Security</li><li>${icon('lock', 18)} OAuth PKCE</li><li>${icon('paperclip', 18)} Fail-closed scanning</li><li>${icon('refresh', 18)} Realtime updates</li></ul></section>`;
    }
}
defineElement('wm-security-band', WmSecurityBand);
//# sourceMappingURL=SecurityBand.js.map