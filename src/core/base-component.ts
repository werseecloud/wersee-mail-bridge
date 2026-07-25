export abstract class WerseeElement<T = unknown> extends HTMLElement {
  protected value: T | null = null;
  private connected = false;

  set data(value: T) {
    this.value = value;
    if (this.connected) this.render();
  }

  get data(): T | null {
    return this.value;
  }

  connectedCallback(): void {
    this.connected = true;
    this.render();
  }

  disconnectedCallback(): void {
    this.connected = false;
    this.cleanup();
  }

  protected cleanup(): void {}
  protected abstract render(): void;
}

export function defineElement(name: string, constructor: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, constructor);
}
