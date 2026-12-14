// The parts the island and the stage share: what Mónica heard and said, her card, the status line.
import { type Card, needsAnswer } from '../core';
import type { Look, UiBridge, ViewState } from '../shared/view';
import { cardIcon, flavorIcon } from './icons';
import { type OrbModel, OrbRenderer, orbModel } from './orb';

/** The preload's API for the island and the stage. */
export const volm = (window as unknown as { volm: UiBridge }).volm;

/** A block that eases in and out: height collapses while the content blurs and fades. */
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
  private lastCardKey = '';

  constructor(root: HTMLElement) {
    this.you = new Slot(root, 'you');
    this.her = new Slot(root, 'her');
    this.card = new Slot(root, 'card-slot');
    this.status = document.createElement('div');
    this.status.className = 'status';
    root.append(this.status);
  }

  update(view: ViewState): void {
    const s = view.subtitles;
    this.you.visible = s.you.length > 0;
    if (s.you) this.you.body.textContent = s.you;
    this.her.visible = s.her.length > 0;
    if (s.her) this.her.body.textContent = s.her;

    const key = s.card ? `${s.card.kind}|${s.card.title}|${s.card.detail}` : '';
    if (key !== this.lastCardKey) {
      this.lastCardKey = key;
      if (s.card) this.card.body.replaceChildren(renderCard(s.card, (yes) => volm.answer(yes)));
    }
    this.card.visible = s.card !== null;

    const mark =
      s.flavor && view.state === 'thinking'
        ? `<span class="flavor">${flavorIcon(s.flavor, 11)}</span>`
        : `<span class="dot dot-${view.state}"></span>`;
    const text = view.state === 'idle' || view.state === 'offline' ? (view.notice ?? s.status) : s.status;
    this.status.innerHTML = `${mark}<span class="status-text">${escape(text.toUpperCase())}</span>`;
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
  load('Mono', look.fonts.mono);
}

/** Wires a canvas orb to the bridge's view, level and look messages. */
export function connectOrb(canvas: HTMLCanvasElement): OrbModel {
  const model = orbModel();
  try {
    new OrbRenderer(canvas, model);
  } catch (error) {
    console.error('orb', error);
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
  return model;
}
