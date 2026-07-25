import { defineElement } from '../core/base-component.js'; import { OutboundScreenBase } from './OutboundScreenBase.js';
export class WmDraftsScreen extends OutboundScreenBase { protected screenTitle='Drafts'; protected subtitle='Private drafts waiting for review'; protected emptyTitle='No drafts saved'; }
defineElement('wm-drafts-screen', WmDraftsScreen);
