# Port of justif

`js/justif.js` is justif 0.9.2 (https://github.com/lyallcooper/justif, MIT) converted from its
TypeScript source to one readable JavaScript file, with demerits for rivers added to its line
breaker (the `core/rivers` region). `js/hyphenate/en-gb.js` is its British English patterns. The
generator writes each script in `js/` to `public/js/` without its comments (`generator/scripts.odin`),
and the site loads those copies. The old minified copy in `public/js/justif/` is no longer loaded.

- `upstream/` is the TypeScript source of 0.9.2.
- `convert.html` and `convert.js` do the conversion in a browser, with the TypeScript parser from
  jsDelivr. Open `http://127.0.0.1:8130/port/convert.html` with `rivers-proto` from
  `.claude/launch.json` running. They write `out/justif.js` and `out/hyphenate/en-gb.js`.
- `out/justif.base.js` is the conversion `js/justif.js` started from, and `port.patch` the
  changes made to it since.
- `compare.html` loads articles with two versions of the script and compares the lines they set,
  the rivers in them as drawn, and the time of a refresh. `?justif=port` loads the stripped
  `public/js/justif.js` in place of the old script, `?justif=port-off` the same with rivers off,
  `?justif=src` the commented `js/justif.js`, and `?justif=out` the converter's output. Run the
  generator before comparing `port` with anything, since only it writes the stripped copy.
- `check-strip.html` checks that the stripped copies in `public/js/` differ from `js/` in nothing
  but comments, by printing both through the TypeScript parser without them.

To take a later version of justif: put its `src/` in `upstream/`, convert, and merge the changes
between the two conversions into the port:

    git merge-file js/justif.js prototypes/justif-port/out/justif.base.js prototypes/justif-port/out/justif.js

Then copy `out/justif.js` to `out/justif.base.js`.
