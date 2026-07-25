import { defineElement } from '../core/base-component.js';
import { escapeHtml, emit, queryRequired } from '../core/dom.js';
import { events } from '../core/events.js';
import { icon } from '../icons.js';
import { ModalBase } from './ModalBase.js';
export class WmSummaryModal extends ModalBase {
    render() {
        const state = this.value;
        if (!state)
            return;
        const email = state.session?.user.email ?? '';
        this.innerHTML = `<div class="wm-modal-overlay"><section class="wm-modal wm-summary-modal" role="dialog" aria-modal="true"><button class="wm-modal-close" type="button" data-modal-close>${icon('close', 16)}</button><header><span>EMAIL SUMMARY</span><h2>Schedule your briefing</h2><p>Get a custom overview of unread, important and failed business email.</p></header><form id="wm-summary-form">
      <label class="wm-field"><span>Send summary to</span><div class="wm-input-shell">${icon('mail', 16)}<input name="recipient" type="email" value="${escapeHtml(email)}" required></div></label>
      <div class="wm-form-grid"><label class="wm-field"><span>Frequency</span><div class="wm-select-shell"><select name="frequency"><option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option></select>${icon('down', 14)}</div></label><label class="wm-field"><span>Local time</span><div class="wm-input-shell">${icon('clock', 16)}<input name="localTime" type="time" value="08:00" required></div></label></div>
      <label class="wm-field"><span>Timezone</span><div class="wm-input-shell">${icon('calendar', 16)}<input name="timezone" type="text" value="Europe/Amsterdam" required></div></label>
      <label class="wm-check-card"><input name="aiEnabled" type="checkbox" checked><span>${icon('sparkles', 18)}</span><div><strong>AI-enriched briefing</strong><p>Add a concise overview and action points when an AI provider is configured.</p></div><i></i></label>
      <button class="wm-button wm-button--primary wm-button--full wm-button--large" type="submit">Schedule summary ${icon('chevron', 16)}</button>
    </form></section></div>`;
        this.bindModalBehaviour();
        this.querySelector('#wm-summary-form')?.addEventListener('submit', (event) => {
            event.preventDefault();
            const form = queryRequired(this, '#wm-summary-form');
            const values = new FormData(form);
            emit(events.summarySubmit, {
                recipient: String(values.get('recipient') ?? ''),
                frequency: String(values.get('frequency') ?? 'daily'),
                localTime: String(values.get('localTime') ?? '08:00'),
                timezone: String(values.get('timezone') ?? 'Europe/Amsterdam'),
                aiEnabled: queryRequired(form, 'input[name="aiEnabled"]').checked,
            });
        });
    }
}
defineElement('wm-summary-modal', WmSummaryModal);
//# sourceMappingURL=SummaryModal.js.map