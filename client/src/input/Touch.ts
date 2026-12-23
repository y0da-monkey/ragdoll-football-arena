import { h } from '../ui/dom.ts';
import type { Input } from './Input.ts';

/** True on phones and tablets: devices whose main pointer is a finger. */
export const isTouchDevice = matchMedia('(pointer: coarse)').matches;

const STICK = 56; // pixels from centre to edge

/** Thumb stick on the left, look-around on the right, and four buttons. */
export class TouchControls {
  readonly root: HTMLElement;

  constructor(input: Input) {
    const knob = h('i', {});
    const stick = h('div', { class: 'stick' }, knob);
    const zone = h('div', { class: 'stick-zone' }, stick);
    const button = (action: 'shoot' | 'pass' | 'tackle' | 'jump', label: string) => {
      const node = h('button', { class: `thumb ${action}`, type: 'button' }, label);
      const set = (on: boolean) => (e: Event) => {
        e.preventDefault();
        node.classList.toggle('down', on);
        if (on) input.touch.held.add(action);
        else input.touch.held.delete(action);
      };
      node.addEventListener('touchstart', set(true));
      node.addEventListener('touchend', set(false));
      node.addEventListener('touchcancel', set(false));
      return node;
    };
    const look = h('div', { class: 'look-zone' });
    this.root = h(
      'div',
      { class: 'touch' },
      look,
      zone,
      button('shoot', 'Shoot'),
      button('pass', 'Pass'),
      button('tackle', 'Tackle'),
      button('jump', 'Jump'),
      h('button', { class: 'thumb pause', type: 'button', 'aria-label': 'Pause', onclick: () => input.onPause() }, 'II'),
    );

    // The stick appears wherever the thumb lands.
    let origin = { x: 0, y: 0 };
    zone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      origin = { x: t.clientX, y: t.clientY };
      stick.style.left = `${t.clientX}px`;
      stick.style.top = `${t.clientY}px`;
      stick.classList.add('on');
    });
    zone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = e.targetTouches[0];
      const dx = t.clientX - origin.x;
      const dy = t.clientY - origin.y;
      const length = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, length / STICK);
      Object.assign(input.touch, { x: (dx / length) * reach, y: (-dy / length) * reach, sprint: length > STICK * 1.25 });
      knob.style.transform = `translate(${(dx / length) * reach * STICK}px, ${(dy / length) * reach * STICK}px)`;
      stick.classList.toggle('sprint', input.touch.sprint);
    });
    const release = () => {
      Object.assign(input.touch, { x: 0, y: 0, sprint: false });
      knob.style.transform = '';
      stick.classList.remove('on', 'sprint');
    };
    zone.addEventListener('touchend', release);
    zone.addEventListener('touchcancel', release);

    let last = { x: 0, y: 0 };
    look.addEventListener('touchstart', (e) => {
      const t = e.targetTouches[0];
      last = { x: t.clientX, y: t.clientY };
    });
    look.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = e.targetTouches[0];
      input.turn((t.clientX - last.x) * 2.2, (t.clientY - last.y) * 2.2);
      last = { x: t.clientX, y: t.clientY };
    });
  }
}
