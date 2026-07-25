import { WerseeElement, defineElement } from '../../core/base-component.js';
import { icon } from '../../icons.js';
const features = [
    ['inbox', 'Unified realtime inbox', 'Resend, STRATO, Gmail, Microsoft 365 and IMAP accounts stay current through Supabase Realtime.'],
    ['automation', 'Useful automations', 'Route support, score invoices, request AI drafts and trigger Wersee Workflows.'],
    ['summary', 'Daily summaries', 'Receive a clear briefing with unread conversations, deadlines and messages that need attention.'],
    ['link', 'Connect business accounts', 'OAuth PKCE for Gmail and Microsoft, plus verified IMAP and SMTP for custom providers.'],
    ['shield', 'Attachment security', 'Inbound and outbound files remain blocked until the security pipeline records a clean verdict.'],
    ['sparkles', 'Built to extend', 'Supabase functions, database events, Realtime, MCP and AI jobs form one expandable platform.'],
];
export class WmFeatureGrid extends WerseeElement {
    render() {
        this.innerHTML = `<section id="workspace" class="wm-feature-section"><header><span>ONE MAIL WORKSPACE</span><h2>Everything around the conversation</h2><p>A calm, custom interface for email, automations, summaries and connected accounts.</p></header><div>${features.map((feature, index) => `<article style="--row-delay:${index * 55}ms"><span>${icon(feature[0], 21)}</span><h3>${feature[1]}</h3><p>${feature[2]}</p><i></i></article>`).join('')}</div></section>`;
    }
}
defineElement('wm-feature-grid', WmFeatureGrid);
//# sourceMappingURL=FeatureGrid.js.map