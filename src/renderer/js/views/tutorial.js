// Video tutorial (first screen and Guide): a full-screen player over everything else.
import { icon } from '../lib/ui.js';

export const TUTORIAL_SRC = 'assets/tutorial/athlos-tutorial.mp4';

export function playTutorial() {
  if (document.querySelector('.tut')) return;
  const node = document.createElement('div');
  node.className = 'tut';
  node.innerHTML = `<div class="tut-box">
      <video src="${TUTORIAL_SRC}" controls autoplay playsinline preload="auto"></video>
      <button class="tut-close" aria-label="Close">${icon('x', 22)}</button>
      <p class="tut-err" hidden>The video could not be played on this device.</p>
    </div>`;
  document.body.appendChild(node);
  const video = node.querySelector('video');
  const close = () => {
    try { video.pause(); } catch { /* già fermo */ }
    node.classList.add('out');
    document.removeEventListener('keydown', key);
    setTimeout(() => node.remove(), 300);
  };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  node.querySelector('.tut-close').onclick = close;
  node.addEventListener('click', e => { if (e.target === node) close(); });
  video.addEventListener('error', () => { node.querySelector('.tut-err').hidden = false; });
  video.play().catch(() => { /* l'utente preme play */ });
  return close;
}
