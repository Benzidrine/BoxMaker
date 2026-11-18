// Checks for the vase-mode box: the wall is one bead, the floor is closed, the
// folds are rounded, and the cap indexes on the teeth without touching.
import { init, openEdges } from './stl.mjs';
import { buildVase, vaseFilenames } from './vase.mjs';

const M = await init();
const { Manifold } = M;

let fails = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const f2 = (n) => n.toFixed(2);
const f1 = (n) => n.toFixed(1);

const probe = (solid, x, y, z, size = 0.3) =>
  solid.intersect(Manifold.cube(size, true).translate(x, y, z)).volume();

const ext = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

// Radius of the circle through three plan points — the fold's radius, read back
// off the polygon rather than trusted from the layout.
function circumradius(A, B, C) {
  const ab = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const bc = Math.hypot(C[0] - B[0], C[1] - B[1]);
  const ca = Math.hypot(A[0] - C[0], A[1] - C[1]);
  const area = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2;
  if (area < 1e-9) return Infinity;
  return (ab * bc * ca) / (4 * area);
}

function peakOf(points, pick) {
  let i = 0;
  for (let j = 1; j < points.length; j++) if (pick(points[j]) > pick(points[i])) i = j;
  return { i, p: points[i] };
}

async function verifyVase(params, name) {
  const { parts, layout: L, plans, stats, capInPlace } = await buildVase(params);
  const box = parts.find((q) => q.id === 'box');
  // The fit is measured with the cap where it seats, not where it exports.
  const cap = { ...parts.find((q) => q.id === 'lid'), manifold: capInPlace };
  const H = L.height;
  const names = vaseFilenames(L);
  console.log(`\n${name}: ${f2(L.width)} x ${f2(L.depth)} x ${f2(H)} mm, `
    + `${L.teeth} teeth at ${f2(L.pitch)} mm, folds ${f2(L.foldAngle)} deg, `
    + `${stats.grams.toFixed(1)} g (${box.grams.toFixed(1)} + ${cap.grams.toFixed(1)})`);

  const be = ext(box.manifold.boundingBox());
  const ce = ext(cap.manifold.boundingBox());
  check('box is the requested size across the teeth',
    Math.abs(be[0] - L.width) < 0.02 && Math.abs(be[1] - L.depth) < 0.02
    && Math.abs(be[2] - H) < 0.02,
    `${be.map(f2).join(' x ')}`);
  check('cap is the same footprint plus its clearance and bead',
    Math.abs(ce[0] - (L.width + 2 * (L.capGap + L.bead))) < 0.05
    && Math.abs(ce[1] - (L.depth + 2 * (L.capGap + L.bead))) < 0.05,
    `${ce.map(f2).join(' x ')}`);

  const holes = { box: openEdges(box.mesh), cap: openEdges(cap.mesh) };
  check('both parts are watertight',
    !holes.box.open && !holes.box.over && !holes.cap.open && !holes.cap.over,
    `box ${holes.box.open}/${holes.box.over}, cap ${holes.cap.open}/${holes.cap.over}`);

  // Floor.
  check('the floor is solid',
    probe(box.manifold, 0, 0, L.floor / 2) > 0.01,
    `z ${f2(L.floor / 2)}`);
  check('the cavity starts at the floor',
    probe(box.manifold, 0, 0, L.floor + 1) === 0 && probe(box.manifold, 0, 0, H - 1) === 0,
    `z ${f2(L.floor + 1)} and ${f2(H - 1)}`);

  // The wall: one bead, measured across a tooth peak on all four sides. The
  // normal points out of the box, so the wall's mid-thickness is a half bead
  // *in* from the peak.
  const peaks = [
    { p: peakOf(plans.outer, (q) => q[0]), nx: 1, ny: 0 },
    { p: peakOf(plans.outer, (q) => -q[0]), nx: -1, ny: 0 },
    { p: peakOf(plans.outer, (q) => q[1]), nx: 0, ny: 1 },
    { p: peakOf(plans.outer, (q) => -q[1]), nx: 0, ny: -1 },
  ];
  const thicknesses = [];
  for (const { p, nx, ny } of peaks) {
    const x = p.p[0];
    const y = p.p[1];
    const z = L.floor + (H - L.floor) / 2;
    const mid = probe(box.manifold, x - (nx * L.bead) / 2, y - (ny * L.bead) / 2, z);
    const outside = probe(box.manifold, x + nx * 0.2, y + ny * 0.2, z);
    const inside = probe(box.manifold, x - nx * (L.bead + 0.25), y - ny * (L.bead + 0.25), z);
    const ok = mid > 0.01 && outside < 0.002 && inside < 0.002;
    if (!ok) {
      check('the wall is one bead across a peak', false,
        `at ${f2(x)}, ${f2(y)}: mid ${mid.toFixed(4)} out ${outside.toFixed(4)} in ${inside.toFixed(4)}`);
    }
    thicknesses.push(ok);
  }
  check('the wall is one bead across all four peaks',
    thicknesses.every(Boolean), `${thicknesses.length} peaks at ${f2(L.bead)} mm`);

  // The folds have to be rounded, or the bead is asked for a turn it cannot make.
  const fold = circumradius(
    plans.outer[(peaks[0].p.i - 1 + plans.outer.length) % plans.outer.length],
    plans.outer[peaks[0].p.i],
    plans.outer[(peaks[0].p.i + 1) % plans.outer.length],
  );
  check('the folds are rounded, not sharp',
    Math.abs(fold - L.foldRadius) < Math.max(0.35, L.foldRadius * 0.3),
    `r ${f2(fold)} mm asked ${f2(L.foldRadius)}`);

  // The cap must not share a surface with the box. Two solids that meet on a
  // plane export as coincident faces, and a slicer that unions or repairs the
  // pair draws lines along the contact and clips the geometry beside it — which
  // is what made the first pair unusable when both files were loaded together.
  const plateZ = cap.manifold.boundingBox().max[2] - L.capTop;
  check('the cap plate never shares the rim plane',
    L.capLift > 0.05 && plateZ - H >= L.capLift - 1e-6,
    `plate underside z ${f2(plateZ)}, rim z ${f2(H)}, clear by ${f2(plateZ - H)} mm`);

  // What ships is separated. The cap is delivered beside the box, because the
  // tongue presses into the wall by design and two interpenetrating files make a
  // slicer merge, clip and complain.
  const capOut = parts.find((q) => q.id === 'lid').manifold;
  const shipped = box.manifold.intersect(capOut).volume();
  check('the exported parts do not overlap',
    Math.abs(shipped) < 0.01,
    `${shipped.toFixed(3)} mm3 of overlap, cap laid ${f2(L.capShiftY)} mm aside`);

  // A slicer merging the two files is the end-to-end test. Note that a merged
  // pair is not "one piece" to decompose(): a cap that presses all the way round
  // seals the box, and the sealed void is its own surface shell. What matters is
  // that the union is watertight and that its volume is the two parts less the
  // press, which is only true if they really interlock.
  const overlap = box.manifold.intersect(cap.manifold);
  const merged = box.manifold.add(cap.manifold);
  const mergedHoles = openEdges(merged.getMesh());
  const expected = box.manifold.volume() + cap.manifold.volume() - overlap.volume();
  check('the two parts merge into one watertight solid',
    !mergedHoles.open && !mergedHoles.over && Math.abs(merged.volume() - expected) < 1,
    `${mergedHoles.open} open edges, ${merged.volume().toFixed(1)} mm3 against `
    + `${expected.toFixed(1)}, ${overlap.volume().toFixed(1)} mm3 of press`);

  // Distance from a point on a face, along a normal, to where a solid starts.
  // The probe is a 0.05 mm cube walking in 0.01 mm steps, so its own half-width
  // comes back off the first hit.
  const CUBE = 0.05;
  const HALF = CUBE / 2;
  const span = (solid, x, y, nx, ny, z, to) => {
    const hits = [];
    for (let d = 0; d <= to; d += 0.01) {
      if (probe(solid, x + nx * d, y + ny * d, z, CUBE) > 1e-5) hits.push(d);
    }
    return hits;
  };
  const gapAt = (x, y, nx, ny, z) => {
    for (let d = 0.01; d < L.capGap + L.bead; d += 0.01) {
      if (probe(cap.manifold, x + nx * d, y + ny * d, z, CUBE) > 1e-5) return d + HALF;
    }
    return NaN;
  };

  // z just under the rim: inside both the skirt and the inserted tongue.
  const vz = H - 2;
  const gaps = peaks.map(({ p, nx, ny }) => gapAt(p.p[0], p.p[1], nx, ny, vz));
  const gapOk = gaps.every((g) => Number.isFinite(g) && Math.abs(g - L.capGap) < 0.05);
  check('the skirt clears the wall by the flank gap at every peak', gapOk,
    gaps.map((g) => (Number.isFinite(g) ? f2(g) : 'not found')).join(' / '));

  // The same gap measured at a *valley* is the other half of the indexing: the
  // cap's valley runs over the box's valley, so the skirt is a uniform fit all
  // the way round rather than bearing on the teeth alone.
  const rightSide = plans.outer.filter(([x, y]) => x > 0 && Math.abs(y) < L.meanHalfD - L.cornerR);
  const valley = rightSide.reduce((a, b) => (b[0] < a[0] ? b : a));
  const valleyGap = gapAt(valley[0], valley[1], 1, 0, vz);
  check('the gap holds in the valleys too, so the teeth index',
    Number.isFinite(valleyGap) && Math.abs(valleyGap - L.capGap) < 0.05,
    Number.isFinite(valleyGap) ? `${f2(valleyGap)} mm at x ${f2(valley[0])}` : 'not found');

  // The tongue goes down inside the bore, so everything about it is measured
  // from the wall's *inner* face: a half bead in from the peak.
  if (L.capTongue > 0.5) {
    const tongueOk = [];
    const detail = [];
    for (const { p, nx, ny } of peaks) {
      const z = H - L.capTongue / 2;
      const inx = p.p[0] - nx * L.bead;
      const iny = p.p[1] - ny * L.bead;
      if (L.tongueGap < 0) {
        // The press: the overlap is solid just inside the wall's inner face and
        // gone past the depth of the interference.
        const band = span(overlap, inx, iny, nx, ny, z, 1);
        const depth = band.length ? Math.max(...band) + HALF : 0;
        const past = probe(overlap, inx + nx * (-L.tongueGap + 0.25),
          iny + ny * (-L.tongueGap + 0.25), z, CUBE) < 1e-5;
        const engaged = probe(overlap, inx + nx * (-L.tongueGap / 2),
          iny + ny * (-L.tongueGap / 2), z, CUBE) > 1e-5;
        tongueOk.push(engaged && Math.abs(depth + L.tongueGap) < 0.06 && past);
        detail.push(f2(depth));
      } else {
        // A clearance: the tongue starts exactly the gap inside the bore face.
        const hits = span(cap.manifold, inx, iny, -nx, -ny, z, L.tongueGap + 1);
        const first = hits.length ? Math.min(...hits) + HALF : NaN;
        tongueOk.push(Number.isFinite(first) && Math.abs(first - L.tongueGap) < 0.06);
        detail.push(Number.isFinite(first) ? f2(first) : 'not found');
      }
    }
    check(`the tongue ${L.tongueGap < 0 ? 'presses into' : 'clears'} the bore by `
      + `${f2(Math.abs(L.tongueGap))} mm at every peak`,
    tongueOk.every(Boolean), detail.join(' / '));

    // It has to bite along its whole length, not only at one height.
    const p0 = peaks[0];
    const inx = p0.p.p[0] - p0.nx * L.bead;
    const iny = p0.p.p[1] - p0.ny * L.bead;
    const along = [-0.4, -0.5, -0.7, -0.9].map((f) => H + L.capTongue * f);
    const bites = along.map((z) => probe(overlap, inx + p0.nx * (-L.tongueGap / 2),
      iny + p0.ny * (-L.tongueGap / 2), z, CUBE) > 1e-5);
    check('the tongue bites over its whole length',
      bites.every(Boolean) && H - L.capTongue < H - L.capLift,
      `${f1(L.capTongue)} mm deep, ` + bites.map((b) => (b ? 'grip' : 'miss')).join(' '));
  }

  // The skirt is a bead thick and open on the inside, and the plate is solid
  // over the cavity.
  const near = gaps[0];
  const sx = peaks[0].p.p[0] + peaks[0].nx * (near + L.bead / 2);
  const sy = peaks[0].p.p[1] + peaks[0].ny * (near + L.bead / 2);
  const skirtMid = probe(cap.manifold, sx, sy, vz, CUBE);
  const skirtOut = probe(cap.manifold, sx + peaks[0].nx * (L.bead / 2 + 0.05),
    sy + peaks[0].ny * (L.bead / 2 + 0.05), vz, CUBE);
  const skirtIn = probe(cap.manifold, peaks[0].p.p[0] + peaks[0].nx * (near - 0.08),
    peaks[0].p.p[1] + peaks[0].ny * (near - 0.08), vz, CUBE);
  check('the cap skirt is one bead thick',
    skirtMid > 1e-4 && skirtOut < 1e-5 && skirtIn < 1e-5,
    `${f2(L.bead)} mm at ${f2(sx)}, ${f2(sy)} (mid ${skirtMid.toFixed(5)} out ${skirtOut.toFixed(5)} in ${skirtIn.toFixed(5)})`);
  check('the cap plate closes the cavity',
    probe(cap.manifold, 0, 0, H + L.capTop / 2) > 0.01
    && probe(cap.manifold, 0, 0, H - L.capSkirt / 2) === 0,
    `plate z ${f2(H + L.capTop / 2)}`);

  console.log(`  ${'      '}${names.box} / ${names.lid}`);
  return { L, stats, box, cap };
}

await verifyVase({}, 'default');
await verifyVase({ toothDepth: 2, toothPitch: 9 }, 'shallow and tight');
await verifyVase({ toothDepth: 7, toothPitch: 16, foldRadius: 2 }, 'deep and open');
await verifyVase({ width: 120, depth: 55, height: 40, cornerRadius: 5 }, 'long and low');
await verifyVase({ bead: 0.8, toothPitch: 10, capGap: 0.4 }, 'fat bead');

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
