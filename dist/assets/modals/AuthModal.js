import { defineElement } from '../core/base-component.js';
import { emit, queryRequired } from '../core/dom.js';
import { events } from '../core/events.js';
import { notifications } from '../core/notification-center.js';
import { icon } from '../icons.js';
import { sendMagicLink, submitAuth } from '../services/auth.js';
import { ModalBase } from './ModalBase.js';
export class WmAuthModal extends ModalBase {
    mode = 'signin';
    busy = false;
    showPassword = false;
    set data(value) {
        this.value = value;
        this.mode = value.state.recoveryMode ? 'recover' : value.mode ?? 'signin';
        if (this.isConnected)
            this.render();
    }
    render() {
        const data = this.value;
        if (!data)
            return;
        const config = this.config();
        this.innerHTML = `<div class="wm-modal-overlay wm-modal-overlay--auth"><section class="wm-modal wm-auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button class="wm-modal-close" type="button" data-modal-close aria-label="Close">${icon('close', 16)}</button><div class="wm-auth-brand"><span>W</span><b>WERSEE ACCOUNT</b></div><header><h2 id="auth-title">${config.title}</h2><p>${config.description}</p></header><form id="wm-auth-form">
      <label class="wm-field"><span>Email address</span><div class="wm-input-shell">${icon('mail', 16)}<input name="email" type="email" autocomplete="email" ${this.mode === 'recover' ? 'disabled' : ''} required placeholder="you@company.com"></div></label>
      ${this.mode === 'reset' ? '' : `<label class="wm-field"><span>${this.mode === 'recover' ? 'New password' : 'Password'}</span><div class="wm-input-shell">${icon('lock', 16)}<input name="password" type="${this.showPassword ? 'text' : 'password'}" autocomplete="${this.mode === 'signin' ? 'current-password' : 'new-password'}" minlength="8" required placeholder="At least 8 characters"><button type="button" data-password-toggle aria-label="Show password">${icon('eye', 15)}</button></div></label>`}
      ${['signup', 'recover'].includes(this.mode) ? `<label class="wm-field"><span>Confirm password</span><div class="wm-input-shell">${icon('lock', 16)}<input name="passwordConfirm" type="${this.showPassword ? 'text' : 'password'}" autocomplete="new-password" minlength="8" required placeholder="Repeat password"></div></label>` : ''}
      ${this.mode === 'signup' ? `<label class="wm-field"><span>Display name</span><div class="wm-input-shell">${icon('user', 16)}<input name="displayName" type="text" autocomplete="name" placeholder="Your name"></div></label>` : ''}
      <button class="wm-button wm-button--primary wm-button--full wm-button--large" type="submit" ${this.busy ? 'disabled' : ''}>${this.busy ? '<i class="wm-inline-spinner"></i>' : ''}${config.submit}</button>
      ${this.mode === 'signin' ? `<button class="wm-auth-magic" type="button" data-magic>${icon('mail', 15)} Email me a secure sign-in link</button>` : ''}
    </form><footer>${this.switches()}</footer><small>Mailbox access is protected by Supabase authentication and per-user Row Level Security.</small></section></div>`;
        this.bindModalBehaviour();
        this.querySelector('[data-password-toggle]')?.addEventListener('click', () => { this.showPassword = !this.showPassword; this.render(); });
        this.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => { this.mode = button.dataset.mode; this.render(); }));
        this.querySelector('[data-magic]')?.addEventListener('click', () => void this.magicLink());
        this.querySelector('#wm-auth-form')?.addEventListener('submit', (event) => void this.submit(event));
    }
    async submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        this.busy = true;
        this.render();
        try {
            const message = await submitAuth({
                mode: this.mode,
                email: String(values.get('email') ?? this.value?.state.session?.user.email ?? '').trim(),
                password: String(values.get('password') ?? ''),
                passwordConfirm: String(values.get('passwordConfirm') ?? ''),
                displayName: String(values.get('displayName') ?? ''),
            });
            notifications.toast(message, 'success');
            if (this.mode === 'signin' || this.mode === 'recover')
                emit(events.modalClose, {});
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Authentication failed.', 'error');
        }
        finally {
            this.busy = false;
            if (this.isConnected)
                this.render();
        }
    }
    async magicLink() {
        const email = queryRequired(this, 'input[name="email"]').value.trim();
        if (!email) {
            notifications.toast('Enter your email address first.', 'warning');
            return;
        }
        try {
            notifications.toast(await sendMagicLink(email), 'success');
        }
        catch (error) {
            notifications.toast(error instanceof Error ? error.message : 'Unable to send the link.', 'error');
        }
    }
    config() {
        if (this.mode === 'signup')
            return { title: 'Create your Wersee account', description: 'One Wersee login for your private mail workspace.', submit: 'Create account' };
        if (this.mode === 'reset')
            return { title: 'Reset your password', description: 'We will send a secure recovery link to your Wersee email.', submit: 'Send recovery email' };
        if (this.mode === 'recover')
            return { title: 'Choose a new password', description: 'Set the password you will use across Wersee.', submit: 'Update password' };
        return { title: 'Sign in to Wersee Mail', description: 'Use the same email and password as your Wersee account.', submit: 'Sign in' };
    }
    switches() {
        if (this.mode === 'signin')
            return `<button type="button" data-mode="reset">Forgot password?</button><span>·</span><button type="button" data-mode="signup">Create Wersee account</button>`;
        return `<button type="button" data-mode="signin">Back to sign in</button>`;
    }
}
defineElement('wm-auth-modal', WmAuthModal);
//# sourceMappingURL=AuthModal.js.map