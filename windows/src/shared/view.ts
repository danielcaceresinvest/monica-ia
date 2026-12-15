import type { Subtitles, VoiceState } from '../core';

/** What the island and the stage draw. */
export interface ViewState {
  state: VoiceState;
  subtitles: Subtitles;
  followUpProgress: number;
  /** A problem or a download worth showing when nothing else is going on. */
  notice: string | null;
}

/** `island` floats under the top edge with every corner round; `notch` hangs from it. */
export type Shape = 'island' | 'notch';

export interface Levels {
  input: number;
  output: number;
}

/** The island's shape, the light's settings and the optional licensed font, as a file URL. */
export interface Look {
  shape: Shape;
  viscosity: number;
  turbulence: number;
  reaction: number;
  cut: boolean;
  fonts: { grotesk: string | null };
}

/** What the island and stage pages expose as `window.volm`. */
export interface UiBridge {
  onView(callback: (view: ViewState) => void): void;
  onLevels(callback: (levels: Levels) => void): void;
  onLook(callback: (look: Look) => void): void;
  ready(): void;
  tap(): void;
  answer(yes: boolean): void;
  /** Island only: the pointer is over the island itself, so the window should take clicks. */
  hover(inside: boolean): void;
  /** Stage only. */
  fullScreen(): void;
}

export const UI_CHANNELS = {
  view: 'ui:view',
  levels: 'ui:levels',
  look: 'ui:look',
  ready: 'ui:ready',
  tap: 'ui:tap',
  answer: 'ui:answer',
  hover: 'ui:hover',
  fullScreen: 'ui:full-screen',
} as const;
