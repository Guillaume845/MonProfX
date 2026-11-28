"""Record figures/demo.gif: one booking, from the student's payment to the
tutor's validation code, played on the browser-only demo.

    python scripts/record_demo.py

Needs: pip install playwright pillow, then: playwright install chromium
"""

import functools
import http.server
import io
import threading
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

from build_site import build

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "figures" / "demo.gif"
WIDTH, HEIGHT = 1180, 760
GIF_WIDTH = 820


def serve(folder: Path) -> http.server.ThreadingHTTPServer:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(folder))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def font(size: int) -> ImageFont.ImageFont:
    for name in ("segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


CAPTION_FONT = font(22)


def captioned(png: bytes, caption: str) -> Image.Image:
    shot = Image.open(io.BytesIO(png)).convert("RGB")
    band = 48
    frame = Image.new("RGB", (shot.width, shot.height + band), "#111827")
    frame.paste(shot, (0, band))
    ImageDraw.Draw(frame).text((18, 11), caption, fill="#f9fafb", font=CAPTION_FONT)
    ratio = GIF_WIDTH / frame.width
    return frame.resize((GIF_WIDTH, round(frame.height * ratio)), Image.LANCZOS)


class Recorder:
    def __init__(self, page):
        self.page = page
        self.frames: list[Image.Image] = []
        self.durations: list[int] = []

    def wait(self, ms: int = 900) -> None:
        self.page.wait_for_timeout(ms)

    def go(self, hash_: str, ms: int = 1300) -> None:
        self.page.evaluate("h => { window.location.hash = h; }", hash_)
        self.wait(ms)

    def shot(self, caption: str, seconds: float = 2.2) -> None:
        self.frames.append(captioned(self.page.screenshot(), caption))
        self.durations.append(int(seconds * 1000))

    def click_text(self, selector: str, pattern: str) -> None:
        self.page.evaluate(
            """([sel, pat]) => {
                const re = new RegExp(pat);
                const el = [...document.querySelectorAll(sel)].reverse().find(e => re.test(e.innerText));
                el.scrollIntoView({block: "center"});
                el.click();
            }""",
            [selector, pattern],
        )

    def login(self, persona: str) -> None:
        self.page.evaluate("p => MonProfXDemo.loginAs(MonProfXSeed.personas[p])", persona)
        self.wait(600)

    def close_modals(self) -> None:
        self.page.evaluate("document.querySelectorAll('.modal.show [data-bs-dismiss]').forEach(b => b.click())")
        self.wait(500)


def scenario(r: Recorder) -> None:
    p = r.page
    r.shot("MonProfX: tutoring by Polytechnique students (demo, fake data)", 2.6)

    r.go("#OffresDeCours")
    r.shot("Students browse tutors, their subjects and past lessons")

    r.login("student")
    r.go("#sDemandesCours")
    r.shot("Camille's requests: Hugo accepted one of her proposed slots")

    r.click_text("#my-content button, #my-content a", "Payer")
    r.wait(1200)
    r.shot("She pays a 10 EUR matching fee (fake card, nothing sent to Stripe)", 2.6)

    p.evaluate("document.querySelector('.modal.show input[type=checkbox]').click()")
    r.click_text(".modal.show button", "^Payer")
    r.wait(2500)
    r.close_modals()
    r.go("#MesContacts", 1500)
    r.shot("Paid lessons stay in escrow, each with a 4 digit code for the tutor", 2.8)

    r.login("professor")
    r.go("#pDemandesCours")
    r.shot("Antoine, a tutor, receives a request with three proposed slots")
    r.click_text("#my-content button", "Voir")
    r.wait(1300)
    r.shot("He can accept one or counter-propose his own")
    r.close_modals()

    r.go("#MesContacts", 1500)
    r.shot("During the lesson he asks the student for her code...")
    code = p.evaluate(
        "MockApi.db.payments.find(x => x.professor_username === 'antoine.leroy'"
        " && x.student_username === 'camille.durand' && x.status === 'held').course_validation_code"
    )
    r.click_text("#my-content button", "Saisir le code")
    r.wait(800)
    p.fill(".modal.show input", code)
    r.shot(f"...types it ({code})", 1.8)
    r.click_text(".modal.show button", "^Envoyer$")
    r.wait(1800)
    r.shot("...and the payment is released to him", 2.4)
    r.close_modals()

    r.login("admin")
    r.go("#AdminVisitStats", 1800)
    r.shot("Admin side: anonymous visit counter with campaign tracking", 2.6)


def main() -> None:
    site = build()
    server = serve(site)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, locale="fr-FR", timezone_id="Europe/Paris")
            page.goto(url)
            page.wait_for_timeout(2500)
            r = Recorder(page)
            scenario(r)
            browser.close()
    finally:
        server.shutdown()

    OUT.parent.mkdir(exist_ok=True)
    r.frames[0].save(
        OUT, save_all=True, append_images=r.frames[1:], duration=r.durations, loop=0, optimize=True,
    )
    print(f"Wrote {OUT} ({len(r.frames)} frames, {OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
