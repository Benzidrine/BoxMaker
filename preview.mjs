// Headless software render of the generated mesh, so a parameter change can be
// eyeballed without opening the browser page. Writes out/preview.png.
//
//   node preview.mjs                     cup, iso + top
//   node preview.mjs --front             cup, straight on
//   node preview.mjs --box               box with the lid swung open, plus the lid
//   node preview.mjs --edge              edge box, lattice run to the frame
import zlib from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { build as buildCup } from './cup.mjs';
import { buildBox } from './box.mjs';
import { buildFlush } from './flush.mjs';
import { buildVase } from './vase.mjs';

const W = 1500;
const H = 760;
const closeup = process.argv.includes('--closeup');
const front = process.argv.includes('--front');
const isBox = process.argv.includes('--box');
const isFlush = process.argv.includes('--flush');
const isEdge = process.argv.includes('--edge');
const isSquare = process.argv.includes('--square');
const isPlug = process.argv.includes('--plug');
const isLidTop = process.argv.includes('--lidtop');
const isVase = process.argv.includes('--vase');
// The box on its own: that is the file the slicer gets, and the cap's plate
// sitting on the rim is invisible from a render that shows both.
const boxOnly = process.argv.includes('--boxonly');
// The cap from underneath: the tongue, the groove round it and the skirt.
const capUnder = process.argv.includes('--capunder');
const outPath = (process.argv.find((a) => a.startsWith('--out=')) || '').slice(6) || 'out/preview.png';

const overrides = {};
for (const arg of process.argv.slice(2)) {
  const m = arg.match(/^--(width|depth|height|holeSize|strut|lidSkirt|nubDepth|cornerPost|lidBorder|plugThickness|toothPitch|toothDepth|foldRadius|cornerRadius|bead|capGap|capSkirt|capTongue|tongueGap|tongueWall|capLift)=(.+)$/);
  if (m && Number.isFinite(Number(m[2]))) overrides[m[1]] = Number(m[2]);
}
if (process.argv.includes('--anchor')) overrides.panelAnchor = true;
// The base's pattern shows through the lid's holes in any top-down view, which
// reads as a doubled lattice; switch it off to judge one panel on its own.
if (process.argv.includes('--nobase')) overrides.basePattern = false;

const parts = [];
let height = 100;
let layoutDepth = 80;
// How far the vase cap is laid out from the box, so the render can frame both.
let capShift = 0;

if (isBox) {
  const { parts: built, layout: L } = await buildBox(overrides);
  height = L.height;
  layoutDepth = L.depth;
  const openLid = (deg) => (p) => {
    const a = (-deg * Math.PI) / 180;
    const dy = p[1] - L.hinge.y;
    const dz = p[2] - L.hinge.z;
    return [p[0], L.hinge.y + dy * Math.cos(a) - dz * Math.sin(a), L.hinge.z + dy * Math.sin(a) + dz * Math.cos(a)];
  };
  const flipUp = (p) => [p[0], -p[1], 200 - p[2]];
  parts.push({ mesh: built.find((p) => p.id === 'box').mesh, xf: (p) => p, tag: 'main' });
  parts.push({ mesh: built.find((p) => p.id === 'lid').mesh, xf: openLid(65), tag: 'main' });
  parts.push({ mesh: built.find((p) => p.id === 'lid').mesh, xf: flipUp, shift: [0, 150, 0], tag: 'lid' });
} else if (isVase) {
  const { parts: built, layout: L } = await buildVase(overrides);
  height = L.height;
  layoutDepth = L.depth;
  capShift = L.capShiftY;
  parts.push({
    mesh: built.find((p) => p.id === 'box').mesh,
    xf: (p) => p,
    tag: 'main',
  });
  // The cap is delivered laid out beside the box, which is how it prints; the
  // fit itself is checked by verify-vase.mjs, not by eye.
  if (!boxOnly) {
    parts.push({
      mesh: built.find((p) => p.id === 'lid').mesh,
      xf: (p) => p,
      shift: capUnder ? [0, -L.capShiftY, 0] : [0, 0, 0],
      tag: capUnder ? 'lid' : 'main',
    });
  }
} else if (isFlush || isEdge || isSquare) {
  const build = isSquare
    ? { ...overrides, holeStyle: 'square' }
    : (isEdge ? { ...overrides, edgePattern: true } : overrides);
  const { parts: built, layout: L } = await buildFlush(build);
  height = L.height;
  layoutDepth = L.depth;
  const flipUp = (p) => [p[0], -p[1], 210 - p[2]];
  parts.push({ mesh: built.find((p) => p.id === 'box').mesh, xf: (p) => p, tag: 'main' });
  parts.push({ mesh: built.find((p) => p.id === 'lid').mesh, xf: (p) => p, shift: [0, 0, 24], tag: 'main' });
  parts.push({ mesh: built.find((p) => p.id === 'lid').mesh, xf: flipUp, shift: [0, 150, 0], tag: 'lid' });
} else {
  const { mesh, layout: L } = await buildCup();
  height = L.height;
  parts.push({ mesh, xf: (p) => p, tag: 'main' });
}

const rgb = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++) {
  rgb[i * 3] = 246; rgb[i * 3 + 1] = 247; rgb[i * 3 + 2] = 249;
}
const depth = new Float32Array(W * H).fill(0); // stores 1/z, larger = nearer

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

// Bake each part's transform once, and its own copy of the triangle indices.
function prepare(part) {
  const { vertProperties, numProp, triVerts } = part.mesh;
  const n = vertProperties.length / numProp;
  const pts = new Float64Array(n * 3);
  const shift = part.shift || [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const p = part.xf([vertProperties[i * numProp], vertProperties[i * numProp + 1], vertProperties[i * numProp + 2]]);
    pts[i * 3] = p[0] + shift[0];
    pts[i * 3 + 1] = p[1] + shift[1];
    pts[i * 3 + 2] = p[2] + shift[2];
  }
  return { pts, tris: triVerts, tag: part.tag || 'main' };
}

const prepared = parts.map(prepare);

function renderView({ vp, eye, up, fov = 32, center = 0.46, target, tags = ['main'] }) {
  const [vx, vy, vw, vh] = vp;
  const look = target || [0, 0, height * center];
  const f = norm(sub(look, eye));
  const r = norm(cross(f, up));
  const u = cross(r, f);
  const focal = vh / 2 / Math.tan((fov * Math.PI) / 180 / 2);
  const light = norm([-0.35, -0.75, 0.55]);
  const base = [0.42, 0.60, 0.64];

  for (const { pts, tris, tag } of prepared) {
    if (!tags.includes(tag)) continue;
    const pt = (i) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
    for (let t = 0; t < tris.length / 3; t++) {
      const A = pt(tris[t * 3]);
      const B = pt(tris[t * 3 + 1]);
      const C = pt(tris[t * 3 + 2]);
      const N = norm(cross(sub(B, A), sub(C, A)));
      if (dot(N, sub(eye, A)) <= 0) continue;

      const sc = [A, B, C].map((P) => {
        const d = sub(P, eye);
        const z = dot(d, f);
        return { x: vx + vw / 2 + (dot(d, r) / z) * focal, y: vy + vh / 2 - (dot(d, u) / z) * focal, w: 1 / z };
      });
      if (sc.some((p) => p.w <= 0)) continue;

      let [p0, p1, p2] = sc;
      let area = (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y);
      if (area === 0) continue;
      if (area < 0) { [p1, p2] = [p2, p1]; area = -area; }

      const lam = Math.max(0, dot(N, light));
      const shade = 0.34 + 0.66 * lam;
      const cr = Math.min(255, base[0] * shade * 255);
      const cg = Math.min(255, base[1] * shade * 255);
      const cb = Math.min(255, base[2] * shade * 255);

      const minX = Math.max(vx, Math.floor(Math.min(p0.x, p1.x, p2.x)));
      const maxX = Math.min(vx + vw - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
      const minY = Math.max(vy, Math.floor(Math.min(p0.y, p1.y, p2.y)));
      const maxY = Math.min(vy + vh - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((p1.x - px) * (p2.y - py) - (p2.x - px) * (p1.y - py)) / area;
          const w1 = ((p2.x - px) * (p0.y - py) - (p0.x - px) * (p2.y - py)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const inv = w0 * p0.w + w1 * p1.w + w2 * p2.w;
          const idx = y * W + x;
          if (inv <= depth[idx]) continue;
          depth[idx] = inv;
          rgb[idx * 3] = cr; rgb[idx * 3 + 1] = cg; rgb[idx * 3 + 2] = cb;
        }
      }
    }
  }
}

if (isBox && front) {
  const cz = height * 0.55;
  renderView({
    vp: [0, 0, W, H],
    eye: [0, -(layoutDepth / 2 + 250), cz],
    up: [0, 0, 1],
    target: [0, 0, cz],
    fov: 20,
  });
} else if ((isFlush || isEdge) && front) {
  // Straight on at the dip side, close enough to read the rim.
  const cz = height * 0.72;
  renderView({
    vp: [0, 0, W, H],
    eye: [0, -(layoutDepth / 2 + 120), cz],
    up: [0, 0, 1],
    target: [0, 0, cz],
    fov: 26,
  });
} else if (isBox) {
  renderView({ vp: [0, 0, 760, H], eye: [230, -265, 210], up: [0, 0, 1], target: [0, 10, 42], fov: 40 });
  renderView({ vp: [740, 0, 760, H], eye: [0, -300, 250], up: [0, 0, 1], target: [0, 140, 100], fov: 40, tags: ['lid'] });
} else if (isVase) {
  if (boxOnly) {
    // Whole plan, then one corner straight down — the wall's turn is where a
    // slicer repair would show up.
    renderView({ vp: [0, 0, 780, H], eye: [0, 0, 420], up: [0, 1, 0], target: [0, 0, 30], fov: 24 });
    renderView({ vp: [760, 0, 740, H], eye: [30, 30, 300], up: [0, 1, 0], target: [30, 30, 30], fov: 7 });
  } else if (capUnder) {
    // Low and slightly up at the cap: the underside is one flat normal, so a
    // straight-up camera gets no shading to separate the tongue from the plate.
    renderView({ vp: [0, 0, W, H], eye: [0, -230, 22], up: [0, 0, 1], target: [0, 0, height - 3], fov: 22, tags: ['lid'] });
  } else {
    // Iso and plan, framed on the print layout: the box with its cap laid out
    // beside it, both the way the files are delivered.
    const midY = capShift / 2;
    renderView({ vp: [0, 0, 780, H], eye: [230, -170, 165], up: [0, 0, 1], target: [0, midY - 5, height * 0.45], fov: 38 });
    // The camera has to stand well back: the cap sits 50 mm nearer the lens than
    // the floor, so a tight frame clips it.
    renderView({ vp: [760, 0, 740, H], eye: [0, midY, 620], up: [0, 1, 0], target: [0, midY, 20], fov: 24 });
  }
} else if (isFlush || isEdge) {
  if (isPlug) {
    // One plug corner with the box behind it, for judging the chamfer against
    // the bore's own square inner corner.
    renderView({ vp: [0, 0, W, H], eye: [116, -130, 102], up: [0, 0, 1], target: [31, -31, 79], fov: 14 });
  } else if (isLidTop) {
    // Straight down on the raised lid, so the panel pattern and its border can
    // be judged square on.
    renderView({ vp: [0, 0, W, H], eye: [0, 0, 460], up: [0, 1, 0], target: [0, 0, height + 24], fov: 24 });
  } else {
    // Box with the lid lifted off, then the lid flipped the way it prints.
    renderView({ vp: [0, 0, 760, H], eye: [160, -235, 155], up: [0, 0, 1], target: [0, 0, 44], fov: 38 });
    renderView({ vp: [740, 0, 760, H], eye: [170, 40, 240], up: [0, 0, 1], target: [0, 150, 150], fov: 30, tags: ['lid'] });
  }
} else if (front) {
  renderView({ vp: [0, 0, W, H], eye: [0, -420, 50], up: [0, 0, 1], fov: 27, center: 0.5 });
} else if (closeup) {
  renderView({ vp: [0, 0, W, H], eye: [66, -88, 78], up: [0, 0, 1], fov: 13, center: 0.5 });
} else {
  renderView({ vp: [0, 0, W / 2, H], eye: [165, -215, 165], up: [0, 0, 1] });
  renderView({ vp: [W / 2, 0, W / 2, H], eye: [0, -6, 470], up: [0, 1, 0] });
}

// --- minimal PNG encoder ---------------------------------------------------
const table = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  table[n] = c;
}
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 3 + 1)] = 0;
  rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;
ihdr[9] = 2;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync('out', { recursive: true });
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${W}x${H}, ${Math.round(png.length / 1024)} kB)`);
