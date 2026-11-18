import { init } from './stl.mjs';
import {
  faceLayout, wallHoles, plateHoles, plateCounts, countColumns, wallHalfCount, plateHalfCount,
  notchSolid, halfDiamondRows, squareSpans, squareWallHoles, squarePlateHoles, squarePanelSpan,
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
  // The square style's two member directions can be dialled apart: uprights (the
  // vertical bars, measured across) and rails (the horizontal bars, measured up
  // the wall). 0 means "the same as strut", which is what the diamond styles use.
  strutV: 0,
  strutH: 0,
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
  holeStyle: 'diamond', // 'diamond' (self-supporting diagonals) or 'square'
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
  cornerPost: 1,
  bottomBand: 0,
  topBand: 2,
  panelAnchor: true,
  plugChamfer: 0.5,
};

// The same box with square windows. A square opening's top edge is a bridge
// across its whole width, where the diamond's members all lean, so the opening is
// the dial that matters: 8 mm keeps every bridge short enough that PLA should
// span it on a 1.6 mm wall, and the page says plainly that this is the one thing
// the style asks of the printer. The grid is fitted with a member of the strut
// width against the frame at every edge, so the lattice is joined to the base and
// the rim by construction — there is no bisected cell to hang off a band.
export const SQUARE_DEFAULTS = {
  wall: 1.6,
  base: 1.6,
  holeSize: 8,
  strut: 3,
  strutV: 3,
  strutH: 3,
  cornerPost: 0,
  bottomBand: 0,
  topBand: 2,
  panelAnchor: true,
  edgePattern: true,
  edgeHalves: false,
  plugChamfer: 0.5,
  // The dip drops whole bays of windows and its flanks sit on upright centres, so
  // it needs no ring to keep the lattice off it — the boundary is already one of
  // the pattern's own members.
  notchWidth: 32,
  notchBorder: 0,
  holeStyle: 'square',
};

export function flushLayout(input = {}) {
  // The edge style carries its own defaults, so `--shape=edge` with no overrides
  // is the light configuration and not the flush one.
  const src = { ...input };
  // The square style layers over the edge ones: it is the same box, and
  // SQUARE_DEFAULTS is applied first so its own numbers win where they differ.
  if (src.holeStyle === 'square') {
    for (const [k, v] of Object.entries(SQUARE_DEFAULTS)) {
      if (src[k] === undefined || src[k] === '') src[k] = v;
    }
  }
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
    } else if (k === 'holeStyle') {
      p[k] = src[k] === 'square' ? 'square' : 'diamond';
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
  // A square grid has no half to offer a band: its windows are whole and the
  // member between two of them runs into the frame at full width, so the grid is
  // fitted between the bands with one of its own members against each. That is
  // the whole reason this style needs no end treatment — the joint is the
  // pattern's own material rather than a cell something has to bisect.
  const square = p.holeStyle === 'square';
  // Uprights and rails follow `strut` unless they have been dialled apart.
  const strutV = p.strutV > 0 ? p.strutV : p.strut;
  const strutH = p.strutH > 0 ? p.strutH : p.strut;
  const squareGrids = square
    ? squareSpans({
      spanW: 2 * innerHalfW,
      spanD: 2 * innerHalfD,
      spanZ: zoneHeight,
      holeSize: p.holeSize,
      strutV,
      strutH,
    })
    : null;
  const rowPitch = square ? squareGrids.vertical.pitch : zoneHeight / steps;
  const rows = square ? squareGrids.vertical.n : steps - 1;
  const firstRowZ = square
    ? zoneBottom + squareGrids.vertical.member + squareGrids.hole / 2
    : zoneBottom + rowPitch;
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
  const baseInset = square
    // The square panel's own end member is its border, so the inset only has to
    // clear the wall standing on it.
    ? p.wall
    : (p.edgePattern
      ? (p.panelAnchor ? Math.max(p.wall, p.strut + 0.6) : p.wall)
      : p.panelInset);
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
    if (square) {
      // Same opening as the walls, so the panels read as the same material; the
      // member beside it refits to whatever the border leaves.
      const span = squarePanelSpan(halfX, halfY, squareGrids.hole, strutV, strutH);
      return {
        period: squareGrids.hole + span.sx, holeSize: squareGrids.hole,
        halfX, halfY, usable: span.usable, square: span,
      };
    }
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
    if (square) {
      // The square grid takes a different dip: whole bays of windows, dropped from
      // the top row down. Its floor lands on the rail below the row and its flanks
      // land on upright centres, so every window it covers goes whole — nothing is
      // half cut and no upright is left standing over the opening. A sloped flank
      // through a rectilinear grid does both of those things, which is what made
      // the hexagonal dip read as damage here.
      const S = squareGrids;
      const maxHalf = innerHalfW - S.width.member; // keep the corner member whole
      // The flank has to bisect an upright, not sit between two of them: then
      // every window the dip covers is whole and every window outside it is whole
      // too. Candidate flanks are therefore the upright centres, and the dip takes
      // whichever is nearest the width asked for. Deriving the bay count from that
      // keeps it right whether the grid has an odd or an even number of columns —
      // an even count is centred on a member, so an odd number of bays would cut
      // the two windows beside the middle in half.
      const x0w = -innerHalfW + S.width.member + S.hole / 2;
      const windowAt = Array.from({ length: S.width.n }, (_, c) =>
        Math.abs(x0w + c * S.width.pitch));
      const flankAt = [...windowAt.map((x) => x + S.width.pitch / 2),
        innerHalfW - S.width.member / 2];
      const wantHalf = Math.max(0, p.notchWidth) / 2;
      const options = flankAt
        .filter((f) => f <= maxHalf)
        .map((f) => ({ f, bays: windowAt.filter((x) => x < f).length }))
        .filter((o) => o.bays >= 1);
      const pick = options.length
        ? options.reduce((a, b) => (Math.abs(b.f - wantHalf) < Math.abs(a.f - wantHalf) ? b : a))
        : { f: S.width.pitch / 2, bays: 1 };
      const halfWidth = pick.f;
      const bays = pick.bays;
      // How many window rows to drop: the dial picks the nearest one that leaves a
      // row above the floor, and the floor is always the bottom of a window row.
      const railH = S.vertical.member;
      const want = Math.max(0, p.notchDepth - p.topBand - railH);
      let dropRows = Math.max(1, Math.round(want / (S.hole + railH)));
      dropRows = Math.min(dropRows, Math.max(1, S.vertical.n - 1));
      const floorZ = firstRowZ + (S.vertical.n - dropRows) * S.vertical.pitch - S.hole / 2;
      notch = {
        shape: 'rect',
        depth: p.height - floorZ,
        halfWidth,
        bottomHalf: halfWidth,
        slope: 90,
        bays,
        rows: dropRows,
        border: Math.max(0, p.notchBorder),
        floorZ,
        y: -halfD,
      };
    } else {
      const depth = Math.max(0.5, Math.min(p.notchDepth, p.height - p.base - 2));
      const halfWidth = Math.max(1, Math.min(p.notchWidth, 2 * (innerHalfW - cornerPost - 1))) / 2;
      const slope = Math.max(20, Math.min(p.notchSlope, 85)); // flanks, degrees off the floor
      const bottomHalf = Math.max(0, halfWidth - depth / Math.tan((slope * Math.PI) / 180));
      notch = {
        shape: 'hex',
        depth,
        halfWidth,
        bottomHalf,
        slope,
        border: Math.max(0, p.notchBorder),
        floorZ: p.height - depth,
        y: -halfD,
      };
    }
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
    style: square ? 'square' : (p.edgePattern ? 'edge' : 'flush'),
    halfW, halfD, innerHalfW, innerHalfD,
    wallClipW, wallClipD, closersW, closersD,
    // The square grid's opening absorbs the counts' remainder, so it is the one
    // actually cut — report that rather than the size that was asked for.
    wallHoleSize: square ? squareGrids.hole : wallHoleSize,
    square: squareGrids,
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

  const wallCut = L.square ? squareWallHoles(Manifold, L) : wallHoles(Manifold, L);
  let box = body.subtract(wallCut.intersect(band));

  const panelArgs = {
    holeSize: L.panel.base.holeSize,
    period: L.panel.base.period,
    halfX: L.panel.base.halfX,
    halfY: L.panel.base.halfY,
    edgeHalves: L.edgeHalves,
    anchor: L.panelAnchor,
    square: L.panel.base.square,
  };
  const lidPanelArgs = {
    ...panelArgs,
    holeSize: L.panel.lid.holeSize,
    period: L.panel.lid.period,
    halfX: L.panel.lid.halfX,
    halfY: L.panel.lid.halfY,
    square: L.panel.lid.square,
  };
  const panelOpen = L.panel.usable;
  const plateCut = (args, z0, z1) => (L.square
    ? squarePlateHoles(Manifold, {
      hole: L.square.hole,
      halfX: args.halfX,
      halfY: args.halfY,
      span: args.square,
      z0,
      z1,
    })
    : plateHoles(Manifold, { ...args, z0, z1 }));

  if (L.basePattern && panelOpen) {
    const cut = plateCut(panelArgs, 0, L.base);
    if (cut) box = box.subtract(cut);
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
    const cut = plateCut(lidPanelArgs, H, H + L.lidThickness);
    if (cut) lid = lid.subtract(cut);
  }

  // Square holes are counted cell by cell; a diamond layout is counted off the
  // wall pair, which is staggered and clipped by the frame.
  const wallCount = L.square
    ? 2 * (L.square.width.n + L.square.depth.n) * L.square.vertical.n
    : 2 * countColumns(L.alongWidth, L.rows) + 2 * countColumns(L.alongDepth, L.rows);
  const squarePanelCount = (span) => (span && span.usable ? span.n * span.m : 0);
  const baseCount = L.square
    ? squarePanelCount(L.panel.base.square)
    : (panelOpen ? plateCounts(panelArgs).count : 0);
  const lidCount = L.square
    ? squarePanelCount(L.panel.lid.square)
    : (L.panel.lidUsable ? plateCounts(lidPanelArgs).count : 0);

  const baseOn = L.basePattern && panelOpen;
  const lidOn = L.lidPattern && L.panel.lidUsable;
  // A square grid has no half or quarter cells to report: every opening is whole
  // and the frame is one of the pattern's own members.
  let edgeHalves = 0;
  if (!L.square && L.edgeHalves) {
    const baseHalves = plateHalfCount(panelArgs);
    const lidHalves = plateHalfCount(lidPanelArgs);
    edgeHalves = wallHalfCount(L) + (baseOn ? baseHalves : 0) + (lidOn ? lidHalves : 0);
  }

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
      columnsWidth: L.square ? L.square.width.n : L.alongWidth.columns,
      columnsDepth: L.square ? L.square.depth.n : L.alongDepth.columns,
      holeSize: L.holeSize,
      // A 45 degree diamond's member measures its width times root two across;
      // a square grid's members are the width itself.
      strut: L.square
        ? (L.square.width.member + L.square.depth.member + L.square.vertical.member) / 3
        : ((L.alongWidth.period - L.holeSize) + (L.alongDepth.period - L.holeSize)) / 2 / Math.SQRT2,
      grams: parts.reduce((a, p) => a + p.grams, 0),
      volumeMm3: parts.reduce((a, p) => a + p.volumeMm3, 0),
    },
  };
}

export function flushFilenames(L) {
  const f = (n) => String(Math.round(n * 10) / 10);
  // The cut grid, a trimmed lid border and an anchored panel grid are all
  // different geometry at the same nominal size, so each gets its own name.
  const style = L.square
    ? `square${L.lidBorder > 0 ? `-lb${f(L.lidBorder)}` : ''}`
    : `${L.style || 'flush'}${L.clipPattern ? '-cut' : ''}`
      + `${L.lidBorder > 0 ? `-lb${f(L.lidBorder)}` : ''}`
      + `${L.panelAnchor ? '-anchor' : ''}`;
  const base = `${style}-${f(L.width)}x${f(L.depth)}-h${f(L.height)}-hole${f(L.holeSize)}`;
  return { box: `${base}-box.stl`, lid: `${base}-lid.stl` };
}
