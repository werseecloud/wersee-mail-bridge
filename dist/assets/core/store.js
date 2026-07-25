export class AppStore {
    state;
    listeners = new Set();
    constructor(initial) {
        this.state = initial;
    }
    get() {
        return this.state;
    }
    set(patch) {
        this.state = { ...this.state, ...patch };
        this.notify();
    }
    update(updater) {
        this.set(updater(this.state));
    }
    subscribe(listener) {
        this.listeners.add(listener);
        listener(this.state);
        return () => this.listeners.delete(listener);
    }
    notify() {
        for (const listener of this.listeners)
            listener(this.state);
    }
}
//# sourceMappingURL=store.js.map