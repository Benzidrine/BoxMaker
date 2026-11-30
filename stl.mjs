import Module from 'manifold-3d';

let top = null;

export async function init() {
  if (top) return top;
  // A browser build inlines the wasm and hands it over as bytes; in Node the glue
  // locates its own copy next to the package. Same module either way, so the page
  // and the server cannot drift apart.
  const wasm = await Module(globalThis.MANIFOLD_WASM
    ? { wasmBinary: globalThis.MANIFOLD_WASM }
    : {});
  wasm.setup();
  top = wasm;
  return top;
}

/**
 * Count edges that are not shared by exactly two triangles. A closed surface
 * has none, so a non-zero result means the file will print with a hole or be
 * rejected by a slicer's repair step.
 */
export function openEdges(mesh) {
  const { triVerts, vertProperties, numProp } = mesh;
  const at = (i) => {
    const o = i * numProp;
    return `${vertProperties[o]},${vertProperties[o + 1]},${vertProperties[o + 2]}`;
  };
  const edges = new Map();
  for (let t = 0; t < triVerts.length; t += 3) {
    const k = [at(triVerts[t]), at(triVerts[t + 1]), at(triVerts[t + 2])];
    for (let e = 0; e < 3; e++) {
      const a = k[e];
      const b = k[(e + 1) % 3];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let open = 0;
  let over = 0;
  for (const n of edges.values()) {
    if (n === 1) open++;
    else if (n > 2) over++;
  }
  return { open, over };
}

export function toBinarySTL(mesh, name = '') {
  const { triVerts, vertProperties, numProp } = mesh;
  const triCount = triVerts.length / 3;
  // A Uint8Array with an explicit DataView rather than a Buffer, so the same
  // writer serves the server and the in-browser build and the bytes match.
  const bytes = new Uint8Array(84 + triCount * 50);
  const view = new DataView(bytes.buffer);
  const header = `cupholder ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  view.setUint32(80, triCount, true);

  const v = (i, k) => vertProperties[i * numProp + k];
  let o = 84;
  for (let t = 0; t < triCount; t++) {
    const a = triVerts[t * 3];
    const b = triVerts[t * 3 + 1];
    const c = triVerts[t * 3 + 2];
    const ax = v(a, 0), ay = v(a, 1), az = v(a, 2);
    const bx = v(b, 0), by = v(b, 1), bz = v(b, 2);
    const cx = v(c, 0), cy = v(c, 1), cz = v(c, 2);
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const wx = cx - ax, wy = cy - ay, wz = cz - az;
    let nx = uy * wz - uz * wy;
    let ny = uz * wx - ux * wz;
    let nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    const facets = [nx, ny, nz, ax, ay, az, bx, by, bz, cx, cy, cz];
    for (let i = 0; i < 12; i++) {
      view.setFloat32(o, facets[i], true);
      o += 4;
    }
    view.setUint16(o, 0, true);
    o += 2;
  }
  return bytes;
}
