"""
Makes the font of the word "drawing" in the intro: IBM Plex Mono with a weight
that can take any value from 100 to 700, which IBM does not publish. Only its
seven letters, small enough to travel inside the page. Only needed again if the
word changes:

  pip install fonttools brotli
  npm pack @ibm/plex-mono   (and unpack it)
  python3 scripts/build-drawing-font.py <folder with IBMPlexMono-*.woff2>

The Thin, Regular and Bold cuts draw each letter with the same strokes, so
their outlines are lined up point by point and joined into a variable font.
Written to components/loader-font.ts. Its licence reserves the name "Plex" for
the original, hence the other name.
"""
import base64
import io
import sys
from pathlib import Path

from fontTools.cu2qu import curves_to_quadratic
from fontTools.designspaceLib import AxisDescriptor, DesignSpaceDocument, SourceDescriptor
from fontTools.fontBuilder import FontBuilder
from fontTools.misc.bezierTools import quadraticPointAtT
from fontTools.pens.basePen import decomposeQuadraticSegment
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib import build

LETTERS = "drawing"
WEIGHTS = {100: "Thin", 400: "Regular", 700: "Bold"}
NAME = "Drawing Mono"


def cubic(start, pts):
    """The one cubic a run of quadratics was made from: same ends, same tangents, through its middle."""
    segs, p = [], start
    for c, e in decomposeQuadraticSegment(pts):
        segs.append((p, c, e))
        p = e
    k = len(segs)
    if k == 1:
        (a, c, e) = segs[0]
        return [a, *[tuple(q[i] + 2 / 3 * (c[i] - q[i]) for i in (0, 1)) for q in (a, e)], e]
    a, e = start, p
    d1 = [segs[0][1][i] - a[i] for i in (0, 1)]
    d2 = [segs[-1][1][i] - e[i] for i in (0, 1)]
    # Equal steps of the cubic's parameter, as the quadratics were cut: least squares for the two handle lengths.
    rows = []
    for s, seg in enumerate(segs):
        for u in (0.25, 0.5, 0.75, 1):
            t = (s + u) / k
            if t == 1:
                continue
            at = quadraticPointAtT(*seg, u)
            b0, b1, b2, b3 = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
            for i in (0, 1):
                rows.append((b1 * d1[i], b2 * d2[i], at[i] - (b0 + b1) * a[i] - (b2 + b3) * e[i]))
    A = sum(r[0] * r[0] for r in rows)
    B = sum(r[0] * r[1] for r in rows)
    C = sum(r[1] * r[1] for r in rows)
    X = sum(r[0] * r[2] for r in rows)
    Y = sum(r[1] * r[2] for r in rows)
    det = A * C - B * B
    x, y = (X * C - Y * B) / det, (A * Y - B * X) / det
    return [a, tuple(a[i] + x * d1[i] for i in (0, 1)), tuple(e[i] + y * d2[i] for i in (0, 1)), e]


def outline(font, letter, weight):
    pen = RecordingPen()
    font.getGlyphSet()[font.getBestCmap()[ord(letter)]].draw(pen)
    ops = pen.value
    # The heavier a's lack one tiny straight bit at the foot: give them it, with no length.
    if letter == "a" and weight >= 400:
        ops = [*ops[:2], ("lineTo", (ops[1][1][-1],)), *ops[2:]]
    return ops


sources = {w: TTFont(Path(sys.argv[1]) / f"IBMPlexMono-{n}.woff2") for w, n in WEIGHTS.items()}
glyphs = {w: {} for w in WEIGHTS}
for letter in LETTERS:
    runs = [outline(sources[w], letter, w) for w in WEIGHTS]
    assert len({tuple(op for op, _ in r) for r in runs}) == 1, letter
    pens = [TTGlyphPen(None) for _ in WEIGHTS]
    at = [None] * len(pens)
    for step in zip(*runs):
        op = step[0][0]
        if op == "qCurveTo":
            curves = [cubic(p, pts) for p, (_, pts) in zip(at, step)]
            for pen, q in zip(pens, curves_to_quadratic(curves, [0.6] * len(curves))):
                pen.qCurveTo(*q[1:])
        else:
            for pen, (_, pts) in zip(pens, step):
                getattr(pen, op)(*pts)
        at = [pts[-1] if pts else p for p, (_, pts) in zip(at, step)]
    for w, pen in zip(WEIGHTS, pens):
        # Every point kept, or the weights would no longer line up.
        glyphs[w][letter] = pen.glyph(dropImpliedOnCurves=False)

space = DesignSpaceDocument()
space.addAxis(AxisDescriptor(tag="wght", name="Weight", minimum=100, default=400, maximum=700))
for w, src in sources.items():
    fb = FontBuilder(src["head"].unitsPerEm, isTTF=True)
    fb.setupGlyphOrder([".notdef", *LETTERS])
    fb.setupCharacterMap({ord(c): c for c in LETTERS})
    fb.setupGlyf({".notdef": TTGlyphPen(None).glyph(), **glyphs[w]})
    glyf = fb.font["glyf"]
    fb.setupHorizontalMetrics({g: (600, getattr(glyf[g], "xMin", 0)) for g in fb.font.getGlyphOrder()})
    fb.setupHorizontalHeader(ascent=src["hhea"].ascent, descent=src["hhea"].descent)
    fb.setupNameTable({
        "copyright": "Copyright 2017 IBM Corp. Modified: seven letters, variable weight.",
        "familyName": NAME, "styleName": "Regular",
        "licenseDescription": "SIL Open Font License, Version 1.1", "licenseInfoURL": "https://scripts.sil.org/OFL",
    })
    fb.setupOS2(usWeightClass=w, sTypoAscender=src["hhea"].ascent, sTypoDescender=src["hhea"].descent)
    fb.setupPost(keepGlyphNames=False)
    space.addSource(SourceDescriptor(font=fb.font, location={"Weight": w}, name=str(w), familyName=NAME, styleName=str(w)))

font, _, _ = build(space)
font.flavor = "woff2"
out = io.BytesIO()
font.save(out)
target = Path(__file__).parent.parent / "components/loader-font.ts"
target.write_text(f"""// Written by scripts/build-drawing-font.py. Do not edit by hand.

/**
 * IBM Plex Mono's d r a w i n g, at any weight from 100 to 700: a woff2, as a data URL.
 * SIL Open Font License 1.1, see public/fonts/plex-mono/LICENSE.txt.
 */
export const DRAWING_FONT = "data:font/woff2;base64,{base64.b64encode(out.getvalue()).decode()}";
""")
print(len(out.getvalue()), "bytes")
