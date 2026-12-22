package generator

import "base:runtime"
import "core:fmt"
import "core:io"
import "core:strconv"
import "core:strings"

// Compare the written section number with the canonical spelling of the next one.
appendix_roman :: proc(number: int) -> string {
	parts :: [?]struct { value: int, digits: string }{
		{1000, "m"}, {900, "cm"}, {500, "d"}, {400, "cd"},
		{100, "c"}, {90, "xc"}, {50, "l"}, {40, "xl"},
		{10, "x"}, {9, "ix"}, {5, "v"}, {4, "iv"}, {1, "i"},
	}
	n := number
	b := strings.builder_make(context.allocator)
	for part in parts {
		for n >= part.value {
			strings.write_string(&b, part.digits)
			n -= part.value
		}
	}
	return strings.to_string(b)
}

// The first line of a file in content/appendix is the title shown in the disclosure.
// The text of each entry uses the same inline Markdown as a margin note.
// ## i. Title opens a section. 1. Text gives a proposition its number and permalink.
// Both sequences start at one. Proposition numbers continue across sections.
// = formula [:: reading] displays a formula alone or beside its explanation.
// > premise, > ⇏ conclusion, and > explanation form a three-line non sequitur.
// A pair of ::: lines encloses the formal argument for the preceding proposition.
// A non sequitur immediately after the closing ::: inherits that argument.
// Blank lines do not count. Each paragraph occupies one line.
// Ordinary [^name] notes use the article preprocessor.
@(require_results)
write_appendix :: proc(w: io.Writer, source, path: string, allocator: runtime.Allocator) -> bool {
	context.allocator = allocator
	md :: proc(s: string) -> string {
		// CommonMark decodes character references in prose.
		html := sidenote_md_to_html(strings.trim_space(s), context.allocator)
		html, _ = strings.replace_all(html, "\u00a0", "&nbsp;")
		return html
	}
	formula :: proc(s: string) -> string {
		html, _ := strings.replace_all(md(s), "⇏", `<span class="gb-nonimp" aria-label="does not imply">⇏</span>`)
		return html
	}
	// Non sequiturs can occur anywhere in the prose, but share one margin per section.
	finish_section :: proc(w: io.Writer, margin: ^strings.Builder) {
		notes := strings.to_string(margin^)
		if notes != "" {
			io.write_string(w, `</div><div class="gb-margin">`+"\n")
			io.write_string(w, notes)
			strings.builder_reset(margin)
		}
		io.write_string(w, "</div></div></details>")
	}

	rest := source
	line_no := 0
	title := ""
	for raw in strings.split_lines_iterator(&rest) {
		line_no += 1
		title = strings.trim_space(raw)
		if title != "" {
			break
		}
	}
	fmt.wprintfln(w, `<details id="appendix">
<summary><span class="gb-stem" aria-hidden="true"></span><span class="gb-label">Appendix — %s<svg class="gb-caret" aria-hidden="true" viewBox="0 0 12 8"><path d="M1 1.5 6 6.5 11 1.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></span><span class="gb-stem" aria-hidden="true"></span></summary>`, md(title))

	margin := strings.builder_make(allocator)
	in_form, in_list := false, false
	section, next_proposition := 0, 1
	proposition, pending_form := 0, 0
	for raw in strings.split_lines_iterator(&rest) {
		line_no += 1
		line := strings.trim_space(raw)
		if line == "" {
			continue
		}
		preceding_form := pending_form
		pending_form = 0
		expr, sep, reading := strings.partition(line, " :: ")
		is_row := strings.has_prefix(line, "= ") && sep != ""
		if in_list && !is_row {
			io.write_string(w, "</dl>\n")
			in_list = false
		}

		is_section := strings.has_prefix(line, "## ")
		is_note := strings.has_prefix(line, "> ")
		if line == ":::" {
			if in_form {
				io.write_string(w, "</div>\n")
				in_form = false
				pending_form, proposition = proposition, 0
			} else {
				if proposition == 0 {
					fmt.eprintfln("No preceding proposition for ::: in appendix %q", title)
					return false
				}
				fmt.wprintfln(w, `<div data-form="%d">`, proposition)
				in_form = true
			}
			continue
		}
		if in_form && (is_section || is_note) {
			fmt.eprintfln("Missing closing ::: in appendix %q before %q", title, line)
			return false
		}
		if is_section {
			number, dot, heading := strings.partition(line[3:], ". ")
			expected := appendix_roman(section + 1)
			if dot == "" || number != expected {
				fmt.eprintfln("%s:%d: expected section '## %s. Title', got %q", path, line_no, expected, line)
				return false
			}
			if section > 0 {
				finish_section(w, &margin)
				io.write_string(w, "\n")
			} else {
				io.write_string(w, `<nav class="gb-views" hidden aria-label="Appendix view">
<button type="button" aria-pressed="true" aria-controls="gb-props">Propositions</button>
<button type="button" aria-pressed="false" aria-controls="gb-fallacies">Non sequiturs</button>
<button type="button" class="gb-expand">Expand all</button>
</nav>
<div class="gb-register" id="gb-props">
`)
			}
			section += 1
			proposition = 0
			fmt.wprintfln(w, `<details><summary><span>%s</span>%s</summary><div class="gb-entry"><div>`, md(number), md(heading))
			continue
		}
		if section == 0 {
			id, dot, _ := strings.partition(line, ". ")
			if _, ok := strconv.parse_int(id); ok && dot != "" {
				fmt.eprintfln("%s:%d: expected a section before proposition %s", path, line_no, id)
				return false
			}
			fmt.wprintfln(w, "<p>%s</p>", md(line))
			continue
		}
		switch {
		case is_note:
			premise := line[2:]
			proof := ""
			if preceding_form != 0 {
				proof = fmt.aprintf(` data-proof="%d"`, preceding_form)
			}
			// Only consume the next two lines if they belong to this note.
			after := rest
			conclusion, _ := strings.split_lines_iterator(&after)
			reason, _ := strings.split_lines_iterator(&after)
			if !strings.has_prefix(conclusion, "> ⇏ ") || !strings.has_prefix(reason, "> ") {
				fmt.eprintfln("Incomplete non sequitur in appendix %q at %q", title, line)
				fmt.wprintfln(w, "<p>%s</p>", md(premise))
				continue
			}
			rest = after
			line_no += 2
			fmt.wprintfln(strings.to_writer(&margin), `<aside%s>
<span class="gb-side-title">Non sequitur</span>
<p>%s</p>
<span class="gb-arrow" aria-label="does not imply">⇏</span>
<p>%s</p>
<p>%s</p>
</aside>`, proof, md(premise), md(strings.trim_prefix(conclusion, "> ⇏ ")), md(strings.trim_prefix(reason, "> ")))
		case is_row:
			if !in_list {
				io.write_string(w, `<dl class="gb-logic">`+"\n")
				in_list = true
			}
			fmt.wprintfln(w, "<dt>%s</dt><dd>%s</dd>", formula(expr[2:]), md(reading))
		case strings.has_prefix(line, "= "):
			fmt.wprintfln(w, `<p class="gb-proof">%s</p>`, formula(line[2:]))
		case:
			id, dot, text := strings.partition(line, ". ")
			if n, ok := strconv.parse_int(id); ok && dot != "" {
				if in_form {
					fmt.eprintfln("Missing closing ::: in appendix %q before proposition %d", title, n)
					return false
				}
				if n != next_proposition || id != fmt.aprintf("%d", next_proposition) {
					fmt.eprintfln("%s:%d: expected proposition %d, got %q", path, line_no, next_proposition, id)
					return false
				}
				next_proposition += 1
				proposition = n
				fmt.wprintfln(w, `<p id="proposition-%d"><a href="#proposition-%d"><em>Proposition %d.</em></a> %s</p>`, n, n, n, md(text))
			} else {
				fmt.wprintfln(w, "<p>%s</p>", md(line))
			}
		}
	}
	if in_list {
		io.write_string(w, "</dl>\n")
	}
	if in_form {
		fmt.eprintfln("Missing closing ::: at the end of appendix %q", title)
		return false
	}
	if section > 0 {
		finish_section(w, &margin)
		io.write_string(w, `</div>
<div id="gb-fallacies" hidden>
<p class="gb-hint"><em>A</em> <span class="gb-nonimp" aria-label="does not imply">⇏</span> <em>B</em> means that <em>B</em> does not follow from <em>A</em> alone. To show this, one case in which <em>A</em> is true and <em>B</em> is false will suffice.</p>
</div>
`)
	}
	// Run before the deferred justif.js module so the second view copies plain paragraphs.
	io.write_string(w, `<div class="abstract-end" aria-hidden="true"><svg width="29" height="26" viewBox="-14.5 -13 29 26" fill="currentColor"><path d="M-13 2 C-7 -3 -3 -5 4 -3 Q10 -2 14 -5 Q10 3 3 3 Q-2 3 -6 1 Q-1 0 3 0 C0 -1 -5 -1 -13 2Z"/></svg></div>
</details>
<script src="/js/appendix.js"></script>
`)
	return true
}
