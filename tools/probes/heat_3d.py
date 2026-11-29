"""The heat map in 3D, checked in a real browser on a served build (docs/3d.md §10).

    python tools/probes/heat_3d.py http://127.0.0.1:5197 [--shots <folder>]

It builds its own two boards (it reads and writes nothing of yours) and checks that:

- heat on and off again leaves the 3D picture as it was, on a board where nothing moves; and so does a round of
  lenses (x-ray, heat, x-ray, off);
- with heat on, a part's top is exactly the colour the key gives it, hot or cold, and the same whether the part is
  resting (drawn with the others of its kind) or pointed at (drawn from its own model);
- a steady frame takes no more draw calls with heat than without (parts haven't fallen out of their batches);
- a part that's picked is named in the key with its heat, and an ESP32's hot spots are;
- in 2D nothing glows: a part's symbol is drawn in its heat's colour, a wire that heats likewise;
- nothing went wrong on the page, or on its console (a finish whose program won't compile says so there).

With --shots it keeps its pictures, to be looked at: text can't say whether it looks right.
"""
import json
import pathlib
import sys
import tempfile
from collections import Counter

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

from common import open_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else pathlib.Path(tempfile.mkdtemp(prefix="bench-heat-"))
SHOTS.mkdir(parents=True, exist_ok=True)
failed = 0


def check(ok, label, detail=""):
    global failed
    failed += 0 if ok else 1
    print(f"{'ok  ' if ok else 'FAIL'}  {label}{f'  ({detail})' if detail else ''}")


def part(pid, kind, x, y, props, label):
    return {"id": pid, "kind": kind, "label": label, "x": x, "y": y, "rotation": 0, "props": props}


def wire(i, a, b, metres=0.1):
    return {"id": f"w{i}", "label": f"W{i}", "a": {"part": a[0], "pin": a[1]}, "b": {"part": b[0], "pin": b[1]}, "metres": metres}


PARTS = [
    part("u1", "esp32", -420, 40, {"usb": "plugged"}, "U1"),
    part("r1", "resistor", -180, -160, {"ohms": 330}, "R1"),
    part("d1", "led", -60, -60, {}, "D1"),
    part("b1", "battery", 120, -120, {"supply": "9v"}, "B1"),
    part("r2", "resistor", 260, -220, {"ohms": 100}, "R2"),
    part("b2", "battery", 120, 180, {"supply": "9v"}, "B2"),
    part("r3", "resistor", 260, 80, {"ohms": 10000}, "R3"),
    part("b3", "battery", 440, -120, {"supply": "4aa"}, "B3"),
    part("m1", "motor", 600, -120, {"model": "tt"}, "M1"),
    part("c1", "capacitor", -200, 200, {"uf": 1000}, "C1"),
    part("q1", "transistor", -80, 200, {}, "Q1"),
    part("k1", "knob", 20, 320, {"turn": 0.5}, "RV1"),
    part("s1", "button", -200, 340, {}, "S1"),
]
WIRES = [
    wire(1, ("u1", "gpio2"), ("r1", "a")),
    wire(2, ("r1", "b"), ("d1", "anode")),
    wire(3, ("d1", "cathode"), ("u1", "gnd")),
    # Forty metres of wire on the 100 Ω loop: enough resistance of its own to heat.
    wire(4, ("b1", "plus"), ("r2", "a"), 40),
    wire(5, ("r2", "b"), ("b1", "minus")),
    wire(6, ("b2", "plus"), ("r3", "a")),
    wire(7, ("r3", "b"), ("b2", "minus")),
    wire(8, ("b3", "plus"), ("m1", "plus")),
    wire(9, ("m1", "minus"), ("b3", "minus")),
]
LIVE = {"version": 1, "parts": PARTS, "wires": WIRES, "nextId": 100}
# Nothing wired and no chip: no current, so nothing moves and one picture is the same as the next.
STILL = {"version": 1, "parts": [p for p in PARTS if p["id"] != "u1"], "wires": [], "nextId": 100}
PROGRAM = """import { pinMode, digitalWrite, delay, OUTPUT, HIGH } from 'bench/arduino';

export function setup(): void {
  pinMode(2, OUTPUT);
  digitalWrite(2, HIGH);
}

export async function loop(): Promise<void> {
  await delay(200);
}
"""
COST = "() => Number(document.querySelector('canvas.board-3d')?.dataset.calls)"
RECT = """(id) => { const r = document.querySelector(`.part[data-part="${id}"]`).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }"""
PICKED = """() => { const rows = [...document.querySelectorAll('.heat-legend li')]; const row = rows[rows.length - 1];
  return row ? { name: row.querySelector('.heat-name')?.textContent, watts: row.querySelector('.heat-watts')?.textContent,
                 colour: getComputedStyle(row.querySelector('.heat-swatch')).backgroundColor } : null; }"""
KEY = "() => document.querySelector('.heat-legend')?.innerText ?? ''"
INK = """(ids) => ids.map((id) => getComputedStyle(document.querySelector(`.part[data-part="${id}"]`)).getPropertyValue('--part').trim())"""


def rgb(text):
    return tuple(int(v) for v in text[text.index("(") + 1 : text.index(")")].split(",")[:3])


def hex_rgb(text):
    return tuple(int(text[i : i + 2], 16) for i in (1, 3, 5))


def pixels(image):
    return list(image.get_flattened_data()) if hasattr(image, "get_flattened_data") else list(image.getdata())


def as_it_was(before, after):
    """Whether two pictures of the board are the same, and what differs: (same, how many pixels, by how much at most).

    The browser draws the tilted table's dot grid a hair differently from one time to the next (a level or two of
    255, on a pixel in a thousand, anywhere on the table: seen with nothing but three resistors on it). A model left
    in another lens's finish is nothing like that: it's a whole part, tens of levels out. So: no pixel out by more
    than 2, and fewer than one in a hundred out at all.
    """
    differ = [max(px) for px in pixels(ImageChops.difference(before, after)) if max(px) > 0]
    most = max(differ, default=0)
    return most <= 2 and len(differ) < before.width * before.height / 100, len(differ), most


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    errors = []

    def board_page(board, programs):
        page = browser.new_context(viewport={"width": 1600, "height": 1000}, reduced_motion="reduce", device_scale_factor=2).new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        # A finish whose program won't compile says so on the console, not as a page error. (A served build has no
        # home folder to ask for: that one request fails, and always did.)
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
        open_project(page, URL, board, programs, wait_ms=3000)
        box = page.locator(".canvas").first.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        return page, box, {"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}

    def to_3d(page):
        page.keyboard.press("3")
        page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
        page.wait_for_timeout(3500)

    def away(page, box):
        page.mouse.move(box["x"] + 300, box["y"] + box["height"] - 60)
        page.wait_for_timeout(700)

    def let_go(page, box):
        """Picks nothing: a click on empty table. (Esc only drops a drag or a wire being drawn.)"""
        page.mouse.click(box["x"] + 300, box["y"] + box["height"] - 60)
        page.wait_for_timeout(500)
        return page.evaluate("() => document.querySelectorAll('.part.selected').length")

    def nudge(page, box):
        """Moves the view a little and back: the frame after it is a plain one, with no shadows drawn again."""
        x, y = box["x"] + 300, box["y"] + box["height"] - 60
        for dx in (6, -6):
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y, steps=3)
            page.mouse.up()
            page.wait_for_timeout(500)

    def pick(page, box, pid):
        r = page.evaluate(RECT, pid)
        page.mouse.click(r[0] + r[2] / 2, r[1] + r[3] / 2)
        page.wait_for_timeout(700)
        return r

    # A board where nothing moves: heat on and off must leave it as it was.
    page, box, clip = board_page(STILL, {})
    to_3d(page)
    # The hint about 3D goes after a while: before the first picture, not between the two.
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    nudge(page, box)
    away(page, box)
    page.screenshot(path=str(SHOTS / "still-before.png"), clip=clip)
    calls_plain = page.evaluate(COST)
    page.keyboard.press("h")
    page.wait_for_timeout(1200)
    pick(page, box, "b3")
    check(let_go(page, box) == 0, "a click on empty table picks nothing")
    nudge(page, box)
    away(page, box)
    calls_heat = page.evaluate(COST)
    page.screenshot(path=str(SHOTS / "still-heat.png"), clip=clip)
    page.keyboard.press("h")
    page.wait_for_timeout(1200)
    page.screenshot(path=str(SHOTS / "still-after.png"), clip=clip)
    before, after = (Image.open(SHOTS / f"still-{name}.png").convert("RGB") for name in ("before", "after"))
    same, count, most = as_it_was(before, after)
    check(same, "heat on, a part picked under it, heat off: the picture is as it was", f"{count} of {before.width * before.height} pixels differ, by at most {most} of 255")
    # Fewer is expected: a piece with a finish for each face is one draw under heat, not one for each, and the shadow
    # catcher is out. More would mean parts had fallen out of their batches, and were being drawn one by one.
    check(calls_heat <= calls_plain, "a steady frame takes no more draw calls with heat than without", f"{calls_plain} without, {calls_heat} with")
    # A round of lenses: through x-ray, to heat from it, back through x-ray, and off.
    page.keyboard.press("x")
    page.wait_for_timeout(1000)
    pressed = page.evaluate("() => document.querySelector('[role=radio][aria-keyshortcuts=X]')?.getAttribute('aria-checked')")
    page.screenshot(path=str(SHOTS / "still-xray.png"), clip=clip)
    for key in ("h", "x", "x"):
        page.keyboard.press(key)
        page.wait_for_timeout(1000)
    away(page, box)
    page.screenshot(path=str(SHOTS / "still-round.png"), clip=clip)
    after_round = Image.open(SHOTS / "still-round.png").convert("RGB")
    same, count, most = as_it_was(before, after_round)
    seen = as_it_was(before, Image.open(SHOTS / "still-xray.png").convert("RGB"))
    check(pressed == "true" and not seen[0] and seen[2] > 40, "X looks at the board through x-ray", f"{seen[1]} pixels changed, by up to {seen[2]} of 255")
    check(same, "x-ray, heat, x-ray, off: the picture is as it was", f"{count} pixels differ, by at most {most} of 255")
    page.context.close()

    # A live board: colours against the key.
    page, box, clip = board_page(LIVE, {"u1": PROGRAM})
    page.keyboard.press("h")
    page.wait_for_selector(".heat-legend", timeout=20000)
    page.wait_for_timeout(1200)
    lines = page.evaluate("() => [...document.querySelectorAll('.heat-wire')].map((w) => w.getAttribute('stroke'))")
    check(len(lines) == 1, "in 2D, the one wire that heats is drawn in the scale's colour, and no other", json.dumps(lines))
    glows = page.evaluate("() => document.querySelectorAll('.heat-glow, radialGradient[id^=heat-]').length")
    check(glows == 0, "in 2D, nothing glows", f"{glows} glows")
    ink = page.evaluate(INK, ["m1", "b2"])
    hottest = page.evaluate("() => getComputedStyle(document.querySelector('.heat-legend li .heat-swatch')).backgroundColor")
    check(hex_rgb(ink[0]) == rgb(hottest) and ink[0] != ink[1], "in 2D, a hot part's symbol is drawn in the colour the key gives it, a cold part's in cold's", f"M1 {ink[0]}, key {hottest}, cold B2 {ink[1]}")
    page.screenshot(path=str(SHOTS / "heat-2d.png"), clip=clip)
    to_3d(page)
    away(page, box)
    page.screenshot(path=str(SHOTS / "heat-3d.png"), clip=clip)
    for pid, what in (("b1", "a 9 V battery, warm"), ("m1", "a TT motor, hot"), ("b2", "a 9 V battery, cold")):
        r = pick(page, box, pid)
        key = page.evaluate(PICKED)
        let_go(page, box)
        away(page, box)
        path = SHOTS / f"sample-{pid}.png"
        region = {"x": max(box["x"], r[0] - 30), "y": max(box["y"], r[1] - 160), "width": r[2] + 60, "height": r[3] + 190}
        page.screenshot(path=str(path), clip=region)
        want = rgb(key["colour"]) if key and key["name"] == pid.upper() else None
        # A flat face is one colour over hundreds of pixels. Its sides are other bands, a step or more of the scale
        # away, so only its top can be the key's colour to within one part in 255.
        def top_off(shot):
            faces = [colour for colour, n in Counter(pixels(Image.open(shot).convert("RGB"))).most_common(60) if n > 300]
            return min((max(abs(x - y) for x, y in zip(face, want)) for face in faces), default=None) if want else None

        resting = top_off(path)
        # Pointed at, it's drawn from its own model, with a rim of light that mustn't reach the face that's read.
        page.mouse.move(r[0] + r[2] / 2, r[1] + r[3] / 2)
        page.wait_for_timeout(700)
        page.screenshot(path=str(SHOTS / f"sample-{pid}-pointed.png"), clip=region)
        pointed = top_off(SHOTS / f"sample-{pid}-pointed.png")
        away(page, box)
        check(resting is not None and resting <= 1 and pointed is not None and pointed <= 1, f"{what}: its top is the key's colour, resting and pointed at", f"key {key}, off by {resting} resting and {pointed} pointed at, of 255")
    pick(page, box, "u1")
    key = page.evaluate(KEY)
    check("Picked" in key and "regulator" in key and "chip" in key, "a picked part is named in the key, and an ESP32's hot spots are", " / ".join(key.split("\n")[-6:]))
    away(page, box)
    page.screenshot(path=str(SHOTS / "heat-3d-picked.png"), clip=clip)
    check("Cold: under 1 mW" in key, "the key says what cold looks like")
    check(not errors, "no page errors, and none on the console", "; ".join(errors[:3]))
    browser.close()

print(f"pictures in {SHOTS}")
print("all passed" if failed == 0 else f"{failed} failed")
sys.exit(1 if failed else 0)
