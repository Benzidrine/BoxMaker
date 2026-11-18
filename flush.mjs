import { init } from './stl.mjs';
import {
  faceLayout, wallHoles, plateHoles, plateCounts, countColumns, wallHalfCount, plateHalfCount,
  notchSolid, halfDiamondRows,
} from './lattice.mjs';

// A box whose lid sits flush on the rim and grips the bore, with the diamond
// lattice cut through the base and the lid as well as the walls. The perforated
// lid plate is what makes it springy enough to pop off.
export const FLUSH_DEFAULTS = {
  width: 80, // outside size along X, mm
  depth: 80, // outside size along Y, mm
  height: 60, // box height without the lid, mm
  wall: 2,
  base: 2,
  holeSize: 10, // diamond long diagonal, mm
  strut: 3, // material width between diamonds, mm
  cornerPost: 4, // solid width kept at each corner, mm
  bottomBand: 6,
  topBand: 3,
  panelInset: 7, // solid border around the base and lid lattices, mm
  lidBorder: 0, // 0 = whatever the plug ring needs; set it to trim the plate's border
  lidThickness: 2,
  lidGap: 0.15, // plug clearance to the bore, per side, mm
  // The lid's plate is drawn this far above the rim rather than on it. Two parts
  // that meet on a plane export as coincident surfaces, and a slicer that unions
  // or repairs the pair draws lines along the contact and clips what is beside it.
  lidClear: 0.2,
  plugThickness: 1.4,
  plugDepth: 5,
  // A sharp 90 degree convex corner prints oversize, so the plug's four corners
  // bind in the bore before the flats touch. Chamfered back by this much they
  // clear, and the flats still set the fit.
  plugChamfer: 1.5,
  nubProud: 0.35, // how far the grip nubs stand out of the plug (0 removes them)
  nubWidth: 12,
  nubHeight: 1.6,
  gripNotch: true, // dip in the front wall's top edge, to hook the lid up by hand
  notchWidth: 26,
  notchDepth: 7,
  notchSlope: 60, // dip flanks, degrees off its floor — lower is a wider flat bottom
  notchBorder: 3, // solid ring kept round the dip, so the lattice stops at it
  basePattern: true,
  lidPattern: true,
  panelAnchor: false, // panel grid laid node-on-border, so its corners are quarters
  edgeHalves: true, // half diamonds where a staggered row meets the corner post
  edgePattern: false, // run the lattice to the frame: no corner posts, no panel border
  clipPattern: false, // lay the grid at its own spacing and let the frame cut it
  segments: 64,
};

const num = (input, key) => {
  const v = Number(input[key]);
  return Number.isFinite(v) ? v : FLUSH_DEFAULTS[key];
};

const bool = (input, key) => {
  const v = input[key];
  if (v === undefined || v === '') return Boolean(FLUSH_DEFAULTS[key]);
  return !(v === 'false' || v === '0' || v === false || v === 0);
};

// The edge style's own starting point: the same box with the lattice laid out as
// if the corner were not there and trimmed by the frame, so the shell and struts
// go as thin as still prints. 11 mm diamonds carry five columns a wall — the same
// rhythm as the flush box, which is what makes the trimmed corners read as half
// diamonds rather than chopped lumps. 15.5 mm is the lightest setting (36.6 g) but
// only four columns, and the corner cells are big enough to look chewed.
export const EDGE_DEFAULTS = {
  wall: 1.6,
  base: 1.6,
  holeSize: 11,
  strut: 3,
  cornerPost: 0,
  bottomBand: 0,
  topBand: 2,
  panelAnchor: true,
  plugChamfer: 0.5,
};

export function flushLayout(input = {}) {
  // The edge style carries its own defaults, so `--shape=edge` with no overrides
  // is the light configuration and not the flush one.
  const src = { ...input };
  if (bool(input, 'edgePattern')) {
    for (const [k, v] of Object.entries(EDGE_DEFAULTS)) {
      if (src[k] === undefined || src[k] === '') src[k] = v;
    }
  }
  const p = {};
  for (const k of Object.keys(FLUSH_DEFAULTS)) {
    if (k === 'basePattern' || k === 'lidPattern' || k === 'edgeHalves'
      || k === 'gripNotch' || k === 'edgePattern' || k === 'clipPattern'
      || k === 'panelAnchor') {
      p[k] = bool(src, k);
    } else p[k] = k === 'segments' ? Math.round(num(src, k)) : num(src, k);
  }

  const halfW = p.width / 2;
  const halfD = p.depth / 2;
  const innerHalfW = halfW - p.wall;
  const innerHalfD = halfD - p.wall;
  if (!(innerHalfW > 5) || !(innerHalfD > 5)) {
    throw new Error('Box is too small for that wall thickness.');
  }

  // The edge style runs the lattice to the frame instead of fitting it inside a
  // margin: the panel borders go, and the grid is still laid out as if the corner
  // were not there, so the frame trims the end diamonds with a straight cut
  // instead of meeting their tips exactly — a tip landing on the cut plane is a
  // knife wedge that will not print. `cornerPost` is how much frame is left.
  const cornerPost = p.cornerPost;
  const cut = p.edgePattern && p.clipPattern;
  // The walls are trimmed at the frame, so their layout is anchored to that trim
  // plane: the outer cell centre sits on it and the frame halves that cell, which
  // is what carries every strut into the corner post. Only the "cut the pattern"
  // mode keeps the old unfitted look, laying the grid out to the full inner face
  // and letting the frame slice wherever it lands.
  const wallClip = cut || p.edgeHalves;
  const fitPost = cut ? 0 : cornerPost;
  const alongWidth = faceLayout(innerHalfW, {
    ...p, cornerPost: fitPost, which: 'front', clip: wallClip,
  });
  const alongDepth = faceLayout(innerHalfD, {
    ...p, cornerPost: fitPost, which: 'side', clip: wallClip,
  });
  const wallClipW = cut ? innerHalfW - cornerPost : alongWidth.zoneHalf;
  const wallClipD = cut ? innerHalfD - cornerPost : alongDepth.zoneHalf;
  // One diamond size for all four walls, so the pattern reads as one material
  // even when the two spans round to slightly different cells.
  const wallHoleSize = (alongWidth.holeSize + alongDepth.holeSize) / 2;

  // Splitting the difference between the two wall spacings keeps the diagonal
  // struts off 45 degrees by the same small amount either way.
  const idealPitch = (alongWidth.period + alongDepth.period) / 4;

  const zoneBottom = p.base + p.bottomBand;
  const zoneTop = p.height - p.topBand;
  const zoneHeight = zoneTop - zoneBottom;
  if (!(zoneHeight > p.holeSize)) {
    throw new Error('No room for holes — reduce the bands or raise the box.');
  }
  // The rows run at the lattice's pitch and are cut short of each band, and the
  // bands clip the row that reaches them into flat-topped half diamonds — the
  // `▽` along the rim and the `△` along the base. That is the look to keep: the
  // grid is cut by the frame, so the mouth is a clean half and the border is a
  // member wide instead of swallowing the end row. A whole-diamond layout fills
  // those mouths into points and makes the rim strip 1.5x thicker, which reads as
  // the rims having closed over the pattern.
  //
  // Half diamonds at the top and bottom, held off the bands. A row centred on each
  // band face is cut by it into a half diamond, and the full rows start a whole
  // pitch inside so their openings never reach those faces. That leaves a member
  // between each pair of halves where the band has real width to hold on to.
  // Let the full rows reach the band as well and the halves' mouths merge into one
  // slot with no material along the band at all — the lattice then hangs off the
  // posts, which is what a border or a pad was trying to paper over.
  const steps = Math.max(2, Math.round(zoneHeight / idealPitch) + 1);
  const rowPitch = zoneHeight / steps;
  const rows = steps - 1;
  const firstRowZ = zoneBottom + rowPitch;
  const innerTop = firstRowZ + (rows - 1) * rowPitch;
  const wallEnd = 0;
  const topCut = 0;
  // Panels share the wall lattice's scale, so base and lid read as the same
  // material as the sides. The lid's border is wider than the base's in the edge
  // style: the plate has to stay solid over the whole plug ring, or the plug's top
  // is cut away and the lid stops gripping. That makes the lid's border the joint,
  // not the pattern — `lidBorder` overrides it anyway, which lets the lattice run
  // over the ring if the ring is doing the gripping on its own.
  // The base keeps a border of one strut when its grid is anchored. Anchoring
  // puts a cell centre on the border, so with only a wall's worth of border the
  // corner cell's tip runs into the wall's inner corner and the floor loses its
  // corner — the corner post ends up standing on almost nothing.
  const baseInset = p.edgePattern
    ? (p.panelAnchor ? Math.max(p.wall, p.strut + 0.6) : p.wall)
    : p.panelInset;
  const lidInset = p.lidBorder > 0
    ? p.lidBorder
    : (p.edgePattern ? p.wall + p.lidGap + p.plugThickness + 0.2 : p.panelInset);
  const wallPeriod = (alongWidth.period + alongDepth.period) / 2;
  // A panel whose grid is anchored to its borders has to hold a whole number of
  // cells across them, so its spacing is the border divided by that count. Fixing
  // the diamond instead would make the struts fat when the count falls short and
  // slivers when it overshoots; taking the strut as the fixed thing and letting the
  // diamond absorb the remainder keeps the pattern at the width that was asked for.
  const fitPanel = (halfX, halfY) => {
    if (!p.panelAnchor) {
      return { period: wallPeriod, holeSize: p.holeSize, halfX, halfY, usable: true };
    }
    const n = Math.max(2, Math.round((2 * halfX) / wallPeriod) + 1);
    const period = (2 * halfX) / (n - 1);
    const holeSize = Math.max(2, Math.min(period - 1, period - p.strut * Math.SQRT2));
    return {
      period, holeSize, halfX, halfY,
      usable: 2 * halfX >= holeSize + 2 && 2 * halfY >= holeSize + 2,
    };
  };
  const panel = {
    period: wallPeriod,
    halfX: halfW - baseInset,
    halfY: halfD - baseInset,
    lidHalfX: halfW - lidInset,
    lidHalfY: halfD - lidInset,
  };
  panel.base = fitPanel(panel.halfX, panel.halfY);
  panel.lid = fitPanel(panel.lidHalfX, panel.lidHalfY);
  panel.usable = panel.base.usable;
  panel.lidUsable = panel.lid.usable;

  const plug = {
    outerHalfW: innerHalfW - p.lidGap,
    outerHalfD: innerHalfD - p.lidGap,
  };
  plug.innerHalfW = plug.outerHalfW - p.plugThickness;
  plug.innerHalfD = plug.outerHalfD - p.plugThickness;
  if (!(plug.innerHalfW > 2) || !(plug.innerHalfD > 2)) {
    throw new Error('The lid plug leaves no opening — thin the plug or grow the box.');
  }

  // The nubs bear on the unperforated rim band. Put them lower down the plug and
  // the lattice's top half-row would leave them pressing on a hole for most of
  // their width, which is most of the grip gone.
  const nubZ0 = Math.max(
    p.height - p.plugDepth + 0.2,
    Math.min(zoneTop + p.topBand / 2, p.height - 0.6 - p.nubHeight / 2) - p.nubHeight / 2,
  );

  // A dip in the front wall's top edge so the lid can be hooked up by hand. It
  // is the lower half of a hexagon — a flat floor with straight flanks — rather
  // than an arc, so the floor is a level ledge instead of a curve that only
  // reaches full depth at one point. Through the wall it opens a pocket under
  // the lid plate's lip, which is the part there is nothing to grip.
  let notch = null;
  if (p.gripNotch) {
    const depth = Math.max(0.5, Math.min(p.notchDepth, p.height - p.base - 2));
    const halfWidth = Math.max(1, Math.min(p.notchWidth, 2 * (innerHalfW - cornerPost - 1))) / 2;
    const slope = Math.max(20, Math.min(p.notchSlope, 85)); // flanks, degrees off the floor
    const bottomHalf = Math.max(0, halfWidth - depth / Math.tan((slope * Math.PI) / 180));
    notch = {
      depth,
      halfWidth,
      bottomHalf,
      slope,
      border: Math.max(0, p.notchBorder),
      floorZ: p.height - depth,
      y: -halfD,
    };
  }

  // The closing diamonds of the staggered rows, as the frame will actually cut
  // them. A closer whose centre has landed at or past the trim line would only
  // nick it, so it is dropped rather than cut into a sliver.
  const closersW = halfDiamondRows(alongWidth, rows, {
    clip: wallClipW, holeSize: wallHoleSize, dropGrazing: wallClip,
  });
  const closersD = halfDiamondRows(alongDepth, rows, {
    clip: wallClipD, holeSize: wallHoleSize, dropGrazing: wallClip,
  });

  return {
    ...p,
    cornerPost,
    baseInset, lidInset,
    style: p.edgePattern ? 'edge' : 'flush',
    halfW, halfD, innerHalfW, innerHalfD,
    wallClipW, wallClipD, closersW, closersD, wallHoleSize,
    alongWidth, alongDepth,
    rows, rowPitch, firstRowZ, zoneBottom, zoneTop, topCut, wallEnd,
    innerTop, padBase: 0, padTop: 0,
    panel, plug, nubZ0, notch,
  };
}

const slab = (Manifold, w, d, z0, z1, cx = 0, cy = 0) =>
  Manifold.cube([w, d, z1 - z0], true).translate(cx, cy, (z0 + z1) / 2);

export async function buildFlush(input = {}) {
  const M = await init();
  const { Manifold } = M;
  const L = flushLayout(input);
  const H = L.height;

  const body = slab(Manifold, L.width, L.depth, 0, H).subtract(
    slab(Manifold, 2 * L.innerHalfW, 2 * L.innerHalfD, L.base, H + 1),
  );

  // The cutter is confined to the banded zone only — the rows already stop with a
  // tip on each band face, so clipping at the row centres (as the old layout did)
  // would slice those tips off and put the openings back against the bands.
  const band = slab(Manifold, L.width + 2, L.depth + 2,
    L.zoneBottom, L.zoneTop).subtract(
    slab(
      Manifold,
      2 * (L.innerHalfW - 1), 2 * (L.innerHalfD - 1),
      L.zoneBottom - 1, L.zoneTop + 1,
    ),
  );

  let box = body.subtract(wallHoles(Manifold, L).intersect(band));

  const panelArgs = {
    holeSize: L.panel.base.holeSize,
    period: L.panel.base.period,
    halfX: L.panel.base.halfX,
    halfY: L.panel.base.halfY,
    edgeHalves: L.edgeHalves,
    anchor: L.panelAnchor,
  };
  const lidPanelArgs = {
    ...panelArgs,
    holeSize: L.panel.lid.holeSize,
    period: L.panel.lid.period,
    halfX: L.panel.lid.halfX,
    halfY: L.panel.lid.halfY,
  };
  const panelOpen = L.panel.usable;

  if (L.basePattern && panelOpen) {
    box = box.subtract(plateHoles(Manifold, { ...panelArgs, z0: 0, z1: L.base }));
  }

  if (L.notch) {
    box = box.subtract(notchSolid(Manifold, L, { side: -1 }));
  }

  // --- lid -----------------------------------------------------------------
  const lidPlate = slab(Manifold, L.width, L.depth, H, H + L.lidThickness);
  const plug = slab(
    Manifold,
    2 * L.plug.outerHalfW, 2 * L.plug.outerHalfD,
    H - L.plugDepth, H,
  ).subtract(
    slab(
      Manifold,
      2 * L.plug.innerHalfW, 2 * L.plug.innerHalfD,
      H - L.plugDepth - 1, H + 1,
    ),
  );

  // The plug's outer corners are the one place where the print works against the
  // fit: a convex 90 degree corner is where the nozzle slows into the turn and
  // lays a bead wider than the wall, and the box's concave corner is its mirror,
  // so the lid binds on four corners with its flats still a clearance apart.
  // Chamfering each corner at 45 degrees takes that oversize out of the fit and
  // leaves the flats, which print true, to set it. The trim is capped just under
  // the plug's own thickness so the ring never comes to a point at its inner
  // corner.
  let plugRing = plug;
  if (L.plugChamfer > 0) {
    const c = Math.min(L.plugChamfer, L.plugThickness + 0.6);
    const triangle = Manifold.extrude([[0, 0], [-c, 0], [0, -c]], L.plugDepth + 2);
    const cuts = [];
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      cuts.push(
        triangle.scale([sx, sy, 1]).translate(
          sx * L.plug.outerHalfW, sy * L.plug.outerHalfD, H - L.plugDepth - 1,
        ),
      );
    }
    plugRing = plug.subtract(Manifold.union(cuts));
  }

  // Grip nubs: a shallow bead on each side of the plug. They stand further out
  // than the plug's clearance, so pressing the lid on loads the plug and holds
  // it by friction; the perforated plate is springy enough to pull it back off.
  const nubs = [];
  if (L.nubProud > 0) {
    const h = L.nubHeight;
    const embed = 0.4;
    const uOut = embed + L.nubProud;
    const profile = [[0, 0], [uOut, h * 0.25], [uOut, h * 0.75], [0, h]];
    const z0 = L.nubZ0;
    const faces = [
      { rot: 0, x: 0, y: -(L.plug.outerHalfD - embed) },
      { rot: 90, x: L.plug.outerHalfW - embed, y: 0 },
      { rot: 180, x: 0, y: L.plug.outerHalfD - embed },
      { rot: 270, x: -(L.plug.outerHalfW - embed), y: 0 },
    ];
    for (const f of faces) {
      nubs.push(
        Manifold.extrude([profile], L.nubWidth)
          .rotate(90, 0, -90) // profile u -> -Y, v -> +Z, extrusion -> -X
          .translate(L.nubWidth / 2, 0, 0)
          .rotate(0, 0, f.rot)
          .translate(f.x, f.y, z0),
      );
    }
  }

  let lid = Manifold.union([lidPlate, plugRing, ...nubs]);
  if (L.lidPattern && L.panel.lidUsable) {
    lid = lid.subtract(plateHoles(Manifold, { ...lidPanelArgs, z0: H, z1: H + L.lidThickness }));
  }

  const baseGrid = plateCounts(panelArgs);
  const lidGrid = plateCounts(lidPanelArgs);
  const baseCount = panelOpen ? baseGrid.count : 0;
  const lidCount = L.panel.lidUsable ? lidGrid.count : 0;
  const wallCount = 2 * countColumns(L.alongWidth, L.rows) + 2 * countColumns(L.alongDepth, L.rows);

  const baseOn = L.basePattern && panelOpen;
  const lidOn = L.lidPattern && L.panel.lidUsable;
  const baseHalves = L.edgeHalves ? plateHalfCount(panelArgs) : 0;
  const lidHalves = L.edgeHalves ? plateHalfCount(lidPanelArgs) : 0;
  const wallHalves = wallHalfCount(L);
  const edgeHalves = wallHalves + (baseOn ? baseHalves : 0) + (lidOn ? lidHalves : 0);

  // The lid is built where it seats and then lifted clear for export, so the two
  // files cannot share the rim plane. `lidInPlace` is kept for the fit checks.
  const lidInPlace = lid;
  const lidOut = L.lidClear > 0 ? lid.translate(0, 0, L.lidClear) : lid;

  const parts = [
    { id: 'box', manifold: box, mesh: box.getMesh(), volumeMm3: box.volume(), label: 'Box' },
    { id: 'lid', manifold: lidOut, mesh: lidOut.getMesh(), volumeMm3: lidOut.volume(), label: 'Lid' },
  ];
  for (const part of parts) part.grams = (part.volumeMm3 / 1000) * 1.24;

  return {
    layout: L,
    parts,
    lidInPlace,
    stats: {
      diamonds: wallCount + (baseOn ? baseCount : 0) + (lidOn ? lidCount : 0),
      wallDiamonds: wallCount,
      panelDiamonds: baseCount,
      baseDiamonds: baseCount,
      lidDiamonds: lidCount,
      edgeHalves,
      basePattern: baseOn,
      lidPattern: lidOn,
      rows: L.rows,
      columnsWidth: L.alongWidth.columns,
      columnsDepth: L.alongDepth.columns,
      holeSize: L.holeSize,
      strut: ((L.alongWidth.period - L.holeSize) + (L.alongDepth.period - L.holeSize)) / 2 / Math.SQRT2,
      grams: parts.reduce((a, p) => a + p.grams, 0),
      volumeMm3: parts.reduce((a, p) => a + p.volumeMm3, 0),
    },
  };
}

export function flushFilenames(L) {
  const f = (n) => String(Math.round(n * 10) / 10);
  // The cut grid, a trimmed lid border and an anchored panel grid are all
  // different geometry at the same nominal size, so each gets its own name.
  const style = `${L.style || 'flush'}${L.clipPattern ? '-cut' : ''}`
    + `${L.lidBorder > 0 ? `-lb${f(L.lidBorder)}` : ''}`
    + `${L.panelAnchor ? '-anchor' : ''}`;
  const base = `${style}-${f(L.width)}x${f(L.depth)}-h${f(L.height)}-hole${f(L.holeSize)}`;
  return { box: `${base}-box.stl`, lid: `${base}-lid.stl` };
}
