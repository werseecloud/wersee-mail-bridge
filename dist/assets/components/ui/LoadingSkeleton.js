import { WerseeElement, defineElement } from '../../core/base-component.js';
export class WmLoadingSkeleton extends WerseeElement {
    render() {
        const count = this.value ?? 7;
        this.innerHTML = `<div class="wm-skeleton-list" aria-label="Loading emails">${Array.from({ length: count }, (_, index) => `<div class="wm-skeleton-row" style="--delay:${index * 45}ms"><i></i><div><b></b><span></span><small></small></div><em></em></div>`).join('')}</div>`;
    }
}
defineElement('wm-loading-skeleton', WmLoadingSkeleton);
//# sourceMappingURL=LoadingSkeleton.js.map