export { init, toBinarySTL } from './stl.mjs';
import { init } from './stl.mjs';

export const DEFAULTS = {
  outerDiameter: 80, // mm
  wall: 2, // side wall thickness, mm
  base: 2, // base thickness, mm
  height: 100, // overall height, mm
  holeSize: 10, // diamond long diagonal, mm
  strut: 3, // material width between diamonds, mm
  bottomBand: 6, // solid band above the base, mm
  topBand: 3, // solid band at the rim, mm
  segments: 256, // cylinder facets
};

function num(input, key) {
  const v = Number(input[key]);
  return Number.isFinite(v) ? v : DEFAULTS[key];
}

/**
 * Turns the requested hole diagonal into a seamless lattice: the diamond count
 * around the circumference is rounded to a whole number, so the pattern always
 * closes on itself, and the actual hole size absorbs the difference.
 */
export function layout(input = {}) {
  const p = {
    outerDiameter: num(input, 'outerDiameter'),
    wall: num(input, 'wall'),
    base: num(input, 'base'),
    height: num(input, 'height'),
    holeSize: num(input, 'holeSize'),
    strut: num(input, 'strut'),
    bottomBand: num(input, 'bottomBand'),
    topBand: num(input, 'topBand'),
    segments: Math.round(num(input, 'segments')),
  };

  const Ro = p.outerDiameter / 2;
  const Ri = Ro - p.wall;
  const Rm = Ro - p.wall / 2;
  if (!(Ro > 2)) throw new Error('Outer diameter must be greater than 4 mm.');
  if (!(Ri > 0.4)) throw new Error('Wall thickness must be less than the radius.');
  if (!(p.height > p.base + p.wall)) throw new Error('Height is too short for a base.');

  const circumference = 2 * Math.PI * Rm;
  const targetPeriod = p.holeSize + p.strut * Math.SQRT2;
  const columns = Math.max(4, Math.round(circumference / targetPeriod));
  const period = circumference / columns; // arc length between hole centres
  const hole = period - p.strut * Math.SQRT2; // actual diamond diagonal
  if (!(hole > 1.5)) throw new Error('Holes are too tight — reduce the strut width or hole size.');

  const zoneBottom = p.base + p.bottomBand;
  const zoneTop = p.height - p.topBand;
  const zoneHeight = zoneTop - zoneBottom;
  if (!(zoneHeight > hole)) throw new Error('No room for holes — reduce the bands or add height.');

  // Row pitch of half a period staggers the rows so the struts run as
  // continuous diagonals of uniform width.
  const rowPitch = period / 2;
  const rows = Math.max(1, Math.floor((zoneHeight - hole) / rowPitch) + 1);
  const stack = (rows - 1) * rowPitch + hole;
  const firstRowZ = zoneBottom + hole / 2 + (zoneHeight - stack) / 2;

  const rowZ = [];
  for (let r = 0; r < rows; r++) rowZ.push(firstRowZ + r * rowPitch);

  return {
    ...p,
    Ro,
    Ri,
    Rm,
    circumference,
    period,
    columns,
    hole,
    rows,
    rowPitch,
    rowZ,
    zoneBottom,
    zoneTop,
    holeCount: rows * columns,
  };
}

export async function build(input = {}) {
  const M = await init();
  const L = layout(input);
  const { Manifold } = M;
  const seg = L.segments;

  const outer = Manifold.cylinder(L.height, L.Ro, L.Ro, seg);
  const inner = Manifold.cylinder(L.height - L.base + 2, L.Ri, L.Ri, seg).translate(0, 0, L.base);
  const body = outer.subtract(inner);

  // One diamond prism, reused for every hole: a cube turned 45 degrees about
  // the radial axis, so its tangential/vertical section is a diamond.
  const side = L.hole / Math.SQRT2;
  const prism = Manifold.cube([L.wall + 8, side, side], true).rotate(45, 0, 0);

  const cutters = [];
  for (let r = 0; r < L.rows; r++) {
    const offset = r % 2 ? L.period / 2 : 0;
    for (let c = 0; c < L.columns; c++) {
      const theta = ((c * L.period + offset) / L.Rm) * (180 / Math.PI);
      cutters.push(prism.translate(L.Rm, 0, L.rowZ[r]).rotate(0, 0, theta));
    }
  }

  // Clip the hole field to the banded zone so openings end flush against the
  // solid base band and the rim instead of breaking into them.
  const zH = L.zoneTop - L.zoneBottom;
  const ringOuter = Manifold.cylinder(zH, L.Ro + 2, L.Ro + 2, seg).translate(0, 0, L.zoneBottom);
  const ringInner = Manifold.cylinder(zH + 2, L.Ri - 2, L.Ri - 2, seg).translate(0, 0, L.zoneBottom - 1);
  const zone = ringOuter.subtract(ringInner);
  const holes = Manifold.union(cutters).intersect(zone);

  const cup = body.subtract(holes);
  const mesh = cup.getMesh();
  const volume = cup.volume();
  // The same cup with the diamonds left in, for a like-for-like material saving.
  const unperforated =
    Math.PI * L.Ro * L.Ro * L.base +
    Math.PI * (L.Ro * L.Ro - L.Ri * L.Ri) * (L.height - L.base);

  return {
    manifold: cup,
    mesh,
    layout: L,
    stats: {
      triangles: mesh.triVerts.length / 3,
      volumeMm3: volume,
      holeCount: L.holeCount,
      holeSize: L.hole,
      period: L.period,
      columns: L.columns,
      rows: L.rows,
      grams: (volume / 1000) * 1.24,
      unperforatedMm3: unperforated,
      savedPct: (1 - volume / unperforated) * 100,
    },
  };
}

export function stlFilename(L) {
  const f = (n) => String(Math.round(n * 10) / 10);
  return `cupholder-od${f(L.outerDiameter)}-h${f(L.height)}-hole${f(L.hole)}.stl`;
}
