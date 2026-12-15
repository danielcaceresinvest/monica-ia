// Words that light up one by one: yours as they are heard, hers as she says them.
import { WordTrack } from '../core/wordTrack';

const seconds = () => performance.now() / 1000;

/** The text inside a slot. The whole of it takes its place at once, so nothing moves while it lights. */
export class LitText {
  private readonly track: WordTrack;
  private line = document.createElement('div');
  private text = '';
  private timer = 0;

  constructor(
    private readonly body: HTMLElement,
    private readonly kind: 'heard' | 'spoken',
  ) {
    this.track = new WordTrack(kind);
    this.startOver();
  }

  set(text: string): void {
    if (text === this.text) return;
    const fresh = this.text === '';
    this.text = text;
    this.track.update(text, seconds());
    clearTimeout(this.timer);
    // Gone: the words stay as they are, for the block to fade out with.
    if (!text) return;
    if (fresh) this.startOver();
    const before = this.body.offsetHeight;
    const left = this.left();
    const { words } = this.track;
    while (this.line.children.length > words.length) this.line.lastElementChild!.remove();
    words.forEach((word, i) => {
      const shown = `${word.text} `;
      const old = this.line.children[i];
      // One of yours can be corrected in place; a different one of hers belongs to another answer.
      if (old && (this.kind === 'heard' || old.textContent === shown)) {
        if (old.textContent !== shown) old.textContent = shown;
        return;
      }
      const span = document.createElement('span');
      span.textContent = shown;
      if (old) old.replaceWith(span);
      else this.line.append(span);
    });
    const glide = { duration: 320, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' };
    const after = this.body.offsetHeight;
    if (!fresh && after !== before) this.body.animate([{ height: `${before}px` }, { height: `${after}px` }], glide);
    // Centred text makes room for each new word: the ones already there slide over instead of jumping.
    const now = this.left();
    if (left !== null && now !== null) this.line.animate([{ translate: `${left - now}px` }, { translate: '0px' }], { ...glide, composite: 'add' });
    this.light();
  }

  /** Where the text starts, while it takes a single line. */
  private left(): number | null {
    const first = this.line.firstElementChild as HTMLElement | null;
    const last = this.line.lastElementChild as HTMLElement | null;
    return first && last && first.offsetTop === last.offsetTop ? first.offsetLeft : null;
  }

  private startOver(): void {
    this.line = document.createElement('div');
    this.line.className = 'lit-text';
    this.body.replaceChildren(this.line);
    this.body.classList.remove('is-long');
  }

  /** She stopped speaking: light whatever the estimate left waiting. */
  finish(): void {
    if (!this.text) return;
    this.track.finish(seconds());
    this.light();
  }

  /** Lights the words whose time has come and waits for the next one. */
  private light = (): void => {
    clearTimeout(this.timer);
    const now = seconds();
    const { words } = this.track;
    const next = words.findIndex((w) => w.start > now);
    const lit = next < 0 ? words.length : next;
    for (let i = 0; i < lit; i++) this.line.children[i].classList.add('is-lit');
    if (next >= 0) this.timer = window.setTimeout(this.light, (words[next].start - now) * 1000 + 4);

    // Keep the newest lit word in view.
    const style = getComputedStyle(this.body);
    const height = parseFloat(style.lineHeight);
    const last = this.line.children[Math.max(0, lit - 1)] as HTMLElement;
    const up = Math.max(0, Math.round(last.offsetTop / height) + 1 - Math.round(parseFloat(style.maxHeight) / height));
    this.line.style.setProperty('--up', String(up));
    this.body.classList.toggle('is-long', up > 0);
  };
}
