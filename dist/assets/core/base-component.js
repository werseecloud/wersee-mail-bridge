export class WerseeElement extends HTMLElement {
    value = null;
    connected = false;
    set data(value) {
        this.value = value;
        if (this.connected)
            this.render();
    }
    get data() {
        return this.value;
    }
    connectedCallback() {
        this.connected = true;
        this.render();
    }
    disconnectedCallback() {
        this.connected = false;
        this.cleanup();
    }
    cleanup() { }
}
export function defineElement(name, constructor) {
    if (!customElements.get(name))
        customElements.define(name, constructor);
}
//# sourceMappingURL=base-component.js.map