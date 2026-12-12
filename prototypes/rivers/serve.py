# Serves the built site (public/) on 127.0.0.1:8130, with the river prototype under /proto/
# and the port of justif under /port/, so both can use the site's fonts, articles and patterns.
#
# PUT /port/out/<file> writes a file the converter made. A page asked for with ?justif=port
# loads /js/justif.js in place of /js/justif/auto.js, ?justif=src the commented source in js/,
# and ?justif=out the converter's output.
import functools, http.server, io, os, posixpath, urllib.parse

HERE   = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.normpath(os.path.join(HERE, '..', '..', 'public'))
PORT   = os.path.normpath(os.path.join(HERE, '..', 'justif-port'))
OUT    = os.path.join(PORT, 'out')
SOURCE = os.path.normpath(os.path.join(HERE, '..', '..', 'js'))
MOUNTS = {'/proto/': HERE, '/port/': PORT, '/js-src/': SOURCE}
# ?justif= value: the script to load in place of auto.js, and a style to add to the page
RIVERS_OFF = '<style>main :is(p, li, dd, blockquote, figcaption) { --justif-rivers: none; }</style>'
SWAPS  = {'port': ('/js/justif.js', ''), 'port-off': ('/js/justif.js', RIVERS_OFF), 'out': ('/port/out/justif.js', ''), 'src': ('/js-src/justif.js', '')}

class Handler(http.server.SimpleHTTPRequestHandler):
	def translate_path(self, path):
		clean = urllib.parse.unquote(path.split('?', 1)[0].split('#', 1)[0])
		for prefix, root in MOUNTS.items():
			if clean.startswith(prefix):
				rel = posixpath.normpath(clean[len(prefix):]).lstrip('/')
				if rel.startswith('..'):
					return root
				return os.path.join(root, *rel.split('/'))
		return super().translate_path(path)

	def send_head(self):
		query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
		swap = SWAPS.get(query.get('justif', [''])[0])
		path = self.translate_path(self.path)
		if os.path.isdir(path):
			path = os.path.join(path, 'index.html')
		if swap is None or not path.endswith('.html') or not os.path.isfile(path):
			return super().send_head()
		with open(path, encoding='utf-8') as f:
			data = f.read().replace('/js/justif/auto.js', swap[0]).replace('</head>', swap[1] + '</head>', 1).encode('utf-8')
		self.send_response(200)
		self.send_header('Content-Type', 'text/html; charset=utf-8')
		self.send_header('Content-Length', str(len(data)))
		self.end_headers()
		return io.BytesIO(data)

	def do_PUT(self):
		target = os.path.abspath(self.translate_path(self.path))
		if os.path.commonpath([target, OUT]) != OUT or target == OUT:
			self.send_error(403)
			return
		data = self.rfile.read(int(self.headers.get('Content-Length', 0)))
		os.makedirs(os.path.dirname(target), exist_ok=True)
		with open(target, 'wb') as f:
			f.write(data)
		self.send_response(204)
		self.end_headers()

	def end_headers(self):
		self.send_header('Cache-Control', 'no-store')
		super().end_headers()

	def log_message(self, *args):
		pass

http.server.ThreadingHTTPServer(('127.0.0.1', 8130), functools.partial(Handler, directory=PUBLIC)).serve_forever()
