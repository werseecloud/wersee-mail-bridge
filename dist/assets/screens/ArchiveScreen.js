import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmArchiveScreen extends SmartFolderScreen {
    config = { title: 'Archive', subtitle: 'Completed conversations kept for reference', accent: '#8ea0b8', icon: 'archive' };
}
defineElement('wm-archive-screen', WmArchiveScreen);
//# sourceMappingURL=ArchiveScreen.js.map