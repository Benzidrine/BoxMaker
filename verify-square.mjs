import { init, toBinarySTL } from './stl.mjs';
import { buildFlush, flushFilenames } from './flush.mjs';

const M = await init();
const { Manifold } = M;

let fails = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};

// Small cubes sit inside tight clearances without touching either face.
const probe = (solid, x, y, z, size = 0.3) =>
  solid.intersect(Manifold.cube(size, true).translate(x, y, z)).volume();
const solidAt = (solid, x, y, z, size = 0.3) => probe(solid, x, y, z, size) > 0;

// The run of open space either side of a point, along one axis. This is how the
// window is measured: a square opening is a real square, not a slot or a taper.
function openRun(solid, at, axis, limit = 30, step = 0.02) {
  const [x, y, z] = at;
  const dir = [axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0];
  let lo = 0;
  let hi = 0;
  for (let d = step; d <= limit; d += step) {
    const p = [x + dir[0] * d, y + dir[1] * d, z + dir[2] * d];
    if (solidAt(solid, ...p, 0.04)) break;
    hi = d;
  }
  for (let d = step; d <= limit; d += step) {
    const p = [x - dir[0] * d, y - dir[1] * d, z - dir[2] * d];
    if (solidAt(solid, ...p, 0.04)) break;
    lo = d;
  }
  return lo + hi;
}

// The run of material either side of a point, along one axis: this is how a
// member's width is measured rather than assumed from the layout.
function solidRun(solid, at, axis, limit = 20, step = 0.02) {
  const [x, y, z] = at;
  const dir = [axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0];
  let lo = 0;
  let hi = 0;
  for (let d = step; d <= limit; d += step) {
    if (!solidAt(solid, x + dir[0] * d, y + dir[1] * d, z + dir[2] * d, 0.04)) break;
    hi = d;
  }
  for (let d = step; d <= limit; d += step) {
    if (!solidAt(solid, x - dir[0] * d, y - dir[1] * d, z - dir[2] * d, 0.04)) break;
    lo = d;
  }
  return lo + hi + 0.04; // the probe is 0.04 across
}

// Percent material along a line on a shared face — the measure that catches a
// lattice joined only at its corners.
function lineCoverage(solid, n, at) {
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const [x, y, z] = at(i / n);
    if (solidAt(solid, x, y, z, 0.12)) hit++;
  }
  return (hit / (n + 1)) * 100;
}

const ext = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

async function verifySquare(params, name) {
  const { parts, layout: L, stats, lidInPlace } = await buildFlush({ ...params, holeStyle: 'square' });
  const box = parts.find((p) => p.id === 'box');
  const lid = { ...parts.find((p) => p.id === 'lid'), manifold: lidInPlace };
  const S = L.square;
  const H = L.height;
  console.log(`\n${name}: ${L.width} x ${L.depth} x ${L.height} mm, `
    + `${stats.diamonds} openings (${S.width.n} x ${S.vertical.n} front, `
    + `${S.depth.n} x ${S.vertical.n} side), ${S.hole.toFixed(2)} mm, `
    + `${stats.grams.toFixed(1)} g`);

  const be = ext(box.manifold.boundingBox());
  check(`box is ${L.width} x ${L.depth} x ${H} mm`,
    Math.abs(be[0] - L.width) < 0.01 && Math.abs(be[1] - L.depth) < 0.01
    && Math.abs(be[2] - H) < 0.01,
    be.map((n) => n.toFixed(1)).join(' x '));
  check('both parts are closed solids', box.volumeMm3 > 0 && lid.volumeMm3 > 0);

  // --- the grid on the walls ------------------------------------------------
  const x0 = -L.innerHalfW + S.width.member + S.hole / 2;
  const y0 = -L.innerHalfD + S.depth.member + S.hole / 2;
  const z0 = L.zoneBottom + S.vertical.member + S.hole / 2;
  const cell = (i, r) => ({
    x: x0 + i * S.width.pitch,
    y: y0 + r * S.depth.pitch,
    z: z0 + r * S.vertical.pitch,
  });

  let open = 0;
  let wanted = 0;
  let widest = 0;
  let tightest = Infinity;
  for (let r = 0; r < S.vertical.n; r++) {
    for (let i = 0; i < S.width.n; i++) {
      const c = cell(i, r);
      wanted++;
      // Both wall pairs at once: a window that only goes through one is a pocket.
      const front = !solidAt(box.manifold, c.x, L.halfD - L.wall / 2, c.z, 0.2);
      const back = !solidAt(box.manifold, -c.x, -(L.halfD - L.wall / 2), c.z, 0.2);
      const side = !solidAt(box.manifold, L.halfW - L.wall / 2, c.y, c.z, 0.2);
      const farSide = !solidAt(box.manifold, -(L.halfW - L.wall / 2), -c.y, c.z, 0.2);
      if (front && back && side && farSide) open++;
      if (r === 0 && i === 0) {
        // Measured through the middle of the wall, so the through-hole is seen as
        // the square it is rather than as the mouth where it meets the faces.
        widest = openRun(box.manifold, [c.x, L.halfD - L.wall / 2, c.z], 'x');
        tightest = openRun(box.manifold, [c.x, L.halfD - L.wall / 2, c.z], 'z');
      }
    }
  }
  check('every window goes through both wall pairs', open === wanted, `${open}/${wanted}`);
  check('a window is the square it was laid out as',
    Math.abs(widest - S.hole) < 0.3 && Math.abs(tightest - S.hole) < 0.3,
    `${widest.toFixed(2)} x ${tightest.toFixed(2)} mm against ${S.hole.toFixed(2)} laid out`);

  // --- members and frame ----------------------------------------------------
  const midZ = z0 + Math.floor(S.vertical.n / 2) * S.vertical.pitch;
  let uprights = 0;
  let uprightsWanted = 0;
  for (let i = 0; i <= S.width.n; i++) {
    // Every member, including the two that stand against the frame.
    const x = x0 - S.hole / 2 - S.width.member / 2 + i * S.width.pitch;
    uprightsWanted++;
    if (solidAt(box.manifold, x, L.halfD - L.wall / 2, midZ, 0.2)) uprights++;
  }
  check('every upright is solid, including the two against the frame',
    uprights === uprightsWanted, `${uprights}/${uprightsWanted}`);

  let rails = 0;
  let railsWanted = 0;
  for (let r = 0; r <= S.vertical.n; r++) {
    const z = z0 - S.hole / 2 - S.vertical.member / 2 + r * S.vertical.pitch;
    railsWanted++;
    if (solidAt(box.manifold, x0, L.halfD - L.wall / 2, z, 0.2)) rails++;
  }
  check('every rail is solid, top and bottom included',
    rails === railsWanted, `${rails}/${railsWanted}`);

  // Uprights and rails are separate dials, so their built widths are measured
  // rather than read off the layout — that is what says the two can be split.
  const yMid = L.halfD - L.wall / 2;
  const uprightW = solidRun(box.manifold, [x0 + S.width.pitch / 2, yMid, midZ], 'x');
  const railW = solidRun(box.manifold, [x0, yMid, z0 + S.vertical.pitch / 2], 'z');
  check('uprights measure the width the layout asked for',
    Math.abs(uprightW - S.width.member) < 0.2,
    `${uprightW.toFixed(2)} mm against ${S.width.member.toFixed(2)}`);
  check('rails measure the height the layout asked for',
    Math.abs(railW - S.vertical.member) < 0.2,
    `${railW.toFixed(2)} mm against ${S.vertical.member.toFixed(2)}`);

  // The end members are the corner posts. If they were skipped the lattice would
  // still be joined along the rails, so this is worth its own check.
  check('the corner posts are the grid\'s own end members',
    solidAt(box.manifold, L.innerHalfW - S.width.member / 2, L.halfD - L.wall / 2, midZ, 0.2)
    && solidAt(box.manifold, -(L.innerHalfW - S.width.member / 2), L.halfD - L.wall / 2, midZ, 0.2),
    `${S.width.member.toFixed(2)} mm wide`);

  // --- the joints -----------------------------------------------------------
  // A square grid meets the base and the rim through a full-width rail, so both
  // boundary lines should be all material. A lattice hanging off its posts — the
  // fault this pattern is meant not to have — would read near zero here.
  const innerW = L.innerHalfW - 0.3;
  const innerD = L.innerHalfD - 0.3;
  const baseLine = lineCoverage(box.manifold, 240,
    (t) => [-innerW + 2 * innerW * t, L.halfD - L.wall / 2, L.zoneBottom + 0.25]);
  const rimLine = lineCoverage(box.manifold, 240,
    (t) => [L.halfW - L.wall / 2, -innerD + 2 * innerD * t, L.zoneTop - 0.25]);
  check('the base line is joined the whole way across',
    baseLine > 95, `${baseLine.toFixed(0)}% material`);
  check('the rim line is joined the whole way across',
    rimLine > 95, `${rimLine.toFixed(0)}% material`);
  check('the base and rim stay solid outside the grid',
    solidAt(box.manifold, 0, L.halfD - L.wall / 2, L.zoneBottom - 0.6, 0.3)
    && solidAt(box.manifold, 0, L.halfD - L.wall / 2, L.zoneTop + 0.6, 0.3));

  // --- the panels -----------------------------------------------------------
  for (const [which, panel, zPlane, target] of [
    ['base', L.panel.base, L.base / 2, box],
    ['lid', L.panel.lid, H + L.lidThickness / 2, lid],
  ]) {
    const span = panel.square;
    if (!span || !span.usable) {
      check(`${which} windows cut through`, false, 'panel declined the grid');
      continue;
    }
    const px0 = -panel.halfX + span.sx + S.hole / 2;
    const py0 = -panel.halfY + span.sy + S.hole / 2;
    let holes = 0;
    let wantedHoles = 0;
    for (let r = 0; r < span.m; r++) {
      for (let c = 0; c < span.n; c++) {
        wantedHoles++;
        const x = px0 + c * span.pitchX;
        const y = py0 + r * span.pitchY;
        if (!solidAt(target.manifold, x, y, zPlane, 0.2)) holes++;
      }
    }
    check(`${which} windows cut through`, holes === wantedHoles, `${holes}/${wantedHoles}`);
    // The border is what the wall or the plug ring stands on, so it has to be
    // solid outside the grid as well as between the windows. Probe the middle of
    // the strip between the grid and the part's edge — offsetting from the grid
    // can land outside the part when the end member is wide, and the two axes
    // have their own borders on a rectangular box.
    const borderX = L.halfW - panel.halfX;
    const borderY = L.halfD - panel.halfY;
    check(`${which} keeps a solid border`,
      solidAt(target.manifold, (panel.halfX + L.halfW) / 2, 0, zPlane, 0.2)
      && solidAt(target.manifold, 0, -(panel.halfY + L.halfD) / 2, zPlane, 0.2),
      `${borderX.toFixed(2)} x ${borderY.toFixed(2)} mm outside the grid`);
    check(`${which} members are solid`,
      solidAt(target.manifold, px0 + S.hole / 2 + span.sx / 2, py0, zPlane, 0.2));
  }

  // --- the finger dip -------------------------------------------------------
  // The dip drops whole bays of windows, so its flanks should be vertical and its
  // floor flat, and neither should cut a window or leave an upright standing over
  // the opening. A sloped flank through this grid does both, which is what made
  // the hexagonal dip read as damage.
  if (L.notch) {
    const N = L.notch;
    const yFace = -(L.halfD - L.wall / 2);
    // A vertical flank means the dip is the same width at the floor as at the rim.
    // Measuring the open span at three heights is the test: a sloped flank widens
    // as it rises, which is what the hexagonal dip did here.
    const spanAt = (z) => openRun(box.manifold, [0, yFace, z], 'x', N.halfWidth + 12);
    const low = spanAt(N.floorZ + 1.5);
    const high = spanAt(N.floorZ + N.depth - 0.5);
    check('the dip flanks are vertical, not sloped',
      Math.abs(low - 2 * N.halfWidth) < 0.4 && Math.abs(high - low) < 0.4,
      `${low.toFixed(2)} mm across at the floor, ${high.toFixed(2)} at the rim, `
      + `against ${(2 * N.halfWidth).toFixed(2)} laid out`);
    check('the dip floor is a straight line on a rail',
      solidAt(box.manifold, 0, yFace, N.floorZ - 0.3, 0.2)
      && !solidAt(box.manifold, 0, yFace, N.floorZ + 0.3, 0.2)
      && !solidAt(box.manifold, N.halfWidth - 2, yFace, N.floorZ + 0.3, 0.2));
    // The cutter has to run off the top of the part. Ending it on the rim leaves
    // its top face coplanar with the part's, and that skin survives as a line of
    // material right across the opening — probed on the rim plane with a cube thin
    // enough to tell a skin from the rim itself.
    check('the dip is open at the rim, with no skin across it',
      !solidAt(box.manifold, 0, yFace, L.height, 0.02)
      && !solidAt(box.manifold, N.halfWidth - 2, yFace, L.height, 0.02)
      && !solidAt(box.manifold, -(N.halfWidth - 2), yFace, L.height, 0.02),
      'probed on the rim plane itself');
    // Every window the dip covers has to be whole: if one were half cut there
    // would be material where its mouth should be.
    let covered = 0;
    let coveredWanted = 0;
    for (let c = 0; c < S.width.n; c++) {
      const x = x0 + c * S.width.pitch;
      if (Math.abs(x) >= N.halfWidth) continue;
      coveredWanted++;
      if (!solidAt(box.manifold, x, yFace, N.floorZ + S.hole / 2, 0.2)) covered++;
    }
    check('the dip takes whole windows and nothing but windows',
      coveredWanted === N.bays && covered === coveredWanted,
      `${covered}/${coveredWanted} whole, ${N.bays} bays wide`);
    // Nothing hanging: the flank bisects an upright, so the outer half of it must
    // run from the dip's floor to the rim. (The inner half is what the dip took.)
    const keptHalf = N.halfWidth + S.width.member / 4;
    check('no upright is left hanging over the dip',
      solidAt(box.manifold, keptHalf, yFace, N.floorZ + 4, 0.2)
      && solidAt(box.manifold, -keptHalf, yFace, N.floorZ + 4, 0.2)
      && solidAt(box.manifold, keptHalf, yFace, L.height - 1, 0.2),
      `the ${(S.width.member / 2).toFixed(2)} mm kept halves run floor to rim`);
  }

  // --- lid fit --------------------------------------------------------------
  // The nubs are meant to load the plug, so drop them for the clearance test and
  // check the interference separately — otherwise the closed lid reads as 6.5 mm3
  // of overlap by design.
  const clean = await buildFlush({ ...params, holeStyle: 'square', nubProud: 0 });
  const cleanLid = clean.parts.find((p) => p.id === 'lid');
  const cleanOverlap = box.manifold.intersect(cleanLid.manifold).volume();
  check('lid with no nubs sits clear of the box', Math.abs(cleanOverlap) < 0.01,
    `${Math.abs(cleanOverlap).toFixed(3)} mm3 overlap`);
  if (L.nubProud > 0) {
    const overlap = box.manifold.intersect(lid.manifold).volume();
    check('nubs load the plug without jamming', overlap > 0.5 && overlap < 40,
      `${overlap.toFixed(1)} mm3 interference`);
    const nubZ = L.nubZ0 + L.nubHeight / 2;
    check('nub stands out past the plug face',
      probe(lid.manifold, L.plug.outerHalfW + L.nubProud / 2, 0, nubZ, 0.2) > 0);
    // The dipped face is the release side, so its nub is deliberately left with
    // nothing to bear on; the other three have to land on wall, not a window.
    const bearing = (x, y) => probe(box.manifold, x, y, nubZ, 0.3) > 0;
    check('nubs bear on solid wall, not a window',
      bearing(L.halfW, 0) && bearing(-L.halfW, 0) && bearing(0, L.halfD),
      'three faces, the dipped one excepted');
  }

  const overWall = L.halfD - L.wall / 2;
  const lidOut = parts.find((p) => p.id === 'lid').manifold;
  check('exported lid sits clear of the rim plane',
    probe(lidOut, 0, overWall, H + L.lidClear / 2, 0.1) === 0
    && probe(lidOut, 0, overWall, H + L.lidClear + 0.3, 0.1) > 0,
    `${L.lidClear} mm above the rim`);

  // Probe the plug's clearance below the nubs, which stand proud by design.
  const gapProbe = L.innerHalfW - L.lidGap / 2;
  const zClear = L.nubProud > 0
    ? Math.max(H - L.plugDepth + 0.8, L.nubZ0 - 0.8)
    : H - 1;
  check('plug clears the bore on all sides',
    probe(lid.manifold, gapProbe, 0, zClear, 0.1) === 0
    && probe(box.manifold, gapProbe, 0, zClear, 0.1) === 0
    && probe(lid.manifold, 0, L.innerHalfD - L.lidGap / 2, zClear, 0.1) === 0);

  if (L.plugChamfer > 0) {
    const zPlug = H - L.plugDepth / 2;
    const oW = L.plug.outerHalfW;
    const oD = L.plug.outerHalfD;
    // A 45 degree chamfer of leg c removes the triangle within c of the corner, so
    // the probe sits a fraction of c in rather than a fixed distance.
    const inset = L.plugChamfer * 0.3;
    check('plug corners are chamfered back',
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([sx, sy]) =>
        probe(lid.manifold, sx * (oW - inset), sy * (oD - inset), zPlug, 0.1) === 0),
      `${L.plugChamfer.toFixed(1)} mm off each of the four`);
    check('plug keeps its flats',
      probe(lid.manifold, oW - 0.5, 0, zPlug, 0.3) > 0
      && probe(lid.manifold, 0, oD - 0.5, zPlug, 0.3) > 0);
  }

  // --- STL round trip -------------------------------------------------------
  const names = flushFilenames(L);
  for (const part of [box, lid]) {
    const stl = toBinarySTL(part.mesh, names[part.id]);
    const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
    const tris = dv.getUint32(80, true);
    let signed = 0;
    for (let t = 0; t < tris; t++) {
      const o = 84 + t * 50 + 12;
      const p = [0, 1, 2].map((k) => [
        dv.getFloat32(o + k * 12, true),
        dv.getFloat32(o + k * 12 + 4, true),
        dv.getFloat32(o + k * 12 + 8, true),
      ]);
      signed += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1])
        + p[0][1] * (p[1][2] * p[2][0] - p[1][0] * p[2][2])
        + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6;
    }
    check(`${part.id} STL is well formed`,
      tris === (stl.length - 84) / 50 && Math.abs(signed - part.volumeMm3) < 1 && signed > 0,
      `${tris} tris, ${(signed / 1000).toFixed(2)} cm3`);
  }
}

await verifySquare({}, 'square 80');
await verifySquare({ width: 100, depth: 60, height: 50 }, 'rectangular 100 x 60');
await verifySquare({ width: 70, depth: 70, height: 80, holeSize: 10, strut: 2.5 }, 'tall, 10 mm windows');
await verifySquare({ width: 60, depth: 60, height: 45, holeSize: 12, strut: 2 }, 'wide windows, 12 mm bridge');

// The two member dials are independent: widen the rails only, and the uprights
// should stay near their own number instead of following it.
{
  const { layout: L, parts } = await buildFlush({
    holeSize: 8, strutV: 2, strutH: 5, holeStyle: 'square',
  });
  const solid = parts.find((p) => p.id === 'box').manifold;
  const S = L.square;
  const yMid = L.halfD - L.wall / 2;
  const x0 = -L.innerHalfW + S.width.member + S.hole / 2;
  const z0 = L.zoneBottom + S.vertical.member + S.hole / 2;
  const midRow = z0 + Math.floor(S.vertical.n / 2) * S.vertical.pitch;
  const up = solidRun(solid, [x0 + S.width.pitch / 2, yMid, midRow], 'x');
  const rail = solidRun(solid, [x0, yMid, z0 + S.vertical.pitch / 2], 'z');
  console.log(`\nsplit members (uprights 2, rails 5): ${S.width.n} x ${S.vertical.n}, `
    + `${S.hole.toFixed(2)} mm window, ${up.toFixed(2)} upright, ${rail.toFixed(2)} rail`);
  check('a widened rail leaves the uprights alone',
    up < rail - 1.5, `${up.toFixed(2)} upright against ${rail.toFixed(2)} rail`);
  // Both dials are floors, not exact sizes: the opening absorbs what the count
  // leaves over, so a member comes out at its number or wider.
  check('each dial is honoured as a floor',
    up >= 2 - 0.1 && rail >= 5 - 0.1,
    'asked for 2 and 5, neither came out thinner');
}

console.log(`\n${fails === 0 ? 'all checks passed' : `${fails} check(s) failed`}`);
process.exit(fails ? 1 : 0);
