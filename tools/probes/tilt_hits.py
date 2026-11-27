"""On the real board, tilted: does every pin sit where the camera maths says, and does the browser still find it
under the pointer there?

For each pose, every pin's drawn position is compared with where the camera projects it (the error a stem drawn
in 3D would show against its pad), and `elementFromPoint` at that spot must give that same pin.

Usage: python tools/probes/tilt_hits.py <url> <project folder> [firefox|webkit]
"""
import sys

from playwright.sync_api import sync_playwright

from common import TILT_JS, open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL, FOLDER = sys.argv[1], sys.argv[2]
ENGINE = next((a for a in sys.argv[3:] if a in ("firefox", "webkit")), "chromium")

POSES = [
    ("straight down", {"polar": 0}),
    ("50 deg", {"polar": 50, "azimuth": 25}),
    ("60 deg, from the left", {"polar": 60, "azimuth": -70}),
    ("60 deg, from behind", {"polar": 60, "azimuth": 180}),
    ("60 deg, 2x closer", {"polar": 60, "azimuth": 40, "distance": 0.5}),
    ("55 deg, 3x closer, off-centre", {"polar": 55, "azimuth": 110, "distance": 0.33, "tx": 120, "tz": -60}),
]

# Each pin's centre in the untilted board's own pixels.
PINS = """() => { const svg = document.querySelector('.canvas svg'); const box = svg.getBoundingClientRect();
  return [...svg.querySelectorAll('[data-pin]')].map((el) => { const r = el.querySelector('circle:last-of-type').getBoundingClientRect();
    return { pin: el.getAttribute('data-pin'), x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; }); }"""

CHECK = """([pose, k, pins]) => {
  const svg = document.querySelector('.canvas svg'); const holder = svg.closest('.canvas').getBoundingClientRect();
  const w = holder.width, h = holder.height;
  // The tilt goes on a plain element wrapped round the SVG: WebKit flattens a 3D transform put on the SVG itself.
  let table = svg.closest('.probe-table');
  if (!table) { table = document.createElement('div'); table.className = 'probe-table'; svg.before(table); table.append(svg); svg.style.width = '100%'; svg.style.height = '100%'; }
  table.style.cssText = `position:absolute;left:0;top:0;width:${w * k}px;height:${h * k}px;transform-origin:0 0`;
  const { css, project } = window.benchTilt.matrix(pose, w, h, k);
  table.style.transform = css;
  const byPin = new Map([...svg.querySelectorAll('[data-pin]')].map((el) => [el.getAttribute('data-pin'), el]));
  let worst = 0, missed = 0, seen = 0;
  for (const { pin, x, y } of pins) {
    const [sx, sy] = project([x - w / 2, 0, y - h / 2]);
    const r = byPin.get(pin).querySelector('circle:last-of-type').getBoundingClientRect();
    worst = Math.max(worst, Math.hypot(r.left + r.width / 2 - holder.left - sx, r.top + r.height / 2 - holder.top - sy));
    if (sx < 2 || sy < 2 || sx > w - 2 || sy > h - 2) continue; // out of view from here
    seen++;
    const hit = document.elementFromPoint(holder.left + sx, holder.top + sy);
    if (hit?.closest('[data-pin]')?.getAttribute('data-pin') !== pin) missed++;
  }
  return { worst, missed, seen };
}"""

board, programs = read_project(FOLDER)
with sync_playwright() as p:
    browser = getattr(p, ENGINE).launch(headless=True, **({"channel": "msedge"} if ENGINE == "chromium" else {}))
    print("browser:", browser.browser_type.name, browser.version)
    for dpr in (1, 2):
        page = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=dpr).new_page()
        open_project(page, URL, board, programs)
        page.add_script_tag(content=TILT_JS)
        pins = page.evaluate(PINS)
        print(f"screen scale {dpr}x, {len(pins)} pins")
        for name, pose in POSES:
            for k in (1, 2):
                r = page.evaluate(CHECK, [pose, k, pins])
                print(f"  {name:32s} laid out {k}x: worst pin error {r['worst']:.3f} px, {r['missed']} of {r['seen']} pins in view not found under the pointer")
    browser.close()
