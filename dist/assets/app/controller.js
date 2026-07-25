import { emailAddress } from '../core/format.js';
import { stripHtml } from '../core/dom.js';
import { notifications } from '../core/notification-center.js';
import { transition } from '../core/view-transition.js';
import { api, supabase, uploadOutboundAttachment } from '../services/supabase.js';
export class MailController {
    store;
    searchTimer = null;
    constructor(store) {
        this.store = store;
    }
    async initialize() {
        const { data } = await supabase.auth.getSession();
        this.store.set({ session: data.session, ready: true });
        if (data.session)
            await this.startAuthenticated();
    }
    async startAuthenticated() {
        try {
            await this.bootstrap();
            await this.loadView();
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to start Wersee Mail.', 'error');
        }
    }
    async bootstrap() {
        const payload = await api('bootstrap', { method: 'POST', body: {} });
        this.store.set({
            meta: payload.meta,
            accounts: payload.accounts,
            status: payload.status,
        });
    }
    async navigate(view) {
        await transition(async () => {
            this.store.set({ view, selected: null, query: '', unreadOnly: false });
        });
        await this.loadView();
    }
    async loadView() {
        const state = this.store.get();
        if (!state.session)
            return;
        this.store.set({ loading: true });
        try {
            if (this.isMailView(state.view)) {
                const folder = state.view === 'inbox' ? 'all' : state.view;
                const payload = await api('inbox', {
                    method: 'POST',
                    body: { folder, q: state.query, limit: 180 },
                });
                const messages = state.unreadOnly ? payload.messages.filter((message) => !message.read_at) : payload.messages;
                const selected = state.selected && messages.some((item) => item.id === state.selected?.id) ? state.selected : null;
                this.store.set({ messages, outbound: [], selected, loading: false });
                return;
            }
            if (state.view === 'sent' || state.view === 'drafts') {
                const payload = await api('outbound', {
                    method: 'POST',
                    body: { view: state.view },
                });
                this.store.set({ outbound: payload.messages, messages: [], loading: false });
                return;
            }
            if (state.view === 'accounts') {
                const payload = await api('accounts', { method: 'POST', body: {} });
                this.store.set({ accounts: payload.accounts, loading: false });
                return;
            }
            if (state.view === 'automations') {
                const payload = await api('automations', { method: 'POST', body: {} });
                this.store.set({ automations: payload.automations, loading: false });
                return;
            }
            if (state.view === 'summaries') {
                const payload = await api('summaries', { method: 'POST', body: {} });
                this.store.set({ summaries: payload.subscriptions, loading: false });
                return;
            }
            this.store.set({ loading: false });
        }
        catch (error) {
            this.store.set({ loading: false });
            notifications.toast(error instanceof Error ? error.message : 'Unable to load this view.', 'error');
        }
    }
    async refresh() {
        await Promise.all([this.bootstrap(), this.loadView()]);
    }
    setSearch(query) {
        this.store.set({ query });
        if (this.searchTimer)
            window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => void this.loadView(), 260);
    }
    async toggleUnread() {
        this.store.update((state) => ({ unreadOnly: !state.unreadOnly }));
        await this.loadView();
    }
    async selectMessage(id) {
        try {
            const payload = await api('message', {
                method: 'POST',
                body: { id },
            });
            const message = payload.message;
            this.store.set({ selected: message });
            if (!message.read_at) {
                await api('message_action', { method: 'POST', body: { id, operation: 'mark_read' } });
                const readAt = new Date().toISOString();
                this.store.update((state) => ({
                    selected: state.selected?.id === id ? { ...state.selected, read_at: readAt } : state.selected,
                    messages: state.messages.map((item) => item.id === id ? { ...item, read_at: readAt } : item),
                    status: { ...state.status, unread: Math.max(0, Number(state.status.unread ?? 1) - 1) },
                }));
            }
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to open this email.', 'error');
        }
    }
    async messageAction(operation, extra = {}) {
        const selected = this.store.get().selected;
        if (!selected)
            return;
        try {
            await api('message_action', {
                method: 'POST',
                body: { id: selected.id, operation, ...extra },
            });
            notifications.toast('Email updated.', 'success');
            await this.refresh();
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to update this email.', 'error');
        }
    }
    async queueAiDraft() {
        const selected = this.store.get().selected;
        if (!selected)
            return;
        try {
            await api('ai_request', {
                method: 'POST',
                body: { inboundId: selected.id, jobType: 'draft_reply' },
            });
            notifications.toast('AI reply draft queued.', 'success');
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to queue an AI draft.', 'error');
        }
    }
    openCompose(payload = { mode: 'new' }) {
        const state = this.store.get();
        if (!state.meta.identities.length) {
            notifications.toast('Connect a business email account before composing.', 'warning');
            void this.navigate('accounts');
            return;
        }
        this.store.set({ modal: { name: 'compose', payload } });
    }
    openReply(replyAll) {
        const state = this.store.get();
        const selected = state.selected;
        if (!selected)
            return;
        const sender = emailAddress(selected.sender);
        const ownAddresses = new Set(state.meta.identities.map((identity) => identity.email.toLowerCase()));
        const recipients = replyAll
            ? [...new Set([sender, ...(selected.recipients ?? [])].filter((address) => !ownAddresses.has(emailAddress(address).toLowerCase())))]
            : [sender];
        const subject = selected.subject?.match(/^re:/i) ? selected.subject : `Re: ${selected.subject || ''}`;
        this.openCompose({
            mode: replyAll ? 'reply-all' : 'reply',
            inboundId: selected.id,
            replyAll,
            to: recipients,
            subject,
            text: selected.ai_reply_draft || '\n\n',
        });
    }
    openForward() {
        const selected = this.store.get().selected;
        if (!selected)
            return;
        this.openCompose({
            mode: 'forward',
            subject: `Fwd: ${selected.subject || ''}`,
            text: `\n\n---------- Forwarded message ----------\nFrom: ${selected.sender}\nSubject: ${selected.subject || ''}\n\n${selected.text_body || stripHtml(selected.html_body)}`,
        });
    }
    async submitCompose(input) {
        try {
            const operation = input.inboundId
                ? input.draft ? 'save_reply_draft' : 'queue_reply'
                : input.draft ? 'save_draft' : 'queue_send';
            const result = await api('outbound_action', {
                method: 'POST',
                body: {
                    operation,
                    inboundId: input.inboundId,
                    identity: input.identity,
                    to: input.to,
                    cc: input.cc,
                    bcc: input.bcc,
                    subject: input.subject,
                    text: input.text,
                    replyAll: input.replyAll,
                    idempotencyKey: crypto.randomUUID(),
                },
            });
            for (const file of input.files)
                await uploadOutboundAttachment(result.id, file);
            this.store.set({ modal: { name: null } });
            notifications.toast(input.draft
                ? 'Draft saved.'
                : input.files.length
                    ? 'Attachments are scanning. The email sends after a clean verdict.'
                    : 'Email queued.', 'success');
            await this.navigate(input.draft ? 'drafts' : 'sent');
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to save this email.', 'error');
        }
    }
    async connectAccount(input) {
        try {
            const result = await api('account_connect', {
                method: 'POST',
                body: input,
            });
            if (result.authorizationUrl) {
                window.location.assign(result.authorizationUrl);
                return;
            }
            this.store.set({ modal: { name: null } });
            notifications.toast('Business inbox connected and verified.', 'success');
            await this.bootstrap();
            await this.loadView();
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to connect this account.', 'error');
        }
    }
    async authorizeAccount(id) {
        try {
            const result = await api('account_authorize', {
                method: 'POST',
                body: { id, redirectUri: `${window.location.origin}/auth/callback` },
            });
            window.location.assign(result.authorizationUrl);
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to authorize this account.', 'error');
        }
    }
    async createAutomation(input) {
        try {
            await api('automation_create', { method: 'POST', body: input });
            this.store.set({ modal: { name: null } });
            notifications.toast('Automation created.', 'success');
            await this.loadView();
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to create this automation.', 'error');
        }
    }
    async toggleAutomation(id, enabled) {
        try {
            await api('automation_toggle', { method: 'POST', body: { id, enabled } });
            this.store.update((state) => ({
                automations: state.automations.map((automation) => automation.id === id ? { ...automation, enabled } : automation),
            }));
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to update this automation.', 'error');
        }
    }
    async createSummary(input) {
        try {
            await api('summary_create', { method: 'POST', body: input });
            this.store.set({ modal: { name: null } });
            notifications.toast('Email summary scheduled.', 'success');
            await this.loadView();
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to save this summary.', 'error');
        }
    }
    async signOut() {
        const { error } = await supabase.auth.signOut();
        if (error)
            notifications.toast(error.message, 'error');
    }
    setTheme(theme) {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem('wersee-mail-theme', theme);
        this.store.set({ theme });
    }
    isMailView(view) {
        return ['inbox', 'priority', 'support', 'finance', 'creators', 'security', 'archive', 'trash'].includes(view);
    }
}
//# sourceMappingURL=controller.js.map