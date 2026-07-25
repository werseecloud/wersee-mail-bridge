import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmSupportScreen extends SmartFolderScreen {
    config = { title: 'Support', subtitle: 'Customer questions and active issues', accent: '#53b9ff', icon: 'mail' };
}
defineElement('wm-support-screen', WmSupportScreen);
//# sourceMappingURL=SupportScreen.js.map