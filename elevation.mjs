import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const file = process.argv.slice(2).find((a) => !a.startsWith('--'))
  || 'edge-anchor-80x80-h60-hole11-box.stl';
const side = process.argv.includes('--side');
// The finger dip lives on the -Y wall, so the near-wall pick has to be able to
// look at the low side of the axis as well as the high one.
const back = process.argv.includes('--back');
const buf = readFileSync(file);
const tris = buf.readUInt32LE(80);
const tri = [];
for (let t = 0; t < tris; t++) {
  const o = 84 + t * 50 + 12;
  const p = [];
  for (let v = 0; v < 3; v++) {
    p.push([buf.readFloatLE(o + v * 12), buf.readFloatLE(o + v * 12 + 4), buf.readFloatLE(o + v * 12 + 8)]);
  }
  tri.push(p);
}

// Looking at the +Y wall, or at the +X wall. Horizontal axis is the one that
// runs across the wall's face; the third axis is only used to pick the wall.
const horiz = side ? 1 : 0;
const across = side ? 0 : 1;
const all = tri.flat();
const minX = Math.min(...all.map((p) => p[horiz]));
const maxX = Math.max(...all.map((p) => p[horiz]));
const minZ = Math.min(...all.map((p) => p[2]));
const maxZ = Math.max(...all.map((p) => p[2]));
// The near wall only: the outermost 1 mm of the wall that faces us.
const outerAt = back
  ? Math.min(...all.map((p) => p[across]))
  : Math.max(...all.map((p) => p[across]));
const yNear = back ? outerAt + 1.0 : outerAt - 1.0;
const nearWall = (v) => (back ? v[across] < yNear : v[across] > yNear);

const S = Number((process.argv.find((a) => a.startsWith('--scale=')) || '').slice(8)) || 8;
const pad = 20;
// --zoom=x0,x1,z0,z1 in millimetres: draw just that window, magnified.
const zoomArg = process.argv.find((a) => a.startsWith('--zoom='));
const zoom = zoomArg ? zoomArg.slice(7).split(',').map(Number) : null;
const viewMinX = zoom ? zoom[0] : minX;
const viewMaxX = zoom ? zoom[1] : maxX;
const viewMinZ = zoom ? zoom[2] : minZ;
const viewMaxZ = zoom ? zoom[3] : maxZ;
const minXv = viewMinX;
const minZv = viewMinZ;
const W = Math.round((viewMaxX - minXv) * S) + pad * 2;
const H = Math.round((viewMaxZ - minZv) * S) + pad * 2;
const px = new Uint8Array(W * H); // 0 = background, 1 = wall

const inside = (ax, az, bx, bz, cx, cz) => {
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-12) return false;
  const a = ((bz - cz) * (pad + (ax - minX) * S) + (cx - bx) * (pad + (az - minZ) * S)) / d;
  return a > -0.001 && a < 1.001;
};

const toPx = (x, z) => [pad + (x - minXv) * S, pad + (z - minZv) * S];
let drawn = 0;
for (const p of tri) {
  if (!p.every(nearWall)) continue;
  drawn++;
  const [ax, az] = toPx(p[0][horiz], p[0][2]);
  const [bx, bz] = toPx(p[1][horiz], p[1][2]);
  const [cx, cz] = toPx(p[2][horiz], p[2][2]);
  const denom = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(denom) < 1e-9) continue;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
  const z0 = Math.max(0, Math.floor(Math.min(az, bz, cz)));
  const z1 = Math.min(H - 1, Math.ceil(Math.max(az, bz, cz)));
  for (let y = z0; y <= z1; y++) {
    for (let x = x0; x <= x1; x++) {
      const sx = x + 0.5;
      const sz = y + 0.5;
      const w1 = ((bz - cz) * (sx - cx) + (cx - bx) * (sz - cz)) / denom;
      const w2 = ((cz - az) * (sx - cx) + (ax - cx) * (sz - cz)) / denom;
      const w3 = 1 - w1 - w2;
      // A quarter-pixel of slack keeps a 1.6 mm strut from dropping out.
      const e = -0.0015;
      if (w1 >= e && w2 >= e && w3 >= e) px[y * W + x] = 1;
    }
  }
}
console.log(`${drawn} triangles in the near wall, ${W}x${H} px`);

// 1-bit PNG, grey on white
const raw = Buffer.alloc((W + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W + 1)] = 0;
  for (let x = 0; x < W; x++) raw[y * (W + 1) + 1 + x] = px[y * W + x] ? 90 : 250;
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
const crc = (b) => {
  let c = -1;
  for (const byte of b) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync('out/wall-elevation.png', png);
console.log('wrote out/wall-elevation.png');
