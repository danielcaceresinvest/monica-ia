// Offers a newer version of Mónica from GitHub Releases, downloads it and installs it.
import './update.css';
import type { UpdateState } from '../../main/updates';
import type { UpdateBridge } from '../../shared/updateBridge';

const volm = (window as unknown as { volm: UpdateBridge }).volm;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bar = $<HTMLProgressElement>('bar');

function show(state: UpdateState): void {
  const visible = (ids: string[]) => {
    for (const id of ['install', 'cancel', 'later', 'check']) $(id).hidden = !ids.includes(id);
  };
  const message = $('message');
  message.textContent = '';
  message.className = '';
  bar.hidden = true;
  $('notes').hidden = true;
  switch (state.kind) {
    case 'idle':
    case 'checking':
      $('title').textContent = 'Actualizar Mónica';
      $('summary').textContent = 'Buscando la última versión…';
      visible([]);
      break;
    case 'current':
      $('title').textContent = 'Mónica está al día';
      $('summary').textContent = `Tienes la última versión, la ${state.version}.`;
      visible(['check']);
      break;
    case 'available':
    case 'downloading':
    case 'installing': {
      $('title').textContent = `Mónica ${state.release.version} está disponible`;
      $('summary').textContent = `Tienes la ${state.current}. Novedades:`;
      $('notes').textContent = state.notes || 'Mira las novedades en GitHub.';
      $('notes').hidden = false;
      if (state.kind === 'available') visible(['install', 'later']);
      if (state.kind === 'downloading') {
        bar.hidden = false;
        bar.value = state.progress;
        message.textContent = `Descargando… ${Math.round(state.progress * 100)} %`;
        visible(['cancel']);
      }
      if (state.kind === 'installing') {
        message.textContent = 'Instalando. Mónica se cerrará y volverá a abrirse.';
        visible([]);
      }
      break;
    }
    case 'error':
      $('title').textContent = state.release ? `Mónica ${state.release.version} está disponible` : 'Actualizar Mónica';
      $('summary').textContent = '';
      message.textContent = state.message;
      message.className = 'error';
      visible(state.release ? ['install', 'later'] : ['check']);
      if (state.release) $('install').textContent = 'Intentarlo otra vez';
      break;
  }
}

volm.onState(show);
$('install').addEventListener('click', () => volm.install());
$('cancel').addEventListener('click', () => volm.cancel());
$('later').addEventListener('click', () => volm.later());
$('check').addEventListener('click', () => volm.check());
$('page').addEventListener('click', () => volm.openPage());
void volm.load().then(show);
