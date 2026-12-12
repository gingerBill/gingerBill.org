// Converts justif's TypeScript source (upstream/src) into readable JavaScript: the types are
// cut out of the text where they stand, so the comments and layout stay as they were,
// interfaces and type aliases become JSDoc typedefs, and the modules the drop-in script
// needs are joined into one file in the order ES modules would run them.
//
// Each output is PUT to /port/out/, which serve.py writes to disk.

const ts = window.ts;
const SK = ts.SyntaxKind;
const ROOT = "./upstream/src/";
const WIDTH = 100; // a parameter list that fits in this once its types are gone goes on one line

// Top-level names that two modules both use, renamed in the second of each pair
const RENAMES = {
	"auto-watch.ts":    { KNOWN_PROPERTIES: "WATCHED_PROPERTIES" },
	"core/cjk.ts":      { segmenter: "cjkSegmenter" },
	"dom/measure.ts":   { segmenter: "measureSegmenter" },
	"dom/calibrate.ts": { cache: "calibrationCache" },
	"dom/optical.ts":   { cache: "protrusionCache" },
};

const log = (...args) => { document.getElementById("log").textContent += args.join(" ") + "\n"; };

async function source(path) {
	const res = await fetch(ROOT + path);
	if (!res.ok) throw new Error("missing " + path);
	return (await res.text()).replace(/\r\n/g, "\n");
}

function parse(path, text, kind = ts.ScriptKind.TS) {
	return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

function resolve(from, spec) {
	const parts = from.split("/");
	parts.pop();
	for (const seg of spec.split("/")) {
		if (seg === "." || seg === "") continue;
		if (seg === "..") parts.pop();
		else parts.push(seg);
	}
	return parts.join("/").replace(/\.js$/, ".ts");
}

// Every module the entry imports, directly or not, each after the modules it imports
async function graph(entry) {
	const files = new Map();
	const order = [];
	async function visit(path) {
		if (files.has(path)) return;
		const text = await source(path);
		const sf = parse(path, text);
		files.set(path, { text, sf });
		for (const st of sf.statements) {
			if ((ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier) {
				await visit(resolve(path, st.moduleSpecifier.text));
			}
		}
		order.push(path);
	}
	await visit(entry);
	return { files, order };
}

// The lines of a comment without its markers
function commentLines(raw) {
	if (raw.startsWith("//")) return [raw.replace(/^\/\/ ?/, "").trimEnd()];
	const body = raw.replace(/^\/\*\*?/, "").replace(/\*\/$/, "");
	const lines = body.split("\n").map((l, i) => (i === 0 ? l.trim() : l.replace(/^\s*\*? ?/, "").trimEnd()));
	while (lines.length > 0 && lines[0] === "") lines.shift();
	while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	return lines;
}

function strip(path, { text, sf }, bundle) {
	const edits = [];
	const renames = RENAMES[path] ?? {};
	const printer = ts.createPrinter({ removeComments: true });
	const edit = (s, e, t = "") => edits.push({ s, e, t });
	const at = (p) => {
		const { line, character } = sf.getLineAndCharacterOfPosition(p);
		return `${path}:${line + 1}:${character + 1}`;
	};
	const indentOf = (p) => {
		const lineStart = text.lastIndexOf("\n", p - 1) + 1;
		return /^[ \t]*/.exec(text.slice(lineStart))[0];
	};

	// A ': T' annotation, from its colon to the end of the type
	function annotation(type) {
		let p = type.getStart(sf) - 1;
		while (/\s/.test(text[p])) p--;
		if (text[p] !== ":") throw new Error("no colon before the type at " + at(p));
		edit(p, type.end);
	}

	// The '<...>' around type parameters or type arguments
	function angles(list) {
		let s = list.pos - 1;
		let e = list.end;
		while (text[s] !== "<") s--;
		while (text[e] !== ">") e++;
		edit(s, e + 1);
	}

	// A whole statement and the line break after it, but not the comments before it
	function statement(node) {
		let e = node.end;
		if (text[e] === "\n") e++;
		edit(node.getStart(sf), e);
	}

	// The doc comment that belongs to a declaration: the last comment before it, with no
	// blank line between them
	function docComment(node) {
		const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
		const last = ranges[ranges.length - 1];
		if (last === undefined || !text.startsWith("/**", last.pos)) return null;
		if (/\n[ \t]*\n/.test(text.slice(last.end, node.getStart(sf)))) return null;
		return last;
	}

	// Every comment on a member of an interface: those before it, the one after it on its
	// line, and any inside its type
	function memberDocs(m) {
		const lines = [];
		for (const r of ts.getLeadingCommentRanges(text, m.getFullStart()) ?? []) {
			lines.push(...commentLines(text.slice(r.pos, r.end)));
		}
		const type = m.type;
		if (type !== undefined && literalOf(type) === null) {
			const seen = new Set();
			const inner = (n) => {
				for (const r of [...(ts.getLeadingCommentRanges(text, n.getFullStart()) ?? []), ...(ts.getTrailingCommentRanges(text, n.end) ?? [])]) {
					if (r.pos < type.getStart(sf) || r.end > type.end || seen.has(r.pos)) continue;
					seen.add(r.pos);
					lines.push(...commentLines(text.slice(r.pos, r.end)));
				}
				ts.forEachChild(n, inner);
			};
			ts.forEachChild(type, inner);
			if (seen.size > 0) log("note: comments inside the type of", m.name.getText(sf), "at", at(m.getStart(sf)));
		}
		for (const r of ts.getTrailingCommentRanges(text, m.end) ?? []) {
			lines.push(...commentLines(text.slice(r.pos, r.end)));
		}
		return lines;
	}

	function typeText(type) {
		return printer.printNode(ts.EmitHint.Unspecified, type, sf).replace(/\s+/g, " ");
	}

	// An object type literal, alone or in a union with undefined or null
	function literalOf(type) {
		if (ts.isTypeLiteralNode(type)) return { node: type, rest: "" };
		if (ts.isUnionTypeNode(type)) {
			const lits = type.types.filter(ts.isTypeLiteralNode);
			const rest = type.types.filter((t) => !ts.isTypeLiteralNode(t));
			if (lits.length === 1 && rest.every((t) => t.kind === SK.UndefinedKeyword || (ts.isLiteralTypeNode(t) && t.literal.kind === SK.NullKeyword))) {
				return { node: lits[0], rest: rest.map((t) => " | " + typeText(t)).join("") };
			}
		}
		return null;
	}

	function members(list, prefix, out) {
		for (const m of list) {
			const docs = memberDocs(m).map((l) => (l === "" ? "" : "  " + l));
			if (ts.isPropertySignature(m) || ts.isMethodSignature(m)) {
				const name = prefix + m.name.getText(sf);
				const tag = m.questionToken ? `[${name}]` : name;
				const lit = ts.isPropertySignature(m) && m.type !== undefined ? literalOf(m.type) : null;
				let type;
				if (ts.isMethodSignature(m)) {
					const params = m.parameters.map((p) => printer.printNode(ts.EmitHint.Unspecified, p, sf)).join(", ");
					type = `(${params}) => ${m.type ? typeText(m.type) : "void"}`;
				} else {
					type = lit !== null ? "object" + lit.rest : m.type ? typeText(m.type) : "*";
				}
				out.push(`@property {${type}} ${tag}`, ...docs);
				if (lit !== null) members(lit.node.members, name + ".", out);
			} else {
				out.push(...docs, typeText(m));
				log("note: kept a signature as text at", at(m.getStart(sf)));
			}
		}
	}

	function typedef(node, doc) {
		const out = doc !== null ? commentLines(text.slice(doc.pos, doc.end)) : [];
		const name = node.name.text;
		const tags = [];
		for (const tp of node.typeParameters ?? []) {
			tags.push(tp.constraint ? `@template {${typeText(tp.constraint)}} ${tp.name.text}` : `@template ${tp.name.text}`);
		}
		if (ts.isInterfaceDeclaration(node)) {
			const bases = (node.heritageClauses ?? []).flatMap((h) => h.types.map((t) => t.getText(sf)));
			if (bases.length > 0) out.push(...(out.length > 0 ? [""] : []), `Has every property of ${bases.map((b) => "`" + b + "`").join(" and ")}, and these.`);
			tags.push(`@typedef {object} ${name}`);
			members(node.members, "", tags);
		} else if (literalOf(node.type) !== null) {
			const lit = literalOf(node.type);
			tags.push(`@typedef {object${lit.rest}} ${name}`);
			members(lit.node.members, "", tags);
		} else {
			const printed = printer.printNode(ts.EmitHint.Unspecified, node.type, sf);
			const flat = printed.replace(/\s+/g, " ");
			if (flat.length + name.length < WIDTH - 20) {
				tags.push(`@typedef {${flat}} ${name}`);
			} else {
				const lines = printed.split("\n");
				tags.push(`@typedef {${lines[0]}`, ...lines.slice(1, -1).map((l) => "  " + l.replace(/^ {4}/, "")), `${lines.length > 1 ? lines[lines.length - 1].trim() : ""}} ${name}`);
			}
		}
		if (out.length > 0) out.push("");
		out.push(...tags);
		const indent = indentOf(node.getStart(sf));
		return "/**\n" + out.map((l) => indent + (l === "" ? " *" : " * " + l)).join("\n") + "\n" + indent + " */";
	}

	// declare global { interface Window { justif?: {...} } }
	function globalTypedef(node) {
		const win = node.body.statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === "Window");
		const member = win?.members.find((m) => m.name?.getText(sf) === "justif");
		const lit = member && literalOf(member.type);
		if (!lit) throw new Error("unexpected declare at " + at(node.getStart(sf)));
		const tags = ["What this script publishes as `window.justif`.", "", "@typedef {object} JustifGlobal"];
		members(lit.node.members, "", tags);
		return "/**\n" + tags.map((l) => (l === "" ? " *" : " * " + l)).join("\n") + "\n */";
	}

	function rename(node) {
		const to = renames[node.text];
		if (to === undefined) return;
		const p = node.parent;
		if (ts.isPropertyAccessExpression(p) && p.name === node) return;
		if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === node) return;
		if (ts.isBindingElement(p) && p.propertyName === node) return;
		if (ts.isBindingElement(p) && p.propertyName === undefined && ts.isObjectBindingPattern(p.parent)) {
			edit(node.getStart(sf), node.end, `${node.text}: ${to}`);
			return;
		}
		edit(node.getStart(sf), node.end, to);
	}

	const CASTS = [SK.AsExpression, SK.SatisfiesExpression, SK.TypeAssertionExpression, SK.NonNullExpression];

	// Whether a parenthesized cast stands for an expression that binds as tightly as
	// anything can: a name, or member accesses and calls on one, with no optional chain
	// that the parentheses end (`(a?.b).c` is not `a?.b.c`), and not the callee of `new`
	function bareOperand(paren) {
		let e = paren.expression;
		while (CASTS.includes(e.kind)) e = e.expression;
		if (ts.isNewExpression(paren.parent) && paren.parent.expression === paren) return false;
		for (;;) {
			if (e.kind === SK.Identifier || e.kind === SK.ThisKeyword) return true;
			if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) || ts.isCallExpression(e)) {
				if (e.questionDotToken) return false;
				e = e.expression;
				continue;
			}
			return false;
		}
	}

	const DROPPED = [SK.DeclareKeyword, SK.ReadonlyKeyword, SK.PrivateKeyword, SK.PublicKeyword, SK.ProtectedKeyword, SK.OverrideKeyword, SK.AbstractKeyword];

	function visit(node) {
		switch (node.kind) {
			case SK.InterfaceDeclaration:
			case SK.TypeAliasDeclaration: {
				const doc = docComment(node);
				edit(doc !== null ? doc.pos : node.getStart(sf), node.end, typedef(node, doc));
				return;
			}
			case SK.ModuleDeclaration:
				edit(node.getStart(sf), node.end, globalTypedef(node));
				return;
			case SK.ImportDeclaration:
			case SK.ExportDeclaration: {
				const typeOnly = node.importClause?.isTypeOnly || node.isTypeOnly;
				if (bundle || typeOnly) {
					statement(node);
					return;
				}
				const named = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
				if (named && ts.isNamedImports(named) || named && ts.isNamedExports(named)) {
					const kept = named.elements.filter((e) => !e.isTypeOnly);
					if (kept.length === 0) statement(node);
					else if (kept.length < named.elements.length) edit(named.getStart(sf), named.end, "{ " + kept.map((e) => e.getText(sf)).join(", ") + " }");
				}
				return;
			}
		}
		if (ts.canHaveModifiers(node)) {
			for (const m of ts.getModifiers(node) ?? []) {
				if (m.kind === SK.ExportKeyword ? bundle : DROPPED.includes(m.kind)) {
					let e = m.end;
					while (text[e] === " ") e++;
					edit(m.getStart(sf), e);
				}
			}
		}
		switch (node.kind) {
			case SK.Parameter:
			case SK.VariableDeclaration:
			case SK.PropertyDeclaration:
				if (node.questionToken) edit(node.questionToken.getStart(sf), node.questionToken.end);
				if (node.exclamationToken) edit(node.exclamationToken.getStart(sf), node.exclamationToken.end);
				if (node.type) annotation(node.type);
				break;
			case SK.FunctionDeclaration:
			case SK.FunctionExpression:
			case SK.ArrowFunction:
			case SK.MethodDeclaration:
			case SK.GetAccessor:
			case SK.SetAccessor:
			case SK.Constructor:
				if (!node.body) throw new Error("overload at " + at(node.getStart(sf)));
				if (node.typeParameters) angles(node.typeParameters);
				if (node.type) annotation(node.type);
				break;
			case SK.CallExpression:
			case SK.NewExpression:
			case SK.TaggedTemplateExpression:
			case SK.ExpressionWithTypeArguments:
				if (node.typeArguments) angles(node.typeArguments);
				break;
			case SK.ParenthesizedExpression:
				// `(x as T).y` keeps no reason for its parentheses once `as T` is gone
				if (CASTS.includes(node.expression.kind) && bareOperand(node)) {
					edit(node.getStart(sf), node.getStart(sf) + 1);
					edit(node.end - 1, node.end);
				}
				break;
			case SK.AsExpression:
			case SK.SatisfiesExpression:
				edit(node.expression.end, node.end);
				visit(node.expression);
				return;
			case SK.TypeAssertionExpression:
				edit(node.getStart(sf), node.expression.getStart(sf));
				visit(node.expression);
				return;
			case SK.NonNullExpression:
				edit(node.expression.end, node.end);
				break;
			case SK.ShorthandPropertyAssignment:
				if (renames[node.name.text] !== undefined) {
					edit(node.name.getStart(sf), node.name.end, `${node.name.text}: ${renames[node.name.text]}`);
					return;
				}
				break;
			case SK.Identifier:
				rename(node);
				break;
			case SK.ClassDeclaration:
			case SK.EnumDeclaration:
				throw new Error("unhandled " + SK[node.kind] + " at " + at(node.getStart(sf)));
		}
		ts.forEachChild(node, (child) => {
			if (ts.isTypeNode(child) || child.kind === SK.TypeParameter) return;
			visit(child);
		});
	}

	for (const st of sf.statements) visit(st);

	edits.sort((a, b) => a.s - b.s || a.e - b.e);
	let out = "";
	let p = 0;
	for (const ed of edits) {
		if (ed.s < p) throw new Error("overlapping edits at " + at(ed.s));
		out += text.slice(p, ed.s) + ed.t;
		p = ed.e;
	}
	out += text.slice(p);
	return joinParams(path, out);
}

// Parameter lists that prettier had split one per line, because of their types, go back on
// one line when that line fits
function joinParams(path, text) {
	const sf = parse(path.replace(/\.ts$/, ".js"), text, ts.ScriptKind.JS);
	const edits = [];
	const visit = (node) => {
		if (ts.isFunctionLike(node) && node.parameters && node.parameters.length > 0) {
			let s = node.parameters.pos - 1;
			while (text[s] !== "(") s--;
			let e = node.parameters.end;
			while (text[e] !== ")") e++;
			const inside = text.slice(s + 1, e);
			if (inside.includes("\n") && !/\/[/*]/.test(inside)) {
				const params = node.parameters.map((q) => q.getText(sf));
				if (params.every((q) => !q.includes("\n"))) {
					const lineStart = text.lastIndexOf("\n", s) + 1;
					let lineEnd = text.indexOf("\n", e);
					if (lineEnd < 0) lineEnd = text.length;
					const joined = text.slice(lineStart, s + 1) + params.join(", ") + text.slice(e, lineEnd);
					if (joined.length <= WIDTH) edits.push({ s: s + 1, e, t: params.join(", ") });
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sf);
	edits.sort((a, b) => b.s - a.s);
	for (const ed of edits) text = text.slice(0, ed.s) + ed.t + text.slice(ed.e);
	return text;
}

function tidy(code) {
	return code.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

// Must still parse as JavaScript, and must have no TypeScript left in it
function check(name, code) {
	const sf = parse(name, code, ts.ScriptKind.JS);
	const errors = sf.parseDiagnostics ?? [];
	for (const d of errors.slice(0, 10)) {
		const { line, character } = sf.getLineAndCharacterOfPosition(d.start);
		log("PARSE ERROR", `${name}:${line + 1}:${character + 1}`, ts.flattenDiagnosticMessageText(d.messageText, "\n"));
	}
	// the parser takes types in a .js file without complaint, so look for them
	let left = 0;
	const visit = (node) => {
		const typed = node.type !== undefined && !ts.isJSDoc?.(node) && !ts.isTypeOperatorNode(node) ||
			node.typeParameters !== undefined || node.typeArguments !== undefined || node.questionToken !== undefined && !ts.isConditionalExpression(node) && !ts.isPropertyAccessExpression(node) && !ts.isCallExpression(node) && !ts.isElementAccessExpression(node) ||
			node.exclamationToken !== undefined ||
			[SK.AsExpression, SK.SatisfiesExpression, SK.NonNullExpression, SK.TypeAssertionExpression, SK.InterfaceDeclaration, SK.TypeAliasDeclaration, SK.ModuleDeclaration].includes(node.kind) ||
			ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => ![SK.ExportKeyword, SK.AsyncKeyword, SK.DefaultKeyword, SK.StaticKeyword, SK.ConstKeyword].includes(m.kind));
		if (typed) {
			left++;
			if (left <= 10) {
				const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
				log("TYPE LEFT", `${name}:${line + 1}:${character + 1}`, SK[node.kind], node.getText(sf).slice(0, 60));
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(sf);
	return errors.length + left;
}

async function put(name, code) {
	const res = await fetch("/port/out/" + name, { method: "PUT", body: code });
	if (!res.ok) throw new Error("PUT " + name + " " + res.status);
	log("wrote", name, (code.length / 1024).toFixed(0) + " KiB,", code.split("\n").length, "lines");
}

async function main() {
	const license = (await (await fetch("./upstream/LICENSE")).text()).replace(/\r\n/g, "\n").trim();
	const { files, order } = await graph("auto.ts");
	log("modules:", order.length);
	const parts = [];
	for (const path of order) {
		const body = tidy(strip(path, files.get(path), true));
		if (body === "") continue;
		parts.push(`//#region ${path.replace(/\.ts$/, "")}\n\n${body}\n\n//#endregion`);
	}
	const header = [
		"// Knuth-Plass line breaking and justification for the web, with font expansion, tracking",
		"// and protrusion.",
		"//",
		"// Adapted from justif 0.9.2, https://github.com/lyallcooper/justif, by converting its",
		"// TypeScript source to JavaScript. Each region below was one of its modules. Its licence:",
		"//",
		...license.split("\n").map((l) => (l === "" ? "//" : "// " + l)),
	].join("\n");
	const footer = "// The hyphenation pattern modules in hyphenate/ import createHyphenator from this file\nexport { createHyphenator, justify, unjustify };";
	const bundle = header + "\n\n" + parts.join("\n\n") + "\n\n" + footer + "\n";
	const errors = check("justif.js", bundle);
	await put("justif.js", bundle);

	for (const lang of ["en-gb"]) {
		const path = `hyphenation/${lang}.ts`;
		const text = await source(path);
		let code = tidy(strip(path, { text, sf: parse(path, text) }, false)) + "\n";
		code = code.replace(/from "\.\/liang\.js"/, 'from "../justif.js"');
		check(lang + ".js", code);
		await put(`hyphenate/${lang}.js`, code);
	}
	log(errors === 0 ? "done" : "done, with parse errors");
}

main().catch((e) => log("ERROR", e.stack || e));
