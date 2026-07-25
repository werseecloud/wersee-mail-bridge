import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmPriorityScreen extends SmartFolderScreen {
    config = { title: 'Important', subtitle: 'High-score conversations and deadlines', accent: '#ffb347', icon: 'star' };
}
defineElement('wm-priority-screen', WmPriorityScreen);
//# sourceMappingURL=PriorityScreen.js.map