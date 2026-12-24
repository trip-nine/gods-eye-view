# Church map

Every area of the world, coloured by churches reported against the goal of one
church for every 1,000 people. Click an area for its progress, up to the world.

| Piece                              | Where                                                  |
| ---------------------------------- | ------------------------------------------------------ |
| Globe layer                        | `src/layers/churches/`                                 |
| Progress panel                     | `src/ui/churchProgress.js`                             |
| Admin quick add                    | `church-admin/`, `src/churchAdmin/` → `/church-admin/` |
| Areas, population, reported counts | `public/church-map/areas.json`                         |
| Area shapes                        | `public/church-map/shapes.bin`                         |
| Database address (public key only) | `public/church-map/config.json`                        |
| Database                           | `supabase/migrations/`                                 |

## Run it

```sh
npm ci
npm run dev            # everything, at http://localhost:4173
npm run build:hosted   # what Vercel serves: static files, no live feeds
```

## How a count reaches the map

1. The page loads `areas.json` and `shapes.bin` (2.4 MB together, compressed).
2. It adds `area_totals` from Supabase: churches added since that snapshot.
3. An admin's quick add writes one `churches` row. A trigger updates that
   area's total, and open maps pick it up within a minute.

The public can read only `area_totals`: a number per area. Church names,
addresses and coordinates need a signed-in admin listed in `church_admins`.

## Refresh the snapshot

`node scripts/churches/build-areas.mjs <input dir>` rebuilds both files; its
header lists the inputs. Rows already counted in a new snapshot must be marked
`in_snapshot = true`, or they count twice.
