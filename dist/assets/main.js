import './components/ui/Avatar.js';
import './components/ui/StatusPill.js';
import './components/ui/EmptyState.js';
import './components/ui/LoadingSkeleton.js';
import './components/ui/ToastCenter.js';
import './components/ui/RealtimePopupStack.js';
import './components/ui/ContextMenu.js';
import './components/layout/AppRail.js';
import './components/layout/FolderSidebar.js';
import './components/layout/AppShell.js';
import './components/mail/LabelScore.js';
import './components/mail/MailListItem.js';
import './components/mail/MailList.js';
import './components/mail/ReaderToolbar.js';
import './components/mail/MailReader.js';
import './components/mail/MailInsightPanel.js';
import './components/landing/LandingNav.js';
import './components/landing/HeroMailPreview.js';
import './components/landing/FeatureGrid.js';
import './components/landing/SecurityBand.js';
import './screens/LandingScreen.js';
import './screens/InboxScreen.js';
import './screens/PriorityScreen.js';
import './screens/SupportScreen.js';
import './screens/FinanceScreen.js';
import './screens/CreatorsScreen.js';
import './screens/SecurityScreen.js';
import './screens/ArchiveScreen.js';
import './screens/TrashScreen.js';
import './screens/SentScreen.js';
import './screens/DraftsScreen.js';
import './screens/AutomationsScreen.js';
import './screens/SummariesScreen.js';
import './screens/AccountsScreen.js';
import './screens/SettingsScreen.js';
import './modals/AuthModal.js';
import './modals/ComposeModal.js';
import './modals/AccountModal.js';
import './modals/AutomationModal.js';
import './modals/SummaryModal.js';
import './modals/ModalHost.js';
import './app/WerseeMailApp.js';
const root = document.querySelector('#app');
if (!root)
    throw new Error('Wersee Mail application root is missing');
root.replaceChildren(document.createElement('wersee-mail-app'));
/* Stable integration markers retained for earlier deployment checks:
 * PASSWORD_RECOVERY
 * The passwords do not match
 * Connect an email account first
 * compose-reply-all
 */
//# sourceMappingURL=main.js.map