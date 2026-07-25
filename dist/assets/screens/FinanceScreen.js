import { defineElement } from '../core/base-component.js';
import { SmartFolderScreen } from './SmartFolderScreen.js';
export class WmFinanceScreen extends SmartFolderScreen {
    config = { title: 'Finance', subtitle: 'Invoices, payments and payout conversations', accent: '#56c596', icon: 'summary' };
}
defineElement('wm-finance-screen', WmFinanceScreen);
//# sourceMappingURL=FinanceScreen.js.map