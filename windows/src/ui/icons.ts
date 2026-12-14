import type { CardKind, ToolFlavor } from '../core';

// Line icons on a 24 px grid, drawn for VOLM Voice in the spirit of the SF Symbols the Mac app uses.
const PATHS: Record<string, string> = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.8 3.9 5.8 3.9 9s-1.3 6.2-3.9 9c-2.6-2.8-3.9-5.8-3.9-9S9.4 5.8 12 3z"/>',
  envelope: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  drive: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13 7.5 5h9L19 13M16.5 16.5h.01"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  note: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  music: '<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  doc: '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/>',
  code: '<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>',
  scribble: '<path d="M3 15c3-6 5-8 6-7s-3 7-1 8 5-9 7-8-2 8 0 9 3-2 5-4"/>',
  brain: '<path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 2.5h0V4.5zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 2.5h0V4.5z"/><path d="M9 4.5h6M9 20h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5M12 17h.01"/>',
  sparkle: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/>',
};

const FLAVOR_ICON: Record<ToolFlavor, string> = {
  web: 'globe',
  mail: 'envelope',
  calendar: 'calendar',
  drive: 'drive',
  screen: 'eye',
  notes: 'note',
  music: 'music',
  files: 'doc',
  code: 'code',
  draw: 'scribble',
  memory: 'brain',
  generic: 'gear',
};

const CARD_ICON: Record<CardKind, string> = {
  confirm: 'question',
  mail: 'envelope',
  event: 'calendar',
  music: 'music',
  note: 'note',
  file: 'doc',
  screen: 'eye',
  info: 'sparkle',
};

export function icon(name: string, size: number): string {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] ?? PATHS.sparkle}</svg>`;
}

export const flavorIcon = (flavor: ToolFlavor, size: number) => icon(FLAVOR_ICON[flavor], size);
export const cardIcon = (kind: CardKind, size: number) => icon(CARD_ICON[kind], size);
