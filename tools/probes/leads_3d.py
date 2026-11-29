"""The meter's leads in 3D (docs/3d.md §14). On a lit LED loop of its own, with a real mouse and motion on:

- leads put across the LED in 2D stay across it when the board goes to 3D, and the meter reads the same;
- in 3D a lead is picked up by its grip and put on a pin's point on a model (the 9 V battery's + snap, which is up
  on top of it): the place it would land is marked as it's carried, its tip ends up on that point, and the meter
  reads the battery;
- its tip stays on that point as the view turns, and when the view is turned by hand in one big move the tip is
  where it belongs in that same frame;
- a part dragged across the table takes a lead that's on it along, and brings it back when that's undone;
- the clamp closes round a wire in 3D, where the wire is drawn, and reads the loop's current;
- back in 2D the leads are on the same pin and the same wire, and read the same;
- with a part in focus a lead can't be picked up; and taken apart, a battery's snap takes the lead on it along;
- nothing was saved by any of it, and there's no error on the page.

    python tools/probes/leads_3d.py http://127.0.0.1:5197 [--shots <folder>]
"""
import json
import pathlib
import re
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
READS = "() => document.querySelector('.meter-chip text')?.textContent ?? null"
CALLS = "() => Number(document.querySelector('canvas.board-3d').dataset.calls)"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
NAMED = "() => document.querySelector('.pad-tip')?.dataset.pad ?? null"
# A lead's tip, in the page: the top of its needle (or the top of the clamp's jaw).
TIP = """(tool) => {
  const hit = document.querySelector(`[data-tool="${tool}"] .tool-hit`).getBoundingClientRect();
  return [hit.x + hit.width / 2, hit.y - (tool === 'clamp' ? 14 : 9)];
}"""
GRIP = """(tool) => { const hit = document.querySelector(`[data-tool="${tool}"] .tool-hit`).getBoundingClientRect(); return [hit.x + hit.width / 2, hit.y + hit.height / 2]; }"""
PIN = """(key) => { const r = document.querySelector(`[data-pin="${key}"] .pin`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }"""
# How far a place in the page is from each wire as the 2D board draws it, in pixels, nearest first.
WIRES_NEAR = """([x, y]) => [...document.querySelectorAll('path.wire-hit[data-wire]')].map((path) => {
  const m = path.getScreenCTM(); const whole = path.getTotalLength(); let best = Infinity;
  for (let n = 0; n <= 400; n++) { const at = path.getPointAtLength((whole * n) / 400); const on = new DOMPoint(at.x, at.y).matrixTransform(m); best = Math.min(best, Math.hypot(on.x - x, on.y - y)); }
  return [path.getAttribute('data-wire'), Math.round(best * 10) / 10];
}).sort((a, b) => a[1] - b[1])"""
RECT = """(id) => { const r = document.querySelector(`.part[data-part="${id}"] .part-hit`).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }"""


def number(text):
    """A reading as a number in its base unit: "22.0 mA" is 0.022."""
    m = re.match(r"^\s*(-?[0-9.]+)\s*([munµ]?)([VA])", text or "")
    return None if not m else float(m.group(1)) * {"": 1, "m": 1e-3, "µ": 1e-6, "u": 1e-6, "n": 1e-9}[m.group(2)]


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    page = b.new_context(viewport={"width": 1500, "height": 950}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
    page.goto(f"{URL}/#/")
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    open_project(page, URL, BOARD)
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    page.reload()
    page.wait_for_selector("[data-part]")
    page.wait_for_timeout(1800)
    saved = page.evaluate(SAVED)
    pane = page.locator(".pane-board").first.bounding_box()
    aside = (pane["x"] + pane["width"] - 40, pane["y"] + pane["height"] - 300)
    step = [0]

    def shot(name):
        step[0] += 1
        if SHOTS:
            page.mouse.move(*aside)
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS / f"{step[0]:02d}-{name}.png"), clip={"x": pane["x"], "y": pane["y"], "width": pane["width"], "height": pane["height"]})

    def carry(tool, to, steps=14):
        """Picks a lead up by its grip and carries it until its tip is at `to`; says whether a landing was marked on the way."""
        grip = page.evaluate(GRIP, tool)
        tip = page.evaluate(TIP, tool)
        end = (to[0] + grip[0] - tip[0], to[1] + grip[1] - tip[1])
        page.mouse.move(*grip)
        page.mouse.down()
        for i in range(1, steps + 1):
            page.mouse.move(grip[0] + (end[0] - grip[0]) * i / steps, grip[1] + (end[1] - grip[1]) * i / steps)
            page.wait_for_timeout(16)
        page.wait_for_timeout(120)
        marked = page.locator(".board-hud .snap, .board .snap").count()
        page.mouse.up()
        page.mouse.move(*aside)
        page.wait_for_timeout(500)
        return marked

    def find(want, around, hover, every=10):
        """A place in a box of the page where the pointer is on what's wanted: a pin's point by its name, or a wire.
        Tried every few pixels: a pin's point is only a few across."""
        x0, y0, w, h = around
        for iy in range(int(h / every) + 1):
            for ix in range(int(w / every) + 1):
                x, y = x0 + ix * every, y0 + iy * every
                page.mouse.move(x - 2, y)
                page.mouse.move(x, y)
                page.wait_for_timeout(30)
                if page.evaluate(HOVER) != hover:
                    continue
                if want is None or page.evaluate(NAMED) == want:
                    return (x, y)
        return None

    # In 2D: across the LED.
    for tool, pin in (("red", "p3.anode"), ("black", "p3.cathode")):
        carry(tool, page.evaluate(PIN, pin))
    across = page.evaluate(READS)
    check("in 2D the leads across the LED read its forward voltage", number(across) is not None and 1.5 < number(across) < 2.6, str(across))
    shot("2d-across-led")

    # To 3D: still across it.
    page.mouse.move(pane["x"] + pane["width"] / 2, pane["y"] + pane["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.mouse.move(*aside)
    page.wait_for_timeout(2500)
    check("in 3D they're still across it, and the meter reads the same", page.evaluate(READS) == across, str(page.evaluate(READS)))
    shot("3d-across-led")

    # The red lead onto the battery's + snap, up on its model.
    box = page.evaluate(RECT, "p1")
    # Its snaps are on top of it, which from here is over the top edge of where its symbol lies.
    grown = (box[0] - 30, box[1] - 70, box[2] + 60, 130)
    snap = find("p1.plus", grown, "pad", every=3)
    if snap is None:
        check("the battery's + snap can be pointed at in 3D", False, "not found under the pointer")
    else:
        on_table = page.evaluate(PIN, "p1.plus")
        marked = carry("red", snap)
        tip = page.evaluate(TIP, "red")
        battery = page.evaluate(READS)
        check("a lead carried to a pin's point in 3D has its landing marked on the way", marked == 1, f"{marked} marks")
        check("its tip is on that point, up on the model", abs(tip[0] - snap[0]) <= 6 and abs(tip[1] - snap[1]) <= 6, f"tip {[round(v) for v in tip]}, the snap {[round(v) for v in snap]}, its pin on the table {[round(v) for v in on_table]}")
        check("the meter reads the battery, less what the LED's wire drops", number(battery) is not None and 8.5 < number(battery) < 9.5, str(battery))
        shot("3d-red-on-battery")

        # The view turns: the tip goes with the snap.
        page.get_by_role("button", name="Turn the view left").click()
        page.mouse.move(*aside)
        page.wait_for_timeout(900)
        turned = page.evaluate(TIP, "red")
        again = find("p1.plus", (turned[0] - 12, turned[1] - 12, 24, 24), "pad", every=2)
        page.mouse.move(*aside)
        page.wait_for_timeout(300)
        check("as the view turns the tip stays on the snap", again is not None and (abs(turned[0] - tip[0]) > 3 or abs(turned[1] - tip[1]) > 3) and page.evaluate(READS) == battery, f"tip went from {[round(v) for v in tip]} to {[round(v) for v in turned]}; the snap is {'under it' if again else 'not under it'}")
        page.get_by_role("button", name="Turn the view right").click()
        page.wait_for_timeout(900)

        # The view turned by hand, in one big move: the tip is where it belongs in that same frame, not the next. (The
        # board draws before the 3D layer has been given the new view, so the tip is placed from the view itself.)
        clear = [pane["x"] + pane["width"] * 0.5, pane["y"] + pane["height"] * 0.85]
        for _ in range(20):
            page.mouse.move(clear[0] - 2, clear[1])
            page.mouse.move(*clear)
            page.wait_for_timeout(40)
            if page.evaluate(HOVER) is None:
                break
            clear[1] -= 8
        rested = page.evaluate(TIP, "red")
        page.mouse.down()
        page.mouse.move(clear[0] + 8, clear[1])
        page.wait_for_timeout(250)
        page.mouse.move(clear[0] + 96, clear[1])
        page.wait_for_timeout(300)
        jumped = page.evaluate(TIP, "red")
        page.mouse.up()
        page.mouse.move(*aside)
        page.wait_for_timeout(500)
        settled = page.evaluate(TIP, "red")
        off = max(abs(jumped[0] - settled[0]), abs(jumped[1] - settled[1]))
        went = max(abs(jumped[0] - rested[0]), abs(jumped[1] - rested[1]))
        check("turned by hand in one move, the tip is where it belongs at once", off <= 1.5 and went > 5, f"it went {went:.0f} px with the view, and was {off:.1f} px from where it settled")
        page.mouse.move(*clear)
        page.mouse.down()
        page.mouse.move(clear[0] - 8, clear[1])
        page.wait_for_timeout(100)
        page.mouse.move(clear[0] - 96, clear[1])
        page.mouse.up()
        page.mouse.move(*aside)
        page.wait_for_timeout(500)

    # The battery dragged across the table with the lead on its snap: the lead goes with it. (One undo puts it back.)
    if snap is not None:
        body = find(None, page.evaluate(RECT, "p1"), "grab", every=6)
        if body is None:
            check("the battery's model can be pointed at, to drag it", False, "not found under the pointer")
        else:
            lead_was = page.evaluate(TIP, "red")
            page.mouse.move(*body)
            page.wait_for_timeout(120)
            page.mouse.down()
            for i in range(1, 16):
                page.mouse.move(body[0] - 4 * i, body[1] + 3 * i)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.mouse.move(*aside)
            page.wait_for_timeout(1200)
            lead_now = page.evaluate(TIP, "red")
            under = find("p1.plus", (lead_now[0] - 12, lead_now[1] - 12, 24, 24), "pad", every=2)
            page.mouse.move(*aside)
            went = max(abs(lead_now[0] - lead_was[0]), abs(lead_now[1] - lead_was[1]))
            check("dragged across the table, the battery takes the lead on its snap with it", went > 20 and under is not None and page.evaluate(READS) == battery, f"the tip went {went:.0f} px; the snap is {'under it' if under else 'not under it'}; {page.evaluate(READS)}")
            page.keyboard.press("Control+z")
            page.mouse.move(*aside)
            page.wait_for_timeout(1200)
            back = page.evaluate(TIP, "red")
            check("…and back with it when that's undone", max(abs(back[0] - lead_was[0]), abs(back[1] - lead_was[1])) <= 2 and page.evaluate(SAVED) == saved, f"tip {[round(v) for v in back]} (was {[round(v) for v in lead_was]})")
            # The drag left the battery picked, with its turn ring round it: a click on empty table puts that away, so
            # a later press on the battery is on the battery and not on its ring.
            page.mouse.click(clear[0], clear[1])
            page.mouse.move(*aside)
            page.wait_for_timeout(400)

    # The clamp round a wire of the loop, where it's drawn in 3D.
    page.keyboard.press("a")
    page.wait_for_timeout(400)
    resistor = page.evaluate(RECT, "p2")
    led = page.evaluate(RECT, "p3")
    # Between the resistor and the LED: only the loop's own wire runs there.
    between = (resistor[0] + resistor[2], min(resistor[1], led[1]) - 20, max(40, led[0] - resistor[0] - resistor[2]), abs(led[1] - resistor[1]) + resistor[3] + 40)
    on_wire = find(None, between, "wire")
    if on_wire is None:
        check("a wire can be pointed at in 3D", False, "not found under the pointer")
    else:
        marked = carry("clamp", on_wire)
        amps = page.evaluate(READS)
        check("the clamp closes round a wire in 3D, and reads the loop's current", marked == 1 and number(amps) is not None and 0.015 < number(amps) < 0.03, f"{amps}; {marked} marks")
        shot("3d-clamp-on-wire")
        # Back in 2D: the same wire, the same reading; and the red lead on the battery's + pin.
        page.keyboard.press("2")
        page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
        page.mouse.move(*aside)
        page.wait_for_timeout(1500)
        flat = page.evaluate(READS)
        near = page.evaluate(WIRES_NEAR, page.evaluate(TIP, "clamp"))
        # It was put on the wire from the resistor to the LED (w2), which is the only wire that runs between them.
        check("back in 2D the clamp is round the same wire, where that wire is drawn there", number(flat) is not None and abs(number(flat) - number(amps)) <= 0.0005 and near[0][0] == "w2" and near[0][1] <= 3, f"{flat} (was {amps}); nearest wires to its jaws {near[:2]}")
        page.keyboard.press("v")
        page.wait_for_timeout(500)
        tip = page.evaluate(TIP, "red")
        pin = page.evaluate(PIN, "p1.plus")
        check("and the red lead is on the battery's + pin, reading as it did", abs(tip[0] - pin[0]) <= 3 and abs(tip[1] - pin[1]) <= 3 and (snap is None or page.evaluate(READS) == battery), f"tip {[round(v) for v in tip]}, pin {[round(v) for v in pin]}, {page.evaluate(READS)}")
        shot("2d-after")
        page.keyboard.press("3")
        page.wait_for_function("() => document.querySelector('.board.tilted') !== null", timeout=30000)
        page.wait_for_selector(".view-note", state="detached", timeout=60000)
        page.mouse.move(*aside)
        page.wait_for_timeout(2000)

    # With a part in focus, a lead can't be picked up.
    battery_box = page.evaluate(RECT, "p1")
    body = find(None, battery_box, "grab", every=6)
    if body is None:
        check("a part's model can be pointed at, to focus on it", False, "the battery's wasn't found under the pointer")
    else:
        page.mouse.click(*body)
        page.keyboard.press("f")
        page.wait_for_selector(".focus-bar", timeout=10000)
        page.mouse.move(*aside)
        page.wait_for_timeout(1500)
        # The red lead is on the battery, which is what's in focus: it's in the view to be pressed.
        before = page.evaluate(TIP, "red")
        reads = page.evaluate(READS)
        grip = page.evaluate(GRIP, "red")
        page.mouse.move(*grip)
        page.mouse.down()
        page.mouse.move(grip[0] + 60, grip[1] - 40, steps=6)
        page.mouse.up()
        page.mouse.move(*aside)
        page.wait_for_timeout(500)
        # The press moved the view instead, so the tip may have moved with what it's on; it's on the same thing.
        in_view = pane["x"] < grip[0] < pane["x"] + pane["width"] and pane["y"] < grip[1] < pane["y"] + pane["height"]
        check("with a part in focus a lead isn't picked up", in_view and page.evaluate(READS) == reads and page.locator(".tool.held").count() == 0, f"{reads} before, {page.evaluate(READS)} after; tip {[round(v) for v in before]} to {[round(v) for v in page.evaluate(TIP, 'red')]}")
        # Taken apart, the battery's snaps lift away with its top, and what's on them goes too: the lead on the + snap,
        # and (not looked at here) its wire. Put together, the lead is back where it was.
        if snap is not None:
            page.keyboard.press("Escape")
            page.mouse.move(*aside)
            page.wait_for_timeout(1800)
            calls = page.evaluate(CALLS)
            page.keyboard.press("f")
            page.wait_for_selector(".focus-bar", timeout=10000)
            page.mouse.move(*aside)
            page.wait_for_timeout(1700)
            together = page.evaluate(TIP, "red")
            reads = page.evaluate(READS)
            page.locator(".focus-bar").get_by_role("button", name="Take it apart").click()
            page.mouse.move(*aside)
            page.wait_for_timeout(2500)
            lifted = page.evaluate(TIP, "red")
            page.locator(".focus-bar").get_by_role("button", name="Put it together").click()
            page.mouse.move(*aside)
            page.wait_for_timeout(2500)
            again = page.evaluate(TIP, "red")
            went = max(abs(lifted[0] - together[0]), abs(lifted[1] - together[1]))
            back = max(abs(again[0] - together[0]), abs(again[1] - together[1]))
            check("taken apart, the battery's + snap takes the lead on it along, and brings it back when it's put together", went > 15 and back <= 2 and page.evaluate(READS) == reads, f"the tip went {went:.0f} px (the view moves too) and came back to within {back:.1f} px; {page.evaluate(READS)}")
        page.keyboard.press("Escape")
        page.mouse.move(*aside)
        page.wait_for_timeout(1800)
        if snap is not None:
            check("let go of after that, the board is drawn with the draw calls it had", page.evaluate(CALLS) == calls, f"{calls} before, {page.evaluate(CALLS)} after")

    now = page.evaluate(SAVED)
    changed = [f"{a['id']}: {a} -> {b}" for a, b in zip(saved["parts"], now["parts"]) if a != b] + ([f"wires differ"] if saved["wires"] != now["wires"] else [])
    check("nothing was saved by any of it", now == saved, "; ".join(changed)[:300])
    check("no errors on the page or its console", not errors, "; ".join(errors[:3]))
    b.close()

print("all passed" if not fails else f"{len(fails)} FAILED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
