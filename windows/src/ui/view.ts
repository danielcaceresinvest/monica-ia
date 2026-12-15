// The parts the island and the stage share: what Mónica heard and said, her card, the status line.
import { type Card, needsAnswer } from '../core';
import type { Look, UiBridge, ViewState } from '../shared/view';
import { cardIcon, flavorIcon } from './icons';
import { type LightModel, LightRenderer, lightModel } from './light';
import { SplitText } from './splitText';

/** The preload's API for the island and the stage. */
export const volm = (window as unknown as { volm: UiBridge }).volm;

/** A block that comes and goes: its content leaves, then the height closes. */
export class Slot {
  readonly el: HTMLElement;
  readonly body: HTMLElement;

  constructor(parent: HTMLElement, className: string) {
    this.el = document.createElement('div');
    this.el.className = `slot ${className} is-hidden`;
    this.body = document.createElement('div');
    this.body.className = 'slot-body';
    this.el.append(this.body);
    parent.append(this.el);
  }

  set visible(on: boolean) {
    this.el.classList.toggle('is-hidden', !on);
  }
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function renderCard(card: Card, onAnswer: (yes: boolean) => void): HTMLElement {
  const el = document.createElement('div');
  el.className = `card${needsAnswer(card) ? ' is-confirm' : ''}`;
  el.innerHTML = `
    <div class="card-head">
      <span class="card-icon">${cardIcon(card.kind, 16)}</span>
      <div class="card-text">
        <div class="card-title">${escape(card.title)}</div>
        ${card.detail ? `<div class="card-detail">${escape(card.detail)}</div>` : ''}
      </div>
    </div>
    ${needsAnswer(card) ? '<div class="card-answers"><button class="answer no">No</button><button class="answer yes">Sí, hazlo</button></div>' : ''}`;
  el.querySelector('.answer.no')?.addEventListener('click', (e) => {
    e.stopPropagation();
    onAnswer(false);
  });
  el.querySelector('.answer.yes')?.addEventListener('click', (e) => {
    e.stopPropagation();
    onAnswer(true);
  });
  return el;
}

/** You, her, card and status, inside `root`, updated from each view. */
export class Conversation {
  private you: Slot;
  private her: Slot;
  private card: Slot;
  private status: HTMLElement;
  private yourWords: SplitText;
  private herWords: SplitText;
  private lastCardKey = '';
  private lastStatus = '';

  constructor(root: HTMLElement) {
    this.you = new Slot(root, 'you');
    this.her = new Slot(root, 'her');
    this.yourWords = new SplitText(this.you.body, 'heard');
    this.herWords = new SplitText(this.her.body, 'spoken');
    this.card = new Slot(root, 'card-slot');
    this.status = document.createElement('div');
    this.status.className = 'status';
    root.append(this.status);
  }

  update(view: ViewState): void {
    const s = view.subtitles;
    this.you.visible = s.you.length > 0;
    // Once she has it, what you said steps back.
    this.you.el.classList.toggle('is-past', view.state !== 'listening');
    this.yourWords.set(s.you);
    this.her.visible = s.her.length > 0;
    this.herWords.set(s.her);
    if (view.state !== 'speaking') this.herWords.finish();

    const key = s.card ? `${s.card.kind}|${s.card.title}|${s.card.detail}` : '';
    if (key !== this.lastCardKey) {
      this.lastCardKey = key;
      if (s.card) this.card.body.replaceChildren(renderCard(s.card, (yes) => volm.answer(yes)));
    }
    this.card.visible = s.card !== null;

    const mark = s.flavor && view.state === 'thinking' ? `<span class="flavor">${flavorIcon(s.flavor, 12)}</span>` : '';
    const text = view.state === 'idle' || view.state === 'offline' ? (view.notice ?? s.status) : s.status;
    const html = `${mark}<span class="status-text">${escape(text)}</span>`;
    if (html === this.lastStatus) return;
    const words = (s: string) => s.replace(/\d+/g, '');
    this.status.classList.toggle('is-new', words(html) !== words(this.lastStatus));
    this.lastStatus = html;
    this.status.innerHTML = html;
  }
}

/** Loads the licensed typefaces if the main process found them, else the CSS fallbacks stay. */
export function applyFonts(look: Look): void {
  const load = (family: string, url: string | null) => {
    if (!url) return;
    const face = new FontFace(family, `url("${url}")`);
    face
      .load()
      .then((loaded) => {
        document.fonts.add(loaded);
        document.documentElement.classList.add(`has-${family.toLowerCase()}`);
      })
      .catch(() => {});
  };
  load('Grotesk', look.fonts.grotesk);
}

/** Wires the light's canvas to the bridge's view, level and look messages. */
export function connectLight(canvas: HTMLCanvasElement): { model: LightModel; show(on: boolean): void } {
  const model = lightModel();
  let renderer: LightRenderer | null = null;
  try {
    renderer = new LightRenderer(canvas, model);
  } catch (error) {
    console.error('light', error);
    canvas.classList.add('no-webgl');
  }
  volm.onLevels((levels) => {
    model.inputLevel = levels.input;
    model.outputLevel = levels.output;
  });
  volm.onLook((look) => {
    model.viscosity = look.viscosity;
    model.turbulence = look.turbulence;
    model.reaction = look.reaction;
    model.cut = look.cut;
    applyFonts(look);
  });
  return {
    model,
    show(on) {
      if (renderer) renderer.visible = on;
    },
  };
}
