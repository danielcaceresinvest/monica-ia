import { BrowserWindow, Notification, app, ipcMain, net, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import {
  type ACPUpdate,
  ConversationController,
  type ConversationEffects,
  type Subtitles,
  type TranscriptSegment,
  type VoiceState,
  WakeDetector,
  defaultConversationConfig,
  subtitles,
} from '../core';
import { AUDIO_CHANNELS as A } from '../shared/audioBridge';
import { now } from '../shared/clock';
import type { Levels, ViewState } from '../shared/view';
import { demoFrame, demoLevel } from './demo';
import { briefingDue, dayStamp, shiftTime } from './briefing';
import { EngineHost } from './engineHost';
import { parseLink } from './links';
import type { Log } from './log';
import { PersonaPrompt, personaNow } from '../core/persona';
import { ModelManager, type VoiceSpec, extractInWorker, findRecognizer, findVoice, modelDir, voiceMeanwhile } from './models';
import { OpenClawBridge } from './openclawBridge';
import { agentOf } from './brains';
import { Cerebro } from './cerebro';
import { locateOpenClaw } from './openclawLocate';
import { ensureGuard } from './guard';
import { OpenClawCli } from './openclawCli';
import { PushToTalk, pttKey } from './pushToTalk';
import { restoreSession } from './sessionRestore';
import { type Settings, SettingsStore, StateStore } from './settings';
import { SpeechOut } from './speechOut';
import { type ModelState, modelName, switchedText } from './freeModels';
import { TrayMenu } from './tray';
import { Updater } from './updates';

export interface AppPaths {
  userData: string;
  logs: string;
  models: string;
  resources: string;
  /** The OpenClaw plugin that asks before deleting. */
  guard: string;
  /** Folder with the built main.js, engine.js, preload and renderer files. */
  out: string;
}

/** Maps decibels to the 0…1 level the light uses. */
export function level(db: number): number {
  return Math.min(1, Math.max(0, (db + 55) / 40));
}

/** Where to turn the microphone on, in each system's own words. */
const MIC_DENIED: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'Sin permiso de micrófono · Configuración › Privacidad › Micrófono',
  darwin: 'Sin permiso de micrófono · Ajustes del Sistema › Privacidad › Micrófono',
  linux: 'Sin acceso al micrófono · revisa la entrada en los ajustes de sonido',
};

/** Wires audio, recognition, OpenClaw and the voice together around the conversation controller. */
export class AppModel implements ConversationEffects {
  readonly store: SettingsStore;
  prefs: Settings;
  readonly controller = new ConversationController();
  readonly levels: Levels = { input: 0, output: 0 };
  view: ViewState = { state: 'offline', subtitles: subtitles({ status: 'Conectando' }), followUpProgress: 0, notice: null };
  /** Called whenever `view` changes. */
  onView: (view: ViewState) => void = () => {};
  /** Called after a preference changes. */
  onPrefs: () => void = () => {};
  /** Set by the interface layer; until then the tray falls back to simpler actions. */
  ui: { toggleStage(): void; stageOpen(): boolean; openSettings(): void; openCerebro(): void; openUpdate(): void } | null = null;
  /** Installs OpenClaw and picks the model Mónica thinks with. */
  readonly cerebro: Cerebro;
  /** Newer versions from GitHub Releases. */
  readonly updater: Updater;

  private readonly state: StateStore;
  private readonly models: ModelManager;
  private readonly bridge: OpenClawBridge;
  private readonly engine: EngineHost;
  private readonly speech: SpeechOut;
  private readonly ptt: PushToTalk;
  private audioWindow: BrowserWindow | null = null;
  /** The audio page is loaded and can play; until then (or after a crash) sentences finish at once. */
  private audioReady = false;
  private tray: TrayMenu | null = null;
  /** The «Modelo» menu. */
  private brainModels: ModelState = { known: false, connected: false, current: null, offered: null, switching: null };
  private modelTimer: NodeJS.Timeout | null = null;
  private ticker: NodeJS.Timeout | null = null;
  private briefingTimer: NodeJS.Timeout | null = null;
  private currentPrompt: number | null = null;
  private lastState: VoiceState = 'offline';
  private lastVolatileLogged = '';
  private pendingAnnouncements: string[] = [];
  private readonly personaPrompt = new PersonaPrompt();
  private notices = new Map<string, string>();
  private quitting = false;
  private setupTimer: NodeJS.Timeout | null = null;
  private updateTimer: NodeJS.Timeout | null = null;
  /** The version the user put off with «Más tarde»: no more notices about it until Mónica restarts. */
  private postponed: string | null = null;
  /** Minutes before the next model download attempt; doubles after each failure. */
  private retryMinutes = { asr: 1, tts: 1 };

  constructor(
    private readonly paths: AppPaths,
    private readonly logger: Log,
  ) {
    this.store = new SettingsStore(paths.userData);
    this.prefs = this.store.load();
    this.state = new StateStore(paths.userData);
    this.models = new ModelManager(paths.models, (url) => net.fetch(url), logger.write, extractInWorker(path.join(paths.out, 'extract-worker.js')));
    this.bridge = new OpenClawBridge({
      sessionKey: this.prefs.sessionKey,
      extraArgs: this.prefs.openclawArgs,
      log: logger.write,
      locate: () => this.locate(),
      restoreSession: async (key) => {
        // With extra arguments the bridge may talk to a remote Gateway; these commands would reach the local one.
        if (this.prefs.openclawArgs.length > 0) return false;
        const cli = new OpenClawCli(() => this.locate());
        return restoreSession((args, options) => cli.run(args, options), key, logger.write);
      },
    });
    // To try updates out: VOLM_VERSION and VOLM_UPDATE_API stand in for the app's version and GitHub,
    // and VOLM_UPDATE_PLATFORM pretends another system, downloading its installer without running it.
    const pretend = process.env.VOLM_UPDATE_PLATFORM as NodeJS.Platform | undefined;
    this.updater = new Updater({
      current: process.env.VOLM_VERSION ?? app.getVersion(),
      platform: pretend,
      run: pretend
        ? async (command, args) => {
            logger.write(`updates: would run ${command} ${args.join(' ')}`);
            return 0;
          }
        : undefined,
      api: process.env.VOLM_UPDATE_API,
      assetPrefix: process.env.VOLM_UPDATE_API ? `${new URL(process.env.VOLM_UPDATE_API).origin}/` : undefined,
      fetch: (url, init) => net.fetch(String(url), init as RequestInit),
      dir: path.join(app.getPath('userData'), 'updates'),
      log: logger.write,
      open: async (target) => {
        if (/^https:\/\//.test(target)) await shell.openExternal(target);
        else await shell.openPath(target);
      },
    });
    this.updater.onChange = () => this.refreshTray();
    this.cerebro = new Cerebro({
      locate: () => this.locate(),
      log: logger.write,
      openUrl: (url) => shell.openExternal(url),
      agent: () => agentOf(this.prefs.sessionKey),
    });
    this.engine = new EngineHost(path.join(paths.out, 'engine.js'), logger.write);
    this.speech = new SpeechOut(
      this.engine,
      {
        play: (pcm) => this.sendAudio(A.play, pcm),
        stop: (gen) => this.sendAudio(A.stop, gen),
      },
      () => this.engine.isRunning() && this.audioReady,
    );
    this.ptt = new PushToTalk(
      (down) => (down ? this.controller.manualListen(now()) : this.controller.manualRelease(now())),
      logger.write,
      process.platform,
      () => this.setNotice('ptt', 'La tecla para hablar no funciona; mira el registro'),
    );
  }

  // MARK: - Lifecycle

  start(): void {
    this.logger.write(`--- VOLM Voice ${app.getVersion()} start (${process.platform} ${process.arch}, Electron ${process.versions.electron})`);
    this.applyPrefs();
    this.controller.effects = this;

    this.bridge.onUp = () => this.controller.bridgeChanged(true, now());
    this.bridge.onDown = () => this.controller.bridgeChanged(false, now());
    this.bridge.onUpdate = (update) => this.handleUpdate(update);
    this.bridge.onPromptDone = (id, reason) => {
      if (id !== this.currentPrompt) return;
      this.currentPrompt = null;
      this.controller.agentFinished(reason, now());
    };
    this.bridge.onPromptError = (id, message) => {
      if (id !== this.currentPrompt) return;
      this.currentPrompt = null;
      this.controller.agentFailed(message, now());
    };

    this.speech.onSentenceStarted = () => this.controller.sentenceStarted(now());
    this.speech.onSentenceFinished = () => this.controller.sentenceFinished(now());

    this.engine.onSegment = (segment) => this.handleSegment(segment);
    this.engine.onPCM = (pcm) => this.speech.handlePCM(pcm);
    this.engine.onLost = () => this.speech.lost();
    this.engine.onReady = (what) => this.setNotice(what, null);
    this.engine.onError = (what, message) =>
      this.setNotice(what, what === 'tts' ? 'La voz no funciona; mira el registro' : what === 'asr' ? 'El reconocimiento de voz no funciona; mira el registro' : message);

    this.tray = new TrayMenu(this.paths.resources, {
      talk: () => this.talkNow(),
      stop: () => this.stopNow(),
      setWake: (on) => this.updatePrefs({ wakeEnabled: on }),
      setPushToTalk: (on) => this.updatePrefs({ pushToTalk: on }),
      setLaunchAtLogin: (on) => this.setLaunchAtLogin(on),
      toggleStage: () => this.ui?.toggleStage(),
      chooseModel: (id) => void this.chooseModel(id),
      reconnect: () => this.bridge.restart(),
      openSettings: () => (this.ui ? this.ui.openSettings() : void shell.openPath(this.store.file)),
      openCerebro: () => this.ui?.openCerebro(),
      openUpdate: (check) => this.openUpdate(check),
      openLog: () => void shell.openPath(this.logger.file),
      quit: () => app.quit(),
    });
    this.refreshTray();

    // Installed copies look for updates: shortly after starting, then once a day.
    if (app.isPackaged || process.env.VOLM_UPDATE_API) {
      this.updateTimer = setTimeout(() => {
        void this.checkForUpdates();
        this.updateTimer = setInterval(() => void this.checkForUpdates(), 24 * 3600_000);
      }, 30_000);
    }

    this.installAudioIpc();
    this.engine.start();
    void this.loadModels();
    this.createAudioWindow();
    this.bridge.start();
    this.setupTimer = setTimeout(() => void this.offerSetup().then(() => this.protect()), 8000);
    // Free models come and go: look again a few times a day.
    this.modelTimer = setTimeout(() => {
      void this.refreshModels();
      this.modelTimer = setInterval(() => void this.refreshModels(), 6 * 3600_000);
    }, 5000);
    this.ticker = setInterval(() => this.controller.tick(now()), 100);
    this.briefingTimer = setInterval(() => this.checkBriefing(), 30_000);
    this.updateHotkey();
  }

  shutdown(): void {
    this.quitting = true;
    if (this.ticker) clearInterval(this.ticker);
    if (this.briefingTimer) clearInterval(this.briefingTimer);
    if (this.setupTimer) clearTimeout(this.setupTimer);
    if (this.modelTimer) clearTimeout(this.modelTimer);
    if (this.updateTimer) clearTimeout(this.updateTimer);
    this.updater.cancel();
    // Late events from the bridge, the engine or the audio window must not touch what is going away.
    this.controller.effects = null;
    this.bridge.onDown = this.bridge.onUp = () => {};
    this.engine.onLost = () => {};
    this.speech.onSentenceStarted = this.speech.onSentenceFinished = () => {};
    this.ptt.stop();
    this.bridge.shutdown();
    this.engine.shutdown();
    this.tray?.destroy();
    this.tray = null;
    this.logger.write('--- VOLM Voice stop');
  }

  /** Sends to the audio window unless it is gone or reloading. */
  private sendAudio(channel: string, payload?: unknown): void {
    const win = this.audioWindow;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send(channel, payload);
  }

  /** The next download attempt for a model, waiting 1, 2, 4… up to 30 minutes after each failure. */
  private retry(kind: 'asr' | 'tts', load: () => Promise<void>): string {
    const minutes = this.retryMinutes[kind];
    this.retryMinutes[kind] = Math.min(minutes * 2, 30);
    setTimeout(() => !this.quitting && void load(), minutes * 60_000);
    return minutes === 1 ? '1 min' : `${minutes} min`;
  }

  /** Saves and applies a change to the preferences, from the tray or the settings window. */
  updatePrefs(change: Partial<Settings>): void {
    const before = this.prefs;
    this.prefs = { ...this.prefs, ...change };
    this.store.save(this.prefs);
    this.applyPrefs();
    if (before.pushToTalk !== this.prefs.pushToTalk || before.pushToTalkKey !== this.prefs.pushToTalkKey) this.updateHotkey();
    if (before.voice !== this.prefs.voice || before.voiceSpeed !== this.prefs.voiceSpeed) void this.loadVoice();
    if (before.microphone !== this.prefs.microphone) this.startCapture();
    if (
      before.sessionKey !== this.prefs.sessionKey ||
      before.openclawArgs.join('\0') !== this.prefs.openclawArgs.join('\0') ||
      before.openclawCommand.join('\0') !== this.prefs.openclawCommand.join('\0')
    ) {
      this.bridge.configure(this.prefs.sessionKey, this.prefs.openclawArgs);
      this.bridge.restart();
      void this.protect();
    }
    this.refreshTray();
    this.onPrefs();
  }

  shiftBriefing(minutes: number): void {
    const next = shiftTime(this.prefs.briefingHour, this.prefs.briefingMinute, minutes);
    this.updatePrefs({ briefingHour: next.hour, briefingMinute: next.minute });
  }

  private applyPrefs(): void {
    const config = defaultConversationConfig();
    config.followUpSeconds = this.prefs.followUpSeconds;
    config.followUpQuestionSeconds = this.prefs.followUpQuestionSeconds;
    config.confirmSeconds = this.prefs.confirmSeconds;
    config.endOfUtteranceSilence = this.prefs.endOfUtteranceSilence;
    this.controller.config = config;
    this.controller.wake = new WakeDetector(this.prefs.wakeWords);
  }

  // MARK: - OpenClaw

  /** Finds `openclaw` for the bridge and for the brain setup: the configured command, else a search. */
  private locate() {
    return locateOpenClaw(process.env.VOLM_OPENCLAW ? JSON.parse(process.env.VOLM_OPENCLAW) : this.prefs.openclawCommand, {
      platform: process.platform,
      env: process.env,
      home: app.getPath('home'),
      exists: (f) => fs.existsSync(f),
      run: runForOutput,
    });
  }

  /**
   * A few seconds after starting, if Mónica still cannot reach OpenClaw, opens the brain setup when
   * OpenClaw is missing, not set up or without a model. A working OpenClaw that is only slow is left alone.
   */
  private async offerSetup(): Promise<void> {
    this.setupTimer = null;
    if (this.quitting || this.bridge.isUp || process.env.VOLM_OPENCLAW) return;
    const status = await this.cerebro.status();
    this.logger.write(`openclaw setup: found=${status.found} configured=${status.configured} model=${status.model ?? '-'} ready=${status.ready}`);
    if (!status.found) this.setNotice('openclaw', 'Falta OpenClaw: elige un cerebro para Mónica');
    if (!this.quitting && !this.bridge.isUp && (!status.found || !status.configured || !status.model)) this.ui?.openCerebro();
  }

  /** Makes sure OpenClaw has the guard that asks before deleting anything. */
  private async protect(): Promise<void> {
    if (this.quitting || process.env.VOLM_OPENCLAW) return;
    if (this.prefs.openclawArgs.length > 0) {
      // Another machine's OpenClaw: its files are there, and so must the guard be.
      this.logger.write('guard: remote Gateway; install the plugin there');
      this.setNotice('guard', 'Protección contra borrados: instálala en el otro equipo');
      return;
    }
    const launch = await this.locate();
    if (!launch) return;
    const cli = new OpenClawCli(() => this.locate());
    const state = await ensureGuard({
      run: (args, options) => cli.run(args, options),
      source: this.paths.guard,
      session: this.prefs.sessionKey,
      wsl: process.platform === 'win32' && launch.sessionCwd.startsWith('/'),
      log: this.logger.write,
    }).catch((error: unknown) => {
      this.logger.write(`guard: ${String(error)}`);
      return 'failed' as const;
    });
    if (this.quitting) return;
    this.setNotice(
      'guard',
      state === 'failed' ? 'La protección contra borrados no está activa; mira el registro' : state === 'off' ? 'Protección contra borrados desactivada en OpenClaw' : null,
    );
  }

  /** The automatic check: a notification when there is a version the user has not put off. */
  private async checkForUpdates(): Promise<void> {
    if (!this.prefs.checkUpdates || this.quitting) return;
    const release = await this.updater.check();
    if (!release || release.version === this.postponed || this.quitting) return;
    if (!Notification.isSupported()) {
      this.ui?.openUpdate();
      return;
    }
    const notice = new Notification({ title: `Mónica ${release.version} está disponible`, body: 'Pulsa para ver las novedades e instalarla.' });
    notice.on('click', () => this.ui?.openUpdate());
    notice.show();
  }

  /** The update window; `check` asks GitHub again first. */
  openUpdate(check: boolean): void {
    this.ui?.openUpdate();
    if (check) void this.updater.check();
  }

  postponeUpdate(): void {
    const s = this.updater.state;
    if ('release' in s && s.release) this.postponed = s.release.version;
  }

  /** Downloads and installs; Mónica closes for the installer, which opens her again. */
  async installUpdate(): Promise<void> {
    if (!(await this.updater.install()) || process.env.VOLM_UPDATE_PLATFORM) return;
    if (process.platform === 'win32') {
      app.quit();
    } else {
      app.relaunch();
      app.exit(0);
    }
  }

  /** The brain changed: reconnect so the next question goes to the new model. */
  brainChanged(): void {
    this.setNotice('openclaw', null);
    this.bridge.restart();
    void this.refreshModels();
    void this.protect();
  }

  /** Asks OpenClaw for the model in use and OpenRouter for the free ones, for the «Modelo» menu. */
  private async refreshModels(): Promise<void> {
    const { model, connected } = await this.cerebro.current();
    const offered = connected ? await this.cerebro.freeModels() : null;
    // A change of model started meanwhile knows better.
    if (this.quitting || this.brainModels.switching) return;
    this.brainModels = { known: true, connected, current: model, offered, switching: null };
    this.refreshTray();
  }

  /** The «Modelo» menu: changes to another free model if it answers, and says how it went. */
  private async chooseModel(id: string): Promise<void> {
    if (this.brainModels.switching || id === this.brainModels.current) return this.refreshTray();
    this.brainModels = { ...this.brainModels, switching: id };
    this.refreshTray();
    this.logger.write(`model: changing to ${modelName(id, this.brainModels.offered)}`);
    const result = await this.cerebro.apply({ brain: 'openrouter-free', model: id }, () => {});
    if (this.quitting) return;
    const text = switchedText(result.ok, result.message, id, this.brainModels);
    this.brainModels = { ...this.brainModels, current: result.status?.model ?? this.brainModels.current, switching: null };
    this.refreshTray();
    this.logger.write(`model: ${result.message}`);
    if (!this.controller.announce(text, now())) this.pendingAnnouncements.push(text);
  }

  // MARK: - Models and engine

  private async loadModels(): Promise<void> {
    await Promise.all([this.loadRecognizer(), this.loadVoice()]);
  }

  private async loadRecognizer(): Promise<void> {
    const spec = findRecognizer(this.prefs.recognizer);
    try {
      const dir = await this.models.ensure(spec.model, (f) => this.setNotice('asr', `Descargando el oído de Mónica · ${Math.round(f * 100)} %`));
      this.retryMinutes.asr = 1;
      this.setNotice('asr', 'Preparando el reconocimiento de voz');
      this.engine.setRecognizer(dir);
    } catch (error) {
      this.logger.write(`recognizer download failed: ${String(error)}`);
      const wait = this.retry('asr', () => this.loadRecognizer());
      this.setNotice('asr', `No he podido descargar el reconocimiento de voz · reintento en ${wait}`);
    }
  }

  private async loadVoice(): Promise<void> {
    const voice = findVoice(this.prefs.voice);
    const useVoice = (v: VoiceSpec) =>
      this.engine.setVoice({ kind: v.kind, dir: modelDir(this.paths.models, v.model), model: v.onnx, speaker: v.speaker, speed: this.prefs.voiceSpeed });
    const meanwhile = voiceMeanwhile(this.paths.models, voice);
    if (meanwhile) useVoice(meanwhile);
    try {
      await this.models.ensure(voice.model, (f) => this.setNotice('tts', `Descargando la voz de Mónica · ${Math.round(f * 100)} %`));
      this.retryMinutes.tts = 1;
      // The user may have picked another voice while this one downloaded; the last choice wins.
      if (findVoice(this.prefs.voice).id !== voice.id) return;
      this.setNotice('tts', 'Preparando la voz');
      useVoice(voice);
    } catch (error) {
      this.logger.write(`voice download failed: ${String(error)}`);
      if (findVoice(this.prefs.voice).id !== voice.id) return;
      const wait = this.retry('tts', () => this.loadVoice());
      this.setNotice('tts', `No he podido descargar la voz · reintento en ${wait}`);
    }
  }

  /** Model folders on disk, for the settings window. */
  installedModelDir(kind: 'asr' | 'tts'): string {
    return kind === 'asr' ? modelDir(this.paths.models, findRecognizer(this.prefs.recognizer).model) : modelDir(this.paths.models, findVoice(this.prefs.voice).model);
  }

  // MARK: - Audio window

  private createAudioWindow(): void {
    const win = new BrowserWindow({
      show: false,
      width: 200,
      height: 100,
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(this.paths.out, 'preload', 'audio.js'),
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
        contextIsolation: true,
        sandbox: true,
      },
    });
    this.audioWindow = win;
    win.webContents.on('did-finish-load', () => {
      this.audioReady = true;
      this.startCapture();
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      this.logger.write(`audio window gone: ${details.reason}`);
      this.audioReady = false;
      this.speech.lost();
      if (!this.quitting) setTimeout(() => !win.isDestroyed() && win.webContents.reload(), 1000);
    });
    void win.loadFile(path.join(this.paths.out, 'renderer', 'audio.html'));
  }

  private startCapture(): void {
    this.sendAudio(A.start, { microphone: this.prefs.microphone });
  }

  private installAudioIpc(): void {
    // Only our own pages ask for the mic.
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      callback(permission === 'media' && wc === this.audioWindow?.webContents);
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) => permission === 'media' && wc === this.audioWindow?.webContents);

    ipcMain.on(A.chunk, (_e, samples: Float32Array, _t: number, db: number) => {
      // Stamped here, on the clock everything else in this process uses; the IPC hop is a millisecond.
      const t = now();
      this.engine.audio(samples, t);
      this.levels.input = level(db);
      this.controller.audioLevel(db, t);
    });
    ipcMain.on(A.outputLevel, (_e, db: number) => {
      this.levels.output = level(db);
    });
    ipcMain.on(A.player, (_e, kind: 'started' | 'finished', id: number, gen: number) => {
      if (kind === 'started') this.speech.playerStarted(id, gen);
      else this.speech.playerFinished(id, gen);
    });
    let lastMic = '';
    ipcMain.on(A.status, (_e, kind: string, message: string) => {
      // A denied mic is retried every 10 s; log only changes.
      if (`${kind} ${message}` !== lastMic) this.logger.write(`mic: ${kind} ${message}`);
      lastMic = `${kind} ${message}`;
      if (kind === 'mic-ok') this.setNotice('mic', null);
      else if (kind === 'mic-denied') this.setNotice('mic', MIC_DENIED[process.platform] ?? 'Sin permiso de micrófono');
      else this.setNotice('mic', 'No puedo usar el micrófono · reintentando');
    });
    ipcMain.on(A.log, (_e, message: string) => this.logger.write(`audio: ${message}`));
  }

  // MARK: - Recognition and agent

  private handleSegment(segment: TranscriptSegment): void {
    if (!this.prefs.wakeEnabled && this.controller.state === 'idle') return;
    const t = now();
    // Raw recognizer output includes everything said near the mic: only for debugging, on request.
    if (process.env.VOLM_LOG_TRANSCRIPTS === '1' && (segment.isFinal || segment.text !== this.lastVolatileLogged)) {
      this.logger.write(`${segment.isFinal ? 'final' : 'vol'} [lag ${(t - segment.end).toFixed(1)}s] ${segment.text}`);
      this.lastVolatileLogged = segment.isFinal ? '' : segment.text;
    }
    this.controller.transcript(segment, t);
  }

  private handleUpdate(update: ACPUpdate): void {
    switch (update.type) {
      case 'agentChunk':
        this.controller.agentChunk(update.text);
        break;
      case 'toolCall':
        this.logger.write(`tool: ${update.kind ?? '-'} ${update.title ?? ''}`);
        this.controller.agentTool(update.kind, update.title);
        break;
      case 'toolUpdate':
        if (update.text) this.controller.toolRefused(update.text);
        break;
      default:
        break;
    }
  }

  // MARK: - User actions

  talkNow(): void {
    this.controller.manualListen(now());
  }

  stopNow(): void {
    this.controller.manualStop(now());
  }

  reconnect(): void {
    this.bridge.restart();
  }

  orbTapped(): void {
    const t = now();
    switch (this.controller.state) {
      case 'idle':
        this.controller.manualListen(t);
        break;
      case 'listening':
        this.controller.manualRelease(t);
        break;
      case 'thinking':
      case 'speaking':
      case 'followUp':
        this.controller.manualStop(t);
        break;
      case 'offline':
        this.bridge.restart();
        break;
    }
  }

  /** The ✓ and ✕ under a "¿lo hago?" card. Saying it works too. */
  answerCard(yes: boolean): void {
    this.controller.manualPrompt(yes ? 'Sí, hazlo.' : 'No, no lo hagas.', now());
  }

  launchAtLogin(): boolean {
    return app.getLoginItemSettings().openAtLogin;
  }

  setLaunchAtLogin(on: boolean): void {
    app.setLoginItemSettings({ openAtLogin: on });
    this.refreshTray();
    this.onPrefs();
  }

  logFile(): string {
    return this.logger.file;
  }

  // MARK: - Demo

  /** `--demo`: cycles the island and the stage through every state with canned text. No mic, no OpenClaw. */
  startDemo(): void {
    this.logger.write('demo mode');
    this.tray = new TrayMenu(this.paths.resources, {
      talk: () => {},
      stop: () => {},
      setWake: () => {},
      setPushToTalk: () => {},
      setLaunchAtLogin: () => {},
      toggleStage: () => this.ui?.toggleStage(),
      chooseModel: () => {},
      reconnect: () => {},
      openSettings: () => this.ui?.openSettings(),
      openCerebro: () => this.ui?.openCerebro(),
      openUpdate: (check) => this.openUpdate(check),
      openLog: () => void shell.openPath(this.logger.file),
      quit: () => app.quit(),
    });
    const began = now();
    this.ticker = setInterval(() => {
      const t = now() - began;
      this.levels.input = this.levels.output = demoLevel(t);
      const view = demoFrame(t);
      this.view = view;
      this.onView(view);
      this.refreshTray();
    }, 50);
  }

  open(url: string): void {
    const link = parseLink(url, this.prefs.urlKey);
    if (!link) return;
    switch (link.action) {
      case 'listen':
        this.talkNow();
        break;
      case 'stop':
        this.stopNow();
        break;
      case 'stage':
        this.ui?.toggleStage();
        break;
      case 'ask':
        this.logger.write(`link ask: ${link.text}`);
        this.controller.manualPrompt(link.text, now());
        break;
      case 'say':
        this.logger.write(`link say: ${link.text}`);
        if (!this.controller.announce(link.text, now())) this.pendingAnnouncements.push(link.text);
        break;
      case 'refused':
        this.logger.write(`link refused: ${link.reason}`);
        break;
    }
  }

  /** Announcements that arrived mid-conversation wait for the next quiet moment. */
  private flushAnnouncements(): void {
    const next = this.pendingAnnouncements[0];
    if (this.controller.state !== 'idle' || next === undefined) return;
    if (this.controller.announce(next, now())) this.pendingAnnouncements.shift();
  }

  /** Says the morning summary once a day, at the set time or up to two hours later. */
  private checkBriefing(): void {
    if (!this.prefs.briefingEnabled || this.controller.state !== 'idle') return;
    const date = new Date();
    if (!briefingDue(this.prefs.briefingHour, this.prefs.briefingMinute, date, this.state.get<number>('lastBriefingDay'))) return;
    this.state.set('lastBriefingDay', dayStamp(date));
    this.logger.write('briefing');
    this.controller.manualPrompt(this.prefs.briefingPrompt, now());
  }

  private updateHotkey(): void {
    if (this.prefs.pushToTalk) this.ptt.start(this.prefs.pushToTalkKey);
    else this.ptt.stop();
  }

  // MARK: - View

  private setNotice(key: string, message: string | null): void {
    if (message === null) this.notices.delete(key);
    else this.notices.set(key, message);
    const notice = [...this.notices.values()][0] ?? null;
    if (notice !== this.view.notice) {
      this.view = { ...this.view, notice };
      this.onView(this.view);
      this.refreshTray();
    }
  }

  stateLabel(): string {
    switch (this.view.state) {
      case 'idle':
        return this.prefs.wakeEnabled ? 'Esperando «Mónica»' : 'En pausa';
      case 'listening':
        return 'Escuchando';
      case 'thinking':
        return 'Pensando';
      case 'speaking':
        return 'Hablando';
      case 'followUp':
        return 'Te escucho';
      case 'offline':
        return 'Sin conexión con OpenClaw';
    }
  }

  private refreshTray(): void {
    this.tray?.update({
      label: this.stateLabel(),
      notice: this.view.notice,
      wakeEnabled: this.prefs.wakeEnabled,
      pushToTalk: this.prefs.pushToTalk,
      pushToTalkLabel: pttKey(this.prefs.pushToTalkKey).label,
      launchAtLogin: this.launchAtLogin(),
      stageOpen: this.ui?.stageOpen() ?? false,
      model: this.brainModels,
      update: this.updater.state.kind === 'available' || this.updater.state.kind === 'downloading' ? this.updater.state.release.version : null,
    });
  }

  /** The interface layer calls this when a window opens or closes. */
  refresh(): void {
    this.refreshTray();
  }

  // MARK: - ConversationEffects

  sendPrompt(text: string): void {
    this.currentPrompt = this.bridge.prompt(this.personaPrompt.wrap(text, this.prefs.persona, this.audience()));
    if (this.currentPrompt === null) this.controller.agentFailed('sin conexión', now());
  }

  cancelPrompt(): void {
    this.bridge.cancel();
    this.currentPrompt = null;
  }

  speak(sentence: string): void {
    this.speech.speak(sentence, personaNow(this.prefs.persona, this.audience()));
  }

  /** «Modo clase» is for a room full of people. */
  private audience(): boolean {
    return this.ui?.stageOpen() ?? false;
  }

  stopSpeaking(): void {
    this.speech.stop();
  }

  conversationChanged(state: VoiceState, subs: Subtitles, followUpProgress: number): void {
    if (state !== this.lastState) {
      if (state === 'listening' && this.lastState === 'idle') this.sendAudio(A.chime);
      this.lastState = state;
      if (state === 'idle' && this.pendingAnnouncements.length > 0) setTimeout(() => this.flushAnnouncements(), 1000);
    }
    this.view = { ...this.view, state, subtitles: subs, followUpProgress };
    this.onView(this.view);
    this.refreshTray();
  }

  log(message: string): void {
    this.logger.write(message);
  }
}

/** Runs a short command and resolves with its trimmed stdout, or null if it fails or takes over 15 s. */
function runForOutput(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 15_000);
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    // 'close', not 'exit': stdout may still hold data when the process exits.
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? out.trim() : null);
    });
  });
}
