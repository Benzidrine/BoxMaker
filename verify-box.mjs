import { init, toBinarySTL } from './stl.mjs';
import { buildBox, boxFilenames } from './box.mjs';
import { halfDiamondRows } from './lattice.mjs';

const M = await init();
const { Manifold } = M;

let fails = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};

// Material inside a probe cube at a world position (mm3). Small cubes are
// needed to sit inside tight clearances without touching either face.
const probe = (solid, x, y, z, size = 0.6) =>
  solid.intersect(Manifold.cube(size, true).translate(x, y, z)).volume();

const ext = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

async function verifyBox(params, name) {
  const { parts, layout: L, stats, lidInPlace } = await buildBox(params);
  const box = parts.find((p) => p.id === 'box');
  // The exported lid is lifted clear of the rim so the two files share no
  // surface; the fit and swing checks want it seated, as it is drawn.
  const lid = { ...parts.find((p) => p.id === 'lid'), manifold: lidInPlace };
  const H = L.height;
  console.log(`\n${name}: ${L.width} x ${L.depth} x ${L.height} mm, `
    + `${stats.diamonds} diamonds (${L.rows} rows; ${L.alongWidth.columns} front, `
    + `${L.alongDepth.columns} side), ${stats.grams.toFixed(1)} g`);

  const be = ext(box.manifold.boundingBox());
  const le = ext(lid.manifold.boundingBox());
  check(`box is ${L.width} wide by ${L.height} tall`,
    Math.abs(be[0] - L.width) < 0.01 && Math.abs(be[2] - H) < 0.01
    && be[1] > L.depth && be[1] < L.depth + 5,
    `${be.map((n) => n.toFixed(1)).join(' x ')}`);
  check('lid is the box size plus its overhang',
    Math.abs(le[0] - (L.width + 2 * L.lidOverhang)) < 0.01
    && le[1] >= L.depth + 2 * L.lidOverhang && le[1] < L.depth + 9,
    `${le.map((n) => n.toFixed(1)).join(' x ')}`);
  check('both parts are closed solids', box.volumeMm3 > 0 && lid.volumeMm3 > 0);

  // --- lattice on both wall pairs ------------------------------------------
  let open = 0;
  let expected = 0;
  let solid = 0;
  for (let r = 0; r < L.rows; r++) {
    const z = L.firstRowZ + r * L.rowPitch;
    for (const x of L.alongWidth.offsets(r)) {
      expected++;
      if (probe(box.manifold, x, L.halfD, z) === 0 && probe(box.manifold, -x, -L.halfD, z) === 0) open++;
      if (probe(box.manifold, x + L.alongWidth.period / 2, L.halfD, z) > 0) solid++;
    }
    for (const y of L.alongDepth.offsets(r)) {
      expected++;
      if (probe(box.manifold, L.halfW, y, z) === 0 && probe(box.manifold, -L.halfW, -y, z) === 0) open++;
    }
  }
  check('diamonds punched through all four walls', open === expected, `${open}/${expected}`);
  check('struts between diamonds are solid', solid > 0, `${solid} front struts`);

  if (L.edgeHalves) {
    const inset = Math.min(2, L.holeSize / 4);
    let halvesOpen = 0;
    let halvesWanted = 0;
    let postsSolid = 0;
    let postsWanted = 0;
    for (const { row } of halfDiamondRows(L.alongWidth, L.rows)) {
      const z = L.firstRowZ + row * L.rowPitch;
      for (const s of [1, -1]) {
        halvesWanted++;
        if (probe(box.manifold, s * (L.alongWidth.zoneHalf - inset), L.halfD, z, 0.4) === 0) halvesOpen++;
        postsWanted++;
        if (probe(box.manifold, s * (L.alongWidth.zoneHalf + 1), L.halfD, z, 0.4) > 0) postsSolid++;
      }
    }
    for (const { row } of halfDiamondRows(L.alongDepth, L.rows)) {
      const z = L.firstRowZ + row * L.rowPitch;
      for (const s of [1, -1]) {
        halvesWanted++;
        if (probe(box.manifold, L.halfW, s * (L.alongDepth.zoneHalf - inset), z, 0.4) === 0) halvesOpen++;
        postsWanted++;
        if (probe(box.manifold, L.halfW, s * (L.alongDepth.zoneHalf + 1), z, 0.4) > 0) postsSolid++;
      }
    }
    check('half diamonds close the staggered rows',
      halvesWanted > 0 && halvesOpen === halvesWanted, `${halvesOpen}/${halvesWanted}`);
    check('corner posts stay solid beside the halves',
      postsSolid === postsWanted, `${postsSolid}/${postsWanted}`);

    // Each band carries half diamonds, so the mouths are what occupies most of the
    // band line and the *members between them* are the material. A floor of 20% is
    // the test that those members exist: at 0% the halves have merged into one slot
    // and the band is joined to the lattice only at the corner posts.
    const innerW = L.alongWidth.zoneHalf - 0.3;
    const innerD = L.alongDepth.zoneHalf - 0.3;
    const lineSolid = (n, at) => {
      let solid = 0;
      for (let i = 0; i <= n; i++) {
        const [x, y, z] = at(i / n);
        if (probe(box.manifold, x, y, z, 0.12) > 0) solid++;
      }
      return solid / (n + 1);
    };
    const rimFront = lineSolid(240, (t) => [-innerW + 2 * innerW * t, L.halfD, L.zoneTop - 0.2]);
    const baseFront = lineSolid(240, (t) => [-innerW + 2 * innerW * t, L.halfD, L.zoneBottom + 0.2]);
    const rimSide = lineSolid(240, (t) => [L.halfW, -innerD + 2 * innerD * t, L.zoneTop - 0.2]);
    const baseSide = lineSolid(240, (t) => [L.halfW, -innerD + 2 * innerD * t, L.zoneBottom + 0.2]);
    const worst = Math.min(rimFront, baseFront, rimSide, baseSide);
    check('members between the half diamonds reach both bands',
      worst > 0.2, `${(worst * 100).toFixed(0)}% material along the band lines`);
    let bandsSolid = 0;
    for (const zBand of [L.zoneBottom - 1, L.zoneTop + 1]) {
      if (probe(box.manifold, 0, L.halfD, zBand, 0.4) > 0) bandsSolid++;
    }
    check('bands stay solid outside the lattice', bandsSolid === 2);
  }

  const midZ = L.firstRowZ + Math.floor(L.rows / 2) * L.rowPitch;
  check('corner posts are solid',
    probe(box.manifold, L.halfW - 1, L.halfD - 1, midZ, 0.3) > 0
    && probe(box.manifold, -(L.halfW - 1), L.halfD - 1, midZ, 0.3) > 0);
  check('lattice stops short of the corners',
    probe(box.manifold, L.alongWidth.zoneHalf + 1, L.halfD - 1, midZ, 0.3) > 0
    && probe(box.manifold, L.halfW - 1, L.alongDepth.zoneHalf + 1, midZ, 0.3) > 0);
  check('base is solid, interior hollow',
    probe(box.manifold, 0, 0, 1) > 0
    && probe(box.manifold, 0, 0, L.base + 1) === 0
    && probe(box.manifold, L.innerHalfW - 2, 0, 40) === 0);

  // --- lid fit --------------------------------------------------------------
  // Rotate the lid about the pin axis (parallel to X), as it would swing open.
  const pivot = (deg) =>
    lid.manifold
      .translate(0, -L.hinge.y, -L.hinge.z)
      .rotate(-deg, 0, 0)
      .translate(0, L.hinge.y, L.hinge.z);

  // The lid rests on the rim, so the two solids touch on a plane, which a
  // boolean kernel reports as a zero-thickness sheet — compare magnitudes.
  const closed = box.manifold.intersect(lid.manifold);
  check('closed lid does not overlap the box', Math.abs(closed.volume()) < 0.01,
    `${Math.abs(closed.volume()).toFixed(3)} mm3 overlap`);
  // Coincident faces are what break a slicer that loads both files, so the
  // exported lid has to sit clear of the rim over the wall band — while the
  // skirt still reaches down over the wall, which is what locates it.
  const lidOut = parts.find((p) => p.id === 'lid').manifold;
  const overWall = L.halfD - L.wall / 2;
  check('exported lid sits clear of the rim plane',
    probe(lidOut, 0, overWall, H + L.lidClear / 2, 0.1) === 0
    && probe(lidOut, 0, overWall, H + L.lidClear + 0.3, 0.1) > 0,
    `${L.lidClear} mm above the rim, skirt still down to ${(H - L.lidSkirt).toFixed(1)}`);
  for (const deg of [15, 45, 90, 120]) {
    const v = box.manifold.intersect(pivot(deg)).volume();
    check(`lid swings ${deg} deg without fouling`, Math.abs(v) < 0.01, `${v.toFixed(4)} mm3 overlap`);
  }
  check('lid skirt clears the box wall',
    probe(lid.manifold, L.halfW + L.gap / 2, 0, H - 3, 0.1) === 0
    && probe(box.manifold, L.halfW + L.gap / 2, 0, H - 3, 0.1) === 0);

  // --- nub and its recess ---------------------------------------------------
  const ribY = -(L.halfD + 0.35);
  check('front nub stands proud of the wall', probe(box.manifold, 0, ribY, L.nub.z0 + 0.4, 0.3) > 0);
  check('nothing below the nub', probe(box.manifold, 0, ribY, L.nub.z0 - 1.5, 0.3) === 0);
  check('nub is only at the front centre',
    probe(box.manifold, L.nub.width, -(L.halfD + 0.35), L.nub.z0 + 0.4, 0.3) === 0);
  check('lid has a recess for the nub',
    probe(lid.manifold, 0, -(L.halfD + L.gap + 0.2), L.nub.z0 + 0.6, 0.2) === 0);
  check('lid skirt lip stays below the recess',
    probe(lid.manifold, 0, -(L.halfD + L.gap + 0.2), L.nub.z0 - 1.2, 0.2) > 0);

  // --- clip grip ------------------------------------------------------------
  const ringR = (L.hinge.clipBore + L.hinge.clipR) / 2;
  const samples = 36;
  let covered = 0;
  let mouthHit = null;
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const hit = probe(lid.manifold, L.hinge.clipX[0],
      L.hinge.y + ringR * Math.cos(a), L.hinge.z + ringR * Math.sin(a), 0.3) > 0;
    if (hit) covered++;
    if (i === samples * 0.75) mouthHit = hit; // straight down
  }
  check('clips wrap more than 240 deg of the pin', (covered / samples) * 360 > 240,
    `${((covered / samples) * 360).toFixed(0)} deg`);
  check('clip mouth faces down and is open', mouthHit === false);

  // --- STL round trip -------------------------------------------------------
  const names = boxFilenames(L);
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

await verifyBox({}, 'square 80');
await verifyBox({ width: 95, depth: 60, height: 55 }, 'rectangular 95 x 60');
await verifyBox({ width: 70, depth: 110, height: 80, holeSize: 12, strut: 2.5 }, 'rectangular 70 x 110');

console.log(`\n${fails === 0 ? 'all checks passed' : `${fails} check(s) failed`}`);
process.exit(fails ? 1 : 0);
