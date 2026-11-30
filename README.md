# Lattice parts

Five printable styles sharing one lattice generator, cut through the walls to
save filament — four in 45° diamonds, one in square windows — plus a sixth that
goes the other way: a pleated single-bead box for spiral vase mode. All generated
from code, all verified geometrically.

| Part | File | Size |
|---|---|---|
| Cup holder | `out/cupholder-od80-h100-hole10.2.stl` | 80 mm dia x 100 mm, 2 mm wall and base, open top |
| Hinged box | `out/box-80x80-h70-hole10-box.stl` | 80 x 80 x 70 mm, 2 mm wall and base, open top |
| Hinged lid | `out/box-80x80-h70-hole10-lid.stl` | 84 x 84 mm, snaps onto the hinge pin |
| Flush box | `out/flush-80x80-h60-hole10-box.stl` | 80 x 80 x 60 mm, lattice in the walls *and* base |
| Flush lid | `out/flush-80x80-h60-hole10-lid.stl` | 80 x 80 mm, lattice top, plug and four grip nubs |
| Edge box | `out/edge-anchor-80x80-h60-hole11-box.stl` | 80 x 80 x 60 mm, the flush box with the lattice run out to the frame and the panel grid anchored; 34.9 g with its lid |
| Edge lid | `out/edge-anchor-80x80-h60-hole11-lid.stl` | 80 x 80 mm, same plug and nubs, pattern out to the plug ring |
| Square box | `out/square-80x80-h60-hole8-box.stl` | 80 x 80 x 60 mm, the edge box with square windows; 38.8 g with its lid |
| Square lid | `out/square-80x80-h60-hole8-lid.stl` | 80 x 80 mm, same plug and nubs, windows out to the plug ring |
| Vase box | `out/vase-80x80-h60-p12.4-d4-sep-box.stl` | 80 x 80 x 60 mm, pleated wall of one 0.55 mm bead, spiral vase mode |
| Vase cap | `out/vase-80x80-h60-p12.4-d4-sep-cap.stl` | 80 x 80 mm, a skirt that drops over the box; `-sep` means it is delivered clear of the box |

Width and depth are independent in every box, so any of them can be any
rectangle. Reference renders: `out/preview.png` (cup), `out/box.png` (hinged box
with the lid swung open, plus the lid flipped as it prints), `out/box-rect.png`
(a 95 x 60 hinged box, where the walls carry five diamonds and three),
`out/box-front.png` (the front nub), `out/flush.png` (flush box with its lid off,
plus the lid flipped), `out/page-flush.png` (the tuning page),
`out/flush-front.png` (the dip seen square on), `out/edge.png` (the edge box),
`out/edge-front.png` (its front elevation), `out/page-edge.png` (the page on the
fourth style), `out/page-builder.png` (the three-field builder), `out/square.png`
(the square box), `out/page-square.png` (the page on the fifth style),
`out/vase.png` (the vase box and cap, iso and straight down),
`out/vase-box.png` (the box alone, plan and one corner), `out/vase-cap.png` (the
cap from below, showing the tongue), `out/page-vase.png` (the page on the sixth
style), `out/zoom-walls.png`, `out/zoom-panel.png`, `out/zoom-edge.png` (the
corner the frame cuts) and `out/zoom-edge-lid.png` (the lid's border).

## Tuning it

```
node server.mjs
```

Then open <http://localhost:4321> — a shape switch, sliders for every
dimension, a live preview, and a download button per part. Add
`?shape=box&lid=closed` to the URL to land on the box with the lid shut.
Every download is also written to `out/`.

A second, smaller page does nothing but the edge box: `builder.html`, served at
<http://localhost:4321/builder>. Three fields — width, depth and height — over the
edge defaults, with a preview and the two STL downloads; everything else is fixed.
A size is a bookmark (`?width=100&depth=80&height=60`), and `BUILDER_ONLY=1 node
server.mjs` serves it at `/` instead of the tuning page, which is the whole app if
the tool is deployed on its own.

### The box builder as one file

`box.html` is that same three-field builder with nothing to host: a single file
that builds every box **in the browser**. Manifold's glue and its wasm are inlined
as bytes, so the page fetches no geometry at all — it works from a static host,
from a USB stick, or straight off the disk over `file://`.

```
node build-box.mjs        # regenerate box.html from the modules
node serve-static.mjs     # preview it the way a host would: localhost:4322/box.html
```

It is generated, not written by hand: `box-template.html` holds the page and
`build-box.mjs` inlines `lattice.mjs`, `flush.mjs` and `stl.mjs` with only their
`import`/`export` keywords removed, so the in-page build cannot drift from the
server's. The generator refuses to write the file unless the bundle it just built
produces a closed 80x80x60 box — 5,756 + 1,424 triangles and 34.9 g, the same
figures the server reports.

That shared code is why `stl.mjs` returns a `Uint8Array` with an explicit
`DataView` instead of a `Buffer`, and why `init()` takes the wasm from
`globalThis.MANIFOLD_WASM` when it is set: those two lines are the whole
difference between the Node and browser paths.

Where to put it: any static host will do — GitHub Pages, a Netlify drag-and-drop,
Cloudflare Pages, an S3 bucket — with nothing to configure and no server to keep
alive. The only external dependency left is three.js for the 3D preview; if the
CDN does not load, the page says so and the STL downloads still work.

## Without the browser

```
node export.mjs                              # cup, defaults
node export.mjs --height=120 --holeSize=12   # any parameter can be overridden
node export.mjs --shape=box                  # hinged box + lid
node export.mjs --shape=box --width=95 --depth=60
node export.mjs --shape=flush                # flush box + lid
node export.mjs --shape=edge                 # edge box + lid
node export.mjs --shape=square               # square-window box + lid
node export.mjs --shape=vase                 # vase box + cap
node preview.mjs                             # render out/preview.png
node preview.mjs --box --out=out/box.png     # render out/box.png
node preview.mjs --flush --out=out/flush.png # render out/flush.png
node preview.mjs --edge --out=out/edge.png   # render out/edge.png
node preview.mjs --square --out=out/square.png   # render out/square.png
node preview.mjs --vase --out=out/vase.png   # render out/vase.png
node preview.mjs --vase --boxonly --out=out/vase-box.png   # the box alone, plan and corner
node preview.mjs --vase --capunder --out=out/vase-cap.png  # the cap from below, showing the tongue
node preview.mjs --box --front --depth=60 --out=out/box-front.png   # render the front face
node verify.mjs                              # cup checks
node verify-box.mjs                          # hinged box, lid and hinge checks
node verify-flush.mjs                        # flush box, lid, plug and nub checks
node verify-flush.mjs --edge                 # the same checks on the edge box
node verify-square.mjs                       # square windows: size, members, joints, lid fits
node verify-vase.mjs                         # vase box: one bead, floor, folds, tongue fit
node verify-parts.mjs out/vase-...-box.stl out/vase-...-cap.stl   # the exported pair
node build-box.mjs                           # rebuild box.html, checking the bundle it makes
node serve-static.mjs                        # preview the static page on :4322
node elevation.mjs out/edge-...-box.stl      # one wall of a part, dead flat, nothing behind it
node elevation.mjs out/edge-...-box.stl --side   # the same for the side wall
node elevation.mjs out/square-...-box.stl --back  # the dipped wall: the finger dip is on -Y
node shot.mjs "http://localhost:4321/?shape=flush" out/page.png
```

`shot.mjs` screenshots the page over the DevTools protocol. Chrome's
`--screenshot` flag grabs the frame before WebGL has drawn these pages and comes
back with an empty viewport; the protocol capture waits and gets the real thing.
It takes an optional third argument — JavaScript to run before the capture — so
a view can be chosen for the shot: `node shot.mjs "…/?shape=edge&lid=closed"
out/edge-front-page.png "document.querySelector('button[data-view=\"front\"]').click()"`.

## The hinge

The lid is a separate part and snaps on. The box carries a 3.1 mm pin along its
back rim on three upright lugs; the lid carries two C-clips whose mouths face
down. Press the lid down over the pin and the clip arms bow open, then close
round it — after that the lid swings freely and will not lift off. The back wall
has a slot at each clip so the knuckle can tuck in behind it.

Print the lid with its plate on the bed, which stands the clips up with their
mouths facing upward — an open C, so they need no support. The pin is the only
part that bridges, in spans of 18 mm between lugs.

The pivot sits on the lid's own rear edge, so no part of the plate is behind the
axis and nothing dips into the box as the lid turns. That is why the hinge ears
stand 3.5 mm proud of the back wall and the knuckle 3 mm proud of the lid: they
are what keeps the swing clear at every angle.

The plate sits 0.2 mm above the rim rather than on it, with the skirt grown to
reach it. A lid resting on the rim exports a face that lies in the box's own rim
plane, and a slicer that loads both files at once draws lines along that contact
and clips the geometry beside it — the failure the vase cap had. The skirt still
drops its full 7 mm over the wall, which is what locates the lid; only the plate
moves, so the clips stay on the pin — their bore clears it by 0.1 mm, so lifting
the whole lid would put them off it and jam the hinge.

## The nub

A small ramp on the front wall, 8 mm wide and 0.6 mm proud, with a flat
underside. The lid's skirt has a matching recess behind it, so closing the lid
pushes the skirt's lip — the 2 mm of skirt below the recess — up over the ramp,
and it clicks back in. Opening has to bend that lip again, which is what holds
the box shut. It is a nub, not a catch: it will not survive a drop, and setting
`nubDepth` to 0 removes it along with its recess.

The recess is deeper than the nub is proud, so the closed lid does not overlap
the box at all — the grip comes from having to flex the lip past the ramp, not
from any interference in the resting position.

## Pulling the flush lid

The flush lid has no ledge to hook: its plate sits on the rim with its edge
coplanar with the walls, so there is nothing to get a nail under. One wall's top
edge therefore carries a dip — the lower half of a hexagon, 26 mm wide at the rim
and 7 mm deep by default, cut through the full wall thickness from above. It is
a flat floor with straight flanks rather than a round scallop, so the floor is a
level ledge instead of a curve that only reaches full depth at one point. The
flanks run at `notchSlope`, 60° off the floor by default, which leaves 17.9 mm of
flat floor and puts the flanks 30° off vertical — well inside what prints
unsupported.

That opens a pocket under the plate's lip. It is a fingernail pocket rather than
a finger scoop, and it cannot be more than that: the wall is 2 mm thick and the
plug sits 0.15 mm behind it, so 2 mm of depth under the lip is all a flush lid
has to give. The dip is cut from the box only — the lid's plug is untouched, so
the plate still seals and keeps its full lip all the way round.

The dip carries a ring of solid wall round it — `notchBorder`, 3 mm by default —
so the lattice stops at the ring instead of running into the opening. The profile
stays the hexagon's flat floor and straight flanks, and the diamonds nearest it
are truncated by the ring rather than merging with it. The ring is applied to the
dipped wall only, so the opposite wall keeps its full pattern.

One consequence worth knowing: the dip takes the front grip nub out of play,
which is the point — the dipped face is the release side, so three nubs hold the
lid and that one lifts first. The nub is left in place so the lid stays
symmetrical.

Set `gripNotch` to false (or wind the width or depth to 0) to remove the dip, and
`notchBorder` to 0 to let the lattice run into it again.

## The plug's corners

The plug is a 1.4 mm ring sitting in the bore with 0.15 mm of clearance a side, so
the whole fit rests on the flats being the size they were drawn. The four outer
corners are the exception: a convex 90° corner is where the nozzle slows into the
turn and lays a bead wider than the wall is thick, and a concave corner — the
bore's — does not grow to match it. Printed at 1.5 mm chamfer instead, the trim
takes that oversize out of the fit; the flats, which come out true, still carry
the lid. This is not theory: the first print of the edge box went together with
the lid "a little too severe" on the corners.

Each corner is cut back 1.5 mm at 45° (`plugChamfer`, 0 to bring the square
corners back), full plug depth. The trim is capped just under the plug's own
thickness so the ring never comes to a point at its inner corner, and it costs
0.1 g — the edge box goes from 40.8 to 40.7 g, the lid from 1,028 to 1,046
triangles. `node preview.mjs --edge --plug --out=out/zoom-plug.png` renders one
corner with the box behind it if you want to see it against the bore.

If the lid is still stiff with the corners clear, the dials are `lidGap` (0.15 mm
a side) and `nubProud` (0.35 mm), not the chamfer: the chamfer only removes
material the bore was never touching.

## The lid's border is the joint, not the pattern

The lid's border does not follow `strut`, and that is deliberate: it is the plug
ring plus the clearance, `wall + lidGap + plugThickness + 0.2` — 3.35 mm at the
edge defaults — and the ring alone occupies 3.15 mm of it. So at a 1.5 mm strut
the inner struts are 1.5 mm and the border is still 3.4 mm, because the plate has
to stay solid over the ring or the plug's top is cut away. `lidBorder` overrides
it: at 1.75 mm (the wall plus the clearance) the lattice runs over the ring, and
the lid goes from 12.5 g and 28 holes to 10.9 g and 41. Because the ring sits
*below* the plate, it stays whole — the perforation only removes plate material
above it, and the lid is still one solid piece. Below about 3.15 mm the plate no
longer seals over the ring, which is fine for a box and wrong for anything that
has to hold liquid.

Separately, the gap between the pattern's outermost cells and that border is
quantised by the column count rather than controlled: across struts 1.5 to 8 mm
the panel period changes, the column count jumps, and the leftover lands on the
border — 0.05 mm at one setting, 7.4 mm at another. That is why the border reads
3.4 mm at some struts and nearly twice that at others.

## Panel corners

A panel's corners used to be solid, at every strut width. The grid is fitted
inside the border, so the last cell of each row stops short of it, and the two
closing treatments — half diamonds at the left and right, an extra row along the
top and bottom — each fill their own border but never meet. What is left at each
corner is a triangle of solid material, and it stays solid however the pattern is
tuned, which is exactly what it looks like.

`panelAnchor` lays the panel grid node-on-border instead: the outermost cells sit
on the border, the frame cuts them into halves, and the four corner cells — centred
on the corners themselves — come out as quarters. Because the spacing then has to
divide the panel, it is no longer the wall's period: at the 80 mm default the lid
goes from 4 columns of 15.85 mm (3.43 mm struts, 28 holes) to 6 columns of
14.66 mm (2.59 mm struts, 61 holes), and the box from 40.7 g to 38.8 g with the
pattern running corner to corner. `node preview.mjs --edge --anchor --lidtop`
renders it square on.

The fitted grid also cuts its corners when the closing node happens to land inside
the border — at most sizes it does, and then the corner is a quarter too. Where
the node lands outside, there is nothing to cut and the corner stays solid;
`verify-flush.mjs` reports that as a note rather than a failure, since anchoring is
the setting that guarantees all four.

## The edge box: as little material as prints

The edge box is the flush box with one rule changed: the lattice is not fitted
inside a margin, it is laid out as if the corner were not there and then trimmed
by the frame. Everything that holds the box together is untouched — the same 5 mm
plug, the same four grip nubs, the same finger dip and its 3 mm ring, the same
3 mm rim band under the lid.

What goes is the margin. The flush box keeps a 4 mm post at each corner and a 7 mm
border round the base and the lid; the edge box keeps a 1 mm post and, on the
panels, only the 1.6 mm of wall the base sits under and the 3.4 mm the lid's plug
ring needs. That takes the box from 49.7 g to 34.9 g (23.1 box + 11.7 lid), 30%
less, with a 1.6 mm shell and a 10.7 mm wall diamond — six columns a wall and eight
rows, 298 diamonds against the flush box's 238 (176 of them in the walls, 61 in the
base and 61 in the lid).

The post is not a leftover — it is what stops the corners looking chewed. Fitting
the lattice to the cut plane puts the last diamond's tip exactly on it, and the
frame then slices that diamond into a wedge with no thickness at all, which is why
the first version of this box had knife edges at every corner. Laying the grid out
as if the corner were not there and trimming it by the post makes the frame meet
the diamonds across the middle of a chord instead: at 1 mm the narrowest opening
where a hole reaches the frame is 16.4 mm, and what is left at the corner is
2.6 mm of solid — the post plus the wall. A closing half diamond that would only
graze the trim line is dropped rather than cut into a nick, which is what happens
once the holes are small.

The post also re-fits the pattern, because the zone it leaves is what the columns
and rows are counted against. Set it and measure the pair: 0 mm gives a 11.1 mm
diamond in 7 rows and 35.8 g, **1 mm gives 10.7 mm in 8 rows and 34.9 g**, 3 mm
gives 9.9 mm in 8 rows and 37.8 g. The thinnest post is therefore not the lightest
part — one more row of diamonds takes out more material than the post puts back.

If the fitting step itself is what you want gone, the edge shape has a switch for
it: "Cut the pattern instead of fitting it" (`clipPattern: true`, or
`node verify-flush.mjs --edge --clip`). The grid is then laid at its own spacing
from the centre and the frame slices it wherever it lands, so the ends show
fragments of diamonds instead of a stride that has been widened to close exactly.
At the default size that is 278 diamonds and 36.4 g (24.7 box + 11.7 lid) against
298 and 34.9 g, and the cut mouths stay a real chord rather than a knife wedge.
What it costs is evenness: the ends land wherever they land, so on a 120 x 55 wall
the full rows stop 4.6 mm short of the frame and leave a solid patch there, and on
a 60 x 60 x 90 with 7 mm holes 1.2 mm. Square walls near a whole number of periods
come out even; anything else shows the remainder. Exports in this mode are named
`edge-cut-...` so they cannot overwrite the fitted part.

Diamond size is the real dial here, but it acts through the column count rather
than directly. The wall's diamond is whatever the fitted span leaves over, so
asking for 12 mm instead of 11 returns a 10.7 mm hole and an identical part. What
moves the part is a request wide enough to change the count: 15.5 mm drops the
grid to six rows and 190 diamonds, and the pair falls to 30.1 g. The catch is the
same as ever — windows that wide let you see straight through the box to the
opposite wall's lattice, and the pattern reads as a net rather than as diamonds.
Going the other way, a 2 mm shell instead of 1.6 is 39.5 g.

## The square box: what a straight opening costs

The square box is the edge box with one thing swapped: the perforation. Same
1.6 mm shell, same 5 mm plug and grip nubs, same finger dip and rim band — only
the openings change, from 45° diamonds to square windows. It is a separate style
because the trade is genuinely different, not because the drawing is.

A diamond puts four members at 45° around every opening, so each layer lands on
the one below it: nothing overhangs, nothing has to be bridged. A square window's
top edge is unsupported for its whole width — one bridge per opening, and no
orientation makes that go away. That is the price of the look, and the opening is
the dial: the built window is what prints, so it is the number to read back.

| Asked | Built window | Openings | Material |
|---|---|---|---|
| 6 mm | 5.9 mm | 320 | 44.1 g |
| **8 mm** | **7.5 mm** | **238** | **39.0 g** |
| 10 mm | 9.3 mm | 168 | 36.9 g |
| 12 mm | 10.4 mm | 141 | 36.0 g |

Note the ceiling: ask for 12 mm and the window comes back at 10.4, because the
tallest square that fits between the bands caps it. The member absorbs the rest.

The two member directions are separate dials — `strutV` for the uprights (the
vertical bars, measured across) and `strutH` for the rails (the horizontal ones,
measured up the wall). Both are treated the same way the single `strut` always
was: a floor, not an exact size, because the opening absorbs whatever the cell
count leaves over. Set uprights 2 and rails 5 and the part comes back with
2.80 mm uprights and 5.04 mm rails — the rails follow their dial, the uprights
stay near theirs instead of being dragged along, and neither goes thinner than
asked. `strutV`/`strutH` of 0 mean "the same as `strut`", which is what the
diamond styles use.

What the pattern gains is a frame with no special case in it. Each span is filled
as `n * window + (n + 1) * member`, so the same member runs against the frame on
all four sides: every opening is whole, nothing is cut in half, and the end
members *are* the corner posts. That shows up directly in `verify-square.mjs`:

- **100% of the base line and 100% of the rim line is material** — against the 32%
  a bisected diamond leaves behind. The rails are the pattern's own horizontal
  members, so this lattice has nothing to hang off and no end treatment to get
  wrong. It is the one thing the diamond walls needed three attempts to manage.
- The corner posts are the grid's end uprights: 3.0 mm at the defaults, solid from
  the base to the rim.
- Measured through the middle of the wall, an opening is 7.48 x 7.48 mm against
  the 7.54 laid out — a square, not a slot or a taper.
- The nubs land on wall rather than on a window, on the three faces that are not
  the release side.

At 80x80x60 that is 238 openings (140 walls, 49 base, 49 lid), 3.0 mm uprights,
3.1 mm rails and 38.8 g for the pair — 27.2 g box and 11.6 g lid, against 34.9 g
for the diamond edge box. It is heavier for two reasons from the same trade:
fewer and larger openings, and members 3 mm wide where the diamond's strut
measures 3.2 mm only across its diagonal.

The panels are perforated with the same opening so the box reads as one material;
the member beside them refits to whatever its border leaves — 3.0 mm on the base,
2.6 mm on the lid, whose border has to cover the plug ring.

### The dip has to be rectilinear too

The finger dip was the one part of the style that still belonged to the diamond
boxes: the lower half of a hexagon, flanks at 60° off its floor. Through a
rectilinear grid that is a mess — measured on the 80 mm box, the sloped flanks
sliced the rail under the dip diagonally and left two uprights hanging over the
opening, and the 3 mm solid ring meant to keep the lattice off it only traded
that for a solid patch with ragged edges.

The square box drops **whole bays of windows** instead. The flank has to bisect an
upright rather than sit between two of them, so the candidate flanks are the
upright centres and the dip takes whichever is nearest the width asked for; the
bay count then falls out of that rather than being asserted. That detail matters
more than it sounds: when the grid has an **even** number of columns its centre
line is a member, not a window, so an odd number of bays would cut the two
windows beside the middle exactly in half. At the defaults the dip is 3 bays,
31.6 mm wide, 12.7 mm deep — the 32 mm asked for rounds to the nearest flank —
with its floor on the rail below the top row and 1.5 mm of each flanking upright
kept, running floor to rim.

Because nothing is half cut, the dip needs no ring: `notchBorder` is 0 for this
style and the boundary is already one of the pattern's own members. `notchDepth`
still works, as the number of window rows to drop.

## How the lattice is built

On the cup, the diamond count around the circumference is rounded to a whole
number so the pattern closes seamlessly, and the hole size absorbs the rounding
— ask for 10 mm holes on an 80 mm cup and you get 17 columns of 10.17 mm.

On the box, each wall carries a whole number of diamonds — so a 95 mm wall gets
five and a 60 mm wall gets three, with the rows level all the way round — and
odd rows carry one fewer. Width left over after the diamonds goes half into
wider struts and half into the margins so the pattern sits close to the corners.
A wall that cannot fit the requested strut gets a wider one rather than fewer
holes.

Rows are staggered by half a period at a pitch of half a period in both cases,
so the struts run as continuous diagonals of even width instead of pinching at
the junctions. Holes are clipped to the banded zone, so the base band and the
rim end on straight edges.

Because a staggered row carries one diamond fewer, its ends stop a full period
short of the corner post and leave a solid patch there. Each staggered row
instead gets the diamond that would have continued the lattice, clipped at the
zone edge, so it comes out as a half diamond: the pattern now runs into the post
rather than stopping dead beside it. The panels need it on all four of their
borders: left and right, where the staggered rows are one diamond short, and
front and back, where the outer row only reaches the border at its points. The
cutters are clipped to the zone before they are copied round the box, which is
what keeps the corner posts and the panel borders solid.

Worth 16% of the default flush box (63.4 g down to 53.1 g) and 10% of the hinged
box (79.7 g down to 71.7 g), and the pattern looks finished rather than stopping
short. Set `edgeHalves: false` (or untick "Half holes at the edges") to get the
old geometry back exactly.

The walls carry half diamonds top and bottom. A row is centred on each band face,
so the band cuts it in half and the wall reads as a diamond grid clipped by the
frame. The part that matters is what happens next: the full rows start a whole
pitch inside the bands, so their openings never reach those faces. Let them reach
and the halves' mouths merge with them into one continuous slot, which leaves the
band with nothing to hold — the lattice then hangs off the two corner posts, and
no border or thicker band fixes it, because the material is missing rather than
badly proportioned. Measured on the band lines: 32-33% of the line is material,
which is the member between each pair of halves; with the mouths merged it is 0%.

Because the band supplies the half and the rows are held clear, the border needs
no extra thickness of its own — the 2 mm rim band and the 1.6 mm base are what you
asked for, and the half diamond is cut into them.

The 80x80x60 edge pair is 34.9 g (23.1 box + 11.7 lid) on this layout.

The corner posts are the largest solid left, and narrowing them does not trade
linearly. Every wall is sized to a whole number of diamonds, so between 7 mm and
5 mm the spacing has to widen, the pattern loses a diamond, and the panels coarsen
with the wall period — the part gets *heavier* (58.7 g to 60.0 g on the flush
box). At 4 mm each face picks up a fifth column instead. Four is the widest post
that still buys that column, which is why it is the flush box's default: it leaves
6 mm of solid at each corner (a 4 mm post plus the 2 mm wall) and reaching 2 mm
saves only another 0.2 g while halving the corner material. The edge style trims
by its own post instead — 1 mm by default: its grid is laid out as if there were no
post, so the post narrows the pattern rather than re-fitting it, and even 1 mm is
enough to turn a diamond's tangent tip into a chord the frame can cut cleanly.

One knock-on: the flush lid's grip nubs used to sit low on the plug, where the
lattice's new top row now cuts the wall away for most of their width (nub
interference fell from 8.7 mm3 to 2.3). They are placed on the unperforated rim
band instead, which puts the grip back on solid wall — matching what the hinged
box's front nub always did.

## The vase box: one bead, pleated

Vase mode lays a single continuous outline per layer with nothing behind it, so
the wall is one extrusion bead and there is no infill to lean on. That removes
every trick the other four styles use — no plug ring, no corner post, no rim —
and it also makes a hard corner expensive: at a sharp 90 degree turn the outside
of the bead has to travel about twice as far as the centreline, so the slicer
slows down and the outer skin thins into a pinhole or a flare. A zig-zag edge
survives that because it replaces one hard turn with a run of shallow ones. At
the default 12.4 mm pitch and 4 mm tooth depth each fold is 65.7 degrees, where
the outer/inner speed ratio is nearer 1.3x than 2x. That is why the wall is
pleated rather than square.

The second effect is worth more than the first. A flat 0.55 mm wall 60 mm tall
bows under almost nothing; the same bead folded into 4 mm teeth cannot bow
without straightening the folds, so the pleat comes with stiffness. The 33.3 g
pair is a box that holds its shape, not a bag of water.

How it is built: the plan is pleated around the four sides, each side starting
and ending in a valley so the corner arc takes over without a step, and every
fold is rounded to 1.2 mm. A rounded peak pulls its tip in from the sharp corner
by `r/cos(half the fold) - r`, so the mean line is pushed out by that much and
the finished part still measures `width` across its teeth. The wall is modelled
exactly one bead wide with the cavity lifted off the floor, which means the STL
is already the part and the slicer only has to spiral a single perimeter up it.

The cap is the same plan, grown by the skirt clearance and then by a bead, with a
solid plate over the top. It is a **plain cover by default**: a skirt drops over
the outside of the box, hides the spiral's ragged rim, and is generated from the
box's own plan with the same tooth count, so the teeth index and the cap cannot
rotate.

The fit is `Skirt fit`, and it is the one number worth dialling in against a real
print: **negative presses** the skirt onto the wall, positive rattles. A pleated
ring is radially springy — the folds let its perimeter shrink — so a small
interference presses evenly all the way round instead of jamming on one tooth.

A tongue is still available (`Tongue depth`), which adds a second ring *inside*
the bore and grips the wall from within; `Tongue fit` works the same way, negative
gripping. It is off by default, because with the skirt doing the holding it only
adds material and a second fit to get wrong.

**The cap's plate sits 0.2 mm above the rim on purpose** (`Cap off the rim`), and
this matters more than it sounds. The first version put the plate exactly on the
rim, which meant the two exported files shared a plane: the box's top face and
the plate's underside were coincident, over the whole footprint. Each file was
individually watertight — closed, consistently wound, no non-manifold vertices,
no shared vertices — but importing both into a slicer made it draw lines along
that contact and clip the geometry beside it, which read as a corner cut off the
box. Closure is a *per-file* property; contact is a *per-pair* one. The lift is
what keeps the two parts independent, and `node verify-parts.mjs box.stl cap.stl`
is the check that names it: with the lift put back to 0 it reports 1,758
coplanar triangles at z = 60.

The download is a **print layout, not an assembly**. The cap is translated clear of
the box — its depth plus 20 mm in Y — because the tongue is modelled pressing
0.1 mm into the wall, which means as-built the two solids overlap by 160 mm³ at
80x80x60. Load both files in those positions and a slicer has two parts occupying
the same space, and it merges and clips them; that is what produced the reports of
lines drawn between the parts and a corner missing from the box. `verify-parts.mjs`
checks the delivered pair for exactly this: shared vertices, coplanar surfaces, and
bounding boxes that are clear of each other.

Printing: spiral vase / spiralize outer contour, one perimeter, no top layers,
no infill. Set Bead to the slicer line width, and set the bottom thickness to the
floor thickness or a little more, since the floor those bottom layers make is the
whole of the base. `node verify-vase.mjs` measures the wall at a bead across all
four peaks, reads the folds' radius back off the polygon, checks the skirt gap at
every peak and in a valley, and measures the tongue's press — or its clearance —
in millimetres, so a fit that will not hold shows up as a number rather than as a
loose lid after printing.

