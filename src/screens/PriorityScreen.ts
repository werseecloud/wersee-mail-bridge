import { defineElement } from '../core/base-component.js'; import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmPriorityScreen extends SmartFolderScreen { protected config = { title: 'Important', subtitle: 'High-score conversations and deadlines', accent: '#ffb347', icon: 'star' }; }
defineElement('wm-priority-screen', WmPriorityScreen);
