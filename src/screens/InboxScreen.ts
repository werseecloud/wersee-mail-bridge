import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmInboxScreen extends SmartFolderScreen { protected config = { title: 'Inbox', subtitle: 'Live email from every connected account', accent: '#8d6bff', icon: 'inbox' }; }
defineElement('wm-inbox-screen', WmInboxScreen);
