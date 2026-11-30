import { init, build, toBinarySTL } from './cup.mjs';

const { Manifold } = await init();
const { manifold: cup, layout: L, stats } = await build();

let fails = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};

// Material inside a 0.6 mm probe cube at this cylindrical position (mm3).
const probe = (r, thetaDeg, z) => {
  const t = (thetaDeg * Math.PI) / 180;
  const box = Manifold.cube(0.6, true).translate(r * Math.cos(t), r * Math.sin(t), z);
  return cup.intersect(box).volume();
};

// Rows alternate: even rows put a hole at 0 degrees, odd rows at half a period.
const angleOf = (row, u) => ((u / L.Rm) * 180) / Math.PI;
const holeAngle = (row) => angleOf(row, row % 2 ? L.period / 2 : 0);
const strutAngle = (row) => angleOf(row, row % 2 ? 0 : L.period / 2);

const bb = cup.boundingBox();
const ext = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
check('outer diameter is 80 mm', Math.abs(ext[0] - 80) < 0.01 && Math.abs(ext[1] - 80) < 0.01, `${ext[0].toFixed(2)} x ${ext[1].toFixed(2)}`);
check('height is 100 mm', Math.abs(bb.min[2]) < 0.001 && Math.abs(ext[2] - 100) < 0.01, `z ${bb.min[2].toFixed(2)}..${bb.max[2].toFixed(2)}`);
check('mesh is a closed solid', stats.volumeMm3 > 0);

const midWall = L.Rm;
const bandZ = L.base + L.bottomBand / 2;

check('every diamond is open at its centre', L.rowZ.every((z, r) => probe(midWall, holeAngle(r), z) === 0), `${L.rows} rows`);
check('diamonds cut right through the wall', L.rowZ.every((z, r) => probe(L.Ri + 0.6, holeAngle(r), z) === 0 && probe(L.Ro - 0.6, holeAngle(r), z) === 0));
check('every strut between diamonds is solid', L.rowZ.every((z, r) => probe(midWall, strutAngle(r), z) > 0));
check('wall is 2 mm: solid between Ri and Ro', probe(L.Ri + 0.5, 0, bandZ) > 0 && probe(L.Ro - 0.5, 0, bandZ) > 0);
check('wall is 2 mm: clear just inside and outside', probe(L.Ri - 1, 0, bandZ) === 0 && probe(L.Ro + 1, 0, bandZ) === 0);
check('inside of cup is hollow', probe(0, 0, 50) === 0 && probe(L.Ri - 3, 123, 50) === 0);
check('base is solid 2 mm', probe(0, 0, 1) > 0 && probe(L.Ri + 1, 45, 1) > 0 && probe(0, 0, 2.5) === 0);
check('bottom band is unperforated', probe(midWall, holeAngle(0), L.base + L.bottomBand - 0.5) > 0);
check('rim band is unperforated', probe(midWall, holeAngle(0), L.height - L.topBand + 0.5) > 0);
check('top row clears the rim', L.rowZ[L.rows - 1] + L.hole / 2 <= L.zoneTop, `${(L.rowZ[L.rows - 1] + L.hole / 2).toFixed(1)} <= ${L.zoneTop}`);
check('holes stay above the bottom band', L.rowZ[0] - L.hole / 2 >= L.zoneBottom - 0.01, `${(L.rowZ[0] - L.hole / 2).toFixed(1)} >= ${L.zoneBottom}`);

// Full sweep of every opening and every strut in the lattice.
let openHoles = 0;
let solidStruts = 0;
let expected = 0;
for (let r = 0; r < L.rows; r++) {
  const offset = r % 2 ? L.period / 2 : 0;
  for (let c = 0; c < L.columns; c++) {
    expected++;
    const at = angleOf(r, c * L.period + offset);
    if (probe(midWall, at, L.rowZ[r]) === 0) openHoles++;
    const between = angleOf(r, c * L.period + offset + L.period / 2);
    if (probe(midWall, between, L.rowZ[r]) > 0) solidStruts++;
  }
}
check(`all ${expected} diamonds punched through`, openHoles === expected, `${openHoles}/${expected}`);
check(`all ${expected} struts intact`, solidStruts === expected, `${solidStruts}/${expected}`);

// Round-trip through the binary STL writer: the file must hold every triangle
// and enclose the same volume the CSG solid reports.
const stl = toBinarySTL(cup.getMesh(), 'verify');
const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
const facets = dv.getUint32(80, true);
check('STL declares its triangle count', facets === (stl.length - 84) / 50, `${facets} tris, ${stl.length} bytes`);
let signed = 0;
for (let t = 0; t < facets; t++) {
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
check('STL volume matches the solid', Math.abs(signed - stats.volumeMm3) < 1, `${(signed / 1000).toFixed(2)} vs ${(stats.volumeMm3 / 1000).toFixed(2)} cm3`);
check('STL faces point outwards', signed > 0);

console.log(`\n${fails === 0 ? 'all checks passed' : `${fails} check(s) failed`}`);
process.exit(fails ? 1 : 0);
