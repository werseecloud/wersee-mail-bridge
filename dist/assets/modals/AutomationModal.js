import { defineElement } from '../core/base-component.js';
import { escapeHtml, emit, queryRequired } from '../core/dom.js';
import { events } from '../core/events.js';
import { icon } from '../icons.js';
import { ModalBase } from './ModalBase.js';
export class WmAutomationModal extends ModalBase {
    render() {
        const state = this.value;
        if (!state)
            return;
        this.innerHTML = `<div class="wm-modal-overlay"><section class="wm-modal wm-automation-modal" role="dialog" aria-modal="true"><button class="wm-modal-close" type="button" data-modal-close>${icon('close', 16)}</button><header><span>MAIL AUTOMATION</span><h2>Create a focused rule</h2><p>One trigger, clear conditions and safe server-side actions.</p></header><form id="wm-automation-form">
      <label class="wm-field"><span>Automation name</span><div class="wm-input-shell">${icon('automation', 16)}<input name="name" type="text" maxlength="160" placeholder="Prepare replies for support" required></div></label>
      <div class="wm-form-grid"><label class="wm-field"><span>Trigger</span><div class="wm-select-shell"><select name="triggerType"><option value="inbound_received">New inbound email</option><option value="label_applied">Label applied</option><option value="outbound_status">Outbound status changed</option><option value="schedule">Schedule</option><option value="manual">Manual</option></select>${icon('down', 14)}</div></label><label class="wm-field"><span>Condition label</span><div class="wm-select-shell"><select name="label"><option value="">Any email</option>${state.meta.labels.map((label) => `<option value="${escapeHtml(label.key)}">${escapeHtml(label.display_name)}</option>`).join('')}</select>${icon('down', 14)}</div></label></div>
      <label class="wm-field"><span>Action</span><div class="wm-select-shell"><select name="action"><option value="ai_draft_reply">Create AI reply draft</option><option value="ai_summary">Create AI summary</option><option value="add_label">Add Important label</option><option value="move_folder">Move to Support</option><option value="mark_read">Mark read</option><option value="set_priority">Set high priority</option></select>${icon('down', 14)}</div></label>
      <div class="wm-automation-preview"><span>${icon('mail', 17)}</span><i></i><span>${icon('automation', 17)}</span><i></i><span>${icon('check', 17)}</span><p>Trigger</p><p>Conditions</p><p>Action</p></div>
      <button class="wm-button wm-button--primary wm-button--full wm-button--large" type="submit">Create automation ${icon('chevron', 16)}</button>
    </form></section></div>`;
        this.bindModalBehaviour();
        this.querySelector('#wm-automation-form')?.addEventListener('submit', (event) => {
            event.preventDefault();
            const values = new FormData(queryRequired(this, '#wm-automation-form'));
            const action = String(values.get('action') ?? 'add_label');
            const actions = action === 'add_label'
                ? [{ type: 'add_label', label: 'important', score: 90 }]
                : action === 'move_folder'
                    ? [{ type: 'move_folder', folder: 'support' }]
                    : action === 'set_priority'
                        ? [{ type: 'set_priority', priority: 1 }]
                        : [{ type: action }];
            const label = String(values.get('label') ?? '');
            emit(events.automationSubmit, {
                name: String(values.get('name') ?? ''),
                triggerType: String(values.get('triggerType') ?? 'inbound_received'),
                conditions: label ? { label } : {},
                actions,
            });
        });
    }
}
defineElement('wm-automation-modal', WmAutomationModal);
//# sourceMappingURL=AutomationModal.js.map