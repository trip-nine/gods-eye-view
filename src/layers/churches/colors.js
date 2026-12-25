/** What the church map's colors can show, and the bands of each. Pure. */
import { bandOf, PROGRESS_BANDS } from './areas.js';

const steps = (limits) => (value) => {
  const at = limits.findIndex((limit) => value < limit);
  return at < 0 ? limits.length : at;
};
const neededStep = steps([1, 10, 50, 200, 1000]);
const peopleStep = steps([1e3, 1e4, 5e4, 25e4, 1e6]);

export const COLOR_MODES = Object.freeze({
  progress: {
    label: 'Progress',
    bands: PROGRESS_BANDS.map(({ id, label, color }) => ({
      label: { none: 'None', reached: 'Reached' }[id] ?? label,
      color,
    })),
    bandAt: (areas, i) => bandOf(areas.churches[i], areas.needed[i]),
  },
  needed: {
    label: 'Churches needed',
    bands: [
      { label: 'Reached', color: '#3c9669' },
      { label: '1–9', color: '#fbe9bd' },
      { label: '10–49', color: '#f5be5a' },
      { label: '50–199', color: '#eb823c' },
      { label: '200–999', color: '#d0402f' },
      { label: '1,000+', color: '#84161c' },
    ],
    bandAt: (areas, i) => neededStep(areas.needed[i] - areas.churches[i]),
  },
  population: {
    label: 'Population',
    bands: [
      { label: 'Under 1,000', color: '#eef6f9' },
      { label: 'To 10,000', color: '#bfdcea' },
      { label: 'To 50,000', color: '#8abfd9' },
      { label: 'To 250,000', color: '#4f9bc1' },
      { label: 'To 1 million', color: '#2470a0' },
      { label: 'Over 1 million', color: '#0d4270' },
    ],
    bandAt: (areas, i) => peopleStep(areas.population[i]),
  },
});

export const colorMode = (id) =>
  Object.hasOwn(COLOR_MODES, id) ? id : 'progress';
