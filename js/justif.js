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
  riverMinWidth: 420,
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
    if (prev !== undefined && (entry.scaleEl !== undefined || prev.scaleEl !== undefined)) {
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
          const objectSpare = entries.some((entry) => entry.seg?.atomic !== undefined)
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
  if (W < opts.riverMinWidth) return null;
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

function hasObjectJunction(segments, first) {
  for (let i = first; i < segments.length; i++) {
    if (segments[i].atomic !== undefined) return true;
  }
  return false;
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
      if (!raggedEnding && hasObjectJunction(segments, lineFirstSegment)) {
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
  "0.ach4 2d4der 2f1t 2l3t 2m5at 2n3te 35c 3g4 3i5m 3t4 4i5s 2r4tie 5y 35s 2s1p 4s 33c 3ter5 2tom5 2u1d 2v4i 2wn4 1ba4g 35na 3s4e 2e3sm 35ra 4sto 3r4 2ri2 2ut4ti 1ca4t 3m4pe 3n5c 3pa5b 3r5ol 2e4la 2h4 3ill5i 2i2 3t5r 2o3e 34r 3r5ner 1de3o 4ra 5i 34moi 3s4c 2ictio5 2o4t 2u4c 3mb5 1earth5 3s3i 2b4 2er4 2g2 2l3em 35d 2n3g 4s 3am3 2q5ui5t 2r4ri 2s3 2u3 2ye5 1fes3 2or5mer 1ga2 2e2 35og 3n3t4 2i4b 35a 2o4r 1han5k 4d5i 2e2 3ro5i 3s3 3t3 2i3b 4er 2on3o 45ey 3v5 1id4l 3ol3 2m3m 35pin 2n1 32k 33ci 4s 3e2 2r5r 2s4i 1ju3r 1la4cy 4m 3t5er 4h5 2e2 3g5e 3n4 3p5 3v1 2i2n 33o 34g 4t 3g5a 1mag5a5 3l5o 3n5a 3r5ti 2e2 35ter 3r3c 2is1 4t5i 2o3ro 3n3e 2u5ta 3ta5b 1ni4c 1od2 3d5 2f5te 2r1d 33c 4t 35ato 2s3 34tl 2th3 2ut3 1pe5te 5it 3d5al 2i2t 34e 3o5n 2re3m 1ra4c 3n4t 3tio5na 2e5mit 4stat 3e2 3s2 2i4g 3t5u 2o4q 3s5t 3w5d 2u4d 1sci3e 2e2n 35rie 3lf5 4l5 2h2 2i2 3ng4 2t4 3a5bl 2y2 1ta4 2e4 3n5an 2h2 2i2 3l4 3m5o5 3n5k 4g4 2o4p 3n4a 3p5i 3u5s 2rib5ut 1un1a 4e 33ce 4u 35k 4o 3der5 2p3 2re3 2s5a 1ve5ra 3n4de 1wil5i 1ye4 01bat 2el 2il 1c4l4 2a 2en 2i 2o 2us 2y 1d2a 24i3a 2en 2i1v 3na 3o 2o 2r 2u 1eff 2xp 1fa 2i 2o 2y 1ga 2en 3o 2i4a 2le 2o 2r 2y 1head 2ous 1je 1k2no 2ee 1l4ine 2ent 2ut 2y 1ma 2en 2o 2u 1na 2en 3s 2ou 1o1gis 2gy 1p2l2 24or 2a 2hy 2os 1room 1sio 3s 3v 2o 2u 1ta 2ee 3nt 3o 3ri 2ia 3m 3o 3v 3z 2o 2ra 2u 2y 1va 1wo2 1zo 02a2r 2di 2le 2ng 1b1b 23if 25s2 2f 2t 1c1it 3t 25ah 2e. 3n4e 2h 2im 3n 2og 1d1ed 3s2 23a4b 3lo 25of 2ag 2e. 2ly 1e1b 22da 2rb 3e. 3o 2ss 3tr 1f3ic. 3s 2ed 2in 2t 1g5y3n 2am 2e. 3d 2ue 1h1n 1i1a 3no 2ci 2d 2e4 2g 2lit 2n. 34th 3e 3i 3n 3s 3t. 2o 2p 2s. 31c 2te 3h 3io 2v 1l1b 3n2 3s2 3w 23h 2d 2f 2m 2out 2p 2ys4 1mab 3h 2ed 3s 2h 1n1a2b 3s2 2e. 3d 3s. 4t 1ogyn 2k 2nd 2ph 1p1s2 3t 22ed 23k2 3n 1que. 1r2ed 2ab 2e. 1s1ab 3in 3m 23g 25peo 2h. 2pa 3er 2s 2t. 1t1b 3ed 3f 3in 3n2 23up. 2ab 3w 2h. 3s 2i2b 3g 2l 2of 2rim 2yl 1ui2 2s 1v1a4b 2il 1wac 1z1i 2e 03agog 2lyz 2naly 2way 1bet 2i3tio 3e 3t5ua 2od 3o 2utio 1c4ut 2ei 3ll 3nc 4t 3p 3ssi 2hemi 3it 3o2 2ia 3li 3nat 2ultu 3n 1dat 2emic 2ict 3d 3ne. 2le. 4d 4s. 2o. 3s 3x 1efit 1fu 1g4in. 3o4g 2ali 2ir 3z 2lo 2o. 2uard 3n 3s 1hear 2ol4e 3od 1isf 1ka. 1l4eri 2and 2enc 3rg 3ss 3y 2idi 3gh 3k 2o. 3gic 4u 1ment 3sti 2ilia 3nd 2ous 2um 1n4ia 2aut 2eo 3tic 2itio 2oe 3mic 3un 2u3it 34n 1ogniz 2ncil 2pera 2rrh 1pare 3y 2e4a 3de 4i 2hiz 3ob 4ne 2i1o 3ec 2lan 2ress 1quer 4t 1raphy 2imo 1s4cie 3on. 2anc 2ect 2hip 2ide. 3tio 2om 2pher 2tore 2yl 1ta. 2el. 3nan 4c 4d 3u 3x 2het 2ien 3ne. 4i 3se 2le. 4d 4s. 2um 3re 3s 1ufa 1vat 2erse 2iv 2ok 3lv 1wise 1yar4 2sis 04a2ci 2b. 3r 2du 2g4l 3eu 2ldi 3lic 3m 3ys 2ma 2nd 3to 2o 2phi 2s. 2th 3i. 1b1d 3m 3ora 23h 3n 25w 2e. 32d 35m 3s4 2p 2rit 2uta 1c3reta 3s2 25utiv 2ag4 3lo 3sy 3tiv 2ed. 4en 3ni 3sa 2h. 31in 33ab 3ed 2ier 3i 3pe 4ic 3sta 5i 2lar 3ic 2orb 2utr 1d1f 3n4 25la 4u 3out 2af 3ry 3tiv 4o 2ee. 3y 2less 2rai 3ow 3y 2uct. 5s 3p 1ed3d 3i 3o 2gal 2lla 2n3z 3n 3o 3thes 2rand 4ti. 3ene 3it 3nit 3tl 3u 2s2to 3h 2tn 2u 1f1f 23ical 25b 3p 2a4ma 3g 3to 2d 2e. 3ca 2h 2icate 4s 3ly 2m 2n 2ug 3ta 1g1g2 23o3na 2ano 3tiv 3z 2ely 3no 4y 3to 2rada 4phy 4y 3ess. 3it 2u4t 1h1l4 3m 3s2 25p 2k 2r4 1i1cr 22tic 25i4 3w 2an4t 4c 2cam 4r 3eo 3h 2f. 3ic. 3t 2gi 2k 2ln 2met 3it 2nav 3d 3ga 4e 4i 4o 4u 3k 3l 3y 2o. 2r 2s1s 34k 3e 3ms 3tral 2ta. 45m 3ia 4s 3on 3t 3z. 2y 2zar 1jestie 5y 1k1s2 2ley 3y 1l1c2 3g4 3r 24i4l 4q 2ateli 4iv 3v 2en. 3ye 2ics 4t. 2j 2of 3v 2t 2up 2ya 3b 1m1b 3f 3l 3n 3p 3s2 23r 25c 2ald 3p 3tiza 2e. 3d. 3ne 2ith 2k 2ocr 3k 3ra. 2t 2up 2w 1n1b4 3h4 3l 3n2 23o2d 2ac. 3lt 3re 2ene 3sp 4w 2k2 2og 3p 3sc 2z 1o5ria 2a 2perag 2scopi 2th 1p1b 3m 3p 2e. 2f 2g 2h. 3s 2lig 1raril 2h. 3al 2ici 2s2 1s1er. 23f 24ed 25b 3d 2cei 3opy 2e. 3me 3nc 4td 5l 3rvo 2hw 2igna 3ly 2ke 2ov 2pio 3ot 2t3w 3ry 2v 2wo 2yc 1t1d 3g 3m 3p 3s2 3wa 23t2 2aci 3f4 3lk 3rc 4e 3tic 2c 2e. 3at 3nes 3s. 4s 3y 2hea 3il 3l 3oo 2ick 3mp 2odo 3no 4y 3ut 2rics 3ony 2ue 3f4 2v 2wo 2ya 2z 1u1t2i 2ab 2k 2l3m 3s 3tu 2ra. 2te. 4l 4n 1v3iden 2e. 3d 3s. 2i4na 3ng 3ti 4y 2otee 2v4 1wt 1y3h 1z1z2 2b 2m 05a5lyst 3si4t 2lyt 2nniz 1ba. 2lesp 2or. 4e 4i 3s4 2ust 2y. 1cel. 2hanic 3ine. 5i 4o 2ific. 3no 3z 2lare 2olo 2rat. 5ic 3ed 3iti 2uli 1da. 3v4 3y 2em. 3rm 2i. 33en 3ni 3si 2oe 2ren 3upli 2yn 1efici 2gy 2lec 2mniz 2niz 2rick 3niz 3wau 2yc 3e. 1far 2ect 3rr 2icia 5e 3na 2on 1g4ins 2al. 2esi 2i. 3cia 3es. 3o 3v 2las 2oe 3o 3s. 2raph. 6ic 2ui5t 1hand. 3z 1i5r2iz 3tick 2cap 3ra 2e5ga 2nitio 2ron. 2zont 1ja 2udg 1k2ic 2i. 1leg. 4g 3ne. 3sq 4s. 2icio 3gate 3tica 2ong 3pe. 3s. 4ophiz 7y 2umi 4nia 1magn 3nia 3te 2edia 3tric 2i. 2ocratiz 2ult 1neck 3ge 2ine. 3s. 2ologis 3p5o5li 1ocrit 2mmend 1pagan 3thic 2hie 4sti 3oni 3u 2idi 2o4g 3d. 3int 3un 2reci 3i4e 2us 3te 1reav 2icid 3gi 3man 3na. 3ph 2ole. 3ot 2ynge 1sa3tio 3ck 3i 3w 2cin4d 2e5um 3i 3lf 4v 3v 3x 2hev 2ides 4i 3ne. 3on 3u 3z 2mith 2olv 3phic 2pai 2tand 4t. 3ick 4r 3ock 4ne 3ratu 1taboliz 2ect 3ls 3r3d 4nit 2hink 3odic 2idi 3gu 3q 3stica 2our 2ria 4cia 2u3i 3ri 1u5tiz 2lche 1va. 2ere. 2ian 3de. 5d 5s 4i 3lit 2o. 3lt 1ynx 1zl 0a1j 2tr 2vor 12d 2f 2go 2mo 2n 2pl 2ta 3om 3u 3y 2va 13cie 4o 2dia 4o 4t 3uc 2ha 3e 3o 2ic. 2nar 4ti 3en 4u 3ies 4p 4u 2pher 3itu 3u 2ree 3iet 3oo 2sib 4c 14car 2gab 3y 2i4n 2lar 3enti 3y. 2m5ato 3atis 2n1ic 2pilla 2soc 2tog 4p 4s 15bal 4n 2ceou 3het 2diu 2guer 2ia 2le5o 3og. 2mon 2nee 3imi 4ne 3ur 2rade 4mete 4tio 4u 3ess 3oni 2sia. 2terna 3hen 3ia 2van 1b3ul 25erd 3it5ab 3lat 3o5liz 3rog 2e2 2i5a 1c1er 3in 23ul 24um 25ard 5o 3rob 2t5if 1d3ica 3ow 24din 3le 3su 25er. 3ran 3um 2i4er 1e4r 2ri4e 1ff4 1g1i 3n 23oni 25ell 3ul 2a4n 2e4o 1h4l 1i2 25ly 2n5in 4o 2t5en 1k1en 1l1i 23ad 3end 24ia. 25ab 3lev 2i4e 1m1in 23ag 3ic 25ab 4sc 3era 3if 4ly 2a5ra 2i4no 2or5i 2p5en 1n1dl 3gl 22sa 4p 3tr 23age 4rc 3dis 3i3f 4o 4sh 4t 3ua 4l 24dow 3ime 3kli 3sco 4n 4t 4ur 3tie 4w 25est. 3ot 2ar4i 2de4s 2g5ie 2o4 3th5 2s3po 2tal4 1p3in 4ta 25at 3ero 3illar 3ola 2ar4 2oc5 3r5i 3s3t 2s5es 1que5 1r1i 22iz 3mi 3p 3sh 23act 4l 3ent 3ian 4o 3q 24at 3chan 3dr 3fi 4l 3im 3sa 25adis 4tiv 4v4 3dine 3eas 3ial 4nat 3o5d 2a3p 3n4g 3w4 2bal4 2re4 1s1tr 23ant 3ten 24ab 3l 3sh 25ph 2hi4 2k3i 2ur5a 1t1ic 23abl 4lo 3ego 4n. 4ra 4st 3if 4tu 3ul 4ra 24ho 3sk 3tag 4h 25ac 4p 3ech 4v 3i5b 3omiz 3rop 3te 3ua 4e 2e5c 3r5n 2h5em 4om 2ion5ar 1u1th 23gu 3r 24b 3l2 25sib 2gh3 2n5d 2t5en 1v1i 23ag 3era 3ig 25ern 5y 3oc 2e4no 2i4er 1w3i 24ly 2s4 1x4ic 4d 1y5al 2e4 2s4 1zi4er 2z5i 0b1j 2v 12be 2l2 13ber 2lis 2tr 14le. 3o 2to 15itz 2ota 2uto 1a4ge 3z 2d5ger 2l1a 2n3i 34e 35dag 2rbi5 3i4a 2s4si 1bi4na 1e1li 23da 4e 4i 3gi 3lo 3sp 3tw 3w 25gu 3nig 4u 3str 3tr 3yo 2ak4 3t3 2t5iz 1i2b 3t 23liz 3ogr 3tr 24d 3er 25en 3net 3ou 2n4d 3a5r4 1k4 1lath5 2en4 2un4t 1ne5g 1o4e 3to 2d3i 2l3ic 2m4bi 2n4a 35at 2r5d 2th5 2und3 1roth3 1sor4 1t4l 1u3li 3re 24ga 3n 2f4fer 2mi4 2nt4i 2s5ie 3s4e 1ys4 0c1ing 2q 12te 13c 2ter 2ume 14ina 2one 2rin 2ticu 3w 2uf 3i 15e4ta 2ing. 2laratio 2n 2tant 1a1bl 23lat 24th 25den 3per 2b3in 2ch4 2l4la 3l5in 2n3iz 34e 4ic 4ty 35d 4is 3y4 2r5om 2s5tig 3t5er 2v5al 1cha5 2i4a 2ompa5 3n4 3u3t 1e5ram 2s5si5b 4t 2t4 2w4 1h3er. 5s 24ti 25a5nis 3ene 3iness 2e2 35lo 3ap3 2i2z 1i2a5b 23ph 24la 25c 2a5r 2n3em 2on4 2t3iz 1k1 23i 1le4m 2im4 2y4 1o3inc 3pa 24gr 3pl 25ag 3zi 2e2 2i4 2l3or 35i 2m5er 2n3g 34a 35t 2p3ic 2ro3n 2s4e 2v1 3e4 2w5a 2z5e 1ras5t 2e3at 34v 2i2 35f 3s4 2o4pl 3p5o 3s4e 2u4d 1t5ang 2a4b 2im3i 2u4r 1u2ma 23pi 24mi 3tie 25ity 3py 3ria 2d5 2l4tis 2r5a4b 2ss4i 1ze4 0d1b 2d4 2h2 2if 3n 2j 2m 2p 2u1a 3ca 2v 2w 12es. 2gy 2iti 2th 2y 13eq 2ge4t 2ule 14em 3rh 2ga 2ice 3s3t 2og 3r 2sw 3y 15c 2k2 1a2m2 2ch4 2n3g 2rd5 3k5 2v5e 1e1p 3sc 3t 3v 22pu 3s5o 3to 23no 4u 3pa 3str 24bon 3cil 3mons 3nar 3su 25com 3if 3lo 3mil 2af5 2b5it 2can4 2l5i5q 3i4e 2m5ic. 3or5 2nti5f 2pi4 2r5s 3n5iz 2s2 33ti 2v3il 1g1i 1i1re 23ge 24cam 3lato 3pl 25niz 2a5b 2o5g 2r2 3t5i 2s1 1o3nat 24la 3v 25de 3lor 2li4 2m5iz 2ni4 2o3d 2p4p 1rag5on 2e4 3a5r 2i4b 3l4 2o4p 1s4p 1u2c 24g 3n 3pe 25el 2c5er 2m4be 1y4se 2s5p 0e1a4b 2ce 3r 3u 2f 2h4 2ing 2j 2la 3es 2me 2or 2po 2q 2ria4 4o 2s2e 34a 3i 3p 2vi 2wa 12col 4r 2lis 2mel 2pa 2s5im 3ca 3ec 3ic 4d 3ol 4n 3ur 2vas 13act 3ss 2br 2dia 2fine 2imb 3nf 2lea 3ibe 4er 4o 4v3 2my 2new 3io 3y. 2ol 2pai 3ent 3ro 2real 3ien 2scr 3ha 3ton 2teo 3ra 4e 2up 2wh 3it 14a3tu 2bel. 5s 4n 3it 2cad 3ib 3lam 4us 3omm 5pe 4nc 3rem 3ul 2d1er 3ol 3ri 3ul 2f3ere 3ic 3use. 2go. 4s 2jud 2l1er 33ing 35ic. 3a. 4c 4w 3ed 2mac 4g 3et 3is 3ul 2nant 3os 2oi4 3t 2pli 3rec 5d 4ob 3ut 2q3ui3s 2riva 2sage. 6s 3ert. 6s 5va 2vin 2wag 15and 3tif 2cite 2ex 2git5 3ur 2ic 3nst 3ty 2len 3im 3oc 3ud 2man 3iss 2nea 4e 3ie 4l 4u 2of 3ut 3w 2pel 2roc 2skin 3tro 2tide 4r 4tio 2un 2vea 4ng 4rb 3oc 3u 2wee 1a2t 3v 24ge 3l 25ger 3sp 2d1 35ie 2l3ou 35er 2m3er 2r2t 33a 34c 4ic 5l 35es 4k 3t3e 2st3 2t5en 3h3i 2v3en 35i 4o 1c2i 23im 3ora 3ula 24tan 4e 25essa 3ificat 6e 5y 2an5c 2ca5 2i4t 2o5ro 1d1it 23ib 4ca 4m 25ulo 2e4s 2i5z 2on2 1e2c 3f 3m 3s4 24ly 3na 3p1 3ty 2d3i 2l3i 2st4 1f5i5nite 2il4 2or5es 1g1ul 24ic 25ib 4ng 3n 2er4 1her4 1i2 23th 25d 3gl 2g2 2r4d 2t3e 1j5udi 1k4la 2i4n 1l2f 3i 3sh 23ega 3ica 3op. 24lab 3ta 25ativ 3ebra 3igib 4sh 3og 3ug 2an4d 3xa4 2lo4 1m1in2 23i3ni 4ca 4z 3pi 25ana 3b 3igra 4ne 4sh 3ula 2i4e 2o4g 3ni5o 2u3n 1n3dic 3em 4tr 3ish 4t 3ov 3ua 24sw 25amo 3ero 4si 5t 3ics 3uf 2ch4er 2o4g 2t5age 1o2g 23re 24to 25rol 2p3ar 2s4 1p3reh 24sh 25anc 3etitio 3reca 3ti5b 3uta 2he4 1qui3l 1r1a 3h 3i 3ou 3s 23ar 3ch 3emo 4nt 4st 3ine 3m4 3no 3set 3tw 24bl 3che 3iu 3nis 25el. 4na 5ce 4ss 3ob 2a4b 2e3in 34q 35co 3t4 2i4er 4v 2o4r 2t3er 2u4t 1s2c 23olu 3per 3tig 24i4n 3mi 3pre 3si4b 3w 25can 4u 3ecr 4nc 3iden 4gna 3ona 3pira 3tim 3urr 2h5en 2i4u 3s4te 2tan4 3ruc5 1t1ic 23ric 4og 3ua 25itiv 3ona 3rif 4os 3ym 3z 2a4b 2en4d 2hod3 2i4no 3n4 1u3ro 25tr 2s4 2te4 3i5l 1v1er 23ell 3id 25ast 2a2p5 2el3o 3n4i 2i4l 4v 1w3ing 2il5 1ys4 0f1in3g 12f5is 3y 2ly5 2ty 13ican 4en 14fes 3ie 3ly 2l2 2to 15fin. 2less 2rea 1a3bl 3ta 4he 24ce 2b3r 2in4 2ll5e 2m5is 2r5th 2ult5 1e3li 24b 3mo 2as4 3th3 2n2d 3d5e 2r1 2v4 1i2ne 23a 3cer 4u 25del 2c4i 2ght5 2l5i 3l5in 2n2d5 34n 2s4ti 1lin4 2o3re 1o2r 25rat 2n4de 4t 2r4i 35ay 3e5t 3t5a 2s5 1ra4t 2es5c 2i2 3l4 2ol5 1u3ri 24min 25el 3ne 2s4s 3i4 0g1ic 2m 2ni 3o 12ge 2nin 13b 2ger 2imen 3sl 2lig 2p 2w 14ery 2ico 2my 2na. 3io 3on 2rai 3o 15amo 2rapher 2ste 1a3lo 3niz 25met 2f4 2n5is 3i5za 2r5n4 2ss4 2th3 1d4 1e3om 24nat 3ty 3v 25lis 5z 3niz 2ez4 2l4in 2th5 1glu5 2o4 1h3in 24to 25out 1i4u 2a5r 2en5 2l4 2n5ge 2r4l 1l2 2a4 3d5i 2i4b 2o3r 1n4a 2et4t 1o3is 3ni 25riz 2b5 2n2 3do5 2r5ou 2v1 1ran2 2e4n 2uf4 1s2 1th3 1u4a 1y5ra 0h1b 2es 2f 2h 2w 12lo 13ab4l 2ern 4y 14ed 3ra 2il2 3na 2sh 2tar 3y 2wart 15a5niz 3gu 2ecat 3lo 3rou 2odiz 4s 1a3la 3ran 24m 25ras 2ch4 2e4m 4t 2la3m 2n4ci 5y 4g 4k 4te 3g5er 5o 2p3l 35t 2r2d 34le 35ter 3d3e 3p5en 2s5s 2un4 2z3a 1e2n 3s5p 23l4i 24can 3t 25do5 2l4lis 5y 2m4p 2n5at 3a4 2o5r 2p5 2r4ba 3a3p 3e5a 2t4ed 2u4 1i2v 23ro 24co 3p 25an 2gh5 2mer4 2on4e 2r4l 4p 4r 2s3el 34s 2th5er 1lan4 2o3ri 1met4 1o4g 3ma 25ny 3ris 4u 3sen 2ge4 2l5ar 2me3 2n4a 2on4 2r5at 3t3e 2s1p 34e 2use3 2v5el 1ree5 2o3po 35niz 1t1en 25es 1u4g 3min 3t 2n4t 35ke 2s3t4 1y2s 23pe 4h 0i1bl 3r 2er. 3st 2la 2ol 2ra 2ti 2u 12al 3n 2b5ri 2c5oc 3ip 2di 3u 2go 2l5am 2mu 2so 3u 2t5o5m 3im 13cur 2dle 2enti 3sc 3t 2fie 3l 2gib 2h 2j 2leg 2mon 2nee 2qua 2tan 4t 14ativ 4u 2car. 5a 4y 3ly 3ry 2dai 3om 3r 2g4l 2lade 2mag 2n3au 3ia 3o4c 4t 2os 3ur 2rac 3ef 4l4 4s 2tag 3ism 3ram 2v3er. 4ot 3ers. 15bo 3un 2cid 2die 2enn 2gre 2mini 2ness 3i. 4te. 3us 2oti 2sis 2teri 3ud 2vore 1a4tric 25pe 2m4 35ete 2n3i 2ss4 1b3era 3in 3li 25ert 3ia 4t. 5e 2e4 1c3ipa 3ula 24t3ua 4e 3um 25ina 3uo 2as5 2cu4 2tu2 1d1it 23io 3ow 25anc 3d 3ian 4u 3uo 2e3al 34s 2i4ar 35ou 1ed4e 2ld3 2n4e 35a4 1f4fr 25ero 2f5en 1g1ur 23era 3il 4n 4t 3or 25ot 2a5b 2ht3i 2u5i 1l1er 3i 22ib 4z 23a4b 3ia 4o 3oq 3v 24ist 3ty 25f 3ur 2a5ra 2ev4 2l5ab 1m1i 23age 3ula 24ni 25ida 2a5ry 2enta5r 2i5le 1n1is 3u 23cer 3io 4ty 3se 25dling 3gen 4ling 2cel4 2er4ar 2o4s 2sur5a 1o2gr 24m 3to 25ph 3th 2ge4 2n3at 4i 34ery 2r3i 1p3i 3ul 24ic 3re4 2e4 2hras4 1q3ui3t 5d 25uef 1r1i 24is 3min 25gi 3ul 2a4b 2d5e 2e4de 2i3tu 35de 2o4g 1s1p 3te 4i 22pi 23ar 3ch 3er 3hon 3ib 24py 3sal 4es 3ta. 25ag 3han 3itiv 3us 2as5 2h5op 2i4d 2lan4 2o5mer 2sen4 2t4ly 1t3era 3ica 4g 3uat 4l 24es 25ill 3ry 2a4bi 1v1it 23ell 4n. 3o3ro 25il. 4o 1x4o 1zi4 0ja4p 2c4q 1er5s 2w3 1o4p 0k1b 2er 2i 2l 2m 2w 12ed 13ab 2en4d 3st. 2f 2ou 14ill 3m 3n. 2sc 3y 15ag 2iness 3sh 2nes 2t 1ais4 2l4 1e4g 3ty 25li 2s4 1h4 1i4p 2lo5 2n4de 4g 2s4 1k4 1o5r 2sh4 1ro5n 1s4l 0l1it 3z 2l 2te 3r 12de 2it. 2le 3in4 2se 13ci 2dr 2eva 2icy 3da 2kal 2le4n 5t 4c 4g 4l 2o3niz 3pm 2pha 3it 14abo 3de 2dri 2ero 2ges 2icu 3ff 3m4p 3na 2law 2mod 2pl 2sc 3ie 15fr 2ga 2i5tics 2lea 3ina 3ow 2met 2ogo 2phi 3r 2ties. 2umn. 2ven 4t4 2yse 1a3dy 24v4a 25tan 2b3ic 2ci4 2g4n 2m3o 2n4dl 4te 35et 2r3i 34g 2s4e 1bin4 1ce4 1d4ere 5i 25is 2i4 1e2a 23ph 24bi 3mat 3pr 25sco 2ft5 2m5atic 2r4e 3a5b 2s2 2v4er. 6a 6s 1gar3 2o3 1i2am 24ag 4s 4to 3cor 3fl 3gra 3mo 25bi 3og 2ar5iz 2d5er 2f3er 2m3i 34bl 2n3ea 4i 3k5er 2s4p 2v3er 1ka3 34t 1l2i 24o 25out 2oqui5 1m3ing 2on4 1o4ci 3rato 3ta 25rie 2b5al 2m3er 2n4i 2od5 2p3i 2r5ou 3a4 2s4t 35et 2un5d 1p5ing 2a5b 1t5ag 2ane5 2en4 3ra4 2h3i 2is4 2u2 3r3a 1u3br 3ci 3en 3o 24ma 25a 3id 2ch4 2f4 2o3r 2s3te 3s4 1y3no 25me 0m1m 12is 3z 2pi 3y 13pet 14b3ing 2etr 2ill 3ngl 4u 2nin 2p1in 3ous 2sh 15bil 2e5dy 3rsa 2i5lie 3nee 4gly 3stry 2ouf 2pir 2si 1a2ca 23lig 3tis 24cl 25chine 3lin 3rine. 5z 3sce 2g5in 2id5 2l4li 4ty 2n3iz 35is 2r3v 34ly 2s1t 34e 2th3 1ba4t5 2i4v 1e1te 22g 3m 23die 3try 24ta 3v 25on 3thi 4rie 2l4t 35on 2m1o3 2n4a 4de 4i 4te 35ac 3s4 4u5 2t3al 1i3a 2d4a 4g 2g4 2n4a 4t 35gli 2ot4 2s4er. 4ti 35l 1ma5ry 1n4a 3o 1o2d1 3r 3v 23me 3niz 4y. 3sp 24go 25lest 3sey 2i5se 3s2 2n4ism 6t 35et 4ge 3i3a 3ol4 2s2 2th3 1p4tr 25ies 4s 2a5rab 3r5i 4a5 2has4 2i4a 2o3ri 3s5ite 3v5 1u4u 2la5r4 3ti3 2n2 0n1cr 3u 2de 3it 2er 2gu 2im 3n 2j 2kl 2p4 2q 2r 2t 2v2 2w4 12an 3t 3u 2ere 2gy 2it 2se 3l 13cha 4is 2diz 2ear 2f 2gel 4ri 3ib 2itor 2ket 2tine 2uin 3o 2za 14abu 3s 2ces. 2dai 2er5i 4ar 2gab 3la 3um 2ith 2s3es 3oc 2t3ing 2um 15act 3rm 2cheo 4il 2d2if 3an 3uc 2eve 2gere 3it 2igr 2kero 2m 2o5miz 3cl 3niz 2spi 2tib 2umi 1a3tal 24ca 3li 25lia 3mit 2g5er. 2k4 2n4it 3ci4 3k4 2r3c 4i 34l 2s4c 35ti 2to5miz 2u3se 2v4e 1c1in 24it 2ar5 2our5a 1d2we 25est. 2i4b 2u4r 1e2b 3c 3q 24gat 3la 3mo 3po 3v 3w 25mi 2b3u 2g5ativ 2l5iz 2r4r 3a5b 1g1in 25ha 3sh 2e4n4e 2ov4 1ha4 3b3 2e4 1i2fi 23an 3ba 3miz 3tr 24ap 3bl 3d 3er 3o 25di 3ficat 2k4 2n4g 2s4ta 1k3in 1me4 3t4 1ne4 2i3al 34v 1o3ble 3my 24mo 3n 3rary 25l4i 3ta 2b4l 2ge4 2is5i 2n4ag 35i 2r5ab 2s4e 35t 2v3el3 2wl3 1pi4 2re4c 1ru4 1s3m 24c 3pe 25ab 2ati4 2id1 3g4 2ta5bl 1t2i 24s 2a4b 2er3s 2i2f 34er 4p 2rol5li 2u3me 1u1a 3me 23tr 24d 25en 2f4fe 1ym4 2p4 0o1bi 2ce 2ge 2h2 2la 2pr 2q 2ra 3io 3y 12bin 2do4 2fi 2g5a5r 2ly 2me 2n 2pa 2so 13br 2chet 2er 3v 2gie 2ing 2ken 2lesc 4t 3i4f 4a 4ce 2mia 2nan 3en 3io 2ord 2pit 2riu 2scop 2tice 4f 4s 2vis 14cil 3lam 3od 2el 2gato 3er 3l 3ro 2lan 2met 3on 2posi 2r3ag 2tan 3es 2wo 15a5les 2bar 2cure 2eng 2g2ly 3ene 4o 2ism 2j 2lil 4o 4s. 4te 5io 4v 3us 2mid 4ni 2niu 2phan 4er 3on 2ra. 3eal 3il 3of 3um 2scr 3tati 2v4ol 1ad3 2rd3 2s4e 3t5e 2t5i 1b3a3b 3ul 25ing 2e4l 1c3rac 3ula 25ratiz 2h4 2if3 2re3 2tor5a 1d3ic 25ded 3uct. 6s 2i3o 2or3 1e4ta 1f5ite 2it4t 1g3it 25ativ 2u5i 1hab5 1i2 23der 3ter 25let 3son 2c3es 2ff4 2g4 2nt5er 2st5en 1k5ie 1l2d 3i 3t 3v 23er 3ing 4sh 3ub 4me 4n 24fi 25id. 3ogiz 3pl 2ass4 2d1e 2li4e 2o4r 1m1in 22be 23ena 3ic. 5a 3pi 24bl 25ah 4tiz 3erse 4try 2a5l 2o4ge 2pro5 1n1a 3c 3ic 4s 23key 3omy 3s 3t4i 24ac 3gu 3odi 25do 3est 3um 2spi4 5r5a 3u4 2ten4 3if5 2va5 1o2 24k 2d5e 4i 2p3i 2st5 1p1er 3u 23ing 2e5d 2y5 1r1in 22mi 23ei 3ica 4ty 3oug 3thi 5y 24gu 3se 3ty 25aliz 4nge 3est. 3pe 2e5a 4sh 3w4 2n2e 2s5en 3t4 1s2c 3ta 23al 3ito 5y 24ce 3i4e 3l 3pa 4o 25itiv 3til 5t 2i4u 1t3er. 3ic. 25ers 3ica 2ele4g 2h3i4 35esi 2o5s 1u2 23bl 24l 25et 3v 2ch5i 2n2d 3c5er 1v4en 4rt 2er3s 44ne 2iti4 1w1i 23der 3el 25est 2n5i 1y1a 0p2pe 2se 2te 3h 13agat 2ith 2pen 4r 4t 2rese 3oca 2w 14a4ri 3d 3i 3l 2ee 3nc 3ra. 5g 4i 4n 2id 3n. 4o 2ot 2ped 2sib 2tw 15ida 2pel 1a1p 22te 23ny 24ca 4e 3pu 3tric 25ter 4hy 2c4t 2in4 2n3el 34a 4ty 2r4is 35age 4di 4el 3a5bl 2v4 1d4 1e2c 3t 24la 3nan 25on 3ru 3ten 4iz 2ar4l 2d4ic 3ia4 2e4d 2k4 2li4e 2n4th 2r1v 33o 4ti 34mal 3a5bl 3i5st 3me5 1h1ic 22l 23t 24er 4s. 25ing 2ar5i 2e3no 2o4r 1i2n 3tu 23a 3de 3en 3lo 24cie 4y 3grap 25tha 2an4 2nd4 2on4 1las5t 2i3a 34n 35er 2oi4 2u4m 3m4b 1o3et5 24c 3ni 3p 3ry 3ta 25em 2in2 2ly5t 2s1s 1pa5ra 2o5site 1r2 2ay4e 2e3em 4r 4v 34la 35co 4ten 3f5ac 2i4s 3n4t3 3s3o 2o1t 33l 3f5it 3s3e 1s4h 1t5a4b 2i3m 2u4r 1u2n 3t 23tr 24m 2b3 2e4 2f4 2l3c 2r4r 2t3er 34ted 5in 0qu2 2a5v 0r1b 2c 2er4 2f 2gl 2l 2m 2nis4 2p 2r4 2sa 3h 3i 3p 2ti 2w 12ai 3mi 3s 2bin 2ce 2ina 3s 2led 2me 2oc 2se 13cha 2get 3ic 3u 2ish 2j 2ket 2lo4 2men 3it 2nel 4y 3it 4v 3u 2pet 3o 2sec 2teb 3ig 3ri 2ven 4y 3ic 3o 14ani 2bab 4g 2ci4b 2dal 2en4ta 3ri 3s. 2fy 2ib 3ce 4o 3q 3s. 2lig 4s 2ming. 4o 3y 2nar 3er 3ou 2pea 2reo 2si4b 2tag 3ier 4ly 4st 4v 15acl 2bine 2ebrat 3v5er. 2gis 4t 2ited. 2net 3ic 2pent 2sha 3w 2usc 2vest 1a3bi 24lo 25no 3vai 3zie 2ch4e 2f4t 35fi 2m3et 2n4ge 3e5o 2p3er 2r5c 4ef 3e4 2tion4 2u4t 2v3el 1b4o 25ing. 2i2 34f 1c4it 2en4 2h4er 2um3 1d2i 23ing 2i4a 4er 3n4 1e1al 3de 3li 3o 3pu 22fe 23an 3dis 3fi 3str 3tri 24aw 3cre 3fac 4y 3posi 3spi 3ter 4i4z 3val 3wh 25arr 3fer. 3it 3lu 3pin 3ru 3stal 3uti 3vers 6t 4il 2c5oll 5mpe 2d5it 2g3is 2n4te 2ro4 2s2t 3s5ib 2u2 2v2 33el 35olu 1fu4 1g2 23er 3ing 2i4n 2o4n 1h4 1i1er 3o 22pl 3tu 23a 3enc 5t 3ta3b 24ag 3cie 25et 2a4b 2b3a 2c5as 2d5er 2g5an 2l3iz 2m4pe 35i 2n4d 4e 4g 2p5lic 3h5e 2s4c 4p 2t3ic 35er. 6s 4ur 2v3et 4i 35el 1k4le 4in 1l5ish 2e4 1m3ing 25ers 2a5c 1no4 1o1fe 23cr 3pel 24e 3the 4y 3va 25fil 3ker 3n4is 3ro 2b3l 2k2 2m4i 4p 35ete 2n4al 4e 4ta 2p3ic 2r3i 2s4s 35per 2v5el 2x5 1p3ing 24h4 25er. 1re4c 4f 4st 2i4o 4v 2on4 3s4 2ys4 1s3es 24c 25er. 2a5ti 2e4cr 35v2 2on3 1t4sh 25ib 2ach4 2e5o 3n4d 2i4d 3l3i 44l 2roph4 1u2n 23a 3e4l 4n 3in 24gl 2m3pl 2n4ty 3k5 2ti5n 1v4e 25er. 2el4i 2i4v 1y3t 24c 0s1ap 2cu 2e4s 2l2 2n4 2r 2sa 3i 2tic 3le 12h 2ina 2le 2phe 2s5c 2tag 4l 3y 13act 2ing 2ket 2lat 2ma 2sel 2the 3if 14ced 4s 3ho 3li 2erl 2op 2ply 3on 2ses. 3ie 3l 3n 2ta4p 3ed 3i. 4e 3op 3rad 5y 4id 2ul 2y 15edl 3ned 4in 2icc 2men 2ophiz 5y 2seng 4t 2tero 3ia 1a2 25lo 3ta 3vor 2c3ri 2l4m 4t 3ar4 2n4de 2t3u 2u4 1ca4p 3n4t5 3v5 2h2 2le5 2of4 3ur5a 1e1le 22c3o 3g 24a 3d4e 3mol 25sh 2a5w 3s4 2g3r 2n4d 35at 4g 2p3a3 2r4o 2s5t 2v3en 2w4i 1h1er 3in 23io 25old 2iv5 2o4 3n3 3r4 4t5 1i1b 22r 25diz 2l4e 2on5a 2r5a 1k2 25ine 5g 1lith5 1mall3 3n3 2el4 2ol5d4 1o3lic 24ce 3lab 25vi 2ft3 2l3d2 2n4g 3a4 2r5c 4d 1p5ing 2a4n 2en4d 2ho5 2il4 2or4 1qual4l 1s2t 24li 25ily 3w 2as3 2i4er 2pend4 2ur5a 1t2i 23ing 24r 2am4i 2e2w 3rn5i 3w5a 2om3a 1u1al 22g3 3m 3n 3r 24b3 25is 2it3 2m3i 1w2 1y5rin 2n5o 0t2ina 13ess. 14ch 2ic1u 4o 2sc 3w 2tes 15la 3et. 3o 2to 1a2l 23riz 24tur 25bles 3do 3la 4og 3mo 3per 4l 3sy 2i5lo 2l3i 34lis 35en 2n4de 3ta3 2r4a 2s4e 2un4 2v4 2x4is 1ch5et 1e2ma2 24p 25di 3ger 4i 3pe 2ad4i 2ce4 2g4 2li4 2m3at 2n4tag 2r3c 4is 35ies 4v 3i5za 2th5e 1h2e 23eas 25ic. 5a 3ode 2an4 2e3is 35at 2o5riz 3r5it 1i3sa 3tl 3za 4en 24ab 4to 3u 25fy 3oc 3so 2f2 2ll5in 2m5ul 2on5ee 2s4m 4p 2v4a 1lan4 1me4 1o2gr 3ma 3ra 23b 3my 3nat 3rie 3war 25crat 3ic 2m4b 2n4ali 2r5iz 2s2 1ra3b 35ch 4ven 3c4it 5te 4i4 3s4 3v5es5 2e4m 35f 3m5i 2i4v 35ces 2o3sp 4v 35mi 4phe 3n5i 2u5i 3s4 1sh4 1tu4 1u1a 23ar 24bi 3nis 25ry 2d2 2r3is 35o 1w4 2is4 1y5ph 2pe3 1z4e 0u1at 2b4i 2dic 2ing 2l4o 3a 3en 2mi 2ni 2ou 2pe 2ra 3it 2v2 12ne 3in 2su 13ber 3le. 2ca 3r 3u 2fl 2lu 2pl 2rif 4o 3u 2sic 2tat 3ine 2u 14b5ing 3el 4ro 2cy 2don 3u 2ene 2m3ing 2ors 2rag 4s 2t1l 3is 3ou 15dit 2j 2lati 3ia 2os 2pia 2sad 4n 3ia 2ton 1a5na 2c4 2n4i 2r2d 33i 4t 35ant 2v4 1b4e 1c4it 2i4b 2le3 1d3er 3ied 5s 24si 25d 3est 3is 2ev4 1en4te 3s4 2r4il 1g5in 2h3en 1i4n 2l5iz 2r4m 2ta4 2v3 34er. 1l1ti 22i 23der 3ing 24e 3gi 3lar 4i4b 5s 25ish 3ul 3v 2a5b 2ch4 2s5es 2tra3 1m2p 24bi 4ly 25ab 2or5o 1n3s4 24er 3im 3sw 3ter. 5s 25ish 3y 3z 2at4 2i3v 2t3ab 2u4 1p3ing 3p 2er5s 2port5 2t5ib 3u4 1r1d 3in 22l 23iz 3the 24be 3fer 4r 3no 3pe 4i 3tie 25tes 2c4 2e5at 2i4fic 2l5ing. 2os4 2s5er 2ti4 1s1p 3tr 23ci 24ap 3lin 25sl 3tere 2c2 2e5a 2ur4 1t3ing 25of 2a4b 2en4i 2i5liz 3on5a 2o5g 4matic 2s4 1u4m 1xu3 1z4e 0v1in 12inc 13el. 3ren 2i3liz 3f 3o4r 14e2s 3ly 3rd 4el 5s 2y 15enue 2ole 1a4ge 25lie 3mo 3niz 3pi 2c3u 35il 2g4 2l1u 35o 2r5ied 1e4lo 3te 4y 2g3 2l3li 2n3om 2r3ie 4th 35enc 3mi4n 2s4te 2t3er 1i1ou 23so 4u 24p 25ali 3gn 3ro 2k4 2n5d 2o3l 2s3it 2t3r 1o4la 3ry 3ta 2i4 2m5i 2r5ab 3i4 0w1b 2er 13ev 2sh 14k 2no 15abl 3l. 2p 2s4t 1a1te 25ger 3ver 2g5o 2it5 2m4 2r4t 2s4t 1ea5rie 3th3 2d4n 2e5v 3t3 2l4l 2st3 1hi4 1i2 2l2 3l5in 2n4de 4g 2r4 2th3 2z5 1l3in 24es 1o5ven 2m1 1ra4 2i4 3ta4 1s4l 3pe 1y4 0x1a 2e 2h 2t2 2u 12ed 13c2 2i 2o 2p 2ti 14ago 3p 2ime 2ob 1ac5e 2m3 2s5 1e4cuto 25ro 2r4i 1hi2 3l5 2u4 1i5a 3c 3di 3miz 1pan4d 2e3d 3cto5 1u3a 1x4 0y1b 2c 2d 2er 2i 2o4 2w 12ce 13ch 2la 3o 2po 2ro 2s2e 2thin 14erf 2o5g 3ns 3s 2ped 3oc 2so 15ac 3t 2ee 2gi 2lu 2pu 1c5er 2h4e 2om4 3t4 1e4t 2s4 1lla5bl 1mbol5 2e4 2pa3 1n3chr 25d 3g 3ic 1o5d 3net 2m4 1p2ta 23i 2er5 1r4r 25ia 2a5m 1s1t 23ica 4o 3ta 24c 2s4 2ur4 1t3ic 0z1er 14il 3s 2zy 15a2b 1a1 2r2 1e3ro 24n 3p 2t4 1o4m 25ol 1te4";

const exceptions =
  "as-so-ciate as-so-ciates dec-li-na-tion oblig-a-tory phil-an-thropic present presents project \
projects reci-procity re-cog-ni-zance ref-or-ma-tion ret-ri-bu-tion ta-ble";

const hyphenateEnUS = createHyphenator({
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
  if (id === "en-us") return { hyphenate: hyphenateEnUS };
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
