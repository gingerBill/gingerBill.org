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

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

const ItemType = {
  Box: 0,
  Glue: 1,
  Penalty: 2,
};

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
  rivers: true,
  riverDemerits: 150,
  longRiverDemerits: 2000,
  riverGate: 2000,
};

function lineWidthAt(widths, line) {
  if (typeof widths === "number") return widths;
  return widths[Math.min(line, widths.length - 1)] ?? 0;
}

function caseTransformedText(text, transform) {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  return text;
}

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

function ctxFontOf(spec) {
  const style = spec.style === "normal" ? "" : spec.style + " ";
  const weight = spec.weight === "400" || spec.weight === "normal" ? "" : spec.weight + " ";
  return `${style}${weight}${spec.sizePx}px ${spec.family}`;
}

let sharedCtx = null;
let currentKey = "";
let currentDirection = "ltr";

function getCtx() {
  if (sharedCtx === null) {
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : new OffscreenCanvas(0, 0);
    sharedCtx = canvas.getContext("2d");
    if (sharedCtx === null) throw new Error("justif: no 2d canvas context");
  }
  return sharedCtx;
}

let probeCtx = null;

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
  if ("direction" in ctx) ctx.direction = spec.direction;
  currentDirection = spec.direction;
  ctx.font = ctxFontOf(spec);
  if ("letterSpacing" in ctx) ctx.letterSpacing = spec.letterSpacingPx + "px";
  if ("wordSpacing" in ctx) ctx.wordSpacing = spec.wordSpacingPx + "px";
  if ("fontVariantCaps" in ctx) {
    ctx.fontVariantCaps = "normal";
  }
  currentKey = spec.key;
}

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

function requiresDomMeasurement(spec) {
  return spec.needsDomMeasurement;
}

function supportsSpec(spec) {
  if (spec.stretch !== "100%" && spec.stretch !== "normal") return false;
  if (spec.variationSettings !== "normal") return false;
  return true;
}

const widthCache = new Map();
const domWidthCache = new Map();

const MAX_CACHED_WIDTHS = 150_000;
let cachedWidths = 0;

function trimWidthCaches() {
  for (const cache of [widthCache, domWidthCache]) {
    for (const [key, perFont] of cache) {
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
    for (const { span, text, spec } of probes) {
      domWidthCache.get(spec.key).set(text, span.getBoundingClientRect().width);
      noteCachedWidth();
    }
  } finally {
    host.remove();
  }
}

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

function measureWidth(text, spec) {
  if (!requiresDomMeasurement(spec)) return measureCanvasWidth(text, spec);

  const hit = cachedDomWidth(text, spec);
  if (hit !== undefined) return hit;
  queueDomWidth(text, spec);
  if (collectingDomWidths) return measureCanvasWidth(text, spec);

  flushDomWidths();
  return cachedDomWidth(text, spec) ?? measureCanvasWidth(text, spec);
}

const bearingCache = new Map();

function transformedText(text, spec) {
  return caseTransformedText(text, spec.textTransform);
}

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
  const m = ctx.measureText(transformedText(ch, spec));
  const bearings = {
    l: Math.max(0, -m.actualBoundingBoxLeft),
    r: Math.max(0, m.width - m.actualBoundingBoxRight),
  };
  perFont.set(ch, bearings);
  return bearings;
}

function isMonospace(spec) {
  return Math.abs(measureWidth("i", spec) - measureWidth("M", spec)) < 0.01;
}

function clearMeasureCache() {
  widthCache.clear();
  domWidthCache.clear();
  cachedWidths = 0;
  pendingDomWidths.clear();
  bearingCache.clear();
  currentKey = "";
}

const NO_EXPANSION = { ratioAtMax: 1, ratioAtMin: 1 };

const CALIBRATION_STRING =
  "Sphinx of black quartz, judge my vow; 0123456789 flavors of justified text.";
const RESPONSE_EPSILON = 0.05;

const HEBREW_SAMPLE = "אבגדהוזחטיכלמנסעפצקרשת";
const ARABIC_SAMPLE = "الحمدللهربالعالمينوبهنستعين";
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

function scaleCalibration(maxPct, minPct, samplePcts) {
  return {
    ratioAtMax: maxPct / 100,
    ratioAtMin: minPct / 100,
    ratios: new Map(samplePcts.map((pct) => [pct, pct / 100])),
  };
}

function clearCalibrationCache() {
  calibrationCache.clear();
}

const LAMBDA_EM = 0.45;
const NOISE_K = 1;
const ALLOW_EM = 0.05;
const HEFT_K = 0.3;

const RASTER_PX = 32;

const RASTER_COLUMNS = 8;

const INK_PRESENT = 0.2;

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
const CAPS_PROBE = "handgloves";
const TAILS = ["nono", "aese"];
const HEADS = ["onon", "esea"];

const STEM_REFERENCE = { l: ["n", "h", "m", "u", "r", "b", "p", "k"], r: ["d", "h", "n", "m", "u", "l", "k", "q"] };
const POPULATION = {
  l: ["t", "a", "s", "w", "o", "c", "n", "h", "d", "r", "i", "l", "f", "m", "p", "b", "e", "g"],
  r: ["e", "s", "d", "t", "n", "y", "r", "o", "l", "f", "h", "m", "a", "g", "k", "w", "p", "x"],
};

const CANDIDATES = [
  ...`“”‘’"'.,;:!?-–—‐()[]{}«»‹›¡¿*/@%~_+‚„<>\\|=&`,
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  ..."abcdefghijklmnopqrstuvwxyz",
  ..."0123456789",
];

const opticalCandidates = CANDIDATES;

let shared = null;
let unavailable = false;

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

function clearOpticalCache() {
  protrusionCache.clear();
}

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
    draw.fontVariantCaps = spec.variantCaps;
  };
  applyFont();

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

  const pad = Math.round(RASTER_PX * 0.5);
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

  const fillClippedToColumn = (text, x, y, cellX, canvasHeight) => {
    draw.save();
    draw.beginPath();
    draw.rect(cellX, 0, strip, canvasHeight);
    draw.clip();
    draw.fillText(text, x, y);
    draw.restore();
  };

  let geometry;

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
      return mass > 0 ? { mass, centre: moment / mass } : null;
    });
    const nMass = measured[glyphs.length - 1]?.mass ?? 0;
    if (nMass <= 0) return undefined;
    geometry = new Map(
      glyphs.flatMap((g, i) => {
        const m = measured[i];
        return m === null || m === undefined ? [] : [[g, { centre: m.centre, mass: m.mass / nMass }]];
      }),
    );
  } catch {
    unavailable = true;
    return undefined;
  }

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
    applyFont();
    const bearingOf = (ch) => {
      const box = metricsOf(ch);
      return side === "l" ? -box.actualBoundingBoxLeft : advance(ch) - box.actualBoundingBoxRight;
    };
    const stemBearing = refSet.reduce((a, r) => a + bearingOf(r), 0) / refSet.length;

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
      const raw = mu - reference;
      const read = raw * Math.max(0, 1 - (noise / (Math.abs(raw) || 1e-9)) ** 2);
      const bearing = bearingOf(ch);
      const inkLine = bearing - stemBearing;
      const centre = side === "l" ? geo.centre : adv - geo.centre;
      const light = Math.exp(-((geo.mass / HEFT_K) ** 2));
      const ceiling = Math.max(0, (1 - light) * inkLine + light * centre + RASTER_PX * ALLOW_EM);
      const floor = Math.min(inkLine, ceiling);
      const permille = Math.round((Math.min(Math.max(read, floor), ceiling) / adv) * 1000);
      if (monospace && permille < 0) continue;
      if (Math.abs(permille) < 15) continue;
      (table[ch] ??= {})[side] = permille;
    }
  }
  return Object.keys(table).length > 0 ? table : undefined;
}

const INF_BAD = 10000;

const UNDERFULL_RATIO = Math.cbrt(10);

function maxEndingStretch(minWidth) {
  return minWidth * UNDERFULL_RATIO;
}

const INF_PENALTY = 10000;

const Fitness = {
  Tight: 0,
  Decent: 1,
  Loose: 2,
  VeryLoose: 3,
};

function badness(t, s) {
  if (t <= 0) return 0;
  if (s <= 0) return INF_BAD;
  const r = Math.floor((297 * t) / s);
  if (r > 1290) return INF_BAD;
  return Math.floor((r * r * r + 0x20000) / 0x40000);
}

function fitness(shrinking, b) {
  if (b <= 12) return Fitness.Decent;
  if (shrinking) return Fitness.Tight;
  return b < 100 ? Fitness.Loose : Fitness.VeryLoose;
}

function demerits(linePenalty, b, p) {
  const base = linePenalty + b;
  let d = Math.abs(base) >= 10000 ? 100_000_000 : base * base;
  if (p > 0) d += p * p;
  else if (p > -INF_PENALTY) d -= p * p;
  return d;
}

function demeritsUncapped(linePenalty, b, p) {
  const base = linePenalty + b;
  let d = base * base;
  if (p > 0) d += p * p;
  else if (p > -INF_PENALTY) d -= p * p;
  return d;
}

const CJK_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\u30A0\u30FB\u30FC\u31F0-\u31FF\uFF00-\uFF65\uFFE0-\uFFE6]/u;

const kinsokuNotAtLineStart =
  "、。，．・：；？！゛゜´¨‐–—〜゠…‥" +
  "」』）〕］｝〉》】〙〗〟’”｠»›" +
  "ぁぃぅぇぉっゃゅょゎゕゖ" +
  "ァィゥェォッャュョヮヵヶ" +
  "ㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ" +
  "ーヽヾゝゞ々〻" +
  "｡｣､･ｰ" +
  "!?,.:;)]}‼⁇⁈⁉%‰°′″℃-";

const kinsokuNotAtLineEnd = "「『（〔［｛〈《【〘〖〝‘“｟«‹｢([{";

const NOT_AT_START = new Set(kinsokuNotAtLineStart);
const NOT_AT_END = new Set(kinsokuNotAtLineEnd);

function cjkBreakAllowed(before, after) {
  return !NOT_AT_END.has(before) && !NOT_AT_START.has(after);
}

const CJK_GLUE_STRETCH = 0.1;
const CJK_GLUE_SHRINK = 0.02;

let cjkSegmenter;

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

const SHAPE_BASE = {
  Ł: "L", ł: "l", Đ: "D", đ: "d", Ð: "D", Ø: "O", ø: "o",
  Ŧ: "T", ŧ: "t", Ħ: "H", ħ: "h", Œ: "O", œ: "o", ı: "i", ȷ: "j",
  А: "A", В: "B", С: "C", Е: "E", Ѕ: "S", І: "I", Ј: "J", К: "K",
  М: "M", Н: "H", О: "O", Р: "P", Т: "T", Х: "X", У: "Y",
  а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", у: "y", ѕ: "s", і: "i", ј: "j",
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M",
  Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
  ο: "o",
};

const HAS_MARKS = /^\P{M}\p{M}+$/u;
const baseCache = new Map();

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

function protrusionCodes(table, ch) {
  let cur = ch;
  for (let i = 0; i < 3 && cur !== null; i++) {
    const entry = table[cur];
    if (entry !== undefined) return entry;
    cur = baseOf(cur);
  }
  return undefined;
}

const latinProtrusion = {
  ".": { r: 700 },
  ",": { r: 500 },
  ":": { r: 500 },
  ";": { r: 300 },
  "!": { r: 100 },
  "?": { r: 100 },

  "-": { l: 500, r: 500 },
  "‐": { l: 500, r: 500 },
  "–": { l: 200, r: 200 },
  "—": { l: 150, r: 150 },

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
  "'": { l: 300, r: 400 },
  '"': { l: 300, r: 300 },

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

  k: { r: 50 },
  r: { r: 50 },
  v: { l: 50, r: 50 },
  w: { l: 50, r: 50 },
  x: { l: 50, r: 50 },
  y: { r: 50 },

  "،": { r: 500 },
  "؛": { r: 300 },
  "؟": { r: 100 },
  "۔": { r: 700 },
  "־": { l: 500, r: 500 },
  "׳": { l: 300, r: 400 },
  "״": { l: 300, r: 300 },

  O: { l: 50, r: 50 },
  C: { l: 50 },
  G: { l: 50 },
  Q: { l: 50, r: 70 },
};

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

const HANG = 1000;
const FLUSH = 0;

function classify(base, chars, side, code) {
  const out = { ...base };
  for (const ch of chars) out[ch] = { ...out[ch], [side]: code };
  return out;
}

const hangingPunctuation = classify(
  classify({}, hangingCharacters.end, "r", HANG),
  hangingCharacters.start,
  "l",
  HANG,
);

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

const SOFT_HYPHEN = "\u00AD";
const WORD_CORE = /^(\P{L}*)(\p{L}+)(\P{L}*)$/u;
const MIN_HYPHENATION_LENGTH = 5;

function isBreakingDash(code) {
  return code === 0x2d || code === 0x2010 || code === 0x2013 || code === 0x2014;
}

function isAnyDash(code) {
  return code === 0x2d || (code >= 0x2010 && code <= 0x2015);
}

const NO_LINE_START = /[,.;:!?%)\]}\u00BB\u203A\u2019\u201D\u2026\u2030\u203C\u2047\u2048\u2049]/;

const NO_LINE_END = /[([{\u00AB\u2039\u2018\u201C\u00BF\u00A1]/;
const DIGIT = /\p{Nd}/u;

const NEAR_PROHIBITIVE_PENALTY = 9999;

const FIXED_SPACE_BREAK_PENALTY = 0;

const ATOMIC_BREAK_PENALTY = 500;

const TEXT_SEPARATOR_SPLIT =
  /([\u0009\u000A\u000D\u0020]+|[\u1680\u2000-\u200A\u205F\u3000])/;

function mayBeCJK(text) {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 0x1100) return true;
  }
  return false;
}

function textMakesBox(text) {
  return /[^\u0009\u000A\u000D\u0020\u00AD]/u.test(text);
}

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

function breakEndBox(para, b) {
  const i = para.lastBoxBefore[b];
  if (i < 0) return undefined;
  const box = para.items[i];
  return box.type === ItemType.Box ? box : undefined;
}

function rpAt(it, endBox) {
  if (it.type === ItemType.Penalty && it.width > 0) return it.rp;
  return endBox === undefined ? 0 : endBox.rp;
}

function endingFloorRatio(need, glueY, flexY, maxRatio) {
  if (need <= 0) return 0;
  const flexCap = Math.min(maxRatio, 1);
  if (!(need <= glueY * maxRatio + flexY * flexCap)) return null;
  const pooled = need / (glueY + flexY);
  if (pooled <= flexCap) return pooled;
  return glueY > 0 ? (need - flexY * flexCap) / glueY : flexCap;
}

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

function splitAtDashes(token) {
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

function beforeTrailingDashes(chunk) {
  let i = chunk.length - 1;
  while (i >= 0 && isAnyDash(chunk.charCodeAt(i))) i--;
  return i >= 0 ? chunk[i] : "";
}

function dashJunctionClass(before, after) {
  const stem = beforeTrailingDashes(before);
  if (stem === "" || NO_LINE_END.test(stem)) return 0;
  const next = after[0];
  if (NO_LINE_START.test(next)) return 0;
  return DIGIT.test(next) && DIGIT.test(stem) ? 3 : 2;
}

function clipExclusion(exclusion, start, length) {
  const end = start + length;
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

function excludeFlow(text, start, exclusion) {
  const clipped = clipExclusion(exclusion ?? undefined, start, text.length);
  if (clipped === null) return { flowText: text };
  return {
    flowText: text.slice(0, clipped.start) + text.slice(clipped.end),
    flowExclusion: clipped,
  };
}

const LAZY_ADVANCE = -1;

function protrusionTable(opts, run, firstLine) {
  if (opts.protrusion === false) return false;
  return firstLine
    ? (run.protrusionFirst ?? opts.protrusionFirst ?? run.protrusion ?? opts.protrusion)
    : (run.protrusion ?? opts.protrusion);
}

function renderedChar(ch, run) {
  return caseTransformedText(ch, run.textTransform);
}

function protrusionHang(
  table,
  measure,
  ch,
  run,

  advanceOrLazy,
  side,
) {
  if (table === false) return 0;
  const code = protrusionCodes(table, renderedChar(ch, run))?.[side] ?? 0;
  return protrusionHangForCode(code, measure, ch, run, advanceOrLazy, side);
}

function protrusionHangForCode(code, measure, ch, run, advanceOrLazy, side) {
  const advCode = Math.min(1000, code);
  if (advCode === 0) return 0;
  const advance = advanceOrLazy < 0 ? measure.charAdvance(ch, run) : advanceOrLazy;
  const advHang = (advCode / 1000) * advance;
  if (run.protrudeInkOnly === true && measure.inkBearings !== undefined) {
    return Math.min(advHang, measure.inkBearings(ch, run)[side]);
  }
  if (side === "l" && measure.inkBearings !== undefined) {
    return Math.min(advHang, Math.max(0, advance - measure.inkBearings(ch, run).r));
  }
  return advHang;
}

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
  if (tail.length === 0) return hang;
  const credit = run.protrusionCredit ?? opts.protrusionCredit ?? false;
  return hang + protrusionHang(credit, measure, firstCodePoint(tail), run, LAZY_ADVANCE, "l");
}

function trailingProtrusion(opts, measure, text, run) {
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
  if (head.length === 0) return hang;
  const credit = run.protrusionCredit ?? opts.protrusionCredit ?? false;
  return hang + protrusionHang(credit, measure, lastCodePoint(head), run, LAZY_ADVANCE, "r");
}

function buildItems(texts, runs, opts, measure) {
  const items = [];
  let pendingSpaceRun = -1;
  let pendingLeadingSpace = false;
  let hasBox = false;
  let hasFlowBox = false;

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

  let atomicBreakPending = false;

  const emitBox = (box, runIndex) => {
    if (pendingPad > 0 || pendingPaintedStart) {
      if (pendingPad > 0) {
        box.width += pendingPad;
        box.padPx = (box.padPx ?? 0) + pendingPad;
      }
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

  const pieceText = [];
  const pieceAfter = [];
  const pieceFromHyphenator = [];
  let pieceCount = 0;

  const chunkPieces = (chunk, noHyphens) => {
    if (noHyphens) {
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
    if (opts.hyphenate && chunk.length >= MIN_HYPHENATION_LENGTH) {
      const m = WORD_CORE.exec(chunk);
      if (m && m[2].length >= MIN_HYPHENATION_LENGTH) {
        const prefix = m[1];
        const core = m[2];
        const suffix = m[3];
        const parts = opts.hyphenate(core.toLowerCase());
        let nonEmpty = 0;
        let joined = 0;
        for (const part of parts) {
          if (part.length > 0) nonEmpty++;
          joined += part.length;
        }
        if (nonEmpty > 1 && joined === core.length) {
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

  const flushPendingSpace = (
    nextRun,
    dashInitial = false,
    fixedSpaceInitial = false,
    nextInitial = "",
    nextAtomic = false,
  ) => {
    if (pendingSpaceRun < 0 && (atomicBreakPending || nextAtomic) && !fixedSpaceInitial) {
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

    pieceCount = 0;
    if (pieceKey !== undefined) {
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
        if (pieceCount > first) {
          pieceAfter[pieceCount - 1] =
            c < chunks.length - 1 ? dashJunctionClass(chunks[c], chunks[c + 1]) : 0;
        }
      }
    }
    if (pieceCount === 0) return;

    flushPendingSpace(runIndex, isAnyDash(token.charCodeAt(0)), false, firstCodePoint(token));

    if (pieceCount === 1 && pieceAfter[0] === 0 && exclusion === null) {
      const only = pieceText[0];
      emitBox(makeBox(only, runIndex, measure.width(only, run)), runIndex);
      return;
    }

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

  const pushAtomic = (widthPx, runIndex) => {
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
    atomicBreakPending = occupies && pieceKey === undefined;
  };

  const pushOtherSpace = (separator, runIndex, exclusion) => {
    const run = runs[runIndex];
    flushPendingSpace(runIndex, false, true);
    const precedingItem = items[items.length - 1];
    const leadingGlue =
      precedingItem?.type === ItemType.Glue && precedingItem.fixedSpaceInitial === true
        ? precedingItem
        : undefined;
    let chainIndex = items.length - 1;
    if (leadingGlue !== undefined) chainIndex -= 2;
    const boundary = items[chainIndex];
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

  const pushCJKToken = (token, runIndex, exclusion) => {
    const run = runs[runIndex];
    const clean = token.split(SOFT_HYPHEN).join("");
    if (clean.length === 0) return;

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
          penalty:
            prev.group.flowText.length > 0 &&
            pieceKey === undefined &&
            cjkBreakAllowed(before, after)
              ? 0
              : INF_PENALTY,
          width: 0,
          flagged: false,
          hyphen: false,
          rp: 0,
          run: runIndex,
          cjk: true,
        });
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
      pushAtomic(piece.atomic.widthPx, run);
    }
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
        lb.paintedEnd = true;
        lb.rp =
          opts.protrusion === false
            ? 0
            : Math.max(piece.boxEndProtrusionPx, piece.padEndPx ?? 0);
      } else if (lb.paintedEnd === true) {
        if (opts.protrusion !== false) lb.rp += piece.padEndPx ?? 0;
      } else {
        lb.rp = 0;
      }
    }
  }
  pieceKey = undefined;
  piecePaintedStart = false;
  piecePaintedEnd = false;

  pushPenalty(INF_PENALTY, 0, false, false, 0, 0);
  items.push({ type: ItemType.Glue, width: 0, stretch: 0, stretchFil: 1, shrink: 0, run: 0 });
  pushPenalty(-INF_PENALTY, 0, false, false, 0, 0);

  return withSums(items, runs);
}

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

const FRAGMENT_WIDTH_TOLERANCE_PX = 0.5;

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

function physicalFloatSide(value, direction) {
  if (value === "left" || value === "right") return value;
  if (value === "inline-start") return direction === "rtl" ? "right" : "left";
  if (value === "inline-end") return direction === "rtl" ? "left" : "right";
  return null;
}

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

function paragraphContentBox(p, paragraphStyle) {
  const rect = p.getBoundingClientRect();
  return {
    left: rect.left + pxValue(paragraphStyle.borderLeftWidth) + pxValue(paragraphStyle.paddingLeft),
    right: rect.right - pxValue(paragraphStyle.borderRightWidth) - pxValue(paragraphStyle.paddingRight),
    top: rect.top + pxValue(paragraphStyle.borderTopWidth) + pxValue(paragraphStyle.paddingTop),
    lineHeight: parseFloat(paragraphStyle.lineHeight) || pxValue(paragraphStyle.fontSize) * 1.2,
  };
}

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
      if (side === "left" ? line.left < edge - tolerance : line.right > edge + tolerance) return true;
    }
  }
  return false;
}

function lastLineRaggedAt(paragraphStyle, floatSide) {
  if (paragraphStyle.textAlign === "justify-all") return false;
  const last = paragraphStyle.getPropertyValue("text-align-last") || "auto";
  if (last === "justify") return false;
  if (last === "center") return true;
  const direction = paragraphStyle.direction === "rtl" ? "rtl" : "ltr";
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
    if (skipLastLine && i === lines.length - 1) break;
    const observed =
      floatSide === "left" ? line.left - content.left : content.right - line.right;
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

const RULES_PER_PARAGRAPH = 24;

function beginScanBatch(paragraphCount) {
  return {
    firstLetterRoots: new Map(),
    ruleBudget: paragraphCount * RULES_PER_PARAGRAPH,
  };
}

function endScanBatch(batch) {
  batch.firstLetterRoots.clear();
}

const MAX_RULE_DEPTH = 12;

function rulesMentionFirstLetter(rules, depth) {
  if (depth > MAX_RULE_DEPTH) return true;
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (rule === undefined) continue;
    if (rule.selectorText !== undefined && rule.selectorText.includes("first-letter")) {
      return true;
    }
    const imported = rule.styleSheet;
    if (imported != null && sheetMentionsFirstLetter(imported, depth + 1)) return true;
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
  const answer = rules === null || rules > batch.ruleBudget || rootMentionsFirstLetter(root);
  batch.firstLetterRoots.set(root, answer);
  return answer;
}

function mayHaveFirstLetterRule(p, batch) {
  if (batch === undefined) return true;
  if (p.assignedSlot !== null) return true;
  const doc = p.ownerDocument;
  const root = p.getRootNode();
  if (root === doc) return rootMayHaveFirstLetterRule(batch, doc);
  const shadowRoot = doc.defaultView?.ShadowRoot;
  if (shadowRoot === undefined || !(root instanceof shadowRoot)) return true;
  return (
    rootMayHaveFirstLetterRule(batch, root) ||
    rootMayHaveFirstLetterRule(batch, doc)
  );
}

function floatDetailsOf(p, text, paragraphStyle, fragmentCount, batch) {
  if (!mayHaveFirstLetterRule(p, batch)) return null;
  const view = p.ownerDocument.defaultView;
  if (view === null) return null;
  let style;
  try {
    style = view.getComputedStyle(p, "::first-letter");
  } catch {
    return "could not inspect ::first-letter style";
  }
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

function boxTransformed(style) {
  const scale = style.getPropertyValue("scale");
  const rotate = style.getPropertyValue("rotate");
  return (
    style.transform !== "none" ||
    (scale !== "" && scale !== "none") ||
    (rotate !== "" && rotate !== "none")
  );
}

function activeAtomicElement(box) {
  if (box.source.isConnected) return box.source;
  return box.rendered?.isConnected === true ? box.rendered : null;
}

function atomicAdvance(box) {
  if (!box.inFlow) return 0;
  const el = activeAtomicElement(box);
  if (el === null) return null;
  const view = el.ownerDocument.defaultView;
  if (view === null) return null;
  const rect = el.getBoundingClientRect();
  if (box.widthPx > 0 && rect.width === 0 && rect.height === 0) return null;
  const style = view.getComputedStyle(el);
  if (boxTransformed(style)) return null;
  const margins =
    (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
  return Math.max(0, rect.width + margins);
}

function atomicWidthStale(box) {
  const width = atomicAdvance(box);
  return width !== null && Math.abs(width - box.widthPx) > ATOMIC_WIDTH_EPSILON_PX;
}

function refreshAtomicBox(box) {
  const width = atomicAdvance(box);
  if (width === null || Math.abs(width - box.widthPx) <= ATOMIC_WIDTH_EPSILON_PX) return false;
  box.widthPx = width;
  return true;
}

const ATOMIC_WIDTH_EPSILON_PX = 0.01;

function refreshAtomicWidths(scan) {
  let changed = false;
  for (const run of scan.runs) {
    if (run.atomic !== undefined && refreshAtomicBox(run.atomic)) changed = true;
  }
  return changed;
}

function clearAtomicRendered(scan) {
  for (const run of scan.runs) {
    if (run.atomic !== undefined) run.atomic.rendered = null;
  }
}

function paragraphStyleKey(style) {
  const spec = fontSpecOf(style);
  return [
    spec.key,
    spec.hyphens,
    spec.direction,
    style.display,
    style.whiteSpace,
    style.textTransform,
    style.writingMode,
    style.lineHeight,
    style.minWidth,
    style.contain,
  ].join(" ");
}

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

const ATOMIC_DISPLAYS = new Set([
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline-table",
  "inline flow-root",
  "inline math",
  "math",
]);

const UNCLONEABLE =
  "canvas,iframe,video,audio,object,embed,input,button,select,textarea,slot," +
  '[contenteditable=""],[contenteditable="true"]';

const ATOMIC_PINNED_PROPERTIES = [
  "white-space",
  "letter-spacing",
  "word-spacing",
  "font-stretch",
  "font-kerning",
  "text-align",
];

const UNSUPPORTED_SCRIPTS = /[\u0E00-\u0EFF]/;

const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

const STRONG_RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

const NON_RTL_LETTER = /(?![\p{Script=Hebrew}\p{Script=Arabic}])\p{L}/u;

const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;

const FORCED_LINE_SEPARATORS = /[\u2028\u2029]/;

const DIVERGENT_CONTROLS = /[\u000B\u000C]/;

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

const MARGIN_PROPS = ["marginLeft", "marginRight"];

function transparentColor(color) {
  const value = color.trim().toLowerCase();
  if (value === "transparent") return true;
  if (/^rgba\([^)]*,\s*0(?:\.0*)?%?\s*\)$/.test(value)) return true;
  return /\/\s*0(?:\.0*)?%?\s*\)$/.test(value);
}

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
    const reach = blur + spread;
    if (offsetX - reach < 0) left = true;
    if (offsetX + reach > 0) right = true;
  }
  return direction === "rtl" ? { start: right, end: left } : { start: left, end: right };
}

function paintedInlineEdges(style, direction) {
  const clips = style.backgroundClip.split(",").map((clip) => clip.trim());
  const clippedToText = clips.length > 0 && clips.every((clip) => clip === "text");
  const background =
    !clippedToText &&
    (style.backgroundImage !== "none" || !transparentColor(style.backgroundColor));
  if (background) return { start: true, end: true };
  return shadowPaintedEdges(style.boxShadow, direction);
}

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

function supportedTextTransform(value) {
  return value === "none" || value === "uppercase" || value === "lowercase";
}

function atomicFontSamples(el) {
  const view = el.ownerDocument.defaultView;
  if (view === null) return [];
  const textByFont = new Map();
  const styles = new Map();
  const walker = el.ownerDocument.createTreeWalker(el, 4 );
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

function readAtomicBox(el, elStyle) {
  const outOfFlow = elStyle.position === "absolute" || elStyle.position === "fixed";
  const inFlowAtomic =
    !outOfFlow &&
    (ATOMIC_DISPLAYS.has(elStyle.display) || el.tagName.toUpperCase() === "MATH");
  if (!outOfFlow && !inFlowAtomic) return null;
  const name = el.tagName.toLowerCase();
  if (elStyle.float !== "none") return "floated element is not a leading direct child";
  if (el.shadowRoot !== null) return `atomic <${name}> hosts a shadow root`;
  if (el.querySelector(UNCLONEABLE) !== null) {
    return `atomic <${name}> contains content a clone would not reproduce`;
  }
  if (outOfFlow) {
    return { source: el, widthPx: 0, inFlow: false, fonts: [], rendered: null, style: [] };
  }
  if (boxTransformed(elStyle)) return `transformed atomic <${name}>`;
  const rect = el.getBoundingClientRect();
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

function inlineBailReason(el, elStyle, paragraphStyle, padded) {
  const name = el.tagName.toLowerCase();
  if (elStyle.float !== "none") return "floated element is not a leading direct child";
  if (
    elStyle.display !== "inline" ||
    (elStyle.position !== "static" && elStyle.position !== "relative")
  ) {
    return `non-inline-flow <${name}> (display/float/position)`;
  }
  if (MARGIN_PROPS.some((prop) => (parseFloat(elStyle[prop]) || 0) !== 0)) {
    return `inline <${name}> has a horizontal margin`;
  }
  const decorationBreak =
    elStyle.getPropertyValue("box-decoration-break") ||
    elStyle.getPropertyValue("-webkit-box-decoration-break");
  if (padded && decorationBreak === "clone") {
    return `box-decoration-break: clone on padded <${name}>`;
  }
  if (!supportedTextTransform(elStyle.textTransform)) {
    return `text-transform: ${elStyle.textTransform} on <${name}>`;
  }
  if (
    elStyle.direction !== paragraphStyle.direction ||
    (elStyle.unicodeBidi !== "normal" && elStyle.unicodeBidi !== "isolate")
  ) {
    return `direction/unicode-bidi override on <${name}>`;
  }
  if (elStyle.whiteSpace !== "normal" && elStyle.whiteSpace !== "nowrap") {
    return `white-space: ${elStyle.whiteSpace} on <${name}>`;
  }
  return null;
}

function readParagraph(p, batch) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return "detached from its document";
  const cs = view.getComputedStyle(p);

  if (cs.display === "none") return "display: none";
  if (cs.whiteSpace !== "normal") return `white-space: ${cs.whiteSpace} on the paragraph`;
  if (!supportedTextTransform(cs.textTransform)) return `text-transform: ${cs.textTransform}`;
  if (cs.writingMode !== "horizontal-tb") return `writing-mode: ${cs.writingMode}`;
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

  const attachInlineExtras = (el, before, insets, padded, painted) => {
    if (!padded && !painted.start && !painted.end) return null;
    const inside = runs.slice(before);
    let firstBoxAt = -1;
    let lastBoxAt = -1;
    for (let i = 0; i < inside.length; i++) {
      const run = inside[i];
      if (run.atomic === undefined && !textMakesBox(run.text)) continue;
      if (firstBoxAt < 0) firstBoxAt = i;
      lastBoxAt = i;
    }
    if (padded) {
      if (firstBoxAt < 0) return `padded <${el.tagName.toLowerCase()}> with no text content`;
      const first = runs[before];
      const last = runs[runs.length - 1];
      first.padStartPx = (first.padStartPx ?? 0) + insets.start;
      last.padEndPx = (last.padEndPx ?? 0) + insets.end;
      last.padEndOwner = el;
    }
    if ((painted.start || painted.end) && firstBoxAt >= 0) {
      if (painted.start) {
        let startInset = 0;
        for (let i = 0; i <= firstBoxAt; i++) {
          startInset += inside[i].padStartPx ?? 0;
        }
        const firstBoxRun = inside[firstBoxAt];
        firstBoxRun.boxStartProtrusionPx = startInset;
        firstBoxRun.boxStartProtrusionOwner = el;
      }
      if (painted.end) {
        let endInset = 0;
        for (let i = lastBoxAt; i < inside.length; i++) {
          endInset += inside[i].padEndPx ?? 0;
        }
        inside[inside.length - 1].boxEndProtrusionPx = endInset;
        inside[lastBoxAt].boxEndProtrusionOwner = el;
      }
    }
    return null;
  };

  const walk = (node, chain, spec, atomicKey, floatInnerStyle) => {
    let adjacentTextRun = null;
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (skip !== null) return;
      if (node === p && omittedNodes.has(child)) continue;
      if (child.nodeType === 3 ) {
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
      } else if (child.nodeType === 1 ) {
        adjacentTextRun = null;
        const el = child;
        const tag = el.tagName.toUpperCase();
        if (tag === "BR") {
          const elStyle = view.getComputedStyle(el);
          if (elStyle.display === "none") continue;
          skip = hardBreakBailReason(elStyle);
          if (skip !== null) return;
          hardBreaks.push({ source: el, ancestors: chain, afterRun: runs.length });
          continue;
        }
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

function contentWidthOf(p) {
  const view = p.ownerDocument.defaultView;
  if (view === null) return "zero content width";
  const cs = view.getComputedStyle(p);
  const fragments = fragmentBoxesOf(p, cs);
  return fragments.ok ? fragments.contentWidth : fragments.reason;
}

const BLOCKY_TAGS =
  /^(?:P|DIV|LI|UL|OL|BLOCKQUOTE|H[1-6]|PRE|TABLE|TR|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|FIGCAPTION)$/;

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

function isJustifBoundaryJoint(node) {
  const parent = node.parentElement;
  return (
    node.data === " " &&
    parent !== null &&
    parent.closest(".justif-seg") === null &&
    parent.closest("[data-justif]") !== null
  );
}

function isClonedBoundaryJoint(node) {
  const parent = node.parentElement;
  return node.data === " " && (parent === null || parent.closest(".justif-seg") === null);
}

function removeCopiedBoundaryJoints(range, fragment) {
  const included = nonEmptyTextNodesInRange(range);
  if (included.length === 0) return;
  const trimLeading = isJustifBoundaryJoint(included[0]);
  const trimTrailing = isJustifBoundaryJoint(included[included.length - 1]);
  if (!trimLeading && !trimTrailing) return;

  const cloned = nonEmptyTextNodesInRange(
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

function removeVoidJoints(fragment) {
  for (const joint of fragment.querySelectorAll(".justif-joint-void")) joint.remove();
}

function unwrapScaled(fragment) {
  for (const el of fragment.querySelectorAll(".justif-scale")) el.replaceWith(...el.childNodes);
}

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

function hangCarrierShed(seg) {
  return (
    (seg.physicalEndHangPx ?? 0) +
    (seg.hyphenLetterSpacingPx === undefined ? (seg.physicalPadPx ?? 0) : 0)
  );
}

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

const WRAP_SAFETY_PAD_PX = 1.5;

const CORRECTION_WINDOW_PX = -(2 * WRAP_SAFETY_PAD_PX);
const FLOAT_WRAP_SPARE_PX = 0.25;

const OBJECT_WRAP_SPARE_PX = 0.25;
const STYLE_ID = "justif-style";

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
  ".justif-seg,.justif-hyphen,.justif-break{overflow-wrap:normal;word-break:normal;line-break:auto}" +
  ".justif-seg{white-space:nowrap}" +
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
  ".justif-joint{font-size:0;line-height:0}" +
  "[data-justif-dropcap]::first-letter{all:unset!important}" +
  '.justif-hyphen{white-space:nowrap}.justif-hyphen::after{content:"-"}' +
  ".justif-no-transition{transition-property:none!important}" +
  '.justif-break::after{content:"\u200B"}' +
  '.justif-weld-end::after{content:"\u2060"}' +
  '@supports (content:"-" / ""){.justif-hyphen::after{content:"-" / ""}' +
  '.justif-break::after{content:"\u200B" / ""}' +
  '.justif-weld-end::after{content:"\u2060" / ""}' +
  '.justif-generated-weld-start::before{content:"\u2060" / ""}' +
  '.justif-scale-weld::before{content:"\u2060" / ""}' +
  '.justif-generated-weld-end::after{content:"\u2060" / ""}' +
  '.justif-generated-outer-weld::before{content:"\u2060" / ""}}';

const TEXT_AUTOSIZING_DECLARATIONS = [
  ["-webkit-text-size-adjust", "100%"],
  ["text-size-adjust", "100%"],
];

function disableTextAutosizing(el) {
  for (const [property, value] of TEXT_AUTOSIZING_DECLARATIONS) {
    el.style.setProperty(property, value, "important");
  }
}

const styledRoots = new WeakSet();

function ensureStylesheet(root) {
  if (styledRoots.has(root)) return;
  const isDoc = root.nodeType === 9;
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

function writeParagraph(
  p,
  contents,
  lineWidths,
  contentWidth,
  physicalFitLines = 0,
  leadingFloat,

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
  const lineElements = [[]];
  const atomicBindings = [];
  const generatedOwners = [];

  const fragment = doc.createDocumentFragment();
  let renderedFloat = null;
  let keptFloat = null;
  if (leadingFloat !== undefined) {
    if (previousFloat != null && previousFloat.parentNode === p) {
      keptFloat = previousFloat;
      renderedFloat = previousFloat;
    } else {
      for (const node of leadingFloat.leadingTrivia) fragment.append(node.cloneNode(true));
      renderedFloat = leadingFloat.source.cloneNode(true);
      fragment.append(renderedFloat);
    }
  }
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
      const entries = lineElements[lineElements.length - 1];
      const prevEntry = entries[entries.length - 1];
      if (prevEntry !== undefined && prevEntry.marginEndEl.style.marginInlineEnd !== "") {
        hyphen.style.marginInlineEnd = prevEntry.marginEndEl.style.marginInlineEnd;
        prevEntry.marginEndEl.style.marginInlineEnd = "";
      }
      if (prevEntry?.seg?.hyphenLetterSpacingPx !== undefined) {
        hyphen.style.letterSpacing = px(prevEntry.seg.hyphenLetterSpacingPx);
      }
      prevContainer.append(hyphen);
      pushEntry({ el: hyphen, seg: null, marginEndEl: hyphen });
    }
    if (segment.joint !== "none") {
      lineElements.push([]);
      const depth = Math.min(commonDepth(segment.ancestors), stack.length);
      closeTo(depth);
      const container = containerAt(depth);
      if (segment.joint === "space") {
        const space = doc.createTextNode(" ");
        if (segment.jointFlat !== true && segment.jointVoid !== true) {
          container.append(space);
        } else {
          const flat = doc.createElement("span");
          flat.className =
            segment.jointVoid === true ? "justif-joint justif-joint-void" : "justif-joint";
          flat.append(space);
          container.append(flat);
        }
      } else {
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
      for (const [property, value] of segment.atomic.box.style) {
        clone.style?.setProperty(property, value);
      }
      atomicBindings.push({ box: segment.atomic.box, clone });
      if (segment.atomic.weldStart) el.append(WORD_JOINER);
      el.append(clone);
      if (segment.atomic.weldEnd) el.append(WORD_JOINER);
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
    const scale =
      segment.scale !== undefined && segment.scale.graphemes > 0 ? segment.scale : undefined;
    const k = scale?.factor ?? 1;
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
      el.style.fontKerning = "none";
      el.style.setProperty("text-spacing-trim", "space-all");
    }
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

const states = new WeakMap();

function restoreStyleAttribute(el, style) {
  if (style === null) {
    el.setAttribute("style", "");
    el.removeAttribute("style");
  } else {
    el.setAttribute("style", style);
  }
}

const KEY_PROPERTIES = new Set([
  "hyphens",
  "-webkit-hyphens",
  "text-indent",
  "min-width",
  "contain",
]);

const NO_TRANSITION_CLASS = "justif-no-transition";

function maskAuthorStyle(p, state, property, value, priority = "") {
  maskAuthorStyles(p, state, [[property, value]], priority);
}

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

function authorRewroteStyleAttribute(p, saved) {
  const probe = p.ownerDocument.createElement("span");
  if (saved !== null) probe.setAttribute("style", saved);
  return declarationSet(probe.style) !== declarationSet(p.style);
}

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

function unmaskAuthorStyle(p, state, property) {
  const kept = [];
  for (const mask of state.masked) {
    if (property && mask.property !== property) {
      kept.push(mask);
      continue;
    }
    if (p.style.getPropertyValue(mask.property) !== mask.ours) continue;
    if (mask.author === "") p.style.removeProperty(mask.property);
    else p.style.setProperty(mask.property, mask.author, mask.authorPriority);
  }
  state.masked = kept;
}

function firstLineIndentPx(state) {
  return state.scan.textIndentPct !== null
    ? state.scan.textIndentPct * state.width
    : state.scan.textIndent;
}

function forgetNativeHang(state) {
  if (state.nativeIndent === null) return false;
  state.nativeIndent = null;
  return true;
}

function clearNativeHang(p, state) {
  if (!forgetNativeHang(state)) return false;
  state.masked = [];
  restoreStyleAttribute(p, state.originalStyleAttr);
  return true;
}

function nativeHangIndent(state, hangPx) {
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
  maskAuthorStyle(p, state, "hanging-punctuation", "none");
  return true;
}

function withInlineSizeContainment(authorContain) {
  if (authorContain === "strict" || authorContain.includes("size")) return authorContain;
  if (authorContain === "content") return "inline-size layout style paint";
  return !authorContain || authorContain === "none"
    ? "inline-size"
    : `${authorContain} inline-size`;
}

function restoreManagedOutput(
  p,
  state,

  styleAttribute = "restore",
) {
  const clearedHang =
    styleAttribute === "restore" ? clearNativeHang(p, state) : forgetNativeHang(state);
  if (!state.enhanced) return clearedHang;
  p.replaceChildren(state.original);
  clearAtomicRendered(state.scan);
  if (styleAttribute === "restore") {
    restoreStyleAttribute(p, state.originalStyleAttr);
    state.masked = [];
  }
  p.removeAttribute("data-justif");
  p.removeAttribute("data-justif-dropcap");
  state.lastPatch = "";
  state.enhanced = false;
  state.renderedFloat = null;
  return true;
}

function beginEnhancement(p, state) {
  state.original.append(...p.childNodes);
  state.enhanced = true;
  p.setAttribute("data-justif", "");
  if (state.scan.floatIntrusion?.kind === "first-letter") {
    p.setAttribute("data-justif-dropcap", "");
  }
  maskAuthorStyles(p, state, TEXT_AUTOSIZING_DECLARATIONS, "important");
  maskAuthorStyle(p, state, "text-align", state.scan.direction === "rtl" ? "right" : "left");
  if (state.scan.justifyAll) {
    const last = state.scan.direction === "rtl" ? "right" : "left";
    maskAuthorStyle(p, state, "text-align-last", last);
  }
  maskAuthorStyle(p, state, "hanging-punctuation", "none");
  maskAuthorStyle(p, state, "overflow-wrap", "normal");
  maskAuthorStyle(p, state, "word-break", "normal");
  maskAuthorStyle(p, state, "line-break", "auto");
  if (state.scan.specs[state.scan.baseSpec].hyphens === "auto") {
    maskAuthorStyles(p, state, [
      ["hyphens", "manual"],
      ["-webkit-hyphens", "manual"],
    ]);
  }
}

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
  const CORRECTION_CHUNK = 100;

  let viewObserverReady = false;

  const seedNearViewport = (batch) => {
    const root = document.documentElement;
    const width = root.clientWidth || window.innerWidth;
    const height = root.clientHeight || window.innerHeight;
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
      const rank = (p) =>
        (viewObserver !== null && !nearViewport.has(p) ? 2 : 0) +
        ((host.ownedState(p)?.scan.floatIntrusion ?? null) !== null ? 0 : 1);
      els.sort((a, b) => rank(a) - rank(b));
    }
    return els;
  };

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
        if (host.destroyed()) return;
      }
    }
    if (wrote && anchor !== null) {
      const delta = anchor.getBoundingClientRect().top - anchorTop;
      if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
    }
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

  const onWidths = (widths) => {
    for (const [el, observed] of widths) {
      const state = host.ownedState(el);
      if (state === undefined || state.observedInline === observed) continue;
      state.observedInline = observed;
      const width = contentWidthOf(el);
      if (typeof width === "string") continue;
      if (Math.abs(width - state.width) < 0.05) {
        pendingWidths.delete(el);
        continue;
      }
      pendingWidths.set(el, width);
      host.suspendWidthObservation(el);
    }
    if (pendingWidths.size > 0) {
      for (const p of pendingFloatRelayout) host.suspendWidthObservation(p);
      pendingOrder = visibleFirst([...new Set([...pendingWidths.keys(), ...pendingFloatRelayout])]);
      pendingCursor = 0;
      if (!sliceQueued) drainPending();
    }
  };

  const reset = () => {
    pendingWidths.clear();
    pendingFloatRelayout.clear();
    pendingCorrections.clear();
    hiddenCorrections.clear();
    pendingOrder = [];
  };

  return {
    tracksViewport: viewObserver !== null,
    viewportReady: () => viewObserverReady,
    seedNearViewport,
    restartPendingOrder,
    onWidths,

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

function foreignMutated(entries) {
  return entries.some(({ el, seg, scaleEl }) => {
    if (seg === null) return false;
    if (scaleEl !== undefined) {
      const { lead, trail } = seg.edgeTrim;
      return (
        scaleEl.parentNode !== el ||
        el.childNodes.length !== (lead > 0 ? 1 : 0) + 1 + (trail > 0 ? 1 : 0) ||
        el.textContent !== seg.text ||
        !ownTextShape(scaleEl, seg.text.slice(lead, seg.text.length - trail), seg)
      );
    }
    if (seg.atomic !== undefined) {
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

function ownTextShape(host, text, seg) {
  const singleText =
    host.childNodes.length === 1 &&
    host.firstChild?.nodeType === 3 &&
    host.firstChild.data === text;
  if (hangCarrierShed(seg) <= 0) return singleText;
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

const LINE_START_TOLERANCE_PX = 1;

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
    const later = index > 0;
    if (seg === null || (seg.edgeTrim.lead === 0 && seg.edgeTrim.trail === 0)) {
      const rect = elRect ?? el.getBoundingClientRect();
      rectPx += rect.width;
      if (later && !sharesLineBox(rect, lineRect, rtl)) split = true;
    } else {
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
    modelPx += seg?.marginStartPx ?? 0;
    const me = parseFloat(marginEndEl.style.marginInlineEnd) || 0;
    modelPx += me;
    ownMargins += me;
  }
  return { rectPx, modelPx, ownMargins, lineRect, unmeasurable, split };
}

function contentEndOf(fragment, paragraphStyle, rtl) {
  return rtl
    ? fragment.left +
        (parseFloat(paragraphStyle?.borderLeftWidth ?? "") || 0) +
        (parseFloat(paragraphStyle?.paddingLeft ?? "") || 0)
    : fragment.right -
        (parseFloat(paragraphStyle?.borderRightWidth ?? "") || 0) -
        (parseFloat(paragraphStyle?.paddingRight ?? "") || 0);
}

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
    paintRect = endText.scaleEl.getBoundingClientRect();
  } else {
    const node = endText?.el.firstChild;
    const end = endText === undefined ? 0 : endWithoutCollapsibleSpaces(endText.seg.text);
    if (node?.nodeType === 3 && end > 0) {
      if (end === node.length && node === endText.el.lastChild) {
        paintRect = endText.el.getBoundingClientRect();
      } else {
        if (endText.seg.transformChangesLength === true) return null;
        const endPoint = segmentTextPoint(endText.el, end);
        if (endPoint === null) return null;
        range.setStart(node, 0);
        range.setEnd(endPoint.node, endPoint.offset);
        paintRect = range.getBoundingClientRect();
      }
    } else paintRect = paintEndEntry.el.getBoundingClientRect();
  }
  let value = rtl ? -paintRect.left : paintRect.right;
  if (
    paintEndEntry.paintEndEl !== undefined &&
    paintEndEntry.marginEndEl !== paintEndEntry.paintEndEl &&
    paintEndEntry.paintEndEl.contains(paintEndEntry.marginEndEl)
  ) {
    value -= parseFloat(paintEndEntry.marginEndEl.style.marginInlineEnd) || 0;
  }
  return { value, rect: paintRect };
}

function scaleFactorOf(entry) {
  return entry.scaleEl === undefined ? 1 : entry.seg.scale.factor;
}

function distributeAdjustment(textEntries, adjustmentPx) {
  if (Math.abs(adjustmentPx) <= 0.001) return [];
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

function measureCorrections(
  pending,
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
        if (rectPx !== 0) sawInk = true;
        if (unmeasurable) continue;
        const layout = rectPx + modelPx;
        const overflow = layout - availableWidth;
        const textEntries = entries.filter(
          (entry) => entry.seg !== null,
        );
        const endText = textEntries[textEntries.length - 1];
        const objectTighten = endText?.seg.objectTightenPx ?? 0;
        if (overflow > CORRECTION_WINDOW_PX - objectTighten) {
          const rightHang = endText?.seg.rightHangPx ?? 0;
          const physicalEndHang =
            textEntries.reduce((sum, entry) => sum + (entry.seg.physicalEndHangPx ?? 0), 0) +
            (endText?.seg.hyphenEndHangPx ?? 0);
          const physicalPad = textEntries.reduce(
            (sum, entry) => sum + (entry.seg.physicalPadPx ?? 0),
            0,
          );
          const deliberateOverflow = endText?.seg.overflowPx ?? 0;
          const besideFloat = li < physicalFitLines;
          const physicalFit = besideFloat || split;
          const objectSpare =
            entries.some((entry) => entry.seg?.atomic !== undefined) ||
            (entries.length > 1 && entries.some((entry) => entry.scaleEl !== undefined))
              ? OBJECT_WRAP_SPARE_PX
              : 0;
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
          if (Math.abs(adjustmentPx) > 0.001 && spacing.length === 0) continue;
          const lineEndEntry = entries[entries.length - 1];
          paraCorrections.push({
            el: lineEndEntry.el,
            marginEl: lineEndEntry.marginEndEl,
            marginPx: -(rightHang - (besideFloat ? physicalEndHang : 0) + deliberateOverflow),
            spacing: spacing.length > 0 ? spacing : undefined,
          });
        }
      }
      outcomes.push(
        sawInk ? { status: "corrected", corrections: paraCorrections } : { status: "hidden" },
      );
    } catch (error) {
      range = null;
      outcomes.push({ status: "invalid", reason: `threw while measuring: ${describeError(error)}` });
    }
  }
  return outcomes;
}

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

function createCorrectionPass(host) {
  const SETTLE_PASSES = 5;

  const rejectPatch = (entry, reason, note) => {
    if (host.ownedState(entry.p) === undefined) return;
    host.queues.drop(entry.p);
    if (host.bailToNative(entry.p, reason)) note(entry.p);
  };

  const flushPatches = (
    batch,

    changed,
  ) => {
    if (batch.length === 0) return;
    const noteRelayout = (p) => {
      if (changed === undefined) host.emitRelayout(p);
      else changed.add(p);
    };
    if (host.tracksViewport && !host.viewportReady()) host.seedNearViewport(batch);
    let active = batch.filter((entry) => entry.p.isConnected);
    for (let pass = 0; active.length > 0; pass++) {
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
        console.error("justif: correction measurement threw", error);
        const reason = `correction measurement failed: ${describeError(error)}`;
        for (const entry of active) rejectPatch(entry, reason, noteRelayout);
        return;
      }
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
            if (pass >= SETTLE_PASSES) break;
            wrote = true;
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
              revertGuard(entry);
            } else {
              rejectPatch(entry, "content width collapsed to zero", noteRelayout);
            }
            break;
          case "resized": {
            const state = host.ownedState(entry.p);
            if (state === undefined) {
              wrote = true;
              break;
            }
            if (pass >= SETTLE_PASSES) {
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

  const intrinsicRepair = (minWidth, contain) => {
    if (minWidth === "auto") return { property: "min-width", value: "0px" };
    const guarded = withInlineSizeContainment(contain);
    return guarded === contain ? null : { property: "contain", value: guarded };
  };

  const revertGuard = (entry) => {
    const state = host.ownedState(entry.p);
    if (state !== undefined && entry.guardProperty !== undefined) {
      unmaskAuthorStyle(entry.p, state, entry.guardProperty);
    }
    entry.guard = "cleared";
  };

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
      revertGuard(entry);
      return;
    }
    state.width = width;
    state.lastPatch = "";
    const outcome = host.safePatch(entry.p);
    if (outcome.pending !== null) entry.pending = outcome.pending;
    if (outcome.changed) note(entry.p);
  };

  return { flushPatches };
}

function floatGeometryEquals(a, b) {
  return Math.abs(a.inlineSize - b.inlineSize) <= 0.05 && a.lines === b.lines;
}

function createFloatTracking(host) {
  let floatObserver = null;

  const observedFloat = new Map();
  const floatParagraph = new WeakMap();

  const refreshElementFloat = (p, state, intrusion, source, verify) => {
    if (host.queues.pendingWidths.has(p)) return "stale";
    const widthNow = contentWidthOf(p);
    if (typeof widthNow !== "number" || Math.abs(widthNow - state.width) > 0.05) {
      return "stale";
    }
    const rendered = source ?? state.renderedFloat ?? intrusion.source;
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

  const declineUnfloated = (p) => {
    host.queues.drop(p);
    const changed = host.bailToNative(p, "leading floated element is no longer floated");
    rebind(p);
    if (changed) host.emitRelayout(p);
  };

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
      if (refreshElementFloat(p, state, intrusion, undefined, true) !== "changed") continue;
      host.queues.pendingFloatRelayout.add(p);
      queued = true;
    }
    if (queued) host.restartPendingOrder();
  };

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
        if (verdict === "unfloated") declineUnfloated(p);
        else if (verdict === "changed") changed = true;
        continue;
      }
      const nextInlineSize = floatInlineSizeOf(p);
      if (nextInlineSize === null) continue;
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

  const attachObserver = () => {
    if (typeof ResizeObserver === "undefined") return;
    floatObserver = new ResizeObserver(onFloatResize);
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

const KERN_SAMPLE_MAX = 256;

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
      addText(font, run.text);
      for (const generated of [...(run.generatedStart ?? []), ...(run.generatedEnd ?? [])]) {
        addText(ctxFontOf(scan.specs[generated.spec]), generated.text);
      }
      for (const atomic of run.atomic?.fonts ?? []) addText(atomic.font, atomic.text);
      if (hyphenating || run.text.includes("\u00AD")) sampleFor(font).chars.add("-");
    }
  }
  return [...fontSample].map(([font, s]) => ({
    font,
    sample: s.chars.size === 0 ? " " : [...s.chars].join(""),
    kernSample: s.kern,
    baseline: 0,
    kernBaseline: 0,
  }));
}
function reprobeBaselines(probes) {
  for (const f of probes) {
    f.baseline = probeAdvance(f.font, f.sample);
    f.kernBaseline = probeAdvance(f.font, f.kernSample);
  }
}

function probesChanged(probes) {
  return probes.some(
    (f) =>
      Math.abs(probeAdvance(f.font, f.sample) - f.baseline) > 0.01 ||
      Math.abs(probeAdvance(f.font, f.kernSample) - f.kernBaseline) > 0.01,
  );
}

function createWidthObserver(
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

function styleKeyNow(p) {
  const style = getComputedStyle(p);
  return `${paragraphStyleKey(style)} ${style.textIndent}`;
}

function suppressTransitions(targets) {
  for (const p of targets) p.classList.add(NO_TRANSITION_CLASS);
  return () => {
    for (const p of targets) {
      p.classList.remove(NO_TRANSITION_CLASS);
      if (p.classList.length === 0 && p.getAttribute("class") === "") {
        p.removeAttribute("class");
      }
    }
  };
}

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

function createAdoptionRecord() {
  return {
    scanned: new Map(),
    bailed: new WeakSet(),
    decidedStyleKey: new WeakMap(),
    floatDecisions: new WeakSet(),
    carriedStyleAttr: new WeakMap(),
  };
}

function createRereadPass(record, host) {
  const authorStyleKeys = (targets) => {
    const undo = [];
    for (const p of targets) {
      const lifting = (host.ownedState(p)?.masked ?? []).filter(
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

  const reread = (considered) => {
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

  const readapt = (stale) => {
    const wasEnhanced = new Set();
    for (const p of stale) {
      const state = host.ownedState(p);
      if (state !== undefined) {
        if (state.enhanced) wasEnhanced.add(p);
        const saved = state.originalStyleAttr;
        unmaskAuthorStyle(p, state);
        if (authorRewroteStyleAttribute(p, saved)) {
          record.carriedStyleAttr.delete(p);
        } else {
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
      host.resyncObservation(p);
      if (host.ownedState(p) === undefined && wasEnhanced.has(p)) host.emitRelayout(p);
    }
    host.reprobeBaselines();
    return stale;
  };

  return { reread };
}

const TABLES = {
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

function fontProtrusion(familyList) {
  const first = familyList.split(',')[0].trim().replace(/^["']+|["']+$/g, '').toLowerCase();
  const id = FAMILY_TO_TABLE[first];
  return id === undefined ? undefined : TABLES[id];
}

let composedBySettings = new WeakMap();

function clearComposedProtrusionCache() {
  composedBySettings = new WeakMap();
}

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
  const key = opticalFontKey(spec);
  const hit = composedCache.get(key);
  if (hit !== undefined) return hit;
  let base = {};
  if (settings.model) {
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

function spaceWidthIn(spec, context) {
  return separatorWidthIn(spec, context, " ");
}

function separatorWidthIn(spec, context, separator) {
  let text;
  const runText = () => (text ??= context());
  if (spec.direction === "rtl") {
    const probe = /\p{Script=Arabic}/u.test(runText())
      ? "ل"
      : /\p{Script=Hebrew}/u.test(runText())
        ? "א"
        : null;
    if (probe !== null) {
      return (
        measureWidth(`${probe}${separator}${probe}`, spec) - 2 * measureWidth(probe, spec)
      );
    }
  }
  if (requiresDomMeasurement(spec) && spec.variantPosition === "normal") {
    const letter = /\p{L}/u.exec(runText())?.[0] ?? "n";
    return (
      measureWidth(`${letter}${separator}${letter}`, spec) - 2 * measureWidth(letter, spec)
    );
  }
  return measureWidth(separator, spec);
}
function measureFor(specByKey) {
  return {
    width: (text, run) => measureWidth(text, specByKey.get(run.fontKey)),
    charAdvance: (ch, run) => measureWidth(ch, specByKey.get(run.fontKey)),
    inkBearings: (ch, run) => measureInkBearings(ch, specByKey.get(run.fontKey)),
  };
}

function runTexts(scan) {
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
    atomic: r.atomic === undefined ? undefined : { widthPx: r.atomic.widthPx },
  }));
}
function buildRunMetrics(scan, expansion, spacing, protrusion) {
  const baseSpec = scan.specs[scan.baseSpec];
  const baseSpaceWidth = spaceWidthIn(baseSpec, () =>
    scan.runs.map((r) => r.text).join(" "),
  );
  const pull = spacing.pull ?? 0.7;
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
    const perFontTables = composedForFamily(spec, protrusion);
    const perFont = perFontTables?.rest;
    const perFontFirst = perFontTables?.first;
    const perFontCredit = perFontTables?.credit;
    const naturalSpace = spaceWidthIn(spec, () => run.text);
    const spaceWidth =
      naturalSpace > baseSpaceWidth
        ? naturalSpace + (baseSpaceWidth - naturalSpace) * pull
        : naturalSpace;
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
      noHyphens: spec.hyphens === "none" || scan.direction === "rtl",
      familyKey: spec.family,
      protrudeInkOnly: isMonospace(spec) && spec.key !== baseSpec.key,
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

function createMetricsPass(record, host) {
  const buildParts = (scan, runsMetrics, specByKey) => {
    const { buildOpts } = host.layoutOptions();
    const opts = scan.direction === "rtl" ? { ...buildOpts, tracking: false } : buildOpts;
    const texts = runTexts(scan);
    const measure = measureFor(specByKey);
    const parts = [];
    let startRun = 0;
    const append = (endRun, breakAfter) => {
      const para = buildItems(texts.slice(startRun, endRun), runsMetrics, opts, measure);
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

  const rebuildMetrics = (state) => {
    const { expansion, spacing, protrusionCtx } = host.layoutOptions();
    state.runsMetrics = buildRunMetrics(state.scan, expansion, spacing, protrusionCtx);
    state.parts = buildParts(state.scan, state.runsMetrics, state.specByKey);
  };

  const warmDomWidths = (entries) => {
    const { expansion, spacing, protrusionCtx } = host.layoutOptions();
    collectDomMeasurements(() => {
      for (const { scan, specByKey } of entries) {
        if (!scan.specs.some(requiresDomMeasurement)) continue;
        try {
          buildParts(scan, buildRunMetrics(scan, expansion, spacing, protrusionCtx), specByKey);
        } catch {
        }
      }
    });
  };

  const domWidthEntriesFor = (scannable) =>
    scannable.flatMap((p) => {
      const scan = record.scanned.get(p);
      return scan === undefined || !scan.specs.some(requiresDomMeasurement)
        ? []
        : [{ scan, specByKey: new Map(scan.specs.map((spec) => [spec.key, spec])) }];
    });

  const prepare = (p) => {
    if (states.get(p)?.enhanced) {
      record.scanned.delete(p);
      return true;
    }
    const scan = record.scanned.get(p);
    if (scan === undefined) return false;
    record.scanned.delete(p);

    try {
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
      record.bailed.add(p);
      host.emitSkip(p, `threw while measuring: ${describeError(error)}`);
      return false;
    }
    return true;
  };

  return { domWidthEntriesFor, prepare, rebuildMetrics, warmDomWidths };
}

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

function breakParagraph(para, widths, opts) {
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
    for (const run of para.runs) emergency = Math.max(emergency, 12 * run.space.width);
  } else {
    emergency = opts.emergencyStretch;
  }

  let end = null;
  let pass = 1;

  let achieved = opts.lastLineMinWidth;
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
    const off = ladder({ ...opts, lastLineMinWidth: 0 });
    if (
      off.end !== null &&
      renderedEndingWidth(para, widths, off.end, achieved) + 1e-9 >=
        renderedEndingWidth(para, widths, end, achieved)
    ) {
      ({ end, pass } = off);
    }
  } else if (end === null && opts.lastLineMinWidth > 0) {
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

function renderedEndingWidth(para, widths, end, minWidth) {
  const { items, cumW, cumY, cumTrackY, cumExpY, firstBoxAfter } = para;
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

let slotOf = new Int32Array(0);
let slotStamp = new Int32Array(0);
let stamp = 0;

function attempt(para, widths, opts, mode, rivers = null) {
  const { tolerance, hyphens: allowHyphens, extraStretch, rescue, strictEnding } = mode;
  const { items, cumW, cumY, cumYfil, cumZ, cumExpY, cumExpZ, cumTrackY, firstBoxAfter } = para;
  const { lastBoxBefore } = para;
  const n = items.length;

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

  const easyLine = typeof widths === "number" ? 0 : Math.max(0, widths.length - 1);
  let candN = 0;
  const candFrom = [];
  const candFit = [];
  const candDem = [];
  const candOver = [];
  const cap = 4 * (n + 2);
  if (slotOf.length < cap || stamp > 0x7fffffff - cap) {
    slotOf = new Int32Array(cap);
    slotStamp = new Int32Array(cap);
    stamp = 0;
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
    const lastBox = lastBoxBefore[b];
    const endBox = lastBox < 0 ? undefined : items[lastBox];
    const rp = rpAt(it, endBox);
    const hangStretch = endBox?.hangStretch ?? 0;
    const hangShrink = endBox?.hangShrink ?? 0;

    const forced = it.type === ItemType.Penalty && it.penalty <= -INF_PENALTY;

    const wB = cumW[b];
    const yB = cumY[b] - hangStretch;
    const yFilB = cumYfil[b];
    const zB = cumZ[b] - hangShrink;
    const eyB = cumExpY[b];
    const ezB = cumExpZ[b];
    const tyB = cumTrackY[b];

    candN = 0;
    stamp++;
    let maskStart = -1;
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
          filLine = true;
          const need = opts.lastLineMinWidth * W - L;
          if (need <= 0) {
            bad = 0;
          } else {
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
            filFitness =
              rFloor !== null ? fitness(false, 100 * rFloor * rFloor * rFloor) : Fitness.Decent;
            const rFil = need / (glueOnly + flexY + extraStretch);
            bad = 100 * rFil * rFil * rFil;
            if (!strictEnding) bad = Math.min(bad, INF_BAD);
          }
        } else {
          bad = badness(W - L, Y + extraStretch);
        }
        if (bad <= tolerance || (filLine && (strictEnding ? filReachable : true))) {
          const fit = filFitness ?? fitness(L > W, bad);
          let d = filLine
            ? demeritsUncapped(opts.linePenalty, bad, p)
            : demerits(opts.linePenalty, bad, p);
          if (flagged && node.flagged) d += opts.doubleHyphenDemerits;
          if (Math.abs(fit - node.fitness) > 1) d += opts.adjDemerits;
          if (forced && b === n - 1 && node.flagged) d += opts.finalHyphenDemerits;
          let total = node.totalDemerits + d;
          let key = Math.min(node.line, easyLine) * 4 + fit;
          if (rivers !== null) {
            if (start !== maskStart) {
              spaceMask(para, start, b, node.lpAdj, W, r, riverLine, 0);
              maskStart = start;
            }
            total += riverCost(rivers, node.riv, riverLine);
            key = (node.item + 1) * 4 + fit;
          }
          const slot = slotStamp[key] === stamp ? slotOf[key] : -1;
          if (rivers !== null && total >= rivers.bound) {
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
        if (prevLink === null) active = next;
        else prevLink.next = next;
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

    if (active === null) return null;
  }

  let best = null;
  for (let node = active; node !== null; node = node.next) {
    if (best === null || node.totalDemerits < best.totalDemerits) best = node;
  }
  if (best !== null && rivers === null) passOf.set(best, { opts, mode });
  return best;
}

const RIVER_COLUMNS = 256;
const RIVER_WORDS = RIVER_COLUMNS / 32;
const RIVER_SLACK = 1.5;

const passOf = new WeakMap();

let riverMasks = new Uint32Array(0);
let riverNext = 0;
const riverLine = new Uint32Array(RIVER_WORDS);
let riverCandLines = new Uint32Array(0);
const riverPath = new Uint32Array(4 * RIVER_WORDS);

function popcount(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function breakForRivers(para, widths, end) {
  const pass = passOf.get(end);
  if (pass === undefined) return null;
  const { opts, mode } = pass;
  if (mode.rescue || mode.extraStretch > 0 || end.line < 3) return null;
  const W = lineWidthAt(widths, 0);
  if (typeof widths !== "number" && widths.some((w) => w !== W)) return null;
  const cost = pathRivers(para, opts, W, end);
  if (cost <= opts.riverGate) return null;
  const bound = end.totalDemerits + cost;
  const rivers = { three: opts.riverDemerits, four: opts.longRiverDemerits, bound };
  const untangled = attempt(para, widths, opts, mode, rivers);
  return untangled !== null && untangled.totalDemerits < bound ? untangled : null;
}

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

function keepRiverLine(q) {
  const at = q * RIVER_WORDS;
  if (at + RIVER_WORDS > riverCandLines.length) {
    const grown = new Uint32Array(Math.max(at + RIVER_WORDS, 2 * riverCandLines.length));
    grown.set(riverCandLines);
    riverCandLines = grown;
  }
  riverCandLines.set(riverLine, at);
}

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

function solveExpansion(need, glueFlex, expFlex, limit, step) {
  const frac = Math.min(need / (glueFlex + expFlex), 1);
  const limitPct = 100 * limit;
  const stepPct = 100 * step;
  const quantized =
    stepPct > 0 ? Math.round((frac * limitPct) / stepPct) * stepPct : frac * limitPct;
  return Math.min(quantized, limitPct);
}

function expansionGainAt(para, start, end, stretchPct, limitPct) {
  const key = Math.round(stretchPct * 1000) / 1000;
  const deltaPct = stretchPct - 100;
  let gain = 0;
  for (let i = start; i < end; i++) {
    const it = para.items[i];
    if (it.type !== ItemType.Box) continue;
    const ratio = para.runs[it.run]?.expansionRatios?.get(key);
    if (ratio !== undefined) {
      gain += (it.width - (it.padPx ?? 0)) * (ratio - 1);
    } else if (deltaPct >= 0) {
      gain += it.expStretch * (deltaPct / limitPct);
    } else {
      gain += -it.expShrink * (-deltaPct / limitPct);
    }
  }
  return gain;
}

function layoutLines(para, breaks, widths, opts, priorLastLineFit = { sum: 0, count: 0 }) {
  const { items, cumW, cumY, cumYfil, cumZ, cumExpY, cumExpZ, cumTrackY, firstBoxAfter } = para;
  if (firstBoxAfter[0] === items.length) return [];

  const lines = [];
  const exp = opts.expansion;

  for (let i = 0; i < breaks.breakpoints.length; i++) {
    const b = breaks.breakpoints[i];
    const prev = i === 0 ? -1 : breaks.breakpoints[i - 1];
    const start = prev < 0 ? firstBoxAfter[0] : firstBoxAfter[prev + 1];
    const it = items[b];
    const isPenalty = it.type === ItemType.Penalty;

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
    const Yg = Math.max(0, cumY[b] - cumY[start] - hangStretch);
    const Yfil = cumYfil[b] - cumYfil[start];
    const Zg = Math.max(0, cumZ[b] - cumZ[start] - hangShrink);
    const Ye = cumExpY[b] - cumExpY[start];
    const Ze = cumExpZ[b] - cumExpZ[start];
    const Yt = cumTrackY[b] - cumTrackY[start];

    const delta = W - L;
    let ratio = lineAdjustmentRatio(L, W, Yg + Ye, Zg + Ze, Yfil > 0);

    let fontStretch = 100;
    let glueRatio = 0;
    let overflowPx = 0;
    let overfull = breaks.overfull[i] ?? false;

    let paintedTokenTrackRatio = null;
    let filTrack = null;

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
      const glueOnly = Yg - Yt;
      let fitTarget = 0;
      if (opts.lastLineFit > 0 && priorLastLineFit.count + lines.length > 0) {
        let sum = priorLastLineFit.sum;
        for (const l of lines) sum += l.glueRatio;
        fitTarget =
          opts.lastLineFit * (sum / (priorLastLineFit.count + lines.length));
      }
      let floored = false;
      const minWidth = breaks.endingMinWidth ?? opts.lastLineMinWidth;
      if (minWidth > 0) {
        const need = minWidth * W - L;
        const maxR = maxEndingStretch(minWidth);
        if (need > 0) {
          const rFloor = endingFloorRatio(need, Math.max(0, glueOnly), Yt + Ye, maxR);
          if (rFloor !== null) {
            const flexCap = Math.min(maxR, 1);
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
            const residual = need - gain;
            let rGlue = residual / (glueOnly + Yt);
            const rTrack = Math.min(Math.max(rGlue, 0), flexCap);
            if (rGlue > flexCap && glueOnly > 0) {
              rGlue = (residual - Yt * flexCap) / glueOnly;
            }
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
      overflowPx = Math.max(0, -need - Zg);
      if (overflowPx > 1e-6) overfull = true;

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
          overflowPx <= soleBox.trackShrink + 1e-9
        ) {
          paintedTokenTrackRatio = -1 - overflowPx / soleBox.trackShrink;
          overflowPx = 0;
          overfull = false;
        }
      }
    }

    if (glueRatio < -1) glueRatio = -1;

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

function lineText(para, line) {
  let out = "";
  for (let i = line.start; i < line.end; i++) {
    const it = para.items[i];
    if (it.type === ItemType.Box) out += it.text;
    else if (it.type === ItemType.Glue && it.cjk !== true) out += " ";
  }
  if (line.hyphenated) out += "‐";
  return out;
}

const AUTHOR_NO_BREAK_SPACE = /[\u00A0\u202F]/;
const DASH_JUNCTION = /[\u002D\u2010-\u2015]/;

const LIGA_EXPLICITLY_OFF = /["']liga["']\s*(?:0|off)\b/i;
const CLIG_EXPLICITLY_OFF = /["']clig["']\s*(?:0|off)\b/i;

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

function shedCapacity(advance) {
  return Math.max(0, advance - Math.max(0.5, advance * 0.1));
}

function terminalClusterAdvance(segment, endBox, scan) {
  if (endBox === undefined) return 0;
  const { terminal } = terminalSplit(segment.text);
  if (terminal === undefined || terminal === " ") return 0;
  const spec = scan.specs[scan.runs[endBox.run].spec];
  return Math.max(
    0,
    measureWidth(terminal, spec) *
      Math.min(1, segment.fontStretchPct / 100) +
      segment.resolvedLetterSpacingPx,
  );
}

const KERN_EPSILON = 0.01;

function terminalPairKern(segment, endBox, scan) {
  if (endBox === undefined) return undefined;
  if (segment.cjk === true) return undefined;
  const spec = scan.specs[scan.runs[endBox.run].spec];
  if (spec.textTransform !== "none") return undefined;
  const { prev, terminal } = terminalSplit(segment.text);
  if (prev === undefined || terminal === undefined) return undefined;
  const kern =
    measureWidth(prev + terminal, spec) -
    measureWidth(prev, spec) -
    measureWidth(terminal, spec);
  return Math.abs(kern) > KERN_EPSILON ? kern : undefined;
}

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

  let pendingJoint = "none";
  let pendingJointBesideFloat = false;
  let pendingJointVoid = false;

  const decorStartSeen = new Set();
  const lastSegForRun = new Map();
  let floatStyleEmitted = false;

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
    const lineFirstSegment = segments.length;

    const raggedEnding = lineIndex === lines.length - 1 && line.glueRatio === 0;
    let floorOverflowPx = 0;
    const desired = (runIndex, flexOf) => {
      const metrics = runsMetrics[runIndex];
      const spec = scan.specs[scan.runs[runIndex].spec];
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
    let fixedSpaceBox = false;
    let weldFixedSeparator = false;

    let leadingSyntheticNbsp = false;

    let fixedBoundary;

    let afterObject = false;
    let flowExclusion;
    let rigidFlex = null;
    const flush = () => {
      if (run < 0 || text.length === 0) return;
      const floatedPrefix =
        flowExclusion === undefined ? undefined : text.slice(0, flowExclusion.end);
      const flowText =
        flowExclusion === undefined ? text : text.slice(flowExclusion.end);
      const trackFlex = line.trackRatio >= 0 ? trackY : trackZ;
      const cjkFlex = line.glueRatio >= 0 ? cjkY : cjkZ;
      const extraPx =
        (trackFlex > 0 ? line.trackRatio * trackFlex : 0) +
        (cjkFlex > 0 ? line.glueRatio * cjkFlex : 0);
      const ls = boxChars > 0 && extraPx !== 0 ? extraPx / boxChars : 0;
      const lead = leadingCollapsibleSpaces(flowText);
      const trail = lead < flowText.length ? trailingCollapsibleSpaces(flowText) : 0;
      const spec = scan.specs[scan.runs[run].spec];
      const table = runsMetrics[run].expansionRatios;
      const key = Math.round(line.fontStretch * 1000) / 1000;
      const ratio = table?.get(key) ?? 1;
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
      const nbspExcessPx =
        leadingSyntheticNbsp && flowText.charCodeAt(0) === 0xa0
          ? nbspExcessIn(spec, run) * ratio
          : 0;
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
        marginEndPx: 0,
        edgeTrim: { lead, trail, modelPx: (lead + trail) * spacePx },
        transformChangesLength: transformedText(flowText, spec).length !== flowText.length,
        decorPx,
        cjk: hasCJK,
        joint,
        jointFlat: jointFlat ? true : undefined,
        jointVoid: jointVoid ? true : undefined,
        marginStartOwner:
          first && line.leftHang > 0 ? srcRun.boxStartProtrusionOwner : undefined,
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
        flush();
        fixedBoundary = undefined;
        const srcRun = scan.runs[it.run];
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
            weldStart: !first,
            weldEnd: true,
          },
          ancestors: srcRun.ancestors,
          wordSpacingPx: 0,
          adjustableSpaceCount: 0,
          minimumWordSpacingPx: 0,
          allowLetterCorrection: false,
          letterSpacingPx: null,
          resolvedLetterSpacingPx: 0,
          fontStretchPct: 100,
          marginStartPx: first ? -line.leftHang : 0,
          marginStartOwner:
            first && line.leftHang > 0 ? srcRun.boxStartProtrusionOwner : undefined,
          marginEndPx: 0,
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
          flush();
          run = it.run;
          text = " ";
          fixedSpaceBox = true;
          flush();
          fixedSegmentWidth.set(segments.length - 1, it.width);
          continue;
        }
        if (it.cjk === true) {
          cjkY += it.stretch;
          cjkZ += it.shrink;
          continue;
        }
        const glueSpec = scan.specs[scan.runs[it.run].spec];
        if (glueSpec.variantPosition !== "normal") {
          flush();
          run = it.run;
          text = " ";
          adjustableSpaceCount = 1;
          flush();
          continue;
        }
        if (it.rigid === true && line.glueRatio < 0) {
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
        if (!afterObject && (run === -1 || run === it.run)) {
          run = it.run;
          text += " ";
          adjustableSpaceCount++;
        } else {
          flush();
          run = it.run;
          text = "\u00A0";
          adjustableSpaceCount = 1;
          leadingSyntheticNbsp = true;
          afterObject = false;
        }
      }
    }
    flush();
    const last = segments[segments.length - 1];
    if (last !== undefined) {
      last.weldEnd = false;
      if (last.atomic !== undefined) last.atomic.weldEnd = false;
      let endBox;
      for (let i = line.end - 1; i >= line.start; i--) {
        const candidate = para.items[i];
        if (candidate.type === ItemType.Box) {
          endBox = candidate;
          break;
        }
      }
      const requestedHang =
        besideFloat &&
        !line.hyphenated &&
        endBox?.paintedEnd !== true &&
        line.rightHang > 0 &&
        endWithoutCollapsibleSpaces(last.text) > 0
          ? line.rightHang
          : 0;
      let padCapacity = 0;
      let unshed = 0;
      if (requestedHang > 0) {
        if (fixedSegmentWidth.has(segments.length - 1)) {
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
      const hyphenEndHang =
        besideFloat && line.hyphenated && line.rightHang > 0 && endBox !== undefined
          ? line.rightHang
          : 0;
      if (hyphenEndHang > 0) {
        last.hyphenEndHangPx = hyphenEndHang;
        const endSpec = scan.specs[scan.runs[endBox.run].spec];
        last.hyphenLetterSpacingPx = endSpec.letterSpacingPx - hyphenEndHang;
      }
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
          if (line.hyphenated && endSpec !== undefined) {
            last.hyphenLetterSpacingPx =
              (last.hyphenLetterSpacingPx ?? endSpec.letterSpacingPx) - pad;
          }
        }
        tightenLine(
          segments,
          lineFirstSegment,
          floorOverflowPx + unshed + (WRAP_SAFETY_PAD_PX - pad),
        );
      }
      if (!raggedEnding && hasObjectJunction(segments, lineFirstSegment, line.hyphenated)) {
        const slack = tightenLine(segments, lineFirstSegment, WRAP_SAFETY_PAD_PX);
        if (slack > 0.001) last.objectTightenPx = slack;
      }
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
      last.rightHangPx = line.rightHang - unshed;
      last.overflowPx = line.overflowPx;
      if (endBox?.type === ItemType.Box && endBox.paintedEnd === true) {
        last.marginEndOwner = scan.runs[endBox.run]?.boxEndProtrusionOwner;
      }
    }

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
      if (brk.atomic === true) {
        pendingJoint = "space";
        pendingJointVoid = true;
      } else {
        pendingJoint = brk.cjk === true || brk.fixedSpace === true ? "wbr" : "space";
      }
    } else pendingJoint = "wbr";
  }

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

const MIN_FLOAT_LINE_WIDTH_PX = 1;

function createPatchPass(host) {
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
    const paragraphMinWidth = state.scan.justifyAll ? 1 : host.layoutOptions().lastLineMinWidth;
    const layout = layoutParts(state, widths, paragraphMinWidth);

    if (
      layout.visualLineCount === 1 &&
      state.scan.hardBreaks.length === 0 &&
      oneLineStaysNative(layout, paragraphMinWidth)
    ) {
      host.queues.drop(p);
      const nativeIndent = nativeHangIndent(state, layout.onlyLine?.leftHang ?? 0);
      if (!state.enhanced && nativeIndent === state.nativeIndent) {
        return { changed: false, pending: null };
      }
      let changed = restoreManagedOutput(p, state);
      if (applyNativeHang(p, state, nativeIndent)) changed = true;
      return { changed, pending: null };
    }

    if (layout.fingerprint === state.lastPatch) return { changed: false, pending: null };
    state.lastPatch = layout.fingerprint;
    clearNativeHang(p, state);

    if (!state.enhanced) beginEnhancement(p, state);
    if (state.scan.pinIntrinsicSize && state.scan.lineHeightPx !== null) {
      const height =
        Math.round(layout.visualLineCount * state.scan.lineHeightPx * 1000) / 1000;
      maskAuthorStyle(p, state, "contain-intrinsic-block-size", `auto ${height}px`);
    }
    host.queues.pendingCorrections.delete(p);
    host.queues.hiddenCorrections.delete(p);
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
const DEFAULT_TRACKING = { max: 0.03, shrink: 0.03 };
const DEFAULT_LAST_LINE_MIN_WIDTH = 0.33;
const DEFAULT_LAST_LINE_FIT = 0;
const DEFAULT_HANGING_PUNCTUATION = "line-end-only";

const layoutDefaults = Object.freeze({
  hangingPunctuation: DEFAULT_HANGING_PUNCTUATION,
  protrusion: true,
  expansion: DEFAULT_EXPANSION,
  tracking: DEFAULT_TRACKING,
  spacing: DEFAULT_SPACING,
  lastLineMinWidth: DEFAULT_LAST_LINE_MIN_WIDTH,
  lastLineFit: DEFAULT_LAST_LINE_FIT,
});
function withOverrides(defaults, overrides) {
  const merged = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const value = overrides[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

function resolveOptions(options) {
  const breakOpts = withOverrides(defaultBreakOptions, options);
  const lastLineMinWidth = Math.max(
    0,
    Math.min(1, options.lastLineMinWidth ?? DEFAULT_LAST_LINE_MIN_WIDTH),
  );
  breakOpts.lastLineMinWidth = lastLineMinWidth;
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
  const hangChars =
    hangObject?.characters === undefined
      ? hangingCharacters
      : {
          start: hangObject.characters.start ?? hangingCharacters.start,
          end: hangObject.characters.end ?? hangingCharacters.end,
        };
  const protrusionModel = options.protrusion !== false;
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
  const protrusionCredit = composed === null ? undefined : composed.credit;
  const expansion =
    options.expansion === false
      ? false
      : withOverrides(DEFAULT_EXPANSION, options.expansion ?? {});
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
  const record = createAdoptionRecord();
  const { bailed, carriedStyleAttr, decidedStyleKey, floatDecisions, scanned } = record;

  const owned = new Set(paragraphs);
  let destroyed = false;

  const initialResolution = resolveOptions(options);
  const { hyphenate } = initialResolution;
  let { breakOpts, buildOpts, lastLineMinWidth, expansion, spacing, protrusionCtx } =
    initialResolution;

  const fixedOptions = { ...options };
  for (const key of LAYOUT_OPTION_KEYS) delete fixedOptions[key];

  const pendingSkips = [];
  const scanParagraph = (p, batch) => {
    if (states.get(p)?.enhanced) return true;
    if (bailed.has(p)) return false;
    if (scanned.has(p)) return true;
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
    decidedStyleKey.set(p, styleKeyNow(p));
    if (typeof scan === "string") {
      if (/float|shape-outside/i.test(scan)) floatDecisions.add(p);
      bailed.add(p);
      pendingSkips.push({ p, reason: scan });
      return false;
    }
    scanned.set(p, scan);
    return true;
  };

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

  const emitSkip = (p, reason) => {
    try {
      options.onSkip?.(p, reason);
    } catch (err) {
      console.error("justif: onSkip callback threw", err);
    }
  };

  const emitRelayout = (p) => {
    try {
      options.onRelayout?.(p);
    } catch (err) {
      console.error("justif: onRelayout callback threw", err);
    }
  };

  const ownedState = (p) => {
    const state = states.get(p);
    return state !== undefined && state.owner === owner ? state : undefined;
  };

  const queues = createDrainQueues();

  const bailToNative = (p, reason) => {
    const changed = states.get(p)?.enhanced === true;
    restore(p);
    bailed.add(p);
    emitSkip(p, reason);
    return changed;
  };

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

  let fontProbes = [];

  let fontsConverged = false;

  const remeasureAll = (floatGeometryFresh = false, fontsStale = true) => {
    if (destroyed) return;
    for (const p of paragraphs) {
      const state = ownedState(p);
      if (state !== undefined) refreshAtomicWidths(state.scan);
    }
    if (!floatGeometryFresh) floats.refreshIntrusions();
    if (fontsStale) {
      clearMeasureCache();
      clearCalibrationCache();
      clearOpticalCache();
      clearComposedProtrusionCache();
      reprobeBaselines(fontProbes);
    }
    const mine = paragraphs.filter((p) => ownedState(p) !== undefined);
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

  const { domWidthEntriesFor, prepare, rebuildMetrics, warmDomWidths } = createMetricsPass(record, {
    layoutOptions: () => ({ buildOpts, expansion, spacing, protrusionCtx }),
    owner,
    emitSkip: (p, reason) => emitSkip(p, reason),
  });

  const { lineWidthsFor, layoutParts, patchOne } = createPatchPass({
    ownedState: (p) => ownedState(p),
    layoutOptions: () => ({ breakOpts, buildOpts, lastLineMinWidth }),
    queues,
  });

  const drain = createDrain(queues, {
    destroyed: () => destroyed,
    paragraphs,
    ownedState: (p) => ownedState(p),
    safePatch: (p) => safePatch(p),
    emitRelayout: (p) => emitRelayout(p),
    flushPatches: (batch) => flushPatches(batch),
    suspendWidthObservation: (p) => observer?.suspend(p),
  });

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

  const adopt = (targets) => {
    const restoreScanStyles = suppressAutosizingForScan(targets);
    let scannable;
    const scanBatch = beginScanBatch(targets.length);
    try {
      scannable = targets.filter((p) => scanParagraph(p, scanBatch));
    } finally {
      endScanBatch(scanBatch);
      restoreScanStyles();
    }
    for (const { p, reason } of pendingSkips.splice(0)) emitSkip(p, reason);
    commit(scannable);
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
    ready = Promise.reject(error instanceof Error ? error : new Error(describeError(error)));
  }
  ready.catch(() => {});

  return {
    ready,
    paragraphs,
    get managed() {
      return paragraphs.filter((p) => {
        const state = ownedState(p);
        if (state === undefined) return false;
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
      const considered = candidates.filter(
        (p) => ownedState(p) !== undefined || bailed.has(p),
      );
      return reread(considered);
    },
    applyLayoutOptions(config) {
      if (destroyed) return;
      const resolved = resolveOptions({ ...fixedOptions, ...config });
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

  let points = new Uint8Array(64);

  return function hyphenate(word) {
    if (word.length < leftmin + rightmin) return [word];
    if (root === null) compile();
    const exception = exceptionMap.get(word);
    if (exception !== undefined) return exception.slice();

    const n = word.length + 2;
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

const packed =
  "0.ab3ol 34i 2c5tiva 3e4 4t3 3h4 2d3e 4o 34din 2e5d 3r3i 2f3f 4t 2g4a 35n 2ir3 2l1k 33le 35im 2m2i 33pe 5h 35ar 3a5te 2n1 33s 4ti3 34el 5n 4gl 4on. 4t5o 35da 3a3b 5s 3d2 3t3a 44ic 3y5 2p4i 3h5or 2r4ci 4e 4ise 6i 35ab 5p 4d 4sen 3i4 3t5icl 2s1 34q 35sib 2t3r 4t 35ar 4omise 7z 3eli4 2u3b 4g4u 3r4e5 3s5 3then5 2v4 35era 1ba5sic 3p5tism 3rri5c 3s4i 2e3di 4lo 35r4a 4sm 2i4er 2laz5o 2o3lo 3s5om 3un4d 3v4 2ra5ch 3e2 2urn5i 1ca3de 34gin 4ti 35pitu 3m3o 45i 3n1 45ta 3r4i 3s5ual 2en5so 5tena 4t5ri 3r4i 2h4 2it4a 2lem5e 3ima5to 2o3pa 4ru 4si 35it 4ter 3p5ro 3tyle5 2ri5tici 2ustom5 1dav5 2e1m 33li 4no 4ra 5i 4ve 34w 35lec 4nit 4res 4scrib 5erv 5igne 6r 6s 5poi 3a5co 3l5eg 4i5r 3r2 3term5i 2i4al. 5t 3a3s 3n4a 3o5c 2o2 34e 3mest5 2u4al. 4c 2ys3 1east5 2c3t 3hin5 3o3 2d4it. 6i 35em 2g4 2i3d 35r 2l2i 33ev3 3u5s 2m3b 35in 4py 3p4 2n1 33s 34ded 35c 4ta 3t2 2os5 2pi1 43d 2r2a 34i4 4o2 4ri 35em5 3os4 4t3 2s1 33p 4t 3cal5 2tern5 3h3e 2u1 3r4 2val3 3ol5ut 2w4 2x1 33a 2ye3 1fal4le 3r4i 2ec5unda 3n4d 3off5 2i2 35lia 4n4it 3l5tr 3n3g 45ess 3s4c5 2o3c 2ran5ch 2u5ga 1ga4m 3m5et 2e3ro 35neti 3n4et 45ia 2lor5io 2nost4 2o3no 3s3 1ha5bili 3b2 3ma5 3n4de 3st5i 2e4i 3m5a 2i2 33b 2o2l 35rol 3v3 2y3lo 1ico3s 2di2 2g1n 33 2l4i 2m5b 2n1 32i 33d 4e2 4o 4t 3vest5i 2r3r 2s4c 4li 4o 3o5m 1ka5ro 2i4e 3n3e 1la4me 3b4o 3m5enta 3n5i 3sh4e 2e2p 34m 35van 3n5ti 3p5r 3s5son 2i3o 34ons 4p 3brar5 3g3a 2o2p 34gia 3c3a 3ph3 3us5i 3v5er 2ub3 2yo3 1ma5lin 3c5u 3l5ad5 3r5ti 3th5 2e5lodio 4rid 6n 3n5ta 4t4 3t4er 2i3gr 34e 35to 3n5ue 3rk4 3s1 2o3bi 35lec 3n3a 3r5ti 2u3ni 4si 3si5co 2yth3 1na5k 3ri4 3s5ti 4t4 2ec3t 2i4c 35tro 2o4c 35tic 3m3o 3s3t 2ucle5 1ob3el 4l 3ed5 2d4 2e5so 3d5 2f5t 2i4 2l4d 2m5el 3e2 2n4ce 4e 2p2i 3t5a 2r1 32o 33d 4eo 34at4 4i 35che 3a5tori 3e4 3ner4 2s1 3i4 2th5 2ut1 2v4 1pa4tio 35ta 3l5i 3r5af 4a5dis 6t 2e5titi 3c3t4 4u3 3d3e 3n5de 4d4 3p3t 3ri5n 4se5c 2h2 3e5nom 3on4i 2i2e 33la 2last4 3ic4 5a4 3os4 2o2p 33la 35lite 4sitio 3p5l 3s5si 2ro5bat 2ur4r 3t4te 1ra5cem 3n5gi 2e1i 4m 33ca 4ta 4w 35gar 4lin 4o 4sen 5po 5tat 6ore 6r 4u 3f5ere 3s5ci 2ib5a 3n4 3t2 2ol4la 3s3a 1sa2 33vo 35lin 3c5r 3l4i 4t5er 3nc5 3p5a 2ci3e 2e1q 33gr 3a3s 3c5to 4t4 3n3t 3r4ie 3s1 3v5era 2h2 2i5gno 3s3 2t4 3at4o 3ra5to 4ing5i 2u5da 3l3t 4ph5a 1ta4m 3c5tic 4t4i 3mar5 3r5o 2e4m 35ra5t 3ct4 3l5a 4l5e 3r4p 2h4 3o4 4l4 2i2 35ni 3l4 3t4is 2or1 2ran4c 3i3d 45bal 5sti 4n4a 3o4ph 5v 4ph5o 2u3to 35te 3lar5 3rb4 4i4 1ul4l 3ti5mat 2n3d2 4e 4g 4k4 4t4 35ce 5h 4s 4u 3der5 3i3c 5o 2p1 33l 2r4o 35eth 3a4 1va5led 2e2 35lo 3c5 3nt5il 3r3n 44ie 2i2s 35so 3c5to 3s3i 2o1c 35lut 1wine5s 1xy3l 1za5r 01ab 2nth 1bas 2el 2i2o 3a 2oo 1c2i2 3o2 3ult 2ap 3r 2en2 3p 2ho 2ur 3s 2yc 1d2ac 24em 2e1t 3ri 2i1v2 3a 3ct 3d 3u 2o 2u 1exp 1f2a 2i2l 2o 2r2 1g2i 2a4s 2el 2r2 1head 2ood 1iz 1ja 1kas. 2now 1l4il 2et 3y 2ig 2o1q 3c 3g 1m4int 2an 3r 2e2t 3n 2o 1nam 2ess 2omi 1op1t 1p4as 2ar 2hil 3o 3u 2la 2o 2r2 1quet 1room 1s2ul 2au 2et 2ili 3o4 2o2m 2tyl 2yl 1tai 3k 3rd 2ell 3ri 2h2r 3ei 2i2a 3f2 3m 3o 3p 2og 2ut 2yp 3r1 1vale 2o 1wo 1y2ar 02a1j 3ly4 22m 3ta 4r 4u 2b. 3a 3b 3e4 3in 3s. 3y 2ci 2h 2i2 2k 2le 2o 2p 2rr 3u 2sc 3o 3ta 2tol 2u2 2v 2z2 1b1b2 3d 3f 3m 3t 2a. 2ed 3le 3re 3s. 2i. 2l2 2oid 2y 1ca. 2ed 3m 3nn 2h 2im 2le. 2ora 2t 2y. 1d1in 3m 3w 22y 25f 2e. 2ity 2l4 2ous 2u. 1ed 2fu 2le 2nd 2rc 3d 3e 3u 3z 2tia 1f3ag 3s 25d 2a. 2e. 3d1 3s. 2f 2in 2t 1g1f 3g 3m4 3s 3w 2e. 34d 3ly 3s. 2h 2l2 2n2 2o. 3u 2ue 2y 1h1m 3n2 3s 2i. 2r 1i1a2 3cr 4y 3en 4t 3f 3h 3u2 3w 22co 24d1it 2car 3k 3u 2eg2 2g 2i 2k2 2nc 3d 3i 3n 3o 3u 2o2 2p 2q 2r 2s1s 3ia 3ma 3y 2th 3ia 3on 3r 3t 2va 2x 2zo 3z 1ja. 2i 1led 3r 3v 2o. 3cy 2y 1m1b 3m2 3ous 2ago4 3h 3m 3p 2e. 32s 3d 3na 2oc 2y 1na. 2e. 3d 3le 3s. 2ous 2y2 1o1g 2a2 2bi3o 2c 2i 2m 2ni4c 3t 2o 2re 3m 3t 2t 2un 3se 2y 2z 1p1b 3m 23k2 24y 25oid 2e. 3d 3s 2h. 3y. 2les 2n 2ony 2s2 2t2 1que. 1r1s2 22ib 3y 24ed 2es. 2ice 4u 1s1cu 3d2 3f 3g4 3m4 23od 3v 24eme 25icl 2a. 3b 3nt 2e. 3d 2in 2l4 2o. 2t3s 2wo 1t1is 4v 3t4 22es 23f 3ib 3n2 3oid 24ry 2a. 3b 3ir 2c2 2ep 3re4 2h. 3m2 3s 2l 2o. 2ril 2um. 2z2 1ua2 2i2 2ls 2nn 2p 2sc 1v1in 23ab 25ist 2e. 3l 2o. 3w 2v2 1yp 1za. 03about 2dju 2mbu 3id 2nthr 1b2id 4ll 2ack 3tic 2ea 3cu 3f 2itua 2ler 2oa 3n 3ri 3ur 2rach 2ust 3tio 2yi 1calc 3s3s 4u3 3u 3y 2eas 3de 4i 3iv 3mi 3nt 3ra 4d 2hae 4i 3ee 4m 4te 4w 3ia 4co 4o 3or 4t 3r 3ut 3yl 4m 2il 2las 2o3tr 3a 3c 3e 3o 3rn 3s. 1d4as2 2act 3me 3ng 3v 2ec 3rer 4m 4o4 3x 2i1o 33ev 3ar 3re 3sia 4s 2lew 2oo 3x 2ram 3el 2uc 2yn 1elyt 2ncep 1feas 3c 3ro 4r 3u 2ici 2la 3o 3u 2oc 3o 2u 1gag 3i 3le 4o 2ean 3di 3n 3rm4 3t 2ib 3o 2ler 3o 3u 3yp 2oc 3e 3o 3s 2ram 3u 2uard 3n 2yn 1hear 2ouse3 1igar 2stry 1jac 2ig 2o2 1kee 2ind 3s. 2yl 1land. 5s 2eagu 3gg 3s4s 2ieu 3k 3ngu 4q 3og 3r 3th 4r 2o3dr 3nia 2ur3o 2yr 3w 3z 1m2im 24an. 4tt 2a4i 3s1t 2edia 5t 3n. 3sti4 2icro 3ll 3u 2oria 4p 4se 2yi 3t 1name 3ut 2edi 2iac 3gn 3pu 2onic 3te 3un 2ud 3nc 1oeu 2pera 1p4enn 3os 2ede 4i 4s 3t 2hib 3or 3ra 3yl 2i1o 3ar 3le 3nge 2leg 4n 2od 3nif 3rt 2rem 2syc 2unc 2yg 3l 1quera 3ito 1r2hy 2a3bin 3ill 2eav 3er 3og 4s 3tar 2yngo 1s4cope 2ai 3le 3s. 2eed 3i 3ns 3pt 3v 3x 3y 2icc 3p 2lau 2mith 2oe 3lve 3me. 3u 2perm 3her 3ons 4on 2tick 3on 3ruc 2ui 2yn 1tabli 3gr 3h 3il 3rr 3tis 2els 3r3b 4es4 4r 3x 2heo 3ink 3ot 3yr 2i2en 33cin 3di 3gi 3nn 3san 4s 3tl 3u 2lef 4m 2oe 3nn 3s. 2ray 3icu 3oy 2umi 3n 2ype 1ufa 1vag3a 2ei 2i1o 3li4a 3nci 2orc 4o 1w4ise 2eed 2om 1yard 1zlem 2oo2 04a2du 3th 4y 23tia 2bio 3olic 2cit 3o. 4s 4u 2dee 3il 3oe 4i 3y 2ed 2f. 3e 2g1n 3eri 3ino 3l 2i. 2lis. 4u 3k 2nh 3ig 4ty 4u 3ny 3tic 2p. 3a 3s 2rabi 2sed 3to2 2t4is. 3abi 3er 4ss 3ina 4u 3og 4n 2u. 3c 3s. 2y 1b1h 3n 3s2 22res 23w 25k4 2e. 3as 3o 2im 3ty 2lik 3y 2o. 3ke 3led 3xy 2ral 3e. 3y. 2u. 2y. 1c3oid 25s4 2e. 3ab 3f 3ly 2h. 3ab 3ed 4s 3m 3oi 4red 4so 4ti 2i. 3ac 3ds 3e. 3g 3nab 4d 4t 2o. 3dy 3l. 3red 4o 2rean 3ou 2ur4o 1d1h 3ib 3n2 3s2 25iro 2a. 2ect 3m4is 4ie 4y 3ne 3red 3s. 2i. 2o. 3ny 3r. 1e4led 3tral 2ab 2if 3s 2mnit 3on 3pli. 2ne 3u 2rati. 6m 3ed 3i2t 3j 3o. 2s. 2um 2y. 1f5b 3h 2an3a 2ered 2ic. 4al 4s 2o. 2u. 3red 1g5lod 2a. 3ned 2ef 3le 3re 2i. 2lop 2ogram 3r. 4s 2rame 2ury 1h1p 2a. 2e. 2l 2o. 1i1ol 3sec 22fl 25tit 2aln 3rit 2bo 3u 2ce 3h 3in 2domi 3r 2ec 3m 3rn 3u 2gi 2ju 2liou 3u 3ym 2n5eo 3ace 4lit 4ta 3ea 4d 4u 3fu 3ga 4e 4i 4le 5i 4o 4u 3ic 3k 3l 3o. 4s 3q 2ore 4it 4l 2s3en 34tom 3b 3eu 3hio 3im 4s 3ta 4h 4l 4y 2tai 3im 4o. 5ne 3o. 3ue 2zah 1jes 2o. 2r 2s 1k1s 2ed 1la. 3le 3red 3z 2e. 3led 3ntio 3s. 2i. 2oi. 2s 2u. 3e 3t5ar 2y. 1m1l 3n2 3s 23h 25eme 3ilie 2a. 3d. 4a 4s 3i. 2ed. 4ie 3le 3re 3ted 2i. 3j 3sem 3ty 2o. 3log. 6s 6u 3ned 1n1en 3l2 3s 22k 24ard 2aled 2d 2ered 2g 2i. 3cl 2o. 3ne 1o1nia 3tr 23ce2 25nomic 2ba 3o 2fo 2ide 3s 2l1ub 3oc 3yt 2nau 3ea 4d 3h 3nes 2perag 3l 2r1u 3als 3i. 4an 4o. 5s 2sp 3ta 3u 2th 2ue 2vati 1p1p2 3w 2a. 3gat 3irm 2ele 3re 3x 2hae 3ic 3obl 4ned 3s 2i. 3ca 2le. 4d. 3ism 5t 2o. 3f 3rato 4ed 2re. 3i4m 4o 4va 3o. 3y 1qf 2uar 3ere 4s. 3itu 1r1r4 24atom 2a. 3lia 3rc 2e. 3led 2i. 3m. 4m 4s 3sti 2o. 3i 3nal 3p. 3re 3ss 3uss 3x 2yngol 1s1ib 4v 3ted 23b 3oid 24ces 2cei 3ura. 6s 2ele 3rvo 3s. 2hab 3u4 2id. 4s 3o. 3sh 4m 2k. 3s 2or3ie 3se 2peo 2s 2t. 3ak 3ere 3l 3w 2u. 2wered 2y. 1t1d4 3s 23b 3m 25hoo 2e. 33lo 3dd 4o 3ei 3led 3me 3nar 4e 4o 3s. 2he. 4a 4d 4red 3i. 3opt 4res 2i. 3cule 3ff 4ic. 3gm 3ned 4s 3onem 2occ 3led 3re 3v 2radd 4ist 3e. 4d 4w 3ix 2u. 3f 3ms 3t4iv 2y. 1uc 2l. 3ac 3ea 4nci 3l 2ra. 4e 4nti 2st 1v4ere4 2a. 3ged 3ntl 3se 3tu 2ele 3nu 3s. 2i. 2on 3re 2s 2y 1wab 1y1b 22s 1zo. 2y. 05acanth 2dmit 2lig 2ow 2t5od 4ress 1bah 3ng 3rb 4s 2ee 3rr 2iles 3n4d 4a 3sm 2lac 4st 3esp 2ob 3ti 3y 2rief 2ub 2yt 1c4rus 2af 3i 3k 3o 2eda 3ll 3nc 3rn 3ss 2herin 3i. 4p 3lor 3oc 3yd 2imen 2lys 2olou 3rt 3ty 2raf 4ni 3eti 2una 4i 3ol 3u 1darm 2e3is 3rne 4u 3sc 2icul 3ll 2lef 4st 2om. 2uro 2y4e 3k 3mi 1eido 2nwa 2r5ick 3end 3nacl 3wau 1falo 3r 3w 2ei 2inin 2orm 1garr 2eal 3dn 3mo 3ss 2ip 3s. 3tu 2lass. 2nath 3ori 2oa 3d 3nn 3rg 2uan 3eu 3it4 2ym 1insk 2oriz 2riz 2spr 2vist. 6s 1jis. 1kih 1l4eria 2a5col 3a 3br 3h4 3mandr 3tilis 7z 5ni 3ur 2e5tu5 3mm 3ve 2ich 4io 3dif 3h 3n3ea 4gt 3ph 3sse 3ter 4ia 2o5pen 3ad 3b3a 3up 2ump 3ne 3p 3tioniz 1machy 3gn 3k 3le2 3ran 2eg2a1 3nts 3og 2in4d 3ssi 3x 2ost 2y3c 3st4 1n4a3gr 2a5geri 3h 3il 2eck 3gu 3ring 2imet 3nn 3ol 3q 2ood 2uc 3k 3menta 5r 4i 2yc 1odiz 2nd5ar 2rex 3ig 3nis 2t5iniz 2u3a 3sia 1p4enc 4r3n 3ins 2au 3w 2ed3a 3rc 2ilo 3q 2oy 2ressi 3ici 2tery 1quak 3ina 4r 1ra5tol 3be 3ntel 2i5zo 3fuga 3one 2occ 3ot 3ue 2ygm 1s4tir 2ack 3e 3k 2copic 3ripti 2ela 4f 3ntm 3um 2hip 2id5u4a 3ng5er 4k 3va 2orio 2pom 2tatic 2wee 1t2adj 24iste 2a3met 3llu 3nel 3ss 2echn 3gic 3nna 3rd 4el 4nit 3ste 2h4io 3erap 3oug 3ur 3ym 2i5bu 4nad 3gu 3lin 3met4 2leb 4dr 4n 4tr 4w 2ok 3ur 2roop 2ur5o 4it 2ych 1u5tiz 2lche 5re 1vac 3l4v 4u 3nn 3tee 2e3o 3rb 4se 2i3p 3alit 3ct2 4u 3der 3me 3nit 3secti 4io 1wei 1zic4 2oa 2um 0a1h2a 3e 2ic 2lae 3eo 2pac 12do 2gr 2let 2n 2pr 2r 2t3in 3if 3o 13bet 3ie 2diti 3os 2ing. 2lec 3om 4o 2mas. 3en 3ili 3on 2nur 2plan 2raj 4u 3yo 2sit 2then 3oo 14a 2cic 2fu 2ju 2lou 2mium. 2q 2soned 2t1i4l 3im 3ops 4ry 3re 2x 15cat 3hini 2dai 3if 2ghe 3ia 2hoo 2ism 2lav 3ini 3oe 4w 3umnia 3yn 2m4atic 3ad 4rine 3is. 2nadi 4st 3ut 3yi 2peu 3ir 3un 2qui 2ri5net 4shi 3oti 4uc 3yt 2sio 2talis 3el. 3hon 3iviz 3orian 4z 1b1ic 3r 3ul 23erd 5r 3ita 3la 3om 4ta 3use 5i 24itu 25are 3ber 2ay4 2i5on 2li4 2u4lo 1c1r 22a 3t5r 4o 23al 3li 3ry 25abl 4rd 3onr 3uat 2h5al 4ism 4ur 3ro4 2i4ers 3f4 2k5a 2o3d 2t5ate 4ile 4ory 1d1ow 3r 23ica 3ol 3ula 4m 24ha 25eni 2a3v 2i4op 4p 3s4i 2ram4 1e3on 24cit 3s 25a 3g 3p 3si 2co3 2d5is 2rody5 2s3t 2t4a 4or. 3h4 2v3a 1f5ta 1g3oni 3ri 24ari 25ot 2i4as 2li4 2or4a 2ru5 1h4n 2a5ra 3r2 1i3a 25gu 3nea 2d4a 35er 2g2 2l3er 4o 2m5er 2n3i 35ders 4o 3t5er 2r3s 35a 4p 2s1i 1k5u 2el4 1l1id 4n 3or 3va 23at 3ch 3ibr 4f 3ogr 4us 3ph 3tie 3ues 24lab 5g 4ish 3orim 25abl 4is 4nce 3ende 3ics 4pe 5ot 3pen 3tati 3ued 3ver 2a3ma 3ct4 2c3at 2d5ri 2e5ma 3g4 2i4ci 3n5o 2k5ie 2li5an 4g4 2os4 2u3b 2v5u 1m1at 3i 22p 23era 3ul 24bin 25atu 3elo 4rl 3ica 4ly 4niz 3ose 3peri 2a4g 3n5d 2en4d 2i2c 3c5r 3ni4f 4os4 2or5a 4t3 2p3li 3hi5g 3o5l 2yl5 1n1o 22a 3oe 4s 3s 3t2a 4e 3y 23ae 4ge 4li 4rc 3d4at 3ell 4u 3gan 3ic 3oma 3sc 3tal 3ul 4m. 24con 3doni 3ea 3gur 3sco 4ur 3thi 4ie 5ng 4one 4us 25del 4if 5t 3eer 3ifo 4on 3no 3ot 3tam 4ym 3ums 3ya 2a5k 2d5au 4eer 4ist 2el5li 2gov4 2i3f 3s5te 2or3 2s3il 2t4iv 4r 35abl 1ol3i 1p1i 23al 3in 24ine 25aro 3icu 3li 3ron 2e5li 2h3i 35em 4ol 3yl3 2o3th 35str 2t5at 2u5lar 1r1at 3i 22rh 3s 3th 23age 5o 4ll 3ba 3en 4v5 3gu 3h 3nal 4is 3od 4x 3so 3um 24aged 3bid 4l 4ul 3done 3ill 3pu 25agi 4pa 3chet 3dina 3ett 3gh 3iff 4ni 3mit 3oid 3tiz 3un4 3z 2a2g 33m 4v 35bo 3ct4i 3n4g 45te 2b3li 35et 2ch5o 2en5d 2m3er 2o4mas 4n 2p5ers 2s5al 2t5at 3h3r 44e 1s1a 3u 22cr 3e 23ect 3in 3ph 3tis 4ra 24af 3la 4o 3sil 3tat 4ia 5t 4ri 3un 25con 5t 3ily 4v 3och 4r 3ur 2an2 2ep4 2h5ay 4il 2k5er 3i4 2s2 35ibl 3a5gi 3it5 1t1it 3ri 3ul 23eau 4ch 4nt 4ra 3ra 4on 3ura 5g 24ivi 3tag 25eer 4nat 4rnis 7z 4t 3icis 6z 4ng 3rou 2a3p 4s 4t4 3m4 3r3a 2e5le 2h3a 4i 4od 35erin 6o 5te 4r 2i2c 35cit 3t3u 4ud5i 2os4 2ric5u 2u4m 1u3ma 3th 25cer 3reo 4or 2b5i 2c3o 2d5er 3ic4 2l3i 34t 35ted 3t5er 5i 2n2 33d 34dre 35chie 2r4o 2s4ted 35er 4p 2t3ar 4er 1v1is 23age 3end 4rn 3ig 24ab 25alr 4nt 4r 2a4g 35la 3s3 2iol4 1w1i 25er. 5s 3nie 3y 1x2id 1y3m 25la 3si 4ta 2n4 2s2 2th4 1z3ar 25ee 2e4 2yg4 2z4l 0b1c2 2il 2j 2v 12e 2ile 3s 2ran 3id 13bli 2lan 3is 2orat 2sc 2ute 14ane 4iti 4s 2bata 3one 2ha 2ie 2reas 3oa 2stac 2uli 4os 15ertin 2rist 2si 2tlet 2u5nat 3t5o 4in 1a4i 3p1 3th4 25bir 3lon 3nan 3rom 3tio 2en4 2g4a 2l3a 35u 3m5i 2m4a 2n4a 2r3on 34d 4n 3di4 2s4te 2t5on 3tle5 1cord4 1de4b 3ac5 2i4v 1e1ne 3s2 23ca 3da 3go 4u 3la 4it 3m 3q 3sl 3tr 3w 24do 4u 25dra 3gr 3nig 4u 2d2i 35el 2l4t 2n4d 3d5a 5er 2r5s 3ga5m 3l4 1fa4 1i3ou 3re4 24b1 3ers 3fid. 25ga 3q 3rus 3ve 2cen5 2d5i 2f4 2gu3 2met5 2n5et 4i4 3d3e 2o3l 35m 2p4 2r4 2s4o 3ul5 1la5tu 3g4 2em5at 2i2q 33o 3m3a 1ment4 2i4 1o2 25am 3h 2d5i 2l3i 34e 4t 2n4c 4e 4ie 4sp 3i4f 2r3d 34n 35ee 5t 4ic 5o 2t3an 2un5ti 3s4 2w2 33s 1r4 2am4 3n4d 2ev5et 2i4os 3ng5 2o4ma 3s4 2um4 1scon4 2en4 3rv5an 2in4 2o2 33lu 3l3e 2tupe5 1u5tar 2f5fer 2n2 34a 3t4 2r3e 34ri 2s5si 3i4e 3s2 2t4iv 1ys4 0c1al 3t 2c4 2q 2te 3om 3r 3u 3y 12an4e 3tc 2le2 2re 2t5ee 3a 3re 3um 2uli 13ch 2ling 2ni 2t2is 3ac 4to 3im 4ni 4t 3on 2upl 3tiv 4r 14ace 3la 3no 3t. 4om 4s 2ke 2lotr 2ran 2tea 4nt 3ics 4tu 5y 2uf 15lec 2ta5g 4ria 3icia 4n5o 4o 3oris 6z 1a3go 3ly 3ma 3noe 3r4i3c 4a5c 4ee 4ou 3t2r 25laman 4ef 3nar 3pil 2b5in 2co3 2d4r 2l4m 35ar 3l5in 2m4i 2n4tic 5r 35tar 5ed 2p3ti 4u 3t4 2r3if 4ni 4ol 34v 35ame 4m 4on 5o 2s5tig 3e5 3hi4 2t4u 2ulk4i 2v3il 1cent5r 3s4sa 2i3d4 3p4 2le3 1e2t 23dar 3rem 24ci 3met 4o 25g 3lom 2an3 2l3ai 35ib5 4lin 3o4 2n3i 35ci 4ded 4ted 6r. 7s 6s 3d5en 6r 3t4a 2p5tic 3t3a 2r4bi 2s5tr 3t5o 2w4 1h1er 23ily 4nn 24eri 5l 3in. 25eu 4x 3k 3oid 4us 2a3pa 3m5per 3n5gi 2e3ol 35va 3c4 2izz4 2o3a 3r5ol 3w5 2ur4 1i3ca 3er 4st 3f 3ga 3me 3ol 24po 25et 3ness 3om 2a4m 2fi4 2gar5 2l5lin 2m3a 2ne5a 5mat 2si4 2t3r 1k1 24sc 25if 2a5t 3r5 1l2 2a5rif 2emat4 3v3 2i1m 32q 2o4q 2ue4 2yp5 1n2 1o3ci 3dic 5f 3gr 3inc 3log 3mo4 3or 3ph 4o 3rel 3va 24me 25ba 3cu 3et 3ly 3mas 3pl 3rol 3ta 3zi 2l3a 2mp4 2n1 33s 4t 34ati 4ch 4ey 4ie 3d5er 3ta5d 2op4 2p4e 4t 2r5ded 3d5er 2st3a 45er 2us5t 2v1 2w5a 2z4 1r2 2a4te 35niu 3ft5i 3s3t 2e3at 34p3 4to 3t5or 2i3l 2on4 3st4 2y2 3m3 3o3 1sim5 1t1an 22ic 24in. 5a 4vit 25ant 3es 4t 3ing 4ve 3olo 2ac5u 2er4ia 2ifi4e 2ro5t 1u3pi 24mi 25ity 3pa 3v 2b3at 2l5ab 3l5er 5in 2n4e 2r4er 35ial 2s5a 1y4bi 3m 3t 25no 2l3 2s4 35to 1z2 0d1ag 3n4t 3t 2d4 2ic. 2j 2la 3o 2p 2v 12g 2or 13ami 3p 3rd 2b 2c4 2di 3ler 4i 3yi 2enh 3q 3st. 2gr 2ito 2ral 2ule 2zo 14a4gi 3br 3le 4g 2dere 2ere 2gen 2hu 2ifo 3sc 3tas 4er 2ob 3l. 4s 3s 3wn 2ras 3if 3om 2sw 15ache 2icl 4ur 2lu 2rail 2sl 2un4c 3se 1a5mu 2ch4 2l5ler 2m5a 2st5a 2t4u 3iv4 2ugh3 3n5te 1e1cr 3n2a 3p 22pu 3ti 23g 3io 3lat 3mor 3od 3rai 3sa 4ec 4id 4q 3tes 3vis 5t 24bi 3cil 3fy. 3gu 3mons 5s 3voi 25aw 3cant 3lo 3reg 3scal 3th 2ac3t 2b5it 2d3i 2for5e 2l5ler 5i 3i4e 2mo4n 2n4d 35tit 3i4e 3s5a 5er 2o3l 3n2 4t5 2pen4 3osi4 2r3k 4s 34mi 35min 4os 3ac4 2s1p 33ti 34ca 4i 35igna 4pon 2v3il 3ol5u 1fol4 1g4a 2el4 1hot4 1i1mi 22ad 23ch 3gam 3lu 3ri 24ce 3ers 3ola 3s1 3val 25mer 3nos 3vine 2at5om 2c4te 35am 4ol 4tat 2g3al 2l4 3o4 2met4 2n4e 35gi 2o4c 2p5t 2sen3 2the4 3or3 2x4i 1lin4 1o4c3u 3j 3lon 25line 3mo 3sim 2g4a 2l3en 35it 2m5ino 5t 3an4 3in5 2n4at 2r4m 3t4 2ssi4 2t1a 34tin 1r2 2an4 3st4 2es4 4s5o 2i4e 4g3 2opho4 2unk3 1s3m 24mi 1t4 25ho 1u1at 22p 23pl 3u 24co 25eli 5l 4n 4tt 3in 2ch5 3i5an 2l3c 34l 2m4be 2n4a 2st5er 1ver2 4t3 2oc5at 1well3 1y4ad. 25ar 2l2 3l3 2s3p 0e1act 3s1s 2b 2ce 3l 2f 2h2 2ing 2j 2les 3ie 3u 2me4 2or1 2p4u 3a 2shi 3or 3u 2via 2wa 3r 12ben 3r 2dat 3ul 2gr 2ine 3v 3z 2log 2mig 3og 4r 2n3ar 4eu 3er 2pig 2s3ul 3c 3ti 2th1 3on 2vic 13app 3tif 4ri 2dev 2gla 2inc 2lim 4v 3oa 4c 2mem 3io 3oni 2ness 4w 2ont 2pur5 2req 3iv 2s4mi 3ea 4ct 3h4a 3kin 3toc 2ticu 4r 2urg 2wh 3it 14atu 2bel. 5s 3in 4s 3l 3os 3uc 2capo 3ib 3rem 2d5ur 3ed 4le 3ox 2fite 3ug 2gib 2in. 4s. 2l3ica4 3ac 4tes 3este 3i4s 2m3era 3ee 4l 3ie 4ta 4u 3oi 4tic 2nal 2och 3da 2p5rob5 3ete 3uta 2reme 2sit 2trim 3um 2veri 4s 3iab 4u 2wag 15add 3r2r 2bil 2cam 3uli 2dans 3eh 4w 2g4on 3ur 2ho 2ignit 2lad 3ess 3yi 2moz 3ut 2nelle 4p 4reo 2olu 2pla 2s2pr 3ee 4g5 3hu 3ick 4on 3tar 2tim 3omete 2way 1a2 23log 24g 3soni 25cu 2c4te 2d1i 33er 4li 2k1 2l3a 4er 2m3er 34bl 2n5i 2p2 35er 2r3a 4er 34li 4te 3th5i 2s4t 35er 3sem4 3t5i 2t3er 34itu 35eni 4ie 3it4 2u3 2v5i 4ou 3i4e 2z5i 1b1ra 22b 3i 3t 25et 2ar4 2e4 2ot3o 2us5i 1c1ro 3ul 22a 23ade 4t 3lip 3ora 3rat 24t5us 4er 4it 25ath 3oro 3rean 2ad5en 3l5e 2ent5o 2h3i 2i4f 3p5i 2on4sc 4stit5 2t5ati 3i4c 1d1it 3ro 23ime 3li 3ulo 24g 25ical 5s 4gr 2e2 33te 3s3t 3ter5 2i2v 34als 3ges4 3v5id 2or4 2u5cer 1e1i 22f 3l1i 3m 23to 24ce 3do 3pa 25g 2d3er 2m3i 35er 2p1 2r4ine 2si4 1f4l 25eree 3inite 2act5o 3l4 2or5est 2ut5a 1g3le 24mi 25nab 2el3 2i5a 1h5s 2y2 3d5r 1i4p4 2d4 2g2 2n5i 2r3o 2s3i 2t5er 3h4 2v3er 1judic4 1k3en 24l 25is 1l1er 23eno 4t3o 3ing 3so 24lab 25age 4nc 4tive 3eni 4x 3op. 5s 3tie 2am4 3st3 2ch5er 2d3er 2e3o 4vi 35ph 3a5g 3v3a 2i3on 34ers 3t4t 2l5iz 2o4di 35ca 3c3u 3m5ate 2p5in 2u4m 3s4 2v4 1m3ago 4na 3ina 4sm 3olo 4rr 3um 24icis 3mae 3pre 25atiz 3bi 3ero 3ing 3om 4ris 3pes 2ar4 4c5a 3t5ol 2et4e 2ig5ra 2o3bi 3d4u 3n5ol 2pa5r 4ra5 1n1et 3o 22s 3to 23ac 4m3o 4s. 3ee 3gi 3ic 4g3r 3k 3oi 4ty 3sp 3ua 4f 4r 24ann 3cile 3d5al 4edl 3ett 3sum 5s 3ters 4ify 4ri 4us 25esi 3ier 4n 3tia 3ut 2a5ture 2ct4 2d5rit 2e5d 3r5v 2it5u 2o2m 3v3 2s5al 2t3ar 35rin 4up 1o1s2 22l 23b 3m 24to 2f2 2l5ar. 5t 3ogi4 2n4a 2p4t 2r3e 34de 35o 1p3lic 3reh 24al 25arc 3ert 4x 3rim 2a4t 2e5titio 3nd5en 2h1 34i 2ol3a 5i 4it5 2res5e 2t3or 1qui5no 4n4 1r1 22id 23aph 5i 5y 3bat 4e 3ch 4l 3eal 4gr 4n 4r 4si 4t. 5s 5t 4x 3gl 3ia. 4e 4ff 4n 4ou 3me 3oid 24ian 4met 4sc 3moi 3rep 3ter 4hi 3vil 25atu 3el. 5l 5s 4se 5te 6i 3iz 3nalis 3sine 3ted 2a4cie 4do 4g 4l 2b5os 2d5ar 3i4e 2e4s 4v 35ol 3n4e 3s5tr 3t4 2gi3v 2i4cid 4na 4on 35sta 2k4 2n3er 4is 5t 2o5is 4st 2pent5in 2re5la 2t5er. 6s 4iz 2u4b 35d 3nd5 2yth3 1s2so 23im 4n 3ol3u 5a 4na 3per3 24it. 5s 3od 3pl 3s3an 4il 3ur5 25am 4n 3can 4he 3enc 3ic. 4den 4es 3pira 5t 4ot 3tau 4oo 2ci5e 3ut5 2e4l 2i4an 35diu 2o3p 2plen5 2s5ee 3ar5 2t3an 34r 35ifi 5gati 3a4b 3ud4 1t1ri 4o 22a 3t 23al. 55o 4ri 4te 5i 3eer 4r3a 3in 3ona 3ter 3ude 24as 3ran 4ia 3we 25allis 4ry 4y 3eni 4ria 3itiv 3olo 3ress 3z 2a3p 35me 2ell5i 3nd5er 3r2 3x4 2hyl3 2i4gi 4na 4u 2or3i 2ra5g 5m 3ib5a 2ud4 1u3ter 25ten 2dio5 2e4 2k5 2r5i 2s4 2t3i 1v3ast 4t 24abi 3ile 25eli 4rat 5en 3ig 4sh 2a2p3 3l5e 2e4n 3r4er 2ictu4 3d3 3s5in 5o 2oc3 3l5e 5ute 2u4 1w1er 3in 25ie 4sh 1x4on. 25ic 1y3s2 24as 2l4 1z5er. 5s 3ie 0f1fe 3i 2ing 2ted 12f3is 13fic 3r 2ita 2lica 14ter. 15eni 2fet 3ia 4e 2itee 1a2c3u 23cet 25lon 2b4i 2ct2 2ll5in 3s5ifie 2n5tasiz 3t3i 2r3i 1e1li 24t 25roc 3veri 2a3tu 2b5r 2m3i 3in5 2nd5er 2r3ee 4v 35om 2ss3o 3t3a 45i 2t4al 4in 4o 1f3lin 24le 2ec4te 2il3 2oc3 3ni4 3r3e 2ranch5 1i3nal 25ance 3del 2b5u 2d3en 2el4 3r4c 2ght5 2n2a 4e 34ni 3d3 2r2m1 1l2 2e2s 2in4 2o5ric 2um4i 1o1l4i 22e 3n 23v 24lie 25ram 2eti4 2ment4 2n4de 2r4di 4m3a 35ay 4b 3e3t 3tu5na 1rag5a 3nt4 3r4 3tch4 2e4s 2ost5i 2uc4 1s4p 1t4ine 25es 2i4et 1u3sil 24c 3min 25til 2el5li 2g4a 2n2g 2r3n 2s5o 0g1at 2b 2na 3i 2ous 12ge 2n3in 3o 13ger 3li 2ho 2lar 2p 14are 3t. 4o. 5s 4t 2gro 2hos 2i4s 2leto 5r 4y 2nab 3i2o 4a 2ory 2re 3o 2sti 2u2a 3ras 4ed 15ant. 5s 3rc 2d4 2gedl 4rer 3ly 2hai 2lis4 2nate 5i 2oid 2ron 2to 2uat 2z2 1a4cie 3dos 25len 3rot 3za 2di4 2l5ler 3i4a 2m4bl 2n4tr 35at 3g5er 2r3ee 35p 3iz4a 2s3o 35i 3ol5 3s5in 3t3r 2t5iv 4u 2ud5 1e4li 4u 3o 2l4in 35li 2m3i 2n3o 34du 35it 4ti 2o3lo 2st5at 2t3a 1g4a 2i4a5 2lu3 2rav3 1h2t 25eni 1i2t1 24all 4t 3g 3or 4t 25co 3gan 3pa 2n5gi 2v5en. 1lec4 2i5on 2om3 2u5te 5i 1n3er 24in. 25edl 4e 2a5tur 2o4s 1o2me 23is 24et 3ge 25nom 2ph4 2s4t 2ur4i 2v1 1ra2p 3b4 2il4 3m3a 2o4g 3p4 2u3en 35i 3m4b 1s4c 3t 1th5eni 1u2ma 24mi 25ab 2i5ta 2r4n 4u 2st5a 1y2b 2n5o 0h1ani4 2b 2c 2d 2er. 4l 4s 2f 2ic 3er 4s 3n 2l2i 3e 2th 2w 12ea 2in2e 4s 2o4n 3u 2y 13el3o 2ifi4 4y 2la 3et 2rod 3ym3 14ac 2ei 3ron 3t3a 2i4ers 3cl 3or 3r 2manic 2op4te 4e 3rn 2sk 2wart 15aniz 2elin 3rett 4h 4ine 4wa 2h 2ie. 3niz 2mica 2rit 1a2 24m 3pe 25ic 3rism 2d4ine 3i4e 2e3o 2g5u 3ed5 3i3o 2is4 2k4ine 2l5ant 2m5an 2n2g 34cro 4t 3t3a 2p3l 2r1a 33o 34d 4ted 5i 35b 4die 3ge4 2s4te 2t5o 2ught5 2v5ersi 4o 3el4 1deac5 2u4 1e2 23do 3is 3lio 3men 3or 24v4 25del 3lat 4iu 3mop 2arch4 3st5 3v5en 2c3t4 2ek4 2l4li 2m1a 34p 3is4 2nde5 2p1 2r2b 34as 35ial 4om 3b3a 5i 3e3a 5o 2s3tr 2t1 33i 34ted 2u2 3m3 4at5 2v5i 2x5o 1i2p 23c4an 24ar 3cin 3l 25ka 3ma4 4er 3nie 4op 2g4o 2mos4 2n4d 2o5lo 2p3l 2r4r 3r5i 2t4a 2v5a 1li4a 1nocen5 1o2p5r 23an 3don 24co 3mag 3ton 25du 3ep 3lys 3neu 4io 3rog 2l3ar 34is. 3d1 2m5in 2n1o 33ey 35em 3g3i 2o5r 2r5et 3n5i 3t5h 2si4 1r5er 2as5eo 2e4 35ma 3s4 2i4 3ll5in 3m4 2om4i 2y4 1si4 1t3en. 5i 5s 24foo 3ine 25ag 3ee 4ner 4o 4s 1u3sia 24g 3mat 4in 25mer 2n4c 4t 3k4 2r3i 2z4 1y1pe 22l 3m 23o 3ph 24t 2l5en 2n4 2ol5i 2r4 2s3te 0i1er 3s2t 2ge 2od 3r 2ph2e 12a3lo 3c2r 4h 3g4 3rd 2d 2eri 2fe 2l3a 2mo 2s3c 4et 2vo 13ah 3lit 3nt 3t 3u 2dicu 4m 2eres 3sc 4t. 2fo 3y 2gad 3er 3on 2len 3ici 2m2ie 3on 4s. 2nas. 3os. 2ose 4i 3t 2pend 3o 2qua 2s2ph 2tect 2um 14bon 4se 2cal 3ri 4u 4y 2ert 3t. 2ficac 2g5ro 2mated 5in 2omani 3so 3ty 3ur. 5s 2phu 3og 4li 4m 4w 2s1to 3a 2tric 2ved 4r. 5s. 3ie 15a4g5o 3e 3i 3mb 3pe 3tom 2bou 2ceo 3io 3op 3un4 4t 2day 3ig 4l 2ell 3uti 2gret 2in 2later 3ien 3on 3um 2m2as 3og 2nole 2ope 4o 3x 2pheri 3il 3ut 2raso 2sul 2thol 3iq 2vilit 3ore 2ye 1a3gn 4r 3me 3ph 24bl 25cri 3dem 3ly 3the 2b5olis 7z 2c3o 2f4 2l5li 3ect4 2nch5 2t4u 3ur4a 2v4 1b1i 3ri 23era 3uta 25li 2io4 4s4 2or4 1c1an 23ac 3um 24lo 3tedl 5r 25ado 3ola 2cu4 2h4i 35ing 4ol 2o3c 3n3o 3tyle5 2t5ic 2u4lu 1d1a 3is4 23enc 4ra 3if 3li 3ol 4w 3ul 24ines 4st 25ri 2e4m 3rm5 2i4v 3os4 3r4 2ol3a 1e2 23ga 25i 2n2d 2r2o 3i4n 2s3el 2t3ie 2v3a 4er 4o 1f3ic. 24fa 25ics 3tee 2f5ler 2i4d 4n 2oc5 1g1or 3ur 23and 3ot 2ht5er. 7s 2n5iz 3o5m 2u5it 1hy4 1ja4 1k5an 2e4b 1l1in 22tr 23f 3ia. 5r 3ou 3v 24ax 3du 3ific 4te 3mo 25dr 3ine. 4pp 4q 3ul 4re 2a4g 35tel 2esi4 2i4arl 4er 4fe 3t5u 2th4 1m1al 3i 3ul 22ag 23age 24ine 25am 3ino 3mes 3oo 3pie 4r 3um 2a4c 3t5u 2par5a 5ad5 3ot5 3u4 1n3ab 4ir 4n 4p 4u 3esi 3ion 3oi 4si 3si 3til 3un 4r 24ado 4rs 4w 3ici 4tud 3sch5 3tee 25agl 4m 3dar 4ro 3ee 4ga 3gal 3ia. 3ose 3ul 4m 2a4l 3tor5 2c4tua 2de3t 45p 4s5 4term5 2e4s 35te 3v5 2filt5 3ol4 2g3um 35ha 2k4ine 2s2 3e2 4c5u 5t5 3olv5 2t5ess 4res 3u5m 2vol5u 1o3gr 3ma 4o 3ph 3sc 25sta 3th 4r 2act4 2d3i4 35o 2e4 2p4s 2r4n 3a4m 2t4a 35ic 1p1at 3i4t 3ul 22pl 23al 3id 4n 3lin 4o 3pli 24ine 4ti 3re 25is 3tori 2ap4 3r3o 4t5ite 2hen3 3i4 2ir4 2on3 2y4 1r1a 3i 22i4d 3s 23ec 3om 24abi 4e. 4g 4lin 5li 3im 4s. 3q 25ee 4ss 3och 4l 3ta 4ee 2a4c 3ssi4 3y4 2d3i 2e3a 35li 3l4 3s4 2l5ing 2wo4me 1s1al 4n 3l 3on 3p 3tr 22er 23age 4m 4r 3ell 3har 3ie 4nc 3ur 24ke 3sal 3t3ic 4al 25ad 4v 3chi 3ere 3hor 3ic 3oner 3san 3terer 2ci5c 2e5cr 2h3op 35ee 2lun4 2o5p 2s4iv 4o 35ad 2t5enc 6t 1t1a 3ie 3ou 3ul 4r 23am 4t 3ee 4nc 5t 4ra 3ig 4v 3us 24ana 4s 3in. 5s 3li 3tit 25ab 3icu 3lo 3ol 3ress 3uar 2a4c 2h3r 35i 3a5l 3y5 2i4co 2u4als 1ur5e 1v1at 3it 23eri 4t 3if 25anc 3el. 5ing 5s 2er5sal 3s4 2oc3 1x3o 1z3i2 25oi 0ja2c5o 25lo 3pan 2c3u 2g5u 2l4 1el5la 2o2 3p3 2u4 2w3 1il4 3l5 1oc5o 4u 2l4e 1u1di 3v 23ni 25l 2i4 2scu4 2t3a 0k1b4 2c 2f 2in 3sh 2m 2p 2t 2w 12a5bu 2in. 4s 2l2 2no 13a4g 2ho 2ing 2la 3er 4t 3i 3o 2ru 2sl 14abi 3n 2ere 15d2 2ede 3rel 2ker 2lea 2ro4 2v 1a3o 24l 25lim 2ch4 2is5 2l4is 2p4 2r4i 2ur4 2v4 1com4 1do4 3l5 1e4g 25da 2n4d 3o4 2p5t 2r4j 35a 4o 2s4i 2t5a 2y4wo 1fur4 1i2l 24w 2lo3 2n4i 35et 3ema4 2r3m 34r 2s4 2t5c 1k4 1n2 1o5a 3mi 3pe 2l4 1s2mi 24t 1ur5 0l1c2 2g2 2ic. 3s 3t 2la 3ec 4g 4l 4n 3i 3o 3u 2ma 3e 2n4 2s2t 2te 3r 3u 12a 2cat 2fo 2it. 2lin 2m3od 2pho 13b 2dar 3ed 4h 3ie 3o 2eb5ra 3gan 3mn 3va 2h 2ic3on 3da 3t5a 2lei 4p 4u 4v 3ina 5e 3yc 4g 4h 4i 2ne 2odis 3nis 5z 3pm 2phin 3ie 4t 2ri 3o 2t4iv 2unta 2w 14ac 3e 3f 3l 3s 3u 3w 2bit 3y 2cere 2eric 2gal 3em 3id 3oi 2idar 3fe 4o 3na. 5s 4e 3sk 3v 2law 3icl 3ov 2mer 2ored 3s. 2tang 3ei 3us 2vi 3or 15adm 3mu 2dera 4w 3i5nes 2emiz 3nda 3xa 2ivat 2las 3eb 3ie 4n. 4o 3ya 4m 2mip 2onel 2phe 2ru 2sam 3k 2tar 2vet4 1a2ca 4o 23cu 3ger 24ch 3de 3gis 3ic. 3p 3te 25ceo 5r 3melli 2b5ar 3el4 2c5on 2g3r 2m1o 34ie 2n2d 33at 4et 34er 4tr 35tine 3d3i 2pi4 2r5an 4de 2t5al 4us 2v5at 1be4 1ce4 3n4 2h4e 1d3est 3ish 24ine 25li 2i2 1e1ne 22mo 23ca 3gra 3on 3sco 24gin 3wi 25atio 3cha 3dr 3nie 3q 3rec 4ig 3tra 5e 2av5er 2ct5ica 2g1a 33o 2k4 2l5o 3u5 2m3is 35enc 4on 2n3o 34do 35dar 4u 3d4e 2o4s 2r3om 5t 3os4 2ur5 2v5ita 1f3on 25id 1gi4a 1i1q 23ou 24ani 3cie 4u 3ol 25ger 2as4 2b1r 2ct4o 2ft5er 2ght5i 2l4i 2m2b 34p 3et4e 2n4d 4er. 6s 4ger 3g3i 3t5i 2o3m 3t4 2pt5 2t4u 2v3er 35id 1k3er. 5s 25at 2al5o 1l2 23f 3m 3p 3s 25t 2a4ba 3ct4 2e5m 2i4an 35am 4co 4v 3b4e 3c4 3gat4 2o2q 3c3a 45u 3w5er 2un4 1m2 23ing 1neo4 1o1so 24cus. 25gan 3mi 3ney 3rof 3tu 2c3al 35ul 2m4m 2n4al 4e 3g5in 3i4e 2om5er 2p4e 2r4ife 35iat 3os4 2s5sie 3s4 2t5at 3h4ie 1p1at 23er 2h2 1r4 1s4is 3p 25an 2i4fia 4m 1t4or 25ant 2an3e 2ern3 2h3i 2i3t 34ci 3m4a 3n4 2ramont5 1u1a 3en 3i 3v 22c5o 3m5u 23ori 24cu 3it 3mo 25er 3toc 2c5ra 3h4 2m4bri 2nch5eo 2sk5 3s4 2t5an 4r 1v5ate 1x4 1y1c 24ca 3pa 2c4l 35os 2m2 3ph5 2p2 3t5o 2s5er 1z4 0m1c 2f 2ic 2p 2v 12bic 2e 2il 3s. 2pi 13alg 4is 3ph 2bli 2ila 3st. 5s 2medi 2orab 5t4 2pa 3ir 3o 3u 2r 2w 14aca 3ns 3t. 4en 4it 5za 4s 2b3ing 3ery 4s 3is 2ict 3di 3nit 3sc 2nin 2on 3p 2panc 5t 3he 4l 2ry 15ament. 2bec 4rer 3il5 3ler 2d 2ed5ies 4y 3ran 2itan 2moc 2oir 3rd 4iz 2perer 3ig 2q 2si 2unc 1a3roo 3son 3ter 4og 5p 24cis 3ge 25chine 3ho 3nil 3ron 3ture 2c3ad 3t4 2id3 2l3ap 4ef 4le 34is. 4li 35ari 4ed 2ment4 2n3a 4dr 34ica 35dar 3ic4 3tel5 2r3v 34shi 35ol 4ri 2s4ted 5in 3s5ing 4i4 3t4ic 2t4iti 35om 3er5n4 2v4 1b2i 24d 25ist 2at4t 2ival5 2ru4 2u3l 3r4 1e1ne 22g 3m 24ba 4i 3do 3p 25and 3si4a 2a5g 2d5icat 2ga5t 2l3on 34t 35ee 4ler 3t5er 2n4ag 3d5er 5o 3t5or 2r4ia 2s5en 4q 2t1e 33o 4ri 35ici 3a3t 3h4i 3i4c 1i2gr 3t 23co 4ul 3o 3p 24cin 4us 3se 25fi 3ka 3lo 3racu 2d4in 35on 2g5a 3h5ti 2l4ad 4t 35ies 2m5i 2n3ol 34er. 6s 35ie 3d5er 3g5li 3th5o 2rab4 2s3ha 34tin 1lo5cuti 2un4 1man4d 4d5er 2el5li 3t4e 2ig3 3n3u 3s3 2ob3 3r3 2ut3a 1ni5o 3f4 3s4 2o5l 1o1m 23ly 3sp 4ta 24go 3mis 3no 25rel 2d1 35ifie 2g5ri 3ast4 2k4i 2l3a 2n1g 3a4 3olo4 6g5i 2p4t 3hil5i 2r4ato 35on 4tal 1p1in 23ily 4s 3to 25id 3tr 2ath3 2el5li 3r3i 3t5it 2hal5o 2o2t 3l5it 3v5 1sel5f 2ol4 1tu4 1u3til 24se 25nio 2ck4e 2ff4 2l1t2 2n3is 2s5co 4ke 1y3e 24d 0n1a 2c2a 4l 3r 3u 2ded 3ic 2er 3sc 4t 2go 3u 2h2 2i 2j 2n4 2ou 2q 2r 2t2o 3e 3he 3ie 3r 3u 2z2 12ae. 3s 2da 3ou 2gi 3um 2ie 3l 3v 2sco 3es 3i 2tj 3y 2u 2x4 13b4 2cer 3ha 4o 4u 2da4c 4l 4m 3ea 4rl 3ie 3yi 2ear 3nd 2f 2geri 3lie 2igm 3m1 2key 2le 2m 2ni 2p4 2s2is 4t 3h2 3id 4e 4o 3pir 3u 3wa 2tel 4ri 3id4 4g 3om 3rat 3ua 2ult 2v2 14agen 3lia 3tee 4i. 4o. 2cal. 3ept. 4s. 3ic 4f 3les 3un 4rvi 2dale 3un 2ely 3w 3ys. 2gae 3ry 2icab 3me 3nes 4u 3s. 4k 3tos 2ody 3ro 3s. 3ug 3w 2quef 2scu 3ic 3ore 5y 2t3anc 6t 3ec 4e. 5s 4o 4r. 3ic. 5s 4fy. 4par 4s. 3rant 2ulo 15ago 3lg 2cet 4y 2dez 3oc 3ron 2ectom 2gee 4ro 3ic 3lem 4io 2iss 2kero 2nyi 2obi 3cula 3l. 2sec 4u 3ick 3on 2tasis 4u 3ern 3icis 6z 4ll 4tio 3op 3rym 3ur 2utiv 2w 1a2c 3v 23ly 3the 4om 24d4a 3gi 3tos 25cious. 8l 4ulari 3iv 3nas 3o 3tat 4uri 3vel 2c4te 35tiva 3h4 2d4op 3i4 2ffil4 2g4a 2k2 2m4n 2n4ta 5o 35ted 3not4 2r5tisti 2s3s 35i 4p 4te 2t4r 35al 4ic 3h4l 3i4 2ugh5ti 3s3 3t3i 1barric5 2e4n 3au4 3ne4 3t4 2it4 1c1t 24tin 2arn5at 2el4i 3nt5ri 3r4e 2h4ie 35olo 2id5en 3p5ie 2o5pat 3c4 2t2o 34ivi 2u4lo 3s4t 1d1li 22we 23anc 3enc 3ise 3ler 24hi 3ine 25ily 4s4i 5m. 4ty 3our 2e2 33ci 34l 4s 3leg4 3pre4 3s5cr 2ic5u 3d5a 2or4 2rag5 4m4 2u4b 3ct5iv 1e2b3u 3co 3mo 3p 23alo 3go 3sia 24cl 3du4 3tog 25lia 2g3a 2is4 2li4g 2o3l 3n4 2r2v 34r5 35o 3v5in 2s3tr 2t1r 33a 4ic 2uma5to 3t5r 2v5er 2ws3 1fo4 3rm5er 4tu5 2ran3 1g1n 22a 2h4 2io4g 1hab3 2o4 2y2 3d5 1i1ou 22g 23ba 3tho 4ri 3vo 24cen 4ul4 3dio 3ers 3te 25tra 2ct5a 2f4f 35ti 3t4 2ght5i 2k5e 2l4a 2n4j 2s4l 4o 35ter. 7s 2t4ur 35res 3ch4 2v4a 3oc4 2z5en 1jam2 2ur5i 1k5ar 3if 4l 1land5 2et4 1mater4 2or5ti 1ne4 3l5li 3rv5a 2i3ki 2ov3 1o2mo 23la 3sp 24di 3fa 25bil 4lem 2b4l 3ser4 2e4c 2is5i 2l4i 2m3al 2p5i 2r3ma 34ia 5s 4t 35di 3a4t 2s4o 2t1a 2u5v 2v3el 3a4l 3e2 4l5e 2w3l 35er 1pil4 2la4 2o5la 3in4 3s4 2ri4 1re3m 34i 3s5tr 1s2c 23cot 3ib 4ng 4v 25ifi 2ec4te 2i2t 2olu4 2ta4 3il4 2ur4e 1t1al 4t 22i 23age 4st 4ti 3ing 4sm 5t 4z 3ral 4il 24ariu 3ib 25and 4th 5iv 3ilati 4ng. 3ress 2ab4u 3n5eo 2end5en 3r5nat 4n5al 2h2 35ine 3er5 2i3p 3c4u4 2oni4 2ra3d 3ol5ler 2ub5 3p5li 1u1a 3me 3tr 23en 3i 3tat 24is 3to 2d5i 2g4a 2ltim5 1ve2 3l3 3n4e 45o 3rs5an 2i4t 2oc5at 1win4 2om4 1ym5it 2th4 1zy4 0o1cl 3r 3y 2et 2h2 2j 2lia 3o 2ma 2nio 2pa 3ha 4y 2sc 2t2o 2vis 2zo 12cle 2do 3u 2ga 3ri 3u 2i4d 2mac 4l 3o4n 4u 2ne 2p5ov 2sch 3et 2v5os 13act 3g 3les 2bla 3ra 3us 2cad 3hon 2dent 3ro 2elec 3r 3v 3x 2gam 4s 3i 2ha 3e 3o4 2ic. 3ng 3sm 2leo 4p 4st 4u 3ice 4er 3os 3umi 2mat 3eri 3ia 2neo 2opt 2p2it 2sec 3ia 4er 3oph 3pec 2tap 4x 3iva 2zyg 14c5ativ 3ab 3ea 2d1ie 3uct. 6s 2et. 2ful 2gio 3ot 3ro 2lack 3ona 2mab 4ne 3oi 4s. 2pab 3he 3oi 2sci 3is 2ted 3orn 4u 2u2 2ver. 2x 15ace 3lit 2bol 4t 2calli 3hu 3yt 2deg 4nd 3yt 2ee 3q 2gey 3yr 2lali 3if 4na 3unte 2nas. 3ig 3ota 3us 2pali 3ec 3hil 2quial 2rai 3oo 2ske 3on 3tome 2ta5v 4lit 3herm 4or 3ia 4ll 4vi 3one 2var 2way 1ad5er 4i 2k5er 2l4i 35in 2n4t 2p5i 2r4se 35er 2st5er 2t5a 4ee 5r 1b1li 22i 23ing 4t 3oc 3ul 25t 2e4l 2rom4 1c1to 22a 3te 25ag 4to 3uo 2en5o 3ss4i 2h4e 35in 3ro4n 2i3ab 34al 2re3 2t2 2u4lu 3m4 3s5si 4s4 3t5r 2yt5o 1d1is2 23al. 3ica 4ga 3li 3ul 24il 25it 3olo 4us 3ru 2e4c 4ga 3s4 2is5ia 2u5cer 1e3a 3o4p 24bi 3d 25cu 3ic 2lli4 3o4 2p5 2s3t 2t3i 34r 1flu4 2un4 1g2na 24sh 25ar5 2en1 2oni4 1hab3 2er4er 2y4 1i4c 3o 3t 25ch 3ki5 2g4 2l3er 35i 2n3de 34t5er 5r 2t4al 3h4 1k3l 24ine 25u 1l1er 3or 4u 22it 23ica 5s 4ng 3mi 3oid 3us. 24an 3lope 4yi 25ast 3ch 3eci 4fi 3iciz 5k 4d. 4es. 4p4 2a4c 3n5d 3t5er 2e2c4 34on 2i2e 34f3e 35go 4os 3s4 2le2 3im3 2on5el 2y3ph 1m1i 22it 3na 23ena 24be 3ie. 4ny 25ony 3pil 2ast4 2e3li 34d 4g 3g5a 3n4t 2i2c 3c5r 3l4 3ss4 2me4 2ni3 2oli3 3t5iv 2pt5er 1n1c 3ee 4t 22z 23ai 3der 4r 3ess 3ies 4f 24cho 3gu 3id 3ter 4re 25ativ 3dy 3ell 3iar 3odi 4i 3ur 2a4d 3st5i 2cat3 2d5ent 2ec4r 2g3at 2ic5a 4al4 2k4s 2o3s 34mi 2s2 2t4r 35ane. 3i5fi 3on5 2vo5lu 1o1i 22p 3t 24le 3m 3se 2f3er 2k3er 4i 2l5ie 2n3i 2p4ie 2st5er 2t3er 2z5er 1p1er 3i 3u 22pl 3ta 23ies 3ran 25hol 3ing 3ony 4ri 3pli 3rop 3so 2a5ra 3th5 2ens4 2h4ie 3y5la 2last4 2ol3i 3n4 3un4 2rac4 3e4 3o4l 1r1a 3i 3ou 23ei 4sc 5s 3ia. 4f 3n4a 4it 3one 3thi 24ch 3du 3fr 3sc 4ey 4ti 3thr 4it 4or 3un 25ado 4l 3ead 4ste 4tt 3gn 3ion 3ose 5o 3tes. 4ra 2a4g 3m4 3n3e 3tor5 2b3in 2ch3i 2e3f 4g 4sh 34v 35ar 4ca 3o5l 3st5at 2i4ci 4no 35cid 4ga 3en4 2k5a 2m1i 2rel3 4s3 2t3an 5t 4er 4iz 4re 2y5p 1s1in 3pi 3ur 23al 3opo 3til 24ca 4e 3sa 4it 3tar 25enc 4o 4u 3ide 4f 3tee 5n 2a5i 3r5 2clero5s 2e5g 3c3u 3ns4 3r4 2i4al 5n 2s5ar 2t3or 35age 4ica 3en5t 1t3a4g 4m 24anic 4tio 3iv 25esta 2er4m 2h5erin 3alam5 3erm5a 2uri4 2y3le 1u3et 3m 25br 3ca 4o 3ga 4i 3san 2b2 2d5i 2g4 3ht5i 2l4t 3t5i 2n2d 33tr 35gin 3d5a 5el 2p5li 2r3er 2ss4 2t5ish 2v5a 1v4ete 25eling 2a3le 2er3b 5s 2id5en 3s5o 1w1el 3i 23ag 4n 25ha 3in 3sh 4l 3y 2d3l 34i 2el5li 2hith4 2i5ne 2s4 1x3i 25o 2ic5ol 1y5a 2s4 1zo5i 0p1c4 2f 2si 3t 2ted 3u 12ie 3l 3tu 2l2 2t3in 3ar 13eron 2rese 3oc3a 2sac 3h 2til 4se 14als 2ee 3ri 4y 2iest 3nn 3s. 4c 2ly 2o2n 2pene 3led 2tad 4n 3r 2u4m 3n 3s 15ato 2d2 2g 2ical 3fie 2oxi 2pler 5t 2riol 2sin. 2tena 4t 3ie 4si 3om 2u5tis 1a3gan 3lo 3pe 4y 3roc 5l 3ter 24pa 25dou 3lan 3tricia 3vil 2c4te 2d4r 2es4 2g4ati 2in2 2l3in 2n1e 33i 35ac 2p3u 2r3l 35on 3a5s 2s1t 34tin 3s5ive 2t4ric 3i4n 2u3p 3l5e 2w5ki 3k4 1e2du 3f 3ti 24co 3wa 25leo 3on 2arl5i 2c4tu 2d3is 2l5v 2n4at 4ic 35dr 4u 3d5er 3s5ati 2r3v 34os. 35tin 3cent5 3em5i 3t5is 2s4s3 35til 2t3en 4r 35all 1h1is 22an 3l 23et 3ou 25al. 3esi 3oriz 2a5ged 3nt5i 2e4 2i4n 35th 2os3p 2u5i 1i3co 3lot 24cr 3pe 25eti 2ct4 2g3n 2ll5in 2m2 2n4e 35et 2p4a 2r4t 35ac 2s2s 34tr 35til 3s5a 1la5no 4t4o 3nt5er 3s5tici 2u2m 3m4be 4b5er 1nos4 1o1te 23ca 24ly1 3pa 25lemic 3ple 2is5i 2ly3s 2m4e 3an5 2n4ac 4ce 4i4e 35ta 2r3ea 4p 35tie 3i4f 2s1s2 2ult5e 3nd5er 3t5er 1par3 4at5 2et3 2h4 2i4c 2ress5o 3ob5a 1ra5d 3c1 3r4 2e1d 35mat 4scin 3b3 3f5ere 3l5ate 3n3 3s3a 2i4es 4os 3ng5er 6i 3s5in 3v2 2o1l 33bo 4r2 4th 34ch 3n4a 3ph5e 4yl5 3s4i 45tr 1sal5t 2o3m 2ul3i 1t3ab 24ic 4ne 25arc 3enn 1u3pi 3tat 4r 24lar 25be 3er 3lar. 4is 2b1 2c4 3h4 2di4c 2ff5er 2m4o 2n2t 33i 34a 35gi 2r3c 35b 2sh4ie 1y3e 25t 2r3e 0qu4 2a5tio 0r1b 2c2 2f 2g2 2j 2la 3e 3o 2mu 2nis 2q 2t4ic 4o 3ed 3u 2v2 2w 12abo 3cu 3d 3se 2ba 3e 3in 3os 2ces 3l 2dar 2e 2ge 2i4v 3sp 2k 2mal 3ic 2n2 2od 3p 2p5ou 3h 2sal 4n 3e 2tin 4z 2ud 2ve 2z 13bel 2cheo 4it 2dens 2emp 3sq 2geo 4r 2ket 4y 3ier 2l4ic 3ine 2mac 3oc 2nac 3el 4ss 4t 4y 3ic 3oc 2pent 3hol 3u 2ri 3yi 4m 2sea 4c 4t 3ha 4i 3io 3u 2tar 3el4 3ina 4ti 2ven 4st 4t 4y 14andi 3s5te 4k 2bag 3es 3um 2cele 3her 4in 3le 2d1an4 3es 3ie 3ol 2e1c2r 3a. 3ndi 4i 2gag 3ene 2icl 3le 3mb 3net 4o 2lit 2m3ati 3anc 5o 4ri 5y 3ing. 4te. 2oled 3pr 3sa 3ut 3w 2reo4 2sag 4r 3hie 3il 4t 3us 2tare 3edl 3hene 3icl 3us 2ube 3f 3me 4i 2vanc 15amn 2bine 2clo 2dam 3e4l 3ig 2eau 3brate 3m. 2gee 2hel4 2it5r 2kas 3ell 3iest 4n. 5s 2lins 2m2id 3a5tol 4d 3ig 2nad 3ia 3og 3ut 2onme 3pte 2ru 2salis 6z 3i2a 4e 2tend 4rer 4t 4u 3iet 4la 5l 1a3ba 4ol 3gr 3ly 3mu 3nia 4oi 3so 3zie 24de 3tos 25culo 3ist 3nee 3tap 5t 4oc 4ui 2c4a 35ula 2d4ine 2g5ou 2n2t 34du 4gen 35dish 4ted 3t5in 5o 2p5to 3ol5 2r3ef 35ia. 3e2 2s2 33c 3s5a 5in 2t3if 4ur 34in. 35eu 4um 3h4e 2v3it 35ai 4eli 2wn4 1b1an 22i 23ali 3ent 2ar3 2e5c 3l5o 2ic4 45u 3t1 2u5t4 1c5ti 2a4s 3nt5 2en5er 5tena 2h3al 4is 34ier 35ard 5te 3a3i 2i5nog 3l4 3s2 3z4i 2olo4 2rit5 5i4 2t4 1d1is2 22in 23ing 3li 24an. 25ess 3ian 3ler 3ous 2i3o 1e1de 4r 3in 3la 4e 3pe 3q 3t2o 3v 22fe 23af 4g 4ni 3cal 4e 4ha 4u 3dis 3fin 3gre 5o 3if 4s 3lia 3oc 4li 3pin 4le 3r2u 3scr 4el 5m 5r 4pe 3ten 4ra 5e 4u 3un 24dol 3per 4re 3t4er3 25alt 4mb 4nt 4sc 3gali 4ra 3lig 3num 3ola 3ph 3rea 3sit 4tal 5u 3term 4on 4ri 2a4 3ct5iv 3s3o 2b5uc 2c4ce 4t3r 3ed5en 3i5si 2e3m 3d5i 2g3ri 4ul 2i4 3t3 44i 2l3ic 4li 3i4q 2m5ac 5to 4ul 3an4d 2n4es 4it 4ter 35at 3a4 3e2 3ic5 2p5id 2r4a 3e4 2s5ist 3t5er 2ur4 2v3el 3i4t 1f4l 2u4m 1g5li 2al4 2u5f 1h2 2e5ol 2os4 1i2es 3ma 23am 3bo 3col 3er 3o 3ton 24cra 3op 25ap 3cli 4or 3el 3gam 3l4a 3or 3p2a 4ie 3r 3vall 2ca5tu 3h5om 3k4en 2d4al 4e 2f5tie 3t5er 2g5ant 2ll5er. 5ings 2m3at 35an4 3a4g 3en4 2n4e 4s 4t5er 3g5ie 3k5er 3s5i 2o4g 2p5lica 2s4c 4is 4pa 5e 35ter 2v3en 4il 34al 35eli 1k1er 25ati 3eni 2s4me 1lat3 1m3ing 24as 3ica 4e 2a5ce 4toc 2e2a 2il5 3n4e 2ol4 2u3li 1n3ab 4te 3in 4st 4z 24ine 25ar 4tin 3edl 4st 3ib 3n 2i5v 2t4 2uc4 1o1fe 3no 3te 23cu 3do 3gn 3ic 3la 4y 3mit 4u 3pel 3tat 4u 24be 3ter 25br 3mel 3nate 3sol 4tat 2b3le 2dy4n 2id3 2l5ite 2m4p 3ant4 3olec5 2n4ac 4do 4ton 35ch 3g5i 2o4 2p4ine 2r5d 2s4ti 35tit 3i4a 2u5sel 3l3 3nd5er 2w3er 1p3at 3ing 25er. 3is 2ass5in 2e2 2h5e 2ol3a 2re4 4t5er 1ra4h 3n5gi 3p4 2e2l 2he3 2i4fy. 4os 3c4 4u4 3n5ge 2o4t 3b3 3g5 2y5 1s3er. 5s 3ib 4ng 4v 25li 2el4 4l5 2tor4 3rat4 2wear4 1t2 23ab 4ge 3c 3eni 3ing 4v 3li 25ily 3let 3rid 3si 2a4g 2h2i 33ri 35ing. 2i5tu 3l5le 2o5l 2wis4 1u2l 3p 23a 3in 3pu 3tal 4i 24ce 3more 25net 2b3r 2e4l 2is5i 2n2d4 4e 34cl 4g 4t 3cu4 5l5 2p5lic 2r4i 2s4p 4t5u 35tic 3t5at 5ee 1v5er. 5s. 2el4i 3n4e 2i4t 1y2t 24go 25er 2m4b 2p5a 2th4i 0s1ca 3e 2is2 3t 2j 2lat 2n2 2pl 2r 2sa 3el 3ic 4f 3o 3u 2th 3u 12a1t 2co 2es 2h 2ine 2k2 2le 2na 2o2p 3l 3na 2pid 4n 3o 2tou 2y 13abl 3ct 3p 2hon 2icat 2ket 3ier 2let 3it 2man 3en 2ory 2pha 2s2it 3ent 3ia 2tas. 3ero 3i3a 4cu 14al4t 3n4e 2bei 2ced 3oi 2eam 2id 2one 2ply 3y 2sine 3n 3ore 2tale 3eb 4c 4dl 5n 4rn. 3ha 4u 3ily 3oe 4se 3ray 3ud 3y 2u2m 3rg 15ativ 4ory 2esta 2kar 3ey 3iest 2lea 4y 3uc 2oriz 2pero 3ier 2sam2 3eng 4ri 4u 2tiz 3orat 1a2l 3te 23lie 4u 3vou 24g 3m 25lac 3min 2c4q 4te 2d5i 4o 2in4t 2m5o 3p4 2n3a 34ded 35gar 4if 3t5ri 2p3r 2r5s 2s3s 3sem4 2t1u 2u5ci 3r5 2vi2 1be4s 2y3 1c2 2a2p 35len 3r4c 3v3 2h2 2id5 2of4 1e2a 3co 3p 23lec 24da 25rene 3sh 2a3w 3s4 2c4a 35an 3on4 2d4it 2i3g 2len5 2m2i 34o 3i5d 2n5g 4sati 5ori 3t5ee 2o5log 2p3a 4ti 34si 2r4an 4to 2v3en 2wo4 2xo2 1fact5o 2i4 2or5e 2ran5 1h1er 23io 24abi 25et 3iness 2il5li 2ys4 1i3nus 24all 3cu 3de 3ers 3g 3pr 3te 25cul 3nol 3o5s 2ast5 2d3en 35eri 3e5l 2f4 35f 2m4ply 2n3i 35et 2st3a 5o 2t5om 1k5ily 4nes 2e2 2y3l 1lang5i 3v5eri 2o3c 3v5 1mas4 2i3g 2o4d 2u5tatio 1o3lic 3mo 3vi 25lan 3mete 3th 2d3o 3y4 2l3a 34er 3v5er 2ma5to 2n5at 4or 2r3o 34it 2s4 2v5e 1p3ing 25id. 2ast4 2ens5a 3rs5a 2h2 2i5ni 3c5ul 3l4l 3tal5 2le2 2on5gi 2ru5d 1re2 34s 3g5 3p5u 1s1in 23er. 5s 3m 3w 24in. 4s. 4vi 25li 3po 2ent5er 3v3 2ol3u 4u4b 3r5ial 1t2 23c 3ing 3ler 4i 25est 2a3bi 3b2 3nt5iv 2e2 35ar 5t 3r4ia 2il5ler 2on4ie 4e3 3r5ian 2re4 4p3 3u5d 2u4m 3r4e 1u3et 3pin 24b1 25an 3ing 3pe 3su 3z 2bt2 2ct4 2d4a 2f3f 2g3 2i5c 2m3i 2n4a 2pra3 2r3c 4pl 34as 1vers5a 3s4 4t5i 1w2 2ell5i 1y1c 24bi 3ce 4hr 3d 25pho 2n5e 2r5i 0t1ca 2ic 3n 2la 3i 2or 2w 12abo 3lo4 2ici 2rie 4t 3ot 2sc 2ty 2wi 13asm 2ego 3sq 4s. 2g 2ic. 3d. 3ris 3tis 3ve 2ous 2p 2tab 3ed 3i 3ler 4i 3os 2wa4 3it 3o 14a3ce 3is 3lia 5n 3ne 3teu 4o. 3x 2ed 3rag 5to 4in 2her 2icity 3da 3ll 4t 3nt 3str 2nere 2rod 3uc 2sil 2tere 3upe 2uran 15ade 3niz 3wa 2enm 3sses 2herd 3ill 2ids 2ricl 3oto 2tan 4s 3erer 4st 3oi 4r 2zia 4e 1a3bol 3chy 3ly 3sta 24bou 3cid 3pa 25blem 3chom 3dor 3gog 3lep 2d2r 34i 2e5n 2f4 2ge5o 2l2c 34l3a 35ent 2m5ari 3orph5 2n5at 4ie 3d5er 3t5an 2r3n 35ia. 3k5i 2s3i 34t 3t5i4c 2t3ut 34ou 4r 2u3to 2wn4 1cas4 2h5ett 4u 1e2g 3l 3o 23cr 3pe 3reo 25cha 3d2a 3mon 3nog 2g1r 33u 2i4 2l5iz 2m3a 2n4ag 3t4a 2o5l 2p5i 2r3eb 4ia 5t 35ec 4id 5f 5orit 4k 4no 3a4c 2s4t 35tu 3i4 3t3a 45er 5in 5or 2t1r 3i4 3r5o 2w3ar 1h3ern 5y 3oli 24is. 3mi 25al. 3eas 4rc 3lo 2a4 3l3m 2eo3l 2ys4 1i3ab 3col 3die 3fe 3oc 3pli 3tra 24ka 3let 3q 25omo 3plex 3qua 3t4an 2c1u 35as 3i5ar 2gi5o 2l4l5ag 2m1a 2n3et 4ue 34te 35ted 3g5ing 3t5er 2ol3a 2s2t 34c 3h5i 2t5il 3h4e 2v3is 35all 1lant4 2in4 1met2 2o4t5 1o1b 23s4p 3tem 3war 24mog 3pos 25do 3ly 3pia 3rad 3str 3talis 7z 2as4 2d4i 3e5c 2l4l 3u5 2m3ac 34b 35os 3a4n 4t5ol 2n3s 34e 35ea 2p4e 2r4q 35er 4oi 4p 3i4as 2s4t 2t5u 2u4f 1r2 2a4co 35q 4ven 6rs 3rch4 3v5est 2e4mo 35pr 3n4 4d5i 3s4s 2i3li 4me 35fli 3fu5ga 2o1v 33sp 34pha 35f 2u3i 2ys4 1s2i 24h 2tay4 1t5s 2a4 2i3tu 3tu5di 5d4 1u1a 3i 24al5li 3bin 3is 3ne 25bu 3den 3en 3rac 2ari4 2d5ie 2n4a 35it 2p5let 5ic 2r4d 4n 3b3a 3f5i 1wi5li 2on4 1y4a 3let 25mi 2l5i 0u1al 2b2i 2c2a 2la 3en4 3o 3u 2ma 3i 3u 2nic 2ou 2pat 3e 3h 12ag 2do 2ic 3z 2m5if 2pr 13fl 2line 2n2er 2os 2sad 2tane 3ie 4o 3u 14bicu 2cend 3h 3om 2der 2ed 2fo 2go 2lab 2m3ing 3ic 4ned 3ora 4s 2n3a4 2po 2r 2s1in 2t1ra 3ere 3o5s 3ul 2va 15chr 3um 2dac 3inis 4tio 3oi 4r 2lat 3ee 4nt 3iti 5y 3om 2mas 2oros 2pee 3id 3ol 2quet 2ri5cu 2teo 3ini 2vin 1a3ci 25h 3lu 3tern 2n4o 3t5is 6t 2r2d 33a 4i 34t5i 35ters 3i4n 1b3lin 3ra 25bly 3lo 2a4 1c2tr 23l 3ub 25ul 2cen5 2o5t 1d1al 23ied 24e 3g 25ep 3on 2ev4 2i3o 34cin 1e4t 2b4 2n4o 4ter 2r3a 2s4s 35tri 3t5rat 1f2 2t4 1g2ni 23ul 4ra 25lif 2a4c 1hem3 1i3al 3lib 3vo 25pr 3val5 2cent5 2d5o 2l4a 4t 3d5er 2n4s 4ta 3c5u 3t4 2s3er 34t 3ti4 2t5er 1l1v4 22fa 3i 23ca 3ing 3m 3sif 24bo 3ch 3ev 3ia 3l5ib 4at 4is 5t 3po 25ard 3ish 2et4 2p5ing 3h3i 5o 1m2bi 3p 23am 24bar. 3pa 2ar4 2en4t 2i4fy 35lia 3n4ar 2p3er 35li 4te 3t4 2u4lo 1n1 22ce 3i 3ti 23ded 4o 3in 4st 4z 3kn 3s4 3us 24ae 4s. 3dal 4ie 4us 3ie 4ne 3nag 25ab 3ket 3o 3r 3sh 2abu4 2de4t 4ter5m 3i4c 2ho5li 2i1v 33so 35p 2k5eri 2til4 2u4 1o3de 25tatio 2dent4 1p3ing 2er3 2re4 1r1a 3e2t 4r 3i 3m4 3o 3te 3u 22c 3f 3s 23ea 4rs 4tt 3fa 3sh 3the 24du 3ie. 4li 3va 25den. 6i 4ie 3ee 3ifie 4on 3lie 3o4m 4t 3ta 4es 2a2g 34ci 3s5 2b5ing 2c3a 2i4os. 3l4 2l5er 4ing 2n3al 4er 35s 2o4d 3ti4 2pen5t 3h4 2s3or 35al 4er 2th2 3i4 1s1p 3to4 4r 23ag 4l 4t 3tac 24ap 3can 3pa 3tre 25ian 3tan 4ici 3uri 2h5a 2il5 2k5er 2s4e 2t3il 34ic 35ig 2ur4e 1t2i 3o 23ing 4st 3le 24tone 25eni 3ism 3sm 2ch4e 2li4 2s2 1u4 1v2 25eri 2e2 3n3 1x2o 1y4a 25er 0v1al. 2ell 13eler 2ism 3ty 2ure 14ad 3t. 2ella 15a4so 2en5ue 3rie 2ilise 5ze 3niz 3tie 2ra4 3i 3o 2ver 3i 1a1ca 24ge 25ceo 3lie 3mo 2cu1 2g5r 3er4 2l4ise 3i2 2m4i 2nta4 2r4is 2s5el5 3t3a 2t4ina 1e1ne 23g 25line 3nia 2ct4 2l3at 4li 35ler 4opi 2n4al 4do 4tr 3t5o 2r3ei 4m4 34ne 35ea 3de5v 1i1b4 22t 23tal 4u 24atr 3ca 3l 25cari 3om 3rid 3tel 3zo 2c2 3e3r 2gn3 2l3i 35lin 2m4 2n2e 34ac 35ta 3t4 2ol3 2r3u 3e4 2t1r 32a 2v5al 4or 1o2l 23tar 25litio 3rac 2l4ubi 3v4 1r4 2ot4 0w1b4 2m 13al. 4s 2dr 2la 2to 14bon 2ed 15c 2die 2est. 2f 2hid 2ster 2te 1a1te 2g3o 2is4 2ll5er 2n5gli 3k5er 2r4f 4te 35ded 4thi 3d5er 5r 2s4t 3s4 2v4ine 1e4b 2ight5i 3r4 2l3i 34izi 4li 3iz4 2nt4 2s4 3t3 1h2 1i2 25er 2d4e 2ll5in 2m2p 2n2e 34tr 3g5er 2th5eri 1l1er 3i 24ie 1ol4 35ver 2n2t 2rd5i 2tch4 2un4 1p5in 1ra4 1s5ing 1t4 1y2 1z4 0x1a 2ec 3m 2h 2i 2o 2s2 2t2 2ur 12ag 3s 13agg 3mi 2c4 2en 3r 2ia. 3o 2p 14ach 3de 2ias 3me 3t. 4s 2ode 3s 2ted 3h 15edl 4n 3g 2ige 2om 2us 2w 1a5met 2n5d 3o4 2s5p 1cav3 2or5 1e2d 24 25cutio 2c3r 3ut5o 2n4op 2r3o 34g 1hort4a 1i4c 3p 2m3a 3et4 1o4mat 3n 2trop4 1pel4 2o5n2 3un4 1tens5o 3r3i 44m3 4n3 2i4 2ra3v 45d 3e4 1u4o 2r4b 1x4 1y3t 2s4 0y1a2 2d4 2er 2g 2h 2i 2me4 2o2 12cos 2ph 3r 13cho 2ee 3n 3st. 2gl 2in 2men 2rag 2s2c 3h 2u 2w 14chose 3oli 5l 2drou 2p1i 3eri 5o 4t 3ox 15ac 2chede 2ett 2f 2met 3ia 2pere 3u 2rig 1as4i 1b2i 1c1l 2a5m 2h5is 2lam4 2om4 1da4 2er4 2ro5s 1el5o 2s5te 1gi2 35a 2o4i 1l3os 25ou 2e2 2in5de 2lab5i 1m4pha 25in 2ot4 1n1 22e 23er 24ci 3gol 3y 25ap4 4st 2ago4 3nd5 2d4 2g4 2i4c 1o3d 24gis 2un4 4g5 1p1n 24si 25al 3ri 3syf 2er3 2h3i 34e 2o1 2t3a 1r3at 3i4t 4c 4s 24r 3s 25olo 3u 1s1ic 3t 23in 24so 3to 25ag 4t 2i4o 2o5 1v4 1z5er 2y4 0z1a1 2i 12ie 13et4 2ing 2ler 3i 2zar 3ie 14as 2is 15eng 2s 2zas 3ot 1a2i 24bi 3te 1d4 1e4d 2b4 2n4a 2r5a 1i5m 2b5 2n4c3i 3g5i 1o3an 3ol 4n 25op 4ti 3p 2t2 1z2 2o3";

const exceptions = "uni-ver-sity uni-ver-sit-ies how-ever ma-nu-script ma-nu-scripts re-ci-pro-city through-out some-thing";

const hyphenateEnGB = createHyphenator({
  packed,
  exceptions,
  leftmin: 2,
  rightmin: 3,
});

const BUNDLED = new Set([
  "ca", "da", "de", "el", "es", "fi", "fr", "hr", "hu", "it",
  "nb", "nl", "nn", "pl", "pt", "ru", "sk", "sl", "sv", "tr", "uk",
]);

function moduleFor(lang) {
  const norm = lang.toLowerCase().replace(/_/g, "-");
  if (norm === "") return "en-us";
  if (norm === "en-gb") return "en-gb";
  if (norm === "en" || norm.startsWith("en-")) return "en-us";
  const primary = norm.split("-")[0];
  if (primary === "no") return "nb";
  return BUNDLED.has(primary) ? primary : null;
}

function hyphenationFor(id) {
  if (id === null) return {};
  if (id === "en-gb") return { hyphenate: hyphenateEnGB };
  return { load: () => loadPatterns(id) };
}

async function tryImport(specifier) {
  try {
    const m = (await import(specifier));
    return Object.values(m)[0];
  } catch {
    return undefined;
  }
}

async function loadPatterns(id) {
  const base = import.meta.url.replace(/[?#].*$/, "");
  if (!/\.[cm]?js$/.test(base)) {
    return tryImport(base + "/dist/hyphenate/" + id + ".js");
  }
  return tryImport("./hyphenate/" + id + ".js");
}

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

const PROPERTY_SYNTAX = {
  "--justif-hanging-punctuation":
    "auto | line-end-only | first-line-and-line-ends | all-line-edges | none |" +
    " true | false",
  "--justif-hanging-characters-start": "*",
  "--justif-hanging-characters-end": "*",
  "--justif-protrusion": "auto | none | true | false",
  "--justif-expansion": "auto | none | <percentage> | <number> | true | false",
  "--justif-expansion-method": "auto | font | scale",
  "--justif-tracking": "auto | none | <percentage> | <number> | true | false",
  "--justif-last-line-min-width":
    "auto | none | <percentage> | <number> | true | false",
  "--justif-last-line-fit": "auto | <percentage> | <number> | true",
  "--justif-space-stretch": "auto | <percentage> | <number> | true",
  "--justif-space-shrink": "auto | <percentage> | <number> | true",
  "--justif-rivers": "auto | none | true | false",
};

const NUMERIC = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/;

function canonicalKeyword(raw) {
  if (raw === "true") return "auto";
  if (raw === "false") return "none";
  return raw;
}

function serialize(value) {
  return value.toFixed(6);
}

function parseFraction(raw) {
  const match = NUMERIC.exec(raw);
  if (match === null) return undefined;
  const value = Number(match[1]) / (match[2] === "%" ? 100 : 1);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return value;
}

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
      i += 1;
      out += body[i] ?? "";
      continue;
    }
    const code = Number.parseInt(hex[0], 16);
    out +=
      code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff
        ? "�"
        : String.fromCodePoint(code);
    i += hex[0].length;
    const after = body[i + 1];
    if (after === " " || after === "\t" || after === "\n" || after === "\f") i += 1;
    else if (after === "\r") i += body[i + 2] === "\n" ? 2 : 1;
  }
  return out;
}

function canonicalSet(chars) {
  return [...new Set(chars)].sort().join("");
}

function parseOne(property, raw) {
  if (raw === "none") {
    switch (property) {
      case "--justif-hanging-punctuation":
        return { options: { hangingPunctuation: "none" }, keyPart: "none" };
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
      default:
        return "invalid";
    }
  }

  if (property === "--justif-hanging-punctuation") {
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
    return {
      options: { hangingPunctuation: { characters: { [side]: chars } } },
      keyPart: canonicalSet(chars),
    };
  }
  if (property === "--justif-protrusion") return "invalid";
  if (property === "--justif-rivers") return "invalid";
  if (property === "--justif-expansion-method") {
    if (raw === layoutDefaults.expansion.method) return "default";
    if (raw === "scale") return { options: { expansion: { method: raw } }, keyPart: raw };
    return "invalid";
  }

  const fraction = parseFraction(raw);
  if (fraction === undefined) return "invalid";

  switch (property) {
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

function clampedEquals(a, b) {
  return serialize(a) === serialize(b);
}

function mergeHanging(into, add) {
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

function parseCssOptions(read) {
  const options = {};
  const invalid = [];
  const keyParts = [];
  for (const property of CSS_PROPERTIES) {
    const raw = read(property).trim();
    const value = canonicalKeyword(raw);
    if (value === "" || value === "auto") continue;
    const parsed = parseOne(property, value);
    if (parsed === "invalid") {
      invalid.push({ property, value: raw });
      continue;
    }
    if (parsed === "default") continue;
    if (parsed.options.spacing !== undefined) {
      options.spacing = { ...options.spacing, ...parsed.options.spacing };
    } else if (parsed.options.hangingPunctuation !== undefined) {
      options.hangingPunctuation = mergeHanging(
        options.hangingPunctuation,
        parsed.options.hangingPunctuation,
      );
    } else if (parsed.options.expansion !== undefined && options.expansion !== undefined) {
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

const WATCHED_PROPERTIES = new Set(CSS_PROPERTIES);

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

const SCAN_PROPERTY_ALIASES = new Set(["text-wrap-mode", "-webkit-hyphens"]);

function isScanProperty(property) {
  if (SCAN_PROPERTY_ALIASES.has(property)) return true;
  return SCAN_PROPERTIES.some((watched) => property.startsWith(watched));
}

const ECHO_PROPERTIES = new Set(["hyphens", "-webkit-hyphens", "text-indent"]);
const ECHO_WINDOW_MS = 34;

const WATCH_ATTRIBUTE = "data-justif-watch";

function liveUpdatesSupported() {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.registerProperty === "function" &&
    CSS.supports("transition-behavior", "allow-discrete")
  );
}

function adopt(root, cssText) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return;
  } catch {
  }
  const style = document.createElement("style");
  style.textContent = cssText;
  (root instanceof Document ? root.head : root).append(style);
}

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

const watcherRule =
  `:where([${WATCH_ATTRIBUTE}]){transition-property:${[
    ...CSS_PROPERTIES,
    ...SCAN_PROPERTIES,
  ].join(",")};transition-duration:1ms;transition-behavior:allow-discrete}`;

function watcherViable(style) {
  if (style.transitionProperty.includes("--justif-")) return true;
  return style.transitionProperty === "all" && parseFloat(style.transitionDuration) === 0;
}

function createWatcher(host) {
  if (!liveUpdatesSupported()) return null;
  registerProperties();

  const watchedRoots = new WeakSet();
  let frame = 0;

  const scheduleReconcile = () => {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = 0;
        host.reconcile();
      });
    });
  };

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
    adopt(root, watcherRule);
    root.addEventListener("transitionstart", (event) => {
      if (WATCHED_PROPERTIES.has(event.propertyName)) scheduleReconcile();
    });
    for (const type of ["transitionend", "transitioncancel"]) {
      root.addEventListener(type, (event) => {
        const property = event.propertyName;
        if (!isScanProperty(property)) return;
        if (ECHO_PROPERTIES.has(property) && event.timeStamp < echoUntil) return;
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

const DEFAULT_SELECTOR = "p, li, dd, blockquote, figcaption";

const KNOWN_PROPERTIES = new Set(CSS_PROPERTIES);

function reportUnknownProperties(style, el) {
  try {
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i);
      if (!name.startsWith("--justif-") || KNOWN_PROPERTIES.has(name)) continue;
      console.info("justif: unrecognized property", name, "on", el);
    }
  } catch {
  }
}

const controllers = [];
let resolveBooted;
const booted = new Promise((resolve) => {
  resolveBooted = resolve;
});
let reconfigureImpl = null;

function boot() {
  const selector =
    document
      .querySelector("script[data-justif-selector]")
      ?.getAttribute("data-justif-selector") ?? DEFAULT_SELECTOR;
  const debug = document.querySelector("script[data-justif-debug]") !== null;
  const onSkip = debug
    ? (p, reason) => console.info("justif: skipped", p, "—", reason)
    : undefined;

  const warned = new Set();
  const released = new WeakSet();

  let entries = [];

  const watcher = createWatcher({
    reconcile: () => reconcile(),
    rescan: (targets) => {
      for (const entry of entries) entry.controller?.rescan(targets);
    },
    debug,
  });

  const collectGroups = () => {
    const groups = new Map();

    const adopted = new Set();
    for (const entry of entries) {
      for (const el of entry.els) adopted.add(el);
    }
    for (const el of document.querySelectorAll(selector)) {
      if (released.has(el)) continue;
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

  const syncControllers = () => {
    controllers.length = 0;
    for (const entry of entries) {
      if (entry.controller !== null) controllers.push(entry.controller);
    }
  };

  const startGroup = (group, allowInterim) => {
    const { id, options, els } = group;
    const { hyphenate, load } = hyphenationFor(id);
    if (load === undefined) {
      const controller = justify(els, { ...options, hyphenate, onSkip });
      return { entry: { ...group, controller }, settled: Promise.resolve() };
    }
    const unpainted = allowInterim && performance.getEntriesByType("paint").length === 0;
    const interim = unpainted ? justify(els, { ...options, onSkip }) : null;
    const entry = { ...group, controller: interim };
    const settled = load().then((loaded) => {
      if (interim !== null && interim.managed.length === 0) return;
      if (!entries.includes(entry)) return;
      if (loaded === undefined && interim !== null) return;
      interim?.destroy();
      entry.controller = justify(els, { ...entry.options, hyphenate: loaded, onSkip });
      syncControllers();
    });
    return { entry, settled };
  };

  const reconcile = () => {
    const target = collectGroups();
    const unmatched = new Map(target.map((group) => [group.key, group]));
    const kept = [];
    const orphaned = [];
    for (const entry of entries) {
      const wanted = unmatched.get(entry.key);
      if (wanted !== undefined && sameElements(entry.els, wanted.els)) {
        unmatched.delete(entry.key);
        kept.push(entry);
      } else {
        orphaned.push(entry);
      }
    }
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
    for (const entry of orphaned) entry.controller?.destroy();
    entries = [...kept, ...reused];
    for (const group of unmatched.values()) entries.push(startGroup(group, false).entry);
    syncControllers();
    for (const entry of entries) entry.controller?.rescan();
  };

  const settled = [];
  for (const group of collectGroups()) {
    const started = startGroup(group, true);
    entries.push(started.entry);
    settled.push(started.settled);
  }
  syncControllers();

  void Promise.allSettled(settled)
    .then(() => Promise.allSettled(controllers.map((c) => c.ready)))
    .then(resolveBooted);
  reconfigureImpl = () => {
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

function sameElements(a, b) {
  return a.length === b.length && a.every((el, i) => el === b[i]);
}

window.justif = {
  justify,
  unjustify,
  controllers,
  booted,
  reconfigure: () => reconfigureImpl?.() ?? Promise.resolve(),
};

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

export { createHyphenator, justify, unjustify };
