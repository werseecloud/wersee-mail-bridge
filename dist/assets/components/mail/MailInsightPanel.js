import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml, emit } from '../../core/dom.js';
import { events } from '../../core/events.js';
import { icon } from '../../icons.js';
export class WmMailInsightPanel extends WerseeElement {
    render() {
        const state = this.value;
        if (!state)
            return;
        const message = state.selected;
        if (!message) {
            this.innerHTML = `<aside class="wm-insight-panel"><header><span>MAIL INTELLIGENCE</span><h3>Live workspace</h3></header><div class="wm-insight-stat"><b>${state.status.unread ?? 0}</b><span>Unread</span></div><div class="wm-insight-stat"><b>${state.status.connectedAccounts ?? 0}</b><span>Accounts</span></div><div class="wm-insight-stat"><b>${state.status.quarantined ?? 0}</b><span>Quarantined</span></div><section><strong>${icon('shield', 16)} Protection</strong><p>Realtime policies, provider isolation and attachment security are active.</p></section></aside>`;
            return;
        }
        const scores = Object.entries(message.label_scores ?? {}).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 5);
        this.innerHTML = `<aside class="wm-insight-panel view-enter">
      <header><span>MAIL INTELLIGENCE</span><h3>Message signals</h3></header>
      <section class="wm-insight-summary"><strong>${icon('sparkles', 16)} Summary</strong><p>${escapeHtml(message.ai_summary || 'No AI summary has been generated for this email yet.')}</p>${message.ai_summary ? '' : `<button type="button" class="wm-button wm-button--ghost wm-button--compact" data-ai-summary>Generate summary</button>`}</section>
      <section><strong>Label scores</strong>${scores.length ? `<div class="wm-score-list">${scores.map(([label, score]) => `<div><span>${escapeHtml(label)}</span><i><b style="width:${Math.max(0, Math.min(100, Number(score)))}%"></b></i><em>${Math.round(Number(score))}</em></div>`).join('')}</div>` : '<p>No scored labels are available.</p>'}</section>
      <section><strong>${icon('shield', 16)} Security</strong><p>Attachment state: <b>${escapeHtml(message.attachment_security_status || 'not applicable')}</b></p></section>
    </aside>`;
        this.querySelector('[data-ai-summary]')?.addEventListener('click', () => emit(events.aiSummary, {}));
    }
}
defineElement('wm-mail-insight-panel', WmMailInsightPanel);
//# sourceMappingURL=MailInsightPanel.js.map