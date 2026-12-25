/**
 * The admin side of the map: sign in, quick add by clicking the map, visitors'
 * reports and the counts that need a check.
 */
import { createSession } from '../churchAdmin/session.js';
import { button, closeButton, h, number, toast } from './dom.js';
import { bar } from './panels.js';

const field = (id, label, attributes = {}) => {
  const input = h('input', { id, class: 'cm-input', ...attributes });
  return [input, [h('label', { for: id }, label), input]];
};

/**
 * @param {object} host the map it works on
 * @param {object} host.config where the database is
 * @param {() => object} host.areas
 * @param {() => object} host.regions
 * @param {(index: number, place?: {lon: number, lat: number}|null) => void} host.show
 *   fly to an area and put the pin on it
 * @param {() => Promise} host.refresh read the counts again
 * @param {() => void} host.leave
 * @param {string} answer the sign-in link's part of the address
 */
export function createAdmin(host, answer) {
  const session = createSession(host.config);
  const left = h('section', {
    id: 'cm-admin',
    class: 'cm-panel cm-card',
    'aria-label': 'Add churches',
  });
  const right = h('section', {
    id: 'cm-check',
    class: 'cm-card',
    'aria-label': 'Needs a check',
    hidden: true,
  });
  let chosen = null;
  let form = null;
  document.body.append(left, right);

  const say = (error) =>
    toast(
      typeof error === 'string'
        ? error
        : error?.message || 'That did not work.',
    );

  function head(title, text) {
    return h(
      'header',
      { class: 'cm-head' },
      h(
        'div',
        {},
        h('h1', {}, title),
        text && h('p', { class: 'cm-muted' }, text),
      ),
      closeButton('Leave admin', host.leave),
    );
  }

  function signIn() {
    right.hidden = true;
    const [email, emailField] = field('cm-email', 'Email', {
      type: 'email',
      autocomplete: 'email',
      required: true,
    });
    const status = h('p', { class: 'cm-note', role: 'status' });
    left.replaceChildren(
      head(
        'Admin sign-in',
        'We’ll email you a link. Only approved admins can add churches.',
      ),
      h(
        'form',
        {
          class: 'cm-form',
          onsubmit: async (event) => {
            event.preventDefault();
            try {
              await session.sendLink(
                email.value.trim(),
                `${location.origin}/?admin=1`,
              );
              status.textContent = 'Check your email for the sign-in link.';
            } catch (error) {
              status.textContent = error.message;
            }
          },
        },
        emailField,
        h(
          'button',
          { type: 'submit', class: 'cm-btn cm-btn--main cm-wide' },
          'Email me a link',
        ),
        status,
      ),
    );
  }

  function addForm() {
    const where = h('div', { class: 'cm-where' });
    const [count, countField] = field('cm-count', 'How many?', {
      type: 'number',
      step: 1,
      value: '1',
      required: true,
      oninput: draw,
    });
    const [name, nameField] = field('cm-name', 'Name, if it is one church', {
      maxlength: 300,
      autocomplete: 'off',
    });
    const [note, noteField] = field('cm-note', 'Who reported it?', {
      maxlength: 1000,
      autocomplete: 'off',
    });
    const submit = h(
      'button',
      { type: 'submit', class: 'cm-btn cm-btn--main cm-wide' },
      'Add to map',
    );
    const recent = h('div', { class: 'cm-recent' });

    function draw() {
      const areas = host.areas();
      submit.disabled = !chosen;
      if (!chosen) {
        where.replaceChildren(
          h('span', { class: 'cm-muted' }, 'No area chosen yet'),
        );
        return;
      }
      const { index } = chosen;
      const now = areas.churches[index];
      const next =
        now + (Number.isInteger(Number(count.value)) ? Number(count.value) : 0);
      where.replaceChildren(
        h('div', { class: 'cm-strong' }, areas.nameAt(index)),
        h(
          'div',
          { class: 'cm-muted' },
          `Now ${number(now)} of ${number(areas.needed[index])} · will be ${number(next)} of ${number(areas.needed[index])}`,
        ),
        bar(Math.max(0, next), areas.needed[index]),
      );
    }

    async function submitForm(event) {
      event.preventDefault();
      if (!chosen) return;
      const { index, place, reportId } = chosen;
      const areas = host.areas();
      const value = Number(count.value);
      if (!Number.isInteger(value) || value === 0)
        return say('Enter a whole number other than 0.');
      if (areas.churches[index] + value < 0)
        return say('That would take this area below zero.');
      submit.disabled = true;
      try {
        await session.add({
          area_id: areas.ids[index],
          count: value,
          name: name.value.trim() || null,
          note: note.value.trim() || null,
          ...(place && { lat: place.lat, lng: place.lon }),
        });
        if (reportId) await session.decideReport(reportId, 'added');
        count.value = '1';
        name.value = '';
        note.value = '';
        chosen = { index, place: null };
        await reload();
        toast(`Saved. ${areas.nameAt(index)} is updated on the map.`);
      } catch (error) {
        say(error);
      }
      draw();
    }

    left.replaceChildren(
      head('Add churches', 'Click the map, or search for an area.'),
      h(
        'form',
        { class: 'cm-form', onsubmit: submitForm },
        where,
        countField,
        h('p', { class: 'cm-note' }, 'A minus number corrects an overcount.'),
        nameField,
        noteField,
        submit,
      ),
      recent,
      button(
        {
          class: 'cm-link',
          onclick: async () => {
            await session.signOut();
            await open();
          },
        },
        'Sign out',
      ),
    );
    draw();
    return { draw, count, name, note, recent };
  }

  async function reload() {
    await host.refresh();
    form?.draw();
    const [rows, reports] = await Promise.all([
      session.recent(),
      session.reports(),
    ]);
    drawRecent(rows);
    drawChecks(reports);
  }

  function drawRecent(rows) {
    const areas = host.areas();
    form.recent.replaceChildren(
      ...(rows.length
        ? [
            h('h2', {}, 'Added lately'),
            ...rows.slice(0, 8).map((row) => {
              const i = areas.indexOf(row.area_id);
              const undo = button(
                {
                  class: 'cm-link',
                  onclick: async () => {
                    undo.disabled = true;
                    try {
                      await session.remove(row.id);
                      await reload();
                      toast('Removed from the map.');
                    } catch (error) {
                      undo.disabled = false;
                      say(error);
                    }
                  },
                },
                'Undo',
              );
              return h(
                'div',
                { class: 'cm-check__row' },
                h(
                  'div',
                  {},
                  h(
                    'div',
                    { class: 'cm-strong' },
                    `${row.count > 0 ? '+' : ''}${number(row.count)} · ${i < 0 ? row.area_id : areas.nameAt(i)}`,
                  ),
                  h(
                    'div',
                    { class: 'cm-muted' },
                    [
                      row.name,
                      row.note,
                      new Date(row.created_at).toLocaleDateString(),
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
                undo,
              );
            }),
          ]
        : []),
    );
  }

  function drawChecks(reports) {
    const areas = host.areas();
    const reported = reports.filter((row) => areas.indexOf(row.area_id) >= 0);
    const high = host.regions().outliers(12);
    right.hidden = false;
    const list = h(
      'div',
      {},
      h('h2', { class: 'cm-check__title' }, 'Needs a check'),
      reported.length > 0 && [
        h('p', { class: 'cm-muted cm-under' }, 'Reported by visitors'),
        reported.map((row) =>
          h(
            'div',
            { class: 'cm-check__row' },
            h(
              'div',
              {},
              h(
                'div',
                { class: 'cm-strong' },
                areas.nameAt(areas.indexOf(row.area_id)),
              ),
              h(
                'div',
                { class: 'cm-muted' },
                [
                  `${number(row.count)} ${row.count === 1 ? 'church' : 'churches'}`,
                  row.name,
                  row.note,
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
            ),
            h(
              'div',
              { class: 'cm-check__buttons' },
              button(
                {
                  class: 'cm-btn cm-btn--line',
                  onclick: () => {
                    choose(areas.indexOf(row.area_id), null, row.id);
                    form.count.value = String(row.count);
                    form.name.value = row.name ?? '';
                    form.note.value = row.note ?? '';
                    form.draw();
                  },
                },
                'Review',
              ),
              button(
                {
                  class: 'cm-link',
                  onclick: async () => {
                    try {
                      await session.decideReport(row.id, 'dismissed');
                      await reload();
                    } catch (error) {
                      say(error);
                    }
                  },
                },
                'Dismiss',
              ),
            ),
          ),
        ),
      ],
      h('p', { class: 'cm-muted cm-under' }, 'Counts far above the population'),
      ...high.map((row) =>
        h(
          'div',
          { class: 'cm-check__row' },
          h(
            'div',
            {},
            h('div', { class: 'cm-strong' }, row.name),
            h(
              'div',
              { class: 'cm-muted' },
              `${number(row.churches)} churches for ${number(row.population)} people`,
            ),
          ),
          button(
            {
              class: 'cm-btn cm-btn--line',
              onclick: () => choose(areas.indexOf(row.key.slice(1))),
            },
            'Review',
          ),
        ),
      ),
    );
    right.replaceChildren(list);
  }

  function choose(index, place = null, reportId = null) {
    if (index < 0) return say('There is no area at that point.');
    chosen = { index, place, reportId };
    host.show(index, place);
    form?.draw();
  }

  async function open() {
    form = null;
    if (!session.signedIn()) return signIn();
    try {
      if (!(await session.isAdmin())) {
        right.hidden = true;
        left.replaceChildren(
          head('Not an admin yet', 'This email is not on the admin list.'),
          button(
            {
              class: 'cm-btn cm-btn--line cm-wide',
              onclick: async () => {
                await session.signOut();
                await open();
              },
            },
            'Use another email',
          ),
        );
        return;
      }
      form = addForm();
      await reload();
    } catch (error) {
      say(error);
      if (!session.signedIn()) signIn();
    }
  }

  try {
    if (answer) session.acceptLink(answer);
  } catch (error) {
    say(error);
  }
  open();

  return {
    /** Take a place from the map or the search, once signed in. */
    choose: (index, place) => form && choose(index, place),
    destroy() {
      left.remove();
      right.remove();
    },
  };
}
