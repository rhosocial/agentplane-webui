# CAD plan format

The structured plan is the source of truth: `plans/<id>.plan.json` describes
the building, `plan-generator.js` turns it into the entity document in
`plans/<id>.json`, which is what the page and the scenario backend read.

```powershell
node demo/chat/scenarios/cad/generate-plans.mjs
```

Units are millimetres, `x` grows to the right and `y` grows up (north), as in
any CAD file. The drawing never mirrors under RTL; only the panels do.

## Root

```json
{
  "format": "tessera.cad-plan/1",
  "id": "three-bedroom",
  "nameKey": "cad.project.three-bedroom",
  "floors": [ { "id": "main", "nameKey": "cad.floor.main", "...": "see below" } ]
}
```

`nameKey` is a catalogue key, never a literal string. `id` is the project id
used by the project picker and the backend.

## Floor

| Field | Meaning |
|---|---|
| `id` | Floor id (`main`, `1f`, `2f`, …); the page's floor selector uses it. |
| `nameKey` | Catalogue key of the floor name. |
| `shell` | Optional curved envelope (the oval plan), see below. |
| `rooms` | Room polygons with a name key and the printed area. |
| `walls` | Straight wall segments with their openings. |
| `columns` | Structural columns. |
| `dimensionChains` | Chains of linear dimensions. |
| `north` | North arrow position and size. |

## Rooms

```json
{ "id": "kitchen", "nameKey": "cad.room.kitchen", "polygon": [{"x": 0, "y": 0}, "..."], "area": 6.1, "open": false }
```

- `polygon`: at least three points, closed implicitly.
- `area`: the area printed on the reference, in m². When omitted the polygon
  area is used.
- `open`: set `true` only for a deliberately open room (an open-plan kitchen,
  a living room that continues into a hall). It exempts the room from the
  enclosure check.
- The label (name plus area) is generated at the polygon centroid.

## Walls and openings

```json
{
  "id": "wall-south",
  "start": { "x": 0, "y": 1364 },
  "end": { "x": 2771, "y": 1364 },
  "thickness": 240,
  "openings": [
    { "id": "win", "kind": "window", "offset": 800, "width": 1400, "sill": 900 },
    { "id": "door", "kind": "door", "offset": 2000, "width": 900, "hinge": "start", "swing": "left" },
    { "id": "slide", "kind": "sliding", "offset": 3000, "width": 1600 }
  ]
}
```

- `offset` runs from `start` along the wall; `width` is the clear opening.
- `hinge`: `start` or `end` – which jamb carries the leaf.
- `swing`: `left` or `right` relative to the walking direction `start → end`
  (left is the positive normal `(-dy, dx)`). The arc always sweeps 90°.
- `sill` is the window sill height in mm. It is kept for the model and the
  inspector but does not affect the 2D drawing.
- `freestanding`: a wall that stands alone (a screen inside a room) is exempt
  from the "wall ends must meet" check.
- `kind` is `door`, `window` or `sliding`; a missing `kind` is treated as an
  opening without a symbol.

Validation (throws): an opening must fit inside its wall, openings must not
overlap, a door needs a valid hinge and swing. Warnings: a wall end that does
not meet another wall, a room boundary that is not enclosed.

## Shell (curved envelope)

```json
{
  "kind": "superellipse",
  "a": 13545,
  "b": 8619,
  "exponent": 2.1,
  "thickness": 300,
  "segments": 96,
  "windows": [ { "from": 12, "to": 38 } ]
}
```

The outer face is `|x/a|^n + |y/b|^n = 1`; the inner face uses `a - thickness`
and `b - thickness`. Window groups are angle ranges in degrees, drawn as three
concentric lines between the faces. The shell counts as an exterior wall for
the enclosure check.

## Columns, chains, north

```json
{ "id": "column-1", "center": { "x": 0, "y": 0 }, "size": 400 }
{ "id": "chain-top", "axis": "x", "origin": { "x": 0, "y": 11238 }, "values": [1758, 1804], "offset": 800 }
{ "x": 11000, "y": 12300, "size": 300 }
```

- Chains: `axis` `x` measures along x and `axis` `y` along y; `origin` is the
  first measured point; `values` are the real chain numbers of the reference;
  `offset` moves the dimension line to the left normal of `a → b` (positive is
  above for x chains, left for y chains); `direction` `-1` runs a y chain
  downward.
- North: the arrow centre and its size; the `N` label is generated.

## Layers

Every floor gets the same six layers: `walls`, `columns`, `doors`, `windows`,
`dimensions`, `labels` (see `CadPlanGenerator.LAYERS`). Colours come from the
theme tokens, never from the plan.
