// "Modo clase": a big window with the orb and large subtitles. Double-click or F11 for full screen.
import '../../ui/base.css';
import './stage.css';
import { Conversation, connectOrb, volm } from '../../ui/view';

const stage = document.getElementById('stage')!;
const canvas = stage.querySelector<HTMLCanvasElement>('canvas.orb')!;
const conversation = new Conversation(stage.querySelector('.content')!);
const orb = connectOrb(canvas);

volm.onView((view) => {
  orb.mode = view.state;
  orb.ring = view.followUpProgress;
  conversation.update(view);
});

canvas.addEventListener('click', () => volm.tap());
stage.addEventListener('dblclick', (event) => {
  if (event.target !== canvas) volm.fullScreen();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'F11') volm.fullScreen();
  if (event.key === ' ') volm.tap();
});

volm.ready();
