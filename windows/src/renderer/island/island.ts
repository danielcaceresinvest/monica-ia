// The island at the top of the screen. It only opens while a conversation is going on.
import '../../ui/base.css';
import './island.css';
import type { VoiceState } from '../../core';
import { Conversation, connectLight, volm } from '../../ui/view';

const island = document.getElementById('island')!;
const conversation = new Conversation(island.querySelector('.content')!);
const light = connectLight(island.querySelector('canvas.light')!);

const isOpen = (state: VoiceState) => state !== 'idle' && state !== 'offline';

volm.onView((view) => {
  light.model.mode = view.state;
  light.model.ring = view.followUpProgress;
  light.show(isOpen(view.state));
  island.classList.toggle('is-open', isOpen(view.state));
  conversation.update(view);
});

volm.onLook((look) => island.classList.toggle('is-notch', look.shape === 'notch'));

// The window ignores the mouse except over the island itself, so the desktop below stays usable.
let inside = false;
window.addEventListener('mousemove', (event) => {
  const rect = island.getBoundingClientRect();
  const now = island.classList.contains('is-open') && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  if (now !== inside) {
    inside = now;
    volm.hover(inside);
  }
});
window.addEventListener('mouseleave', () => {
  if (inside) {
    inside = false;
    volm.hover(false);
  }
});

island.addEventListener('click', () => volm.tap());

volm.ready();
