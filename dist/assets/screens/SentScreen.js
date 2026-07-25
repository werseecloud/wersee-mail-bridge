import { defineElement } from '../core/base-component.js';
import { OutboundScreenBase } from './OutboundScreenBase.js';
export class WmSentScreen extends OutboundScreenBase {
    screenTitle = 'Sent';
    subtitle = 'Queued, sent and delivered business email';
    emptyTitle = 'No sent email yet';
}
defineElement('wm-sent-screen', WmSentScreen);
//# sourceMappingURL=SentScreen.js.map