"""A selection box in 3D (docs/3d.md §14): Shift-drag on empty table. On a lit LED loop of its own, with a real mouse
and motion on:

- a plain drag on empty table still turns the view, and selects nothing;
- with Shift held it draws a box flat on the screen instead, the view stays where it is, and the parts whose models
  are drawn in the box are selected, with the wires that run through it; a part outside it isn't;
- a second Shift-drag adds to what's selected;
- a Shift-click on empty table changes nothing, and a plain click there clears the selection;
- with a part in focus no box is drawn;
- nothing was saved by any of it, and there's no error on the page.

    python tools/probes/select_3d.py http://127.0.0.1:5197 [--shots <folder>]
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

from common import open_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
if SHOTS:
    SHOTS.mkdir(parents=True, exist_ok=True)
fails = []


def check(what, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + what + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(what)


def part(i, kind, label, x, y, props=None):
    return {"id": i, "kind": kind, "label": label, "x": x, "y": y, "rotation": 0, "props": props or {}}


def wire(i, a, b):
    end = lambda s: dict(zip(("part", "pin"), s.split(".")))
    return {"id": i, "label": i.upper(), "a": end(a), "b": end(b), "metres": 0.1}


BOARD = {
    "version": 1,
    "parts": [
        part("p1", "battery", "B1", -300, 0, {"supply": "9v"}),
        part("p2", "resistor", "R1", -60, -160, {"ohms": 330}),
        part("p3", "led", "D1", 160, 0),
        part("p4", "ground", "GND1", -300, 220),
    ],
    "wires": [wire("w1", "p1.plus", "p2.a"), wire("w2", "p2.b", "p3.anode"), wire("w3", "p3.cathode", "p1.minus"), wire("w4", "p1.minus", "p4.pin")],
    "nextId": 20,
}
SAVED = "() => JSON.parse(localStorage.getItem('bench.files:projects/probe/board.json'))"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
PICKED = """() => ({
  parts: [...document.querySelectorAll('.part.selected')].map((el) => el.getAttribute('data-part')).sort(),
  // The wires' lines are drawn in the board's own order: w1, w2, w3, w4.
  wires: [...document.querySelectorAll('.wire-line')].flatMap((el, n) => (el.classList.contains('selected') ? [`w${n + 1}`] : [])),
})"""
RECT = """(id) => { const r = document.querySelector(`.part[data-part="${id}"] .part-hit`).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }"""
RECTS = "() => [...document.querySelectorAll('.part .part-hit')].flatMap((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y]; })"

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    page = b.new_context(viewport={"width": 1500, "height": 950}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
    open_project(page, URL, BOARD)
    saved = page.evaluate(SAVED)
    pane = page.locator(".pane-board").first.bounding_box()
    aside = (pane["x"] + pane["width"] - 40, pane["y"] + pane["height"] - 300)
    page.mouse.move(pane["x"] + pane["width"] / 2, pane["y"] + pane["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.mouse.move(*aside)
    page.wait_for_timeout(2500)
    step = [0]

    def shot(name):
        step[0] += 1
        if SHOTS:
            page.screenshot(path=str(SHOTS / f"{step[0]:02d}-{name}.png"), clip={"x": pane["x"], "y": pane["y"], "width": pane["width"], "height": pane["height"]})

    def empty(at):
        """The nearest place to `at`, going up the page, where the pointer is on nothing."""
        x, y = at
        for _ in range(30):
            page.mouse.move(x - 2, y)
            page.mouse.move(x, y)
            page.wait_for_timeout(40)
            if page.evaluate(HOVER) is None:
                return (x, y)
            y -= 8
        sys.exit(f"no empty table found near {at}")

    def drag(start, end, shift, hold=None):
        """Drags from one place to another, with Shift held or not; `hold` is called before the button is let go."""
        page.mouse.move(*start)
        if shift:
            page.keyboard.down("Shift")
        page.mouse.down()
        for i in range(1, 13):
            page.mouse.move(start[0] + (end[0] - start[0]) * i / 12, start[1] + (end[1] - start[1]) * i / 12)
            page.wait_for_timeout(16)
        page.wait_for_timeout(120)
        seen = hold() if hold else None
        page.mouse.up()
        if shift:
            page.keyboard.up("Shift")
        page.mouse.move(*aside)
        page.wait_for_timeout(500)
        return seen

    battery, resistor, led = (page.evaluate(RECT, pid) for pid in ("p1", "p2", "p3"))

    # A plain drag on empty table: the view turns.
    where = page.evaluate(RECTS)
    clear = empty((pane["x"] + pane["width"] * 0.5, pane["y"] + pane["height"] * 0.82))
    drag(clear, (clear[0] + 90, clear[1]), shift=False)
    turned = page.evaluate(RECTS)
    check("a plain drag on empty table still turns the view, and selects nothing", max(abs(a - b) for a, b in zip(where, turned)) > 5 and page.evaluate(PICKED) == {"parts": [], "wires": []}, str(page.evaluate(PICKED)))
    drag(clear, (clear[0] - 90, clear[1]), shift=False)

    # Shift-drag round the resistor and the LED, not the battery.
    battery, resistor, led = (page.evaluate(RECT, pid) for pid in ("p1", "p2", "p3"))
    where = page.evaluate(RECTS)
    start = empty((led[0] + led[2] + 60, min(resistor[1], led[1]) - 70))
    end = ((battery[0] + battery[2] + resistor[0]) / 2 + 20, led[1] + led[3] + 40)
    drawn = drag(start, end, shift=True, hold=lambda: (page.locator(".board-hud .marquee").count(), shot("box-being-drawn")))
    picked = page.evaluate(PICKED)
    still = max(abs(a - b) for a, b in zip(where, page.evaluate(RECTS)))
    check("with Shift held a box is drawn flat on the screen, and the view stays where it is", drawn is not None and drawn[0] == 1 and still < 0.01 and page.locator(".board-hud .marquee").count() == 0, f"{drawn[0] if drawn else 0} box while dragging; parts moved by {still:.3f} px in the view")
    check("the parts drawn in it are selected, with the wires that run through it, and the battery outside it isn't", picked["parts"] == ["p2", "p3"] and "w2" in picked["wires"], str(picked))
    shot("resistor-and-led-selected")

    # A second one, round the battery: added.
    start = empty((battery[0] - 70, battery[1] - 90))
    drag(start, (battery[0] + battery[2] * 0.6, battery[1] + battery[3] * 0.7), shift=True)
    more = page.evaluate(PICKED)
    check("a second Shift-drag adds to what's selected", more["parts"] == ["p1", "p2", "p3"] and set(picked["wires"]) <= set(more["wires"]), str(more))
    shot("all-three-selected")

    # A Shift-click on empty table changes nothing; a plain click clears.
    page.keyboard.down("Shift")
    page.mouse.click(*clear)
    page.keyboard.up("Shift")
    page.mouse.move(*aside)
    page.wait_for_timeout(400)
    kept = page.evaluate(PICKED)
    page.mouse.click(*clear)
    page.mouse.move(*aside)
    page.wait_for_timeout(400)
    check("a Shift-click on empty table changes nothing, and a plain click there clears the selection", kept == more and page.evaluate(PICKED) == {"parts": [], "wires": []}, f"{kept} then {page.evaluate(PICKED)}")

    # With a part in focus: no box.
    body = None
    for iy in range(int(battery[3] / 6) + 1):
        for ix in range(int(battery[2] / 6) + 1):
            x, y = battery[0] + ix * 6, battery[1] + iy * 6
            page.mouse.move(x - 2, y)
            page.mouse.move(x, y)
            page.wait_for_timeout(30)
            if page.evaluate(HOVER) == "grab":
                body = (x, y)
                break
        if body:
            break
    if body is None:
        check("a part's model can be pointed at, to focus on it", False, "the battery's wasn't found under the pointer")
    else:
        page.mouse.click(*body)
        page.keyboard.press("f")
        page.wait_for_selector(".focus-bar", timeout=10000)
        page.mouse.move(*aside)
        page.wait_for_timeout(1500)
        corner = (pane["x"] + 140, pane["y"] + pane["height"] - 200)
        boxes = drag(corner, (corner[0] + 160, corner[1] - 120), shift=True, hold=lambda: page.locator(".board-hud .marquee").count())
        check("with a part in focus no box is drawn", boxes == 0 and page.evaluate(PICKED)["parts"] == ["p1"], f"{boxes} boxes; {page.evaluate(PICKED)}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(1800)

    check("nothing was saved by any of it", page.evaluate(SAVED) == saved)
    check("no errors on the page or its console", not errors, "; ".join(errors[:3]))
    b.close()

print("all passed" if not fails else f"{len(fails)} FAILED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
