type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown> & { class?: string };

/** Make an element: `h('button', { class: 'patch', onclick: play }, 'Play')`. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value as string;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value as EventListener);
    else if (key in node && key !== 'list' && key !== 'form') (node as Record<string, unknown>)[key] = value;
    else node.setAttribute(key, String(value));
  }
  node.append(...children.filter((c): c is Node | string => Boolean(c) || c === ''));
  return node;
}

const NS = 'http://www.w3.org/2000/svg';
const ruler = document.createElement('canvas').getContext('2d')!;

/** Big lettering cut from felt and sewn on: used for the title, countdown and goal calls. */
export function stitched(text: string, fabric: string, label = text) {
  const size = 100;
  ruler.font = `${size}px "Bagel Fat One"`;
  const width = ruler.measureText(text).width + size * 0.44;
  const height = size * 1.32;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'stitched');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const layer = (attributes: Record<string, string | number>, drop = 0) => {
    const node = document.createElementNS(NS, 'text');
    node.textContent = text;
    Object.entries({
      x: size * 0.22,
      y: size * (0.98 + drop),
      'font-size': size,
      'font-family': '"Bagel Fat One"',
      'stroke-linejoin': 'round',
      ...attributes,
    }).forEach(([k, v]) => node.setAttribute(k, String(v)));
    svg.append(node);
  };
  // From the bottom up: dark edge, felt, a ring of stitches (the felt on top hides their inner half), white letters.
  const outline = (color: string, width: number, extra = {}, drop = 0) =>
    layer({ fill: color, stroke: color, 'stroke-width': size * width, ...extra }, drop);
  outline('#2a1838', 0.36, {}, 0.04);
  outline(fabric, 0.26);
  outline('#fff6e6', 0.18, { 'stroke-dasharray': `${size * 0.08} ${size * 0.055}` });
  outline(fabric, 0.13);
  layer({ fill: '#fff6e6' });
  return svg;
}

/** The shirt badge, drawn small: a button with four holes. */
export function buttonIcon(color: string) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', 'button-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<circle cx="10" cy="10" r="9" fill="${color}"/><circle cx="10" cy="10" r="6.6" fill="none" stroke="#2a1838" stroke-opacity=".35" stroke-width="1.4"/>${[[8, 8], [12, 8], [8, 12], [12, 12]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.15" fill="#2a1838"/>`).join('')}`;
  return svg;
}
