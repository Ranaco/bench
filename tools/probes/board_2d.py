"""Everything you do on the 2D board, done for real with a mouse and with fingers, and what came of it.

It prints one line per action with the result, read back from the saved board and the page. Run it against two
builds and compare the output to see whether a change to the board altered anything:

    python tools/probes/board_2d.py http://127.0.0.1:5197 > new.txt
    python tools/probes/board_2d.py http://127.0.0.1:5198 > old.txt

Add --shots <folder> to save a screenshot after each action as well.
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from common import open_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
if SHOTS:
    SHOTS.mkdir(parents=True, exist_ok=True)


def part(i, kind, label, x, y, props=None, rotation=0):
    return {"id": i, "kind": kind, "label": label, "x": x, "y": y, "rotation": rotation, "props": props or {}}


def wire(i, a, b):
    end = lambda s: dict(zip(("part", "pin"), s.split(".")))
    return {"id": i, "label": i.upper(), "a": end(a), "b": end(b), "metres": 0.1}


# A lit LED loop, with a knob, a button and a slide switch standing by.
BOARD = {
    "version": 1,
    "parts": [
        part("p1", "battery", "B1", -300, 0, {"supply": "9v"}),
        part("p2", "resistor", "R1", -100, -120, {"ohms": 330}),
        part("p3", "led", "D1", 100, 0),
        part("p4", "ground", "GND1", -300, 200),
        part("p5", "knob", "RV1", 340, -160, {"turn": 0.5}),
        part("p6", "button", "BTN1", 340, 40),
        part("p7", "switch", "SW1", 340, 200, {"side": "a"}),
    ],
    "wires": [wire("w1", "p1.plus", "p2.a"), wire("w2", "p2.b", "p3.anode"), wire("w3", "p3.cathode", "p1.minus"), wire("w4", "p1.minus", "p4.gnd")],
    "nextId": 20,
}

STATE = """() => {
  const board = JSON.parse(localStorage.getItem('bench.files:projects/probe/board.json'));
  const at = (id) => { const p = board.parts.find((p) => p.id === id); return p ? [p.x, p.y, p.rotation] : null; };
  return {
    parts: board.parts.length, wires: board.wires.length, junctions: board.parts.filter((p) => p.kind === 'junction').length,
    p2: at('p2'), p3: at('p3'), knob: board.parts.find((p) => p.id === 'p5')?.props.turn, side: board.parts.find((p) => p.id === 'p7')?.props.side,
    selected: [...document.querySelectorAll('.part.selected')].map((el) => el.getAttribute('data-part')).sort(),
    wireSelected: document.querySelectorAll('.wire-line.selected').length,
    zoom: document.querySelector('.zoom-level')?.textContent,
    viewBox: document.querySelector('.canvas svg.board').getAttribute('viewBox').split(' ').map((v) => Math.round(Number(v))),
    meter: document.querySelector('.meter-chip text')?.textContent,
    menu: [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((el) => el.textContent.trim()).slice(0, 4),
    held: document.querySelectorAll('.tool.held').length,
  };
}"""

CENTRE = """(selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }"""


class Probe:
    def __init__(self, page):
        self.page = page
        self.step = 0

    def at(self, selector):
        point = self.page.evaluate(CENTRE, selector)
        if point is None:
            raise RuntimeError(f"nothing matches {selector}")
        return point

    def pin(self, ref):
        return self.at(f'[data-pin="{ref}"] .pin')

    def body(self, part_id):
        return self.at(f'[data-part="{part_id}"] .part-hit')

    def drag(self, start, end, button="left", steps=8):
        mouse = self.page.mouse
        mouse.move(*start)
        mouse.down(button=button)
        for i in range(1, steps + 1):
            mouse.move(start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps)
        mouse.up(button=button)

    def report(self, what):
        self.page.wait_for_timeout(500)
        self.step += 1
        state = self.page.evaluate(STATE)
        print(f"{self.step:2d}. {what}: {json.dumps(state, sort_keys=True)}")
        if SHOTS:
            self.page.screenshot(path=str(SHOTS / f"{self.step:02d}.png"))


def mouse_run(browser):
    page = browser.new_context(viewport={"width": 1600, "height": 1000}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{URL}/#/")
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    open_project(page, URL, BOARD)
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    page.reload()
    page.wait_for_selector("[data-part]")
    page.wait_for_timeout(1500)
    p = Probe(page)
    print("== mouse")
    p.report("as opened")

    page.mouse.click(*p.body("p3"))
    p.report("click the LED")

    x, y = p.body("p2")
    p.drag((x, y), (x + 83, y - 47))
    p.report("drag the resistor 83 px right, 47 px up")

    p.drag(p.pin("p5.a"), p.pin("p6.a"))
    p.report("drag a wire from the knob's pin 1 to the button")

    page.mouse.click(*p.pin("p5.b"))
    page.mouse.move(*p.pin("p7.common"))
    page.mouse.click(*p.pin("p7.common"))
    p.report("click the knob's pin 3, then the switch's common pin")

    a, b = p.pin("p3.cathode"), p.pin("p1.minus")
    mid = ((a[0] + b[0]) / 2, b[1]) if abs(a[1] - b[1]) > 4 else ((a[0] + b[0]) / 2, a[1])
    wire_point = page.evaluate("""() => { const path = document.querySelector('[data-wire="w3"]'); const at = path.getPointAtLength(path.getTotalLength() * 0.35);
        const m = path.getScreenCTM(); const p = new DOMPoint(at.x, at.y).matrixTransform(m); return [p.x, p.y]; }""")
    p.drag(wire_point, p.pin("p6.b"))
    p.report("pull a wire out of the LED's return wire, to the button's other pin")

    page.mouse.click(*wire_point)
    p.report("click that wire")
    page.keyboard.press("Escape")

    left, top = p.body("p5")[0] - 110, p.body("p5")[1] - 90
    p.drag((left, top), (p.body("p7")[0] + 110, p.body("p7")[1] + 70))
    p.report("drag a box round the knob, button and switch")
    page.keyboard.press("Escape")

    page.mouse.click(*p.body("p3"), button="right")
    p.report("right-click the LED")
    page.keyboard.press("Escape")
    empty = (p.body("p3")[0], p.body("p3")[1] + 260)
    page.mouse.click(*empty, button="right")
    p.report("right-click empty board")
    page.keyboard.press("Escape")

    page.mouse.move(*empty)
    page.mouse.wheel(0, -400)
    p.report("wheel in over empty board")
    p.drag(empty, (empty[0] - 120, empty[1] - 60), button="right")
    p.report("right-drag the view")
    page.keyboard.down(" ")
    p.drag(empty, (empty[0] + 60, empty[1] + 30))
    page.keyboard.up(" ")
    p.report("Space-drag the view")
    page.locator(".zoom-level").click()
    p.report("fit the parts")

    tile = p.at('.palette-item[aria-label="Capacitor"]')
    p.drag(tile, (p.body("p3")[0] + 20, p.body("p3")[1] + 230), steps=12)
    p.report("drag a capacitor in from Parts")
    page.locator('.palette-item[aria-label="Diode"]').click()
    p.report("click Diode in Parts")

    p.drag(p.at('[data-tool="red"] .tool-hit'), (p.pin("p3.anode")[0], p.pin("p3.anode")[1] + 20))
    p.drag(p.at('[data-tool="black"] .tool-hit'), (p.pin("p3.cathode")[0], p.pin("p3.cathode")[1] + 20))
    p.report("put the voltmeter's leads across the LED")
    page.keyboard.press("a")
    wire_point = page.evaluate("""() => { const path = document.querySelector('[data-wire="w1"]'); const at = path.getPointAtLength(path.getTotalLength() * 0.5);
        const m = path.getScreenCTM(); const pt = new DOMPoint(at.x, at.y).matrixTransform(m); return [pt.x, pt.y]; }""")
    p.drag(p.at('[data-tool="clamp"] .tool-hit'), (wire_point[0], wire_point[1] + 24))
    p.report("clamp the meter round the battery's wire")
    page.keyboard.press("v")

    dial = p.at('[data-actuator="p5"]')
    p.drag(dial, (dial[0] + 60, dial[1] - 30))
    p.report("drag the knob's dial")
    lever = p.at('[data-actuator="p7"]')
    page.mouse.click(*lever)
    p.report("click the switch's lever")
    cap = p.at('[data-actuator="p6"]')
    page.mouse.move(*cap)
    page.mouse.down()
    page.wait_for_timeout(300)
    closed = page.evaluate("() => document.querySelector('[data-part=\"p6\"]').outerHTML.includes('pressed') || null")
    page.mouse.up()
    p.report(f"hold the button's cap (pressed look while held: {closed})")

    page.mouse.click(*p.body("p3"))
    page.keyboard.press("r")
    p.report("select the LED and press R")
    page.keyboard.press("ArrowRight")
    p.report("nudge it right")
    page.keyboard.press("Delete")
    p.report("delete it")
    page.keyboard.press("Control+z")
    p.report("undo")
    print("page errors:", errors or "none")


def touch_run(browser):
    context = browser.new_context(viewport={"width": 1200, "height": 900}, has_touch=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{URL}/#/")
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    open_project(page, URL, BOARD)
    page.evaluate("() => localStorage.setItem('bench.guessFirst', 'off')")
    page.reload()
    page.wait_for_selector("[data-part]")
    page.wait_for_timeout(1500)
    cdp = context.new_cdp_session(page)
    p = Probe(page)

    def touch(kind, points):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in points]})

    def swipe(start, end, steps=8, finger=0):
        touch("touchStart", [(finger, start)])
        for i in range(1, steps + 1):
            touch("touchMove", [(finger, (start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps))])
        touch("touchEnd", [])

    print("== touch")
    p.report("as opened")
    x, y = p.body("p3")
    touch("touchStart", [(0, (x, y))])
    touch("touchEnd", [])
    p.report("tap the LED")
    x, y = p.body("p2")
    swipe((x, y), (x + 70, y + 50))
    p.report("drag the resistor with a finger")
    swipe(p.pin("p5.a"), p.pin("p6.a"))
    p.report("draw a wire with a finger")
    empty = (p.body("p3")[0], p.body("p3")[1] + 250)
    swipe(empty, (empty[0] - 90, empty[1] - 40))
    p.report("drag empty board with a finger")
    a, b = (empty[0] - 60, empty[1]), (empty[0] + 60, empty[1])
    touch("touchStart", [(0, a)])
    touch("touchStart", [(0, a), (1, b)])
    for i in range(1, 9):
        touch("touchMove", [(0, (a[0] - 8 * i, a[1])), (1, (b[0] + 8 * i, b[1]))])
    touch("touchEnd", [])
    p.report("pinch out")
    swipe(p.at('[data-tool="red"] .tool-hit'), (p.pin("p3.anode")[0], p.pin("p3.anode")[1] + 20), steps=10)
    swipe(p.at('[data-tool="black"] .tool-hit'), (p.pin("p3.cathode")[0], p.pin("p3.cathode")[1] + 20), steps=10)
    p.report("put the voltmeter's leads across the LED with a finger")
    touch("touchStart", [(0, (empty[0], empty[1] + 20))])
    touch("touchEnd", [])
    p.report("tap empty board")
    print("page errors:", errors or "none")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    mouse_run(browser)
    touch_run(browser)
    browser.close()
