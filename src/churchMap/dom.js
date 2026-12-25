/** Small page helpers for the church map. */

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
  draw: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 000 9M16.5 7.5a6.4 6.4 0 010 9M4.5 4.5a10.6 10.6 0 000 15M19.5 4.5a10.6 10.6 0 010 15"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  turnLeft: '<path d="M4 5v5h5M5 10a8 8 0 112 7"/>',
  turnRight: '<path d="M20 5v5h-5M19 10a8 8 0 10-2 7"/>',
  tiltUp: '<path d="M3 18h18l-4-8H7zM12 7V2M9.5 4.5L12 2l2.5 2.5"/>',
  tiltDown: '<path d="M3 18h18l-4-8H7zM12 2v5M9.5 4.5L12 7l2.5-2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
};

export function icon(name, size = 20) {
  const box = document.createElement('span');
  box.className = 'cm-icon';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return box;
}

/**
 * An element: `h('button', { class: 'cm-btn', onclick }, 'Share')`. Attributes
 * that are false, null or undefined are left out; `on…` are listeners.
 */
export function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'style') node.style.cssText = value;
    else if (name === 'value') node.value = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(
    ...children.flat(Infinity).filter((child) => child || child === 0),
  );
  return node;
}

export const button = (attributes, ...children) =>
  h('button', { type: 'button', ...attributes }, ...children);

export const closeButton = (label, onclick) =>
  button({ class: 'cm-close', 'aria-label': label, onclick }, icon('close'));

export const number = (value) => Math.round(value).toLocaleString('en-US');

/** "16,500", "237,000", "4.3 million", "124 million". */
export function people(value) {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)} billion`;
  if (value >= 1e8) return `${Math.round(value / 1e6)} million`;
  if (value >= 1e6)
    return `${(value / 1e6).toFixed(1).replace('.0', '')} million`;
  if (value >= 1e5) return number(Math.round(value / 1e3) * 1e3);
  return number(value);
}

/** A share as "29%", "Under 1%" or "0%". */
export function percent(part, whole) {
  const share = whole ? (part / whole) * 100 : 0;
  if (share > 0 && share < 1) return 'Under 1%';
  if (share > 99 && share < 100) return '99%';
  return `${number(share)}%`;
}

export const plural = (count, one, many = `${one}s`) =>
  `${number(count)} ${Math.round(count) === 1 ? one : many}`;

let hide = 0;
/** A short message at the bottom of the map, with an optional action. */
export function toast(text, action = null) {
  document.getElementById('cm-toast')?.remove();
  clearTimeout(hide);
  const box = h(
    'div',
    { id: 'cm-toast', class: 'cm-card', role: 'status' },
    h('span', {}, text),
    action &&
      button(
        {
          class: 'cm-link',
          onclick: () => {
            box.remove();
            action.run();
          },
        },
        action.label,
      ),
  );
  document.body.append(box);
  hide = setTimeout(() => box.remove(), action ? 9000 : 4500);
}
