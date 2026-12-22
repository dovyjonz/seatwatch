"""Serve the synthetic site on a free port, with the browser clock in one state."""

import io
import json
import sys
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, BinaryIO

from seed_smoke_data import SMOKE_ROOT

# Ahead of the page's own CSP tag, which would block an inline script.
CLOCK = """<head><script>{
const Real = Date, offset = %d - Real.now();
globalThis.Date = class extends Real {
  constructor(...args) { super(...(args.length ? args : [Real.now() + offset])); }
  static now() { return Real.now() + offset; }
};
}</script>"""


def handler(site: Path, now: datetime) -> type[SimpleHTTPRequestHandler]:
    clock = CLOCK % (now.timestamp() * 1000)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args: Any) -> None:
            super().__init__(*args, directory=str(site))

        def send_head(self) -> io.BytesIO | BinaryIO | None:
            path = Path(self.translate_path(self.path))
            if path.is_dir() and self.path.split("?")[0].endswith("/"):
                path /= "index.html"
            if path.suffix != ".html" or not path.is_file():
                return super().send_head()
            page = path.read_text(encoding="utf-8").replace("<head>", clock, 1).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            return io.BytesIO(page)

        def log_request(self, code: object = "-", size: object = "-") -> None:
            """Print failed requests only."""

    return Handler


def main() -> None:
    states = json.loads((SMOKE_ROOT / "states.json").read_text(encoding="utf-8"))
    clocks = states["clocks"]
    state = sys.argv[1]
    if state not in clocks:
        raise SystemExit(f"Unknown STATE {state!r}. Use one of: {', '.join(clocks)}")
    now = datetime.fromisoformat(clocks[state])
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), handler((SMOKE_ROOT / "site").resolve(), now)
    )
    base = f"http://127.0.0.1:{server.server_port}"
    print(f"Synthetic site, clock at {now:%d %b %Y %H:%M} ({state}). Ctrl-C stops it.")
    print(f"  {base}/semesters/{states['semester']}/")
    print(f"  {base}/courses/{states['semester']}/{states['course']}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
