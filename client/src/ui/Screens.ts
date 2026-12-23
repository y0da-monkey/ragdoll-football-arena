import type { Sound } from '../audio/Sound.ts';

interface Layer {
  node: HTMLElement;
  onBack?: () => void;
}

/** The stack of menus on top of the game. Handles keyboard focus, Escape and button sounds for all of them. */
export class Screens {
  private readonly stack: Layer[] = [];

  constructor(private readonly root: HTMLElement, sound: Sound) {
    const pressable = (e: Event) => (e.target as Element).closest?.('button, a, [role=radio], input');
    root.addEventListener('click', (e) => pressable(e) && sound.click());
    root.addEventListener('pointerover', (e) => pressable(e) && !pressable(e)!.contains((e as PointerEvent).relatedTarget as Node) && sound.hover());
    window.addEventListener('keydown', (e) => this.key(e));
  }

  get isOpen() {
    return this.stack.length > 0;
  }

  /** Put a screen on top. `onBack` runs when the player leaves it with Escape or a back button. */
  open(node: HTMLElement, onBack?: () => void) {
    this.stack.at(-1)?.node.setAttribute('inert', '');
    this.stack.push({ node, onBack });
    this.root.append(node);
    node.querySelector<HTMLElement>('[data-first], button')?.focus({ preventScroll: true });
  }

  /** Swap the top screen for another one. */
  replace(node: HTMLElement, onBack?: () => void) {
    this.drop();
    this.open(node, onBack);
  }

  back = () => {
    const top = this.stack.at(-1);
    if (!top?.onBack && this.stack.length < 2) return;
    this.drop();
    top?.onBack?.();
  };

  closeAll() {
    while (this.stack.length) this.drop();
  }

  private drop() {
    this.stack.pop()?.node.remove();
    const below = this.stack.at(-1)?.node;
    below?.removeAttribute('inert');
    below?.querySelector<HTMLElement>('[data-first], button')?.focus({ preventScroll: true });
  }

  private key(e: KeyboardEvent) {
    const top = this.stack.at(-1)?.node;
    if (!top) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.back();
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const active = document.activeElement as HTMLElement;
    if (!step || active?.matches('input')) return;
    e.preventDefault();
    const items = [...top.querySelectorAll<HTMLElement>('button:not(:disabled), a, input')];
    items[(items.indexOf(active) + step + items.length) % items.length]?.focus();
  }
}
