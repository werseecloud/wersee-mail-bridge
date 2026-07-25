import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmSecurityScreen extends SmartFolderScreen {
    config = { title: 'Security', subtitle: 'Account alerts and sensitive messages', accent: '#ff6e75', icon: 'shield' };
}
defineElement('wm-security-screen', WmSecurityScreen);
//# sourceMappingURL=SecurityScreen.js.map