import { defineElement } from '../core/base-component.js';
import { OutboundScreenBase } from './OutboundScreenBase.js';
export class WmDraftsScreen extends OutboundScreenBase {
    screenTitle = 'Drafts';
    subtitle = 'Private drafts waiting for review';
    emptyTitle = 'No drafts saved';
}
defineElement('wm-drafts-screen', WmDraftsScreen);
//# sourceMappingURL=DraftsScreen.js.map