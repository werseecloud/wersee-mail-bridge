import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmTrashScreen extends SmartFolderScreen {
    config = { title: 'Trash', subtitle: 'Messages moved out of the active workspace', accent: '#9aa0aa', icon: 'trash' };
}
defineElement('wm-trash-screen', WmTrashScreen);
//# sourceMappingURL=TrashScreen.js.map