// Diamond-lattice geometry shared by the box styles: one wall's column layout,
// the four walls of a box shell, and a horizontal panel such as a base or lid.

/**
 * One wall's worth of columns: a whole number of diamonds, with any width left
 * over split between wider struts and smaller margins so the pattern sits close
 * to the corners. Even rows carry the full count, staggered rows one fewer, and
 * both are symmetric about the wall's centre.
 *
 * With `clip` the grid is laid out at the requested spacing instead of being
 * fitted: the frame cuts wherever the diamonds happen to fall, so the ends show
 * the fragment of a diamond rather than a solid rib sized to make the pattern
 * fit. Even rows then carry one more diamond than fits, which is what puts a cut
 * cell against the frame.
 */
export function faceLayout(innerHalf, { holeSize, strut, cornerPost, which = 'front', clip = false }) {
  const periodTarget = holeSize + strut * Math.SQRT2;
  const zoneHalf = innerHalf - cornerPost;
  const zoneWidth = 2 * zoneHalf;
  if (clip) {
    // Anchored to the frame: a whole number of cells across the zone means the
    // outermost cell centre lands exactly on the trim plane, so the frame cuts
    // that cell in half and every strut runs into the corner post. Fitting the
    // tips to the plane instead makes the plane slice through struts, which
    // leaves 3 mm stubs standing off the post — the chewed corner.
    const columns = Math.max(2, Math.round(zoneWidth / periodTarget) + 1);
    const period = zoneWidth / (columns - 1);
    // The diamond takes up whatever the count leaves, so the strut stays the
    // width that was asked for rather than going fat or slivery.
    const fitted = Math.max(2, Math.min(period - 1, period - strut * Math.SQRT2));
    const offsets = (row) => {
      const n = row % 2 === 1 ? Math.max(1, columns - 1) : columns;
      return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * period);
    };
    return { zoneHalf, columns, period, holeSize: fitted, offsets };
  }
  // Two counts are candidates: the one that fits with the requested strut and
  // leaves a margin (left over split between the struts and the two ends), and
  // the one that adds a column and lets the frame trim the end cells. Take
  // whichever lands the spacing nearer the requested strut — flooring alone can
  // cost a whole column and leave the rest of the wall much thicker than asked.
  const fits = Math.floor((zoneWidth - holeSize) / periodTarget) + 1;
  const spare = fits + 1;
  const slackOf = (n) => Math.max(0, zoneWidth - ((n - 1) * periodTarget + holeSize));
  const periodOf = (n) => (n > 1 ? periodTarget + slackOf(n) / (n - 1) / 2 : periodTarget);
  // The extra column is only worth taking if the frame trims its end cells to a
  // real mouth rather than a nick, so anything that hangs more than half a hole
  // off the zone is refused.
  const overflowOf = (n) => Math.max(0, ((n - 1) * periodTarget + holeSize - zoneWidth) / 2);
  const spareIsClean = overflowOf(spare) <= holeSize / 2 - 1;
  const columns = !spareIsClean
    ? Math.max(1, fits)
    : Math.max(1, Math.abs(periodOf(spare) - periodTarget) < Math.abs(periodOf(fits) - periodTarget)
      ? spare : fits);
  if (columns < 1) {
    throw new Error(
      `The ${which} walls are too narrow for ${holeSize} mm holes — `
      + 'shrink the corner posts or the holes.',
    );
  }
  const span = (columns - 1) * periodTarget + holeSize;
  const slack = Math.max(0, zoneWidth - span);
  const period = columns > 1 ? periodTarget + slack / (columns - 1) / 2 : periodTarget;
  const offsets = (row) => {
    const n = row % 2 === 1 ? Math.max(1, columns - 1) : columns;
    return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * period);
  };
  return { zoneHalf, columns, period, holeSize, offsets };
}

/**
 * Where a staggered row carries one diamond fewer than the rows either side of
 * it, its ends stop a full period short of the pattern's edge and leave a solid
 * patch against the corner post. These are the u positions of the diamond that
 * would carry the lattice on to the edge; clipped to the edge it comes out as a
 * half diamond, which drops that patch and finishes the pattern against the
 * post instead of stopping dead beside it.
 *
 * Where the frame trims the lattice, that closing diamond can end up grazing the
 * cut plane instead of crossing it — a nick with no material round it rather than
 * a half diamond. `dropGrazing` leaves those out, so the row simply stops short.
 */
export function halfDiamondRows(fl, rows, { clip = null, holeSize = 0, dropGrazing = true } = {}) {
  const out = [];
  const plane = clip ?? fl.zoneHalf;
  const hole = holeSize || fl.holeSize;
  for (let r = 0; r < rows; r++) {
    if (fl.offsets(r).length >= fl.columns) continue;
    const u = (fl.columns / 2) * fl.period;
    if (dropGrazing) {
      // How wide a mouth the closer opens at the clip plane. Below a couple of
      // millimetres it is a slit through the wall beside the post, not a half
      // diamond, so the row simply stops short there instead.
      const mouth = 2 * (hole / 2 - Math.abs(u - plane));
      if (mouth < 2) continue;
    }
    out.push({ row: r, u });
  }
  return out;
}

/** How many half diamonds the edge treatment cuts across all four walls. */
export function wallHalfCount(L) {
  if (!L.edgeHalves) return 0;
  const perWall = (fl, closers) =>
    2 * closers.length
    + fl.offsets(1).length + fl.offsets(L.rows % 2).length;
  const cw = L.closersW ?? halfDiamondRows(L.alongWidth, L.rows);
  const cd = L.closersD ?? halfDiamondRows(L.alongDepth, L.rows);
  return 2 * (perWall(L.alongWidth, cw) + perWall(L.alongDepth, cd));
}

/**
 * The finger dip's solid: the lower half of a hexagon — flat floor, straight
 * flanks — extruded through a wall. `inflate` offsets the profile outward, which
 * is how the ring of wall kept round the dip is built; `side` picks the Y wall,
 * +1 being the one the lattice cutters are built on.
 *
 * `shape: 'rect'` drops the slope and cuts a plain rectangle instead. The square
 * grid needs that: its cells are rectilinear, so a sloped flank slices the rail
 * under the dip diagonally and leaves the uprights beside it as stubs over the
 * opening.
 */
export function notchSolid(Manifold, L, { inflate = 0, side = -1 } = {}) {
  const { bottomHalf, halfWidth, depth, floorZ, shape } = L.notch;
  const b = bottomHalf + inflate;
  const t = halfWidth + inflate;
  // The dip runs off the top of the part on purpose. Ending it exactly at the rim
  // leaves its top face coplanar with the part's own top face, and that coincident
  // pair survives as a zero-thickness skin across the opening — which reads as a
  // thin line of rim left along the top of the dip.
  const d = depth + inflate + 1;
  const through = L.wall + 8;
  const profile = shape === 'rect'
    ? [[-t, -inflate], [t, -inflate], [t, d], [-t, d]]
    : [[-b, -inflate], [b, -inflate], [t, d], [-t, d]];
  return Manifold.extrude(profile, through)
    .rotate(90, 0, 0) // profile's y becomes +Z, the extrusion runs down -Y
    .translate(0, side * L.halfD + through / 2, floorZ);
}

/** Diamond cutters for all four walls as one solid, unclipped in z. */
export function wallHoles(Manifold, L) {
  // The wall layout may have had to flex its diamond to hold the strut width, so
  // the cutters follow the layout rather than the requested hole size.
  const side = (L.wallHoleSize ?? L.holeSize) / Math.SQRT2;
  const prismFront = Manifold.cube([side, L.wall + 4, side], true).rotate(0, 45, 0);
  const prismSide = Manifold.cube([L.wall + 4, side, side], true).rotate(45, 0, 0);

  const front = [];
  const sides = [];
  for (let r = 0; r < L.rows; r++) {
    const z = L.firstRowZ + r * L.rowPitch;
    for (const x of L.alongWidth.offsets(r)) front.push(prismFront.translate(x, L.halfD, z));
    for (const y of L.alongDepth.offsets(r)) sides.push(prismSide.translate(L.halfW, y, z));
  }
  if (L.edgeHalves) {
    const closersW = L.closersW ?? halfDiamondRows(L.alongWidth, L.rows);
    const closersD = L.closersD ?? halfDiamondRows(L.alongDepth, L.rows);
    for (const { row, u } of closersW) {
      const z = L.firstRowZ + row * L.rowPitch;
      front.push(prismFront.translate(u, L.halfD, z), prismFront.translate(-u, L.halfD, z));
    }
    for (const { row, u } of closersD) {
      const z = L.firstRowZ + row * L.rowPitch;
      sides.push(prismSide.translate(L.halfW, u, z), prismSide.translate(L.halfW, -u, z));
    }

    // A row centred on each band face, so the band cuts it into a half diamond top
    // and bottom. The full rows are held a whole pitch clear of the bands, so their
    // openings do not reach those faces — if they did, they would fill the gaps
    // between the halves and the band would carry no material at all.
    for (const z of [L.zoneBottom, L.zoneTop]) {
      const parity = z === L.zoneBottom ? 1 : L.rows % 2;
      for (const x of L.alongWidth.offsets(parity)) front.push(prismFront.translate(x, L.halfD, z));
      for (const y of L.alongDepth.offsets(parity)) sides.push(prismSide.translate(L.halfW, y, z));
    }
  }

  const frontSet = Manifold.union(front);
  const sideSet = Manifold.union(sides);

  let frontClipped = frontSet;
  let sideClipped = sideSet;
  if (L.edgeHalves) {
    // A half diamond reaches past the end of the lattice, so clip each wall pair
    // sideways before it is copied round: the corner posts stay solid. The clip
    // can be narrower than the zone the grid was laid out to, which is how the
    // edge style trims the end diamonds to a straight cut.
    const clipW = L.wallClipW ?? L.alongWidth.zoneHalf;
    const clipD = L.wallClipD ?? L.alongDepth.zoneHalf;
    const zSpan = 4 * L.height + 10;
    const clipFront = Manifold.cube(
      [2 * clipW + 0.1, 2 * (L.halfD + L.wall + 10), zSpan], true,
    ).translate(0, 0, L.height / 2);
    const clipSide = Manifold.cube(
      [2 * (L.halfW + L.wall + 10), 2 * clipD + 0.1, zSpan], true,
    ).translate(0, 0, L.height / 2);
    frontClipped = frontSet.intersect(clipFront);
    sideClipped = sideSet.intersect(clipSide);
  }

  // A finger dip needs a ring of solid wall round it, so the lattice runs out
  // into the ring rather than into the dip itself. Suppress the cutters inside
  // the ring on one wall only: they are built at +Y and the suppressed copy is
  // the one rotated onto -Y, where the dip is cut.
  let frontDipSide = frontClipped;
  if (L.notch && L.notch.border > 0) {
    frontDipSide = frontClipped.subtract(
      notchSolid(Manifold, L, { inflate: L.notch.border, side: 1 }),
    );
  }

  return Manifold.union([
    frontClipped,
    frontDipSide.rotate(0, 0, 180),
    sideClipped,
    sideClipped.rotate(0, 0, 180),
  ]);
}

/**
 * Diamond cutters for a horizontal panel, centred and inset from the outer
 * edges by the caller's halfX/halfY. Columns run along x at `period`, rows
 * along y at half that, which is what makes the struts continuous diagonals.
 */
export function plateCounts({ holeSize, period, halfX, halfY, anchor = false }) {
  if (anchor) {
    // Anchored: a node sits on each border, so the panel is a whole number of
    // cells wide and the frame cuts the edge cells into halves and the corner
    // cells into quarters. The spacing is whatever the nearest count needs — but
    // never tighter than the pattern's own, or the struts thin below the width
    // that was asked for and the webs shrink to slivers.
    let columns = Math.max(2, Math.round((2 * halfX) / period) + 1);
    let p = (2 * halfX) / (columns - 1);
    while (p < period - 1e-9 && columns > 2) {
      columns -= 1;
      p = (2 * halfX) / (columns - 1);
    }
    const pitchY = p / 2;
    const rows = Math.max(1, Math.round((2 * halfY) / pitchY) + 1);
    let count = 0;
    for (let r = 0; r < rows; r++) count += r % 2 === 1 ? Math.max(1, columns - 1) : columns;
    return { columns, rows, count, pitchY, period: p };
  }
  const columns = Math.max(1, Math.floor((2 * halfX - holeSize) / period) + 1);
  const pitchY = period / 2;
  const rows = Math.max(1, Math.floor((2 * halfY - holeSize) / pitchY) + 1);
  let count = 0;
  for (let r = 0; r < rows; r++) count += r % 2 === 1 ? Math.max(1, columns - 1) : columns;
  return { columns, rows, count, pitchY };
}

export function plateHoles(
  Manifold,
  { holeSize, period: periodIn, halfX, halfY, z0, z1, edgeHalves = false, anchor = false },
) {
  const side = holeSize / Math.SQRT2;
  const prism = Manifold.cube([side, side, z1 - z0 + 4], true).rotate(0, 0, 45);
  const { columns, rows, pitchY, period: anchored } = plateCounts({
    holeSize, period: periodIn, halfX, halfY, anchor,
  });
  const period = anchored ?? periodIn;
  const zc = (z0 + z1) / 2;
  const atLevel = (parity) => (parity === 1 ? Math.max(1, columns - 1) : columns);

  if (anchor) {
    // Every row runs border to border and the stagger fills the gaps at the
    // ends, so nothing needs to be bolted on: clip the lot and the borders
    // themselves cut the halves and the quarters.
    const cutters = [];
    for (let r = 0; r < rows; r++) {
      const n = atLevel(r % 2);
      const y = -halfY + r * pitchY;
      const x0 = r % 2 === 1 ? -halfX + period / 2 : -halfX;
      for (let i = 0; i < n; i++) cutters.push(prism.translate(x0 + i * period, y, zc));
    }
    const clip = Manifold.cube([2 * halfX + 0.1, 2 * halfY + 0.1, z1 - z0 + 20], true)
      .translate(0, 0, zc);
    return Manifold.union(cutters).intersect(clip);
  }

  const cutters = [];
  let halved = false;
  for (let r = 0; r < rows; r++) {
    const n = r % 2 === 1 ? Math.max(1, columns - 1) : columns;
    const y = rows > 1 ? (r - (rows - 1) / 2) * pitchY : 0;
    for (let i = 0; i < n; i++) {
      cutters.push(prism.translate((i - (n - 1) / 2) * period, y, zc));
    }
    if (edgeHalves && n < columns) {
      halved = true;
      const u = (columns / 2) * period;
      cutters.push(prism.translate(u, y, zc), prism.translate(-u, y, zc));
    }
  }
  if (edgeHalves) {
    // The rows stop short of the other two borders, where the pattern's outer
    // row only reaches the border at its points. Close them the same way the
    // walls close against the bands: the row that would continue the lattice,
    // on the opposite stagger, clipped at the border.
    for (const [sign, parity] of [[-1, 1], [1, rows % 2]]) {
      const n = atLevel(parity);
      const y = sign * halfY;
      halved = true;
      for (let i = 0; i < n; i++) {
        cutters.push(prism.translate((i - (n - 1) / 2) * period, y, zc));
      }
    }
    // Those two treatments do not meet: the x closers sit on the staggered rows,
    // and the border rows stop half a period short of them, so each corner of a
    // panel is left as a solid patch however small the struts get. Carry the
    // lattice one cell further out along the diagonal, to the closers' own u, and
    // the clip turns it into a quarter diamond at every corner.
    if (columns > 1) {
      const u = (columns / 2) * period;
      for (const sy of [-1, 1]) {
        for (const sx of [-1, 1]) cutters.push(prism.translate(sx * u, sy * halfY, zc));
      }
    }
  }

  const holes = Manifold.union(cutters);
  if (!halved) return holes;
  // A half diamond must not eat into the solid border that carries the panel's
  // edge, so clip the cutters to the zone on all four sides.
  const clip = Manifold.cube([2 * halfX + 0.1, 2 * halfY + 0.1, z1 - z0 + 20], true).translate(0, 0, zc);
  return holes.intersect(clip);
}

/** How many part-diamonds the edge treatment cuts on one panel. */
export function plateHalfCount({ holeSize, period, halfX, halfY, anchor = false }) {
  const { columns, rows, pitchY, period: p } = plateCounts({
    holeSize, period, halfX, halfY, anchor,
  });
  if (anchor) {
    // Count the cells that sit on a border, whichever border it is.
    let n = 0;
    for (let r = 0; r < rows; r++) {
      const count = r % 2 === 1 ? Math.max(1, columns - 1) : columns;
      const y = -halfY + r * pitchY;
      const x0 = r % 2 === 1 ? -halfX + p / 2 : -halfX;
      for (let i = 0; i < count; i++) {
        const x = x0 + i * p;
        if (Math.abs(Math.abs(x) - halfX) < 1e-6 || Math.abs(Math.abs(y) - halfY) < 1e-6) n++;
      }
    }
    return n;
  }
  const atLevel = (parity) => (parity === 1 ? Math.max(1, columns - 1) : columns);
  let n = atLevel(1) + atLevel(rows % 2);
  if (columns > 1) n += 2 * Math.floor(rows / 2) + 4; // closers, and a quarter each corner
  return n;
}

/** Count the diamonds a wall pair or panel will end up with. */
export function countColumns(fl, rows) {
  let n = 0;
  for (let r = 0; r < rows; r++) n += fl.offsets(r).length;
  return n;
}

// --- square holes ----------------------------------------------------------
// A square opening is not self-supporting: its top edge is a bridge across the
// full width of the hole, where a 45 degree diamond's members all lean. So this
// style is a different trade, not a different drawing of the same one, and the
// thing to keep small is the opening.

/**
 * Fill each span with whole square openings: `n * hole + (n + 1) * member`. The
 * same member runs against the frame at both ends, so the frame reads as one of
 * the pattern's own members rather than as a margin, every opening is whole, and
 * nothing is left as a partial cell for a cut plane to slice into a stub.
 *
 * One opening size is shared by both wall pairs and both axes, or the cells stop
 * being squares. Uprights and rails are separate widths, so the two can be dialled
 * on their own; the count in each direction is the one nearest the requested
 * pitch, and the member absorbs whatever that leaves over.
 */
export function squareSpans({ spanW, spanD, spanZ, holeSize, strutV, strutH }) {
  const colsW = Math.max(1, Math.round((spanW - strutV) / (holeSize + strutV)));
  const colsD = Math.max(1, Math.round((spanD - strutV) / (holeSize + strutV)));
  const rows = Math.max(1, Math.round((spanZ - strutH) / (holeSize + strutH)));
  const hole = Math.min(
    (spanW - (colsW + 1) * strutV) / colsW,
    (spanD - (colsD + 1) * strutV) / colsD,
    (spanZ - (rows + 1) * strutH) / rows,
  );
  if (!(hole > 1)) {
    throw new Error(
      `No room for ${holeSize} mm square holes in that span — `
      + 'shrink the members, the wall or the bands.',
    );
  }
  const member = (span, n) => (span - n * hole) / (n + 1);
  const axis = (n, m) => ({ n, member: m, pitch: hole + m });
  return {
    hole,
    width: axis(colsW, member(spanW, colsW)),
    depth: axis(colsD, member(spanD, colsD)),
    vertical: axis(rows, member(spanZ, rows)),
  };
}

/**
 * Square cutters through all four walls as one solid. The grid is symmetric about
 * each wall's centre line, so one quarter copied round by a half turn covers the
 * other pair and the back.
 */
export function squareWallHoles(Manifold, L) {
  const S = L.square;
  const through = L.wall + 4;
  const front = Manifold.cube([S.hole, through, S.hole], true);
  const side = Manifold.cube([through, S.hole, S.hole], true);
  const x0 = -L.innerHalfW + S.width.member + S.hole / 2;
  const y0 = -L.innerHalfD + S.depth.member + S.hole / 2;
  const cutters = [];
  for (let r = 0; r < S.vertical.n; r++) {
    const z = L.zoneBottom + S.vertical.member + S.hole / 2 + r * S.vertical.pitch;
    for (let c = 0; c < S.width.n; c++) {
      cutters.push(front.translate(x0 + c * S.width.pitch, L.halfD, z));
    }
    for (let c = 0; c < S.depth.n; c++) {
      cutters.push(side.translate(L.halfW, y0 + c * S.depth.pitch, z));
    }
  }
  if (!cutters.length) return null;
  const quarter = Manifold.union(cutters);
  return Manifold.union([quarter, quarter.rotate(0, 0, 180)]);
}

/** How the square openings fall across a panel's own border. */
export function squarePanelSpan(halfX, halfY, hole, strutX, strutY) {
  const n = Math.max(1, Math.round((2 * halfX - strutX) / (hole + strutX)));
  const m = Math.max(1, Math.round((2 * halfY - strutY) / (hole + strutY)));
  const sx = (2 * halfX - n * hole) / (n + 1);
  const sy = (2 * halfY - m * hole) / (m + 1);
  return {
    n, m, sx, sy, pitchX: hole + sx, pitchY: hole + sy,
    // A member under a nozzle width is a hairline, so the panel declines the
    // pattern rather than printing one.
    usable: sx > 1 && sy > 1,
  };
}

/** Square cutters through a horizontal panel. Whole cells inside its border. */
export function squarePlateHoles(Manifold, { hole, halfX, halfY, span, z0, z1 }) {
  // A missing or degenerate opening would hand the boolean a zero-size cube,
  // which comes back as an empty solid rather than an error.
  if (!(hole > 0.5) || !span || !span.usable) return null;
  const prism = Manifold.cube([hole, hole, z1 - z0 + 4], true);
  const x0 = -halfX + span.sx + hole / 2;
  const y0 = -halfY + span.sy + hole / 2;
  const zc = (z0 + z1) / 2;
  const cutters = [];
  for (let r = 0; r < span.m; r++) {
    for (let c = 0; c < span.n; c++) {
      cutters.push(prism.translate(x0 + c * span.pitchX, y0 + r * span.pitchY, zc));
    }
  }
  return cutters.length ? Manifold.union(cutters) : null;
}
