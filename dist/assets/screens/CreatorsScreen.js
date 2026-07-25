import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmCreatorsScreen extends SmartFolderScreen {
    config = { title: 'Creators', subtitle: 'Creator applications, partnerships and campaigns', accent: '#ec78b6', icon: 'user' };
}
defineElement('wm-creators-screen', WmCreatorsScreen);
//# sourceMappingURL=CreatorsScreen.js.map