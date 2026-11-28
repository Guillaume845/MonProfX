"""Build the static demo site from the real frontend.

The frontend in ``frontend/`` is the code that ran on monprofx.fr, left as is.
This script copies it to ``_site/`` and switches it to demo mode:

* Stripe.js is replaced by ``demo/fake-stripe.js``;
* ``demo/mock-core.js`` and ``demo/handlers.js`` are loaded right after
  jQuery, so every call to the PHP API is answered in the browser;
* ``demo/demo-ui.js`` adds the bottom bar (log in as, demo clock, reset).

Usage::

    python scripts/build_site.py            # build into _site/
    python scripts/build_site.py --serve    # build, then serve on http://localhost:8000
"""

from __future__ import annotations

import argparse
import functools
import http.server
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
DEMO = ROOT / "demo"
SITE = ROOT / "_site"

STRIPE_TAG = '<script src="https://js.stripe.com/v3/"></script>'
JQUERY_TAG = '<script type="text/javascript" src="js/jquery-3.7.1.min.js"></script>'
HEAD_END = "</head>"
BODY_END = "</body>"

DEMO_SCRIPTS = [
    "demo/seed.js",
    "demo/mock-core.js",
    "demo/handlers.js",
    "demo/handlers-requests.js",
]


def patch_index(html: str) -> str:
    """Insert the demo scripts into the production index.html."""
    for needle in (STRIPE_TAG, JQUERY_TAG, HEAD_END, BODY_END):
        if html.count(needle) != 1:
            raise SystemExit(f"index.html changed: expected exactly one {needle!r}")

    html = html.replace(
        STRIPE_TAG,
        '<!-- demo: Stripe.js replaced by a local stand-in -->\n'
        '    <script src="demo/fake-stripe.js"></script>',
    )
    mock = "\n".join(f'    <script src="{s}"></script>' for s in DEMO_SCRIPTS)
    html = html.replace(JQUERY_TAG, JQUERY_TAG + "\n    <!-- demo: in-browser backend -->\n" + mock)
    html = html.replace(
        HEAD_END,
        "  <title>MonProfX (demo)</title>\n"
        '    <meta name="description" content="Browser-only demo of MonProfX, a tutoring marketplace with escrowed payments." />\n'
        '    <link rel="stylesheet" href="demo/demo.css" />\n  ' + HEAD_END,
    )
    html = html.replace(BODY_END, '  <script src="demo/demo-ui.js"></script>\n  ' + BODY_END)
    return html


def build() -> Path:
    # Empty the folder rather than deleting it, so a running --serve keeps working
    SITE.mkdir(exist_ok=True)
    for child in SITE.iterdir():
        shutil.rmtree(child) if child.is_dir() else child.unlink()
    shutil.copytree(FRONTEND, SITE, ignore=shutil.ignore_patterns("config.xml", "package.json"), dirs_exist_ok=True)
    shutil.copytree(DEMO, SITE / "demo")
    # app.js reads the lesson price from js/app.env (not versioned in production)
    (SITE / "js" / "app.env").write_text("PAYMENT_AMOUNT_EURO=10.00\n", encoding="utf-8")
    index = SITE / "index.html"
    index.write_text(patch_index(index.read_text(encoding="utf-8")), encoding="utf-8")
    (SITE / ".nojekyll").write_text("", encoding="utf-8")
    return SITE


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--serve", action="store_true", help="serve _site/ after building")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    site = build()
    print(f"Built {site}")
    if args.serve:
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site))
        print(f"Serving on http://localhost:{args.port}")
        http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler).serve_forever()


if __name__ == "__main__":
    main()
