ETbb 1.057 (2023-12-10), from https://ctan.org/pkg/etbb

ETbb is Michael Sharpe's expansion of Daniel Benjamin Miller's XETBook, which expanded ET Book,
the font Edward Tufte commissioned for his books. The package's README says that, as ET Book is
under the MIT licence, so are the font files.

The files here are the package's opentype/ETbb-*.otf wrapped as WOFF2, table for table, every table
compressed as it is (WOFF2 transforms only TrueType outlines, not the CFF outlines these have), with
one change: in ETbb-Italic-OsF.woff2 the digits 0-9 are mapped in cmap to the italic's old-style figures,
the glyphs its own onum feature gives them, as ET Book's italic drew them. lnum still gives the
lining figures.

Copyright notices, as the fonts give them:

  ETBembo designed for Edward Tufte / Graphics Press
  Copyright (c) 2002 Dmitry Krasny / Deka Design
  ETBook Copyright (c) 2015 Dmitry Krasny, Bonnie Scranton, Edward Tufte
  Cardo Italic Copyright (c) 2002-2011 David J. Perry (in the italic and bold italic)
  XETBook Copyright (c) 2019 Daniel Benjamin Miller
  ETbb Copyright (c) 2020-2023 Michael Sharpe

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
