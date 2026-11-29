"""The board in 3D on an EMULATED phone (docs/3d.md, Phones): touch only, 390 x 844 unless --size says otherwise.
Not a real phone: this says nothing of a real one's speed, its long press, or scrolling the page past the board.

Run by default, and passing on 2026-11-29: `2d` (the view switch and zoom buttons fit; a double tap focuses in 2D
with three.js not fetched; the heat key), `looks` (heat, x-ray, 2D trace, the light dial and its sun by finger),
`focus` (a double tap in 3D, taking apart, a piece's card, Back) and `knob` (a knob picked by a tap is offered a
Focus button, which focuses on it).

Written but NOT yet passing as a whole, so only run when asked for with --only: `view` (turning and pinching),
`edit` (picking, dragging and raising a part passed on their own; the wire from pin to pin and the meter's lead have
never been seen to pass), `menu` (a long press) and `slow` (a browser too slow for 3D going back to 2D). Lines that
begin with spaces only say what was seen: they're not checks.

    python tools/probes/phone_3d.py http://127.0.0.1:5197 <folder for pictures> [--only 2d,view,looks,edit,menu,focus,knob,slow] [--size 360x640]

--force answers the page's one question (touch and no mouse?) the other way, for a build from before 3D was offered
on phones. Places on a model (a pin's point, the handle that raises a part) are found with the mouse's pointer, which
is how the page says what's under it; everything done to them is done with a finger. The browser is started with
--memory-pressure-off: on a busy machine Edge discards a headless page mid-run, which reads as a crash.
"""
import json
import sys

from playwright.sync_api import sync_playwright

from common import open_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL, OUT = sys.argv[1], sys.argv[2]
FORCED = "--force" in sys.argv
ONLY = set(sys.argv[sys.argv.index("--only") + 1].split(",")) if "--only" in sys.argv else {"2d", "looks", "focus", "knob"}
SIZE = tuple(int(n) for n in sys.argv[sys.argv.index("--size") + 1].split("x")) if "--size" in sys.argv else (390, 844)
TAG = f"{SIZE[0]}x{SIZE[1]}"
FORCE = """(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => q === '(hover: none) and (pointer: coarse)'
    ? { matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }
    : real(q);
})()"""


def part(i, kind, label, x, y, props=None):
    return {"id": i, "kind": kind, "label": label, "x": x, "y": y, "rotation": 0, "props": props or {}}


def wire(i, a, b):
    end = lambda s: dict(zip(("part", "pin"), s.split(".")))
    return {"id": i, "label": i.upper(), "a": end(a), "b": end(b), "metres": 0.1}


BOARD = {"version": 1, "nextId": 20, "parts": [part("p1", "battery", "B1", -300, 0, {"supply": "9v"}), part("p2", "resistor", "R1", -60, -160, {"ohms": 330}), part("p3", "led", "D1", 160, 0),
                                               part("p4", "knob", "RV1", -60, 200, {"turn": 0.5})],
         "wires": [wire("w1", "p1.plus", "p2.a"), wire("w2", "p2.b", "p3.anode"), wire("w3", "p3.cathode", "p1.minus")]}
SAVED = "() => JSON.parse(localStorage.getItem('bench.files:projects/probe/board.json'))"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
NAMED = "() => document.querySelector('.pad-tip')?.dataset.pad ?? null"
BOXES = """() => {
  const pane = document.querySelector('.pane-board').getBoundingClientRect();
  const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left - pane.left), Math.round(r.top - pane.top), Math.round(r.right - pane.left), Math.round(r.bottom - pane.top)]; };
  const all = (sel) => [...document.querySelectorAll(sel)].map((el) => [String(el.className?.baseVal ?? el.className).split(' ')[0] || el.tagName, box(el)]).filter(([, r]) => r[2] > r[0] && r[3] > r[1]);
  return { pane: [Math.round(pane.width), Math.round(pane.height)], things: all('.zoom, .view-switch > *, .focus-bar, .focus-pieces .viewer-card, .callout-panel, .status-card, .heat-legend, .pace-note, .board-hud .dock') };
}"""
SMALL = """() => [...document.querySelectorAll('.pane-board button, .pane-board input[type=range]')].map((el) => { const r = el.getBoundingClientRect(); return [(el.textContent || el.getAttribute('aria-label') || el.title || el.className).trim().slice(0, 18), Math.round(r.width), Math.round(r.height)]; })
  .filter(([, w, h]) => w > 0 && h > 0 && Math.min(w, h) < 40)"""
PARTS = """() => Object.fromEntries([...document.querySelectorAll('.part[data-part]')].map((el) => { const r = (el.querySelector('.part-hit') ?? el).getBoundingClientRect(); return [el.getAttribute('data-part'), [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]]; }))"""
STATE = """() => ({ frames: Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0), zoom: document.querySelector('.zoom-level')?.textContent ?? null,
  selected: [...document.querySelectorAll('.part.selected')].map((el) => el.getAttribute('data-part')), bar: document.querySelector('.focus-bar:not(.focus-offer)')?.innerText.replace(/\\n/g, ' / ') ?? null,
  note: document.querySelector('.view-switch .view-note')?.textContent ?? null, space: document.querySelector('.view-switch [aria-checked=true], .view-switch [aria-pressed=true]')?.textContent ?? null,
  three: performance.getEntriesByType('resource').some((r) => /three-/.test(r.name)) })"""
found = []


def on(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def say(what, ok=None, detail=""):
    mark = "      " if ok is None else ("ok    " if ok else "BAD   ")
    print(mark + what + (f"  ({detail})" if detail else ""))
    if ok is False:
        found.append(what)


class Phone:
    def __init__(self, browser, size):
        self.ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, device_scale_factor=3, is_mobile=True, has_touch=True,
                                       user_agent="Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")
        if FORCED:
            self.ctx.add_init_script(FORCE)
        self.page = self.ctx.new_page()
        self.cdp = self.ctx.new_cdp_session(self.page)
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))

    def touch(self, kind, points):
        self.cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i, "radiusX": 6, "radiusY": 6, "force": 1} for i, (x, y) in enumerate(points)]})

    def tap(self, x, y):
        self.page.touchscreen.tap(x, y)

    def tap_on(self, locator):
        r = locator.bounding_box()
        self.tap(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)

    def drag(self, a, b, steps=14, hold=60, rest=500):
        self.touch("touchStart", [a])
        self.page.wait_for_timeout(hold)
        for i in range(1, steps + 1):
            self.touch("touchMove", [(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)])
            self.page.wait_for_timeout(18)
        self.page.wait_for_timeout(120)
        self.touch("touchEnd", [])
        self.page.wait_for_timeout(rest)

    def pinch(self, c, r0, r1, steps=14):
        self.touch("touchStart", [(c[0] - r0, c[1]), (c[0] + r0, c[1])])
        self.page.wait_for_timeout(60)
        for i in range(1, steps + 1):
            r = r0 + (r1 - r0) * i / steps
            self.touch("touchMove", [(c[0] - r, c[1]), (c[0] + r, c[1])])
            self.page.wait_for_timeout(18)
        self.touch("touchEnd", [])
        self.page.wait_for_timeout(500)

    def pane(self):
        return self.page.locator(".pane-board").first.bounding_box()

    def layout(self, what):
        got = self.page.evaluate(BOXES)
        things = got["things"]
        clashes = sorted({f"{a} on {b}" for i, (a, ra) in enumerate(things) for b, rb in things[i + 1:] if on(ra, rb) and a != b})
        out = [name for name, r in things if r[0] < 0 or r[2] > got["pane"][0]]
        say(f"layout, {what}: nothing on anything, all inside a board {got['pane'][0]} x {got['pane'][1]}", not clashes and not out, "; ".join(clashes + [f"{n} past the side" for n in out]))
        return got

    def shot(self, name):
        self.page.screenshot(path=f"{OUT}/{TAG}-{name}.png")

    def open(self):
        open_project(self.page, URL, BOARD)
        self.page.locator(".pane-board").first.scroll_into_view_if_needed()
        self.page.wait_for_timeout(500)

    def look(self, name):
        self.tap_on(self.page.locator(".view-switch").get_by_role("radio", name=name).or_(self.page.locator(".view-switch button", has_text=name)).first)

    def to_3d(self, quiet=True):
        self.look("3D")
        try:
            self.page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
        except Exception as e:  # noqa: BLE001
            say("3D drew", False, str(e)[:100])
        self.page.wait_for_timeout(2500)
        if quiet:
            try:
                self.page.wait_for_selector(".view-switch .view-note", state="detached", timeout=60000)
            except Exception:  # noqa: BLE001
                say("the words under the switch go after a while", False)
            self.page.wait_for_timeout(500)

    def find(self, around, hover, want=None, every=4):
        """A place in a box of the page where the mouse's pointer would be on what's wanted."""
        x0, y0, w, h = around
        for iy in range(int(h / every) + 1):
            for ix in range(int(w / every) + 1):
                x, y = x0 + ix * every, y0 + iy * every
                self.page.mouse.move(x - 2, y)
                self.page.mouse.move(x, y)
                self.page.wait_for_timeout(25)
                if self.page.evaluate(HOVER) != hover:
                    continue
                if want is None or self.page.evaluate(NAMED) == want:
                    return (x, y)
        return None

    def mouse_away(self):
        p = self.pane()
        self.page.mouse.move(p["x"] + p["width"] - 4, p["y"] + p["height"] - 4)
        self.page.wait_for_timeout(150)


def wants(name):
    return name in ONLY


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True, args=["--memory-pressure-off"] + (["--enable-logging=stderr", "--log-level=0"] if "--log" in sys.argv else []))
    ph = Phone(b, SIZE)
    page = ph.page
    ph.open()
    print(f"== {TAG}, the switch {'forced on for the test' if FORCED else 'as the build offers it'} | touch only: {page.evaluate('() => matchMedia(\"(pointer: coarse)\").matches')} | the 2D/3D switch is there: {page.locator('.view-switch').count()}")
    if not page.locator(".view-switch").count():
        print("no switch: nothing to look at")
        sys.exit(1)

    if wants("2d"):
        print("-- 2D, as it opens")
        ph.layout("2D")
        say("buttons under 40 px on the board in 2D", None, str(page.evaluate(SMALL)))
        ph.shot("01-2d")
        where = page.evaluate(PARTS)
        c = (where["p2"][0] + where["p2"][2] / 2, where["p2"][1] + where["p2"][3] / 2)
        ph.tap(*c)
        page.wait_for_timeout(130)
        ph.tap(*c)
        page.wait_for_timeout(1800)
        st = page.evaluate(STATE)
        say("a double tap focuses on the resistor in 2D", st["bar"] is not None, str(st["bar"]))
        say("…and three.js isn't fetched for it", not st["three"])
        ph.layout("2D, in focus")
        ph.shot("02-2d-focus")
        if page.locator(".focus-bar").count():
            ph.tap_on(page.locator(".focus-bar").get_by_role("button", name="Back"))
            page.wait_for_timeout(1500)
        ph.look("Heat")
        page.wait_for_timeout(1200)
        ph.layout("2D, looked at for heat")
        ph.shot("03-2d-heat")
        ph.look("Normal")
        page.wait_for_timeout(600)

    print("-- 3D")
    ph.to_3d(quiet=False)
    st = page.evaluate(STATE)
    say("a tap on 3D takes the board to 3D", st["frames"] > 0 and (st["note"] or "").startswith("Drag"), f"frames {st['frames']}, note: {(st['note'] or '')[:60]}")
    ph.layout("3D, as it opens, the words up")
    ph.shot("04-3d-open")
    say("buttons under 40 px on the board in 3D", None, str(page.evaluate(SMALL)))
    try:
        page.wait_for_selector(".view-switch .view-note", state="detached", timeout=60000)
    except Exception:  # noqa: BLE001
        say("the words go after a while", False)
    page.wait_for_timeout(500)
    ph.layout("3D, the words gone")
    pane = ph.pane()
    mid = (pane["x"] + pane["width"] / 2, pane["y"] + pane["height"] / 2)
    empty = (pane["x"] + pane["width"] - 30, pane["y"] + pane["height"] - 110)

    if wants("view"):
        before = page.evaluate(PARTS)
        ph.drag(empty, (empty[0] - 120, empty[1] - 20))
        after = page.evaluate(PARTS)
        say("one finger across empty table turns the view", before != after, f"p3 {before['p3'][:2]} to {after['p3'][:2]}")
        z0 = page.evaluate(STATE)["zoom"]
        ph.pinch(mid, 40, 110)
        z1 = page.evaluate(STATE)["zoom"]
        say("two fingers apart bring it closer", z0 != z1, f"{z0} to {z1}")
        ph.tap_on(page.locator(".zoom button").first)
        page.wait_for_timeout(900)
        say("after a tap on the first of the zoom buttons", None, str(page.evaluate(STATE)["zoom"]))

    if wants("looks"):
        print("-- the looks")
        ph.look("Heat")
        page.wait_for_timeout(1500)
        got = ph.layout("3D, looked at for heat")
        key = [r for n, r in got["things"] if n == "heat-legend"]
        say("the heat key leaves most of the board to see", bool(key) and (key[0][2] - key[0][0]) * (key[0][3] - key[0][1]) < 0.25 * got["pane"][0] * got["pane"][1], f"key {key}, board {got['pane']}")
        ph.shot("05-3d-heat")
        ph.look("X-ray")
        page.wait_for_timeout(1500)
        ph.layout("3D, through x-ray")
        ph.shot("06-3d-xray")
        ph.look("Normal")
        page.wait_for_timeout(800)
        trace = page.locator(".view-switch").get_by_role("button", name="2D trace")
        ph.tap_on(trace)
        page.wait_for_timeout(500)
        say("2D trace answers a tap", trace.get_attribute("aria-pressed") == "true")
        ph.tap_on(trace)
        light = page.locator(".view-switch").get_by_role("button", name="Light")
        ph.tap_on(light)
        page.wait_for_timeout(600)
        say("Light opens its dial", page.locator(".light-panel").count() == 1)
        if page.locator(".light-panel").count():
            ph.layout("3D, the light dial open")
            read0 = page.locator(".light-reading").inner_text()
            sky = page.locator(".light-sky").bounding_box()
            ph.drag((sky["x"] + sky["width"] * 0.75, sky["y"] + sky["height"] * 0.5), (sky["x"] + sky["width"] * 0.5, sky["y"] + sky["height"] * 0.3))
            read1 = page.locator(".light-reading").inner_text()
            say("a finger moves the sun", read0 != read1, f"{read0} to {read1}")
            ph.shot("07-3d-light")
            ph.tap(*empty)
            page.wait_for_timeout(500)
            say("a tap elsewhere closes the dial", page.locator(".light-panel").count() == 0)

    if wants("edit"):
        print("-- editing with a finger")
        # From the view the board opens in 3D with (to 2D and back), and then closer, so a pin's point is more than a
        # pixel or two across and every part is still on the screen.
        ph.tap_on(page.locator(".zoom .zoom-level"))
        page.wait_for_timeout(1500)
        ph.pinch(mid, 40, 72)
        page.wait_for_timeout(900)
        heap = page.evaluate("() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null")
        say("memory the page's code holds by now, MB", None, str(heap))
        where = page.evaluate(PARTS)
        r = where["p2"]
        under = page.evaluate("([x, y]) => { const el = document.elementFromPoint(x, y); return el ? (el.closest('[data-part]')?.getAttribute('data-part') ?? el.closest('.zoom, .view-switch, .board-hud .dock')?.className ?? el.tagName) : null; }", [r[0] + r[2] / 2, r[1] + r[3] / 2])
        say("where the resistor is drawn", None, f"{r} at {page.evaluate(STATE)['zoom']}, under the finger: {under}")
        ph.shot("07b-before-pick")
        ph.tap(r[0] + r[2] / 2, r[1] + r[3] / 2)
        page.wait_for_timeout(500)
        say("a tap picks the resistor", page.evaluate(STATE)["selected"] == ["p2"], str(page.evaluate(STATE)["selected"]))
        ph.layout("3D, a part picked")
        ph.shot("08-3d-picked")
        saved = page.evaluate(SAVED)
        ring = page.locator('[data-turn="p2"]')
        say("its turn ring is drawn", ring.count() > 0)
        if ring.count():
            rb = ring.first.bounding_box()
            say("…", None, f"ring {int(rb['width'])} x {int(rb['height'])}")
        # A drag of the part.
        ph.drag((r[0] + r[2] / 2, r[1] + r[3] / 2), (r[0] + r[2] / 2 + 40, r[1] + r[3] / 2 + 30), hold=90)
        moved = page.evaluate(SAVED)
        was = next(p for p in saved["parts"] if p["id"] == "p2")
        now = next(p for p in moved["parts"] if p["id"] == "p2")
        say("a finger drags the part across the table", (was["x"], was["y"]) != (now["x"], now["y"]), f"({was['x']}, {was['y']}) to ({now['x']}, {now['y']})")
        # The handle that raises it: found with the mouse's pointer, dragged with a finger.
        where = page.evaluate(PARTS)
        r = where["p2"]
        handle = ph.find((r[0] - 10, r[1] - 90, r[2] + 20, 100), "lift", every=5)
        ph.mouse_away()
        say("the handle that raises a picked part is there", handle is not None, str(handle))
        if handle:
            ph.drag(handle, (handle[0], handle[1] - 45), hold=90)
            up = next(p for p in page.evaluate(SAVED)["parts"] if p["id"] == "p2")
            say("a finger raises the part by its handle", (up.get("raised") or 0) > 0, f"raised {up.get('raised')}")
        # A wire, pin to pin: the knob's first pin to the battery's +. Each pin's point found with the mouse's pointer.
        where = page.evaluate(PARTS)
        k, bat = where["p4"], where["p1"]
        knob_pin = ph.find((k[0] - 12, k[1] - 30, k[2] + 24, k[3] + 50), "pad", every=4)
        knob_name = page.evaluate(NAMED) if knob_pin else None
        bat_pin = ph.find((bat[0] - 16, bat[1] - 150, bat[2] + 32, bat[3] + 170), "pad", every=5)
        bat_name = page.evaluate(NAMED) if bat_pin else None
        ph.mouse_away()
        say("pins' points found on the knob and the battery", bool(knob_pin and bat_pin), f"{knob_name} at {knob_pin}, {bat_name} at {bat_pin}")
        if knob_pin and bat_pin:
            ph.tap(k[0] + k[2] / 2, k[1] + k[3] + 6)  # beside the dial: a tap on the dial turns it
            page.wait_for_timeout(400)
            wires0 = len(page.evaluate(SAVED)["wires"])
            ph.drag(knob_pin, bat_pin, steps=20, hold=90)
            wires1 = len(page.evaluate(SAVED)["wires"])
            say("a finger draws a wire from pin to pin", wires1 == wires0 + 1, f"{wires0} wires to {wires1}")
            ph.shot("09-3d-wired")
        # A meter lead carried to a pin.
        led = where["p3"]
        led_pin = ph.find((led[0] - 12, led[1] - 40, led[2] + 24, led[3] + 60), "pad", every=4)
        ph.mouse_away()
        grip = page.evaluate("""() => { const hit = document.querySelector('[data-tool="red"] .tool-hit')?.getBoundingClientRect(); return hit ? [hit.x + hit.width / 2, hit.y + hit.height / 2, hit.width, hit.height] : null; }""")
        say("the red lead's grip is there", bool(grip), str(grip))
        if grip and led_pin:
            ph.drag((grip[0], grip[1]), (led_pin[0], led_pin[1] + 9 + grip[3] / 2), steps=20, hold=90)
            lead = page.evaluate("() => JSON.stringify(document.querySelector('[data-tool=\"red\"]')?.getBoundingClientRect().toJSON())")
            say("after carrying the red lead by finger (not checked)", None, f"lead now {lead[:90]}")
            ph.shot("10-3d-lead")
        ph.tap(*empty)
        page.wait_for_timeout(400)

    if wants("menu"):
        print("-- a long press")
        where = page.evaluate(PARTS)
        r = where["p2"]
        ph.touch("touchStart", [(r[0] + r[2] / 2, r[1] + r[3] / 2)])
        page.wait_for_timeout(1100)
        ph.touch("touchEnd", [])
        page.wait_for_timeout(600)
        items = page.get_by_role("menuitem").all_inner_texts()
        say("a long press on the resistor opens its menu (emulated: a real phone may differ)", bool(items), str(items[:8]))
        ph.shot("11-3d-longpress")
        page.keyboard.press("Escape")
        ph.tap(*empty)
        page.wait_for_timeout(400)

    if wants("focus"):
        print("-- focus")
        where = page.evaluate(PARTS)
        r = where["p2"]
        c = (r[0] + r[2] / 2, r[1] + r[3] / 2)
        ph.tap(*c)
        page.wait_for_timeout(130)
        ph.tap(*c)
        page.wait_for_timeout(2600)
        st = page.evaluate(STATE)
        say("a double tap focuses on the resistor in 3D", st["bar"] is not None, str(st["bar"]))
        ph.layout("3D, in focus")
        ph.shot("12-3d-focus")
        apart = page.locator(".focus-bar").get_by_role("button", name="Take it apart")
        if apart.count():
            ph.tap_on(apart)
            page.wait_for_timeout(3200)
            say("Take it apart answers a tap", "Put it together" in (page.evaluate(STATE)["bar"] or ""))
            ph.layout("3D, taken apart")
            ph.shot("13-3d-apart")
            pieces = page.locator(".focus-pieces .viewer-pieces button")
            if pieces.count():
                ph.tap_on(pieces.first)
                page.wait_for_timeout(900)
                got = ph.layout("3D, a piece picked")
                card = [r for n, r in got["things"] if n == "viewer-card"]
                say("a piece's card leaves most of the board to see", bool(card) and (card[0][3] - card[0][1]) < 0.4 * got["pane"][1], f"card {card}, board {got['pane']}")
                ph.shot("14-3d-piece")
        if page.locator(".focus-bar").count():
            ph.tap_on(page.locator(".focus-bar").get_by_role("button", name="Back"))
            page.wait_for_timeout(1800)
            say("Back lets go", page.locator(".focus-bar:not(.focus-offer)").count() == 0)
    if wants("knob"):
        print("-- a knob, by its Focus button")
        ph.tap_on(page.locator(".zoom .zoom-level"))
        page.wait_for_timeout(1500)
        where = page.evaluate(PARTS)
        r = where["p4"]
        ph.tap(r[0] + r[2] / 2, r[1] + r[3] / 2)
        page.wait_for_timeout(700)
        offer = page.locator(".focus-offer")
        say("a knob picked by a tap is offered a Focus button", offer.count() == 1, str(page.evaluate(STATE)["selected"]))
        ph.layout("3D, a part picked, the Focus button up")
        ph.shot("16-3d-offer")
        if offer.count():
            ph.tap_on(offer.get_by_role("button", name="Focus"))
            page.wait_for_timeout(2600)
            st = page.evaluate(STATE)
            say("…and a tap on it focuses on the knob", "in focus" in (st["bar"] or ""), str(st["bar"]))
            ph.layout("3D, a knob in focus")
            ph.shot("17-3d-knob-focus")
            apart = page.locator(".focus-bar").get_by_role("button", name="Take it apart")
            if apart.count():
                ph.tap_on(apart)
                page.wait_for_timeout(3200)
                ph.layout("3D, a knob taken apart")
                ph.shot("18-3d-knob-apart")
            ph.tap_on(page.locator(".focus-bar").get_by_role("button", name="Back"))
            page.wait_for_timeout(1500)
    say("no errors on the page", not ph.errors, "; ".join(ph.errors[:3]))
    ph.ctx.close()

    if wants("slow"):
        print("-- a browser too slow for it (the processor held back 20 times)")
        slow = Phone(b, SIZE)
        slow.open()
        slow.cdp.send("Emulation.setCPUThrottlingRate", {"rate": 20})
        slow.look("3D")
        slow.page.wait_for_timeout(25000)
        st = slow.page.evaluate(STATE)
        slow.cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
        slow.page.wait_for_timeout(800)
        st2 = slow.page.evaluate(STATE)
        say("it goes back to 2D and says why", "too slowly" in (st["note"] or st2["note"] or ""), f"note: {st['note'] or st2['note']} | now: {st2['space']}")
        slow.layout("back in 2D, the reason up")
        slow.shot("15-too-slow")
        slow.ctx.close()
    b.close()

print("found:", json.dumps(found, indent=1, ensure_ascii=False) if found else "nothing wrong")
