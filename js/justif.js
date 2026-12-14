// Knuth-Plass line breaking and justification for the web, with font expansion, tracking
// and protrusion, and demerits for rivers of spaces (core/rivers).
//
// Load it without a query string: the pattern modules in hyphenate/ import it by its plain
// URL, and with a query string that would load a second copy of it.
//
// The site serves a copy of js/justif.js without its comments, all but this block, which
// generator/scripts.odin makes on each build.
//
// Adapted from justif 0.9.2, https://github.com/lyallcooper/justif, by converting its
// TypeScript source to JavaScript. Each //#region was one of its modules. Its licence:
//
// MIT License
//
// Copyright (c) 2026 Lyall Cooper
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

//#region core/errors

/** Shared by every layer that reports a failure to user code: an `onSkip`
 * reason is prose an author has to act on, so it carries the message and not
 * the constructor name a template literal would prepend. */
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

//#endregion

//#region core/types

/**
 * Core data model. Everything here is DOM-free: widths are px floats already
 * resolved by the measurement layer (or a test mock).
 */

/**
 * @typedef {object} GlueSpec
 * @property {number} width
 * @property {number} stretch
 * @property {number} shrink
 */

/**
 * One styling context inside a paragraph (the paragraph itself, an <em>, a
 * size change…). The measurement layer resolves fonts to these metrics; the
 * core never sees font names.
 *
 * @typedef {object} RunMetrics
 * @property {string} fontKey
 *   Opaque cache key (family+weight+style+size+spacing).
 * @property {GlueSpec} space
 *   Inter-word glue for this run, derived from the measured space width.
 * @property {number} hyphenWidth
 *   Advance of the hyphen glyph in this run.
 * @property {number} ratioAtMax
 *   Measured width multipliers at the expansion endpoints: the ratio of a
 *   calibration string's width at font-stretch (100 + 100·max)% and
 *   (100 − 100·shrink)% to its width at 100%. 1 means the font does not
 *   respond on that side (no usable wdth axis) and expansion is disabled for
 *   boxes of this run in that direction.
 * @property {number} ratioAtMin
 * @property {ReadonlyMap<number, number>} [expansionRatios]
 *   Measured width multipliers at each quantized font-stretch percent the
 *   layout can emit (keys = percent values, e.g. 101.5). When present, the
 *   per-line expansion gain uses these measurements instead of linear
 *   interpolation between the endpoints.
 * @property {boolean} [scaleExpansion]
 *   Expansion uses the "scale" method: the ratios are exact scale factors,
 *   and the renderer scales this run's glyphs instead of setting
 *   font-stretch.
 * @property {boolean} [noHyphens]
 *   Suppress hyphenation inside this run (CSS `hyphens: none`, e.g. inline
 *   code): the hyphenator is never called and soft hyphens are stripped
 *   rather than honored. Breaks at explicit hyphens remain (browsers break
 *   there regardless of the hyphens property).
 * @property {boolean} [protrudeInkOnly]
 *   Clamp protrusion so a glyph's ink stops at the margin instead of hanging
 *   past it. Set for monospace runs: protrusion codes are advance-relative
 *   and assume proportional side bearings, but monospace glyphs sit in wide
 *   uniform cells, so the code-implied hang would push the ink visibly out
 *   of the measure. The clamp needs `Measure.inkBearings`.
 * @property {"uppercase" | "lowercase"} [textTransform]
 *   Case mapping this run RENDERS under (CSS `text-transform`); absent when
 *   it renders its source text. Box text stays source text throughout — only
 *   per-character glyph identity needs this, because protrusion codes
 *   describe glyphs and `A` and `a` carry different ones. Widths never do:
 *   the measurer already probes with the property applied.
 *
 *   Only the two context-free mappings appear here. `capitalize` depends on
 *   where a word starts, which a per-character lookup cannot answer.
 * @property {ProtrusionTable} [protrusion]
 *   Hand-tuned protrusion table matched to this run's font (microtype's
 *   per-font configs). Overrides BuildOptions.protrusion for this run;
 *   absent → the paragraph-wide table applies.
 * @property {ProtrusionTable} [protrusionFirst]
 *   First-line variant of `protrusion` (see BuildOptions.protrusionFirst).
 * @property {ProtrusionTable} [protrusionCredit]
 *   Per-run variant of `BuildOptions.protrusionCredit`.
 * @property {string} [familyKey]
 *   Identity of this run's font family (stack), independent of style,
 *   weight, and size. Word spaces BETWEEN runs of different families lose
 *   their shrink (see BuildOptions.boundaryShrink): such boundaries are
 *   where chips and pills live, and a shrunken gap there reads as the chip
 *   fusing with its neighbors. Absent → boundaries are never detected.
 */

/**
 * Fixed inline-boundary advance and the portion allowed outside the measure.
 * Both values are in px; neither participates in glyph expansion.
 *
 * @typedef {object} InlineEdge
 * @property {number} advancePx
 * @property {number} protrusionPx
 */

/**
 * A piece of paragraph text in one run, in document order.
 *
 * @typedef {object} RunText
 * @property {string} text
 * @property {number} run
 * @property {object} [flowExclusion]
 *   UTF-16 range whose characters are rendered by a floated
 *   `::first-letter` box and therefore contribute no width to the normal
 *   inline flow. The box text is retained for DOM reconstruction; item
 *   widths, expansion, and tracking are measured from the remaining text.
 * @property {number} flowExclusion.start
 * @property {number} flowExclusion.end
 * @property {boolean} [paintedBox]
 *   Shorthand for suppressing character protrusion at both sides of every
 *   Box produced by this piece (kept for headless callers).
 * @property {boolean} [paintedStart]
 *   Side-specific forms of `paintedBox`. DOM scans use the fixed actual-edge
 *   markers below instead, so internal slices retain glyph protrusion.
 * @property {boolean} [paintedEnd]
 * @property {number} [boxStartProtrusionPx]
 *   Fixed line-start protrusion for a painted inline box, normally the
 *   distance from its border edge through its inline-start padding to the
 *   text. Unlike character codes, this value is already in px.
 * @property {number} [boxEndProtrusionPx]
 *   Fixed line-end counterpart of `boxStartProtrusionPx`. Defined as 0
 *   too: presence marks the actual final box of an unpadded painted inline.
 * @property {number} [padStartPx]
 *   Inline padding+border px preceding this piece's first box / following
 *   its last box (an inline element's side extras, resolved by the reader).
 *   Folded into the adjacent box's width: the extras are layout width that
 *   travels with the element's first/last fragment — CSS
 *   `box-decoration-break: slice` semantics, which is also how the DOM
 *   writer's whole-element clones fragment across lines.
 * @property {number} [padEndPx]
 * @property {InlineEdge} [startEdge]
 *   Resolved boundaries, replacing the corresponding padding and fixed
 *   protrusion fields above. A zero protrusion still marks a real edge,
 *   suppressing character hanging there without affecting internal slices.
 * @property {InlineEdge} [endEdge]
 * @property {number} [atomicKey]
 *   Set when this piece lives inside a `white-space: nowrap` inline
 *   element: no break opportunity may be created between two boxes that
 *   share a key (spaces stay justification-flexible, they just cannot
 *   break). Distinct elements get distinct keys, so the space BETWEEN two
 *   adjacent nowrap chips remains breakable.
 * @property {object} [atomic]
 *   This piece is an ATOMIC BOX — an inline-level object the model places
 *   but never looks inside (an equation, an inline-block chip): a rigid
 *   advance of `widthPx` with no text of its own. `text` is empty, and the
 *   box it produces takes no protrusion, no expansion and no letterfit,
 *   because none of them can move an object the model cannot reshape.
 * @property {number} atomic.widthPx
 */

const ItemType = {
  Box: 0,
  Glue: 1,
  Penalty: 2,
};
/**
 * @typedef {(typeof ItemType)[keyof typeof ItemType]} ItemType
 */

/**
 * @typedef {object} Box
 * @property {typeof ItemType.Box} type
 * @property {number} width
 *   Natural advance of `text` at font-stretch 100%, measured whole.
 * @property {number} run
 * @property {string} text
 * @property {number} [flowChars]
 *   Number of rendered characters that remain in normal inline flow.
 *   Absent when every character in `text` participates normally.
 * @property {object} [flowExclusion]
 *   UTF-16 source range rendered by a floated `::first-letter` rather
 *   than by the normal-flow nowrap segment.
 * @property {number} flowExclusion.start
 * @property {number} flowExclusion.end
 * @property {number} lp
 *   Protrusion credit (px) if this box starts a line after the first.
 * @property {number} lpFirst
 *   Protrusion credit (px) if this box starts the paragraph's FIRST line
 *   (differs from lp only under hanging "first-line-and-line-ends").
 * @property {number} rp
 *   Protrusion credit (px) if this box ends a line.
 * @property {number} hangStretch
 *   Stretch/shrink belonging to collapsible spaces included in a trailing
 *   whitespace run. Excluded only when this box actually ends the line.
 *   Always written (zero for the overwhelming majority of boxes) so the whole
 *   box stream keeps one hidden class: the breaker reads both at every
 *   breakpoint, and an absent field there costs more than the field does.
 * @property {number} hangShrink
 * @property {boolean} [paintedEnd]
 *   This is the actual final box of a fixed inline boundary. Renderers use the
 *   marker (independent of rp, which may legitimately be zero) to keep
 *   wrap-safety margins outside the decoration instead of pinching it.
 * @property {number} expStretch
 *   Extra stretch/shrink available from font expansion (px).
 * @property {number} expShrink
 * @property {number} trackStretch
 *   Extra stretch/shrink available from letterfit tracking (px); folded
 *   into the glue sums because tracking flexes continuously with the same
 *   ratio as glue. Rendered as per-segment letter-spacing.
 * @property {number} trackShrink
 * @property {boolean} [otherSpace]
 *   A fixed-width CSS "other space separator" emitted as its own box. It
 *   remains real source text rather than becoming inter-word glue. If a
 *   following penalty is chosen, the renderer already owns the character at
 *   the end of this box and must emit a zero-width joint rather than inserting
 *   an ordinary space.
 * @property {number} [padPx]
 *   Fixed inline-boundary px folded into `width` (RunText extras). The
 *   glyph run's own advance is width − padPx: expansion gain must scale
 *   only the glyphs, never the box decorations.
 * @property {true} [atomic]
 *   An atomic object box (RunText.atomic): rigid width, empty text. It
 *   occupies flow like any box, but renderers must emit the object rather
 *   than text for it, and nothing that reshapes glyphs may touch it.
 */

/**
 * @typedef {object} Glue
 * @property {typeof ItemType.Glue} type
 * @property {number} width
 * @property {number} stretch
 * @property {number} stretchFil
 *   Infinite-order stretch; only the final parfillskip glue uses this.
 * @property {number} shrink
 * @property {number} run
 * @property {boolean} [cjk]
 *   CJK inter-character glue: no source space exists here. Renderers must
 *   not emit a space character for it — its flex renders as inter-character
 *   spacing (letter-spacing) instead of word-spacing. Never breakable on
 *   its own (buildItems
 *   always puts a penalty in front of it, so the glue-after-box rule never
 *   fires).
 * @property {boolean} [rigid]
 *   A word space at a font-family boundary whose shrink was reduced (see
 *   BuildOptions.boundaryShrink). Renderers must give it its OWN
 *   word-spacing: it shares a run — and would otherwise share a rendered
 *   segment — with fully shrinkable interior spaces.
 * @property {boolean} [fixedSpaceInitial]
 *   This collapsible space is immediately followed by a fixed-width space.
 *   If that separator run ends the line, CSS hangs this glue with it.
 */

/**
 * @typedef {object} Penalty
 * @property {typeof ItemType.Penalty} type
 * @property {number} penalty
 *   −INF_PENALTY … +INF_PENALTY.
 * @property {number} width
 *   Width added to the line if broken here (the hyphen glyph).
 * @property {boolean} flagged
 *   True for hyphen-ish breaks; consecutive flagged lines incur demerits.
 * @property {boolean} hyphen
 *   True only for breaks inserted by the hyphenator (masked in pass 1).
 * @property {number} rp
 *   Protrusion credit of the materialized hyphen if the line ends here.
 * @property {number} run
 * @property {boolean} [cjk]
 *   CJK inter-character break: the break site has NO source space, so a
 *   line broken here must render a bare zero-width joint, never a space. This is
 *   what distinguishes it from other unflagged zero-width penalties (from
 *   hand-built withSums streams), which sit at real spaces and must keep
 *   rendering the space they consumed.
 * @property {boolean} [fixedSpace]
 *   Soft-wrap boundary after a complete fixed-width separator run.
 * @property {boolean} [atomic]
 *   Break at an atomic object's junction (see ATOMIC_BREAK_PENALTY). Like
 *   the CJK breaks, the site has NO source space, so a line broken here must
 *   render a zero-width joint rather than the space a hand-built penalty in
 *   front of a glue stands for.
 */

/**
 * @typedef {Box | Glue | Penalty} Item
 */

/**
 * Protrusion codes in thousandths of the glyph's own advance (pdfTeX).
 * `l`/`r` are LOGICAL line-start/line-end sides: the renderer maps them to
 * physical margins via inline-start/end, so in an RTL paragraph an `l`
 * code hangs at the right edge and an `r` code at the left.
 *
 * @typedef {object} ProtrusionCodes
 * @property {number} [l]
 * @property {number} [r]
 */

/**
 * @typedef {Readonly<Record<string, ProtrusionCodes>>} ProtrusionTable
 */

/**
 * @typedef {object} ExpansionOptions
 * @property {number} max
 *   Max glyph stretch as a fraction (0.02 → font-stretch up to 102%).
 * @property {number} shrink
 *   Max glyph shrink as a fraction (0.02 → down to 98%).
 * @property {number} step
 *   Quantization step as a fraction (0.005 → 0.5% increments).
 * @property {"font" | "scale"} [method]
 *   How a line is widened or narrowed. "font" (default) sets font-stretch,
 *   which only a font with a wdth axis answers. "scale" scales the line's
 *   glyphs horizontally with a transform, as pdfTeX does, so a static font
 *   expands too and draws as it always does (see RenderSegment.scale).
 */

/**
 * @typedef {object} BuildOptions
 * @property {(word: string) => readonly string[]} [hyphenate]
 *   Splits a lowercase word into syllable pieces. Soft hyphens always win.
 * @property {number} hyphenPenalty
 * @property {number} exHyphenPenalty
 *   Penalty for breaking after an explicit "-" already in the text.
 * @property {ProtrusionTable | false} protrusion
 * @property {ProtrusionTable} [protrusionFirst]
 *   Table for boxes starting the paragraph's FIRST line (full hanging
 *   punctuation on opening quotes). undefined → same as `protrusion`.
 * @property {ProtrusionTable} [protrusionCredit]
 *   The protrusion model WITHOUT the hang overlay, used for the one glyph a
 *   fully hung mark leaves at the line's start: it takes an ordinary optical
 *   depth, never a second full hang. undefined → that glyph is credited
 *   nothing.
 * @property {ExpansionOptions | false} expansion
 * @property {TrackingOptions | false} tracking
 *   Letterfit tracking: inter-character space may open/close each line's
 *   set width by these fractions (Bringhurst's tolerance is 0.03). Off by
 *   default — word space and expansion are the primary flexes; TeX has no
 *   equivalent (its letterspacing is static styling, not a per-line,
 *   break-participating variable).
 * @property {number} lastLineFit
 *   eTeX-style \lastlinefit, layout-only: the last line's spaces are set
 *   at this fraction of the paragraph's average adjustment ratio, so a
 *   loose (or tight) paragraph doesn't end on a jarringly natural-width
 *   line. 0 (default) = classic TeX, last line at natural width; 1 = the
 *   ending fully adopts the paragraph's color. Capped at a fully
 *   justified ending; the last line's letterfit stays natural.
 * @property {number} lastLineMinWidth
 *   Rendering floor for the paragraph ending, as a fraction of the
 *   measure: a last line shorter than this stretches its word glue up to
 *   the threshold (letterfit stays natural, as with `lastLineFit`) — but
 *   only when the threshold is reachable within maxEndingStretch(v), the
 *   v-scaled underfull bound. An ending that cannot reach it reverts to
 *   natural spacing entirely: all or nothing, never stretched AND still
 *   short. 1 sets every paragraph as a rectangle. Set
 *   `BreakOptions.lastLineMinWidth` to the same value for the matching
 *   render-aware break pressure (the public API does). 0 disables.
 * @property {number} boundaryShrink
 *   Shrink multiplier for word spaces at font-FAMILY boundaries (runs with
 *   differing `familyKey`). 0 (default): such spaces stretch but never
 *   shrink — chips and pills (inline code, <kbd>) live at family
 *   boundaries, their visual insets occupy part of the adjacent gap, and a
 *   shrunken gap there fuses the chip with its neighbors. Native CSS
 *   justification never shrinks spaces, so this also keeps chip gaps at
 *   parity with the no-JS rendering. 1 restores TeX semantics (glue is
 *   glue, wherever it sits); deliberate deviation otherwise.
 */

/**
 * @typedef {object} TrackingOptions
 * @property {number} max
 *   Max letterfit opening as a fraction of the line's set width.
 * @property {number} shrink
 *   Max letterfit closing as a fraction of the line's set width.
 */

/**
 * @typedef {object} BreakOptions
 * @property {number} tolerance
 * @property {number} pretolerance
 *   Pass-1 (hyphenless) tolerance; < 0 skips pass 1.
 * @property {number} linePenalty
 * @property {number} adjDemerits
 * @property {number} doubleHyphenDemerits
 * @property {number} finalHyphenDemerits
 * @property {number | "auto"} emergencyStretch
 *   Extra badness-only stretch for pass 3; "auto" = 12× the dominant
 *   space width (≈ TeX's 3em \emergencystretch).
 * @property {number} lastLineMinWidth
 *   Break-choice pressure toward paragraph endings at least this fraction
 *   of the measure (0 = off, classic TeX: any ending length is free). The
 *   cost model is RENDER-AWARE — it prices exactly what layoutLines will
 *   do with the same value in `BuildOptions.lastLineMinWidth`: an ending
 *   at or past the threshold is free; below it, the cost is the badness
 *   of the word-glue stretch the render floor would apply (100·r³ with
 *   r = shortfall / the ending's own glue stretch), one continuous curve
 *   that automatically prices reachable endings below unreachable ones.
 *   Two-phase, paragraph-level all-or-nothing: a strict RECTANGLE HUNT
 *   first (the ending must be render-reachable or tolerance-cheap; body
 *   lines bind at the normal tolerances), then — when no rectangle exists
 *   without a worse-than-tolerance line — a compare-and-pick fallback:
 *   a bounded-preference ladder (ending exempt, cost capped at INF_BAD)
 *   races the exact option-off ladder, and its solution is kept only if
 *   it renders a strictly longer ending, so the option can never yield a
 *   shorter ending than off. Set both options to the same value; the
 *   public API does.
 * @property {boolean} rivers
 *   Break a paragraph again when the spaces of its lines line up into
 *   rivers (see core/rivers).
 * @property {number} riverDemerits
 *   Demerits for each column of the measure where a run of spaces, one in
 *   each line, reaches a third line.
 * @property {number} longRiverDemerits
 *   Demerits for each column where such a run reaches a fourth line, and
 *   each line after that.
 * @property {number} riverGate
 *   A paragraph whose rivers cost no more than this keeps its lines as they
 *   were first broken, which spares most paragraphs the second breaking.
 */

const defaultBuildOptions = {
  hyphenPenalty: 50,
  exHyphenPenalty: 50,
  protrusion: false,
  expansion: false,
  tracking: false,
  lastLineFit: 0,
  lastLineMinWidth: 0,
  boundaryShrink: 0,
};

const defaultBreakOptions = {
  tolerance: 200,
  pretolerance: 100,
  linePenalty: 10,
  adjDemerits: 10000,
  doubleHyphenDemerits: 10000,
  finalHyphenDemerits: 5000,
  emergencyStretch: "auto",
  lastLineMinWidth: 0,
  // Tuned on the articles of gingerbill.org, set at 17.5px in a measure of
  // 847px: they take away most runs of four lines or more, for a few more
  // loose lines and hyphens. On a phone, 19.5px in a measure of 323px, they
  // take away nearly half of them, for 8% more loose lines.
  rivers: true,
  riverDemerits: 150,
  longRiverDemerits: 2000,
  riverGate: 2000,
};

/**
 * @typedef {object} Measure
 * @property {(text: string, run: RunMetrics) => number} width
 *   Advance of `text` (measured whole, kerning-correct) at 100% stretch.
 * @property {(ch: string, run: RunMetrics) => number} charAdvance
 *   Advance of a single character, for protrusion credit.
 * @property {(ch: string, run: RunMetrics) => { l: number; r: number; }} [inkBearings]
 *   Distance from the advance-box edges to the glyph's ink (side bearings,
 *   ≥ 0), for runs with `protrudeInkOnly`. Optional: when absent, protrusion
 *   is never clamped.
 */

/**
 * The item stream plus cumulative sums (over items[0..i)) that make every
 * line measure an O(1) subtraction inside the breaker.
 *
 * @typedef {object} ParagraphItems
 * @property {Item[]} items
 * @property {readonly RunMetrics[]} runs
 * @property {Float64Array} cumW
 * @property {Float64Array} cumY
 * @property {Float64Array} cumYfil
 * @property {Float64Array} cumZ
 * @property {Float64Array} cumExpY
 * @property {Float64Array} cumExpZ
 * @property {Float64Array} cumTrackY
 *   Tracking component of cumY (already included there), so the layout
 *   can saturate tracking at its budget on stretch ratios beyond 1. The
 *   shrink side needs no twin: the −1 glue clamp already bounds it.
 * @property {Int32Array} firstBoxAfter
 *   Index of the first box at or after item i (items.length if none).
 * @property {Int32Array} lastBoxBefore
 *   Index of the last box STRICTLY BEFORE item i (−1 if none). A break at i
 *   inherits that box's protrusion and hang flex, so the breaker resolves it
 *   at every breakpoint; precomputing turns the walk back over penalties and
 *   glue into one array read.
 */

/**
 * Target width per line index (constant, or varying e.g. for text-indent).
 *
 * @typedef {number | readonly number[]} LineWidths
 */

/**
 * @typedef {object} BreakResult
 * @property {number[]} breakpoints
 *   Item indices of the chosen breakpoints, ascending; last is the final forced penalty.
 * @property {1 | 2 | 3} pass
 *   Which pass's tolerance produced the result. When even the final pass
 *   finds no feasible path, the rescue (artificial-demerits) pass reruns
 *   with tolerance opened to INF_BAD and reports the failed pass's number
 *   — check `overfull` to detect rescued lines.
 * @property {boolean[]} overfull
 *   True per line that could not be fit within shrink limits.
 * @property {number} [endingMinWidth]
 *   The lastLineMinWidth threshold this solution was found under —
 *   normally the requested value, LOWER when the rectangle hunt had to
 *   descend (no arrangement reached the requested threshold within
 *   tolerance, so the breaker retreated to the fullest ending it could
 *   afford instead of collapsing to the option-off breaks). layoutLines
 *   applies the render floor at this value.
 * @property {number} demerits
 *   Total demerits of the chosen path (diagnostics, oracle tests).
 */

/**
 * @typedef {object} Line
 * @property {number} start
 *   Line content is items[start..end), with trailing penalties and the
 *   parfillskip glue already trimmed off (`end` equals the breakpoint item
 *   except on the last line).
 * @property {number} end
 * @property {boolean} hyphenated
 *   True when a hyphen glyph must be rendered at the end of this line.
 * @property {number} ratio
 *   Adjustment ratio the breaker optimized (diagnostics).
 * @property {number} fontStretch
 *   CSS font-stretch percent for the whole line; 100 = natural.
 * @property {number} glueRatio
 *   Per-space width = space.width + glueRatio·(glueRatio ≥ 0 ? stretch : shrink).
 * @property {number} trackRatio
 *   Ratio applied to the boxes' letterfit tracking flex. Equals glueRatio
 *   within [−1, 1]; beyond that it normally SATURATES at ±1 — tracking is a
 *   hard budget (Bringhurst's ±3%), while spaces stretch on past their
 *   nominal flexibility (they just cost badness). The sole exception is an
 *   otherwise-overfull single painted token with protrusion disabled: it may
 *   close to −2 so fixed halo padding stays inside the measure. glueRatio is
 *   recomputed over the glue-only pool for ordinary saturated lines.
 *   Fil (paragraph-ending) lines keep natural letterfit on the stretch
 *   side (0 for a ragged or lastLineFit-colored ending) but equal
 *   glueRatio when the ending shrinks — the breaker priced that shrink
 *   against the pooled flex, tracking included.
 * @property {number} leftHang
 *   Px the first glyph protrudes into the line-START margin (left in
 *   LTR, right in RTL).
 * @property {number} rightHang
 *   Px the last glyph (or hyphen) protrudes past the line-END edge
 *   (right in LTR, left in RTL).
 * @property {boolean} overfull
 * @property {number} overflowPx
 *   Px by which the rendered line exceeds its target width (0 for normal
 *   lines; positive for overfull lines whose glue hit the shrink limit).
 *   Renderers can use it to keep overfull lines from re-wrapping.
 * @property {number} width
 *   Target width this line was set to.
 */

function lineWidthAt(widths, line) {
  if (typeof widths === "number") return widths;
  return widths[Math.min(line, widths.length - 1)] ?? 0;
}

/**
 * The text a context-free `text-transform` renders for `text` — the ONE case
 * mapping shared by the item model's glyph-identity lookups and the
 * measurer's length checks, so the two sides can never disagree about which
 * glyph a source character became.
 *
 * Deliberately locale-naive where the rendering engine is not (a probe under
 * lang="tr" uppercases `i` to `İ`; this maps it to `I`): it answers which
 * protrusion-table entry to look under and whether a mapping changes length,
 * never what the engine draws — widths always come from a probe carrying the
 * real property — and a miss on a locale-special glyph merely forgoes its
 * protrusion. Values other than the two supported mappings pass text through
 * unchanged.
 */
function caseTransformedText(text, transform) {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  return text;
}

//#endregion

//#region dom/measure

/**
 * Cached text measurement at font-stretch 100%. Ordinary runs use canvas;
 * variants and OpenType features canvas cannot express use batched DOM
 * probes. See calibrate.ts for expansion widths.
 */

/**
 * @typedef {object} FontSpec
 * @property {string} style
 * @property {string} weight
 * @property {number} sizePx
 * @property {string} family
 * @property {number} letterSpacingPx
 * @property {number} wordSpacingPx
 * @property {string} stretch
 *   The author's own font-stretch, e.g. "100%".
 * @property {string} variationSettings
 *   Computed font-variation-settings ("normal" when unset).
 * @property {string} variantAlternates
 *   Every computed font-variant longhand. These participate in the cache
 *   key because OpenType substitutions can change glyph advances.
 * @property {string} variantCaps
 * @property {string} variantEastAsian
 * @property {string} variantEmoji
 * @property {string} hyphens
 *   Computed `hyphens` ("manual" default); "none" suppresses hyphenation
 *   in this run. Not part of the cache key — it doesn't affect widths.
 * @property {string} ligatures
 *   Computed font-variant-ligatures.
 * @property {string} featureSettings
 *   Computed font-feature-settings.
 * @property {string} numeric
 *   Computed font-variant-numeric.
 * @property {string} variantPosition
 * @property {string} textTransform
 *   Computed `text-transform` ("none" default). Part of the cache key, and
 *   enough on its own to force DOM measurement: canvas has no equivalent, but
 *   a probe carrying the property renders exactly what the run will.
 *
 *   Nothing here ever maps the text itself. The probe is fed SOURCE text and
 *   returns the width of its rendered form, so a mapping that changes length
 *   (`ß`→`SS`, `ﬁ`→`FI`) never reaches the item model, whose offsets stay
 *   source offsets — and locale-sensitive casing (Turkish dotless i, Greek
 *   final sigma) comes out right without reading the run's `lang`.
 * @property {"ltr" | "rtl"} direction
 *   Computed direction, applied as canvas context state so RTL words are
 *   shaped under the same base direction the DOM renders them with.
 *   Deliberately NOT part of the cache key: measureText advances are
 *   direction-independent in every engine — words are measured whole, so
 *   Arabic joining and bidi-neutral reordering are internal to the string
 *   and cannot change its total advance (verified empirically across
 *   chromium/firefox/webkit for pointed Hebrew, joined Arabic, digits and
 *   mirrored brackets; enforced by an e2e guard test).
 * @property {string} key
 *   Canonical cache key. Two specs sharing it must be interchangeable for
 *   EVERY measurement: the reader can hand out either one (a paragraph holds
 *   separate entries for runs differing only in `hyphens`, and the per-key
 *   measure map keeps one of them). So a field left out of this key may not be
 *   read by anything that measures — `direction` qualifies only because
 *   advances are direction-independent AND a paragraph's direction is uniform
 *   (mixed-direction content bails in read.ts).
 * @property {boolean} needsDomMeasurement
 *   Precomputed `requiresDomMeasurement` verdict. It is a pure function of
 *   the variant/feature fields, and it was being recomputed — eight string
 *   comparisons — on every single width lookup (tens of thousands per cold
 *   enhance). Read it through `requiresDomMeasurement` rather than directly.
 */

function fontSpecOf(style) {
  const letterSpacing = style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing) || 0;
  const wordSpacing = parseFloat(style.wordSpacing) || 0;
  const computed = (property, fallback = "normal") =>
    style.getPropertyValue(property).trim() || fallback;
  const spec = {
    style: style.fontStyle,
    weight: style.fontWeight,
    sizePx: parseFloat(style.fontSize) || 16,
    family: style.fontFamily,
    letterSpacingPx: letterSpacing,
    wordSpacingPx: wordSpacing,
    stretch: style.fontStretch || "100%",
    variationSettings: style.fontVariationSettings || "normal",
    variantAlternates: computed("font-variant-alternates"),
    variantCaps: computed("font-variant-caps"),
    variantEastAsian: computed("font-variant-east-asian"),
    // font-variant-emoji is newer than the other longhands and is absent
    // from older CSSStyleDeclaration typings/engines. An unsupported
    // property computes to the same effective initial value.
    variantEmoji: computed("font-variant-emoji"),
    hyphens:
      style.hyphens ||
      style.webkitHyphens ||
      "manual",
    ligatures: computed("font-variant-ligatures"),
    featureSettings: computed("font-feature-settings"),
    numeric: computed("font-variant-numeric"),
    variantPosition: computed("font-variant-position"),
    textTransform: computed("text-transform", "none"),
    direction: style.direction === "rtl" ? "rtl" : "ltr",
    key: "",
    needsDomMeasurement: false,
  };
  spec.key = [
    spec.style,
    spec.weight,
    spec.sizePx,
    spec.family,
    spec.letterSpacingPx,
    spec.wordSpacingPx,
    spec.stretch,
    spec.variationSettings,
    spec.variantAlternates,
    spec.variantCaps,
    spec.variantEastAsian,
    spec.variantEmoji,
    spec.ligatures,
    spec.featureSettings,
    spec.numeric,
    spec.variantPosition,
    spec.textTransform,
  ].join("|");
  spec.needsDomMeasurement =
    spec.textTransform !== "none" ||
    spec.variantCaps !== "normal" ||
    spec.variantAlternates !== "normal" ||
    spec.variantEastAsian !== "normal" ||
    spec.variantEmoji !== "normal" ||
    spec.ligatures !== "normal" ||
    spec.featureSettings !== "normal" ||
    spec.numeric !== "normal" ||
    spec.variantPosition !== "normal";
  return spec;
}

/** The canvas shorthand accepts style/weight/size/family only. */
function ctxFontOf(spec) {
  const style = spec.style === "normal" ? "" : spec.style + " ";
  const weight = spec.weight === "400" || spec.weight === "normal" ? "" : spec.weight + " ";
  return `${style}${weight}${spec.sizePx}px ${spec.family}`;
}

/**
 * @typedef {CanvasRenderingContext2D} MeasureCtx
 */

let sharedCtx = null;
let currentKey = "";
/** Tracked separately from the key (direction is not in it — see FontSpec). */
let currentDirection = "ltr";

function getCtx() {
  if (sharedCtx === null) {
    // Prefer a regular canvas: Firefox's OffscreenCanvas 2D context desyncs
    // its font state after fontVariantCaps changes — resetting it back to
    // "normal" (and reassigning .font) leaves SHAPING in small-caps while
    // the getters read normal, silently inflating every subsequent
    // measurement by the small-caps delta. Element-backed contexts behave
    // correctly in every engine; OffscreenCanvas is only the no-DOM fallback.
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : new OffscreenCanvas(0, 0);
    sharedCtx = canvas.getContext("2d");
    if (sharedCtx === null) throw new Error("justif: no 2d canvas context");
  }
  return sharedCtx;
}

/** Dedicated context for raw font-string probes (font readiness / change
 * detection). Separate from the shared measuring context on purpose:
 * probes set `ctx.font` from a bare shorthand, which would silently
 * desync setFont's currentKey memoization and skip its caps/spacing
 * resets. Element-backed for the same Firefox reason as getCtx. */
let probeCtx = null;

/**
 * Canvas advance of `text` under a raw ctx-font shorthand, uncached.
 * Measured in chunks so a pathologically large sample (thousands of
 * distinct ideographs) never becomes one giant shaping call; the chunk
 * edge steps over a high surrogate rather than splitting a pair.
 */
function probeAdvance(font, text) {
  if (probeCtx === null) {
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : new OffscreenCanvas(0, 0);
    probeCtx = canvas.getContext("2d");
    if (probeCtx === null) throw new Error("justif: no 2d canvas context");
  }
  probeCtx.font = font;
  let width = 0;
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + 2048);
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff && end < text.length) end++;
    width += probeCtx.measureText(text.slice(at, end)).width;
    at = end;
  }
  return width;
}

function setFont(ctx, spec) {
  if (currentKey === spec.key && currentDirection === spec.direction) return;
  // Base direction for shaping; the default "inherit" would follow the
  // (detached) canvas element rather than the run being measured.
  if ("direction" in ctx) ctx.direction = spec.direction;
  currentDirection = spec.direction;
  ctx.font = ctxFontOf(spec);
  if ("letterSpacing" in ctx) ctx.letterSpacing = spec.letterSpacingPx + "px";
  if ("wordSpacing" in ctx) ctx.wordSpacing = spec.wordSpacingPx + "px";
  // Always reset caps state. Engines differ on whether assigning the font
  // shorthand also resets this longhand, so relying on either retained or
  // reset state would make the next measurement engine-dependent. Canvas
  // never MEASURES caps variants — those runs take the DOM path (see
  // requiresDomMeasurement) — so the explicit value is always `normal`.
  if ("fontVariantCaps" in ctx) {
    ctx.fontVariantCaps = "normal";
  }
  currentKey = spec.key;
}

/** Apply every width-affecting font property represented by FontSpec to a
 * DOM probe. The low-level feature setting is deliberately written after
 * the font-variant longhands, matching the cascade already computed on the
 * source run and OpenType's feature resolution order. */
function applyFontSpec(el, spec) {
  el.style.fontStyle = spec.style;
  el.style.fontWeight = spec.weight;
  el.style.fontSize = spec.sizePx + "px";
  el.style.fontFamily = spec.family;
  el.style.letterSpacing = spec.letterSpacingPx + "px";
  el.style.wordSpacing = spec.wordSpacingPx + "px";
  el.style.direction = spec.direction;
  el.style.fontStretch = spec.stretch;
  el.style.fontVariationSettings = spec.variationSettings;
  // Not a font property: it decides which glyphs get shaped at all, so the
  // probe renders the run's actual text rather than its source.
  el.style.setProperty("text-transform", spec.textTransform);
  el.style.setProperty("font-variant-alternates", spec.variantAlternates);
  el.style.setProperty("font-variant-caps", spec.variantCaps);
  el.style.setProperty("font-variant-east-asian", spec.variantEastAsian);
  el.style.setProperty("font-variant-emoji", spec.variantEmoji);
  el.style.setProperty("font-variant-ligatures", spec.ligatures);
  el.style.setProperty("font-variant-numeric", spec.numeric);
  el.style.setProperty("font-variant-position", spec.variantPosition);
  el.style.setProperty("font-feature-settings", spec.featureSettings);
}

/** True when the run needs the DOM shaper rather than canvas measureText.
 * A `text-transform` always takes the DOM probe: canvas measures the string it
 * is handed, and the run renders a different one. Caps variants always do too,
 * because canvas fontVariantCaps support is port-dependent — absent in Mac
 * WebKit, present-but-divergent from DOM
 * shaping in GTK WebKit (Playwright's Linux build measured all-small-caps
 * ~11px/line apart), and Firefox's OffscreenCanvas has desynced its caps
 * state before. A styled DOM probe shapes with exactly the engine that
 * renders. Every other variant/feature value likewise. */
function requiresDomMeasurement(spec) {
  return spec.needsDomMeasurement;
}

/** Paragraphs whose styling neither measurement path can reproduce bail. */
function supportsSpec(spec) {
  // Canvas measures at default stretch with no variation settings: an
  // author-condensed/expanded or variation-pinned run is still outside the
  // expansion model: our per-line font-stretch would overwrite it.
  if (spec.stretch !== "100%" && spec.stretch !== "normal") return false;
  if (spec.variationSettings !== "normal") return false;
  return true;
}

const widthCache = new Map();
const domWidthCache = new Map();
/**
 * Ceiling on cached measurements, across every font. Word widths repay their
 * entry many times over, but hyphenation measures each fragment over token
 * PREFIXES ("beau", "beauti", …) and those strings are typically used once —
 * a 15k-word document caches ~26k entries, and nothing evicts them while the
 * fonts stay settled. Trimming keeps a long-lived single-page app from
 * growing without bound; these are pure caches, so a dropped entry only costs
 * one re-measurement and can never change a width.
 */
const MAX_CACHED_WIDTHS = 150_000;
let cachedWidths = 0;

/** Drop the oldest half of every per-font map (Map preserves insertion
 * order, so this is an approximate FIFO — cheap, and it keeps the entries
 * most likely to recur). */
function trimWidthCaches() {
  for (const cache of [widthCache, domWidthCache]) {
    for (const [key, perFont] of cache) {
      // A map of one entry halves to zero: without this the counter stays
      // pinned over the cap and every later measurement re-walks every font.
      const drop = perFont.size >> 1;
      if (drop === 0) {
        if (perFont.size === 0) cache.delete(key);
        continue;
      }
      let dropped = 0;
      for (const text of perFont.keys()) {
        if (dropped >= drop) break;
        perFont.delete(text);
        dropped++;
      }
      cachedWidths -= dropped;
    }
  }
}

function noteCachedWidth() {
  if (++cachedWidths > MAX_CACHED_WIDTHS) trimWidthCaches();
}
const pendingDomWidths = new Map();
let collectingDomWidths = false;
let measureSegmenter;

function graphemeCount(text) {
  if (measureSegmenter === undefined) {
    measureSegmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : null;
  }
  if (measureSegmenter === null) return Array.from(text).length;
  let n = 0;
  for (const _ of measureSegmenter.segment(text)) n++;
  return n;
}

/** Canvas advance under `spec`. Used directly for ordinary runs and as a
 * throwaway estimate while discovering all strings a DOM-measured
 * paragraph will need. */
function measureCanvasWidth(text, spec) {
  let perFont = widthCache.get(spec.key);
  if (perFont === undefined) {
    perFont = new Map();
    widthCache.set(spec.key, perFont);
  }
  const hit = perFont.get(text);
  if (hit !== undefined) return hit;

  const ctx = getCtx();
  setFont(ctx, spec);
  let width = ctx.measureText(text).width;
  if (!("letterSpacing" in ctx)) {
    // Arithmetic fallback (pre-2025 Safari): CSS adds tracking after every
    // grapheme and word-spacing to every space.
    if (spec.letterSpacingPx !== 0) width += spec.letterSpacingPx * graphemeCount(text);
    if (spec.wordSpacingPx !== 0) {
      let spaces = 0;
      for (const ch of text) if (ch === " " || ch === "\u00A0") spaces++;
      width += spec.wordSpacingPx * spaces;
    }
  }
  perFont.set(text, width);
  noteCachedWidth();
  return width;
}

function cachedDomWidth(text, spec) {
  return domWidthCache.get(spec.key)?.get(text);
}

function queueDomWidth(text, spec) {
  let pending = pendingDomWidths.get(spec.key);
  if (pending === undefined) {
    pending = { spec, texts: new Set() };
    pendingDomWidths.set(spec.key, pending);
  }
  pending.texts.add(text);
}

/** Measure all queued variant-bearing strings in one DOM layout. */
function flushDomWidths() {
  if (pendingDomWidths.size === 0) return;
  if (typeof document === "undefined" || document.body === null) {
    pendingDomWidths.clear();
    return;
  }

  const host = document.createElement("div");
  host.style.cssText =
    "position:absolute;left:-100000px;top:0;visibility:hidden;pointer-events:none;" +
    "white-space:pre;width:max-content;contain:layout style paint;";
  const probes = [];

  for (const { spec, texts } of pendingDomWidths.values()) {
    let perFont = domWidthCache.get(spec.key);
    if (perFont === undefined) {
      perFont = new Map();
      domWidthCache.set(spec.key, perFont);
    }
    for (const text of texts) {
      if (perFont.has(text)) continue;
      if (text.length === 0) {
        perFont.set(text, 0);
        noteCachedWidth();
        continue;
      }
      const span = document.createElement("span");
      applyFontSpec(span, spec);
      span.style.display = "block";
      span.style.width = "max-content";
      span.style.whiteSpace = "pre";
      span.textContent = text;
      host.append(span);
      probes.push({ span, text, spec });
    }
  }
  pendingDomWidths.clear();
  document.body.append(host);
  try {
    // Appending every probe before the first read lets the engine shape and
    // lay them out as one batch rather than forcing a layout per word.
    for (const { span, text, spec } of probes) {
      domWidthCache.get(spec.key).set(text, span.getBoundingClientRect().width);
      noteCachedWidth();
    }
  } finally {
    host.remove();
  }
}

/**
 * Run a discovery pass, then resolve all DOM-only measurements together.
 * The callback's results are intentionally disposable: uncached variant
 * widths use canvas estimates during discovery and become exact only after
 * this function returns.
 */
function collectDomMeasurements(work) {
  if (collectingDomWidths) return work();
  collectingDomWidths = true;
  try {
    return work();
  } finally {
    collectingDomWidths = false;
    flushDomWidths();
  }
}

/** Advance of `text` under `spec` at font-stretch 100%, CSS px. */
function measureWidth(text, spec) {
  if (!requiresDomMeasurement(spec)) return measureCanvasWidth(text, spec);

  const hit = cachedDomWidth(text, spec);
  if (hit !== undefined) return hit;
  queueDomWidth(text, spec);
  if (collectingDomWidths) return measureCanvasWidth(text, spec);

  // A correctly integrated paragraph will have discovered this string in a
  // batch. Keep the primitive safe for direct callers and unusual late
  // paths by resolving a cache miss immediately.
  flushDomWidths();
  return cachedDomWidth(text, spec) ?? measureCanvasWidth(text, spec);
}

const bearingCache = new Map();

/**
 * Source text → what `spec` renders for it. Only the context-free case
 * mappings are ever set on a spec that reaches here (see
 * `supportedTextTransform` in read.ts), so this is the complete mapping.
 *
 * Callers never need this for WIDTH — the probe carries the property and
 * measures source text directly. It exists for the two questions the rendered
 * string does answer: which glyph a protrusion code should be looked up under,
 * and whether the mapping changes LENGTH, which decides whether source offsets
 * still index the glyph run.
 */
function transformedText(text, spec) {
  return caseTransformedText(text, spec.textTransform);
}

/**
 * Side bearings of `ch`: distance from each edge of the advance box to the
 * glyph's ink (clamped ≥ 0 when ink spills past the box, as with italics).
 * Used to stop protrusion at the ink edge for monospace runs.
 */
function measureInkBearings(ch, spec) {
  let perFont = bearingCache.get(spec.key);
  if (perFont === undefined) {
    perFont = new Map();
    bearingCache.set(spec.key, perFont);
  }
  const hit = perFont.get(ch);
  if (hit !== undefined) return hit;

  const ctx = getCtx();
  setFont(ctx, spec);
  // Bearings belong to the glyph that RENDERS, and canvas has no
  // text-transform to apply — so map the character before measuring it.
  // Cached under the source character, which is safe because the transform
  // is part of `spec.key` and so of this cache's per-font bucket.
  const m = ctx.measureText(transformedText(ch, spec));
  // actualBoundingBoxLeft is positive when ink extends LEFT of the origin,
  // so the left bearing (origin → ink) is its negation.
  const bearings = {
    l: Math.max(0, -m.actualBoundingBoxLeft),
    r: Math.max(0, m.width - m.actualBoundingBoxRight),
  };
  perFont.set(ch, bearings);
  return bearings;
}

/** True when the font is fixed-pitch (every glyph shares one advance). */
function isMonospace(spec) {
  return Math.abs(measureWidth("i", spec) - measureWidth("M", spec)) < 0.01;
}

/** Drop cached measurements (call when webfonts finish loading). */
function clearMeasureCache() {
  widthCache.clear();
  domWidthCache.clear();
  cachedWidths = 0;
  pendingDomWidths.clear();
  bearingCache.clear();
  currentKey = "";
}

//#endregion

//#region dom/calibrate

/**
 * Canvas cannot measure at arbitrary font-stretch values (keyword-only API,
 * no font-variation-settings — whatwg/html#3571), so expansion widths come
 * from a one-time per-font DOM calibration: a hidden off-flow span measures
 * one calibration string at 100% and at both expansion endpoints. Variable
 * font interpolation is linear between masters, so per-word widths scale by
 * the measured ratio. Fonts without a responsive wdth axis calibrate to
 * ratio 1, which disables expansion for that run automatically.
 */

/**
 * @typedef {object} StretchCalibration
 * @property {number} ratioAtMax
 *   Width multiplier at font-stretch (100 + 100·max)%. 1 = unresponsive.
 * @property {number} ratioAtMin
 *   Width multiplier at font-stretch (100 − 100·shrink)%.
 * @property {ReadonlyMap<number, number>} [ratios]
 *   Measured width multipliers at each quantized stretch percent the layout
 *   can emit — the renderer's width model is then measured, not
 *   interpolated (wdth axes are not perfectly linear).
 */

const NO_EXPANSION = { ratioAtMax: 1, ratioAtMin: 1 };

const CALIBRATION_STRING =
  "Sphinx of black quartz, judge my vow; 0123456789 flavors of justified text.";
/** Below this width delta (px) the axis is considered unresponsive. */
const RESPONSE_EPSILON = 0.05;

/**
 * Script-representative calibration texts. Expansion must be calibrated
 * against the glyphs that will actually render: under font fallback the
 * primary font's Latin response says nothing about the fallback font's
 * (typically zero) response, and a Latin-calibrated ratio applied to
 * fallback-rendered Hebrew/Arabic makes every expanded line ragged by the
 * full expansion delta. Calibrating with the run's own script makes the
 * existing responsiveness detection work per script: an unresponsive
 * fallback calibrates to ratio 1 and expansion disables for exactly those
 * runs, while a genuinely variable RTL font keeps it.
 */
// Letters only, no spaces: the SPACE glyph comes from the primary font
// (fallback only covers missing glyphs), so a space in the sample would
// leak the primary font's response into the fallback's calibration —
// enough (~0.1%) to clear RESPONSE_EPSILON and keep useless expansion on.
const HEBREW_SAMPLE = "אבגדהוזחטיכלמנסעפצקרשת";
const ARABIC_SAMPLE = "الحمدللهربالعالمينوبهنستعين";
// Han + kana + Hangul: CJK typically renders via a system fallback when
// the author's primary is a Latin webfont, with the same mismatch.
const CJK_SAMPLE = "永国酬鷹醸あかすなのはたまアカナタマ가나다라마바사";

function calibrationTextFor(runText) {
  let text = "";
  let tag = "";
  if (runText !== undefined) {
    if (/\p{Script=Hebrew}/u.test(runText)) {
      text = HEBREW_SAMPLE;
      tag = "he";
    }
    if (/\p{Script=Arabic}/u.test(runText)) {
      text += ARABIC_SAMPLE;
      tag += "ar";
    }
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(runText)) {
      text += CJK_SAMPLE;
      tag += "cjk";
    }
  }
  return text === "" ? { text: CALIBRATION_STRING, tag: "" } : { text, tag };
}

const calibrationCache = new Map();

function calibrateStretch(spec, maxPct, minPct, samplePcts = [], runText) {
  const { text: calibrationText, tag } = calibrationTextFor(runText);
  const cacheKey = `${spec.key}|${maxPct}|${minPct}|${samplePcts.join(",")}|${tag}`;
  const hit = calibrationCache.get(cacheKey);
  if (hit !== undefined) return hit;

  // An author-pinned wdth overrides any font-stretch we emit — expansion
  // would silently no-op, so disable it up front. Likewise an author
  // font-stretch ≠ 100%: our per-line value would clobber it.
  if (
    spec.variationSettings.includes('"wdth"') ||
    (spec.stretch !== "100%" && spec.stretch !== "normal")
  ) {
    calibrationCache.set(cacheKey, NO_EXPANSION);
    return NO_EXPANSION;
  }
  if (typeof document === "undefined" || document.body === null) return NO_EXPANSION;

  const host = document.createElement("div");
  host.style.cssText =
    "position:absolute;left:-100000px;top:0;visibility:hidden;white-space:pre;width:max-content;contain:layout style;";
  const span = document.createElement("span");
  // Expansion must be calibrated with the same substitutions/features the
  // run renders with: small caps, alternate figures, stylistic sets, and
  // the other font-variant longhands can all change the response of its
  // glyph mix to the width axis.
  applyFontSpec(span, spec);
  span.textContent = calibrationText;
  host.append(span);
  document.body.append(host);

  const widthAt = (stretch) => {
    span.style.fontStretch = stretch;
    return span.getBoundingClientRect().width;
  };

  let result;
  try {
    const base = widthAt("100%");
    const wide = widthAt(maxPct + "%");
    const narrow = widthAt(minPct + "%");
    const ratioAtMax = base > 0 && Math.abs(wide - base) > RESPONSE_EPSILON ? wide / base : 1;
    const ratioAtMin = base > 0 && Math.abs(narrow - base) > RESPONSE_EPSILON ? narrow / base : 1;
    let ratios;
    if (base > 0 && (ratioAtMax !== 1 || ratioAtMin !== 1) && samplePcts.length > 0) {
      ratios = new Map();
      for (const pct of samplePcts) {
        // Unresponsive side: pin to 1 so layout matches the disabled budget.
        if (pct > 100 && ratioAtMax === 1) ratios.set(pct, 1);
        else if (pct < 100 && ratioAtMin === 1) ratios.set(pct, 1);
        else ratios.set(pct, widthAt(pct + "%") / base);
      }
    }
    result = { ratioAtMax, ratioAtMin, ratios };
  } finally {
    host.remove();
  }

  calibrationCache.set(cacheKey, result);
  return result;
}

/**
 * The calibration of the "scale" method: a transform widens every glyph, its
 * space included, by exactly the factor it is given, whatever the font, so
 * there is nothing to measure.
 */
function scaleCalibration(maxPct, minPct, samplePcts) {
  return {
    ratioAtMax: maxPct / 100,
    ratioAtMin: minPct / 100,
    ratios: new Map(samplePcts.map((pct) => [pct, pct / 100])),
  };
}

/** Drop calibrations (call when webfonts finish loading). */
function clearCalibrationCache() {
  calibrationCache.clear();
}

//#endregion

//#region dom/optical

/**
 * Measured optical protrusion: derives a font's own protrusion table by
 * rendering its glyphs and asking how far each one must hang for the margin
 * to LOOK straight, rather than by consulting a table tuned for other fonts.
 *
 * The model is one equation with two ingredients:
 *
 *     s = clamp( P(glyph) − P(letters) , ink line , geometric ceiling )
 *
 * POSITION. P is the ink centroid of the line's leading window — the glyph
 * plus the text after it, each column of ink weighted by how close it sits to
 * the margin. Because shifting a glyph translates its ink, the centroid moves
 * one-for-one with the shift, so the hang that aligns a glyph's perceived
 * position with an ordinary letter's is exactly the difference of their
 * centroids: nothing is solved or searched, and two glyphs of near-identical
 * construction get near-identical values by construction. (Its predecessor
 * read each glyph's leftmost ink instead, which for a hairline crossbar
 * misaligns the stem the eye actually locks onto — an 'f' and a 't' came out
 * 104 thousandths apart.) The window makes P local: a light mark's perceived
 * position leans on the text beyond it, a letter's barely does.
 *
 * RESTRAINT. Ink outside the margin is far louder than white inside it, and
 * the centroid cannot see that asymmetry, so how far a glyph may travel is a
 * separate, purely geometric bound — anchored on the STEMS' INK LINE, not the
 * advance edge, because the ink line is what the eye reads as the margin. The
 * two anchors differ by a hair in a proportional face; in a monospace face the
 * stems sit a tenth of an advance inside their cells, and an advance-edge
 * bound licensed hangs the eye rejected (IBM Plex Mono 't', whose ink is
 * already the leftmost in the face, was hung further out). Outward, then: a
 * glyph may take its ink a small allowance past the stems' ink line — beyond
 * that only in the proportion its ink is too light to conspicuously cross,
 * which at the light end frees a stop to straddle the margin while a capital
 * T, with a feather-light edge but a letter's worth of ink, must keep that
 * ink in. The bound never goes below zero: geometry may refuse a hang, but
 * never demands ink outside the margin on its own.
 *
 * The ink line is the other end of that clamp, and it does more work than
 * "limit" suggests: it is a floor, so a glyph the face sets loose — a quote
 * or a stop, with far more side bearing than a stem — is brought OUT to it
 * even where the centroid asked for less, and that is where most of such a
 * mark's hang actually comes from. In the other direction it lets a glyph the
 * face draws to hang (a 't' whose crossbar starts at the origin) come back IN
 * until its ink lines up with a stem's, which is the one case that yields a
 * negative value. Tradition rarely indents, and a monospace face is a visible
 * cell grid rather than a set of proportional bearings, so negative values are
 * suppressed for monospace faces.
 *
 * NOISE. The letters that actually begin and end lines ought to need almost no
 * correction, so how far their readings scatter IS this measurement's error on
 * this face — a monospace face, whose narrow letters sit centred in a cell
 * while its wide ones fill it, scatters them by a whole pixel where a serif
 * scatters them by a tenth of that. Every reading passes through a smooth
 * shrinkage (a garrote) against that spread: a reading inside the noise is not
 * evidence of anything and goes to zero, a stop's many-sigma reading is barely
 * touched, and — unlike a hard cut — nothing sits on a cliff where two similar
 * glyphs land on opposite sides of the threshold.
 *
 * The centroid is not an analogy borrowed from typography: perceived position
 * IS the centroid of the stimulus, which is the standing result in the
 * psychophysics of visual localization (Whitaker & McGraw and successors,
 * where the centroid beat peak and points of inflexion as the primitive
 * determining perceived location). What this file adds to that is the window
 * and the restraint, both of which are typography rather than vision.
 *
 * Validation was done with external harnesses (a browser driving this module
 * over ~19 faces, against microtype's per-font configs and Hoefler Text's
 * `opbd`, plus a blurred-line-edge metric over a held-out corpus); they need
 * fonts and a served page, so they do not live in this repo and the numbers
 * below cannot be reproduced from it. Recorded for provenance rather than as
 * a claim the code substantiates: ~68‰ mean deviation from 320 hand-tuned
 * values where the nine-constant predecessor scored ~74‰, and a perceived
 * edge tighter than microtype's generic table on 148 of 228 held-out cells.
 * Those aggregate figures predate the later suppression of negative values
 * for monospace faces; proportional-face values are unchanged.
 * The tables remain much closer to each other than to any measurement (~34‰),
 * which is the honest shape of the result: measurement does not reproduce
 * hand-tuning, and gains concentrate in monospace and serif faces while sans
 * runs a few percent behind the generic table on that metric.
 *
 * What IS checkable here: the characters print tunes most carefully land on
 * print's own values — line-end 'r' near microtype's uniform 50‰, hyphens in
 * the 400–550‰ band print uses — and `test-e2e` pins the cross-engine and
 * cache behaviour.
 */

/**
 * How each constant was chosen matters, because the instruments available
 * answer different questions and cannot be swapped:
 *
 *   - The RESTRAINT constants (allowance, heft, the ceiling's anchors and the
 *     clamp's very shape) were chosen leave-one-face-out against the
 *     hand-tuned references (microtype's per-font configs, Hoefler's `opbd`)
 *     — the only instrument that sees ink leave the margin. The choice was
 *     unanimous across folds. The blur metric gets no vote here: it prefers
 *     protrusion without limit, so any restraint reads to it as a loss.
 *   - The WINDOW was chosen by the held-out blur metric (spread of perceived
 *     line edges over a corpus), the instrument for how a margin reads; its
 *     optimum is interior, both neighbours scoring worse.
 *   - The NOISE multiple is one standard error, fixed by principle: the
 *     references contain no monospace face — where the error lives — and pick
 *     zero unanimously, while the blur metric shares the model's estimator and
 *     prefers protrusion without limit. Neither can see this constant.
 */
/** Window decay length, in em: column ink at distance d from the margin
 * weighs exp(−d/λ) in the centroid. */
const LAMBDA_EM = 0.45;
/** Standard errors a reading is shrunk by (nonnegative garrote). */
const NOISE_K = 1;
/** Ink allowed past the stems' ink line for any glyph, as a fraction of the
 * em. */
const ALLOW_EM = 0.05;
/** Ink mass, against a lowercase 'n's, at which a glyph stops being light
 * enough to straddle the margin and must start keeping its ink inside. */
const HEFT_K = 0.3;
/** Raster size. Not the page's size: protrusion is scale-free. Larger than
 * reading size on purpose — one pixel at 16px is a tenth of a monospace
 * advance, which quantized those values into visible steps. */
const RASTER_PX = 32;
/** Raster cells are laid out this many columns wide, so the canvas stays a
 * compact rectangle rather than the 67 × 11,750 px column a single file of
 * them needs — tall enough to risk conservative mobile canvas limits.
 *
 * It reads slightly MORE than that column did, not less: the last row is
 * padded out to full width, costing about 3% of the readback overall and 6%
 * of the geometry pass, whose cell count divides least evenly. The horizontal
 * clip below is the other half of the price. */
const RASTER_COLUMNS = 8;
/**
 * Alpha at which a rasterized pixel starts to count as ink, and the pedestal
 * subtracted from every pixel that clears it.
 *
 * Perceived position is not the centroid of all the light: it is the centroid
 * taken "between limits defined by contrast threshold" (Whitaker & McGraw
 * 1998), and their model both truncates at that threshold AND subtracts it
 * from the profile inside the integral, which is what makes perceived offset
 * fall to zero as a stimulus approaches its own detection threshold. Here
 * that is `max(0, α − INK_PRESENT)` in the centroid. The geometry pass shares
 * the threshold but not the subtraction — it asks only which pixels are ink,
 * to total a glyph's mass and find its centre, and a pedestal there would
 * just scale both.
 *
 * Practically it is the antialiased fringe this suppresses — which is most of
 * the raster of a hairline crossbar, and therefore most of what made an 'f'
 * and a 't' disagree. An exponent on coverage suppresses the fringe about
 * equally well (measured), but coverage is a partial-AREA quantity, so the
 * physically faithful weight on it is linear; the threshold is where the
 * literature puts this behaviour, and it costs no extra parameter.
 *
 * The value is not delicate: anywhere from 0.08 to 0.4 scores the same on
 * both instruments (68.7–68.9‰ against the references, 148–150 of 228 cells
 * on the outcome metric), and 0.2 is the middle of that flat region.
 */
const INK_PRESENT = 0.2;
/**
 * `INK_PRESENT` restated in raw alpha bytes, so the scans below can reject a
 * blank pixel — most of every cell — with an integer compare instead of a
 * division. `MIN` is the inclusive threshold, `OVER` the strict one.
 *
 * The two differ whenever `INK_PRESENT * 255` lands on a whole byte, as 0.2
 * does: 51/255 is exactly the double 0.2, so a pixel at 51 clears the
 * inclusive test and fails the strict one.
 *
 * Each is found by evaluating the very comparison it replaces, rather than
 * written as `INK_PRESENT * 255`, so the substitution is exact by
 * construction for whatever value the constant later takes — not only for the
 * ones where that product happens to round the same way.
 */
const INK_BYTE_MIN = (() => {
  let byte = 0;
  while (byte < 255 && byte / 255 < INK_PRESENT) byte++;
  return byte;
})();
const INK_BYTE_OVER = (() => {
  let byte = INK_BYTE_MIN;
  while (byte < 255 && byte / 255 <= INK_PRESENT) byte++;
  return byte;
})();
/** Lowercase letters whose advances change under any caps variant, used to
 * check that this canvas really applies the variant before trusting it. */
const CAPS_PROBE = "handgloves";
/** Stand-ins for "whatever follows a line's first glyph", averaged over, so
 * one glyph's value does not depend on one arbitrary neighbour. */
const TAILS = ["nono", "aese"];
const HEADS = ["onon", "esea"];
/** The reference for flush: common letters whose edge on this side is a plain
 * vertical stem. Their mean centroid defines where an ordinary letter's ink
 * sits, and their mean side bearing defines the ink line a glyph may indent
 * back to. */
const STEM_REFERENCE = { l: ["n", "h", "m", "u", "r", "b", "p", "k"], r: ["d", "h", "n", "m", "u", "l", "k", "q"] };
/** The letters that actually begin and end lines: their scatter is the
 * measurement's own noise on this face. */
const POPULATION = {
  l: ["t", "a", "s", "w", "o", "c", "n", "h", "d", "r", "i", "l", "f", "m", "p", "b", "e", "g"],
  r: ["e", "s", "d", "t", "n", "y", "r", "o", "l", "f", "h", "m", "a", "g", "k", "w", "p", "x"],
};
/** Characters that can begin or end a line and might want to hang. Letters and
 * digits are included because the whole point is to discover, not assume,
 * which shapes need it; anything absent inherits via `protrusionCodes`. */
const CANDIDATES = [
  ...`“”‘’"'.,;:!?-–—‐()[]{}«»‹›¡¿*/@%~_+‚„<>\\|=&`,
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."0123456789",
];

/**
 * The characters a measured table forms an opinion about. Callers need this
 * to tell "measured zero" (this glyph needs no hang) from "never examined"
 * (the raster pass has no candidate for it, as with the RTL stops), since
 * only the latter should fall back to a table.
 */
const opticalCandidates = CANDIDATES;

let shared = null;
let unavailable = false;

/** Element-backed, like measure.ts — Firefox's OffscreenCanvas desyncs font
 * state. */
function context() {
  if (unavailable) return null;
  if (shared !== null) return shared;
  try {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (ctx === null) {
      unavailable = true;
      return null;
    }
    shared = ctx;
    return shared;
  } catch {
    unavailable = true;
    return null;
  }
}

const protrusionCache = new Map();

/**
 * Drop every measured table. Callers MUST do this whenever the fonts on the
 * page may have changed: a table measured before a webfont arrived describes
 * the FALLBACK's glyphs, and nothing about the spec — which names only the
 * family — distinguishes the two, so the stale table would otherwise be
 * served against the loaded face forever. This is the same hazard that makes
 * measure.ts and calibrate.ts drop their caches on `loadingdone`.
 */
function clearOpticalCache() {
  protrusionCache.clear();
}

/**
 * Everything about a spec that can change a glyph's SHAPE, and so its measured
 * table — ignoring the size and spacing the page uses, since protrusion is
 * expressed in thousandths of an advance and letter/word spacing do not change
 * shapes. Exported because any cache keyed more loosely than this one silently
 * serves one variant's table for another: small caps and lowercase are
 * different glyphs at the same family, weight and style.
 *
 * It errs toward including too much. `stretch` and `variationSettings` cannot
 * be applied to a canvas at all (no API for either), so today they can only
 * split the cache rather than change a value — but a spec that reaches here
 * differing in them is one the raster silently cannot honour, and keying them
 * apart is the conservative direction. Numerals, ligatures and feature
 * settings genuinely reshape candidates (old-style figures are the obvious
 * case, and digits are candidates), so they belong here outright.
 */
function opticalFontKey(spec) {
  return [
    `${spec.style} ${spec.weight} ${RASTER_PX}px ${spec.family}`,
    spec.stretch,
    spec.variationSettings,
    spec.variantCaps,
    spec.variantAlternates,
    spec.variantEastAsian,
    spec.variantPosition,
    spec.numeric,
    spec.ligatures,
    spec.featureSettings,
  ].join("|");
}

/**
 * A font to measure. Every field but `family` is optional and defaults to the
 * CSS initial value, so callers outside the library can ask for a face by
 * name; internally a full `FontSpec` satisfies it structurally.
 *
 * @typedef {object} OpticalFontSpec
 * @property {string} family
 *   A CSS family list; the first entry is what gets rasterized.
 * @property {string} [style]
 * @property {string} [weight]
 * @property {string} [stretch]
 * @property {string} [variationSettings]
 * @property {string} [variantCaps]
 * @property {string} [variantAlternates]
 * @property {string} [variantEastAsian]
 * @property {string} [variantPosition]
 * @property {string} [numeric]
 * @property {string} [ligatures]
 * @property {string} [featureSettings]
 */

/** CSS initial values, so a caller need only name a family. */
function fullSpec(spec) {
  return {
    style: "normal",
    weight: "400",
    stretch: "100%",
    variationSettings: "normal",
    variantCaps: "normal",
    variantAlternates: "normal",
    variantEastAsian: "normal",
    variantPosition: "normal",
    numeric: "normal",
    ligatures: "normal",
    featureSettings: "normal",
    ...spec,
  };
}

/**
 * The measured protrusion table for a font, or undefined when the browser
 * cannot rasterize and read back (in which case callers keep their tables).
 * Cached per font, since a page has very few distinct ones.
 */
function opticalProtrusion(input) {
  const spec = fullSpec(input);
  const key = opticalFontKey(spec);
  const hit = protrusionCache.get(key);
  if (hit !== undefined || protrusionCache.has(key)) return hit;
  const table = measure(spec);
  protrusionCache.set(key, table);
  return table;
}

function measure(spec) {
  const draw = context();
  if (draw === null) return undefined;
  const font = `${spec.style} ${spec.weight} ${RASTER_PX}px ${spec.family}`;
  const applyFont = () => {
    draw.font = font;
    draw.textBaseline = "alphabetic";
    // Explicit even for `normal`: engines disagree on whether assigning the
    // shorthand resets this canvas longhand, and this shared context must not
    // leak one measured variant into the next.
    draw.fontVariantCaps = spec.variantCaps;
  };
  applyFont();
  /**
   * Memoized text metrics. The candidates are measured repeatedly — once for
   * their advance and again for their bearing, on each side — and a face with
   * many candidates spends real time in measureText for it (a quarter of the
   * whole measurement in WebKit).
   *
   * Valid for this call because the font never changes within it: every canvas
   * resize below resets the context and is immediately followed by
   * `applyFont()` restoring the identical string, and the caps probe measures
   * `draw` directly rather than through here, so its temporary font never
   * reaches the memo.
   */
  const metricsMemo = new Map();
  const metricsOf = (text) => {
    let box = metricsMemo.get(text);
    if (box === undefined) {
      box = draw.measureText(text);
      metricsMemo.set(text, box);
    }
    return box;
  };
  const advance = (text) => metricsOf(text).width;
  if (advance("n") <= 0) return undefined;
  // A canvas that cannot shape this spec's font-variant would measure the
  // WRONG GLYPHS and cache them silently. WebKit has no canvas
  // `fontVariantCaps` at all, but assigning it still "works" — it becomes an
  // ordinary JS property that reads back the value it was given — so the
  // assignment and a readback both lie; only the rendered advance tells the
  // truth. measure.ts records the same rule for widths: caps support is
  // port-dependent and must never be assumed.
  if (spec.variantCaps !== "normal") {
    const variantWidth = draw.measureText(CAPS_PROBE).width;
    draw.font = `${spec.style} ${spec.weight} ${RASTER_PX}px ${spec.family}`;
    draw.fontVariantCaps = "normal";
    if (draw.measureText(CAPS_PROBE).width === variantWidth) return undefined;
    applyFont();
  }
  const monoAdvances = ["i", "W", ".", "m"].map(advance);
  const monospace =
    Math.max(...monoAdvances) - Math.min(...monoAdvances) <= 0.01;

  // Only the leading window is rasterized and read back.
  const pad = Math.round(RASTER_PX * 0.5); // ink hanging before the pen still counts
  const win = Math.round(RASTER_PX * 1.6);
  const strip = pad + win;
  const asc = Math.round(RASTER_PX * 1.05);
  const cellH = asc + Math.round(RASTER_PX * 0.4);
  const gridFor = (count) => {
    const columns = Math.min(RASTER_COLUMNS, Math.max(1, count));
    return {
      columns,
      width: strip * columns,
      height: cellH * Math.ceil(Math.max(1, count) / columns),
    };
  };
  /**
   * Reproduce the old one-column canvas boundary for every grid column.
   * Probe strings deliberately extend beyond the leading window; without a
   * horizontal clip their tail ink lands in the adjacent cell and receives
   * that cell's maximum centroid weight. Keep the full canvas height so
   * vertical raster behavior remains identical to the validated strip.
   */
  const fillClippedToColumn = (text, x, y, cellX, canvasHeight) => {
    draw.save();
    draw.beginPath();
    draw.rect(cellX, 0, strip, canvasHeight);
    draw.clip();
    draw.fillText(text, x, y);
    draw.restore();
  };

  /**
   * Per-glyph geometry from single-glyph rasters: ink mass relative to a
   * lowercase 'n' and the centre of that ink, which together bound how far a
   * glyph may travel outward. Bearings come from measureText, not the raster,
   * so they are exact rather than pixel-quantized.
   *
   * @typedef {object} Geometry
   * @property {number} mass
   * @property {number} centre
   */
  let geometry;
  /**
   * The rows of a cell any candidate's ink can occupy, recorded while the
   * geometry pass is already reading every glyph. A cell is a whole ascender
   * plus descender tall, but no face fills it: roughly a third of its rows are
   * blank in every one, and the centroid pass — far the larger scan — can skip
   * them.
   *
   * Sound only because every glyph a centroid string can contain is itself a
   * candidate: TAILS and HEADS are built from letters that CANDIDATES already
   * covers, so this union bounds all the ink that pass can see. A stand-in
   * drawn from outside CANDIDATES would silently clip. The band is recorded
   * against `>=` where the centroid tests `>`, so it errs inclusive.
   */
  let bandTop = cellH;
  let bandBottom = -1;
  try {
    const glyphs = [...CANDIDATES, "n"];
    const grid = gridFor(glyphs.length);
    draw.canvas.width = grid.width;
    draw.canvas.height = grid.height;
    applyFont();
    draw.clearRect(0, 0, grid.width, grid.height);
    draw.fillStyle = "#000";
    glyphs.forEach((g, i) => {
      const cellX = (i % grid.columns) * strip;
      const cellY = Math.floor(i / grid.columns) * cellH;
      fillClippedToColumn(g, cellX + pad, cellY + asc, cellX, grid.height);
    });
    const img = draw.getImageData(0, 0, grid.width, grid.height);
    // Hoisted: `data` is an IDL attribute, so reading it per pixel is a getter
    // call the engine is not obliged to fold away.
    const data = img.data;
    const measured = glyphs.map((g, i) => {
      let mass = 0;
      let moment = 0;
      const cellX = (i % grid.columns) * strip;
      const cellY = Math.floor(i / grid.columns) * cellH;
      for (let dy = 0; dy < cellH; dy++) {
        let at = ((cellY + dy) * grid.width + cellX) * 4 + 3;
        for (let x = 0; x < strip; x++, at += 4) {
          const raw = data[at];
          if (raw >= INK_BYTE_MIN) {
            const a = raw / 255;
            mass += a;
            moment += a * (x + 0.5 - pad);
            if (dy < bandTop) bandTop = dy;
            if (dy > bandBottom) bandBottom = dy;
          }
        }
      }
      // A glyph with an advance but NO ink — a space, or a face that renders
      // some candidate blank — has no position to measure. Marking it here
      // keeps it out of the table entirely; left to the arithmetic below it
      // would take mass 0, read as maximally light, and be granted a hang of
      // half its advance on the strength of the tail's ink alone.
      return mass > 0 ? { mass, centre: moment / mass } : null;
    });
    const nMass = measured[glyphs.length - 1]?.mass ?? 0;
    if (nMass <= 0) return undefined; // no ink for 'n': nothing to measure against
    geometry = new Map(
      glyphs.flatMap((g, i) => {
        const m = measured[i];
        return m === null || m === undefined ? [] : [[g, { centre: m.centre, mass: m.mass / nMass }]];
      }),
    );
  } catch {
    // A tainted or otherwise unreadable canvas: fall back to the tables.
    unavailable = true;
    return undefined;
  }

  /**
   * Ink centroid of the leading window, in raster px from the pen origin:
   * each column's ink weighted by exp(−d/λ) in its distance d from the
   * margin, summed over the stand-in contexts. Read from a SHARP raster —
   * this is a first moment, so it needs no blur to be smooth in the hang, and
   * blurring would only bleed neighbouring ink across the window edge.
   */
  const centroids = (strings, side) => {
    const grid = gridFor(strings.length);
    draw.canvas.width = grid.width;
    draw.canvas.height = grid.height;
    applyFont();
    draw.clearRect(0, 0, grid.width, grid.height);
    draw.fillStyle = "#000";
    strings.forEach((s, i) => {
      const cellX = (i % grid.columns) * strip;
      const cellY = Math.floor(i / grid.columns) * cellH;
      const x =
        side === "l"
          ? cellX + pad
          : cellX + strip - pad - advance(s);
      fillClippedToColumn(s, x, cellY + asc, cellX, grid.height);
    });
    const img = draw.getImageData(0, 0, grid.width, grid.height);
    const data = img.data;
    // A row of the band at a time, not a column of the cell at a time: the
    // readback is row-major, so walking it by column strides a whole canvas
    // row per pixel and misses cache on every one. Each column still sums in
    // increasing-dy order, so the totals are bit-identical, not merely equal.
    // No recorded band means the geometry pass found no ink at all, which the
    // 'n' mass check already rejects; fall back to the whole cell regardless.
    const noBand = bandBottom < bandTop;
    const dy0 = noBand ? 0 : Math.max(0, bandTop - 1);
    const dy1 = noBand ? cellH - 1 : Math.min(cellH - 1, bandBottom + 1);
    const cols = new Float64Array(strip);
    return strings.map((_, i) => {
      let sum = 0;
      let moment = 0;
      const cellX = (i % grid.columns) * strip;
      const cellY = Math.floor(i / grid.columns) * cellH;
      cols.fill(0);
      for (let dy = dy0; dy <= dy1; dy++) {
        let at = ((cellY + dy) * grid.width + cellX) * 4 + 3;
        for (let x = 0; x < strip; x++, at += 4) {
          const raw = data[at];
          if (raw >= INK_BYTE_OVER) cols[x] = cols[x] + (raw / 255 - INK_PRESENT);
        }
      }
      for (let x = 0; x < strip; x++) {
        // Distance from the pen origin into the line, on either side.
        const d = side === "l" ? x - pad : strip - pad - 1 - x;
        const w = cols[x] * Math.exp(-Math.max(0, d) / RASTER_PX / LAMBDA_EM);
        sum += w;
        moment += w * (d + 0.5);
      }
      return sum > 0 ? moment / sum : null;
    });
  };

  const table = {};
  for (const side of ["l", "r"]) {
    const contexts = side === "l" ? TAILS : HEADS;
    const refSet = STEM_REFERENCE[side];
    const popSet = POPULATION[side];
    // Space-prefixed keys measure a letter AS A REFERENCE, separately from the
    // same letter as a candidate.
    const measuredAsReference = [...new Set([...refSet, ...popSet])].map((r) => ` ${r}`);
    const strings = [];
    const owner = [];
    for (const ch of [...CANDIDATES, ...measuredAsReference]) {
      const glyph = ch.startsWith(" ") ? ch.slice(1) : ch;
      for (const t of contexts) {
        strings.push(side === "l" ? glyph + t : t + glyph);
        owner.push(ch);
      }
    }
    let cells;
    try {
      cells = centroids(strings, side);
    } catch {
      unavailable = true;
      return undefined;
    }
    const sums = new Map();
    cells.forEach((v, i) => {
      if (v === null) return;
      const rec = sums.get(owner[i]) ?? [];
      rec.push(v);
      sums.set(owner[i], rec);
    });
    const meanOf = (k) => {
      const rec = sums.get(k);
      if (rec === undefined || rec.length === 0) return null;
      return rec.reduce((a, b) => a + b, 0) / rec.length;
    };
    const refs = refSet.map((r) => meanOf(` ${r}`)).filter((v) => v !== null);
    if (refs.length === 0) return undefined;
    const reference = refs.reduce((a, b) => a + b, 0) / refs.length;
    // The bearing a plain stem keeps, defining the ink line of a flush margin.
    applyFont();
    const bearingOf = (ch) => {
      const box = metricsOf(ch);
      // Signed: negative when ink hangs before the pen (an italic 'f').
      return side === "l" ? -box.actualBoundingBoxLeft : advance(ch) - box.actualBoundingBoxRight;
    };
    const stemBearing = refSet.reduce((a, r) => a + bearingOf(r), 0) / refSet.length;
    /**
     * The noise floor: the spread of the letters that actually begin and end
     * lines. Reading one glyph's position finer than the letters' own scatter
     * would be reading noise — and in a monospace face that scatter is most of
     * what the centroid sees, since every advance is the same width whatever
     * the ink inside it does.
     */
    const pop = popSet.map((r) => meanOf(` ${r}`)).filter((v) => v !== null);
    const popMean = pop.length > 0 ? pop.reduce((a, b) => a + b, 0) / pop.length : reference;
    const noise =
      pop.length < 2
        ? 0
        : NOISE_K * Math.sqrt(pop.reduce((sum, v) => sum + (v - popMean) ** 2, 0) / (pop.length - 1));
    for (const ch of CANDIDATES) {
      const mu = meanOf(ch);
      if (mu === null) continue;
      const adv = advance(ch);
      if (adv <= 0) continue;
      const geo = geometry.get(ch);
      if (geo === undefined) continue;
      // The reading: this glyph's perceived position against an ordinary
      // letter's, shrunk by the measurement's own noise. The garrote leaves a
      // stop's many-sigma reading nearly whole, zeroes anything inside the
      // noise, and has no cliff between the two.
      const raw = mu - reference;
      const read = raw * Math.max(0, 1 - (noise / (Math.abs(raw) || 1e-9)) ** 2);
      // The geometric bound, interpolating between two anchors by how light
      // the glyph is. Heavy end: ink up to the stems' ink line, since a
      // letter's ink crossing the line the eye reads as the margin is the
      // conspicuous failure. Light end: out to the centre of the glyph's own
      // ink, straddling the margin, which is every tradition's treatment of a
      // stop — a mark too light to read at full weight is not judged by the
      // stem line it cannot visually anchor. Both plus a small allowance,
      // never negative: geometry may refuse a hang, only the reading can ask
      // for an indent. Inward: back until its ink lines up with a stem's.
      const bearing = bearingOf(ch);
      const inkLine = bearing - stemBearing;
      const centre = side === "l" ? geo.centre : adv - geo.centre;
      const light = Math.exp(-((geo.mass / HEFT_K) ** 2));
      const ceiling = Math.max(0, (1 - light) * inkLine + light * centre + RASTER_PX * ALLOW_EM);
      const floor = Math.min(inkLine, ceiling);
      const permille = Math.round((Math.min(Math.max(read, floor), ceiling) / adv) * 1000);
      // A monospace face exposes its equal advances as a visible grid.
      // Indenting one glyph while its neighbours remain flush breaks that grid;
      // outward optical correction remains useful, inward correction does not.
      if (monospace && permille < 0) continue;
      if (Math.abs(permille) < 15) continue; // below the rendering threshold
      (table[ch] ??= {})[side] = permille;
    }
  }
  return Object.keys(table).length > 0 ? table : undefined;
}

//#endregion

//#region core/badness

/**
 * TeX-exact badness and demerits arithmetic (TeX: The Program §108, §834,
 * §859). Pure functions of numbers; the breaker composes them.
 */

/** TeX's "infinite" badness. */
const INF_BAD = 10000;

/**
 * The stretch-to-flex ratio at which a line becomes underfull by TeX's
 * default standards: \hbadness=1000 is the badness above which TeX reports
 * an underfull hbox, and 100·r³ = 1000 at r = ∛10 ≈ 2.15 (spaces at about
 * twice their natural width under default spacing).
 */
const UNDERFULL_RATIO = Math.cbrt(10);

/**
 * How far a lastLineMinWidth ending is willing to stretch its word glue to
 * reach the threshold, as a stretch-to-flex ratio: the willingness scales
 * with the setting, so demanding rectangles (1) works the spaces up to the
 * underfull bound (~2× natural) while a gentle floor (0.33) barely opens
 * them (~1.35×). Endings that would need more revert to natural spacing
 * entirely — all or nothing: a line both stretched and still short reads
 * worse than a ragged one. Shared by the breaker's ending cost and the
 * layout floor so pricing and rendering can never disagree about
 * reachability.
 */
function maxEndingStretch(minWidth) {
  return minWidth * UNDERFULL_RATIO;
}

/**
 * Penalties at or above this value forbid a break; at or below its negation,
 * force one.
 */
const INF_PENALTY = 10000;

const Fitness = {
  Tight: 0,
  Decent: 1,
  Loose: 2,
  VeryLoose: 3,
};
/**
 * @typedef {(typeof Fitness)[keyof typeof Fitness]} Fitness
 */

/**
 * badness(t, s) ≈ 100·(t/s)³ using TeX's integer approximation
 * (⌊(⌊297·t/s⌋³ + 2¹⁷) / 2¹⁸⌋), so fixtures reproduce TeX's exact values:
 * a line stretched by its full stretchability (t = s) has badness 100, half
 * of it badness 12.
 *
 * `t` is the stretch or shrink needed (≥ 0), `s` the amount available.
 */
function badness(t, s) {
  if (t <= 0) return 0;
  if (s <= 0) return INF_BAD;
  const r = Math.floor((297 * t) / s);
  if (r > 1290) return INF_BAD;
  return Math.floor((r * r * r + 0x20000) / 0x40000);
}

/**
 * TeX's fitness classification (§834): decent when badness ≤ 12, tight when
 * shrinking beyond that, loose/very-loose when stretching beyond it. Adjacent
 * lines whose classes differ by more than one incur `adjDemerits`.
 */
function fitness(shrinking, b) {
  if (b <= 12) return Fitness.Decent;
  if (shrinking) return Fitness.Tight;
  return b < 100 ? Fitness.Loose : Fitness.VeryLoose;
}

/**
 * Base demerits for one line (§859): (linePenalty + badness)² — capped like
 * TeX at 10⁸ when the sum reaches 10000 — plus/minus the penalty squared for
 * finite positive/negative break penalties. Flag- and fitness-based extras
 * (doubleHyphenDemerits, adjDemerits, finalHyphenDemerits) are added by the
 * breaker, which knows both breakpoints.
 */
function demerits(linePenalty, b, p) {
  const base = linePenalty + b;
  let d = Math.abs(base) >= 10000 ? 100_000_000 : base * base;
  if (p > 0) d += p * p;
  else if (p > -INF_PENALTY) d -= p * p;
  return d;
}

/**
 * demerits() without the 10⁸ cap on the squared term, for paragraph-final
 * fil lines whose badness is deliberately uncapped (see the breaker's fil
 * branch): the cap would re-flatten the short-ending pressure one level up.
 * Identical to demerits() whenever |linePenalty + b| < 10000.
 */
function demeritsUncapped(linePenalty, b, p) {
  const base = linePenalty + b;
  let d = base * base;
  if (p > 0) d += p * p;
  else if (p > -INF_PENALTY) d -= p * p;
  return d;
}

//#endregion

//#region core/cjk

/**
 * CJK (Japanese-first) line-breaking support: script detection, grapheme
 * segmentation, and the kinsoku shori (禁則処理) character classes.
 *
 * CJK text has no inter-word spaces; lines may break between almost any two
 * characters, and justification distributes space BETWEEN characters
 * (JIS X 4051's inter-character expansion) rather than at word gaps. The
 * item builder therefore turns each CJK grapheme cluster into its own box
 * and separates adjacent boxes with a zero-width break penalty plus a small
 * stretchable glue — see buildItems. Everything here is DOM-free.
 */

/**
 * One CJK character: the Han/kana/Hangul scripts by Unicode property (which
 * also covers the astral Han extensions), plus the script-Common code points
 * that live inside CJK text and must be typeset like it — CJK symbols and
 * punctuation (、。「」 etc., U+3000–303F), the kana block's Common members
 * (゠・ー — the prolonged sound mark is NOT Script=Katakana), small kana
 * extensions, and the fullwidth/halfwidth forms (！？ＡＢ｡｢ etc.).
 */
const CJK_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\u30A0\u30FB\u30FC\u31F0-\u31FF\uFF00-\uFF65\uFFE0-\uFFE6]/u;

/**
 * Kinsoku: characters that must never START a line (行頭禁則). JIS X 4051's
 * core set: closing brackets and quotes, sentence and clause stops, mid-dots
 * and fullwidth delimiters, small kana (they modify the preceding syllable),
 * iteration marks, the prolonged sound mark, and hyphen-like dashes — plus
 * their ASCII counterparts, which mixed Japanese/Latin text uses freely.
 * A break whose next line would open with one of these is suppressed.
 */
const kinsokuNotAtLineStart =
  "、。，．・：；？！゛゜´¨‐–—〜゠…‥" + // stops, delimiters, dashes, ellipses
  "」』）〕］｝〉》】〙〗〟’”｠»›" + // closing brackets and quotes
  "ぁぃぅぇぉっゃゅょゎゕゖ" + // small hiragana
  "ァィゥェォッャュョヮヵヶ" + // small katakana
  "ㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ" + // small kana extensions (Ainu)
  "ーヽヾゝゞ々〻" + // prolonged sound + iteration marks
  "｡｣､･ｰ" + // halfwidth forms
  "!?,.:;)]}‼⁇⁈⁉%‰°′″℃-"; // ASCII/compat counterparts

/**
 * Kinsoku: characters that must never END a line (行末禁則): opening
 * brackets and quotes (fullwidth and ASCII). A break whose line would close
 * with one of these is suppressed.
 */
const kinsokuNotAtLineEnd = "「『（〔［｛〈《【〘〖〝‘“｟«‹｢([{";

const NOT_AT_START = new Set(kinsokuNotAtLineStart);
const NOT_AT_END = new Set(kinsokuNotAtLineEnd);

/**
 * May a line break fall between the clusters `before` | `after`? Prohibited
 * when `before` must not end a line (opening bracket) or `after` must not
 * start one (stop, closing bracket, small kana…). Multi-code-point clusters
 * are never kinsoku characters, so Set membership on the whole cluster is
 * exact.
 */
function cjkBreakAllowed(before, after) {
  return !NOT_AT_END.has(before) && !NOT_AT_START.has(after);
}

/**
 * Inter-character glue, as fractions of the neighboring cluster's advance
 * (≈ the em for fullwidth characters): Japanese convention is natural width
 * zero with modest stretch — space appears between characters only when a
 * line needs it — and only a whisker of shrink (characters may kiss, never
 * overlap). 0.1 em stretch per gap justifies a worst-case one-character
 * deficit across a normal measure at a mild ratio without looking gappy.
 */
const CJK_GLUE_STRETCH = 0.1;
const CJK_GLUE_SHRINK = 0.02;

/**
 * Minimal Intl.Segmenter surface (the core's lib target predates its
 * typings; the runtime feature test below is the real gate).
 *
 * @typedef {object} GraphemeSegmenter
 * @property {(text: string) => Iterable<{ segment: string; }>} segment
 */
/**
 * @typedef {new (locales?: string, options?: {
 *   granularity: "grapheme";
 * }) => GraphemeSegmenter} SegmenterCtor
 */

let cjkSegmenter;

/**
 * Grapheme clusters of `text` (Intl.Segmenter). The no-Segmenter fallback
 * splits by code point but keeps combining marks attached to their base, so
 * a cluster is never split by a break opportunity even on old engines.
 */
function graphemes(text) {
  if (cjkSegmenter === undefined) {
    const ctor =
      typeof Intl !== "undefined"
        ? Intl.Segmenter
        : undefined;
    cjkSegmenter = ctor === undefined ? null : new ctor(undefined, { granularity: "grapheme" });
  }
  if (cjkSegmenter !== null) {
    return Array.from(cjkSegmenter.segment(text), (s) => s.segment);
  }
  const out = [];
  for (const cp of text) {
    if (out.length > 0 && /\p{M}/u.test(cp)) out[out.length - 1] += cp;
    else out.push(cp);
  }
  return out;
}

//#endregion

//#region core/protrusion

/**
 * Non-decomposable shape inheritance: characters whose glyph is (or edge-
 * matches) another letter's but that Unicode NFD cannot reduce — stroked
 * Latin forms plus Cyrillic and Greek homoglyphs. Mirrors microtype's
 * \DeclareCharacterInheritance lists, which map exactly these to their
 * Latin lookalikes.
 */
const SHAPE_BASE = {
  // Latin, not decomposable.
  Ł: "L", ł: "l", Đ: "D", đ: "d", Ð: "D", Ø: "O", ø: "o",
  Ŧ: "T", ŧ: "t", Ħ: "H", ħ: "h", Œ: "O", œ: "o", ı: "i", ȷ: "j",
  // Cyrillic capitals sharing Latin edge shapes.
  А: "A", В: "B", С: "C", Е: "E", Ѕ: "S", І: "I", Ј: "J", К: "K",
  М: "M", Н: "H", О: "O", Р: "P", Т: "T", Х: "X", У: "Y",
  // Cyrillic lowercase homoglyphs.
  а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", у: "y", ѕ: "s", і: "i", ј: "j",
  // Greek capitals sharing Latin edge shapes.
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M",
  Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
  // Greek lowercase homoglyph.
  ο: "o",
};

const HAS_MARKS = /^\P{M}\p{M}+$/u;
const baseCache = new Map();

/** One inheritance step: explicit shape base, else NFD accent stripping. */
function baseOf(ch) {
  const hit = baseCache.get(ch);
  if (hit !== undefined) return hit;
  let base = SHAPE_BASE[ch] ?? null;
  if (base === null) {
    const d = ch.normalize("NFD");
    if (d !== ch && HAS_MARKS.test(d)) base = d[0];
  }
  baseCache.set(ch, base);
  return base;
}

/**
 * Protrusion codes for `ch` in `table`, following character inheritance:
 * a character without its own entry takes its base letter's (À and
 * Cyrillic А protrude like A; Ё resolves Ё → Е → E). Mirrors microtype's
 * per-font \DeclareCharacterInheritance, applied universally.
 */
function protrusionCodes(table, ch) {
  let cur = ch;
  for (let i = 0; i < 3 && cur !== null; i++) {
    const entry = table[cur];
    if (entry !== undefined) return entry;
    cur = baseOf(cur);
  }
  return undefined;
}

/**
 * Default character protrusion table for Latin text, in thousandths of the
 * glyph's own advance (pdfTeX \lpcode/\rpcode semantics — microtype's config
 * files use the same unit). Values are microtype's effective defaults for a
 * font without a bespoke config (its `default` + `T1-default` lists, which
 * cover Unicode text fonts under LuaLaTeX), verified against the \lpcode/
 * \rpcode registers of a live LuaLaTeX run. Merge overrides via the
 * `protrusion` option.
 */
const latinProtrusion = {
  // Sentence punctuation — the biggest optical wins.
  ".": { r: 700 },
  ",": { r: 500 },
  ":": { r: 500 },
  ";": { r: 300 },
  "!": { r: 100 },
  "?": { r: 100 },

  // Hyphens and dashes.
  "-": { l: 500, r: 500 },
  "‐": { l: 500, r: 500 },
  "–": { l: 200, r: 200 },
  "—": { l: 150, r: 150 },

  // Quotes. Left AND right values on each: some languages mirror their use.
  "‘": { l: 300, r: 400 },
  "’": { l: 300, r: 400 },
  "“": { l: 300, r: 300 },
  "”": { l: 300, r: 300 },
  "‚": { l: 400, r: 400 },
  "„": { l: 400, r: 400 },
  "‹": { l: 400, r: 300 },
  "›": { l: 300, r: 400 },
  "«": { l: 200, r: 200 },
  "»": { l: 200, r: 200 },
  // Straight quotes are not in microtype's defaults (rare in TeX documents,
  // common on the web); values mirror their curly equivalents.
  "'": { l: 300, r: 400 },
  '"': { l: 300, r: 300 },

  // Brackets, symbols, digits with visual slack.
  "(": { l: 100 },
  ")": { r: 200 },
  "{": { l: 400, r: 200 },
  "}": { l: 200, r: 400 },
  "<": { l: 200, r: 100 },
  ">": { l: 100, r: 200 },
  "/": { l: 100, r: 200 },
  "\\": { l: 100, r: 200 },
  _: { l: 100, r: 100 },
  "@": { l: 50, r: 50 },
  "~": { l: 200, r: 250 },
  "%": { l: 50, r: 50 },
  "*": { l: 200, r: 200 },
  "+": { l: 250, r: 250 },
  "¡": { l: 100 },
  "¿": { l: 100 },
  "1": { l: 50, r: 50 },
  "4": { l: 50, r: 50 },
  "7": { l: 50, r: 50 },

  // Diagonal / overhanging capitals.
  A: { l: 50, r: 50 },
  Æ: { l: 50 },
  F: { r: 50 },
  J: { l: 50 },
  K: { r: 50 },
  L: { r: 50 },
  T: { l: 50, r: 50 },
  V: { l: 50, r: 50 },
  W: { l: 50, r: 50 },
  X: { l: 50, r: 50 },
  Y: { l: 50, r: 50 },

  // Lowercase with overhanging terminals.
  k: { r: 50 },
  r: { r: 50 },
  v: { l: 50, r: 50 },
  w: { l: 50, r: 50 },
  x: { l: 50, r: 50 },
  y: { r: 50 },

  // RTL punctuation (pure-RTL paragraph support). Hebrew and Arabic share
  // most ASCII punctuation, which the entries above already cover — table
  // lookup is per character and `l`/`r` are logical line-start/line-end,
  // so a Hebrew period hangs into the LEFT margin automatically. These are
  // the script-specific marks, mirroring their Latin counterparts' values.
  "،": { r: 500 }, // Arabic comma ~ ","
  "؛": { r: 300 }, // Arabic semicolon ~ ";"
  "؟": { r: 100 }, // Arabic question mark ~ "?"
  "۔": { r: 700 }, // Arabic full stop ~ "."
  "־": { l: 500, r: 500 }, // Hebrew maqaf ~ "-"
  "׳": { l: 300, r: 400 }, // Hebrew geresh ~ "'"
  "״": { l: 300, r: 300 }, // Hebrew gershayim ~ '"'

  // Round capitals: a curve meets the margin at one tangent point, so
  // flush-set rounds read as slightly indented. microtype's generic
  // default omits them, but its hand-tuned Garalde configs (EB Garamond,
  // Minion, URW Garamond, Charter) all protrude these. Lowercase rounds
  // are deliberately NOT included: no microtype config protrudes them,
  // and at x-height the corners are below the visibility threshold —
  // adding them measurably worsened break quality in testing.
  O: { l: 50, r: 50 },
  C: { l: 50 },
  G: { l: 50 },
  Q: { l: 50, r: 70 },
};

/**
 * The characters hanging punctuation treats as MARGINAL — not part of the
 * text's rectangle — in the style of classical book typography and CSS
 * `hanging-punctuation`. Membership, and nothing else: hanging is a
 * classification, so a character is either outside the measure or it is not.
 * How far a mark sits from the margin when it is NOT hung is a question for
 * the protrusion model, which is the other feature entirely.
 *
 * Quotes are marginal in either role at either edge; stops only at line ends.
 * `HangingPunctuationMode` then says WHERE the classification applies — line
 * ends alone, plus the paragraph opener (the CSS `first` model), or every line
 * edge — and a mark's membership never varies with where its line falls in the
 * paragraph (see #14): one mark at two depths inside a paragraph reads as a
 * misaligned edge rather than as either style.
 *
 * Brackets are deliberately absent, on either side. CSS `first` hangs the whole
 * Ps category, but no print system hangs a bracket more than slightly: measured
 * in Junicode, a line-start "(" hangs 100‰ of its advance in Affinity and 249‰
 * in InDesign, against microtype's generic 100‰. Leaving them out gives them
 * exactly that ordinary protrusion, the same depth on every line.
 *
 * The CJK stops are burasage (ぶら下げ組み): the classical Japanese
 * newspaper/book setting hangs them fully into the right margin. Their glyphs
 * sit in the left half of a fullwidth advance, so the ink lands just past the
 * margin while the em-box hangs; kinsoku already guarantees they can end a line
 * but never start one.
 *
 * @typedef {object} HangingCharacters
 * @property {string} start
 *   Marginal at a line START.
 * @property {string} end
 *   Marginal at a line END.
 */

/**
 * The default set as its named parts. Module-private and purely for reading:
 * `quotes + stops + cjk` says what the default end set IS in a way a Unicode
 * literal cannot. Deliberately not exported — as a public vocabulary these
 * names would promise Unicode categories they do not deliver, since `stops`
 * holds the two marks we chose to hang and not the `!?;:` a reader would
 * expect. Callers compose from `hangingCharacters` instead.
 */
const groups = {
  quotes: "'\"\u2018\u2019\u201C\u201D\u201A\u201E\u2039\u203A\u00AB\u00BB",
  stops: ".,",
  brackets: "([{",
  cjk: "\u3001\u3002\uFF0C\uFF0E",
};

const hangingCharacters = {
  start: groups.quotes,
  end: groups.quotes + groups.stops + groups.cjk,
};

/** The full hang depth, in the protrusion model's units. Hanging only ever
 * speaks in this one value — that is what makes it a classification. */
const HANG = 1000;
/** ...and the depth "first-line-and-line-ends" gives a marginal mark on the
 * lines after the opener, where it is deliberately NOT classified. */
const FLUSH = 0;

/** Set `chars` to `code` on one side of `base`, preserving the other side. */
function classify(base, chars, side, code) {
  const out = { ...base };
  for (const ch of chars) out[ch] = { ...out[ch], [side]: code };
  return out;
}

/**
 * `hangingCharacters` expressed as protrusion codes. Derived, not authored —
 * the set above is the source of truth. Exported for callers who want the
 * MAGNITUDE reading of the same characters: passed as `protrusion` it makes
 * these marks protrude their full advance without classifying them, so the
 * glyph beside a mark is credited nothing, which is what every other
 * implementation does.
 */
const hangingPunctuation = classify(
  classify({}, hangingCharacters.end, "r", HANG),
  hangingCharacters.start,
  "l",
  HANG,
);

/**
 * Full-hanging policy layered over the selected protrusion model. Each name
 * says which line edges hang fully, in increasing order.
 *
 * `"first-line"` and `"all-lines"` are the original spellings of
 * `"first-line-and-line-ends"` and `"all-line-edges"`, and remain supported.
 *
 * @typedef {false | "none" | "line-end-only" | "first-line-and-line-ends" | "all-line-edges" | "first-line" | "all-lines"
 * } HangingPunctuationMode
 */

/** Canonical policy for any accepted spelling, with `false` folded into
 * `"none"` — the two have always meant the same thing. */
function normalizeHangingPunctuation(hang) {
  switch (hang) {
    case false:
      return "none";
    case "first-line":
      return "first-line-and-line-ends";
    case "all-lines":
      return "all-line-edges";
    default:
      return hang;
  }
}

/**
 * Composes the effective protrusion tables from a base table (generic or
 * generic+per-font), the hanging-punctuation mode, and the user's explicit
 * per-char overrides (which always win). Returns the table for lines after
 * the first (`rest`) and for the paragraph's first line (`first`); the two
 * are the SAME object when no first-line distinction exists, so callers
 * can cheaply skip duplicate work.
 *
 * `credit` is the same composition WITHOUT the hang overlay — the protrusion
 * model as it would stand with hanging off. It exists for the one glyph a
 * hung mark leaves at the line's start: that glyph takes the ordinary optical
 * treatment, never a second full hang, so `“‘Twas` hangs one quote and gives
 * the second whatever a `‘` is worth at a line start. Only one mark ever
 * hangs, which is also what every other implementation does.
 *
 * It is undefined unless the MODE hangs somewhere, because crediting is
 * something the hanging POLICY does, not something a number does. "This mark
 * is not part of the line" and "this mark sticks out 1000‰" are different
 * claims: only the first says anything about what sits beside it. So a
 * `protrusion` table containing 1000 protrudes that mark and credits nothing —
 * the behaviour every other implementation has.
 *
 * CREDITING is what does not vary with the number: no table value earns it, so
 * there is no cliff between 999 and 1000 to fall off. The GEOMETRY does vary
 * there, deliberately — 999 is a partial hang and takes the ink-exit cap, 1000
 * means the mark has left the measure and clears its whole contextual advance.
 * That is the same discontinuity the two features are: a magnitude below, a
 * classification at. Codes cap at 1000, since there is nothing beyond gone.
 */
function composeProtrusion(base, user, hang, chars = hangingCharacters) {
  const mode = normalizeHangingPunctuation(hang);
  let rest = base;
  let first = base;
  if (mode !== "none") {
    rest = classify(base, chars.end, "r", HANG);
    first = rest;
    if (mode !== "line-end-only") {
      first = classify(rest, chars.start, "l", HANG);
      if (mode === "all-line-edges") rest = first;
      // "first-line-and-line-ends" classifies the opener, then sets these
      // marks FLUSH at later line starts. Leaving them at their partial
      // optical depth would show one mark at two depths (#14).
      else rest = classify(rest, chars.start, "l", FLUSH);
    }
  }
  const credit = mode === "none" ? undefined : user !== null ? { ...base, ...user } : base;
  if (user !== null) {
    const same = first === rest;
    rest = { ...rest, ...user };
    first = same ? rest : { ...first, ...user };
  }
  return { rest, first, credit };
}

//#endregion

//#region core/items

const SOFT_HYPHEN = "\u00AD";
/** Letters-only word core eligible for pattern hyphenation. */
const WORD_CORE = /^(\P{L}*)(\p{L}+)(\P{L}*)$/u;
const MIN_HYPHENATION_LENGTH = 5;

/**
 * Dash characters a line may break AFTER: hyphen-minus, U+2010 HYPHEN, en
 * dash, em dash. Absent on purpose: U+2011 NON-BREAKING HYPHEN exists to
 * forbid the break, and no browser engine breaks at U+2012 FIGURE DASH's
 * flanking digits or at U+2015 HORIZONTAL BAR (a quotation dash) either.
 */
function isBreakingDash(code) {
  return code === 0x2d || code === 0x2010 || code === 0x2013 || code === 0x2014;
}

/**
 * Every dash character, including the three that never take a break of their
 * own. No break is ever offered BEFORE one of these: a run of dashes sets
 * solid, and a line may not open with a dash.
 */
function isAnyDash(code) {
  return code === 0x2d || (code >= 0x2010 && code <= 0x2015);
}

/**
 * Punctuation that may not open a line, so a dash break is not offered in
 * front of one: "AAA\u2013, BBB" breaks at the space, never after the dash. The
 * Japanese form of this rule, over a much larger character set, is cjk.ts's
 * kinsoku pair. Only unambiguously closing and terminal marks are listed: the
 * straight quotes are omitted because a dash followed by one is far more
 * likely to be OPENING a quotation ("said\u2014'no'") than closing it, and
 * suppressing a legitimate break costs more than the rare curly apostrophe
 * ("\u2014\u2019tis") this lets through.
 */
const NO_LINE_START = /[,.;:!?%)\]}\u00BB\u203A\u2019\u201D\u2026\u2030\u203C\u2047\u2048\u2049]/;
/**
 * The mirror: punctuation that may not END a line, so a dash sitting directly
 * after one is opening something rather than joining two words, and gets no
 * break of its own. Without this, "(-5)" and "[-1, 1]" break after the sign
 * — leaving "(-" to end a line — while a bare "-5" is protected, an
 * inconsistency an opening bracket should not create. Straight quotes are
 * omitted here for the same ambiguity reason as above, in the other
 * direction: a dash after one is as likely to be closing a quotation
 * ("said \u2014 'no'\u2014then left") as opening it.
 */
const NO_LINE_END = /[([{\u00AB\u2039\u2018\u201C\u00BF\u00A1]/;
const DIGIT = /\p{Nd}/u;

/**
 * The dash rules' "essentially never, but not never": one below INF_PENALTY,
 * where the squared penalty term (\u00A7859) costs about as much as one maximally
 * bad line, so the breaker takes such a break only to escape something worse.
 *
 * Used where a prohibition would otherwise weld an UNBOUNDED run of text into
 * one atomic unit, which an absolute ban turns from a typographic preference
 * into an overfull line:
 *
 * - the space before a dash-initial token, keeping a spaced dash off the front
 *   of a line ("Moscow \u2014" / "the capital", never "Moscow" / "\u2014 the
 *   capital"), which binds a whole word plus its dash;
 * - a dash between digits, which binds every digit-flanked junction in the
 *   token at once: a range or a date is short, but "978-0-13-235088-4" is not,
 *   and it should still yield in a narrow measure rather than overflow.
 *
 * The bounded prohibitions get no penalty item at all (no break point
 * whatever) since they cannot cause an overflow: see dashJunctionClass.
 */
const NEAR_PROHIBITIVE_PENALTY = 9999;

/** A normal soft-wrap opportunity after a fixed-width separator run. */
const FIXED_SPACE_BREAK_PENALTY = 0;

/**
 * The break beside an atomic box where no space separates it from its
 * neighbor — between an equation and the word it abuts, and between two
 * adjacent equation fragments. Every engine breaks there (an atomic inline
 * is UAX #14 class CB, measured breaking on both sides in Chromium, Firefox
 * and WebKit), so the model has to offer the same opportunity or it would
 * weld a formula to the prose around it and overflow narrow measures.
 *
 * Priced rather than free, in the spirit of TeX's \relpenalty: a break at a
 * junction the author wrote no space at is a legitimate escape, not a
 * preference. The junctions a rendered equation exposes are exactly the
 * relation and operator boundaries its renderer chose to split at, which is
 * where TeX would break too.
 */
const ATOMIC_BREAK_PENALTY = 500;

/** Fixed-width Unicode Zs characters CSS calls "other space separators".
 * These retain their source character and intrinsic advance. U+202F NARROW
 * NO-BREAK SPACE deliberately remains inside its surrounding no-break box,
 * alongside U+00A0, to preserve shaping and run-boundary protection. */
const TEXT_SEPARATOR_SPLIT =
  /([\u0009\u000A\u000D\u0020]+|[\u1680\u2000-\u200A\u205F\u3000])/;

/**
 * A necessary condition for CJK_CHAR.test, decided by one charCodeAt scan.
 * U+1100 (Hangul Jamo) is the LOWEST code point that class matches — verified
 * exhaustively over all 1,114,112 code points — and every astral member is
 * spelled with surrogates, which start at 0xD800. So a token whose every
 * UTF-16 unit is below 0x1100 cannot contain a CJK character, and the whole
 * Script-property regex may be skipped: that covers every token of Latin,
 * Cyrillic, Greek, Hebrew, Arabic and Devanagari prose. The condition is
 * monotone under concatenation, so the per-code-point bound settles strings.
 */
function mayBeCJK(text) {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 0x1100) return true;
  }
  return false;
}

/**
 * Whether `text` can produce at least one Box under this module's tokenizer.
 * Shared with the DOM reader so padded/painted edge ownership cannot drift
 * on fixed and no-break spaces. Only CSS document whitespace and soft hyphens
 * fail to make a box here.
 */
function textMakesBox(text) {
  return /[^\u0009\u000A\u000D\u0020\u00AD]/u.test(text);
}

/**
 * Right-protrusion credit when a line breaks at item `b`: the materialized
 * hyphen's for width-carrying penalties, otherwise the line's LAST BOX —
 * found by walking back over unbroken penalties and glue, so the paragraph-
 * final box protrudes past the parfillskip tail too (a full last line's
 * period must hang like any other line's).
 *
 * This is the walking form, for callers holding a bare item array. The
 * breaker and layoutLines hold a ParagraphItems and take `breakEndBox` +
 * `rpAt` instead, which is the same rule without the walk.
 */
function breakRp(items, b) {
  let endBox;
  for (let i = b - 1; i >= 0; i--) {
    const prev = items[i];
    if (prev.type === ItemType.Box) {
      endBox = prev;
      break;
    }
  }
  return rpAt(items[b], endBox);
}

/**
 * The box a break at `b` inherits from — its right protrusion, and the hang
 * flex of any trailing whitespace sequence it absorbed. Undefined only ahead
 * of the paragraph's first box. O(1) through `lastBoxBefore`, which is why
 * the breaker's inner loop resolves the box once and reads all three values
 * off it rather than walking back three times.
 */
function breakEndBox(para, b) {
  const i = para.lastBoxBefore[b];
  if (i < 0) return undefined;
  const box = para.items[i];
  return box.type === ItemType.Box ? box : undefined;
}

/**
 * breakRp's rule, split out so the O(1) and walking forms cannot drift: a
 * width-carrying penalty hangs its own materialized hyphen, everything else
 * hangs the line's last box.
 */
function rpAt(it, endBox) {
  if (it.type === ItemType.Penalty && it.width > 0) return it.rp;
  return endBox === undefined ? 0 : endBox.rp;
}

/**
 * The lastLineMinWidth floor's stretch solve: distributes the `need` px
 * to the threshold over the ending's own pools — word glue plus the
 * RECRUITED flexes, letterfit tracking and wdth expansion (`flexY`,
 * their summed budgets). Body lines use those flexes invisibly on every
 * line; an ending whose author asked for width may use them too. One
 * pooled ratio, with the flexes saturating at their full budgets (ratio
 * 1, like body-line tracking saturation) while glue may continue to
 * `maxRatio` (maxEndingStretch). Returns the GLUE ratio that reaches the
 * threshold — the flexes ride at min(ratio, min(maxRatio, 1)) — or null
 * when the ending is unreachable and renders natural: all or nothing, a
 * line both stretched and still short reads worse than a ragged one.
 * Shared by the breaker's ending cost and the layout floor so pricing
 * and rendering can never disagree about reachability.
 */
function endingFloorRatio(need, glueY, flexY, maxRatio) {
  if (need <= 0) return 0;
  const flexCap = Math.min(maxRatio, 1);
  if (!(need <= glueY * maxRatio + flexY * flexCap)) return null;
  const pooled = need / (glueY + flexY);
  if (pooled <= flexCap) return pooled;
  return glueY > 0 ? (need - flexY * flexCap) / glueY : flexCap;
}

/**
 * Code-point-wise first/last character and length, without materializing the
 * `Array.from(text)` these replace: they run per BOX (tens of thousands per
 * document), and the arrays were the single largest source of allocation
 * churn in a cold enhance. Lone surrogates are passed through unpaired,
 * exactly as the string iterator does.
 */
function firstCodePoint(text) {
  const code = text.charCodeAt(0);
  if (code >= 0xd800 && code <= 0xdbff && text.length > 1) {
    const next = text.charCodeAt(1);
    if (next >= 0xdc00 && next <= 0xdfff) return text.slice(0, 2);
  }
  return text[0];
}

function lastCodePoint(text) {
  const n = text.length;
  const code = text.charCodeAt(n - 1);
  if (code >= 0xdc00 && code <= 0xdfff && n > 1) {
    const prev = text.charCodeAt(n - 2);
    if (prev >= 0xd800 && prev <= 0xdbff) return text.slice(n - 2);
  }
  return text[n - 1];
}

function codePointLength(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

/**
 * Split a token after every dash that is followed by a non-dash: "self-made"
 * → ["self-", "made"], "1914–1918" → ["1914–", "1918"], while "a--b" keeps
 * its run of dashes together ("a--", "b").
 *
 * Chunks are the unit hyphenation runs on, so a token is split at a junction
 * even when that junction will go on to FORBID the break (see
 * dashJunctionClass): splitting is what lets both sides of a dash-joined
 * compound hyphenate at all — the letters-only WORD_CORE gate rejects any
 * chunk with a dash inside it, which is why "unfortunately—nevertheless" used
 * to offer no break point anywhere.
 *
 * Written as a loop rather than the equivalent lookbehind-plus-lookahead
 * regex: lookbehind assertions are Safari 16.4+, they are SYNTAX
 * (an older engine fails to parse the whole module, taking any bundle this
 * ships inside down with it), and no build step can lower them — esbuild
 * passes them through even when the target says otherwise.
 */
function splitAtDashes(token) {
  // Most tokens carry no dash at all; one native scan settles them.
  let dashed = false;
  for (let i = 0; i < token.length; i++) {
    if (isBreakingDash(token.charCodeAt(i))) {
      dashed = true;
      break;
    }
  }
  if (!dashed) return [token];
  const chunks = [];
  let start = 0;
  for (let i = 0; i < token.length - 1; i++) {
    if (isBreakingDash(token.charCodeAt(i)) && !isAnyDash(token.charCodeAt(i + 1))) {
      chunks.push(token.slice(start, i + 1));
      start = i + 1;
    }
  }
  chunks.push(token.slice(start));
  return chunks;
}

/** The character before `chunk`'s trailing run of dashes ("" if it is all dashes). */
function beforeTrailingDashes(chunk) {
  let i = chunk.length - 1;
  while (i >= 0 && isAnyDash(chunk.charCodeAt(i))) i--;
  return i >= 0 ? chunk[i] : "";
}

/**
 * What kind of break, if any, the junction between two chunks of one token
 * carries — that is, the break after the dash `before` ends with. The `after`
 * codes pushWord uses: 2 an ordinary dash break, 3 a near-prohibitive one, 0
 * no break point at all.
 *
 * Two junctions are split for hyphenation but refuse the break outright,
 * both of them bounded in the text they weld together, so neither can
 * overflow a measure:
 *
 * - a dash with nothing before it but dashes, or something that cannot end a
 *   line, so the dash is not joining two words at all: a sign ("-5" and
 *   "(-5)"), a CLI flag ("--verbose"), interval notation ("[-1, 1]"), an
 *   opening dialogue dash ("—Yes", "“—Yes”"). Breaking there strands the
 *   dash at a line end away from what it belongs to.
 * - a junction whose next character cannot open a line at all.
 *
 * A dash BETWEEN DIGITS is near-prohibitive rather than absolute. Keeping
 * "1914–1918" and "2026-08-06" whole is the rule — every engine measured
 * breaks them, and Chicago and Bringhurst both say not to, a deliberate
 * departure from UAX #14 where en dash is class BA and the break is legal.
 * But the test is per junction, so a long chain of them ("978-0-13-235088-4")
 * would otherwise become one unbreakable 17-character unit; at
 * NEAR_PROHIBITIVE_PENALTY it splits only when nothing else fits.
 */
function dashJunctionClass(before, after) {
  const stem = beforeTrailingDashes(before);
  if (stem === "" || NO_LINE_END.test(stem)) return 0;
  const next = after[0];
  if (NO_LINE_START.test(next)) return 0;
  return DIGIT.test(next) && DIGIT.test(stem) ? 3 : 2;
}

/**
 * Half-open range of text consumed by a floated ::first-letter.
 *
 * @typedef {object} Exclusion
 * @property {number} start
 * @property {number} end
 */

/**
 * `exclusion` — expressed in coordinates where the substring of `length`
 * begins at `start` — re-expressed relative to that substring, or null when
 * the two don't overlap. Used at each level of the tokenizer's descent
 * (piece → part → fragment/cluster), since every level slices text a
 * floated first letter may sit inside.
 */
function clipExclusion(exclusion, start, length) {
  const end = start + length;
  // The `start >= end` conjunct is what the three inline blocks this replaced
  // each carried: an empty or inverted range must produce no exclusion, not a
  // backwards slice that DUPLICATES text into the box. The reader only ever
  // emits well-formed ranges, but this is now the single choke point for every
  // level of the tokenizer's descent, so it defends itself.
  if (
    exclusion === undefined ||
    exclusion.start >= exclusion.end ||
    exclusion.start >= end ||
    exclusion.end <= start
  ) {
    return null;
  }
  return {
    start: Math.max(0, exclusion.start - start),
    end: Math.min(length, exclusion.end - start),
  };
}

/**
 * The part of `text` (beginning at `start` in the enclosing token) that stays
 * in normal flow once `exclusion` is removed, plus that removal expressed
 * relative to `text`. The excluded characters are rendered by the real float,
 * so they are measured out of the box's width but kept in its source text.
 */
function excludeFlow(text, start, exclusion) {
  const clipped = clipExclusion(exclusion ?? undefined, start, text.length);
  if (clipped === null) return { flowText: text };
  return {
    flowText: text.slice(0, clipped.start) + text.slice(clipped.end),
    flowExclusion: clipped,
  };
}

/** `protrusionHang`'s "fetch the advance yourself, if you turn out to need it". */
const LAZY_ADVANCE = -1;

/** The protrusion table governing `run` on the line named by `firstLine`. */
function protrusionTable(opts, run, firstLine) {
  if (opts.protrusion === false) return false;
  return firstLine
    ? (run.protrusionFirst ?? opts.protrusionFirst ?? run.protrusion ?? opts.protrusion)
    : (run.protrusion ?? opts.protrusion);
}

/**
 * The character the run RENDERS for `ch`. Protrusion codes describe glyphs,
 * and under a `text-transform` the glyph on the page is not the one in the
 * source: `A` protrudes on both sides where `a` protrudes on neither. Only
 * the table lookup needs this — advances and side bearings are asked for by
 * SOURCE character and transformed by the measurer, so callers must keep
 * passing the source one to those.
 *
 * A mapping that changes length (`ß`→`SS`) matches no entry and so protrudes
 * nothing, which is the right answer for a two-glyph rendering anyway.
 */
function renderedChar(ch, run) {
  return caseTransformedText(ch, run.textTransform);
}

/**
 * Protrusion hang for `ch` at a line edge, in px: code/1000 × advance
 * (pdfTeX semantics), from the run's own hand-tuned table when one matched
 * its font, else the paragraph-wide table. Monospace runs inside another
 * font's prose (`protrudeInkOnly`) cap the hang at the glyph's side
 * bearing so ink never leaves the measure.
 */
function protrusionHang(
  table,
  measure,
  ch,
  run,
  /**
   * The glyph's advance, or LAZY (any negative value) to fetch it from
   * `measure.charAdvance` here. Deferring is exact, not an approximation: the
   * advance only ever scales a nonzero code or bounds the ink clamps below, so
   * a glyph the table says nothing about hangs zero whatever its advance is —
   * and the vast majority of glyphs (every ordinary letter) is such a glyph.
   * A pathological measure returning a negative advance merely gets asked
   * again for the same number.
   */
  advanceOrLazy,
  side,
) {
  if (table === false) return 0;
  const code = protrusionCodes(table, renderedChar(ch, run))?.[side] ?? 0;
  return protrusionHangForCode(code, measure, ch, run, advanceOrLazy, side);
}

/** `protrusionHang` for a code the caller already resolved, so the edge
 * classification in leading/trailingProtrusion pays for the table lookup
 * (and its per-character case mapping) once, not twice. */
function protrusionHangForCode(code, measure, ch, run, advanceOrLazy, side) {
  // Capped at 1000: a whole advance is as far out as a glyph goes, because
  // that is the point where it has left the measure and there is nothing
  // beyond gone. Negatives pass through — they pull a glyph IN, which is a
  // real thing the measured model asks for. The cap matters most on the paths
  // that never reach classification — `hyphenRp`'s materialized hyphen and
  // `protrudeInkOnly` runs — so that one rule holds everywhere.
  const advCode = Math.min(1000, code);
  if (advCode === 0) return 0;
  const advance = advanceOrLazy < 0 ? measure.charAdvance(ch, run) : advanceOrLazy;
  const advHang = (advCode / 1000) * advance;
  if (run.protrudeInkOnly === true && measure.inkBearings !== undefined) {
    return Math.min(advHang, measure.inkBearings(ch, run)[side]);
  }
  // A PARTIAL line-start hang past the glyph's ink is pure displacement: the
  // mark detaches from the very margin it is meant to anchor. Cap at
  // ink-exit — the ink may leave the measure entirely but stays flush
  // against the margin. A FULL hang never reaches here (`leadingProtrusion`
  // handles it, and the glyph behind the mark anchors the margin instead),
  // and line ENDS keep the full hang: there the preceding text anchors the
  // margin and the mark drifts outward harmlessly.
  if (side === "l" && measure.inkBearings !== undefined) {
    return Math.min(advHang, Math.max(0, advance - measure.inkBearings(ch, run).r));
  }
  return advHang;
}

/**
 * Left protrusion for a box, in px.
 *
 * Ordinarily this is the first glyph's own hang. The exception is a mark that
 * hangs its ENTIRE advance (`l: 1000`, i.e. hanging punctuation): such a mark
 * occupies nothing inside the measure, so the glyph behind it is the line's
 * start and takes the line-start treatment itself. That is what keeps a hung
 * mark from moving the text it opens — without it `“Typography` set the T a
 * side bearing INSIDE the margin and denied it the protrusion a bare
 * `Typography` would have had, pushing the first line in by ~0.09em against
 * every line below it.
 *
 * EXACTLY ONE mark hangs. The glyph behind it is credited from the model
 * WITHOUT the hang overlay (`protrusionCredit`), so a second mark takes an
 * ordinary optical depth rather than hanging in turn: `“‘Twas` puts one quote
 * outside and gives the other what a `‘` is worth at a line start. Every
 * other implementation consults one glyph per line edge; this consults two,
 * for the two different questions, and stops.
 *
 * The mark's advance is taken IN CONTEXT (the width the box loses when the
 * mark is dropped) so its kern against the following glyph — `“T` kerns
 * tight in most Garaldes — lands outside the measure with the mark itself.
 * Affinity does the same, to the hundredth of a point.
 *
 * A `protrudeInkOnly` run is exempt: its whole contract is that no ink may
 * leave the measure, which a full hang would break.
 *
 * THE INVARIANT STOPS AT THE BOX. `<em>“</em>Typography` puts the mark in a box
 * of its own, so there is no glyph beside it here to credit and the T in the
 * next box keeps its own protrusion instead — a hair different from the
 * one-box case, which also spends the pair's kern outside the margin. Both are
 * deliberate: a contextual advance across two boxes is not well defined when
 * they are set in different fonts, and every reference implementation is at
 * least this narrow, consulting one glyph and stopping. Not worth widening.
 */
function leadingProtrusion(opts, measure, text, run, firstLine) {
  const table = protrusionTable(opts, run, firstLine);
  if (table === false) return 0;
  const mark = firstCodePoint(text);
  const inkOnly = run.protrudeInkOnly === true && measure.inkBearings !== undefined;
  const markCode = protrusionCodes(table, renderedChar(mark, run))?.l ?? 0;
  if (inkOnly || markCode < 1000) {
    return protrusionHangForCode(markCode, measure, mark, run, LAZY_ADVANCE, "l");
  }
  const tail = text.slice(mark.length);
  const hang =
    tail.length === 0
      ? measure.charAdvance(mark, run)
      : measure.width(text, run) - measure.width(tail, run);
  // Nothing in THIS box to credit — see the box-boundary note above.
  if (tail.length === 0) return hang;
  const credit = run.protrusionCredit ?? opts.protrusionCredit ?? false;
  return hang + protrusionHang(credit, measure, firstCodePoint(tail), run, LAZY_ADVANCE, "l");
}

/**
 * Right protrusion for a box, in px — `leadingProtrusion` mirrored.
 *
 * Hanging is a CLASSIFICATION, not a large protrusion: it says the mark is not
 * part of the text's rectangle. So the text sets as though the mark were not
 * there, and the glyph that then ends the line takes the ordinary line-end
 * treatment. `content.” ` therefore hangs the quote and lets the period
 * protrude on its own account, exactly as `content.` would — the same rule
 * that governs the left edge, so that adding a mark never moves the text it
 * sits beside.
 *
 * As on the left, EXACTLY ONE mark is classified per edge: the rule applies
 * once and the protrusion model handles everything inward of it, which is what
 * keeps it from recursing with no place to stop. It stops at the box for the
 * same reasons too: `content<em>”</em>` credits nothing, because the period is
 * in a different box and `breakRp` reads only the last one.
 */
function trailingProtrusion(opts, measure, text, run) {
  // The first-line table differs from the rest only in its LEFT codes, so the
  // right edge always reads the ordinary one.
  const table = protrusionTable(opts, run, false);
  if (table === false) return 0;
  const mark = lastCodePoint(text);
  const inkOnly = run.protrudeInkOnly === true && measure.inkBearings !== undefined;
  const markCode = protrusionCodes(table, renderedChar(mark, run))?.r ?? 0;
  if (inkOnly || markCode < 1000) {
    return protrusionHangForCode(markCode, measure, mark, run, LAZY_ADVANCE, "r");
  }
  const head = text.slice(0, text.length - mark.length);
  const hang =
    head.length === 0
      ? measure.charAdvance(mark, run)
      : measure.width(text, run) - measure.width(head, run);
  // Nothing in THIS box to credit — see the box-boundary note above.
  if (head.length === 0) return hang;
  const credit = run.protrusionCredit ?? opts.protrusionCredit ?? false;
  return hang + protrusionHang(credit, measure, lastCodePoint(head), run, LAZY_ADVANCE, "r");
}

/**
 * Flattens a paragraph's styled runs into the Knuth-Plass item stream.
 * Whitespace is collapsed; words become boxes measured whole (kerning-safe),
 * spaces become glue from the run's space spec, and break opportunities
 * (soft hyphens, hyphenator output, dashes) become penalties.
 * Ends with the TeX parfillskip idiom so the last line sets naturally.
 */
function buildItems(texts, runs, opts, measure) {
  const items = [];
  let pendingSpaceRun = -1;
  let pendingLeadingSpace = false;
  let hasBox = false;
  let hasFlowBox = false;

  // Inline box extras, painted-box scopes and no-break scopes
  // (RunText.padStartPx/padEndPx/paintedBox/atomicKey). pendingPad
  // accumulates until the element's first box exists (its own first piece
  // may be whitespace-only); lastBox is patched retroactively when a piece
  // marked padEndPx finishes. At a painted inline's REAL open/close, its
  // side inset replaces glyph protrusion so the enclosed glyph can meet the
  // measure while the decoration itself hangs outside it. Ordinary boxes
  // between those markers retain glyph protrusion at internal line slices.
  let pendingPad = 0;
  let explicitStart = false;
  let lastBox = null;
  let lastBoxRun = -1;
  let lastBoxKey;
  let pieceKey;
  let piecePaintedStart = false;
  let piecePaintedEnd = false;
  let pendingBoxStartProtrusion = 0;
  let pendingPaintedStart = false;
  /** The last box emitted was an atomic object, so the junction in front of
   * whatever comes next is one the engine would break at (see
   * ATOMIC_BREAK_PENALTY). Cleared by any glue, which carries its own. */
  let atomicBreakPending = false;

  const emitBox = (box, runIndex) => {
    if (pendingPad > 0 || pendingPaintedStart) {
      if (pendingPad > 0) {
        box.width += pendingPad;
        box.padPx = (box.padPx ?? 0) + pendingPad;
      }
      // Every pending side decoration precedes this same first glyph. A
      // painted descendant's own inset may have been recorded before an
      // unpainted padded ancestor closes in the DOM walk, so the complete
      // pending padding is the authoritative border-to-glyph distance.
      const boxHang = !pendingPaintedStart ? 0 : explicitStart
        ? pendingBoxStartProtrusion
        : Math.max(pendingBoxStartProtrusion, pendingPad);
      box.lp = boxHang;
      box.lpFirst = boxHang;
      pendingPad = 0;
      explicitStart = false;
      pendingBoxStartProtrusion = 0;
      pendingPaintedStart = false;
    }
    items.push(box);
    hasBox = true;
    // Emptiness only: UTF-16 length and code-point count are zero together.
    // An atomic box holds no text but does occupy flow, so a space after one
    // is an ordinary word space rather than a collapsed leading one.
    if ((box.flowChars ?? box.text.length) > 0 || box.atomic === true) hasFlowBox = true;
    lastBox = box;
    lastBoxRun = runIndex;
    lastBoxKey = pieceKey;
  };

  const hyphenRp = (run) =>
    piecePaintedEnd
      ? 0
      : protrusionHang(
          protrusionTable(opts, run, false),
          measure,
          "-",
          run,
          run.hyphenWidth,
          "r",
        );

  const makeBox = (text, runIndex, width, flowText = text, flowExclusion) => {
    const run = runs[runIndex];
    let lp = 0;
    let rp = 0;
    let lpFirst = 0;
    if (opts.protrusion !== false && flowText.length > 0) {
      if (!piecePaintedStart) {
        lp = leadingProtrusion(opts, measure, flowText, run, false);
        lpFirst =
          (run.protrusionFirst ?? opts.protrusionFirst) === undefined
            ? lp
            : leadingProtrusion(opts, measure, flowText, run, true);
      }
      if (!piecePaintedEnd) rp = trailingProtrusion(opts, measure, flowText, run);
    }
    let expStretch = 0;
    let expShrink = 0;
    if (opts.expansion !== false) {
      if (run.ratioAtMax > 1) expStretch = width * (run.ratioAtMax - 1);
      if (run.ratioAtMin < 1) expShrink = width * (1 - run.ratioAtMin);
    }
    let trackStretch = 0;
    let trackShrink = 0;
    if (opts.tracking !== false) {
      trackStretch = width * opts.tracking.max;
      trackShrink = width * opts.tracking.shrink;
    }
    // Only a float-excluded box has a flow length of its own; the ordinary
    // case measures nothing (`flowText` IS `text`).
    let boxFlowChars;
    if (flowText !== text) {
      const flowChars = codePointLength(flowText);
      if (flowChars !== codePointLength(text)) boxFlowChars = flowChars;
    }
    return {
      type: ItemType.Box,
      width,
      run: runIndex,
      text,
      flowChars: boxFlowChars,
      flowExclusion,
      lp,
      lpFirst,
      rp,
      hangStretch: 0,
      hangShrink: 0,
      expStretch,
      expShrink,
      trackStretch,
      trackShrink,
    };
  };

  /**
   * Positional, and deliberately NOT an options bag: every break opportunity
   * in the document passes through here, and one uniform object literal keeps
   * the whole penalty stream on a single hidden class. The CJK joints keep
   * their own literal below rather than gaining a parameter here — their extra
   * `cjk` field would otherwise reshape every penalty in the stream.
   */
  const pushPenalty = (penalty, width, flagged, hyphen, rp, runIndex) => {
    items.push({
      type: ItemType.Penalty,
      penalty,
      width,
      flagged,
      hyphen,
      rp,
      run: runIndex,
    });
  };

  /**
   * The fragments of the token being emitted, as scratch arrays reused for the
   * whole paragraph. They are safe to reuse because a token is fully planned
   * and then fully emitted before the next one is touched: `pieceCount` is the
   * only live extent, so stale entries past it are unreachable. `pieceAfter`
   * says what follows fragment q — 0 nothing, 1 a hyphenation penalty, 2 an
   * dash penalty, 3 a near-prohibitive dash penalty — and
   * `pieceFromHyphenator` is meaningful only
   * where `pieceAfter` is 1.
   */
  const pieceText = [];
  const pieceAfter = [];
  const pieceFromHyphenator = [];
  let pieceCount = 0;

  /**
   * Split one chunk (no dashes) at soft hyphens or hyphenator
   * points, APPENDING the fragments to the scratch arrays. Returns whether
   * they came from the hyphenator, which decides the penalty's `hyphen` flag
   * (and so whether pass 1 may break there).
   */
  const chunkPieces = (chunk, noHyphens) => {
    if (noHyphens) {
      // CSS hyphens:none — strip soft hyphens instead of honoring them.
      const text = chunk.includes(SOFT_HYPHEN)
        ? chunk.split(SOFT_HYPHEN).join("")
        : chunk;
      if (text.length > 0) pieceText[pieceCount++] = text;
      return false;
    }
    if (chunk.includes(SOFT_HYPHEN)) {
      for (const part of chunk.split(SOFT_HYPHEN)) {
        if (part.length > 0) pieceText[pieceCount++] = part;
      }
      return false;
    }
    // The letter core WORD_CORE finds is a substring of the chunk, so a chunk
    // shorter than the minimum cannot contain a long enough core — a length
    // test settles it before the \p{L}-class regex, which would otherwise be
    // matched against every short token in the document (roughly 40% of
    // English tokens are under five characters).
    if (opts.hyphenate && chunk.length >= MIN_HYPHENATION_LENGTH) {
      const m = WORD_CORE.exec(chunk);
      if (m && m[2].length >= MIN_HYPHENATION_LENGTH) {
        const prefix = m[1];
        const core = m[2];
        const suffix = m[3];
        const parts = opts.hyphenate(core.toLowerCase());
        // The offsets come from the lowercased core; reject output whose
        // total length differs (length-changing case mappings, e.g. İ→i̇,
        // would misalign every subsequent break point). Empty parts are
        // skipped in place rather than filtered into a new array: they move
        // neither the offsets nor the length total.
        let nonEmpty = 0;
        let joined = 0;
        for (const part of parts) {
          if (part.length > 0) nonEmpty++;
          joined += part.length;
        }
        if (nonEmpty > 1 && joined === core.length) {
          // Slice the original (cased) core at the hyphenator's offsets.
          const first = pieceCount;
          let off = 0;
          for (const part of parts) {
            if (part.length > 0) {
              pieceText[pieceCount++] = core.slice(off, off + part.length);
            }
            off += part.length;
          }
          if (prefix.length > 0) pieceText[first] = prefix + pieceText[first];
          if (suffix.length > 0) {
            pieceText[pieceCount - 1] = pieceText[pieceCount - 1] + suffix;
          }
          return true;
        }
      }
    }
    pieceText[pieceCount++] = chunk;
    return false;
  };

  /**
   * Emit the word-space glue a previous whitespace run left pending, knowing
   * the run of the box that will follow it. Two space-position rules live
   * here: a space between two boxes of one nowrap element is unbreakable
   * (penalty ∞ in front — flex intact, break forbidden), and a space at a
   * font-family boundary shrinks only by `boundaryShrink` (rigid by
   * default; see BuildOptions.boundaryShrink).
   *
   * `dashInitial` says the box about to follow this space opens with a dash,
   * which earns the space a steep but finite penalty instead
   * (NEAR_PROHIBITIVE_PENALTY). `fixedSpaceInitial` absolutely forbids a
   * break that would put a fixed-width space at the start of a line. All
   * three prohibitions work the same way: a penalty item in FRONT of the
   * glue, which retires the glue's own break point (the breaker requires a
   * preceding box) and substitutes its own price. Breaking at that penalty
   * discards the glue, so the rare line that pays the dash price still
   * renders its space — segments.ts gives a break at a hand-built pre-glue
   * penalty the "space" joint for exactly this reason.
   */
  const flushPendingSpace = (
    nextRun,
    dashInitial = false,
    fixedSpaceInitial = false,
    /** First character of the box about to follow, when it is text. Empty for
     * an atomic object, which has no character to judge. */
    nextInitial = "",
    /** The box about to follow is itself an atomic object. */
    nextAtomic = false,
  ) => {
    if (pendingSpaceRun < 0 && (atomicBreakPending || nextAtomic) && !fixedSpaceInitial) {
      // No space separates this atomic from its neighbor, so the engine's own
      // opportunity here has no glue to stand on. Give it a penalty of its
      // own — unless a nowrap element encloses both sides, or the junction is
      // one the punctuation rules already reserve: a comma after an equation
      // belongs with it exactly as it does after a word, and an opening
      // bracket before one may no more end a line than it may before a dash.
      const last = items[items.length - 1];
      if (
        last?.type === ItemType.Box &&
        !(pieceKey !== undefined && pieceKey === lastBoxKey) &&
        (nextInitial === "" || !NO_LINE_START.test(nextInitial)) &&
        (last.text.length === 0 || !NO_LINE_END.test(lastCodePoint(last.text)))
      ) {
        items.push({
          type: ItemType.Penalty,
          penalty: ATOMIC_BREAK_PENALTY,
          width: 0,
          flagged: false,
          hyphen: false,
          rp: last.rp,
          run: nextRun,
          atomic: true,
        });
      }
    }
    atomicBreakPending = false;
    if (pendingSpaceRun >= 0 && hasBox) {
      const space = runs[pendingSpaceRun].space;
      if (
        pendingLeadingSpace ||
        fixedSpaceInitial ||
        (pieceKey !== undefined && pieceKey === lastBoxKey)
      ) {
        pushPenalty(INF_PENALTY, 0, false, false, 0, pendingSpaceRun);
      } else if (dashInitial) {
        pushPenalty(NEAR_PROHIBITIVE_PENALTY, 0, false, false, 0, pendingSpaceRun);
      }
      const boundary =
        lastBoxRun >= 0 && runs[lastBoxRun].familyKey !== runs[nextRun].familyKey;
      items.push({
        type: ItemType.Glue,
        width: pendingLeadingSpace ? 0 : space.width,
        stretch: pendingLeadingSpace ? 0 : space.stretch,
        stretchFil: 0,
        shrink: pendingLeadingSpace
          ? 0
          : boundary
            ? space.shrink * opts.boundaryShrink
            : space.shrink,
        run: pendingSpaceRun,
        rigid:
          !pendingLeadingSpace && boundary && opts.boundaryShrink < 1 ? true : undefined,
        fixedSpaceInitial: fixedSpaceInitial || undefined,
      });
    }
    pendingSpaceRun = -1;
    pendingLeadingSpace = false;
  };

  const pushWord = (token, runIndex, exclusion) => {
    const run = runs[runIndex];

    // Plan all fragments: dash junctions ("self-made" → "self-" | "made"),
    // then soft-hyphen/hyphenator splits within each chunk.
    pieceCount = 0;
    if (pieceKey !== undefined) {
      // Inside a nowrap element nothing may break, so the token stays one box
      // (soft hyphens stripped like the noHyphens path) with no penalty after.
      chunkPieces(token, true);
      if (pieceCount > 0) pieceAfter[pieceCount - 1] = 0;
    } else {
      const noHyphens = run.noHyphens === true;
      const chunks = splitAtDashes(token);
      for (let c = 0; c < chunks.length; c++) {
        const first = pieceCount;
        const fromHyphenator = chunkPieces(chunks[c], noHyphens);
        for (let q = first; q < pieceCount - 1; q++) {
          pieceAfter[q] = 1;
          pieceFromHyphenator[q] = fromHyphenator;
        }
        // A chunk that yielded NO fragments (a lone soft hyphen) has no last
        // fragment to hang the dash penalty on, and must not steal the
        // previous chunk's. A junction the dash rules forbid takes class 0:
        // with no penalty item between the two boxes the breaker has no
        // break point there at all, which is exactly the intent.
        if (pieceCount > first) {
          pieceAfter[pieceCount - 1] =
            c < chunks.length - 1 ? dashJunctionClass(chunks[c], chunks[c + 1]) : 0;
        }
      }
    }
    // A token with no measurable pieces (e.g. a lone soft hyphen) emits
    // nothing — and must not consume the pending space, or the next word
    // would get a doubled glue.
    if (pieceCount === 0) return;

    flushPendingSpace(runIndex, isAnyDash(token.charCodeAt(0)), false, firstCodePoint(token));

    // The shape almost every prose token has — one unbreakable fragment with
    // nothing withdrawn from flow — is the whole token measured once. The
    // prefix bookkeeping below degenerates to exactly this for it.
    if (pieceCount === 1 && pieceAfter[0] === 0 && exclusion === null) {
      const only = pieceText[0];
      emitBox(makeBox(only, runIndex, measure.width(only, run)), runIndex);
      return;
    }

    // Fragment widths are measured incrementally over token prefixes so they
    // sum exactly to the kerned whole-token width: adding break opportunities
    // never perturbs lines that don't use them, and a line broken at a
    // fragment gets exactly the width of its rendered prefix.
    let acc = "";
    let accWidth = 0;
    let tokenOffset = 0;
    for (let q = 0; q < pieceCount; q++) {
      const text = pieceText[q];
      acc += text;
      const start = tokenOffset;
      const { flowText, flowExclusion: boxExclusion } = excludeFlow(
        text,
        start,
        exclusion,
      );
      tokenOffset = start + text.length;
      const flowPrefix =
        exclusion === null
          ? acc
          : acc.slice(0, Math.max(0, exclusion.start)) + acc.slice(Math.min(acc.length, exclusion.end));
      const prefixWidth = measure.width(flowPrefix, run);
      const box = makeBox(text, runIndex, prefixWidth - accWidth, flowText, boxExclusion);
      accWidth = prefixWidth;
      emitBox(box, runIndex);
      const after = pieceAfter[q];
      if (after === 1) {
        pushPenalty(
          opts.hyphenPenalty,
          run.hyphenWidth,
          true,
          pieceFromHyphenator[q],
          hyphenRp(run),
          runIndex,
        );
      } else if (after === 2 || after === 3) {
        // The dash is box text, so the break inherits the box's own
        // right protrusion rather than a materialized hyphen's.
        pushPenalty(
          after === 3 ? NEAR_PROHIBITIVE_PENALTY : opts.exHyphenPenalty,
          0,
          true,
          false,
          box.rp,
          runIndex,
        );
      }
    }
  };

  /**
   * Emit one atomic object as a rigid box: an equation, an inline-block, any
   * inline-level thing the model places whole. Its width was measured in the
   * author's own layout, and every flex a Box can carry is deliberately zero
   * — protrusion describes glyph shapes, expansion and letterfit reshape
   * glyph runs, and this box has no glyphs to speak for. A line that ends or
   * begins with one therefore sets flush against it, which is what the
   * object's own edge is.
   */
  const pushAtomic = (widthPx, runIndex) => {
    // A ZERO-WIDTH object offers no junction of its own, in either
    // direction: it is an out-of-flow subtree carried for its DOM, and there
    // is nothing at it for a line to break around. Offering one would let a
    // line break inside the word an absolutely positioned span sits in.
    // Where such a subtree is the hidden half of a formula — KaTeX emits its
    // MathML that way — the junction beside the VISIBLE half serves both;
    // breaking there leaves the hidden half on the line above, which is a
    // difference nothing can see.
    const occupies = widthPx > 0;
    flushPendingSpace(runIndex, false, false, "", occupies);
    emitBox(
      {
        type: ItemType.Box,
        width: widthPx,
        run: runIndex,
        text: "",
        lp: 0,
        lpFirst: 0,
        rp: 0,
        hangStretch: 0,
        hangShrink: 0,
        expStretch: 0,
        expShrink: 0,
        trackStretch: 0,
        trackShrink: 0,
        atomic: true,
      },
      runIndex,
    );
    // A nowrap element around this object forbids the junction after it, as
    // it forbids every other break between its own boxes.
    atomicBreakPending = occupies && pieceKey === undefined;
  };

  /** Emit one fixed-width CSS other-space separator as source-preserving box
   * text. Under white-space: normal, a trailing run hangs: its characters and
   * advances remain measurable, but the complete run is excluded from line
   * fitting and justification. Unicode forbids a break before a fixed-width
   * separator, so adjacent separators expose one opportunity after the run.
   */
  const pushOtherSpace = (separator, runIndex, exclusion) => {
    const run = runs[runIndex];
    flushPendingSpace(runIndex, false, true);
    const precedingItem = items[items.length - 1];
    const leadingGlue =
      precedingItem?.type === ItemType.Glue && precedingItem.fixedSpaceInitial === true
        ? precedingItem
        : undefined;
    // The run this separator continues ends either directly behind, or behind
    // the guard penalty and glue that a collapsible space between two fixed
    // separators just flushed (flushPendingSpace always guards a
    // fixedSpaceInitial glue with exactly one penalty in front of it).
    let chainIndex = items.length - 1;
    if (leadingGlue !== undefined) chainIndex -= 2;
    const boundary = items[chainIndex];
    // Discovering another fixed separator removes the provisional boundary.
    // The new last box inherits the complete run's hang width.
    const behindBoundary = items[chainIndex - 1];
    if (
      boundary?.type === ItemType.Penalty &&
      boundary.fixedSpace === true &&
      behindBoundary?.type === ItemType.Box &&
      behindBoundary.otherSpace === true
    ) {
      items.splice(chainIndex, 1);
      chainIndex -= 1;
    }
    const precedingBox = items[chainIndex];
    const { flowText, flowExclusion } = excludeFlow(separator, 0, exclusion);
    const width = measure.width(flowText, run);
    const box = makeBox(separator, runIndex, width, flowText, flowExclusion);
    box.otherSpace = true;
    box.rp =
      width +
      (precedingBox?.type === ItemType.Box && precedingBox.otherSpace === true
        ? precedingBox.rp
        : 0) +
      (leadingGlue?.width ?? 0);
    box.hangStretch =
      (precedingBox?.type === ItemType.Box && precedingBox.otherSpace === true
        ? precedingBox.hangStretch
        : 0) + (leadingGlue?.stretch ?? 0);
    box.hangShrink =
      (precedingBox?.type === ItemType.Box && precedingBox.otherSpace === true
        ? precedingBox.hangShrink
        : 0) + (leadingGlue?.shrink ?? 0);
    emitBox(box, runIndex);
    if (pieceKey === undefined && separator !== "\u2007") {
      items.push({
        type: ItemType.Penalty,
        penalty: FIXED_SPACE_BREAK_PENALTY,
        width: 0,
        flagged: false,
        hyphen: false,
        rp: 0,
        run: runIndex,
        fixedSpace: true,
      });
    }
  };

  /**
   * A token containing CJK text (no whitespace, like every token here):
   * each CJK grapheme cluster becomes its own box, and every legal
   * inter-cluster boundary gets penalty(0) + zero-width stretchable glue —
   * a break opportunity WITHOUT a space, plus the flex Japanese
   * justification distributes between characters. Kinsoku-prohibited
   * boundaries (a line may not start with 。、」ー small kana… nor end
   * with 「（…) keep the glue but carry an infinite penalty; the glue is
   * never breakable on its own because it always follows a penalty (the
   * breaker's glue rule requires a preceding BOX). Embedded non-CJK
   * stretches (Latin words, digits) stay single boxes: hyphenation never
   * runs inside a mixed token, and NO break opportunity is invented inside
   * them — only at their CJK boundaries, where UAX #14 allows one.
   */
  const pushCJKToken = (token, runIndex, exclusion) => {
    const run = runs[runIndex];
    // Soft hyphens are meaningless between ideographs; strip them (the
    // Latin path likewise drops them from the emitted text).
    const clean = token.split(SOFT_HYPHEN).join("");
    if (clean.length === 0) return;

    // Each CJK cluster is its own group; consecutive non-CJK clusters
    // merge into one opaque group.
    /**
     * @typedef {object} Group
     * @property {boolean} cjk
     * @property {string} text
     * @property {string} flowText
     * @property {Exclusion} [flowExclusion]
     */
    const groups = [];
    let tokenOffset = 0;
    for (const cluster of graphemes(clean)) {
      const cjk = CJK_CHAR.test(cluster);
      const start = tokenOffset;
      const { flowText, flowExclusion: clusterExclusion } = excludeFlow(
        cluster,
        start,
        exclusion,
      );
      tokenOffset = start + cluster.length;
      const last = groups[groups.length - 1];
      if (!cjk && last !== undefined && !last.cjk) {
        const previousLength = last.text.length;
        last.text += cluster;
        last.flowText += flowText;
        if (clusterExclusion !== undefined) {
          const shifted = {
            start: previousLength + clusterExclusion.start,
            end: previousLength + clusterExclusion.end,
          };
          if (last.flowExclusion === undefined) last.flowExclusion = shifted;
          else last.flowExclusion.end = shifted.end;
        }
      } else groups.push({ cjk, text: cluster, flowText, flowExclusion: clusterExclusion });
    }

    flushPendingSpace(runIndex, isAnyDash(clean.charCodeAt(0)), false, firstCodePoint(clean));

    // Each group is measured in ISOLATION, deliberately unlike pushWord's
    // prefix-incremental scheme: engines disagree on kana kerning between
    // canvas and DOM (Chromium's DOM kerns kana pairs its canvas never
    // measures; WebKit is the inverse), so cross-cluster kerning cannot be
    // modeled consistently. Instead the model assumes NO kerning between
    // clusters — the traditional solid setting (bete-gumi) — and the
    // renderer disables it in the DOM to match (font-kerning: none on
    // CJK-bearing segments; see write.ts).
    let prev = null;
    for (const group of groups) {
      const width = measure.width(group.flowText, run);
      if (prev !== null) {
        const before = prev.group.cjk
          ? prev.group.text
          : (graphemes(prev.group.text).pop() ?? "");
        const after = group.cjk ? group.text : (graphemes(group.text)[0] ?? "");
        items.push({
          type: ItemType.Penalty,
          // Inside a nowrap element every inter-cluster boundary is
          // break-prohibited; the glue still flexes for justification.
          penalty:
            prev.group.flowText.length > 0 &&
            pieceKey === undefined &&
            cjkBreakAllowed(before, after)
              ? 0
              : INF_PENALTY,
          width: 0,
          flagged: false,
          hyphen: false,
          rp: 0, // breakRp walks back to the box, whose own rp applies
          run: runIndex,
          cjk: true,
        });
        // Glue basis ≈ the em: the neighboring CJK cluster's advance (mean
        // of the two when both are CJK — punctuation and halfwidth kana
        // then flex less, as they should). Never the non-CJK side: a whole
        // Latin word's width would wildly over-flex its two boundaries.
        const basis =
          prev.group.flowText.length === 0
            ? 0
            : prev.group.cjk && group.cjk
            ? (prev.width + width) / 2
            : prev.group.cjk
              ? prev.width
              : width;
        items.push({
          type: ItemType.Glue,
          width: 0,
          stretch: CJK_GLUE_STRETCH * basis,
          stretchFil: 0,
          shrink: CJK_GLUE_SHRINK * basis,
          run: runIndex,
          cjk: true,
        });
      }
      emitBox(
        makeBox(group.text, runIndex, width, group.flowText, group.flowExclusion),
        runIndex,
      );
      prev = { group, width };
    }
  };

  for (const piece of texts) {
    const { text, run } = piece;
    pieceKey = piece.atomicKey;
    piecePaintedStart = piece.paintedBox === true || piece.paintedStart === true;
    piecePaintedEnd = piece.paintedBox === true || piece.paintedEnd === true;
    if (piece.startEdge !== undefined) {
      pendingPad += piece.startEdge.advancePx;
      pendingPaintedStart = true;
      explicitStart = true;
      pendingBoxStartProtrusion += opts.protrusion === false ? 0 : piece.startEdge.protrusionPx;
    } else if (piece.padStartPx !== undefined) pendingPad += piece.padStartPx;
    if (
      piece.startEdge === undefined && opts.protrusion !== false &&
      piece.boxStartProtrusionPx !== undefined
    ) {
      pendingPaintedStart = true;
      pendingBoxStartProtrusion += piece.boxStartProtrusionPx;
    }
    if (piece.atomic !== undefined) {
      // An atomic piece carries no text to tokenize; its extras (a padded
      // element opening or closing on it) are handled around this block
      // exactly as they are for text.
      pushAtomic(piece.atomic.widthPx, run);
    }
    // Capturing split groups alternate with text. Separator entries are
    // classified from their first code unit: fixed-width separators are
    // single characters, while document-whitespace runs begin with one of
    // the four characters CSS collapses under white-space: normal.
    const parts = text.split(TEXT_SEPARATOR_SPLIT);
    let pieceOffset = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi];
      if (part.length === 0) continue;
      const partStart = pieceOffset;
      pieceOffset = partStart + part.length;
      if ((pi & 1) === 1) {
        const separator = part.charCodeAt(0);
        if (
          separator === 0x09 ||
          separator === 0x0a ||
          separator === 0x0d ||
          separator === 0x20
        ) {
          if (hasBox) {
            pendingSpaceRun = run;
            pendingLeadingSpace = !hasFlowBox;
          }
        } else {
          const overlap = clipExclusion(
            piece.flowExclusion,
            partStart,
            part.length,
          );
          pushOtherSpace(part, run, overlap);
        }
        continue;
      }
      const overlap = clipExclusion(piece.flowExclusion, partStart, part.length);
      if (mayBeCJK(part) && CJK_CHAR.test(part)) {
        pushCJKToken(part, run, overlap);
      } else {
        pushWord(part, run, overlap);
      }
    }
    // The element's trailing extras ride its LAST box, wherever the last
    // box-bearing piece was (this piece may end in whitespace, or be
    // whitespace-only). The reader guarantees a padded element contains at
    // least one box-worthy character, so lastBox is that element's.
    const lb = lastBox;
    if (piece.endEdge !== undefined && lb !== null) {
      lb.paintedEnd = true;
      lb.width += piece.endEdge.advancePx;
      lb.padPx = (lb.padPx ?? 0) + piece.endEdge.advancePx;
      lb.rp = opts.protrusion === false ? 0 : piece.endEdge.protrusionPx;
    } else if ((piece.padEndPx !== undefined || piece.boxEndProtrusionPx !== undefined) && lb !== null) {
      if (piece.padEndPx !== undefined) {
        lb.width += piece.padEndPx;
        lb.padPx = (lb.padPx ?? 0) + piece.padEndPx;
      }
      if (piece.boxEndProtrusionPx !== undefined) {
        // Presence marks the real close even when the painted box is
        // unpadded (fixed hang 0). Padding accumulated on this same raw run
        // can include unpainted ancestors outside the painter.
        lb.paintedEnd = true;
        lb.rp =
          opts.protrusion === false
            ? 0
            : Math.max(piece.boxEndProtrusionPx, piece.padEndPx ?? 0);
      } else if (lb.paintedEnd === true) {
        // A later whitespace-only run may carry an unpainted ancestor's
        // closing padding while still referring to the painted descendant's
        // last box. Extend that already-established optical inset.
        if (opts.protrusion !== false) lb.rp += piece.padEndPx ?? 0;
      } else {
        // Ordinary padded inline: its decoration, not glyph punctuation,
        // remains the boundary, but no painted-box hanging is requested.
        lb.rp = 0;
      }
    }
  }
  pieceKey = undefined;
  piecePaintedStart = false;
  piecePaintedEnd = false;

  // \penalty10000 \parfillskip \penalty-10000
  pushPenalty(INF_PENALTY, 0, false, false, 0, 0);
  items.push({ type: ItemType.Glue, width: 0, stretch: 0, stretchFil: 1, shrink: 0, run: 0 });
  pushPenalty(-INF_PENALTY, 0, false, false, 0, 0);

  return withSums(items, runs);
}

/**
 * Attaches cumulative sums and the first-box index to an item stream.
 * Escape hatch for hand-built streams. Invariants the breaker relies on:
 * widths/stretch/shrink must be nonnegative (negative glue would break
 * active-node deactivation monotonicity) and the stream must end with a
 * forced penalty (penalty ≤ −INF_PENALTY).
 */
function withSums(items, runs) {
  const n = items.length;
  const cumW = new Float64Array(n + 1);
  const cumY = new Float64Array(n + 1);
  const cumYfil = new Float64Array(n + 1);
  const cumZ = new Float64Array(n + 1);
  const cumExpY = new Float64Array(n + 1);
  const cumExpZ = new Float64Array(n + 1);
  const cumTrackY = new Float64Array(n + 1);
  const firstBoxAfter = new Int32Array(n + 1);
  const lastBoxBefore = new Int32Array(n + 1);
  lastBoxBefore[0] = -1;

  for (let i = 0; i < n; i++) {
    const it = items[i];
    lastBoxBefore[i + 1] = it.type === ItemType.Box ? i : lastBoxBefore[i];
    let w = 0, y = 0, yFil = 0, z = 0, ey = 0, ez = 0, ty = 0;
    if (it.type === ItemType.Box) {
      w = it.width;
      ey = it.expStretch;
      ez = it.expShrink;
      // Tracking folds into the GLUE sums: it flexes continuously with the
      // same ratio as glue (unlike expansion, which quantizes), so breaker
      // badness and layout distribution need no third pool. cumTrackY
      // exists only so the layout can saturate tracking at stretch ratio 1.
      y = ty = it.trackStretch;
      z = it.trackShrink;
    } else if (it.type === ItemType.Glue) {
      w = it.width;
      y = it.stretch;
      yFil = it.stretchFil;
      z = it.shrink;
    }
    cumW[i + 1] = cumW[i] + w;
    cumY[i + 1] = cumY[i] + y;
    cumYfil[i + 1] = cumYfil[i] + yFil;
    cumZ[i + 1] = cumZ[i] + z;
    cumExpY[i + 1] = cumExpY[i] + ey;
    cumExpZ[i + 1] = cumExpZ[i] + ez;
    cumTrackY[i + 1] = cumTrackY[i] + ty;
  }

  firstBoxAfter[n] = n;
  for (let i = n - 1; i >= 0; i--) {
    firstBoxAfter[i] = items[i].type === ItemType.Box ? i : firstBoxAfter[i + 1];
  }

  return {
    items,
    runs,
    cumW,
    cumY,
    cumYfil,
    cumZ,
    cumExpY,
    cumExpZ,
    cumTrackY,
    firstBoxAfter,
    lastBoxBefore,
  };
}

//#endregion

//#region dom/generated-content

/**
 * Generated text stays on the author's pseudo-element. Only its fixed
 * advance enters the model; source text and cloned ancestry remain intact.
 *
 * @typedef {object} GeneratedText
 * @property {string} text
 * @property {number} spec
 * @property {number} insetPx
 * @property {readonly string[]} style
 *   Computed values that determine the generated box measured above.
 */

/** Layout-affecting generated-content values pinned onto reconstructed
 * pseudo-elements. Content is included because selector state may change
 * after the paragraph has been scanned. */
const GENERATED_STYLE_PROPERTIES = [
  "content",
  "unicode-bidi",
  "white-space",
  "padding-left",
  "padding-right",
  "border-left-width",
  "border-left-style",
  "border-right-width",
  "border-right-style",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-stretch",
  "font-variation-settings",
  "font-feature-settings",
  "font-variant-alternates",
  "font-variant-caps",
  "font-variant-east-asian",
  "font-variant-emoji",
  "font-variant-ligatures",
  "font-variant-numeric",
  "font-variant-position",
  "letter-spacing",
  "word-spacing",
  "line-height",
];

/** Decode one CSS string, rejecting token lists, functions and alternative
 * text. Computed CSS content is CSS serialization, not a JSON string. */
function contentString(value) {
  if (!/^"(?:[^"\\\n\r]|\\(?:[0-9a-fA-F]{1,6}\s?|[^\n\r]))*"$/.test(value)) {
    return null;
  }
  return value.slice(1, -1).replace(
    /\\([0-9a-fA-F]{1,6}\s?|.)/g,
    (_, escaped) => {
      if (!/^[0-9a-fA-F]/.test(escaped)) return escaped;
      const code = parseInt(escaped.trim(), 16);
      return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
        ? "\ufffd"
        : String.fromCodePoint(code);
    },
  );
}

function readGeneratedText(style, parent, indexSpec) {
  if (
    style.display === "none" ||
    style.content === "none" ||
    style.content === "normal"
  ) {
    return null;
  }
  if (style.position === "absolute" || style.position === "fixed") {
    return "unsupported generated layout";
  }
  const text = contentString(style.content);
  if (text === null) return "unsupported generated content";
  if (
    style.display !== "inline" ||
    style.float !== "none" ||
    style.position !== "static" ||
    style.direction !== parent.direction ||
    style.writingMode !== "horizontal-tb" ||
    (style.unicodeBidi !== "normal" && style.unicodeBidi !== "isolate") ||
    style.verticalAlign !== "baseline" || style.textTransform !== "none" ||
    (style.whiteSpace !== "normal" && style.whiteSpace !== "nowrap") ||
    style.transform !== "none" ||
    ["scale", "rotate", "translate"].some((prop) => {
      const value = style.getPropertyValue(prop);
      return value !== "" && value !== "none";
    })
  ) return "unsupported generated layout";
  if (
    [style.marginLeft, style.marginRight].some((value) => (parseFloat(value) || 0) !== 0)
  ) {
    return "generated content has a horizontal margin";
  }
  const insetPx = [
    style.paddingLeft,
    style.paddingRight,
    style.borderLeftWidth,
    style.borderRightWidth,
  ]
    .reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
  if (text === "") return "empty generated box";
  // A single symbol or a Latin identifier has no internal line opportunity.
  // Whitespace, soft hyphens, CJK sequences and other contextual breaking
  // need actual content items rather than a fixed edge advance.
  if (
    !/^[\p{Script=Latin}\p{M}\p{N}_]+$/u.test(text) &&
    [...text].length !== 1
  ) {
    return "breakable generated content";
  }
  if (/^\p{M}/u.test(text)) return "contextual generated text";
  if (/[\s\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069]/u.test(text)) {
    return "breakable generated content";
  }
  return {
    text,
    spec: indexSpec(style),
    insetPx,
    style: GENERATED_STYLE_PROPERTIES.map((property) => style.getPropertyValue(property)),
  };
}

//#endregion

//#region dom/geometry

/**
 * Geometry shared by the paragraph reader and the measured wrap correction.
 *
 * A fragmented block has one client rect per column/page, while its bounding
 * rect is their union (including the gaps between them). CSS multicolumn
 * fragments have one common inline size; unequal widths belong to a more
 * general paged-fragmentation problem that the line model does not support.
 */

const FRAGMENT_WIDTH_TOLERANCE_PX = 0.5;

/**
 * @typedef {object} FragmentBoxes
 * @property {true} ok
 * @property {readonly DOMRect[]} rects
 *   Non-zero-width border-box fragments in content order.
 * @property {number} contentWidth
 *   The common fragment content-box width.
 */

/**
 * @typedef {object} UnsupportedFragmentBoxes
 * @property {false} ok
 * @property {"not rendered" | "zero content width" | "fragment boxes have unequal widths"} reason
 *   "not rendered" and "zero content width" are deliberately separate answers
 *   to the same reading of nothing. An element with NO boxes at all is not
 *   being laid out — `display: none`, a closed `<details>`, a detached
 *   subtree — and will measure again when it is. An element that HAS boxes
 *   and still measures zero has been collapsed while rendered, which is a
 *   condition someone has to be told about rather than wait out.
 */

/**
 * @typedef {FragmentBoxes | UnsupportedFragmentBoxes} FragmentBoxResult
 */

function fragmentBoxesOf(el, style) {
  const view = el.ownerDocument.defaultView;
  if (view === null) return { ok: false, reason: "not rendered" };
  const cs = style ?? view.getComputedStyle(el);
  const all = el.getClientRects();
  if (all.length === 0) return { ok: false, reason: "not rendered" };
  const rects = [...all].filter((rect) => rect.width > 0);
  if (rects.length === 0) return { ok: false, reason: "zero content width" };

  const borderBoxWidth = rects[0].width;
  if (
    rects.some(
      (rect) => Math.abs(rect.width - borderBoxWidth) > FRAGMENT_WIDTH_TOLERANCE_PX,
    )
  ) {
    return { ok: false, reason: "fragment boxes have unequal widths" };
  }

  const contentWidth =
    borderBoxWidth -
    (parseFloat(cs.paddingLeft) || 0) -
    (parseFloat(cs.paddingRight) || 0) -
    (parseFloat(cs.borderLeftWidth) || 0) -
    (parseFloat(cs.borderRightWidth) || 0);
  return contentWidth > 0
    ? { ok: true, rects, contentWidth }
    : { ok: false, reason: "zero content width" };
}

//#endregion

//#region dom/float-geometry

/**
 * Reading a float's intrusion on a paragraph out of the DOM.
 *
 * Two shapes of float narrow a paragraph's leading lines, and justif has to
 * answer the same two questions about both: how much inline size does it take
 * away, and from how many lines? A floated `::first-letter` is the harder
 * one — it is a pseudo-element, so it has no node to measure and its box has
 * to be reconstructed from computed style and the geometry of the lines it
 * pushes. A leading floated ELEMENT is measurable directly, but only after
 * ruling out everything the line model cannot follow: shape-outside, clear,
 * a second float, content whose own layout is not predictable from its box.
 *
 * The line COUNT is the delicate half. It is read from where the paragraph's
 * lines actually start and stop relative to the float's box — not from the
 * float's height over the line height, which disagrees with every engine at
 * the boundary. A paragraph is measured in its author DOM for this, because
 * an enhanced one's segments are not independent evidence: they were built
 * from the previous answer.
 *
 * Nothing here is stateful except `ScanBatch`, which caches one question for
 * the duration of a single justify() call and no longer.
 */

/**
 * @typedef {object} FloatGeometry
 * @property {number} inlineSize
 *   Physical inline width removed from each overlapping line.
 * @property {number} lines
 *   Consecutive line boxes, from the paragraph start, that overlap it.
 */

/**
 * Has every property of `FloatGeometry`, and these.
 *
 * @typedef {object} FirstLetterFloatIntrusion
 * @property {"first-letter"} kind
 * @property {readonly (readonly [ property: string, value: string ])[]} style
 *   Computed ::first-letter presentation copied onto the real float used
 *   by the enhanced DOM.
 */

/**
 * Has every property of `FloatGeometry`, and these.
 *
 * @typedef {object} ElementFloatIntrusion
 * @property {"element"} kind
 * @property {Element} source
 *   Author node retained in the saved DOM and deep-cloned while enhanced.
 * @property {readonly Node[]} leadingTrivia
 *   Collapsible whitespace and comments preceding the source in DOM order.
 */

/**
 * @typedef {FirstLetterFloatIntrusion | ElementFloatIntrusion} FloatIntrusion
 */
/** CSS ::first-letter includes the first typographic character together
 * with punctuation immediately before and after it. Return UTF-16 offsets
 * into the paragraph's flattened text (leading collapsible whitespace is
 * outside the pseudo-element). */
function firstLetterRange(text) {
  const punctuation = /^[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Po}]$/u;
  const clusters = graphemes(text);
  let offset = 0;
  let i = 0;
  while (i < clusters.length && /^\s+$/u.test(clusters[i])) {
    offset += clusters[i].length;
    i++;
  }
  if (i === clusters.length) return null;

  const start = offset;
  while (i < clusters.length && punctuation.test(clusters[i])) {
    offset += clusters[i].length;
    i++;
  }
  if (i === clusters.length || /^\s+$/u.test(clusters[i])) return null;
  offset += clusters[i].length;
  i++;
  while (i < clusters.length && punctuation.test(clusters[i])) {
    offset += clusters[i].length;
    i++;
  }
  return { start, end: offset };
}

/**
 * @typedef {object} TextPoint
 * @property {Text} node
 * @property {number} offset
 */

/** Locate a UTF-16 offset in p.textContent without mutating the DOM. */
function textPointAt(nodes, target) {
  let offset = 0;
  for (const node of nodes) {
    const end = offset + node.data.length;
    if (target <= end) return { node, offset: target - offset };
    offset = end;
  }
  const last = nodes[nodes.length - 1];
  return last === undefined ? null : { node: last, offset: last.data.length };
}

function pxValue(value) {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Properties CSS permits (or engines commonly honor) on ::first-letter.
 * The enhanced DOM turns that pseudo float into a real span so browser line
 * boxes stay stable around nowrap segments; copying the computed longhands
 * preserves the author's drop-cap presentation. */
const FIRST_LETTER_PROPERTIES = [
  "float",
  "box-sizing",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-stretch",
  "font-kerning",
  "font-optical-sizing",
  "font-feature-settings",
  "font-variation-settings",
  "font-variant-caps",
  "font-variant-east-asian",
  "font-variant-ligatures",
  "font-variant-numeric",
  "font-variant-position",
  "font-synthesis",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "color",
  "background-color",
  "background-image",
  "background-position",
  "background-size",
  "background-repeat",
  "background-origin",
  "background-clip",
  "text-decoration-line",
  "text-decoration-color",
  "text-decoration-style",
  "text-decoration-thickness",
  "text-shadow",
  "text-transform",
  "vertical-align",
  "direction",
  "writing-mode",
  "-webkit-text-fill-color",
  "-webkit-text-stroke-color",
  "-webkit-text-stroke-width",
];

/** Inherited/propagated styling an inline descendant can contribute inside
 * `::first-letter`. Box decorations stay on the one real cloned ancestor;
 * copying them onto an anonymous fragment would double padding/backgrounds.
 * Values equal to the paragraph are omitted so the pseudo's own longhands
 * still control the drop cap. */
const FIRST_LETTER_INNER_PROPERTIES = [
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-stretch",
  "font-kerning",
  "font-optical-sizing",
  "font-feature-settings",
  "font-variation-settings",
  "font-variant-caps",
  "font-variant-east-asian",
  "font-variant-ligatures",
  "font-variant-numeric",
  "font-variant-position",
  "font-synthesis",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "color",
  "text-decoration-line",
  "text-decoration-color",
  "text-decoration-style",
  "text-decoration-thickness",
  "text-shadow",
  "text-transform",
  "vertical-align",
  "-webkit-text-fill-color",
  "-webkit-text-stroke-color",
  "-webkit-text-stroke-width",
];

function firstLetterStyle(style) {
  return FIRST_LETTER_PROPERTIES.map((property) => [
    property,
    style.getPropertyValue(property),
  ]).filter((entry) => entry[1] !== "");
}

function firstLetterInnerStyle(style, paragraph) {
  return FIRST_LETTER_INNER_PROPERTIES.map((property) => [
    property,
    style.getPropertyValue(property),
  ]).filter(
    ([property, value]) =>
      value !== "" && value !== paragraph.getPropertyValue(property),
  );
}

/** Resolve logical float values against the paragraph's inline direction.
 * Browsers preserve `inline-start`/`inline-end` as the computed value even
 * though they actively place the float at a physical edge. */
/**
 * The physical side a float sits on, or null when the element is not floated
 * to a side the line model can follow. `none` lands here, which is how a
 * caller tells "no longer a float at all" apart from "a float that cannot be
 * measured just now".
 */
function physicalFloatSide(value, direction) {
  if (value === "left" || value === "right") return value;
  if (value === "inline-start") return direction === "rtl" ? "right" : "left";
  if (value === "inline-end") return direction === "rtl" ? "left" : "right";
  return null;
}

/** Properties on a non-floated ::first-letter that can change glyph
 * advances or the first line box. Compare them with the actual source
 * inline, not merely the paragraph: an ordinary paragraph beginning in
 * <strong> legitimately has a bold computed first-letter with no pseudo
 * rule, and its run is already modeled by the normal walker. */
const FIRST_LETTER_METRIC_PROPERTIES = [
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "font-stretch",
  "font-kerning",
  "font-optical-sizing",
  "font-feature-settings",
  "font-variation-settings",
  "font-variant-alternates",
  "font-variant-caps",
  "font-variant-east-asian",
  "font-variant-emoji",
  "font-variant-ligatures",
  "font-variant-numeric",
  "font-variant-position",
  "font-synthesis",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-transform",
  "vertical-align",
];

const FIRST_LETTER_INLINE_BOX_PROPERTIES = [
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
];

function nonFloatedFirstLetterChangesLayout(p, paragraphStyle, style, text) {
  const differsFromParagraph = FIRST_LETTER_METRIC_PROPERTIES.some(
    (property) => style.getPropertyValue(property) !== paragraphStyle.getPropertyValue(property),
  );
  const hasBox = FIRST_LETTER_INLINE_BOX_PROPERTIES.some(
    (property) => Math.abs(parseFloat(style.getPropertyValue(property)) || 0) > 1e-6,
  );
  if (!differsFromParagraph && !hasBox) return false;

  const span = firstLetterRange(text);
  if (span === null) return false;
  const nodes = [];
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push(node);
  }
  const point = textPointAt(nodes, span.start);
  const source = point?.node.parentElement ?? p;
  const sourceStyle = p.ownerDocument.defaultView?.getComputedStyle(source);
  if (sourceStyle === undefined) return false;
  return (
    hasBox ||
    FIRST_LETTER_METRIC_PROPERTIES.some(
      (property) => style.getPropertyValue(property) !== sourceStyle.getPropertyValue(property),
    )
  );
}

function visualLines(rects, lineHeight) {
  const lines = [];
  const threshold = Math.max(2, lineHeight * 0.45);
  for (const rect of [...rects].sort((a, b) => a.top - b.top || a.left - b.left)) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    const line = lines.find((candidate) => {
      const topDelta = Math.abs(candidate.top - rect.top);
      if (topDelta < threshold) return true;
      return (
        topDelta < lineHeight * 1.25 &&
        candidate.fragments.some((fragment) => {
          const overlap =
            Math.min(fragment.bottom, rect.bottom) - Math.max(fragment.top, rect.top);
          const smallerHeight = Math.min(fragment.bottom - fragment.top, rect.height);
          const largerHeight = Math.max(fragment.bottom - fragment.top, rect.height);
          const compact = smallerHeight < lineHeight * 0.8;
          return (
            (compact || largerHeight > lineHeight * 1.25) &&
            overlap > smallerHeight * (compact ? 0.3 : 0.5)
          );
        })
      );
    });
    if (line === undefined) {
      lines.push({
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        fragments: [{ top: rect.top, bottom: rect.bottom }],
      });
    } else {
      line.bottom = Math.max(line.bottom, rect.bottom);
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
      line.fragments.push({ top: rect.top, bottom: rect.bottom });
    }
  }
  return lines.sort((a, b) => a.top - b.top);
}

/** Content-box edges and resolved line height of a paragraph, in viewport
 * coordinates — the frame both float paths measure line shortfall against. */
function paragraphContentBox(p, paragraphStyle) {
  const rect = p.getBoundingClientRect();
  return {
    left: rect.left + pxValue(paragraphStyle.borderLeftWidth) + pxValue(paragraphStyle.paddingLeft),
    right: rect.right - pxValue(paragraphStyle.borderRightWidth) - pxValue(paragraphStyle.paddingRight),
    top: rect.top + pxValue(paragraphStyle.borderTopWidth) + pxValue(paragraphStyle.paddingTop),
    lineHeight: parseFloat(paragraphStyle.lineHeight) || pxValue(paragraphStyle.fontSize) * 1.2,
  };
}

/** Check placement after width correction, before displaced text can be
 * mistaken for a change in the float's overlap count. Unrendered boxes do
 * not provide evidence. Only complete line bands are checked: the text rect
 * of a partially overlapping band can start below the float's bottom,
 * depending on the font's ascent and the browser's inline metrics. */
function displacedFloatLines(p, source, lines, affected) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return false;
  const style = view.getComputedStyle(source);
  const side = physicalFloatSide(style.float, style.direction === "rtl" ? "rtl" : "ltr");
  if (side === null) return false;
  const rect = source.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const paragraphStyle = view.getComputedStyle(p);
  const content = paragraphContentBox(p, paragraphStyle);
  const bottom = rect.bottom + pxValue(style.marginBottom);
  const edge = side === "left" ? rect.right + pxValue(style.marginRight) : rect.left - pxValue(style.marginLeft);
  const tolerance = Math.max(1, pxValue(paragraphStyle.fontSize));
  for (let i = 0; i < Math.min(affected, lines.length); i++) {
    if (content.top + (i + 1) * content.lineHeight >= bottom) break;
    for (const entry of lines[i]) {
      if (entry.seg === null || !entry.el.isConnected) continue;
      const line = entry.el.getBoundingClientRect();
      if (line.width === 0 || line.height === 0) continue;
      if (line.top >= bottom + 0.5) return true;
      // Optical hanging may cross the slot boundary by a glyph advance.
      // Anything beyond that is a placement error, not optical alignment.
      if (side === "left" ? line.left < edge - tolerance : line.right > edge + tolerance) return true;
    }
  }
  return false;
}

/** Whether the paragraph's last line is naturally short at `floatSide`. A
 * start-aligned (or centered) final line measures short at its ragged edge
 * whether or not a float reaches it, so observed shortfall there is not
 * evidence of intrusion. Reads the alignment governing the CURRENTLY
 * rendered layout: the author's native justification during the scan, and
 * the masked text-align (flush to the line-start edge) while enhanced. */
function lastLineRaggedAt(paragraphStyle, floatSide) {
  if (paragraphStyle.textAlign === "justify-all") return false;
  const last = paragraphStyle.getPropertyValue("text-align-last") || "auto";
  if (last === "justify") return false;
  if (last === "center") return true;
  const direction = paragraphStyle.direction === "rtl" ? "rtl" : "ltr";
  // The physical edge the last line stays flush against; it is ragged at
  // the opposite one. `auto` and `start` follow direction (`auto` under
  // text-align: justify falls back to start).
  let flushEdge;
  if (last === "left" || last === "right") flushEdge = last;
  else if (last === "end") flushEdge = direction === "rtl" ? "left" : "right";
  else flushEdge = direction === "rtl" ? "right" : "left";
  return floatSide !== flushEdge;
}

function intrudedLineCount(
  lines,
  content,
  paragraphStyle,
  floatSide,
  inlineSize,
  floatBottom,
  boundaryMode,
) {
  const skipLastLine = lastLineRaggedAt(paragraphStyle, floatSide);
  let affected = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (boundaryMode === 2 && line.top >= floatBottom + 0.5) {
      const previous = lines[i - 1];
      if (
        affected > 0 &&
        previous !== undefined &&
        line.top - previous.top < content.lineHeight * 1.5
      ) {
        return affected;
      }
      break;
    }
    // Only vertical geometry can say whether the float reaches a line that
    // is short at its ragged edge anyway.
    if (skipLastLine && i === lines.length - 1) break;
    const observed =
      floatSide === "left" ? line.left - content.left : content.right - line.right;
    // An ordinary first-line indent can move one line, but not by anything
    // close to the whole float. Half the measured margin-box width cleanly
    // separates the intruded lines from the full-width lines below it.
    if (observed > inlineSize * 0.5) affected++;
    else {
      if (boundaryMode === 1 && affected > 0) return affected;
      break;
    }
  }
  const firstLine = lines[0];
  const textTop =
    firstLine !== undefined && firstLine.top < floatBottom
      ? Math.max(content.top, firstLine.top)
      : content.top;
  const geometricLines = Math.max(
    1,
    Math.ceil((floatBottom - textTop) / content.lineHeight - 1e-6),
  );
  return Math.max(affected, geometricLines);
}

/**
 * Measure a floated ::first-letter while the author's native DOM is still
 * present. CSSOM exposes used width/height for the pseudo-element only in
 * Chromium; Range geometry supplies its auto inline size everywhere else.
 * Native line fragments directly tell us how many consecutive line boxes
 * overlap the float, with a block-size fallback for layout-skipped content.
 */
function floatedFirstLetter(p, paragraphStyle, style, floatSide, text, span) {
  const nodes = [];
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push(node);
  }
  const start = textPointAt(nodes, span.start);
  const end = textPointAt(nodes, span.end);
  if (start === null || end === null) return null;

  const range = p.ownerDocument.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  const glyphRect = range.getBoundingClientRect();
  const specifiedWidth = parseFloat(style.width);
  const pseudoLineHeight = parseFloat(style.lineHeight) || pxValue(style.fontSize) * 1.2;
  // Safari reports the normal 17px inline fragment for a 70px floated
  // first letter. Its height exposes that the Range missed the pseudo box;
  // measure with the pseudo's resolved font instead. Firefox's compact
  // 49px Range and Chromium's used pseudo geometry pass this guard.
  const rangeRepresentsPseudo =
    glyphRect.width > 0 && glyphRect.height >= pseudoLineHeight * 0.5;
  const glyphWidth =
    rangeRepresentsPseudo
      ? glyphRect.width
      : measureWidth(text.slice(span.start, span.end), fontSpecOf(style));
  const contentWidth = Number.isFinite(specifiedWidth) ? specifiedWidth : glyphWidth;
  const inlineExtras =
    pxValue(style.paddingLeft) +
    pxValue(style.paddingRight) +
    pxValue(style.borderLeftWidth) +
    pxValue(style.borderRightWidth);
  const borderBoxWidth =
    style.boxSizing === "border-box" && Number.isFinite(specifiedWidth)
      ? contentWidth
      : contentWidth + inlineExtras;
  const inlineSize = Math.max(
    0,
    borderBoxWidth + pxValue(style.marginLeft) + pxValue(style.marginRight),
  );
  if (inlineSize <= 0) return null;

  const content = paragraphContentBox(p, paragraphStyle);

  const tail = p.ownerDocument.createRange();
  tail.setStart(end.node, end.offset);
  const last = nodes[nodes.length - 1];
  tail.setEnd(last, last.data.length);
  const lines = visualLines([...tail.getClientRects()], content.lineHeight);

  // The float's bottom edge, for the vertical half of the overlap count.
  // Chromium exposes the pseudo's used height. Firefox/WebKit return
  // `auto`; in that case Firefox's Range rect is its compact float content
  // box, while a tall ink rect (WebKit) is not layout geometry and the
  // computed line-height is.
  const specifiedHeight = parseFloat(style.height);
  const compactAutoBox =
    !Number.isFinite(specifiedHeight) &&
    glyphRect.height > 0 &&
    glyphRect.height <= pseudoLineHeight * 1.2;
  const contentHeight = Number.isFinite(specifiedHeight)
    ? specifiedHeight
    : compactAutoBox
      ? glyphRect.height
      : pseudoLineHeight;
  const blockExtras =
    pxValue(style.paddingTop) +
    pxValue(style.paddingBottom) +
    pxValue(style.borderTopWidth) +
    pxValue(style.borderBottomWidth);
  const borderBoxHeight =
    style.boxSizing === "border-box" && Number.isFinite(specifiedHeight)
      ? contentHeight
      : contentHeight + blockExtras;
  const floatBottom = compactAutoBox
    ? glyphRect.bottom +
      pxValue(style.paddingBottom) +
      pxValue(style.borderBottomWidth) +
      pxValue(style.marginBottom)
    : content.top +
      pxValue(style.marginTop) +
      borderBoxHeight +
      pxValue(style.marginBottom);
  const affected = intrudedLineCount(
    lines,
    content,
    paragraphStyle,
    floatSide,
    inlineSize,
    floatBottom,
    0,
  );

  return { kind: "first-letter", inlineSize, lines: affected, style: firstLetterStyle(style) };
}

const LEADING_TRIVIA = /^[\t\n\f\r ]*$/;
const UNSAFE_FLOAT_CONTENT = [
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "canvas",
  "input",
  "button",
  "select",
  "textarea",
  "script",
  "style",
].join(",");

function borderBoxSize(style, axis) {
  const size = parseFloat(axis === "inline" ? style.width : style.height);
  if (!Number.isFinite(size)) return null;
  if (style.boxSizing === "border-box") return Math.max(0, size);
  const extras =
    axis === "inline"
      ? pxValue(style.paddingLeft) +
        pxValue(style.paddingRight) +
        pxValue(style.borderLeftWidth) +
        pxValue(style.borderRightWidth)
      : pxValue(style.paddingTop) +
        pxValue(style.paddingBottom) +
        pxValue(style.borderTopWidth) +
        pxValue(style.borderBottomWidth);
  return Math.max(0, size + extras);
}

function unsafeFloatSubtree(source) {
  const unsafe = source.matches(UNSAFE_FLOAT_CONTENT)
    ? source
    : source.querySelector(UNSAFE_FLOAT_CONTENT);
  if (unsafe !== null) return `<${unsafe.tagName.toLowerCase()}> in floated element`;
  for (const el of [source, ...source.querySelectorAll("*")]) {
    if (el.shadowRoot !== null) return "shadow root in floated element";
  }
  return null;
}

function elementFloatGeometry(p, source, paragraphStyle, style, floatSide, verify) {
  const borderInline = borderBoxSize(style, "inline");
  const borderBlock = borderBoxSize(style, "block");
  if (borderInline === null || borderBlock === null) return null;
  const inlineSize =
    borderInline + pxValue(style.marginLeft) + pxValue(style.marginRight);
  const blockSize =
    borderBlock + pxValue(style.marginTop) + pxValue(style.marginBottom);
  if (inlineSize <= 0 || blockSize <= 0) return null;

  const content = paragraphContentBox(p, paragraphStyle);
  const tail = p.ownerDocument.createRange();
  tail.selectNodeContents(p);
  tail.setStartAfter(source);
  const lines = visualLines([...tail.getClientRects()], content.lineHeight);
  const floatBottom = content.top + blockSize;
  return {
    inlineSize,
    lines: intrudedLineCount(
      lines,
      content,
      paragraphStyle,
      floatSide,
      inlineSize,
      floatBottom,
      !p.hasAttribute("data-justif") ? 1 : verify ? 2 : 0,
    ),
  };
}

function leadingElementFloatOf(p, paragraphStyle, fragmentCount) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return null;
  const leadingTrivia = [];
  let source = null;
  for (let child = p.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === Node.COMMENT_NODE) {
      leadingTrivia.push(child);
      continue;
    }
    if (child.nodeType === Node.TEXT_NODE && LEADING_TRIVIA.test(child.nodeValue ?? "")) {
      leadingTrivia.push(child);
      continue;
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child;
      if (view.getComputedStyle(el).float !== "none") source = el;
    }
    break;
  }

  if (source === null) return null;

  const outsideFloats = [];
  for (const el of p.querySelectorAll("*")) {
    if (el === source || source.contains(el)) continue;
    if (view.getComputedStyle(el).float !== "none") outsideFloats.push(el);
  }
  if (outsideFloats.length > 0) return "multiple floated elements";
  if (fragmentCount > 1) return "fragmented paragraph with leading floated element";

  const unsafe = unsafeFloatSubtree(source);
  if (unsafe !== null) return `unsafe ${unsafe}`;
  const style = view.getComputedStyle(source);
  if (style.clear !== "none") return `clear: ${style.clear} on leading floated element`;
  const shapeOutside = style.getPropertyValue("shape-outside") || "none";
  if (shapeOutside !== "none") return "shape-outside on leading floated element";
  const direction = paragraphStyle.direction === "rtl" ? "rtl" : "ltr";
  const side = physicalFloatSide(style.float, direction);
  if (side === null) return `unsupported element float: ${style.float}`;
  const geometry = elementFloatGeometry(p, source, paragraphStyle, style, side, false);
  if (geometry === null) return "could not measure leading floated element";
  return { kind: "element", source, leadingTrivia, ...geometry };
}

/**
 * Per-`justify()` scan state, threaded through readParagraph.
 *
 * It caches "can a `::first-letter` rule reach this root at all?", and the
 * scoping is deliberate: a page is free to append a stylesheet between two
 * justify() calls (lazy component CSS, a print/theme swap), and a cache that
 * outlived the call — keyed on the document, say — would answer every later
 * scan from a walk taken before that rule existed and silently flatten the
 * drop cap. One batch is the longest window in which the answer cannot have
 * changed under us, because nothing yields to page script inside it.
 */
/**
 * Rules one paragraph's saved inspection can afford to have examined. The
 * per-paragraph work this replaces measures ~8µs, and materializing a CSSRule
 * to read its selector ~0.3µs, so stylesheets holding more than a few dozen
 * rules per paragraph cannot repay the walk — a short article behind a large
 * generated stylesheet would pay more than it saves. Counting a sheet's rules
 * is free (only INDEXING the list materializes the wrappers), so the count
 * decides whether to walk at all.
 */
const RULES_PER_PARAGRAPH = 24;

/**
 * @typedef {object} ScanBatch
 * @property {Map<Document | ShadowRoot, boolean>} firstLetterRoots
 *   Roots already walked, with their answer. endScanBatch drops these so no
 *   Document or ShadowRoot outlives the scan that needed it.
 * @property {number} ruleBudget
 *   Rules this batch may examine before the walk stops paying for itself.
 */

/** Open a scan batch. Pair with endScanBatch in a finally. */
function beginScanBatch(paragraphCount) {
  return {
    firstLetterRoots: new Map(),
    ruleBudget: paragraphCount * RULES_PER_PARAGRAPH,
  };
}

/** Close a scan batch, releasing its DOM references. */
function endScanBatch(batch) {
  batch.firstLetterRoots.clear();
}

/** Nesting bound for grouping rules. @media/@supports/@layer/@container and
 * CSS nesting can legitimately stack a few levels; a document that stacks
 * more is reported as "may have a rule" rather than walked forever. */
const MAX_RULE_DEPTH = 12;

function rulesMentionFirstLetter(rules, depth) {
  // Absence is what has to be PROVEN here (see mayHaveFirstLetterRule), and a
  // truncated walk proves nothing.
  if (depth > MAX_RULE_DEPTH) return true;
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (rule === undefined) continue;
    // Both spellings reach the same pseudo-element: CSS keeps the legacy
    // one-colon `:first-letter` valid alongside `::first-letter`. A substring
    // test covers both, and over-matching (a `.first-letter` class) costs
    // only the inspection we would otherwise have done anyway.
    if (rule.selectorText !== undefined && rule.selectorText.includes("first-letter")) {
      return true;
    }
    // @import exposes its target as a whole sheet, which may itself be
    // cross-origin and throw where sheetMentionsFirstLetter reads it.
    const imported = rule.styleSheet;
    if (imported != null && sheetMentionsFirstLetter(imported, depth + 1)) return true;
    // Grouping rules and nested style rules (`p { &::first-letter {} }`)
    // both hang their children off cssRules.
    const nested = rule.cssRules;
    if (nested != null && rulesMentionFirstLetter(nested, depth + 1)) return true;
  }
  return false;
}

function sheetMentionsFirstLetter(sheet, depth) {
  let rules;
  try {
    rules = sheet.cssRules;
  } catch {
    // A cross-origin sheet (and anything else the engine guards) throws on
    // cssRules. Its selectors are unknowable, so it counts as a sheet that
    // may carry the rule.
    return true;
  }
  return rulesMentionFirstLetter(rules, depth);
}

function rootMentionsFirstLetter(root) {
  try {
    const sheets = root.styleSheets;
    for (let i = 0; i < sheets.length; i += 1) {
      const sheet = sheets[i];
      if (sheet !== undefined && sheetMentionsFirstLetter(sheet, 0)) return true;
    }
    // Constructed sheets never appear in styleSheets, and a shadow root's
    // adopted list is entirely its own.
    const adopted = root.adoptedStyleSheets;
    if (adopted !== undefined) {
      for (let i = 0; i < adopted.length; i += 1) {
        const sheet = adopted[i];
        if (sheet !== undefined && sheetMentionsFirstLetter(sheet, 0)) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Rules across a root's sheets, or null when one cannot be read — which
 * settles the question conservatively on its own. Reading a list's length
 * never materializes its rules, so this is free at any stylesheet size.
 * Nested and imported rules go uncounted; the budget guards against one
 * large flat sheet, which is the shape a generated stylesheet has.
 */
function countRules(root) {
  let total = 0;
  try {
    const sheets = root.styleSheets;
    for (let i = 0; i < sheets.length; i += 1) {
      total += sheets[i].cssRules.length;
    }
    const adopted = root.adoptedStyleSheets;
    if (adopted !== undefined) {
      for (let i = 0; i < adopted.length; i += 1) {
        total += adopted[i].cssRules.length;
      }
    }
  } catch {
    return null;
  }
  return total;
}

function rootMayHaveFirstLetterRule(batch, root) {
  const cached = batch.firstLetterRoots.get(root);
  if (cached !== undefined) return cached;
  const rules = countRules(root);
  // Over budget answers the same "assume the rule may exist" an unreadable
  // sheet does: the paragraphs then take the inspection they always took, and
  // the batch is no worse off than never having asked.
  const answer = rules === null || rules > batch.ruleBudget || rootMentionsFirstLetter(root);
  batch.firstLetterRoots.set(root, answer);
  return answer;
}

/**
 * Can a `::first-letter` rule apply to this paragraph at all?
 *
 * Every answer is biased toward "yes": a wrong "yes" only costs the pseudo
 * inspection that follows, while a wrong "no" would model a drop cap as
 * ordinary text and mis-render the paragraph with no way to notice.
 */
function mayHaveFirstLetterRule(p, batch) {
  // No batch means no place to keep the answer for the rest of the scan, and
  // the walk must never run per paragraph.
  if (batch === undefined) return true;
  // A slotted paragraph renders inside a shadow tree whose sheets are not in
  // its own root, where `::slotted(p)::first-letter` would style it. (A
  // closed root hides the slot assignment as well as its sheets.)
  if (p.assignedSlot !== null) return true;
  const doc = p.ownerDocument;
  const root = p.getRootNode();
  if (root === doc) return rootMayHaveFirstLetterRule(batch, doc);
  // Realm-correct: paragraphs handed to justify() can belong to an iframe
  // document, whose ShadowRoot is not this realm's.
  const shadowRoot = doc.defaultView?.ShadowRoot;
  if (shadowRoot === undefined || !(root instanceof shadowRoot)) return true;
  return (
    rootMayHaveFirstLetterRule(batch, root) ||
    // The host document reaches into the shadow tree with
    // `::part(x)::first-letter`.
    rootMayHaveFirstLetterRule(batch, doc)
  );
}

function floatDetailsOf(p, text, paragraphStyle, fragmentCount, batch) {
  // With no such rule in reach the pseudo-element cannot be generated, so it
  // is neither a float nor a layout hazard — exactly the `null` below.
  if (!mayHaveFirstLetterRule(p, batch)) return null;
  const view = p.ownerDocument.defaultView;
  if (view === null) return null;
  let style;
  try {
    style = view.getComputedStyle(p, "::first-letter");
  } catch {
    return "could not inspect ::first-letter style";
  }
  // This cheap pseudo-style read makes the ordinary path stop here: only
  // actual drop caps pay for Range geometry. A metric-changing inline
  // first letter is still unsafe because the normal run model cannot see
  // its pseudo-only font/box, so leave that paragraph native too.
  if (style.float === "none") {
    return nonFloatedFirstLetterChangesLayout(
      p,
      paragraphStyle ?? view.getComputedStyle(p),
      style,
      text,
    )
      ? "layout-changing non-floated ::first-letter"
      : null;
  }
  const cs = paragraphStyle ?? view.getComputedStyle(p);
  let liveFragmentCount = fragmentCount;
  if (liveFragmentCount === undefined) {
    const fragments = fragmentBoxesOf(p, cs);
    if (!fragments.ok) return fragments.reason;
    liveFragmentCount = fragments.rects.length;
  }
  if (liveFragmentCount > 1) {
    return "fragmented paragraph with floated ::first-letter";
  }
  const direction = cs.direction === "rtl" ? "rtl" : "ltr";
  const floatSide = physicalFloatSide(style.float, direction);
  if (floatSide === null) return `unsupported ::first-letter float: ${style.float}`;
  const span = firstLetterRange(text);
  if (span === null) return "could not locate floated ::first-letter text";
  const intrusion = floatedFirstLetter(
    p,
    cs,
    style,
    floatSide,
    text,
    span,
  );
  return intrusion === null ? "could not measure floated ::first-letter" : { intrusion, span };
}

/** Re-read a live paragraph's supported float geometry. Exported for
 * font-driven remeasurement after the original DOM has been enhanced. */
function floatIntrusionOf(p, text = p.textContent ?? "", previous) {
  if (previous?.kind === "element") {
    const view = p.ownerDocument.defaultView;
    if (view === null) return null;
    const fragments = fragmentBoxesOf(p);
    if (!fragments.ok) return null;
    const next = leadingElementFloatOf(p, view.getComputedStyle(p), fragments.rects.length);
    return typeof next === "object" ? next : null;
  }
  const details = floatDetailsOf(p, text);
  return typeof details === "object" && details !== null ? details.intrusion : null;
}

/** Re-measure a live clone of a supported leading floated element without
 * inspecting or walking its opaque subtree. */
function renderedElementFloatIntrusionOf(p, source, previous, verify) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return null;
  const paragraphStyle = view.getComputedStyle(p);
  const style = view.getComputedStyle(source);
  const direction = paragraphStyle.direction === "rtl" ? "rtl" : "ltr";
  const side = physicalFloatSide(style.float, direction);
  if (side === null) return null;
  const geometry = elementFloatGeometry(
    p,
    source,
    paragraphStyle,
    style,
    side,
    verify,
  );
  return geometry === null ? null : { ...previous, ...geometry };
}

/** Live inline size of either the real enhanced float or a native
 * ::first-letter. The overlap count remains the scan-time value: enhanced
 * nowrap fragments are not reliable evidence for native float geometry. */
function floatInlineSizeOf(p) {
  const rendered = p.querySelector(":scope .justif-float-source");
  if (rendered !== null) {
    const rect = rendered.getBoundingClientRect();
    const style = rendered.ownerDocument.defaultView?.getComputedStyle(rendered);
    if (style === undefined) return rect.width > 0 ? rect.width : null;
    const size = rect.width + pxValue(style.marginLeft) + pxValue(style.marginRight);
    return size > 0 ? size : null;
  }
  return floatIntrusionOf(p)?.inlineSize ?? null;
}

//#endregion

//#region dom/read

/**
 * Reading a paragraph out of the DOM: what its text is, how it is styled, and
 * whether justif can set it at all.
 *
 * The output is a flat list of styled runs plus the paragraph's measure —
 * everything the line model needs, and nothing that refers back to the nodes
 * it came from, so the layout can be computed without touching the DOM again.
 * Getting there means resolving inline structure into runs, folding padding,
 * borders and painted overflow into the widths they actually occupy, and
 * finding the forced breaks.
 *
 * Not everything inline is text. An inline-level box the engine lays out as
 * one object — a rendered formula, an inline-block chip — is read as an
 * ATOMIC BOX instead: its measured advance, the element to clone, and the
 * styling to pin on that clone. The walk stops at it, which is the point:
 * what is inside an object is the object's business.
 *
 * The other half of the job is saying no. Justif's contract is "enhance or
 * leave native", so anything the model cannot represent faithfully has to be
 * recognized HERE and reported as a reason rather than approximated: a
 * writing mode it does not implement, preserved whitespace, a bidi override,
 * a text-transform whose result it cannot measure. A wrong yes is a visibly
 * broken paragraph; a no is the browser's own rendering, which is what the
 * page had anyway.
 *
 * Float intrusion is read by ./float-geometry.js and arrives through it.
 */

/**
 * A font actually used by text inside an opaque atomic object. The object
 * remains opaque to line breaking; this is only enough information to await
 * the faces whose arrival can change its measured advance.
 *
 * @typedef {object} AtomicFontSample
 * @property {string} font
 * @property {string} text
 */

/**
 * An inline-level object the model places whole and never looks inside: a
 * rendered equation, an inline-block chip, an out-of-flow subtree that
 * carries no advance at all. Everything the layout needs about it is its
 * measured advance; everything the writer needs is the element to clone and
 * the styling to pin on that clone.
 *
 * @typedef {object} AtomicBox
 * @property {Element} source
 *   The author's own element, deep-cloned into the line that holds it.
 * @property {number} widthPx
 *   Margin-box advance, measured in the author's own layout.
 * @property {boolean} inFlow
 *   Whether this object's rendered advance is measurable and must be kept
 *   current. Out-of-flow accessibility subtrees deliberately stay at zero.
 * @property {readonly AtomicFontSample[]} fonts
 *   Text-bearing fonts used inside the opaque subtree at scan time.
 * @property {Element | null} rendered
 *   The clone installed by the latest successful patch. The source remains
 *   the active element while a managed one-line paragraph stays native.
 * @property {readonly (readonly [ property: string, value: string ])[]} style
 *   Inherited declarations pinned on the clone so the enhancement's own
 *   segment styling cannot resize a box whose width is already modeled.
 *   Measured: a segment's letterfit letter-spacing widens a KaTeX formula by
 *   ~1.8px per equation in all three engines, and the nowrap a segment
 *   carries widens a wrappable inline-block by a quarter of its width.
 */

/**
 * Whether this element's own box is scaled or rotated, so the rect it reports
 * is not the advance it takes on the line.
 *
 * Three properties, because the individual `scale` and `rotate` do NOT appear
 * in computed `transform` and either one alone resizes the rect. `translate` is
 * deliberately absent: it moves the box without resizing it, so the width read
 * is still the advance.
 */
function boxTransformed(style) {
  const scale = style.getPropertyValue("scale");
  const rotate = style.getPropertyValue("rotate");
  return (
    style.transform !== "none" ||
    (scale !== "" && scale !== "none") ||
    (rotate !== "" && rotate !== "none")
  );
}

/** The element whose geometry currently represents this object. */
function activeAtomicElement(box) {
  if (box.source.isConnected) return box.source;
  return box.rendered?.isConnected === true ? box.rendered : null;
}

/** Margin-box advance of an in-flow atomic object in its current rendering.
 * Null means the number this reads is not the object's advance — the paragraph
 * is layout-skipped, no live rendering exists, or a transform has appeared. */
function atomicAdvance(box) {
  if (!box.inFlow) return 0;
  const el = activeAtomicElement(box);
  if (el === null) return null;
  const view = el.ownerDocument.defaultView;
  if (view === null) return null;
  const rect = el.getBoundingClientRect();
  // content-visibility can make a connected descendant report a zero rect.
  // Never replace a real modeled object with that placeholder measurement.
  if (box.widthPx > 0 && rect.width === 0 && rect.height === 0) return null;
  const style = view.getComputedStyle(el);
  // A scaled or rotated box is why readAtomicBox rejects such an object
  // outright: the rect is not the advance. One that appears AFTER the scan —
  // a chip that scales on hover, a keyframed badge — must not be measured
  // either, so the object keeps the width it was modeled at.
  if (boxTransformed(style)) return null;
  const margins =
    (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
  return Math.max(0, rect.width + margins);
}

/** Whether this object's live rendering disagrees with its modeled advance.
 * Reads only: a caller measuring a batch must not change the model it is about
 * to compare the batch against, and one that answers "yes" and then cannot act
 * on it (out of settling budget, no longer ours) has to leave the discrepancy
 * detectable for the pass that can. */
function atomicWidthStale(box) {
  const width = atomicAdvance(box);
  return width !== null && Math.abs(width - box.widthPx) > ATOMIC_WIDTH_EPSILON_PX;
}

/** Refresh one object's modeled advance from its live rendering. */
function refreshAtomicBox(box) {
  const width = atomicAdvance(box);
  if (width === null || Math.abs(width - box.widthPx) <= ATOMIC_WIDTH_EPSILON_PX) return false;
  box.widthPx = width;
  return true;
}

/** Below this an object's advance has not moved: engine sub-pixel noise, not a
 * resized object. */
const ATOMIC_WIDTH_EPSILON_PX = 0.01;

/** Refresh every atomic object in a paragraph scan. */
function refreshAtomicWidths(scan) {
  let changed = false;
  for (const run of scan.runs) {
    if (run.atomic !== undefined && refreshAtomicBox(run.atomic)) changed = true;
  }
  return changed;
}

/** Drop references to generated clones when author DOM is restored. */
function clearAtomicRendered(scan) {
  for (const run of scan.runs) {
    if (run.atomic !== undefined) run.atomic.rendered = null;
  }
}

/**
 * One resolved styling run; adjacent sibling text nodes may be coalesced.
 *
 * @typedef {object} StyledRun
 * @property {string} text
 * @property {number} spec
 *   Index into ParagraphScan.specs.
 * @property {readonly Element[]} ancestors
 *   Inline ancestor chain within the paragraph, outermost → innermost.
 * @property {number} [boxStartProtrusionPx]
 *   Px of painted-box protrusion carried by this run's first/last box.
 * @property {number} [boxEndProtrusionPx]
 * @property {Element} [boxStartProtrusionOwner]
 *   Source inline whose clone must receive the protrusion/safety margin so
 *   its paint moves into the margin without pinching its decoration.
 * @property {Element} [boxEndProtrusionOwner]
 * @property {number} [padStartPx]
 *   Inline padding+border px opening before this run / closing after it
 *   (this run holds the first/last content of one or more padded inline
 *   elements). Real layout width the item model folds into the adjacent
 *   box — see RunText.
 * @property {number} [padEndPx]
 * @property {Element} [padEndOwner]
 *   Outermost inline whose clone owns the closing padding/border edge.
 * @property {GeneratedText[]} [generatedStart]
 *   Generated advances, measured with their own font when metrics rebuild.
 * @property {GeneratedText[]} [generatedEnd]
 * @property {InlineEdge} [startEdge]
 *   Resolved boundaries shared by the breaker and corrective measurement.
 * @property {InlineEdge} [endEdge]
 * @property {Element} [endEdgeOwner]
 * @property {number} [atomicKey]
 *   Innermost `white-space: nowrap` inline element containing this run
 *   (one id per element instance): no break opportunity inside.
 * @property {object} [flowExclusion]
 *   UTF-16 range rendered by the paragraph's floated `::first-letter`
 *   box rather than by normal inline flow.
 * @property {number} flowExclusion.start
 * @property {number} flowExclusion.end
 * @property {readonly (readonly [ property: string, value: string ])[]} [floatInnerStyle]
 *   Inherited visual style that differs from the paragraph and must be
 *   restored on this fragment inside the reconstructed first-letter box.
 * @property {AtomicBox} [atomic]
 *   This run IS an atomic object rather than text (`text` is empty).
 */

/**
 * A visible forced line break in source order. `afterRun` partitions the
 * scanned text without putting a non-optional break into the core item
 * stream; `ancestors` lets the writer restore the real <br> at its exact
 * inline nesting depth.
 *
 * @typedef {object} HardBreak
 * @property {Element} source
 * @property {readonly Element[]} ancestors
 * @property {number} afterRun
 */

/**
 * @typedef {object} ParagraphScan
 * @property {StyledRun[]} runs
 * @property {HardBreak[]} hardBreaks
 * @property {ReadonlyMap<Element, readonly [ GeneratedText | null, GeneratedText | null ]>} generated
 *   Scan-time pseudo state for each reconstructable inline element.
 * @property {FontSpec[]} specs
 * @property {number} baseSpec
 *   Spec index of the paragraph element itself.
 * @property {number} contentWidth
 * @property {number} textIndent
 * @property {number | null} textIndentPct
 *   Raw fraction when text-indent is a percentage (re-resolved against
 *   the live width on every re-layout), else null.
 * @property {number | null} lineHeightPx
 *   Computed line-height in px, or null when "normal" (font-dependent).
 * @property {boolean} pinIntrinsicSize
 *   The paragraph opts into placeholder-size maintenance: styled with
 *   content-visibility: auto, OR carrying an explicit contain-intrinsic
 *   size (inert without containment — a standing signal for pages that
 *   apply containment only transiently, e.g. while resizing).
 * @property {boolean} justifyAll
 *   The author explicitly requests justification of the final line.
 *   `text-align-last: justify` is the interoperable form; engines that
 *   preserve `text-align: justify-all` in computed style are recognized
 *   directly too.
 * @property {"ltr" | "rtl"} direction
 *   Paragraph direction. "rtl" only for PURE-RTL paragraphs (Hebrew/
 *   Arabic with no strong-LTR content — see textSupported); anything
 *   mixed bails to native rendering before a scan exists.
 * @property {FloatIntrusion | null} floatIntrusion
 *   A floated `::first-letter` (drop cap), measured in its native layout.
 * @property {boolean} authorHasNbsp
 *   Whether any author text, including an opaque floated subtree, contains
 *   a no-break space that clipboard cleanup must preserve.
 */

/**
 * Identity of the author styling a scan depends on, as one comparable string: a
 * paragraph whose key still matches would read back the same, so the enhancement
 * it already has — including a decision to leave it native — is still the right
 * answer. Both halves of the scan are therefore represented: what it MEASURES
 * with, and what it DECIDES on.
 *
 * Only what the scan reads, and only from the paragraph itself. Every inherited
 * property here reaches it from a rule anywhere above, so a `:root` or `body`
 * change lands in this key too; a run's own styling does not, since `p code {
 * font-size: ... }` changes no computed value on the paragraph and catching it
 * would mean walking every inline descendant on every check.
 *
 * `text-align`, `text-align-last` and `hanging-punctuation` are deliberately
 * absent: the enhancement overwrites them with inline declarations of its own, so
 * what they compute to afterwards is justif's answer rather than the author's
 * question. `text-indent` is the caller's to append, for the same reason — a
 * natively-hung one-line paragraph carries justif's.
 */
function paragraphStyleKey(style) {
  const spec = fontSpecOf(style);
  return [
    // The MEASUREMENT key: fonts, spacing, variants, features. Two of its own
    // fields sit outside it, measuring identically but scanning differently, so
    // both are named here.
    spec.key,
    spec.hyphens,
    spec.direction,
    // Grounds for keeping a paragraph native, and so for reconsidering one.
    style.display,
    style.whiteSpace,
    style.textTransform,
    style.writingMode,
    style.lineHeight,
    style.minWidth,
    style.contain,
  ].join(" ");
}

/**
 * Content the walker cannot lay out; the paragraph keeps native rendering.
 *
 * Replaced elements are here for a reason atomic boxes do not fix: their
 * intrinsic size can resolve LATER. Measured, an `<img>` with no declared
 * dimensions is 0px wide before its bytes arrive and 40px after, in all three
 * engines — a scan-time advance that a later load invalidates. `<math>` is
 * absent because a rendered formula IS measurable at scan time; it becomes an
 * atomic box below.
 */
const REJECT_TAGS = new Set([
  "WBR",
  "IMG",
  "PICTURE",
  "VIDEO",
  "AUDIO",
  "CANVAS",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "INPUT",
  "BUTTON",
  "SELECT",
  "TEXTAREA",
  "TABLE",
  "HR",
  "SVG",
]);

/**
 * Computed `display` values that make an element an inline-level ATOMIC box:
 * one line-layout object, never split across lines, whose inside the model
 * has no business modeling. KaTeX's `.base` spans are `inline-block`; the
 * two-value serializations are listed because engines differ on which form
 * they report.
 *
 * `<math>` is deliberately NOT recognized here but by tag below: measured,
 * Chromium computes `display: math` for it while Firefox and WebKit report
 * plain `inline`, though all three lay it out as one atomic object.
 */
const ATOMIC_DISPLAYS = new Set([
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline-table",
  "inline flow-root",
  "inline math",
  "math",
]);

/**
 * Descendants an atomic box may not contain, because the writer renders one
 * by CLONING it: a canvas loses its bitmap, a media element its playback
 * state, a form control its value, an iframe its whole document. Rejecting
 * the box keeps the paragraph native, which is what these elements got
 * before atomic boxes existed (they are in REJECT_TAGS for the same reason).
 */
const UNCLONEABLE =
  "canvas,iframe,video,audio,object,embed,input,button,select,textarea,slot," +
  '[contenteditable=""],[contenteditable="true"]';

/**
 * Inherited properties pinned onto an atomic box's clone. Each is a
 * declaration the enhancement itself writes on the segments it emits, and so
 * one that would otherwise reach INSIDE an object whose advance is already
 * modeled: the letterfit and expansion a line carries, the word-spacing its
 * glue resolved to, the nowrap that makes a line one unbreakable fragment,
 * the kerning suppression a CJK segment declares, and the alignment justif
 * substitutes for the author's.
 */
const ATOMIC_PINNED_PROPERTIES = [
  "white-space",
  "letter-spacing",
  "word-spacing",
  "font-stretch",
  "font-kerning",
  "text-align",
];

/**
 * Scripts still out of scope: Southeast Asian scripts whose line breaks
 * need dictionary word segmentation (Thai, Lao). CJK (Han, kana, Hangul,
 * fullwidth forms) is supported — buildItems segments it into per-cluster
 * boxes with kinsoku-aware inter-character break opportunities — and
 * pure-RTL Hebrew/Arabic paragraphs are governed by the direction rules
 * below.
 */
const UNSUPPORTED_SCRIPTS = /[\u0E00-\u0EFF]/;

/**
 * Explicit bidi controls (ALM, LRM/RLM, embeddings, overrides, isolates):
 * they reorder rendering in ways the linear one-run-after-another line
 * model cannot see, whatever the paragraph direction. Always bail.
 */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

/**
 * Strong-RTL characters: every BMP RTL block (Hebrew … Arabic Extended-A,
 * both presentation-forms blocks) plus the supplementary RTL planes
 * (historic scripts, Adlam, Arabic Mathematical symbols). An LTR paragraph
 * containing any of these is mixed-bidi → native rendering. (Before RTL
 * support this bail was implicit — RTL blocks sat inside
 * UNSUPPORTED_SCRIPTS — it is now explicit and covers the presentation
 * forms the old range missed.)
 */
const STRONG_RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/**
 * A letter outside the two supported RTL scripts (Latin, Greek, Cyrillic,
 * CJK, …). Inside a `direction: rtl` paragraph any such letter is a
 * strong-LTR (or otherwise unsupported) run: the browser would visually
 * reorder it against the RTL flow, breaking the linear line model. Marks
 * (niqqud, harakat) are \p{M}, not \p{L}, so pointed text passes.
 */
const NON_RTL_LETTER = /(?![\p{Script=Hebrew}\p{Script=Arabic}])\p{L}/u;

/** At least one actual RTL letter — a `dir="rtl"` paragraph of only
 * neutrals/digits has no anchor for its direction; leave it native. */
const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;

/** WebKit renders these as forced breaks even inside white-space: nowrap,
 * which can split a segment after line breaking has already completed. */
const FORCED_LINE_SEPARATORS = /[\u2028\u2029]/;

/**
 * FORM FEED (U+000C) and LINE TABULATION (U+000B), which no two engines
 * render alike. Measured between two letters at 16px monospace, where one
 * cell is 9.6px and "ab" is 19.20px (U+000B matches U+000C everywhere):
 *
 * - Chromium paints a ~5.3px glyph and offers NO break there (24.53px, and
 *   one line in a 1px measure);
 * - Firefox drops the character entirely but DOES break there (19.27px,
 *   over two lines);
 * - WebKit gives it a full space's advance and no break (28.81px, one
 *   line), and does not collapse it against an adjacent space: a space plus
 *   a form feed measures two full cells.
 *
 * No single item model can be right in all three, so a paragraph containing
 * one stays native. CSS Text 3 does not list either character as white
 * space, which is why the engines were free to diverge here.
 */
const DIVERGENT_CONTROLS = /[\u000B\u000C]/;

/**
 * Pure text-level support decision for a paragraph of the given computed
 * direction (exported for unit tests). RTL scope is deliberately narrow:
 * pure-RTL paragraphs only — Hebrew/Arabic letters, digits and neutral
 * punctuation, no strong-LTR content, no explicit bidi controls. Digits
 * (European and Arabic-Indic) ARE allowed: bidi reordering of a number
 * token is internal to the token (its advance is order-independent) and a
 * line's logically-first/last tokens stay at the visual line edges, so the
 * measured wrap guarantee holds — verified by the RTL line-flush e2e tests
 * across all three engines.
 */
function textSupported(text, direction) {
  if (BIDI_CONTROLS.test(text)) return false;
  if (FORCED_LINE_SEPARATORS.test(text)) return false;
  if (DIVERGENT_CONTROLS.test(text)) return false;
  if (UNSUPPORTED_SCRIPTS.test(text)) return false;
  if (direction === "rtl") {
    if (NON_RTL_LETTER.test(text)) return false;
    if (!RTL_LETTER.test(text)) return false;
  } else if (STRONG_RTL.test(text)) {
    return false;
  }
  return true;
}

/** Inline box extras the model still can't place: margins add layout width
 * OUTSIDE the border box, where neither the box widths nor the rendered
 * clones would carry them. Padding and borders ARE modeled (folded into the
 * element's first/last box). */
const MARGIN_PROPS = ["marginLeft", "marginRight"];

/** CSSOM serializations of a fully transparent computed color. */
function transparentColor(color) {
  const value = color.trim().toLowerCase();
  if (value === "transparent") return true;
  // Legacy computed-color form: rgba(r, g, b, 0).
  if (/^rgba\([^)]*,\s*0(?:\.0*)?%?\s*\)$/.test(value)) return true;
  // Modern color functions (rgb(), hsl(), color(), …): ... / 0.
  return /\/\s*0(?:\.0*)?%?\s*\)$/.test(value);
}

/**
 * @typedef {object} PaintedEdges
 * @property {boolean} start
 * @property {boolean} end
 */

/** Split a computed CSS list/token stream without cutting inside colors. */
function splitCss(value, commas) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (commas ? ch === "," : /\s/.test(ch))) {
      const token = value.slice(start, i).trim();
      if (token.length > 0) out.push(token);
      start = i + 1;
    }
  }
  const tail = value.slice(start).trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

/** Visible OUTSET shadows that actually reach past a horizontal side.
 * Inset shadows, transparent hover-ring reservations, and vertical-only
 * zero-blur shadows (the common `0 1px 0` underline idiom) are not halos. */
function shadowPaintedEdges(value, direction) {
  let left = false;
  let right = false;
  if (value === "none") return { start: false, end: false };
  for (const shadow of splitCss(value, true)) {
    const tokens = splitCss(shadow, false);
    if (tokens.some((token) => token.toLowerCase() === "inset")) continue;
    const color = tokens.find(
      (token) => token === "transparent" || /^[a-z-]+\(/i.test(token),
    );
    if (color !== undefined && transparentColor(color)) continue;
    const lengths = tokens
      .filter((token) => /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?:px)?$/i.test(token))
      .map((token) => parseFloat(token));
    if (lengths.length < 2) continue;
    const offsetX = lengths[0];
    const blur = Math.max(0, lengths[2] ?? 0);
    const spread = lengths[3] ?? 0;
    // Preserve negative net reach: a sufficiently negative spread can
    // retract even an offset shadow fully inside the border box. Flooring
    // here would let the offset alone manufacture a painted side.
    const reach = blur + spread;
    if (offsetX - reach < 0) left = true;
    if (offsetX + reach > 0) right = true;
  }
  return direction === "rtl" ? { start: right, end: left } : { start: left, end: right };
}

function paintedInlineEdges(style, direction) {
  // Backgrounds are box-shaped on both sides. A background clipped to text
  // is still glyph-shaped and keeps ordinary character protrusion.
  const clips = style.backgroundClip.split(",").map((clip) => clip.trim());
  const clippedToText = clips.length > 0 && clips.every((clip) => clip === "text");
  const background =
    !clippedToText &&
    (style.backgroundImage !== "none" || !transparentColor(style.backgroundColor));
  if (background) return { start: true, end: true };
  return shadowPaintedEdges(style.boxShadow, direction);
}

/** Why this `<br>` cannot be modeled as a hard break, or null when it can. */
function hardBreakBailReason(elStyle) {
  if (elStyle.clear !== "none") return `<br> with clear: ${elStyle.clear}`;
  if (
    elStyle.display !== "inline" ||
    elStyle.float !== "none" ||
    (elStyle.position !== "static" && elStyle.position !== "relative")
  ) {
    return "non-inline-flow <br> (display/float/position)";
  }
  return null;
}

/**
 * Padding + border on an inline element's line-start and line-end sides.
 * These ARE modeled — folded into the element's first/last box, which is how
 * `box-decoration-break: slice` (the initial value) fragments.
 */
function inlineInsets(elStyle, direction) {
  const rtl = direction === "rtl";
  return {
    start:
      (parseFloat(rtl ? elStyle.paddingRight : elStyle.paddingLeft) || 0) +
      (parseFloat(rtl ? elStyle.borderRightWidth : elStyle.borderLeftWidth) || 0),
    end:
      (parseFloat(rtl ? elStyle.paddingLeft : elStyle.paddingRight) || 0) +
      (parseFloat(rtl ? elStyle.borderLeftWidth : elStyle.borderRightWidth) || 0),
  };
}

/**
 * `text-transform` values the measurer can reproduce, on the paragraph or on
 * anything inside it. The mapping is never justif's to compute: a DOM probe
 * carrying the property renders exactly what the run will, so source text in
 * gives transformed width out — length-changing mappings (`ß`→`SS`) and
 * locale-sensitive casing (Turkish dotless i) come out right without the item
 * model ever holding anything but source text.
 *
 * `capitalize` is the one value whose rendering depends on POSITION rather
 * than on the character. Engines capitalize the first letter of each word and
 * honor text before the element — measured across chromium/firefox/webkit,
 * `un<span>friendly</span>` renders `unfriendly`, the fragment untouched —
 * whereas justif measures words and hyphenation fragments in isolation, where
 * a probe would capitalize a fragment the page does not. Supporting it needs
 * a word-initial flag threaded to every measurement, not a property on a
 * probe.
 *
 * `full-width` and `full-size-kana` are excluded for a smaller reason: they
 * substitute glyphs whose protrusion the table would still be answering for
 * the ASCII source characters.
 *
 * `lowercase` carries one measured, accepted defect: Greek capital sigma is
 * context-sensitive (Σ lowercases to ς word-finally, σ elsewhere), and
 * engines scope that decision to the inline box — a per-line span ending in
 * Σ renders ς where the native page showed σ (`<span>ΟΣ</span><span>Ο</span>`
 * lowercases to "οςο" in Chromium and WebKit). A justified Greek paragraph
 * under `lowercase` can therefore show a final-form sigma at a line break
 * mid-word. Guarding it would mean detecting capital sigma before every
 * split point for a shape (all-caps Greek under lowercase) real pages
 * essentially never have; the mismatch is accepted rather than paid for.
 */
function supportedTextTransform(value) {
  return value === "none" || value === "uppercase" || value === "lowercase";
}

/** The fonts whose glyphs give an opaque object's contents their width.
 * Computed while the author subtree is live: after enhancement it is detached,
 * and the clone is deliberately not walked by the line model. */
function atomicFontSamples(el) {
  const view = el.ownerDocument.defaultView;
  if (view === null) return [];
  const textByFont = new Map();
  const styles = new Map();
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* SHOW_TEXT */);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (text.length === 0) continue;
    const parent = node.parentElement;
    if (parent === null) continue;
    let font = styles.get(parent);
    if (font === undefined) {
      font = ctxFontOf(fontSpecOf(view.getComputedStyle(parent)));
      styles.set(parent, font);
    }
    textByFont.set(font, (textByFont.get(font) ?? "") + text);
  }
  return [...textByFont].map(([font, text]) => ({ font, text }));
}

/**
 * Reads one atomic box, or says why this element is not one.
 *
 * Two shapes qualify. An IN-FLOW atomic inline (`display: inline-block` and
 * relatives, plus `<math>`) is one line-layout object: measured across
 * Chromium, Firefox and WebKit, its border box is exactly its advance — a
 * nowrap segment holding text, such an object and more text measures its
 * three parts to the pixel — and every engine offers a break on both sides of
 * it, which the item model reproduces. An OUT-OF-FLOW subtree (absolute or
 * fixed) contributes no advance at all, so it becomes a zero-width box that
 * exists only to carry its DOM: that is what keeps KaTeX's visually hidden
 * MathML, the accessible half of a rendered formula, in the enhanced output.
 *
 * Returns null when the element is ordinary inline content (the caller
 * descends into it as before), or a bail string when it is atomic in shape
 * but not in a form the writer can reproduce.
 */
function readAtomicBox(el, elStyle) {
  const outOfFlow = elStyle.position === "absolute" || elStyle.position === "fixed";
  const inFlowAtomic =
    !outOfFlow &&
    (ATOMIC_DISPLAYS.has(elStyle.display) || el.tagName.toUpperCase() === "MATH");
  if (!outOfFlow && !inFlowAtomic) return null;
  const name = el.tagName.toLowerCase();
  if (elStyle.float !== "none") return "floated element is not a leading direct child";
  // A shadow root does not come along on cloneNode, so the rendered box would
  // be empty. Only the host itself is checked: walking a subtree for hosts
  // would cost every atomic box a tree walk to catch a shape essentially no
  // formula or chip has.
  if (el.shadowRoot !== null) return `atomic <${name}> hosts a shadow root`;
  if (el.querySelector(UNCLONEABLE) !== null) {
    return `atomic <${name}> contains content a clone would not reproduce`;
  }
  if (outOfFlow) {
    return { source: el, widthPx: 0, inFlow: false, fonts: [], rendered: null, style: [] };
  }
  // A transform scales the rect but not the advance the box occupies, so the
  // one number this model has for the object would be the wrong one. (An
  // ANCESTOR transform scales the paragraph's own measure by the same factor
  // — see contentWidthOf — so those stay consistent and are not rejected.)
  if (boxTransformed(elStyle)) return `transformed atomic <${name}>`;
  const rect = el.getBoundingClientRect();
  // Margins on an atomic box ARE modelable, unlike the ones on an inline: the
  // object's contribution to the line is its margin box, and the clone
  // carries the same declarations the measurement saw. A net negative margin
  // is clamped away — the breaker requires nonnegative widths, and an object
  // pulled into its neighbors is past what the line model can promise.
  const margins =
    (parseFloat(elStyle.marginLeft) || 0) + (parseFloat(elStyle.marginRight) || 0);
  return {
    source: el,
    widthPx: Math.max(0, rect.width + margins),
    inFlow: true,
    fonts: atomicFontSamples(el),
    rendered: null,
    style: ATOMIC_PINNED_PROPERTIES.map(
      (property) => [property, elStyle.getPropertyValue(property)],
    ).filter(([, value]) => value !== ""),
  };
}

/**
 * Why the model cannot place this inline element's content, or null when it
 * can. `padded` says whether the element has horizontal insets, which decides
 * whether `box-decoration-break` has any decoration to repeat.
 */
function inlineBailReason(el, elStyle, paragraphStyle, padded) {
  const name = el.tagName.toLowerCase();
  if (elStyle.float !== "none") return "floated element is not a leading direct child";
  if (
    elStyle.display !== "inline" ||
    (elStyle.position !== "static" && elStyle.position !== "relative")
  ) {
    return `non-inline-flow <${name}> (display/float/position)`;
  }
  // Margins add layout width OUTSIDE the border box, where neither the box
  // widths nor the rendered clones carry them. Bail; native rendering
  // handles them fine.
  if (MARGIN_PROPS.some((prop) => (parseFloat(elStyle[prop]) || 0) !== 0)) {
    return `inline <${name}> has a horizontal margin`;
  }
  // `clone` would repeat the insets at every line break the model can't
  // see; bail.
  const decorationBreak =
    elStyle.getPropertyValue("box-decoration-break") ||
    elStyle.getPropertyValue("-webkit-box-decoration-break");
  if (padded && decorationBreak === "clone") {
    return `box-decoration-break: clone on padded <${name}>`;
  }
  if (!supportedTextTransform(elStyle.textTransform)) {
    return `text-transform: ${elStyle.textTransform} on <${name}>`;
  }
  // A nested direction change or any non-default unicode-bidi (<bdo>'s
  // bidi-override, embeddings, plaintext) is mixed-bidi territory: the
  // browser would reorder runs the linear line model cannot place.
  // `isolate` is allowed — with the paragraph-uniform direction enforced by
  // the caller, an isolate renders identically.
  if (
    elStyle.direction !== paragraphStyle.direction ||
    (elStyle.unicodeBidi !== "normal" && elStyle.unicodeBidi !== "isolate")
  ) {
    return `direction/unicode-bidi override on <${name}>`;
  }
  // Preserved-whitespace values (pre*) change tokenization itself: out of
  // scope, bail. `nowrap` is honored by the caller as an atomic scope.
  if (elStyle.whiteSpace !== "normal" && elStyle.whiteSpace !== "nowrap") {
    return `white-space: ${elStyle.whiteSpace} on <${name}>`;
  }
  return null;
}

/**
 * Reads a paragraph into styled runs plus its available measure. Returns
 * a human-readable skip reason (string) when the content or styling is out
 * of scope — the caller leaves the paragraph untouched (author CSS
 * `text-align: justify` remains the fallback rendering) and can surface
 * the reason through JustifyOptions.onSkip.
 *
 * `batch` carries state shared by every paragraph of one scan; omitting it
 * only makes the scan do more work.
 */
function readParagraph(p, batch) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return "detached from its document";
  const cs = view.getComputedStyle(p);

  if (cs.display === "none") return "display: none";
  if (cs.whiteSpace !== "normal") return `white-space: ${cs.whiteSpace} on the paragraph`;
  if (!supportedTextTransform(cs.textTransform)) return `text-transform: ${cs.textTransform}`;
  if (cs.writingMode !== "horizontal-tb") return `writing-mode: ${cs.writingMode}`;
  // RTL is supported for PURE-RTL paragraphs only (checked against the
  // collected text below); mixed-direction content bails to native.
  const direction = cs.direction === "rtl" ? "rtl" : "ltr";
  if (p.isContentEditable) return "content-editable";
  if (p.shadowRoot !== null) return "element hosts a shadow root";

  const fragments = fragmentBoxesOf(p, cs);
  if (!fragments.ok) return fragments.reason;
  const elementFloat = leadingElementFloatOf(p, cs, fragments.rects.length);
  if (typeof elementFloat === "string") return elementFloat;
  const omittedNodes = new Set(elementFloat?.leadingTrivia ?? []);
  if (elementFloat !== null) omittedNodes.add(elementFloat.source);

  const specs = [];
  const keyToIndex = new Map();
  const indexSpec = (style) => {
    const spec = fontSpecOf(style);
    // Deduped on MORE than the width-cache key: `hyphens` is deliberately
    // outside FontSpec.key (it cannot change a measurement, so runs that
    // differ only there must share cached widths) but it IS read per run, to
    // suppress hyphenation. Folding it in here keeps `hyphens: none` on a run
    // whose typography is otherwise identical to its paragraph's from
    // collapsing into that paragraph's spec and inheriting `auto`.
    const dedupeKey = `${spec.key}|${spec.hyphens}`;
    const existing = keyToIndex.get(dedupeKey);
    if (existing !== undefined) return existing;
    specs.push(spec);
    keyToIndex.set(dedupeKey, specs.length - 1);
    return specs.length - 1;
  };

  const baseSpec = indexSpec(cs);
  for (const pseudo of ["::before", "::after"]) {
    const generated = readGeneratedText(view.getComputedStyle(p, pseudo), cs, indexSpec);
    if (generated !== null) return `generated content on the paragraph ${pseudo}`;
  }

  const runs = [];
  const hardBreaks = [];
  const generatedByElement = new Map();
  let skip = null;

  let nextAtomicKey = 0;

  /**
   * Post-order step for one inline element: hand its padding and its painted
   * side insets to the runs that will carry them. Padding attaches to the
   * element's first/last runs; a painted box additionally owns the whole
   * distance from its border to the edge glyph, so the enclosed glyph can
   * meet the measure while the decoration itself hangs outside it. Returns a
   * bail reason, or null.
   */
  const attachInlineExtras = (el, before, insets, padded, painted) => {
    // Only padded or locally-painted elements need an edge scan/copy.
    if (!padded && !painted.start && !painted.end) return null;
    const inside = runs.slice(before);
    let firstBoxAt = -1;
    let lastBoxAt = -1;
    for (let i = 0; i < inside.length; i++) {
      // An atomic object is a box of the element's content as much as a word
      // is, so a chip whose whole content is one formula owns its padding
      // like any other.
      const run = inside[i];
      if (run.atomic === undefined && !textMakesBox(run.text)) continue;
      if (firstBoxAt < 0) firstBoxAt = i;
      lastBoxAt = i;
    }
    if (padded) {
      // The extras attach to the element's first/last runs. An element with
      // no box-worthy content would strand them (nothing to widen; the
      // writer would drop the empty element entirely) — bail. Soft hyphens
      // count as empty: the item builder emits no box for them either.
      if (firstBoxAt < 0) return `padded <${el.tagName.toLowerCase()}> with no text content`;
      const first = runs[before];
      const last = runs[runs.length - 1];
      first.padStartPx = (first.padStartPx ?? 0) + insets.start;
      last.padEndPx = (last.padEndPx ?? 0) + insets.end;
      // The walk is post-order, so nested closing edges overwrite this from
      // inner to outer. The final owner is the clone whose border edge
      // represents the complete closing decoration.
      last.padEndOwner = el;
    }
    if ((painted.start || painted.end) && firstBoxAt >= 0) {
      // This painted box owns the distance from its border to the edge
      // glyph, including padded descendants (already attached by the
      // post-order walk). If an UNPAINTED padded ancestor shares that same
      // edge, the core completes the inset from all pending pads.
      if (painted.start) {
        let startInset = 0;
        for (let i = 0; i <= firstBoxAt; i++) {
          startInset += inside[i].padStartPx ?? 0;
        }
        const firstBoxRun = inside[firstBoxAt];
        // Keep the zero marker too. It identifies the real open of an
        // unpadded painted inline, where the decoration edge replaces
        // character protrusion. Internal line slices have no marker, so
        // their edge glyphs retain ordinary optical alignment.
        firstBoxRun.boxStartProtrusionPx = startInset;
        firstBoxRun.boxStartProtrusionOwner = el;
      }
      if (painted.end) {
        let endInset = 0;
        for (let i = lastBoxAt; i < inside.length; i++) {
          endInset += inside[i].padEndPx ?? 0;
        }
        // The core patches the last box when the element's raw final run is
        // consumed (which may be whitespace-only), while the renderer finds
        // the owner from the actual last box's run. Keep the zero marker: it
        // distinguishes the real close of an unpadded painted inline from an
        // internal wrap in that inline.
        inside[inside.length - 1].boxEndProtrusionPx = endInset;
        inside[lastBoxAt].boxEndProtrusionOwner = el;
      }
    }
    return null;
  };

  const walk = (node, chain, spec, atomicKey, floatInnerStyle) => {
    // JSX expressions such as {" "} can produce a text node separate from
    // the prose beside it; server renderers may also put empty comments
    // between those adjacent text children. They still form one browser
    // shaping/style run. Coalesce them here so the renderer does not treat
    // the literal space as a cross-run boundary and replace it with NBSP.
    // An intervening element resets the candidate even when it is empty:
    // element boundaries remain meaningful to DOM reconstruction.
    let adjacentTextRun = null;
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (skip !== null) return;
      if (node === p && omittedNodes.has(child)) continue;
      if (child.nodeType === 3 /* TEXT_NODE */) {
        const text = child.nodeValue ?? "";
        if (text.length > 0) {
          if (adjacentTextRun === null) {
            adjacentTextRun = {
              text,
              spec,
              ancestors: chain,
              atomicKey,
              floatInnerStyle: floatInnerStyle.length > 0 ? floatInnerStyle : undefined,
            };
            runs.push(adjacentTextRun);
          } else {
            adjacentTextRun.text += text;
          }
        }
      } else if (child.nodeType === 1 /* ELEMENT_NODE */) {
        adjacentTextRun = null;
        const el = child;
        const tag = el.tagName.toUpperCase();
        if (tag === "BR") {
          const elStyle = view.getComputedStyle(el);
          // A hidden <br> creates no line break in native layout.
          if (elStyle.display === "none") continue;
          skip = hardBreakBailReason(elStyle);
          if (skip !== null) return;
          hardBreaks.push({ source: el, ancestors: chain, afterRun: runs.length });
          continue;
        }
        // Foreign elements (SVG/MathML) keep case-preserved tagNames, so
        // match case-insensitively.
        if (REJECT_TAGS.has(tag)) {
          skip = `<${el.tagName.toLowerCase()}> content`;
          return;
        }
        const elStyle = view.getComputedStyle(el);
        const atomic = readAtomicBox(el, elStyle);
        if (typeof atomic === "string") {
          skip = atomic;
          return;
        }
        if (atomic !== null) {
          // An object, not a styling context: it takes no spec of its own
          // (nothing here is measured in a font) and no descent. The
          // enclosing chain is kept so the writer nests the clone exactly
          // where the author put it.
          runs.push({
            text: "",
            spec,
            ancestors: chain,
            atomicKey,
            atomic,
          });
          continue;
        }
        const pseudoStyles = ["::before", "::after"].map((pseudo) =>
          view.getComputedStyle(el, pseudo),
        );
        const generated = pseudoStyles.map((style) =>
          readGeneratedText(style, elStyle, indexSpec),
        );
        const unsupported = generated.find((value) => typeof value === "string");
        if (typeof unsupported === "string") {
          skip = `${unsupported} on <${el.tagName.toLowerCase()}>`;
          return;
        }
        generatedByElement.set(el, generated);
        const insets = inlineInsets(elStyle, direction);
        const padded = insets.start > 0 || insets.end > 0;
        skip = inlineBailReason(el, elStyle, cs, padded);
        if (skip !== null) return;
        // `white-space: nowrap` forbids breaks between this element's
        // boxes — honored via an atomic scope (the innermost key wins;
        // any nowrap ancestor already forbids everything inside).
        const childKey =
          elStyle.whiteSpace === "nowrap" ? (atomicKey ?? nextAtomicKey++) : atomicKey;
        const before = runs.length;
        const paintedHere = paintedInlineEdges(elStyle, direction);
        walk(
          el,
          [...chain, el],
          indexSpec(elStyle),
          childKey,
          firstLetterInnerStyle(elStyle, cs),
        );
        if (skip !== null) return;
        if (
          runs.length === before &&
          pseudoStyles.some(
            (style) =>
              style.display !== "none" &&
              style.content !== "none" &&
              style.content !== "normal" &&
              style.content !== '""',
          )
        ) {
          skip = "generated content on an empty inline element";
          return;
        }
        if (generated.some((value) => value !== null)) {
          const first = runs[before];
          const last = runs[runs.length - 1];
          // Spaces at a generated boundary become interior source spaces,
          // whereas ordinary inline edges trim them. Keep that case native
          // until it has a corresponding whitespace item in the model.
          if (first === undefined || last === undefined || runs.length === before ||
              !textMakesBox(first.text) || !textMakesBox(last.text) ||
              /^\s/.test(first.text) || /\s$/.test(last.text) ||
              hardBreaks.some((br) => br.ancestors.includes(el))) {
            skip = "generated content around empty, spaced or hard-broken inline content";
            return;
          }
          const start = generated[0];
          const end = generated[1];
          if (start !== null && typeof start === "object") {
            // The walk is post-order: an outer ::before renders before the
            // inner one already attached to this run.
            (first.generatedStart ??= []).unshift(start);
          }
          if (end !== null && typeof end === "object") {
            (last.generatedEnd ??= []).push(end);
            last.padEndOwner = el;
          }
        }
        skip = attachInlineExtras(el, before, insets, padded, paintedHere);
        if (skip !== null) return;
      }
      // Comments and other node types are ignored.
    }
  };
  walk(p, [], baseSpec, undefined, []);

  if (skip !== null) return skip;
  if (runs.length === 0 && hardBreaks.length === 0) return "no text content";
  const text = runs.map((r) => r.text).join("");
  if (text.length > 0 && !textSupported(text, direction)) {
    return "unsupported text (forced separators, bidi controls, mixed direction, or a script without break support)";
  }
  const textWithGenerated = runs.map((run) =>
    [
      ...(run.generatedStart ?? []).map((generated) => generated.text),
      run.text,
      ...(run.generatedEnd ?? []).map((generated) => generated.text),
    ].join(""),
  ).join("");
  if (textWithGenerated !== text && !textSupported(textWithGenerated, direction)) {
    return "unsupported generated text direction or script";
  }

  const floatDetails = floatDetailsOf(
    p,
    elementFloat === null ? text : (p.textContent ?? ""),
    cs,
    fragments.rects.length,
    batch,
  );
  // The measurement failure comes first: a `floatDetailsOf` string is a
  // reason of its own, and reporting it as a conflict with the element float
  // would send the author after a ::first-letter that never measured.
  if (typeof floatDetails === "string") return floatDetails;
  if (elementFloat !== null && floatDetails !== null) {
    return "leading floated element conflicts with ::first-letter";
  }
  if (
    floatDetails !== null &&
    runs.some(
      (run) => run.generatedStart !== undefined || run.generatedEnd !== undefined,
    )
  ) {
    return "generated inline content with a floated ::first-letter";
  }
  const floatIntrusion = elementFloat ?? floatDetails?.intrusion ?? null;
  if (floatDetails !== null && elementFloat === null) {
    const firstSpan = floatDetails.span;
    let offset = 0;
    for (const run of runs) {
      const runEnd = offset + run.text.length;
      const start = Math.max(firstSpan.start, offset);
      const end = Math.min(firstSpan.end, runEnd);
      if (start < end) {
        run.flowExclusion = { start: start - offset, end: end - offset };
      }
      offset = runEnd;
    }
  }

  const contentWidth = fragments.contentWidth;

  let textIndent = parseFloat(cs.textIndent) || 0;
  const textIndentPct = cs.textIndent.endsWith("%") ? textIndent / 100 : null;
  if (textIndentPct !== null) textIndent = textIndentPct * contentWidth;

  const lineHeightPx = parseFloat(cs.lineHeight);
  const styles = cs;
  const cis = styles.containIntrinsicBlockSize ?? styles.containIntrinsicHeight ?? "";
  const pinIntrinsicSize =
    (styles.contentVisibility ?? "") === "auto" || (cis !== "" && cis !== "none");

  return {
    runs,
    hardBreaks,
    generated: generatedByElement,
    specs,
    baseSpec,
    contentWidth,
    textIndent,
    textIndentPct,
    lineHeightPx: Number.isFinite(lineHeightPx) ? lineHeightPx : null,
    pinIntrinsicSize,
    justifyAll: cs.textAlign === "justify-all" || cs.textAlignLast === "justify",
    direction,
    floatIntrusion,
    authorHasNbsp: /[\u00A0\u202F]/.test(p.textContent ?? ""),
  };
}

/**
 * Content-box width of one equal-width fragment (one rect in normal flow).
 *
 * THE definition of a paragraph's measure: everything that stores, compares or
 * breaks to a width — the initial scan, resize handling, the correction pass's
 * own validation — has to get it from here or from `fragmentBoxesOf` beneath
 * it. Client rects are transformed by any ancestor `transform`, so a width
 * sourced anywhere else (a ResizeObserver entry's inline size, most temptingly)
 * silently disagrees with this one by the scale factor, and every comparison
 * between them reads as a layout change that never happened.
 */
function contentWidthOf(p) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return "zero content width";
  const cs = view.getComputedStyle(p);
  const fragments = fragmentBoxesOf(p, cs);
  return fragments.ok ? fragments.contentWidth : fragments.reason;
}

//#endregion

//#region dom/clipboard

/**
 * Keeping a copy of enhanced text identical to the author's text.
 *
 * The rendered DOM is not the paragraph the author wrote: lines are separate
 * `.justif-seg` elements joined by literal spaces, word joiners hold shaping
 * together across a segment boundary, and NBSPs stand in for spaces that must
 * not collapse. All of that is layout, and none of it belongs on the
 * clipboard — so a copy that touches a managed paragraph is rebuilt from the
 * cloned selection with the layout scaffolding taken back out.
 *
 * One listener for the whole document, not one per controller: see
 * `joinClipboardCleanup`.
 */

/** Block-level tags whose boundaries become blank lines in a plain-text copy. */
const BLOCKY_TAGS =
  /^(?:P|DIV|LI|UL|OL|BLOCKQUOTE|H[1-6]|PRE|TABLE|TR|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|FIGCAPTION)$/;

/**
 * text/plain for a copied fragment. Taken from the cloned nodes rather than
 * Selection.toString(): Firefox's toString() folds NBSP to a plain space,
 * which would drop the very author NBSPs the cleanup guard exists to
 * preserve.
 */
function plainTextOf(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
  let out = "";
  for (let c = node.firstChild; c !== null; c = c.nextSibling) out += plainTextOf(c);
  if (node.nodeType === Node.ELEMENT_NODE) {
    const tag = node.tagName;
    if (tag === "BR") out += "\n";
    else if (BLOCKY_TAGS.test(tag)) out += "\n\n";
  }
  return out;
}

/** Text nodes that contribute at least one character to a live selection
 * range, in document order. Empty endpoint slices are deliberately omitted:
 * the first non-empty node is the one that determines whether a copied
 * fragment starts with a layout-only joint, even when the range starts at the
 * end of the preceding text node. */
function nonEmptyTextNodesInRange(range) {
  const root = range.commonAncestorContainer;
  const out = [];
  const visit = (node) => {
    if (node.nodeType !== Node.TEXT_NODE) return;
    const text = node;
    if (!range.intersectsNode(text)) return;
    const start = text === range.startContainer ? range.startOffset : 0;
    const end = text === range.endContainer ? range.endOffset : text.data.length;
    if (start < end) out.push(text);
  };
  if (root.nodeType === Node.TEXT_NODE) visit(root);
  else {
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      visit(node);
    }
  }
  return out;
}

/** The only ordinary whitespace text node the enhanced DOM emits outside a
 * `.justif-seg`: the literal space that carries a real soft-wrap joint.
 * Author whitespace is inside a segment, so this remains safe even when a
 * selection crosses non-enhanced content before or after a managed paragraph.
 */
function isJustifBoundaryJoint(node) {
  const parent = node.parentElement;
  return (
    node.data === " " &&
    parent !== null &&
    parent.closest(".justif-seg") === null &&
    parent.closest("[data-justif]") !== null
  );
}

/** Clone-side counterpart to isJustifBoundaryJoint(). The cloned fragment no
 * longer has the enhanced paragraph ancestor, so only its segment boundary
 * shape can be checked there; the live-node check already established the
 * paragraph provenance. */
function isClonedBoundaryJoint(node) {
  const parent = node.parentElement;
  return node.data === " " && (parent === null || parent.closest(".justif-seg") === null);
}

/** Remove leading/trailing layout-only joints from one copied range. The live
 * range identifies the first and last included text nodes before cloning;
 * cloneContents() may add empty endpoint text clones, so the corresponding
 * clone is found by its first/last NON-EMPTY text position instead. */
function removeCopiedBoundaryJoints(range, fragment) {
  const included = nonEmptyTextNodesInRange(range);
  if (included.length === 0) return;
  const trimLeading = isJustifBoundaryJoint(included[0]);
  const trimTrailing = isJustifBoundaryJoint(included[included.length - 1]);
  if (!trimLeading && !trimTrailing) return;

  const cloned = nonEmptyTextNodesInRange(
    // A detached fragment is not a live selection range, so collect its text
    // nodes directly rather than reusing the range helper above.
    (() => {
      const cloneRange = fragment.ownerDocument.createRange();
      cloneRange.selectNodeContents(fragment);
      return cloneRange;
    })(),
  );
  const remove = new Set();
  const first = cloned[0];
  const last = cloned[cloned.length - 1];
  if (trimLeading && first !== undefined && isClonedBoundaryJoint(first)) {
    remove.add(first);
  }
  if (trimTrailing && last !== undefined && isClonedBoundaryJoint(last)) {
    remove.add(last);
  }
  for (const node of remove) node.remove();
}
/**
 * Drop the joints that stand for no author character at all, wherever they
 * fall in the copy — not only at its edges, as the boundary joints above are.
 *
 * The distinction is what each one replaces. An ordinary line-boundary space
 * IS the author's word space, so an interior one belongs in the copy; the
 * space closing a line broken at an atomic object's junction replaces
 * nothing, and exists only because Firefox honors no zero-width break
 * opportunity between two objects (see RenderSegment.jointVoid). Copying a
 * wrapped formula must not put a space inside it.
 */
function removeVoidJoints(fragment) {
  for (const joint of fragment.querySelectorAll(".justif-joint-void")) joint.remove();
}

/** Unwrap scaled glyphs in copied HTML (see RenderSegment.scale): pasted
 * elsewhere, the transform would scale text that is not justified. */
function unwrapScaled(fragment) {
  for (const el of fragment.querySelectorAll(".justif-scale")) el.replaceWith(...el.childNodes);
}

/** Remove pseudo snapshot metadata from semantic inline clones in copied HTML. */
function removeGeneratedMetadata(fragment) {
  for (const el of fragment.querySelectorAll(
    ".justif-generated-before,.justif-generated-after," +
    ".justif-generated-before-none,.justif-generated-after-none",
  )) {
    el.classList.remove(
      "justif-generated-before",
      "justif-generated-after",
      "justif-generated-before-none",
      "justif-generated-after-none",
    );
    if (el.classList.length === 0) el.removeAttribute("class");
    for (let i = el.style.length - 1; i >= 0; i--) {
      const property = el.style.item(i);
      if (property.startsWith("--j-b-") || property.startsWith("--j-a-")) {
        el.style.removeProperty(property);
      }
    }
    if (el.style.length === 0) el.removeAttribute("style");
  }
}

/**
 * Clipboard cleanup is a DOCUMENT-level concern, so all controllers share one
 * listener: registering per controller meant a page that re-justifies without
 * destroying accumulated handlers, each one cloning the whole selection on
 * every copy, and whichever ran last decided the NBSP question for everyone —
 * so an author NBSP in one controller's paragraph could be normalized away by
 * another's handler. One listener, unioning every participant, removes both.
 *
 * @typedef {object} ClipboardParticipant
 * @property {() => Iterable<readonly [ HTMLElement, ParagraphScan ]>} enhanced
 *   Enhanced paragraphs this controller owns, with their scans.
 */

const clipboardParticipants = new Set();

const onDocumentCopy = (e) => {
  if (e.clipboardData === null) return;
  const sel = document.getSelection();
  if (sel === null || sel.rangeCount === 0 || sel.isCollapsed) return;
  let touches = false;
  let authorNbsp = false;
  for (const participant of clipboardParticipants) {
    for (const [p, scan] of participant.enhanced()) {
      if (!sel.containsNode(p, true)) continue;
      touches = true;
      if (scan.authorHasNbsp) authorNbsp = true;
    }
  }
  if (!touches) return;

  const clean = (v) => {
    const noWj = v.replace(/\u2060/g, "");
    return authorNbsp ? noWj : noWj.replace(/\u00A0/g, " ");
  };
  const html = document.createElement("div");
  let plain = "";
  for (let i = 0; i < sel.rangeCount; i++) {
    const range = sel.getRangeAt(i);
    const frag = range.cloneContents();
    removeCopiedBoundaryJoints(range, frag);
    removeVoidJoints(frag);
    removeGeneratedMetadata(frag);
    unwrapScaled(frag);
    const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      n.nodeValue = clean(n.nodeValue ?? "");
    }
    plain += plainTextOf(frag);
    html.append(frag);
  }
  e.clipboardData.setData("text/plain", plain.replace(/\n+$/, ""));
  e.clipboardData.setData("text/html", html.innerHTML);
  e.preventDefault();
};

/** Join the shared copy handler; returns the leave function. The document
 * listener exists only while at least one controller wants cleanup. */
function joinClipboardCleanup(participant) {
  if (clipboardParticipants.size === 0) {
    document.addEventListener("copy", onDocumentCopy);
  }
  clipboardParticipants.add(participant);
  return () => {
    if (!clipboardParticipants.delete(participant)) return;
    if (clipboardParticipants.size === 0) {
      document.removeEventListener("copy", onDocumentCopy);
    }
  };
}

//#endregion

//#region dom/write

/**
 * DOM emission via native soft wrap: each line's content is one or more
 * INLINE `white-space: nowrap` segments carrying that line's word-spacing /
 * font-stretch, with the real break space (or a zero-width break span at
 * hyphen points) left between lines. Because the text stays inline:
 *   - assistive tech reads one continuous paragraph (no block boundaries),
 *     and hyphenated word fragments rejoin seamlessly;
 *   - original inline elements (links!) are cloned once and wrap across
 *     lines whole — one element, one tab stop, one accessible name;
 *   - find-in-page matches phrases across line breaks;
 *   - the source space remains in the text layer, while clipboard cleanup
 *     reconstructs the author text without visual hard breaks.
 * Mid-line spaces live inside the segments, so line boundaries are the only
 * soft-wrap opportunities regardless of sub-pixel rounding. Hyphens render
 * as pseudo-content, invisible to the clipboard and accessibility tree.
 *
 * This is the write half only: it installs the segment DOM and reads no
 * layout at all, which is what lets a whole batch of paragraphs cost one
 * forced layout instead of one each. Reading the result back and correcting
 * the model's drift against it is ./line-corrections.js, which every written
 * paragraph is handed to as a `PendingParagraph`.
 */

/**
 * @typedef {object} RenderSegment
 * @property {string} text
 * @property {object} [atomic]
 *   This segment renders an ATOMIC OBJECT rather than text: a deep clone of
 *   the author's element, alone in its own `.justif-seg`, with `text` empty.
 *
 *   The word joiners are what keep the line one fragment. An atomic inline is
 *   UAX #14 class CB, so every engine offers a break on both sides of it —
 *   including the sides justif did NOT choose to break at, which is exactly
 *   what the nowrap segments exist to prevent everywhere else. Measured, a
 *   real U+2060 inside this segment suppresses that break in Chromium,
 *   Firefox and WebKit; the `.justif-weld-end` generated one does not (WebKit
 *   breaks anyway), and neither does one in the neighboring segment's text.
 *   They are omitted at the line's own edges, where the joint outside this
 *   segment is a break that MUST remain available.
 * @property {AtomicBox} atomic.box
 * @property {boolean} atomic.weldStart
 * @property {boolean} atomic.weldEnd
 * @property {string} [floatedPrefix]
 *   Source prefix rendered outside the nowrap span because it belongs to
 *   the paragraph's floated `::first-letter`. Keeping it in the author's
 *   inline ancestor chain, but out of `.justif-seg`, preserves the native
 *   float line box and keeps correction reads limited to normal-flow text.
 * @property {readonly (readonly [ property: string, value: string ])[]} [floatedStyle]
 *   Computed ::first-letter longhands for the real floated source span.
 * @property {readonly (readonly [ property: string, value: string ])[]} [floatedInnerStyle]
 *   Source-run styling restored on this fragment inside the one real
 *   first-letter float. Anonymous spans preserve styling without cloning
 *   semantic descendants (and their links/ids) a second time.
 * @property {readonly Element[]} ancestors
 *   Source inline elements to clone around this text, outermost first.
 * @property {number} wordSpacingPx
 *   Absolute word-spacing for this segment's own spaces (px).
 * @property {number} adjustableSpaceCount
 *   Number of rendered source-space characters in this segment that came
 *   from core Glue and therefore receive measured word-spacing correction.
 *   Includes synthetic NBSP used to keep run-boundary glue unbreakable;
 *   excludes author U+00A0/U+202F, which remain fixed box content.
 * @property {number} minimumWordSpacingPx
 *   Lowest word-spacing allowed while fitting beside a float.
 * @property {boolean} allowLetterCorrection
 *   False for an own-segment fixed-space box. A correction to the segment's
 *   inherited letter-spacing would change the separator's authored advance,
 *   so drift must be absorbed by other segments on the line.
 * @property {boolean} [weldEnd]
 *   Prevent the browser inventing a wrap after a fixed-space segment when
 *   the line model kept the following box on this same line.
 * @property {boolean} [generatedWeldStart]
 *   Suppress a native break between authored generated content and the
 *   adjacent source text. These stay distinct from `weldEnd`: a selected
 *   line break may clear that separator weld, but generated content remains
 *   part of the rigid boundary priced into this segment.
 * @property {boolean} [generatedWeldEnd]
 * @property {number | null} letterSpacingPx
 *   Absolute letter-spacing (author's + letterfit tracking), or null to
 *   inherit the author's value untouched (tracking inactive on this line).
 * @property {number} resolvedLetterSpacingPx
 *   Resolved value represented by `letterSpacingPx` (including inherited
 *   author spacing when the declaration itself is omitted).
 * @property {number} [physicalEndHangPx]
 *   Portion of the terminal glyph's advance physically removed so a
 *   nowrap line can fit beside a float without moving the glyph itself. A
 *   line ending in a fixed-separator run carries this on EVERY separator it
 *   hangs — each gives up only its own advance — so a line's total removal
 *   is the sum over its segments.
 * @property {number} [hyphenEndHangPx]
 *   Same removal for a line ending in an inserted hyphen, taken out of
 *   the pseudo-hyphen's advance instead: the fit test beside a float
 *   ignores the negative end margin that ordinarily encodes hyphen
 *   protrusion, so a margined hyphen line drops below the float. Set on
 *   the line's final text segment; the writer moves it onto the following
 *   hyphen span.
 * @property {number} [physicalPadPx]
 *   The wrap-safety pad in the one form that works beside a float: advance
 *   removed from the line's terminal cluster (or its pseudo-hyphen) instead
 *   of carried in the end margin, which the fit test does not read. Unlike
 *   the hang removals above this is not intentional protrusion — no glyph
 *   moves, so the line paints exactly where it would without it — it is the
 *   slack that keeps model drift from dropping a whole line under the float
 *   while its correction is deferred or parked. Bounded by what that cluster
 *   can actually give up, so the model never claims a removal the DOM did
 *   not make.
 * @property {number} [objectTightenPx]
 *   Set on the last segment of a line the writer set TIGHT because the line
 *   holds an atomic object: the slack that protects the object's junctions has
 *   to live in the line's spacing, since an end margin sits behind them. The
 *   correction pass reads it to widen its own "is this line set or ragged"
 *   window by the same amount — without that, a line tightened here and
 *   drifting like any other measures as ragged and is never corrected.
 * @property {number} [hyphenLetterSpacingPx]
 *   Absolute letter-spacing emitted on that hyphen span (the run's own
 *   letter-spacing minus hyphenEndHangPx): spacing after the "-" shrinks
 *   its advance while the ink still paints past the shortened line box.
 * @property {number} [terminalKernPx]
 *   The kern between the segment's terminal cluster and the cluster before it
 *   (negative for the usual tight pair), which the hang carrier's own span
 *   would otherwise drop: a span with its own letter-spacing is a shaping
 *   boundary, so the pair is shaped in two runs and the adjustment never
 *   applies. The measured line then comes out wider than the model and the
 *   corrective pass takes the difference out of its word spaces — leaving the
 *   closing mark visibly detached from the stop it follows while the line
 *   still reads flush.
 *
 *   Restored as a negative start margin on the carrier, which moves its box
 *   (and so its glyph) back to where an unbroken run would have put it while
 *   leaving the shed advance shed. The carrier also declares
 *   `font-kerning: none`, which is what makes the compensation sound: Chromium
 *   and WebKit drop the kern whatever the span carries, but Firefox shapes
 *   across the boundary whenever the segment itself has a letter-spacing, and
 *   a compensation may only answer a loss that is certain. The carrier holds
 *   one grapheme cluster, so it has no kerning of its own to give up.
 *
 *   Unset when the pair does not kern, and when the terminal cluster opens its
 *   segment: the boundary before it is then the segment's own, which this
 *   feature did not introduce and cannot speak for.
 * @property {string} [fontFeatureSettings]
 *   Feature settings to emit when tracking needs to retain common
 *   ligatures. Includes the author's low-level settings so this declaration
 *   never replaces their stylistic sets or variant choices.
 * @property {boolean} [isolateShaping]
 *   Keep context-sensitive positional variants within the same shaping
 *   unit used for measurement. CSS bidi isolation creates that boundary
 *   without changing inline layout or adding DOM text.
 * @property {number} fontStretchPct
 *   The line's expansion; 100 = natural (declaration omitted).
 * @property {SegmentScale} [scale]
 *   Under the "scale" expansion method, how the line's expansion scales this
 *   segment's glyphs, written instead of font-stretch. Set on every segment
 *   of a line whose expansion is not 1, so none of them takes font-stretch.
 *   The text between the segment's edge spaces goes in an inner
 *   inline-block (transforms do not apply to inline boxes) scaled by this
 *   from its inline-start edge, with an end margin that gives the layout the
 *   scaled width. The edge spaces stay outside it, where they collapse at a
 *   line edge as they always have; inside an inline-block, a mid-line one
 *   would collapse too. Spacing written on the segment is divided by this,
 *   since the transform scales it with the glyphs. The inline-block stops
 *   decorations of the inlines around it reaching the glyphs: an underlined
 *   link's text inside it is not underlined unless a rule says so.
 * @property {number} marginStartPx
 *   Negative line-start protrusion on a line's first segment; 0 otherwise.
 *   LOGICAL: emitted as margin-inline-start, which the browser resolves to
 *   the left edge in LTR and the right edge in RTL — line starts hang into
 *   the correct margin in both directions.
 * @property {Element} [marginStartOwner]
 *   Painted source inline whose clone receives `marginStartPx`, moving its
 *   halo into the margin along with its contents.
 * @property {number} marginEndPx
 *   Negative line-end protrusion + wrap-safety margin on a line's last
 *   segment (shrinks layout advance only; glyphs paint unchanged). LOGICAL:
 *   emitted as margin-inline-end (right in LTR, left in RTL), so the
 *   corrective trailing margin always shrinks the line's advance at its
 *   END edge.
 * @property {number} [rightHangPx]
 *   Intended optical protrusion of this line's final glyph. Assigned only
 *   to the actual final text segment.
 * @property {number} [overflowPx]
 *   Deliberate excess after all configured shrink resources are exhausted.
 *   Unlike DOM/canvas drift, this remains visibly overfull.
 * @property {Element} [marginEndOwner]
 *   Painted source inline whose clone receives `marginEndPx`.
 * @property {object} edgeTrim
 *   Edge spaces excluded from corrective measurement (position-dependent
 *   rendering) and re-added as exact model widths.
 * @property {number} edgeTrim.lead
 * @property {number} edgeTrim.trail
 * @property {number} edgeTrim.modelPx
 * @property {boolean} [transformChangesLength]
 *   This segment's `text-transform` renders a different NUMBER of characters
 *   than the source holds (`ß`→`SS`), so source offsets no longer index the
 *   glyph run. Widths are unaffected — those come from a probe carrying the
 *   property — but a Range measured by source offset is: WebKit resolves such
 *   offsets against the untransformed glyph count and reports a line short by
 *   the extra glyphs. Corrective reads therefore avoid Range on these
 *   segments, and skip the line outright where they cannot.
 * @property {number} [decorPx]
 *   Fixed boundary px (decoration and generated content) of ancestors at this
 *   segment. Layout width the text rects can't see (it sits on the clone,
 *   outside the segment span) — added to the corrective model like the
 *   edge-trim widths.
 * @property {Element} [decorEndOwner]
 *   Clone whose painted border edge closes `decorPx` on this segment.
 * @property {boolean} [cjk]
 *   Contains CJK text: rendered with `font-kerning: none` (and Chromium's
 *   text-spacing-trim disabled) so DOM advances equal the model's isolated
 *   cluster advances. Engines disagree between canvas and DOM on kana
 *   kerning — Chromium's DOM kerns pairs its canvas never measures, WebKit
 *   is the inverse — so cross-cluster kerning cannot be measured
 *   consistently; the model assumes solid setting (bete-gumi) and the
 *   renderer matches it.
 * @property {"none" | "space" | "hyphen" | "wbr"} joint
 *   What separates this segment from the previous one:
 *   "none" — same-line continuation (no break opportunity),
 *   "space" — line boundary at a space (bare text node, hangs at wrap),
 *   "hyphen" — line boundary at a hyphenation point (pseudo-hyphen +
 *     zero-width break span),
 *   "wbr" — zero-width line boundary (dash break or CJK), rendered as
 *     a break span whose ::after is a generated ZWSP.
 * @property {true} [jointFlat]
 *   Write that space joint with no advance of its own: it closes a line the
 *   float intrudes on. The character stays in the DOM — copies, find, and
 *   the accessibility tree read the same text — only the box it renders in
 *   is zero-width.
 *
 *   Chromium hangs a break space that overflows the band, as the other
 *   engines do, UNLESS a negative margin on the box opening the next line
 *   pulls the running position back inside: the space then counts against
 *   the band, the nowrap line after it cannot fit, and the whole line is set
 *   below the float at its narrow measure. Measured, a line is refused
 *   exactly when the room left in its band falls in `(space − |start
 *   margin|, space]` — never above, never below. Line starts protrude by
 *   precisely such a margin, and the room a line leaves beside a float is
 *   near a space often enough to matter: the safety pad and the closing
 *   glyph's hang both come out of its advance, and a line with no glue to
 *   stretch keeps whatever the model could not fill besides. A dropped line
 *   also stays dropped — the correction that would rescue it measures a line
 *   already as wide as its own narrow band asked for. A space with no
 *   advance to spend cannot open the window at any width.
 * @property {true} [jointVoid]
 *   This space joint stands for NO source character: it closes a line broken
 *   at an atomic object's junction, where the author wrote nothing at all.
 *
 *   It has to be a space, and this is the one place in the enhanced DOM where
 *   that is true. Measured, a line break between two adjacent objects — the
 *   pieces a rendered formula splits into — is honored in Firefox only at a
 *   `<wbr>` or a real space: the generated ZWSP that carries every other
 *   zero-width joint is ignored there, as is a real one, so a formula too
 *   wide for the measure would run straight past it. `<wbr>` is not an option
 *   (annotation tools inject their own text at one — see the hyphen joints).
 *
 *   Written flat, so it takes no advance the model did not price, and
 *   stripped from copies wherever it appears rather than only at a selection
 *   edge, because unlike every other joint space there is no author space
 *   underneath it.
 */

/**
 * A mandatory source break between independently laid-out segments. The
 * writer clones the real element so selection, copying, accessibility, and
 * inline ancestry retain native <br> semantics.
 *
 * @typedef {object} RenderHardBreak
 * @property {"hard-break"} kind
 * @property {Element} source
 * @property {readonly Element[]} ancestors
 */

/**
 * @typedef {RenderSegment | RenderHardBreak} RenderContent
 */

/**
 * Advance shed from a segment's terminal cluster: the terminal glyph's
 * physical hang, plus the wrap-safety pad unless a pseudo-hyphen carries that
 * instead (`hyphenLetterSpacingPx` already holds it, and the cluster must not
 * shed it twice). Positive means the writer gives that cluster a span of its
 * own — the one place the shed can live as reduced letter advance.
 */
function hangCarrierShed(seg) {
  return (
    (seg.physicalEndHangPx ?? 0) +
    (seg.hyphenLetterSpacingPx === undefined ? (seg.physicalPadPx ?? 0) : 0)
  );
}

/**
 * How the writer divides a segment that sheds advance from its terminal
 * cluster: the text before that cluster, the cluster carrying the shed, the
 * cluster right before it (whose pair kern the split drops), and the rest.
 *
 * Only collapsible source spaces are layout glue, so they are never the
 * carrier. Fixed-width Unicode separators are real box glyphs and can
 * themselves be the character whose full advance hangs at the line end — as
 * can the collapsible space hung with a trailing separator run, which is a
 * segment of its own and sits INSIDE the line box, ahead of the run it hangs
 * with. `terminal` is undefined only for an empty segment.
 */
function terminalSplit(text) {
  const clusters = graphemes(text);
  let end = clusters.length - 1;
  while (end > 0 && clusters[end] === " ") end--;
  const terminal = clusters[end];
  if (terminal === undefined) return { before: "", prev: undefined, terminal, after: "" };
  return {
    before: clusters.slice(0, end).join(""),
    prev: end > 0 ? clusters[end - 1] : undefined,
    terminal,
    after: clusters.slice(end + 1).join(""),
  };
}

/**
 * Provisional trailing-margin pad (px) each line carries from write time
 * until its measured correction runs: covers model drift (expansion
 * responds per glyph; canvas vs DOM variance, ≤ ~1.3px observed) so a
 * line can never re-wrap while its correction is deferred/parked.
 */
const WRAP_SAFETY_PAD_PX = 1.5;
/** Correct every line measuring above this window; lines shorter than it
 * are ragged by design (paragraph endings) and keep their provisional
 * margins. Wide enough to re-capture set lines sitting on the safety pad. */
const CORRECTION_WINDOW_PX = -(2 * WRAP_SAFETY_PAD_PX);
/** Physical slack retained beside a float. Firefox can reject an
 * exactly-equal later nowrap fragment after device-pixel rounding. */
const FLOAT_WRAP_SPARE_PX = 0.25;
/**
 * Layout slack a corrected line keeps when it holds an ATOMIC OBJECT.
 *
 * Every other line can be set to its measure exactly, because once corrected
 * there is nowhere inside it the engine may break: its spaces live inside
 * nowrap segments. An object's own two junctions are the exception — they sit
 * BETWEEN segments, where nowrap cannot reach and only a word joiner forbids
 * the break — so such a line is the one that can still lose its tail to a
 * rounding unit. Measured: a corrected line came out 0.0167px (Firefox's
 * 1/60px layout unit, left behind when a spacing correction rounds to nothing)
 * over its 440px measure, and Firefox moved everything after the formula to
 * the next line; a quarter pixel of margin put it back.
 *
 * Held in the line's SPACING, not in an end margin: a margin behind the
 * junction does not change the advance the engine measures at it. The line
 * therefore paints a quarter pixel inside the measure — below the sub-pixel
 * flushness the corrections themselves guarantee, and invisible beside the
 * hanging punctuation that routinely stands further out than that.
 */
const OBJECT_WRAP_SPARE_PX = 0.25;
const STYLE_ID = "justif-style";
/** U+2060 WORD JOINER: forbids a break at either of its sides, and is
 * stripped from copies by the clipboard cleanup like the ones segments.ts
 * writes at dash junctions. */
const WORD_JOINER = "\u2060";
const px = (v) => `${Math.round(v * 1000) / 1000}px`;

const generatedRule = (side) =>
  `.justif-generated-${side}::${side}{` +
  GENERATED_STYLE_PROPERTIES.map(
    (property, index) => `${property}:var(--j-${side[0]}-${index})!important`,
  ).join(";") +
  "}";

const GENERATED_RESET_RULE =
  ".justif-generated-before::before,.justif-generated-after::after{" +
  "display:inline!important;position:static!important;float:none!important;" +
  "direction:inherit!important;writing-mode:horizontal-tb!important;" +
  "vertical-align:baseline!important;text-transform:none!important;" +
  "transform:none!important;scale:none!important;rotate:none!important;" +
  "translate:none!important;margin:0!important;" +
  "animation:none!important;transition:none!important}";

const SHEET_TEXT =
  // Emergency-break licences are neutralized on the paragraph too, but
  // Firefox resolves them from the element AT the break point, so the
  // paragraph reset alone leaves it breaking whenever an author rule grants
  // one closer in — `!important`, or a nested inline the segments are cloned
  // into (`a{overflow-wrap:break-word}`). This rule is what covers Firefox
  // in those cases; Chromium consults the block container and ignores it.
  ".justif-seg,.justif-hyphen,.justif-break{overflow-wrap:normal;word-break:normal;line-break:auto}" +
  ".justif-seg{white-space:nowrap}" +
  // A scaled segment's glyphs (see RenderSegment.scale). An inline-block is a
  // block container, so it would take the paragraph's indent and Safari's
  // hanging punctuation for its own first line.
  ".justif-scale{display:inline-block;transform-origin:0 0;text-indent:0;hanging-punctuation:none}" +
  '.justif-generated-weld-start::before{content:"\u2060";letter-spacing:0!important}' +
  '.justif-scale-weld::before{content:"\u2060";letter-spacing:0!important}' +
  '.justif-generated-weld-end::after{content:"\u2060";letter-spacing:0!important}' +
  '.justif-generated-outer-weld::before{content:"\u2060";letter-spacing:0!important}' +
  "[data-justif]::before,[data-justif]::after{content:none!important}" +
  ".justif-generated-before-none::before{content:none!important}" +
  ".justif-generated-after-none::after{content:none!important}" +
  GENERATED_RESET_RULE +
  generatedRule("before") +
  generatedRule("after") +
  '.justif-soft-break::after{content:"\\A";white-space:pre}' +
  // The break space beside a float, written with neither advance nor
  // leading (see RenderSegment.jointFlat). It still breaks: a space is a
  // break opportunity whatever it measures.
  ".justif-joint{font-size:0;line-height:0}" +
  // Once the source letter is a real float, Firefox retargets the
  // paragraph pseudo to the first normal-flow letter. Neutralize that
  // second pseudo; the real float carries the snapshotted author styles.
  "[data-justif-dropcap]::first-letter{all:unset!important}" +
  // nowrap on the hyphen carrier too, and it is the broadest of these
  // defenses: it is the only one that stops Chromium breaking between a
  // segment and the hyphen glyph ending the same line when the licence
  // reaches the break point past the resets above — an author `!important`,
  // or a rule on a nested inline. The wanted break stays on the following
  // `.justif-break`, outside this element.
  '.justif-hyphen{white-space:nowrap}.justif-hyphen::after{content:"-"}' +
  // Applied around a re-read, which has to read author values back the moment it
  // writes them — and a transitioning property computes as its OLD value until
  // its transition ends (see suppressTransitions). A class, not an inline
  // declaration: this must not touch the style attribute justif saves and
  // restores on the author's behalf.
  ".justif-no-transition{transition-property:none!important}" +
  // Zero-width joints carry their break opportunity as a generated ZWSP
  // instead of a <wbr>: DOM-walking annotation tools treat unrecognized
  // elements as word separators, splitting the hyphenated word a quote
  // must match. A bare hyphen-letter boundary is NOT sufficient in its
  // place: Firefox follows UAX14 in refusing to break a hyphen-digit
  // pair, so the ZWSP stays load-bearing.
  '.justif-break::after{content:"\u200B"}' +
  // A generated WORD JOINER preserves source text while suppressing the
  // fixed separator's native break at an unchosen same-line boundary.
  '.justif-weld-end::after{content:"\u2060"}' +
  '@supports (content:"-" / ""){.justif-hyphen::after{content:"-" / ""}' +
  '.justif-break::after{content:"\u200B" / ""}' +
  '.justif-weld-end::after{content:"\u2060" / ""}' +
  '.justif-generated-weld-start::before{content:"\u2060" / ""}' +
  '.justif-scale-weld::before{content:"\u2060" / ""}' +
  '.justif-generated-weld-end::after{content:"\u2060" / ""}' +
  '.justif-generated-outer-weld::before{content:"\u2060" / ""}}';

/**
 * Pin rendered text to the CSS font size. iOS Safari's automatic text
 * autosizing is a post-CSS multiplier that can change after measurement and
 * can differ between the nowrap fragments that make up adjacent lines.
 * Inline !important is intentional: these metrics are as load-bearing as the
 * emitted px spacing, and neither a more-specific host rule nor a declaration
 * on an intervening cloned element may change them after measurement.
 */
/**
 * The pair, as data. Both spellings are the same property where each is
 * recognized, so a caller that records what it writes over has to read the
 * author's values for both BEFORE writing either (see maskAuthorStyles).
 */
const TEXT_AUTOSIZING_DECLARATIONS = [
  ["-webkit-text-size-adjust", "100%"],
  ["text-size-adjust", "100%"],
];

function disableTextAutosizing(el) {
  for (const [property, value] of TEXT_AUTOSIZING_DECLARATIONS) {
    el.style.setProperty(property, value, "important");
  }
}

/** Roots (documents and shadow roots) that already carry the sheet. */
const styledRoots = new WeakSet();

/**
 * Install the segment rules at the paragraph's ROOT — the document, or the
 * shadow root it lives in (document-level styles don't pierce shadow
 * boundaries; without `.justif-seg{white-space:nowrap}` the entire line
 * model silently collapses). Constructable stylesheets are preferred: they
 * also work under a strict Content-Security-Policy, where an injected
 * inline `<style>` element is blocked by `style-src` without
 * 'unsafe-inline'. The `<style>` element is only the legacy fallback
 * (pre-2023 engines without adoptedStyleSheets).
 */
function ensureStylesheet(root) {
  if (styledRoots.has(root)) return;
  // Duck-typed, not instanceof: an iframe's document is another realm's
  // Document and instanceof would misclassify it.
  const isDoc = root.nodeType === 9; /* DOCUMENT_NODE */
  const doc = isDoc ? root : root.ownerDocument;
  const win = doc.defaultView;
  if (win !== null && "adoptedStyleSheets" in root) {
    try {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(SHEET_TEXT);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      styledRoots.add(root);
      return;
    } catch {
      /* same-realm constraint or frozen list: fall through to <style> */
    }
  }
  if (isDoc && doc.getElementById(STYLE_ID) !== null) {
    styledRoots.add(root);
    return;
  }
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = SHEET_TEXT;
  (isDoc ? doc.head : root).append(style);
  styledRoots.add(root);
}

/**
 * See RenderSegment.scale.
 *
 * @typedef {object} SegmentScale
 * @property {number} factor
 * @property {number} glyphPx
 *   Unscaled advance of the glyphs inside the inline-block, without the
 *   author's letter- and word-spacing: what its end margin is derived from.
 * @property {number} graphemes
 *   Characters inside the inline-block that take letter-spacing. 0 when the
 *   segment is only edge spaces, and then nothing is wrapped or scaled.
 * @property {number} separators
 *   Characters inside the inline-block that take word-spacing.
 * @property {boolean} rtl
 *   Scale from the right edge: the paragraph is right-to-left.
 */

/**
 * @typedef {object} LineEntry
 * @property {HTMLElement} el
 * @property {RenderSegment | null} seg
 * @property {HTMLElement} marginEndEl
 * @property {HTMLElement} [paintEndEl]
 *   Closing decorated-inline clone, when its border edge is the line's
 *   physical painted end even though it carries no protrusion margin.
 * @property {HTMLElement} [scaleEl]
 *   The inline-block holding the segment's scaled glyphs (see
 *   RenderSegment.scale).
 */

/**
 * A paragraph whose segments are in the DOM but whose measured wrap
 * guarantee has not run yet — the handle this module hands to
 * ./line-corrections.js. Produce with `writeParagraph`, then batch any number
 * of these through `measureCorrections` (reads) + `applyCorrections`
 * (writes): interleaving the phases per paragraph would force a full layout
 * per paragraph, batching costs one for the whole flush.
 *
 * @typedef {object} PendingParagraph
 * @property {Document} doc
 * @property {HTMLElement} paragraph
 * @property {LineEntry[][]} lineElements
 * @property {readonly number[]} lineWidths
 *   Target width per line (index-aligned with lineElements): lines under
 *   a text-indent have a different measure than the rest.
 * @property {number} contentWidth
 *   Content width the paragraph had before its segment DOM was installed.
 *   Enhancement may change line breaks and height, never its own measure.
 * @property {number} physicalFitLines
 *   Leading lines whose coordinate edge depends on a float. Correct these
 *   from their measured physical width rather than the paragraph edge.
 * @property {Element | null} renderedFloat
 *   Live deep clone of an authored leading float, when present.
 * @property {HTMLElement | null} floatSource
 *   Reconstructed source for a floated `::first-letter`, wherever its
 *   authored inline ancestry places it.
 * @property {readonly { clone: HTMLElement; snapshots: readonly [ GeneratedText | null, GeneratedText | null ]; }[]} generatedOwners
 *   Reconstructed pseudo owners checked against the scan before correction.
 */

/** Write phase: build and install the segment DOM. No layout reads. */
function writeParagraph(
  p,
  contents,
  lineWidths,
  contentWidth,
  physicalFitLines = 0,
  leadingFloat,
  /** The float this paragraph is already rendering, from the previous patch.
   * Kept in place rather than re-cloned: a resize drag patches once per
   * frame, and a fresh clone each time would restart the float's CSS
   * transitions and image decode, drop listeners the page attached to it,
   * and blur anything focused inside it. */
  previousFloat,
  generated = new Map(),
) {
  const doc = p.ownerDocument;
  const root = p.getRootNode();
  ensureStylesheet(
    root.nodeType === 9 || (root.nodeType === 11 && "host" in root)
      ? root
      : doc,
  );
  /** Per intended line: its visual elements (with their segment data);
   * the last one takes the corrective margin. */
  const lineElements = [[]];
  /** Installed only after the fragment itself succeeds, so a failed write
   * never points an atomic model at a detached provisional clone. */
  const atomicBindings = [];
  const generatedOwners = [];

  const fragment = doc.createDocumentFragment();
  let renderedFloat = null;
  /** The reused float, still attached to `p` — so the install below has to
   * replace its FOLLOWING siblings rather than every child. */
  let keptFloat = null;
  if (leadingFloat !== undefined) {
    // The enhanced DOM always opens with the trivia then the float, so a
    // still-attached float from the previous patch is already in position
    // together with its trivia: only what follows needs rewriting.
    if (previousFloat != null && previousFloat.parentNode === p) {
      keptFloat = previousFloat;
      renderedFloat = previousFloat;
    } else {
      for (const node of leadingFloat.leadingTrivia) fragment.append(node.cloneNode(true));
      renderedFloat = leadingFloat.source.cloneNode(true);
      fragment.append(renderedFloat);
    }
  }
  // One clone per source element for the whole paragraph: segments of the
  // same source element are contiguous, so a plain stack suffices and
  // elements never need duplicating (ids, tab stops, and accessible names
  // stay singular).
  const stack = [];
  const containerAt = (depth) =>
    depth === 0 ? fragment : stack[depth - 1].clone;

  const commonDepth = (chain) => {
    let i = 0;
    while (i < stack.length && i < chain.length && stack[i].src === chain[i]) i++;
    return i;
  };

  const generatedWeld = () => {
    const weld = doc.createElement("span");
    weld.className = "justif-generated-outer-weld";
    weld.ariaHidden = "true";
    return weld;
  };

  const closeTo = (depth) => {
    while (stack.length > depth) {
      const entry = stack.pop();
      if (entry.weldAfter) entry.clone.after(generatedWeld());
    }
  };

  const pinGenerated = (clone, side, snapshot) => {
    if (snapshot === null) {
      clone.classList.add(`justif-generated-${side}-none`);
      return;
    }
    clone.classList.add(`justif-generated-${side}`);
    for (let index = 0; index < snapshot.style.length; index++) {
      clone.style.setProperty(`--j-${side[0]}-${index}`, snapshot.style[index]);
    }
  };

  const containerFor = (chain) => {
    let depth = commonDepth(chain);
    closeTo(depth);
    for (; depth < chain.length; depth++) {
      const src = chain[depth];
      const snapshots = generated.get(src);
      const parent = containerAt(depth);
      if (snapshots?.[0] !== null && snapshots?.[0] !== undefined) {
        parent.append(generatedWeld());
      }
      const clone = src.cloneNode(false);
      if (snapshots !== undefined) {
        pinGenerated(clone, "before", snapshots[0]);
        pinGenerated(clone, "after", snapshots[1]);
        generatedOwners.push({ clone, snapshots });
      }
      parent.append(clone);
      stack.push({ src, clone, weldAfter: snapshots?.[1] != null });
    }
    return containerAt(chain.length);
  };

  const cloneFor = (src, chain) => {
    if (src === undefined) return undefined;
    const depth = chain.indexOf(src);
    return depth < 0 ? undefined : (stack[depth]?.clone);
  };

  /** Adds an entry to the current line. An inline-block holding scaled glyphs
   * (see RenderSegment.scale) is a break opportunity on both sides, where the
   * text around it would not be: measured, a line set to its measure broke
   * between two scaled segments. So an entry that meets one mid-line is
   * welded to what comes before it.
   *
   * A line's first entry is welded only when it is scaled and follows a
   * zero-width joint (a hyphen or a dash break), and there the weld is what
   * lets the joint break at all. Firefox decides a break before an
   * inline-block by the white-space of the inline holding it, which is the
   * nowrap segment, and ignores the generated ZWSP before it: measured, the
   * line after every such hyphen stayed on the hyphen's line and painted
   * over it. A word joiner at the segment's start puts text before the
   * inline-block, and the break after a ZWSP survives it (UAX14 rules on ZW
   * before WJ) in Firefox and Chromium alike. A space joint needs none: both
   * break there before an inline-block as they are. */
  const pushEntry = (entry) => {
    const line = lineElements[lineElements.length - 1];
    const prev = line[line.length - 1];
    if (
      prev !== undefined
        ? entry.scaleEl !== undefined || prev.scaleEl !== undefined
        : entry.scaleEl !== undefined &&
          (entry.seg.joint === "hyphen" || entry.seg.joint === "wbr")
    ) {
      entry.el.classList.add("justif-scale-weld");
    }
    line.push(entry);
  };

  let prevContainer = fragment;
  let floatSource = null;
  const segments = contents.filter(
    (content) => !("kind" in content),
  );
  const floatBaseStyle = new Map(
    segments.find((segment) => segment.floatedStyle !== undefined)?.floatedStyle ?? [],
  );
  const floatInnerProperties = new Set(
    segments.flatMap((segment) =>
      (segment.floatedInnerStyle ?? []).map(([property]) => property),
    ),
  );
  let lastWasHardBreak = false;
  for (const content of contents) {
    if ("kind" in content) {
      const container = containerFor(content.ancestors);
      container.append(content.source.cloneNode(false));
      prevContainer = container;
      lineElements.push([]);
      lastWasHardBreak = true;
      continue;
    }
    const segment = content;
    lastWasHardBreak = false;
    if (segment.joint === "hyphen") {
      const hyphen = doc.createElement("span");
      hyphen.className = "justif-hyphen";
      disableTextAutosizing(hyphen);
      // The line's trailing protrusion margin must sit AFTER the hyphen —
      // on the preceding text segment it would pull the hyphen glyph back
      // into the word it belongs to. (RTL paragraphs never hyphenate, so
      // this path is LTR-only in practice; logical margins keep it
      // direction-correct regardless.)
      const entries = lineElements[lineElements.length - 1];
      const prevEntry = entries[entries.length - 1];
      if (prevEntry !== undefined && prevEntry.marginEndEl.style.marginInlineEnd !== "") {
        hyphen.style.marginInlineEnd = prevEntry.marginEndEl.style.marginInlineEnd;
        prevEntry.marginEndEl.style.marginInlineEnd = "";
      }
      // Beside a float the hyphen's optical hang is removed from its
      // physical advance rather than carried in the margin above (see
      // RenderSegment.hyphenEndHangPx).
      if (prevEntry?.seg?.hyphenLetterSpacingPx !== undefined) {
        hyphen.style.letterSpacing = px(prevEntry.seg.hyphenLetterSpacingPx);
      }
      prevContainer.append(hyphen);
      pushEntry({ el: hyphen, seg: null, marginEndEl: hyphen });
    }
    if (segment.joint !== "none") {
      lineElements.push([]);
      // The joint lives at the deepest container common to both sides, so a
      // break inside a link keeps its space/wbr inside the link.
      const depth = Math.min(commonDepth(segment.ancestors), stack.length);
      closeTo(depth);
      const container = containerAt(depth);
      if (segment.joint === "space") {
        const space = doc.createTextNode(" ");
        if (segment.jointFlat !== true && segment.jointVoid !== true) {
          container.append(space);
        } else {
          // Beside a float the break space is written without an advance
          // (see RenderSegment.jointFlat). Its leading goes with it: a
          // zero-size box still takes the inherited line-height, half of it
          // below a baseline it has nothing hanging under, which would
          // deepen every line box on the float's side of the paragraph.
          // An object junction's space is written the same way, for the
          // same reason and one more: the model priced no advance there
          // (see RenderSegment.jointVoid).
          const flat = doc.createElement("span");
          flat.className =
            segment.jointVoid === true ? "justif-joint justif-joint-void" : "justif-joint";
          flat.append(space);
          container.append(flat);
        }
      } else {
        // Zero-width break opportunity via generated content, not a <wbr>
        // element and not a ZWSP text node (see SHEET_TEXT): the text
        // layer — selection, clipboard, find-in-page — stays byte-identical
        // to the source.
        const brk = doc.createElement("span");
        brk.className = "justif-break";
        container.append(brk);
      }
      if (segment.jointFlat) {
        const softBreak = container.appendChild(doc.createElement("span"));
        softBreak.className = "justif-soft-break";
        softBreak.ariaHidden = "true";
      }
    }

    const container = containerFor(segment.ancestors);
    if (segment.floatedPrefix !== undefined) {
      if (floatSource === null) {
        floatSource = doc.createElement("span");
        floatSource.className = "justif-float-source";
        disableTextAutosizing(floatSource);
        for (const [property, value] of segment.floatedStyle ?? []) {
          floatSource.style.setProperty(property, value);
        }
        container.append(floatSource);
      }
      if (floatInnerProperties.size === 0) {
        floatSource.append(doc.createTextNode(segment.floatedPrefix));
      } else {
        const innerStyle = new Map(segment.floatedInnerStyle ?? []);
        const fragment = doc.createElement("span");
        fragment.className = "justif-float-fragment";
        // The real float is nested under the first source run's cloned
        // ancestors. For every property any floated run overrides, later
        // fragments must either apply their own override or reset to the
        // snapshotted pseudo value instead of inheriting that first run.
        for (const property of floatInnerProperties) {
          const value = innerStyle.get(property) ?? floatBaseStyle.get(property);
          if (value !== undefined) fragment.style.setProperty(property, value);
        }
        fragment.append(doc.createTextNode(segment.floatedPrefix));
        floatSource.append(fragment);
      }
    }
    if (segment.atomic !== undefined) {
      const el = doc.createElement("span");
      el.className = "justif-seg";
      disableTextAutosizing(el);
      const clone = segment.atomic.box.source.cloneNode(true);
      // Pinned on the CLONE, not on this segment: the segment must stay
      // nowrap (it is a line fragment like any other), while the object
      // inside it has to lay out under the values it was measured under.
      for (const [property, value] of segment.atomic.box.style) {
        clone.style?.setProperty(property, value);
      }
      atomicBindings.push({ box: segment.atomic.box, clone });
      if (segment.atomic.weldStart) el.append(WORD_JOINER);
      el.append(clone);
      if (segment.atomic.weldEnd) el.append(WORD_JOINER);
      // Margins and their carriers work exactly as they do for text: a
      // painted inline opening or closing on this object owns the edge.
      const marginStartEl = cloneFor(segment.marginStartOwner, segment.ancestors) ?? el;
      const marginEndEl = cloneFor(segment.marginEndOwner, segment.ancestors) ?? el;
      const paintEndEl = cloneFor(segment.decorEndOwner, segment.ancestors);
      if (segment.marginStartPx !== 0) {
        marginStartEl.style.marginInlineStart = px(segment.marginStartPx);
      }
      if (segment.marginEndPx !== 0) marginEndEl.style.marginInlineEnd = px(segment.marginEndPx);
      container.append(el);
      prevContainer = container;
      pushEntry({
        el,
        seg: segment,
        marginEndEl,
        paintEndEl,
      });
      continue;
    }
    // A first-letter range can consume a whole styling run. Its source text
    // still belongs in the cloned DOM, but there is no normal-flow segment
    // to measure or correct for that run.
    if (segment.text.length === 0) {
      prevContainer = container;
      continue;
    }
    const el = doc.createElement("span");
    el.className = [
      "justif-seg",
      segment.weldEnd === true ? "justif-weld-end" : "",
      segment.generatedWeldStart === true ? "justif-generated-weld-start" : "",
      segment.generatedWeldEnd === true ? "justif-generated-weld-end" : "",
    ].filter(Boolean).join(" ");
    disableTextAutosizing(el);
    // A scaled segment's spacing is written divided by its factor, which the
    // transform multiplies it by again (see RenderSegment.scale).
    const scale =
      segment.scale !== undefined && segment.scale.graphemes > 0 ? segment.scale : undefined;
    const k = scale?.factor ?? 1;
    // Always written (even "0px"): an inherited word-spacing from ancestor
    // CSS must not leak into a segment whose computed adjustment is zero.
    el.style.wordSpacing = px(segment.wordSpacingPx / k);
    if (segment.letterSpacingPx !== null) {
      el.style.letterSpacing = px(segment.letterSpacingPx / k);
      if (segment.fontFeatureSettings !== undefined) {
        el.style.fontFeatureSettings = segment.fontFeatureSettings;
      }
    } else if (k !== 1 && segment.resolvedLetterSpacingPx !== 0) {
      el.style.letterSpacing = px(segment.resolvedLetterSpacingPx / k);
    }
    if (segment.isolateShaping === true) el.style.unicodeBidi = "isolate";
    if (segment.scale === undefined && segment.fontStretchPct !== 100) {
      el.style.fontStretch = `${Math.round(segment.fontStretchPct * 100) / 100}%`;
    }
    const marginStartEl = cloneFor(segment.marginStartOwner, segment.ancestors) ?? el;
    const marginEndEl = cloneFor(segment.marginEndOwner, segment.ancestors) ?? el;
    const paintEndEl = cloneFor(segment.decorEndOwner, segment.ancestors);
    if (segment.marginStartPx !== 0) {
      marginStartEl.style.marginInlineStart = px(segment.marginStartPx);
    }
    if (segment.marginEndPx !== 0) marginEndEl.style.marginInlineEnd = px(segment.marginEndPx);
    if (segment.cjk === true) {
      // Match the measurement model (isolated cluster advances, no
      // cross-cluster kerning — see RenderSegment.cjk).
      el.style.fontKerning = "none";
      // Chromium-only: its DOM trims fullwidth punctuation pairs by
      // default (text-spacing-trim: normal) while its canvas doesn't;
      // space-all disables the trim. A no-op in other engines.
      el.style.setProperty("text-spacing-trim", "space-all");
    }
    // What holds the text: the segment, or for a scaled one the inline-block
    // between its edge spaces.
    let host = el;
    let text = segment.text;
    let scaleEl;
    if (scale !== undefined) {
      const { lead, trail } = segment.edgeTrim;
      scaleEl = doc.createElement("span");
      scaleEl.className = "justif-scale";
      scaleEl.style.transform = `scaleX(${k})`;
      if (scale.rtl) scaleEl.style.transformOrigin = "100% 0";
      if (lead > 0) el.append(text.slice(0, lead));
      el.append(scaleEl);
      if (trail > 0) el.append(text.slice(text.length - trail));
      host = scaleEl;
      text = text.slice(lead, text.length - trail);
    }
    const shedPx = hangCarrierShed(segment);
    let terminalKernPx = 0;
    if (shedPx > 0) {
      const { before, terminal, after } = terminalSplit(text);
      if (terminal === undefined) host.textContent = text;
      else {
        host.append(before);
        const span = doc.createElement("span");
        span.className = "justif-hanging-end";
        span.style.letterSpacing = px((segment.resolvedLetterSpacingPx - shedPx) / k);
        // Take the pair kern this boundary costs out of the engine's hands
        // and put it back as layout (see RenderSegment.terminalKernPx).
        if (segment.terminalKernPx !== undefined) {
          span.style.fontKerning = "none";
          span.style.marginInlineStart = px(segment.terminalKernPx / k);
          terminalKernPx = segment.terminalKernPx;
        }
        span.textContent = terminal;
        host.append(span, after);
      }
    } else host.textContent = text;
    if (scaleEl !== undefined) {
      // The transform leaves layout alone, so the inline-block still takes its
      // unscaled advance: this margin makes up the difference. Modeled, since
      // nothing can be measured yet; it errs by the factor's distance from 1
      // times the model's own error.
      const spacingPx =
        scale.separators * segment.wordSpacingPx +
        scale.graphemes * segment.resolvedLetterSpacingPx -
        shedPx +
        terminalKernPx;
      scaleEl.style.marginInlineEnd = px((k - 1) * (scale.glyphPx + spacingPx / k));
    }
    container.append(el);
    prevContainer = container;
    pushEntry({
      el,
      seg: segment,
      marginEndEl,
      paintEndEl,
      scaleEl,
    });
  }

  closeTo(0);

  // A trailing <br> terminates the current line but does not create another
  // line box after itself. Consecutive breaks retain all preceding empty
  // entries, so <br><br> still contributes two native-height lines.
  if (lastWasHardBreak) lineElements.pop();
  if (keptFloat === null) p.replaceChildren(fragment);
  else {
    while (keptFloat.nextSibling !== null) keptFloat.nextSibling.remove();
    p.append(fragment);
  }
  for (const { box, clone } of atomicBindings) box.rendered = clone;
  return {
    doc,
    paragraph: p,
    lineElements,
    lineWidths,
    contentWidth,
    physicalFitLines,
    renderedFloat,
    floatSource,
    generatedOwners,
  };
}

//#endregion

//#region dom/paragraph-state

/**
 * The per-paragraph record the controller keeps, and the style bookkeeping that
 * goes with it.
 *
 * Justif writes inline declarations over the author's own, and every one has to
 * be givable back exactly as it was — their inline value, their `!important`,
 * or nothing at all. That is what makes this a vocabulary rather than a grab
 * bag: `ParaState` holds what was covered up, and the functions here are the
 * only sanctioned ways to cover and uncover it.
 */

/**
 * @typedef {object} ParaPart
 * @property {ParagraphItems} para
 * @property {HardBreak | null} breakAfter
 */

/**
 * One property justif has written over, with what the author had there.
 *
 * @typedef {object} MaskedDeclaration
 * @property {string} property
 * @property {boolean} inKey
 *   Does the style key read this property? Only those have to be lifted to
 *   compare against the author's value, and lifting is not free: writing
 *   `text-align` or the autosizing opt-out back and forth dirties layout, so a
 *   check that lifted everything cost a forced layout and ~10ms per 400
 *   paragraphs where the reads alone cost 0.3ms.
 * @property {string} ours
 *   The value justif wrote, so a later author write can be recognized: if the
 *   property no longer holds this, the author has taken it back and there is
 *   nothing left to lift.
 * @property {string} oursPriority
 *   Priority justif wrote it with — "important" for the autosizing opt-out,
 *   whose whole point is that no author rule may override it after
 *   measurement. Putting it back without this would quietly demote it.
 * @property {string} author
 *   The author's own inline declaration, "" when they had none.
 * @property {string} authorPriority
 */

/**
 * @typedef {object} ParaState
 * @property {symbol} owner
 *   The controller that owns this enhancement (guards zombie observers).
 * @property {DocumentFragment} original
 * @property {string | null} originalStyleAttr
 * @property {ParagraphScan} scan
 * @property {RunMetrics[]} runsMetrics
 * @property {Map<string, FontSpec>} specByKey
 * @property {ParaPart[]} parts
 * @property {number} width
 * @property {string} lastPatch
 *   Fingerprint of the last patch, to skip no-op re-renders.
 * @property {boolean} enhanced
 * @property {Element | null} renderedFloat
 *   Live clone of an authored leading float while enhanced.
 * @property {number | null} nativeIndent
 *   The `text-indent` px value written while this paragraph sets natively on
 *   one line (author indent minus its line-start hang); null when none is
 *   applied. Stored as WRITTEN, so a percentage indent re-resolving across a
 *   resize is caught even though the hang itself is unchanged.
 * @property {number} [observedInline]
 *   Last inline size the ResizeObserver reported for this paragraph, so a
 *   notification carrying no inline-size change costs nothing to dismiss.
 *   Untransformed CSS pixels: only ever compared with its own previous value,
 *   never with a measure (see `contentWidthOf`).
 * @property {MaskedDeclaration[]} masked
 *   Inline declarations of justif's that sit on a property `rescan()`'s
 *   comparison reads—`hyphens`, a one-line hang's `text-indent`, and an
 *   intrinsic-size repair's `min-width` or `contain`. An inline declaration outranks the
 *   author's stylesheet, so the author's current value is invisible until each
 *   of these is lifted (`authorStyleKeys`).
 */

/** Enhancement state is shared so unjustify() works from anywhere; each
 * state carries the owner of the controller that created it. */
const states = new WeakMap();

/** Restore an inline style attribute exactly after CSSOM writes. Chromium can
 * rematerialize `style=""` when an element whose CSSStyleDeclaration handled
 * text-size-adjust is later cloned, even after removeAttribute(). Resetting
 * the attribute first severs that stale declaration before removal. */
function restoreStyleAttribute(el, style) {
  if (style === null) {
    el.setAttribute("style", "");
    el.removeAttribute("style");
  } else {
    el.setAttribute("style", style);
  }
}

/**
 * Of the declarations the enhancement writes, the ones `paragraphStyleKey` and
 * `styleKeyNow` read — so the ones whose author value has to be uncovered before
 * a comparison means anything. Everything else justif writes is invisible to the
 * key, and lifting it would be pure cost.
 *
 * `text-size-adjust` is deliberately NOT here even though it can move a computed
 * `font-size` on engines that autosize text: it is written on every enhanced
 * paragraph and read back on every check, so both sides of the comparison see it
 * consistently, and lifting it would both dirty layout and make the two sides
 * disagree.
 */
const KEY_PROPERTIES = new Set([
  "hyphens",
  "-webkit-hyphens",
  "text-indent",
  "min-width",
  "contain",
]);

/** Selects the rule in justif's stylesheet that turns transitions off for the
 * duration of a re-read (see `suppressTransitions`). */
const NO_TRANSITION_CLASS = "justif-no-transition";

/**
 * Write an inline declaration that covers an author value `rescan()` reads,
 * remembering what was underneath. Re-writing a property justif already owns
 * (a one-line hang whose indent changed) updates what to recognize later,
 * without forgetting the author's original.
 */
function maskAuthorStyle(p, state, property, value, priority = "") {
  maskAuthorStyles(p, state, [[property, value]], priority);
}

/**
 * The same, for declarations that have to be recorded as a GROUP: every author
 * value is read before any of them is written.
 *
 * That ordering is the whole point where two of the properties are one property.
 * `-webkit-hyphens` and `hyphens` are aliases, so masking them one after the other
 * reads the first write back as the author's own value for the second — and the
 * comparison then puts justif's value back as though the author had asked for it,
 * leaving native hyphenation on and the paragraph unable to notice its own state.
 */
function maskAuthorStyles(p, state, declarations, priority = "") {
  const authored = declarations.map(([property]) => ({
    author: p.style.getPropertyValue(property),
    authorPriority: p.style.getPropertyPriority(property),
  }));
  for (const [index, [property, value]] of declarations.entries()) {
    const existing = state.masked.find((mask) => mask.property === property);
    if (existing === undefined) {
      state.masked.push({
        property,
        inKey: KEY_PROPERTIES.has(property),
        ours: value,
        oursPriority: priority,
        ...authored[index],
      });
    } else {
      existing.ours = value;
      existing.oursPriority = priority;
    }
    p.style.setProperty(property, value, priority);
  }
}

/**
 * Has the author written to this paragraph's style attribute since justif saved a
 * copy of it? Asked once justif's own declarations are off, and compared as
 * SERIALIZATIONS: the saved copy is the author's original text, which need not
 * equal its own round trip, so comparing it to the live attribute directly would
 * call every paragraph edited.
 */
function authorRewroteStyleAttribute(p, saved) {
  const probe = p.ownerDocument.createElement("span");
  if (saved !== null) probe.setAttribute("style", saved);
  return declarationSet(probe.style) !== declarationSet(p.style);
}

/**
 * A style attribute's declarations as one order-independent string.
 *
 * Not its serialization: re-setting a property moves it to the end of the list, so
 * taking justif's declarations off — which puts an author value back where there
 * was one — reorders what it touched, and comparing text would then report every
 * such paragraph as rewritten.
 */
function declarationSet(style) {
  const declarations = [];
  for (let index = 0; index < style.length; index++) {
    const property = style.item(index);
    declarations.push(
      `${property}:${style.getPropertyValue(property)}:${style.getPropertyPriority(property)}`,
    );
  }
  return declarations.sort().join(";");
}

/**
 * Undo justif's own inline declarations, one property at a time, leaving every
 * other declaration exactly as it stands — including any the author has written
 * since the enhancement landed. When `property` is provided, remove only that
 * temporary probe and retain ownership records for every other declaration.
 *
 * The alternative, restoring the whole style attribute from the saved copy, is
 * what `destroy()` wants (byte-for-byte, so a fallback declaration pair or a
 * property the engine does not parse survives) but not what a re-read wants: it
 * would revert an author's later inline edit rather than honour it.
 */
function unmaskAuthorStyle(p, state, property) {
  const kept = [];
  for (const mask of state.masked) {
    if (property && mask.property !== property) {
      kept.push(mask);
      continue;
    }
    // Already the author's again: they have written this property since, so
    // there is nothing of ours here to take back.
    if (p.style.getPropertyValue(mask.property) !== mask.ours) continue;
    if (mask.author === "") p.style.removeProperty(mask.property);
    else p.style.setProperty(mask.property, mask.author, mask.authorPriority);
  }
  state.masked = kept;
}

/** The author's own first-line indent in px. Percentage indents resolve
 * against the LIVE width (a scan-time resolution goes stale across
 * resizes). */
function firstLineIndentPx(state) {
  return state.scan.textIndentPct !== null
    ? state.scan.textIndentPct * state.width
    : state.scan.textIndent;
}

/** Forget a native one-line hang. Undoing the declarations themselves is the
 * caller's, by whichever route it restores author styling. */
function forgetNativeHang(state) {
  if (state.nativeIndent === null) return false;
  state.nativeIndent = null;
  return true;
}

/** Drop the inline `text-indent` hang written for a native one-line
 * paragraph, restoring the author's style attribute byte-for-byte. Only ever
 * applied while `enhanced` is false, so this restoration cannot clobber the
 * enhancement's own declarations — promotion clears it first. */
function clearNativeHang(p, state) {
  if (!forgetNativeHang(state)) return false;
  state.masked = [];
  restoreStyleAttribute(p, state.originalStyleAttr);
  return true;
}

/**
 * Hanging punctuation for a paragraph left in native rendering: its opening
 * mark still owes the margin its hang — a paragraph whose opener sits flush
 * beside neighbours whose openers hang reads as a ragged left edge (issue
 * #14) — and a negative `text-indent` buys exactly that without the DOM
 * rewrite the one-line fast path exists to avoid. `text-indent` is line-START
 * relative, hanging into the right margin in an RTL paragraph, and it must
 * carry the author's own first-line indent because an inline declaration
 * replaces it. The same computed hang is used by the enhanced path.
 */
function nativeHangIndent(state, hangPx) {
  // This hang costs an inline style on the author's own element, so it has to
  // earn it: measured protrusion gives most letters a fraction of a pixel, which
  // no reader can see at a line start but which would rewrite the style
  // attribute of every short paragraph on the page. It applies to fallback
  // values too, where it drops the 50‰ letters (an 'A' at 16px is ~0.55px):
  // the threshold is about what a reader can see, not where the number came
  // from.
  if (hangPx < state.scan.specs[state.scan.baseSpec].sizePx * 0.04) {
    return null;
  }
  return Number((firstLineIndentPx(state) - hangPx).toFixed(3));
}

function applyNativeHang(p, state, indent) {
  if (indent === null) return clearNativeHang(p, state);
  if (indent === state.nativeIndent) return false;
  state.nativeIndent = indent;
  maskAuthorStyle(p, state, "text-indent", `${indent}px`);
  // Neutralized for the same reason as in beginEnhancement: a CSS
  // hanging-punctuation hang would compound with this one.
  maskAuthorStyle(p, state, "hanging-punctuation", "none");
  return true;
}

/** Add inline-axis size containment without discarding any containment the
 * author already requested. The shorthand aliases cannot be combined with
 * other values, so expand `content` before adding the missing component. */
function withInlineSizeContainment(authorContain) {
  if (authorContain === "strict" || authorContain.includes("size")) return authorContain;
  if (authorContain === "content") return "inline-size layout style paint";
  return !authorContain || authorContain === "none"
    ? "inline-size"
    : `${authorContain} inline-size`;
}

/** Put a managed paragraph back into its exact author DOM without releasing
 * its measurements or controller ownership. A one-line paragraph uses this
 * native state while ResizeObserver keeps watching for a narrower measure
 * that makes total-fit line breaking useful again. */
function restoreManagedOutput(
  p,
  state,
  /**
   * How to give the author their inline styling back. "restore" puts the saved
   * attribute back verbatim, which is what teardown wants: byte-for-byte, so a
   * fallback declaration pair or a property this engine does not parse survives.
   * "keep" leaves the live attribute alone, for a caller that has already taken
   * justif's own declarations off it one property at a time
   * (`unmaskAuthorStyle`) — a re-read, which must not revert an author's later
   * inline edit along with them.
   */
  styleAttribute = "restore",
) {
  // The native one-line hang is the one inline declaration justif writes
  // WITHOUT enhancing, so it has to be undone before that early return —
  // otherwise destroy(), unjustify() and a bail would all leak it.
  const clearedHang =
    styleAttribute === "restore" ? clearNativeHang(p, state) : forgetNativeHang(state);
  if (!state.enhanced) return clearedHang;
  p.replaceChildren(state.original);
  clearAtomicRendered(state.scan);
  if (styleAttribute === "restore") {
    restoreStyleAttribute(p, state.originalStyleAttr);
    // The author's style attribute is back, so nothing of justif's covers it.
    state.masked = [];
  }
  p.removeAttribute("data-justif");
  p.removeAttribute("data-justif-dropcap");
  state.lastPatch = "";
  state.enhanced = false;
  state.renderedFloat = null;
  return true;
}

/**
 * Take over a paragraph: stash its author DOM and neutralize the CSS that
 * would fight the model's own line breaking. Everything written here is an
 * inline declaration on the paragraph, restored byte-for-byte with the rest
 * of the style attribute by destroy().
 */
function beginEnhancement(p, state) {
  state.original.append(...p.childNodes);
  state.enhanced = true;
  p.setAttribute("data-justif", "");
  if (state.scan.floatIntrusion?.kind === "first-letter") {
    p.setAttribute("data-justif-dropcap", "");
  }
  // Recorded, since the enhancement is answerable for every declaration it leaves
  // on the author's element — as one group, because these two are one property.
  maskAuthorStyles(p, state, TEXT_AUTOSIZING_DECLARATIONS, "important");
  // Neutralize the author's text-align: justify (the browser must not
  // re-justify our exactly-filled lines) — toward the line-START edge,
  // which is the right edge in an RTL paragraph.
  maskAuthorStyle(p, state, "text-align", state.scan.direction === "rtl" ? "right" : "left");
  // text-align-last also applies to lines terminated by <br>. The core
  // has already implemented its `justify` case by setting each segment
  // ending as a rectangle, so neutralize that native second pass.
  // Other author alignments remain useful: the browser can center/end-
  // align our already-sized ragged ending without changing its breaks.
  if (state.scan.justifyAll) {
    const last = state.scan.direction === "rtl" ? "right" : "left";
    maskAuthorStyle(p, state, "text-align-last", last);
  }
  // Neutralize CSS hanging-punctuation (Safari): it would hang quotes
  // and stops on top of our protrusion — a double hang — and shift
  // rendered widths our wrap model doesn't know about. A no-op in
  // engines that don't support the property. Use a `hangingPunctuation`
  // mode for the full-hang style instead.
  maskAuthorStyle(p, state, "hanging-punctuation", "none");
  // Reset the properties that decide where the engine MAY break. The
  // model chose every break and each glyph run is `nowrap`, so neither
  // the permissive values (which license a break where the text offers
  // no opportunity) nor the restrictive ones (`keep-all`, `strict`,
  // `loose`) have legitimate work left in the enhanced DOM: measured
  // identical layout for CJK either way, and a too-wide token overflows
  // the same as before, `break-all` or not. What the permissive values do
  // have is a way to break the wrap guarantee. A line's ink deliberately
  // overhangs the measure (a hanging hyphen protrudes, and every line
  // carries the provisional wrap-safety pad), and Chromium and Firefox
  // read that overhang as "this line overflows" and re-break it at the one
  // boundary still available: between a segment and the `.justif-hyphen`
  // carrying its hyphen glyph, which then paints at the START of the next
  // line. WebKit takes the same break far more rarely, but does take it.
  // `line-break: anywhere` would be the most destructive — its
  // opportunities apply *inside* a nowrap run. The segment rules cover the
  // licences an author rule grants closer to the break point than this
  // (see SHEET_TEXT).
  maskAuthorStyle(p, state, "overflow-wrap", "normal");
  maskAuthorStyle(p, state, "word-break", "normal");
  maskAuthorStyle(p, state, "line-break", "auto");
  // Neutralize CSS `hyphens: auto`: the model chose every break, so
  // auto-hyphenation has no work left in the enhanced DOM (the
  // `hyphenate` option is the replacement) — and it makes Chromium's
  // beside-float fit test stop hanging the trailing break space,
  // dropping every line planned to wrap a drop cap below the float at
  // its narrow measure. Written only when it changes the computed
  // value: setting -webkit-hyphens at all (even to its initial
  // `manual`) moves WebKit onto a text path with subtly different
  // glyph advances. An author's `hyphens: auto !important` still wins,
  // deliberately: like text-align above (and unlike text-size-adjust,
  // where measurement integrity is at stake), enhancement never
  // escalates against an explicit author override.
  if (state.scan.specs[state.scan.baseSpec].hyphens === "auto") {
    // Recorded as one group, because these two ARE one property (see
    // maskAuthorStyles). From here on this paragraph's computed `hyphens` is
    // justif's, so rescan() looks underneath it — and, unavoidably, a later author
    // change to it no longer computes differently, which is how the drop-in
    // notices a change at all. Neutralizing on the SEGMENTS instead would leave
    // the author's value visible, and was tried: it brings back the Chromium
    // beside-float bug this declaration exists to prevent (#4/#5), whose fit test
    // reads the value from the paragraph.
    maskAuthorStyles(p, state, [
      ["hyphens", "manual"],
      ["-webkit-hyphens", "manual"],
    ]);
  }
}

//#endregion

//#region dom/drain

/**
 * The resize drain: what is queued for a later frame, which paragraphs sit
 * near the viewport, and the frame-budgeted slices that work through both.
 *
 * Resize re-layouts run in slices, paragraphs in (or near) the viewport
 * first: a live width drag on a document with very many paragraphs keeps
 * frames short and updates the text the user is looking at immediately, while
 * below-the-fold paragraphs settle over the following frames. Ordering comes
 * from a passive IntersectionObserver (geometry reads at drain time would
 * force a layout), and the measured wrap-guarantee corrections are deferred
 * to their own trailing slices — every patched line carries a provisional
 * safety pad, so nothing can re-wrap while its correction is queued, and
 * during a continuous drag superseded corrections are simply dropped.
 */

/**
 * The drain's shared mutable state: what is queued for a later frame, and
 * what the viewport observers currently report as near.
 *
 * It is created before any of the passes that touch it and handed to each,
 * which is what lets the patch pipeline queue a correction, the correction
 * pass park one, and the scheduler below work through them all without any
 * of the three having to import another.
 *
 * @typedef {object} DrainQueues
 * @property {Map<HTMLElement, number>} pendingWidths
 *   Paragraphs whose measure has moved, with the width to re-break to.
 * @property {Set<HTMLElement>} pendingFloatRelayout
 *   Paragraphs whose float geometry has changed under them.
 * @property {Map<HTMLElement, PendingParagraph>} pendingCorrections
 *   Patched paragraphs awaiting the measured wrap-guarantee correction.
 * @property {Map<HTMLElement, PendingParagraph>} hiddenCorrections
 *   Corrections that could not be measured because the paragraph's content
 *   was layout-skipped (`content-visibility: auto` off-screen); retried when
 *   the paragraph approaches the viewport.
 * @property {Set<Element>} nearViewport
 *   Paragraphs at or near the viewport, tracked passively. Drives drain
 *   ordering, the measure-vs-park split in the correction pass, and the first
 *   promotion stage for parked corrections: a paragraph entering the 50%
 *   margin gets its parked correction measured (for plain content this lands
 *   flush before the user sees it; content-visibility-skipped content
 *   measures zero and re-parks — the reveal observer is the guaranteed second
 *   stage, so no retry loop is possible).
 * @property {(p: HTMLElement) => void} drop
 *   Forget every queued width and correction for `p`.
 */

function createDrainQueues() {
  const pendingWidths = new Map();
  const pendingFloatRelayout = new Set();
  const pendingCorrections = new Map();
  const hiddenCorrections = new Map();
  const nearViewport = new Set();
  return {
    pendingWidths,
    pendingFloatRelayout,
    pendingCorrections,
    hiddenCorrections,
    nearViewport,
    drop(p) {
      pendingWidths.delete(p);
      pendingFloatRelayout.delete(p);
      pendingCorrections.delete(p);
      hiddenCorrections.delete(p);
    },
  };
}

/**
 * What the drain needs from the controller that owns the paragraphs. Named
 * rather than captured: this is the whole coupling between the two.
 *
 * @typedef {object} DrainHost
 * @property {() => boolean} destroyed
 *   True once the controller has been torn down; every slice checks it,
 *   because a user callback may destroy mid-drain.
 * @property {readonly HTMLElement[]} paragraphs
 *   Every paragraph this controller holds, in document order.
 * @property {(p: HTMLElement) => ParaState | undefined} ownedState
 * @property {(p: HTMLElement) => PatchOutcome} safePatch
 *   Re-break and re-write one paragraph, never throwing.
 * @property {(p: HTMLElement) => void} emitRelayout
 *   Tell user code a paragraph's rendering changed.
 * @property {(batch: readonly PatchEntry[]) => void} flushPatches
 *   Measure and apply the wrap-guarantee corrections for a batch. A thunk:
 *   the correction pass is constructed after this scheduler, over the same
 *   queues.
 * @property {(p: HTMLElement) => void} suspendWidthObservation
 *   Stop width observation of `p` for the rest of this frame, because it is
 *   about to be re-broken inside the observer's own delivery.
 */

/** Bind the drain to one controller. */
function createDrain(queues, host) {
  const {
    hiddenCorrections,
    nearViewport,
    pendingCorrections,
    pendingFloatRelayout,
    pendingWidths,
  } = queues;

  let pendingOrder = [];
  let pendingCursor = 0;
  let sliceQueued = false;
  const SLICE_BUDGET_MS = 10;
  /** Corrections measured per trailing slice; bounds the geometry reads
   * (the dominant cost per slice — WebKit pays ~0.1ms per rect call). */
  const CORRECTION_CHUNK = 100;

  /** False until IntersectionObserver has supplied the passive viewport state. */
  let viewObserverReady = false;

  /** Synchronous fallback for the observer's initial asynchronous report. */
  const seedNearViewport = (batch) => {
    const root = document.documentElement;
    const width = root.clientWidth || window.innerWidth;
    const height = root.clientHeight || window.innerHeight;
    // One margin for all four sides, deliberately: the observer resolves a
    // percentage against the matching axis (top and bottom against the
    // root's HEIGHT), so on a landscape viewport this seed calls "near" a
    // band the observer would not. That bias is the right one for a
    // fallback — measuring a paragraph the observer would skip costs one
    // correction pass, while skipping one it would measure leaves that
    // paragraph on its provisional pad until the first report lands. Do not
    // "fix" this to match the observer without that trade in mind.
    const margin = width / 2;
    for (const { p } of batch) {
      const r = p.getBoundingClientRect();
      if (
        r.bottom >= -margin &&
        r.top <= height + margin &&
        r.right >= -margin &&
        r.left <= width + margin
      ) {
        nearViewport.add(p);
      } else nearViewport.delete(p);
    }
  };

  const viewObserver =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            viewObserverReady = true;
            let promoted = false;
            for (const e of entries) {
              if (e.isIntersecting) {
                nearViewport.add(e.target);
                if (promoteParked(e.target)) promoted = true;
              } else {
                nearViewport.delete(e.target);
                // Removed-from-DOM paragraphs would otherwise pin their
                // detached segment DOM in the queues until destroy().
                if (!e.target.isConnected) {
                  const t = e.target;
                  hiddenCorrections.delete(t);
                  pendingCorrections.delete(t);
                  pendingWidths.delete(t);
                }
              }
            }
            if (promoted) scheduleSlice();
          },
          { rootMargin: "50%" },
        );
  /**
   * Reveal trigger for parked corrections, margin 0: content-visibility
   * guarantees that content intersecting the actual viewport is rendered,
   * so a correction measured from this callback cannot see zero rects
   * again (a wider margin could fire while the paragraph is still
   * layout-skipped, parking its correction with no transition to retry).
   */
  const revealObserver =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver((entries) => {
          let revealed = false;
          for (const e of entries) {
            if (e.isIntersecting && promoteParked(e.target)) revealed = true;
          }
          if (revealed) scheduleSlice();
        });

  /**
   * Move a parked correction back into the measurable queue — unless the
   * paragraph is no longer this controller's live enhancement (restored by
   * unjustify, taken over, destroyed), in which case the stale entry is
   * dropped so its detached nodes are released instead of re-measured as
   * zeros on every viewport transition.
   */
  const promoteParked = (el) => {
    const parked = hiddenCorrections.get(el);
    if (parked === undefined) return false;
    hiddenCorrections.delete(el);
    const s = host.ownedState(el);
    if (s === undefined || !s.enhanced) return false;
    pendingCorrections.set(el, parked);
    return true;
  };

  const scheduleSlice = () => {
    if (sliceQueued) return;
    sliceQueued = true;
    requestAnimationFrame(drainPending);
  };

  const visibleFirst = (els) => {
    if (els.length > 1) {
      // Visible before off-screen, float paragraphs before the rest: while
      // a float paragraph waits for its patch, the engine renders its stale
      // segments thrown below the float — the worst-degraded pending state,
      // so it gets the first slice's budget. Stable sort: document order
      // survives within each rank.
      const rank = (p) =>
        (viewObserver !== null && !nearViewport.has(p) ? 2 : 0) +
        ((host.ownedState(p)?.scan.floatIntrusion ?? null) !== null ? 0 : 1);
      els.sort((a, b) => rank(a) - rank(b));
    }
    return els;
  };

  /** Re-order the drain queue around a newly queued paragraph and run it.
   * Entries already dealt with delete their own queue slots, so replaying the
   * order from the start costs a skipped lookup each and nothing more. */
  const restartPendingOrder = () => {
    pendingOrder = visibleFirst([...new Set([...pendingWidths.keys(), ...pendingFloatRelayout])]);
    pendingCursor = 0;
    scheduleSlice();
  };

  const drainPending = () => {
    sliceQueued = false;
    if (host.destroyed()) {
      reset();
      return;
    }
    const start = performance.now();
    // Scroll anchoring: off-screen patches land frames after the visible
    // ones (viewport-first slicing) and change paragraph heights ABOVE the
    // viewport, which would shift the text the user is looking at moments
    // after each width change. Native scroll anchoring can't help — the
    // anchor's contents get replaced — but the <p> elements themselves
    // persist. The anchor must be a paragraph whose TOP is inside the
    // viewport: anchoring a paragraph that straddles the viewport's top
    // edge holds its (invisible) top while its own re-break shifts
    // everything below it — the text visibly bounced by the straddler's
    // height delta on every step. Correction-only slices write no heights
    // and skip the geometry reads entirely.
    let anchor = null;
    let anchorTop = 0;
    if (pendingCursor < pendingOrder.length) {
      let above = null;
      let below = null;
      for (const p of host.paragraphs) {
        if (!nearViewport.has(p)) continue;
        const top = p.getBoundingClientRect().top;
        if (top >= 0 && top < window.innerHeight) {
          anchor = p;
          anchorTop = top;
          break;
        }
        // Fallbacks when no top is inside the viewport (a single tall
        // paragraph fills it): prefer the paragraph NEAREST above — the
        // last one seen — so patches between it and the viewport are
        // still compensated; the first below-viewport paragraph is the
        // final resort.
        if (top < 0) above = p;
        else below ??= p;
      }
      if (anchor === null) {
        anchor = above ?? below;
        if (anchor !== null) anchorTop = anchor.getBoundingClientRect().top;
      }
    }
    let wrote = false;
    while (pendingCursor < pendingOrder.length) {
      if (wrote && performance.now() - start > SLICE_BUDGET_MS) break;
      const el = pendingOrder[pendingCursor++];
      const width = pendingWidths.get(el);
      const floatRelayout = pendingFloatRelayout.delete(el);
      // Reachable: the observer callback deletes entries superseded by a
      // revert to the current width while the stale order still lists them.
      if (width === undefined && !floatRelayout) continue;
      if (width !== undefined) pendingWidths.delete(el);
      const state = host.ownedState(el);
      if (state === undefined) continue;
      if (width !== undefined) {
        if (Math.abs(width - state.width) < 0.05 && !floatRelayout) continue;
        state.width = width;
      }
      if (floatRelayout) state.lastPatch = "";
      const outcome = host.safePatch(el);
      if (outcome.changed) {
        if (outcome.pending !== null) pendingCorrections.set(el, outcome.pending);
        wrote = true;
        host.emitRelayout(el);
        // onRelayout may call destroy(); stop before touching anything else.
        if (host.destroyed()) return;
      }
    }
    if (wrote && anchor !== null) {
      const delta = anchor.getBoundingClientRect().top - anchorTop;
      if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
    }
    // Float paragraphs cannot wait for the deferred correction slices: a
    // beside-float line still wearing its provisional wrap-safety pad can
    // momentarily fail the engine's fit test and drop below the float — a
    // one-frame hole beside the ornament on every resize step. Flush their
    // corrections in this same rendering update (they are few — typically
    // one per article — so the extra forced layout stays bounded); everything
    // else keeps the batched read slices.
    if (wrote) {
      const floats = [...pendingCorrections.keys()].filter(
        (el) => (host.ownedState(el)?.scan.floatIntrusion ?? null) !== null,
      );
      if (floats.length > 0) {
        const batch = floats.map((el) => {
          const pending = pendingCorrections.get(el);
          pendingCorrections.delete(el);
          return { p: el, pending };
        });
        host.flushPatches(batch);
        if (host.destroyed()) return;
      }
    }
    if (pendingCursor < pendingOrder.length) {
      scheduleSlice();
      return;
    }
    // All patches written: measure corrections in bounded chunks, visible
    // paragraphs first, one forced layout per slice.
    if (!wrote && pendingCorrections.size > 0) {
      const els = visibleFirst([...pendingCorrections.keys()]);
      const batch = [];
      for (const el of els.slice(0, CORRECTION_CHUNK)) {
        batch.push({ p: el, pending: pendingCorrections.get(el) });
        pendingCorrections.delete(el);
      }
      host.flushPatches(batch);
    }
    if (
      pendingCorrections.size > 0 ||
      pendingWidths.size > 0 ||
      pendingFloatRelayout.size > 0
    ) {
      scheduleSlice();
    }
  };

  /**
   * The width-observer delivery: queue what actually changed, then run the
   * first slice inline.
   */
  const onWidths = (widths) => {
    for (const [el, observed] of widths) {
      const state = host.ownedState(el);
      // Most notifications here are a paragraph's own height moving under
      // a re-break, with its inline size untouched. The observed size
      // settles those without a layout read — it cannot be compared with
      // `state.width` (that is client-rect geometry, and an ancestor
      // transform scales one and not the other) but it is exact against
      // ITSELF from tick to tick.
      if (state === undefined || state.observedInline === observed) continue;
      state.observedInline = observed;
      // A real inline-size change: re-read it in the coordinate space the
      // scans and the correction pass both use.
      const width = contentWidthOf(el);
      if (typeof width === "string") continue;
      if (Math.abs(width - state.width) < 0.05) {
        // Reverted to the current width: drop any queued intermediate
        // width, or a stale patch would land after the resize settled.
        pendingWidths.delete(el);
        continue;
      }
      pendingWidths.set(el, width);
      // About to be re-broken inside this same delivery — keep its own
      // height change out of the observer loop (see createWidthObserver).
      host.suspendWidthObservation(el);
    }
    // Delivered inside the ResizeObserver callback — after layout,
    // before paint — so the first slice patched here replaces the
    // engine's reflow of stale segments in the SAME rendering update:
    // the invalid intermediate (a float paragraph's prose pushed below
    // its drop cap) never paints. Order the queue (no reads —
    // visibility is tracked passively) and run the first slice now —
    // unless a slice is already queued for this frame chain, which
    // would double the drain (and its forced layout) in one frame.
    if (pendingWidths.size > 0) {
      for (const p of pendingFloatRelayout) host.suspendWidthObservation(p);
      pendingOrder = visibleFirst([...new Set([...pendingWidths.keys(), ...pendingFloatRelayout])]);
      pendingCursor = 0;
      if (!sliceQueued) drainPending();
    }
  };

  /** Drop everything queued. For teardown, and for a slice that finds the
   * controller already destroyed under it. */
  const reset = () => {
    pendingWidths.clear();
    pendingFloatRelayout.clear();
    pendingCorrections.clear();
    hiddenCorrections.clear();
    pendingOrder = [];
  };

  return {
    /** False when the environment has no IntersectionObserver, in which case
     * nothing is ever parked and every paragraph is corrected in full. */
    tracksViewport: viewObserver !== null,
    /** False until the observers have supplied the passive viewport state. */
    viewportReady: () => viewObserverReady,
    seedNearViewport,
    restartPendingOrder,
    onWidths,
    /** Track `p`'s viewport proximity. Both observers, always together: the
     * 50% one drives drain ordering and the first promotion stage, the
     * margin-0 one is the guaranteed reveal for parked corrections. */
    observe: (p) => {
      viewObserver?.observe(p);
      revealObserver?.observe(p);
    },
    unobserve: (p) => {
      viewObserver?.unobserve(p);
      revealObserver?.unobserve(p);
    },
    disconnect: () => {
      viewObserver?.disconnect();
      revealObserver?.disconnect();
    },
    reset,
  };
}

//#endregion

//#region dom/whitespace

/**
 * The renderer normalizes collapsible source whitespace to U+0020. Author
 * no-break spaces (U+00A0/U+202F) remain box text and must never be trimmed
 * by DOM correction code merely because ECMAScript's trim methods classify
 * them as White_Space.
 */
function leadingCollapsibleSpaces(text) {
  let count = 0;
  while (count < text.length && text.charCodeAt(count) === 0x20) count++;
  return count;
}

function trailingCollapsibleSpaces(text) {
  let count = 0;
  while (count < text.length && text.charCodeAt(text.length - count - 1) === 0x20) count++;
  return count;
}

function endWithoutCollapsibleSpaces(text) {
  return text.length - trailingCollapsibleSpaces(text);
}

//#endregion

//#region dom/line-corrections

/**
 * Reading back what the engine actually rendered, and correcting it to the
 * model.
 *
 * A patch writes lines modelled on measured glyph advances. The engine then
 * lays those lines out for real, and the two disagree by small amounts:
 * canvas and DOM round differently, font expansion responds per glyph, a
 * decorated inline's border edge lands where the model did not predict. Left
 * alone that drift is invisible at the left edge and glaring at the right,
 * where a justified paragraph's whole point is that the lines end together.
 *
 * So every line is written with a provisional trailing pad — wide enough that
 * it can never re-wrap while uncorrected — and this is the pass that measures
 * the real thing and replaces that pad with the exact remainder. What it
 * measures is deliberately the PAINTED end, not the content end: a line ends
 * where its last ink is, which for a hanging mark or a protruding glyph is
 * not where the box ends.
 *
 * Reads and writes are strictly separated (`measureCorrections` then
 * `applyCorrections`) because a batch of paragraphs must cost one forced
 * layout between them, not one each. Deciding WHICH paragraphs to put through
 * this, what to do when one cannot be measured, and how to handle a paragraph
 * whose own width moved under the patch is ./corrections.js.
 */

/**
 * @typedef {object} SpacingCorrection
 * @property {HTMLElement} el
 * @property {"word-spacing" | "letter-spacing"} property
 * @property {number} px
 */

/**
 * @typedef {object} Correction
 * @property {HTMLElement} el
 * @property {HTMLElement} marginEl
 *   Element currently carrying the provisional end margin.
 * @property {number} marginPx
 * @property {SpacingCorrection[]} [spacing]
 *   Measured spacing adjustments that make the painted glyph edge agree
 *   with the model rather than hiding DOM/canvas drift in an end margin.
 */

/**
 * What the correction pass concluded about ONE paragraph. Returned one per
 * input, in input order, so no caller has to keep parallel index arrays in
 * step — the alignment that used to have to be re-verified by hand.
 *
 * @typedef {{
 *   status: "stale";
 *   } | {
 *   status: "hidden";
 *   } | {
 *   status: "collapsed";
 *   } | {
 *   status: "resized";
 *   width: number;
 *   minWidth: string;
 *   contain: string;
 *   } | {
 *   status: "atomic-resized";
 *   } | {
 *   status: "invalid";
 *   reason: string;
 *   } | {
 *   status: "corrected";
 *   corrections: readonly Correction[];
 * }} ParagraphOutcome
 */

/** Pick the fragment containing a line's logical start. Horizontal distance
 * distinguishes adjacent columns; vertical distance also handles fragments
 * stacked like pages. Small hanging indents may put the point just outside
 * its fragment, so nearest-rectangle distance is used instead of contains(). */
function fragmentForLine(rects, lineRect, rtl) {
  const x = rtl ? lineRect.right : lineRect.left;
  const y = lineRect.top + lineRect.height / 2;
  let best = rects[0];
  let bestDistance = Infinity;
  for (const rect of rects) {
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = rect;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Whether third-party code (a browser extension, an annotation tool) has
 * restructured any of this line's segments. The measurements below index
 * into their text nodes with write-time offsets, so a foreign-mutated line
 * cannot be measured against the model — its provisional wrap-safety margin
 * stays standing instead.
 */
function foreignMutated(entries) {
  return entries.some(({ el, seg, scaleEl }) => {
    if (seg === null) return false;
    if (scaleEl !== undefined) {
      // A scaled segment: its edge spaces as text nodes around the
      // inline-block, which holds the rest in the shape an unscaled segment
      // would (see RenderSegment.scale).
      const { lead, trail } = seg.edgeTrim;
      return (
        scaleEl.parentNode !== el ||
        el.childNodes.length !== (lead > 0 ? 1 : 0) + 1 + (trail > 0 ? 1 : 0) ||
        el.textContent !== seg.text ||
        !ownTextShape(scaleEl, seg.text.slice(lead, seg.text.length - trail), seg)
      );
    }
    if (seg.atomic !== undefined) {
      // The writer's own shape for an object: one cloned element, with a
      // word joiner on each side the line does not break at. Nothing here
      // indexes into text, so only the object itself has to still be there.
      let elements = 0;
      for (const node of el.childNodes) {
        if (node.nodeType === 1) elements++;
        else if (node.nodeType !== 3 || node.data !== "\u2060") return true;
      }
      return elements !== 1;
    }
    return !ownTextShape(el, seg.text, seg);
  });
}

/** Whether `host` holds `text` in the shape the writer gave it: one text node,
 * or for a segment that sheds advance, text around its hanging-cluster span. */
function ownTextShape(host, text, seg) {
  const singleText =
    host.childNodes.length === 1 &&
    host.firstChild?.nodeType === 3 &&
    host.firstChild.data === text;
  // The shed — a terminal glyph's hang, the wrap-safety pad, or both — is
  // what puts a span in the segment, so it is also what says which shape is
  // the writer's own. Reading the hang alone called a pad-only segment's
  // carrier foreign and skipped an ordinary line's correction.
  if (hangCarrierShed(seg) <= 0) return singleText;
  // A shedding segment legitimately holds text around its own
  // hanging-cluster span (or a lone text node when every cluster is
  // whitespace); anything else is foreign.
  const mid = host.childNodes[1];
  const hangShape =
    host.childNodes.length === 3 &&
    host.firstChild?.nodeType === 3 &&
    mid?.nodeType === 1 &&
    mid.className === "justif-hanging-end" &&
    host.lastChild?.nodeType === 3 &&
    host.textContent === text;
  return singleText || hangShape;
}

/**
 * The text node and offset holding character index `index` of a segment's
 * complete text. A plain segment is one text node, but a physical-end-hang
 * segment nests its hanging cluster inside a span ([text, span, text]), so
 * an offset can live past the first node. Boundary offsets resolve to the
 * end of the earlier node; null only when the segment holds no text at all.
 */
function segmentTextPoint(el, index) {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = index;
  let last = null;
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    const text = n;
    if (remaining <= text.length) return { node: text, offset: remaining };
    remaining -= text.length;
    last = text;
  }
  return last === null ? null : { node: last, offset: last.length };
}

/**
 * @typedef {object} LineExtent
 * @property {number} rectPx
 *   Measured glyph-run width (edge spaces excluded — see modelPx).
 * @property {number} modelPx
 *   Exactly modeled contributions: edge spaces, decorations, margins.
 * @property {number} ownMargins
 *   The line's own end margins, which layout excludes but paint does not.
 * @property {DOMRect | null} lineRect
 *   First entry's rect, identifying the line's fragment and line box.
 * @property {boolean} unmeasurable
 *   A read this line depends on had to index a glyph run by source offset
 *   on a segment whose transform changes the text's length. No correction can
 *   be derived; the line keeps its provisional pad, as for a re-wrapped one.
 * @property {boolean} split
 *   The engine put this line's segments on more than one line box, so its
 *   measured edge belongs to a line that is not the one being corrected.
 */

/**
 * Whether `rect`, belonging to an entry after the line's first, can still be
 * on the line box that `lineRect` (the first entry's rect) is on.
 *
 * TWO signals, and a split needs both, because either alone false-positives on
 * content this codebase does set.
 *
 * WHERE IT STARTS: only a line's first entry may start at the line's own start
 * edge, so an entry reporting that coordinate has gone back to a line start.
 * Alone this fires on bidi reordering — measured, two adjacent digit runs in an
 * RTL paragraph lay out left to right in all three engines, so the second one
 * reports a start edge it shares a line box with — which is why it is not
 * enough on its own. (Mixed-direction PARAGRAPHS never reach a scan; a number
 * inside RTL prose is ordinary supported content.)
 *
 * WHICH LINE IT IS ON: a moved entry sits below the line's first entry. Alone
 * this fires on any short inline box that hangs below the text's own top, and
 * comparing box overlap instead cannot see a split at all once `line-height` is
 * tight enough that adjacent line boxes' rects overlap (measured at
 * `line-height: 1`). Together with the start edge it is decisive: a taller
 * object reaches ABOVE the text it sits beside, never below it.
 *
 * An all-zero rect answers neither question — a Range whose trimmed endpoints
 * leave it empty reports zeros in Firefox, where the same read gives a real
 * rect in Chromium and WebKit, and layout-skipped content reports zeros
 * everywhere — so it counts as sharing: an engine quirk must never cost a line
 * its correction.
 */
function sharesLineBox(rect, lineRect, rtl) {
  if (rect.width === 0 && rect.height === 0) return true;
  const startsAtLineStart =
    lineRect.width > LINE_START_TOLERANCE_PX &&
    (rtl
      ? rect.right >= lineRect.right - LINE_START_TOLERANCE_PX
      : rect.left <= lineRect.left + LINE_START_TOLERANCE_PX);
  const below = rect.top > lineRect.top + LINE_START_TOLERANCE_PX;
  return !(startsAtLineStart && below);
}

/** Slack in the tests above, covering the fractions of a pixel a segment's own
 * start margin, or a sub-pixel baseline difference, can contribute. A moved
 * entry returns to the line start by the whole width of what preceded it, and
 * drops by a whole line. */
const LINE_START_TOLERANCE_PX = 1;

/** Reads one line's true painted extent. Rect reads only for the glyph runs;
 * every space at a segment edge is taken from the model instead, because a
 * Range over a leading space measures narrower at a line start than mid-line
 * (which made the naive correction circular). */
function measureLineExtent(entries, range, rtl) {
  let rectPx = 0;
  let modelPx = 0;
  let ownMargins = 0;
  let lineRect = null;
  let unmeasurable = false;
  let split = false;
  for (let index = 0; index < entries.length; index++) {
    const { el, seg, marginEndEl } = entries[index];
    let elRect;
    if (lineRect === null) {
      elRect = el.getBoundingClientRect();
      lineRect = elRect;
    }
    // Only entries AFTER the line's first can report a line start (see
    // sharesLineBox). Told apart by position, not by rect identity: the first
    // entry's trimmed Range is a different rect from the element rect that
    // defines the line, and may legitimately share its start coordinate.
    const later = index > 0;
    if (seg === null || (seg.edgeTrim.lead === 0 && seg.edgeTrim.trail === 0)) {
      const rect = elRect ?? el.getBoundingClientRect();
      rectPx += rect.width;
      if (later && !sharesLineBox(rect, lineRect, rtl)) split = true;
    } else {
      // Only edge spaces force this branch, and only a Range can exclude them
      // (the element rect above includes them). A transform that changes the
      // text's length puts source offsets out of step with the glyph run, so
      // this particular read cannot be trusted — give up on the line rather
      // than correct it by a wrong amount. The endpoints are resolved across
      // the segment's text nodes because a physical-end-hang segment nests
      // its hanging cluster in a span; its negative letter-spacing keeps the
      // hung advance out of the range's layout rects, exactly as it stays
      // out of the element rect the other branch reads.
      if (seg.transformChangesLength === true) unmeasurable = true;
      const start = segmentTextPoint(el, seg.edgeTrim.lead);
      const end = segmentTextPoint(el, seg.text.length - seg.edgeTrim.trail);
      if (start === null || end === null) {
        unmeasurable = true;
      } else {
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        const rect = range.getBoundingClientRect();
        rectPx += rect.width;
        if (later && !sharesLineBox(rect, lineRect, rtl)) split = true;
        modelPx += seg.edgeTrim.modelPx;
      }
    }
    if (seg !== null && seg.decorPx !== undefined) modelPx += seg.decorPx;
    // Start margins are never relocated; the exact modeled value is already
    // on the segment (unlike end margins, whose carrier can be transferred
    // to a hyphen or hoisted out of a closing clone).
    modelPx += seg?.marginStartPx ?? 0;
    const me = parseFloat(marginEndEl.style.marginInlineEnd) || 0;
    modelPx += me;
    ownMargins += me;
  }
  return { rectPx, modelPx, ownMargins, lineRect, unmeasurable, split };
}

/** Coordinate of a fragment's content-box end edge (its line-end side). */
function contentEndOf(fragment, paragraphStyle, rtl) {
  return rtl
    ? fragment.left +
        (parseFloat(paragraphStyle?.borderLeftWidth ?? "") || 0) +
        (parseFloat(paragraphStyle?.paddingLeft ?? "") || 0)
    : fragment.right -
        (parseFloat(paragraphStyle?.borderRightWidth ?? "") || 0) -
        (parseFloat(paragraphStyle?.paddingRight ?? "") || 0);
}

/**
 * Where this line's ink actually ends, and the rect that coordinate came
 * from. The carrier of the painted edge is whichever of these closes the
 * line: a decorated inline's border box, the clone holding a relocated end
 * margin, a pseudo-hyphen span, or the final glyph run itself (measured
 * without its collapsible trailing spaces, which paint nothing).
 *
 * Null when only a source-offset Range could carry the answer and this
 * segment's `text-transform` changes the text's length, which puts those
 * offsets out of step with the glyph run — the same read measureLineExtent
 * refuses to make. The caller leaves the line's provisional pad standing.
 */
function paintedEndOf(entries, endText, range, rtl) {
  const paintEndEntry = entries[entries.length - 1];
  let paintRect;
  if (paintEndEntry.paintEndEl !== undefined) {
    paintRect = paintEndEntry.paintEndEl.getBoundingClientRect();
  } else if (
    paintEndEntry.seg !== null &&
    paintEndEntry.seg.marginEndOwner !== undefined &&
    paintEndEntry.marginEndEl !== paintEndEntry.el
  ) {
    paintRect = paintEndEntry.marginEndEl.getBoundingClientRect();
  } else if (paintEndEntry.seg === null) {
    paintRect = paintEndEntry.el.getBoundingClientRect();
  } else if (endText?.scaleEl !== undefined) {
    // The scaled glyphs' own box, transformed: where they paint, which the
    // segment's box, ending at the modeled margin, only approximates. Its
    // trailing spaces are outside it, so there is nothing to strip.
    paintRect = endText.scaleEl.getBoundingClientRect();
  } else {
    const node = endText?.el.firstChild;
    const end = endText === undefined ? 0 : endWithoutCollapsibleSpaces(endText.seg.text);
    if (node?.nodeType === 3 && end > 0) {
      if (end === node.length && node === endText.el.lastChild) {
        // Nothing to strip, and the text node is the element's only child: the
        // Range would span exactly the element's content box, so read the
        // ELEMENT instead. Same coordinate, one less Range — and the only read
        // of the two that stays correct when a `text-transform` changes the
        // text's length (see RenderSegment.transformChangesLength). Measured:
        // no emitted segment in 181 justified lines carried a trailing
        // collapsible space, so this is the path lines actually take.
        paintRect = endText.el.getBoundingClientRect();
      } else {
        if (endText.seg.transformChangesLength === true) return null;
        // Resolved across the segment's text nodes: the painted end can sit
        // inside a physical-end-hang segment's hanging-cluster span.
        const endPoint = segmentTextPoint(endText.el, end);
        if (endPoint === null) return null;
        range.setStart(node, 0);
        range.setEnd(endPoint.node, endPoint.offset);
        paintRect = range.getBoundingClientRect();
      }
    } else paintRect = paintEndEntry.el.getBoundingClientRect();
  }
  let value = rtl ? -paintRect.left : paintRect.right;
  // A provisional margin on the final text span sits INSIDE a padded
  // ancestor and pinches that ancestor's border box. The write phase hoists
  // it to the ancestor's outside, restoring the missing inset. Measure the
  // edge we will have after that hoist, or the safety pad gets converted
  // into a visible 1.5px overhang.
  if (
    paintEndEntry.paintEndEl !== undefined &&
    paintEndEntry.marginEndEl !== paintEndEntry.paintEndEl &&
    paintEndEntry.paintEndEl.contains(paintEndEntry.marginEndEl)
  ) {
    value -= parseFloat(paintEndEntry.marginEndEl.style.marginInlineEnd) || 0;
  }
  return { value, rect: paintRect };
}

/** What a scaled segment's transform multiplies the spacing written on it by
 * (see RenderSegment.scale); 1 for any other entry. Its edge spaces are
 * outside the transform, and take a hair less than they should. */
function scaleFactorOf(entry) {
  return entry.scaleEl === undefined ? 1 : entry.seg.scale.factor;
}

/**
 * Spreads `adjustmentPx` (measured painted edge minus modeled edge) over the
 * line's word spaces, or over its characters when the line has no adjustable
 * space left. Returns an empty list when nothing may legitimately absorb it
 * — a line of fixed boxes only, or an adjustment below the write precision.
 */
function distributeAdjustment(textEntries, adjustmentPx) {
  if (Math.abs(adjustmentPx) <= 0.001) return [];
  // A retreated segment's collapsible prefix is discarded at the physical
  // line start, so it cannot absorb distributed spacing. Other edge-trimmed
  // spaces can sit at mid-line run boundaries and do paint; keep those in
  // the divisor. (All edge trims are modeled separately only because their
  // Range widths are position-sensitive.)
  const spaceCounts = textEntries.map((entry, entryIndex) =>
    Math.max(
      0,
      entry.seg.adjustableSpaceCount - (entryIndex === 0 ? entry.seg.edgeTrim.lead : 0),
    ),
  );
  const spacing = [];
  const spaces = spaceCounts.reduce((sum, count) => sum + count, 0);
  if (spaces > 0) {
    const delta = adjustmentPx / spaces;
    for (let entryIndex = 0; entryIndex < textEntries.length; entryIndex++) {
      if (spaceCounts[entryIndex] === 0) continue;
      const entry = textEntries[entryIndex];
      spacing.push({
        el: entry.el,
        property: "word-spacing",
        px: (parseFloat(entry.el.style.wordSpacing) || 0) - delta / scaleFactorOf(entry),
      });
    }
    return spacing;
  }
  const charCounts = textEntries.map((entry, entryIndex) =>
    entry.seg.allowLetterCorrection
      ? Array.from(entry.seg.text.slice(entryIndex === 0 ? entry.seg.edgeTrim.lead : 0)).length
      : 0,
  );
  const chars = charCounts.reduce((sum, count) => sum + count, 0);
  if (chars === 0) return spacing;
  const delta = adjustmentPx / chars;
  for (let entryIndex = 0; entryIndex < textEntries.length; entryIndex++) {
    if (charCounts[entryIndex] === 0) continue;
    const entry = textEntries[entryIndex];
    const computed = entry.el.ownerDocument.defaultView?.getComputedStyle(entry.el);
    spacing.push({
      el: entry.el,
      property: "letter-spacing",
      px: (parseFloat(computed?.letterSpacing ?? "") || 0) - delta / scaleFactorOf(entry),
    });
  }
  return spacing;
}

/**
 * Read phase of the measured wrap guarantee: models can drift
 * (variable-font expansion responds per glyph, not per calibration
 * string), and a line whose layout width exceeds the measure makes the
 * browser retreat to a mid-line boundary instead of overflowing. So
 * measure each intended line's true painted edge, then correct its spacing
 * to the modeled edge and retain only the intentional optical end margin.
 * The provisional safety margin prevents rewrapping until that correction
 * lands. Pure reads (one forced layout for the whole batch, however many
 * paragraphs it spans); apply the result with `applyCorrections`.
 */
function measureCorrections(
  pending,
  /** Whether each paragraph also needs detailed line correction. Width is
   * always validated, including for far-offscreen entries. */
  detailed,
) {
  const outcomes = [];
  let range = null;
  for (let i = 0; i < pending.length; i++) {
    try {
      const {
        doc,
        paragraph,
        lineElements,
        lineWidths,
        contentWidth,
        physicalFitLines,
        generatedOwners,
      } = pending[i];
      // A pending whose nodes were detached (the paragraph was re-patched,
      // restored, or replaced since it was queued) is stale: say so before
      // paying any geometry reads — detached nodes measure zero like skipped
      // content, and classifying them "hidden" would park them forever.
      const firstEntry = lineElements.find((l) => l.length > 0)?.[0];
      if (firstEntry === undefined || !firstEntry.el.isConnected) {
        outcomes.push({ status: "stale" });
        continue;
      }
      range ??= doc.createRange();
      const paragraphStyle = doc.defaultView?.getComputedStyle(paragraph);
      const rtl = paragraphStyle?.direction === "rtl";
      const fragments = fragmentBoxesOf(paragraph, paragraphStyle);
      if (!fragments.ok) {
        outcomes.push(
          fragments.reason === "not rendered"
            ? { status: "hidden" }
            : fragments.reason === "zero content width"
              ? { status: "collapsed" }
              : { status: "invalid", reason: fragments.reason },
        );
        continue;
      }
      if (Math.abs(fragments.contentWidth - contentWidth) > FRAGMENT_WIDTH_TOLERANCE_PX) {
        outcomes.push({
          status: "resized",
          width: fragments.contentWidth,
          minWidth: paragraphStyle?.minWidth ?? "auto",
          contain: paragraphStyle?.contain ?? "none",
        });
        continue;
      }
      // A stronger author rule can override the pinned pseudo after the
      // enhancement marker appears. A changed generated box invalidates the
      // measured edge, so return the paragraph to native layout.
      let generatedChanged = false;
      for (const { clone, snapshots } of generatedOwners) {
        for (let side = 0; side < 2; side++) {
          const actual = doc.defaultView.getComputedStyle(
            clone,
            side === 0 ? "::before" : "::after",
          );
          const snapshot = snapshots[side];
          if (snapshot === null) {
            if (actual.content !== "none" && actual.content !== "normal") {
              generatedChanged = true;
              break;
            }
          } else if (GENERATED_STYLE_PROPERTIES.some(
            (property, index) => actual.getPropertyValue(property) !== snapshot.style[index],
          )) {
            generatedChanged = true;
            break;
          }
        }
        if (generatedChanged) break;
      }
      if (generatedChanged) {
        outcomes.push({ status: "invalid", reason: "generated content changed after enhancement" });
        continue;
      }
      // An object width is a rigid model input, not DOM/canvas drift. Detect
      // it before line correction can squeeze the discrepancy out of prose.
      // Detected, not refreshed: this is the read pass, and the model it
      // reports on has to still describe the layout the caller measured — the
      // caller refreshes it when it acts (see the atomic-resized outcome).
      // Walked rather than collected: every paragraph pays this loop on every
      // correction pass, and prose — which is most of them — must allocate
      // nothing for it. The Set exists only where objects do, and only to keep
      // an object split across two lines from being measured twice.
      let atomicResized = false;
      let seen = null;
      for (const line of lineElements) {
        for (const entry of line) {
          const box = entry.seg?.atomic?.box;
          if (box === undefined) continue;
          seen ??= new Set();
          if (seen.has(box)) continue;
          seen.add(box);
          if (atomicWidthStale(box)) atomicResized = true;
        }
      }
      if (atomicResized) {
        outcomes.push({ status: "atomic-resized" });
        continue;
      }
      if (detailed?.[i] === false) {
        outcomes.push({ status: "hidden" });
        continue;
      }
      let sawInk = false;
      const paraCorrections = [];
      for (let li = 0; li < lineElements.length; li++) {
        const entries = lineElements[li];
        if (entries.length === 0) continue;
        if (foreignMutated(entries)) {
          // Ink must still come from a real rect read (valid regardless of
          // child mutation): asserting it would drop a layout-skipped
          // paragraph out of the hidden re-park pipeline and lose its
          // guaranteed reveal retry.
          if (!sawInk) {
            sawInk = entries.some(({ el }) => el.getBoundingClientRect().width > 0);
          }
          continue;
        }
        const availableWidth = lineWidths[li] ?? lineWidths[lineWidths.length - 1] ?? 0;
        const { rectPx, modelPx, ownMargins, lineRect, unmeasurable, split } = measureLineExtent(
          entries,
          range,
          rtl === true,
        );
        // Skipped content (content-visibility: auto off-screen) measures
        // zero rects; model widths and margins still parse, so the "is this
        // paragraph actually rendered" test uses rect reads only.
        if (rectPx !== 0) sawInk = true;
        // Recorded as ink first: the paragraph is rendered, it is only this
        // line's correction that cannot be derived.
        if (unmeasurable) continue;
        const layout = rectPx + modelPx;
        const overflow = layout - availableWidth;
        const textEntries = entries.filter(
          (entry) => entry.seg !== null,
        );
        const endText = textEntries[textEntries.length - 1];
        // A line the writer set tight to protect an object's junctions starts
        // that much further from its measure, so the window that tells a set
        // line from a ragged one has to move with it.
        const objectTighten = endText?.seg.objectTightenPx ?? 0;
        if (overflow > CORRECTION_WINDOW_PX - objectTighten) {
          const rightHang = endText?.seg.rightHangPx ?? 0;
          // Terminal-glyph and pseudo-hyphen removals are mutually exclusive
          // (a line ends in one or the other); both mean "this much of
          // rightHang is already out of the measured rects". A hung
          // fixed-separator run spreads its removal over the run's segments,
          // so the terminal side is a sum, not the last segment's share.
          const physicalEndHang =
            textEntries.reduce((sum, entry) => sum + (entry.seg.physicalEndHangPx ?? 0), 0) +
            (endText?.seg.hyphenEndHangPx ?? 0);
          // The wrap-safety pad shed from the terminal cluster is out of the
          // measured rects exactly as the hang removals are, but it is not
          // protrusion: it stays shed after correction (it is what keeps the
          // corrected line safe too), so it comes off the target and not off
          // the end margin below.
          const physicalPad = textEntries.reduce(
            (sum, entry) => sum + (entry.seg.physicalPadPx ?? 0),
            0,
          );
          const deliberateOverflow = endText?.seg.overflowPx ?? 0;
          const besideFloat = li < physicalFitLines;
          // The engine broke this modeled line — measured, Firefox does that at
          // a native <math> boundary as soon as the advance reaches the measure,
          // and Chromium does it at a segment boundary when an author NBSP
          // measures wider in the DOM than on canvas. Its painted edge now
          // belongs to a line box that is not this one, and correcting to that
          // coordinate is what turns a 1px overshoot into a 40px word space.
          // Summed widths still describe the line, though — a width does not
          // care which line box it is on — so it is corrected the way a line
          // beside a float is: physically, against the measure, with slack
          // enough that the engine takes the tail back.
          const physicalFit = besideFloat || split;
          // A line holding an object is set a sliver short of its measure: its
          // interior is the only interior the engine can still break, and it
          // breaks there on the cumulative advance at the junction — which an
          // end margin cannot reduce, sitting behind it. The writer leaves the
          // same slack (see WRAP_SAFETY_PAD_PX in segments.ts); this is what
          // keeps it once the correction has replaced the pad. The inline-block
          // of a scaled segment is such an object wherever it shares its line
          // (see hasObjectJunction), and it lays out a hair off where it
          // paints, since its end margin is modelled and this pass corrects to
          // the painted edge. The spare covers that too.
          const objectSpare =
            entries.some((entry) => entry.seg?.atomic !== undefined) ||
            (entries.length > 1 && entries.some((entry) => entry.scaleEl !== undefined))
              ? OBJECT_WRAP_SPARE_PX
              : 0;
          // Set lines should PAINT at the modeled edge too. The former
          // margin-only correction made their layout advance fit but left
          // Firefox's Georgia glyphs visibly 2–3px outside the column. Away
          // from a float we can read that coordinate directly. Beside a
          // float (which may occupy either edge), correct the physical line
          // width instead: content width = measure + intentional overhang,
          // while the matching negative end margin removes that overhang
          // from layout. The punctuation itself never moves away from its
          // preceding glyph.
          const physicalLayout = layout - ownMargins;
          let adjustmentPx;
          if (physicalFit) {
            adjustmentPx =
              physicalLayout -
              (availableWidth -
                FLOAT_WRAP_SPARE_PX -
                objectSpare +
                rightHang -
                physicalEndHang -
                physicalPad +
                deliberateOverflow);
          } else {
            const fragment = fragmentForLine(fragments.rects, lineRect, rtl === true);
            const contentEnd = contentEndOf(fragment, paragraphStyle, rtl === true);
            const paintEndEntry = entries[entries.length - 1];
            const painted = paintedEndOf(entries, endText, range, rtl === true);
            if (painted === null) continue;
            const paintRect = painted.rect;
            // The hyphen carrier is the one line-end box the engine can move
            // off this line on its own (an emergency break at its segment
            // boundary — see the neutralizations in `justify`; a `!important`
            // author licence still reaches it). A moved carrier reports the
            // next line's start, or the next column's top, and correcting to
            // that coordinate is what turns the deferred pass into a 50–75px
            // word-spacing blowout. It shares a line box with the text it
            // follows (same styling context, so same rect top) and the
            // fragment that line was measured against; failing either, the
            // line has re-wrapped and no correction can be measured — leave
            // its provisional pad standing, as for a foreign-mutated line.
            if (paintEndEntry.seg === null && endText !== undefined) {
              const textRect = endText.el.getBoundingClientRect();
              if (
                Math.abs(paintRect.top - textRect.top) > 0.5 ||
                fragmentForLine(fragments.rects, paintRect, rtl === true) !== fragment
              ) {
                continue;
              }
            }
            const desiredEnd =
              (rtl ? -contentEnd : contentEnd) + rightHang + deliberateOverflow - objectSpare;
            adjustmentPx = painted.value - desiredEnd;
          }
          const spacing = distributeAdjustment(textEntries, adjustmentPx);
          // With no legitimate spacing recipient, keep the provisional wrap
          // margin instead of changing an author no-break-space box. This is
          // the only faithful fallback for a line made solely of fixed boxes.
          if (Math.abs(adjustmentPx) > 0.001 && spacing.length === 0) continue;
          const lineEndEntry = entries[entries.length - 1];
          paraCorrections.push({
            el: lineEndEntry.el,
            marginEl: lineEndEntry.marginEndEl,
            // Spacing now puts the measured painted edge at the requested
            // optical position. Its matching layout exclusion is therefore
            // exactly the intentional hang/overfull amount; deriving this
            // margin again from summed DOM widths lets engine-specific inline
            // rounding leak back in (notably Firefox's persistent 1.5px).
            // The object spare is NOT part of this: the spacing above already
            // set the line that much short, so the advance this excludes is the
            // intentional hang alone. Counting the spare here too would take
            // the same slack out twice.
            marginPx: -(rightHang - (besideFloat ? physicalEndHang : 0) + deliberateOverflow),
            spacing: spacing.length > 0 ? spacing : undefined,
          });
        }
      }
      // No ink anywhere while the paragraph's own box measures fine is the
      // signature of layout-skipped content (`content-visibility: auto`
      // off-screen), which is waited out rather than acted on.
      outcomes.push(
        sawInk ? { status: "corrected", corrections: paraCorrections } : { status: "hidden" },
      );
    } catch (error) {
      // This paragraph's own reads failed. The shared range may have been left
      // pointing into its nodes, so drop it rather than carry it to the next.
      range = null;
      outcomes.push({ status: "invalid", reason: `threw while measuring: ${describeError(error)}` });
    }
  }
  return outcomes;
}

/** Write phase of the wrap guarantee. The corrective margin lands on the
 * line's END edge (inline-end: right in LTR, left in RTL) — hoisted OUT of
 * any cloned inline element that closes at this line end. Inside the clone
 * the negative margin shrinks the clone's own decoration box, visibly
 * pinching a padded chip's end inset; inline-end margins accumulate at the
 * same line edge wherever they sit in the nesting, so the hoist is
 * layout-neutral. A clone whose element continues onto the next line has
 * later children, so the walk stops there and the margin stays inside —
 * where that line actually ends. */
function applyCorrections(corrections) {
  for (const c of corrections) {
    for (const spacing of c.spacing ?? []) {
      spacing.el.style.setProperty(spacing.property, px(spacing.px));
    }
    let target = c.el;
    for (
      let parent = target.parentElement;
      parent !== null &&
      !parent.hasAttribute("data-justif") &&
      parent.lastChild === target;
      parent = target.parentElement
    ) {
      target = parent;
    }
    if (c.marginEl !== target) c.marginEl.style.marginInlineEnd = "0px";
    target.style.marginInlineEnd = px(c.marginPx);
  }
}

//#endregion

//#region dom/corrections

/**
 * The measured wrap guarantee, and the width negotiation that has to succeed
 * before it can run.
 *
 * A patch writes line segments modelled on measurements; this reads the result
 * back and corrects the difference. Two things can go wrong before a correction
 * is even meaningful — the paragraph's own measure may have moved under the
 * patch, and the paragraph may not be being laid out at all — and each has its
 * own answer here.
 */

/**
 * What one call to the patch writer did.
 *
 * @typedef {object} PatchOutcome
 * @property {boolean} changed
 * @property {PendingParagraph | null} pending
 */

/**
 * Where a correction pass announces a paragraph whose rendering it changed;
 * the controller supplies one that respects its own batching.
 *
 * @typedef {(p: HTMLElement) => void} NoteRelayout
 */

/**
 * What the correction pass needs from the controller that owns the paragraphs.
 * Named rather than captured: this is the whole coupling between the two, and
 * it is worth being able to read it in one place.
 *
 * @typedef {object} CorrectionHost
 * @property {(p: HTMLElement) => ParaState | undefined} ownedState
 * @property {(p: HTMLElement, reason: string) => boolean} bailToNative
 *   Leave the paragraph in its author DOM for good, telling user code why.
 *   Returns whether its rendering changed.
 * @property {(p: HTMLElement) => PatchOutcome} safePatch
 *   Re-break and re-write one paragraph, never throwing.
 * @property {(state: ParaState) => void} rebuildMetrics
 *   Rebuild measured runs and breaker items after a rigid object changes.
 * @property {(p: HTMLElement) => void} emitRelayout
 *   Tell user code a paragraph's rendering changed.
 * @property {(batch: readonly PatchEntry[]) => void} seedNearViewport
 *   Classify a batch's viewport proximity directly, for the window before
 *   IntersectionObserver has reported anything.
 * @property {() => void} restartPendingOrder
 *   Re-order the drain queue around newly queued paragraphs and run it.
 * @property {(batch: readonly PatchEntry[]) => void} verifyElementFloats
 *   Take a second look at the float geometry of the paragraphs just
 *   corrected, from the layout the patch itself produced.
 * @property {DrainQueues} queues
 *   The drain's queues: this pass parks what it cannot measure and queues
 *   the float re-layouts it discovers.
 * @property {boolean} tracksViewport
 *   False when the environment has no IntersectionObserver, in which case
 *   nothing is ever parked and every paragraph is corrected in full.
 * @property {() => boolean} viewportReady
 *   False until the observers have supplied the passive viewport state.
 */

/**
 * @typedef {object} PatchEntry
 * @property {HTMLElement} p
 * @property {PendingParagraph} pending
 * @property {"live" | "cleared"} [guard]
 *   How far this paragraph has got with the intrinsic-size repair during
 *   THIS flush: "live" while one is installed on trial, "cleared" once it
 *   proved not to be the cause and was taken back off. Absent on a paragraph
 *   repaired by an earlier flush — that one is simply author styling as far
 *   as this flush is concerned.
 * @property {string} [guardProperty]
 *   Which property the live repair wrote, so it can be taken back off.
 */

/**
 * Bind the correction pass to one controller. Everything below closes over
 * `host` and nothing else, so the coupling is exactly the interface above.
 */
function createCorrectionPass(host) {
  /**
   * Width-negotiation passes a batch may spend before a paragraph that still
   * disagrees with its own measure is handed back to the engine. Three cover
   * the longest sequence one paragraph can legitimately need — install the
   * guard, take it off again, break at the external measure — and the rest is
   * headroom for a cascade, where each paragraph's guard resizes the next and
   * every link costs a further pass.
   */
  const SETTLE_PASSES = 5;

  /** Hand one entry of a correction batch back to the engine for good. */
  const rejectPatch = (entry, reason, note) => {
    if (host.ownedState(entry.p) === undefined) return;
    host.queues.drop(entry.p);
    if (host.bailToNative(entry.p, reason)) note(entry.p);
  };

  /**
   * One read pass + one write pass for a batch of patched paragraphs.
   * Paragraphs whose content is layout-skipped (`content-visibility: auto`
   * off-screen) cannot be measured; their corrections are parked and retried when the IntersectionObserver reports
   * them near the viewport. Until then the provisional wrap-safety pad
   * keeps their lines from re-wrapping.
   *
   * A paragraph whose own measure moved under the patch is negotiated first
   * (`settleWidth`) and the whole batch re-read, since one paragraph's repair
   * can resize a shared ancestor.
   */
  const flushPatches = (
    batch,
    /** A caller that is already collecting relayout notifications for this
     * turn. Paragraphs re-broken or given back here join that set instead of
     * notifying immediately, so one paragraph is never announced twice. */
    changed,
  ) => {
    if (batch.length === 0) return;
    const noteRelayout = (p) => {
      if (changed === undefined) host.emitRelayout(p);
      else changed.add(p);
    };
    // IntersectionObserver cannot populate nearViewport synchronously. Until
    // its first report, classify this batch directly so visible corrections
    // land in the same task as their initial patch.
    if (host.tracksViewport && !host.viewportReady()) host.seedNearViewport(batch);
    let active = batch.filter((entry) => entry.p.isConnected);
    // Terminates on the filter below: past SETTLE_PASSES a mismatch is left
    // alone rather than negotiated, so a further pass can only be triggered by
    // an invalid or disowned paragraph — and both leave `active`, making each
    // such pass strictly shorter than the last.
    for (let pass = 0; active.length > 0; pass++) {
      // Only paragraphs near the viewport get line-by-line correction: the
      // rects of a content-visibility-skipped paragraph read as zeros but
      // still cost ~0.1ms each in WebKit, which at hundreds of off-screen
      // paragraphs would dominate the drain. Far paragraphs are parked after
      // the one paragraph-level read their own measure needs, and the viewport
      // observers promote them on approach. Without an IntersectionObserver
      // everything is corrected directly.
      const detailed = active.map(
        (entry) => !host.tracksViewport || host.queues.nearViewport.has(entry.p),
      );
      let outcomes;
      try {
        outcomes = measureCorrections(
          active.map((entry) => entry.pending),
          detailed,
        );
      } catch (error) {
        // A paragraph that cannot be measured reports that as its own outcome.
        // Reaching here means the read pass itself could not run, so nothing
        // in this batch has a trustworthy measure and native rendering is the
        // only state that cannot strand a provisional margin or stale float
        // geometry.
        console.error("justif: correction measurement threw", error);
        const reason = `correction measurement failed: ${describeError(error)}`;
        for (const entry of active) rejectPatch(entry, reason, noteRelayout);
        return;
      }
      // A repair or a re-break can resize a shared Grid/Flex ancestor, so any
      // write means every correction read in this layout describes a layout
      // that no longer exists: collect them, and discard the lot if anything
      // was written.
      let wrote = false;
      const corrections = [];
      const park = [];
      const measured = [];
      for (let i = 0; i < active.length; i++) {
        const entry = active[i];
        const outcome = outcomes[i];
        switch (outcome.status) {
          case "stale":
            break;
          case "hidden":
            park.push(entry);
            break;
          case "corrected":
            corrections.push(...outcome.corrections);
            measured.push(entry);
            break;
          case "atomic-resized": {
            const state = host.ownedState(entry.p);
            if (state === undefined) {
              wrote = true;
              break;
            }
            // Out of settling budget: leave the paragraph as it stands, and
            // leave the model describing what it stands at. The read pass
            // refreshes nothing, so the discrepancy is still there to be found
            // when this paragraph is next measured.
            if (pass >= SETTLE_PASSES) break;
            wrote = true;
            // Take the new widths now, in the write phase, and re-price the
            // paragraph against them.
            refreshAtomicWidths(state.scan);
            host.rebuildMetrics(state);
            state.lastPatch = "";
            const patched = host.safePatch(entry.p);
            if (patched.pending !== null) entry.pending = patched.pending;
            if (patched.changed) noteRelayout(entry.p);
            break;
          }
          case "invalid":
            rejectPatch(entry, outcome.reason, noteRelayout);
            wrote = true;
            break;
          case "collapsed":
            wrote = true;
            if (entry.guard === "live") {
              // Justif's own repair took the paragraph's width to nothing —
              // what inline-size containment does to an ancestor that is sized
              // FROM the paragraph rather than merely floored by it. Undo it
              // and read again.
              revertGuard(entry);
            } else {
              rejectPatch(entry, "content width collapsed to zero", noteRelayout);
            }
            break;
          case "resized": {
            const state = host.ownedState(entry.p);
            if (state === undefined) {
              // Not ours any more; the filter below drops it.
              wrote = true;
              break;
            }
            if (pass >= SETTLE_PASSES) {
              // Out of settling budget: something outside this paragraph keeps
              // moving its measure, and no repair available here reaches it.
              // Leave it enhanced at the measure it last broke to, with its
              // provisional wrap-safety pad standing — loose, but justified and
              // laid out — rather than hand a page of prose back to the engine
              // because one ancestor will not hold still.
              break;
            }
            wrote = true;
            settleWidth(
              entry,
              state,
              outcome.width,
              outcome.minWidth,
              outcome.contain,
              noteRelayout,
            );
            break;
          }
        }
      }
      if (wrote) {
        active = active.filter(
          (entry) => entry.p.isConnected && host.ownedState(entry.p)?.enhanced === true,
        );
        continue;
      }
      // Isolated separately from the read pass: a throw here has already
      // applied part of the batch, and the degraded state — every line keeping
      // its provisional wrap-safety pad, loose but laid out — is better than
      // reverting paragraphs that measured cleanly.
      try {
        applyCorrections(corrections);
        for (const entry of park) host.queues.hiddenCorrections.set(entry.p, entry.pending);
        host.verifyElementFloats(measured);
      } catch (error) {
        console.error("justif: correction write threw", error);
      }
      return;
    }
  };

  /**
   * The repair for a paragraph whose generated lines have pushed it wider,
   * chosen from what the paragraph's own computed style says about WHERE that
   * growth escaped to. Returns null when neither repair is available.
   */
  const intrinsicRepair = (minWidth, contain) => {
    // `auto` computes only on a flex or grid item, and only there does a box
    // have an automatic minimum size — which IS its min-content contribution.
    // The paragraph's own track is what grew, so drop that floor and nothing
    // else: the max-content contribution, and so the track's own result, stays
    // exactly what it was before the patch.
    if (minWidth === "auto") return { property: "min-width", value: "0px" };
    // An ordinary block has no automatic minimum to drop; its contribution has
    // travelled up to whichever ancestor IS an item, and nothing writable on
    // the paragraph reaches that ancestor's minimum. So stop the contribution
    // at its source instead. This is the blunter instrument — it suppresses the
    // max-content contribution too, which collapses an ancestor sized FROM the
    // paragraph — so the result is read back and reverted if it did harm.
    const guarded = withInlineSizeContainment(contain);
    return guarded === contain ? null : { property: "contain", value: guarded };
  };

  /** Take a trial repair back off, leaving the author's own value behind. */
  const revertGuard = (entry) => {
    const state = host.ownedState(entry.p);
    if (state !== undefined && entry.guardProperty !== undefined) {
      unmaskAuthorStyle(entry.p, state, entry.guardProperty);
    }
    entry.guard = "cleared";
  };

  /**
   * Reconcile one paragraph whose own measure moved between the patch that
   * wrote its segments and the layout that read them back. Enhancement may
   * change a paragraph's line breaks and height but never its own measure, so
   * a mismatch has exactly two causes: justif's own generated lines pushing
   * the paragraph wider, or a change from outside, which is simply the new
   * measure to break at.
   *
   * The first has one mechanism. Every generated line is `white-space: nowrap`,
   * which raises the paragraph's min-content contribution from its longest WORD
   * to its longest LINE — measured in WebKit, 88px to 185px for an ordinary
   * paragraph. A flex or grid item's automatic minimum size IS that
   * contribution, so a track sized to its own content is floored open and the
   * paragraph ends up wider than the author's layout asked for. Where the
   * paragraph is not itself the item, the same contribution travels up to
   * whichever ancestor is. `intrinsicRepair` answers both.
   *
   * One reading cannot tell the two causes apart, so a GROWN measure is
   * probed: write the repair, and if the width does not come back it was never
   * ours to fix. A SHRUNK measure is never probed — `nowrap` content can only
   * ever RAISE an intrinsic contribution, so a narrower measure (a classic
   * scrollbar appearing, a lazily loaded image, a font swap) is external by
   * construction.
   */
  const settleWidth = (entry, state, width, minWidth, contain, note) => {
    if (entry.guard === undefined) {
      if (width > entry.pending.contentWidth) {
        const repair = intrinsicRepair(minWidth, contain);
        if (repair !== null) {
          maskAuthorStyle(entry.p, state, repair.property, repair.value);
          entry.guard = "live";
          entry.guardProperty = repair.property;
          return;
        }
      }
    } else if (entry.guard === "live") {
      // The repair is in force and the measure is still wrong, so justif's own
      // content was not the cause (or an author `!important` outranks the
      // declaration). Take it off and read again — removing it moves the width
      // once more, so the break has to wait for that pass.
      revertGuard(entry);
      return;
    }
    // An external measure: no repair applied here, the trial has been cleared,
    // or a shrink was never ours to begin with.
    state.width = width;
    state.lastPatch = "";
    const outcome = host.safePatch(entry.p);
    if (outcome.pending !== null) entry.pending = outcome.pending;
    if (outcome.changed) note(entry.p);
  };

  return { flushPatches };
}

//#endregion

//#region dom/floats

/**
 * Keeping a paragraph's float intrusion honest.
 *
 * A paragraph that sets beside a float — a floated `::first-letter` drop cap,
 * or a leading floated element — breaks against narrowed measures for as many
 * lines as the float overlaps. Both numbers are read from live geometry, and
 * both move: the float's own box resizes, a font arrives and changes how many
 * lines an auto-height drop cap covers, the page reflows.
 *
 * Every path that re-reads them lands here, because the failure modes are
 * shared and sharp. A reading taken while the paragraph still holds the
 * PREVIOUS break's segments describes a rendering the model never chose —
 * commonly with the segments pushed under the float, which measures back as
 * "the float overlaps one line" and would stick, since re-breaking to it moves
 * the float's box not at all. So `refreshElementFloat` refuses to read a
 * paragraph whose width is in flight ("stale"), and the post-patch
 * verification re-reads from the layout the patch itself produced, where a
 * differing answer means the FIRST reading was the stale one.
 *
 * An unreadable float is deliberately not a verdict here: whether that means
 * "wait" or "give the paragraph back to the engine" depends on whether the
 * float is painted at all, which only the caller knows. An element that is no
 * longer floated is a different answer again, and has to be told apart before
 * the box is measured — it collapses to nothing exactly like one that is not
 * being rendered.
 */

/** Sub-pixel noise in a live rect read must not count as a geometry
 * change, or every remeasure would invalidate every float paragraph. */
function floatGeometryEquals(a, b) {
  return Math.abs(a.inlineSize - b.inlineSize) <= 0.05 && a.lines === b.lines;
}

/**
 * What float tracking needs from the controller that owns the paragraphs.
 *
 * @typedef {object} FloatHost
 * @property {() => boolean} destroyed
 * @property {readonly HTMLElement[]} paragraphs
 *   Every paragraph this controller holds.
 * @property {(p: HTMLElement) => ParaState | undefined} ownedState
 * @property {(p: HTMLElement, reason: string) => boolean} bailToNative
 *   Leave the paragraph in its author DOM for good, telling user code why.
 *   Returns whether its rendering changed.
 * @property {(p: HTMLElement, reason: string) => void} declineRestored
 *   The same, for a paragraph whose managed output this pass has ALREADY
 *   restored: the DOM is the author's again, so only the record, the skip and
 *   the relayout are left to settle. Rebinding the observation is the
 *   controller's to sequence, which is why this is one call and not three.
 * @property {(p: HTMLElement) => void} emitRelayout
 *   Tell user code a paragraph's rendering changed.
 * @property {DrainQueues} queues
 *   Whether a paragraph's width is in flight, and where a discovered
 *   re-layout is queued.
 * @property {() => void} restartPendingOrder
 *   Re-order the drain queue around newly queued paragraphs and run it.
 */

/** Bind float tracking to one controller. */
function createFloatTracking(host) {
  let floatObserver = null;
  /** The element currently observed for each paragraph, and back again. Two
   * maps because a notification arrives keyed by the float, while every other
   * path here starts from the paragraph. */
  const observedFloat = new Map();
  const floatParagraph = new WeakMap();

  /**
   * The one second look at an element float's geometry, shared by every path
   * that re-reads it (post-patch verification, remeasures, the float's own
   * resize notifications): measure the rendered float, compare with the
   * shared tolerance, and on a real change store the new intrusion and
   * invalidate the paragraph's last patch so the next layout uses it.
   *
   * "unmeasurable" is deliberately not acted on here: the caller decides
   * whether an unreadable float means "wait" (an unrendered float keeps the
   * geometry on record) or "bail" (the resize observer, for a float that is
   * painted yet cannot be read).
   *
   * "stale" protects the geometry on record from a layout that is no
   * layout at all. Mid-drag, the segments on screen were built for a width
   * the paragraph no longer has — the engine has already reflowed them, and
   * commonly pushed the ones that no longer fit beside the float under it —
   * so rects read now describe a rendering the model never chose. Writing
   * an intrusion measured from one (observed count 0, the vertical
   * prediction collapsed) is how a resize could leave a tall drop cap with
   * one narrowed line and a paragraph-sized hole beside it.
   */
  const refreshElementFloat = (p, state, intrusion, source, verify) => {
    if (host.queues.pendingWidths.has(p)) return "stale";
    const widthNow = contentWidthOf(p);
    if (typeof widthNow !== "number" || Math.abs(widthNow - state.width) > 0.05) {
      return "stale";
    }
    const rendered = source ?? state.renderedFloat ?? intrusion.source;
    // Asked before measuring, because the two failures need opposite answers
    // and the box cannot tell them apart: an element the author has stopped
    // floating collapses to nothing exactly like one that is not being
    // rendered. `float` is the only thing that says which happened.
    const direction = state.scan.direction === "rtl" ? "rtl" : "ltr";
    if (physicalFloatSide(getComputedStyle(rendered).float, direction) === null) {
      return "unfloated";
    }
    const next = renderedElementFloatIntrusionOf(p, rendered, intrusion, verify);
    if (next === null) return "unmeasurable";
    if (floatGeometryEquals(next, intrusion)) return "unchanged";
    state.scan.floatIntrusion = next;
    state.lastPatch = "";
    return "changed";
  };

  /**
   * The author has stopped floating this paragraph's leading element. Its
   * intrusion is not merely unreadable, it is gone — and the enhanced DOM is
   * built around a float that no longer exists, so the line widths and the
   * ornament's placement are both wrong. Hand the paragraph back to the
   * engine rather than leave it set to a measure nothing takes away from.
   *
   * Recoverable: `rescan()` always re-reads a paragraph whose float was part
   * of the decision, so this is undone by a re-read once the page settles.
   */
  const declineUnfloated = (p) => {
    host.queues.drop(p);
    const changed = host.bailToNative(p, "leading floated element is no longer floated");
    rebind(p);
    if (changed) host.emitRelayout(p);
  };

  /**
   * Second look at a float's intrusion, from the layout the patch
   * just produced. The first reading after a width change is taken while the
   * paragraph still holds the PREVIOUS break's segments; when those no longer
   * fit beside the float the engine pushes them under it, and the tail rects
   * then say the float overlaps a single line — an answer that would stick,
   * since re-breaking to it changes the float's own box not at all.
   *
   * Measuring again here breaks that: this layout was built from the geometry
   * it is being measured against, so a differing answer means the first
   * reading was the stale one. The pair converges (the corrected break puts
   * text beside the float, which measures back the same), and the equality
   * test is what ends it.
   */
  const verifyElementFloats = (batch) => {
    let queued = false;
    for (const { p, pending } of batch) {
      const state = host.ownedState(p);
      const intrusion = state?.scan.floatIntrusion;
      if (state === undefined || intrusion === null || intrusion === undefined) continue;
      const source = intrusion.kind === "element" ? state.renderedFloat : pending.floatSource;
      if (intrusion.kind === "first-letter" && source !== null) {
        const inlineSize = floatInlineSizeOf(p);
        if (inlineSize !== null && Math.abs(inlineSize - intrusion.inlineSize) > 0.05) {
          state.scan.floatIntrusion = { ...intrusion, inlineSize };
          state.lastPatch = "";
          host.queues.pendingFloatRelayout.add(p);
          queued = true;
          continue;
        }
      }
      if (
        source !== null &&
        !host.queues.pendingWidths.has(p) &&
        displacedFloatLines(p, source, pending.lineElements, intrusion.lines)
      ) {
        host.queues.drop(p);
        const changed = host.bailToNative(p, "corrected lines do not fit beside the float");
        rebind(p);
        if (changed) host.emitRelayout(p);
        continue;
      }
      if (intrusion.kind !== "element") continue;
      // Unmeasurable is not a verdict: the paragraph keeps the geometry it
      // has, exactly as the resize observer leaves an unrendered float alone.
      if (refreshElementFloat(p, state, intrusion, undefined, true) !== "changed") continue;
      host.queues.pendingFloatRelayout.add(p);
      queued = true;
    }
    if (queued) host.restartPendingOrder();
  };

  /** Re-read every managed paragraph's float geometry from the rendering it
   * currently has. Returns whether any of it moved. */
  const refreshIntrusions = () => {
    let changed = false;
    for (const p of host.paragraphs) {
      const state = host.ownedState(p);
      if (state === undefined || state.scan.floatIntrusion === null) continue;
      if (state.scan.floatIntrusion.kind === "element") {
        const verdict = refreshElementFloat(
          p,
          state,
          state.scan.floatIntrusion,
          undefined,
          false,
        );
        // Also checked here, not just in the observer: with `observeResize`
        // off there is no observer, and this is the only pass that looks.
        if (verdict === "unfloated") declineUnfloated(p);
        else if (verdict === "changed") changed = true;
        continue;
      }
      const nextInlineSize = floatInlineSizeOf(p);
      if (nextInlineSize === null) continue;
      // With unchanged font probes, only the live inline size needs this
      // cheap refresh. Enhanced nowrap fragments are not an independent
      // source of truth for native overlap count: Safari can push a wide
      // provisional segment below the float and report one affected line,
      // creating a self-reinforcing re-break. Font changes take the native
      // restoration path below and re-read both dimensions instead.
      if (Math.abs(nextInlineSize - state.scan.floatIntrusion.inlineSize) > 0.05) {
        state.scan.floatIntrusion = {
          kind: "first-letter",
          inlineSize: nextInlineSize,
          lines: state.scan.floatIntrusion.lines,
          style: state.scan.floatIntrusion.style,
        };
        changed = true;
      }
    }
    return changed;
  };

  /** Font changes can alter an auto-height first-letter's overlap count,
   * which the enhanced nowrap fragments cannot reveal. Restore all managed
   * drop caps to their author DOM in one write phase, then measure the same
   * native geometry used by the initial scan. Re-enhancement happens in the
   * immediately following remeasureAll call, before the browser can paint. */
  const refreshNativeIntrusions = () => {
    if (host.destroyed()) return false;
    const candidates = host.paragraphs.flatMap((p) => {
      const state = host.ownedState(p);
      return state !== undefined && state.scan.floatIntrusion !== null ? [{ p, state }] : [];
    });
    let changed = false;
    for (const { p, state } of candidates) {
      host.queues.drop(p);
      if (restoreManagedOutput(p, state)) changed = true;
    }
    for (const { p, state } of candidates) {
      const next = floatIntrusionOf(
        p,
        state.scan.runs.map((run) => run.text).join(""),
        state.scan.floatIntrusion ?? undefined,
      );
      if (next === null) {
        host.declineRestored(p, "could not remeasure paragraph float after font change");
        continue;
      }
      if (!floatGeometryEquals(next, state.scan.floatIntrusion)) changed = true;
      state.scan.floatIntrusion = next;
    }
    return changed;
  };

  /**
   * Point the observation at whatever element now carries this paragraph's
   * float — the rendered clone once one exists, the author's source before
   * that — and stop observing whatever it carried before. A paragraph with no
   * element float is simply unobserved, which is also how a decline and a
   * teardown release one.
   */
  const rebind = (p, state = host.ownedState(p)) => {
    const prior = observedFloat.get(p);
    const intrusion = state?.scan.floatIntrusion;
    const next =
      intrusion?.kind === "element" ? (state?.renderedFloat ?? intrusion.source) : undefined;
    if (prior === next) return;
    if (prior !== undefined) {
      floatObserver?.unobserve(prior);
      observedFloat.delete(p);
    }
    if (next !== undefined) {
      observedFloat.set(p, next);
      floatParagraph.set(next, p);
      floatObserver?.observe(next);
    }
  };

  /** Start watching the floats themselves, so a float that resizes under a
   * paragraph re-breaks it. Called only where the controller observes resizes
   * at all. */
  const attachObserver = () => {
    if (typeof ResizeObserver === "undefined") return;
    floatObserver = new ResizeObserver(onFloatResize);
    // Adopt the bindings already on record. The initial commit patches every
    // paragraph before observation is attached, so those floats are bound but
    // unobserved — and `rebind` returns early on a binding that has not
    // changed, so it would never pick them up.
    for (const source of observedFloat.values()) floatObserver.observe(source);
  };

  const onFloatResize = (entries) => {
    let queued = false;
    for (const entry of entries) {
      const p = floatParagraph.get(entry.target);
      if (p === undefined || observedFloat.get(p) !== entry.target) continue;
      const state = host.ownedState(p);
      const intrusion = state?.scan.floatIntrusion;
      if (state === undefined || intrusion?.kind !== "element") {
        floatObserver?.unobserve(entry.target);
        observedFloat.delete(p);
        continue;
      }
      const verdict = refreshElementFloat(p, state, intrusion, entry.target, false);
      if (verdict === "unfloated") {
        declineUnfloated(p);
        continue;
      }
      if (verdict === "unmeasurable") {
        // A float that has stopped being rendered — an ancestor turned
        // `display: none`, a tab panel closed — notifies at 0×0, and its
        // computed `width` reverts to `auto`, which no geometry can be
        // read from. Nothing is wrong with the paragraph: it just has no
        // boxes to measure. Leave the enhancement alone and wait for the
        // notification that arrives when it is laid out again, or the
        // teardown below would strand it natively rendered for good (the
        // recovery notification carries the geometry already on record,
        // so the equality test below would find nothing to re-queue).
        const box = entry.contentBoxSize?.[0];
        const painted =
          box !== undefined
            ? box.inlineSize > 0 || box.blockSize > 0
            : entry.contentRect.width > 0 || entry.contentRect.height > 0;
        if (!painted) continue;
        host.queues.drop(p);
        const changed = host.bailToNative(
          p,
          "could not remeasure leading floated element after resize",
        );
        rebind(p);
        if (changed) host.emitRelayout(p);
        continue;
      }
      if (verdict !== "changed") continue;
      host.queues.pendingFloatRelayout.add(p);
      queued = true;
    }
    if (queued) host.restartPendingOrder();
  };

  const disconnect = () => {
    floatObserver?.disconnect();
    floatObserver = null;
    observedFloat.clear();
  };

  return {
    refreshElementFloat,
    verifyElementFloats,
    refreshIntrusions,
    refreshNativeIntrusions,
    rebind,
    attachObserver,
    disconnect,
  };
}

//#endregion

//#region dom/font-probes

/**
 * Which font faces the content actually needs, and whether they have arrived.
 *
 * The initial enhancement commits against whatever is RENDERING at that
 * moment, so a webfont still in flight is measured as its fallback. Something
 * then has to decide when the real face has landed and the layout must be
 * rebuilt — and `document.fonts` cannot be that something: `check()` answers
 * true for a still-loading face whenever the font string carries an available
 * fallback (WebKit), and `loadingdone` never fires at all for CSS-initiated
 * loads there. Measured advances are the only ground truth, so this samples
 * each face against the text the content really sets and watches those numbers
 * move.
 */

/**
 * One entry per ctx font the content needs. `sample` holds every distinct
 * code point set in that font — faces are matched by unicode-range against
 * concrete text, so both the load() await and the change probe must carry the
 * scripts the content really uses (document.fonts.load() defaults to U+0020; a
 * fixed Latin sentinel is blind to a Greek/CJK/symbol subset face).
 * `kernSample` is a slice of RAW run text: real letter sequences, so a face
 * that differs from its fallback only in kerning/shaping of adjacent pairs —
 * metric-clone families, size-adjust-tuned fallbacks — still moves a probe
 * even when per-glyph advances match. Baselines are the advances as of the
 * last commit/re-measure.
 *
 * @typedef {object} FontProbe
 * @property {string} font
 * @property {string} sample
 * @property {string} kernSample
 * @property {number} baseline
 * @property {number} kernBaseline
 */

const KERN_SAMPLE_MAX = 256;

/**
 * Per-font samples: every DISTINCT code point the content sets in that font,
 * spaces included (they size the glue), plus a raw-text kerning slice. No
 * injected seed — foreign-script filler would force unrelated subset faces to
 * download — and no cap on the code points: discarding later ones would blind
 * both the load() await and the change probe to exactly the scripts it dropped
 * (CJK documents, aggressively partitioned unicode-range families).
 * Distinctness bounds the sample; probeAdvance measures in chunks, so cost
 * stays flat even for ideographic content.
 */
function collectFontProbes(scans, hyphenating) {
  const fontSample = new Map();
  const sampleFor = (font) => {
    let sample = fontSample.get(font);
    if (sample === undefined) {
      sample = { chars: new Set(), ascii: new Uint8Array(128), kern: "" };
      fontSample.set(font, sample);
    }
    return sample;
  };
  const addText = (font, text) => {
    const s = sampleFor(font);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 128) {
        if (s.ascii[code] === 1) continue;
        s.ascii[code] = 1;
        s.chars.add(text[i]);
      } else {
        const cp = String.fromCodePoint(text.codePointAt(i));
        s.chars.add(cp);
        i += cp.length - 1;
      }
    }
    if (s.kern.length < KERN_SAMPLE_MAX) {
      s.kern += text.slice(0, KERN_SAMPLE_MAX - s.kern.length);
    }
  };
  for (const scan of scans) {
    for (const spec of scan.specs) {
      sampleFor(ctxFontOf(spec));
    }
    for (const run of scan.runs) {
      const font = ctxFontOf(scan.specs[run.spec]);
      // ASCII — nearly every code unit of a Latin document — is screened by a
      // flat table first: this walk covers every character of every run, and
      // hashing the same 70-odd strings into a Set was most of its cost.
      addText(font, run.text);
      for (const generated of [...(run.generatedStart ?? []), ...(run.generatedEnd ?? [])]) {
        addText(ctxFontOf(scan.specs[generated.spec]), generated.text);
      }
      // Atomic contents never enter normal runs, but their faces still decide
      // the rigid width the breaker assigns the object. Await them explicitly
      // instead of widening controller.ready to every font loading anywhere
      // in the document.
      for (const atomic of run.atomic?.fonts ?? []) addText(atomic.font, atomic.text);
      // Hyphenatable content renders a "-" the runs may not contain (the
      // break glyph is measured per spec and painted via ::after) — a face
      // serving U+002D must be awaited and watched too.
      if (hyphenating || run.text.includes("\u00AD")) sampleFor(font).chars.add("-");
    }
  }
  // A font no run draws from (a base spec whose text all sits in inline
  // children) still sizes the paragraph's word spaces — its space glyph is
  // the one piece of it the layout consumes.
  return [...fontSample].map(([font, s]) => ({
    font,
    sample: s.chars.size === 0 ? " " : [...s.chars].join(""),
    kernSample: s.kern,
    baseline: 0,
    kernBaseline: 0,
  }));
}
/** Take the advances as they stand now as the baselines to compare against —
 * after a commit or a re-measure, which is what makes them current. */
function reprobeBaselines(probes) {
  for (const f of probes) {
    f.baseline = probeAdvance(f.font, f.sample);
    f.kernBaseline = probeAdvance(f.font, f.kernSample);
  }
}

/** Has any sampled face changed what it measures since the last baseline? */
function probesChanged(probes) {
  return probes.some(
    (f) =>
      Math.abs(probeAdvance(f.font, f.sample) - f.baseline) > 0.01 ||
      Math.abs(probeAdvance(f.font, f.kernSample) - f.kernBaseline) > 0.01,
  );
}

//#endregion

//#region dom/observe

/**
 * One shared ResizeObserver for all enhanced paragraphs, delivered
 * synchronously from the observer callback. That callback runs after layout
 * and BEFORE paint, so a handler that re-breaks a paragraph there replaces
 * the engine's own reflow of now-stale segments in the same rendering
 * update — the invalid intermediate never paints. Deferring even one frame
 * lets a width drag flash invalid layouts, most visibly a float paragraph's
 * prose thrown below its drop cap.
 *
 * Entries carry the observed content-box inline size. That number is a CHANGE
 * SIGNAL, not a measurement: it is in untransformed CSS pixels, so it cannot be
 * compared against geometry read from client rects, and the caller re-reads any
 * element it reports as changed. What it is good for is the common notification
 * this observer delivers — a paragraph whose height moved and whose width did
 * not — which it settles without forcing a layout read.
 *
 * A handler that mutates an observed element's size inside this delivery
 * would make the observer's loop guard report "ResizeObserver loop
 * completed with undelivered notifications" on the console. `suspend`
 * exists for exactly that: the handler declares the elements it is about to
 * re-break, their observation stops for the remainder of this frame, and
 * resumption's initial notification a frame later reports the size already
 * on record — which the handler already treats as a no-op, ending the
 * chain.
 */

/**
 * @typedef {object} WidthObserver
 * @property {(el: Element) => void} observe
 * @property {(el: Element) => void} unobserve
 * @property {(el: Element) => void} suspend
 *   Stop watching `el` until the next frame: the caller is about to change
 *   its size inside this observer's own delivery (see module comment).
 * @property {() => void} disconnect
 */

function createWidthObserver(
  /** Observed content-box inline size per element — a change signal only; see
   * the module comment. */
  onWidths,
) {
  const suspended = new Set();
  let frame = 0;

  const resume = () => {
    frame = 0;
    for (const el of suspended) observer.observe(el, { box: "content-box" });
    suspended.clear();
  };

  const observer = new ResizeObserver((entries) => {
    const batch = new Map();
    for (const entry of entries) {
      const size = entry.contentBoxSize?.[0];
      batch.set(entry.target, size !== undefined ? size.inlineSize : entry.contentRect.width);
    }
    onWidths(batch);
  });

  return {
    observe: (el) => {
      suspended.delete(el);
      observer.observe(el, { box: "content-box" });
    },
    unobserve: (el) => {
      observer.unobserve(el);
      suspended.delete(el);
    },
    suspend: (el) => {
      observer.unobserve(el);
      suspended.add(el);
      if (frame === 0) frame = requestAnimationFrame(resume);
    },
    disconnect: () => {
      observer.disconnect();
      suspended.clear();
      if (frame !== 0) cancelAnimationFrame(frame);
    },
  };
}

//#endregion

//#region dom/reread

/**
 * Re-reading a paragraph's author styling, and re-deciding what to do about it.
 *
 * An enhancement is built from what the author's CSS said at the moment it was
 * read. That answer can go stale — a class swap, a theme toggle, a media query
 * — and the paragraph then has to be restored, read again, and re-enhanced (or
 * declined) from scratch.
 *
 * The hard part is reading honestly. Justif's own inline declarations mask
 * several of the properties the scan depends on, and an inline declaration
 * outranks the author's stylesheet, so on those paragraphs the author's
 * current value is invisible until the mask is lifted. Worse, the drop-in
 * transitions those very properties, and a discretely-interpolated property
 * computes as its OLD value for as long as its transition runs — so a lift and
 * a read inside one frame reads back exactly what was just replaced. Every
 * read here is therefore fenced: transitions off, mask lifted, read, mask
 * back, transitions on.
 *
 * What survives a re-read is deliberately narrow: the paragraph's identity and
 * the author's own style attribute. Everything else is rebuilt, because the
 * whole point is that the previous answer is no longer trusted.
 */

/**
 * The paragraph's styling as it computes right now.
 *
 * (One asymmetry worth knowing, on engines that autosize text: the scan reads
 * with autosizing suppressed and an enhanced paragraph keeps that suppression,
 * but a managed NATIVE one does not, so its `font-size` can read back
 * differently there. The cost is a redundant rescan, not a wrong one.)
 */
function styleKeyNow(p) {
  const style = getComputedStyle(p);
  return `${paragraphStyleKey(style)} ${style.textIndent}`;
}

/**
 * Turn CSS transitions off on `targets` for the duration of a re-read, and
 * return the undo. Not an optimization — the re-read is wrong without it.
 *
 * The drop-in's watcher transitions the very properties the scan reads, and a
 * discretely-interpolated property computes as its OLD value for as long as its
 * transition runs. So every style justif changes and then reads back inside one
 * frame — the lift below, and the declarations `unmaskAuthorStyle` takes off
 * before the fresh scan — reads back as the value it just replaced. Measured:
 * the scan saw `hyphens: manual`, the declaration it had removed a moment
 * earlier, and re-enhanced the paragraph as though the author had asked for it.
 *
 * It also means a re-read raises no transitions of its own, so the watcher hears
 * no echo of it (`ECHO_PROPERTIES` in auto-watch.ts covers what little slips past).
 */
function suppressTransitions(targets) {
  // A class, selecting a rule in justif's own stylesheet — NOT an inline
  // declaration. The style attribute is the author's, saved and restored on
  // their behalf, and anything justif leaves in it while a re-read is under way
  // is liable to be captured as theirs.
  for (const p of targets) p.classList.add(NO_TRANSITION_CLASS);
  return () => {
    for (const p of targets) {
      p.classList.remove(NO_TRANSITION_CLASS);
      // An empty class attribute is not what the author wrote either.
      if (p.classList.length === 0 && p.getAttribute("class") === "") {
        p.removeAttribute("class");
      }
    }
  };
}

/**
 * Temporarily suppress text autosizing on every source run before the scan,
 * returning the undo. WebKit exposes an already-active autosizing multiplier
 * through computed font sizes; applying the permanent opt-out only when output
 * was written would therefore measure boosted text and render it unboosted. Do
 * all writes up front so the first computed-style read pays one batched style
 * recalculation, then restore every style attribute byte-for-byte before
 * measurement or user code can observe the temporary declarations.
 */
function suppressAutosizingForScan(paragraphs) {
  const saved = [];
  const seen = new WeakSet();
  const disable = (el) => {
    if (seen.has(el)) return;
    seen.add(el);
    saved.push({ el, style: el.getAttribute("style") });
    disableTextAutosizing(el);
  };
  for (const p of paragraphs) {
    if (states.get(p)?.enhanced) continue;
    disable(p);
    for (const el of p.querySelectorAll("*")) {
      if (el instanceof HTMLElement) disable(el);
    }
  }
  return () => {
    for (const { el, style } of saved) {
      restoreStyleAttribute(el, style);
    }
  };
}

/**
 * What this controller has decided about each paragraph, and what it needs to
 * remember to be able to decide again.
 *
 * Shared, because both directions of the lifecycle touch it: the forward pass
 * records a decision as it scans and promotes, and the re-read pass compares
 * against those records and clears them. Per controller — a destroy() plus a
 * fresh justify() deliberately gets a clean slate, so content that previously
 * caused a decline gets another chance once it is fixed.
 *
 * @typedef {object} AdoptionRecord
 * @property {Map<HTMLElement, ParagraphScan>} scanned
 *   Scans taken but not yet promoted into a live state.
 * @property {WeakSet<HTMLElement>} bailed
 *   Paragraphs declined for good — until a re-read gives them another go.
 * @property {WeakMap<HTMLElement, string>} decidedStyleKey
 *   The author styling behind the current decision about each paragraph — the
 *   scan it kept, or the styling it declined. A re-read compares against it to
 *   answer "could reading again reach a different answer?", so a declined
 *   paragraph is retried exactly when its styling changes, and an enhanced one
 *   is left alone until its own does.
 * @property {WeakSet<HTMLElement>} floatDecisions
 *   Float decisions depend on descendant CSS, which the paragraph-only style
 *   key cannot see. An explicit rescan always re-reads these targets.
 * @property {WeakMap<HTMLElement, string | null>} carriedStyleAttr
 *   A re-read paragraph's saved style attribute, handed from the state being
 *   dropped to the one about to replace it. Without it the new state would save
 *   the attribute as it stands, which the CSSOM has re-serialized — and
 *   `destroy()`'s byte-for-byte restoration would quietly lose whatever does not
 *   survive a round trip (a fallback declaration pair, a property this engine
 *   does not parse).
 *
 *   It stays the attribute as first seen, so an inline declaration the author
 *   added after enhancement lives on in the DOM and is honoured by every
 *   re-read, but is still restored away at teardown — exactly as it was before
 *   re-reading existed.
 */

function createAdoptionRecord() {
  return {
    scanned: new Map(),
    bailed: new WeakSet(),
    decidedStyleKey: new WeakMap(),
    floatDecisions: new WeakSet(),
    carriedStyleAttr: new WeakMap(),
  };
}

/**
 * What the re-read pass needs from the controller that owns the paragraphs.
 *
 * @typedef {object} RereadHost
 * @property {(p: HTMLElement) => ParaState | undefined} ownedState
 * @property {(targets: readonly HTMLElement[]) => void} adopt
 *   Read `targets` and enhance whatever of them can be — the same adoption
 *   sequence the first pass runs.
 * @property {(p: HTMLElement) => void} emitRelayout
 *   Tell user code a paragraph's rendering changed.
 * @property {(p: HTMLElement) => void} resyncObservation
 *   Point every observer at this paragraph as it now stands, or stop
 *   observing it if this controller no longer manages it.
 * @property {() => void} reprobeBaselines
 *   Take the font-probe baselines again, against the paragraphs as rebuilt.
 * @property {DrainQueues} queues
 *   Where a dropped paragraph's queued work is forgotten.
 */

function createRereadPass(record, host) {
  /**
   * The AUTHOR's key for each paragraph — what `styleKeyNow` would read if justif
   * had never touched it. Justif's own `hyphens`, one-line `text-indent`, and
   * intrinsic-size `min-width`/`contain` declarations can mask key properties.
   * An inline declaration outranks the author's stylesheet, so on those
   * paragraphs the author's current value is otherwise invisible.
   *
   * Each masked declaration is put back to what the author had there — their own
   * inline value, or nothing — rather than simply removed, since removing it
   * would let the read fall through to a rule their inline declaration had
   * overridden. Batched into write → read → write, so any number of paragraphs
   * costs two style recalculations, with no paint between them and every
   * declaration back where it was at the end.
   *
   * The lift IS a style change while it lasts, so on a page that transitions these
   * properties it produces transition events of its own. Recognizing that echo
   * belongs to whoever listens for those events — the drop-in, which knows it
   * asked for this — and not here.
   */
  const authorStyleKeys = (targets) => {
    const undo = [];
    for (const p of targets) {
      const lifting = (host.ownedState(p)?.masked ?? []).filter(
        // Not ours any more: the author (or a script, or the inspector) has
        // written this property since, so what computes IS their current value.
        (mask) => mask.inKey && p.style.getPropertyValue(mask.property) === mask.ours,
      );
      if (lifting.length === 0) continue;
      for (const { property, ours, oursPriority, author, authorPriority } of lifting) {
        if (author === "") p.style.removeProperty(property);
        else p.style.setProperty(property, author, authorPriority);
        undo.push(() => p.style.setProperty(property, ours, oursPriority));
      }
    }
    const keys = new Map(targets.map((p) => [p, styleKeyNow(p)]));
    for (const restoreMask of undo) restoreMask();
    return keys;
  };

  /**
   * The re-read itself: compare, then re-adopt whatever now reads differently.
   */
  const reread = (considered) => {
    // Transitions come off only where this pass will actually write: the
    // paragraphs whose masked declarations have to be lifted for the comparison,
    // and then the ones being re-adopted. Suppressing on all of them would touch
    // the class attribute of every paragraph on the page for a check that in the
    // ordinary case changes nothing — visible to any MutationObserver the page
    // has of its own.
    const lifted = considered.filter((p) =>
      (host.ownedState(p)?.masked ?? []).some((mask) => mask.inKey),
    );
    const restoreLifted = suppressTransitions(lifted);
    let current;
    try {
      current = authorStyleKeys(considered);
    } finally {
      restoreLifted();
    }
    // Descendant CSS is absent from the paragraph key. A live object whose
    // advance moved is enough evidence to do the destructive full reread;
    // unchanged object paragraphs retain their DOM and any selection in it.
    const atomicChanged = new Set(
      considered.filter((p) => {
        const state = host.ownedState(p);
        return state !== undefined && refreshAtomicWidths(state.scan);
      }),
    );
    const stale = considered.filter(
      (p) =>
        record.floatDecisions.has(p) ||
        atomicChanged.has(p) ||
        record.decidedStyleKey.get(p) !== current.get(p),
    );
    if (stale.length === 0) return [];
    const restoreStale = suppressTransitions(stale);
    try {
      return readapt(stale);
    } finally {
      restoreStale();
    }
  };

  /** Restore `stale` to author styling, read it again, and enhance what can be. */
  const readapt = (stale) => {
    /** Had rendered output to lose, for the relayout report below. */
    const wasEnhanced = new Set();
    for (const p of stale) {
      const state = host.ownedState(p);
      if (state !== undefined) {
        if (state.enhanced) wasEnhanced.add(p);
        // The scan has to read author CSS, so justif's own declarations come
        // off first — one property at a time, so that an inline edit the author
        // made since is honoured rather than reverted.
        const saved = state.originalStyleAttr;
        unmaskAuthorStyle(p, state);
        if (authorRewroteStyleAttribute(p, saved)) {
          // Their attribute now, so let the next state save it as it stands.
          record.carriedStyleAttr.delete(p);
        } else {
          // Untouched: put the author's own TEXT back and carry it across, so
          // `destroy()` still restores it byte-for-byte however many times this
          // paragraph has been re-read. Undoing our declarations individually
          // leaves a CSSOM serialization, which drops what does not survive a
          // round trip — a fallback declaration pair, a property this engine
          // does not parse.
          restoreStyleAttribute(p, saved);
          record.carriedStyleAttr.set(p, saved);
        }
        restoreManagedOutput(p, state, "keep");
        states.delete(p);
        host.queues.drop(p);
      }
      record.bailed.delete(p);
      record.floatDecisions.delete(p);
      record.scanned.delete(p);
    }
    host.adopt(stale);
    for (const p of stale) {
      record.carriedStyleAttr.delete(p);
      // A paragraph may have changed sides. Viewport tracking matters as much
      // as width tracking: an unobserved paragraph never enters nearViewport,
      // so its measured correction would park and never be promoted.
      host.resyncObservation(p);
      // Its segments are gone, which is a layout change like any other —
      // reported for the same consumers that track the one-line demotion.
      if (host.ownedState(p) === undefined && wasEnhanced.has(p)) host.emitRelayout(p);
    }
    host.reprobeBaselines();
    return stale;
  };

  return { reread };
}

//#endregion

//#region core/protrusion-fonts

// GENERATED by tools/gen-font-protrusion.mjs from microtype's config
// sources (microtype.dtx, docstrip module cfg-t) — do not edit by hand.
// Each table is a hand-tuned per-font protrusion config from the microtype
// package, in thousandths of the glyph advance (pdfTeX semantics), exactly
// as its named contributors tuned it by eye. Fonts without a table here
// fall back to the generic `latinProtrusion`, as TeX itself does.

const TABLES = {
  // EB Garamond (Duffner/Pardo; mt-ebg by R. Schlicht et al.)
  ebg: {
    "1": { l: 50, r: 50 },
    "2": { l: 50, r: 50 },
    "4": { l: 50, r: 50 },
    "7": { l: 50, r: 50 },
    "A": { l: 50, r: 50 },
    "Æ": { l: 50 },
    "C": { l: 50 },
    "D": { r: 50 },
    "F": { r: 50 },
    "G": { l: 50 },
    "J": { l: 50 },
    "K": { r: 50 },
    "L": { r: 50 },
    "O": { l: 50, r: 50 },
    "Œ": { l: 50 },
    "Q": { l: 50, r: 70 },
    "R": { r: 70 },
    "T": { l: 70, r: 70 },
    "V": { l: 50, r: 50 },
    "W": { l: 50, r: 50 },
    "X": { l: 50, r: 50 },
    "Y": { l: 50, r: 50 },
    "k": { r: 50 },
    "p": { r: 50 },
    "q": { l: 50 },
    "r": { r: 50 },
    "t": { r: 70 },
    "v": { l: 50, r: 50 },
    "w": { l: 50, r: 50 },
    "x": { l: 50, r: 50 },
    "y": { r: 50 },
    ".": { r: 600 },
    ",": { r: 500 },
    ":": { r: 400 },
    ";": { r: 300 },
    "!": { r: 100 },
    "?": { r: 100 },
    "@": { l: 50, r: 50 },
    "~": { l: 200, r: 250 },
    "&": { l: 50, r: 100 },
    "%": { l: 50, r: 50 },
    "*": { l: 300, r: 300 },
    "+": { l: 250, r: 250 },
    "(": { l: 100 },
    ")": { r: 200 },
    "/": { l: 100, r: 200 },
    "-": { l: 300, r: 500 },
    "–": { l: 300, r: 300 },
    "—": { l: 200, r: 200 },
    "‘": { l: 300, r: 500 },
    "’": { l: 400, r: 400 },
    "“": { l: 300, r: 300 },
    "”": { l: 300, r: 300 },
    "_": { l: 100, r: 100 },
    "\\": { l: 100, r: 200 },
    "‚": { l: 400, r: 400 },
    "„": { l: 400, r: 400 },
    "‹": { l: 400, r: 400 },
    "›": { l: 300, r: 500 },
    "«": { l: 300, r: 300 },
    "»": { l: 200, r: 300 },
    "¡": { l: 100 },
    "¿": { l: 100 },
    "{": { l: 400, r: 200 },
    "}": { l: 200, r: 400 },
    "<": { l: 200, r: 100 },
    ">": { l: 100, r: 200 },
  },

  // Palatino (mt-ppl)
  ppl: {
    "1": { l: 100, r: 100 },
    "7": { r: 50 },
    "A": { l: 50, r: 50 },
    "J": { l: 50 },
    "K": { r: 50 },
    "L": { r: 50 },
    "T": { l: 50, r: 50 },
    "V": { l: 50, r: 50 },
    "W": { l: 50, r: 50 },
    "X": { l: 50, r: 50 },
    "Y": { l: 50, r: 50 },
    "k": { r: 50 },
    "p": { l: 50, r: 50 },
    "q": { l: 50 },
    "r": { r: 50 },
    "v": { l: 50, r: 50 },
    "w": { l: 50, r: 50 },
    "x": { l: 50, r: 50 },
    "y": { l: 50, r: 70 },
    ".": { r: 700 },
    ",": { r: 500 },
    ":": { r: 500 },
    ";": { r: 500 },
    "!": { r: 100 },
    "?": { r: 200 },
    "@": { l: 50, r: 50 },
    "~": { l: 200, r: 250 },
    "&": { l: 50, r: 100 },
    "%": { l: 100, r: 100 },
    "*": { l: 200, r: 200 },
    "+": { l: 250, r: 250 },
    "(": { l: 100 },
    ")": { r: 300 },
    "/": { l: 200, r: 300 },
    "-": { l: 400, r: 500 },
    "–": { l: 300, r: 300 },
    "—": { l: 200, r: 200 },
    "‘": { l: 500, r: 700 },
    "’": { l: 500, r: 700 },
    "“": { l: 300, r: 400 },
    "”": { l: 300, r: 400 },
    "_": { l: 100, r: 100 },
    "\\": { l: 200, r: 300 },
    "‚": { l: 400, r: 400 },
    "„": { l: 400, r: 400 },
    "‹": { l: 400, r: 400 },
    "›": { l: 300, r: 500 },
    "«": { l: 300, r: 300 },
    "»": { l: 200, r: 400 },
    "¡": { l: 100 },
    "¿": { l: 100 },
    "{": { l: 400, r: 200 },
    "}": { l: 200, r: 400 },
    "<": { l: 200, r: 100 },
    ">": { l: 100, r: 200 },
  },

  // Times (mt-ptm)
  ptm: {
    "1": { l: 150, r: 150 },
    "4": { l: 70 },
    "7": { l: 50, r: 100 },
    "A": { l: 50, r: 50 },
    "Æ": { l: 50 },
    "F": { r: 50 },
    "J": { l: 50 },
    "K": { r: 50 },
    "L": { r: 80 },
    "T": { l: 50, r: 50 },
    "V": { l: 50, r: 50 },
    "W": { l: 50, r: 50 },
    "X": { l: 50, r: 50 },
    "Y": { l: 80, r: 80 },
    "k": { r: 50 },
    "r": { r: 50 },
    "v": { l: 50, r: 50 },
    "w": { l: 50, r: 50 },
    "x": { l: 50, r: 50 },
    "y": { l: 50, r: 70 },
    ".": { r: 700 },
    ",": { r: 500 },
    ":": { r: 500 },
    ";": { r: 300 },
    "!": { r: 100 },
    "?": { r: 100 },
    "@": { l: 100, r: 100 },
    "~": { l: 200, r: 250 },
    "&": { l: 50, r: 100 },
    "%": { l: 100, r: 100 },
    "*": { l: 200, r: 200 },
    "+": { l: 250, r: 250 },
    "(": { l: 100 },
    ")": { r: 200 },
    "/": { l: 100, r: 200 },
    "-": { l: 500, r: 500 },
    "–": { l: 300, r: 300 },
    "—": { l: 200, r: 200 },
    "‘": { l: 500, r: 500 },
    "’": { l: 300, r: 500 },
    "“": { l: 300, r: 400 },
    "”": { l: 300, r: 400 },
    "_": { l: 100, r: 100 },
    "\\": { l: 100, r: 200 },
    "‚": { l: 400, r: 400 },
    "„": { l: 400, r: 400 },
    "‹": { l: 400, r: 400 },
    "›": { l: 300, r: 500 },
    "«": { l: 300, r: 300 },
    "»": { l: 200, r: 400 },
    "¡": { l: 200 },
    "¿": { l: 200 },
    "{": { l: 400, r: 200 },
    "}": { l: 200, r: 400 },
    "<": { l: 200, r: 100 },
    ">": { l: 100, r: 200 },
  },

  // Bitstream Charter (mt-bch)
  bch: {
    "1": { l: 150, r: 150 },
    "2": { l: 50, r: 50 },
    "3": { l: 50 },
    "4": { l: 100, r: 50 },
    "6": { l: 50 },
    "7": { l: 50, r: 80 },
    "9": { l: 50, r: 50 },
    "A": { l: 50, r: 50 },
    "C": { l: 50 },
    "D": { r: 50 },
    "F": { r: 50 },
    "G": { l: 50 },
    "J": { l: 100 },
    "K": { r: 50 },
    "L": { r: 50 },
    "O": { l: 50, r: 50 },
    "Q": { l: 50, r: 70 },
    "R": { r: 50 },
    "T": { l: 50, r: 50 },
    "V": { l: 50, r: 50 },
    "W": { l: 50, r: 50 },
    "X": { l: 50, r: 50 },
    "Y": { l: 50, r: 50 },
    "k": { r: 50 },
    "r": { r: 50 },
    "t": { r: 50 },
    "v": { l: 50, r: 50 },
    "w": { l: 50, r: 50 },
    "x": { l: 50, r: 50 },
    "y": { r: 50 },
    ".": { r: 600 },
    ",": { r: 500 },
    ":": { r: 400 },
    ";": { r: 300 },
    "!": { r: 100 },
    "?": { r: 200 },
    "@": { l: 50, r: 50 },
    "~": { l: 200, r: 250 },
    "%": { r: 50 },
    "*": { l: 200, r: 300 },
    "+": { l: 150, r: 250 },
    "(": { l: 200 },
    ")": { r: 200 },
    "[": { l: 100 },
    "]": { r: 100 },
    "/": { r: 200 },
    "-": { l: 400, r: 500 },
    "–": { l: 200, r: 300 },
    "—": { l: 150, r: 250 },
    "‘": { l: 300, r: 400 },
    "’": { l: 300, r: 400 },
    "“": { l: 300, r: 300 },
    "”": { l: 300, r: 300 },
    "Œ": { l: 50 },
    "_": { l: 100, r: 100 },
    "\\": { l: 150, r: 200 },
    "‚": { l: 400, r: 400 },
    "„": { l: 300, r: 300 },
    "‹": { l: 400, r: 300 },
    "›": { l: 300, r: 400 },
    "«": { l: 200, r: 200 },
    "»": { l: 150, r: 300 },
    "¡": { l: 100 },
    "¿": { l: 100 },
    "{": { l: 200 },
    "}": { r: 300 },
    "<": { l: 200, r: 100 },
    ">": { l: 100, r: 200 },
  },

  // Adobe Minion (mt-pmn by H. Harders & K. Karlsson)
  pmn: {
    "1": { r: 50 },
    "3": { l: 50 },
    "4": { l: 50 },
    "7": { l: 50, r: 80 },
    "A": { l: 50, r: 50 },
    "C": { l: 50 },
    "D": { r: 50 },
    "F": { r: 50 },
    "G": { l: 50 },
    "J": { l: 50 },
    "K": { r: 50 },
    "L": { r: 50 },
    "O": { l: 50, r: 50 },
    "Q": { l: 50, r: 70 },
    "T": { l: 50, r: 50 },
    "V": { l: 50, r: 50 },
    "W": { l: 50, r: 50 },
    "X": { l: 50, r: 50 },
    "Y": { l: 50, r: 50 },
    "k": { r: 50 },
    "l": { r: -50 },
    "r": { r: 50 },
    "t": { r: 70 },
    "v": { l: 50, r: 50 },
    "w": { l: 50, r: 50 },
    "x": { l: 50, r: 50 },
    "y": { r: 50 },
    ".": { r: 700 },
    ",": { r: 500 },
    ":": { r: 500 },
    ";": { r: 300 },
    "!": { r: 100 },
    "?": { r: 100 },
    "\"": { l: 300, r: 300 },
    "@": { l: 50, r: 50 },
    "~": { l: 200, r: 250 },
    "%": { l: 50, r: 50 },
    "*": { l: 200, r: 300 },
    "+": { l: 150, r: 200 },
    "(": { l: 100 },
    ")": { r: 200 },
    "[": { l: 100 },
    "]": { r: 100 },
    "/": { l: 100, r: 200 },
    "-": { l: 200, r: 400 },
    "–": { l: 200, r: 200 },
    "—": { l: 150, r: 150 },
    "‘": { l: 300, r: 400 },
    "’": { l: 300, r: 400 },
    "“": { l: 300, r: 300 },
    "”": { l: 300, r: 300 },
    "Œ": { l: 50 },
    "_": { l: 100, r: 100 },
    "\\": { l: 100, r: 200 },
    "‚": { l: 400, r: 400 },
    "„": { l: 300, r: 300 },
    "‹": { l: 400, r: 300 },
    "›": { l: 300, r: 400 },
    "«": { l: 200, r: 200 },
    "»": { l: 150, r: 300 },
    "¡": { l: 100 },
    "¿": { l: 100 },
    "{": { l: 200 },
    "}": { r: 300 },
    "<": { l: 100 },
    ">": { r: 100 },
  },

  // URW Garamond (mt-ugm) — also matched for other Garamond cuts (all Garaldes)
  ugm: {
    "1": { l: 150, r: 150 },
    "2": { l: 50, r: 50 },
    "3": { l: 50, r: 50 },
    "4": { l: 70, r: 70 },
    "7": { l: 50, r: 80 },
    "A": { l: 50, r: 100 },
    "Æ": { l: 150, r: 50 },
    "B": { r: 50 },
    "C": { l: 50 },
    "D": { r: 70 },
    "E": { r: 50 },
    "F": { r: 70 },
    "G": { l: 50, r: 50 },
    "J": { l: 50 },
    "K": { r: 50 },
    "L": { r: 120 },
    "O": { l: 50, r: 50 },
    "Œ": { l: 50, r: 50 },
    "P": { r: 50 },
    "Q": { l: 50, r: 50 },
    "R": { r: 70 },
    "T": { l: 70, r: 70 },
    "V": { l: 70, r: 70 },
    "W": { l: 70, r: 70 },
    "X": { l: 50, r: 70 },
    "Y": { l: 80, r: 80 },
    "Z": { l: 50, r: 50 },
    "k": { r: 70 },
    "p": { r: 50 },
    "r": { r: 50 },
    "t": { r: 100 },
    "v": { l: 50, r: 70 },
    "w": { l: 50, r: 70 },
    "x": { l: 50, r: 50 },
    "y": { r: 70 },
    ".": { r: 700 },
    ",": { r: 500 },
    ":": { r: 500 },
    ";": { r: 400 },
    "!": { r: 100 },
    "?": { r: 200 },
    "~": { l: 300, r: 350 },
    "&": { r: 100 },
    "%": { l: 50, r: 100 },
    "*": { l: 200, r: 200 },
    "+": { l: 250, r: 300 },
    "=": { l: 200, r: 200 },
    "(": { l: 200 },
    ")": { r: 200 },
    "/": { l: 100, r: 300 },
    "-": { l: 500, r: 600 },
    "–": { l: 250, r: 300 },
    "—": { l: 250, r: 250 },
    "‘": { l: 300, r: 600 },
    "’": { l: 300, r: 600 },
    "“": { l: 400, r: 400 },
    "”": { l: 400, r: 400 },
    "_": { l: 100, r: 200 },
    "\\": { l: 100, r: 300 },
    "|": { l: 200, r: 200 },
    "‚": { l: 400, r: 400 },
    "„": { l: 400, r: 400 },
    "‹": { l: 400, r: 400 },
    "›": { l: 300, r: 600 },
    "«": { l: 300, r: 400 },
    "»": { l: 300, r: 400 },
    "¡": { l: 100 },
    "¿": { l: 100 },
    "{": { l: 400, r: 200 },
    "}": { l: 200, r: 400 },
    "<": { l: 200, r: 100 },
    ">": { l: 100, r: 200 },
  },
};

/** First CSS family name → microtype config id. Includes metric clones. */
const FAMILY_TO_TABLE = {
  "eb garamond": "ebg",
  "palatino": "ppl",
  "palatino linotype": "ppl",
  "urw palladio l": "ppl",
  "tex gyre pagella": "ppl",
  "book antiqua": "ppl",
  "times": "ptm",
  "times new roman": "ptm",
  "liberation serif": "ptm",
  "tex gyre termes": "ptm",
  "nimbus roman": "ptm",
  "nimbus roman no9 l": "ptm",
  "charter": "bch",
  "bitstream charter": "bch",
  "charter bt": "bch",
  "xcharter": "bch",
  "minion": "pmn",
  "minion pro": "pmn",
  "minion 3": "pmn",
  "urw garamond": "ugm",
  "garamond no 8": "ugm",
  "garamondno8": "ugm",
  "garamond": "ugm",
};

/**
 * The hand-tuned microtype protrusion table for a font, looked up by the
 * first family in a CSS font-family list, or undefined when no config
 * exists for it. Merge order in the DOM layer: generic table, then this,
 * then user overrides.
 */
function fontProtrusion(familyList) {
  const first = familyList.split(',')[0].trim().replace(/^["']+|["']+$/g, '').toLowerCase();
  const id = FAMILY_TO_TABLE[first];
  return id === undefined ? undefined : TABLES[id];
}

//#endregion

//#region dom/protrusion-tables

/**
 * Composing the protrusion table a font actually gets.
 *
 * Four sources can contribute, and they compose rather than override: the
 * generic Latin table, a hand-tuned per-font config where one exists, the
 * font's own MEASURED optical alignment (rasterized glyph geometry, when the
 * engine will give it up), and the caller's explicit per-character overrides,
 * which win over all of it. On top of that sits the hanging-punctuation
 * overlay, which is a separate decision — a mark may hang fully at a line
 * edge whether or not the protrusion model is switched on at all.
 *
 * Memoized per settings object rather than globally: two live controllers
 * with different settings must not evict each other, and a destroyed one's
 * tables should become collectable. The cache is weakly keyed for exactly
 * that, and `applyLayoutOptions` replaces the settings object, so a
 * reconfiguration re-composes without anything having to invalidate.
 */

/**
 * Per-family protrusion tables under one controller's protrusion settings.
 * Keyed by the CSS family list; the cache is invalidated whenever the
 * settings object identity changes, which happens once per controller.
 *
 * @typedef {object} ProtrusionSettings
 * @property {boolean} enabled
 * @property {boolean} model
 *   The protrusion model contributes a base table. With it off, the hang
 *   overlays compose over an empty base: flush glyphs, hanging marks.
 * @property {boolean} measured
 * @property {ProtrusionTable | null} user
 * @property {HangingPunctuationMode} hang
 * @property {HangingCharacters} characters
 */
/**
 * @typedef {object | null} ComposedTables
 * @property {ProtrusionTable} rest
 * @property {ProtrusionTable} [first]
 * @property {ProtrusionTable} [credit]
 */
/** Weakly keyed on the settings object, so two live controllers don't evict
 * each other and a destroyed one's tables are collectable. */
let composedBySettings = new WeakMap();

/**
 * Drop every composed table. Needed alongside `clearOpticalCache` on a font
 * change: these are built FROM measured tables, and a controller's settings
 * object outlives the fonts, so clearing only the measurement would leave the
 * stale composition in front of it.
 */
function clearComposedProtrusionCache() {
  composedBySettings = new WeakMap();
}

/**
 * The generic table minus every character the raster pass forms an opinion
 * about — i.e. exactly the entries a measured table can never contain, such
 * as the Arabic and Hebrew stops. Computed once; the two tables are module
 * constants.
 */
let unmeasured;
function unmeasuredProtrusion() {
  if (unmeasured !== undefined) return unmeasured;
  const considered = new Set(opticalCandidates);
  unmeasured = Object.fromEntries(
    Object.entries(latinProtrusion).filter(([ch]) => !considered.has(ch)),
  );
  return unmeasured;
}

function composedForFamily(spec, settings) {
  if (settings === undefined || !settings.enabled) return null;
  let composedCache = composedBySettings.get(settings);
  if (composedCache === undefined) {
    composedCache = new Map();
    composedBySettings.set(settings, composedCache);
  }
  const family = spec.family;
  // Measured tables describe a GLYPH SET, not a family: small caps, italics and
  // weights are different shapes and measure differently, so this cache must
  // key on everything the measurement keys on or it serves one variant's table
  // for another.
  const key = opticalFontKey(spec);
  const hit = composedCache.get(key);
  if (hit !== undefined) return hit;
  // Measured values describe THIS font, so within the range the measurement
  // CONSIDERED they replace the generic table and the per-font configs both —
  // a zero there means "this glyph needs no hang", not "no opinion", and must
  // not be back-filled from a table tuned for other faces. Characters the
  // measurement never looked at are a different matter: the generic table
  // carries entries the raster pass has no candidate for, notably the Arabic
  // and Hebrew stops that make pure-RTL paragraphs work.
  //
  // A user table deliberately selects the table-backed path instead: generic
  // values, then the matching hand-tuned font table, then the user's
  // overrides. Besides being an escape hatch for faces where hand tuning wins,
  // this avoids canvas pixel readback and keeps the chosen values stable across
  // browser engines.
  //
  // With the model off (`protrusion: false`) there is no base at all: only the
  // hang overlays land, so ordinary glyphs sit exactly flush while the eligible
  // marks still hang. Nothing here measures in that case — the raster pass is
  // the model's, and skipping it is most of what `protrusion: false` buys.
  let base = {};
  if (settings.model) {
    // Pure-RTL paragraphs take the table-backed path: every character the raster
    // pass forms an opinion about is Latin, so measuring buys such a paragraph
    // nothing — while the script-specific stops it does NOT examine are exactly
    // what the built-in tables carry for it. Measured on CI, where `serif`
    // resolves to a face with no Arabic at all: the measured path left an Arabic
    // question mark sitting inside the margin.
    const measured =
      settings.measured && spec.direction !== "rtl" ? opticalProtrusion(spec) : undefined;
    base =
      measured !== undefined
        ? { ...unmeasuredProtrusion(), ...measured }
        : { ...latinProtrusion, ...fontProtrusion(family) };
  }
  const composed = composeProtrusion(base, settings.user, settings.hang, settings.characters);
  const tables = {
    rest: composed.rest,
    first: composed.first !== composed.rest ? composed.first : undefined,
    credit: composed.credit,
  };
  composedCache.set(key, tables);
  return tables;
}

//#endregion

//#region dom/run-metrics

/**
 * Per-run metrics: what one styled run costs the line model.
 *
 * The scan says what each run's text and font are; this turns that into the
 * numbers the breaker prices lines with — the run's space width, its
 * stretch/shrink pool, the expansion range its font can actually deliver,
 * and the protrusion table its glyphs hang by. One entry per run, computed
 * once and reused until a font or a setting moves.
 *
 * The width helpers here are shared with the segment writer, which has to
 * reproduce the same numbers when it emits the DOM: a space measured one way
 * for pricing and another for rendering is exactly the drift the wrap
 * guarantee exists to catch.
 */

/**
 * Rendered advance of the inter-word space in a run containing `runText`.
 * When the author's font stack lacks a script's glyphs the engine renders
 * words in a FALLBACK font — and in Blink/WebKit the spaces BETWEEN those
 * words take the fallback font's advance too, not the first stack font's,
 * so `measureText(" ")` (which sees only the stack font) overstates every
 * gap by a fraction of a pixel. Canvas agrees with the DOM when the space
 * is measured in script context, so RTL runs probe "X X" − 2·"X" with a
 * letter of their own script (space-adjacent fallback is exactly how their
 * fixture words render). LTR paragraphs cannot reach this path with RTL
 * text (they bail), and keep the one-glyph measurement unchanged.
 */
function spaceWidthIn(spec, context) {
  return separatorWidthIn(spec, context, " ");
}

/** `spaceWidthIn` for an arbitrary word-separator character. */
function separatorWidthIn(spec, context, separator) {
  // `context` is a thunk: only the paths below that actually probe in script
  // or letter context need the text, and materializing a paragraph-wide
  // string for the ordinary case was pure waste. Memoized because an RTL spec
  // in neither Arabic nor Hebrew falls through to the variant path and would
  // otherwise rebuild it twice.
  let text;
  const runText = () => (text ??= context());
  if (spec.direction === "rtl") {
    const probe = /\p{Script=Arabic}/u.test(runText())
      ? "ل" // Arabic lam
      : /\p{Script=Hebrew}/u.test(runText())
        ? "א" // Hebrew alef
        : null;
    if (probe !== null) {
      return (
        measureWidth(`${probe}${separator}${probe}`, spec) - 2 * measureWidth(probe, spec)
      );
    }
  }
  if (requiresDomMeasurement(spec) && spec.variantPosition === "normal") {
    // Variant-bearing runs measure spaces IN LETTER CONTEXT for the same
    // reason: engines that SYNTHESIZE a variant can scale a run's interior
    // spaces along with its letters (GTK WebKit renders all-small-caps at
    // ~0.7x, spaces included), while a lone space carries nothing to case
    // and measures full-size — every modeled gap then overshoots the
    // rendered one and lines come out short. variant-position runs are the
    // exception BOTH ways: the renderer isolates each of their words and
    // spaces into its own shaping segment (Firefox shapes sub/super
    // contextually across a run), so their spaces really do render alone
    // and the lone-space measurement is the matching one.
    const letter = /\p{L}/u.exec(runText())?.[0] ?? "n";
    return (
      measureWidth(`${letter}${separator}${letter}`, spec) - 2 * measureWidth(letter, spec)
    );
  }
  return measureWidth(separator, spec);
}
/** Core Measure implementation backed by the canvas cache. */
function measureFor(specByKey) {
  return {
    width: (text, run) => measureWidth(text, specByKey.get(run.fontKey)),
    charAdvance: (ch, run) => measureWidth(ch, specByKey.get(run.fontKey)),
    inkBearings: (ch, run) => measureInkBearings(ch, specByKey.get(run.fontKey)),
  };
}

/** The core's RunText input, aligned index-for-index with scan.runs. */
function runTexts(scan) {
  // Resolve all ancestor contributions at the actual box-bearing run. A
  // whitespace-only run cannot own an edge, but may carry an ancestor's
  // padding or painted marker. Both consumers use these same resolved values.
  for (const side of ["start", "end"]) {
    let advance = 0;
    let painted = false;
    let generated = false;
    let present = false;
    let owner;
    const order = side === "start" ? scan.runs : [...scan.runs].reverse();
    for (const run of order) {
      if (side === "start") {
        run.startEdge = undefined;
      } else {
        run.endEdge = undefined;
        run.endEdgeOwner = undefined;
      }
      const pad = side === "start" ? run.padStartPx : run.padEndPx;
      const hang = side === "start" ? run.boxStartProtrusionPx : run.boxEndProtrusionPx;
      const content = side === "start" ? run.generatedStart : run.generatedEnd;
      present ||= pad !== undefined || hang !== undefined || content !== undefined;
      advance += pad ?? 0;
      painted ||= hang !== undefined;
      generated ||= content !== undefined;
      for (const value of content ?? []) {
        advance += measureWidth(value.text, scan.specs[value.spec]) + value.insetPx;
      }
      if (owner === undefined) owner = run.padEndOwner;
      if (run.atomic === undefined && !textMakesBox(run.text)) continue;
      const fixedBoundary = generated || painted;
      if (present && fixedBoundary) {
        // Generated ink occupies the boundary: neither it nor punctuation
        // behind it is eligible for decoration or character hanging.
        const edge = {
          advancePx: advance,
          protrusionPx: painted && !generated ? advance : 0,
        };
        if (side === "start") run.startEdge = edge;
        else {
          run.endEdge = edge;
          run.endEdgeOwner = owner;
          run.boxEndProtrusionOwner ??= owner;
        }
      }
      advance = 0;
      painted = generated = present = false;
      owner = undefined;
    }
  }
  return scan.runs.map((r, i) => ({
    text: r.text,
    run: i,
    flowExclusion: r.flowExclusion,
    startEdge: r.startEdge,
    endEdge: r.endEdge,
    boxStartProtrusionPx: r.boxStartProtrusionPx,
    boxEndProtrusionPx: r.boxEndProtrusionPx,
    padStartPx: r.padStartPx,
    padEndPx: r.padEndPx,
    atomicKey: r.atomicKey,
    // The core needs the object's advance and nothing else about it; its
    // element and styling stay on the scan, where the writer reads them.
    atomic: r.atomic === undefined ? undefined : { widthPx: r.atomic.widthPx },
  }));
}
function buildRunMetrics(scan, expansion, spacing, protrusion) {
  // Base-space context is the whole paragraph: the base font's spaces sit
  // between whatever script the paragraph is written in. Materialized LAZILY —
  // spaceWidthIn ignores its text for the ordinary LTR, variant-free spec, so
  // the common paragraph never pays for a copy of its own text.
  const baseSpec = scan.specs[scan.baseSpec];
  const baseSpaceWidth = spaceWidthIn(baseSpec, () =>
    scan.runs.map((r) => r.text).join(" "),
  );
  const pull = spacing.pull ?? 0.7;
  // Every quantized stretch value the layout can emit gets its own
  // measurement (linear interpolation between the endpoints errs by
  // whole pixels per line for some variable fonts).
  const samplePcts = [];
  if (expansion !== false && expansion.step > 0) {
    const stepPct = 100 * expansion.step;
    for (let q = stepPct; q <= 100 * expansion.max + 1e-9; q += stepPct) {
      samplePcts.push(Math.round((100 + q) * 1000) / 1000);
    }
    for (let q = stepPct; q <= 100 * expansion.shrink + 1e-9; q += stepPct) {
      samplePcts.push(Math.round((100 - q) * 1000) / 1000);
    }
  }
  return scan.runs.map((run) => {
    const spec = scan.specs[run.spec];
    // Hand-tuned microtype config for this run's font, when one exists.
    // Precedence: generic table < per-font config < hang overlays (side-
    // and position-scoped) < user overrides. Memoized per family: composing
    // it spreads the generic table and builds two overlays, and it was
    // repeated for every run of every paragraph even though the user table
    // and hang mode are fixed for the controller.
    const perFontTables = composedForFamily(spec, protrusion);
    const perFont = perFontTables?.rest;
    const perFontFirst = perFontTables?.first;
    const perFontCredit = perFontTables?.credit;
    const naturalSpace = spaceWidthIn(spec, () => run.text);
    // Oversized secondary-font spaces (monospace inline code — a full cell
    // wide) get downward pressure toward the paragraph's base space: the
    // line's rhythm is set by the base font, and a raw cell-space reads as
    // a hole in it. `pull` dials the pressure: 0 = each font's natural,
    // 1 = full convergence to the base (risks dissolving word boundaries in
    // loose-fitting fonts). Flexibility is likewise capped at the base
    // (TeX's typewriter fonts declare rigid spaces for the same reason).
    // An all-monospace paragraph is unaffected — its base space IS the
    // cell. The renderer emits the width difference as negative
    // word-spacing, so measurement and rendering agree.
    const spaceWidth =
      naturalSpace > baseSpaceWidth
        ? naturalSpace + (baseSpaceWidth - naturalSpace) * pull
        : naturalSpace;
    // The flex basis follows the same dial: pull 0 = each font's own flex
    // (TeX semantics), pull 1 = base-font flex.
    const flexWidth =
      naturalSpace + (Math.min(naturalSpace, baseSpaceWidth) - naturalSpace) * pull;
    const scaleExpansion = expansion !== false && expansion.method === "scale";
    const calibration =
      expansion === false
        ? NO_EXPANSION
        : scaleExpansion
          ? scaleCalibration(100 + 100 * expansion.max, 100 - 100 * expansion.shrink, samplePcts)
          : calibrateStretch(
              spec,
              100 + 100 * expansion.max,
              100 - 100 * expansion.shrink,
              samplePcts,
              run.text,
            );
    return {
      fontKey: spec.key,
      space: {
        width: spaceWidth,
        stretch: flexWidth * spacing.stretch,
        shrink: flexWidth * spacing.shrink,
      },
      hyphenWidth: measureWidth("-", spec),
      ratioAtMax: calibration.ratioAtMax,
      ratioAtMin: calibration.ratioAtMin,
      expansionRatios: calibration.ratios,
      scaleExpansion,
      // RTL paragraphs never hyphenate: Arabic cursive joining makes the
      // prefix-incremental fragment measurement in buildItems invalid
      // (splitting changes the glyphs on both sides of the cut), and
      // Hebrew convention breaks without hyphens if at all. noHyphens
      // also strips soft hyphens and keeps the hyphenate callback from
      // ever being called for these runs.
      noHyphens: spec.hyphens === "none" || scan.direction === "rtl",
      // Word spaces between different font FAMILIES lose their shrink
      // (BuildOptions.boundaryShrink): chips and pills live at those
      // boundaries. Style/weight/size changes within a family (<em>,
      // <strong>) are not boundaries.
      familyKey: spec.family,
      // Monospace cells carry huge side bearings; advance-relative protrusion
      // codes would hang the ink visibly past the margin — but only when the
      // mono run sits INSIDE another font's prose (inline code), where the
      // hang reads as overflow against the base font's margin rhythm. A
      // paragraph set in a mono font owns its margin: it protrudes like any
      // other font (full cells hang under a hanging-punctuation mode — the
      // typewriter-tradition grid behavior).
      protrudeInkOnly: isMonospace(spec) && spec.key !== baseSpec.key,
      // Glyph identity for protrusion lookups only; every width this run
      // carries was already measured with the property applied.
      textTransform:
        spec.textTransform === "uppercase" || spec.textTransform === "lowercase"
          ? spec.textTransform
          : undefined,
      protrusion: perFont,
      protrusionFirst: perFontFirst,
      protrusionCredit: perFontCredit,
    };
  });
}

//#endregion

//#region dom/metrics

/**
 * Turning a paragraph's scan into the measured items a break runs on.
 *
 * The scan says what the text is and how it is styled; this is where that
 * becomes numbers — per-run glyph metrics, then the breaker's item stream,
 * split at every hard break because each `<br>`-delimited part is optimized
 * independently.
 *
 * Everything here is derived, and derived from the same four settings, so it
 * all goes stale together: a font arriving, an expansion or spacing change, a
 * different protrusion model. That is why the rebuild is one call rather than
 * a pair of assignments repeated at each site that needs it.
 *
 * Measurement targets whatever fonts are RENDERING at the moment it runs. A
 * face still loading is measured as its fallback — consistently, in canvas and
 * DOM alike — and the layout converges once it settles.
 */

/**
 * The settings every derived number here depends on. Taken at use time: a
 * live controller can be reconfigured, and the next build must use the new
 * values.
 *
 * @typedef {object} MetricsOptions
 * @property {BuildOptions} buildOpts
 * @property {ExpansionOptions | false} expansion
 * @property {object} spacing
 * @property {number} spacing.stretch
 * @property {number} spacing.shrink
 * @property {number} [spacing.pull]
 * @property {ProtrusionSettings} protrusionCtx
 */

/**
 * What the metrics pass needs from the controller that owns the paragraphs.
 *
 * @typedef {object} MetricsHost
 * @property {() => MetricsOptions} layoutOptions
 *   The controller's layout configuration as it stands right now.
 * @property {symbol} owner
 *   Stamped into every state this pass creates, so a paragraph another
 *   controller has taken over is recognizable as no longer ours.
 * @property {(p: HTMLElement, reason: string) => void} emitSkip
 *   Tell user code this paragraph was declined, and why.
 */

function createMetricsPass(record, host) {
  const buildParts = (scan, runsMetrics, specByKey) => {
    const { buildOpts } = host.layoutOptions();
    // RTL paragraphs never letterspace: tracking inside Arabic cursive
    // joining is typographically wrong, and engines disagree on whether
    // joined pairs receive letter-spacing at all — the width model would
    // drift by pixels per word. (Hyphenation is likewise suppressed, via
    // noHyphens in buildRunMetrics.)
    const opts = scan.direction === "rtl" ? { ...buildOpts, tracking: false } : buildOpts;
    const texts = runTexts(scan);
    const measure = measureFor(specByKey);
    const parts = [];
    let startRun = 0;
    const append = (endRun, breakAfter) => {
      const para = buildItems(texts.slice(startRun, endRun), runsMetrics, opts, measure);
      // First-line protrusion is a property of the CSS paragraph, not of
      // each independently optimized hard-break segment. A leading <br>
      // consumes that first formatted line too, so every later segment
      // uses ordinary line-start protrusion from its first box onward.
      if (parts.length > 0) {
        for (const item of para.items) {
          if (item.type === ItemType.Box) item.lpFirst = item.lp;
        }
      }
      parts.push({ para, breakAfter });
      startRun = endRun;
    };
    for (const hardBreak of scan.hardBreaks) {
      append(hardBreak.afterRun, hardBreak);
    }
    append(texts.length, null);
    return parts;
  };

  /** Re-derive a live paragraph's metrics and items in place, against the
   * settings and font metrics as they stand now. */
  const rebuildMetrics = (state) => {
    const { expansion, spacing, protrusionCtx } = host.layoutOptions();
    state.runsMetrics = buildRunMetrics(state.scan, expansion, spacing, protrusionCtx);
    state.parts = buildParts(state.scan, state.runsMetrics, state.specByKey);
  };

  /**
   * Pre-shape every string that needs real DOM measurement, in ONE hidden
   * batch: variant-bearing runs (small-caps and friends) can't be measured on
   * canvas, and discovering them one paragraph at a time would pay a hidden
   * layout each. The build results are thrown away — the pass that follows
   * reads the exact cached widths. Throws are swallowed: the real pass owns
   * the per-paragraph fail-safe and will bail that paragraph alone.
   */
  const warmDomWidths = (entries) => {
    const { expansion, spacing, protrusionCtx } = host.layoutOptions();
    collectDomMeasurements(() => {
      for (const { scan, specByKey } of entries) {
        if (!scan.specs.some(requiresDomMeasurement)) continue;
        try {
          buildParts(scan, buildRunMetrics(scan, expansion, spacing, protrusionCtx), specByKey);
        } catch {
          /* deliberately ignored; see above */
        }
      }
    });
  };

  /** The entries `warmDomWidths` needs for a batch of freshly scanned
   * paragraphs — only those whose runs actually require DOM measurement. */
  const domWidthEntriesFor = (scannable) =>
    scannable.flatMap((p) => {
      const scan = record.scanned.get(p);
      return scan === undefined || !scan.specs.some(requiresDomMeasurement)
        ? []
        : [{ scan, specByKey: new Map(scan.specs.map((spec) => [spec.key, spec])) }];
    });

  /** Phase 2: measurement + item building, against the fonts currently
   * rendering (still-loading faces measure as their fallbacks and
   * converge later). */
  const prepare = (p) => {
    if (states.get(p)?.enhanced) {
      record.scanned.delete(p); // another controller won the race; drop our scan
      return true;
    }
    const scan = record.scanned.get(p);
    if (scan === undefined) return false;
    record.scanned.delete(p);

    try {
      // Keyed on the MEASUREMENT key, so specs that differ only in a
      // key-excluded field (`hyphens`) collapse to one entry — deliberately:
      // they measure identically. See FontSpec.key.
      const specByKey = new Map();
      for (const spec of scan.specs) specByKey.set(spec.key, spec);
      const state = {
        owner: host.owner,
        original: document.createDocumentFragment(),
        originalStyleAttr: record.carriedStyleAttr.has(p)
          ? (record.carriedStyleAttr.get(p) ?? null)
          : p.getAttribute("style"),
        scan,
        runsMetrics: [],
        specByKey,
        parts: [],
        width: scan.contentWidth,
        lastPatch: "",
        enhanced: false,
        renderedFloat: null,
        nativeIndent: null,
        masked: [],
      };
      rebuildMetrics(state);
      states.set(p, state);
    } catch (error) {
      // Same fail-safe as the scan: this paragraph stays native.
      record.bailed.add(p);
      host.emitSkip(p, `threw while measuring: ${describeError(error)}`);
      return false;
    }
    return true;
  };

  return { domWidthEntriesFor, prepare, rebuildMetrics, warmDomWidths };
}

//#endregion

//#region core/line-fit

/**
 * Signed adjustment ratio for the pooled stretch or shrink of a line.
 * Infinite-order glue keeps an underfull ending natural; an overfull
 * ending still needs finite shrink. Missing flexibility yields infinity.
 */
function lineAdjustmentRatio(naturalWidth, targetWidth, stretch, shrink, hasInfiniteStretch) {
  if (naturalWidth < targetWidth) {
    return hasInfiniteStretch
      ? 0
      : stretch > 0
        ? (targetWidth - naturalWidth) / stretch
        : Infinity;
  }
  if (naturalWidth > targetWidth) {
    return shrink > 0 ? (naturalWidth - targetWidth) / -shrink : -Infinity;
  }
  return 0;
}

//#endregion

//#region core/breaker

/**
 * @typedef {object} Node
 * @property {number} item
 *   Breakpoint item index; -1 for the paragraph start.
 * @property {number} start
 *   First item of the following line (a box; discardables skipped).
 * @property {number} line
 *   Lines completed before this point = index of the upcoming line.
 * @property {Fitness} fitness
 * @property {boolean} flagged
 * @property {boolean} overfull
 * @property {number} totalDemerits
 * @property {Node | null} prev
 * @property {Node | null} next
 * @property {number} lpAdj
 *   Left-protrusion credit of the box at `start` under this node's `line`
 *   (0 when `start` is not a box) — a function of (start, line), both fixed
 *   at construction, so the per-candidate item load and type test in
 *   `attempt`'s inner loop is hoisted out here.
 * @property {number} lineW
 *   Target width of the line this node opens (lineWidthAt(widths, line)),
 *   likewise fixed at construction.
 * @property {number} riv
 *   Where the masks of the line this node ends are in `riverMasks`, when
 *   `attempt` is breaking for rivers; -1 otherwise.
 */

/**
 * Knuth-Plass total-fit line breaking with TeX's three-pass escalation:
 * pass 1 ignores hyphenation points at `pretolerance`, pass 2 enables them at
 * `tolerance`, pass 3 adds emergency stretch to the badness computation only.
 * A final rescue pass (TeX's artificial demerits, §854) guarantees a result
 * even for unbreakable overfull material.
 */
function breakParagraph(para, widths, opts) {
  // No boxes (empty or whitespace-only input): the only content is the
  // parfillskip tail — break at the final forced penalty without running
  // any passes. layoutLines emits zero lines for such paragraphs.
  if (para.firstBoxAfter[0] === para.items.length) {
    return {
      breakpoints: [para.items.length - 1],
      pass: 1,
      overfull: [false],
      demerits: 0,
      endingMinWidth: opts.lastLineMinWidth,
    };
  }

  let emergency = 0;
  if (opts.emergencyStretch === "auto") {
    // TeX wisdom is \emergencystretch ≈ 3em; a space is ~1/4 em, so 12
    // space-widths. (Badness-only: rendered lines still stretch just as far
    // as needed, so pass 3 yields loose lines, not crushed or overfull ones.)
    for (const run of para.runs) emergency = Math.max(emergency, 12 * run.space.width);
  } else {
    emergency = opts.emergencyStretch;
  }

  let end = null;
  let pass = 1;
  /** The threshold the returned solution was found under — layoutLines
   * applies the render floor at THIS value, not the requested one, so a
   * degraded hunt's ending stretches to what it can actually reach. */
  let achieved = opts.lastLineMinWidth;
  // RECTANGLE HUNT (lastLineMinWidth > 0): strict passes where the ending
  // must be render-reachable (or cost no more than tolerance) and body
  // lines bind at the normal tolerances. Failing both means NO breaking
  // reaches the threshold without a worse-than-tolerance line — the hunt
  // then DESCENDS (below) rather than let pass-3 emergency pricing buy a
  // stretched ending with a wrecked body line (emergency stretch
  // discounts body looseness in the cost while the ending's uncapped
  // preference dwarfs it — the optimizer would trade a rescue-grade
  // first line for a flush ending).
  const hunt = (minWidth) => {
    const o = { ...opts, lastLineMinWidth: minWidth };
    let e = null;
    let p = 1;
    if (o.pretolerance >= 0) {
      e = attempt(para, widths, o, {
        tolerance: o.pretolerance,
        hyphens: false,
        extraStretch: 0,
        rescue: false,
        strictEnding: true,
      });
    }
    if (e === null) {
      p = 2;
      e = attempt(para, widths, o, {
        tolerance: o.tolerance,
        hyphens: true,
        extraStretch: 0,
        rescue: false,
        strictEnding: true,
      });
    }
    return { end: e, pass: p };
  };
  if (opts.lastLineMinWidth > 0) {
    ({ end, pass } = hunt(opts.lastLineMinWidth));
    if (end === null) {
      // THRESHOLD DESCENT: the retreat between the requested threshold
      // and OFF. Without it the failure mode is a cliff — a paragraph
      // that misses a rectangle by a hang's width reverts all the way to
      // the option-off ending (raising the setting could SHORTEN endings;
      // observed as the demo's short-last-line count rising past 0.33).
      // Binary-search the highest ABSOLUTE sixteenth below the requested
      // threshold whose hunt succeeds (reachability is monotone in the
      // threshold for all practical pools, so ~4 hunts). Absolute grid,
      // not sixteenths OF the request: every setting then lands on the
      // same rungs, so raising the slider can never achieve a LOWER rung
      // than a smaller setting would — the monotonicity this exists for.
      // The winner still faces the off comparison below at its achieved
      // threshold.
      let lo = 1;
      let hi = Math.min(15, Math.ceil(opts.lastLineMinWidth * 16) - 1);
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = hunt(mid / 16);
        if (r.end !== null) {
          end = r.end;
          pass = r.pass;
          achieved = mid / 16;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }
  }
  // FALLBACK LADDERS. The classic option-off pass shape; the final rescue
  // attempt opens tolerance to INF_BAD so ANY line that merely stretches —
  // however loose — beats poking out of the measure (TeX instead emits an
  // overfull hbox and expects the author to rewrite; on the web there is
  // no author in the loop, and a loose line degrades better than glyphs
  // escaping the container; artificial demerits, TeX §854, then fire only
  // at genuinely unbreakable material, which overflows exactly like an
  // unbreakable word does in a browser).
  const ladder = (o) => {
    let e = null;
    let p = 1;
    if (o.pretolerance >= 0) {
      e = attempt(para, widths, o, {
        tolerance: o.pretolerance,
        hyphens: false,
        extraStretch: 0,
        rescue: false,
        strictEnding: false,
      });
    }
    if (e === null) {
      p = 2;
      e = attempt(para, widths, o, {
        tolerance: o.tolerance,
        hyphens: true,
        extraStretch: 0,
        rescue: false,
        strictEnding: false,
      });
    }
    if (e === null && emergency > 0) {
      p = 3;
      e = attempt(para, widths, o, {
        tolerance: o.tolerance,
        hyphens: true,
        extraStretch: emergency,
        rescue: false,
        strictEnding: false,
      });
    }
    if (e === null) e = attempt(para, widths, o, {
        tolerance: INF_BAD,
        hyphens: true,
        extraStretch: emergency,
        rescue: true,
        strictEnding: false,
      });
    return { end: e, pass: p };
  };
  if (opts.lastLineMinWidth > 0 && end !== null && achieved < opts.lastLineMinWidth) {
    // A DESCENT winner still faces the off comparison, at its achieved
    // threshold: if the off arrangement's ending renders at least as long
    // under the same floor, take off verbatim (purer body typography;
    // renderedEndingWidth gives both solutions their floor stretch, so a
    // tie means identical ending widths). Keeps "ON never renders a
    // shorter ending than OFF" true by construction.
    const off = ladder({ ...opts, lastLineMinWidth: 0 });
    if (
      off.end !== null &&
      renderedEndingWidth(para, widths, off.end, achieved) + 1e-9 >=
        renderedEndingWidth(para, widths, end, achieved)
    ) {
      ({ end, pass } = off);
    }
  } else if (end === null && opts.lastLineMinWidth > 0) {
    // BOUNDED-PRESSURE FALLBACK, compare-and-pick — reached only when the
    // hunt failed at EVERY descent level (no strict-tolerance arrangement
    // reaches even a sixteenth of the threshold). The bounded candidate
    // gets ONE pass-2-shaped attempt: bodies bound at tolerance, hyphens
    // available, endings exempt (as a fil line classically is) with cost
    // capped at INF_BAD; the hyphen-free first pass is skipped because
    // exempt endings would make it always succeed, masking the hyphenated
    // longer-ending arrangements the preference exists to find. It is NOT
    // allowed into emergency/rescue: body badness is admission-discounted
    // there, so even the capped preference could outbid a genuinely
    // degraded line — a paragraph in that much distress takes the off
    // ladder's typography verbatim, preference silent.
    //
    // The bounded solution is kept ONLY if it renders a strictly longer
    // ending; ties and losses take the off solution verbatim. This makes
    // "ON never renders a shorter ending than OFF" true by construction:
    // on the capped cost's plateau every hopeless ending prices alike, so
    // ties there used to resolve against a different candidate set than
    // OFF's (pass 2 vs pass 1) and could pick shorter endings.
    const bounded = attempt(para, widths, opts, {
      tolerance: opts.tolerance,
      hyphens: true,
      extraStretch: 0,
      rescue: false,
      strictEnding: false,
    });
    const off = ladder({ ...opts, lastLineMinWidth: 0 });
    const v = opts.lastLineMinWidth;
    achieved = v;
    if (
      bounded !== null &&
      (off.end === null ||
        renderedEndingWidth(para, widths, bounded, v) >
          renderedEndingWidth(para, widths, off.end, v) + 1e-9)
    ) {
      end = bounded;
      pass = 2;
    } else {
      ({ end, pass } = off);
    }
  } else if (end === null) {
    ({ end, pass } = ladder(opts));
  }
  if (end === null) throw new Error("justif: rescue pass failed (bug)");

  if (opts.rivers) {
    const untangled = breakForRivers(para, widths, end);
    if (untangled !== null) end = untangled;
  }

  const breakpoints = [];
  const overfull = [];
  for (let node = end; node !== null && node.item >= 0; node = node.prev) {
    breakpoints.push(node.item);
    overfull.push(node.overfull);
  }
  breakpoints.reverse();
  overfull.reverse();
  return {
    breakpoints,
    pass,
    overfull,
    demerits: end.totalDemerits,
    endingMinWidth: achieved,
  };
}

/**
 * The width a solution's final line will RENDER at under the layout floor:
 * its natural width, plus the stretch to the lastLineMinWidth threshold
 * when that is reachable within maxEndingStretch(v) — the same arithmetic
 * as layoutLines' fil branch, so the fallback comparison judges solutions
 * by what actually appears on the page.
 */
function renderedEndingWidth(para, widths, end, minWidth) {
  const { items, cumW, cumY, cumTrackY, cumExpY, firstBoxAfter } = para;
  // `end` breaks at the final forced penalty; the last line runs from the
  // previous node's start (the paragraph-start node when single-line).
  const from = end.prev;
  const start = from === null ? firstBoxAfter[0] : from.start;
  const line = from === null ? 0 : from.line;
  const b = end.item;
  let L = cumW[b] - cumW[start];
  const startItem = items[start];
  if (startItem !== undefined && startItem.type === ItemType.Box) {
    L -= line === 0 ? startItem.lpFirst : startItem.lp;
  }
  const endBox = breakEndBox(para, b);
  L -= rpAt(items[b], endBox);
  const need = minWidth * lineWidthAt(widths, line) - L;
  if (need <= 0) return L;
  const trackY = cumTrackY[b] - cumTrackY[start];
  const glueOnly = Math.max(
    0,
    cumY[b] - cumY[start] - trackY - (endBox?.hangStretch ?? 0),
  );
  const flexY = trackY + (cumExpY[b] - cumExpY[start]);
  return endingFloorRatio(need, glueOnly, flexY, maxEndingStretch(minWidth)) !== null
    ? L + need
    : L;
}

/**
 * One pass of the escalation ladder; see breakParagraph for the sequence.
 *
 * @typedef {object} AttemptMode
 * @property {number} tolerance
 *   Badness ceiling for this pass (pretolerance, tolerance, or INF_BAD).
 * @property {boolean} hyphens
 *   Enable hyphenation break candidates.
 * @property {number} extraStretch
 *   Pass-3 emergency stretch, folded into badness only (px).
 * @property {boolean} rescue
 *   TeX §854 artificial-demerits rescue: never let the active list die.
 * @property {boolean} strictEnding
 *   Rectangle-hunt ending semantics (see the fil branch).
 */

/**
 * Scratch key→slot index for the per-breakpoint candidate classes, with a
 * generation stamp so a breakpoint costs no clearing at all: a slot counts
 * only when its stamp is the current one. Module-level and grown on demand —
 * `attempt` is not reentrant, and reusing one pair of buffers across every
 * pass and paragraph keeps the whole candidate bookkeeping allocation-free.
 * Sized 4·(n+2): keys are line·4 + fitness and a chain cannot hold more
 * breaks than there are items, so `line` ≤ n.
 */
let slotOf = new Int32Array(0);
let slotStamp = new Int32Array(0);
let stamp = 0;

/**
 * One pass of the breaker. With `rivers`, a pass that breaks the paragraph
 * again to take its rivers into account (see breakForRivers): each node then
 * stands for the line that ends at it, so it is keyed by where that line
 * starts instead of by line number, and it keeps where that line's spaces
 * are, so that the line after it can be charged for any run of spaces it
 * carries on.
 */
function attempt(para, widths, opts, mode, rivers = null) {
  const { tolerance, hyphens: allowHyphens, extraStretch, rescue, strictEnding } = mode;
  const { items, cumW, cumY, cumYfil, cumZ, cumExpY, cumExpZ, cumTrackY, firstBoxAfter } = para;
  const { lastBoxBefore } = para;
  const n = items.length;

  /** lineWidthAt + the box-at-start protrusion credit, resolved once per
   * node instead of once per (node, breakpoint) pair. */
  const lpAdjAt = (start, line) => {
    const it = items[start];
    if (it === undefined || it.type !== ItemType.Box) return 0;
    return line === 0 ? it.lpFirst : it.lp;
  };

  const firstStart = firstBoxAfter[0];
  let active = {
    item: -1,
    start: firstStart,
    line: 0,
    fitness: Fitness.Decent,
    flagged: false,
    overfull: false,
    totalDemerits: 0,
    prev: null,
    next: null,
    lpAdj: lpAdjAt(firstStart, 0),
    lineW: lineWidthAt(widths, 0),
    riv: -1,
  };
  if (rivers !== null) {
    riverNext = 0;
    active.riv = riverRecord(-1, null, 0);
  }

  // Best candidate per (line, fitness) class at the current breakpoint, held
  // in parallel arrays reused for the whole pass rather than a fresh Map per
  // breakpoint: nothing is allocated per breakpoint or per candidate.
  // Insertion order is the active list's order — that decides how equal-
  // demerits ties between distinct classes resolve, so the arrays stay
  // append-only and are consumed front to back. Ties within a collapsed class
  // prefer fewer lines.
  //
  // The class count is USUALLY a handful (typically 1–2, four fitnesses ×
  // the few line numbers the active list spans), which tempts a linear scan
  // over the live keys. Do not: under a narrow measure with long words the
  // active list spans hundreds of line numbers — measured up to 5278 nodes
  // and 930 live classes — and the scan turns quadratic (a 29% REGRESSION
  // against the Map on that workload). The stamped index is O(1) either way.
  //
  // TeX's easy_line (§850): once line widths reach their repeating final
  // value, line number no longer affects future costs. Clamp the candidate key
  // there so equivalent paths do not accumulate one active node per line count.
  const easyLine = typeof widths === "number" ? 0 : Math.max(0, widths.length - 1);
  let candN = 0;
  const candFrom = [];
  const candFit = [];
  const candDem = [];
  const candOver = [];
  const cap = 4 * (n + 2);
  // The stamp advances once per breakpoint and must stay inside Int32 for the
  // stored/compared values to agree, so the reset leaves room for this pass's
  // own n increments (cap > n) as well.
  if (slotOf.length < cap || stamp > 0x7fffffff - cap) {
    slotOf = new Int32Array(cap);
    slotStamp = new Int32Array(cap);
    stamp = 0; // fresh buffers read as stamp 0; the counter below starts at 1
  }

  for (let b = 0; b < n; b++) {
    const it = items[b];

    let p;
    let flagged;
    let penWidth;
    if (it.type === ItemType.Glue) {
      const prev = items[b - 1];
      if (prev === undefined || prev.type !== ItemType.Box) continue;
      p = 0;
      flagged = false;
      penWidth = 0;
    } else if (it.type === ItemType.Penalty) {
      if (it.penalty >= INF_PENALTY) continue;
      if (it.hyphen && !allowHyphens) continue;
      p = it.penalty;
      flagged = it.flagged;
      penWidth = it.width;
    } else {
      continue;
    }
    // One resolution of the line-ending box serves all three of its
    // break-dependent credits; walking back separately for each measured 3–7%
    // of breaker throughput on text with no fixed-width separators at all.
    const lastBox = lastBoxBefore[b];
    // `lastBoxBefore` indexes boxes by construction (see withSums), which
    // keeps a per-breakpoint type test out of the loop.
    const endBox = lastBox < 0 ? undefined : items[lastBox];
    const rp = rpAt(it, endBox);
    const hangStretch = endBox?.hangStretch ?? 0;
    const hangShrink = endBox?.hangShrink ?? 0;

    const forced = it.type === ItemType.Penalty && it.penalty <= -INF_PENALTY;

    // The cumulative sums at the BREAKPOINT are invariant across the active
    // list; hoisting them turns 7 typed-array loads per (node, breakpoint)
    // pair into 7 per breakpoint.
    // NB: this hoists LOADS ONLY — every per-node expression below keeps its
    // original association order. Do not "simplify" `penWidth` or `rp` into
    // `wB` (nor fold any of these sums together): the float roundings differ,
    // and lines sitting on the tolerance boundary then flip. A sweep over
    // widths × thresholds found ~3% of paragraphs choosing different breaks
    // from exactly that re-association, with the whole test suite still green.
    const wB = cumW[b];
    const yB = cumY[b] - hangStretch;
    const yFilB = cumYfil[b];
    const zB = cumZ[b] - hangShrink;
    const eyB = cumExpY[b];
    const ezB = cumExpZ[b];
    const tyB = cumTrackY[b];

    candN = 0;
    stamp++;
    let maskStart = -1; // the start of the line whose spaces are in riverLine
    let bestDead = null;
    let bestDeadOver = Infinity;
    let prevLink = null;
    let node = active;

    while (node !== null) {
      const next = node.next;
      const start = node.start;

      let L = wB - cumW[start] + penWidth;
      L -= node.lpAdj;
      L -= rp;

      const W = node.lineW;
      const Y = yB - cumY[start] + (eyB - cumExpY[start]);
      const Yfil = yFilB - cumYfil[start];
      const Z = zB - cumZ[start] + (ezB - cumExpZ[start]);

      const r = lineAdjustmentRatio(L, W, Y, Z, Yfil > 0);

      if (r >= -1) {
        let bad;
        let filLine = false;
        let filReachable = true;
        let filFitness = null;
        if (L >= W) {
          bad = badness(L - W, Z);
        } else if (Yfil > 0) {
          // Fil line (paragraph end). The lastLineMinWidth cost is
          // RENDER-AWARE: it prices exactly what layoutLines will do with
          // the same setting. An ending at or past the threshold is free.
          // Below it, the render floor stretches the ending's own word
          // glue to the threshold, so the cost is that stretch's badness —
          // the CONTINUOUS 100·r³ (badness()'s INF_BAD saturation once
          // flattened every short ending into one plateau: minWidth 1
          // chose the same breaks as OFF while 0.5 worked). Unreachable
          // endings (r past the render bound, which will revert to
          // natural) price strictly above every reachable one, steering
          // the breaker into arrangements that actually render at the
          // threshold.
          //
          // STRICT mode (the rectangle hunt): the ending is accepted only
          // when the render floor can actually reach the threshold or at
          // tolerance-cheap shortness — anything else fails the pass, so
          // the paragraph escalates into hyphenation for the rectangle's
          // sake (a blanket exemption once trapped the pressure inside the
          // hyphen-free pass) and, failing that, drops to the bounded
          // ladder. BOUNDED mode: the classic fil exemption (an ending
          // never rejects a break) with the cost capped at INF_BAD ≈ one
          // maximally-bad line — a preference that cannot outbid body
          // quality. Default endings (lastLineMinWidth 0, badness 0)
          // never hit any of this.
          filLine = true;
          const need = opts.lastLineMinWidth * W - L;
          if (need <= 0) {
            bad = 0;
          } else {
            // The render floor's pools: the ending's word-glue stretch
            // (CLAMPED at 0: a glue-less ending's cumY − cumTrackY
            // cancels to a float epsilon of EITHER sign, and a negative
            // pool would flip the badness negative — a free pass through
            // every tolerance; found via a real-text sweep, tracking on)
            // plus the RECRUITED flexes: the ending's own letterfit
            // tracking and wdth expansion, the invisible pools every
            // body line already uses. Saturation semantics live in
            // endingFloorRatio, shared with the layout floor, so pricing
            // and rendering agree about reachability. (Expansion enters
            // linearly here as it does in body-line pricing; the layout
            // quantizes it, so a one-step sliver of endings can price as
            // rectangles yet render natural — a preference error, never
            // a wrap hazard.)
            const trackY = tyB - cumTrackY[start];
            const glueOnly = Math.max(0, yB - cumY[start] - trackY);
            const flexY = trackY + (eyB - cumExpY[start]);
            const rFloor = endingFloorRatio(
              need,
              glueOnly,
              flexY,
              maxEndingStretch(opts.lastLineMinWidth),
            );
            filReachable = rFloor !== null;
            // Fitness classes by what RENDERS: a reachable ending by its
            // real floor stretch, an unreachable one (renders natural) as
            // Decent — so adjacency effects match the option-off ladder
            // and a plateau tie among hopeless endings resolves exactly
            // as OFF would (a VeryLoose class from the preference cost
            // used to skew adjDemerits and pick different, shorter
            // endings).
            filFitness =
              rFloor !== null ? fitness(false, 100 * rFloor * rFloor * rFloor) : Fitness.Decent;
            const rFil = need / (glueOnly + flexY + extraStretch); // 0 pool → Infinity: unaffordable
            bad = 100 * rFil * rFil * rFil;
            if (!strictEnding) bad = Math.min(bad, INF_BAD);
          }
        } else {
          bad = badness(W - L, Y + extraStretch);
        }
        if (bad <= tolerance || (filLine && (strictEnding ? filReachable : true))) {
          const fit = filFitness ?? fitness(L > W, bad);
          // Fil endings keep their uncapped badness through the demerits
          // too — the shared formula flattens |linePenalty + bad| ≥ 10000
          // to 10⁸, which would rebuild the same plateau one level up.
          let d = filLine
            ? demeritsUncapped(opts.linePenalty, bad, p)
            : demerits(opts.linePenalty, bad, p);
          if (flagged && node.flagged) d += opts.doubleHyphenDemerits;
          if (Math.abs(fit - node.fitness) > 1) d += opts.adjDemerits;
          if (forced && b === n - 1 && node.flagged) d += opts.finalHyphenDemerits;
          let total = node.totalDemerits + d;
          let key = Math.min(node.line, easyLine) * 4 + fit;
          if (rivers !== null) {
            // The lines that start where this one does were made at one
            // breakpoint, so they are next to each other in the active list,
            // and one mask of where this line's spaces are serves them all
            if (start !== maskStart) {
              spaceMask(para, start, b, node.lpAdj, W, r, riverLine, 0);
              maskStart = start;
            }
            total += riverCost(rivers, node.riv, riverLine);
            key = (node.item + 1) * 4 + fit;
          }
          const slot = slotStamp[key] === stamp ? slotOf[key] : -1;
          if (rivers !== null && total >= rivers.bound) {
            // Cannot end any cheaper than the lines first chosen
          } else if (slot < 0) {
            slotStamp[key] = stamp;
            slotOf[key] = candN;
            candFrom[candN] = node;
            candFit[candN] = fit;
            candDem[candN] = total;
            candOver[candN] = false;
            if (rivers !== null) keepRiverLine(candN);
            candN++;
          } else if (
            total < candDem[slot] ||
            // Collapsed classes tie often in emergency and rescue passes;
            // choose a stable representative that uses fewer lines.
            (total === candDem[slot] && node.line < candFrom[slot].line)
          ) {
            candFrom[slot] = node;
            candFit[slot] = fit;
            candDem[slot] = total;
            candOver[slot] = false;
            if (rivers !== null) keepRiverLine(slot);
          }
        }
      }

      if (r < -1 || forced) {
        // Deactivate: unlink from the active list.
        if (prevLink === null) active = next;
        else prevLink.next = next;
        // Rescue-seeding origin: least overflow past all shrink (L − W − Z)
        // wins, not cheapest history. The artificial line is free, so the
        // min-demerits node is usually the paragraph start (0 demerits) —
        // seeding from it would sweep every word since the last affordable
        // break onto the overfull line. The origin nearest the unbreakable
        // token overflows by only that token's own excess, the way a
        // browser sets an unbreakable word on a line of its own. (Ratio is
        // the wrong metric here: extra words add shrinkable glue, so a
        // longer overfull line can have the less-negative ratio.)
        const over = L - W - Z;
        if (
          bestDead === null ||
          over < bestDeadOver ||
          (over === bestDeadOver && node.totalDemerits < bestDead.totalDemerits)
        ) {
          bestDead = node;
          bestDeadOver = over;
        }
      } else {
        prevLink = node;
      }
      node = next;
    }

    // TeX's artificial demerits: in the rescue pass, never let the active
    // list die without a successor — break here at the least-bad dead node.
    if (rescue && active === null && candN === 0 && bestDead !== null) {
      candFrom[0] = bestDead;
      candFit[0] = Fitness.Decent;
      candDem[0] = bestDead.totalDemerits;
      candOver[0] = bestDeadOver > 0;
      candN = 1;
    }

    if (candN > 0) {
      const start = firstBoxAfter[b + 1];
      for (let q = 0; q < candN; q++) {
        const from = candFrom[q];
        const line = from.line + 1;
        const fresh = {
          item: b,
          start,
          line,
          fitness: candFit[q],
          flagged,
          overfull: candOver[q],
          totalDemerits: candDem[q],
          prev: from,
          next: active,
          lpAdj: lpAdjAt(start, line),
          lineW: lineWidthAt(widths, line),
          riv: rivers === null ? -1 : riverRecord(from.riv, riverCandLines, q * RIVER_WORDS),
        };
        active = fresh;
      }
    }

    if (active === null) return null; // pass failed
  }

  // The final forced penalty deactivated everything and re-seeded nodes at
  // the paragraph end; pick the cheapest.
  let best = null;
  for (let node = active; node !== null; node = node.next) {
    if (best === null || node.totalDemerits < best.totalDemerits) best = node;
  }
  if (best !== null && rivers === null) passOf.set(best, { opts, mode });
  return best;
}

//#endregion

//#region core/rivers

/**
 * Rivers: word spaces in consecutive lines that line up into a channel of
 * white running down the paragraph. Knuth-Plass prices each line on its own
 * (and pairs of lines only by fitness and hyphens), so it cannot see them.
 *
 * Where the spaces of a line fall is marked in a mask of RIVER_COLUMNS
 * columns across the measure, each space widened by RIVER_SLACK px either
 * side, so that spaces count as lined up when they overlap or nearly do. A
 * run is a column with a space in each of consecutive lines. A paragraph is
 * charged `riverDemerits` for each column where a run reaches a third line,
 * and `longRiverDemerits` for each further line it reaches. A run of two
 * lines is everywhere in justified text and costs nothing.
 *
 * Most paragraphs have no river worth breaking them again for, so the lines
 * the breaker first chose are scored, and only a paragraph whose rivers cost
 * more than `riverGate` is broken again, under the same pass, with that cost
 * in its demerits (`attempt` with `rivers`). There each node keeps the masks
 * of the line ending at it: where its spaces are, where a run reaches it from
 * the line before, and where a run of three or more lines reaches it. Keeping
 * only the best way to reach each line is a heuristic for the runs of three
 * lines or more, since the best way to reach a line need not be the best for
 * the lines after it, but it is exact for runs of two.
 *
 * Forbidding rivers outright is NP-complete (de With, 2024); runs of three
 * lines, scored this way, are what is cheap enough to do on every paragraph
 * of a page.
 */

const RIVER_COLUMNS = 256;
const RIVER_WORDS = RIVER_COLUMNS / 32;
const RIVER_SLACK = 1.5;

/** The pass each result of `attempt` was found under, so that the paragraph
 * can be broken again for rivers under the same one. */
const passOf = new WeakMap();

/** Masks of three kinds for each node of a breaking for rivers, RIVER_WORDS
 * words each: the spaces of its line, the runs of two lines that reach it,
 * and the runs of three lines or more. Grown on demand and reused. */
let riverMasks = new Uint32Array(0);
let riverNext = 0;
/** The spaces of the line `attempt` is looking at, and of each candidate it
 * keeps at the current breakpoint. */
const riverLine = new Uint32Array(RIVER_WORDS);
let riverCandLines = new Uint32Array(0);
/** Masks for scoring the lines first chosen: spaces, runs of two lines, runs
 * of three or more, and the line being added. */
const riverPath = new Uint32Array(4 * RIVER_WORDS);

function popcount(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/**
 * Break the paragraph again if the lines first chosen (ending at `end`) have
 * rivers that cost more than the gate. Returns the new end, or null to keep
 * the lines as they are.
 */
function breakForRivers(para, widths, end) {
  const pass = passOf.get(end);
  if (pass === undefined) return null;
  const { opts, mode } = pass;
  // A paragraph that needed emergency stretch or an overfull line has worse
  // trouble than rivers, and one of fewer than three lines has none
  if (mode.rescue || mode.extraStretch > 0 || end.line < 3) return null;
  const W = lineWidthAt(widths, 0);
  // The nodes of a breaking for rivers are keyed by where their lines start
  // and not by line number, which needs every line to have the same width
  if (typeof widths !== "number" && widths.some((w) => w !== W)) return null;
  const cost = pathRivers(para, opts, W, end);
  if (cost <= opts.riverGate) return null;
  // No other lines can be better than these unless they cost less in all
  const bound = end.totalDemerits + cost;
  const rivers = { three: opts.riverDemerits, four: opts.longRiverDemerits, bound };
  const untangled = attempt(para, widths, opts, mode, rivers);
  return untangled !== null && untangled.totalDemerits < bound ? untangled : null;
}

/** What the rivers of the lines ending at `end` cost. */
function pathRivers(para, opts, W, end) {
  const chain = [];
  for (let node = end; node !== null; node = node.prev) chain.push(node);
  const M = 0;
  const R2 = RIVER_WORDS;
  const R3 = 2 * RIVER_WORDS;
  const N = 3 * RIVER_WORDS;
  riverPath.fill(0);
  let cost = 0;
  for (let i = chain.length - 1; i > 0; i--) {
    const from = chain[i];
    const b = chain[i - 1].item;
    const r = lineRatio(para, from.start, from.lpAdj, W, b);
    spaceMask(para, from.start, b, from.lpAdj, W, r, riverPath, N);
    for (let k = 0; k < RIVER_WORDS; k++) {
      const n = riverPath[N + k];
      const three = riverPath[R2 + k] & n;
      const four = riverPath[R3 + k] & n;
      cost += opts.riverDemerits * popcount(three) + opts.longRiverDemerits * popcount(four);
      riverPath[R3 + k] = three;
      riverPath[R2 + k] = riverPath[M + k] & n;
      riverPath[M + k] = n;
    }
  }
  return cost;
}

/** What it costs to set the line with spaces `line` after the line whose
 * masks are at `riv`. */
function riverCost(rivers, riv, line) {
  let cost = 0;
  for (let k = 0; k < RIVER_WORDS; k++) {
    const n = line[k];
    if (n === 0) continue;
    const three = riverMasks[riv + RIVER_WORDS + k] & n;
    if (three === 0) continue;
    cost += rivers.three * popcount(three);
    const four = riverMasks[riv + 2 * RIVER_WORDS + k] & n;
    if (four !== 0) cost += rivers.four * popcount(four);
  }
  return cost;
}

/** Keep the spaces of the line `attempt` is looking at for candidate `q`. */
function keepRiverLine(q) {
  const at = q * RIVER_WORDS;
  if (at + RIVER_WORDS > riverCandLines.length) {
    const grown = new Uint32Array(Math.max(at + RIVER_WORDS, 2 * riverCandLines.length));
    grown.set(riverCandLines);
    riverCandLines = grown;
  }
  riverCandLines.set(riverLine, at);
}

/**
 * Masks for a node whose line has its spaces at `off` in `src` (or none, for
 * the paragraph start) and follows the line whose masks are at `from`.
 * Returns where they are in `riverMasks`.
 */
function riverRecord(from, src, off) {
  const at = riverNext;
  riverNext += 3 * RIVER_WORDS;
  if (riverNext > riverMasks.length) {
    const grown = new Uint32Array(Math.max(riverNext, 2 * riverMasks.length));
    grown.set(riverMasks);
    riverMasks = grown;
  }
  for (let k = 0; k < RIVER_WORDS; k++) {
    const n = src === null ? 0 : src[off + k];
    riverMasks[at + k] = n;
    riverMasks[at + RIVER_WORDS + k] = from < 0 ? 0 : riverMasks[from + k] & n;
    riverMasks[at + 2 * RIVER_WORDS + k] = from < 0 ? 0 : riverMasks[from + RIVER_WORDS + k] & n;
  }
  return at;
}

/** The adjustment ratio of the line from item `start` to the break at `b`,
 * worked out as `attempt` does. */
function lineRatio(para, start, lpAdj, W, b) {
  const { items, cumW, cumY, cumYfil, cumZ, cumExpY, cumExpZ, lastBoxBefore } = para;
  const it = items[b];
  const lastBox = lastBoxBefore[b];
  const endBox = lastBox < 0 ? undefined : items[lastBox];
  const penWidth = it.type === ItemType.Penalty ? it.width : 0;
  const L = cumW[b] - cumW[start] + penWidth - lpAdj - rpAt(it, endBox);
  const Y = cumY[b] - (endBox?.hangStretch ?? 0) - cumY[start] + (cumExpY[b] - cumExpY[start]);
  const Z = cumZ[b] - (endBox?.hangShrink ?? 0) - cumZ[start] + (cumExpZ[b] - cumExpZ[start]);
  return lineAdjustmentRatio(L, W, Y, Z, cumYfil[b] - cumYfil[start] > 0);
}

/**
 * Mark in `out` (RIVER_WORDS words from `off`) the columns of the measure,
 * `W` wide, that the word spaces of the line from `start` to the break at `b`
 * cover when the line is set at ratio `r`. The ratio is shared out over the
 * line's flexibility in proportion, which is near enough to what the layout
 * does with its glue, expansion and tracking for this.
 */
function spaceMask(para, start, b, lpAdj, W, r, out, off) {
  const { items, cumW, cumY, cumZ, cumExpY, cumExpZ } = para;
  out.fill(0, off, off + RIVER_WORDS);
  if (!Number.isFinite(r)) r = 0;
  const scale = RIVER_COLUMNS / W;
  const last = RIVER_COLUMNS - 1;
  for (let g = start + 1; g < b; g++) {
    const it = items[g];
    if (it.type !== ItemType.Glue || it.cjk || items[g - 1].type !== ItemType.Box) continue;
    const flex =
      r >= 0
        ? cumY[g] - cumY[start] + (cumExpY[g] - cumExpY[start])
        : cumZ[g] - cumZ[start] + (cumExpZ[g] - cumExpZ[start]);
    const x = cumW[g] - cumW[start] - lpAdj + r * flex;
    const w = it.width + r * (r >= 0 ? it.stretch : it.shrink);
    let c0 = Math.floor((x - RIVER_SLACK) * scale);
    let c1 = Math.floor((x + w + RIVER_SLACK) * scale);
    if (c0 < 0) c0 = 0;
    if (c1 > last) c1 = last;
    for (let c = c0; c <= c1; c++) out[off + (c >>> 5)] |= 1 << (c & 31);
  }
}

//#endregion

//#region core/layout

/**
 * Font-stretch percent delta absorbing a line's shortfall (or excess).
 * `need` is the absolute px to absorb, `glueFlex`/`expFlex` the available
 * glue and expansion flexibility in that direction, `limit` the expansion
 * endpoint as a fraction (e.g. 0.02) and `step` the quantization increment
 * (0 = continuous). The result is clamped to the calibrated endpoint —
 * quantization must never spend more expansion than the breaker budgeted
 * or calibration measured.
 */
function solveExpansion(need, glueFlex, expFlex, limit, step) {
  const frac = Math.min(need / (glueFlex + expFlex), 1);
  const limitPct = 100 * limit;
  const stepPct = 100 * step;
  const quantized =
    stepPct > 0 ? Math.round((frac * limitPct) / stepPct) * stepPct : frac * limitPct;
  return Math.min(quantized, limitPct);
}

/**
 * Signed width change of items[start..end) at the given font-stretch
 * percent: measured per-run ratios when calibration sampled them, linear
 * endpoint interpolation otherwise (identical to the breaker's budget).
 */
function expansionGainAt(para, start, end, stretchPct, limitPct) {
  const key = Math.round(stretchPct * 1000) / 1000;
  const deltaPct = stretchPct - 100;
  let gain = 0;
  for (let i = start; i < end; i++) {
    const it = para.items[i];
    if (it.type !== ItemType.Box) continue;
    const ratio = para.runs[it.run]?.expansionRatios?.get(key);
    if (ratio !== undefined) {
      // Inline box decorations folded into the width don't respond to
      // font-stretch; only the glyph run scales.
      gain += (it.width - (it.padPx ?? 0)) * (ratio - 1);
    } else if (deltaPct >= 0) {
      gain += it.expStretch * (deltaPct / limitPct);
    } else {
      gain += -it.expShrink * (-deltaPct / limitPct);
    }
  }
  return gain;
}

/**
 * Converts chosen breakpoints into per-line render parameters, distributing
 * each line's shortfall/excess between font expansion (quantized to the
 * configured step so the emitted font-stretch values stay cacheable) and
 * inter-word glue. The same ratio drives both because expansion participated
 * in the breaker's stretch/shrink totals.
 */
function layoutLines(para, breaks, widths, opts, priorLastLineFit = { sum: 0, count: 0 }) {
  const { items, cumW, cumY, cumYfil, cumZ, cumExpY, cumExpZ, cumTrackY, firstBoxAfter } = para;
  // A paragraph with no boxes (empty or whitespace-only input) has no lines.
  if (firstBoxAfter[0] === items.length) return [];

  const lines = [];
  const exp = opts.expansion;

  for (let i = 0; i < breaks.breakpoints.length; i++) {
    const b = breaks.breakpoints[i];
    const prev = i === 0 ? -1 : breaks.breakpoints[i - 1];
    const start = prev < 0 ? firstBoxAfter[0] : firstBoxAfter[prev + 1];
    const it = items[b];
    const isPenalty = it.type === ItemType.Penalty;

    // Trim trailing penalties and the parfillskip glue so items[start..end)
    // is exactly the visible line content (matters only for the last line).
    let end = b;
    while (end > start) {
      const tail = items[end - 1];
      if (tail.type === ItemType.Penalty) end--;
      else if (tail.type === ItemType.Glue && tail.stretchFil > 0) end--;
      else break;
    }

    let leftHang = 0;
    const startItem = items[start];
    if (startItem !== undefined && startItem.type === ItemType.Box) {
      leftHang = i === 0 ? startItem.lpFirst : startItem.lp;
    }

    const endBox = breakEndBox(para, b);
    const rightHang = rpAt(it, endBox);
    const hangStretch = endBox?.hangStretch ?? 0;
    const hangShrink = endBox?.hangShrink ?? 0;
    const penWidth = isPenalty ? it.width : 0;

    const L = cumW[b] - cumW[start] + penWidth - leftHang - rightHang;
    const W = lineWidthAt(widths, i);
    // The hang flex frozen into the end box is a subset of the line's own
    // flex, so the pools cannot go negative; the clamp enforces that even if
    // an absorbed glue were to sit before line.start.
    const Yg = Math.max(0, cumY[b] - cumY[start] - hangStretch);
    const Yfil = cumYfil[b] - cumYfil[start];
    const Zg = Math.max(0, cumZ[b] - cumZ[start] - hangShrink);
    const Ye = cumExpY[b] - cumExpY[start];
    const Ze = cumExpZ[b] - cumExpZ[start];
    const Yt = cumTrackY[b] - cumTrackY[start];

    // Yg/Zg are the CONTINUOUS-flex pools: glue plus letterfit tracking
    // (folded together in withSums); Ye/Ze is quantized expansion.
    const delta = W - L;
    let ratio = lineAdjustmentRatio(L, W, Yg + Ye, Zg + Ze, Yfil > 0);

    let fontStretch = 100;
    let glueRatio = 0;
    let overflowPx = 0;
    let overfull = breaks.overfull[i] ?? false;
    /** Emergency letterfit for one otherwise-overfull painted token when
     * protrusion is disabled. Normal tracking remains capped at −1; this
     * exceptional ratio absorbs only the residual needed to keep the fixed
     * decoration inside the measure. */
    let paintedTokenTrackRatio = null;
    /** Ending letterfit recruited by the lastLineMinWidth floor; null =
     * the default fil behavior (natural on the stretch side). */
    let filTrack = null;

    // Glue ratio for the px the glue pool must absorb (positive = stretch,
    // negative = shrink; expansion quantization can flip the residual's
    // sign, so both directions stay reachable from either branch).
    const glueRatioFor = (need) =>
      need >= 0 ? (Yg > 0 ? need / Yg : 0) : Zg > 0 ? need / Zg : 0;

    if (delta > 0 && Yfil === 0) {
      if (exp !== false && Ye > 0) {
        fontStretch = 100 + solveExpansion(delta, Yg, Ye, exp.max, exp.step);
        const gain = expansionGainAt(para, start, end, fontStretch, 100 * exp.max);
        glueRatio = glueRatioFor(delta - gain);
      } else {
        glueRatio = glueRatioFor(delta);
      }
    } else if (delta > 0 && Yfil > 0) {
      // Paragraph ending. Two layout-time targets compose — the larger
      // wins; the breaker's cost model (and its test oracle) mirror the
      // floor's arithmetic:
      //   • eTeX's \lastlinefit: the ending's spaces adopt a fraction of
      //     the paragraph's average adjustment ratio.
      //   • the lastLineMinWidth floor: an ending the breaker could not
      //     lengthen to the threshold widens the rest of the way using
      //     its own pools — word glue up to maxEndingStretch(v) (the
      //     v-scaled underfull bound: gentle floors barely open the
      //     spaces, rectangles work them to ~2× natural) plus the
      //     RECRUITED flexes, letterfit tracking and wdth expansion,
      //     saturating at their budgets exactly like a body line's. But
      //     ALL OR NOTHING: an ending past the combined reach reverts to
      //     natural entirely — a line both stretched and still short
      //     reads worse than a clean ragged ending. At minWidth 1 the
      //     floor is the measure: paragraphs set as rectangles.
      // Without the floor the ending's letterfit stays natural, so the
      // fit target and the fully-justified cap use the GLUE-ONLY pool
      // (Yg minus the tracking flex folded into it).
      const glueOnly = Yg - Yt;
      let fitTarget = 0;
      if (opts.lastLineFit > 0 && priorLastLineFit.count + lines.length > 0) {
        let sum = priorLastLineFit.sum;
        for (const l of lines) sum += l.glueRatio;
        fitTarget =
          opts.lastLineFit * (sum / (priorLastLineFit.count + lines.length));
      }
      let floored = false;
      // The floor's threshold is the one the BREAKER's solution was found
      // under — a descended hunt stretches its ending to what it actually
      // reached, not to the requested value it provably could not.
      const minWidth = breaks.endingMinWidth ?? opts.lastLineMinWidth;
      if (minWidth > 0) {
        const need = minWidth * W - L;
        const maxR = maxEndingStretch(minWidth);
        if (need > 0) {
          const rFloor = endingFloorRatio(need, Math.max(0, glueOnly), Yt + Ye, maxR);
          if (rFloor !== null) {
            const flexCap = Math.min(maxR, 1);
            // Expansion first, quantized DOWN so the ending can never
            // overshoot the threshold (at minWidth 1 the threshold IS
            // the measure); the glue absorbs the quantization residual.
            let gain = 0;
            if (exp !== false && Ye > 0) {
              const stepPct = exp.step * 100;
              let pct =
                Math.floor((Math.min(rFloor, flexCap) * exp.max * 100) / stepPct) * stepPct;
              while (pct > 0) {
                gain = expansionGainAt(para, start, end, 100 + pct, 100 * exp.max);
                if (gain <= need) break;
                pct -= stepPct;
                gain = 0;
              }
              if (pct > 0) fontStretch = 100 + pct;
            }
            // Residual over glue + tracking, tracking saturating at its
            // budget like a body line's.
            const residual = need - gain;
            let rGlue = residual / (glueOnly + Yt);
            const rTrack = Math.min(Math.max(rGlue, 0), flexCap);
            if (rGlue > flexCap && glueOnly > 0) {
              rGlue = (residual - Yt * flexCap) / glueOnly;
            }
            // Down-quantized expansion can push more onto the glue than
            // the pooled solve promised — all or nothing still holds.
            if (rGlue <= maxR + 1e-9) {
              glueRatio =
                glueOnly > 0
                  ? Math.min(
                      Math.max(rGlue, fitTarget),
                      (delta - gain - rTrack * Yt) / glueOnly,
                    )
                  : 0;
              filTrack = rTrack;
              floored = true;
            } else {
              fontStretch = 100;
            }
          }
        } else if (fitTarget < 0) {
          // The floor also binds a fit-shrunk ending: negative ratios
          // render against the SHRINK pool, so the bound converts there.
          const Zfil = cumZ[b] - cumZ[start] - hangShrink;
          if (Zfil > 0) fitTarget = Math.max(fitTarget, need / Zfil);
        }
      }
      if (!floored && glueOnly > 0) {
        glueRatio = Math.max(-1, Math.min(fitTarget, delta / glueOnly));
      }
    } else if (delta < 0) {
      let need = delta;
      if (exp !== false && Ze > 0) {
        fontStretch = 100 - solveExpansion(-delta, Zg, Ze, exp.shrink, exp.step);
        const gain = expansionGainAt(para, start, end, fontStretch, 100 * exp.shrink);
        need = delta - gain;
      }
      glueRatio = glueRatioFor(need);
      // Px the line exceeds W beyond every shrink resource. Equivalent to
      // (|glueRatio| − 1)·Zg at the clamp, but stays correct when the line
      // has NO shrinkable glue at all (Zg = 0), where the ratio form
      // reported 0 and starved the renderer's wrap guard.
      overflowPx = Math.max(0, -need - Zg);
      if (overflowPx > 1e-6) overfull = true;

      // A token whose GLYPHS fit after ordinary tracking can still become
      // overfull solely because its painted padding is fixed layout width.
      // With protrusion disabled there is nowhere legitimate for that halo
      // to hang. For the tightly-scoped, unambiguous case of ONE painted
      // ending box, close only its letterfit by the exact residual. This is
      // preferable to either violating the no-protrusion contract or
      // inventing a break inside code. Multi-box lines and tracking:false
      // retain ordinary TeX overfull behavior.
      if (
        overflowPx > 1e-6 &&
        opts.protrusion === false &&
        opts.tracking !== false
      ) {
        let soleBox = null;
        for (let j = start; j < end; j++) {
          const candidate = items[j];
          if (candidate.type !== ItemType.Box) continue;
          if (soleBox !== null) {
            soleBox = null;
            break;
          }
          soleBox = candidate;
        }
        if (
          soleBox?.paintedEnd === true &&
          soleBox.trackShrink > 0 &&
          // Never reverse/collapse a pathological token just to honor a
          // huge author inset: emergency letterfit may at most double the
          // configured shrink budget (−6% under the public default).
          overflowPx <= soleBox.trackShrink + 1e-9
        ) {
          paintedTokenTrackRatio = -1 - overflowPx / soleBox.trackShrink;
          overflowPx = 0;
          overfull = false;
        }
      }
    }

    // Spaces never shrink past their limit (TeX: overfull lines overflow
    // the margin rather than crushing). Rescue-pass lines land here; so
    // can sub-pixel slips from expansion quantization.
    if (glueRatio < -1) glueRatio = -1;

    // Tracking normally saturates at its budget: beyond ratio 1 the
    // letterfit stops opening and the SPACES stretch on alone. The one
    // negative-side exception was computed above for an overfull single
    // painted token with protrusion disabled. Re-derive the glue-only ratio
    // for ordinary stretch saturation so the line still fills: the
    // residual R satisfied R = (Yg − Yt)·s + Yt·min(s, 1); when the pooled
    // s exceeds 1, solve the saturated form for the spaces' s.
    // Fil lines keep natural letterfit on the STRETCH side (both the
    // default natural ending and a lastLineFit-colored one) — but an
    // over-long ending's shrink was priced by the breaker and the shrink
    // branch above against the POOLED Zg, tracking included, so the
    // letterfit share must render or the ending sets wider than modeled
    // and overflows the measure.
    let trackRatio =
      paintedTokenTrackRatio ??
      (Yfil > 0 ? (filTrack ?? Math.min(glueRatio, 0)) : glueRatio);
    if (Yfil === 0 && glueRatio > 1 && Yt > 0) {
      trackRatio = 1;
      const glueOnly = Yg - Yt;
      glueRatio = glueOnly > 0 ? (glueRatio * Yg - Yt) / glueOnly : 1;
    }

    lines.push({
      start,
      end,
      hyphenated: isPenalty && it.width > 0,
      ratio,
      fontStretch,
      glueRatio,
      trackRatio,
      leftHang,
      rightHang,
      overfull,
      overflowPx,
      width: W,
    });
  }

  return lines;
}

/**
 * Plain-text content of a line (CLI demos, tests, clipboard fixups). Breaks
 * taken at hyphenation points append U+2010 (not ASCII "-") so consumers can
 * distinguish inserted hyphens from hyphens present in the source text.
 */
function lineText(para, line) {
  let out = "";
  for (let i = line.start; i < line.end; i++) {
    const it = para.items[i];
    if (it.type === ItemType.Box) out += it.text;
    // CJK inter-character glue has no source space — emit nothing for it.
    else if (it.type === ItemType.Glue && it.cjk !== true) out += " ";
  }
  if (line.hyphenated) out += "‐";
  return out;
}

//#endregion

//#region dom/segments

/**
 * Turning the core's chosen Lines into the segment model the DOM writer
 * emits.
 *
 * This is where an abstract line — a range of items with a glue ratio and a
 * stretch — becomes concrete runs of text with the word-spacing,
 * letter-spacing and font-stretch that will make it set to exactly its
 * measure. It also decides everything about a line's EDGES: which characters
 * hang past them and how far, what the break between two lines is made of,
 * how a hyphen is carried, and what the trailing margin has to be so the
 * engine's own wrap breaks where the model chose.
 *
 * Pure and stateless. It reads the same width helpers the run metrics were
 * priced with, deliberately: a space measured one way for pricing and another
 * for rendering is the drift the wrap guarantee then has to correct.
 */

const AUTHOR_NO_BREAK_SPACE = /[\u00A0\u202F]/;
const DASH_JUNCTION = /[\u002D\u2010-\u2015]/;

// Both tags are literals, so these patterns are constant. They are consulted
// twice per rendered segment, on every patch and every resize step, which is
// often enough that rebuilding the RegExp per call showed up in a profile.
const LIGA_EXPLICITLY_OFF = /["']liga["']\s*(?:0|off)\b/i;
const CLIG_EXPLICITLY_OFF = /["']clig["']\s*(?:0|off)\b/i;

/** Browsers commonly suppress common ligatures when letter-spacing is
 * nonzero. Tracking introduces letter-spacing, so explicitly retain those
 * defaults without overriding an author's own ligature choices or losing
 * their other low-level feature settings. */
function trackingFeatureSettings(spec, active) {
  if (!active || spec.letterSpacingPx !== 0) return undefined;
  if (spec.ligatures === "none" || /\bno-common-ligatures\b/.test(spec.ligatures)) {
    return undefined;
  }

  const settings = spec.featureSettings === "normal" ? [] : [spec.featureSettings];
  if (!LIGA_EXPLICITLY_OFF.test(spec.featureSettings)) settings.push('"liga" 1');
  if (!CLIG_EXPLICITLY_OFF.test(spec.featureSettings)) settings.push('"clig" 1');
  return settings.length > 0 ? settings.join(", ") : undefined;
}

/**
 * What is safe to remove from a closing box's measured advance. The engine
 * clamps that box's own span at zero width, so a shed larger than its true
 * advance simply does not happen — and the model would then be describing a
 * narrower line than the DOM rendered. Canvas and DOM disagree about a
 * single cluster by a fraction of its width (a 20px Georgia period has been
 * seen 0.28px apart), so keep a proportional reserve and let the line's word
 * spaces, which are exact, pay for whatever that leaves unshed.
 */
function shedCapacity(advance) {
  return Math.max(0, advance - Math.max(0.5, advance * 0.1));
}

/**
 * Advance of the segment's terminal cluster: its own glyph advance plus the
 * letter-spacing that follows it, which is what a shed there can remove.
 */
function terminalClusterAdvance(segment, endBox, scan) {
  if (endBox === undefined) return 0;
  const { terminal } = terminalSplit(segment.text);
  if (terminal === undefined || terminal === " ") return 0;
  const spec = scan.specs[scan.runs[endBox.run].spec];
  return Math.max(
    0,
    measureWidth(terminal, spec) *
      // A condensed line renders narrower than the spec measures.
      Math.min(1, segment.fontStretchPct / 100) +
      segment.resolvedLetterSpacingPx,
  );
}

/** Below this the kern would move the carrier by less than the engine can
 * paint, so the writer leaves it undeclared and an unkerned pair — the common
 * case — renders exactly as it did before. */
const KERN_EPSILON = 0.01;

/**
 * The kern between a shedding segment's terminal cluster and the cluster
 * before it: what the writer has to restore as layout once that cluster is
 * shaped in a run of its own (see RenderSegment.terminalKernPx). Undefined
 * when there is no pair to kern, or the font does not kern this one.
 */
function terminalPairKern(segment, endBox, scan) {
  if (endBox === undefined) return undefined;
  // A CJK segment renders with `font-kerning: none` (see RenderSegment.cjk):
  // canvas and DOM disagree about kana pairs, so the model assumes solid
  // setting and the renderer matches it. There is no pair adjustment in the
  // DOM to restore, and canvas would happily measure one.
  if (segment.cjk === true) return undefined;
  const spec = scan.specs[scan.runs[endBox.run].spec];
  // A transformed run is measured from SOURCE text, with the probe carrying
  // the property. That is exact for a whole segment, but the pair alone can
  // render as different glyphs than it does in place (`capitalize` is
  // context-sensitive), and a kern measured for the wrong pair would move the
  // carrier by the wrong amount. Leave those runs as they were.
  if (spec.textTransform !== "none") return undefined;
  const { prev, terminal } = terminalSplit(segment.text);
  if (prev === undefined || terminal === undefined) return undefined;
  // Letter- and word-spacing enter each measurement once per cluster, so they
  // cancel and what remains is the pair adjustment alone. Measured at the
  // spec's own width: an expanded line's kern differs by hundredths of a
  // pixel, which the corrective pass absorbs like any other model drift.
  const kern =
    measureWidth(prev + terminal, spec) -
    measureWidth(prev, spec) -
    measureWidth(terminal, spec);
  return Math.abs(kern) > KERN_EPSILON ? kern : undefined;
}

/** Whether this line holds an atomic object, and so a break opportunity
 * between two of its own segments that nothing in the line can forbid.
 *
 * The inline-block holding a scaled segment's glyphs (see RenderSegment.scale)
 * is one too, wherever something else shares its line: another segment, or
 * the hyphen carrier. Chromium and Firefox honour the word joiner the writer
 * puts at its side, but WebKit breaks beside an inline-block whatever stands
 * there. Measured on an iPhone, Safari moved a hyphen to a line of its own,
 * and the word after an italic one, whenever the corrected line came out a
 * rounding unit over its measure. */
function hasObjectJunction(segments, first, hyphenated) {
  let scaled = false;
  let written = 0;
  for (let i = first; i < segments.length; i++) {
    const segment = segments[i];
    if (segment.atomic !== undefined) return true;
    if (segment.text.length > 0) written++;
    if (segment.scale !== undefined && segment.scale.graphemes > 0) scaled = true;
  }
  return scaled && (hyphenated || written > 1);
}

/** Tighten a line without collapsing protected word spaces. Returns the amount
 * it managed to take out, which is less than asked wherever the line's spaces
 * are already at their floor and its glyphs decline letter correction. */
function tightenLine(segments, first, px) {
  if (px <= 0.001) return 0;
  const countAt = (index) =>
    Math.max(
      0,
      segments[index].adjustableSpaceCount -
        (index === first ? segments[index].edgeTrim.lead : 0),
    );
  let remaining = px;
  const spaces = segments
    .slice(first)
    .reduce((sum, _segment, offset) => sum + countAt(first + offset), 0);
  const delta = spaces > 0 ? remaining / spaces : 0;
  for (let i = first; i < segments.length; i++) {
    const segment = segments[i];
    const count = countAt(i);
    if (count === 0) continue;
    const next = Math.max(segment.minimumWordSpacingPx, segment.wordSpacingPx - delta);
    remaining -= (segment.wordSpacingPx - next) * count;
    segment.wordSpacingPx = next;
  }

  if (remaining <= 0.001) return px;
  const charCounts = segments.slice(first).map((segment) =>
    segment.allowLetterCorrection
      ? Array.from(segment.text).filter((char) => char.trim()).length
      : 0,
  );
  const chars = charCounts.reduce((sum, count) => sum + count, 0);
  if (chars === 0) return px - remaining;
  const tracking = remaining / chars;
  for (let i = first; i < segments.length; i++) {
    const segment = segments[i];
    if (charCounts[i - first] === 0) continue;
    segment.resolvedLetterSpacingPx -= tracking;
    segment.letterSpacingPx = segment.resolvedLetterSpacingPx;
    if (countAt(i) > 0) {
      segment.wordSpacingPx += tracking;
      segment.minimumWordSpacingPx += tracking;
    }
  }
  return px;
}

function buildRenderSegments(scan, runsMetrics, para, lines, lineOffset = 0) {
  const segments = [];

  // Joint preceding the NEXT line, decided by each line's breakpoint.
  let pendingJoint = "none";
  /** Whether the line that joint closes was set beside the float. */
  let pendingJointBesideFloat = false;
  /** Whether that joint stands for no source character at all (a break at an
   * atomic object's junction — see RenderSegment.jointVoid). */
  let pendingJointVoid = false;

  // Fixed inline boundaries (padding, borders, and generated content) add
  // layout width the corrective measurement can't see in text rects. It renders on
  // the clone around the run's first/last content. Attribute it to the
  // run's first/last SEGMENT: those share a line with the decorated clone
  // edge by construction (a break next to the element puts the joint
  // outside the clone), and corrections only need per-line totals.
  const decorStartSeen = new Set();
  const lastSegForRun = new Map();
  let floatStyleEmitted = false;

  // How much wider a synthetic run-boundary NBSP renders than the ordinary
  // space the model prices it as (see the glue branches below). Nearly every
  // font gives the two characters one advance, but macOS Charter maps U+00A0
  // to its own glyph at exactly twice the space width (Hoefler Text more than
  // triples it; Skia halves it) — enough that the boundary reads as a hole
  // while the corrective pass squeezes every other gap on the line to pay for
  // it. Probed lazily and per spec: a paragraph without a run boundary never
  // measures at all.
  const nbspExcessByKey = new Map();
  const nbspExcessIn = (spec, runIndex) => {
    let excess = nbspExcessByKey.get(spec.key);
    if (excess === undefined) {
      const context = () => scan.runs[runIndex].text;
      excess = separatorWidthIn(spec, context, "\u00A0") - separatorWidthIn(spec, context, " ");
      nbspExcessByKey.set(spec.key, excess);
    }
    return excess;
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const besideFloat = lineOffset + lineIndex < (scan.floatIntrusion?.lines ?? 0);
    const letterCorrectionAllowed =
      scan.direction !== "rtl" &&
      para.items.slice(line.start, line.end).some(
        (item) =>
          item.type === ItemType.Box && (item.trackStretch > 0 || item.trackShrink > 0),
      );
    /** Where this line's own segments start, for line-wide adjustments. */
    const lineFirstSegment = segments.length;
    /**
     * A paragraph-ending line that was not set to the measure. It ends where
     * its text ends, so nothing on it — least of all an object's junction — is
     * near the measure, and slack taken out of it would be slack the line
     * never needed: measured, a closing line whose only space sat beside an
     * object rendered that space 1.5px narrow, permanently, because a ragged
     * line is outside the correction window that would have restored it.
     * A natural ending is the one the breaker left alone: `layoutLines` gives a
     * fil line ratio 0 unless something asked for it to be filled, so anything
     * NONZERO here — `justify-all`, a `lastLineMinWidth` floor, `lastLineFit`
     * colouring, or an ending pressed past the measure — is a set line.
     */
    const raggedEnding = lineIndex === lines.length - 1 && line.glueRatio === 0;
    let floorOverflowPx = 0;
    // Absolute word-spacing per run on this line: the author's own
    // word-spacing, the offset from the space glyph's advance to the glue
    // width the engine assigned (nonzero for pressured oversized spaces),
    // plus this line's glue adjustment. `flexOf` overrides the flex basis
    // for a rigid boundary glue rendered as its own segment: its shrink
    // differs from its run's interior spaces.
    const desired = (runIndex, flexOf) => {
      const metrics = runsMetrics[runIndex];
      const spec = scan.specs[scan.runs[runIndex].spec];
      // The rendered space advance (script-contextual — see spaceWidthIn)
      // is what CSS word-spacing adds to; the offset closes the gap from
      // that advance to the glue width the engine assigned.
      const widthOffset =
        metrics.space.width - spaceWidthIn(spec, () => scan.runs[runIndex].text);
      const pool = flexOf ?? metrics.space;
      const flex = line.glueRatio >= 0 ? pool.stretch : pool.shrink;
      return spec.wordSpacingPx + widthOffset + line.glueRatio * flex;
    };

    let joint = pendingJoint;
    let jointFlat = pendingJoint === "space" && pendingJointBesideFloat;
    let jointVoid = pendingJointVoid;
    let first = true;
    let text = "";
    let run = -1;
    let trackY = 0;
    let trackZ = 0;
    let cjkY = 0;
    let cjkZ = 0;
    let hasCJK = false;
    let boxChars = 0;
    let adjustableSpaceCount = 0;
    /** True only while flushing authored whitespace excluded from this line's
     * adjustable glue. It owns a segment so correction cannot alter it. */
    let fixedSpaceBox = false;
    /** The current fixed segment ends in a breakable other-space separator. */
    let weldFixedSeparator = false;
    /** This segment opens with a SYNTHETIC boundary NBSP — glue the model
     * prices as an ordinary space — rather than with author no-break text,
     * whose real advance the box measurement already sees. */
    let leadingSyntheticNbsp = false;
    /** A fixed box has already flushed, but an unrendered Penalty may still
     * separate it from the next Box. Retain its source edge so cross-run
     * dash junctions receive the same WJ protection as unflushed boxes. */
    let fixedBoundary;
    /** The last thing placed on this line was an atomic object, so a space
     * arriving now opens a segment rather than continuing one (see the glue
     * branch below). */
    let afterObject = false;
    let flowExclusion;
    /** Set while flushing a rigid boundary glue's own segment. */
    let rigidFlex = null;
    const flush = () => {
      if (run < 0 || text.length === 0) return;
      // A first-letter exclusion can only occupy the paragraph's initial
      // source range. Item grouping can extend that first box across runs,
      // but the exclusion entering a rendered segment therefore still
      // starts at offset zero; leading collapsible whitespace was emitted
      // as glue before the box. Keep the prefix in source-text space.
      const floatedPrefix =
        flowExclusion === undefined ? undefined : text.slice(0, flowExclusion.end);
      const flowText =
        flowExclusion === undefined ? text : text.slice(flowExclusion.end);
      // Letterfit tracking: this segment's boxes budgeted glueRatio × track
      // flex px of letterfit change; spread it as uniform letter-spacing
      // over the box characters. Spaces receive the same increment by CSS,
      // so the word-spacing below subtracts it — gaps stay exactly the
      // width the glue algebra assigned.
      // CJK inter-character glue renders the same way: it has no character
      // in the DOM (nothing for word-spacing to widen), so its assigned
      // flex — glueRatio × the segment's CJK glue pool — joins the
      // letter-spacing spread. Totals are exact (letter-spacing applies
      // per box character, and the spread is computed from that count);
      // only the intra-segment distribution differs from the glue model by
      // sub-pixel amounts, which the measured wrap guarantee absorbs.
      const trackFlex = line.trackRatio >= 0 ? trackY : trackZ;
      const cjkFlex = line.glueRatio >= 0 ? cjkY : cjkZ;
      const extraPx =
        (trackFlex > 0 ? line.trackRatio * trackFlex : 0) +
        (cjkFlex > 0 ? line.glueRatio * cjkFlex : 0);
      const ls = boxChars > 0 && extraPx !== 0 ? extraPx / boxChars : 0;
      // Edge spaces are excluded from the corrective width measurement
      // (they collapse when a retreated segment sits at a line start, making
      // rect widths position-dependent); their widths are modeled exactly:
      // stretched space advance plus this segment's word-spacing.
      const lead = leadingCollapsibleSpaces(flowText);
      // Compute trail on the post-lead remainder: a whitespace-only
      // segment (bare space between two inline elements of different
      // runs) must not count its single character as BOTH lead and trail
      // — modelPx would double and the corrective measurement would run
      // an inverted Range.
      const trail = lead < flowText.length ? trailingCollapsibleSpaces(flowText) : 0;
      const spec = scan.specs[scan.runs[run].spec];
      const table = runsMetrics[run].expansionRatios;
      const key = Math.round(line.fontStretch * 1000) / 1000;
      const ratio = table?.get(key) ?? 1;
      // An author no-break-space box is measured with the run's raw author
      // word-spacing and has no glue adjustment. Do not subtract `ls`: its
      // NBSPs are box characters, so inherited tracking legitimately
      // reaches them just like the model's boxChars/track flex.
      const wordSpacing = fixedSpaceBox
        ? spec.wordSpacingPx
        : desired(run, rigidFlex ?? undefined);
      const spaceGlyphPx = spaceWidthIn(spec, () => scan.runs[run].text) * ratio;
      const spacePx = spaceGlyphPx + wordSpacing;
      const minimumWordSpacingPx = besideFloat && letterCorrectionAllowed
        ? Math.max(0, ((spaceGlyphPx + spec.wordSpacingPx) * 4) / 5) -
          spaceGlyphPx -
          ls
        : Number.NEGATIVE_INFINITY;
      const renderedWordSpacingPx = fixedSpaceBox
        ? wordSpacing
        : Math.max(wordSpacing - ls, minimumWordSpacingPx);
      const unclampedWordSpacingPx = fixedSpaceBox ? wordSpacing : wordSpacing - ls;
      const correctionSpaceCount = Math.max(
        0,
        adjustableSpaceCount - (segments.length === lineFirstSegment ? lead : 0),
      );
      floorOverflowPx +=
        (renderedWordSpacingPx - unclampedWordSpacingPx) * correctionSpaceCount;
      // Shave a fatter-than-space NBSP back to the glue width the model
      // assigned it. The character stays U+00A0 (the boundary must remain
      // unbreakable) and takes this segment's word-spacing like any other
      // space; only the surplus glyph advance comes off, as a negative start
      // margin — which measureLineExtent folds into the corrective model, so
      // the line's accounting stays exact. Zero for every font whose two
      // separators share an advance, and the declaration is then never
      // written.
      const nbspExcessPx =
        leadingSyntheticNbsp && flowText.charCodeAt(0) === 0xa0
          ? nbspExcessIn(spec, run) * ratio
          : 0;
      // See RenderSegment.scale. The glyphs are measured whole, like a box,
      // and without the author's spacing, which the renderer adds back with
      // its own.
      let scale;
      if (runsMetrics[run].scaleExpansion === true && ratio !== 1) {
        const core = flowText.slice(lead, flowText.length - trail);
        let separators = 0;
        for (const ch of core) if (ch === " " || ch === " ") separators++;
        const graphemes = core.length === 0 ? 0 : graphemeCount(core);
        scale = {
          factor: ratio,
          glyphPx:
            core.length === 0
              ? 0
              : measureWidth(core, spec) -
                spec.letterSpacingPx * graphemes -
                spec.wordSpacingPx * separators,
          graphemes,
          separators,
          rtl: scan.direction === "rtl",
        };
      }
      const srcRun = scan.runs[run];
      let decorPx;
      let generatedWeldStart = false;
      const startEdgePx = srcRun.startEdge?.advancePx ?? srcRun.padStartPx;
      if (startEdgePx !== undefined && !decorStartSeen.has(run)) {
        decorStartSeen.add(run);
        decorPx = startEdgePx;
        generatedWeldStart = srcRun.generatedStart !== undefined;
      }
      segments.push({
        text: flowText,
        floatedPrefix,
        floatedStyle:
          floatedPrefix !== undefined && !floatStyleEmitted
            ? scan.floatIntrusion?.kind === "first-letter"
              ? scan.floatIntrusion.style
              : undefined
            : undefined,
        floatedInnerStyle:
          floatedPrefix !== undefined ? srcRun.floatInnerStyle : undefined,
        ancestors: srcRun.ancestors,
        wordSpacingPx: renderedWordSpacingPx,
        adjustableSpaceCount,
        minimumWordSpacingPx,
        allowLetterCorrection: !fixedSpaceBox,
        weldEnd: weldFixedSeparator,
        generatedWeldStart: generatedWeldStart ? true : undefined,
        letterSpacingPx: ls !== 0 ? spec.letterSpacingPx + ls : null,
        resolvedLetterSpacingPx: spec.letterSpacingPx + ls,
        fontFeatureSettings: trackingFeatureSettings(
          spec,
          ls !== 0 || (besideFloat && letterCorrectionAllowed),
        ),
        isolateShaping: spec.variantPosition !== "normal",
        fontStretchPct: line.fontStretch,
        scale,
        marginStartPx: (first ? -line.leftHang : 0) - nbspExcessPx,
        marginEndPx: 0, // the line's last segment is patched after the loop
        edgeTrim: { lead, trail, modelPx: (lead + trail) * spacePx },
        transformChangesLength: transformedText(flowText, spec).length !== flowText.length,
        decorPx,
        cjk: hasCJK,
        joint,
        jointFlat: jointFlat ? true : undefined,
        jointVoid: jointVoid ? true : undefined,
        marginStartOwner:
          first && line.leftHang > 0 ? srcRun.boxStartProtrusionOwner : undefined,
        // Assigned only to the line's actual final segment below. Pointing
        // multiple entries at one clone would make correction measurement
        // count the clone's single margin more than once.
        marginEndOwner: undefined,
      });
      if (floatedPrefix !== undefined) floatStyleEmitted = true;
      if ((srcRun.endEdge?.advancePx ?? srcRun.padEndPx) !== undefined) {
        lastSegForRun.set(run, segments.length - 1);
      }
      if (flowText.length > 0) {
        joint = "none";
        jointFlat = false;
        jointVoid = false;
        first = false;
      }
      text = "";
      run = -1;
      trackY = 0;
      trackZ = 0;
      cjkY = 0;
      cjkZ = 0;
      hasCJK = false;
      boxChars = 0;
      adjustableSpaceCount = 0;
      fixedSpaceBox = false;
      weldFixedSeparator = false;
      leadingSyntheticNbsp = false;
      flowExclusion = undefined;
    };

    /** Model advance of each fixed-separator segment this line renders (and
     * of the collapsible space that hangs with a trailing run), keyed by its
     * index in `segments`. A trailing run's hang spans these whole boxes, so
     * the physical hang beside a float is shed across all of them. */
    const fixedSegmentWidth = new Map();

    let trailingHangGlue = -1;
    const lineEndBox = breakEndBox(para, line.end);
    if (
      lineEndBox !== undefined &&
      (lineEndBox.hangStretch > 0 || lineEndBox.hangShrink > 0)
    ) {
      let i = line.end - 1;
      let candidate = para.items[i];
      while (
        i >= line.start &&
        candidate?.type === ItemType.Box &&
        candidate.otherSpace === true
      ) {
        i--;
        candidate = para.items[i];
      }
      if (
        i >= line.start &&
        candidate?.type === ItemType.Glue &&
        candidate.fixedSpaceInitial === true
      ) {
        trailingHangGlue = i;
      }
    }

    for (let i = line.start; i < line.end; i++) {
      const it = para.items[i];
      if (it.type === ItemType.Box && it.atomic === true) {
        // An object stands alone: it is placed, not set, so it shares a
        // segment with no text — which is also what lets its own element
        // sit at its authored depth in the cloned inline ancestry.
        flush();
        fixedBoundary = undefined;
        const srcRun = scan.runs[it.run];
        // Decoration accounting is the text path's, unchanged: an inline
        // whose whole content is one object opens its padding on that
        // object's segment and closes it there too.
        let decorPx;
        const startEdgePx = srcRun.startEdge?.advancePx ?? srcRun.padStartPx;
        if (startEdgePx !== undefined && !decorStartSeen.has(it.run)) {
          decorStartSeen.add(it.run);
          decorPx = startEdgePx;
        }
        segments.push({
          text: "",
          atomic: {
            box: srcRun.atomic,
            // A weld at the line's own edge would forbid the break the joint
            // there depends on. The trailing one is withdrawn below, once
            // the line's last segment is known.
            weldStart: !first,
            weldEnd: true,
          },
          ancestors: srcRun.ancestors,
          wordSpacingPx: 0,
          adjustableSpaceCount: 0,
          minimumWordSpacingPx: 0,
          // Nothing about an object is spacing, so no correction may be
          // distributed onto it; the line's text carries the whole
          // adjustment. Its own measured rect still enters the line extent,
          // which is what makes a drifted object width self-correcting.
          allowLetterCorrection: false,
          letterSpacingPx: null,
          resolvedLetterSpacingPx: 0,
          fontStretchPct: 100,
          // An object protrudes nothing of its own, but a painted inline
          // opening on it still hangs its decoration into the margin.
          marginStartPx: first ? -line.leftHang : 0,
          marginStartOwner:
            first && line.leftHang > 0 ? srcRun.boxStartProtrusionOwner : undefined,
          marginEndPx: 0, // the line's last segment is patched after the loop
          edgeTrim: { lead: 0, trail: 0, modelPx: 0 },
          decorPx,
          joint,
          jointFlat: jointFlat ? true : undefined,
          jointVoid: jointVoid ? true : undefined,
          marginEndOwner: undefined,
        });
        if ((srcRun.endEdge?.advancePx ?? srcRun.padEndPx) !== undefined) {
          lastSegForRun.set(it.run, segments.length - 1);
        }
        joint = "none";
        jointFlat = false;
        jointVoid = false;
        first = false;
        afterObject = true;
        continue;
      }
      if (it.type === ItemType.Box) {
        afterObject = false;
        const ownFixedSegment =
          it.otherSpace === true || AUTHOR_NO_BREAK_SPACE.test(it.text);
        const firstChar = it.text[0] ?? "";
        if (fixedBoundary !== undefined) {
          const junction = fixedBoundary.lastChar + firstChar;
          if (fixedBoundary.run !== it.run && DASH_JUNCTION.test(junction)) {
            text = "\u2060";
          }
          fixedBoundary = undefined;
        }
        if (ownFixedSegment && run !== -1) {
          const junction = text.slice(-1) + firstChar;
          const protect = run !== it.run && DASH_JUNCTION.test(junction);
          flush();
          if (protect) text = "\u2060";
        }
        if (run !== -1 && run !== it.run) {
          // Glue-less run boundary. Dash-class characters allow a line
          // break here (UAX14 B2/HY) — e.g. code directly followed by an
          // em dash — so those junctions get a U+2060 WORD JOINER, which
          // forbids the break outright. Zero width and invisible; only
          // inserted at dash junctions since find-in-page cannot match
          // through it.
          const junction = text.slice(-1) + firstChar;
          const risky = DASH_JUNCTION.test(junction);
          flush();
          text = risky ? "\u2060" : "";
        }
        run = it.run;
        const textOffset = text.length;
        text += it.text;
        if (it.flowExclusion !== undefined) {
          const shifted = {
            start: textOffset + it.flowExclusion.start,
            end: textOffset + it.flowExclusion.end,
          };
          if (flowExclusion === undefined) flowExclusion = shifted;
          else flowExclusion.end = shifted.end;
        }
        trackY += it.trackStretch;
        trackZ += it.trackShrink;
        boxChars += it.flowChars ?? Array.from(it.text).length;
        if (!hasCJK && CJK_CHAR.test(it.text)) hasCJK = true;
        if (ownFixedSegment) {
          const boundary = { lastChar: it.text.slice(-1), run: it.run };
          fixedSpaceBox = true;
          weldFixedSeparator = it.otherSpace === true;
          flush();
          if (it.otherSpace === true) fixedSegmentWidth.set(segments.length - 1, it.width);
          fixedBoundary = boundary;
        }
      } else if (it.type === ItemType.Glue) {
        fixedBoundary = undefined;
        if (i === trailingHangGlue) {
          // A collapsible space immediately before the trailing fixed run
          // shares that run's hang when this boundary is selected.
          // Render it at its authored width in a correction-proof segment;
          // rightHang removes the complete sequence from line fitting.
          flush();
          run = it.run;
          text = " ";
          fixedSpaceBox = true;
          flush();
          fixedSegmentWidth.set(segments.length - 1, it.width);
          continue;
        }
        if (it.cjk === true) {
          // CJK inter-character glue: no source character to emit — its
          // flex is pooled and rendered as this segment's letter-spacing
          // (see flush). It always sits between two boxes of one run, so
          // no run-boundary handling is needed.
          cjkY += it.stretch;
          cjkZ += it.shrink;
          continue;
        }
        const glueSpec = scan.specs[scan.runs[it.run].spec];
        if (glueSpec.variantPosition !== "normal") {
          // Firefox applies `font-variant-position` contextually across a
          // multiword shaping run: the same word and space can have
          // different advances when neighboring glyphs join that run.
          // The item model measures words and spaces independently, so
          // preserve those exact shaping boundaries in the rendered DOM.
          // A whitespace-only segment is safe here: write.ts already models
          // and excludes its edge space from corrective Range measurement.
          flush();
          run = it.run;
          text = " ";
          adjustableSpaceCount = 1;
          flush();
          continue;
        }
        if (it.rigid === true && line.glueRatio < 0) {
          // A rigid boundary space on a SHRUNKEN line: its assigned width
          // differs from its run's interior spaces (shrink withheld), and
          // word-spacing is per segment — so it renders as its own
          // one-space segment with the glue's own flex. NBSP for the same
          // reason as cross-run boundary spaces below. On stretched lines
          // its width equals its neighbors' and the normal paths apply.
          flush();
          run = it.run;
          text = "\u00A0";
          adjustableSpaceCount = 1;
          leadingSyntheticNbsp = true;
          rigidFlex = { stretch: it.stretch, shrink: it.shrink };
          flush();
          rigidFlex = null;
          continue;
        }
        // Mid-line spaces stay INSIDE a nowrap segment, in the segment of
        // THEIR OWN run (a prose space after a link must not render inside
        // the link). A space at a segment edge becomes U+00A0: NBSP is
        // line-break class GL — unbreakable by specification — so run
        // boundaries can never become stray wrap points, whatever the
        // engine's edge-space heuristics. Word-spacing applies to it
        // identically; the glyph advance usually matches too, and flush()
        // shaves off the surplus in the fonts where it does not.
        //
        // The space after an ATOMIC OBJECT takes the same treatment even
        // when it continues the run the object interrupted. Measured: a
        // plain space opening the segment after an object is where Firefox
        // ends the line, dropping the rest of a line that fit to the pixel
        // — the object's own word joiner cannot speak for a boundary the
        // space owns.
        if (!afterObject && (run === -1 || run === it.run)) {
          run = it.run;
          text += " ";
          adjustableSpaceCount++;
        } else {
          // Leading NBSP in the NEXT run's segment: outside the previous
          // element (no underline extension), unbreakable on both sides.
          flush();
          run = it.run;
          text = "\u00A0";
          adjustableSpaceCount = 1;
          leadingSyntheticNbsp = true;
          afterObject = false;
        }
      }
      // Penalties not broken at render nothing.
    }
    flush();
    const last = segments[segments.length - 1];
    // Provisional margin; the measured correction pass replaces its safety
    // component with physical spacing correction. The pad keeps the line
    // from re-wrapping before its (possibly deferred/parked) correction.
    if (last !== undefined) {
      // The line's chosen break remains available. Only fixed separators
      // followed by another box on this same modeled line need welding.
      last.weldEnd = false;
      // Same rule for an object closing the line: the joint after it is the
      // break the next line begins at, and a word joiner in front of that
      // joint is exactly what would forbid it.
      if (last.atomic !== undefined) last.atomic.weldEnd = false;
      let endBox;
      for (let i = line.end - 1; i >= line.start; i--) {
        const candidate = para.items[i];
        if (candidate.type === ItemType.Box) {
          endBox = candidate;
          break;
        }
      }
      // Chromium and Firefox evaluate a nowrap fragment's fit beside a
      // float from its physical typographic width, ignoring an end margin
      // that would make the same fragment fit elsewhere. Encode a terminal
      // glyph's hang as reduced letter advance there: its glyph stays
      // joined to the word, but its ink can paint beyond the shortened
      // line box. Painted inline boxes retain the ordinary margin
      // representation: their overhang is not a terminal glyph advance.
      const requestedHang =
        besideFloat &&
        !line.hyphenated &&
        endBox?.paintedEnd !== true &&
        line.rightHang > 0 &&
        endWithoutCollapsibleSpaces(last.text) > 0
          ? line.rightHang
          : 0;
      /** What the closing box can still give up, after the hang below. */
      let padCapacity = 0;
      /** Of `requestedHang`, what no box on the line could give up. */
      let unshed = 0;
      if (requestedHang > 0) {
        if (fixedSegmentWidth.has(segments.length - 1)) {
          // A trailing fixed-separator run hangs whole boxes, not one
          // glyph's protrusion: each separator can give up only its own
          // advance, so shed the hang backwards across the run (and the
          // collapsible space that hangs with it). Piling the whole run on
          // the final separator collapses that one advance and leaves the
          // rest inside the line, where the corrective pass would crush it
          // out of the line's word spaces.
          let remaining = requestedHang;
          for (
            let index = segments.length - 1;
            remaining > 0.001 && fixedSegmentWidth.has(index);
            index--
          ) {
            const hung = segments[index];
            const width = fixedSegmentWidth.get(index);
            const share = Math.min(remaining, width);
            hung.physicalEndHangPx = share;
            remaining -= share;
            if (index === segments.length - 1) padCapacity = width - share;
            // The collapsible space hung with the run is a whitespace-only
            // segment, and corrective reads take an edge space from the
            // model rather than from a rect. Its hang has to come off there
            // too, or the model re-adds an advance the DOM no longer has.
            if (leadingCollapsibleSpaces(hung.text) === hung.text.length) {
              hung.edgeTrim = {
                ...hung.edgeTrim,
                modelPx: Math.max(0, hung.edgeTrim.modelPx - share),
              };
            }
          }
          unshed = remaining;
        } else {
          const capacity = shedCapacity(terminalClusterAdvance(last, endBox, scan));
          const share = Math.min(requestedHang, capacity);
          if (share > 0) last.physicalEndHangPx = share;
          unshed = requestedHang - share;
          padCapacity = capacity - share;
        }
      } else if (besideFloat && !line.hyphenated && endBox?.paintedEnd !== true) {
        padCapacity = shedCapacity(terminalClusterAdvance(last, endBox, scan));
      }
      const physicalEndHang = requestedHang - unshed;
      // A hyphen-ended line beside the float hangs its pseudo-hyphen the
      // same physical way — as reduced advance on the hyphen span itself
      // (letter-spacing after the "-"); a margin there is invisible to the
      // fit test and the whole line drops below the float.
      const hyphenEndHang =
        besideFloat && line.hyphenated && line.rightHang > 0 && endBox !== undefined
          ? line.rightHang
          : 0;
      if (hyphenEndHang > 0) {
        last.hyphenEndHangPx = hyphenEndHang;
        const endSpec = scan.specs[scan.runs[endBox.run].spec];
        last.hyphenLetterSpacingPx = endSpec.letterSpacingPx - hyphenEndHang;
      }
      // Beside a float the safety pad in the margin below buys the line
      // nothing: the fit test reads the line's advance, and a margin is not
      // part of it. The model's own drift — a few hundredths of a pixel is
      // plenty — then drops the whole line under the float and leaves a
      // float-sized hole until the correction that would have fixed it
      // runs, which for an off-screen paragraph is never.
      //
      // So the pad is shed the way the hangs are, from the advance of
      // whichever box closes the line. That is free where the box has the
      // room, since nothing follows it: no glyph moves and the line paints
      // exactly where it did, only the box the engine measures gets
      // shorter.
      if (besideFloat) {
        const endSpec =
          endBox === undefined ? undefined : scan.specs[scan.runs[endBox.run].spec];
        const capacity =
          line.hyphenated && endBox !== undefined && endSpec !== undefined
            ? shedCapacity(runsMetrics[endBox.run].hyphenWidth + endSpec.letterSpacingPx) -
              hyphenEndHang
            : padCapacity;
        const pad = Math.max(0, Math.min(WRAP_SAFETY_PAD_PX, capacity));
        if (pad > 0.001) {
          last.physicalPadPx = pad;
          // A hyphenated line sheds on the hyphen span the writer appends
          // after this segment, so the terminal cluster is left alone.
          if (line.hyphenated && endSpec !== undefined) {
            last.hyphenLetterSpacingPx =
              (last.hyphenLetterSpacingPx ?? endSpec.letterSpacingPx) - pad;
          }
        }
        // Whatever the closing box could not give up — of the hang, and of
        // the pad — the line pays for by setting that much tighter, which
        // is what the corrective pass does to it anyway when it runs. This
        // only moves the same reckoning to write time, where a line whose
        // correction is parked can still benefit from it. Spacing is exact,
        // unlike an advance the engine may clamp, so it is also what makes
        // the arithmetic above safe to be conservative with.
        tightenLine(
          segments,
          lineFirstSegment,
          floorOverflowPx + unshed + (WRAP_SAFETY_PAD_PX - pad),
        );
      }
      // An object's junctions sit BETWEEN segments, where this line's nowrap
      // cannot reach: the engine measures the cumulative advance there and
      // decides on its own whether what follows still fits. Nothing shed from
      // the line's closing box can answer for that — a junction is not at the
      // end of the line — so the slack has to be in the spacing, which is also
      // why a line beside a float needs this on TOP of the pad it sheds.
      // Measured without it: Firefox moved everything after a native <math> to
      // the next line as soon as the advance reached the measure, which a
      // hanging comma after the formula makes exact.
      if (!raggedEnding && hasObjectJunction(segments, lineFirstSegment, line.hyphenated)) {
        // What the line could actually give up, not what was asked of it: the
        // correction pass widens its set-or-ragged window by this, and a line
        // of fixed boxes that gave up nothing must not move that window.
        const slack = tightenLine(segments, lineFirstSegment, WRAP_SAFETY_PAD_PX);
        if (slack > 0.001) last.objectTightenPx = slack;
      }
      // Whatever the writer ends up shedding, the carrier it sheds from is
      // shaped apart from the cluster before it. Hand it the pair kern that
      // costs, so the mark stays put against the glyph it follows.
      if (hangCarrierShed(last) > 0) {
        const kern = terminalPairKern(last, endBox, scan);
        if (kern !== undefined) last.terminalKernPx = kern;
      }
      last.marginEndPx = -(
        line.rightHang -
        unshed -
        physicalEndHang -
        hyphenEndHang +
        line.overflowPx +
        WRAP_SAFETY_PAD_PX
      );
      // What the line will actually protrude: a hang its closing box could
      // not shed was paid for in spacing above, so it is no longer standing
      // outside the measure and must not be corrected for as though it were.
      last.rightHangPx = line.rightHang - unshed;
      last.overflowPx = line.overflowPx;
      // A zero fixed hang still marks an unpadded painted element's REAL
      // close. Keep the safety/correction margin on that clone's outside;
      // an internal wrap in the same source run has no marker and retains
      // the ordinary per-line segment margin.
      if (endBox?.type === ItemType.Box && endBox.paintedEnd === true) {
        last.marginEndOwner = scan.runs[endBox.run]?.boxEndProtrusionOwner;
      }
    }

    // Decide the joint that separates this line from the next.
    const brk = para.items[line.end];
    pendingJointBesideFloat = lineOffset + lineIndex < (scan.floatIntrusion?.lines ?? 0);
    pendingJointVoid = false;
    if (line.hyphenated) pendingJoint = "hyphen";
    else if (brk !== undefined && brk.type === ItemType.Glue) pendingJoint = "space";
    else if (
      brk !== undefined &&
      brk.type === ItemType.Penalty &&
      brk.width === 0 &&
      !brk.flagged
    ) {
      // Unflagged zero-width penalties come in several kinds, told apart by
      // their discriminators. Hand-built zero-width penalties sit BEFORE a
      // glue at a real space: the break consumes that space, which must
      // still appear in the DOM text — a zero-width joint there would
      // silently delete it from copies and find-in-page. CJK inter-character
      // penalties have NO source space: a space joint would inject one into
      // copies (and render a visible gap), so they get the bare zero-width
      // joint. Explicit-hyphen breaks are flagged and keep the zero-width
      // joint below.
      //
      // An atomic object's junction has no source space either, but cannot
      // use that zero-width joint: measured, Firefox ignores it between two
      // objects and runs a formula clean past the measure. It takes a flat
      // space instead, marked as standing for nothing so copies drop it
      // (see RenderSegment.jointVoid).
      if (brk.atomic === true) {
        pendingJoint = "space";
        pendingJointVoid = true;
      } else {
        pendingJoint = brk.cjk === true || brk.fixedSpace === true ? "wbr" : "space";
      }
    } else pendingJoint = "wbr"; // zero-width flagged penalty (dash break)
  }

  // Closing decorations attach to each padded run's LAST segment — known
  // only now that every line is built.
  for (const [runIndex, segIndex] of lastSegForRun) {
    const seg = segments[segIndex];
    const run = scan.runs[runIndex];
    const endEdge = run.endEdge;
    seg.decorPx = (seg.decorPx ?? 0) + (endEdge?.advancePx ?? run.padEndPx);
    seg.decorEndOwner = run.endEdgeOwner ?? run.padEndOwner;
    if (run.generatedEnd !== undefined) seg.generatedWeldEnd = true;
  }

  return segments;
}

//#endregion

//#region dom/patch

/**
 * Turning one paragraph's measured state into rendered line segments.
 *
 * The line measures come first, because a text-indent or a floated
 * `::first-letter` narrows only its own leading lines; then the breaker runs
 * against them, and the result is either written as segments or handed back to
 * the engine as native one-line text. Nothing here reads live geometry — that
 * is what makes a whole batch of paragraphs cost one forced layout instead of
 * one each.
 */

/** A float that leaves less than this beside it has no usable line box. */
const MIN_FLOAT_LINE_WIDTH_PX = 1;

/**
 * One paragraph's chosen breaks, ready to write.
 *
 * @typedef {object} PartsLayout
 * @property {RenderContent[]} rendered
 * @property {number[]} lineWidths
 *   Set width per visual line, including native `<br>`-only lines.
 * @property {string} fingerprint
 *   Identity of this layout, for skipping no-op re-renders.
 * @property {number} visualLineCount
 * @property {Line | null} onlyLine
 *   The sole modeled line, when the whole paragraph produced exactly one
 *   (with its break result); null otherwise.
 * @property {BreakResult | null} onlyResult
 */

/**
 * What the patch pipeline needs from the controller that owns the paragraphs.
 *
 * @typedef {object} PatchHost
 * @property {(p: HTMLElement) => ParaState | undefined} ownedState
 * @property {() => { breakOpts: BreakOptions; buildOpts: BuildOptions; lastLineMinWidth: number; }} layoutOptions
 *   The controller's layout configuration as it stands right now — a call,
 *   not a snapshot, because `applyLayoutOptions()` replaces all three objects
 *   on a live controller and every break after it must use the new ones.
 *
 *   `lastLineMinWidth` is the clamped public value, shared by breaker pricing
 *   and the layout floor so the two cannot disagree.
 * @property {DrainQueues} queues
 *   The drain's queues: a patch drops what it supersedes and queues the
 *   correction its own write is owed.
 */

/** Bind the patch pipeline to one controller. */
function createPatchPass(host) {
  /**
   * The paragraph's per-line measures. A text-indent and a floated
   * ::first-letter each narrow their own leading lines; everything after
   * them takes the full width. Returns null when the float leaves too little
   * room for any line to set beside it — the breaker has no vertical escape,
   * so that paragraph stays native until a resize restores usable space.
   */
  const lineWidthsFor = (state) => {
    const indentPx = firstLineIndentPx(state);
    const intrusion = state.scan.floatIntrusion;
    const varyingLines = Math.max(indentPx !== 0 ? 1 : 0, intrusion?.lines ?? 0);
    if (varyingLines === 0) return state.width;
    const widths = Array.from(
      { length: varyingLines + 1 },
      (_, line) =>
        state.width -
        (line === 0 ? indentPx : 0) -
        (intrusion !== null && line < intrusion.lines ? intrusion.inlineSize : 0),
    );
    if (
      intrusion !== null &&
      widths.slice(0, intrusion.lines).some((width) => width < MIN_FLOAT_LINE_WIDTH_PX)
    ) {
      return null;
    }
    return widths.map((width) => Math.max(0, width));
  };

  /**
   * Break and lay out every hard-break-delimited part of a paragraph against
   * the given measures. With drop-cap line widths this deliberately commits
   * each part's line count before choosing the next part's width slice: it
   * does not backtrack across a `<br>` for a globally prettier allocation
   * inside the overlap.
   */
  const layoutParts = (state, widths, paragraphMinWidth) => {
    const { breakOpts, buildOpts, lastLineMinWidth } = host.layoutOptions();
    const paragraphBreakOpts =
      paragraphMinWidth === lastLineMinWidth
        ? breakOpts
        : { ...breakOpts, lastLineMinWidth: paragraphMinWidth };
    const paragraphBuildOpts =
      paragraphMinWidth === lastLineMinWidth
        ? buildOpts
        : { ...buildOpts, lastLineMinWidth: paragraphMinWidth };
    const widthAt = (line) =>
      typeof widths === "number" ? widths : (widths[Math.min(line, widths.length - 1)] ?? 0);
    const widthsFrom = (line) =>
      typeof widths === "number" ? widths : widths.slice(Math.min(line, widths.length - 1));

    const rendered = [];
    const lineWidths = [];
    const fingerprintParts = [];
    const priorLastLineFit = { sum: 0, count: 0 };
    let visualLineCount = 0;
    let modeledLineCount = 0;
    let onlyLine = null;
    let onlyResult = null;

    for (let partIndex = 0; partIndex < state.parts.length; partIndex++) {
      const part = state.parts[partIndex];
      const partLineOffset = visualLineCount;
      const partWidths = widthsFrom(partLineOffset);
      const isFinal = part.breakAfter === null;
      let lines = [];

      if (part.para.firstBoxAfter[0] !== part.para.items.length) {
        // Only the paragraph's real ending is body color for lastLineFit; a
        // hard-terminated segment's own ending is set naturally.
        const partBuildOpts =
          !isFinal && paragraphBuildOpts.lastLineFit !== 0
            ? { ...paragraphBuildOpts, lastLineFit: 0 }
            : paragraphBuildOpts;
        const result = breakParagraph(part.para, partWidths, paragraphBreakOpts);
        lines = layoutLines(
          part.para,
          result,
          partWidths,
          partBuildOpts,
          isFinal ? priorLastLineFit : undefined,
        );
        rendered.push(
          ...buildRenderSegments(state.scan, state.runsMetrics, part.para, lines, partLineOffset),
        );
        for (const line of lines) lineWidths.push(line.width);
        visualLineCount += lines.length;
        modeledLineCount += lines.length;
        if (modeledLineCount === 1) {
          onlyLine = lines[0] ?? null;
          onlyResult = result;
        } else {
          onlyLine = null;
          onlyResult = null;
        }
        // A hard-terminated segment's ragged/floored last line is not body
        // color. Preserve lastLineFit's paragraph-wide average by carrying
        // only the ordinarily justified lines into the actual final part.
        for (let i = 0; i + 1 < lines.length; i++) {
          priorLastLineFit.sum += lines[i].glueRatio;
          priorLastLineFit.count++;
        }
        fingerprintParts.push(
          `${partIndex}:${result.breakpoints.join(",")}:${result.endingMinWidth ?? ""}:${lines
            .map(
              (line) =>
                `${line.glueRatio.toFixed(4)}:${line.trackRatio.toFixed(4)}:${line.fontStretch}`,
            )
            .join(",")}`,
        );
      } else {
        fingerprintParts.push(`${partIndex}:empty`);
      }

      if (part.breakAfter !== null) {
        // A hard break after no box content still terminates one empty line.
        // The real <br> produces its height; this bookkeeping advances
        // text-indent/float widths and the intrinsic-size placeholder.
        if (lines.length === 0) {
          lineWidths.push(widthAt(visualLineCount));
          visualLineCount++;
        }
        rendered.push({
          kind: "hard-break",
          source: part.breakAfter.source,
          ancestors: part.breakAfter.ancestors,
        });
      }
    }

    return {
      rendered,
      lineWidths,
      fingerprint: fingerprintParts.join("|"),
      visualLineCount,
      onlyLine,
      onlyResult,
    };
  };

  /**
   * A normal one-line paragraph has no short ending to repair and gains
   * nothing from DOM rewriting, so it keeps its native rendering. Rectangular
   * mode is the sole exception, and only when the breaker reached the FULL
   * target rather than one of lastLineMinWidth's degraded fallback rungs: an
   * unreachable line remains native instead of being partially widened.
   */
  const oneLineStaysNative = (layout, paragraphMinWidth) => {
    const { onlyLine, onlyResult } = layout;
    if (onlyLine === null || onlyResult === null) return false;
    const adjusted =
      Math.abs(onlyLine.glueRatio) > 1e-9 ||
      Math.abs(onlyLine.trackRatio) > 1e-9 ||
      Math.abs(onlyLine.fontStretch - 100) > 1e-9;
    const reachedFullWidth =
      paragraphMinWidth === 1 &&
      (onlyResult.endingMinWidth ?? paragraphMinWidth) >= 1 - 1e-9 &&
      onlyLine.overfull !== true &&
      adjusted;
    return !reachedFullWidth;
  };

  const patchOne = (p) => {
    const state = host.ownedState(p);
    if (state === undefined) return { changed: false, pending: null };
    const widths = lineWidthsFor(state);
    if (widths === null) {
      host.queues.drop(p);
      return { changed: restoreManagedOutput(p, state), pending: null };
    }
    // `justify-all` is the CSS-level rectangular mode: it requests that
    // even the final (or only) line fill the measure. The ordinary public
    // default remains 0.33 for multi-line endings only.
    const paragraphMinWidth = state.scan.justifyAll ? 1 : host.layoutOptions().lastLineMinWidth;
    const layout = layoutParts(state, widths, paragraphMinWidth);

    if (
      layout.visualLineCount === 1 &&
      state.scan.hardBreaks.length === 0 &&
      oneLineStaysNative(layout, paragraphMinWidth)
    ) {
      host.queues.drop(p);
      const nativeIndent = nativeHangIndent(state, layout.onlyLine?.leftHang ?? 0);
      // Avoid dismantling and rebuilding byte-identical native output. In
      // particular, restoreManagedOutput clears state.nativeIndent, so calling
      // it before this comparison made every resize tick look like a relayout
      // and emitted four needless style mutations.
      if (!state.enhanced && nativeIndent === state.nativeIndent) {
        return { changed: false, pending: null };
      }
      let changed = restoreManagedOutput(p, state);
      // Native rendering skips the DOM rewrite, not the line-start hang.
      if (applyNativeHang(p, state, nativeIndent)) changed = true;
      return { changed, pending: null };
    }

    if (layout.fingerprint === state.lastPatch) return { changed: false, pending: null };
    state.lastPatch = layout.fingerprint;
    // Promotion out of the native one-line state: its inline hang must go
    // before beginEnhancement writes the enhancement's own declarations,
    // because clearing restores the author's whole style attribute.
    clearNativeHang(p, state);

    if (!state.enhanced) beginEnhancement(p, state);
    // Exact placeholder geometry for content-visibility authors: line boxes
    // are uniform (nowrap segments and native empty <br> lines), so the
    // model height is visual lines × line-height. Skipped paragraphs then
    // occupy exactly their rendered size — find-in-page scroll targets,
    // anchors, and scrollbars stay stable across reveals even in engines
    // whose remembered-size recording is unreliable (WebKit).
    if (state.scan.pinIntrinsicSize && state.scan.lineHeightPx !== null) {
      const height =
        Math.round(layout.visualLineCount * state.scan.lineHeightPx * 1000) / 1000;
      maskAuthorStyle(p, state, "contain-intrinsic-block-size", `auto ${height}px`);
    }
    // This re-patch detaches any previous segment DOM: corrections queued
    // for the old nodes are stale and must never be measured or parked. A
    // queued WIDTH stays — it describes the element, not the old nodes.
    host.queues.pendingCorrections.delete(p);
    host.queues.hiddenCorrections.delete(p);
    // Per-line target widths: an indented first line has its own measure,
    // and the wrap-guarantee corrections must compare against it.
    const elementFloat =
      state.scan.floatIntrusion?.kind === "element" ? state.scan.floatIntrusion : undefined;
    const pending = writeParagraph(
      p,
      layout.rendered,
      layout.lineWidths,
      state.width,
      state.scan.floatIntrusion?.lines ?? 0,
      elementFloat,
      state.renderedFloat,
      state.scan.generated,
    );
    state.renderedFloat = pending.renderedFloat;
    return {
      changed: true,
      pending,
    };
  };

  return { lineWidthsFor, layoutParts, oneLineStaysNative, patchOne };
}

//#endregion

//#region options

/**
 * The public option surface, and what it resolves to.
 *
 * Two audiences meet here. Outward, this is the documented API — every knob a
 * caller can turn, with the typographic reasoning behind its default, because
 * a justification setting whose consequence is not explained is a setting
 * nobody can choose between. Inward, `resolveOptions` turns that into the
 * flat, fully-defaulted shape the layout actually runs on, once per
 * controller.
 *
 * Pure by construction: nothing here touches the DOM, so what a controller
 * will do with a given option object can be worked out without a document.
 *
 * The split between the public defaults and the CORE defaults in
 * ./core/types.js is deliberate and shows up repeatedly below. The core is
 * classic TeX; the public API is Bringhurst. `lastLineMinWidth` and
 * `tracking` are both core-off, public-on for that reason.
 */

/**
 * @typedef {object} JustifyOptions
 * @property {(word: string) => readonly string[]} [hyphenate]
 *   Word splitter, e.g. `hyphenateEnUS` from "justif/hyphenate/en-us".
 *   Never called for RTL paragraphs (Arabic joining makes fragment
 *   measurement invalid; Hebrew convention breaks without hyphens).
 * @property {number} [tolerance]
 * @property {number} [pretolerance]
 * @property {number} [hyphenPenalty]
 * @property {number} [exHyphenPenalty]
 * @property {number} [linePenalty]
 * @property {number} [adjDemerits]
 * @property {number} [doubleHyphenDemerits]
 * @property {number} [finalHyphenDemerits]
 * @property {number | "auto"} [emergencyStretch]
 * @property {number} [lastLineMinWidth]
 *   Keep paragraph endings and lines terminated by `<br>` at least this
 *   fraction of the measure wide (0.33 ≈ Bringhurst's "at least a third").
 *   Two mechanisms compose.
 *   The breaker prefers arrangements whose endings reach the threshold
 *   naturally — cost pressure that escalates into hyphenation when
 *   needed, and prices endings by exactly what will render, so it steers
 *   into arrangements the render floor can finish. An ending that still
 *   falls short is then RENDERED with its word spaces widened to the
 *   threshold — within a willingness that scales with the setting:
 *   rectangles (`1`) work the spaces up to TeX's underfull-reporting
 *   standard (≈ 2× natural at the default `spacing`), a gentle `0.33`
 *   floor barely opens them. An ending that would need more keeps fully
 *   natural spacing instead: all or nothing, never stretched AND still
 *   short. The same principle holds for the whole paragraph: a threshold
 *   ending is never bought with a worse-than-tolerance body line, and the
 *   option never renders a shorter ending than it would produce switched
 *   off (the breaker compares and keeps the better solution). The top of
 *   the range can still be non-monotone per paragraph — one may satisfy
 *   `0.5` yet revert to its natural ending at `1`. At `1` every paragraph
 *   that can afford it sets as a perfect rectangle, including a one-line
 *   paragraph. Values below `1` apply only to multi-line paragraphs: a
 *   naturally one-line element stays in native layout because it has no
 *   short ending to repair. Defaults to `0.33` (Bringhurst); pass `0` to
 *   disable.
 * @property {boolean | ProtrusionTable} [protrusion]
 *   Character protrusion model. `true` (the default) measures each font's
 *   glyph-specific optical alignment by rasterizing its glyphs. `false`
 *   disables character protrusion — and only that: `hangingPunctuation` is an
 *   independent setting, so `false` with hanging left on sets ordinary glyphs
 *   exactly flush while the eligible marks still hang.
 *
 *   An object selects the fixed table-backed model and supplies
 *   per-character overrides, in thousandths of the character's own advance.
 *   Overrides are merged over the generic Latin table and any matching
 *   hand-tuned per-font table. Values cap at 1000 — a whole advance is as far
 *   out as a glyph goes — while negatives are honoured and pull it inward. A
 *   value here sets how far a character protrudes and never makes it hang;
 *   membership is `hangingPunctuation`'s to decide.
 *
 *   Built-in tables (the generic Latin list plus microtype's per-font configs)
 *   remain as the FALLBACK, used per font wherever the measurement cannot run
 *   — a canvas that will not rasterize or read back, or one the browser will
 *   not shape a run's font-variant in — and for the characters the raster pass
 *   has no candidate for, such as the Arabic and Hebrew stops. They are not
 *   separately selected when `true`; passing an object (including `{}`)
 *   bypasses measurement and uses them directly.
 * @property {true | HangingPunctuationMode | HangingPunctuationOptions} [hangingPunctuation]
 *   Full-hanging policy, independent of `protrusion`. `"line-end-only"` (the
 *   default) fully hangs eligible punctuation at line ends while line starts
 *   retain optical alignment. `"first-line-and-line-ends"` adds the CSS `first`
 *   model on top of that: the paragraph's opening quote hangs fully and later
 *   line starts set those marks flush. `"all-line-edges"` fully hangs at every
 *   line edge; `"none"` applies only the selected protrusion model.
 *
 *   Hanging is composed as a protrusion overlay, but the two settings switch
 *   separately: with `protrusion: false` the overlay composes over an empty
 *   base, and with `"none"` the protrusion model applies alone.
 *
 *   An object additionally chooses WHICH characters are marginal — see
 *   `HangingPunctuationOptions`.
 *
 *   Compatibility: `true` selects the default; `false` selects `"none"`;
 *   `"first-line"` aliases `"first-line-and-line-ends"`; and `"all-lines"`
 *   aliases `"all-line-edges"`.
 * @property {Partial<ExpansionOptions> | false} [expansion]
 *   Glyph expansion limits via the wdth axis; false disables. Fields left out
 *   take their default, like `spacing` and `tracking`.
 * @property {Partial<{ stretch: number; shrink: number; pull: number; boundaryShrink: number; }>} [spacing]
 *   Inter-word glue flexibility as fractions of the space width. `pull`
 *   (0–1, default 0.7) is the downward pressure on secondary-font spaces
 *   wider than the paragraph base font's: 0 keeps each font's natural
 *   space, 1 converges them fully to the base (risks dissolving word
 *   boundaries in loose-fitting fonts like monospace). `boundaryShrink`
 *   (0–1, default 0) multiplies the shrink of spaces at font-FAMILY
 *   boundaries: chips and pills (inline code, <kbd>) live there, their
 *   insets occupy part of the adjacent gap, and native CSS justification
 *   never shrinks a space — so by default those gaps stretch but hold
 *   their natural width. 1 restores TeX semantics.
 * @property {boolean | Partial<TrackingOptions>} [tracking]
 *   Letterfit tracking: lets inter-character space open or close each
 *   line's set width, participating in break decisions like expansion.
 *   `true` (the DEFAULT) allows ±3% — Bringhurst's tolerance for
 *   letterspacing variation in justified text (The Elements of Typographic
 *   Style); `false` disables. Word space and glyph expansion remain the
 *   primary flexes (tracking saturates at its budget), and the last line
 *   always keeps its natural letterfit. Beyond TeX: microtype's
 *   letterspacing is static styling, never a per-line justification
 *   variable. Always off for RTL paragraphs (letterspacing cursive Arabic
 *   is typographically wrong and renders inconsistently across engines).
 * @property {number} [lastLineFit]
 *   Last-line color matching (eTeX's \lastlinefit): the paragraph ending's
 *   spaces are set at this fraction (0–1) of the paragraph's average
 *   looseness, instead of always natural width — a connoisseur's
 *   refinement mainstream DTP tools only approximate with a static
 *   "desired spacing" value. Lines terminated by `<br>` contribute their
 *   justified body lines to the average but do not receive last-line fitting
 *   themselves. 0 (default) = off.
 * @property {boolean} [cleanClipboard]
 *   Clean library-introduced characters out of copied text (default true).
 *   Wrap determinism renders mid-line run-boundary spaces as NBSP and rare
 *   dash junctions carry a U+2060 word joiner — plumbing that shouldn't
 *   survive into the clipboard. Word joiners are always removed; NBSPs are
 *   normalized back to spaces only when the selection's paragraphs
 *   contained no author NBSPs (author intent like `Fig.&nbsp;7` wins over
 *   cleanup). `false` restores raw copies.
 * @property {boolean} [observeResize]
 *   Re-layout managed paragraphs when their content width changes
 *   (default true). With `false`, width changes after enhancement are
 *   not tracked — including ones caused by OTHER elements' late-loading
 *   fonts resizing a shared shrink-to-fit container; call `refresh()`
 *   after such changes.
 * @property {(paragraph: HTMLElement) => void} [onRelayout]
 *   Called after a paragraph's rendered layout changes — initial
 *   enhancement, resize re-layout, promotion from a native one-line state,
 *   restoration when it fits on one line again, refresh, and re-measures
 *   triggered by fonts finishing to load. Use it to keep overlays or
 *   annotations positioned over the text in sync. NOT fired for the deferred
 *   wrap-guarantee corrections: those reconcile sub-pixel painted-edge drift
 *   with small spacing changes but do not alter chosen breaks or paragraph
 *   structure.
 * @property {(paragraph: HTMLElement, reason: string) => void} [onSkip]
 *   Called once per paragraph that justif declines to manage, with a short
 *   human-readable reason ("inline <kbd> has a horizontal margin",
 *   "font-variation-settings on a run", "threw while rendering: …").
 *   Declines are otherwise silent by design — the paragraph keeps its
 *   native CSS rendering — which makes "skipped" indistinguishable from
 *   "broken" while integrating; this is the diagnosis channel.
 */

/**
 * Hanging punctuation as its two independent parts: which characters are
 * marginal, and where that classification applies.
 *
 * Membership carries no depth. A character is either outside the measure or
 * it is not — how far a mark sits from the margin when it is NOT hung is the
 * `protrusion` model's business, and writing a depth here would merge two
 * features that answer different questions.
 *
 * @typedef {object} HangingPunctuationOptions
 * @property {HangingPunctuationMode} [edges]
 *   Which line edges the classification applies to, and on which lines.
 *   Defaults to the same policy the string form selects.
 * @property {object} [characters]
 *   Which characters are marginal. Each side REPLACES the built-in set for
 *   that side; a side left out keeps its default, so naming one edge never
 *   silently empties the other. Compose from the exported `hangingCharacters`
 *   to extend rather than replace:
 *
 *   ```js
 *   characters: { start: hangingCharacters.start + "([{" }   // + CSS brackets
 *   characters: { end: "" }                                  // starts only
 *   ```
 *
 *   Replacing `end` wholesale drops the CJK stops that make burasage work, so
 *   mixed Japanese and Latin text wants `hangingCharacters.end + "…"` rather
 *   than a bare list. Nothing is validated: a letter here will hang.
 * @property {string} [characters.start]
 * @property {string} [characters.end]
 */

/**
 * The layout settings a live reconfiguration can replace. Everything else a
 * controller was built with — the hyphenator, callbacks, breaker penalties,
 * clipboard cleanup, resize observation — is fixed for its lifetime.
 *
 * @typedef {Pick<JustifyOptions, "hangingPunctuation" | "protrusion" | "expansion" | "tracking" | "spacing" | "lastLineMinWidth" | "lastLineFit">
 * } LayoutOptions
 */

/** Runtime counterpart of `LayoutOptions`, for stripping those keys. */
const LAYOUT_OPTION_KEYS = [
  "hangingPunctuation",
  "protrusion",
  "expansion",
  "tracking",
  "spacing",
  "lastLineMinWidth",
  "lastLineFit",
];
const DEFAULT_EXPANSION = { max: 0.02, shrink: 0.02, step: 0.005, method: "font" };
const DEFAULT_SPACING = { stretch: 0.5, shrink: 1 / 3, pull: 0.7, boundaryShrink: 0 };
/** Bringhurst's tolerance: letterspacing in justified text may vary ±3%. */
const DEFAULT_TRACKING = { max: 0.03, shrink: 0.03 };
/** Bringhurst's "at least a third", as the decimal the public API takes. The
 * CORE default stays 0 (classic TeX), like tracking's core-off/public-on split. */
const DEFAULT_LAST_LINE_MIN_WIDTH = 0.33;
const DEFAULT_LAST_LINE_FIT = 0;
const DEFAULT_HANGING_PUNCTUATION = "line-end-only";

/**
 * What each `LayoutOptions` field resolves to when omitted. Exported so callers
 * can tell "the author asked for the default" apart from "the author asked for
 * something that happens to equal it" — the drop-in needs exactly that to avoid
 * splitting paragraphs into separate controllers over identical settings — and
 * so configuration UI has one source for its initial values.
 *
 * Declared after the constants it reads: a `const` is not initialized until its
 * own statement runs, so hoisting this above them would throw at module load.
 */
const layoutDefaults = Object.freeze({
  hangingPunctuation: DEFAULT_HANGING_PUNCTUATION,
  protrusion: true,
  expansion: DEFAULT_EXPANSION,
  tracking: DEFAULT_TRACKING,
  spacing: DEFAULT_SPACING,
  lastLineMinWidth: DEFAULT_LAST_LINE_MIN_WIDTH,
  lastLineFit: DEFAULT_LAST_LINE_FIT,
});
/** Defaults overlaid with the defined subset of same-named option keys. */
function withOverrides(defaults, overrides) {
  const merged = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const value = overrides[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

/**
 * Everything the option object decides before any paragraph is touched.
 * Pure: computed once per controller, then shared by every phase.
 *
 * @typedef {object} ResolvedOptions
 * @property {BreakOptions} breakOpts
 * @property {BuildOptions} buildOpts
 * @property {number} lastLineMinWidth
 *   The clamped public value, feeding breaker pricing AND the layout floor
 *   — the two must see the same number.
 * @property {ExpansionOptions | false} expansion
 * @property {Required<NonNullable<JustifyOptions["spacing"]>>} spacing
 * @property {ProtrusionSettings} protrusionCtx
 *   Per-run protrusion resolution context for `buildRunMetrics`.
 * @property {((word: string) => readonly string[]) | undefined} hyphenate
 *   Memoized word splitter, or undefined when hyphenation is off.
 */

function resolveOptions(options) {
  const breakOpts = withOverrides(defaultBreakOptions, options);
  // The public default is Bringhurst's third (the CORE default stays 0 =
  // classic TeX, like tracking's core-off/public-on split).
  const lastLineMinWidth = Math.max(
    0,
    Math.min(1, options.lastLineMinWidth ?? DEFAULT_LAST_LINE_MIN_WIDTH),
  );
  breakOpts.lastLineMinWidth = lastLineMinWidth;
  /** User's explicit per-char overrides, kept separate so they also win
   * over any per-font config matched in buildRunMetrics. */
  // Copied, not aliased: every other option is snapshotted at justify() time,
  // and the per-family composition is now memoized, so a caller mutating its
  // own table afterwards would otherwise see a partial, inconsistent effect.
  const protrusionUser =
    typeof options.protrusion === "object"
      ? Object.fromEntries(
          Object.entries(options.protrusion).map(([character, codes]) => [
            character,
            { ...codes },
          ]),
        )
      : null;
  const requestedHang = options.hangingPunctuation;
  const isHangObject = typeof requestedHang === "object" && requestedHang !== null;
  const hangObject = isHangObject ? requestedHang : null;
  const requestedEdges = isHangObject ? requestedHang.edges : requestedHang;
  const hangMode =
    requestedEdges === undefined || requestedEdges === true
      ? DEFAULT_HANGING_PUNCTUATION
      : normalizeHangingPunctuation(requestedEdges);
  /** Each side REPLACES the built-in set; a side left out keeps its default,
   * so naming one edge never silently empties the other. */
  const hangChars =
    hangObject?.characters === undefined
      ? hangingCharacters
      : {
          start: hangObject.characters.start ?? hangingCharacters.start,
          end: hangObject.characters.end ?? hangingCharacters.end,
        };
  // The protrusion MODEL and full hanging are independent settings, even
  // though hanging is implemented as a protrusion overlay: `protrusion: false`
  // removes the model's base table, and the hang overlay then composes over an
  // empty one. That state — ordinary glyphs exactly flush, eligible marks
  // hanging — is a real typographic choice, and the only way to reject a
  // font's measured optical alignment without also losing hanging quotes.
  const protrusionModel = options.protrusion !== false;
  // `hangMode` is already normalized: the `false` spelling became "none" above.
  const hanging = hangMode !== "none";
  const measuredProtrusion =
    options.protrusion === undefined || options.protrusion === true;
  const composed =
    !protrusionModel && !hanging
      ? null
      : composeProtrusion(
          protrusionModel ? latinProtrusion : {},
          protrusionUser,
          hangMode,
          hangChars,
        );
  const protrusion = composed === null ? false : composed.rest;
  const protrusionFirst =
    composed !== null && composed.first !== composed.rest ? composed.first : undefined;
  /** The model without the hang overlay: what a glyph left at the line's start
   * by a fully hung mark is worth. */
  const protrusionCredit = composed === null ? undefined : composed.credit;
  const expansion =
    options.expansion === false
      ? false
      : withOverrides(DEFAULT_EXPANSION, options.expansion ?? {});
  // withOverrides, never a spread: object spread copies an explicitly present
  // `boundaryShrink: undefined` — the shape a wrapper building options from
  // its own optional config emits — over the default, and a family-boundary
  // glue shrink of `NaN` then silently changes chosen breaks.
  const spacing = withOverrides(DEFAULT_SPACING, options.spacing ?? {});
  const tracking =
    options.tracking === false
      ? false
      : options.tracking === true || options.tracking === undefined
        ? DEFAULT_TRACKING
        : withOverrides(DEFAULT_TRACKING, options.tracking);

  let hyphenate = options.hyphenate;
  if (hyphenate !== undefined) {
    const inner = hyphenate;
    const cache = new Map();
    hyphenate = (word) => {
      let pieces = cache.get(word);
      if (pieces === undefined) {
        pieces = inner(word);
        cache.set(word, pieces);
      }
      return pieces;
    };
  }

  return {
    breakOpts,
    // NOTE: JustifyOptions.protrusion/tracking are wider than BuildOptions',
    // so withOverrides(defaultBuildOptions, options) does NOT typecheck —
    // keep these explicit.
    buildOpts: {
      ...defaultBuildOptions,
      hyphenate,
      lastLineFit: Math.max(0, Math.min(1, options.lastLineFit ?? DEFAULT_LAST_LINE_FIT)),
      lastLineMinWidth,
      hyphenPenalty: options.hyphenPenalty ?? defaultBuildOptions.hyphenPenalty,
      exHyphenPenalty: options.exHyphenPenalty ?? defaultBuildOptions.exHyphenPenalty,
      protrusion,
      protrusionFirst,
      protrusionCredit,
      expansion,
      tracking,
      boundaryShrink: spacing.boundaryShrink,
    },
    lastLineMinWidth,
    expansion,
    spacing,
    protrusionCtx: {
      enabled: composed !== null,
      model: protrusionModel,
      measured: measuredProtrusion,
      user: protrusionUser,
      hang: hangMode,
      characters: hangChars,
    },
    hyphenate,
  };
}

//#endregion

//#region index

/**
 * justif — text justification for perfectionists.
 *
 * `justify(document.querySelectorAll("p"))` re-lays-out existing paragraphs
 * with Knuth-Plass optimal line breaking, character protrusion (optical
 * margin alignment, per-font via measured glyph geometry), font expansion
 * on variable fonts with a wdth axis, and optional letterfit tracking
 * (Bringhurst's ±3%). Resize re-runs arithmetic only; `destroy()` restores
 * the original DOM.
 */

/**
 * @typedef {object} JustifyController
 * @property {Promise<void>} ready
 *   Resolves once the content's font faces have settled (loaded or
 *   failed) and the layout converged on them. The text is enhanced
 *   earlier than this — justify() commits synchronously against
 *   whatever fonts are rendering at call time, so a still-loading
 *   webfont shows its fallback justified until the faces settle.
 * @property {() => void} refresh
 *   Re-measure with the currently loaded font files and re-layout (also runs
 *   automatically when webfonts finish loading). The original scan is reused, so
 *   CSS changes need `rescan()` and content changes a fresh controller.
 * @property {(targets?: Iterable<Element>) => readonly HTMLElement[]} rescan
 *   Re-read author CSS and re-enhance wherever it now reads differently: what to
 *   call after changing the styling of managed paragraphs — `hyphens`, the font,
 *   `letter-spacing`, `white-space`, `line-height`, `text-indent` — from a
 *   stylesheet, a class, a theme toggle, or the devtools inspector.
 *
 *   Returns the paragraphs it re-read. Ones whose styling is unchanged are left
 *   strictly alone, so calling this on every suspicion is cheap: the check is one
 *   computed-style read each. Paragraphs previously DECLINED are retried on the
 *   same terms, since a style change is exactly what can make one eligible.
 *
 *   `targets` narrows the work to some of this controller's paragraphs; omitted,
 *   it considers all of them. Paragraphs released by `unjustify()` stay released.
 *
 *   A re-read paragraph is restored to its author DOM and enhanced again, so —
 *   unlike `refresh()` — a selection or caret inside one does not survive. Text
 *   `content` changes are still out of scope: what gets re-read is the CSS.
 * @property {(config: LayoutOptions) => void} applyLayoutOptions
 *   Replace this controller's layout settings and re-lay out its paragraphs,
 *   reusing the existing scan. Cheaper than `destroy()` + `justify()`, and it
 *   keeps observers, clipboard registration, and paragraph identity.
 *
 *   `config` is COMPLETE, not a patch: a field left out takes the library
 *   default, which is how a caller restores one. Anything outside
 *   `LayoutOptions` is untouched — notably `hyphenate` (with its memoized
 *   cache), `onSkip`, and `onRelayout`. `cleanClipboard` and `observeResize`
 *   are deliberately not reconfigurable: the first registers a shared copy
 *   handler once, and the second attaches observers once, so changing either
 *   needs a fresh controller.
 * @property {() => void} destroy
 *   Restore the original DOM and disconnect observers.
 * @property {readonly HTMLElement[]} paragraphs
 * @property {readonly HTMLElement[]} managed
 *   The subset of `paragraphs` this controller still manages. Absent are ones
 *   it declined, ones released by `destroy()` or `unjustify()`, and ones whose
 *   enhancement was removed from the DOM from outside.
 *
 *   Paragraphs sitting in native one-line layout ARE managed: they carry no
 *   `data-justif` attribute, but the controller still holds their measurements
 *   and watches for a measure narrow enough to make line breaking useful. Test
 *   this rather than the attribute to ask "is this enhancement still live?".
 *
 *   The attribute answers the OTHER question, "is justif's rendering on the
 *   page right now?": every enhancement sets `data-justif` and every restore
 *   removes it, so a managed paragraph without the attribute is one the
 *   controller is watching but currently renders natively — a paragraph
 *   short enough for one line, or one whose leading float leaves no room to
 *   set beside it. Both signals are supported; they are two questions.
 */

// Paragraph state and author-style masking: ./dom/paragraph-state.js.

function noopController() {
  return {
    ready: Promise.resolve(),
    refresh() {},
    rescan: () => [],
    applyLayoutOptions() {},
    destroy() {},
    paragraphs: [],
    managed: [],
  };
}

function justify(targets, options = {}) {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return noopController();
  }

  const paragraphs = [];
  for (const el of targets instanceof Element ? [targets] : targets) {
    if (el instanceof HTMLElement) paragraphs.push(el);
  }

  const owner = Symbol("justif-controller");
  /** Every decision this controller has made about each paragraph, shared with
   * the re-read pass in ./dom/reread.js that compares against them. */
  const record = createAdoptionRecord();
  const { bailed, carriedStyleAttr, decidedStyleKey, floatDecisions, scanned } = record;
  /** Membership, for the `rescan(targets)` filter: the drop-in hands every
   * controller the same set of changed paragraphs, so this is asked once per
   * target per controller and a linear scan of `paragraphs` showed up as real
   * time on long pages. */
  const owned = new Set(paragraphs);
  let destroyed = false;

  const initialResolution = resolveOptions(options);
  /** Fixed for this controller's lifetime: `hyphenate` is outside the
   * reconfigurable subset, and its memoized cache must survive one. */
  const { hyphenate } = initialResolution;
  // Reassignable: applyLayoutOptions() re-resolves these in place, and every
  // reader takes them at use time.
  let { breakOpts, buildOpts, lastLineMinWidth, expansion, spacing, protrusionCtx } =
    initialResolution;
  /**
   * The options a reconfiguration must preserve — callbacks, the hyphenator,
   * breaker penalties. The layout keys are stripped so that a field omitted
   * from applyLayoutOptions() resolves to the LIBRARY default instead of to
   * whatever this controller happened to be constructed with.
   */
  const fixedOptions = { ...options };
  for (const key of LAYOUT_OPTION_KEYS) delete fixedOptions[key];

  /** Phase 1: normalized computed-style and DOM reads; no font measurement. */
  const pendingSkips = [];
  const scanParagraph = (p, batch) => {
    if (states.get(p)?.enhanced) return true; // idempotent (possibly foreign)
    if (bailed.has(p)) return false;
    if (scanned.has(p)) return true;
    // Fail-safe: this library's contract is "enhance or leave native" —
    // an unexpected exception on one paragraph (a bug, hostile content)
    // must downgrade THAT paragraph to native rendering, never abort the
    // controller or poison its siblings.
    let scan;
    try {
      scan = readParagraph(p, batch);
      if (typeof scan !== "string") {
        if (scan.floatIntrusion?.kind === "element") floatDecisions.add(p);
        const bad = scan.specs.find((sp) => !supportsSpec(sp));
        if (bad !== undefined) {
          scan =
            bad.stretch !== "100%" && bad.stretch !== "normal"
              ? `author font-stretch: ${bad.stretch} on a run`
              : "font-variation-settings on a run";
        }
      }
    } catch (error) {
      scan = `threw while scanning: ${describeError(error)}`;
    }
    // Recorded either way, and here rather than after the enhancement lands:
    // this is the last moment the paragraph is in its author styling, which is
    // exactly what the key has to describe.
    decidedStyleKey.set(p, styleKeyNow(p));
    if (typeof scan === "string") {
      if (/float|shape-outside/i.test(scan)) floatDecisions.add(p);
      bailed.add(p);
      // The batch's temporary autosizing declarations are still present;
      // notify user code only after the finally block has restored them.
      pendingSkips.push({ p, reason: scan });
      return false;
    }
    scanned.set(p, scan);
    return true;
  };

  /**
   * patchOne with the per-paragraph fail-safe: an unexpected throw while
   * breaking/laying out/writing restores the paragraph's original DOM and
   * bails it to native rendering — never a half-patched paragraph, a dead
   * resize loop, or a poisoned controller. (writeParagraph builds its
   * fragment off-DOM and installs it atomically, so a throw cannot leave
   * partial segments behind; restore() covers the already-enhanced case.)
   */
  const safePatch = (p) => {
    try {
      const outcome = patchOne(p);
      floats.rebind(p, ownedState(p));
      return outcome;
    } catch (error) {
      const outcome = {
        changed: bailToNative(p, `threw while rendering: ${describeError(error)}`),
        pending: null,
      };
      floats.rebind(p, ownedState(p));
      return outcome;
    }
  };

  /** Isolated like emitRelayout: a throwing onSkip must never disturb the
   * fail-safe path that is busy leaving a paragraph native. */
  const emitSkip = (p, reason) => {
    try {
      options.onSkip?.(p, reason);
    } catch (err) {
      console.error("justif: onSkip callback threw", err);
    }
  };

  /** User callbacks are isolated like observer callbacks: one throwing
   * onRelayout must not abort the batch or kill a drain slice. */
  const emitRelayout = (p) => {
    try {
      options.onRelayout?.(p);
    } catch (err) {
      console.error("justif: onRelayout callback threw", err);
    }
  };

  /** Owned live state for `p` — undefined when another controller took it
   * over, or none manages it at all. */
  const ownedState = (p) => {
    const state = states.get(p);
    return state !== undefined && state.owner === owner ? state : undefined;
  };

  /** Everything queued for a later frame, plus the passive viewport state.
   * Created here because all three of the passes below share it: the patch
   * pipeline queues a correction, the correction pass parks one, and the
   * drain works through both. */
  const queues = createDrainQueues();

  /** Leave `p` in its author DOM for good and tell user code why. Returns
   * whether its rendering changed (a relayout notification is then due). */
  const bailToNative = (p, reason) => {
    const changed = states.get(p)?.enhanced === true;
    restore(p);
    bailed.add(p);
    emitSkip(p, reason);
    return changed;
  };

  /**
   * Measurement + patch + flush for scanned paragraphs — fully synchronous,
   * no awaits, so a caller who runs it inside one task (e.g. a
   * render-blocking script, or the same task that reveals a font) gets the
   * enhanced text and everything it depends on painted in a single frame.
   * Measurement targets whatever fonts are RENDERING right now: a face
   * that is still loading is measured as its fallback — consistently, in
   * canvas and DOM alike — and the layout converges once it settles, via
   * the probe guard in onFontsLoaded.
   */
  const commit = (scannable) => {
    warmDomWidths(domWidthEntriesFor(scannable));
    const batch = [];
    const changed = new Set();
    for (const p of scannable) {
      if (!prepare(p)) continue;
      const outcome = safePatch(p);
      if (outcome.pending !== null) batch.push({ p, pending: outcome.pending });
      if (outcome.changed) changed.add(p);
    }
    flushPatches(batch, changed);
    for (const p of changed) emitRelayout(p);
  };

  /** Font probes for this controller's content; baselines are refreshed at
   * every commit and re-measure. */
  let fontProbes = [];
  /** True once the needed faces settled (loaded or failed) and the layout
   * was reconciled with them — the module-level measure caches then hold
   * settled-font metrics that a future controller may safely reuse. */
  let fontsConverged = false;

  /**
   * `fontsStale` (the default) drops the measurement caches and re-probes
   * baselines — what a font change needs, because every cached advance may now
   * describe the wrong letterforms.
   *
   * A configuration change passes `false`: glyph advances are unaffected, so
   * re-measuring the document would be pure waste, and nothing else needs
   * invalidating either. Calibration keys already include the expansion limits
   * (`calibrate.ts`), and composed protrusion tables are keyed on the settings
   * object's identity, which a re-resolution replaces.
   */
  const remeasureAll = (floatGeometryFresh = false, fontsStale = true) => {
    if (destroyed) return;
    // Atomic widths are scan inputs too. Refresh them before deriving any
    // items so a font swap or explicit refresh can never be mistaken for
    // correctable prose drift. Read from `paragraphs` rather than from a list
    // of owned ones taken before `refreshIntrusions`, which can disown a
    // paragraph mid-pass.
    for (const p of paragraphs) {
      const state = ownedState(p);
      if (state !== undefined) refreshAtomicWidths(state.scan);
    }
    if (!floatGeometryFresh) floats.refreshIntrusions();
    if (fontsStale) {
      clearMeasureCache();
      clearCalibrationCache();
      // Measured protrusion is derived from rasterized glyphs, so it goes stale
      // for exactly the same reason widths do — a table measured before the
      // webfont arrived describes the fallback's letterforms.
      clearOpticalCache();
      clearComposedProtrusionCache();
      reprobeBaselines(fontProbes);
    }
    // Taken after the float pass above, which can disown a paragraph.
    const mine = paragraphs.filter((p) => ownedState(p) !== undefined);
    // All width reads first, then all patches, then one correction flush —
    // interleaving reads with the DOM writes would force a layout per
    // paragraph.
    const widths = new Map(mine.map((p) => [p, contentWidthOf(p)]));
    warmDomWidths(mine.map((p) => states.get(p)));
    const batch = [];
    const changed = new Set();
    for (const p of mine) {
      const state = states.get(p);
      const width = widths.get(p);
      if (typeof width === "string") {
        queues.drop(p);
        if (bailToNative(p, width)) changed.add(p);
        continue;
      }
      rebuildMetrics(state);
      state.width = width;
      state.lastPatch = "";
      const outcome = safePatch(p);
      if (outcome.pending !== null) batch.push({ p, pending: outcome.pending });
      if (outcome.changed) changed.add(p);
    }
    flushPatches(batch, changed);
    for (const p of changed) emitRelayout(p);
  };

  // Scan → per-run metrics → breaker items lives in ./dom/metrics.js.
  const { domWidthEntriesFor, prepare, rebuildMetrics, warmDomWidths } = createMetricsPass(record, {
    layoutOptions: () => ({ buildOpts, expansion, spacing, protrusionCtx }),
    owner,
    emitSkip: (p, reason) => emitSkip(p, reason),
  });

  // Line measures, breaking and the segment write live in ./dom/patch.js.
  const { lineWidthsFor, layoutParts, patchOne } = createPatchPass({
    ownedState: (p) => ownedState(p),
    layoutOptions: () => ({ breakOpts, buildOpts, lastLineMinWidth }),
    queues,
  });

  // The frame-budgeted resize drain, its queues and the viewport tracking that
  // orders it live in ./dom/drain.js. It is built before the correction pass
  // and takes `flushPatches` as a thunk: the two share the queues above, and
  // resolving the call at call time is what keeps that from being a cycle.
  const drain = createDrain(queues, {
    destroyed: () => destroyed,
    paragraphs,
    ownedState: (p) => ownedState(p),
    safePatch: (p) => safePatch(p),
    emitRelayout: (p) => emitRelayout(p),
    flushPatches: (batch) => flushPatches(batch),
    suspendWidthObservation: (p) => observer?.suspend(p),
  });

  // Float intrusion geometry — its re-reads, the float's own resize
  // observation, and the post-patch verification below — lives in
  // ./dom/floats.js. Built before the correction pass, which asks it to take
  // that second look; `declineRestored` is a thunk for the same reason
  // `flushPatches` is one above.
  const floats = createFloatTracking({
    destroyed: () => destroyed,
    paragraphs,
    ownedState: (p) => ownedState(p),
    bailToNative: (p, reason) => bailToNative(p, reason),
    declineRestored: (p, reason) => {
      states.delete(p);
      floats.rebind(p);
      bailed.add(p);
      emitSkip(p, reason);
      emitRelayout(p);
    },
    emitRelayout: (p) => emitRelayout(p),
    queues,
    restartPendingOrder: () => drain.restartPendingOrder(),
  });

  // Re-reading author styling and re-deciding from it lives in ./dom/reread.js.
  const { reread } = createRereadPass(record, {
    ownedState: (p) => ownedState(p),
    adopt: (targets) => adopt(targets),
    emitRelayout: (p) => emitRelayout(p),
    resyncObservation: (p) => {
      const state = ownedState(p);
      floats.rebind(p, state);
      if (state === undefined) {
        observer?.unobserve(p);
        drain.unobserve(p);
      } else {
        observer?.observe(p);
        drain.observe(p);
      }
    },
    reprobeBaselines: () => reprobeBaselines(fontProbes),
    queues,
  });

  // The correction pass and its width negotiation live in ./dom/corrections.js;
  // `CorrectionHost` there is the whole of what they need from this controller.
  const { flushPatches } = createCorrectionPass({
    ownedState: (p) => ownedState(p),
    bailToNative: (p, reason) => bailToNative(p, reason),
    emitRelayout: (p) => emitRelayout(p),
    safePatch: (p) => safePatch(p),
    rebuildMetrics: (state) => rebuildMetrics(state),
    seedNearViewport: (batch) => drain.seedNearViewport(batch),
    restartPendingOrder: () => drain.restartPendingOrder(),
    verifyElementFloats: (batch) => floats.verifyElementFloats(batch),
    queues,
    tracksViewport: drain.tracksViewport,
    viewportReady: () => drain.viewportReady(),
  });

  /** This controller's contribution to the shared copy handler. */
  const leaveClipboardCleanup =
    options.cleanClipboard === false
      ? null
      : joinClipboardCleanup({
          *enhanced() {
            for (const p of paragraphs) {
              const state = ownedState(p);
              if (state !== undefined && state.enhanced) yield [p, state.scan];
            }
          },
        });

  let observer = null;
  /** Late font loads only matter if they change what canvas measures: a
   * loadingdone fired moments after a commit that already measured those
   * faces (the async path's own loads, a page-driven re-justify) would
   * otherwise rewrite every paragraph for nothing. Probe advances are the
   * arbiter — the same net that catches engines whose check() reports a
   * still-loading face as available (WebKit with a loaded fallback in the
   * font string; it also fires no loadingdone for CSS-initiated loads). */
  /**
   * A face that starts loading AFTER the initial convergence. WebKit fires
   * `loading` for it but never `loadingdone` — verified for FontFace-API
   * loads in all three engines — so on that path the listener above is the
   * only notice a controller would ever get, and a font arriving late would
   * be rendered with the fallback's widths indefinitely. `fonts.ready` is
   * the portable signal for "this batch settled": it is replaced by a fresh
   * pending promise each time loading restarts, and resolves in every engine
   * once the new face is measurable. Re-entry is harmless because
   * `probesChanged()` still arbitrates, so the engines that DO fire
   * loadingdone simply find nothing left to do.
   */
  const onFontsLoading = () => {
    document.fonts.ready.then(
      () => {
        if (!destroyed) onFontsLoaded();
      },
      () => {},
    );
  };

  const onFontsLoaded = () => {
    const metricsChanged = probesChanged(fontProbes);
    let atomicChanged = false;
    for (const p of paragraphs) {
      const state = ownedState(p);
      if (state !== undefined && refreshAtomicWidths(state.scan)) atomicChanged = true;
    }
    const floatChanged = metricsChanged
      ? floats.refreshNativeIntrusions()
      : floats.refreshIntrusions();
    if (metricsChanged || atomicChanged || floatChanged) remeasureAll(true);
  };

  const attachObservers = () => {
    // Viewport tracking is independent of resize observation: the initial
    // flush seeds nearViewport itself, but only for what is on screen THEN —
    // every paragraph below the fold still parks, on any page. So both
    // viewport observers must run even with observeResize: false, or those
    // parked corrections would never fire at all.
    for (const p of paragraphs) {
      if (ownedState(p) !== undefined) drain.observe(p);
    }
    if (options.observeResize !== false) {
      floats.attachObserver();
      observer = createWidthObserver(drain.onWidths);
      for (const p of paragraphs) {
        const state = ownedState(p);
        if (state !== undefined) {
          observer.observe(p);
          floats.rebind(p, state);
        }
      }
    }
    document.fonts.addEventListener("loadingdone", onFontsLoaded);
    document.fonts.addEventListener("loading", onFontsLoading);
  };

  // The initial enhancement commits SYNCHRONOUSLY inside this justify()
  // call, whatever the font situation: canvas measures the fonts that are
  // RENDERING right now, so while webfonts are still loading the reader
  // gets the FALLBACK rendering fully justified — every visible state is
  // a justified one. Run from a render-blocking script, this puts
  // justified text in the first frame the page ever paints. When the real
  // faces settle, onFontsLoaded's probe guard re-measures only if their
  // metrics actually differ, and that convergence rides the same repaint
  // as the font swap. (Awaiting document.fonts.ready instead would forfeit
  // all of this — it can only resolve after the layout work that triggers
  // font loads, i.e. after the browser has painted native text. And
  // document.fonts.check() is no arbiter either: WebKit answers true for
  // a still-loading face whenever the font string carries an available
  // fallback family. Probe advances are the only ground truth used here.)
  /**
   * Read `targets` and enhance whatever of them can be: the whole adoption
   * sequence, shared by this first pass and by every later `rescan()`.
   */
  const adopt = (targets) => {
    const restoreScanStyles = suppressAutosizingForScan(targets);
    let scannable;
    const scanBatch = beginScanBatch(targets.length);
    try {
      scannable = targets.filter((p) => scanParagraph(p, scanBatch));
    } finally {
      // Ends here, not at controller teardown: the batch's conclusions about
      // author CSS are only sound while no page script has run.
      endScanBatch(scanBatch);
      restoreScanStyles();
    }
    // Drained, so a later pass reports only what it declined itself.
    for (const { p, reason } of pendingSkips.splice(0)) emitSkip(p, reason);
    commit(scannable);
    // Probes cover every paragraph this controller holds, not just the ones this
    // pass read: a rescan of ONE paragraph must not discard the faces the others
    // are still waiting to converge on, or a webfont landing afterwards would
    // leave them on their fallback line breaks forever. Collected after the
    // commit, which is where each state's scan becomes reachable.
    fontProbes = collectFontProbes(
      paragraphs.flatMap((p) => ownedState(p)?.scan ?? []),
      hyphenate !== undefined,
    );
  };

  let ready;
  try {
    adopt(paragraphs);
    reprobeBaselines(fontProbes);
    attachObservers();
    // `ready` keeps its contract — it resolves only once the needed faces
    // settled (loaded or failed) and the layout converged on them. The
    // load() calls also TRIGGER fetches for gated faces nothing has
    // rendered yet, and cover engines that never fire loadingdone for
    // CSS-initiated loads (WebKit). A face that fails to load settles
    // too: probes then match the fallback the commit measured, no work.
    if (fontProbes.length === 0) {
      fontsConverged = true;
      ready = Promise.resolve();
    } else {
      ready = Promise.all(
        fontProbes.map((f) => document.fonts.load(f.font, f.sample + f.kernSample).catch(() => {})),
      ).then(() => {
        fontsConverged = true;
        if (!destroyed) onFontsLoaded();
      });
    }
  } catch (error) {
    // Unexpected controller-level failures surface through `ready`,
    // never as a synchronous justify() throw.
    ready = Promise.reject(error instanceof Error ? error : new Error(describeError(error)));
  }
  // Fire-and-forget callers must not trigger unhandled-rejection noise;
  // callers who await `ready` still observe failures.
  ready.catch(() => {});

  return {
    ready,
    paragraphs,
    get managed() {
      return paragraphs.filter((p) => {
        const state = ownedState(p);
        if (state === undefined) return false;
        // Our record says enhanced but the DOM disagrees: something outside
        // restored this paragraph, so the enhancement is no longer live. A
        // native one-line paragraph legitimately has no attribute.
        return !state.enhanced || p.hasAttribute("data-justif");
      });
    },
    refresh() {
      floats.refreshNativeIntrusions();
      remeasureAll(true);
    },
    rescan(targets) {
      if (destroyed) return [];
      const candidates =
        targets === undefined
          ? paragraphs
          : [...targets].filter(
              (el) => el instanceof HTMLElement && owned.has(el),
            );
      // Whose answer could actually change. A paragraph this controller has
      // released — unjustify(), a teardown from outside — is neither managed nor
      // declined, and stays released: that was a decision, not a state.
      const considered = candidates.filter(
        (p) => ownedState(p) !== undefined || bailed.has(p),
      );
      return reread(considered);
    },
    applyLayoutOptions(config) {
      if (destroyed) return;
      const resolved = resolveOptions({ ...fixedOptions, ...config });
      // Keep the memoized hyphenator: re-resolving wraps the same function in
      // a fresh, empty cache, which would re-split every word in the document.
      resolved.buildOpts.hyphenate = hyphenate;
      breakOpts = resolved.breakOpts;
      buildOpts = resolved.buildOpts;
      lastLineMinWidth = resolved.lastLineMinWidth;
      expansion = resolved.expansion;
      spacing = resolved.spacing;
      protrusionCtx = resolved.protrusionCtx;
      floats.refreshNativeIntrusions();
      remeasureAll(true, false);
    },
    destroy() {
      destroyed = true;
      // Destroyed before the faces settled: the module-level measure
      // caches hold fallback-font metrics that nothing would ever
      // invalidate now (spec keys carry no font-load state, and this
      // controller's listeners die here) — a later justify() over the
      // same specs would silently reuse them against the loaded face.
      // Sacrifice the caches instead; live controllers merely re-measure
      // on their next layout.
      if (!fontsConverged) {
        clearMeasureCache();
        clearCalibrationCache();
        clearOpticalCache();
        clearComposedProtrusionCache();
      }
      drain.reset();
      leaveClipboardCleanup?.();
      document.fonts.removeEventListener("loadingdone", onFontsLoaded);
      document.fonts.removeEventListener("loading", onFontsLoading);
      drain.disconnect();
      observer?.disconnect();
      observer = null;
      floats.disconnect();
      for (const p of paragraphs) {
        if (ownedState(p) !== undefined) restore(p);
      }
    },
  };
}

/** Restore paragraphs enhanced by any controller to their original DOM. */
function unjustify(targets) {
  for (const el of targets instanceof Element ? [targets] : targets) {
    if (el instanceof HTMLElement) restore(el);
  }
}

function restore(p) {
  const state = states.get(p);
  if (state === undefined) return;
  restoreManagedOutput(p, state);
  states.delete(p);
}

//#endregion

//#region hyphenation/liang

/**
 * Frank Liang's pattern-based hyphenation (as in TeX), data-agnostic.
 * Patterns compile lazily into a trie on first use, so importing a language
 * module costs nothing until a paragraph actually hyphenates.
 */

/**
 * @typedef {object} PatternData
 * @property {string} [patterns]
 *   Space-separated TeX patterns, e.g. ".ach4 .ad4der 4ab. …".
 *   Supply either this or `packed`; `packed` wins if both are present.
 * @property {string} [packed]
 *   The same patterns, sorted and front-coded: tokens are separated by one
 *   space, and each starts with a character giving how many leading
 *   characters the pattern shares with its predecessor (that count added to
 *   `"0"`, capped at 31), followed by the rest of the pattern. Sorting makes
 *   those shared prefixes long, so this form is about a third smaller than
 *   `patterns` once compressed. The bundled language modules use it; it is
 *   otherwise interchangeable, and `tools/gen-hyphenation.mjs` produces it.
 * @property {string} [exceptions]
 *   Space-separated exception words with hyphens at the break points.
 * @property {number} [leftmin]
 *   Minimum letters before the first / after the last break.
 * @property {number} [rightmin]
 */

/**
 * @typedef {object} TrieNode
 * @property {Map<number, TrieNode> | null} children
 *   Keyed by character code rather than a one-character string: the match
 *   loop below probes one transition per (start, length) pair, and a numeric
 *   key avoids materializing (and hashing) a substring on every probe.
 * @property {Uint8Array | null} points
 *   Inter-letter digit values (0-9) for a pattern ending at this node.
 */

/** Character code of the "." word-boundary sentinel. */
const DOT = 46;

function createHyphenator(data) {
  const leftmin = data.leftmin ?? 2;
  const rightmin = data.rightmin ?? 3;
  let root = null;
  let exceptionMap = null;

  function add(pattern) {
    const codes = [];
    const points = [0];
    for (const ch of pattern) {
      if (ch >= "0" && ch <= "9") points[points.length - 1] = ch.charCodeAt(0) - 48;
      else {
        codes.push(ch.codePointAt(0));
        points.push(0);
      }
    }
    let node = root;
    for (const code of codes) {
      node.children ??= new Map();
      let next = node.children.get(code);
      if (next === undefined) {
        next = { children: null, points: null };
        node.children.set(code, next);
      }
      node = next;
    }
    node.points = Uint8Array.from(points);
  }

  function compile() {
    root = { children: new Map(), points: null };
    if (data.packed !== undefined) {
      // Rebuild each pattern from the tail the token carries plus the number
      // of leading characters it reuses from its predecessor. The patterns
      // arrive sorted rather than in their original order, which the trie
      // does not care about: it holds a set, one point vector per pattern.
      let previous = "";
      for (const token of data.packed.split(" ")) {
        if (token.length === 0) continue;
        previous = previous.slice(0, token.charCodeAt(0) - 48) + token.slice(1);
        add(previous);
      }
    } else if (data.patterns !== undefined) {
      for (const pattern of data.patterns.split(/\s+/)) {
        if (pattern.length !== 0) add(pattern);
      }
    }
    exceptionMap = new Map();
    if (data.exceptions !== undefined) {
      for (const exception of data.exceptions.split(/\s+/)) {
        if (exception.length === 0) continue;
        exceptionMap.set(exception.replace(/-/g, ""), exception.split("-"));
      }
    }
  }

  // Gap accumulator, reused across calls instead of allocated fresh per word;
  // only the prefix the current word needs is cleared before each use.
  let points = new Uint8Array(64);

  return function hyphenate(word) {
    if (word.length < leftmin + rightmin) return [word];
    if (root === null) compile();
    const exception = exceptionMap.get(word);
    if (exception !== undefined) return exception.slice();

    // Walk ".word." without materializing the sentinel string: index j
    // addresses the sentinels at j===0 and j===n-1, and word[j-1] between.
    const n = word.length + 2;
    // points[g] is the accumulated digit for the gap before dotted index g.
    if (points.length < n + 1) points = new Uint8Array(2 * (n + 1));
    else points.fill(0, 0, n + 1);
    for (let i = 0; i < n; i++) {
      let node = root;
      for (let j = i; j < n; j++) {
        const code = j === 0 || j === n - 1 ? DOT : word.charCodeAt(j - 1);
        node = node.children?.get(code);
        if (node === undefined) break;
        const pts = node.points;
        if (pts !== null) {
          for (let k = 0; k < pts.length; k++) {
            if (pts[k] > points[i + k]) points[i + k] = pts[k];
          }
        }
      }
    }

    // Break before word[c] when the gap value is odd (gap c+1 in w-space).
    const pieces = [];
    let startC = 0;
    for (let c = leftmin; c <= word.length - rightmin; c++) {
      if (points[c + 1] % 2 === 1) {
        pieces.push(word.slice(startC, c));
        startC = c;
      }
    }
    pieces.push(word.slice(startC));
    return pieces;
  };
}

//#endregion

//#region hyphenation/en-gb

// The site is in British English, so these patterns are inlined, and the
// American ones load from hyphenate/en-us.js like any other language's. A
// paragraph whose patterns load is set twice: without hyphens before first
// paint, and again when they arrive (see startGroup).

/**
 * British English hyphenation patterns, generated from CTAN hyph-utf8
 * (hyph-en-gb.tex, version unknown) by tools/gen-hyphenation.mjs.
 * DO NOT EDIT — regenerate instead.
 *
 * The pattern data below is NOT covered by this package's MIT license;
 * it is redistributed under its original terms, reproduced here:
 *
 * title: Hyphenation patterns for British English
 * copyright: Copyright (C) 1992, 1996, 2005, 2016 Dominik Wujastyk, Graham Toal
 * notice: This file is part of the hyph-utf8 package.
 *     See http://www.hyphenation.org/tex for more information.
 * language:
 *     name: English, British spelling
 *     tag: en-gb
 * authors:
 *   -
 *     name: Dominik Wujastyk
 *     contact: wujastyk (at) gmail.com
 *   -
 *     name: Graham Toal
 * licence:
 *     name: MIT
 *     url: https://opensource.org/licenses/MIT
 *     text: >
 *           Permission is hereby granted, free of charge, to any person
 *           obtaining a copy of this software and associated documentation
 *           files (the “Software”), to deal in the Software without
 *           restriction, including without limitation the rights to use,
 *           copy, modify, merge, publish, distribute, sublicense, and/or
 *           sell copies of the Software, and to permit persons to whom the
 *           Software is furnished to do so, subject to the following
 *           conditions:
 *
 *           The above copyright notice and this permission notice shall be
 *           included in all copies or substantial portions of the Software.
 *
 *           THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
 *           EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
 *           OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 *           NONINFRINGEMENT.  IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 *           HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 *           WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 *           FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
 *           OTHER DEALINGS IN THE SOFTWARE.
 * hyphenmins:
 *     typesetting:
 *         left: 2
 *         right: 3
 * changes:
 *     - Version 1.0  Released 17 April 1992.
 *     - Revision 2.0  1996/09/10 15:04:04  ucgadkw
 *       o  added list of hyphenation exceptions at the end of this file.
 *     - Version 1.0a.  Released 18th October 2005/PT.
 * texlive:
 *     synonyms:
 *         - british
 *         - UKenglish
 *     encoding: ascii
 *     babelname: ukenglish
 *     legacy_patterns: ukhyphen.tex
 *     message: Hyphenation patterns for British English
 *     package: english
 * ==========================================
 * This file has been renamed from ukhyphen.tex to hyph-en-gb.tex in June 2008
 * for consistency with other files with hyphenation patterns in hyph-utf8 package.
 * No other changes made. See http://www.hyphenation.org/tex for more details.
 *
 * Created by Dominik Wujastyk and Graham Toal using Frank Liang's PATGEN 1.0.
 * Like the US patterns, these UK patterns correctly hyphenate about 90% of
 * the words in the input list, and produce no hyphens not in the list
 * (see TeXbook pp. 451--2).
 *
 * These patterns are based on a file of 114925 British-hyphenated words
 * generously made available to Dominik Wujastyk by Oxford University Press.
 * This list of words is copyright to the OUP and may not be redistributed.
 * The hyphenation break points in the words in the abovementioned file is
 * also copyright to the OUP.
 *
 * We are very grateful to Oxford University Press for allowing us to use
 * their list of hyphenated words to produce the following TeX hyphenation
 * patterns.  This file of hyphenation patterns may be freely distributed.
 *
 * These patterns require a value of about 14000 for TeX's pattern memory size.
 *
 */

/** The patterns, sorted and front-coded; see `packed` in liang.ts. */
const packed =
  "0.ab3ol 34i 2c5tiva 3e4 4t3 3h4 2d3e 4o 34din 2e5d 3r3i 2f3f 4t 2g4a 35n 2ir3 2l1k 33le 35im 2m2i 33pe 5h 35ar 3a5te 2n1 33s 4ti3 34el 5n 4gl 4on. 4t5o 35da 3a3b 5s 3d2 3t3a 44ic 3y5 2p4i 3h5or 2r4ci 4e 4ise 6i 35ab 5p 4d 4sen 3i4 3t5icl 2s1 34q 35sib 2t3r 4t 35ar 4omise 7z 3eli4 2u3b 4g4u 3r4e5 3s5 3then5 2v4 35era 1ba5sic 3p5tism 3rri5c 3s4i 2e3di 4lo 35r4a 4sm 2i4er 2laz5o 2o3lo 3s5om 3un4d 3v4 2ra5ch 3e2 2urn5i 1ca3de 34gin 4ti 35pitu 3m3o 45i 3n1 45ta 3r4i 3s5ual 2en5so 5tena 4t5ri 3r4i 2h4 2it4a 2lem5e 3ima5to 2o3pa 4ru 4si 35it 4ter 3p5ro 3tyle5 2ri5tici 2ustom5 1dav5 2e1m 33li 4no 4ra 5i 4ve 34w 35lec 4nit 4res 4scrib 5erv 5igne 6r 6s 5poi 3a5co 3l5eg 4i5r 3r2 3term5i 2i4al. 5t 3a3s 3n4a 3o5c 2o2 34e 3mest5 2u4al. 4c 2ys3 1east5 2c3t 3hin5 3o3 2d4it. 6i 35em 2g4 2i3d 35r 2l2i 33ev3 3u5s 2m3b 35in 4py 3p4 2n1 33s 34ded 35c 4ta 3t2 2os5 2pi1 43d 2r2a 34i4 4o2 4ri 35em5 3os4 4t3 2s1 33p 4t 3cal5 2tern5 3h3e 2u1 3r4 2val3 3ol5ut 2w4 2x1 33a 2ye3 1fal4le 3r4i 2ec5unda 3n4d 3off5 2i2 35lia 4n4it 3l5tr 3n3g 45ess 3s4c5 2o3c 2ran5ch 2u5ga 1ga4m 3m5et 2e3ro 35neti 3n4et 45ia 2lor5io 2nost4 2o3no 3s3 1ha5bili 3b2 3ma5 3n4de 3st5i 2e4i 3m5a 2i2 33b 2o2l 35rol 3v3 2y3lo 1ico3s 2di2 2g1n 33 2l4i 2m5b 2n1 32i 33d 4e2 4o 4t 3vest5i 2r3r 2s4c 4li 4o 3o5m 1ka5ro 2i4e 3n3e 1la4me 3b4o 3m5enta 3n5i 3sh4e 2e2p 34m 35van 3n5ti 3p5r 3s5son 2i3o 34ons 4p 3brar5 3g3a 2o2p 34gia 3c3a 3ph3 3us5i 3v5er 2ub3 2yo3 1ma5lin 3c5u 3l5ad5 3r5ti 3th5 2e5lodio 4rid 6n 3n5ta 4t4 3t4er 2i3gr 34e 35to 3n5ue 3rk4 3s1 2o3bi 35lec 3n3a 3r5ti 2u3ni 4si 3si5co 2yth3 1na5k 3ri4 3s5ti 4t4 2ec3t 2i4c 35tro 2o4c 35tic 3m3o 3s3t 2ucle5 1ob3el 4l 3ed5 2d4 2e5so 3d5 2f5t 2i4 2l4d 2m5el 3e2 2n4ce 4e 2p2i 3t5a 2r1 32o 33d 4eo 34at4 4i 35che 3a5tori 3e4 3ner4 2s1 3i4 2th5 2ut1 2v4 1pa4tio 35ta 3l5i 3r5af 4a5dis 6t 2e5titi 3c3t4 4u3 3d3e 3n5de 4d4 3p3t 3ri5n 4se5c 2h2 3e5nom 3on4i 2i2e 33la 2last4 3ic4 5a4 3os4 2o2p 33la 35lite 4sitio 3p5l 3s5si 2ro5bat 2ur4r 3t4te 1ra5cem 3n5gi 2e1i 4m 33ca 4ta 4w 35gar 4lin 4o 4sen 5po 5tat 6ore 6r 4u 3f5ere 3s5ci 2ib5a 3n4 3t2 2ol4la 3s3a 1sa2 33vo 35lin 3c5r 3l4i 4t5er 3nc5 3p5a 2ci3e 2e1q 33gr 3a3s 3c5to 4t4 3n3t 3r4ie 3s1 3v5era 2h2 2i5gno 3s3 2t4 3at4o 3ra5to 4ing5i 2u5da 3l3t 4ph5a 1ta4m 3c5tic 4t4i 3mar5 3r5o 2e4m 35ra5t 3ct4 3l5a 4l5e 3r4p 2h4 3o4 4l4 2i2 35ni 3l4 3t4is 2or1 2ran4c 3i3d 45bal 5sti 4n4a 3o4ph 5v 4ph5o 2u3to 35te 3lar5 3rb4 4i4 1ul4l 3ti5mat 2n3d2 4e 4g 4k4 4t4 35ce 5h 4s 4u 3der5 3i3c 5o 2p1 33l 2r4o 35eth 3a4 1va5led 2e2 35lo 3c5 3nt5il 3r3n 44ie 2i2s 35so 3c5to 3s3i 2o1c 35lut 1wine5s 1xy3l 1za5r 01ab 2nth 1bas 2el 2i2o 3a 2oo 1c2i2 3o2 3ult 2ap 3r 2en2 3p 2ho 2ur 3s 2yc 1d2ac 24em 2e1t 3ri 2i1v2 3a 3ct 3d 3u 2o 2u 1exp 1f2a 2i2l 2o 2r2 1g2i 2a4s 2el 2r2 1head 2ood 1iz 1ja 1kas. 2now 1l4il 2et 3y 2ig 2o1q 3c 3g 1m4int 2an 3r 2e2t 3n 2o 1nam 2ess 2omi 1op1t 1p4as 2ar 2hil 3o 3u 2la 2o 2r2 1quet 1room 1s2ul 2au 2et 2ili 3o4 2o2m 2tyl 2yl 1tai 3k 3rd 2ell 3ri 2h2r 3ei 2i2a 3f2 3m 3o 3p 2og 2ut 2yp 3r1 1vale 2o 1wo 1y2ar 02a1j 3ly4 22m 3ta 4r 4u 2b. 3a 3b 3e4 3in 3s. 3y 2ci 2h 2i2 2k 2le 2o 2p 2rr 3u 2sc 3o 3ta 2tol 2u2 2v 2z2 1b1b2 3d 3f 3m 3t 2a. 2ed 3le 3re 3s. 2i. 2l2 2oid 2y 1ca. 2ed 3m 3nn 2h 2im 2le. 2ora 2t 2y. 1d1in 3m 3w 22y 25f 2e. 2ity 2l4 2ous 2u. 1ed 2fu 2le 2nd 2rc 3d 3e 3u 3z 2tia 1f3ag 3s 25d 2a. 2e. 3d1 3s. 2f 2in 2t 1g1f 3g 3m4 3s 3w 2e. 34d 3ly 3s. 2h 2l2 2n2 2o. 3u 2ue 2y 1h1m 3n2 3s 2i. 2r 1i1a2 3cr 4y 3en 4t 3f 3h 3u2 3w 22co 24d1it 2car 3k 3u 2eg2 2g 2i 2k2 2nc 3d 3i 3n 3o 3u 2o2 2p 2q 2r 2s1s 3ia 3ma 3y 2th 3ia 3on 3r 3t 2va 2x 2zo 3z 1ja. 2i 1led 3r 3v 2o. 3cy 2y 1m1b 3m2 3ous 2ago4 3h 3m 3p 2e. 32s 3d 3na 2oc 2y 1na. 2e. 3d 3le 3s. 2ous 2y2 1o1g 2a2 2bi3o 2c 2i 2m 2ni4c 3t 2o 2re 3m 3t 2t 2un 3se 2y 2z 1p1b 3m 23k2 24y 25oid 2e. 3d 3s 2h. 3y. 2les 2n 2ony 2s2 2t2 1que. 1r1s2 22ib 3y 24ed 2es. 2ice 4u 1s1cu 3d2 3f 3g4 3m4 23od 3v 24eme 25icl 2a. 3b 3nt 2e. 3d 2in 2l4 2o. 2t3s 2wo 1t1is 4v 3t4 22es 23f 3ib 3n2 3oid 24ry 2a. 3b 3ir 2c2 2ep 3re4 2h. 3m2 3s 2l 2o. 2ril 2um. 2z2 1ua2 2i2 2ls 2nn 2p 2sc 1v1in 23ab 25ist 2e. 3l 2o. 3w 2v2 1yp 1za. 03about 2dju 2mbu 3id 2nthr 1b2id 4ll 2ack 3tic 2ea 3cu 3f 2itua 2ler 2oa 3n 3ri 3ur 2rach 2ust 3tio 2yi 1calc 3s3s 4u3 3u 3y 2eas 3de 4i 3iv 3mi 3nt 3ra 4d 2hae 4i 3ee 4m 4te 4w 3ia 4co 4o 3or 4t 3r 3ut 3yl 4m 2il 2las 2o3tr 3a 3c 3e 3o 3rn 3s. 1d4as2 2act 3me 3ng 3v 2ec 3rer 4m 4o4 3x 2i1o 33ev 3ar 3re 3sia 4s 2lew 2oo 3x 2ram 3el 2uc 2yn 1elyt 2ncep 1feas 3c 3ro 4r 3u 2ici 2la 3o 3u 2oc 3o 2u 1gag 3i 3le 4o 2ean 3di 3n 3rm4 3t 2ib 3o 2ler 3o 3u 3yp 2oc 3e 3o 3s 2ram 3u 2uard 3n 2yn 1hear 2ouse3 1igar 2stry 1jac 2ig 2o2 1kee 2ind 3s. 2yl 1land. 5s 2eagu 3gg 3s4s 2ieu 3k 3ngu 4q 3og 3r 3th 4r 2o3dr 3nia 2ur3o 2yr 3w 3z 1m2im 24an. 4tt 2a4i 3s1t 2edia 5t 3n. 3sti4 2icro 3ll 3u 2oria 4p 4se 2yi 3t 1name 3ut 2edi 2iac 3gn 3pu 2onic 3te 3un 2ud 3nc 1oeu 2pera 1p4enn 3os 2ede 4i 4s 3t 2hib 3or 3ra 3yl 2i1o 3ar 3le 3nge 2leg 4n 2od 3nif 3rt 2rem 2syc 2unc 2yg 3l 1quera 3ito 1r2hy 2a3bin 3ill 2eav 3er 3og 4s 3tar 2yngo 1s4cope 2ai 3le 3s. 2eed 3i 3ns 3pt 3v 3x 3y 2icc 3p 2lau 2mith 2oe 3lve 3me. 3u 2perm 3her 3ons 4on 2tick 3on 3ruc 2ui 2yn 1tabli 3gr 3h 3il 3rr 3tis 2els 3r3b 4es4 4r 3x 2heo 3ink 3ot 3yr 2i2en 33cin 3di 3gi 3nn 3san 4s 3tl 3u 2lef 4m 2oe 3nn 3s. 2ray 3icu 3oy 2umi 3n 2ype 1ufa 1vag3a 2ei 2i1o 3li4a 3nci 2orc 4o 1w4ise 2eed 2om 1yard 1zlem 2oo2 04a2du 3th 4y 23tia 2bio 3olic 2cit 3o. 4s 4u 2dee 3il 3oe 4i 3y 2ed 2f. 3e 2g1n 3eri 3ino 3l 2i. 2lis. 4u 3k 2nh 3ig 4ty 4u 3ny 3tic 2p. 3a 3s 2rabi 2sed 3to2 2t4is. 3abi 3er 4ss 3ina 4u 3og 4n 2u. 3c 3s. 2y 1b1h 3n 3s2 22res 23w 25k4 2e. 3as 3o 2im 3ty 2lik 3y 2o. 3ke 3led 3xy 2ral 3e. 3y. 2u. 2y. 1c3oid 25s4 2e. 3ab 3f 3ly 2h. 3ab 3ed 4s 3m 3oi 4red 4so 4ti 2i. 3ac 3ds 3e. 3g 3nab 4d 4t 2o. 3dy 3l. 3red 4o 2rean 3ou 2ur4o 1d1h 3ib 3n2 3s2 25iro 2a. 2ect 3m4is 4ie 4y 3ne 3red 3s. 2i. 2o. 3ny 3r. 1e4led 3tral 2ab 2if 3s 2mnit 3on 3pli. 2ne 3u 2rati. 6m 3ed 3i2t 3j 3o. 2s. 2um 2y. 1f5b 3h 2an3a 2ered 2ic. 4al 4s 2o. 2u. 3red 1g5lod 2a. 3ned 2ef 3le 3re 2i. 2lop 2ogram 3r. 4s 2rame 2ury 1h1p 2a. 2e. 2l 2o. 1i1ol 3sec 22fl 25tit 2aln 3rit 2bo 3u 2ce 3h 3in 2domi 3r 2ec 3m 3rn 3u 2gi 2ju 2liou 3u 3ym 2n5eo 3ace 4lit 4ta 3ea 4d 4u 3fu 3ga 4e 4i 4le 5i 4o 4u 3ic 3k 3l 3o. 4s 3q 2ore 4it 4l 2s3en 34tom 3b 3eu 3hio 3im 4s 3ta 4h 4l 4y 2tai 3im 4o. 5ne 3o. 3ue 2zah 1jes 2o. 2r 2s 1k1s 2ed 1la. 3le 3red 3z 2e. 3led 3ntio 3s. 2i. 2oi. 2s 2u. 3e 3t5ar 2y. 1m1l 3n2 3s 23h 25eme 3ilie 2a. 3d. 4a 4s 3i. 2ed. 4ie 3le 3re 3ted 2i. 3j 3sem 3ty 2o. 3log. 6s 6u 3ned 1n1en 3l2 3s 22k 24ard 2aled 2d 2ered 2g 2i. 3cl 2o. 3ne 1o1nia 3tr 23ce2 25nomic 2ba 3o 2fo 2ide 3s 2l1ub 3oc 3yt 2nau 3ea 4d 3h 3nes 2perag 3l 2r1u 3als 3i. 4an 4o. 5s 2sp 3ta 3u 2th 2ue 2vati 1p1p2 3w 2a. 3gat 3irm 2ele 3re 3x 2hae 3ic 3obl 4ned 3s 2i. 3ca 2le. 4d. 3ism 5t 2o. 3f 3rato 4ed 2re. 3i4m 4o 4va 3o. 3y 1qf 2uar 3ere 4s. 3itu 1r1r4 24atom 2a. 3lia 3rc 2e. 3led 2i. 3m. 4m 4s 3sti 2o. 3i 3nal 3p. 3re 3ss 3uss 3x 2yngol 1s1ib 4v 3ted 23b 3oid 24ces 2cei 3ura. 6s 2ele 3rvo 3s. 2hab 3u4 2id. 4s 3o. 3sh 4m 2k. 3s 2or3ie 3se 2peo 2s 2t. 3ak 3ere 3l 3w 2u. 2wered 2y. 1t1d4 3s 23b 3m 25hoo 2e. 33lo 3dd 4o 3ei 3led 3me 3nar 4e 4o 3s. 2he. 4a 4d 4red 3i. 3opt 4res 2i. 3cule 3ff 4ic. 3gm 3ned 4s 3onem 2occ 3led 3re 3v 2radd 4ist 3e. 4d 4w 3ix 2u. 3f 3ms 3t4iv 2y. 1uc 2l. 3ac 3ea 4nci 3l 2ra. 4e 4nti 2st 1v4ere4 2a. 3ged 3ntl 3se 3tu 2ele 3nu 3s. 2i. 2on 3re 2s 2y 1wab 1y1b 22s 1zo. 2y. 05acanth 2dmit 2lig 2ow 2t5od 4ress 1bah 3ng 3rb 4s 2ee 3rr 2iles 3n4d 4a 3sm 2lac 4st 3esp 2ob 3ti 3y 2rief 2ub 2yt 1c4rus 2af 3i 3k 3o 2eda 3ll 3nc 3rn 3ss 2herin 3i. 4p 3lor 3oc 3yd 2imen 2lys 2olou 3rt 3ty 2raf 4ni 3eti 2una 4i 3ol 3u 1darm 2e3is 3rne 4u 3sc 2icul 3ll 2lef 4st 2om. 2uro 2y4e 3k 3mi 1eido 2nwa 2r5ick 3end 3nacl 3wau 1falo 3r 3w 2ei 2inin 2orm 1garr 2eal 3dn 3mo 3ss 2ip 3s. 3tu 2lass. 2nath 3ori 2oa 3d 3nn 3rg 2uan 3eu 3it4 2ym 1insk 2oriz 2riz 2spr 2vist. 6s 1jis. 1kih 1l4eria 2a5col 3a 3br 3h4 3mandr 3tilis 7z 5ni 3ur 2e5tu5 3mm 3ve 2ich 4io 3dif 3h 3n3ea 4gt 3ph 3sse 3ter 4ia 2o5pen 3ad 3b3a 3up 2ump 3ne 3p 3tioniz 1machy 3gn 3k 3le2 3ran 2eg2a1 3nts 3og 2in4d 3ssi 3x 2ost 2y3c 3st4 1n4a3gr 2a5geri 3h 3il 2eck 3gu 3ring 2imet 3nn 3ol 3q 2ood 2uc 3k 3menta 5r 4i 2yc 1odiz 2nd5ar 2rex 3ig 3nis 2t5iniz 2u3a 3sia 1p4enc 4r3n 3ins 2au 3w 2ed3a 3rc 2ilo 3q 2oy 2ressi 3ici 2tery 1quak 3ina 4r 1ra5tol 3be 3ntel 2i5zo 3fuga 3one 2occ 3ot 3ue 2ygm 1s4tir 2ack 3e 3k 2copic 3ripti 2ela 4f 3ntm 3um 2hip 2id5u4a 3ng5er 4k 3va 2orio 2pom 2tatic 2wee 1t2adj 24iste 2a3met 3llu 3nel 3ss 2echn 3gic 3nna 3rd 4el 4nit 3ste 2h4io 3erap 3oug 3ur 3ym 2i5bu 4nad 3gu 3lin 3met4 2leb 4dr 4n 4tr 4w 2ok 3ur 2roop 2ur5o 4it 2ych 1u5tiz 2lche 5re 1vac 3l4v 4u 3nn 3tee 2e3o 3rb 4se 2i3p 3alit 3ct2 4u 3der 3me 3nit 3secti 4io 1wei 1zic4 2oa 2um 0a1h2a 3e 2ic 2lae 3eo 2pac 12do 2gr 2let 2n 2pr 2r 2t3in 3if 3o 13bet 3ie 2diti 3os 2ing. 2lec 3om 4o 2mas. 3en 3ili 3on 2nur 2plan 2raj 4u 3yo 2sit 2then 3oo 14a 2cic 2fu 2ju 2lou 2mium. 2q 2soned 2t1i4l 3im 3ops 4ry 3re 2x 15cat 3hini 2dai 3if 2ghe 3ia 2hoo 2ism 2lav 3ini 3oe 4w 3umnia 3yn 2m4atic 3ad 4rine 3is. 2nadi 4st 3ut 3yi 2peu 3ir 3un 2qui 2ri5net 4shi 3oti 4uc 3yt 2sio 2talis 3el. 3hon 3iviz 3orian 4z 1b1ic 3r 3ul 23erd 5r 3ita 3la 3om 4ta 3use 5i 24itu 25are 3ber 2ay4 2i5on 2li4 2u4lo 1c1r 22a 3t5r 4o 23al 3li 3ry 25abl 4rd 3onr 3uat 2h5al 4ism 4ur 3ro4 2i4ers 3f4 2k5a 2o3d 2t5ate 4ile 4ory 1d1ow 3r 23ica 3ol 3ula 4m 24ha 25eni 2a3v 2i4op 4p 3s4i 2ram4 1e3on 24cit 3s 25a 3g 3p 3si 2co3 2d5is 2rody5 2s3t 2t4a 4or. 3h4 2v3a 1f5ta 1g3oni 3ri 24ari 25ot 2i4as 2li4 2or4a 2ru5 1h4n 2a5ra 3r2 1i3a 25gu 3nea 2d4a 35er 2g2 2l3er 4o 2m5er 2n3i 35ders 4o 3t5er 2r3s 35a 4p 2s1i 1k5u 2el4 1l1id 4n 3or 3va 23at 3ch 3ibr 4f 3ogr 4us 3ph 3tie 3ues 24lab 5g 4ish 3orim 25abl 4is 4nce 3ende 3ics 4pe 5ot 3pen 3tati 3ued 3ver 2a3ma 3ct4 2c3at 2d5ri 2e5ma 3g4 2i4ci 3n5o 2k5ie 2li5an 4g4 2os4 2u3b 2v5u 1m1at 3i 22p 23era 3ul 24bin 25atu 3elo 4rl 3ica 4ly 4niz 3ose 3peri 2a4g 3n5d 2en4d 2i2c 3c5r 3ni4f 4os4 2or5a 4t3 2p3li 3hi5g 3o5l 2yl5 1n1o 22a 3oe 4s 3s 3t2a 4e 3y 23ae 4ge 4li 4rc 3d4at 3ell 4u 3gan 3ic 3oma 3sc 3tal 3ul 4m. 24con 3doni 3ea 3gur 3sco 4ur 3thi 4ie 5ng 4one 4us 25del 4if 5t 3eer 3ifo 4on 3no 3ot 3tam 4ym 3ums 3ya 2a5k 2d5au 4eer 4ist 2el5li 2gov4 2i3f 3s5te 2or3 2s3il 2t4iv 4r 35abl 1ol3i 1p1i 23al 3in 24ine 25aro 3icu 3li 3ron 2e5li 2h3i 35em 4ol 3yl3 2o3th 35str 2t5at 2u5lar 1r1at 3i 22rh 3s 3th 23age 5o 4ll 3ba 3en 4v5 3gu 3h 3nal 4is 3od 4x 3so 3um 24aged 3bid 4l 4ul 3done 3ill 3pu 25agi 4pa 3chet 3dina 3ett 3gh 3iff 4ni 3mit 3oid 3tiz 3un4 3z 2a2g 33m 4v 35bo 3ct4i 3n4g 45te 2b3li 35et 2ch5o 2en5d 2m3er 2o4mas 4n 2p5ers 2s5al 2t5at 3h3r 44e 1s1a 3u 22cr 3e 23ect 3in 3ph 3tis 4ra 24af 3la 4o 3sil 3tat 4ia 5t 4ri 3un 25con 5t 3ily 4v 3och 4r 3ur 2an2 2ep4 2h5ay 4il 2k5er 3i4 2s2 35ibl 3a5gi 3it5 1t1it 3ri 3ul 23eau 4ch 4nt 4ra 3ra 4on 3ura 5g 24ivi 3tag 25eer 4nat 4rnis 7z 4t 3icis 6z 4ng 3rou 2a3p 4s 4t4 3m4 3r3a 2e5le 2h3a 4i 4od 35erin 6o 5te 4r 2i2c 35cit 3t3u 4ud5i 2os4 2ric5u 2u4m 1u3ma 3th 25cer 3reo 4or 2b5i 2c3o 2d5er 3ic4 2l3i 34t 35ted 3t5er 5i 2n2 33d 34dre 35chie 2r4o 2s4ted 35er 4p 2t3ar 4er 1v1is 23age 3end 4rn 3ig 24ab 25alr 4nt 4r 2a4g 35la 3s3 2iol4 1w1i 25er. 5s 3nie 3y 1x2id 1y3m 25la 3si 4ta 2n4 2s2 2th4 1z3ar 25ee 2e4 2yg4 2z4l 0b1c2 2il 2j 2v 12e 2ile 3s 2ran 3id 13bli 2lan 3is 2orat 2sc 2ute 14ane 4iti 4s 2bata 3one 2ha 2ie 2reas 3oa 2stac 2uli 4os 15ertin 2rist 2si 2tlet 2u5nat 3t5o 4in 1a4i 3p1 3th4 25bir 3lon 3nan 3rom 3tio 2en4 2g4a 2l3a 35u 3m5i 2m4a 2n4a 2r3on 34d 4n 3di4 2s4te 2t5on 3tle5 1cord4 1de4b 3ac5 2i4v 1e1ne 3s2 23ca 3da 3go 4u 3la 4it 3m 3q 3sl 3tr 3w 24do 4u 25dra 3gr 3nig 4u 2d2i 35el 2l4t 2n4d 3d5a 5er 2r5s 3ga5m 3l4 1fa4 1i3ou 3re4 24b1 3ers 3fid. 25ga 3q 3rus 3ve 2cen5 2d5i 2f4 2gu3 2met5 2n5et 4i4 3d3e 2o3l 35m 2p4 2r4 2s4o 3ul5 1la5tu 3g4 2em5at 2i2q 33o 3m3a 1ment4 2i4 1o2 25am 3h 2d5i 2l3i 34e 4t 2n4c 4e 4ie 4sp 3i4f 2r3d 34n 35ee 5t 4ic 5o 2t3an 2un5ti 3s4 2w2 33s 1r4 2am4 3n4d 2ev5et 2i4os 3ng5 2o4ma 3s4 2um4 1scon4 2en4 3rv5an 2in4 2o2 33lu 3l3e 2tupe5 1u5tar 2f5fer 2n2 34a 3t4 2r3e 34ri 2s5si 3i4e 3s2 2t4iv 1ys4 0c1al 3t 2c4 2q 2te 3om 3r 3u 3y 12an4e 3tc 2le2 2re 2t5ee 3a 3re 3um 2uli 13ch 2ling 2ni 2t2is 3ac 4to 3im 4ni 4t 3on 2upl 3tiv 4r 14ace 3la 3no 3t. 4om 4s 2ke 2lotr 2ran 2tea 4nt 3ics 4tu 5y 2uf 15lec 2ta5g 4ria 3icia 4n5o 4o 3oris 6z 1a3go 3ly 3ma 3noe 3r4i3c 4a5c 4ee 4ou 3t2r 25laman 4ef 3nar 3pil 2b5in 2co3 2d4r 2l4m 35ar 3l5in 2m4i 2n4tic 5r 35tar 5ed 2p3ti 4u 3t4 2r3if 4ni 4ol 34v 35ame 4m 4on 5o 2s5tig 3e5 3hi4 2t4u 2ulk4i 2v3il 1cent5r 3s4sa 2i3d4 3p4 2le3 1e2t 23dar 3rem 24ci 3met 4o 25g 3lom 2an3 2l3ai 35ib5 4lin 3o4 2n3i 35ci 4ded 4ted 6r. 7s 6s 3d5en 6r 3t4a 2p5tic 3t3a 2r4bi 2s5tr 3t5o 2w4 1h1er 23ily 4nn 24eri 5l 3in. 25eu 4x 3k 3oid 4us 2a3pa 3m5per 3n5gi 2e3ol 35va 3c4 2izz4 2o3a 3r5ol 3w5 2ur4 1i3ca 3er 4st 3f 3ga 3me 3ol 24po 25et 3ness 3om 2a4m 2fi4 2gar5 2l5lin 2m3a 2ne5a 5mat 2si4 2t3r 1k1 24sc 25if 2a5t 3r5 1l2 2a5rif 2emat4 3v3 2i1m 32q 2o4q 2ue4 2yp5 1n2 1o3ci 3dic 5f 3gr 3inc 3log 3mo4 3or 3ph 4o 3rel 3va 24me 25ba 3cu 3et 3ly 3mas 3pl 3rol 3ta 3zi 2l3a 2mp4 2n1 33s 4t 34ati 4ch 4ey 4ie 3d5er 3ta5d 2op4 2p4e 4t 2r5ded 3d5er 2st3a 45er 2us5t 2v1 2w5a 2z4 1r2 2a4te 35niu 3ft5i 3s3t 2e3at 34p3 4to 3t5or 2i3l 2on4 3st4 2y2 3m3 3o3 1sim5 1t1an 22ic 24in. 5a 4vit 25ant 3es 4t 3ing 4ve 3olo 2ac5u 2er4ia 2ifi4e 2ro5t 1u3pi 24mi 25ity 3pa 3v 2b3at 2l5ab 3l5er 5in 2n4e 2r4er 35ial 2s5a 1y4bi 3m 3t 25no 2l3 2s4 35to 1z2 0d1ag 3n4t 3t 2d4 2ic. 2j 2la 3o 2p 2v 12g 2or 13ami 3p 3rd 2b 2c4 2di 3ler 4i 3yi 2enh 3q 3st. 2gr 2ito 2ral 2ule 2zo 14a4gi 3br 3le 4g 2dere 2ere 2gen 2hu 2ifo 3sc 3tas 4er 2ob 3l. 4s 3s 3wn 2ras 3if 3om 2sw 15ache 2icl 4ur 2lu 2rail 2sl 2un4c 3se 1a5mu 2ch4 2l5ler 2m5a 2st5a 2t4u 3iv4 2ugh3 3n5te 1e1cr 3n2a 3p 22pu 3ti 23g 3io 3lat 3mor 3od 3rai 3sa 4ec 4id 4q 3tes 3vis 5t 24bi 3cil 3fy. 3gu 3mons 5s 3voi 25aw 3cant 3lo 3reg 3scal 3th 2ac3t 2b5it 2d3i 2for5e 2l5ler 5i 3i4e 2mo4n 2n4d 35tit 3i4e 3s5a 5er 2o3l 3n2 4t5 2pen4 3osi4 2r3k 4s 34mi 35min 4os 3ac4 2s1p 33ti 34ca 4i 35igna 4pon 2v3il 3ol5u 1fol4 1g4a 2el4 1hot4 1i1mi 22ad 23ch 3gam 3lu 3ri 24ce 3ers 3ola 3s1 3val 25mer 3nos 3vine 2at5om 2c4te 35am 4ol 4tat 2g3al 2l4 3o4 2met4 2n4e 35gi 2o4c 2p5t 2sen3 2the4 3or3 2x4i 1lin4 1o4c3u 3j 3lon 25line 3mo 3sim 2g4a 2l3en 35it 2m5ino 5t 3an4 3in5 2n4at 2r4m 3t4 2ssi4 2t1a 34tin 1r2 2an4 3st4 2es4 4s5o 2i4e 4g3 2opho4 2unk3 1s3m 24mi 1t4 25ho 1u1at 22p 23pl 3u 24co 25eli 5l 4n 4tt 3in 2ch5 3i5an 2l3c 34l 2m4be 2n4a 2st5er 1ver2 4t3 2oc5at 1well3 1y4ad. 25ar 2l2 3l3 2s3p 0e1act 3s1s 2b 2ce 3l 2f 2h2 2ing 2j 2les 3ie 3u 2me4 2or1 2p4u 3a 2shi 3or 3u 2via 2wa 3r 12ben 3r 2dat 3ul 2gr 2ine 3v 3z 2log 2mig 3og 4r 2n3ar 4eu 3er 2pig 2s3ul 3c 3ti 2th1 3on 2vic 13app 3tif 4ri 2dev 2gla 2inc 2lim 4v 3oa 4c 2mem 3io 3oni 2ness 4w 2ont 2pur5 2req 3iv 2s4mi 3ea 4ct 3h4a 3kin 3toc 2ticu 4r 2urg 2wh 3it 14atu 2bel. 5s 3in 4s 3l 3os 3uc 2capo 3ib 3rem 2d5ur 3ed 4le 3ox 2fite 3ug 2gib 2in. 4s. 2l3ica4 3ac 4tes 3este 3i4s 2m3era 3ee 4l 3ie 4ta 4u 3oi 4tic 2nal 2och 3da 2p5rob5 3ete 3uta 2reme 2sit 2trim 3um 2veri 4s 3iab 4u 2wag 15add 3r2r 2bil 2cam 3uli 2dans 3eh 4w 2g4on 3ur 2ho 2ignit 2lad 3ess 3yi 2moz 3ut 2nelle 4p 4reo 2olu 2pla 2s2pr 3ee 4g5 3hu 3ick 4on 3tar 2tim 3omete 2way 1a2 23log 24g 3soni 25cu 2c4te 2d1i 33er 4li 2k1 2l3a 4er 2m3er 34bl 2n5i 2p2 35er 2r3a 4er 34li 4te 3th5i 2s4t 35er 3sem4 3t5i 2t3er 34itu 35eni 4ie 3it4 2u3 2v5i 4ou 3i4e 2z5i 1b1ra 22b 3i 3t 25et 2ar4 2e4 2ot3o 2us5i 1c1ro 3ul 22a 23ade 4t 3lip 3ora 3rat 24t5us 4er 4it 25ath 3oro 3rean 2ad5en 3l5e 2ent5o 2h3i 2i4f 3p5i 2on4sc 4stit5 2t5ati 3i4c 1d1it 3ro 23ime 3li 3ulo 24g 25ical 5s 4gr 2e2 33te 3s3t 3ter5 2i2v 34als 3ges4 3v5id 2or4 2u5cer 1e1i 22f 3l1i 3m 23to 24ce 3do 3pa 25g 2d3er 2m3i 35er 2p1 2r4ine 2si4 1f4l 25eree 3inite 2act5o 3l4 2or5est 2ut5a 1g3le 24mi 25nab 2el3 2i5a 1h5s 2y2 3d5r 1i4p4 2d4 2g2 2n5i 2r3o 2s3i 2t5er 3h4 2v3er 1judic4 1k3en 24l 25is 1l1er 23eno 4t3o 3ing 3so 24lab 25age 4nc 4tive 3eni 4x 3op. 5s 3tie 2am4 3st3 2ch5er 2d3er 2e3o 4vi 35ph 3a5g 3v3a 2i3on 34ers 3t4t 2l5iz 2o4di 35ca 3c3u 3m5ate 2p5in 2u4m 3s4 2v4 1m3ago 4na 3ina 4sm 3olo 4rr 3um 24icis 3mae 3pre 25atiz 3bi 3ero 3ing 3om 4ris 3pes 2ar4 4c5a 3t5ol 2et4e 2ig5ra 2o3bi 3d4u 3n5ol 2pa5r 4ra5 1n1et 3o 22s 3to 23ac 4m3o 4s. 3ee 3gi 3ic 4g3r 3k 3oi 4ty 3sp 3ua 4f 4r 24ann 3cile 3d5al 4edl 3ett 3sum 5s 3ters 4ify 4ri 4us 25esi 3ier 4n 3tia 3ut 2a5ture 2ct4 2d5rit 2e5d 3r5v 2it5u 2o2m 3v3 2s5al 2t3ar 35rin 4up 1o1s2 22l 23b 3m 24to 2f2 2l5ar. 5t 3ogi4 2n4a 2p4t 2r3e 34de 35o 1p3lic 3reh 24al 25arc 3ert 4x 3rim 2a4t 2e5titio 3nd5en 2h1 34i 2ol3a 5i 4it5 2res5e 2t3or 1qui5no 4n4 1r1 22id 23aph 5i 5y 3bat 4e 3ch 4l 3eal 4gr 4n 4r 4si 4t. 5s 5t 4x 3gl 3ia. 4e 4ff 4n 4ou 3me 3oid 24ian 4met 4sc 3moi 3rep 3ter 4hi 3vil 25atu 3el. 5l 5s 4se 5te 6i 3iz 3nalis 3sine 3ted 2a4cie 4do 4g 4l 2b5os 2d5ar 3i4e 2e4s 4v 35ol 3n4e 3s5tr 3t4 2gi3v 2i4cid 4na 4on 35sta 2k4 2n3er 4is 5t 2o5is 4st 2pent5in 2re5la 2t5er. 6s 4iz 2u4b 35d 3nd5 2yth3 1s2so 23im 4n 3ol3u 5a 4na 3per3 24it. 5s 3od 3pl 3s3an 4il 3ur5 25am 4n 3can 4he 3enc 3ic. 4den 4es 3pira 5t 4ot 3tau 4oo 2ci5e 3ut5 2e4l 2i4an 35diu 2o3p 2plen5 2s5ee 3ar5 2t3an 34r 35ifi 5gati 3a4b 3ud4 1t1ri 4o 22a 3t 23al. 55o 4ri 4te 5i 3eer 4r3a 3in 3ona 3ter 3ude 24as 3ran 4ia 3we 25allis 4ry 4y 3eni 4ria 3itiv 3olo 3ress 3z 2a3p 35me 2ell5i 3nd5er 3r2 3x4 2hyl3 2i4gi 4na 4u 2or3i 2ra5g 5m 3ib5a 2ud4 1u3ter 25ten 2dio5 2e4 2k5 2r5i 2s4 2t3i 1v3ast 4t 24abi 3ile 25eli 4rat 5en 3ig 4sh 2a2p3 3l5e 2e4n 3r4er 2ictu4 3d3 3s5in 5o 2oc3 3l5e 5ute 2u4 1w1er 3in 25ie 4sh 1x4on. 25ic 1y3s2 24as 2l4 1z5er. 5s 3ie 0f1fe 3i 2ing 2ted 12f3is 13fic 3r 2ita 2lica 14ter. 15eni 2fet 3ia 4e 2itee 1a2c3u 23cet 25lon 2b4i 2ct2 2ll5in 3s5ifie 2n5tasiz 3t3i 2r3i 1e1li 24t 25roc 3veri 2a3tu 2b5r 2m3i 3in5 2nd5er 2r3ee 4v 35om 2ss3o 3t3a 45i 2t4al 4in 4o 1f3lin 24le 2ec4te 2il3 2oc3 3ni4 3r3e 2ranch5 1i3nal 25ance 3del 2b5u 2d3en 2el4 3r4c 2ght5 2n2a 4e 34ni 3d3 2r2m1 1l2 2e2s 2in4 2o5ric 2um4i 1o1l4i 22e 3n 23v 24lie 25ram 2eti4 2ment4 2n4de 2r4di 4m3a 35ay 4b 3e3t 3tu5na 1rag5a 3nt4 3r4 3tch4 2e4s 2ost5i 2uc4 1s4p 1t4ine 25es 2i4et 1u3sil 24c 3min 25til 2el5li 2g4a 2n2g 2r3n 2s5o 0g1at 2b 2na 3i 2ous 12ge 2n3in 3o 13ger 3li 2ho 2lar 2p 14are 3t. 4o. 5s 4t 2gro 2hos 2i4s 2leto 5r 4y 2nab 3i2o 4a 2ory 2re 3o 2sti 2u2a 3ras 4ed 15ant. 5s 3rc 2d4 2gedl 4rer 3ly 2hai 2lis4 2nate 5i 2oid 2ron 2to 2uat 2z2 1a4cie 3dos 25len 3rot 3za 2di4 2l5ler 3i4a 2m4bl 2n4tr 35at 3g5er 2r3ee 35p 3iz4a 2s3o 35i 3ol5 3s5in 3t3r 2t5iv 4u 2ud5 1e4li 4u 3o 2l4in 35li 2m3i 2n3o 34du 35it 4ti 2o3lo 2st5at 2t3a 1g4a 2i4a5 2lu3 2rav3 1h2t 25eni 1i2t1 24all 4t 3g 3or 4t 25co 3gan 3pa 2n5gi 2v5en. 1lec4 2i5on 2om3 2u5te 5i 1n3er 24in. 25edl 4e 2a5tur 2o4s 1o2me 23is 24et 3ge 25nom 2ph4 2s4t 2ur4i 2v1 1ra2p 3b4 2il4 3m3a 2o4g 3p4 2u3en 35i 3m4b 1s4c 3t 1th5eni 1u2ma 24mi 25ab 2i5ta 2r4n 4u 2st5a 1y2b 2n5o 0h1ani4 2b 2c 2d 2er. 4l 4s 2f 2ic 3er 4s 3n 2l2i 3e 2th 2w 12ea 2in2e 4s 2o4n 3u 2y 13el3o 2ifi4 4y 2la 3et 2rod 3ym3 14ac 2ei 3ron 3t3a 2i4ers 3cl 3or 3r 2manic 2op4te 4e 3rn 2sk 2wart 15aniz 2elin 3rett 4h 4ine 4wa 2h 2ie. 3niz 2mica 2rit 1a2 24m 3pe 25ic 3rism 2d4ine 3i4e 2e3o 2g5u 3ed5 3i3o 2is4 2k4ine 2l5ant 2m5an 2n2g 34cro 4t 3t3a 2p3l 2r1a 33o 34d 4ted 5i 35b 4die 3ge4 2s4te 2t5o 2ught5 2v5ersi 4o 3el4 1deac5 2u4 1e2 23do 3is 3lio 3men 3or 24v4 25del 3lat 4iu 3mop 2arch4 3st5 3v5en 2c3t4 2ek4 2l4li 2m1a 34p 3is4 2nde5 2p1 2r2b 34as 35ial 4om 3b3a 5i 3e3a 5o 2s3tr 2t1 33i 34ted 2u2 3m3 4at5 2v5i 2x5o 1i2p 23c4an 24ar 3cin 3l 25ka 3ma4 4er 3nie 4op 2g4o 2mos4 2n4d 2o5lo 2p3l 2r4r 3r5i 2t4a 2v5a 1li4a 1nocen5 1o2p5r 23an 3don 24co 3mag 3ton 25du 3ep 3lys 3neu 4io 3rog 2l3ar 34is. 3d1 2m5in 2n1o 33ey 35em 3g3i 2o5r 2r5et 3n5i 3t5h 2si4 1r5er 2as5eo 2e4 35ma 3s4 2i4 3ll5in 3m4 2om4i 2y4 1si4 1t3en. 5i 5s 24foo 3ine 25ag 3ee 4ner 4o 4s 1u3sia 24g 3mat 4in 25mer 2n4c 4t 3k4 2r3i 2z4 1y1pe 22l 3m 23o 3ph 24t 2l5en 2n4 2ol5i 2r4 2s3te 0i1er 3s2t 2ge 2od 3r 2ph2e 12a3lo 3c2r 4h 3g4 3rd 2d 2eri 2fe 2l3a 2mo 2s3c 4et 2vo 13ah 3lit 3nt 3t 3u 2dicu 4m 2eres 3sc 4t. 2fo 3y 2gad 3er 3on 2len 3ici 2m2ie 3on 4s. 2nas. 3os. 2ose 4i 3t 2pend 3o 2qua 2s2ph 2tect 2um 14bon 4se 2cal 3ri 4u 4y 2ert 3t. 2ficac 2g5ro 2mated 5in 2omani 3so 3ty 3ur. 5s 2phu 3og 4li 4m 4w 2s1to 3a 2tric 2ved 4r. 5s. 3ie 15a4g5o 3e 3i 3mb 3pe 3tom 2bou 2ceo 3io 3op 3un4 4t 2day 3ig 4l 2ell 3uti 2gret 2in 2later 3ien 3on 3um 2m2as 3og 2nole 2ope 4o 3x 2pheri 3il 3ut 2raso 2sul 2thol 3iq 2vilit 3ore 2ye 1a3gn 4r 3me 3ph 24bl 25cri 3dem 3ly 3the 2b5olis 7z 2c3o 2f4 2l5li 3ect4 2nch5 2t4u 3ur4a 2v4 1b1i 3ri 23era 3uta 25li 2io4 4s4 2or4 1c1an 23ac 3um 24lo 3tedl 5r 25ado 3ola 2cu4 2h4i 35ing 4ol 2o3c 3n3o 3tyle5 2t5ic 2u4lu 1d1a 3is4 23enc 4ra 3if 3li 3ol 4w 3ul 24ines 4st 25ri 2e4m 3rm5 2i4v 3os4 3r4 2ol3a 1e2 23ga 25i 2n2d 2r2o 3i4n 2s3el 2t3ie 2v3a 4er 4o 1f3ic. 24fa 25ics 3tee 2f5ler 2i4d 4n 2oc5 1g1or 3ur 23and 3ot 2ht5er. 7s 2n5iz 3o5m 2u5it 1hy4 1ja4 1k5an 2e4b 1l1in 22tr 23f 3ia. 5r 3ou 3v 24ax 3du 3ific 4te 3mo 25dr 3ine. 4pp 4q 3ul 4re 2a4g 35tel 2esi4 2i4arl 4er 4fe 3t5u 2th4 1m1al 3i 3ul 22ag 23age 24ine 25am 3ino 3mes 3oo 3pie 4r 3um 2a4c 3t5u 2par5a 5ad5 3ot5 3u4 1n3ab 4ir 4n 4p 4u 3esi 3ion 3oi 4si 3si 3til 3un 4r 24ado 4rs 4w 3ici 4tud 3sch5 3tee 25agl 4m 3dar 4ro 3ee 4ga 3gal 3ia. 3ose 3ul 4m 2a4l 3tor5 2c4tua 2de3t 45p 4s5 4term5 2e4s 35te 3v5 2filt5 3ol4 2g3um 35ha 2k4ine 2s2 3e2 4c5u 5t5 3olv5 2t5ess 4res 3u5m 2vol5u 1o3gr 3ma 4o 3ph 3sc 25sta 3th 4r 2act4 2d3i4 35o 2e4 2p4s 2r4n 3a4m 2t4a 35ic 1p1at 3i4t 3ul 22pl 23al 3id 4n 3lin 4o 3pli 24ine 4ti 3re 25is 3tori 2ap4 3r3o 4t5ite 2hen3 3i4 2ir4 2on3 2y4 1r1a 3i 22i4d 3s 23ec 3om 24abi 4e. 4g 4lin 5li 3im 4s. 3q 25ee 4ss 3och 4l 3ta 4ee 2a4c 3ssi4 3y4 2d3i 2e3a 35li 3l4 3s4 2l5ing 2wo4me 1s1al 4n 3l 3on 3p 3tr 22er 23age 4m 4r 3ell 3har 3ie 4nc 3ur 24ke 3sal 3t3ic 4al 25ad 4v 3chi 3ere 3hor 3ic 3oner 3san 3terer 2ci5c 2e5cr 2h3op 35ee 2lun4 2o5p 2s4iv 4o 35ad 2t5enc 6t 1t1a 3ie 3ou 3ul 4r 23am 4t 3ee 4nc 5t 4ra 3ig 4v 3us 24ana 4s 3in. 5s 3li 3tit 25ab 3icu 3lo 3ol 3ress 3uar 2a4c 2h3r 35i 3a5l 3y5 2i4co 2u4als 1ur5e 1v1at 3it 23eri 4t 3if 25anc 3el. 5ing 5s 2er5sal 3s4 2oc3 1x3o 1z3i2 25oi 0ja2c5o 25lo 3pan 2c3u 2g5u 2l4 1el5la 2o2 3p3 2u4 2w3 1il4 3l5 1oc5o 4u 2l4e 1u1di 3v 23ni 25l 2i4 2scu4 2t3a 0k1b4 2c 2f 2in 3sh 2m 2p 2t 2w 12a5bu 2in. 4s 2l2 2no 13a4g 2ho 2ing 2la 3er 4t 3i 3o 2ru 2sl 14abi 3n 2ere 15d2 2ede 3rel 2ker 2lea 2ro4 2v 1a3o 24l 25lim 2ch4 2is5 2l4is 2p4 2r4i 2ur4 2v4 1com4 1do4 3l5 1e4g 25da 2n4d 3o4 2p5t 2r4j 35a 4o 2s4i 2t5a 2y4wo 1fur4 1i2l 24w 2lo3 2n4i 35et 3ema4 2r3m 34r 2s4 2t5c 1k4 1n2 1o5a 3mi 3pe 2l4 1s2mi 24t 1ur5 0l1c2 2g2 2ic. 3s 3t 2la 3ec 4g 4l 4n 3i 3o 3u 2ma 3e 2n4 2s2t 2te 3r 3u 12a 2cat 2fo 2it. 2lin 2m3od 2pho 13b 2dar 3ed 4h 3ie 3o 2eb5ra 3gan 3mn 3va 2h 2ic3on 3da 3t5a 2lei 4p 4u 4v 3ina 5e 3yc 4g 4h 4i 2ne 2odis 3nis 5z 3pm 2phin 3ie 4t 2ri 3o 2t4iv 2unta 2w 14ac 3e 3f 3l 3s 3u 3w 2bit 3y 2cere 2eric 2gal 3em 3id 3oi 2idar 3fe 4o 3na. 5s 4e 3sk 3v 2law 3icl 3ov 2mer 2ored 3s. 2tang 3ei 3us 2vi 3or 15adm 3mu 2dera 4w 3i5nes 2emiz 3nda 3xa 2ivat 2las 3eb 3ie 4n. 4o 3ya 4m 2mip 2onel 2phe 2ru 2sam 3k 2tar 2vet4 1a2ca 4o 23cu 3ger 24ch 3de 3gis 3ic. 3p 3te 25ceo 5r 3melli 2b5ar 3el4 2c5on 2g3r 2m1o 34ie 2n2d 33at 4et 34er 4tr 35tine 3d3i 2pi4 2r5an 4de 2t5al 4us 2v5at 1be4 1ce4 3n4 2h4e 1d3est 3ish 24ine 25li 2i2 1e1ne 22mo 23ca 3gra 3on 3sco 24gin 3wi 25atio 3cha 3dr 3nie 3q 3rec 4ig 3tra 5e 2av5er 2ct5ica 2g1a 33o 2k4 2l5o 3u5 2m3is 35enc 4on 2n3o 34do 35dar 4u 3d4e 2o4s 2r3om 5t 3os4 2ur5 2v5ita 1f3on 25id 1gi4a 1i1q 23ou 24ani 3cie 4u 3ol 25ger 2as4 2b1r 2ct4o 2ft5er 2ght5i 2l4i 2m2b 34p 3et4e 2n4d 4er. 6s 4ger 3g3i 3t5i 2o3m 3t4 2pt5 2t4u 2v3er 35id 1k3er. 5s 25at 2al5o 1l2 23f 3m 3p 3s 25t 2a4ba 3ct4 2e5m 2i4an 35am 4co 4v 3b4e 3c4 3gat4 2o2q 3c3a 45u 3w5er 2un4 1m2 23ing 1neo4 1o1so 24cus. 25gan 3mi 3ney 3rof 3tu 2c3al 35ul 2m4m 2n4al 4e 3g5in 3i4e 2om5er 2p4e 2r4ife 35iat 3os4 2s5sie 3s4 2t5at 3h4ie 1p1at 23er 2h2 1r4 1s4is 3p 25an 2i4fia 4m 1t4or 25ant 2an3e 2ern3 2h3i 2i3t 34ci 3m4a 3n4 2ramont5 1u1a 3en 3i 3v 22c5o 3m5u 23ori 24cu 3it 3mo 25er 3toc 2c5ra 3h4 2m4bri 2nch5eo 2sk5 3s4 2t5an 4r 1v5ate 1x4 1y1c 24ca 3pa 2c4l 35os 2m2 3ph5 2p2 3t5o 2s5er 1z4 0m1c 2f 2ic 2p 2v 12bic 2e 2il 3s. 2pi 13alg 4is 3ph 2bli 2ila 3st. 5s 2medi 2orab 5t4 2pa 3ir 3o 3u 2r 2w 14aca 3ns 3t. 4en 4it 5za 4s 2b3ing 3ery 4s 3is 2ict 3di 3nit 3sc 2nin 2on 3p 2panc 5t 3he 4l 2ry 15ament. 2bec 4rer 3il5 3ler 2d 2ed5ies 4y 3ran 2itan 2moc 2oir 3rd 4iz 2perer 3ig 2q 2si 2unc 1a3roo 3son 3ter 4og 5p 24cis 3ge 25chine 3ho 3nil 3ron 3ture 2c3ad 3t4 2id3 2l3ap 4ef 4le 34is. 4li 35ari 4ed 2ment4 2n3a 4dr 34ica 35dar 3ic4 3tel5 2r3v 34shi 35ol 4ri 2s4ted 5in 3s5ing 4i4 3t4ic 2t4iti 35om 3er5n4 2v4 1b2i 24d 25ist 2at4t 2ival5 2ru4 2u3l 3r4 1e1ne 22g 3m 24ba 4i 3do 3p 25and 3si4a 2a5g 2d5icat 2ga5t 2l3on 34t 35ee 4ler 3t5er 2n4ag 3d5er 5o 3t5or 2r4ia 2s5en 4q 2t1e 33o 4ri 35ici 3a3t 3h4i 3i4c 1i2gr 3t 23co 4ul 3o 3p 24cin 4us 3se 25fi 3ka 3lo 3racu 2d4in 35on 2g5a 3h5ti 2l4ad 4t 35ies 2m5i 2n3ol 34er. 6s 35ie 3d5er 3g5li 3th5o 2rab4 2s3ha 34tin 1lo5cuti 2un4 1man4d 4d5er 2el5li 3t4e 2ig3 3n3u 3s3 2ob3 3r3 2ut3a 1ni5o 3f4 3s4 2o5l 1o1m 23ly 3sp 4ta 24go 3mis 3no 25rel 2d1 35ifie 2g5ri 3ast4 2k4i 2l3a 2n1g 3a4 3olo4 6g5i 2p4t 3hil5i 2r4ato 35on 4tal 1p1in 23ily 4s 3to 25id 3tr 2ath3 2el5li 3r3i 3t5it 2hal5o 2o2t 3l5it 3v5 1sel5f 2ol4 1tu4 1u3til 24se 25nio 2ck4e 2ff4 2l1t2 2n3is 2s5co 4ke 1y3e 24d 0n1a 2c2a 4l 3r 3u 2ded 3ic 2er 3sc 4t 2go 3u 2h2 2i 2j 2n4 2ou 2q 2r 2t2o 3e 3he 3ie 3r 3u 2z2 12ae. 3s 2da 3ou 2gi 3um 2ie 3l 3v 2sco 3es 3i 2tj 3y 2u 2x4 13b4 2cer 3ha 4o 4u 2da4c 4l 4m 3ea 4rl 3ie 3yi 2ear 3nd 2f 2geri 3lie 2igm 3m1 2key 2le 2m 2ni 2p4 2s2is 4t 3h2 3id 4e 4o 3pir 3u 3wa 2tel 4ri 3id4 4g 3om 3rat 3ua 2ult 2v2 14agen 3lia 3tee 4i. 4o. 2cal. 3ept. 4s. 3ic 4f 3les 3un 4rvi 2dale 3un 2ely 3w 3ys. 2gae 3ry 2icab 3me 3nes 4u 3s. 4k 3tos 2ody 3ro 3s. 3ug 3w 2quef 2scu 3ic 3ore 5y 2t3anc 6t 3ec 4e. 5s 4o 4r. 3ic. 5s 4fy. 4par 4s. 3rant 2ulo 15ago 3lg 2cet 4y 2dez 3oc 3ron 2ectom 2gee 4ro 3ic 3lem 4io 2iss 2kero 2nyi 2obi 3cula 3l. 2sec 4u 3ick 3on 2tasis 4u 3ern 3icis 6z 4ll 4tio 3op 3rym 3ur 2utiv 2w 1a2c 3v 23ly 3the 4om 24d4a 3gi 3tos 25cious. 8l 4ulari 3iv 3nas 3o 3tat 4uri 3vel 2c4te 35tiva 3h4 2d4op 3i4 2ffil4 2g4a 2k2 2m4n 2n4ta 5o 35ted 3not4 2r5tisti 2s3s 35i 4p 4te 2t4r 35al 4ic 3h4l 3i4 2ugh5ti 3s3 3t3i 1barric5 2e4n 3au4 3ne4 3t4 2it4 1c1t 24tin 2arn5at 2el4i 3nt5ri 3r4e 2h4ie 35olo 2id5en 3p5ie 2o5pat 3c4 2t2o 34ivi 2u4lo 3s4t 1d1li 22we 23anc 3enc 3ise 3ler 24hi 3ine 25ily 4s4i 5m. 4ty 3our 2e2 33ci 34l 4s 3leg4 3pre4 3s5cr 2ic5u 3d5a 2or4 2rag5 4m4 2u4b 3ct5iv 1e2b3u 3co 3mo 3p 23alo 3go 3sia 24cl 3du4 3tog 25lia 2g3a 2is4 2li4g 2o3l 3n4 2r2v 34r5 35o 3v5in 2s3tr 2t1r 33a 4ic 2uma5to 3t5r 2v5er 2ws3 1fo4 3rm5er 4tu5 2ran3 1g1n 22a 2h4 2io4g 1hab3 2o4 2y2 3d5 1i1ou 22g 23ba 3tho 4ri 3vo 24cen 4ul4 3dio 3ers 3te 25tra 2ct5a 2f4f 35ti 3t4 2ght5i 2k5e 2l4a 2n4j 2s4l 4o 35ter. 7s 2t4ur 35res 3ch4 2v4a 3oc4 2z5en 1jam2 2ur5i 1k5ar 3if 4l 1land5 2et4 1mater4 2or5ti 1ne4 3l5li 3rv5a 2i3ki 2ov3 1o2mo 23la 3sp 24di 3fa 25bil 4lem 2b4l 3ser4 2e4c 2is5i 2l4i 2m3al 2p5i 2r3ma 34ia 5s 4t 35di 3a4t 2s4o 2t1a 2u5v 2v3el 3a4l 3e2 4l5e 2w3l 35er 1pil4 2la4 2o5la 3in4 3s4 2ri4 1re3m 34i 3s5tr 1s2c 23cot 3ib 4ng 4v 25ifi 2ec4te 2i2t 2olu4 2ta4 3il4 2ur4e 1t1al 4t 22i 23age 4st 4ti 3ing 4sm 5t 4z 3ral 4il 24ariu 3ib 25and 4th 5iv 3ilati 4ng. 3ress 2ab4u 3n5eo 2end5en 3r5nat 4n5al 2h2 35ine 3er5 2i3p 3c4u4 2oni4 2ra3d 3ol5ler 2ub5 3p5li 1u1a 3me 3tr 23en 3i 3tat 24is 3to 2d5i 2g4a 2ltim5 1ve2 3l3 3n4e 45o 3rs5an 2i4t 2oc5at 1win4 2om4 1ym5it 2th4 1zy4 0o1cl 3r 3y 2et 2h2 2j 2lia 3o 2ma 2nio 2pa 3ha 4y 2sc 2t2o 2vis 2zo 12cle 2do 3u 2ga 3ri 3u 2i4d 2mac 4l 3o4n 4u 2ne 2p5ov 2sch 3et 2v5os 13act 3g 3les 2bla 3ra 3us 2cad 3hon 2dent 3ro 2elec 3r 3v 3x 2gam 4s 3i 2ha 3e 3o4 2ic. 3ng 3sm 2leo 4p 4st 4u 3ice 4er 3os 3umi 2mat 3eri 3ia 2neo 2opt 2p2it 2sec 3ia 4er 3oph 3pec 2tap 4x 3iva 2zyg 14c5ativ 3ab 3ea 2d1ie 3uct. 6s 2et. 2ful 2gio 3ot 3ro 2lack 3ona 2mab 4ne 3oi 4s. 2pab 3he 3oi 2sci 3is 2ted 3orn 4u 2u2 2ver. 2x 15ace 3lit 2bol 4t 2calli 3hu 3yt 2deg 4nd 3yt 2ee 3q 2gey 3yr 2lali 3if 4na 3unte 2nas. 3ig 3ota 3us 2pali 3ec 3hil 2quial 2rai 3oo 2ske 3on 3tome 2ta5v 4lit 3herm 4or 3ia 4ll 4vi 3one 2var 2way 1ad5er 4i 2k5er 2l4i 35in 2n4t 2p5i 2r4se 35er 2st5er 2t5a 4ee 5r 1b1li 22i 23ing 4t 3oc 3ul 25t 2e4l 2rom4 1c1to 22a 3te 25ag 4to 3uo 2en5o 3ss4i 2h4e 35in 3ro4n 2i3ab 34al 2re3 2t2 2u4lu 3m4 3s5si 4s4 3t5r 2yt5o 1d1is2 23al. 3ica 4ga 3li 3ul 24il 25it 3olo 4us 3ru 2e4c 4ga 3s4 2is5ia 2u5cer 1e3a 3o4p 24bi 3d 25cu 3ic 2lli4 3o4 2p5 2s3t 2t3i 34r 1flu4 2un4 1g2na 24sh 25ar5 2en1 2oni4 1hab3 2er4er 2y4 1i4c 3o 3t 25ch 3ki5 2g4 2l3er 35i 2n3de 34t5er 5r 2t4al 3h4 1k3l 24ine 25u 1l1er 3or 4u 22it 23ica 5s 4ng 3mi 3oid 3us. 24an 3lope 4yi 25ast 3ch 3eci 4fi 3iciz 5k 4d. 4es. 4p4 2a4c 3n5d 3t5er 2e2c4 34on 2i2e 34f3e 35go 4os 3s4 2le2 3im3 2on5el 2y3ph 1m1i 22it 3na 23ena 24be 3ie. 4ny 25ony 3pil 2ast4 2e3li 34d 4g 3g5a 3n4t 2i2c 3c5r 3l4 3ss4 2me4 2ni3 2oli3 3t5iv 2pt5er 1n1c 3ee 4t 22z 23ai 3der 4r 3ess 3ies 4f 24cho 3gu 3id 3ter 4re 25ativ 3dy 3ell 3iar 3odi 4i 3ur 2a4d 3st5i 2cat3 2d5ent 2ec4r 2g3at 2ic5a 4al4 2k4s 2o3s 34mi 2s2 2t4r 35ane. 3i5fi 3on5 2vo5lu 1o1i 22p 3t 24le 3m 3se 2f3er 2k3er 4i 2l5ie 2n3i 2p4ie 2st5er 2t3er 2z5er 1p1er 3i 3u 22pl 3ta 23ies 3ran 25hol 3ing 3ony 4ri 3pli 3rop 3so 2a5ra 3th5 2ens4 2h4ie 3y5la 2last4 2ol3i 3n4 3un4 2rac4 3e4 3o4l 1r1a 3i 3ou 23ei 4sc 5s 3ia. 4f 3n4a 4it 3one 3thi 24ch 3du 3fr 3sc 4ey 4ti 3thr 4it 4or 3un 25ado 4l 3ead 4ste 4tt 3gn 3ion 3ose 5o 3tes. 4ra 2a4g 3m4 3n3e 3tor5 2b3in 2ch3i 2e3f 4g 4sh 34v 35ar 4ca 3o5l 3st5at 2i4ci 4no 35cid 4ga 3en4 2k5a 2m1i 2rel3 4s3 2t3an 5t 4er 4iz 4re 2y5p 1s1in 3pi 3ur 23al 3opo 3til 24ca 4e 3sa 4it 3tar 25enc 4o 4u 3ide 4f 3tee 5n 2a5i 3r5 2clero5s 2e5g 3c3u 3ns4 3r4 2i4al 5n 2s5ar 2t3or 35age 4ica 3en5t 1t3a4g 4m 24anic 4tio 3iv 25esta 2er4m 2h5erin 3alam5 3erm5a 2uri4 2y3le 1u3et 3m 25br 3ca 4o 3ga 4i 3san 2b2 2d5i 2g4 3ht5i 2l4t 3t5i 2n2d 33tr 35gin 3d5a 5el 2p5li 2r3er 2ss4 2t5ish 2v5a 1v4ete 25eling 2a3le 2er3b 5s 2id5en 3s5o 1w1el 3i 23ag 4n 25ha 3in 3sh 4l 3y 2d3l 34i 2el5li 2hith4 2i5ne 2s4 1x3i 25o 2ic5ol 1y5a 2s4 1zo5i 0p1c4 2f 2si 3t 2ted 3u 12ie 3l 3tu 2l2 2t3in 3ar 13eron 2rese 3oc3a 2sac 3h 2til 4se 14als 2ee 3ri 4y 2iest 3nn 3s. 4c 2ly 2o2n 2pene 3led 2tad 4n 3r 2u4m 3n 3s 15ato 2d2 2g 2ical 3fie 2oxi 2pler 5t 2riol 2sin. 2tena 4t 3ie 4si 3om 2u5tis 1a3gan 3lo 3pe 4y 3roc 5l 3ter 24pa 25dou 3lan 3tricia 3vil 2c4te 2d4r 2es4 2g4ati 2in2 2l3in 2n1e 33i 35ac 2p3u 2r3l 35on 3a5s 2s1t 34tin 3s5ive 2t4ric 3i4n 2u3p 3l5e 2w5ki 3k4 1e2du 3f 3ti 24co 3wa 25leo 3on 2arl5i 2c4tu 2d3is 2l5v 2n4at 4ic 35dr 4u 3d5er 3s5ati 2r3v 34os. 35tin 3cent5 3em5i 3t5is 2s4s3 35til 2t3en 4r 35all 1h1is 22an 3l 23et 3ou 25al. 3esi 3oriz 2a5ged 3nt5i 2e4 2i4n 35th 2os3p 2u5i 1i3co 3lot 24cr 3pe 25eti 2ct4 2g3n 2ll5in 2m2 2n4e 35et 2p4a 2r4t 35ac 2s2s 34tr 35til 3s5a 1la5no 4t4o 3nt5er 3s5tici 2u2m 3m4be 4b5er 1nos4 1o1te 23ca 24ly1 3pa 25lemic 3ple 2is5i 2ly3s 2m4e 3an5 2n4ac 4ce 4i4e 35ta 2r3ea 4p 35tie 3i4f 2s1s2 2ult5e 3nd5er 3t5er 1par3 4at5 2et3 2h4 2i4c 2ress5o 3ob5a 1ra5d 3c1 3r4 2e1d 35mat 4scin 3b3 3f5ere 3l5ate 3n3 3s3a 2i4es 4os 3ng5er 6i 3s5in 3v2 2o1l 33bo 4r2 4th 34ch 3n4a 3ph5e 4yl5 3s4i 45tr 1sal5t 2o3m 2ul3i 1t3ab 24ic 4ne 25arc 3enn 1u3pi 3tat 4r 24lar 25be 3er 3lar. 4is 2b1 2c4 3h4 2di4c 2ff5er 2m4o 2n2t 33i 34a 35gi 2r3c 35b 2sh4ie 1y3e 25t 2r3e 0qu4 2a5tio 0r1b 2c2 2f 2g2 2j 2la 3e 3o 2mu 2nis 2q 2t4ic 4o 3ed 3u 2v2 2w 12abo 3cu 3d 3se 2ba 3e 3in 3os 2ces 3l 2dar 2e 2ge 2i4v 3sp 2k 2mal 3ic 2n2 2od 3p 2p5ou 3h 2sal 4n 3e 2tin 4z 2ud 2ve 2z 13bel 2cheo 4it 2dens 2emp 3sq 2geo 4r 2ket 4y 3ier 2l4ic 3ine 2mac 3oc 2nac 3el 4ss 4t 4y 3ic 3oc 2pent 3hol 3u 2ri 3yi 4m 2sea 4c 4t 3ha 4i 3io 3u 2tar 3el4 3ina 4ti 2ven 4st 4t 4y 14andi 3s5te 4k 2bag 3es 3um 2cele 3her 4in 3le 2d1an4 3es 3ie 3ol 2e1c2r 3a. 3ndi 4i 2gag 3ene 2icl 3le 3mb 3net 4o 2lit 2m3ati 3anc 5o 4ri 5y 3ing. 4te. 2oled 3pr 3sa 3ut 3w 2reo4 2sag 4r 3hie 3il 4t 3us 2tare 3edl 3hene 3icl 3us 2ube 3f 3me 4i 2vanc 15amn 2bine 2clo 2dam 3e4l 3ig 2eau 3brate 3m. 2gee 2hel4 2it5r 2kas 3ell 3iest 4n. 5s 2lins 2m2id 3a5tol 4d 3ig 2nad 3ia 3og 3ut 2onme 3pte 2ru 2salis 6z 3i2a 4e 2tend 4rer 4t 4u 3iet 4la 5l 1a3ba 4ol 3gr 3ly 3mu 3nia 4oi 3so 3zie 24de 3tos 25culo 3ist 3nee 3tap 5t 4oc 4ui 2c4a 35ula 2d4ine 2g5ou 2n2t 34du 4gen 35dish 4ted 3t5in 5o 2p5to 3ol5 2r3ef 35ia. 3e2 2s2 33c 3s5a 5in 2t3if 4ur 34in. 35eu 4um 3h4e 2v3it 35ai 4eli 2wn4 1b1an 22i 23ali 3ent 2ar3 2e5c 3l5o 2ic4 45u 3t1 2u5t4 1c5ti 2a4s 3nt5 2en5er 5tena 2h3al 4is 34ier 35ard 5te 3a3i 2i5nog 3l4 3s2 3z4i 2olo4 2rit5 5i4 2t4 1d1is2 22in 23ing 3li 24an. 25ess 3ian 3ler 3ous 2i3o 1e1de 4r 3in 3la 4e 3pe 3q 3t2o 3v 22fe 23af 4g 4ni 3cal 4e 4ha 4u 3dis 3fin 3gre 5o 3if 4s 3lia 3oc 4li 3pin 4le 3r2u 3scr 4el 5m 5r 4pe 3ten 4ra 5e 4u 3un 24dol 3per 4re 3t4er3 25alt 4mb 4nt 4sc 3gali 4ra 3lig 3num 3ola 3ph 3rea 3sit 4tal 5u 3term 4on 4ri 2a4 3ct5iv 3s3o 2b5uc 2c4ce 4t3r 3ed5en 3i5si 2e3m 3d5i 2g3ri 4ul 2i4 3t3 44i 2l3ic 4li 3i4q 2m5ac 5to 4ul 3an4d 2n4es 4it 4ter 35at 3a4 3e2 3ic5 2p5id 2r4a 3e4 2s5ist 3t5er 2ur4 2v3el 3i4t 1f4l 2u4m 1g5li 2al4 2u5f 1h2 2e5ol 2os4 1i2es 3ma 23am 3bo 3col 3er 3o 3ton 24cra 3op 25ap 3cli 4or 3el 3gam 3l4a 3or 3p2a 4ie 3r 3vall 2ca5tu 3h5om 3k4en 2d4al 4e 2f5tie 3t5er 2g5ant 2ll5er. 5ings 2m3at 35an4 3a4g 3en4 2n4e 4s 4t5er 3g5ie 3k5er 3s5i 2o4g 2p5lica 2s4c 4is 4pa 5e 35ter 2v3en 4il 34al 35eli 1k1er 25ati 3eni 2s4me 1lat3 1m3ing 24as 3ica 4e 2a5ce 4toc 2e2a 2il5 3n4e 2ol4 2u3li 1n3ab 4te 3in 4st 4z 24ine 25ar 4tin 3edl 4st 3ib 3n 2i5v 2t4 2uc4 1o1fe 3no 3te 23cu 3do 3gn 3ic 3la 4y 3mit 4u 3pel 3tat 4u 24be 3ter 25br 3mel 3nate 3sol 4tat 2b3le 2dy4n 2id3 2l5ite 2m4p 3ant4 3olec5 2n4ac 4do 4ton 35ch 3g5i 2o4 2p4ine 2r5d 2s4ti 35tit 3i4a 2u5sel 3l3 3nd5er 2w3er 1p3at 3ing 25er. 3is 2ass5in 2e2 2h5e 2ol3a 2re4 4t5er 1ra4h 3n5gi 3p4 2e2l 2he3 2i4fy. 4os 3c4 4u4 3n5ge 2o4t 3b3 3g5 2y5 1s3er. 5s 3ib 4ng 4v 25li 2el4 4l5 2tor4 3rat4 2wear4 1t2 23ab 4ge 3c 3eni 3ing 4v 3li 25ily 3let 3rid 3si 2a4g 2h2i 33ri 35ing. 2i5tu 3l5le 2o5l 2wis4 1u2l 3p 23a 3in 3pu 3tal 4i 24ce 3more 25net 2b3r 2e4l 2is5i 2n2d4 4e 34cl 4g 4t 3cu4 5l5 2p5lic 2r4i 2s4p 4t5u 35tic 3t5at 5ee 1v5er. 5s. 2el4i 3n4e 2i4t 1y2t 24go 25er 2m4b 2p5a 2th4i 0s1ca 3e 2is2 3t 2j 2lat 2n2 2pl 2r 2sa 3el 3ic 4f 3o 3u 2th 3u 12a1t 2co 2es 2h 2ine 2k2 2le 2na 2o2p 3l 3na 2pid 4n 3o 2tou 2y 13abl 3ct 3p 2hon 2icat 2ket 3ier 2let 3it 2man 3en 2ory 2pha 2s2it 3ent 3ia 2tas. 3ero 3i3a 4cu 14al4t 3n4e 2bei 2ced 3oi 2eam 2id 2one 2ply 3y 2sine 3n 3ore 2tale 3eb 4c 4dl 5n 4rn. 3ha 4u 3ily 3oe 4se 3ray 3ud 3y 2u2m 3rg 15ativ 4ory 2esta 2kar 3ey 3iest 2lea 4y 3uc 2oriz 2pero 3ier 2sam2 3eng 4ri 4u 2tiz 3orat 1a2l 3te 23lie 4u 3vou 24g 3m 25lac 3min 2c4q 4te 2d5i 4o 2in4t 2m5o 3p4 2n3a 34ded 35gar 4if 3t5ri 2p3r 2r5s 2s3s 3sem4 2t1u 2u5ci 3r5 2vi2 1be4s 2y3 1c2 2a2p 35len 3r4c 3v3 2h2 2id5 2of4 1e2a 3co 3p 23lec 24da 25rene 3sh 2a3w 3s4 2c4a 35an 3on4 2d4it 2i3g 2len5 2m2i 34o 3i5d 2n5g 4sati 5ori 3t5ee 2o5log 2p3a 4ti 34si 2r4an 4to 2v3en 2wo4 2xo2 1fact5o 2i4 2or5e 2ran5 1h1er 23io 24abi 25et 3iness 2il5li 2ys4 1i3nus 24all 3cu 3de 3ers 3g 3pr 3te 25cul 3nol 3o5s 2ast5 2d3en 35eri 3e5l 2f4 35f 2m4ply 2n3i 35et 2st3a 5o 2t5om 1k5ily 4nes 2e2 2y3l 1lang5i 3v5eri 2o3c 3v5 1mas4 2i3g 2o4d 2u5tatio 1o3lic 3mo 3vi 25lan 3mete 3th 2d3o 3y4 2l3a 34er 3v5er 2ma5to 2n5at 4or 2r3o 34it 2s4 2v5e 1p3ing 25id. 2ast4 2ens5a 3rs5a 2h2 2i5ni 3c5ul 3l4l 3tal5 2le2 2on5gi 2ru5d 1re2 34s 3g5 3p5u 1s1in 23er. 5s 3m 3w 24in. 4s. 4vi 25li 3po 2ent5er 3v3 2ol3u 4u4b 3r5ial 1t2 23c 3ing 3ler 4i 25est 2a3bi 3b2 3nt5iv 2e2 35ar 5t 3r4ia 2il5ler 2on4ie 4e3 3r5ian 2re4 4p3 3u5d 2u4m 3r4e 1u3et 3pin 24b1 25an 3ing 3pe 3su 3z 2bt2 2ct4 2d4a 2f3f 2g3 2i5c 2m3i 2n4a 2pra3 2r3c 4pl 34as 1vers5a 3s4 4t5i 1w2 2ell5i 1y1c 24bi 3ce 4hr 3d 25pho 2n5e 2r5i 0t1ca 2ic 3n 2la 3i 2or 2w 12abo 3lo4 2ici 2rie 4t 3ot 2sc 2ty 2wi 13asm 2ego 3sq 4s. 2g 2ic. 3d. 3ris 3tis 3ve 2ous 2p 2tab 3ed 3i 3ler 4i 3os 2wa4 3it 3o 14a3ce 3is 3lia 5n 3ne 3teu 4o. 3x 2ed 3rag 5to 4in 2her 2icity 3da 3ll 4t 3nt 3str 2nere 2rod 3uc 2sil 2tere 3upe 2uran 15ade 3niz 3wa 2enm 3sses 2herd 3ill 2ids 2ricl 3oto 2tan 4s 3erer 4st 3oi 4r 2zia 4e 1a3bol 3chy 3ly 3sta 24bou 3cid 3pa 25blem 3chom 3dor 3gog 3lep 2d2r 34i 2e5n 2f4 2ge5o 2l2c 34l3a 35ent 2m5ari 3orph5 2n5at 4ie 3d5er 3t5an 2r3n 35ia. 3k5i 2s3i 34t 3t5i4c 2t3ut 34ou 4r 2u3to 2wn4 1cas4 2h5ett 4u 1e2g 3l 3o 23cr 3pe 3reo 25cha 3d2a 3mon 3nog 2g1r 33u 2i4 2l5iz 2m3a 2n4ag 3t4a 2o5l 2p5i 2r3eb 4ia 5t 35ec 4id 5f 5orit 4k 4no 3a4c 2s4t 35tu 3i4 3t3a 45er 5in 5or 2t1r 3i4 3r5o 2w3ar 1h3ern 5y 3oli 24is. 3mi 25al. 3eas 4rc 3lo 2a4 3l3m 2eo3l 2ys4 1i3ab 3col 3die 3fe 3oc 3pli 3tra 24ka 3let 3q 25omo 3plex 3qua 3t4an 2c1u 35as 3i5ar 2gi5o 2l4l5ag 2m1a 2n3et 4ue 34te 35ted 3g5ing 3t5er 2ol3a 2s2t 34c 3h5i 2t5il 3h4e 2v3is 35all 1lant4 2in4 1met2 2o4t5 1o1b 23s4p 3tem 3war 24mog 3pos 25do 3ly 3pia 3rad 3str 3talis 7z 2as4 2d4i 3e5c 2l4l 3u5 2m3ac 34b 35os 3a4n 4t5ol 2n3s 34e 35ea 2p4e 2r4q 35er 4oi 4p 3i4as 2s4t 2t5u 2u4f 1r2 2a4co 35q 4ven 6rs 3rch4 3v5est 2e4mo 35pr 3n4 4d5i 3s4s 2i3li 4me 35fli 3fu5ga 2o1v 33sp 34pha 35f 2u3i 2ys4 1s2i 24h 2tay4 1t5s 2a4 2i3tu 3tu5di 5d4 1u1a 3i 24al5li 3bin 3is 3ne 25bu 3den 3en 3rac 2ari4 2d5ie 2n4a 35it 2p5let 5ic 2r4d 4n 3b3a 3f5i 1wi5li 2on4 1y4a 3let 25mi 2l5i 0u1al 2b2i 2c2a 2la 3en4 3o 3u 2ma 3i 3u 2nic 2ou 2pat 3e 3h 12ag 2do 2ic 3z 2m5if 2pr 13fl 2line 2n2er 2os 2sad 2tane 3ie 4o 3u 14bicu 2cend 3h 3om 2der 2ed 2fo 2go 2lab 2m3ing 3ic 4ned 3ora 4s 2n3a4 2po 2r 2s1in 2t1ra 3ere 3o5s 3ul 2va 15chr 3um 2dac 3inis 4tio 3oi 4r 2lat 3ee 4nt 3iti 5y 3om 2mas 2oros 2pee 3id 3ol 2quet 2ri5cu 2teo 3ini 2vin 1a3ci 25h 3lu 3tern 2n4o 3t5is 6t 2r2d 33a 4i 34t5i 35ters 3i4n 1b3lin 3ra 25bly 3lo 2a4 1c2tr 23l 3ub 25ul 2cen5 2o5t 1d1al 23ied 24e 3g 25ep 3on 2ev4 2i3o 34cin 1e4t 2b4 2n4o 4ter 2r3a 2s4s 35tri 3t5rat 1f2 2t4 1g2ni 23ul 4ra 25lif 2a4c 1hem3 1i3al 3lib 3vo 25pr 3val5 2cent5 2d5o 2l4a 4t 3d5er 2n4s 4ta 3c5u 3t4 2s3er 34t 3ti4 2t5er 1l1v4 22fa 3i 23ca 3ing 3m 3sif 24bo 3ch 3ev 3ia 3l5ib 4at 4is 5t 3po 25ard 3ish 2et4 2p5ing 3h3i 5o 1m2bi 3p 23am 24bar. 3pa 2ar4 2en4t 2i4fy 35lia 3n4ar 2p3er 35li 4te 3t4 2u4lo 1n1 22ce 3i 3ti 23ded 4o 3in 4st 4z 3kn 3s4 3us 24ae 4s. 3dal 4ie 4us 3ie 4ne 3nag 25ab 3ket 3o 3r 3sh 2abu4 2de4t 4ter5m 3i4c 2ho5li 2i1v 33so 35p 2k5eri 2til4 2u4 1o3de 25tatio 2dent4 1p3ing 2er3 2re4 1r1a 3e2t 4r 3i 3m4 3o 3te 3u 22c 3f 3s 23ea 4rs 4tt 3fa 3sh 3the 24du 3ie. 4li 3va 25den. 6i 4ie 3ee 3ifie 4on 3lie 3o4m 4t 3ta 4es 2a2g 34ci 3s5 2b5ing 2c3a 2i4os. 3l4 2l5er 4ing 2n3al 4er 35s 2o4d 3ti4 2pen5t 3h4 2s3or 35al 4er 2th2 3i4 1s1p 3to4 4r 23ag 4l 4t 3tac 24ap 3can 3pa 3tre 25ian 3tan 4ici 3uri 2h5a 2il5 2k5er 2s4e 2t3il 34ic 35ig 2ur4e 1t2i 3o 23ing 4st 3le 24tone 25eni 3ism 3sm 2ch4e 2li4 2s2 1u4 1v2 25eri 2e2 3n3 1x2o 1y4a 25er 0v1al. 2ell 13eler 2ism 3ty 2ure 14ad 3t. 2ella 15a4so 2en5ue 3rie 2ilise 5ze 3niz 3tie 2ra4 3i 3o 2ver 3i 1a1ca 24ge 25ceo 3lie 3mo 2cu1 2g5r 3er4 2l4ise 3i2 2m4i 2nta4 2r4is 2s5el5 3t3a 2t4ina 1e1ne 23g 25line 3nia 2ct4 2l3at 4li 35ler 4opi 2n4al 4do 4tr 3t5o 2r3ei 4m4 34ne 35ea 3de5v 1i1b4 22t 23tal 4u 24atr 3ca 3l 25cari 3om 3rid 3tel 3zo 2c2 3e3r 2gn3 2l3i 35lin 2m4 2n2e 34ac 35ta 3t4 2ol3 2r3u 3e4 2t1r 32a 2v5al 4or 1o2l 23tar 25litio 3rac 2l4ubi 3v4 1r4 2ot4 0w1b4 2m 13al. 4s 2dr 2la 2to 14bon 2ed 15c 2die 2est. 2f 2hid 2ster 2te 1a1te 2g3o 2is4 2ll5er 2n5gli 3k5er 2r4f 4te 35ded 4thi 3d5er 5r 2s4t 3s4 2v4ine 1e4b 2ight5i 3r4 2l3i 34izi 4li 3iz4 2nt4 2s4 3t3 1h2 1i2 25er 2d4e 2ll5in 2m2p 2n2e 34tr 3g5er 2th5eri 1l1er 3i 24ie 1ol4 35ver 2n2t 2rd5i 2tch4 2un4 1p5in 1ra4 1s5ing 1t4 1y2 1z4 0x1a 2ec 3m 2h 2i 2o 2s2 2t2 2ur 12ag 3s 13agg 3mi 2c4 2en 3r 2ia. 3o 2p 14ach 3de 2ias 3me 3t. 4s 2ode 3s 2ted 3h 15edl 4n 3g 2ige 2om 2us 2w 1a5met 2n5d 3o4 2s5p 1cav3 2or5 1e2d 24 25cutio 2c3r 3ut5o 2n4op 2r3o 34g 1hort4a 1i4c 3p 2m3a 3et4 1o4mat 3n 2trop4 1pel4 2o5n2 3un4 1tens5o 3r3i 44m3 4n3 2i4 2ra3v 45d 3e4 1u4o 2r4b 1x4 1y3t 2s4 0y1a2 2d4 2er 2g 2h 2i 2me4 2o2 12cos 2ph 3r 13cho 2ee 3n 3st. 2gl 2in 2men 2rag 2s2c 3h 2u 2w 14chose 3oli 5l 2drou 2p1i 3eri 5o 4t 3ox 15ac 2chede 2ett 2f 2met 3ia 2pere 3u 2rig 1as4i 1b2i 1c1l 2a5m 2h5is 2lam4 2om4 1da4 2er4 2ro5s 1el5o 2s5te 1gi2 35a 2o4i 1l3os 25ou 2e2 2in5de 2lab5i 1m4pha 25in 2ot4 1n1 22e 23er 24ci 3gol 3y 25ap4 4st 2ago4 3nd5 2d4 2g4 2i4c 1o3d 24gis 2un4 4g5 1p1n 24si 25al 3ri 3syf 2er3 2h3i 34e 2o1 2t3a 1r3at 3i4t 4c 4s 24r 3s 25olo 3u 1s1ic 3t 23in 24so 3to 25ag 4t 2i4o 2o5 1v4 1z5er 2y4 0z1a1 2i 12ie 13et4 2ing 2ler 3i 2zar 3ie 14as 2is 15eng 2s 2zas 3ot 1a2i 24bi 3te 1d4 1e4d 2b4 2n4a 2r5a 1i5m 2b5 2n4c3i 3g5i 1o3an 3ol 4n 25op 4ti 3p 2t2 1z2 2o3";

const exceptions = "uni-ver-sity uni-ver-sit-ies how-ever ma-nu-script ma-nu-scripts re-ci-pro-city through-out some-thing";

/** `hyphenate` function for British English (leftmin 2, rightmin 3),
 * for the `hyphenate` option of justify(). Compiles lazily on first use. */
const hyphenateEnGB = createHyphenator({
  packed,
  exceptions,
  leftmin: 2,
  rightmin: 3,
});

//#endregion

//#region auto-languages

/**
 * Which hyphenation patterns a paragraph's language wants, and how to get them.
 *
 * Three answers, and the difference between them is what decides whether a
 * group can be enhanced synchronously. British English uses the inlined en-GB
 * patterns and costs no request; another bundled language, other English and
 * unlabeled content included, costs one dynamic import of a sibling file; a
 * language justif does not bundle gets
 * no hyphenation at all, because wrong-language hyphenation is worse than none.
 *
 * Only `auto.ts` imports this; it is bundled into the drop-in rather than
 * shipped as its own file.
 */

/**
 * A word splitter, in the shape `justify()`'s `hyphenate` option takes.
 *
 * @typedef {(word: string) => string[]} Hyphenate
 */

/** Languages with a bundled pattern module (dist/hyphenate/<id>.js). */
const BUNDLED = new Set([
  "ca", "da", "de", "el", "es", "fi", "fr", "hr", "hu", "it",
  "nb", "nl", "nn", "pl", "pt", "ru", "sk", "sl", "sv", "tr", "uk",
]);

/**
 * BCP 47 tag → bundled module id. "en-gb" means the inlined en-GB
 * hyphenator; null means hyphenation off (unbundled language).
 */
function moduleFor(lang) {
  const norm = lang.toLowerCase().replace(/_/g, "-");
  // Unlabeled content defaults to English — the pragmatic drop-in choice.
  if (norm === "") return "en-us";
  if (norm === "en-gb") return "en-gb";
  if (norm === "en" || norm.startsWith("en-")) return "en-us";
  const primary = norm.split("-")[0];
  if (primary === "no") return "nb"; // plain "no" → Bokmål patterns
  return BUNDLED.has(primary) ? primary : null;
}

/**
 * How a group gets its hyphenator — and whether it has to wait for one.
 *
 * @typedef {object} Hyphenation
 * @property {Hyphenate} [hyphenate]
 *   What to enhance with right now: the inlined en-GB hyphenator, or
 *   undefined for a language with no bundled patterns (spacing only).
 *   Present, possibly undefined, exactly when `load` is absent.
 * @property {() => Promise<Hyphenate | undefined>} [load]
 *   Present only for a bundled pattern module, which nothing — not even a
 *   render-blocking script tag — can supply without a fetch. Resolves
 *   undefined if the load fails, which is spacing only.
 */

function hyphenationFor(id) {
  if (id === null) return {};
  if (id === "en-gb") return { hyphenate: hyphenateEnGB };
  return { load: () => loadPatterns(id) };
}

async function tryImport(specifier) {
  try {
    const m = (await import(specifier));
    // Each language module has exactly one export: its hyphenate function.
    return Object.values(m)[0];
  } catch {
    return undefined;
  }
}

async function loadPatterns(id) {
  // Resolved relative to the DROP-IN BUNDLE this file is compiled into —
  // dist/auto.js, so dist/hyphenate/<id>.js — present wherever the whole
  // package is served (npm CDNs, node_modules). The specifier is built as a
  // plain variable so bundlers (esbuild included) keep the import dynamic
  // instead of trying to glob-resolve it.
  // Bare package CDN URLs (https://cdn.jsdelivr.net/npm/justif) serve this
  // module in place WITHOUT redirecting to its file path, so a sibling-
  // relative import would resolve a directory too high (/npm/hyphenate/…).
  // There the module's own URL *is* the package root — checked FIRST (by
  // the URL not looking like a .js file) so the common case never logs a
  // 404 in the adopter's console.
  const base = import.meta.url.replace(/[?#].*$/, "");
  if (!/\.[cm]?js$/.test(base)) {
    return tryImport(base + "/dist/hyphenate/" + id + ".js");
  }
  return tryImport("./hyphenate/" + id + ".js"); // undefined → spacing only
}

//#endregion

//#region auto-options

/**
 * The drop-in's declarative configuration surface: `--justif-*` custom
 * properties read off each candidate paragraph's computed style.
 *
 * Pure by construction — the caller supplies the values, so nothing here
 * touches the DOM. Only `auto.ts` imports this; it is bundled into the drop-in
 * rather than shipped as its own file.
 *
 * Values are ordinary CSS: keywords, percentages, and the plain fractions the
 * JavaScript API takes — `33%` and `0.33` are one configuration, not two.
 * `auto` selects the library default, `none` switches a feature off, and
 * anything unparseable is reported and falls back to the default — the same end
 * state CSS itself produces for an invalid declaration.
 */

/** Every property, in the order the grouping key serializes them. */
const CSS_PROPERTIES = [
  "--justif-hanging-punctuation",
  "--justif-hanging-characters-start",
  "--justif-hanging-characters-end",
  "--justif-protrusion",
  "--justif-expansion",
  "--justif-expansion-method",
  "--justif-tracking",
  "--justif-last-line-min-width",
  "--justif-last-line-fit",
  "--justif-space-stretch",
  "--justif-space-shrink",
  "--justif-rivers",
];

/**
 * @typedef {(typeof CSS_PROPERTIES)[number]} CssProperty
 */

/**
 * `@property` syntax per property, for the registration the live-update path
 * installs. Registration is what makes these transitionable — the change signal
 * — and it also makes them computed values, so `calc()` and the CSS-wide
 * keywords start working wherever it is supported.
 *
 * A consequence worth knowing: once registered, a value the syntax rejects never
 * reaches the parser at all. The engine substitutes the inherited or initial
 * value first, exactly as it does for every other property, so `invalid` below
 * only ever reports values that are the right TYPE but out of range.
 *
 * `true` and `false` trail each list as aliases of `auto` and `none` — see
 * `canonicalKeyword`. `false` appears only where `none` does, so a property that
 * has no "off" state has no `false` either.
 */
const PROPERTY_SYNTAX = {
  "--justif-hanging-punctuation":
    "auto | line-end-only | first-line-and-line-ends | all-line-edges | none |" +
    " true | false",
  // The only two properties registered `*`, because their value is a quoted
  // STRING — the set of characters hanging punctuation treats as marginal —
  // and the `@property` grammar has no string type. `*` costs the pre-parse
  // rejection the note above describes, so a malformed value reaches the
  // parser instead of being substituted away; it is reported there. What `*`
  // keeps is the change signal, which is the half that matters and which
  // `allow-discrete` supplies for a non-interpolable value (verified in all
  // three engines).
  "--justif-hanging-characters-start": "*",
  "--justif-hanging-characters-end": "*",
  "--justif-protrusion": "auto | none | true | false",
  "--justif-expansion": "auto | none | <percentage> | <number> | true | false",
  // ExpansionOptions.method. `font` is the default and `auto` means it.
  "--justif-expansion-method": "auto | font | scale",
  "--justif-tracking": "auto | none | <percentage> | <number> | true | false",
  "--justif-last-line-min-width":
    "auto | none | <percentage> | <number> | true | false",
  "--justif-last-line-fit": "auto | <percentage> | <number> | true",
  "--justif-space-stretch": "auto | <percentage> | <number> | true",
  "--justif-space-shrink": "auto | <percentage> | <number> | true",
  "--justif-rivers": "auto | none | true | false",
};

/**
 * @typedef {object} ParsedOptions
 * @property {LayoutOptions} options
 *   Only the fields the author actually set to something non-default.
 * @property {string} key
 *   Canonical identity of the resulting configuration: paragraphs sharing it
 *   can share one controller. Empty when nothing was configured, so an
 *   unconfigured page keeps producing exactly one controller per language.
 * @property {Array<{ property: CssProperty; value: string; }>} invalid
 *   Declarations that could not be parsed, for the warning channel.
 */

const NUMERIC = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/;

/**
 * `true` and `false` are the JavaScript API's spellings of these switches, and
 * they mean exactly what `auto` and `none` mean here — so accept them rather than
 * make anyone arriving from the JavaScript docs learn a second vocabulary for the
 * same two states.
 *
 * Aliases, not extra states: `false` is therefore rejected on a property with no
 * `none` (a spacing limit, the last-line fit), the same way `none` itself is.
 */
function canonicalKeyword(raw) {
  if (raw === "true") return "auto";
  if (raw === "false") return "none";
  return raw;
}

/**
 * Fractions serialize at fixed precision so that float noise cannot fragment
 * groups: 1/3 and 0.33333333333333337 must not become separate controllers.
 */
function serialize(value) {
  return value.toFixed(6);
}

/**
 * A percentage, or the same thing as the plain number the JavaScript API takes:
 * `33%` and `0.33` mean one fraction and produce one configuration.
 */
function parseFraction(raw) {
  const match = NUMERIC.exec(raw);
  if (match === null) return undefined;
  const value = Number(match[1]) / (match[2] === "%" ? 100 : 1);
  // Negative limits are meaningless here, and registration cannot reject them:
  // both `<percentage>` and `<number>` admit a minus sign.
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value;
}

/**
 * A CSS string's value: outer quotes removed and escapes resolved, so that
 * `"\\2E\\2C\u201D"` and `".,\u201D"` are one set. Undefined when the value is not a
 * well-formed string — with `syntax:"*"` nothing rejects that before we see it.
 */
function parseCssString(raw) {
  const quote = raw[0];
  if (raw.length < 2 || (quote !== '"' && quote !== "'") || raw.at(-1) !== quote) {
    return undefined;
  }
  const body = raw.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "\\") {
      out += body[i];
      continue;
    }
    const hex = /^[0-9a-fA-F]{1,6}/.exec(body.slice(i + 1));
    if (hex === null) {
      // A backslash escapes the character after it, including the quote.
      i += 1;
      out += body[i] ?? "";
      continue;
    }
    const code = Number.parseInt(hex[0], 16);
    // CSS Syntax §4.3.7: zero, surrogates and out-of-range hex escapes all
    // decode to U+FFFD — the string stays well-formed.
    out +=
      code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff
        ? "�"
        : String.fromCodePoint(code);
    i += hex[0].length;
    // A single trailing whitespace terminates a hex escape and is not content
    // — any whitespace, not just a space, and CRLF counts as the one newline
    // it is. Registered `*` keeps the author's own spelling, so a tab written
    // here really does arrive as a tab.
    const after = body[i + 1];
    if (after === " " || after === "\t" || after === "\n" || after === "\f") i += 1;
    else if (after === "\r") i += body[i + 2] === "\n" ? 2 : 1;
  }
  return out;
}

/** A set's canonical spelling: sorted, deduplicated code points. Membership is
 * all these values mean, so two orderings are one configuration. */
function canonicalSet(chars) {
  return [...new Set(chars)].sort().join("");
}

/**
 * Resolve one property. Returns the option fields it contributes plus the
 * fragment it adds to the grouping key — empty when the value is the library
 * default, which is what collapses `auto`, absent, and "explicitly the current
 * default" into one group.
 */
function parseOne(property, raw) {
  if (raw === "none") {
    switch (property) {
      case "--justif-hanging-punctuation":
        return { options: { hangingPunctuation: "none" }, keyPart: "none" };
      // An empty side classifies nothing there — how "line starts only" and
      // "line ends only, by character" are spelled.
      case "--justif-hanging-characters-start":
        return {
          options: { hangingPunctuation: { characters: { start: "" } } },
          keyPart: "none",
        };
      case "--justif-hanging-characters-end":
        return {
          options: { hangingPunctuation: { characters: { end: "" } } },
          keyPart: "none",
        };
      case "--justif-protrusion":
        return { options: { protrusion: false }, keyPart: "none" };
      case "--justif-expansion":
        return { options: { expansion: false }, keyPart: "none" };
      case "--justif-tracking":
        return { options: { tracking: false }, keyPart: "none" };
      case "--justif-last-line-min-width":
        return { options: { lastLineMinWidth: 0 }, keyPart: "0" };
      case "--justif-rivers":
        return { options: { rivers: false }, keyPart: "none" };
      // `none` says nothing about a spacing limit or last-line fitting.
      default:
        return "invalid";
    }
  }

  if (property === "--justif-hanging-punctuation") {
    // Canonical spellings only: the older "first-line" and "all-lines" names
    // stay a JavaScript-API compatibility matter, since one policy with two
    // spellings here would also mean two configurations to group by.
    if (
      raw === "line-end-only" ||
      raw === "first-line-and-line-ends" ||
      raw === "all-line-edges"
    ) {
      return raw === layoutDefaults.hangingPunctuation
        ? "default"
        : { options: { hangingPunctuation: raw }, keyPart: raw };
    }
    return "invalid";
  }
  if (
    property === "--justif-hanging-characters-start" ||
    property === "--justif-hanging-characters-end"
  ) {
    const side = property === "--justif-hanging-characters-start" ? "start" : "end";
    const chars = parseCssString(raw);
    if (chars === undefined) return "invalid";
    if (canonicalSet(chars) === canonicalSet(hangingCharacters[side])) return "default";
    // Keyed on the SET, not the spelling: order and repeats do not make a
    // second configuration, and so cannot split one controller into two.
    return {
      options: { hangingPunctuation: { characters: { [side]: chars } } },
      keyPart: canonicalSet(chars),
    };
  }
  // Protrusion is a two-state switch: the table-backed model stays API-only,
  // because passing a table silently bypasses per-font measurement.
  if (property === "--justif-protrusion") return "invalid";
  // Rivers are a switch too: their weights stay API-only.
  if (property === "--justif-rivers") return "invalid";
  if (property === "--justif-expansion-method") {
    if (raw === layoutDefaults.expansion.method) return "default";
    if (raw === "scale") return { options: { expansion: { method: raw } }, keyPart: raw };
    return "invalid";
  }

  const fraction = parseFraction(raw);
  if (fraction === undefined) return "invalid";

  switch (property) {
    // One value sets both limits symmetrically; `step` is not exposed and keeps
    // its default. Zero and `none` are the same rendering, so they collapse to
    // one configuration.
    case "--justif-expansion": {
      if (fraction === 0) return { options: { expansion: false }, keyPart: "none" };
      const { max, shrink } = layoutDefaults.expansion;
      if (max === fraction && shrink === fraction) return "default";
      return {
        options: { expansion: { max: fraction, shrink: fraction } },
        keyPart: serialize(fraction),
      };
    }
    case "--justif-tracking": {
      if (fraction === 0) return { options: { tracking: false }, keyPart: "none" };
      const { max, shrink } = layoutDefaults.tracking;
      if (max === fraction && shrink === fraction) return "default";
      return {
        options: { tracking: { max: fraction, shrink: fraction } },
        keyPart: serialize(fraction),
      };
    }
    case "--justif-last-line-min-width":
    case "--justif-last-line-fit": {
      const key =
        property === "--justif-last-line-min-width" ? "lastLineMinWidth" : "lastLineFit";
      const clamped = Math.min(1, fraction);
      if (clamped === layoutDefaults[key]) return "default";
      return { options: { [key]: clamped }, keyPart: serialize(clamped) };
    }
    default: {
      const key = property === "--justif-space-stretch" ? "stretch" : "shrink";
      if (clampedEquals(fraction, layoutDefaults.spacing[key])) return "default";
      return { options: { spacing: { [key]: fraction } }, keyPart: serialize(fraction) };
    }
  }
}

/**
 * Compared at the key's own precision: an author writing `33.3333%` and the
 * library's exact 1/3 differ, but not by anything that survives serialization,
 * and treating them as different configurations would only split controllers.
 */
function clampedEquals(a, b) {
  return serialize(a) === serialize(b);
}

/**
 * Fold one hanging-punctuation contribution into what the earlier properties
 * already said. The edges keyword and the two character sides are separate
 * declarations that describe one setting, so the object form appears only when
 * a side was named — an author who set edges alone keeps the plain string, and
 * with it the grouping key it has always produced.
 */
function mergeHanging(into, add) {
  // `true` is the drop-in's spelling of "the library default", which is what
  // an absent `edges` already means.
  const asObject = (v) =>
    v === undefined || v === true ? {} : typeof v === "object" ? v : { edges: v };
  if (typeof into !== "object" && typeof add !== "object") return add;
  const a = asObject(into);
  const b = asObject(add);
  return {
    ...a,
    ...b,
    ...(a.characters !== undefined || b.characters !== undefined
      ? { characters: { ...a.characters, ...b.characters } }
      : {}),
  };
}

/**
 * Read the whole surface. `read` returns a property's computed value, or the
 * empty string when it is not set.
 */
function parseCssOptions(read) {
  const options = {};
  const invalid = [];
  const keyParts = [];
  for (const property of CSS_PROPERTIES) {
    // `getPropertyValue` pads registered properties, so trim before comparing.
    const raw = read(property).trim();
    const value = canonicalKeyword(raw);
    // Unset, or explicitly deferring to the library.
    if (value === "" || value === "auto") continue;
    const parsed = parseOne(property, value);
    if (parsed === "invalid") {
      // The author's own spelling, not the canonical one: a warning has to name
      // what is actually in the stylesheet.
      invalid.push({ property, value: raw });
      continue;
    }
    if (parsed === "default") continue;
    // `spacing` and `hangingPunctuation` are the fields several properties
    // contribute to: the edges keyword and one property per side.
    if (parsed.options.spacing !== undefined) {
      options.spacing = { ...options.spacing, ...parsed.options.spacing };
    } else if (parsed.options.hangingPunctuation !== undefined) {
      options.hangingPunctuation = mergeHanging(
        options.hangingPunctuation,
        parsed.options.hangingPunctuation,
      );
    } else if (parsed.options.expansion !== undefined && options.expansion !== undefined) {
      // The method joins the limits `--justif-expansion` set, unless it
      // switched expansion off.
      if (options.expansion !== false) {
        options.expansion = { ...options.expansion, ...parsed.options.expansion };
      }
    } else {
      Object.assign(options, parsed.options);
    }
    keyParts.push(`${property.slice("--justif-".length)}:${parsed.keyPart}`);
  }
  return { options, key: keyParts.join(";"), invalid };
}

//#endregion

//#region auto-watch

/**
 * Noticing that the page's CSS has changed under an enhancement.
 *
 * The drop-in is configured through `--justif-*` custom properties, and each
 * paragraph's scan reads a set of standard properties besides. Both can change
 * after boot for reasons no observer reports: a media query, a container
 * query, a class swap, a theme toggle, an inline edit. The signal used here is
 * a transition — registering the custom properties makes them transitionable
 * at all, and a sub-millisecond transition on justif's own declaration then
 * fires an event whenever one of those computed values moves, whatever moved
 * it.
 *
 * Two answers come out of that, and they are deliberately different work. A
 * `--justif-*` change is a RECONFIGURATION: paragraphs may regroup, and the
 * controllers that survive take new options. A standard-property change is a
 * RESCAN of the paragraphs it landed on: their author styling now reads
 * differently from what their enhancement was built against.
 *
 * Everything here is best-effort by design. Signals may over-fire — the
 * response is a read and a comparison, so a spurious wake-up costs a style
 * read in a frame that was already recalculating, not a re-layout. Under-firing
 * is the only real failure, which is why the matching below is deliberately
 * loose and the arming deliberately conservative.
 */

/**
 * What the watcher does with what it notices.
 *
 * @typedef {object} WatchHost
 * @property {() => void} reconcile
 *   A `--justif-*` value moved: re-read the configuration and bring
 *   controllers into line with it.
 * @property {(targets: readonly HTMLElement[]) => void} rescan
 *   These paragraphs' author styling moved: re-read them.
 * @property {boolean} debug
 *   `data-justif-debug`: report the liveness a paragraph did not get.
 */

/**
 * @typedef {object} Watcher
 * @property {(el: HTMLElement, style: CSSStyleDeclaration) => void} arm
 *   Make one paragraph watchable: preflight its transition longhands, mark it
 *   only if nothing would be replaced, and ensure its root carries the rule and
 *   the listener. Re-run on every scan, which is what notices an author
 *   transition introduced after boot.
 * @property {() => void} cancelPendingReconcile
 *   Drop a reconciliation queued but not yet run, for a caller about to do
 *   that work itself.
 */

const WATCHED_PROPERTIES = new Set(CSS_PROPERTIES);

/**
 * The standard properties a paragraph's SCAN depends on, watched the same way the
 * `--justif-*` configuration is: each one transitions under
 * `transition-behavior: allow-discrete` in all three engines (verified — several
 * are non-animatable in the older sense and carry only because interpolation is
 * discrete), so a change to any of them reaches `controller.rescan()`.
 *
 * Named individually rather than through `all`: `all` would transition every
 * property a managed paragraph animates — a hover colour, a theme fade — turning
 * cosmetic changes into scan work.
 *
 * `direction` is absent because it transitions in no engine, and `display`
 * deliberately so: transitioning it would delay an author's own show/hide by the
 * watcher's duration. Alignment (`text-align`, `text-align-last`) is absent for a
 * different reason — the enhancement overwrites it, so its computed value is
 * justif's own answer and a change to the author's underneath it is invisible.
 */
const SCAN_PROPERTIES = [
  "hyphens",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-stretch",
  "font-variant",
  "font-feature-settings",
  "font-variation-settings",
  "letter-spacing",
  "word-spacing",
  "white-space",
  "line-height",
  "text-indent",
  "text-transform",
];

/** Spellings engines report that no prefix of the list above covers. */
const SCAN_PROPERTY_ALIASES = new Set(["text-wrap-mode", "-webkit-hyphens"]);

/**
 * Does a transition event name a property the scan reads?
 *
 * Prefix-matched, because an event names the longhand the engine actually
 * animated: `white-space` arrives as `white-space-collapse`, `font-variant` as
 * `font-variant-caps`. Over-matching costs at most a rescan that compares equal
 * and does nothing.
 */
function isScanProperty(property) {
  if (SCAN_PROPERTY_ALIASES.has(property)) return true;
  return SCAN_PROPERTIES.some((watched) => property.startsWith(watched));
}

/**
 * Properties the rescan itself writes, and until when to disregard an event
 * naming one.
 *
 * To compare a paragraph's `hyphens` (or a one-line hang's `text-indent`)
 * against the author's, `rescan()` has to take justif's own declaration off for
 * the read — and those are properties this watcher transitions, so the check
 * echoes back as events that would schedule the next check, for as long as the
 * page is open. Measured before this guard: 600 transition events and 240
 * rescans over two idle seconds, with no DOM change to show for any of it.
 *
 * A window rather than a flag: the echo arrives a frame or two after the write,
 * asynchronously. Two frames is enough for it and short enough that a genuine
 * author change is only ever missed if it lands on the same property, on the
 * same paragraph, inside the same 34ms — and the next event, or
 * `reconfigure()`, catches up even then.
 */
const ECHO_PROPERTIES = new Set(["hyphens", "-webkit-hyphens", "text-indent"]);
const ECHO_WINDOW_MS = 34;

/** Marks the paragraphs the watcher rule may transition. Separate from
 * ownership: it is present only where no author transition would be replaced. */
const WATCH_ATTRIBUTE = "data-justif-watch";

/**
 * Live updates need `@property` (Safari 16.4) to make the properties
 * transitionable at all, and `transition-behavior: allow-discrete` (Safari 17.4)
 * to carry the keyword-valued ones, whose interpolation is discrete. Requiring
 * both rather than shipping percentage-only liveness keeps the surface from
 * being half-live in a way nobody can predict.
 */
function liveUpdatesSupported() {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.registerProperty === "function" &&
    CSS.supports("transition-behavior", "allow-discrete")
  );
}

/** Install `cssText` at a root, preferring a constructable sheet: it also works
 * under a strict Content-Security-Policy, where an inline `<style>` is blocked
 * by `style-src` without 'unsafe-inline'. */
function adopt(root, cssText) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return;
  } catch {
    // Pre-2023 engines: fall through to an element.
  }
  const style = document.createElement("style");
  style.textContent = cssText;
  (root instanceof Document ? root.head : root).append(style);
}

/**
 * Register the properties, once, at DOCUMENT level — measured behavior, not a
 * guess: a document-level registration applies to elements inside shadow roots,
 * while an `@property` rule inside a shadow root is ignored entirely, in every
 * engine. Installing it per root would therefore silently do nothing there.
 *
 * Must run before the first computed read, or `calc()`, value validity, and
 * pages whose paragraphs all stay one-line would behave differently depending on
 * whether some other paragraph happened to be enhanced first.
 */
let registered = false;
function registerProperties() {
  if (registered) return;
  registered = true;
  adopt(
    document,
    CSS_PROPERTIES.map(
      (property) =>
        `@property ${property}{syntax:"${PROPERTY_SYNTAX[property]}";` +
        `inherits:true;initial-value:auto}`,
    ).join(""),
  );
}

/**
 * The watcher rule: a sub-millisecond transition on our own properties, so a
 * computed value change fires `transitionstart` whatever caused it — media
 * query, container query, class swap, theme toggle, inline edit, or
 * setProperty.
 *
 * Zero specificity via `:where()`, and gated on an attribute only added where
 * nothing would be replaced. Transition lists cannot merge through the cascade,
 * so whoever wins takes the whole declaration: an equal-specificity author rule
 * would otherwise LOSE to this one by source order (adopted sheets sort last)
 * and have its animation silently deleted.
 */
const watcherRule =
  `:where([${WATCH_ATTRIBUTE}]){transition-property:${[
    ...CSS_PROPERTIES,
    ...SCAN_PROPERTIES,
  ].join(",")};transition-duration:1ms;transition-behavior:allow-discrete}`;

/**
 * May the watcher be armed here?
 *
 * Yes when the computed `transition-property` already covers our properties —
 * either because our own rule is in effect (every rescan sees that, since the
 * declaration we installed is the one that computed) or because the author's
 * declaration includes them, in which case their transition carries the signal
 * and nothing needs replacing.
 *
 * Otherwise only the untouched initial value counts as clear. Conservative on
 * purpose: transition lists cannot merge, so an unusual-but-deliberate author
 * declaration must cost liveness on that paragraph rather than cost the author
 * their animation. `data-justif-debug` reports whatever this blocks.
 */
function watcherViable(style) {
  if (style.transitionProperty.includes("--justif-")) return true;
  return style.transitionProperty === "all" && parseFloat(style.transitionDuration) === 0;
}

/**
 * Start watching for this page, or return null where the engine cannot support
 * it — in which case the configuration is read once and `reconfigure()` is the
 * only way to change it.
 *
 * Constructing this registers the properties, so it must happen before the
 * first computed read: otherwise paragraphs would be read under different
 * grammars depending on which one was enhanced first.
 */
function createWatcher(host) {
  if (!liveUpdatesSupported()) return null;
  registerProperties();

  /** Roots already carrying the watcher rule and its listener. */
  const watchedRoots = new WeakSet();
  let frame = 0;

  /**
   * Coalesce every signal in a burst into one pass, and read only after the
   * watcher's own transition has finished.
   *
   * TWO frames, not one: `transitionstart` fires before the value has moved, and
   * a keyword-valued property interpolates discretely — it flips at the halfway
   * point of the duration. Reading in the first frame can therefore still see
   * the OLD value, which was reproducible in WebKit: the configuration change
   * was detected, then applied from a stale read. One frame is longer than the
   * 1ms transition, so by the second the computed value has settled.
   */
  const scheduleReconcile = () => {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = 0;
        host.reconcile();
      });
    });
  };

  /**
   * Paragraphs whose author CSS has just changed, and the pass that re-reads them.
   *
   * Coalesced over the same two frames as `scheduleReconcile`, for the same
   * reason: `transitionstart` fires before a discretely-interpolated value has
   * actually moved. The work is then handed to `rescan()`, which compares each
   * paragraph's author styling against what its enhancement was built from — so a
   * burst of events that changes nothing the scan reads (a `font-variant` that
   * was already `normal`, an inherited value re-declared) costs one computed-style
   * read per paragraph and no layout at all.
   */
  const dirty = new Set();
  let rescanFrame = 0;
  let echoUntil = 0;
  const scheduleRescan = (el) => {
    dirty.add(el);
    if (rescanFrame !== 0) return;
    rescanFrame = requestAnimationFrame(() => {
      rescanFrame = requestAnimationFrame(() => {
        rescanFrame = 0;
        const targets = [...dirty];
        dirty.clear();
        echoUntil = performance.now() + ECHO_WINDOW_MS;
        host.rescan(targets);
      });
    });
  };

  const arm = (el, style) => {
    if (!watcherViable(style)) {
      el.removeAttribute(WATCH_ATTRIBUTE);
      if (host.debug) {
        console.info(
          "justif: live updates off for",
          el,
          `— an author transition occupies it (${style.transitionProperty} /` +
            ` ${style.transitionDuration}). Add justif's own properties to that` +
            ` declaration (${[...CSS_PROPERTIES, ...SCAN_PROPERTIES].join(", ")}),` +
            " or call window.justif.reconfigure() after a change.",
        );
      }
      return;
    }
    el.setAttribute(WATCH_ATTRIBUTE, "");
    const root = el.getRootNode();
    if (!(root instanceof Document || root instanceof ShadowRoot)) return;
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    // Plain rules do not pierce shadow boundaries and neither does
    // `transitionstart` — measured in all three engines — so the rule AND the
    // listener are per root, even though the registration above is not.
    adopt(root, watcherRule);
    root.addEventListener("transitionstart", (event) => {
      if (WATCHED_PROPERTIES.has(event.propertyName)) scheduleReconcile();
    });
    // Scan inputs are taken at the END of their transition, not the start.
    // Transition events bubble, so this listener sees the page's own animations
    // too, and those have real durations: sampling two frames in (which is right
    // for our own 1ms rule) would re-lay out a paragraph from a value still
    // interpolating, with no later event to correct it. `transitioncancel` counts
    // as an ending — an interrupted transition still leaves a new value.
    for (const type of ["transitionend", "transitioncancel"]) {
      root.addEventListener(type, (event) => {
        const property = event.propertyName;
        if (!isScanProperty(property)) return;
        // Our own check echoing back, not a change to answer.
        if (ECHO_PROPERTIES.has(property) && event.timeStamp < echoUntil) return;
        // Only from a watched paragraph itself. Every property in the set
        // inherits, so a change made above one arrives as its own event on it;
        // an event from anything else is some other element's animation.
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.hasAttribute(WATCH_ATTRIBUTE)) {
          return;
        }
        scheduleRescan(target);
      });
    }
  };

  return {
    arm,
    cancelPendingReconcile: () => {
      if (frame === 0) return;
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

//#endregion

//#region auto

/**
 * Drop-in auto-enhancement — the zero-config entry:
 *
 *   <script type="module" src="https://cdn.jsdelivr.net/npm/justif"></script>
 *
 * The page's own CSS decides what gets enhanced: every candidate element
 * whose computed `text-align` is `justify` (the fallback rendering justif
 * recommends anyway) is upgraded in place; nothing else is touched, so
 * adding the script never changes the alignment of anything.
 *
 * Hyphenation follows the page's declared languages: en-US is inlined
 * (English or unlabeled content costs no extra request), and content whose
 * nearest `lang` attribute matches one of the other bundled languages
 * loads that pattern module on demand — a sibling file on the same CDN,
 * one small request per distinct language. Languages we don't bundle (and
 * failed loads, e.g. when only this one file was copied to a static host)
 * justify with spacing only: wrong-language hyphenation is worse than
 * none. For full control use the API: `import { justify } from "justif"`.
 *
 * Typography is configured with `--justif-*` custom properties on the
 * paragraphs, because that is where element-scoped settings belong: the cascade
 * decides precedence, so there is none to invent here. Paragraphs group by
 * language AND resolved configuration, so configuring nothing still costs
 * exactly one controller per language. auto-options.ts owns that surface, and
 * auto-watch.ts is what makes changes to it apply on their own where the
 * engine allows. Which patterns a language wants, and what it costs to get
 * them, is auto-languages.ts.
 *
 * What is left here is the orchestration: grouping the page, starting a
 * controller per group, and reconciling that against what the CSS now says.
 *
 * The script tag carries only what is not element-scoped:
 *   data-justif-selector="article p"   candidate elements (default below)
 *   data-justif-defer                  read the page after the page's own
 *                                      DOMContentLoaded work, not before it
 *
 * Controllers are exposed at `window.justif.controllers` (with `justify`
 * and `unjustify`) as an escape hatch for debugging or teardown, and
 * `window.justif.booted` settles once every group's fonts settled and its
 * layout converged. FULL teardown must await `booted` first: language
 * groups whose patterns load on demand may not have pushed their final
 * controller yet (tearing down an interim-committed group by any route —
 * destroy(), unjustify(), a manual restore — cancels its pending
 * upgrade, but a group that committed no interim has nothing to tear
 * down until its pattern module lands).
 */

/**
 * @typedef {ReturnType<typeof justify>} Controller
 */

/**
 * A language-and-configuration group: the unit one controller manages.
 *
 * @typedef {object} Group
 * @property {string} key
 *   Identity of the (language, configuration) pair.
 * @property {string | null} id
 * @property {LayoutOptions} options
 * @property {HTMLElement[]} els
 */

/**
 * A group that has been started. `controller` is null only for an async
 * language group whose pattern module has not landed and that committed no
 * interim layout.
 *
 * Has every property of `Group`, and these.
 *
 * @typedef {object} Entry
 * @property {Controller | null} controller
 */

const DEFAULT_SELECTOR = "p, li, dd, blockquote, figcaption";

/**
 * What this script publishes as `window.justif`.
 *
 * @typedef {object} JustifGlobal
 * @property {typeof justify} justify
 * @property {typeof unjustify} unjustify
 * @property {ReturnType<typeof justify>[]} controllers
 * @property {Promise<void>} booted
 *   Settles once every group's fonts have settled and its layout
 *   converged. The text is justified earlier — as soon as every
 *   group has committed against the fonts rendering at that moment.
 * @property {() => Promise<void>} reconfigure
 *   Re-read the `--justif-*` configuration and bring controllers into line
 *   with it. Configuration changes normally apply on their own; this is the
 *   explicit path for the cases the watcher cannot see — an engine without
 *   `@property`, or a paragraph carrying the author's own `transition`
 *   declaration, which is never replaced.
 *
 *   Resolves once the affected controllers have settled. `booted` keeps its
 *   original meaning and does not re-arm: on a page whose configuration
 *   changes periodically it would never settle.
 */

const KNOWN_PROPERTIES = new Set(CSS_PROPERTIES);

/**
 * Under `data-justif-debug`, report `--justif-*` properties we do not recognize.
 * A misspelled custom property is silently ignored by CSS and by us, which is
 * the one failure mode of a string-valued surface that no amount of validation
 * catches — the declaration simply never arrives.
 *
 * Best-effort: whether computed style enumerates custom properties at all is not
 * guaranteed across engines, so this is a diagnostic aid rather than validation.
 */
function reportUnknownProperties(style, el) {
  try {
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i);
      if (!name.startsWith("--justif-") || KNOWN_PROPERTIES.has(name)) continue;
      console.info("justif: unrecognized property", name, "on", el);
    }
  } catch {
    // Enumeration unsupported: nothing to report, and nothing to fix.
  }
}

/**
 * The public surface, and the one boot behind it.
 *
 * These live outside `boot()` so that `window.justif` is published when this
 * module runs, whenever the boot itself happens (see the bottom of this file).
 * A `data-justif-defer` page reading the global from its own DOMContentLoaded
 * listener — earlier than its boot — finds the same `controllers` array and the
 * same `booted` promise it would find afterwards.
 */
const controllers = [];
let resolveBooted;
const booted = new Promise((resolve) => {
  resolveBooted = resolve;
});
/** Set by the boot; absent until then, which is what makes `reconfigure()`
 * a no-op rather than a wait on a boot that may never be asked for. */
let reconfigureImpl = null;

function boot() {
  // document.currentScript is null inside module scripts, so configuration
  // is looked up by attribute on whichever script tag carries it.
  const selector =
    document
      .querySelector("script[data-justif-selector]")
      ?.getAttribute("data-justif-selector") ?? DEFAULT_SELECTOR;
  // <script data-justif-debug …>: log one line per paragraph justif
  // declines, with the failing check. Declines are invisible by design —
  // the paragraph keeps its native rendering — which is correct behavior
  // and a terrible debugging experience without this.
  const debug = document.querySelector("script[data-justif-debug]") !== null;
  const onSkip = debug
    ? (p, reason) => console.info("justif: skipped", p, "—", reason)
    : undefined;

  /** One warning per property-and-value pair: a bad rule hits every paragraph
   * it matches, and a thousand identical lines help nobody. Kept across
   * reconciliations, so a live change does not re-report the same mistake. */
  const warned = new Set();
  /** Paragraphs this loader no longer manages, by any route. Never re-adopted,
   * so a consumer's teardown is not undone by a later configuration change. */
  const released = new WeakSet();

  let entries = [];

  /**
   * Live updates: `--justif-*` changes reconcile, author-CSS changes rescan.
   * Null where the engine cannot carry the signal (see createWatcher), in
   * which case the configuration is read once and `reconfigure()` is the only
   * way to change it. Constructed before the first computed read — it
   * registers the properties, and every paragraph must be read under the same
   * grammar rather than under whichever one was enhanced first.
   */
  const watcher = createWatcher({
    reconcile: () => reconcile(),
    // Every controller is offered the whole set; each keeps only its own.
    rescan: (targets) => {
      for (const entry of entries) entry.controller?.rescan(targets);
    },
    debug,
  });

  /**
   * Scan the page into (language, configuration) groups. Paragraphs configured
   * identically share one controller: an unconfigured page therefore still gets
   * exactly one per language, and only genuinely different settings add more.
   * Controller count matters — each runs its own patch scheduler with its own
   * forced layout per slice.
   */
  const collectGroups = () => {
    const groups = new Map();
    /**
     * Paragraphs already adopted. They have to be recognized by record rather
     * than by computed style: enhancement writes an inline `text-align: left`
     * (the browser must not re-justify our exactly-filled lines), so a managed
     * paragraph no longer computes to `justify` and a rescan would read every
     * one of them as no longer a candidate.
     *
     * The flip side is that a paragraph whose author alignment changes away from
     * `justify` after enhancement is not noticed. That is the same masking, seen
     * from the other direction, and it needs a mechanism of its own.
     */
    const adopted = new Set();
    for (const entry of entries) {
      for (const el of entry.els) adopted.add(el);
    }
    for (const el of document.querySelectorAll(selector)) {
      if (released.has(el)) continue;
      // The same declaration answers every question below, so reading the
      // `--justif-*` properties costs no additional style resolution.
      const style = getComputedStyle(el);
      const align = style.textAlign;
      if (!adopted.has(el) && align !== "justify" && align !== "justify-all") continue;
      const id = moduleFor(el.closest("[lang]")?.getAttribute("lang") ?? "");
      const { options, key, invalid } = parseCssOptions((property) =>
        style.getPropertyValue(property),
      );
      for (const { property, value } of invalid) {
        const pair = `${property}:${value}`;
        if (warned.has(pair)) continue;
        warned.add(pair);
        console.warn(`justif: invalid ${property} value "${value}" — using the default`);
      }
      if (debug) reportUnknownProperties(style, el);
      // U+0000 separates the two halves and U+0001 stands in for "no pattern
      // module": neither can appear in a BCP 47 tag or a configuration key, so
      // no language and configuration pair can collide into the wrong group.
      const groupKey = `${id ?? "\u0001"}\u0000${key}`;
      const group = groups.get(groupKey);
      if (group === undefined) groups.set(groupKey, { key: groupKey, id, options, els: [el] });
      else group.els.push(el);
      watcher?.arm(el, style);
    }
    const collected = [...groups.values()];
    if (debug) {
      for (const { id, options, els } of collected) {
        console.info("justif: group", {
          language: id ?? "(unbundled: spacing only)",
          options,
          paragraphs: els.length,
        });
      }
    }
    return collected;
  };

  /** Rewrite the public array in place: it is a documented escape hatch, so a
   * consumer may be holding a reference to the array itself. */
  const syncControllers = () => {
    controllers.length = 0;
    for (const entry of entries) {
      if (entry.controller !== null) controllers.push(entry.controller);
    }
  };

  /**
   * Start one group. `allowInterim` is false after boot: an interim layout
   * exists to make FIRST paint justified, and later it would only add a visible
   * change instead of removing one.
   */
  const startGroup = (group, allowInterim) => {
    const { id, options, els } = group;
    const { hyphenate, load } = hyphenationFor(id);
    if (load === undefined) {
      // Synchronous fast path — justify() commits before this call
      // returns (against whatever fonts are rendering right now), so a
      // render-blocking script tag puts justified text in the first
      // frame the page ever paints. Only languages needing a
      // pattern-module fetch go async.
      const controller = justify(els, { ...options, hyphenate, onSkip });
      return { entry: { ...group, controller }, settled: Promise.resolve() };
    }
    // Pattern modules arrive by dynamic import, which nothing — not
    // even a render-blocking script tag — can hold first paint for.
    // While NOTHING HAS PAINTED yet, commit an interim UNHYPHENATED
    // layout now so what first appears is justified; the patterns
    // re-justify on arrival (destroy + justify in one task — a single
    // visible change, and only on lines that gain a hyphen). Once a
    // paint has happened the interim would ADD a visible change
    // instead of removing one, so it is skipped.
    const unpainted = allowInterim && performance.getEntriesByType("paint").length === 0;
    const interim = unpainted ? justify(els, { ...options, onSkip }) : null;
    const entry = { ...group, controller: interim };
    const settled = load().then((loaded) => {
      // Torn down while the patterns were in flight — by ANY route:
      // controller.destroy(), unjustify(), a manual restore. The
      // elements carry no enhancement, so re-enhancing would undo the
      // consumer's teardown. (An interim that enhanced nothing because
      // every paragraph bailed lands here too; the fresh controller
      // would only bail identically.)
      //
      // Ask the controller, not the DOM: a paragraph held in native
      // one-line layout is still managed but carries no `data-justif`, so
      // testing the attribute read a group that merely all fits on one line
      // as fully torn down — and it never received its hyphenator.
      if (interim !== null && interim.managed.length === 0) return;
      // Superseded by a reconciliation while the patterns were in flight: this
      // entry no longer describes the page.
      if (!entries.includes(entry)) return;
      // The patterns did not load — only this one file copied to a static
      // host, say. The interim (spacing-only) IS the final rendering then, so
      // replacing it would rewrite identical output.
      if (loaded === undefined && interim !== null) return;
      interim?.destroy();
      entry.controller = justify(els, { ...entry.options, hyphenate: loaded, onSkip });
      syncControllers();
    });
    return { entry, settled };
  };

  /**
   * Bring controllers into line with what the CSS now says.
   *
   * Signals may over-fire: the response is a read and a comparison, so a
   * spurious wake-up costs a style read in a frame that was already
   * recalculating — not a re-layout. Under-firing is the only real failure.
   */
  const reconcile = () => {
    const target = collectGroups();
    const unmatched = new Map(target.map((group) => [group.key, group]));
    const kept = [];
    const orphaned = [];
    for (const entry of entries) {
      const wanted = unmatched.get(entry.key);
      // Same key and same membership: this group resolved identically, so its
      // controller is already correct and keeps its scan, observers and caches.
      if (wanted !== undefined && sameElements(entry.els, wanted.els)) {
        unmatched.delete(entry.key);
        kept.push(entry);
      } else {
        orphaned.push(entry);
      }
    }
    // An orphan whose membership survived intact only changed configuration:
    // reuse its controller, which is far cheaper than a rescan. Membership is
    // the criterion because a controller cannot gain or lose paragraphs.
    const reused = [];
    for (const [key, group] of [...unmatched]) {
      const at = orphaned.findIndex((entry) => sameElements(entry.els, group.els));
      if (at < 0) continue;
      const entry = orphaned.splice(at, 1)[0];
      entry.key = key;
      entry.options = group.options;
      entry.controller?.applyLayoutOptions(group.options);
      reused.push(entry);
      unmatched.delete(key);
    }
    // Whatever is left really did regroup — split, merged, or no longer a
    // candidate — and those paragraphs need a fresh scan. Tear the old
    // controllers down and let the target grouping rebuild them.
    for (const entry of orphaned) entry.controller?.destroy();
    entries = [...kept, ...reused];
    for (const group of unmatched.values()) entries.push(startGroup(group, false).entry);
    syncControllers();
    // Standard CSS too, not just the `--justif-*` surface: a class swap or theme
    // toggle usually moves both, and this makes reconfigure() the single manual
    // call for everything — the one that matters where liveness is unavailable.
    // Free where nothing changed: rescan() compares before it re-reads. Last, so
    // the paragraphs it re-enhances are built with the configuration just applied.
    for (const entry of entries) entry.controller?.rescan();
  };

  /** One entry per group: settles once the group's FINAL controller
   * exists (pattern module loaded and applied, or not needed). */
  const settled = [];
  for (const group of collectGroups()) {
    const started = startGroup(group, true);
    entries.push(started.entry);
    settled.push(started.settled);
  }
  syncControllers();

  // `booted`: final controllers in place, fonts settled, layouts
  // converged. allSettled — one group's failure must not block the rest.
  void Promise.allSettled(settled)
    .then(() => Promise.allSettled(controllers.map((c) => c.ready)))
    .then(resolveBooted);
  reconfigureImpl = () => {
    // A paragraph this loader still lists but the controller no longer manages
    // was torn down from outside. Record that before re-reading, so the
    // reconciliation below does not re-adopt it.
    for (const entry of entries) {
      const managed = new Set(entry.controller?.managed ?? []);
      for (const el of entry.els) {
        if (!managed.has(el)) released.add(el);
      }
    }
    watcher?.cancelPendingReconcile();
    reconcile();
    return Promise.allSettled(controllers.map((c) => c.ready)).then(() => undefined);
  };
  return booted;
}

/** Same paragraphs in the same order. The order is the loader's own scan order,
 * so it is stable between scans. */
function sameElements(a, b) {
  return a.length === b.length && a.every((el, i) => el === b[i]);
}

// Published when this module runs, not by the boot: with `data-justif-defer`
// the boot is later, and a page reading the global before then must find the
// same objects the boot fills in.
window.justif = {
  justify,
  unjustify,
  controllers,
  booted,
  reconfigure: () => reconfigureImpl?.() ?? Promise.resolve(),
};

/**
 * WHEN the page is read, and the one reason to change it.
 *
 * By DEFAULT: now, synchronously, while this module executes. A module script
 * runs after parsing, when `readyState` is already "interactive", so this is
 * before DOMContentLoaded — and, with `blocking="render"` on the tag, inside
 * the window where the browser has not painted yet. That is what makes the
 * first painted frame the final one (test-e2e/noshift.spec.ts), and it is worth
 * defending: measured, the enhancement lands ~5ms before first contentful paint
 * on a fast load and on a throttled one alike.
 *
 * The cost is that a page whose OWN script rewrites the text — a math renderer
 * like KaTeX, a syntax highlighter, a translation pass — must have finished by
 * now, because justif reads a paragraph once and then owns its DOM. Script tag
 * order settles it for free: deferred scripts execute in document order, so a
 * transform whose tags come before this one, rendering from its own `onload`,
 * has always run first. A transform in a `DOMContentLoaded` listener has NOT,
 * whatever the order, because that event is after every deferred script.
 *
 * `data-justif-defer` is for that page: it moves the read to one task after the
 * DOMContentLoaded dispatch, which is after every deferred script, after the
 * `onload` handlers those tags carry, and after every DOMContentLoaded
 * listener, registered before or after this module. Verified in Chromium,
 * Firefox and WebKit. What it does NOT outlast is a listener that defers its own
 * work into a task of its own: two timers run in the order they were queued, and
 * this one is queued from a listener. It also gives up the first-frame guarantee
 * above — the browser may paint native justification and reflow — which is why
 * it is opt-in and not the default.
 *
 * Deferring waits on the event rather than queuing a task straight away, which
 * would look equivalent and is not: a deferred script still downloading makes
 * the parser yield, and a task queued now would then beat the very script it is
 * meant to follow. `load` is watched too, since a module injected after
 * DOMContentLoaded has already missed it and `readyState` cannot say whether it
 * has fired. Booting is idempotent, so whichever signal arrives first wins.
 *
 * Content that arrives later still — an async script that lands after the
 * event, a fetch, a client-rendered view — is the API's job: `justify()` it
 * when it is ready.
 */
let booting = null;
const start = () => {
  booting ??= boot();
};
const startAfterDispatch = () => {
  setTimeout(start, 0);
};

if (document.querySelector("script[data-justif-defer]") !== null) {
  if (document.readyState === "complete") startAfterDispatch();
  else {
    document.addEventListener("DOMContentLoaded", startAfterDispatch, { once: true });
    window.addEventListener("load", startAfterDispatch, { once: true });
  }
} else if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}

//#endregion

// The hyphenation pattern modules in hyphenate/ import createHyphenator from this file
export { createHyphenator, justify, unjustify };
