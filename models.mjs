import { build as buildCup, stlFilename as cupFilename } from './cup.mjs';
import { buildBox, boxFilenames } from './box.mjs';
import { buildFlush, flushFilenames } from './flush.mjs';
import { buildVase, vaseFilenames } from './vase.mjs';

const grams = (v) => (v / 1000) * 1.24;
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
// The bead and the clearances move in 0.05 mm steps, so they need a second
// decimal or the summary reports a width nobody asked for.
const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);

export async function makeModel(shape, params) {
  if (shape === 'vase') {
    const { parts, layout: L, stats } = await buildVase(params);
    const names = vaseFilenames(L);
    return {
      shape,
      parts: parts.map((p) => ({
        id: p.id,
        label: p.label,
        filename: names[p.id],
        mesh: p.mesh,
        grams: p.grams,
      })),
      summary: [
        ['Box', `${f1(L.width)} x ${f1(L.depth)} x ${f1(L.height)} mm`],
        ['Valleys', `${f1(L.valleyW)} x ${f1(L.valleyD)} mm across`],
        ['Teeth', `${stats.teeth} around, ${f1(L.pitch)} mm pitch, `
          + `${f1(L.toothDepth)} mm deep`],
        ['Wall', `one ${f2(L.bead)} mm bead, floor ${f1(L.floor)} mm`],
        ['Folds', `${f1(stats.foldAngle)} deg, rounded to ${f2(L.foldRadius)} mm`],
        ['Skirt', `${f2(L.capGap)} mm gap, ${f1(L.capSkirt)} mm deep`],
        ['Tongue', L.capTongue > 0
          ? `${f1(L.capTongue)} mm into the bore, ${f2(Math.abs(L.tongueGap))} mm `
            + `${L.tongueGap < 0 ? 'press per side' : 'clearance per side'}`
          : 'none'],
        // Worth its own line: parts that meet on a plane export as coincident
        // faces, and a slicer clips the geometry next to the contact.
        ['Cap seating', `${f2(L.capLift)} mm above the rim, so the two parts share `
          + 'no surface'],
        // And the download is a print layout, not an assembly: the tongue presses
        // into the wall on purpose, so the two files must not be loaded together
        // in the positions the model draws them.
        ['Layout', `the cap is laid out ${f1(L.capShiftY)} mm beside the box, so the `
          + 'two files never overlap'],
        ['Print', 'the box in spiral vase mode, the cap normally'],
        ['Material', `${f1(stats.grams)} g PLA`],
      ],
    };
  }

  if (shape === 'flush' || shape === 'edge' || shape === 'square') {
    const square = shape === 'square';
    const edge = shape === 'edge' || square;
    const build = square
      ? { ...params, holeStyle: 'square' }
      : (edge ? { ...params, edgePattern: true } : params);
    const { parts, layout: L, stats } = await buildFlush(build);
    const names = flushFilenames(L);
    const panels = [stats.basePattern ? 'base' : null, stats.lidPattern ? 'lid' : null]
      .filter(Boolean);
    const perPanel = [stats.basePattern ? `${stats.baseDiamonds} base` : null,
      stats.lidPattern ? `${stats.lidDiamonds} lid` : null].filter(Boolean);
    const shared = [
      ['Box', `${f1(L.width)} x ${f1(L.depth)} x ${f1(L.height)} mm`],
      ['Lid', `${f1(L.width)} x ${f1(L.depth)} mm, ${f1(L.plugDepth)} mm plug`],
      ['Plug corners', L.plugChamfer > 0 ? `${f1(L.plugChamfer)} mm chamfer at 45 deg` : 'sharp'],
      ['Lid border', `${f1(L.halfW - L.panel.lidHalfX)} mm, `
        + `${L.lidBorder > 0 ? 'set' : 'the plug ring'}`],
      // Two parts drawn meeting on a plane export as coincident surfaces, and a
      // slicer then cannot tell which side of the contact is material.
      ...(L.lidClear > 0
        ? [['Lid seating', `${f2(L.lidClear)} mm above the rim in the download, so `
          + 'the two parts share no surface']]
        : []),
    ];
    if (square) {
      const S = L.square;
      return {
        shape,
        parts: parts.map((p) => ({
          id: p.id,
          label: p.label,
          filename: names[p.id],
          mesh: p.mesh,
          grams: p.grams,
        })),
        summary: [
          ...shared,
          ['Wall / base', `${f1(L.wall)} / ${f1(L.base)} mm`],
          // The opening is what the print has to span, so report it as the bridge
          // it is rather than only as a size.
          ['Openings', `${stats.diamonds} whole squares, ${f1(S.hole)} mm`
            + ` (${stats.wallDiamonds} walls${perPanel.length ? `, ${perPanel.join(', ')}` : ''})`],
          ['Members', `${f1(S.width.member)} wide, ${f1(S.vertical.member)} between rows`],
          ['Bridge', `${f1(S.hole)} mm across the top edge of every opening`],
          ['Grid', `${S.width.n} x ${S.vertical.n} on the front, `
            + `${S.depth.n} x ${S.vertical.n} on the side, no part cells`],
          ['Hole pattern', panels.length ? panels.join(' + ') : 'walls only'],
          ['Grip nubs', L.nubProud > 0 ? `${f1(L.nubProud)} mm, four of them` : 'none'],
          // The square dip is grid-aligned: it drops whole windows, so report what
          // it took rather than a width and a depth it may not have honoured.
          ['Finger dip', L.notch
            ? `${L.notch.bays} bays of the top row (${f1(2 * L.notch.halfWidth)} wide), `
              + `${f1(L.notch.depth)} deep, floor on a rail`
            : 'none'],
          ['Material', `${f1(stats.grams)} g PLA`],
        ],
      };
    }
    return {
      shape,
      parts: parts.map((p) => ({
        id: p.id,
        label: p.label,
        filename: names[p.id],
        mesh: p.mesh,
        grams: p.grams,
      })),
      summary: [
        ['Box', `${f1(L.width)} x ${f1(L.depth)} x ${f1(L.height)} mm`],
        ['Lid', `${f1(L.width)} x ${f1(L.depth)} mm, ${f1(L.plugDepth)} mm plug`],
        ['Plug corners', L.plugChamfer > 0 ? `${f1(L.plugChamfer)} mm chamfer at 45 deg` : 'sharp'],
        ['Lid border', `${f1(L.halfW - L.panel.lidHalfX)} mm, `
          + `${L.lidBorder > 0 ? 'set' : 'the plug ring'}`],
        // Two parts drawn meeting on a plane export as coincident surfaces, and a
        // slicer then cannot tell which side of the contact is material.
        ...(L.lidClear > 0
          ? [['Lid seating', `${f2(L.lidClear)} mm above the rim in the download, so `
            + 'the two parts share no surface']]
          : []),
        ['Panel grid', L.panelAnchor
          ? 'anchored to the borders, so the corners are quarters'
          : 'fitted, corners cut where the closers reach'],
        ['Wall / base', `${f1(L.wall)} / ${f1(L.base)} mm`],
        ['Diamonds', `${stats.diamonds} (${stats.wallDiamonds} walls`
          + `${perPanel.length ? `, ${perPanel.join(', ')}` : ''})`],
        ['Edge halves', stats.edgeHalves ? `${stats.edgeHalves} half diamonds` : 'none'],
        ['Hole pattern', panels.length ? panels.join(' + ') : 'walls only'],
        ['Corner posts', edge ? `${f1(L.cornerPost)} mm, trimming the lattice` : `${f1(L.cornerPost)} mm`],
        ['Pattern fit', edge
          ? (L.clipPattern
            ? 'grid laid at its own spacing, cut by the frame'
            : (L.edgeHalves
              ? 'walls anchored to the trim plane, panels fitted'
              : 'grid fitted, then trimmed by the frame'))
          : 'fitted inside a border'],
        // The walls are anchored to the trim plane, so their diamond takes up
        // whatever the span leaves over. Say so when it is not the size asked
        // for, rather than letting the hole field imply it is.
        ...(Math.abs(L.wallHoleSize - L.holeSize) > 0.05
          ? [['Wall diamond', `${f1(L.wallHoleSize)} mm, to hold the ${f1(L.strut)} mm strut`]]
          : []),
        // Half diamonds at the base and the rim, cut by the bands themselves, with
        // a full-width member between each pair so the bands have something to hold.
        ['Wall rows', `${L.rows} rows between half diamonds at both bands`],
        ['Grip nubs', L.nubProud > 0 ? `${f1(L.nubProud)} mm, four of them` : 'none'],
        ['Finger dip', L.notch
          ? `${f1(2 * L.notch.halfWidth)} wide, ${f1(L.notch.depth)} deep, flat bottom`
            + `, ${f1(L.notch.border)} ring in the front rim`
          : 'none'],
        ['Material', `${f1(stats.grams)} g PLA`],
      ],
    };
  }

  if (shape === 'box') {
    const { parts, layout: L, stats } = await buildBox(params);
    const names = boxFilenames(L);
    return {
      shape,
      hinge: { y: L.hinge.y, z: L.hinge.z },
      parts: parts.map((p) => ({
        id: p.id,
        label: p.label,
        filename: names[p.id],
        mesh: p.mesh,
        grams: p.grams,
      })),
      summary: [
        ['Box', `${f1(L.width)} x ${f1(L.depth)} x ${f1(L.height)} mm`],
        ['Lid', `${f1(L.width + 2 * L.lidOverhang)} x ${f1(L.depth + 2 * L.lidOverhang)} mm`],
        ['Wall / base', `${f1(L.wall)} / ${f1(L.base)} mm`],
        ['Diamonds', `${stats.diamonds} (${stats.rows} rows; ${stats.columnsWidth} front, ${stats.columnsDepth} side, ${f1(L.holeSize)} mm)`],
        ['Edge halves', stats.edgeHalves ? `${stats.edgeHalves} half diamonds` : 'none'],
        ['Struts', `${f1(stats.strut)} mm`],
        ['Hinge pin', `${f1(L.pinDiameter)} mm, ${L.hinge.lugX.length} lugs`],
        ['Front nub', L.nub.depth > 0 ? `${f1(L.nub.depth)} mm proud` : 'none'],
        // The plate is drawn above the rim and the skirt grown to meet it, so the
        // two files do not share the plane the lid used to rest on.
        ['Lid seating', `${f2(L.lidClear)} mm gap over the rim, skirt still over the wall`],
        ['Material', `${f1(stats.grams)} g PLA`],
      ],
    };
  }

  const { mesh, layout: L, stats } = await buildCup(params);
  return {
    shape: 'cup',
    parts: [{ id: 'cup', label: 'Cup', filename: cupFilename(L), mesh, grams: stats.grams }],
    summary: [
      ['Bore', `${f1(L.Ri * 2)} mm`],
      ['Wall / base', `${f1(L.wall)} / ${f1(L.base)} mm`],
      ['Diamonds', `${stats.holeCount} (${stats.rows} rows x ${stats.columns}, ${f1(stats.holeSize)} mm)`],
      ['Material', `${f1(stats.grams)} g PLA`],
      ['Material saved', `${Math.round(stats.savedPct)}% vs uncut`],
    ],
  };
}

export function describe(model) {
  return {
    shape: model.shape,
    hinge: model.hinge,
    summary: model.summary,
    parts: model.parts.map((p) => ({
      id: p.id,
      label: p.label,
      filename: p.filename,
      triangles: p.mesh.triVerts.length / 3,
      grams: p.grams,
    })),
    grams: model.parts.reduce((a, p) => a + p.grams, 0),
    triangles: model.parts.reduce((a, p) => a + p.mesh.triVerts.length / 3, 0),
  };
}

export { grams };
