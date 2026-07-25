import { WerseeElement, defineElement } from '../../core/base-component.js';
import { escapeHtml } from '../../core/dom.js';

interface LabelScoreData { label?: string; score?: number; }
export class WmLabelScore extends WerseeElement<LabelScoreData> {
  protected render(): void {
    const label = this.value?.label;
    if (!label) { this.innerHTML = ''; return; }
    const score = Math.max(0, Math.min(100, Math.round(Number(this.value?.score ?? 0))));
    this.innerHTML = `<span class="wm-label-score"><i style="--score:${score}%"></i><b>${escapeHtml(label)}</b><em>${score}</em></span>`;
  }
}
defineElement('wm-label-score', WmLabelScore);
