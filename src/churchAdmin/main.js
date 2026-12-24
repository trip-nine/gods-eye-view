import { createChurchesSource } from '../layers/churches/source.js';
import { createSession, parseCoordinates } from './session.js';

const $ = (id) => document.getElementById(id);
const number = (value) => value.toLocaleString();
const source = createChurchesSource();
let session = null;
let areas = null;
/** The chosen area and, when typed, the exact place. */
let chosen = null;

function say(text, isError = false) {
  const notice = $('notice');
  notice.hidden = !text;
  notice.textContent = text;
  notice.classList.toggle('error', isError);
}
const fail = (error) => say(error?.message || 'Something went wrong', true);

function drawArea() {
  const i = chosen?.index ?? -1;
  $('area').hidden = i < 0;
  $('fields').disabled = i < 0;
  if (i < 0) return;
  const share = areas.churches[i] / areas.needed[i];
  $('area-name').textContent = areas.nameAt(i);
  $('area-progress').textContent =
    `${number(areas.churches[i])} of ${number(areas.needed[i])} churches · ` +
    `${number(areas.population[i])} people`;
  $('area-bar').style.width = `${Math.min(100, share * 100)}%`;
}

function choose(index, place = null) {
  chosen = index < 0 ? null : { index, place };
  $('matches').replaceChildren();
  if (index >= 0 && !place) $('place').value = areas.nameAt(index);
  drawArea();
}

function onPlace() {
  const text = $('place').value;
  const place = parseCoordinates(text);
  if (place) {
    const index = areas.at(place.lng, place.lat);
    choose(index, place);
    say(
      index < 0
        ? 'No area at that point. Check the order: latitude first.'
        : '',
    );
    return;
  }
  choose(-1);
  $('matches').replaceChildren(
    ...(text.trim().length < 2 ? [] : areas.search(text, 8)).map((i) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const count = document.createElement('span');
      button.type = 'button';
      count.textContent = `${number(areas.churches[i])} / ${number(areas.needed[i])}`;
      button.append(areas.nameAt(i), count);
      button.addEventListener('click', () => choose(i));
      item.append(button);
      return item;
    }),
  );
}

async function refresh() {
  await source.getSnapshot();
  drawArea();
  const rows = await session.recent();
  $('recent').hidden = !rows.length;
  $('recent-list').replaceChildren(
    ...rows.map((row) => {
      const item = document.createElement('li');
      const text = document.createElement('div');
      const detail = document.createElement('span');
      const undo = document.createElement('button');
      const i = areas.indexOf(row.area_id);
      text.append(
        `${row.count > 0 ? '+' : ''}${number(row.count)} · ${i < 0 ? row.area_id : areas.nameAt(i)}`,
        detail,
      );
      detail.textContent = [
        row.name,
        row.note,
        new Date(row.created_at).toLocaleString(),
      ]
        .filter(Boolean)
        .join(' · ');
      undo.type = 'button';
      undo.className = 'quiet';
      undo.textContent = 'Undo';
      undo.addEventListener('click', async () => {
        undo.disabled = true;
        try {
          await session.remove(row.id);
          say('Removed from the map.');
          await refresh();
        } catch (error) {
          undo.disabled = false;
          fail(error);
        }
      });
      item.append(text, undo);
      return item;
    }),
  );
}

async function open() {
  const signedIn = session.signedIn();
  $('sign-in').hidden = signedIn;
  $('sign-out').hidden = !signedIn;
  $('add').hidden = true;
  $('recent').hidden = true;
  if (!signedIn) return;
  if (!(await session.isAdmin())) {
    say('This email is not on the admin list yet.', true);
    return;
  }
  $('add').hidden = false;
  await refresh();
}

$('sign-in').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const here = new URL(location.href);
    here.hash = '';
    await session.sendLink($('email').value.trim(), here.href);
    say('Check your email for the sign-in link.');
  } catch (error) {
    fail(error);
  }
});
$('sign-out').addEventListener('click', async () => {
  await session.signOut();
  say('');
  await open();
});
$('place').addEventListener('input', onPlace);
$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!chosen) return;
  const count = Number($('count').value);
  if (!Number.isInteger(count) || count === 0)
    return say('Enter a whole number other than 0.', true);
  if (areas.churches[chosen.index] + count < 0)
    return say('That would take this area below zero.', true);
  $('fields').disabled = true;
  try {
    await session.add({
      area_id: areas.ids[chosen.index],
      count,
      name: $('name').value.trim() || null,
      note: $('note').value.trim() || null,
      ...chosen.place,
    });
    say(`Saved. ${areas.nameAt(chosen.index)} is updated on the map.`);
    $('count').value = '1';
    $('name').value = '';
    $('note').value = '';
    await refresh();
  } catch (error) {
    fail(error);
  } finally {
    drawArea();
  }
});

try {
  const [snapshot, config] = await Promise.all([
    source.getSnapshot(),
    fetch('/church-map/config.json').then((r) => r.json()),
  ]);
  areas = snapshot.areas;
  session = createSession(config);
  try {
    if (session.acceptLink(location.hash))
      history.replaceState(null, '', location.pathname + location.search);
  } catch (error) {
    fail(error);
  }
  await open();
  const asked = new URLSearchParams(location.search).get('area');
  if (asked) choose(areas.indexOf(asked));
} catch (error) {
  fail(error);
}
