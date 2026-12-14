import type { UpdateState } from '../main/updates';

/** What the update window exposes as `window.volm`. */
export interface UpdateBridge {
  load(): Promise<UpdateState>;
  check(): void;
  install(): void;
  cancel(): void;
  /** Closes the window and keeps quiet about this version until Mónica starts again. */
  later(): void;
  openPage(): void;
  onState(callback: (state: UpdateState) => void): void;
}

export const UPDATE_CHANNELS = {
  load: 'update:load',
  check: 'update:check',
  install: 'update:install',
  cancel: 'update:cancel',
  later: 'update:later',
  page: 'update:page',
  state: 'update:state',
} as const;
