package generator

import "core:strings"

// JavaScript without its comments, all but those it starts with, which hold its licence. A line left
// with nothing on it but a comment goes, and of several blank lines in a row only one is kept. The code
// is read token by token and not line by line, so that a string, a template literal or a regular
// expression is copied as it is, whatever is in it
strip_js_comments :: proc(src: string, allocator := context.allocator) -> string {
	s: Js_Stripper
	s.src, _ = strings.replace_all(src, "\r\n", "\n", allocator)
	s.b = strings.builder_make(allocator)
	s.templates = make([dynamic]int, allocator)
	s.header = true

	for s.i < len(s.src) {
		c := s.src[s.i]
		next := s.src[s.i+1] if s.i+1 < len(s.src) else 0
		switch {
		case c == '\n':
			js_end_line(&s)
			s.i += 1
		case c == ' ' || c == '\t':
			strings.write_byte(&s.b, c)
			s.i += 1
		case c == '/' && next == '/':
			js_line_comment(&s)
		case c == '/' && next == '*':
			js_block_comment(&s)
		case:
			s.header = false
			js_code(&s)
		}
	}
	if s.line_code || s.line_comment {
		js_end_line(&s)
	}
	for len(s.b.buf) > 1 && s.b.buf[len(s.b.buf)-1] == '\n' && s.b.buf[len(s.b.buf)-2] == '\n' {
		pop(&s.b.buf)
	}
	return strings.to_string(s.b)
}

@(private="file")
Js_Stripper :: struct {
	src: string,
	i:   int,
	b:   strings.Builder,

	line_start:   int,  // where the line being written starts in b
	line_code:    bool, // whether there is anything on it but whitespace
	line_comment: bool, // whether a comment was taken out of it
	blank:        bool, // whether the last line written was blank
	header:       bool, // still in the comments the file starts with, which are kept

	// The last token of code written, which tells a regular expression from a division
	last:      byte,
	last_word: string,

	braces:    int,          // how deep in braces the code is
	templates: [dynamic]int, // for each ${ of a template literal the code is in, how deep in braces it was
}

@(private="file")
js_is_word :: proc(c: byte) -> bool {
	switch c {
	case 'a'..='z', 'A'..='Z', '0'..='9', '_', '$': return true
	}
	return c >= 0x80
}

@(private="file")
js_end_line :: proc(s: ^Js_Stripper) {
	switch {
	case s.line_code:
		for len(s.b.buf) > s.line_start && (s.b.buf[len(s.b.buf)-1] == ' ' || s.b.buf[len(s.b.buf)-1] == '\t') {
			pop(&s.b.buf)
		}
		strings.write_byte(&s.b, '\n')
		s.blank = false
	case s.line_comment:
		// nothing was on it but a comment
		resize(&s.b.buf, s.line_start)
	case:
		resize(&s.b.buf, s.line_start)
		// nor is a blank line kept at the start, after another, or after a line that opens a bracket
		after_open := s.line_start >= 2 && strings.index_byte("{[(", s.b.buf[s.line_start-2]) >= 0
		if s.line_start > 0 && !s.blank && !after_open {
			strings.write_byte(&s.b, '\n')
			s.blank = true
		}
		s.header = false
	}
	s.line_start = len(s.b.buf)
	s.line_code = false
	s.line_comment = false
}

// Text from a string or template literal, which may run over lines
@(private="file")
js_write_raw :: proc(s: ^Js_Stripper, text: string) {
	strings.write_string(&s.b, text)
	if nl := strings.last_index_byte(text, '\n'); nl >= 0 {
		s.line_start = len(s.b.buf) - (len(text) - nl - 1)
		s.blank = false
	}
	s.line_code = true
}

@(private="file")
js_line_comment :: proc(s: ^Js_Stripper) {
	end := strings.index_byte(s.src[s.i:], '\n')
	end = len(s.src) if end < 0 else s.i + end
	if s.header {
		strings.write_string(&s.b, s.src[s.i:end])
		s.line_code = true
	} else {
		s.line_comment = true
	}
	s.i = end
}

@(private="file")
js_block_comment :: proc(s: ^Js_Stripper) {
	end := strings.index(s.src[s.i+2:], "*/")
	end = len(s.src) if end < 0 else s.i + 2 + end + 2
	text := s.src[s.i:end]
	s.i = end
	if s.header {
		js_write_raw(s, text)
		return
	}
	s.line_comment = true
	if n := strings.count(text, "\n"); n > 0 {
		// a line break in a comment is one in the code around it too, so the lines around it stay apart
		for _ in 0..<n {
			js_end_line(s)
		}
		s.line_comment = true
		return
	}
	// between two tokens on one line, which must not run together
	prev := s.b.buf[len(s.b.buf)-1] if len(s.b.buf) > s.line_start else ' '
	next := s.src[s.i] if s.i < len(s.src) else ' '
	switch {
	case prev == ' ' || prev == '\t':
		for s.i < len(s.src) && (s.src[s.i] == ' ' || s.src[s.i] == '\t') {
			s.i += 1
		}
	case js_is_word(prev) && js_is_word(next) ||
	     prev == next && (prev == '+' || prev == '-') ||
	     prev == '/' && (next == '/' || next == '*'):
		strings.write_byte(&s.b, ' ')
	}
}

@(private="file")
js_regex_allowed :: proc(s: ^Js_Stripper) -> bool {
	switch s.last {
	case 0, '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^':
		return true
	}
	if js_is_word(s.last) {
		switch s.last_word {
		case "return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await":
			return true
		}
	}
	return false
}

// Template literal text from s.i, just after its backtick or after the } of a ${, up to its closing
// backtick or its next ${
@(private="file")
js_template :: proc(s: ^Js_Stripper) {
	j := s.i
	for j < len(s.src) {
		switch s.src[j] {
		case '\\':
			j += 2
			continue
		case '`':
			j += 1
			js_write_raw(s, s.src[s.i:j])
			s.i = j
			s.last, s.last_word = '`', ""
			return
		case '$':
			if j+1 < len(s.src) && s.src[j+1] == '{' {
				j += 2
				js_write_raw(s, s.src[s.i:j])
				s.i = j
				append(&s.templates, s.braces)
				s.last, s.last_word = '{', ""
				return
			}
		}
		j += 1
	}
	js_write_raw(s, s.src[s.i:])
	s.i = len(s.src)
}

@(private="file")
js_code :: proc(s: ^Js_Stripper) {
	c := s.src[s.i]
	if !s.line_code && s.blank && (c == '}' || c == ']' || c == ')') {
		// no blank line before a line that closes a bracket either
		indent := strings.clone(string(s.b.buf[s.line_start:]), context.temp_allocator)
		resize(&s.b.buf, s.line_start-1)
		s.line_start -= 1
		strings.write_string(&s.b, indent)
		s.blank = false
	}
	s.line_code = true

	switch {
	case c == '"' || c == '\'':
		j := s.i + 1
		for j < len(s.src) && s.src[j] != c {
			j += 2 if s.src[j] == '\\' else 1
		}
		j = min(j+1, len(s.src))
		js_write_raw(s, s.src[s.i:j])
		s.i = j
		s.last, s.last_word = c, ""

	case c == '`':
		strings.write_byte(&s.b, c)
		s.i += 1
		js_template(s)

	case c == '/' && js_regex_allowed(s):
		j := s.i + 1
		class := false
		for j < len(s.src) && s.src[j] != '\n' {
			d := s.src[j]
			if d == '\\' {
				j += 2
				continue
			}
			if class {
				class = d != ']'
			} else if d == '[' {
				class = true
			} else if d == '/' {
				break
			}
			j += 1
		}
		if j < len(s.src) && s.src[j] == '/' {
			j += 1
			for j < len(s.src) && js_is_word(s.src[j]) {
				j += 1
			}
			strings.write_string(&s.b, s.src[s.i:j])
			s.i = j
			s.last, s.last_word = ')', ""
		} else {
			strings.write_byte(&s.b, c)
			s.i += 1
			s.last, s.last_word = c, ""
		}

	case c == '{':
		s.braces += 1
		strings.write_byte(&s.b, c)
		s.i += 1
		s.last, s.last_word = c, ""

	case c == '}' && len(s.templates) > 0 && s.templates[len(s.templates)-1] == s.braces:
		pop(&s.templates)
		strings.write_byte(&s.b, c)
		s.i += 1
		js_template(s)

	case c == '}':
		s.braces -= 1
		strings.write_byte(&s.b, c)
		s.i += 1
		s.last, s.last_word = c, ""

	case js_is_word(c):
		j := s.i
		for j < len(s.src) && js_is_word(s.src[j]) {
			j += 1
		}
		s.last_word = s.src[s.i:j]
		strings.write_string(&s.b, s.last_word)
		s.i = j
		s.last = c

	case:
		strings.write_byte(&s.b, c)
		s.i += 1
		s.last, s.last_word = c, ""
	}
}
