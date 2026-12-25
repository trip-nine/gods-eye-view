/** The live layers a church map can use, in plain words, and their switches. */
import { button, closeButton, h, number } from './dom.js';
import { offersLayer } from '../hostedLayers.js';

/** Layer id, name and what it shows. Planes, ships and satellites are left out. */
export const LIVE_GROUPS = [
  {
    title: 'Natural disasters',
    layers: [
      ['local-firms', 'Active fires', 'Heat spotted by NASA satellites'],
      [
        'fire-perimeters',
        'Wildfire outlines',
        'United States, with how much is contained',
      ],
      ['earthquakes', 'Earthquakes', 'The last 24 hours, worldwide'],
      [
        'weather-cyclones',
        'Hurricanes and cyclones',
        'Position and forecast path',
      ],
      ['weather-lightning', 'Lightning', 'The Americas and the Pacific'],
      ['weather-radar', 'Rain radar', 'Rain and snow over the United States'],
    ],
  },
  {
    title: 'War and security',
    layers: [
      ['news', 'News and conflict', 'Reports placed where they happened'],
      [
        'military-installations',
        'Military bases',
        'Zoom in to see them, worldwide',
      ],
      [
        'gnss-integrity',
        'GPS trouble',
        'Planes nearby losing GPS, often from jamming',
      ],
      [
        'drone-airspace',
        'Restricted airspace',
        'No-fly and restricted zones, United States',
      ],
    ],
  },
  {
    title: 'Cameras and street photos',
    layers: [
      ['cctv', 'Live cameras', 'Public traffic, city and river cameras'],
      ['street-level', 'Street photos', 'Mapillary and Panoramax'],
    ],
  },
  {
    title: 'More about a place',
    layers: [
      ['weather-satellite', 'Clouds', 'Seen from satellites'],
      ['wind', 'Wind', 'Speed and direction'],
      ['air-quality', 'Air quality', 'Smoke and other pollution'],
      ['local-dams', 'Dams', ''],
      ['local-datacenters', 'Data centers', ''],
      ['telegeography-submarine-cables', 'Undersea cables', ''],
    ],
  },
];

/** Layers that cover the map, where a count of marks says nothing. */
const COVERS = new Set([
  'weather-lightning',
  'weather-radar',
  'weather-satellite',
  'wind',
  'gnss-integrity',
  'street-level',
]);

const KEY_NAMES = {
  firms: 'free NASA FIRMS key',
  openaq: 'free OpenAQ key',
  mapillary: 'free Mapillary key',
};

/** What a switched-on layer has to say, or ''. */
export function layerNote(row) {
  const stats = row?.stats ?? {};
  if (stats.keyRequired) {
    const ids = [row.requiresKeyId].flat().filter(Boolean);
    return `Needs a ${ids.map((id) => KEY_NAMES[id] ?? `${id} key`).join(' or ')}`;
  }
  if (!row?.enabled && !stats.loading) return '';
  if (stats.loading) return 'Loading…';
  const error = stats.error ?? stats.managerRefreshError;
  if (error) return 'Not answering right now';
  return stats.count > 0 && !COVERS.has(row.id)
    ? `${number(stats.count)} on the map`
    : 'On';
}

export function livePanel({ manager, close }) {
  const list = h('div', { class: 'cm-live' });
  const rows = new Map();
  for (const { title, layers } of LIVE_GROUPS) {
    const offered = layers.filter(
      ([id]) => offersLayer(id) && manager.getLayerRow(id),
    );
    if (!offered.length) continue;
    list.append(h('h2', {}, title));
    for (const [id, name, what] of offered) {
      const note = h('span', { class: 'cm-live__note' });
      const toggle = button(
        {
          class: 'cm-live__row',
          role: 'switch',
          onclick: async () => {
            const on = !manager.isEnabled(id);
            toggle.setAttribute('aria-checked', String(on));
            try {
              await manager.setEnabled(id, on, { origin: 'user' });
            } catch (error) {
              console.warn(`[Church map] ${id}:`, error);
            }
            paint();
          },
        },
        h(
          'span',
          { class: 'cm-live__text' },
          h('span', { class: 'cm-strong' }, name),
          what && h('span', { class: 'cm-muted' }, what),
          note,
        ),
        h('span', { class: 'cm-switch', 'aria-hidden': 'true' }),
      );
      rows.set(id, { toggle, note });
      list.append(toggle);
    }
  }
  function paint() {
    for (const [id, { toggle, note }] of rows) {
      const row = manager.getLayerRow(id);
      toggle.setAttribute('aria-checked', String(Boolean(row?.enabled)));
      note.textContent = layerNote(row);
      note.hidden = !note.textContent;
    }
  }
  paint();
  const timer = setInterval(paint, 1000);
  const node = h(
    'section',
    { class: 'cm-pop cm-card', 'aria-label': 'Live layers' },
    h(
      'header',
      { class: 'cm-head' },
      h('h1', {}, 'Live layers'),
      closeButton('Close', close),
    ),
    h(
      'p',
      { class: 'cm-muted cm-under' },
      'What is happening around the churches right now. Click a mark on the map for details.',
    ),
    list,
  );
  return { node, destroy: () => clearInterval(timer) };
}
