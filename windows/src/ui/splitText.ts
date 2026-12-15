// Text that comes into focus word by word: yours as it is heard, hers as she says it.
import { WordTrack } from '../core/wordTrack';

const seconds = () => performance.now() / 1000;

/** The text inside a slot. The whole of it takes its place at once, so nothing moves while it comes in. */
export class SplitText {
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
    if (!text) return this.leave();
    if (fresh) this.startOver();
    const before = this.body.offsetHeight;
    const left = this.left();
    const { words } = this.track;
    while (this.line.children.length > words.length) {
      // With it goes the space that followed.
      this.line.lastChild!.remove();
      this.line.lastChild!.remove();
    }
    words.forEach((word, i) => {
      const old = this.line.children[i];
      // One of yours can be corrected in place; a different one of hers belongs to another answer.
      if (old && (this.kind === 'heard' || old.textContent === word.text)) {
        if (old.textContent !== word.text) old.textContent = word.text;
        return;
      }
      const span = document.createElement('span');
      span.textContent = word.text;
      if (old) old.replaceWith(span);
      else this.line.append(span, ' ');
    });
    const glide = { duration: 320, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' };
    const after = this.body.offsetHeight;
    if (!fresh && after !== before) this.body.animate([{ height: `${before}px` }, { height: `${after}px` }], glide);
    // Centred text makes room for each new word: the ones already there slide over instead of jumping.
    const now = this.left();
    if (left !== null && now !== null) this.line.animate([{ translate: `${left - now}px` }, { translate: '0px' }], { ...glide, composite: 'add' });
    this.advance();
  }

  /** Where the text starts, while it takes a single line. */
  private left(): number | null {
    const first = this.line.firstElementChild as HTMLElement | null;
    const last = this.line.lastElementChild as HTMLElement | null;
    return first && last && first.offsetTop === last.offsetTop ? first.offsetLeft : null;
  }

  private startOver(): void {
    this.line = document.createElement('div');
    this.line.className = 'split-text';
    this.body.replaceChildren(this.line);
    this.body.classList.remove('is-long');
  }

  /** The words go, first to last, while their block closes. */
  private leave(): void {
    const words = [...this.line.children] as HTMLElement[];
    words.forEach((word, i) => word.style.setProperty('--turn', (i / words.length).toFixed(3)));
    this.line.classList.add('is-leaving');
  }

  /** She stopped speaking: bring in whatever the estimate left waiting. */
  finish(): void {
    if (!this.text) return;
    this.track.finish(seconds());
    this.advance();
  }

  /** Brings in the words whose time has come and waits for the next one. */
  private advance = (): void => {
    clearTimeout(this.timer);
    const now = seconds();
    const { words } = this.track;
    const next = words.findIndex((w) => w.start > now);
    const count = next < 0 ? words.length : next;
    for (let i = 0; i < count; i++) this.line.children[i].classList.add('is-in');
    if (next >= 0) this.timer = window.setTimeout(this.advance, (words[next].start - now) * 1000 + 4);

    // Keep the newest word in view.
    const style = getComputedStyle(this.body);
    const height = parseFloat(style.lineHeight);
    const room = parseFloat(style.maxHeight) - 2 * parseFloat(style.paddingTop);
    const last = this.line.children[Math.max(0, count - 1)] as HTMLElement;
    const up = Math.max(0, Math.round(last.offsetTop / height) + 1 - Math.round(room / height));
    this.line.style.setProperty('--up', String(up));
    this.body.classList.toggle('is-long', up > 0);
  };
}
