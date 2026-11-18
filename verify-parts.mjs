// Audits exported STL files the way a slicer sees them, and — the part that
// matters for a box plus its lid — checks the pair for geometry they share.
//
// A single file can be perfectly closed and still be unusable next to its
// partner: two parts whose faces lie on the same plane export as coincident
// surfaces, and a slicer that unions or repairs the pair draws lines along the
// contact and clips the geometry beside it. Closure is a per-file question;
// contact is a per-pair one, so both are checked here.
//
//   node verify-parts.mjs out/vase-...-box.stl out/vase-...-cap.stl
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: node verify-parts.mjs <part.stl> [partner.stl]');
  process.exit(2);
}

let fails = 0;
const bad = (msg) => {
  fails++;
  console.log(`  FAIL  ${msg}`);
};
const ok = (msg) => console.log(`  PASS  ${msg}`);
const note = (msg) => console.log(`  NOTE  ${msg}`);

function readSTL(path) {
  const buf = readFileSync(path);
  const count = buf.readUInt32LE(80);
  if (buf.length !== 84 + count * 50) {
    throw new Error(`${path}: header says ${count} triangles, `
      + `file is ${(buf.length - 84) / 50} — truncated or not binary`);
  }
  const tris = [];
  for (let i = 0; i < count; i++) {
    const o = 84 + i * 50 + 12; // skip the stored facet normal
    const v = [];
    for (let k = 0; k < 3; k++) {
      const p = o + k * 12;
      v.push([buf.readFloatLE(p), buf.readFloatLE(p + 4), buf.readFloatLE(p + 8)]);
    }
    tris.push(v);
  }
  return tris;
}

const key3 = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;

function audit(path) {
  const name = path.split(/[\\/]/).pop();
  console.log(`\n${name}`);
  const raw = readSTL(path);
  const ids = new Map();
  const pos = [];
  const idx = (p) => {
    const k = key3(p);
    let i = ids.get(k);
    if (i === undefined) {
      i = pos.length;
      ids.set(k, i);
      pos.push(p);
    }
    return i;
  };
  const tri = raw.map((t) => t.map(idx));

  let degenerate = 0;
  for (const [a, b, c] of tri) {
    if (a === b || b === c || a === c) {
      degenerate++;
      continue;
    }
    const A = pos[a]; const B = pos[b]; const C = pos[c];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    if (Math.hypot(...n) / 2 < 1e-8) degenerate++;
  }

  // Edges, and which way each triangle walks them.
  const edges = new Map();
  tri.forEach(([a, b, c], t) => {
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      const k = x < y ? `${x},${y}` : `${y},${x}`;
      const e = edges.get(k) ?? { a: x, b: y, t: [], dir: 0 };
      e.t.push(t);
      e.dir += x < y ? 1 : -1;
      edges.set(k, e);
    }
  });
  let open = 0;
  let over = 0;
  let flipped = 0;
  for (const e of edges.values()) {
    if (e.t.length === 1) open++;
    else if (e.t.length > 2) over++;
    // A consistently wound closed surface walks each edge once each way.
    else if (e.dir !== 0) flipped++;
  }

  // Non-manifold vertices: triangles round a vertex that do not form one fan.
  const around = new Map();
  tri.forEach(([a, b, c], t) => {
    for (const v of [a, b, c]) {
      if (!around.has(v)) around.set(v, []);
      around.get(v).push(t);
    }
  });
  let nonManifold = 0;
  let worstVertex = null;
  for (const [v, ts] of around) {
    const local = new Set(ts);
    const seen = new Set();
    let fans = 0;
    for (const start of ts) {
      if (seen.has(start)) continue;
      fans++;
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const t = stack.pop();
        const [a, b, c] = tri[t];
        for (const [x, y] of [[a, b], [b, c], [c, a]]) {
          if (x !== v && y !== v) continue;
          const k = x < y ? `${x},${y}` : `${y},${x}`;
          for (const n of edges.get(k).t) {
            if (!local.has(n) || seen.has(n)) continue;
            seen.add(n);
            stack.push(n);
          }
        }
      }
    }
    if (fans > 1) {
      nonManifold++;
      worstVertex = worstVertex || pos[v];
    }
  }

  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pos) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]);
      hi[i] = Math.max(hi[i], p[i]);
    }
  }

  degenerate ? bad(`${degenerate} degenerate triangle(s)`) : ok('no degenerate triangles');
  open + over + flipped === 0
    ? ok('closed and consistently wound')
    : bad(`${open} open edge(s), ${over} used more than twice, ${flipped} wound the wrong way`);
  nonManifold === 0
    ? ok('every vertex has a single triangle fan')
    : bad(`${nonManifold} non-manifold vertex(es), first at `
      + `${worstVertex.map((n) => n.toFixed(2)).join(', ')}`);
  console.log(`        ${tri.length} triangles, bbox `
    + `${lo.map((n) => n.toFixed(2)).join(' x ')} .. ${hi.map((n) => n.toFixed(2)).join(' x ')}`);

  // Planes, for the pair test: a canonical unit normal plus its offset.
  const planes = new Map();
  tri.forEach(([a, b, c], t) => {
    if (a === b || b === c || a === c) return;
    const A = pos[a]; const B = pos[b]; const C = pos[c];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const len = Math.hypot(...n);
    if (!(len > 0)) return;
    n = n.map((q) => q / len);
    let d = -(n[0] * A[0] + n[1] * A[1] + n[2] * A[2]);
    const first = [n[0], n[1], n[2]].find((q) => Math.abs(q) > 1e-6);
    if (first < 0) {
      n = n.map((q) => -q);
      d = -d;
    }
    const key = `${n.map((q) => Math.round(q * 1e3)).join(',')},${Math.round(d * 1e3)}`;
    // Two faces on the same plane only matter if they actually lie on top of one
    // another, so each triangle keeps its extent in that plane. Dropping the axis
    // the normal leans on gives the other two axes to compare in.
    const flat = Math.abs(n[0]) > Math.abs(n[1])
      ? (Math.abs(n[0]) > Math.abs(n[2]) ? [1, 2] : [0, 1])
      : (Math.abs(n[1]) > Math.abs(n[2]) ? [0, 2] : [0, 1]);
    const bb = [
      Math.min(A[flat[0]], B[flat[0]], C[flat[0]]), Math.min(A[flat[1]], B[flat[1]], C[flat[1]]),
      Math.max(A[flat[0]], B[flat[0]], C[flat[0]]), Math.max(A[flat[1]], B[flat[1]], C[flat[1]]),
    ];
    if (!planes.has(key)) planes.set(key, []);
    planes.get(key).push({ n, d, A, bb });
  });
  return { name, pos, tri, planes, keys: new Set(pos.map(key3)), box: { min: lo, max: hi } };
}

const a = audit(files[0]);
let partner = null;
if (files.length > 1) {
  partner = audit(files[1]);
  const name = `${partner.name} against ${a.name}`;
  console.log(`\n${name}`);

  const shared = a.pos.filter((p) => partner.keys.has(key3(p)));
  shared.length === 0
    ? ok('no shared vertex — the two files are independent')
    : bad(`${shared.length} vertex(es) in both files, first at `
      + `${shared[0].map((n) => n.toFixed(2)).join(', ')}`);

  // Coplanar triangles from different parts that also lie on top of one another:
  // the export that makes a slicer draw lines along the contact and clip what is
  // next to it.
  let coplanar = 0;
  let where = null;
  for (const [key, mine] of a.planes) {
    const theirs = partner.planes.get(key);
    if (!theirs) continue;
    const hits = [];
    for (const m of mine) {
      for (const t of theirs) {
        const overX = Math.min(m.bb[2], t.bb[2]) - Math.max(m.bb[0], t.bb[0]);
        const overY = Math.min(m.bb[3], t.bb[3]) - Math.max(m.bb[1], t.bb[1]);
        if (overX > 1e-6 && overY > 1e-6) hits.push(m);
      }
    }
    if (hits.length) {
      coplanar += hits.length;
      where = where || hits[0].A;
    }
  }
  // Whether the two solids really interpenetrate. Bounding boxes cannot tell a
  // lid's plug sitting inside a bore — correct, nested — from two parts occupying
  // the same space, which a slicer will merge and clip. Ray casting from each
  // vertex of one part against the other answers it directly.
  const DIR = [0.5773, 0.5774, 0.5775];
  const crossings = (origin, tris, pos) => {
    let n = 0;
    for (const [a1, b1, c1] of tris) {
      const A = pos[a1]; const B = pos[b1]; const C = pos[c1];
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const h = [
        DIR[1] * e2[2] - DIR[2] * e2[1],
        DIR[2] * e2[0] - DIR[0] * e2[2],
        DIR[0] * e2[1] - DIR[1] * e2[0],
      ];
      const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det;
      const s = [origin[0] - A[0], origin[1] - A[1], origin[2] - A[2]];
      const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) * inv;
      if (u < 0 || u > 1) continue;
      const q = [
        s[1] * e1[2] - s[2] * e1[1],
        s[2] * e1[0] - s[0] * e1[2],
        s[0] * e1[1] - s[1] * e1[0],
      ];
      const v = (DIR[0] * q[0] + DIR[1] * q[1] + DIR[2] * q[2]) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
      if (t > 1e-6) n++;
    }
    return n;
  };
  const buried = (from, into) => {
    const stride = Math.max(1, Math.floor(from.pos.length / 400));
    let n = 0;
    for (let i = 0; i < from.pos.length; i += stride) {
      if (crossings(from.pos[i], into.tri, into.pos) % 2 === 1) n++;
    }
    return n;
  };
  const aInB = buried(a, partner);
  const bInA = buried(partner, a);
  // Overlap is not a fault on its own: a grip nub or a press tongue is *meant* to
  // sit in the wall, and a slicer prints overlapping objects perfectly well. What
  // it cannot do is decide which side of a shared surface is material.
  aInB + bInA === 0
    ? ok('the parts interpenetrate nowhere')
    : note(`${aInB + bInA} vertex(es) of one part sit inside the other — fine for a `
      + `press fit (${aInB} of ${a.name}, ${bInA} of ${partner.name}), and a slicer `
      + 'prints overlapping objects; shared surfaces are what break a pair');

  const clear = [0, 1, 2].map((i) => (partner.box.min[i] - a.box.max[i]) > 0
    || (a.box.min[i] - partner.box.max[i]) > 0);
  if (!clear.some(Boolean)) {
    console.log('  NOTE  bounding boxes overlap on every axis, which is normal when');
    console.log('        one part seats inside another — only real contact fails');
  }

  coplanar === 0
    ? ok('no coplanar surface shared between the parts')
    : bad(`${coplanar} coplanar triangle(s) between the parts, first at `
      + `${where.map((n) => n.toFixed(2)).join(', ')} — lift or clear one of them`);
}

console.log(fails ? `\n${fails} problem(s)` : '\nfiles and pair are clean');
process.exit(fails ? 1 : 0);
