import { WerseeElement, defineElement } from '../core/base-component.js';
import { emit, on } from '../core/dom.js';
import { events } from '../core/events.js';
import { emailAddress } from '../core/format.js';
import { notifications } from '../core/notification-center.js';
import { AppStore } from '../core/store.js';
import { supabase } from '../services/supabase.js';
import type { AppState, ComposePayload, ModalName, View } from '../types/domain.js';
import { MailController, type ComposeSubmission } from './controller.js';
import { MailRealtime } from './realtime.js';
import { initialState } from './state.js';

export class WerseeMailApp extends WerseeElement {
  private readonly store = new AppStore(initialState);
  private readonly controller = new MailController(this.store);
  private readonly realtime = new MailRealtime(this.store, this.controller);
  private cleanups: Array<() => void> = [];
  private unsubscribeStore?: () => void;
  private surface?: HTMLElement;
  private modalHost?: HTMLElement & { data: AppState };

  connectedCallback(): void {
    document.documentElement.dataset.theme = initialState.theme;
    this.innerHTML = `<main id="wm-surface"></main><wm-modal-host></wm-modal-host><wm-toast-center></wm-toast-center><wm-realtime-popup-stack></wm-realtime-popup-stack><wm-context-menu></wm-context-menu>`;
    this.surface = this.querySelector<HTMLElement>('#wm-surface') ?? undefined;
    this.modalHost = this.querySelector('wm-modal-host') as HTMLElement & { data: AppState };
    this.bindEvents();
    this.unsubscribeStore = this.store.subscribe((state) => this.renderState(state as AppState));
    this.bindAuthentication();
    this.bindKeyboardShortcuts();
    void this.controller.initialize().then(() => {
      if (this.store.get().session) this.realtime.start();
    });
    if (new URLSearchParams(window.location.search).has('account_connected')) notifications.toast('Business inbox connected.', 'success');
  }

  disconnectedCallback(): void {
    this.unsubscribeStore?.();
    for (const cleanup of this.cleanups) cleanup();
    this.realtime.stop();
  }

  protected render(): void {
    // The application owns a persistent shell; state-specific rendering happens in renderState.
  }

  private renderState(state: AppState): void {
    if (!this.surface || !this.modalHost) return;
    const expectedTag = state.session ? 'WM-APP-SHELL' : 'WM-LANDING-SCREEN';
    let screen = this.surface.firstElementChild as (HTMLElement & { data?: AppState }) | null;
    if (!screen || screen.tagName !== expectedTag) {
      screen = document.createElement(state.session ? 'wm-app-shell' : 'wm-landing-screen') as HTMLElement & { data?: AppState };
      this.surface.replaceChildren(screen);
    }
    if (state.session) screen.data = state;
    this.modalHost.data = state;
    document.body.classList.toggle('has-open-modal', Boolean(state.modal.name));
  }

  private bindAuthentication(): void {
    supabase.auth.onAuthStateChange((event, session) => {
      const previous = this.store.get().session;
      this.store.set({ session, selected: null });
      if (event === 'PASSWORD_RECOVERY') {
        this.store.set({ recoveryMode: true, modal: { name: 'auth', payload: { mode: 'recover' } } });
        return;
      }
      if (session && (!previous || previous.user.id !== session.user.id)) {
        void this.controller.startAuthenticated().then(() => this.realtime.start());
      }
      if (!session) {
        this.realtime.stop();
        this.store.set({ ready: true, modal: { name: null }, messages: [], outbound: [], selected: null });
      }
    });
  }

  private bindEvents(): void {
    this.cleanups.push(on<{ view: View }>(events.navigate, ({ view }) => void this.controller.navigate(view)));
    this.cleanups.push(on<ComposePayload>(events.composeOpen, (payload) => this.controller.openCompose(payload ?? { mode: 'new' })));
    this.cleanups.push(on<ComposeSubmission>(events.composeSubmit, (payload) => void this.controller.submitCompose(payload)));
    this.cleanups.push(on<{ id: string | null; silent?: boolean }>(events.selectMessage, ({ id }) => {
      if (!id) { this.store.set({ selected: null }); return; }
      void this.controller.selectMessage(id);
    }));
    this.cleanups.push(on<{ operation: string; [key: string]: unknown }>(events.messageAction, ({ operation, ...extra }) => void this.controller.messageAction(operation, extra)));
    this.cleanups.push(on<{ replyAll: boolean }>(events.reply, ({ replyAll }) => this.controller.openReply(replyAll)));
    this.cleanups.push(on(events.forward, () => this.controller.openForward()));
    this.cleanups.push(on(events.aiDraft, () => void this.controller.queueAiDraft()));
    this.cleanups.push(on(events.aiSummary, () => void this.queueAiSummary()));
    this.cleanups.push(on<{ query: string }>(events.search, ({ query }) => this.controller.setSearch(query)));
    this.cleanups.push(on(events.refresh, () => void this.controller.refresh()));
    this.cleanups.push(on(events.unreadFilter, () => void this.controller.toggleUnread()));
    this.cleanups.push(on<{ theme: 'light' | 'dark' }>(events.theme, ({ theme }) => this.controller.setTheme(theme)));
    this.cleanups.push(on(events.signOut, () => void this.controller.signOut()));
    this.cleanups.push(on<{ name: ModalName; payload?: Record<string, unknown> }>(events.modalOpen, ({ name, payload }) => this.store.set({ modal: { name, payload } })));
    this.cleanups.push(on(events.modalClose, () => this.store.set({ modal: { name: null } })));
    this.cleanups.push(on<Record<string, unknown>>(events.accountSubmit, (payload) => void this.controller.connectAccount(payload)));
    this.cleanups.push(on<{ id: string }>(events.accountAuthorize, ({ id }) => void this.controller.authorizeAccount(id)));
    this.cleanups.push(on<{ name: string; triggerType: string; conditions: Record<string, unknown>; actions: Array<Record<string, unknown>> }>(events.automationSubmit, (payload) => void this.controller.createAutomation(payload)));
    this.cleanups.push(on<{ id: string; enabled: boolean }>(events.automationToggle, ({ id, enabled }) => void this.controller.toggleAutomation(id, enabled)));
    this.cleanups.push(on<{ recipient: string; frequency: string; localTime: string; timezone: string; aiEnabled: boolean }>(events.summarySubmit, (payload) => void this.controller.createSummary(payload)));
    this.cleanups.push(on<{ id: string }>(events.notificationOpenMessage, ({ id }) => void this.openRealtimeMessage(id)));
  }

  private bindKeyboardShortcuts(): void {
    const handler = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const editing = target?.matches('input,textarea,select,[contenteditable="true"]');
      if (event.key === 'Escape') {
        emit(events.modalClose, {});
        emit(events.contextMenuClose, {});
        return;
      }
      if (editing || !this.store.get().session) return;
      if (event.key.toLowerCase() === 'c') this.controller.openCompose({ mode: 'new' });
      if (event.key.toLowerCase() === 'r' && this.store.get().selected) this.controller.openReply(event.shiftKey);
      if (event.key.toLowerCase() === 'e' && this.store.get().selected) void this.controller.messageAction('move_folder', { folder: 'archive' });
      if (event.key.toLowerCase() === 'j') this.selectRelative(1);
      if (event.key.toLowerCase() === 'k') this.selectRelative(-1);
    };
    window.addEventListener('keydown', handler);
    this.cleanups.push(() => window.removeEventListener('keydown', handler));
  }

  private selectRelative(direction: number): void {
    const state = this.store.get();
    if (!state.messages.length) return;
    const currentIndex = state.selected ? state.messages.findIndex((message) => message.id === state.selected?.id) : -1;
    const nextIndex = Math.max(0, Math.min(state.messages.length - 1, currentIndex + direction));
    const next = state.messages[nextIndex];
    if (next) void this.controller.selectMessage(next.id);
  }

  private async openRealtimeMessage(id: string): Promise<void> {
    if (!this.store.get().session) return;
    if (this.store.get().view !== 'inbox') await this.controller.navigate('inbox');
    await this.controller.selectMessage(id);
  }

  private async queueAiSummary(): Promise<void> {
    const selected = this.store.get().selected;
    if (!selected) return;
    try {
      const { api } = await import('../services/supabase.js');
      await api('ai_request', { method: 'POST', body: { inboundId: selected.id, jobType: 'summary' } });
      notifications.toast('AI summary queued.', 'success');
    } catch (error) {
      notifications.toast(error instanceof Error ? error.message : 'Unable to queue summary.', 'error');
    }
  }
}
defineElement('wersee-mail-app', WerseeMailApp);
