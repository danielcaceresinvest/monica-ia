import { Menu, type MenuItem, type MenuItemConstructorOptions, Tray, nativeImage } from 'electron';
import path from 'node:path';

export interface TrayState {
  label: string;
  notice: string | null;
  wakeEnabled: boolean;
  pushToTalk: boolean;
  pushToTalkLabel: string;
  launchAtLogin: boolean;
  stageOpen: boolean;
  /** A newer version waiting to be installed. */
  update: string | null;
}

export interface TrayActions {
  talk(): void;
  stop(): void;
  setWake(on: boolean): void;
  setPushToTalk(on: boolean): void;
  setLaunchAtLogin(on: boolean): void;
  toggleStage(): void;
  reconnect(): void;
  openSettings(): void;
  openCerebro(): void;
  openUpdate(check: boolean): void;
  openLog(): void;
  quit(): void;
}

/** The icon in the notification area: left click talks, right click opens the menu. */
export class TrayMenu {
  private tray: Tray;
  private last = '';

  constructor(
    resources: string,
    private readonly actions: TrayActions,
  ) {
    const image = nativeImage.createFromPath(path.join(resources, 'tray.png'));
    this.tray = new Tray(image);
    this.tray.setToolTip('Mónica');
    this.tray.on('click', () => actions.talk());
  }

  update(state: TrayState): void {
    const key = JSON.stringify(state);
    if (key === this.last) return;
    this.last = key;
    this.tray.setToolTip(`Mónica: ${state.notice ?? state.label}`);
    const a = this.actions;
    const items: MenuItemConstructorOptions[] = [
      { label: `Mónica: ${state.label}`, enabled: false },
      ...(state.notice ? [{ label: state.notice, enabled: false }] : []),
      ...(state.update ? [{ label: `Instalar Mónica ${state.update}…`, click: () => a.openUpdate(false) }] : []),
      { type: 'separator' },
      { label: 'Hablar con Mónica', click: () => a.talk() },
      { label: 'Parar', click: () => a.stop() },
      { type: 'separator' },
      { label: 'Escuchar «Mónica»', type: 'checkbox', checked: state.wakeEnabled, click: (i) => a.setWake(i.checked) },
      // Holding a key needs the Windows poller; Electron cannot open itself at login on Linux.
      ...(process.platform === 'win32'
        ? [
            {
              label: `Mantener ${state.pushToTalkLabel} para hablar`,
              type: 'checkbox' as const,
              checked: state.pushToTalk,
              click: (i: MenuItem) => a.setPushToTalk(i.checked),
            },
          ]
        : []),
      ...(process.platform !== 'linux'
        ? [{ label: 'Abrir al iniciar sesión', type: 'checkbox' as const, checked: state.launchAtLogin, click: (i: MenuItem) => a.setLaunchAtLogin(i.checked) }]
        : []),
      { type: 'separator' },
      { label: 'Modo clase (pantalla grande)', type: 'checkbox', checked: state.stageOpen, click: () => a.toggleStage() },
      { type: 'separator' },
      { label: 'Reconectar con OpenClaw', click: () => a.reconnect() },
      { label: 'Cerebro de Mónica…', click: () => a.openCerebro() },
      { label: 'Ajustes…', click: () => a.openSettings() },
      { label: 'Buscar actualizaciones…', click: () => a.openUpdate(true) },
      { label: 'Ver registro', click: () => a.openLog() },
      { type: 'separator' },
      { label: 'Salir de VOLM Voice', click: () => a.quit() },
    ];
    this.tray.setContextMenu(Menu.buildFromTemplate(items));
  }

  destroy(): void {
    this.tray.destroy();
  }
}
