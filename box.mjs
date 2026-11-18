import { init } from './stl.mjs';
import { faceLayout, wallHoles, countColumns, wallHalfCount } from './lattice.mjs';

export const BOX_DEFAULTS = {
  width: 80, // outside size along X, mm
  depth: 80, // outside size along Y, mm
  height: 70, // box height without the lid, mm
  wall: 2,
  base: 2,
  holeSize: 10, // diamond long diagonal, mm
  strut: 3, // material width between diamonds, mm
  cornerPost: 4, // solid width kept at each corner, mm
  bottomBand: 6,
  topBand: 5,
  lidOverhang: 2, // lid plate past the box wall, mm
  lidThickness: 2,
  // The lid is drawn on the rim and then lifted by this much for export. Two
  // parts that meet on a plane export as coincident surfaces, and a slicer that
  // unions or repairs the pair draws lines along the contact and clips the
  // geometry beside it.
  lidClear: 0.2,
  lidSkirt: 7, // how far the lid skirt drops over the box, mm
  gap: 0.25, // lid-to-box clearance per side, mm
  nubDepth: 0.6, // front nub that holds the lid shut (0 removes it), mm
  pinDiameter: 3.1, // hinge pin, mm
  clipWall: 1.6, // arm thickness of the lid's C-clips, mm
  clipWidth: 3.6, // depth of each C-clip along the hinge axis, mm
  hingeSpan: 36, // distance between the outer hinge lugs, mm
  edgeHalves: true, // half diamonds where a staggered row meets the corner post
  segments: 64,
};

const num = (input, key) => {
  const v = Number(input[key]);
  return Number.isFinite(v) ? v : BOX_DEFAULTS[key];
};

const bool = (input, key) => {
  const v = input[key];
  if (v === undefined || v === '') return Boolean(BOX_DEFAULTS[key]);
  return !(v === 'false' || v === '0' || v === false || v === 0);
};

export function boxLayout(input = {}) {
  const p = {};
  for (const k of Object.keys(BOX_DEFAULTS)) {
    if (k === 'edgeHalves') p[k] = bool(input, k);
    else p[k] = k === 'segments' ? Math.round(num(input, k)) : num(input, k);
  }

  const halfW = p.width / 2;
  const halfD = p.depth / 2;
  const innerHalfW = halfW - p.wall;
  const innerHalfD = halfD - p.wall;
  if (!(innerHalfW > 5) || !(innerHalfD > 5)) {
    throw new Error('Box is too small for that wall thickness.');
  }

  const alongWidth = faceLayout(innerHalfW, { ...p, which: 'front' });
  const alongDepth = faceLayout(innerHalfD, { ...p, which: 'side' });

  // The two wall pairs can need different spacing; splitting the difference
  // keeps the diagonal struts off 45 degrees by the same small amount either
  // way, and keeps the rows level all the way round the box.
  const idealPitch = (alongWidth.period + alongDepth.period) / 4;

  const zoneBottom = p.base + p.bottomBand;
  const zoneTop = p.height - p.topBand;
  const zoneHeight = zoneTop - zoneBottom;
  if (!(zoneHeight > p.holeSize)) {
    throw new Error('No room for holes — reduce the bands or raise the box.');
  }
  // Tip to band: the first row's lower tip sits on the base band face and the last
  // row's upper tip on the rim band face, so material is continuous along both and
  // the lattice is welded to them. Centring the stack between the bands instead
  // leaves both joined only where a diagonal happens to cross.
  const gaps = Math.max(0, Math.round((zoneHeight - p.holeSize) / idealPitch));
  const rows = gaps + 1;
  const rowPitch = gaps > 0 ? (zoneHeight - p.holeSize) / gaps : idealPitch;
  const firstRowZ = zoneBottom + p.holeSize / 2;

  const pinR = p.pinDiameter / 2;
  const hingeSpan = Math.max(14, Math.min(p.hingeSpan, p.width - 10));
  const hinge = {
    // Pivot on the lid's own rear edge, so no part of the plate sits behind the
    // axis and the lid swings without dipping into the box.
    y: halfD + p.lidOverhang,
    z: p.height - pinR,
    r: pinR,
    length: hingeSpan + 6, // 1 mm proud of the outer lugs
    lugX: [-hingeSpan / 2, 0, hingeSpan / 2],
    lugHalf: 2,
    lugTop: p.height - 1,
    lugBottom: p.height - 6,
    clipR: pinR + p.clipWall,
    clipBore: pinR + 0.1,
    clipMouth: 2.6,
    clipX: [-hingeSpan / 4, hingeSpan / 4],
  };

  // The nub is a little ramp on the front wall; the lid's skirt has a matching
  // recess, so the skirt's lip rides up the ramp and clicks into it.
  const nub = {
    depth: p.nubDepth,
    width: 8,
    height: 1.6,
    tipFlat: 0.9,
    embed: 0.8, // how far the profile reaches into the wall
    z0: p.height - 5,
    grooveExtra: 0.1,
  };
  nub.grooveDepth = Math.max(0.15, p.nubDepth - p.gap + nub.grooveExtra);

  return {
    ...p,
    halfW, halfD, innerHalfW, innerHalfD,
    alongWidth, alongDepth,
    rows, rowPitch, firstRowZ, zoneBottom, zoneTop,
    hinge, nub,
  };
}

// A box from z0 to z1, centred on the origin in x and y.
const slab = (Manifold, w, d, z0, z1, cx = 0, cy = 0) =>
  Manifold.cube([w, d, z1 - z0], true).translate(cx, cy, (z0 + z1) / 2);

export async function buildBox(input = {}) {
  const M = await init();
  const { Manifold } = M;
  const L = boxLayout(input);
  const H = L.height;

  const body = slab(Manifold, L.width, L.depth, 0, H).subtract(
    slab(Manifold, 2 * L.innerHalfW, 2 * L.innerHalfD, L.base, H + 1),
  );

  // One diamond prism per wall orientation: the front/back pair faces along Y,
  // the side pair along X.
  const allFaces = wallHoles(Manifold, L);

  const band = slab(Manifold, L.width + 2, L.depth + 2, L.zoneBottom, L.zoneTop).subtract(
    slab(
      Manifold,
      2 * (L.innerHalfW - 1), 2 * (L.innerHalfD - 1),
      L.zoneBottom - 1, L.zoneTop + 1,
    ),
  );

  let box = body.subtract(allFaces.intersect(band));

  // Hinge. The pivot sits just outside the back wall, carried by three upright
  // lugs, so nothing of the box is inside the lid's swing except the pin. The
  // wall gets a slot at each clip so the knuckle can tuck in behind it.
  const lugY0 = L.halfD - 1;
  const lugY1 = L.hinge.y + 0.5;
  const lugMidY = (lugY0 + lugY1) / 2;
  for (const x of L.hinge.clipX) {
    box = box.subtract(
      slab(Manifold, L.clipWidth + 2.6, L.wall + 4, L.hinge.lugBottom, H + 1, x, L.halfD),
    );
  }
  const lugs = L.hinge.lugX.map((x) =>
    slab(Manifold, 2 * L.hinge.lugHalf, lugY1 - lugY0, L.hinge.lugBottom, L.hinge.lugTop, x, lugMidY),
  );
  const pin = Manifold.cylinder(L.hinge.length, L.hinge.r, L.hinge.r, 40)
    .rotate(0, 90, 0)
    .translate(-L.hinge.length / 2, L.hinge.y, L.hinge.z);
  box = Manifold.union([box, ...lugs, pin]);

  // Front nub: a ramp rising to the wall, with a flat underside for the lid's
  // recess to catch on.
  if (L.nub.depth > 0) {
    const uOut = L.nub.embed + L.nub.depth;
    const profile = [[0, 0], [uOut, 0], [uOut, L.nub.tipFlat], [0, L.nub.height]];
    const rib = Manifold.extrude([profile], L.nub.width)
      .rotate(90, 0, -90) // profile u -> -Y, v -> +Z, extrusion -> -X
      .translate(L.nub.width / 2, -L.halfD + L.nub.embed, L.nub.z0);
    box = Manifold.union([box, rib]);
  }

  // --- lid -----------------------------------------------------------------
  // The plate is drawn `lidClear` above the rim and the skirt grown to reach it,
  // so the lid rests on its skirt rather than on a plane shared with the box.
  // The clips stay where they are: their bore clears the pin by 0.1 mm, so
  // lifting the whole lid would put them off the pin and jam the hinge.
  const lidHalfW = L.halfW + L.lidOverhang;
  const lidHalfD = L.halfD + L.lidOverhang;

  const clipBlank = () =>
    Manifold.cylinder(L.clipWidth, L.hinge.clipR, L.hinge.clipR, 48, true)
      .rotate(0, 90, 0)
      .subtract(
        Manifold.cylinder(L.clipWidth + 2, L.hinge.clipBore, L.hinge.clipBore, 48, true).rotate(0, 90, 0),
      )
      .subtract(Manifold.cube([L.clipWidth + 2, L.hinge.clipMouth, 12], true).translate(0, 0, -6));

  const clips = L.hinge.clipX.map((x) => clipBlank().translate(x, L.hinge.y, L.hinge.z));

  // One lid, built so its plate sits at `floor`. The shipped lid uses the rim
  // plus the clearance; the fit checks rebuild it with the plate on the rim,
  // which is the pose the design is about.
  const makeLid = (floor) => {
    const plate = slab(Manifold, 2 * lidHalfW, 2 * lidHalfD, floor, floor + L.lidThickness);
    // The skirt runs a little way up into the plate rather than stopping at its
    // underside: two solids that meet on a plane share the outer edge of the
    // join, which the union leaves as a seam the STL audit reads as a
    // non-manifold edge.
    const joinTop = floor + 0.5;
    let skirt = slab(Manifold, 2 * lidHalfW, 2 * lidHalfD, H - L.lidSkirt, joinTop).subtract(
      slab(
        Manifold,
        L.width + 2 * L.gap, L.depth + 2 * L.gap,
        H - L.lidSkirt - 1, joinTop + 1,
      ),
    );
    // The back of the skirt is removed: it is the hinge side, and a wall there
    // would jam against the box as soon as the lid swung.
    skirt = skirt.subtract(
      slab(
        Manifold,
        2 * lidHalfW + 4, lidHalfD + 2 - (L.halfD - 1),
        H - L.lidSkirt - 1, joinTop + 1,
        0, ((L.halfD - 1) + (lidHalfD + 2)) / 2,
      ),
    );
    // Recess behind the nub, so the closed lid does not overlap it but still has
    // to flex the skirt's lip over the ramp to shut.
    if (L.nub.depth > 0) {
      const innerFaceY = -(L.halfD + L.gap);
      const g = L.nub.grooveDepth;
      skirt = skirt.subtract(
        slab(
          Manifold,
          L.nub.width + 0.8, g + 1,
          L.nub.z0 - L.nub.grooveExtra, L.nub.z0 + L.nub.height + L.nub.grooveExtra,
          0, innerFaceY + (1 - g) / 2,
        ),
      );
    }
    return Manifold.union([plate, skirt, ...clips]);
  };

  const lid = makeLid(H + L.lidClear);
  const lidInPlace = L.lidClear > 0 ? makeLid(H) : lid;

  const strutMean = ((L.alongWidth.period - L.holeSize) + (L.alongDepth.period - L.holeSize)) / 2 / Math.SQRT2;

  const lidOut = lid;

  const parts = [
    { id: 'box', manifold: box, mesh: box.getMesh(), volumeMm3: box.volume(), label: 'Box' },
    { id: 'lid', manifold: lidOut, mesh: lidOut.getMesh(), volumeMm3: lidOut.volume(), label: 'Lid' },
  ];
  for (const part of parts) part.grams = (part.volumeMm3 / 1000) * 1.24;

  return {
    layout: L,
    parts,
    lidInPlace,
    stats: {
      diamonds: 2 * countColumns(L.alongWidth, L.rows) + 2 * countColumns(L.alongDepth, L.rows),
      edgeHalves: wallHalfCount(L),
      rows: L.rows,
      columnsWidth: L.alongWidth.columns,
      columnsDepth: L.alongDepth.columns,
      holeSize: L.holeSize,
      strut: strutMean,
      grams: parts.reduce((a, p) => a + p.grams, 0),
      volumeMm3: parts.reduce((a, p) => a + p.volumeMm3, 0),
    },
  };
}

export function boxFilenames(L) {
  const f = (n) => String(Math.round(n * 10) / 10);
  return {
    box: `box-${f(L.width)}x${f(L.depth)}-h${f(L.height)}-hole${f(L.holeSize)}-box.stl`,
    lid: `box-${f(L.width)}x${f(L.depth)}-h${f(L.height)}-hole${f(L.holeSize)}-lid.stl`,
  };
}
