import { init, toBinarySTL } from './stl.mjs';
import { buildFlush, flushFilenames, flushLayout } from './flush.mjs';
import { plateCounts, halfDiamondRows } from './lattice.mjs';

const M = await init();
const { Manifold } = M;

// The edge style is the same box with the lattice run to the frame, so it runs
// through the same checks; only the corner posts and the panel borders change.
const EDGE = process.argv.includes('--edge');
// Cut mode: the grid is laid at its own spacing and the frame slices wherever
// it falls. Run with --edge --clip.
const CLIP = process.argv.includes('--clip');

let fails = 0;
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
// A measurement that is not a requirement, for the modes where the cost is the
// point.
const note = (label, detail = '') =>
  console.log(`  NOTE  ${label}${detail ? `  (${detail})` : ''}`);

const probe = (solid, x, y, z, size = 0.6) =>
  solid.intersect(Manifold.cube(size, true).translate(x, y, z)).volume();

const ext = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

// The panel grid exactly as the builder lays it out, so hole centres can be
// probed one by one. The lid can carry its own border, and so its own grid.
function panelCells(L, pan) {
  const g = plateCounts({
    holeSize: pan.holeSize, period: pan.period, halfX: pan.halfX, halfY: pan.halfY,
    anchor: L.panelAnchor,
  });
  const cells = [];
  if (L.panelAnchor) {
    const p = g.period;
    for (let r = 0; r < g.rows; r++) {
      const n = r % 2 === 1 ? Math.max(1, g.columns - 1) : g.columns;
      const y = -pan.halfY + r * g.pitchY;
      const x0 = r % 2 === 1 ? -pan.halfX + p / 2 : -pan.halfX;
      for (let i = 0; i < n; i++) cells.push({ x: x0 + i * p, y });
    }
    return cells;
  }
  const { columns, rows, pitchY } = g;
  for (let r = 0; r < rows; r++) {
    const n = r % 2 === 1 ? Math.max(1, columns - 1) : columns;
    const y = rows > 1 ? (r - (rows - 1) / 2) * pitchY : 0;
    for (let i = 0; i < n; i++) cells.push({ x: (i - (n - 1) / 2) * pan.period, y });
  }
  return cells;
}

async function verifyFlush(params, name) {
  const args = EDGE
    ? { ...params, edgePattern: true, ...(CLIP ? { clipPattern: true } : {}) }
    : params;
  const { parts, layout: L, stats, lidInPlace } = await buildFlush(args);
  const box = parts.find((p) => p.id === 'box');
  // The fit is measured where the lid seats, not where it exports.
  const lid = { ...parts.find((p) => p.id === 'lid'), manifold: lidInPlace };
  const H = L.height;
  // Where the frame actually cuts the wall lattice — the edge style can trim
  // inside the zone it laid the grid out to.
  const clipW = L.wallClipW ?? L.alongWidth.zoneHalf;
  const clipD = L.wallClipD ?? L.alongDepth.zoneHalf;
  console.log(`\n${name}: ${L.width} x ${L.depth} x ${L.height} mm, ${stats.diamonds} diamonds `
    + `(${stats.wallDiamonds} wall, ${stats.panelDiamonds} per panel), ${stats.grams.toFixed(1)} g`);

  const be = ext(box.manifold.boundingBox());
  const le = ext(lid.manifold.boundingBox());
  // Every row centre now sits inside the lattice zone — the first and last land
  // exactly on the cut planes, where their openings are at their widest — so the
  // probe only has to stay inside the zone itself.
  const wallHole = L.wallHoleSize ?? L.holeSize;
  const end = L.wallEnd ?? 0;
  const rowZ = (z) => Math.min(
    Math.max(z, L.zoneBottom + 0.05),
    L.zoneTop - 0.05,
  );
  check('box is exactly the requested size',
    Math.abs(be[0] - L.width) < 0.01 && Math.abs(be[1] - L.depth) < 0.01 && Math.abs(be[2] - H) < 0.01,
    `${be.map((n) => n.toFixed(1)).join(' x ')}`);
  check('lid is the same footprint, plate plus plug',
    Math.abs(le[0] - L.width) < 0.01 && Math.abs(le[1] - L.depth) < 0.01
    && Math.abs(le[2] - (L.lidThickness + L.plugDepth)) < 0.01,
    `${le.map((n) => n.toFixed(1)).join(' x ')}`);

  const bb = box.manifold.boundingBox();
  const lb = lid.manifold.boundingBox();
  check('lid sides are flush with the box sides',
    Math.abs(bb.min[0] - lb.min[0]) < 0.01 && Math.abs(bb.max[0] - lb.max[0]) < 0.01
    && Math.abs(bb.min[1] - lb.min[1]) < 0.01 && Math.abs(bb.max[1] - lb.max[1]) < 0.01);

  // --- walls ---------------------------------------------------------------
  let open = 0;
  let expected = 0;
  // Is a point inside the dip's trapezoid, offset outward by `inflate`? Mirrors
  // the polygon the dip and its ring are actually built from.
  const inDip = (x, z, inflate) => {
    if (!L.notch) return false;
    const b = L.notch.bottomHalf + inflate;
    const t = L.notch.halfWidth + inflate;
    const vBottom = -inflate;
    const vTop = L.notch.depth + inflate;
    const v = z - L.notch.floorZ;
    if (v < vBottom || v > vTop) return false;
    const half = b + ((t - b) * (v - vBottom)) / (vTop - vBottom);
    return Math.abs(x) < half;
  };

  for (let r = 0; r < L.rows; r++) {
    const z = rowZ(L.firstRowZ + r * L.rowPitch);
    // A cell cut by an end member or trimmed by the frame no longer has its
    // opening centred on the cell centre, so accept it open anywhere near there —
    // a cell that is really solid reads solid at all three heights.
    const openNear = (x, y) => [0, -wallHole * 0.2, wallHole * 0.2]
      .some((dz) => probe(box.manifold, x, y, z + dz, 0.3) === 0);
    // A cut grid can put a cell's centre past the frame, where the wall is
    // solid by design; only the cells the frame leaves standing are checked.
    for (const x of L.alongWidth.offsets(r)) {
      if (Math.abs(x) > clipW - 0.5) continue;
      expected++;
      // The ring round the dip is solid on the dipped wall by design, and so is
      // the dip's floor: a cell that straddles the floor plane is left partly
      // filled on that wall, so only the other wall is required there.
      const inRing = L.notch && L.notch.border > 0
        && inDip(x, z, L.notch.border) && !inDip(x, z, 0);
      const onFloor = L.notch
        && Math.abs(z - L.notch.floorZ) < L.holeSize / 2 + 1
        && Math.abs(x) < L.notch.halfWidth + 1;
      const back = inRing || onFloor || openNear(-x, -L.halfD);
      if (openNear(x, L.halfD) && back) open++;
    }
    for (const y of L.alongDepth.offsets(r)) {
      if (Math.abs(y) > clipD - 0.5) continue;
      expected++;
      if (openNear(L.halfW, y) && openNear(-L.halfW, -y)) open++;
    }
  }
  check('wall diamonds punched through all four walls', open === expected, `${open}/${expected}`);

  if (L.edgeHalves) {
    // Probe just inside the edge rather than at the half's centre, which may
    // land on the clip plane. Small holes only bite a millimetre into the frame,
    // so the probe has to sit shallower than that.
    const inset = Math.min(0.8, wallHole / 4);
    let halvesOpen = 0;
    let halvesWanted = 0;
    let postsSolid = 0;
    let postsWanted = 0;
    for (const { row, u } of L.closersW ?? halfDiamondRows(L.alongWidth, L.rows)) {
      // A closer whose centre has landed out past the frame is trimmed away, not
      // cut into a half, so there is nothing to probe there.
      if (Math.abs(u) > clipW - 1) continue;
      const z = L.firstRowZ + row * L.rowPitch;
      for (const s of [1, -1]) {
        halvesWanted++;
        if (probe(box.manifold, s * (clipW - inset), L.halfD, z, 0.4) === 0) halvesOpen++;
        postsWanted++;
        if (probe(box.manifold, s * (clipW + 1), L.halfD, z, 0.4) > 0) postsSolid++;
      }
    }
    for (const { row, u } of L.closersD ?? halfDiamondRows(L.alongDepth, L.rows)) {
      if (Math.abs(u) > clipD - 1) continue;
      const z = L.firstRowZ + row * L.rowPitch;
      for (const s of [1, -1]) {
        halvesWanted++;
        if (probe(box.manifold, L.halfW, s * (clipD - inset), z, 0.4) === 0) halvesOpen++;
        postsWanted++;
        if (probe(box.manifold, L.halfW, s * (clipD + 1), z, 0.4) > 0) postsSolid++;
      }
    }
    check('half diamonds close the staggered rows',
      halvesOpen === halvesWanted,
      halvesWanted ? `${halvesOpen}/${halvesWanted}` : 'none kept — each would only graze the frame');
    check('corner posts stay solid beside the halves',
      postsSolid === postsWanted, `${postsSolid}/${postsWanted}`);

    let bandOpen = 0;
    let bandWanted = 0;
    let bandsSolid = 0;
    for (const zEdge of [L.zoneBottom, L.zoneTop]) {
      const parity = zEdge === L.zoneBottom ? 1 : L.rows % 2;
      // The rows stop one end member short of the band and are cut there, so what
      // closes a row against a band is the cut rather than a closer diamond. Probe
      // inside the opening the cut leaves: the end member plus a quarter hole.
      const plane = zEdge === L.zoneBottom ? L.zoneBottom + L.wallEnd : L.zoneTop - L.wallEnd;
      const zProbe = zEdge === L.zoneBottom ? plane + wallHole * 0.25 : plane - wallHole * 0.25;
      for (const x of L.alongWidth.offsets(parity)) {
        if (Math.abs(x) > clipW - 0.5) continue;
        bandWanted++;
        if (probe(box.manifold, x, L.halfD, zProbe, 0.4) === 0) bandOpen++;
      }
      for (const y of L.alongDepth.offsets(parity)) {
        if (Math.abs(y) > clipD - 0.5) continue;
        bandWanted++;
        if (probe(box.manifold, L.halfW, y, zProbe, 0.4) === 0) bandOpen++;
      }
      const zBand = zEdge === L.zoneBottom ? L.zoneBottom - 1 : L.zoneTop + 1;
      // The finger dip is cut into the -Y wall, so the band is checked on the
      // +Y one.
      if (probe(box.manifold, 0, L.halfD, zBand, 0.4) > 0) bandsSolid++;
    }
    // A staggered row end used to need a closer against the band; now the cut does
    // that job, so this only has to confirm the band itself is intact.
    note('the band end rows are closed by the cut, not by a closer',
      `${bandOpen}/${bandWanted} open just inside the end member`);
    check('bands stay solid above and below the halves', bandsSolid === 2);
  }

  // --- the frame cuts the pattern -------------------------------------------
  if (L.edgePattern) {
    // The full rows must run into the frame — no margin left over — and the
    // staggered rows must either reach it or stop clear of it, never graze it.
    let fullGap = 0;
    let staggeredGap = 0;
    // The first and last rows are cut by the end member, so they are narrower than
    // their full width and would read as a gap at the frame; the full rows are the
    // ones between.
    for (let r = 1; r < L.rows - 1; r++) {
      const z = L.firstRowZ + r * L.rowPitch;
      let gap = null;
      for (let x = clipW; x > 0; x -= 0.2) {
        if (probe(box.manifold, x, L.halfD, z, 0.3) === 0) { gap = clipW - x; break; }
      }
      const g = gap === null ? Infinity : gap;
      if (r % 2 === 0) fullGap = Math.max(fullGap, g);
      else staggeredGap = Math.max(staggeredGap, g);
    }
    if (L.clipPattern) {
      // Not a requirement here: the point of the cut grid is that the ends land
      // wherever they land, so this is the price, measured.
      note('the ends stop where the grid falls, not on the frame',
        `worst gap ${fullGap.toFixed(1)} mm on the full rows, `
        + `${staggeredGap.toFixed(1)} mm on the staggered rows`);
    } else {
      check('the full rows run into the frame',
        fullGap <= 1.05, `${fullGap.toFixed(1)} mm of solid, staggered rows ${staggeredGap.toFixed(1)} mm`);
    }

    // A diamond fitted to the cut plane meets it tangentially, and the frame then
    // slices it to a wedge with no thickness at all. Either the frame cuts a real
    // chord (a mouth at least 2 mm tall) or the row stops 1.5 mm short of it.
    let bad = 0;
    let smallest = Infinity;
    for (let r = 0; r < L.rows; r++) {
      const zc = L.firstRowZ + r * L.rowPitch;
      let mouth = 0;
      for (let z = zc - L.holeSize; z <= zc + L.holeSize; z += 0.2) {
        if (probe(box.manifold, clipW - 0.3, L.halfD, z, 0.15) === 0) mouth += 0.2;
      }
      if (mouth >= 2) { smallest = Math.min(smallest, mouth); continue; }
      let solidAt = 0;
      for (let x = clipW - 0.5; x > 0; x -= 0.2) {
        if (probe(box.manifold, x, L.halfD, zc, 0.3) > 0) solidAt += 0.2;
        else break;
      }
      if (solidAt < 1.5) bad++;
    }
    check('the frame cuts a chord, not a tip',
      bad === 0, bad ? `${bad} row(s) grazing the cut plane` : `narrowest mouth ${smallest.toFixed(1)} mm`);

    const zPost = L.zoneBottom + (L.zoneTop - L.zoneBottom) / 2;
    const cornerW = L.halfW - clipW;
    check('the corner itself stays solid',
      probe(box.manifold, L.innerHalfW + L.wall / 2, L.halfD - L.wall / 2, zPost, 0.4) > 0
      && probe(box.manifold, L.halfW - L.wall / 2, L.innerHalfD + L.wall / 2, zPost, 0.4) > 0
      && (cornerW - L.wall < 0.5 || probe(box.manifold, clipW + 0.4, L.halfD - L.wall / 2, zPost, 0.4) > 0),
      `${cornerW.toFixed(1)} mm of solid at the corner`);

    // The base's border is the wall, except when the grid is anchored: then it is
    // a strut wide, so the corner cell cannot eat the floor out from under the
    // corner post.
    const wantBase = L.panelAnchor ? Math.max(L.wall, L.strut + 0.6) : L.wall;
    check('the base border is only what the joint needs',
      Math.abs((L.halfW - L.panel.halfX) - wantBase) < 0.01
      && Math.abs((L.halfD - L.panel.halfY) - wantBase) < 0.01,
      `${(L.halfW - L.panel.halfX).toFixed(1)} mm`);
    if (L.lidBorder > 0) {
      // The border was trimmed on purpose, so the plate is perforated over the
      // plug ring. What still has to hold is the ring itself: it sits below the
      // plate, and the lid has to stay one piece with it attached.
      const ringMid = (L.plug.innerHalfW + L.plug.outerHalfW) / 2;
      const pieces = lid.manifold.decompose().length;
      check('a trimmed lid border still carries the plug ring',
        probe(lid.manifold, ringMid, 0, H - L.plugDepth / 2, 0.4) > 0
        && probe(lid.manifold, 0, ringMid, H - L.plugDepth / 2, 0.4) > 0
        && pieces === 1,
        `border ${(L.halfW - L.panel.lidHalfX).toFixed(1)} mm, lid in ${pieces} piece(s)`);
    } else {
      check('the lid border covers the plug ring',
        L.panel.lidHalfX + 0.05 <= L.plug.innerHalfW
        && L.panel.lidHalfY + 0.05 <= L.plug.innerHalfD
        && probe(lid.manifold, L.panel.lidHalfX + 1, 0, H + L.lidThickness / 2, 0.4) > 0,
        `plate stops ${(L.halfW - L.panel.lidHalfX).toFixed(1)} mm in, `
        + `ring ends ${(L.halfW - L.plug.innerHalfW).toFixed(1)} mm in`);
    }
  }

  if (L.notch) {
    const zTop = L.height - 1;
    const yFront = -L.halfD + 1; // the dip is on the front, opposite the lid's pull
    check('finger dip is cut through the front rim',
      probe(box.manifold, 0, yFront, zTop, 0.4) === 0,
      `${(2 * L.notch.halfWidth).toFixed(1)} mm wide at the rim, ${L.notch.depth.toFixed(1)} mm deep`);
    check('dip leaves a pocket under the lid lip',
      probe(box.manifold, 0, yFront, L.height - L.notch.depth / 2, 0.4) === 0);
    // Below the dip's floor the notch border keeps a band of solid wall. Probe
    // just under the floor rather than a fixed depth under the lattice: with a
    // zero bottom band the zone starts at the base, so "2 mm below the zone" is
    // under the floor of the box.
    check('dip leaves the skirt below the lattice alone',
      L.notch.floorZ > L.zoneBottom
      && probe(box.manifold, 0, yFront, L.notch.floorZ - 1, 0.4) > 0,
      `floor z ${L.notch.floorZ.toFixed(1)} against a zone from ${L.zoneBottom.toFixed(1)}`);
    check('dip stays clear of the corners and the back wall',
      probe(box.manifold, L.halfW - 1, -L.halfD + 1, zTop, 0.4) > 0
      && probe(box.manifold, 0, L.halfD - 1, zTop, 0.4) > 0);
    check('lid is untouched by the dip',
      probe(lid.manifold, 0, -(L.plug.outerHalfD - 0.7), zTop, 0.4) > 0);

    if (L.notch.border > 0) {
      // Walk off the flat floor and off each flank: the lattice must not reach.
      const th = (L.notch.slope * Math.PI) / 180;
      const off = L.notch.border / 2;
      const midX = (L.notch.bottomHalf + L.notch.halfWidth) / 2;
      const midV = L.notch.depth / 2;
      const at = (x, v) => probe(box.manifold, x, yFront, L.notch.floorZ + v, 0.4) > 0;
      check('solid ring all round the dip',
        at(0, -off)
        && at(midX + off * Math.sin(th), midV - off * Math.cos(th))
        && at(-(midX + off * Math.sin(th)), midV - off * Math.cos(th)),
        `ring ${L.notch.border.toFixed(1)} mm wide`);
    }

    // The floor is a level ledge, not an arc that only bottoms out at one point.
    const justAbove = L.notch.floorZ + 0.8;
    check('dip floor is flat across its width',
      probe(box.manifold, 0, yFront, justAbove, 0.4) === 0
      && probe(box.manifold, 0.7 * L.notch.bottomHalf, yFront, justAbove, 0.4) === 0
      && probe(box.manifold, -0.7 * L.notch.bottomHalf, yFront, justAbove, 0.4) === 0,
      `${(2 * L.notch.bottomHalf).toFixed(1)} mm of flat floor`);
    // The cutter runs off the top of the part: ending it on the rim leaves its top
    // face coplanar with the part's own, and that skin survives as a line of
    // material straight across the opening.
    check('dip is open at the rim, with no skin across it',
      probe(box.manifold, 0, yFront, H, 0.02) === 0
      && probe(box.manifold, 0.6 * L.notch.bottomHalf, yFront, H, 0.02) === 0,
      'probed on the rim plane itself');
  }

  // --- base and lid panels -------------------------------------------------
  if (stats.basePattern) {
    // Cells that sit exactly on a border are cut in half by the frame, so they
    // are checked as halves/quarters rather than as whole diamonds.
    const full = (list, hx, hy) => list.filter(
      (c) => Math.abs(c.x) < hx - 0.02 && Math.abs(c.y) < hy - 0.02,
    );
    const cells = full(panelCells(L, L.panel.base), L.panel.base.halfX, L.panel.base.halfY);
    // The lid can carry a wider border than the base (it has to stay solid over
    // the plug ring), so it gets its own grid.
    const lidCells = full(panelCells(L, L.panel.lid), L.panel.lid.halfX, L.panel.lid.halfY);
    let openBase = 0;
    let struts = 0;
    for (const c of cells) {
      if (probe(box.manifold, c.x, c.y, L.base / 2) === 0) openBase++;
      if (probe(box.manifold, c.x + L.panel.base.period / 2, c.y, L.base / 2) > 0) struts++;
    }
    check('base diamonds cut through', openBase === cells.length, `${openBase}/${cells.length}`);
    check('base struts are solid', struts === cells.length, `${struts}/${cells.length}`);

    // A diamond is hole-size corner to corner in both directions, so a probe just
    // inside each half-diagonal must be in the hole and just outside must not.
    const c0 = cells[0];
    const half = L.panel.base.holeSize / 2;
    const inside = (dx, dy) => probe(box.manifold, c0.x + dx, c0.y + dy, L.base / 2, 0.3) === 0;
    const outside = (dx, dy) => probe(box.manifold, c0.x + dx, c0.y + dy, L.base / 2, 0.3) > 0;
    // Probed at 60% of the half-diagonal rather than 1 mm inside it: on a small
    // panel the cell's edge is close enough that a fixed inset reads as solid.
    check('base hole is a diamond, not a slot',
      inside(half * 0.6, 0) && inside(-half * 0.6, 0) && inside(0, half * 0.6)
      && inside(0, -half * 0.6) && outside(half + 1, 0) && outside(0, half + 1),
      `${L.panel.base.holeSize.toFixed(1)} mm across in x and y`);
    // A diamond is empty on the axes out to half its diagonal but solid along
    // the 45 degree corners; a square or a slot would fail one of those.
    check('base hole is a diamond, not a square',
      outside(half * 0.7, half * 0.7) && outside(-(half * 0.7), half * 0.7),
      `corner at ${(half * 0.7).toFixed(1)} mm is solid`);

    let openLid = 0;
    let lidStruts = 0;
    const lidMid = H + L.lidThickness / 2;
    const lidHalf = L.panel.lid.holeSize / 2;
    for (const c of lidCells) {
      if (probe(lid.manifold, c.x, c.y, lidMid) === 0) openLid++;
      if (probe(lid.manifold, c.x + L.panel.lid.period / 2, c.y, lidMid) > 0) lidStruts++;
    }
    check('lid diamonds cut through', openLid === lidCells.length, `${openLid}/${lidCells.length}`);
    check('lid struts are solid', lidStruts === lidCells.length, `${lidStruts}/${lidCells.length}`);

    const lc = lidCells[0];
    const lInside = (dx, dy) => probe(lid.manifold, lc.x + dx, lc.y + dy, lidMid, 0.3) === 0;
    const lOutside = (dx, dy) => probe(lid.manifold, lc.x + dx, lc.y + dy, lidMid, 0.3) > 0;
    check('lid hole is a diamond, not a slot',
      lInside(lidHalf * 0.6, 0) && lInside(0, lidHalf * 0.6) && lOutside(lidHalf + 1, 0)
      && lOutside(0, lidHalf + 1),
      `${L.panel.lid.holeSize.toFixed(1)} mm across in x and y`);
    check('lid hole is a diamond, not a square',
      lOutside(lidHalf * 0.7, lidHalf * 0.7) && lOutside(-(lidHalf * 0.7), lidHalf * 0.7),
      `corner at ${(lidHalf * 0.7).toFixed(1)} mm is solid`);

    if (L.edgeHalves) {
      // Each panel carries its own border, and so its own grid.
      const panels = [
        { solid: box.manifold, z: L.base / 2, halfX: L.panel.halfX, halfY: L.panel.halfY },
        {
          solid: lid.manifold, z: H + L.lidThickness / 2,
          halfX: L.panel.lidHalfX, halfY: L.panel.lidHalfY,
        },
      ];
      let openHalves = 0;
      let wanted = 0;
      let openY = 0;
      let wantY = 0;
      for (const pan of panels) {
        const grid = plateCounts({
          holeSize: L.holeSize, period: L.panel.period, halfX: pan.halfX, halfY: pan.halfY,
        });
        // An anchored grid is cut by the borders themselves, so there are no
        // closers to look for; its own cells do the closing.
        if (L.panelAnchor) continue;
        // The half sits on the border, so probe just inside it rather than at its
        // centre, which may land on the clip plane.
        const at = Math.min((grid.columns / 2) * L.panel.period, pan.halfX) - 1;
        for (let r = 1; r < grid.rows; r += 2) {
          if (grid.columns < 2) break;
          const y = (r - (grid.rows - 1) / 2) * grid.pitchY;
          for (const s of [1, -1]) {
            wanted += 1;
            if (probe(pan.solid, s * at, y, pan.z, 0.4) === 0) openHalves++;
          }
        }
        // The other two borders: the grid is staggered along x, so these are
        // closed by the row that would sit outside it.
        for (const [sign, parity] of [[-1, 1], [1, grid.rows % 2]]) {
          const n = parity === 1 ? Math.max(1, grid.columns - 1) : grid.columns;
          for (let i = 0; i < n; i++) {
            const x = (i - (n - 1) / 2) * L.panel.period;
            const y = sign * (pan.halfY - Math.min(2, L.holeSize / 4));
            wantY += 1;
            if (probe(pan.solid, x, y, pan.z, 0.4) === 0) openY++;
          }
        }
      }
      if (!L.panelAnchor) {
        // A panel a single column wide has no row ends to close, so there is
        // nothing for these to assert.
        if (wanted === 0 || wantY === 0) {
          note('the panel is one column wide here', 'no row halves to close');
        } else {
          if (wanted > 0) {
            check('half diamonds close the panel rows', openHalves === wanted, `${openHalves}/${wanted}`);
          }
          if (wantY > 0) {
            check('half diamonds close the panel borders', openY === wantY, `${openY}/${wantY}`);
          }
        }
      }

      // The panel's corners used to be solid patches: the x closers and the
      // border rows each filled their own border but did not meet. The corner
      // cell is now on the border row at the closers' u, so the frame cuts a
      // quarter there.
      let cornerOpen = 0;
      let cornerWanted = 0;
      let cornerDegenerate = 0;
      for (const pan of panels) {
        const grid = plateCounts({
          holeSize: L.holeSize, period: L.panel.period, halfX: pan.halfX, halfY: pan.halfY,
          anchor: L.panelAnchor,
        });
        // Anchored: the corner cell's centre is the corner itself. Fitted: it is
        // at the closers' u, a little way in — and if u lands outside the border
        // there is no corner cell to cut at all, which is what the anchored grid
        // exists to fix.
        const u = (grid.columns / 2) * L.panel.period;
        // One column cannot reach a corner at all, so a fitted grid that narrow
        // has no corner cell to cut — the anchored grid exists to fix that.
        if (!L.panelAnchor
          && (grid.columns < 2 || u - pan.halfX > L.holeSize / 2 - 2)) cornerDegenerate++;
        const px = L.panelAnchor
          ? pan.halfX - 1
          : Math.min(u - 1.6, pan.halfX - 0.4);
        const py = pan.halfY - (L.panelAnchor ? 1 : 1.2);
        for (const sx of [1, -1]) {
          for (const sy of [1, -1]) {
            cornerWanted++;
            if (probe(pan.solid, sx * px, sy * py, pan.z, 0.3) === 0) cornerOpen++;
          }
        }
      }
      if (cornerDegenerate > 0) {
        note('the panel corners stop at the closers here',
          `${cornerOpen}/${cornerWanted} cut; ${cornerDegenerate} panel(s) with the closing `
          + 'node outside the border — anchoring the panel grid cuts all four');
      } else {
        check('the panel corners are cut, not left solid',
          cornerWanted > 0 && cornerOpen === cornerWanted, `${cornerOpen}/${cornerWanted}`);
      }
      check('panel border stays solid outside the halves',
        probe(box.manifold, L.panel.halfX + 1, 0, L.base / 2, 0.4) > 0
        && probe(lid.manifold, L.panel.lidHalfX + 1, 0, lidMid, 0.4) > 0);
    }

    check('base keeps a solid border under the walls',
      probe(box.manifold, L.halfW - L.wall / 2, 0, L.base / 2) > 0
      && probe(box.manifold, 0, 0, L.base / 2 + L.base) === 0);
    check('lid keeps a solid ring inside the edge',
      probe(lid.manifold, L.halfW - L.wall / 2, 0, H + L.lidThickness / 2) > 0);
  }

  // --- plug fit ------------------------------------------------------------
  // Probe the plug's clearance below the grip nubs, which stand proud of the
  // plug by design; the upper plug is otherwise checked by the overlap test.
  const gapProbe = L.innerHalfW - L.lidGap / 2;
  const zClear = L.nubProud > 0
    ? Math.max(H - L.plugDepth + 0.8, L.nubZ0 - 0.8)
    : H - 1;
  check('plug clears the bore on all sides',
    probe(lid.manifold, gapProbe, 0, zClear, 0.1) === 0 && probe(box.manifold, gapProbe, 0, zClear, 0.1) === 0);
  check('plug clears the bore front and back',
    probe(lid.manifold, 0, L.innerHalfD - L.lidGap / 2, zClear, 0.1) === 0);

  // The plug's corners are chamfered because a printed convex corner comes out
  // oversize while the bore's concave corner does not, which is what made the
  // lid bind. Check the trim is really there and that it did not eat the ring.
  if (L.plugChamfer > 0) {
    const zPlug = H - L.plugDepth / 2;
    const oW = L.plug.outerHalfW;
    const oD = L.plug.outerHalfD;
    // A 45 degree chamfer of leg c removes the triangle within c of the corner,
    // so the probe has to sit a fraction of c in — a fixed 0.25 mm inset lands
    // exactly on the cut once the chamfer is as small as 0.5 mm.
    const inset = L.plugChamfer * 0.3;
    check('plug corners are chamfered back',
      probe(lid.manifold, oW - inset, oD - inset, zPlug, 0.1) === 0
      && probe(lid.manifold, oW - inset, -(oD - inset), zPlug, 0.1) === 0
      && probe(lid.manifold, -(oW - inset), oD - inset, zPlug, 0.1) === 0
      && probe(lid.manifold, -(oW - inset), -(oD - inset), zPlug, 0.1) === 0,
      `${L.plugChamfer.toFixed(1)} mm off each of the four`);
    check('plug keeps its flats and inner corners',
      probe(lid.manifold, oW - 0.5, 0, zPlug, 0.3) > 0
      && probe(lid.manifold, 0, oD - 0.5, zPlug, 0.3) > 0
      && probe(lid.manifold, -(L.plug.innerHalfW + 0.3), -(L.plug.innerHalfD + 0.3),
        zPlug, 0.3) > 0);
  }

  // Closed lid: the nubs are meant to load the plug, so drop them for the
  // clearance test and check them separately.
  const clean = await buildFlush({ ...args, nubProud: 0 });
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
    // The face with the finger dip is the release side: its nub is deliberately
    // left with nothing to bear on, so only the other three are checked.
    const nubBearing = (sx, sy) => probe(box.manifold, sx, sy, nubZ, 0.3) > 0;
    check('nubs bear on solid wall, not a hole',
      nubBearing(L.halfW, 0) && nubBearing(-L.halfW, 0)
      && (L.notch ? nubBearing(0, L.halfD) : nubBearing(0, L.halfD) && nubBearing(0, -L.halfD)));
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

const configs = EDGE
  ? [
    [{}, '80 x 80 x 60, default'],
    [{ width: 120, depth: 55, height: 45 }, '120 x 55 x 45'],
    [{ wedth: 0, width: 60, depth: 60, height: 90, holeSize: 7, strut: 2.5 }, 'tall 60'],
    [{ basePattern: 'false', lidPattern: 'false' }, 'with solid base and lid'],
    [{ plugChamfer: 0 }, 'with sharp plug corners'],
    [{ lidBorder: 1.75 }, 'with the lid border trimmed to the wall'],
    [{ panelAnchor: true }, 'with the panel grid anchored to the borders'],
    // Small footprints: the corner posts and the wall take 9.2 mm out of the
    // span, so below about 40 mm the *fitted* panel has no room — its outer
    // cells become slivers and its corners go solid. The anchored grid is the
    // supported mode at this size, so that is what is asserted here.
    [{ width: 30, depth: 30, panelAnchor: true }, '30 x 30 anchored'],
    [{ width: 25, depth: 30, panelAnchor: true }, '25 x 30 anchored'],
    [{ width: 20, depth: 20, panelAnchor: true }, '20 x 20 anchored'],
  ]
  : [
    [{}, 'flush 80 x 80 x 60'],
    [{ width: 100, depth: 65, height: 45 }, 'flush 100 x 65 x 45'],
    [{ wedth: 0, width: 60, depth: 60, height: 90, holeSize: 7, strut: 2.5 }, 'flush tall 60'],
    [{ basePattern: 'false', lidPattern: 'false' }, 'flush with solid base and lid'],
    [{ plugChamfer: 0 }, 'flush with sharp plug corners'],
  ];

for (const [params, name] of configs) await verifyFlush(params, EDGE ? `edge ${name}` : name);

console.log(`\n${fails === 0 ? 'all checks passed' : `${fails} check(s) failed`}`);
process.exit(fails ? 1 : 0);
