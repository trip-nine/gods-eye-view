/** The church map's left panel: a region, an area, and a drawn shape. */
import {
  button,
  closeButton,
  h,
  number,
  people,
  percent,
  plural,
} from './dom.js';

const BAR = [
  [0.1, '#be2828'],
  [0.25, '#d74632'],
  [0.5, '#eb823c'],
  [0.75, '#f5be5a'],
  [1, '#bec36e'],
];
/** The color of a share of the goal, as on the map. */
export const shareColor = (churches, needed) =>
  churches > 0
    ? (BAR.find(([below]) => churches / needed < below)?.[1] ?? '#3c9669')
    : '#ffffff';

export function bar(churches, needed) {
  const share = needed ? Math.min(1, churches / needed) : 0;
  return h(
    'div',
    { class: 'cm-bar', role: 'img', 'aria-label': percent(churches, needed) },
    h('span', {
      style: `width:${share * 100}%;background:${shareColor(churches, needed)}`,
    }),
  );
}

export const DISTANCES_KM = [25, 50, 100, 250, 500];
const ROWS = 6;
const KIND_WORDS = {
  countries: ['country', 'countries'],
  states: ['state', 'states'],
  areas: ['area', 'areas'],
};

/** A list that opens to its full length. */
function longList(rows, draw, all, first = ROWS) {
  const list = h('div', { class: 'cm-rows' }, rows.slice(0, first).map(draw));
  if (rows.length <= first) return [list];
  const more = button(
    {
      class: 'cm-link cm-more',
      onclick: () => {
        list.append(...rows.slice(first).map(draw));
        more.remove();
      },
    },
    all,
  );
  return [list, more];
}

const goalLine = (gap, peoplePerChurch, where = 'here') =>
  gap > 0
    ? `${number(gap)} more ${gap === 1 ? 'church' : 'churches'} would reach the goal ${where}`
    : `The goal of one church per ${number(peoplePerChurch)} people is reached ${where}`;

const olderNote = (place) =>
  place.older &&
  h(
    'p',
    { class: 'cm-note' },
    'These are the older map’s counts. This country has no updated church list yet.',
  );

/** The world, a country or a state: its progress and its biggest gaps. */
export function regionPanel({ place, total, inside, open, close, tour }) {
  const [one, many] = KIND_WORDS[inside.kind];
  const gaps = inside.rows.filter((row) => row.gap > 0);
  return [
    h(
      'header',
      { class: 'cm-head' },
      h(
        'div',
        {},
        h('h1', {}, place.name),
        place.within &&
          place.within !== place.name &&
          button(
            { class: 'cm-link cm-up', onclick: () => open(place.parent) },
            place.within,
          ),
      ),
      closeButton(
        place.kind === 'world'
          ? 'Close'
          : `Back to ${place.kind === 'state' ? place.within : 'the world'}`,
        close,
      ),
    ),
    h(
      'p',
      { class: 'cm-lead' },
      `${number(total.churches)} of ${number(total.needed)} churches`,
    ),
    bar(total.churches, total.needed),
    h(
      'p',
      { class: 'cm-muted cm-under' },
      `${percent(total.churches, total.needed)} of the goal · ${people(total.population)} people`,
    ),
    olderNote(place),
    h(
      'div',
      { class: 'cm-split' },
      h('h2', {}, 'Biggest gaps'),
      h('span', { class: 'cm-muted' }, plural(inside.rows.length, one, many)),
    ),
    gaps.length
      ? longList(
          gaps,
          (row) =>
            button(
              { class: 'cm-gap', onclick: () => open(row.key) },
              h(
                'span',
                { class: 'cm-split' },
                h('span', { class: 'cm-strong' }, row.name),
                h(
                  'span',
                  {},
                  `${number(row.gap)} `,
                  h('span', { class: 'cm-muted' }, 'needed'),
                ),
              ),
              bar(row.churches, row.needed),
            ),
          `Show all ${number(gaps.length)}`,
        )
      : h(
          'p',
          { class: 'cm-muted' },
          `Every ${one} here has reached the goal.`,
        ),
    gaps.length > 1 &&
      button(
        { class: 'cm-btn cm-btn--line cm-wide', onclick: tour },
        'Tour the biggest gaps',
      ),
  ];
}

/** One area: its gap, every level above it, and what is around it. */
export function areaPanel({
  place,
  levels,
  peoplePerChurch,
  km,
  near,
  open,
  close,
  setDistance,
  share,
  report,
  admin,
}) {
  const [here] = levels;
  const around = near?.rows.filter((row) => row.key !== place.key) ?? [];
  const distances = h(
    'div',
    {
      class: 'cm-choices',
      role: 'group',
      'aria-label': 'Distance',
      hidden: true,
    },
    DISTANCES_KM.map((value) =>
      button(
        {
          class: 'cm-choice',
          'aria-pressed': String(value === km),
          title: `${Math.round(value * 0.6214)} miles`,
          onclick: () => setDistance(value),
        },
        `${value} km`,
      ),
    ),
  );
  return [
    h(
      'header',
      { class: 'cm-head' },
      h(
        'div',
        {},
        h('h1', {}, place.name),
        h(
          'p',
          { class: 'cm-muted' },
          [place.within, `${people(here.population)} people`]
            .filter(Boolean)
            .join(' · '),
        ),
      ),
      closeButton('Back to the country', close),
    ),
    h('p', { class: 'cm-goal' }, goalLine(here.gap, peoplePerChurch)),
    olderNote(place),
    h(
      'div',
      { class: 'cm-levels' },
      levels.map((level) =>
        button(
          {
            class: 'cm-level',
            disabled: level.key === place.key,
            onclick: () => open(level.key),
          },
          h(
            'span',
            { class: 'cm-split' },
            h('span', { class: 'cm-strong' }, level.name),
            h(
              'span',
              {},
              `${number(level.churches)} of ${number(level.needed)}`,
            ),
          ),
          bar(level.churches, level.needed),
        ),
      ),
    ),
    near && [
      h(
        'div',
        { class: 'cm-split cm-section' },
        h('h2', {}, `Within ${km} km`),
        button(
          {
            class: 'cm-link',
            'aria-expanded': 'false',
            onclick: (event) => {
              distances.hidden = !distances.hidden;
              event.currentTarget.setAttribute(
                'aria-expanded',
                String(!distances.hidden),
              );
            },
          },
          'Change distance',
        ),
      ),
      distances,
      h(
        'p',
        { class: 'cm-muted cm-under' },
        `${plural(near.churches, 'church', 'churches')} for ${people(near.population)} people in ${plural(near.areas, 'area')}`,
      ),
      longList(
        around,
        (row) => nearRow(row, open),
        `Show all ${number(around.length)}`,
        3,
      ),
    ],
    h(
      'div',
      { class: 'cm-actions' },
      button(
        { class: 'cm-btn cm-btn--main', onclick: share },
        'Share this area',
      ),
      admin
        ? button(
            { class: 'cm-btn cm-btn--line', onclick: admin },
            'Add churches',
          )
        : button(
            { class: 'cm-btn cm-btn--line', onclick: report },
            'Report a church',
          ),
    ),
  ];
}

function nearRow(row, open) {
  return button(
    { class: 'cm-near', onclick: () => open(row.key) },
    h('span', {
      class: 'cm-swatch',
      style: `background:${shareColor(row.churches, row.needed)}`,
    }),
    h('span', { class: 'cm-near__name' }, row.name),
    h('span', {}, `${number(row.churches)} of ${number(row.needed)}`),
  );
}

/** Report a church: goes to an admin, and changes no count by itself. */
export function reportPanel({ place, send, back }) {
  const status = h('p', { class: 'cm-note', role: 'status', hidden: true });
  const submit = h(
    'button',
    { type: 'submit', class: 'cm-btn cm-btn--main cm-wide' },
    'Send report',
  );
  const count = h('input', {
    id: 'cm-report-count',
    type: 'number',
    min: 1,
    max: 1000,
    step: 1,
    value: '1',
    required: true,
    class: 'cm-input',
  });
  const name = h('input', {
    id: 'cm-report-name',
    maxlength: 200,
    class: 'cm-input',
  });
  const note = h('textarea', {
    id: 'cm-report-note',
    maxlength: 500,
    rows: 3,
    class: 'cm-input',
  });
  return h(
    'form',
    {
      class: 'cm-form',
      onsubmit: async (event) => {
        event.preventDefault();
        submit.disabled = true;
        status.hidden = true;
        try {
          await send({
            count: Number(count.value),
            name: name.value,
            note: note.value,
          });
        } catch (error) {
          status.textContent =
            error?.message || 'The report could not be sent. Try again.';
          status.hidden = false;
          submit.disabled = false;
        }
      },
    },
    h(
      'header',
      { class: 'cm-head' },
      h(
        'div',
        {},
        h('h1', {}, 'Report a church'),
        h(
          'p',
          { class: 'cm-muted' },
          [place.name, place.within].filter(Boolean).join(', '),
        ),
      ),
      closeButton(`Back to ${place.name}`, back),
    ),
    h('label', { for: 'cm-report-count' }, 'How many churches?'),
    count,
    h('label', { for: 'cm-report-name' }, 'Name, if it is one church'),
    name,
    h('label', { for: 'cm-report-note' }, 'How do you know about it?'),
    note,
    h(
      'p',
      { class: 'cm-note' },
      'An admin checks each report before it counts. Leave out people’s names, and anything that could put a church in danger.',
    ),
    status,
    submit,
  );
}

/** Drawing on the map, then what is inside the shape. */
export function drawPanel({
  points,
  result,
  finish,
  undo,
  again,
  close,
  open,
}) {
  const head = (title) =>
    h(
      'header',
      { class: 'cm-head' },
      h('h1', {}, title),
      closeButton('Stop drawing', close),
    );
  if (!result)
    return [
      head('Draw an area'),
      h(
        'p',
        {},
        points < 3
          ? 'Click the map to place each corner. You need at least three.'
          : 'Keep adding corners, or finish to see what is inside.',
      ),
      h(
        'p',
        { class: 'cm-muted cm-under', role: 'status' },
        `${plural(points, 'corner')} placed`,
      ),
      h(
        'div',
        { class: 'cm-actions' },
        button(
          {
            class: 'cm-btn cm-btn--main',
            disabled: points < 3,
            onclick: finish,
          },
          'Finish',
        ),
        button(
          {
            class: 'cm-btn cm-btn--line',
            disabled: points < 1,
            onclick: undo,
          },
          'Undo corner',
        ),
      ),
    ];
  return [
    head('Your area'),
    h(
      'p',
      { class: 'cm-lead' },
      `${number(result.churches)} of ${number(result.needed)} churches`,
    ),
    bar(result.churches, result.needed),
    h(
      'p',
      { class: 'cm-muted cm-under' },
      `${percent(result.churches, result.needed)} of the goal · ${people(result.population)} people in ${plural(result.areas, 'area')}`,
    ),
    h(
      'p',
      { class: 'cm-note' },
      'An area counts when its middle is inside your shape.',
    ),
    result.rows.length > 0 && [
      h(
        'div',
        { class: 'cm-split cm-section' },
        h('h2', {}, 'Biggest gaps inside'),
      ),
      longList(
        result.rows,
        (row) => nearRow(row, open),
        `Show all ${number(result.rows.length)}`,
      ),
    ],
    h(
      'div',
      { class: 'cm-actions' },
      button({ class: 'cm-btn cm-btn--main', onclick: again }, 'Draw again'),
      button({ class: 'cm-btn cm-btn--line', onclick: close }, 'Clear'),
    ),
  ];
}
