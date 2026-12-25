/**
 * The church map: God's Eye View's globe with its own top bar, panels and
 * legend. It reads the churches layer, moves the camera through the renderer's
 * own controls and switches live layers through the layer manager, so
 * everything under it keeps working as it does in the full app.
 */
import './style.css';
import { sendReport } from '../churchAdmin/session.js';
import { toLonLatH } from '../geo/ellipsoid.js';
import {
  claimPointer,
  inputFor,
  pickGroundPosition,
  releasePointer,
} from '../input/dispatcher.js';
import { COLOR_MODES, colorMode } from '../layers/churches/colors.js';
import { circleRing } from '../layers/churches/regions.js';
import { canvasOf } from '../render/rendererOf.js';
import { HOSTED } from '../hostedLayers.js';
import { createAdmin } from './admin.js';
import { button, closeButton, h, icon, plural, toast } from './dom.js';
import { livePanel } from './live.js';
import {
  areaPanel,
  DISTANCES_KM,
  drawPanel,
  regionPanel,
  reportPanel,
} from './panels.js';
import { createPins } from './pins.js';
import { startTour } from './tour.js';
import { createMapView } from './view.js';

const PHONE = '(max-width: 760px)';
const STRENGTH_KEY = 'church-map:strength';
const isPhone = () => matchMedia(PHONE).matches;

/** What the address asks for: `?at=a100245530&by=needed&km=100`. */
export function readAddress(search) {
  const query = new URLSearchParams(search);
  const km = Number(query.get('km'));
  return {
    at: query.get('at') || null,
    by: colorMode(query.get('by')),
    km: DISTANCES_KM.includes(km) ? km : 100,
    admin: query.has('admin'),
  };
}

export function writeAddress({ at, by, km, admin }) {
  const query = new URLSearchParams();
  if (admin) query.set('admin', '1');
  if (at && at !== 'world') query.set('at', at);
  if (by !== 'progress') query.set('by', by);
  if (km !== 100) query.set('km', String(km));
  const text = query.toString();
  return text ? `?${text}` : '';
}

/**
 * @param {object} components the started application's
 * @param {object} options
 * @param {string} [options.signIn] a sign-in link's answer
 * @param {boolean} options.sharedView whether the address carried a view
 */
export function startChurchMap(components, { signIn = '', sharedView }) {
  const { viewer, mapStackController, operations } = components.scene;
  const { dataManager } = components.data;
  const { map } = dataManager.layers.get('churches').module;
  const view = createMapView(viewer);
  const pins = createPins(viewer);
  const state = readAddress(location.search);
  if (signIn) state.admin = true;
  /** @type {'place'|'report'|'draw'|'closed'} */
  let mode = 'place';
  let place = null;
  let tour = null;
  let popover = null;
  let admin = null;
  let config = null;
  let drawing = null;

  document.title = 'Church Map';

  // --- address -----------------------------------------------------------
  function keepAddress() {
    const url = `${location.pathname}${writeAddress(state)}${location.hash}`;
    history.replaceState(history.state, '', url);
  }

  // --- top bar -----------------------------------------------------------
  const results = h('ul', {
    id: 'cm-results',
    class: 'cm-card',
    role: 'listbox',
    'aria-label': 'Places found',
    hidden: true,
  });
  const search = h('input', {
    'aria-label': 'Find a place',
    placeholder: 'Find a place',
    autocomplete: 'off',
    spellcheck: 'false',
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-controls': 'cm-results',
    'aria-autocomplete': 'list',
  });
  let found = [];
  let active = -1;

  function closeResults() {
    results.hidden = true;
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
    active = -1;
  }
  function drawResults() {
    const text = search.value.trim();
    const regions = map.regions();
    if (text.length < 2 || !regions) return closeResults();
    found = regions.search(text, 8).map((row) => ({
      label: row.name,
      kind: { country: 'Country', state: 'State or region', area: 'Area' }[
        row.kind
      ],
      run: () => pick(row.key),
    }));
    found.push({
      label: `Towns and addresses: “${text}”`,
      kind: '',
      run: () => findTown(text),
    });
    active = -1;
    results.replaceChildren(
      ...found.map((row, i) =>
        h(
          'li',
          {
            id: `cm-result-${i}`,
            role: 'option',
            'aria-selected': 'false',
            // Before the input's blur closes the list.
            onpointerdown: (event) => {
              event.preventDefault();
              choose(i);
            },
          },
          h('span', {}, row.label),
          row.kind && h('span', { class: 'cm-muted' }, row.kind),
        ),
      ),
    );
    results.hidden = false;
    search.setAttribute('aria-expanded', 'true');
  }
  function choose(i) {
    const row = found[i];
    closeResults();
    search.blur();
    if (!row) return;
    search.value = i === found.length - 1 ? search.value : row.label;
    row.run();
  }
  function pick(key) {
    const target = map.regions().describe(key);
    if (admin && target?.kind === 'area') admin.choose(target.index, null);
    else open(key);
  }
  async function findTown(text) {
    try {
      const answer = await operations.searchAndFlyTo(viewer, text, {
        resolveOnly: true,
        placeSearch: components.controls.styleManager.placeSearch,
      });
      if (!answer || answer.cancelled) {
        toast(`Nothing found for “${text}”.`);
        return;
      }
      const { longitude: lon, latitude: lat } = answer;
      const index = map.areas().at(lon, lat);
      if (admin && index >= 0) return admin.choose(index, { lon, lat });
      if (index >= 0) return open(`a${map.areas().ids[index]}`);
      view.flyTo({ lon, lat, wideKm: 30, highKm: 30 }, clearSides());
    } catch (error) {
      console.warn('[Church map] search:', error);
      toast('The search did not answer. Try again.');
    }
  }
  search.addEventListener('input', drawResults);
  search.addEventListener('focus', () => {
    search.select();
    drawResults();
  });
  search.addEventListener('blur', closeResults);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return closeResults();
    if (event.key === 'Enter') return choose(Math.max(0, active));
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || results.hidden) return;
    event.preventDefault();
    active = (active + step + found.length) % found.length;
    [...results.children].forEach((row, i) =>
      row.setAttribute('aria-selected', String(i === active)),
    );
    search.setAttribute('aria-activedescendant', `cm-result-${active}`);
  });

  const menuButton = (name, label, glyph, run) =>
    button(
      {
        class: 'cm-btn cm-menu',
        'data-menu': name,
        'aria-pressed': 'false',
        onclick: run,
      },
      icon(glyph, 18),
      h('span', {}, label),
    );
  const top = h(
    'header',
    { id: 'cm-top' },
    h(
      'div',
      { class: 'cm-brand cm-card' },
      button(
        { class: 'cm-title', title: 'See the whole world', onclick: goHome },
        'Church Map',
      ),
      h('label', { class: 'cm-search' }, icon('search', 18), search),
    ),
    results,
    h(
      'nav',
      { class: 'cm-tools', 'aria-label': 'Map tools' },
      menuButton('tour', 'Tour', 'play', () =>
        tour ? tour.stop() : runTour(),
      ),
      menuButton('draw', 'Draw an area', 'draw', () =>
        drawing ? stopDrawing() : startDrawing(),
      ),
      menuButton('live', 'Live layers', 'live', () => toggle('live')),
      menuButton('style', 'Map style', 'layers', () => toggle('style')),
      menuButton('share', 'Share', 'share', share),
    ),
  );
  const press = (name, on) =>
    top
      .querySelector(`[data-menu="${name}"]`)
      ?.setAttribute('aria-pressed', String(on));

  function goHome() {
    view.flyToGlobe();
    open('world', { fly: false });
  }

  // --- popovers ----------------------------------------------------------
  function closePopover() {
    if (!popover) return;
    popover.destroy?.();
    popover.node.remove();
    press(popover.name, false);
    popover = null;
    document.documentElement.classList.remove('cm-popped');
  }
  function toggle(name) {
    const same = popover?.name === name;
    closePopover();
    if (same) return;
    popover = {
      name,
      ...(name === 'live'
        ? livePanel({ manager: dataManager, close: closePopover })
        : name === 'goal'
          ? goalPanel()
          : stylePanel()),
    };
    press(name, true);
    document.documentElement.classList.add('cm-popped');
    document.body.append(popover.node);
  }

  function goalPanel() {
    const areas = map.areas();
    const older = areas?.table.olderCounts?.map(
      (k) => areas.table.countries[k][1],
    );
    return {
      node: h(
        'section',
        { class: 'cm-pop cm-pop--low cm-card', 'aria-label': 'About the goal' },
        h(
          'header',
          { class: 'cm-head' },
          h('h1', {}, 'The goal'),
          closeButton('Close', closePopover),
        ),
        h(
          'p',
          {},
          'One church for every 1,000 people, everywhere. Each area’s color shows how close it is.',
        ),
        h(
          'p',
          { class: 'cm-muted' },
          'Areas come from Zúme’s Location Grid. Population is for 2026: WorldPop’s 1 km grid, set to United Nations country totals. Churches come from the Finishing the Task country lists, each counted once and placed in the area it stands in.',
        ),
        older?.length > 0 &&
          h(
            'p',
            { class: 'cm-muted' },
            `${plural(older.length, 'country', 'countries')} without an updated list still ${older.length === 1 ? 'shows' : 'show'} the older map’s counts: ${older.sort().join(', ')}.`,
          ),
      ),
    };
  }

  let chosenStrength = 0;
  function readStrength() {
    if (chosenStrength) return chosenStrength;
    try {
      const value = Number(localStorage.getItem(STRENGTH_KEY));
      return value >= 10 && value <= 100 ? value : 60;
    } catch {
      return 60;
    }
  }
  function stylePanel() {
    const list = h('div', { role: 'radiogroup', 'aria-label': 'Base map' });
    const draw = () =>
      list.replaceChildren(
        ...mapStackController
          .getStacks()
          .filter((stack) => !HOSTED || stack.available !== false)
          .map((stack) => {
            const on = mapStackController.getActiveId() === stack.id;
            const off = stack.available === false;
            return button(
              {
                class: 'cm-live__row',
                role: 'radio',
                'aria-checked': String(on),
                disabled: off,
                onclick: async (event) => {
                  event.currentTarget.setAttribute('aria-busy', 'true');
                  try {
                    await mapStackController.setStack(stack.id);
                  } catch (error) {
                    console.warn('[Church map] base map:', error);
                    toast('That map did not load. The one before is still on.');
                  }
                  draw();
                },
              },
              h(
                'span',
                { class: 'cm-live__text' },
                h('span', { class: 'cm-strong' }, stackName(stack)),
                off &&
                  h(
                    'span',
                    { class: 'cm-muted' },
                    stack.id === 'photoreal'
                      ? 'Needs a Google Maps key'
                      : 'Needs a Cesium ion key',
                  ),
              ),
              h('span', { class: 'cm-radio', 'aria-hidden': 'true' }),
            );
          }),
      );
    draw();
    const strength = h('input', {
      id: 'cm-strength',
      type: 'range',
      min: 10,
      max: 100,
      step: 5,
      value: String(readStrength()),
      oninput: () => {
        chosenStrength = Number(strength.value);
        applyStrength();
        try {
          localStorage.setItem(STRENGTH_KEY, strength.value);
        } catch {
          /* a private window: kept until the page closes */
        }
      },
    });
    return {
      node: h(
        'section',
        { class: 'cm-pop cm-card', 'aria-label': 'Map style' },
        h(
          'header',
          { class: 'cm-head' },
          h('h1', {}, 'Map style'),
          closeButton('Close', closePopover),
        ),
        list,
        h(
          'label',
          { for: 'cm-strength', class: 'cm-section' },
          'Church color strength',
        ),
        strength,
        h('div', { class: 'cm-legend-slot' }, isPhone() && legendContent()),
        h(
          'p',
          { class: 'cm-section' },
          h(
            'a',
            { href: `/?full=1${location.hash}` },
            'Open the full God’s Eye View controls',
          ),
        ),
      ),
    };
  }

  // --- legend ------------------------------------------------------------
  function legendContent() {
    const now = COLOR_MODES[state.by];
    return [
      h(
        'div',
        { class: 'cm-legend__top' },
        h(
          'div',
          { class: 'cm-segments', role: 'group', 'aria-label': 'Color by' },
          Object.entries(COLOR_MODES).map(([id, { label }]) =>
            button(
              {
                class: 'cm-segment',
                'aria-pressed': String(id === state.by),
                onclick: () => {
                  state.by = id;
                  map.colorBy = id;
                  drawLegend();
                  keepAddress();
                },
              },
              label,
            ),
          ),
        ),
        h(
          'span',
          { class: 'cm-muted cm-goal-link' },
          'Goal: ',
          button(
            { class: 'cm-link', onclick: () => toggle('goal') },
            '1 church per 1,000 people',
          ),
        ),
      ),
      h(
        'div',
        { class: 'cm-bands' },
        now.bands.map(({ label, color }) =>
          h(
            'div',
            { class: 'cm-band' },
            h('span', { style: `background:${color}` }),
            h('span', { class: 'cm-muted' }, label),
          ),
        ),
      ),
    ];
  }
  const legend = h('section', {
    id: 'cm-legend',
    class: 'cm-card',
    'aria-label': 'Colors',
  });
  function drawLegend() {
    legend.replaceChildren(...legendContent());
    document
      .querySelector('.cm-legend-slot')
      ?.replaceChildren(...(isPhone() ? legendContent() : []));
  }

  // --- tilt, turn, pan and zoom -------------------------------------------
  const hold = (move, glyph, label) =>
    button(
      {
        class: 'cm-key',
        'aria-label': label,
        title: label,
        onpointerdown: (event) => {
          if (event.button) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          view.press(move);
        },
        onpointerup: () => view.release(move),
        onpointercancel: () => view.release(move),
        onlostpointercapture: () => view.release(move),
        onkeydown: (event) => {
          if (![' ', 'Enter'].includes(event.key)) return;
          event.preventDefault();
          if (!event.repeat) view.press(move);
        },
        onkeyup: () => view.release(move),
        onblur: () => view.release(move),
        // A screen reader's press has no pointer or key.
        onclick: (event) => {
          if (event.detail || event.pointerType) return;
          view.press(move);
          view.release(move);
        },
      },
      icon(glyph),
    );
  const needle = icon('up', 14);
  const compass = button(
    {
      class: 'cm-key cm-compass',
      'aria-label': 'Turn north up',
      title: 'Turn north up',
      onclick: () => view.northUp(),
    },
    h('span', { class: 'cm-compass__dial' }, needle, 'N'),
  );
  const tiltToggle = button(
    {
      class: 'cm-key cm-key--text',
      title: 'Tilt the map, or look straight down',
      'aria-label': 'Tilted view',
      'aria-pressed': 'false',
      onclick: () => view.toggleTilt(),
    },
    '3D',
  );
  const pad = h(
    'section',
    { id: 'cm-pad', class: 'cm-card', 'aria-label': 'Move the map' },
    hold('turnLeft', 'turnLeft', 'Turn left'),
    hold('north', 'up', 'Move up'),
    hold('turnRight', 'turnRight', 'Turn right'),
    hold('west', 'left', 'Move left'),
    compass,
    hold('east', 'right', 'Move right'),
    hold('tiltDown', 'tiltDown', 'Tilt down, to look from above'),
    hold('south', 'down', 'Move down'),
    hold('tiltUp', 'tiltUp', 'Tilt up, toward the horizon'),
    hold('zoomOut', 'minus', 'Zoom out'),
    tiltToggle,
    hold('zoomIn', 'plus', 'Zoom in'),
  );
  /** The colors fade near the ground, so streets and roofs show. */
  let faded = 0;
  function applyStrength() {
    const near = Math.min(1, Math.max(0, (view.height() - 4e3) / 7e4));
    const next = Math.round(readStrength() * (0.4 + 0.6 * near)) / 100;
    if (next === faded) return;
    faded = next;
    map.setStrength(next);
  }
  const offMove = view.onMove(() => {
    applyStrength();
    compass.firstChild.style.transform = `rotate(${-view.heading()}deg)`;
    clearTimeout(tiltToggle.timer);
    tiltToggle.timer = setTimeout(() => {
      tiltToggle.setAttribute('aria-pressed', String(view.tilted()));
      tiltToggle.textContent = view.tilted() ? '2D' : '3D';
    }, 150);
  });
  const KEYS = {
    ArrowUp: ['north', 'tiltUp'],
    ArrowDown: ['south', 'tiltDown'],
    ArrowLeft: ['west', 'turnLeft'],
    ArrowRight: ['east', 'turnRight'],
    '+': ['zoomIn', 'zoomIn'],
    '=': ['zoomIn', 'zoomIn'],
    '-': ['zoomOut', 'zoomOut'],
    _: ['zoomOut', 'zoomOut'],
  };
  const keysDown = new Map();
  /**
   * The map's own keys, before the full app's (which pick visual styles and
   * planes). Typing, buttons and the live cards keep theirs.
   */
  function onKeyDown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target?.closest?.('input, textarea, select, #right-context-rail'))
      return;
    if (event.key === 'Escape' && (popover || drawing || tour)) {
      event.stopImmediatePropagation();
      if (popover) closePopover();
      else if (drawing) stopDrawing();
      else tour.stop();
      return;
    }
    if (event.key === 'Enter' && drawing && target === document.body)
      return finishDrawing();
    const moves = KEYS[event.key];
    if (moves && !target?.closest?.('[role="listbox"]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      const move = moves[event.shiftKey ? 1 : 0];
      keysDown.set(event.key, move);
      view.press(move);
      return;
    }
    if (event.key.length === 1) event.stopImmediatePropagation();
  }
  function onKeyUp(event) {
    const move = keysDown.get(event.key);
    if (move) view.release(move);
    keysDown.delete(event.key);
  }
  function onBlur() {
    for (const move of keysDown.values()) view.release(move);
    keysDown.clear();
  }
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);

  // --- the left panel ----------------------------------------------------
  const panel = h('section', {
    id: 'cm-panel',
    class: 'cm-panel cm-card',
    'aria-label': 'Church progress',
    hidden: true,
  });

  /** The pixels the panels cover, so a place lands where it can be seen. */
  function clearSides() {
    if (isPhone()) return { top: 120, bottom: Math.round(innerHeight * 0.46) };
    return { left: 390, right: admin ? 410 : 0, top: 80, bottom: 130 };
  }

  function drawMarks(index) {
    const areas = map.areas();
    map.outline(index);
    if (index < 0 || !map.regions().center(index)) {
      map.mark('distance', null);
      pins.set('distance', null);
      return;
    }
    const [lon, lat] = map.regions().center(index);
    const ring = circleRing(lon, lat, state.km);
    if (drawMarks.now === `${areas.ids[index]}:${state.km}`) return;
    drawMarks.now = `${areas.ids[index]}:${state.km}`;
    map.mark('distance', ring);
    pins.set('distance', h('span', { class: 'cm-tag' }, `${state.km} km`), {
      lon: ring[0][0],
      lat: ring[0][1],
    });
  }
  function clearMarks() {
    drawMarks.now = null;
    map.outline(-1);
    map.mark('distance', null);
    pins.set('distance', null);
  }

  function open(key, { fly = true } = {}) {
    const regions = map.regions();
    if (!regions) return;
    const next = regions.describe(key);
    if (!next) return;
    if (drawing) stopDrawing(false);
    place = next;
    mode = 'place';
    state.at = key;
    if (next.kind === 'area') drawMarks(next.index);
    else clearMarks();
    draw();
    keepAddress();
    if (!fly) return;
    const frame = regions.frame(key);
    if (!frame) return view.flyToGlobe();
    view.flyTo(
      next.kind === 'area'
        ? {
            ...frame,
            wideKm: Math.max(frame.wideKm, state.km * 1.12),
            highKm: Math.max(frame.highKm, state.km * 1.12),
          }
        : frame,
      clearSides(),
      tour ? 3.2 : 2.2,
    );
  }
  function closePlace() {
    if (!place || place.kind === 'world') {
      mode = 'closed';
      place = null;
      state.at = null;
      clearMarks();
      keepAddress();
      return draw();
    }
    open(place.parent ?? 'world');
  }

  function draw() {
    const regions = map.regions();
    panel.hidden = Boolean(admin) || mode === 'closed' || !regions;
    if (panel.hidden) return;
    const scroll = panel.scrollTop;
    const kept = panel.dataset.at === `${mode}:${place?.key}`;
    panel.dataset.at = `${mode}:${place?.key}`;
    const areas = map.areas();
    let content;
    if (mode === 'draw')
      content = drawPanel({
        points: drawing.points.length,
        result: drawing.result,
        finish: finishDrawing,
        undo: () => {
          drawing.points.pop();
          markDrawing();
          draw();
        },
        again: () => {
          stopDrawing(false);
          startDrawing();
        },
        close: () => stopDrawing(),
        open: (key) => open(key),
      });
    else if (mode === 'report')
      content = [
        reportPanel({
          place,
          back: () => {
            mode = 'place';
            draw();
          },
          send: async (report) => {
            await sendReport(config, {
              areaId: areas.ids[place.index],
              ...report,
            });
            mode = 'place';
            draw();
            toast('Thank you. An admin will check your report.');
          },
        }),
      ];
    else if (place.kind === 'area') {
      const center = regions.center(place.index);
      content = areaPanel({
        place,
        levels: regions.levels(place.key),
        peoplePerChurch: areas.peoplePerChurch,
        km: state.km,
        near: center && regions.within(center[0], center[1], state.km),
        open,
        close: closePlace,
        setDistance: (km) => {
          state.km = km;
          open(place.key);
        },
        share,
        report: () => {
          mode = 'report';
          draw();
        },
      });
    } else {
      const inside = regions.inside(place.key);
      content = regionPanel({
        place,
        total: regions.total(place.key),
        inside,
        open,
        close: closePlace,
        tour: runTour,
      });
    }
    panel.replaceChildren(
      ...[content].flat(Infinity).filter((node) => node instanceof Node),
    );
    panel.scrollTop = kept ? scroll : 0;
  }

  // --- tour --------------------------------------------------------------
  function runTour() {
    const regions = map.regions();
    if (!regions) return;
    closePopover();
    const from = !place || place.kind === 'area' ? 'world' : place.key;
    const name = from === 'world' ? 'the world' : regions.describe(from).name;
    tour?.stop();
    press('tour', true);
    document.documentElement.classList.add('cm-touring');
    tour = startTour({
      name,
      rows: regions.inside(from).rows,
      visit: (row) => open(row.key),
      done: () => {
        tour = null;
        press('tour', false);
        document.documentElement.classList.remove('cm-touring');
      },
    });
  }

  // --- drawing -----------------------------------------------------------
  const input = inputFor(viewer);
  /** Take the map's clicks for one tool until released. */
  function takeClicks(owner, onPlace, onLost) {
    const lease = claimPointer(owner, { onLost });
    const off = input.onPointer(
      'click',
      ({ position }) => {
        const at = pickGroundPosition(viewer, position);
        if (!at) return;
        const { lon, lat } = toLonLatH(at);
        onPlace({ lon, lat });
      },
      { lease },
    );
    return () => {
      off();
      releasePointer(lease);
    };
  }
  function markDrawing() {
    const { points, result } = drawing;
    map.mark(
      'drawing',
      points.map((p) => [p.lon, p.lat]),
      { open: !result, bold: true },
    );
    points.forEach((point, i) => {
      if (drawing.dots <= i)
        pins.set(`corner-${i}`, h('span', { class: 'cm-corner' }), point);
    });
    for (let i = points.length; i < drawing.dots; i++)
      pins.set(`corner-${i}`, null);
    drawing.dots = points.length;
  }
  function startDrawing() {
    if (!map.regions()) return;
    closePopover();
    tour?.stop();
    if (admin) leaveAdmin();
    clearMarks();
    mode = 'draw';
    drawing = { points: [], dots: 0, result: null, release: null };
    drawing.release = takeClicks(
      'church-map-draw',
      (point) => {
        drawing.points.push(point);
        markDrawing();
        draw();
      },
      () => stopDrawing(),
    );
    press('draw', true);
    document.documentElement.classList.add('cm-drawing');
    draw();
  }
  function finishDrawing() {
    if (!drawing || drawing.points.length < 3 || drawing.result) return;
    drawing.release();
    drawing.release = null;
    document.documentElement.classList.remove('cm-drawing');
    drawing.result = map
      .regions()
      .withinRing(drawing.points.map((p) => [p.lon, p.lat]));
    markDrawing();
    draw();
  }
  function stopDrawing(back = true) {
    if (!drawing) return;
    const { release, dots } = drawing;
    drawing.release = null;
    drawing = null;
    release?.();
    for (let i = 0; i < dots; i++) pins.set(`corner-${i}`, null);
    map.mark('drawing', null);
    press('draw', false);
    document.documentElement.classList.remove('cm-drawing');
    if (!back) return;
    if (place) open(place.key, { fly: false });
    else {
      mode = 'closed';
      draw();
    }
  }

  // --- share -------------------------------------------------------------
  async function share() {
    keepAddress();
    const url = location.href;
    const title = place ? `${place.name} · Church Map` : 'Church Map';
    if (isPhone() && navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied. It opens on this same view.');
    } catch {
      prompt('Copy this link', url);
    }
  }

  // --- admin -------------------------------------------------------------
  let releaseAdmin = null;
  async function enterAdmin(answer) {
    if (admin) return;
    if (drawing) stopDrawing(false);
    tour?.stop();
    config ??= await (await fetch('/church-map/config.json')).json();
    clearMarks();
    state.admin = true;
    document.documentElement.classList.add('cm-admin');
    admin = createAdmin(
      {
        config,
        areas: map.areas,
        regions: map.regions,
        show: (index, at) => {
          map.outline(index);
          const center = map.regions().center(index);
          const pin = at ?? (center && { lon: center[0], lat: center[1] });
          pins.set(
            'admin',
            pin && h('span', { class: 'cm-marker', 'aria-hidden': 'true' }),
            pin,
          );
          const frame = map.regions().frame(`a${map.areas().ids[index]}`);
          if (frame)
            view.flyTo(
              {
                ...frame,
                wideKm: Math.max(20, frame.wideKm * 2),
                highKm: Math.max(20, frame.highKm * 2),
              },
              clearSides(),
            );
        },
        refresh: () => dataManager.refreshLayer('churches'),
        leave: leaveAdmin,
      },
      answer,
    );
    releaseAdmin = takeClicks(
      'church-map-admin',
      (at) => admin?.choose(map.areas().at(at.lon, at.lat), at),
      () => {},
    );
    keepAddress();
    draw();
  }
  function leaveAdmin() {
    if (!admin) return;
    admin.destroy();
    admin = null;
    releaseAdmin?.();
    pins.set('admin', null);
    map.outline(-1);
    state.admin = false;
    document.documentElement.classList.remove('cm-admin');
    open(place?.key ?? 'world', { fly: false });
  }

  // --- start -------------------------------------------------------------
  document.body.append(top, panel, legend, pad);
  drawLegend();
  applyStrength();
  map.colorBy = state.by;
  map.takeClicks(({ index }) => {
    if (index >= 0) open(`a${map.areas().ids[index]}`, { fly: false });
  });
  const canvas = canvasOf(viewer);
  const pauseTour = () => tour?.pause();
  canvas?.addEventListener('pointerdown', pauseTour);
  canvas?.addEventListener('wheel', pauseTour, { passive: true });

  let ready = false;
  const offChange = map.onChange(() => {
    if (!map.regions()) return;
    if (ready) return void draw();
    ready = true;
    // The panel sums live counts, so it opens once they are in.
    open(map.regions().describe(state.at) ? state.at : 'world', {
      fly: Boolean(state.at) && !sharedView,
    });
    if (state.admin) enterAdmin(signIn);
  });
  fetch('/church-map/config.json')
    .then((response) => response.json())
    .then((answer) => {
      config ??= answer;
    })
    .catch(() => {});
  dataManager
    .setEnabled('churches', true, { origin: 'user' })
    .catch((error) => console.warn('[Church map] churches:', error));

  return {
    destroy() {
      offMove?.();
      offChange();
      tour?.stop();
      stopDrawing(false);
      leaveAdmin();
      closePopover();
      map.takeClicks(null);
      pins.destroy();
      view.destroy();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      canvas?.removeEventListener('pointerdown', pauseTour);
      canvas?.removeEventListener('wheel', pauseTour);
      for (const node of [top, panel, legend, pad]) node.remove();
    },
  };
}

/** Plain names for the base maps. */
function stackName(stack) {
  return (
    {
      photoreal: 'Google 3D',
      'bing-aerial': 'Bing satellite',
      'bing-labels': 'Bing satellite with names',
      'esri-imagery': 'Satellite',
      osm: 'Streets',
    }[stack.id] ?? stack.label
  );
}
