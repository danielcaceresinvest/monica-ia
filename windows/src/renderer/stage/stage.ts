// "Modo clase": a big window that lights up, with large subtitles. Double-click or F11 for full screen.
import '../../ui/base.css';
import './stage.css';
import { Conversation, connectLight, volm } from '../../ui/view';

const stage = document.getElementById('stage')!;
const canvas = stage.querySelector<HTMLCanvasElement>('canvas.light')!;
const conversation = new Conversation(stage.querySelector('.content')!);
const light = connectLight(canvas);
light.show(true);

volm.onView((view) => {
  light.model.mode = view.state;
  light.model.ring = view.followUpProgress;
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
