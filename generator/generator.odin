package generator

import "base:runtime"
import "core:fmt"
import "core:io"
import "core:time"
import "core:slice"
import "core:strings"
import "core:strconv"
import "core:unicode"
import "core:encoding/json"
import "core:encoding/entity"
import "core:mem/virtual"
import "core:os"
import "core:image"
import _ "core:image/jpeg"
import _ "core:image/png"

import cm "vendor:commonmark"

PUBLIC_PREFIX :: "public"
DRAFT_MARKER  :: "<!--draft-->"

CMARK_OPTIONS :: cm.Options{.Unsafe, .Smart}

Website :: struct {
	perm_arena:    virtual.Arena,
	scratch_arena: virtual.Arena,

	perm_allocator:    runtime.Allocator,
	scratch_allocator: runtime.Allocator,

	articles: [dynamic]Article,

	aliases: map[string]string,

	series: map[string]^Series,
}

Article :: struct {
	title:       string,
	url:         string,
	date:        string,
	description: string,

	year, month, day: int,
	part:             int,  // where it comes in its series, or 0 to go by its date
	preface:          bool, // comes before Part 1 of its series, and is only listed on the page of that series
	image:            string,
	series:           string, // the name of the series it is part of, if any

	summary: string,
}

Series :: struct {
	name:       string,
	url_name:   string,
	articles:   [dynamic]Article,
	using info: Series_Info,
}

// What a series may say about itself, in content/series/<its name as in its URL>.json
Series_Info :: struct {
	title:  string, // its name as set at the top of its page, in Markdown, where that is more than the name
	image:  string, // the picture for a link to the series, e.g. "/images/name.png" at 1200x630
	wide:   string, // a wide picture which the title is set on, on its page and in the list of every series
	small:  string, // a smaller copy of the wide picture, for the list of every series, where it is shown small
	focus:  string, // the place in the wide picture to keep in view where it is cropped, as CSS has it: "50% 30%"
	credit: string, // what the wide picture is, in Markdown
}

Archetype :: struct {
	title:       string,
	description: string,
	slug:        string,
	author:      string,
	date:        string,
	categories:  []string,
	tags:        []string,
	aliases:     []string,
	series:      []string,
	margins:     string, // "right" (the default) or "both"
	tables:      string, // "boxed" (the default) or "ruled" (the default with "both" margins)
	paragraphs:  string, // "spaced" (the default) or "indented"
	appendix:    string, // optional filename in content/appendix, e.g. "myth-of-the-ideal.appendix"
	image:       string, // the picture for a link to the article, e.g. "/images/name.png" at 1200x630
	image_alt:   string, // what that picture shows, for anyone who cannot see it, or else its title is used
	part:        int,    // where it comes in its series, for parts which share a date
	contents:    bool,   // list its sections under its TL;DR
	preface:     bool,   // the preface to its series: no part number, and left out of the list of articles and the feed
	draft:       bool,   // built to /draft/<slug>/ (which git ignores) and linked from nowhere, until this is taken out

	year, month, day: int `json:"-"`,
}

add_article :: proc(website: ^Website, url: string, a: Archetype, summary: string) -> Article {
	allocator := website.perm_allocator
	a := Article{
		title       = strings.clone(a.title, allocator),
		url         = strings.clone(strings.trim_suffix(url, "index.html"), allocator),
		date        = fmt.aprintf("%04d-%02d-%02d", a.year, a.month, a.day, allocator=allocator),
		description = strings.clone(a.description, allocator),
		summary     = strings.clone(summary, allocator),
		year        = a.year,
		month       = a.month,
		day         = a.day,
		part        = a.part,
		preface     = a.preface,
		image       = strings.clone(a.image, allocator),
		series      = strings.clone(a.series[0], allocator) if len(a.series) != 0 else "",
	}
	append(&website.articles, a)
	return a
}

@(require_results)
validate_archetype :: proc(a: ^Archetype, allocator: runtime.Allocator) -> bool {
	@(require_results)
	validate_date :: proc(date: string, a: ^Archetype) -> (y, m, d: int, ok: bool) {
		if date == "" {
			fmt.eprintln("Date is empty", a)
			return
		}
		if len(date) != 10 || date[4] != '-' || date[7] != '-' {
			fmt.eprintln("Date not in YYYY-MM-DD format", a)
			return
		}

		year  := date[0:4]
		month := date[5:7]
		day   := date[8:10]

		y = strconv.parse_int(year)  or_return
		m = strconv.parse_int(month) or_return
		d = strconv.parse_int(day)   or_return
		ok = true
		return
	}

	valid_date: bool
	a.year, a.month, a.day, valid_date = validate_date(a.date, a)
	if !valid_date {
		fmt.eprintln("Invalid date", a.date)
		return false
	}

	if a.title == "" {
		fmt.eprintln("Missing title")
		return false
	}

	if a.slug == "" {
		slug := strings.to_lower(a.title, allocator)
		slug, _ = strings.replace_all(slug, " ", "-", allocator)

		a.slug = slug
	}

	if strings.has_suffix(a.slug, ".html") {
		fmt.eprintln("slug cannot end with .html")
		return false
	}

	if a.author == "" {
		a.author = "Ginger Bill"
	}

	if a.margins == "" {
		a.margins = "right"
	}

	if a.tables == "" {
		a.tables = "ruled" if a.margins == "both" else "boxed"
	}

	return true
}

// The start of a description, as much as there is room for: whole sentences if they fit, else whole words and "…".
// It is cut only at a space, so never in the middle of a character or an entity
@(require_results)
short_description :: proc(text: string, max_len := 200) -> (short, ellipsis: string) {
	text := strings.trim_space(text)
	if len(text) <= max_len {
		return text, ""
	}
	end := 0
	for i in 1..<max_len {
		if text[i] == ' ' && strings.index_byte(".?!", text[i-1]) >= 0 {
			end = i
		}
	}
	// a sentence as short as "n.b." says too little to stand alone
	if end >= 40 {
		return text[:end], ""
	}
	end = strings.last_index_byte(text[:max_len], ' ')
	return strings.trim_right(text[:max(end, 0)], ",;:"), "…"
}

// the size of a picture in public/, read from its header without decoding the rest of it
@(require_results)
image_size :: proc(path: string) -> (width, height: int, ok: bool) {
	img, err := image.load_from_file(strings.concatenate({PUBLIC_PREFIX, path}, context.temp_allocator), {.info})
	if err != nil {
		fmt.eprintln("Could not read the size of", path, err)
		return
	}
	defer image.destroy(img)
	return img.width, img.height, true
}

// info is an article or series for a page which is shown with a description when it is linked to, else only the title of the page.
// url is where the page is, and series what starts its description, if it is part of a series
write_header :: proc(w: io.Writer, info: union{Archetype, string}, abstract := "", url := "", series := "") {
	SITE :: "https://www.gingerbill.org"

	io.write_string(w, #load("header-01.html", string))

	#partial switch v in info {
	case Archetype:
		subtitle := strings.trim_space(v.description)
		desc, ellipsis := short_description(subtitle if subtitle != "" else abstract)

		// a page with no picture of its own is shown with the logo, and as a small card rather than a large one
		image := v.image if v.image != "" else "/apple-touch-icon.png"
		alt   := v.image_alt
		if alt == "" {
			// every picture made for an article or series has its title written on it
			alt = v.title if v.image != "" else "gingerBill"
		}

		if desc != "" {
			fmt.wprintfln(w, `<meta name="description" content="%s%s%s" />`, series, desc, ellipsis)
			fmt.wprintfln(w, `<meta name="twitter:description" content="%s%s%s" />`, series, desc, ellipsis)
			fmt.wprintfln(w, `<meta property="og:description" content="%s%s%s" />`, series, desc, ellipsis)
		}
		if url != "" {
			fmt.wprintfln(w, `<link rel="canonical" href="%s%s" />`, SITE, url)
			fmt.wprintfln(w, `<meta property="og:url" content="%s%s" />`, SITE, url)
		}
		fmt.wprintfln(w, `<meta property="og:site_name" content="gingerBill" />`)
		fmt.wprintfln(w, `<meta property="og:locale" content="en_GB" />`)
		// "twitter:" is read by X, and "og:" by nearly everything else
		fmt.wprintfln(w, `<meta name="twitter:card" content="%s" />`, "summary_large_image" if v.image != "" else "summary")
		fmt.wprintfln(w, `<meta name="twitter:site" content="@TheGingerBill" />`)
		fmt.wprintfln(w, `<meta name="twitter:creator" content="@TheGingerBill" />`)
		fmt.wprintfln(w, `<meta name="twitter:title" content="%s" />`, v.title)
		fmt.wprintfln(w, `<meta name="twitter:image" content="%s%s" />`, SITE, image)
		fmt.wprintfln(w, `<meta name="twitter:image:alt" content="%s" />`, alt)
		fmt.wprintfln(w, `<meta property="og:title" content="%s" />`, v.title)
		fmt.wprintfln(w, `<meta property="og:image" content="%s%s" />`, SITE, image)
		// with its size given, Facebook shows the picture on the first share of a page rather than only after it has fetched it
		if width, height, ok := image_size(image); ok {
			fmt.wprintfln(w, `<meta property="og:image:width" content="%d" />`, width)
			fmt.wprintfln(w, `<meta property="og:image:height" content="%d" />`, height)
		}
		fmt.wprintfln(w, `<meta property="og:image:alt" content="%s" />`, alt)
		// a series is given as a page of its own, with no date
		if v.slug != "" {
			fmt.wprintfln(w, `<meta property="og:type" content="article" />`)
			fmt.wprintfln(w, `<meta property="article:published_time" content="%s" />`, v.date)
		} else {
			fmt.wprintfln(w, `<meta property="og:type" content="website" />`)
		}
	}

	switch v in info {
	case Archetype: fmt.wprintf    (w, ` <title>%s - gingerBill</title>`+"\n", v.title)
	case string:    fmt.wprintf    (w, ` <title>%s</title>`+"\n", v)
	case:           io.write_string(w, ` <title>gingerBill</title>`+"\n")
	}

	io.write_string(w, #load("header-02.html", string))
}


write_footer :: proc(w: io.Writer) {
	fmt.wprintf(w, `<footer>© 2007–%04d Ginger Bill</footer>`+"\n", time.year(time.now()))
	io.write_string(w, #load("footer.html", string))
}

sidenote_md_to_html :: proc(text: string, allocator: runtime.Allocator) -> string {
	html := cm.markdown_to_html_from_string(text, CMARK_OPTIONS)
	defer cm.free_string(html)

	if html == "" {
		return ""
	}

	body := strings.trim_space(html)
	if strings.has_prefix(body, "<p>") && strings.has_suffix(body, "</p>") {
		body = body[3:len(html)-5]
	}

	return strings.clone(body, allocator)
}

// A margin note's HTML goes into its paragraph before the paragraph is turned into HTML,
// which means the text between its tags is read as Markdown a second time. A note written
// in Markdown has already been read once, so the characters which would be read again (a `_`
// in a <code> would open an emphasis, and a `...` would become an ellipsis) are written as
// references. A note written as an HTML block is passed through as it is, and it still needs
// that second reading.
margin_note_to_html :: proc(text: string, allocator: runtime.Allocator) -> string {
	html := cm.markdown_to_html_from_string(text, CMARK_OPTIONS)
	defer cm.free_string(html)

	body := strings.trim_space(html)
	if !strings.has_prefix(body, "<p>") || !strings.has_suffix(body, "</p>") {
		return strings.clone(body, allocator)
	}
	body = body[len("<p>"):len(body)-len("</p>")]

	b := strings.builder_make(allocator)
	in_tag := false
	for c, i in transmute([]u8)body {
		// the first reading has already made the quotes, dashes, and ellipses of the prose
		// typographic, so any `'`, `--`, or `...` still here is in code
		in_run := (c == '.' || c == '-') &&
		          ((i > 0 && body[i-1] == c) || (i+1 < len(body) && body[i+1] == c))
		switch {
		case in_tag:
			strings.write_byte(&b, c)
			in_tag = c != '>'
		case c == '<':
			strings.write_byte(&b, c)
			in_tag = true
		case strings.index_byte("\\`*_[]'", c) >= 0, in_run:
			fmt.sbprintf(&b, "&#%d;", c)
		case:
			strings.write_byte(&b, c)
		}
	}
	return strings.to_string(b)
}

// The sections of an article as a list of links to them, which relies on render_html
// giving each heading an id. The sections are the <h2>s, or the <h1>s in an article which
// uses # for its sections (as the older articles of a series do).
write_contents :: proc(w: io.Writer, html: string) {
	OPEN, CLOSE := `<h2 id="`, `</h2`
	if strings.contains(html, `<h1 id="`) {
		OPEN, CLOSE = `<h1 id="`, `</h1`
	}

	io.write_string(w, `<nav class="contents">`+"\n"+`<p>Contents</p>`+"\n"+`<ol>`+"\n")
	rest := html
	for start := strings.index(rest, OPEN); start >= 0; start = strings.index(rest, OPEN) {
		id, _, after := strings.partition(rest[start+len(OPEN):], `">`)
		title: string
		title, _, rest = strings.partition(after, CLOSE)
		fmt.wprintfln(w, `<li><a href="#%s">%s</a></li>`, id, title)
	}
	io.write_string(w, `</ol>`+"\n"+`</nav>`+"\n")
}

@(require_results)
build_article :: proc(website: ^Website, fi: os.File_Info, archetype: Archetype, html, summary, abstract: string) -> bool {
	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	page_url := fmt.aprintf("/article/%04d/%02d/%02d/%s/", archetype.year, archetype.month, archetype.day, archetype.slug, allocator=website.scratch_allocator)
	if archetype.draft {
		page_url = fmt.aprintf("/draft/%s/", archetype.slug, allocator=website.scratch_allocator)
	}
	// the description of a part of a series starts with which part it is. Which part that is is only known once
	// every article is read, so it leaves a comment behind, which build_series fills in
	series := ""
	if len(archetype.series) != 0 && !archetype.draft {
		if archetype.preface {
			series = fmt.aprintf("Preface to %s. ", archetype.series[0], allocator=website.scratch_allocator)
		} else {
			series = fmt.aprintf("<!--series-description:%s-->", series_url_name(archetype.series[0], website.scratch_allocator), allocator=website.scratch_allocator)
		}
	}
	write_header(w, archetype, abstract, page_url, series)

	if archetype.draft {
		// the pre-push hook looks for this, so that a draft cannot be pushed by mistake
		io.write_string(w, DRAFT_MARKER+"\n")
	}
	paragraphs := " paragraphs-indented" if archetype.paragraphs == "indented" else ""
	fmt.wprintfln(w, `<main class="margins-%s tables-%s%s"><article class="article-meta">`, archetype.margins, archetype.tables, paragraphs)
	{
		io.write_string(w, `<header>`+"\n")
		defer io.write_string(w, `</header>`+"\n")

		io.write_string(w, "<h1>")
		io.write_string(w, sidenote_md_to_html(archetype.title, website.scratch_allocator))
		io.write_string(w, "</h1>\n\n")

		if archetype.description != "" {
			io.write_string(w, "<h2>")
			io.write_string(w, archetype.description)
			io.write_string(w, "</h2>\n\n")
		}

		io.write_string(w, `<div class="info" id="article-info">`+"\n")
		defer io.write_string(w, `</div>`+"\n")

		for series in archetype.series {
			series_url := series_url_name(series, website.scratch_allocator)
			if archetype.draft {
				// a draft is not put into its series, so nothing will come back to fill its part in
				what := "Draft of the preface to" if archetype.preface else "Draft in"
				if !archetype.preface && archetype.part != 0 {
					what = fmt.aprintf("Draft of Part %d of", archetype.part, allocator=website.scratch_allocator)
				}
				fmt.wprintfln(w, `<p><span class="series">%s</span> <a href="/series/%s">%s</a></p>`, what, series_url, series)
				continue
			}
			if archetype.preface {
				fmt.wprintfln(w, `<p><span class="series">Preface to</span> <a href="/series/%s">%s</a></p>`, series_url, series)
				continue
			}
			// build_series replaces the comment and the word with the part that this article is
			fmt.wprintfln(w, `<p><span class="series"><!--series-part:%s-->Series:</span> <a href="/series/%s">%s</a></p>`, series_url, series_url, series)
		}

		fmt.wprintfln(w, `<p><span class="date">%s</span></p>`, archetype.date)
		// where the article is, for a printed copy of it
		fmt.wprintfln(w, `<p class="print-url">www.gingerbill.org%s</p>`, page_url)
		if archetype.author != "Ginger Bill" {
			fmt.wprintfln(w, `<p><span class="series">Author:</span> <span class="author">%s</span></p>`, archetype.author)
		}
	}

	if archetype.contents {
		// under the rule which ends the TL;DR, or above everything in an article with no rule
		intro, rule, body := strings.partition(html, "<hr />\n")
		if rule == "" {
			intro, body = "", html
		}
		io.write_string(w, intro)
		io.write_string(w, rule)
		write_contents(w, html)
		io.write_string(w, body)
	} else {
		io.write_string(w, html)
	}
	if archetype.appendix != "" {
		if strings.index_any(archetype.appendix, "/\\:") >= 0 || archetype.appendix == "." || archetype.appendix == ".." {
			fmt.eprintfln("Expected an appendix filename in %q, got %q", fi.name, archetype.appendix)
			return false
		}
		path := fmt.aprintf("content/appendix/%s", archetype.appendix, allocator=website.scratch_allocator)
		data, err := os.read_entire_file(path, website.scratch_allocator)
		if err != nil {
			fmt.eprintfln("Could not read appendix %q for %q: %v", path, fi.name, err)
			return false
		}
		appendix := string(data)
		if strings.trim_space(appendix) == "" {
			fmt.eprintfln("Empty appendix %q for %q", path, fi.name)
			return false
		}
		// Process named notes separately so the appendix has its own numbering.
		appendix = preprocessor_pass_over_article(website, appendix)
		write_appendix(w, appendix, path, website.scratch_allocator) or_return
	}
	for series in archetype.series {
		if archetype.draft {
			break
		}
		series_url := series_url_name(series, website.scratch_allocator)
		fmt.wprintfln(w, `<!--series-nav:%s-->`, series_url)
	}
	io.write_string(w, `</article></main>`+"\n")

	write_footer(w)

	path := fmt.aprintf(PUBLIC_PREFIX+"/article/%04d/%02d/%02d/%s/index.html", archetype.year, archetype.month, archetype.day, archetype.slug, allocator=website.scratch_allocator)
	if archetype.draft {
		// A draft is only a page to read locally. It is not an article yet, so it is in no list,
		// feed or series, and the page it would have as an article is removed if it was ever built
		_ = os.remove(path)
		path = fmt.aprintf(PUBLIC_PREFIX+"/draft/%s/index.html", archetype.slug, allocator=website.scratch_allocator)
		dir, _ := os.split_path(path)
		_ = os.make_directory_all(dir)
		fmt.println("[draft]   ", path[len(PUBLIC_PREFIX):len(path)-len("index.html")])
		return os.write_entire_file(path, strings.to_string(b)) == nil
	}
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	url := path[len(PUBLIC_PREFIX):]
	article := add_article(website, url, archetype, summary)

	for alias in archetype.aliases {
		from := strings.clone(alias, website.perm_allocator)
		to   := strings.clone(url, website.perm_allocator)
		to = to[:len(to)-len("index.html")]
		website.aliases[from] = to
	}

	for series in archetype.series {
		if series not_in website.series {
			name := strings.clone(series, website.perm_allocator)
			s := new(Series)
			s.name = name
			s.url_name = series_url_name(series, website.perm_allocator)
			if data, err := os.read_entire_file(fmt.aprintf("content/series/%s.json", s.url_name, allocator=website.scratch_allocator), website.scratch_allocator); err == nil {
				json.unmarshal_string(string(data), &s.info, .JSON5, website.perm_allocator)
			}
			website.series[name] = s

		}

		s := website.series[series]
		append(&s.articles, article)
	}

	return os.write_entire_file(path, strings.to_string(b)) == nil
}


/*
	Handle Margin Notes
*/
preprocessor_pass_over_article :: proc(website: ^Website, text: string) -> string {
	Margin_Note :: struct {
		label:  string,
		desc:   string,
		number: int,  // shared by every reference to the same label
		repeat: bool, // not the first reference to its label
		block:  int,
	}

	@(require_results)
	starts_block :: proc(line: string) -> bool {
		switch line[0] {
		case '>', '|', '#':
			return true
		case '-', '*', '+':
			return len(line) > 1 && line[1] == ' '
		case '[':
			return strings.has_prefix(line, "[^")
		case '0'..='9':
			i := strings.index_proc(line, proc(r: rune) -> bool { return r < '0' || r > '9' })
			return i > 0 && strings.has_prefix(line[i:], ". ")
		}
		return false
	}

	@(require_results)
	block_of :: proc(text: string, offset: int) -> (block: int) {
		after_blank := true
		for line_start := 0; line_start <= offset; /**/ {
			line_end := strings.index_byte(text[line_start:], '\n')
			line_end = len(text) if line_end < 0 else line_start+line_end
			line := strings.trim_space(text[line_start:line_end])
			if line == "" {
				after_blank = true
			} else {
				if after_blank || starts_block(line) {
					block += 1
				}
				after_blank = false
			}
			line_start = line_end+1
		}
		return
	}

	@(require_results)
	find_margin_notes :: proc(website: ^Website, text: string) -> (margin_notes: [dynamic]Margin_Note) {
		original := text
		text := text

		margin_notes = make([dynamic]Margin_Note, website.scratch_allocator)

		labels := 0

		for len(text) > 0 {
			i := strings.index(text, "[^")
			if i < 0 {
				break
			}
			offset := len(original) - len(text) + i

			margin_note_text := text[i+2:]

			i = strings.index(margin_note_text, "]")
			if i == 0 {
				text = margin_note_text[i+1:]
				continue
			}
			assert(i > 0, "invalid margin_note syntax")
			margin_note_label := margin_note_text[:i]
			if i+1 < len(margin_note_text) && margin_note_text[i+1] == ':' {
				j := strings.index(margin_note_text, "\n")
				if j < 0 {
					j = len(margin_note_text)
				}

				margin_note_desc := strings.trim_space(margin_note_text[i+2:j])
				text = margin_note_text[j:]

				for &f in margin_notes {
					if f.label == margin_note_label {
						f.desc = margin_note_desc
					}
				}
			} else {
				text = margin_note_text[i+1:]

				// a repeated reference keeps the number and the text of the first one
				note := Margin_Note{label = margin_note_label, block = block_of(original, offset)}
				for f in margin_notes {
					if f.label == margin_note_label {
						note.number, note.desc, note.repeat = f.number, f.desc, true
						break
					}
				}
				if !note.repeat {
					labels += 1
					note.number = labels
				}
				append(&margin_notes, note)
			}
		}

		return
	}

	// as in books, punctuation goes before the margin note numbers rather than after them:
	// `word[^a][^b].` becomes `word.[^a][^b]`
	@(require_results)
	hoist_punctuation :: proc(website: ^Website, text: string) -> string {
		text := text

		b := strings.builder_make(website.scratch_allocator)

		for len(text) > 0 {
			i := strings.index(text, "[^")
			if i < 0 {
				break
			}

			// the end of the run of adjacent margin note references
			end := i
			for strings.has_prefix(text[end:], "[^") {
				j := strings.index_byte(text[end:], ']')
				if j < 0 {
					break
				}
				end += j+1
			}
			if end == i {
				break
			}

			// ':' is never moved since `[^a]:` is a margin note definition,
			// and a reference after a space has no word to move the punctuation onto
			p := end
			if i > 0 && !unicode.is_space(rune(text[i-1])) {
				for p < len(text) && strings.index_byte(".,;!?", text[p]) >= 0 {
					p += 1
				}
			}

			strings.write_string(&b, text[:i])
			strings.write_string(&b, text[end:p])
			strings.write_string(&b, text[i:end])
			text = text[p:]
		}
		strings.write_string(&b, text)

		return strings.to_string(b)
	}

	text := hoist_punctuation(website, text)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	margin_notes := find_margin_notes(website, text)

	margin_notes_used := 0

	// adjacent margin notes (e.g. `[^a][^b]`) are separated with ", " rather than a space
	follows_margin_note := false

	for len(text) > 0 {
		YOUTUBE_PREFIX :: "@@youtube:"

		footnote_index := strings.index(text, "[^")
		youtube_index := strings.index(text, YOUTUBE_PREFIX)

		if footnote_index >= 0 && youtube_index >= 0 {
			if youtube_index < footnote_index {
				footnote_index = -1
			} else {
				youtube_index = -1
			}
		}

		switch {
		case footnote_index >= 0:
			follows := follows_margin_note
			follows_margin_note = false

			i := footnote_index
			io.write_string(w, text[:i])

			margin_note_text := text[i+2:]

			i = strings.index(margin_note_text, "]")
			if i == 0 {
				io.write_string(w, "[^]")
				text = margin_note_text[i+1:]
				continue
			}
			assert(i > 0, "invalid margin_note syntax")
			margin_note_label := margin_note_text[:i]
			if i+1 < len(margin_note_text) && margin_note_text[i+1] == ':' {
				j := strings.index(margin_note_text, "\n")
				if j < 0 {
					j = len(margin_note_text)
				}
				text = margin_note_text[j:]

			} else {
				text = margin_note_text[i+1:]
				precedes := strings.has_prefix(text, "[^")

				index := margin_notes_used
				margin_notes_used += 1
				f := margin_notes[index]
				assert(f.label == margin_note_label)

				if follows {
					fmt.wprintf(w, `<label class="sidenote-number" tabindex="0"><sup>,&nbsp;%d</sup></label>`, f.number)
				} else {
					fmt.wprintf(w, `&#8288;<label class="sidenote-number" tabindex="0"><sup>%d</sup></label>`, f.number)
				}

				// each note goes in the margin beside its own number. A repeat is only shown
				// where the notes open inline, as its note is not beside it, and a note
				// referenced twice in one block is shown once
				shown := false
				for g in margin_notes[:index] {
					if g.block == f.block && g.number == f.number {
						shown = true
						break
					}
				}
				if !shown {
					fmt.wprintf(w, `<span class="sidenote%s" tabindex="-1"><span class="sidenote-mark">%d</span> %s</span>`, " sidenote-repeat" if f.repeat else "", f.number, margin_note_to_html(f.desc, website.scratch_allocator))
				}
				follows_margin_note = precedes
			}
			continue
		case youtube_index >= 0:
			i := youtube_index
			io.write_string(w, text[:i])

			link := text[i:]
			i = strings.index(link, "\n")
			if i < 0 { i = len(link) }
			text = link[i:]
			link = link[len(YOUTUBE_PREFIX):i]

			io.write_string(w, `<div class="youtube"><iframe width="560" height="315" src="https://www.youtube.com/embed/`)
			io.write_string(w, link)
			io.write_string(w, `" frameborder="0" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div><br>`+"\n")
			continue
		}
		io.write_string(w, text)
		break
	}

	fmt.assertf(margin_notes_used == len(margin_notes), "%v vs %v %v", margin_notes_used, len(margin_notes), margin_notes)

	return strings.to_string(b)
}

/*
	Handle Tables

	| Head | Head |
	|------|------|
	| Cell | Cell |
*/
tables_to_html :: proc(website: ^Website, text: string) -> string {
	@(require_results)
	is_row :: proc(line: string) -> bool {
		return strings.has_prefix(strings.trim_space(line), "|")
	}

	@(require_results)
	is_separator :: proc(line: string) -> bool {
		line := strings.trim_space(line)
		return strings.has_prefix(line, "|") && strings.contains(line, "-") && strings.trim(line, "|-: ") == ""
	}

	@(require_results)
	trim_row :: proc(line: string) -> string {
		line := strings.trim_space(line)
		line = strings.trim_prefix(line, "|")
		line = strings.trim_suffix(line, "|")
		return line
	}

	// a column whose separator cell is `---:` is aligned to the right, as it is in any other markdown
	write_row :: proc(website: ^Website, w: io.Writer, line, separator, tag: string) {
		cells  := trim_row(line)
		aligns := trim_row(separator)

		io.write_string(w, "<tr>")
		for cell in strings.split_iterator(&cells, "|") {
			align, _ := strings.split_iterator(&aligns, "|")
			align = strings.trim_space(align)
			class := ` class="right"` if strings.has_suffix(align, ":") && !strings.has_prefix(align, ":") else ""
			fmt.wprintf(w, "<%s%s>%s</%s>", tag, class, sidenote_md_to_html(strings.trim_space(cell), website.scratch_allocator), tag)
		}
		io.write_string(w, "</tr>\n")
	}

	text := text

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	for line in strings.split_lines_iterator(&text) {
		separator, _, _ := strings.partition(text, "\n")
		if !is_row(line) || !is_separator(separator) {
			io.write_string(w, line)
			io.write_string(w, "\n")
			continue
		}

		io.write_string(w, "<table>\n<thead>\n")
		write_row(website, w, line, separator, "th")
		io.write_string(w, "</thead>\n<tbody>\n")

		_, _ = strings.split_lines_iterator(&text) // the separator
		for {
			row, _, _ := strings.partition(text, "\n")
			is_row(row) or_break
			write_row(website, w, row, separator, "td")
			_, _ = strings.split_lines_iterator(&text)
		}
		io.write_string(w, "</tbody>\n</table>\n")
	}

	return strings.to_string(b)
}

@(require_results)
handle_article :: proc(website: ^Website, fi: os.File_Info) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	data, err := os.read_entire_file(fi.fullpath, website.scratch_allocator)
	if err != nil {
		return false
	}
	text := string(data)

	fmt.println("[building]", fi.name)

	if !strings.has_prefix(text, "---") {
		fmt.eprintfln("Missing Archetype for %q", fi.fullpath)
		n := min(20, len(text))
		fmt.eprintfln("Text starts with ", text[:n])
		return false
	}

	text = text[3:]
	archetype_end_text := "---\n"

	archetype_end := strings.index(text, archetype_end_text)
	if archetype_end < 0 {
		archetype_end_text = "---\r\n"
		archetype_end = strings.index(text, archetype_end_text)
	}

	if archetype_end < 0 {
		fmt.eprintln("Missing paired --- for Archetype for %q", fi.fullpath)
		return false
	}

	archetype: Archetype
	json.unmarshal_string(text[:archetype_end], &archetype, .JSON5, website.scratch_allocator)
	validate_archetype(&archetype, website.scratch_allocator) or_return

	article := strings.trim_space(text[archetype_end+len(archetype_end_text):])
	article = preprocessor_pass_over_article(website, article)
	article = tables_to_html(website, article)


	article_html := render_html(&website.scratch_arena, article)
	article_html  = add_dark_sources(website, article_html)

	summary, abstract := render_summary(&website.scratch_arena, article)

	return build_article(website, fi, archetype, article_html, summary, abstract)
}

// The name of a series as it is in its URL. It is always the allocator's to keep:
// strings.replace_all gives back the string it was given if it has nothing to replace
@(require_results)
series_url_name :: proc(name: string, allocator: runtime.Allocator) -> string {
	url_name, _ := strings.replace_all(strings.to_lower(name, allocator), " ", "-", allocator)
	return url_name
}

// The parts of a series in their order, after its preface
sort_series :: proc(series: ^Series) {
	slice.sort_by(series.articles[:], proc(a, b: Article) -> bool {
		if a.preface != b.preface {
			return a.preface
		}
		return a.part < b.part if a.part != b.part else a.date < b.date
	})
}

// How many parts a series has, and the part of it which an article is, once the series is in order.
// A preface is not a part
@(require_results)
series_parts :: proc(series: ^Series, url := "") -> (count, part: int) {
	for article in series.articles {
		if article.preface {
			continue
		}
		count += 1
		if article.url == url {
			part = article.part if article.part != 0 else count
		}
	}
	return
}

@(require_results)
series_count :: proc(website: ^Website, series: ^Series) -> string {
	count, _ := series_parts(series)
	return fmt.aprintf("A series in %d part%s", count, "" if count == 1 else "s", allocator=website.scratch_allocator)
}

// How the wide picture of a series, or the smaller copy of it, is written, wherever it is shown
@(require_results)
series_picture :: proc(website: ^Website, series: ^Series, src: string) -> string {
	if src == "" {
		return ""
	}
	focus := series.focus if series.focus != "" else "50% 50%"
	return fmt.aprintf(`<img src="%s" alt="" style="object-position: %s">`, src, focus, allocator=website.scratch_allocator)
}

// Every series as a panel, the one with the newest part first: its name and how long it is, set on its picture if it has one
build_series_listing :: proc(website: ^Website, w: io.Writer) {
	if len(website.series) == 0 {
		return
	}

	all := make([dynamic]^Series, website.scratch_allocator)
	for _, series in website.series {
		sort_series(series)
		append(&all, series)
	}
	slice.sort_by(all[:], proc(a, b: ^Series) -> bool {
		return slice.last(a.articles[:]).date > slice.last(b.articles[:]).date
	})

	io.write_string(w, "<h1>Series</h1>\n\n"+`<div class="series-panels">`+"\n")
	for series in all {
		first, last := series.articles[0], slice.last(series.articles[:])
		years := fmt.aprintf("%d", first.year, allocator=website.scratch_allocator)
		if first.year != last.year {
			years = fmt.aprintf("%d–%d", first.year, last.year, allocator=website.scratch_allocator)
		}
		fmt.wprintf(w, "\t"+`<a href="/series/%s"%s>%s<b>%s</b><span>%s, %s</span></a>`+"\n",
			series.url_name, "" if series.wide != "" else ` class="plain"`, series_picture(website, series, series.small if series.small != "" else series.wide),
			sidenote_md_to_html(series.title if series.title != "" else series.name, website.scratch_allocator),
			series_count(website, series), years,
		)
	}
	io.write_string(w, "</div>\n\n")
}

build_article_listing :: proc(website: ^Website, w: io.Writer) {
	build_series_listing(website, w)

	io.write_string(w, "<h1>Articles</h1>\n\n")

	io.write_string(w, `<ul class="articles">`+"\n")

	#reverse for article in website.articles {
		if article.preface {
			continue
		}
		io.write_string(w, "\t<li>")
		fmt.wprintf(w, `<a href="%s">%s</a>`+"\n", article.url, sidenote_md_to_html(article.title, website.scratch_allocator))
		if series, ok := website.series[article.series]; ok {
			_, part := series_parts(series, article.url)
			fmt.wprintf(w, `<p class="part">Part %d of <a href="/series/%s">%s</a></p>`+"\n", part, series.url_name, series.name)
		}
		if article.description != "" {
			fmt.wprintf(w, `<p class="description">%s</p>`+"\n", article.description)
		}
		fmt.wprintf(w, `<p class="date">%s</p>`+"\n", article.date)
		io.write_string(w, "</li>\n")
	}

	io.write_string(w, `</ul>`+"\n")
}

@(require_results)
build_article_index :: proc(website: ^Website) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	write_header(w, "Articles - gingerBill")

	build_article_listing(website, w)

	write_footer(w)

	s := strings.to_string(b)

	path := fmt.aprintf(PUBLIC_PREFIX+"/article/index.html", allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, s) == nil
}


@(require_results)
build_rss_feed :: proc(website: ^Website) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	{
		io.write_string(w, `<?xml version="1.0" encoding="UTF-8" ?>`+"\n")
		io.write_string(w, `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`+"\n")
		defer io.write_string(w, `</rss>`+"\n")

		io.write_string(w, "<channel>\n")
		defer io.write_string(w, "</channel>\n")

		io.write_string(w, "\t<atom:link href=\"https://www.gingerbill.org/article/index.xml\" rel=\"self\" type=\"application/rss+xml\" />\n")

		io.write_string(w, "\t<title>gingerBill - Articles</title>\n")
		io.write_string(w, "\t<link>https://www.gingerbill.org/article/</link>\n")
		io.write_string(w, "\t<description>Articles by gingerBill</description>\n")

		#reverse for article in website.articles {
			if article.preface {
				continue
			}
			io.write_string(w, "\t<item>\n")
			defer io.write_string(w, "\t</item>\n")


			io.write_string(w, "\t\t<title>")
			title, _ := entity.escape_html(strings.trim_space(article.title), website.scratch_allocator)
			io.write_string(w, title)
			io.write_string(w, "</title>\n")
			io.write_string(w, "\t\t<link>")
			io.write_string(w, "https://www.gingerbill.org")
			io.write_string(w, article.url)
			io.write_string(w, "</link>\n")

			io.write_string(w, "\t\t<guid>")
			io.write_string(w, "https://www.gingerbill.org")
			io.write_string(w, article.url)
			io.write_string(w, "</guid>\n")

			io.write_string(w, "\t\t<pubDate>")
			{
				year, m, d := article.year, article.month, article.day
				t, _ := time.components_to_time(year, m, d, 9, 0, 0, 0)
				day := time.weekday(t)
				mon := time.month(t)

				switch day {
				case .Sunday:    io.write_string(w, "Sun, ")
				case .Monday:    io.write_string(w, "Mon, ")
				case .Tuesday:   io.write_string(w, "Tue, ")
				case .Wednesday: io.write_string(w, "Wed, ")
				case .Thursday:  io.write_string(w, "Thu, ")
				case .Friday:    io.write_string(w, "Fri, ")
				case .Saturday:  io.write_string(w, "Sat, ")
				}

				fmt.wprintf(w, "%02d ", d)

				switch mon {
				case .January:   io.write_string(w, "Jan ")
				case .February:  io.write_string(w, "Feb ")
				case .March:     io.write_string(w, "Mar ")
				case .April:     io.write_string(w, "Apr ")
				case .May:       io.write_string(w, "May ")
				case .June:      io.write_string(w, "Jun ")
				case .July:      io.write_string(w, "Jul ")
				case .August:    io.write_string(w, "Aug ")
				case .September: io.write_string(w, "Sep ")
				case .October:   io.write_string(w, "Oct ")
				case .November:  io.write_string(w, "Nov ")
				case .December:  io.write_string(w, "Dec ")
				}

				fmt.wprintf(w, "%04d 09:00:00 +0000", year)

			}
			io.write_string(w, "</pubDate>\n")


			io.write_string(w, "\t\t<description>")
			if article.description != "" {
				description, _ := entity.escape_html(article.description, website.scratch_allocator)
				io.write_string(w, description)
			} else {
				// a summary is escaped already, with only the entities which XML has as well
				summary, ellipsis := short_description(article.summary, 4*140)
				io.write_string(w, summary)
				io.write_string(w, ellipsis)
			}
			io.write_string(w, "</description>\n")
		}

	}


	path := fmt.aprintf(PUBLIC_PREFIX+"/article/index.xml", allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, strings.to_string(b)) == nil
}

@(require_results)
handle_articles :: proc(website: ^Website, path: string) -> bool {
	defer virtual.arena_free_all(&website.scratch_arena)

	files, err := os.read_all_directory_by_path(path, website.scratch_allocator)
	if err != nil {
		fmt.eprintfln("Could not read %q: %v", path, err)
		return false
	}

	// os.remove_all(PUBLIC_PREFIX+"/article")

	for f in files {
		if !handle_article(website, f) {
			fmt.eprintfln("Failed to build %q", f.name)
			return false
		}
	}

	// oldest first, with the parts of a series which share a date in their order
	slice.sort_by(website.articles[:], proc(a, b: Article) -> bool {
		return a.date < b.date if a.date != b.date else a.part < b.part
	})

	return build_article_index(website) && build_rss_feed(website)
}

// An SVG which sets its own colours for a dark screen, with `@media (prefers-color-scheme: dark)` inside it,
// gets a copy beside it with those colours always on, "name-dark.svg". Safari does not always apply that
// media query inside an SVG shown with <img>, but it does apply it on the page, which picks the copy
write_dark_svgs :: proc(website: ^Website, dir: string) {
	files, err := os.read_all_directory_by_path(dir, website.scratch_allocator)
	if err != nil {
		return
	}
	for f in files {
		if f.type == .Directory {
			write_dark_svgs(website, f.fullpath)
			continue
		}
		if !strings.has_suffix(f.name, ".svg") || strings.has_suffix(f.name, "-dark.svg") {
			continue
		}
		data, rerr := os.read_entire_file(f.fullpath, website.scratch_allocator)
		if rerr != nil {
			continue
		}
		svg := string(data)

		b := strings.builder_make(website.scratch_allocator)
		found := false
		rest := svg
		for {
			i := strings.index(rest, "@media")
			if i < 0 {
				break
			}
			open := strings.index_byte(rest[i:], '{')
			if open < 0 {
				break
			}
			open += i
			if !strings.contains(rest[i:open], "prefers-color-scheme: dark") {
				strings.write_string(&b, rest[:open+1])
				rest = rest[open+1:]
				continue
			}
			// the rules inside the block are kept, without the block around them
			depth, close := 1, -1
			for j in open+1..<len(rest) {
				switch rest[j] {
				case '{': depth += 1
				case '}': depth -= 1
				}
				if depth == 0 {
					close = j
					break
				}
			}
			if close < 0 {
				break
			}
			strings.write_string(&b, rest[:i])
			strings.write_string(&b, rest[open+1:close])
			rest = rest[close+1:]
			found = true
		}
		if !found {
			continue
		}
		strings.write_string(&b, rest)

		path := fmt.aprintf("%s-dark.svg", f.fullpath[:len(f.fullpath)-len(".svg")], allocator=website.scratch_allocator)
		dark := strings.to_string(b)
		if old, oerr := os.read_entire_file(path, website.scratch_allocator); oerr == nil && string(old) == dark {
			continue
		}
		_ = os.write_entire_file(path, dark)
	}
}

// The scripts in js/ keep their comments, which are most of their size, and each is written to the
// same place under public/js/ without them (see strip_js_comments)
write_scripts :: proc(website: ^Website, src, dst: string) {
	files, err := os.read_all_directory_by_path(src, website.scratch_allocator)
	if err != nil {
		fmt.eprintfln("Could not read %q", src)
		return
	}
	for f in files {
		from := fmt.aprintf("%s/%s", src, f.name, allocator=website.scratch_allocator)
		to   := fmt.aprintf("%s/%s", dst, f.name, allocator=website.scratch_allocator)
		if f.type == .Directory {
			write_scripts(website, from, to)
			continue
		}
		if !strings.has_suffix(f.name, ".js") {
			continue
		}
		data, rerr := os.read_entire_file(from, website.scratch_allocator)
		if rerr != nil {
			fmt.eprintfln("Could not read %q", from)
			continue
		}
		stripped := strip_js_comments(string(data), website.scratch_allocator)
		if old, oerr := os.read_entire_file(to, website.scratch_allocator); oerr == nil && string(old) == stripped {
			continue
		}
		_ = os.make_directory_all(dst)
		if os.write_entire_file(to, stripped) != nil {
			fmt.eprintfln("Could not write %q", to)
		}
	}
}

// Every <img> or <source> of an SVG which has a dark copy gets a <source> for a dark screen before it,
// and an <img> which is not already in a <picture> is put in one
add_dark_sources :: proc(website: ^Website, html: string) -> string {
	attribute :: proc(tag, name: string) -> string {
		i := strings.index(tag, name)
		if i < 0 {
			return ""
		}
		value := tag[i+len(name):]
		end := strings.index_byte(value, '"')
		return value[:end] if end >= 0 else ""
	}

	dark_of :: proc(website: ^Website, src: string) -> (dark: string, ok: bool) {
		path := src
		if i := strings.index_any(path, "#?"); i >= 0 {
			path = path[:i]
		}
		if !strings.has_prefix(path, "/") || !strings.has_suffix(path, ".svg") || strings.has_suffix(path, "-dark.svg") {
			return
		}
		dark = fmt.aprintf("%s-dark.svg", path[:len(path)-len(".svg")], allocator=website.scratch_allocator)
		ok = os.exists(fmt.aprintf("%s%s", PUBLIC_PREFIX, dark, allocator=website.scratch_allocator))
		return
	}

	b := strings.builder_make(website.scratch_allocator)
	in_picture := false
	rest := html
	for len(rest) > 0 {
		i := strings.index_byte(rest, '<')
		if i < 0 {
			strings.write_string(&b, rest)
			break
		}
		strings.write_string(&b, rest[:i])
		rest = rest[i:]

		is_source := strings.has_prefix(rest, "<source ")
		is_img    := strings.has_prefix(rest, "<img ")
		if strings.has_prefix(rest, "<picture") {
			in_picture = true
		} else if strings.has_prefix(rest, "</picture") {
			in_picture = false
		} else if end := strings.index_byte(rest, '>'); (is_source || is_img) && end >= 0 {
			tag := rest[:end+1]
			if dark, ok := dark_of(website, attribute(tag, ` srcset="` if is_source else ` src="`)); ok {
				switch {
				case is_source:
					media := attribute(tag, ` media="`)
					if media != "" {
						fmt.sbprintf(&b, `<source media="%s and (prefers-color-scheme: dark)" srcset="%s">`, media, dark)
					} else {
						fmt.sbprintf(&b, `<source media="(prefers-color-scheme: dark)" srcset="%s">`, dark)
					}
					strings.write_string(&b, tag)
				case in_picture:
					fmt.sbprintf(&b, `<source media="(prefers-color-scheme: dark)" srcset="%s">`, dark)
					strings.write_string(&b, tag)
				case:
					fmt.sbprintf(&b, `<picture><source media="(prefers-color-scheme: dark)" srcset="%s">%s</picture>`, dark, tag)
				}
				rest = rest[end+1:]
				continue
			}
		}
		strings.write_byte(&b, '<')
		rest = rest[1:]
	}
	return strings.to_string(b)
}

build_home :: proc(website: ^Website) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	write_header(w, "gingerBill")

	io.write_string(w, #load("home.html", string))

	build_article_listing(website, w)

	write_footer(w)

	s := strings.to_string(b)

	path := fmt.aprintf(PUBLIC_PREFIX+"/index.html", allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, s) == nil
}

build_404 :: proc(website: ^Website) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	write_header(w, "404 - gingerBill")

	io.write_string(w, #load("not-found-404.html", string))

	write_footer(w)

	s := strings.to_string(b)

	path := fmt.aprintf(PUBLIC_PREFIX+"/404.html", allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, s) == nil
}

build_alias :: proc(website: ^Website, from, to: string) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	fmt.wprintf(w, ```
	<!DOCTYPE html>
	<html lang="en-gb">
		<head>
			<title>{0:s}</title>
			<link rel="canonical" href="{0:s}">
			<meta name="robots" content="noindex">
			<meta charset="utf-8">
			<meta http-equiv="refresh" content="0; url={0:s}">
		</head>
	</html>
	```, to)

	path := fmt.aprintf("%s%s", PUBLIC_PREFIX, from, allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, strings.to_string(b)) == nil
}

build_series :: proc(website: ^Website, name: string, series: ^Series) -> bool {
	arena_temp := virtual.arena_temp_begin(&website.scratch_arena)
	defer virtual.arena_temp_end(arena_temp)

	b := strings.builder_make(website.scratch_allocator)
	w := strings.to_writer(&b)

	sort_series(series)

	parts, _ := series_parts(series)
	prefaces := len(series.articles) - parts
	count    := series_count(website, series)

	write_header(w, Archetype{title = name, description = count, image = series.image}, url = fmt.aprintf("/series/%s/", series.url_name, allocator=website.scratch_allocator))

	title := fmt.aprintf("<h1>%s</h1>\n"+`<p class="series-count">%s</p>`,
		sidenote_md_to_html(series.title if series.title != "" else series.name, website.scratch_allocator), count,
		allocator=website.scratch_allocator,
	)
	if series.wide != "" {
		fmt.wprintf(w, `<div class="hero">%s<div class="title">%s</div>`, series_picture(website, series, series.wide), title)
		if series.credit != "" {
			fmt.wprintf(w, `<p class="credit">%s</p>`, sidenote_md_to_html(series.credit, website.scratch_allocator))
		}
		io.write_string(w, "</div>\n\n")
	} else {
		fmt.wprintf(w, "%s\n\n", title)
	}

	for article, i in series.articles[1:] {
		if article.part != 0 && article.part == series.articles[i].part {
			fmt.eprintln("Series", series.name, "has 2 articles which are part", article.part)
		}
	}

	@(require_results)
	part_of :: proc(article: Article, index, prefaces: int) -> int {
		return article.part if article.part != 0 else index+1-prefaces
	}

	@(require_results)
	label_of :: proc(website: ^Website, article: Article, index, prefaces: int) -> string {
		if article.preface {
			return "Preface"
		}
		return fmt.aprintf("Part %d", part_of(article, index, prefaces), allocator=website.scratch_allocator)
	}

	// An article is written before the rest of its series is known, so it leaves 2 comments behind,
	// which are filled in here with the part that it is and the parts on either side of it
	for article, i in series.articles {
		path := fmt.aprintf("%s%sindex.html", PUBLIC_PREFIX, article.url, allocator=website.scratch_allocator)
		data, err := os.read_entire_file(path, website.scratch_allocator)
		if err != nil {
			continue
		}

		nb := strings.builder_make(website.scratch_allocator)
		nw := strings.to_writer(&nb)
		io.write_string(nw, `<nav class="series-nav">`)
		if i > 0 {
			other := series.articles[i-1]
			fmt.wprintf(nw, `<a class="prev" href="%s"><small>%s</small>&larr; %s</a>`, other.url, label_of(website, other, i-1, prefaces), sidenote_md_to_html(other.title, website.scratch_allocator))
		}
		if i+1 < len(series.articles) {
			other := series.articles[i+1]
			fmt.wprintf(nw, `<a class="next" href="%s"><small>%s</small>%s &rarr;</a>`, other.url, label_of(website, other, i+1, prefaces), sidenote_md_to_html(other.title, website.scratch_allocator))
		}
		io.write_string(nw, `</nav>`)

		page := string(data)
		page, _ = strings.replace_all(page,
			fmt.aprintf("<!--series-part:%s-->Series:", series.url_name, allocator=website.scratch_allocator),
			fmt.aprintf("Part %d of", part_of(article, i, prefaces), allocator=website.scratch_allocator),
			website.scratch_allocator,
		)
		page, _ = strings.replace_all(page,
			fmt.aprintf("<!--series-description:%s-->", series.url_name, allocator=website.scratch_allocator),
			fmt.aprintf("Part %d of %s. ", part_of(article, i, prefaces), series.name, allocator=website.scratch_allocator),
			website.scratch_allocator,
		)
		page, _ = strings.replace_all(page,
			fmt.aprintf("<!--series-nav:%s-->", series.url_name, allocator=website.scratch_allocator),
			strings.to_string(nb),
			website.scratch_allocator,
		)
		_ = os.write_entire_file(path, page)
	}

	// each part is set like a line of a contents page, with the picture for its link beside it if it has one
	{
		io.write_string(w, `<ul class="series">`+"\n")
		defer io.write_string(w, `</ul>`+"\n")

		for article, i in series.articles {
			if article.preface {
				// not one of the parts, so it gets no dotted line, date or picture: only its name and what it is about
				text := article.description if article.description != "" else sidenote_md_to_html(article.title, website.scratch_allocator)
				fmt.wprintf(w,
					"\t"+`<li class="preface"><div class="entry"><p class="line"><span class="part">Preface</span><a href="%s">%s</a></p></div></li>`+"\n",
					article.url, text,
				)
				continue
			}
			io.write_string(w, "\t<li>")
			defer io.write_string(w, "</li>\n")

			io.write_string(w, `<div class="entry">`)
			fmt.wprintf(w,
				`<p class="line"><span class="part">%s</span><a href="%s">%s</a><span class="leader"></span><span class="date">%s</span></p>`,
				label_of(website, article, i, prefaces), article.url, sidenote_md_to_html(article.title, website.scratch_allocator), article.date,
			)
			if article.description != "" {
				fmt.wprintf(w, `<p class="description">%s</p>`, article.description)
			}
			io.write_string(w, `</div>`)
			if article.image != "" {
				fmt.wprintf(w, `<a class="card" href="%s"><img src="%s" alt="" loading="lazy"></a>`, article.url, article.image)
			}
		}
	}

	write_footer(w)

	path := fmt.aprintf(PUBLIC_PREFIX+"/series/%s/index.html", series.url_name, allocator=website.scratch_allocator)
	dir, _ := os.split_path(path)
	_ = os.make_directory_all(dir)

	return os.write_entire_file(path, strings.to_string(b)) == nil
}

main :: proc() {
	website: Website
	website.perm_allocator    = virtual.arena_allocator(&website.perm_arena)
	website.scratch_allocator = virtual.arena_allocator(&website.scratch_arena)
	defer virtual.arena_destroy(&website.perm_arena)
	defer virtual.arena_destroy(&website.scratch_arena)

	website.articles.allocator = website.perm_allocator
	website.aliases.allocator  = website.perm_allocator
	website.series.allocator   = website.perm_allocator

	write_dark_svgs(&website, PUBLIC_PREFIX+"/images")
	virtual.arena_free_all(&website.scratch_arena)

	write_scripts(&website, "js", PUBLIC_PREFIX+"/js")
	virtual.arena_free_all(&website.scratch_arena)

	if !handle_articles(&website, "content/article") {
		os.exit(1)
	}

	_ = build_home(&website)
	_ = build_404(&website)

	for from, to in website.aliases {
		_ = build_alias(&website, from, to)
	}

	for name, series in website.series {
		_ = build_series(&website, name, series)
	}
}
