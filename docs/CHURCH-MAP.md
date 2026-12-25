# Church map

Every area of the world, colored by churches reported against the goal of one
church for every 1,000 people. The site opens as the church map; `/?full=1`
opens the whole of God's Eye View on the same data.

| Piece                              | Where                                       |
| ---------------------------------- | ------------------------------------------- |
| Page: top bar, panels, tour, admin | `src/churchMap/`                            |
| Globe layer, regions, colors       | `src/layers/churches/`                      |
| Which layers each build offers     | `src/hostedLayers.js`                       |
| Live feeds on the hosted site      | `server/hosted/`, `api/live.js`             |
| Areas, population, counts          | `public/church-map/areas.json`              |
| Area shapes                        | `public/church-map/shapes.bin`              |
| Database address (public key only) | `public/church-map/config.json`             |
| Database                           | `supabase/migrations/`                      |

## Run it

```sh
bash scripts/churches/start-local.sh   # brings over your keys, then opens it
bash scripts/churches/deploy.sh        # puts it on Vercel
```

`start-local.sh` copies the keys of a God's Eye View already running on this
computer (port 42003 unless you name another) into this folder's `.env`, which
git ignores. It prints which keys it found, never their values.

## Addresses

| Address                 | Opens                                                |
| ----------------------- | ---------------------------------------------------- |
| `/?at=a100245530`       | An area (`a`), state (`s`) or country (`c`) by id     |
| `/?by=needed`           | Colored by churches needed; also `population`         |
| `/?at=…&km=250`         | An area with a wider distance around it               |
| `/?admin=1`             | Quick add, visitors' reports and counts to check      |

## Moving the map

Drag to move, scroll to zoom, hold Control and drag to tilt. The pad at the
bottom right turns, tilts, pans and zooms on every base map, Google 3D
included. On a keyboard: arrows pan, Shift and arrows turn and tilt, + and −
zoom.

## How a count reaches the map

1. The page loads `areas.json` and `shapes.bin` (2.4 MB together, compressed).
2. It adds `area_totals` from Supabase: churches added since that snapshot.
3. An admin's quick add writes one `churches` row. A trigger updates that
   area's total, and open maps pick it up within a minute.

A visitor's "Report a church" goes to `church_reports` through the
`report_church` function and changes nothing until an admin adds it.

The public can read only `area_totals`: a number per area. Church names,
addresses, coordinates and reports need a signed-in admin listed in
`church_admins`.

## Live feeds on the hosted site

`vercel.json` sends `/api/…` to one function, which mounts the feeds the map
shows. It leaves out planes, ships, trains, AI and the page that saves keys.
Keys are read from Vercel's settings and stay there. Good answers are kept by
Vercel's network for the times in `server/hosted/handler.js`, so visitors share
one request. New York, Houston, Florida and Lithuania cameras stay off unless
you hold their owners' permission; see `DATA_SOURCES.md`.

A Google key is visible to anyone who opens a page that uses it. Give the
public site its own key, limited to the site's address, with a daily limit.

## Refresh the snapshot

`node scripts/churches/build-areas.mjs <input dir>` rebuilds both files; its
header lists the inputs. `scripts/churches/population.py` makes the population
input: WorldPop's 2026 grid counted inside each area, then set to the United
Nations total for each country. Countries with no updated church list keep the older
map's counts and say so in their panel. Rows already counted in a new snapshot
must be marked `in_snapshot = true`, or they count twice.
