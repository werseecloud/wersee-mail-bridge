import { defineElement } from '../core/base-component.js'; import { OutboundScreenBase } from './OutboundScreenBase.js';
export class WmSentScreen extends OutboundScreenBase { protected screenTitle='Sent'; protected subtitle='Queued, sent and delivered business email'; protected emptyTitle='No sent email yet'; }
defineElement('wm-sent-screen', WmSentScreen);
