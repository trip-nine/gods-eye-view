/** A guided tour: one biggest gap after another, for talks and screens. */
import { button, closeButton, h, icon, number } from './dom.js';

const STOP_MS = 9000;
const STOPS = 8;

/** @param {{name: string, rows: object[], visit: (row) => void, done: () => void}} options */
export function startTour({ name, rows, visit, done }) {
  const stops = rows.filter((row) => row.gap > 0).slice(0, STOPS);
  let at = -1;
  let playing = true;
  let timer = 0;
  const step = h('p', { class: 'cm-muted' });
  const title = h('h2', {});
  const text = h('p', {});
  const play = button({
    class: 'cm-round',
    onclick: () => setPlaying(!playing),
  });
  const card = h(
    'section',
    { id: 'cm-tour', class: 'cm-card', 'aria-label': 'Tour' },
    h(
      'div',
      { class: 'cm-tour__text', 'aria-live': 'polite' },
      step,
      title,
      text,
    ),
    h(
      'div',
      { class: 'cm-tour__buttons' },
      button(
        {
          class: 'cm-round',
          'aria-label': 'Previous',
          onclick: () => go(at - 1),
        },
        icon('left'),
      ),
      play,
      button(
        { class: 'cm-round', 'aria-label': 'Next', onclick: () => go(at + 1) },
        icon('right'),
      ),
    ),
    closeButton('End the tour', stop),
  );

  function setPlaying(next) {
    playing = next;
    play.replaceChildren(icon(playing ? 'pause' : 'play'));
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => go(at + 1), STOP_MS);
  }
  function go(next) {
    at = (next + stops.length) % stops.length;
    const row = stops[at];
    step.textContent = `Biggest gaps in ${name} · ${at + 1} of ${stops.length}`;
    title.textContent = row.name;
    text.textContent = `${number(row.gap)} more churches would reach the goal. ${number(row.churches)} are reported now.`;
    visit(row);
    setPlaying(playing);
  }
  function stop() {
    clearTimeout(timer);
    card.remove();
    done();
  }
  if (!stops.length) {
    done();
    return null;
  }
  document.body.append(card);
  go(0);
  return { stop, pause: () => playing && setPlaying(false) };
}
