import { WerseeElement, defineElement } from '../../core/base-component.js';
import { icon } from '../../icons.js';
export class WmHeroMailPreview extends WerseeElement {
    render() {
        const people = [
            ['Hannah Morgan', 'Meeting scheduled', 'I scheduled a meeting with the team.', '12:41'],
            ['Megan Clarke', 'Marketing campaign', 'Here is the latest update on our campaign.', '12:32'],
            ['Brandon Williams', 'Product launch', 'Could we discuss the launch this week?', 'Yesterday'],
            ['Reid Smith', 'My friend Julie loves Wersee', 'Good morning, I wanted to introduce Julie.', 'Yesterday'],
            ['Rachel Davis', 'New creator application', 'A new creator joined the programme.', '2d'],
        ];
        this.innerHTML = `<div class="wm-hero-preview" aria-label="Wersee Mail interface preview"><div class="wm-preview-glow wm-preview-glow--one"></div><div class="wm-preview-glow wm-preview-glow--two"></div><div class="wm-preview-window">
      <aside class="wm-preview-rail"><b>W</b>${['inbox', 'star', 'send', 'edit', 'automation'].map((name, index) => `<span class="${index === 0 ? 'is-active' : ''}">${icon(name, 15)}</span>`).join('')}<i></i>${icon('settings', 15)}</aside>
      <aside class="wm-preview-folders"><header><strong>Email</strong><span>${icon('plus', 13)}</span></header><nav><b>${icon('inbox', 14)} Inbox <em>14</em></b><span>${icon('star', 14)} Important</span><span>${icon('send', 14)} Sent</span><span>${icon('edit', 14)} Drafts</span><small>FOLDERS</small><span>${icon('user', 14)} Creators</span><span>${icon('summary', 14)} Finance</span></nav><footer><i>RV</i><div><b>Raeven</b><small>raevenvoge2@gmail.com</small></div></footer></aside>
      <section class="wm-preview-messages"><header><div><strong>Inbox</strong><small>14 messages</small></div><span>${icon('edit', 14)}</span></header><label>${icon('search', 13)} Search mail</label><nav><b>All</b><span>Read</span><span>Unread</span></nav>${people.map((person, index) => `<article class="${index === 1 ? 'is-selected' : ''}"><i>${person[0].split(' ').map((part) => part[0]).join('')}</i><div><strong>${person[0]}</strong><b>${person[1]}</b><small>${person[2]}</small></div><time>${person[3]}</time></article>`).join('')}</section>
      <main class="wm-preview-reader"><header><span>${icon('reply', 13)} Reply</span><span>${icon('replyAll', 13)} Reply all</span><span>${icon('forward', 13)} Forward</span><i></i><span>${icon('archive', 13)}</span><span>${icon('trash', 13)}</span></header><section><div class="wm-preview-person"><b>MC</b><div><strong>Megan Clarke</strong><small>to Raeven and the Wersee team</small></div><time>12:32</time></div><h3>Update on the marketing campaign</h3><p>Good morning,</p><p>Here is the latest update. Creator conversations are active and the new mail workspace keeps every follow-up in one clear place.</p><p>We can assign labels, prepare replies and connect the next business inbox.</p><div class="wm-preview-reply">${icon('reply', 14)} Reply to Megan</div></section></main>
    </div></div>`;
    }
}
defineElement('wm-hero-mail-preview', WmHeroMailPreview);
//# sourceMappingURL=HeroMailPreview.js.map