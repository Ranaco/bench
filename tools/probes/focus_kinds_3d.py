"""Focus, what each kind adds of its own (docs/3d.md §12): on the board's own model, where the part stands. On a
still board of four parts (a knob, a capacitor, a transistor, an ESP32 board), in 3D, with motion on; once with the
parts as they're dropped, and once with every one turned a quarter, since what a kind stands beside its part is
turned to face the view and that has to come out the same however the part is turned.

- A knob taken apart has its two pieces of track named with their ohms, which add up to the track; through x-ray and
  as heat they aren't (nothing there is coloured); back in the normal look they are again. The slider in the row at
  the top turns the knob on the board (and, with the slider picked, so do the arrow keys); one undo puts it back.
- A capacitor taken apart can be unrolled where it stands: its two foils and its paper are named, no label on top of
  another, all inside the view. Put together it rolls back up, and the button goes.
- A transistor can have its chip's layers sketched beside it: named, no label on top of another, and listed with its
  pieces for as long as they're shown; hiding them lets go of a layer that was picked.
- An ESP32 board has its USB socket, 3V3 and GND named, no label on top of another.
- Letting go of any of them (Esc; or going to 2D with the foil still out) leaves the board drawn as it was: the same
  number of draw calls, every part where it was in the view.
- A capacitor given another size in the Inspector while its foil is out is built again rolled up, and put together
  the view is where a focus on it puts it.
- No error on the page or its console, and nothing the page asked for failed to come (a model's file, a piece of
  its code).

    python tools/probes/focus_kinds_3d.py http://127.0.0.1:5197
"""
import re
import sys

from playwright.sync_api import sync_playwright

from common import open_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
fails = []


def check(what, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + what + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(what)


def board(turn):
    parts = [
        {"id": "k", "kind": "knob", "label": "RV1", "x": -560, "y": 0, "rotation": turn, "props": {}},
        {"id": "c", "kind": "capacitor", "label": "C1", "x": -300, "y": 0, "rotation": turn, "props": {"uf": 1000}},
        {"id": "q", "kind": "transistor", "label": "Q1", "x": -60, "y": 0, "rotation": turn, "props": {}},
        {"id": "u", "kind": "esp32", "label": "U1", "x": 340, "y": 0, "rotation": turn, "props": {}},
    ]
    return {"version": 1, "parts": parts, "wires": [], "nextId": 100}


BUTTONS = "() => [...document.querySelectorAll('.focus-bar button')].map((b) => b.textContent.trim())"
PIECES = "() => [...document.querySelectorAll('.focus-pieces .viewer-pieces button')].map((b) => b.textContent.trim())"
CARD = "() => document.querySelector('.focus-pieces .viewer-card h3')?.textContent ?? null"
# The labels on the model that are drawn, each with where it is in the page.
TAGS = """() => [...document.querySelectorAll('.focus-labels .viewer-tag')].filter((t) => t.style.visibility !== 'hidden').map((t) => {
  const r = t.getBoundingClientRect();
  return { text: t.textContent, box: [r.left, r.top, r.right, r.bottom] };
})"""
CALLS = "() => Number(document.querySelector('canvas.board-3d').dataset.calls)"
SAVED = "() => JSON.parse(localStorage.getItem('bench.files:projects/probe/board.json'))"
RECTS = "() => [...document.querySelectorAll('.part .part-hit')].flatMap((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
ZOOM = "() => [...document.querySelectorAll('.pane-board button, .pane-board output, .pane-board span')].map((e) => e.textContent.trim()).find((t) => /^[0-9]+%$/.test(t)) ?? null"
OHMS = re.compile(r"^([0-9.]+) (k?)Ω$")


def apart_from_each_other(tags):
    """No label's box on another's."""
    for i, a in enumerate(tags):
        for b in tags[i + 1:]:
            if a["box"][0] < b["box"][2] and b["box"][0] < a["box"][2] and a["box"][1] < b["box"][3] and b["box"][1] < a["box"][3]:
                return False
    return True


def run(pw, turn):
    said = "as dropped" if turn == 0 else f"turned {turn}"
    b = pw.chromium.launch(channel="msedge", headless=True)
    page = b.new_context(viewport={"width": 1500, "height": 950}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text else None)
    # A model or a piece of the page's own code that didn't come: said by its address, since the console only says "404".
    # (The page's question whether it has a home folder to keep files in, /__bench/home, is answered 404 on the public site.)
    missing = []
    page.on("response", lambda r: missing.append(f"{r.status} {r.url}") if r.status >= 400 and "/api/" not in r.url and "/__bench/" not in r.url else None)
    page.on("requestfailed", lambda r: missing.append(f"failed {r.url}"))
    open_project(page, URL, board(turn), {}, wait_ms=2500)
    pane = page.locator(".pane-board").first.bounding_box()
    aside = (pane["x"] + pane["width"] - 40, pane["y"] + pane["height"] - 300)
    page.mouse.move(pane["x"] + pane["width"] / 2, pane["y"] + pane["height"] / 2)
    page.keyboard.press("3")
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    page.wait_for_timeout(1500)

    def body_of(pid):
        """A place where the pointer is on the part's model, and not on one of its pins or what it's worked by."""
        r = page.locator(f'.part[data-part="{pid}"] .part-hit').first.bounding_box()
        for fx, fy in [(0.5, 0.5)] + [(fx / 20, fy / 20) for fy in range(1, 20) for fx in range(1, 20)]:
            x, y = r["x"] + r["width"] * fx, r["y"] + r["height"] * fy
            page.mouse.move(x - 2, y)
            page.mouse.move(x, y)
            page.wait_for_timeout(50)
            if page.evaluate(HOVER) == "grab":
                return (x, y)
        sys.exit(f"{said}: {pid}'s model wasn't found under the pointer")

    def focus(pid):
        """Picks the part, then focuses on it. Says how the board was drawn with it picked, before."""
        page.mouse.click(*body_of(pid))
        page.mouse.move(*aside)
        page.wait_for_timeout(900)
        before = (page.evaluate(CALLS), page.evaluate(RECTS))
        page.keyboard.press("f")
        page.wait_for_selector(".focus-bar", timeout=10000)
        page.wait_for_timeout(1500)
        return before

    def press(name, wait=2300):
        page.locator(".focus-bar").get_by_role("button", name=name).click()
        page.mouse.move(*aside)
        page.wait_for_timeout(wait)

    def tags():
        return page.evaluate(TAGS)

    def inside(found):
        return all(pane["x"] <= t["box"][0] and t["box"][2] <= pane["x"] + pane["width"] and pane["y"] <= t["box"][1] and t["box"][3] <= pane["y"] + pane["height"] for t in found)

    def as_before(before, what, back_from_2d=None):
        page.mouse.move(*aside)
        page.wait_for_timeout(2200)
        if back_from_2d:
            # The first frames of a 3D view draw the shadows too. The pointer on the part and off it again asks for
            # frames that don't, as the one counted before it was focused on was.
            body_of(back_from_2d)
            page.mouse.move(*aside)
            page.wait_for_timeout(900)
        calls, rects = page.evaluate(CALLS), page.evaluate(RECTS)
        moved = max(abs(a - b) for a, b in zip(before[1], rects))
        check(f"{said}: {what}", page.locator(".focus-bar").count() == 0 and calls == before[0] and moved < 0.01, f"{before[0]} draw calls before, {calls} after; parts moved by {moved:.3f} px in the view")

    # The knob: its two pieces of track, with their ohms.
    before = focus("k")
    check(f"{said}: a knob in focus has nothing named until it's taken apart", tags() == [], str([t["text"] for t in tags()]))
    press("Take it apart")
    found = tags()
    ohms = [OHMS.match(t["text"]) for t in found]
    total = sum(float(m.group(1)) * (1000 if m.group(2) else 1) for m in ohms if m)
    check(f"{said}: taken apart, its two pieces of track are named with their ohms, which add up to its track", len(found) == 2 and all(ohms) and abs(total - 10000) <= 100, f"{[t['text'] for t in found]}: {total:.0f} Ω of 10 kΩ")
    page.keyboard.press("x")
    page.wait_for_timeout(1100)
    through = tags()
    page.keyboard.press("h")
    page.wait_for_timeout(1100)
    heat = tags()
    page.keyboard.press("h")
    page.wait_for_timeout(1100)
    check(f"{said}: through x-ray and as heat they aren't, and in the normal look they are again", through == [] and heat == [] and len(tags()) == 2, f"x-ray {len(through)}, heat {len(heat)}, normal {len(tags())}")
    # The slider in the row at the top turns it, as its shaft does: the knob on the board, saved; and its two pieces
    # of track change with it.
    untouched = page.evaluate(SAVED)
    slider = page.locator(".focus-bar input[type=range]")
    there = slider.count()
    if there:
        slider.fill("800")
        page.mouse.move(*aside)
        page.wait_for_timeout(700)
    turned = next(p for p in page.evaluate(SAVED)["parts"] if p["id"] == "k")["props"].get("turn")
    found = tags()
    ohms = [OHMS.match(t["text"]) for t in found]
    values = sorted(float(m.group(1)) * (1000 if m.group(2) else 1) for m in ohms if m)
    check(
        f"{said}: the slider in the row turns the knob on the board, and its two pieces of track change with it",
        there == 1 and turned is not None and abs(turned - 0.8) < 0.01 and len(values) == 2 and abs(sum(values) - 10000) <= 100 and values[0] < 2500,
        f"{there} slider; turn saved as {turned}; {[t['text'] for t in found]}",
    )
    # With the slider picked, the arrow keys turn it too: they're the slider's own, not the board's.
    if there:
        slider.focus()
        for _ in range(20):
            page.keyboard.press("ArrowLeft")
        page.wait_for_timeout(500)
    keyed = next(p for p in page.evaluate(SAVED)["parts"] if p["id"] == "k")["props"].get("turn")
    moved = [p for p in page.evaluate(SAVED)["parts"] if p["id"] == "k"][0]
    check(f"{said}: with the slider picked the arrow keys turn it, and the knob stays where it stands", keyed is not None and turned is not None and 0.01 < turned - keyed < 0.05 and (moved["x"], moved["y"]) == (-560, 0), f"turn {turned} to {keyed}; at {(moved['x'], moved['y'])}")
    page.keyboard.press("Escape")
    as_before(before, "let go of, the knob and the board are drawn as they were")
    # All of that turning is one step to undo: after it the knob is back at the middle, where it began (which the
    # page writes down as a turn of 0.5, where this board left it unsaid), and there's nothing more to undo.
    page.keyboard.press("Control+z")
    page.wait_for_timeout(600)
    back = next(p for p in page.evaluate(SAVED)["parts"] if p["id"] == "k")["props"].get("turn", 0.5)
    more = page.evaluate("() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Undo')?.disabled ?? null")
    check(f"{said}: …and one undo puts the knob back as it was, with nothing more to undo", back == 0.5 and more is True and untouched["parts"][0]["props"].get("turn", 0.5) == 0.5, f"turn {back}; Undo {'off' if more else 'still on'}")

    # The capacitor: its foil unrolled where it stands.
    before = focus("c")
    check(f"{said}: a capacitor together has nothing to unroll", page.evaluate(BUTTONS) == ["Take it apart", "Back"], str(page.evaluate(BUTTONS)))
    press("Take it apart")
    check(f"{said}: taken apart, its foil can be unrolled", "Unroll the foil" in page.evaluate(BUTTONS) and tags() == [], str(page.evaluate(BUTTONS)))
    press("Unroll the foil", 2600)
    found = tags()
    check(
        f"{said}: unrolled, its two foils and its paper are named, no label on another, all inside the view",
        sorted(t["text"] for t in found) == ["anode foil (+)", "cathode foil (−)", "paper + electrolyte"] and apart_from_each_other(found) and inside(found),
        str([(t["text"], [round(v) for v in t["box"]]) for t in found]),
    )
    press("Put it together")
    check(f"{said}: put together, it's rolled up again: nothing named, nothing to unroll", tags() == [] and page.evaluate(BUTTONS) == ["Take it apart", "Back"], str(page.evaluate(BUTTONS)))
    press("Take it apart")
    check(f"{said}: taken apart again, it's still rolled up", "Unroll the foil" in page.evaluate(BUTTONS) and tags() == [])
    press("Unroll the foil", 2600)
    # Let go of with the foil out, by going to 2D and back.
    page.keyboard.press("2")
    page.wait_for_function("() => !document.querySelector('.board.tilted')", timeout=30000)
    page.wait_for_timeout(1500)
    page.keyboard.press("3")
    page.wait_for_function("() => document.querySelector('.board.tilted') !== null", timeout=30000)
    page.wait_for_selector(".view-note", state="detached", timeout=60000)
    as_before(before, "let go of with its foil out, by going to 2D and back, the capacitor and the board are drawn as they were", back_from_2d="c")

    # Its model built again while its foil is out (another size picked in the Inspector, which still works): the new
    # one is rolled up, and put together the view is fitted to it as to any capacitor in focus.
    focus("c")
    press("Take it apart")
    press("Unroll the foil", 2600)
    page.get_by_role("radiogroup", name="Capacitance").locator("[role=radio]", has_text="2200").first.click()
    page.mouse.move(*aside)
    page.wait_for_timeout(1800)
    rebuilt = (tags(), page.evaluate(BUTTONS))
    press("Put it together")
    together = page.evaluate(ZOOM)
    page.keyboard.press("Escape")
    page.wait_for_timeout(2200)
    page.keyboard.press("f")
    page.wait_for_selector(".focus-bar", timeout=10000)
    page.wait_for_timeout(1500)
    again = page.evaluate(ZOOM)
    check(
        f"{said}: built again in another size with its foil out, it's rolled up; put together, the view is where a focus on it puts it",
        rebuilt[0] == [] and "Unroll the foil" in rebuilt[1] and together is not None and together == again,
        f"labels {[t['text'] for t in rebuilt[0]]}; {rebuilt[1]}; {together} put together, {again} focused on afresh",
    )
    page.keyboard.press("Escape")
    page.wait_for_timeout(2200)

    # The transistor: its chip's layers, sketched beside it.
    before = focus("q")
    whole = page.evaluate(PIECES)
    check(f"{said}: a transistor in focus can have its chip's layers shown", "Show the chip’s layers" in page.evaluate(BUTTONS) and tags() == [], str(page.evaluate(BUTTONS)))
    press("Show the chip’s layers")
    found = tags()
    listed = page.evaluate(PIECES)
    check(
        f"{said}: shown, the three layers are named, no label on another, all inside the view, and listed with its pieces",
        sorted(t["text"] for t in found) == ["base (P), thin", "collector (N)", "emitter (N)"] and apart_from_each_other(found) and inside(found) and len(listed) == len(whole) + 3,
        f"{[t['text'] for t in found]}; {len(whole)} pieces, then {len(listed)}",
    )
    layer = next(name for name in listed if name not in whole)
    page.locator(".focus-pieces .viewer-pieces").get_by_role("button", name=layer, exact=True).click()
    page.wait_for_timeout(400)
    picked = page.evaluate(CARD)
    press("Hide the chip’s layers", 1500)
    check(f"{said}: hidden again, a layer that was picked is let go of, and the list is its pieces", picked == layer and page.evaluate(CARD) is None and page.evaluate(PIECES) == whole and tags() == [], f"picked {picked}; card now {page.evaluate(CARD)}")
    press("Show the chip’s layers")
    page.keyboard.press("Escape")
    as_before(before, "let go of with its layers shown, the transistor and the board are drawn as they were")

    # The ESP32 board: what its pins are, where they stand.
    before = focus("u")
    found = tags()
    names = [t["text"] for t in found]
    check(f"{said}: an ESP32 board in focus has its USB socket, 3V3 and GND named, no label on another", all(n in names for n in ("USB", "3V3", "GND")) and apart_from_each_other(found), str(names))
    page.keyboard.press("Escape")
    as_before(before, "let go of, the ESP32 board and the board are drawn as they were")

    check(f"{said}: no errors on the page or its console, and nothing it asked for didn't come", not errors and not missing, "; ".join((errors + missing)[:4]))
    b.close()


with sync_playwright() as pw:
    for turn in (0, 90):
        run(pw, turn)

print("all passed" if not fails else f"{len(fails)} FAILED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
