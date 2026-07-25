class NotificationCenter {
    toasts = [];
    mailPopups = [];
    listeners = new Set();
    getToasts() { return this.toasts; }
    getMailPopups() { return this.mailPopups; }
    subscribe(listener) {
        this.listeners.add(listener);
        listener();
        return () => this.listeners.delete(listener);
    }
    toast(message, tone = 'neutral', duration = 4300) {
        const id = crypto.randomUUID();
        this.toasts = [...this.toasts, { id, message, tone, createdAt: Date.now() }].slice(-5);
        this.notify();
        window.setTimeout(() => this.dismissToast(id), duration);
        return id;
    }
    mail(input) {
        const id = crypto.randomUUID();
        const popup = { id, ...input, createdAt: Date.now() };
        this.mailPopups = [popup, ...this.mailPopups].slice(0, 4);
        this.notify();
        this.systemNotification(popup);
        this.playSoftTone();
        window.setTimeout(() => this.dismissMail(id), 12_000);
        return id;
    }
    dismissToast(id) {
        this.toasts = this.toasts.filter((notice) => notice.id !== id);
        this.notify();
    }
    dismissMail(id) {
        this.mailPopups = this.mailPopups.filter((notice) => notice.id !== id);
        this.notify();
    }
    async requestSystemPermission() {
        if (!('Notification' in window))
            return 'unsupported';
        return Notification.requestPermission();
    }
    systemNotification(popup) {
        if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible')
            return;
        const notification = new Notification(popup.sender, {
            body: `${popup.subject}\n${popup.preview}`,
            tag: `wersee-mail-${popup.messageId}`,
            icon: '/assets/mail-icon.svg',
        });
        notification.onclick = () => {
            window.focus();
            window.dispatchEvent(new CustomEvent('wm:notification-open-message', { detail: { id: popup.messageId } }));
            notification.close();
        };
    }
    playSoftTone() {
        if (localStorage.getItem('wersee-mail-sound') === 'off')
            return;
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass)
                return;
            const context = new AudioContextClass();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(620, context.currentTime);
            oscillator.frequency.exponentialRampToValueAtTime(780, context.currentTime + 0.12);
            gain.gain.setValueAtTime(0.0001, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.04, context.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.24);
            oscillator.connect(gain).connect(context.destination);
            oscillator.start();
            oscillator.stop(context.currentTime + 0.25);
            oscillator.addEventListener('ended', () => void context.close());
        }
        catch {
            // Audio is a progressive enhancement and never blocks mail updates.
        }
    }
    notify() {
        for (const listener of this.listeners)
            listener();
    }
}
export const notifications = new NotificationCenter();
//# sourceMappingURL=notification-center.js.map