import { app } from 'electron';
import path from 'node:path';
import { AppModel, type AppPaths } from './appModel';
import { Interface } from './ui';
import { SCHEME, linkFromArgv } from './links';
import { Log } from './log';

// The same Windows app id as the installer, so notifications and the taskbar group under Mónica.
app.setAppUserModelId('studio.volm.voice');
// Mónica's voice plays through the same audio stack the mic is captured with, so the echo canceller hears it.
app.commandLine.appendSwitch('enable-features', 'ChromeWideEchoCancellation');

// Development hooks: a separate profile, and the fake OpenClaw instead of the real one.
// Until 0.3.0 the app was called «VOLM Voice»: the settings stay where they were.
// On a Mac the native app already owns that folder; this build must never touch its config.json.
const profile = process.env.VOLM_USER_DATA ?? path.join(app.getPath('appData'), process.platform === 'darwin' ? 'VOLM Voice (Electron)' : 'VOLM Voice');
app.setPath('userData', profile);
app.setAppLogsPath(path.join(profile, 'logs'));
if (process.argv.includes('--fake-openclaw')) {
  process.env.VOLM_OPENCLAW = JSON.stringify(['node', path.join(__dirname, '..', 'scripts', 'fake-openclaw.mjs')]);
}

/**
 * The native speech libraries may open model files with narrow (non-Unicode) paths on Windows, which
 * breaks on profiles like C:\Users\José. Such profiles keep the models in ProgramData instead.
 */
function asciiModelsDir(dir: string): string {
  if (process.platform !== 'win32' || !/[^\x00-\x7f]/.test(dir)) return dir;
  return path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'VOLM Voice', 'models');
}

function localDataDir(): string | null {
  if (process.platform === 'win32') return process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'VOLM Voice') : null;
  if (process.platform === 'linux') return path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'volm-voice');
  return null;
}

function paths(): AppPaths {
  const userData = app.getPath('userData');
  const local = localDataDir() ?? userData;
  return {
    userData,
    logs: app.getPath('logs'),
    // Models are big: the local (not roaming) profile on Windows, ~/.local/share on Linux.
    models: process.env.VOLM_MODELS_DIR ?? asciiModelsDir(path.join(local, 'models')),
    resources: app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(__dirname, '..', 'resources'),
    guard: app.isPackaged ? path.join(process.resourcesPath, 'guard') : path.join(__dirname, '..', '..', 'guard'),
    out: __dirname,
  };
}

if (!app.requestSingleInstanceLock()) {
  // Another Mónica is running; it gets our command line (and any volm-voice:// link) instead.
  app.quit();
} else {
  let model: AppModel | null = null;
  const pendingLinks: string[] = [];

  const handleLink = (url: string) => {
    if (model) model.open(url);
    else pendingLinks.push(url);
  };

  app.on('second-instance', (_event, argv) => {
    const link = linkFromArgv(argv);
    // Opening the app again (say, from the Start menu) means "listen".
    if (link) handleLink(link);
    else model?.talkNow();
  });

  // macOS, for development.
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleLink(url);
  });

  if (app.isPackaged) {
    app.setAsDefaultProtocolClient(SCHEME);
  } else if (process.argv[1] && process.platform !== 'darwin' && !process.env.VOLM_USER_DATA) {
    // Not on a Mac, where the links belong to the native app, nor from a test profile: the system would keep
    // sending them here after this run ends.
    app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]);
  }

  // A tray app: closing every window must not quit it.
  app.on('window-all-closed', () => {});

  app.whenReady().then(() => {
    const p = paths();
    const log = new Log(p.logs);
    model = new AppModel(p, log);
    const ui = new Interface(model, p, log.write);
    if (process.argv.includes('--demo')) model.startDemo();
    else model.start();
    if (process.argv.includes('--stage')) ui.toggleStage();
    if (process.argv.includes('--cerebro')) ui.openCerebro();
    if (process.argv.includes('--update')) model.openUpdate(true);
    const first = linkFromArgv(process.argv);
    if (first) pendingLinks.push(first);
    for (const url of pendingLinks.splice(0)) model.open(url);
    app.on('before-quit', () => {
      model?.shutdown();
      log.close();
    });
  });

  if (process.platform === 'darwin') app.dock?.hide();
}
