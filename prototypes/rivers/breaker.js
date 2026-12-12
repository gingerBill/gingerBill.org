// Prototype line breaker: Knuth-Plass with letter-fit stretch and character protrusion folded
// into each line, as justif.js and pdfTeX do, plus a river pass.
//
// A river cost depends on two adjacent lines, so the river pass works on lines (pairs of breaks)
// rather than breaks, as route planners do with turn penalties. To keep it cheap it only runs when
// the plain result has rivers worth removing, it only visits lines that could still beat the
// plain result, and it compares the spaces of two lines as 256-bit column masks.

export const BOX = 0, GLUE = 1, PEN = 2;
const INF = Infinity;

export const defaults = {
	tolerance:            200,
	linePenalty:          10,
	adjDemerits:          10000,
	doubleHyphenDemerits: 10000,
	finalHyphenDemerits:  5000,
	columns: 256,  // resolution of the river masks across the measure, a multiple of 32
	slack:   1.5,  // px either side of a space before testing whether spaces overlap
	river2:  0,    // demerits for each column where the spaces of two lines overlap
	river3:  150,  // and again where that run reaches three lines
	river4:  2000, // and again where it reaches four or more
	gate:    2000, // the river pass is skipped when the plain result scores no more than this
	minWidth: 420, // and on a measure narrower than this (24em of 17.5px), where it gains little
};

// it holds parallel arrays, one entry per item: type, w, y (stretch), z (shrink), pen, flag,
// lp and rp (protrusion of the first and last glyph of a box), segs (what to draw)
export function prepare(it) {
	const n = it.type.length;
	const type = Uint8Array.from(it.type), flag = Uint8Array.from(it.flag);
	const w = Float64Array.from(it.w), y = Float64Array.from(it.y), z = Float64Array.from(it.z);
	const pen = Float64Array.from(it.pen), lp = Float64Array.from(it.lp), rp = Float64Array.from(it.rp);
	const W = new Float64Array(n + 1), Y = new Float64Array(n + 1), Z = new Float64Array(n + 1);
	// a penalty's width (a hyphen) only counts when the line ends there
	for (let i = 0; i < n; i++) {
		W[i + 1] = W[i] + (type[i] === PEN ? 0 : w[i]);
		Y[i + 1] = Y[i] + (y[i] === INF ? 0 : y[i]);
		Z[i + 1] = Z[i] + z[i];
	}

	// node 0 is the start of the paragraph, the others are the items a line may end at
	const nodes = [-1];
	for (let i = 0; i < n; i++) {
		if (type[i] === GLUE ? i > 0 && type[i - 1] === BOX : type[i] === PEN && pen[i] < 10000) {
			nodes.push(i);
		}
	}
	const m = nodes.length, node = Int32Array.from(nodes);
	const start = new Int32Array(m), hyph = new Uint8Array(m);
	for (let k = 0; k < m; k++) {
		let s = node[k] + 1;
		while (s < n && type[s] !== BOX) s++;
		start[k] = s;
		hyph[k] = k > 0 && type[node[k]] === PEN && flag[node[k]] ? 1 : 0;
	}

	// the word spaces, and for each item the first word space at or after it
	const spaces = [];
	for (let i = 0; i < n; i++) if (type[i] === GLUE && y[i] !== INF) spaces.push(i);
	const space = Int32Array.from(spaces), firstSpace = new Int32Array(n + 1);
	for (let i = n, k = space.length; i >= 0; i--) {
		while (k > 0 && space[k - 1] >= i) k--;
		firstSpace[i] = k;
	}
	return {n, m, type, w, y, z, pen, flag, lp, rp, W, Y, Z, node, start, hyph, space, firstSpace,
		hyphenRp: it.hyphenRp, segs: it.segs};
}

function edges(cap) {
	return {n: 0, from: new Int32Array(cap), to: new Int32Array(cap), fit: new Uint8Array(cap),
		r: new Float64Array(cap), dem: new Float64Array(cap), fwd: new Float64Array(cap)};
}

function grow(E) {
	for (const k of ['from', 'to', 'fit', 'r', 'dem', 'fwd']) {
		const a = new E[k].constructor(E[k].length * 2);
		a.set(E[k]);
		E[k] = a;
	}
}

// demerits between two lines, other than their own and their rivers
function trans(o, g, f, hyphA, hyphB, last) {
	let c = (f > g ? f - g : g - f) > 1 ? o.adjDemerits : 0;
	if (hyphA) {
		if (hyphB) c += o.doubleHyphenDemerits;
		if (last)  c += o.finalHyphenDemerits;
	}
	return c;
}

export function breakPlain(P, T, opts) {
	return plain(options(opts), P, T);
}

// a second pass, as TeX's final one, takes any line that fits and an overfull one when nothing does
function plain(o, P, T) {
	return run(P, T, o, o.tolerance, false) || run(P, T, o, 10000, true);
}

// Knuth-Plass over breaks and the fitness of the line ending there. Every feasible line is kept
// in E, with the cheapest way to reach its start (fwd), for the river pass to reuse
function run(P, T, o, tol, rescue) {
	const {m, type, w, pen, lp, rp, W, Y, Z, node, start, hyph} = P;
	const last = m - 1;
	const best = new Float64Array(m * 4).fill(INF), backE = new Int32Array(m * 4).fill(-1);
	const backG = new Int8Array(m * 4);
	const E = edges(m * 8);
	best[2] = 0;

	for (let a = 0; a < last; a++) {
		if (best[a*4] === INF && best[a*4+1] === INF && best[a*4+2] === INF && best[a*4+3] === INF) continue;
		const s = start[a];
		let any = false;
		for (let b = a + 1; b < m; b++) {
			const e = node[b];
			if (e < s) continue;
			const isLast = b === last;
			let L = W[e] - W[s], st = Y[e] - Y[s], sh = Z[e] - Z[s];
			let target = T + lp[s];
			if (type[e] === PEN) {
				L += w[e];
				if (w[e] > 0) target += P.hyphenRp;
				else if (!isLast) target += rp[e - 1];
			} else {
				target += rp[e - 1];
			}

			let r, bad;
			if (L > target) {
				if (L - sh > target + 1e-9) {
					if (!rescue || any) break;
					r = -1; bad = 10000;  // nothing fits: keep the overfull line, as TeX does
				} else {
					r = (target - L) / sh;
					bad = 100 * -r * r * r;
				}
			} else if (isLast) {
				r = 0; bad = 0;
			} else if (st > 0) {
				r = (target - L) / st;
				bad = Math.min(10000, 100 * r * r * r);
			} else {
				r = 0; bad = 10000;
			}
			if (bad > tol) continue;

			const fit = r < 0 ? (bad > 12 ? 3 : 2) : (bad > 99 ? 0 : bad > 12 ? 1 : 2);
			const p = type[e] === PEN ? pen[e] : 0;
			let d = o.linePenalty + bad;
			d *= d;
			if (p > 0) d += p * p;
			else if (p > -10000) d -= p * p;

			let fwd = INF, gb = 0;
			for (let g = 0; g < 4; g++) {
				const bg = best[a*4 + g];
				if (bg === INF) continue;
				const c = bg + trans(o, g, fit, hyph[a], hyph[b], isLast);
				if (c < fwd) { fwd = c; gb = g; }
			}

			if (E.n === E.from.length) grow(E);
			const k = E.n++;
			E.from[k] = a; E.to[k] = b; E.fit[k] = fit; E.r[k] = r; E.dem[k] = d; E.fwd[k] = fwd;
			any = true;

			const c = fwd + d, si = b*4 + fit;
			if (c < best[si]) { best[si] = c; backE[si] = k; backG[si] = gb; }
			if (r === -1 && bad === 10000) break;
		}
	}

	let cost = INF, si = -1;
	for (let f = 0; f < 4; f++) if (best[last*4 + f] < cost) { cost = best[last*4 + f]; si = last*4 + f; }
	if (si < 0) return null;
	const path = [];
	while (si >= 0) {
		const k = backE[si];
		if (k < 0) break;
		path.push(k);
		const a = E.from[k];
		si = a === 0 ? -1 : a*4 + backG[si];
	}
	return {E, path: Int32Array.from(path.reverse()), cost};
}

function popcount(x) {
	x -= (x >>> 1) & 0x55555555;
	x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
	return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// Marks the columns covered by the word spaces of the line from break a to break b, set with ratio r
export function lineMask(P, T, o, a, b, r, out, off) {
	const {W, Y, Z, w, y, z, space, firstSpace, start, node, lp} = P;
	const s = start[a], e = node[b], C = o.columns, scale = C / T, slack = o.slack;
	if (!isFinite(r)) r = 0;
	const x0 = -lp[s];
	for (let j = firstSpace[s]; j < space.length; j++) {
		const g = space[j];
		if (g >= e) break;
		const x  = x0 + W[g] - W[s] + (r >= 0 ? r * (Y[g] - Y[s]) : r * (Z[g] - Z[s]));
		const gw = w[g] + (r >= 0 ? r * y[g] : r * z[g]);
		let c0 = Math.floor((x - slack) * scale), c1 = Math.floor((x + gw + slack) * scale);
		if (c0 < 0) c0 = 0;
		if (c1 >= C) c1 = C - 1;
		for (let c = c0; c <= c1; c++) out[off + (c >> 5)] |= 1 << (c & 31);
	}
}

// river demerits for putting the line with mask N (at q) under the line with masks M, R2, R3 (at p):
// M are its spaces, R2 where a run of spaces reaches two lines there, R3 three or more
function riverCost(o, M, R2, R3, p, N, q, C32) {
	let c = 0;
	for (let k = 0; k < C32; k++) {
		const t = N[q + k];
		if (t === 0) continue;
		const a = M[p + k] & t;
		if (a === 0) continue;
		c += o.river2 * popcount(a);
		const b = R2[p + k] & t;
		if (b === 0) continue;
		c += o.river3 * popcount(b);
		const d = R3[p + k] & t;
		if (d !== 0) c += o.river4 * popcount(d);
	}
	return c;
}

// buffers reused from one call to the next and grown as needed, so the river pass allocates
// almost nothing; whatever is read from them is written first in each call
const pool = {};
function scratch(name, Type, n) {
	let a = pool[name];
	if (a === undefined || a.length < n) a = pool[name] = new Type(Math.max(n, a ? a.length * 2 : 1024));
	return a;
}

function pathRiver(P, T, o, E, path) {
	const C32 = o.columns >> 5;
	const M = scratch('pm', Uint32Array, C32), R2 = scratch('p2', Uint32Array, C32);
	const R3 = scratch('p3', Uint32Array, C32), N = scratch('pn', Uint32Array, C32);
	M.fill(0, 0, C32); R2.fill(0, 0, C32); R3.fill(0, 0, C32);
	let cost = 0;
	for (let i = 0; i < path.length; i++) {
		const e = path[i];
		N.fill(0, 0, C32);
		lineMask(P, T, o, E.from[e], E.to[e], E.r[e], N, 0);
		if (i > 0) cost += riverCost(o, M, R2, R3, 0, N, 0, C32);
		for (let k = 0; k < C32; k++) {
			R3[k] = R2[k] & N[k];
			R2[k] = M[k] & N[k];
			M[k] = N[k];
		}
	}
	return cost;
}

export function options(opts) {
	return opts && opts.merged ? opts : {...defaults, ...opts, merged: true};
}

// full: skip the gate and the bounds, to see what they save
export function breakRivers(P, T, opts, full = false) {
	const o = options(opts);
	const base = plain(o, P, T);
	const {E} = base;
	const nE = E.n, m = P.m, last = m - 1, C32 = o.columns >> 5;
	const out = {E, path: base.path, plainCost: base.cost, plainRiver: 0, cost: base.cost,
		ran: false, changed: false, edges: nE, kept: 0, evals: 0};
	// with nothing for two lines, a river needs three
	if (base.path.length < (o.river2 > 0 ? 2 : 3) || (!full && T < o.minWidth)) return out;
	const S0 = pathRiver(P, T, o, E, base.path);
	out.plainRiver = S0;
	out.cost += S0;
	if (!full && S0 <= o.gate) return out;
	out.ran = true;

	// the cheapest plain way to finish from each break, given the fitness of the line ending there:
	// rivers only add, so with the cheapest way to start a line it bounds any path through that line
	const h = scratch('h', Float64Array, m * 4);
	h.fill(INF, 0, m * 4);
	for (let f = 0; f < 4; f++) h[last*4 + f] = 0;
	for (let e = nE - 1; e >= 0; e--) {
		const a = E.from[e], b = E.to[e], f = E.fit[e];
		const tail = E.dem[e] + h[b*4 + f];
		if (tail === INF) continue;
		for (let g = 0; g < 4; g++) {
			const c = tail + trans(o, g, f, P.hyph[a], P.hyph[b], b === last);
			if (c < h[a*4 + g]) h[a*4 + g] = c;
		}
	}

	// keep the lines that could be on a path cheaper than the plain one with its rivers
	const UB = full ? INF : base.cost + S0;
	const slot = scratch('slot', Int32Array, nE);
	const inStart = scratch('inStart', Int32Array, m + 1);
	inStart.fill(0, 0, m + 1);
	let kept = 0;
	for (let e = 0; e < nE; e++) {
		if (E.fwd[e] + E.dem[e] + h[E.to[e]*4 + E.fit[e]] < UB) {
			slot[e] = kept++;
			inStart[E.to[e] + 1]++;
		} else {
			slot[e] = -1;
		}
	}
	for (let b = 0; b < m; b++) inStart[b + 1] += inStart[b];
	const inList = scratch('inList', Int32Array, kept), fill = scratch('fill', Int32Array, m);
	for (let b = 0; b < m; b++) fill[b] = inStart[b];
	for (let e = 0; e < nE; e++) if (slot[e] >= 0) inList[fill[E.to[e]]++] = e;
	const M = scratch('M', Uint32Array, kept * C32), R2 = scratch('R2', Uint32Array, kept * C32);
	const R3 = scratch('R3', Uint32Array, kept * C32);

	// lines are in the order of their first break, so every line that can come before one is done
	// first. A line's mask is only made once something can reach it within the bound
	const g = scratch('g', Float64Array, nE), pred = scratch('pred', Int32Array, nE);
	let evals = 0, masks = 0;
	for (let e = 0; e < nE; e++) {
		const se = slot[e];
		if (se < 0) continue;
		g[e] = INF;
		pred[e] = -1;
		const a = E.from[e], b = E.to[e], f = E.fit[e], isLast = b === last;
		const tail = E.dem[e] + h[b*4 + f];
		let bestC = INF, bp = -1, masked = false;
		if (a === 0) {
			bestC = trans(o, 2, f, 0, P.hyph[b], isLast);
		} else {
			for (let i = inStart[a]; i < inStart[a + 1]; i++) {
				const p = inList[i];
				if (g[p] === INF) continue;
				const c0 = g[p] + trans(o, E.fit[p], f, P.hyph[a], P.hyph[b], isLast);
				if (c0 >= bestC || c0 + tail >= UB) continue;
				if (!masked) { M.fill(0, se * C32, se * C32 + C32); lineMask(P, T, o, a, b, E.r[e], M, se * C32); masked = true; masks++; }
				evals++;
				const c = c0 + riverCost(o, M, R2, R3, slot[p] * C32, M, se * C32, C32);
				if (c < bestC) { bestC = c; bp = p; }
			}
		}
		if (bestC === INF || bestC + tail >= UB) continue;
		if (!masked) { M.fill(0, se * C32, se * C32 + C32); lineMask(P, T, o, a, b, E.r[e], M, se * C32); masks++; }
		g[e] = bestC + E.dem[e];
		pred[e] = bp;
		const sq = se * C32;
		if (bp >= 0) {
			const sp = slot[bp] * C32;
			for (let k = 0; k < C32; k++) {
				R2[sq + k] = M[sp + k] & M[sq + k];
				R3[sq + k] = R2[sp + k] & M[sq + k];
			}
		} else {
			R2.fill(0, sq, sq + C32);
			R3.fill(0, sq, sq + C32);
		}
	}

	out.kept = masks;
	out.evals = evals;
	let bestE = -1, bestC = UB;
	for (let i = inStart[last]; i < inStart[last + 1]; i++) {
		const e = inList[i];
		if (g[e] < bestC) { bestC = g[e]; bestE = e; }
	}
	if (bestE < 0) return out;
	const path = [];
	for (let e = bestE; e >= 0; e = pred[e]) path.push(e);
	path.reverse();
	out.path = Int32Array.from(path);
	out.cost = bestC;
	out.changed = path.length !== base.path.length || path.some((e, i) => e !== base.path[i]);
	return out;
}

// Measures a result, outside the timed code: rivers by runs of a column across lines
export function evaluate(P, T, opts, E, path) {
	const o = options(opts), C = o.columns, C32 = C >> 5;
	const runLen = new Int32Array(C), N = new Uint32Array(C32);
	let cells3 = 0, cells4 = 0, maxRun = 0, loose = 0, veryLoose = 0, hyphens = 0, sumR = 0;
	for (let i = 0; i < path.length; i++) {
		const e = path[i], b = E.to[e], r = isFinite(E.r[e]) ? E.r[e] : 0;
		N.fill(0);
		lineMask(P, T, o, E.from[e], b, r, N, 0);
		for (let c = 0; c < C; c++) {
			if ((N[c >> 5] >>> (c & 31)) & 1) {
				const k = ++runLen[c];
				if (k >= 3) cells3++;
				if (k >= 4) cells4++;
				if (k > maxRun) maxRun = k;
			} else {
				runLen[c] = 0;
			}
		}
		if (b !== P.m - 1) {
			sumR += Math.abs(r);
			if (r > 0.4932) loose++;  // badness above 12
			if (r > 1) veryLoose++;   // above 100
		}
		if (P.hyph[b]) hyphens++;
	}
	return {lines: path.length, cells3, cells4, maxRun, loose, veryLoose, hyphens, sumR};
}

// Where everything on each line of a result goes
export function place(P, E, path) {
	const lines = [];
	for (const e of path) {
		const a = E.from[e], b = E.to[e];
		let r = E.r[e];
		if (!isFinite(r)) r = 0;
		const s = P.start[a], end = P.node[b];
		let x = -P.lp[s];
		const boxes = [], spaces = [];
		for (let i = s; i < end; i++) {
			const t = P.type[i];
			if (t === BOX) {
				const w = P.w[i] + (r >= 0 ? r * P.y[i] : r * P.z[i]);
				boxes.push({x, w, extra: w - P.w[i], segs: P.segs[i]});
				x += w;
			} else if (t === GLUE && P.y[i] !== INF) {
				const w = P.w[i] + (r >= 0 ? r * P.y[i] : r * P.z[i]);
				spaces.push({x, w});
				x += w;
			}
		}
		lines.push({a, b, r, boxes, spaces, hyphen: P.type[end] === PEN && P.w[end] > 0, x});
	}
	return lines;
}
