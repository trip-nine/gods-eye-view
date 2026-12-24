import { formatNumber, t } from '../i18n/index.js';

const PANEL_ID = 'church-progress';

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function levelRow({ label, population, needed, churches }) {
  const share = needed ? churches / needed : 0;
  const row = make('section', 'church-progress__level');
  row.append(
    make('h3', '', label),
    make(
      'p',
      '',
      t('{churches} of {needed} churches', {
        churches: formatNumber(churches),
        needed: formatNumber(needed),
      }),
    ),
  );
  const bar = make('div', 'church-progress__bar');
  bar.setAttribute('role', 'img');
  const percent = `${formatNumber(Math.round(share * 1000) / 10)}%`;
  bar.setAttribute('aria-label', percent);
  const fill = make('span');
  fill.style.width = `${Math.min(100, share * 100)}%`;
  fill.dataset.band = share >= 1 ? 'reached' : share >= 0.33 ? 'some' : 'low';
  bar.append(fill);
  row.append(
    bar,
    make(
      'p',
      'church-progress__foot',
      `${percent} · ${t('{count} people', { count: formatNumber(population) })}`,
    ),
  );
  return row;
}

/**
 * Show one area's progress toward the goal, or close the panel with null.
 * @param {{ areaId: number, name: string, peoplePerChurch: number, levels: object[], close: () => void }|null} area
 */
export function showChurchProgress(area) {
  document.getElementById(PANEL_ID)?.remove();
  if (!area) return;
  const panel = make('aside');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', t('Church progress'));
  const close = make('button', 'church-progress__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', t('Close'));
  close.addEventListener('click', area.close);
  const [here] = area.levels;
  const gap = here.needed - here.churches;
  const admin = make('a', 'church-progress__add', t('Add churches here'));
  admin.href = `/church-admin/?area=${area.areaId}`;
  panel.append(
    close,
    make('h2', '', area.name),
    make(
      'p',
      'church-progress__lead',
      gap > 0
        ? t(
            'Needs {count} more to reach one church for every {people} people.',
            {
              count: formatNumber(gap),
              people: formatNumber(area.peoplePerChurch),
            },
          )
        : t('Has reached one church for every {people} people.', {
            people: formatNumber(area.peoplePerChurch),
          }),
    ),
    ...area.levels.map(levelRow),
    admin,
  );
  document.body.append(panel);
}
