import { BrowserWindow, type IpcMainEvent, clipboard, ipcMain, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type ApplyRequest, CEREBRO_CHANNELS as C } from '../shared/cerebroBridge';
import { SETTINGS_CHANNELS as S, type SettingsSnapshot } from '../shared/settingsBridge';
import { UPDATE_CHANNELS as UP } from '../shared/updateBridge';
import { type Look, UI_CHANNELS as U, type ViewState } from '../shared/view';
import type { AppModel, AppPaths } from './appModel';
import { BRAINS } from './brains';
import { VOICES } from './models';
import { PTT_KEYS } from './pushToTalk';
import { mergeSettings, type Settings } from './settings';
import { RELEASES_PAGE } from './updates';

const ISLAND = { width: 580, height: 480 };
const isOpen = (view: ViewState) => view.state !== 'idle' && view.state !== 'offline';

/** Optional licensed typefaces in resources/fonts: a face whose name has "mono" is the mono one. */
function findFonts(resources: string): Look['fonts'] {
  const dir = path.join(resources, 'fonts');
  const fonts: Look['fonts'] = { grotesk: null, mono: null };
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.(otf|ttf|woff2?)$/i.test(f));
  } catch {
    return fonts;
  }
  const pick = (list: string[]) => {
    const file = list.find((f) => /regular|book|roman/i.test(f)) ?? list.sort()[0];
    return file ? pathToFileURL(path.join(dir, file)).href : null;
  };
  fonts.mono = pick(files.filter((f) => /mono/i.test(f)));
  fonts.grotesk = pick(files.filter((f) => !/mono/i.test(f)));
  return fonts;
}

/** The island, the stage ("modo clase") and the settings window. */
export class Interface {
  private island: BrowserWindow;
  private stage: BrowserWindow | null = null;
  private settings: BrowserWindow | null = null;
  private cerebro: BrowserWindow | null = null;
  private update: BrowserWindow | null = null;
  /** Sign-in pages shown during a brain setup, which the Cerebro window may open again. */
  private readonly signInUrls = new Set<string>();
  private hideTimer: NodeJS.Timeout | null = null;
  private levelTimer: NodeJS.Timeout;
  private readonly fonts: Look['fonts'];

  constructor(
    private readonly model: AppModel,
    private readonly paths: AppPaths,
    private readonly log: (message: string) => void,
  ) {
    this.fonts = findFonts(paths.resources);
    if (this.fonts.grotesk || this.fonts.mono) log(`fonts: grotesk=${this.fonts.grotesk ?? '-'} mono=${this.fonts.mono ?? '-'}`);
    this.island = this.createIsland();
    this.installIpc();
    model.onView = (view) => this.viewChanged(view);
    model.onPrefs = () => this.prefsChanged();
    model.ui = {
      toggleStage: () => this.toggleStage(),
      stageOpen: () => this.stage !== null,
      openSettings: () => this.openSettings(),
      openCerebro: () => this.openCerebro(),
      openUpdate: () => this.openUpdate(),
    };
    model.updater.onChange = (state) => {
      this.update?.webContents.send(UP.state, state);
      model.refresh();
    };
    this.levelTimer = setInterval(() => this.sendLevels(), 33);
    screen.on('display-metrics-changed', () => this.placeIsland());
    screen.on('display-added', () => this.placeIsland());
    screen.on('display-removed', () => this.placeIsland());
  }

  destroy(): void {
    clearInterval(this.levelTimer);
  }

  private webPreferences(preload: string) {
    return {
      preload: path.join(this.paths.out, 'preload', preload),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    };
  }

  private page(name: string): string {
    return path.join(this.paths.out, 'renderer', `${name}.html`);
  }

  private look(): Look {
    const p = this.model.prefs;
    return { viscosity: p.viscosity, turbulence: p.turbulence, reaction: p.reaction, cut: p.cut, fonts: this.fonts };
  }

  // MARK: - Island

  private createIsland(): BrowserWindow {
    const win = new BrowserWindow({
      ...ISLAND,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      title: 'Mónica',
      webPreferences: this.webPreferences('ui.js'),
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(true, { forward: true });
    win.webContents.on('render-process-gone', (_e, details) => {
      this.log(`island gone: ${details.reason}`);
      setTimeout(() => !win.isDestroyed() && win.webContents.reload(), 1000);
    });
    void win.loadFile(this.page('island'));
    this.island = win;
    this.placeIsland();
    return win;
  }

  /** Top centre of the main screen's work area, so a taskbar at the top pushes it down. */
  private placeIsland(): void {
    if (!this.island || this.island.isDestroyed()) return;
    const area = screen.getPrimaryDisplay().workArea;
    this.island.setBounds({
      x: Math.round(area.x + (area.width - ISLAND.width) / 2),
      y: area.y,
      width: ISLAND.width,
      height: ISLAND.height,
    });
  }

  private viewChanged(view: ViewState): void {
    for (const win of this.windows()) win.webContents.send(U.view, view);
    if (this.island.isDestroyed()) return;
    if (isOpen(view)) {
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = null;
      if (!this.island.isVisible()) {
        this.placeIsland();
        this.island.showInactive();
        this.island.setAlwaysOnTop(true, 'screen-saver');
      }
    } else if (this.island.isVisible() && !this.hideTimer) {
      // Let the closing animation play, then take the window away so it never sits over anything.
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null;
        if (!isOpen(this.model.view) && !this.island.isDestroyed()) {
          this.island.setIgnoreMouseEvents(true, { forward: true });
          this.island.hide();
        }
      }, 500);
    }
  }

  private sendLevels(): void {
    const targets = this.windows().filter((w) => w.isVisible());
    if (targets.length === 0) return;
    for (const win of targets) win.webContents.send(U.levels, this.model.levels);
  }

  private windows(): BrowserWindow[] {
    return [this.island, this.stage].filter((w): w is BrowserWindow => w !== null && !w.isDestroyed());
  }

  // MARK: - Stage

  toggleStage(): void {
    if (this.stage) {
      this.stage.close();
      return;
    }
    const win = new BrowserWindow({
      width: 1120,
      height: 630,
      minWidth: 480,
      minHeight: 270,
      title: 'Mónica',
      backgroundColor: '#151412',
      autoHideMenuBar: true,
      icon: path.join(this.paths.resources, 'icon.png'),
      webPreferences: this.webPreferences('ui.js'),
    });
    win.setMenu(null);
    win.on('closed', () => {
      this.stage = null;
      this.model.refresh();
    });
    void win.loadFile(this.page('stage'));
    this.stage = win;
    this.model.refresh();
  }

  // MARK: - Settings

  openSettings(): void {
    if (this.settings) {
      this.settings.show();
      this.settings.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 640,
      height: 760,
      minWidth: 560,
      title: 'Ajustes de VOLM Voice',
      autoHideMenuBar: true,
      icon: path.join(this.paths.resources, 'icon.png'),
      webPreferences: this.webPreferences('settings.js'),
    });
    win.setMenu(null);
    win.on('closed', () => (this.settings = null));
    void win.loadFile(this.page('settings'));
    this.settings = win;
  }

  // MARK: - Brain

  openCerebro(): void {
    if (this.cerebro) {
      this.cerebro.show();
      this.cerebro.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 620,
      height: 780,
      minWidth: 520,
      title: 'Cerebro de Mónica',
      autoHideMenuBar: true,
      icon: path.join(this.paths.resources, 'icon.png'),
      webPreferences: this.webPreferences('cerebro.js'),
    });
    win.setMenu(null);
    win.on('closed', () => (this.cerebro = null));
    void win.loadFile(this.page('cerebro'));
    this.cerebro = win;
  }

  // MARK: - Updates

  openUpdate(): void {
    if (this.update) {
      this.update.show();
      this.update.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 480,
      height: 460,
      minWidth: 420,
      title: 'Actualizar Mónica',
      autoHideMenuBar: true,
      icon: path.join(this.paths.resources, 'icon.png'),
      webPreferences: this.webPreferences('update.js'),
    });
    win.setMenu(null);
    win.on('closed', () => (this.update = null));
    void win.loadFile(this.page('update'));
    this.update = win;
  }

  private cerebroLine(line: string): void {
    this.cerebro?.webContents.send(C.line, line);
  }

  private snapshot(): SettingsSnapshot {
    return {
      prefs: this.model.prefs,
      voices: VOICES.map((v) => ({ id: v.id, label: v.label })),
      keys: Object.entries(PTT_KEYS).map(([id, k]) => ({ id, label: k.label })),
      launchAtLogin: this.model.launchAtLogin(),
    };
  }

  private prefsChanged(): void {
    for (const win of this.windows()) win.webContents.send(U.look, this.look());
    this.settings?.webContents.send(S.changed, this.snapshot());
  }

  // MARK: - IPC

  private installIpc(): void {
    const fromIsland = (e: IpcMainEvent) => e.sender === this.island.webContents;

    ipcMain.on(U.ready, (e) => {
      e.sender.send(U.look, this.look());
      e.sender.send(U.view, this.model.view);
    });
    ipcMain.on(U.tap, () => this.model.orbTapped());
    ipcMain.on(U.answer, (_e, yes: boolean) => this.model.answerCard(Boolean(yes)));
    ipcMain.on(U.hover, (e, inside: boolean) => {
      if (fromIsland(e)) this.island.setIgnoreMouseEvents(!inside, { forward: true });
    });
    ipcMain.on(U.fullScreen, (e) => {
      if (this.stage && e.sender === this.stage.webContents) this.stage.setFullScreen(!this.stage.isFullScreen());
    });

    ipcMain.handle(S.load, () => this.snapshot());
    ipcMain.on(S.update, (_e, change: Partial<Settings>) => {
      // Only fields with the right types get through.
      const merged = mergeSettings({ ...this.model.prefs, ...change });
      const clean = Object.fromEntries(Object.keys(change).map((k) => [k, merged[k as keyof Settings]])) as Partial<Settings>;
      this.model.updatePrefs(clean);
    });
    ipcMain.on(S.shiftBriefing, (_e, minutes: number) => this.model.shiftBriefing(Number(minutes) || 0));
    ipcMain.on(S.setLaunchAtLogin, (_e, on: boolean) => {
      this.model.setLaunchAtLogin(Boolean(on));
      this.prefsChanged();
    });
    ipcMain.on(S.open, (_e, what: string) => {
      const target = what === 'config' ? this.model.store.file : what === 'log' ? this.model.logFile() : what === 'models' ? this.paths.models : null;
      if (target) void shell.openPath(target);
    });
    ipcMain.on(S.copyKey, () => clipboard.writeText(this.model.prefs.urlKey));
    ipcMain.on(S.cerebro, () => this.openCerebro());

    const cerebro = this.model.cerebro;
    ipcMain.handle(C.load, async () => ({ status: await cerebro.status(), brains: BRAINS, platform: process.platform }));
    ipcMain.handle(C.refresh, () => cerebro.status());
    ipcMain.handle(C.install, async () => {
      const result = await cerebro.install((line) => this.cerebroLine(line));
      if (result.ok) this.model.brainChanged();
      return result;
    });
    ipcMain.handle(C.models, (_e, brain: string) => cerebro.models(String(brain)));
    ipcMain.handle(C.apply, async (_e, request: ApplyRequest) => {
      const clean: ApplyRequest = {
        brain: String(request?.brain ?? ''),
        key: typeof request?.key === 'string' ? request.key : undefined,
        model: typeof request?.model === 'string' && request.model ? request.model : undefined,
        acceptRisk: request?.acceptRisk === true,
        signInAgain: request?.signInAgain === true,
      };
      const result = await cerebro.apply(clean, {
        line: (line) => this.cerebroLine(line),
        url: (url) => {
          this.signInUrls.add(url);
          this.cerebro?.webContents.send(C.url, url);
        },
      });
      if (result.ok) this.model.brainChanged();
      return result;
    });
    ipcMain.handle(C.terminal, (_e, what: { brain?: string; wizard?: boolean }) =>
      cerebro.openTerminal({ brain: typeof what?.brain === 'string' ? what.brain : undefined, wizard: what?.wizard === true }),
    );
    ipcMain.on(C.cancel, () => cerebro.cancel());

    const updater = this.model.updater;
    ipcMain.handle(UP.load, () => updater.state);
    ipcMain.on(UP.check, () => void updater.check());
    ipcMain.on(UP.install, () => void this.model.installUpdate());
    ipcMain.on(UP.cancel, () => updater.cancel());
    ipcMain.on(UP.later, () => {
      this.model.postponeUpdate();
      this.update?.close();
    });
    ipcMain.on(UP.page, () => {
      const s = updater.state;
      void shell.openExternal('release' in s && s.release ? s.release.page : RELEASES_PAGE);
    });
    ipcMain.on(C.openUrl, (_e, url: string) => {
      // Only the links the catalog carries (key pages, downloads) and the sign-in pages OpenClaw,
      // Claude Code or OpenRouter just showed.
      const known = BRAINS.flatMap((b) => [b.keyUrl, b.downloadUrl]).filter(Boolean);
      if (known.includes(url) || this.signInUrls.has(url)) void shell.openExternal(url);
    });
  }
}
