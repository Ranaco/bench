"""The row at the top of the board while a part is in focus, on boards of different widths (docs/3d.md §12). With
a real mouse, in windows 640, 800, 1050 and 1500 px wide (the board in them is 606, 766, 702 and 1151):

- a knob (a slider in its row) and a capacitor (a second button once it's apart), each in focus in 2D, taken apart in
  3D, put together again, and with the light dial open (it is, each time): the row is inside the board, on none of
  the view switch's rows, the zoom buttons, the list of pieces, the part's callout or the labels on its pieces, and
  never further down than just under the Look switch;
- on a wide board it's in the middle of the top row, as it always was;
- it's where it belongs from the first frame it's drawn in: it doesn't slide down from the top row;
- a lit LED in focus, its callout up: the row is on nothing still. And the note that the circuit is running slowly
  (said only of a board too big to work out as fast as it happens, which this one isn't: a stand-in with the same
  words is put where the real one goes) is under the row, wherever the row is, and on none of the board's buttons.
  (On a board about 600 wide in 3D it can be on the part's callout and on the words about 3D, as it could before:
  that's known, docs/3d.md §12 "Not yet", and printed here, not failed);
- the Faulhaber motor taken apart on a board 702 wide: its list of ten pieces stays inside the board, the wheel over
  it moves it along to the last of them without moving the view in or out, and on a wide board, where the list all
  fits, the wheel over it is still the board's;
- there's no error on the page.

    python tools/probes/focus_bar.py http://127.0.0.1:5197 [--shots <folder>]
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


BOARD = {"version": 1, "nextId": 100, "wires": [], "parts": [part("k", "knob", "RV1", -160, 0, {"turn": 0.5}), part("c", "capacitor", "C1", 120, 0, {"uf": 1000})]}
def wire(i, a, b):
    end = lambda s: dict(zip(("part", "pin"), s.split(".")))
    return {"id": i, "label": i.upper(), "a": end(a), "b": end(b), "metres": 0.1}


LOOP = {"version": 1, "nextId": 20, "parts": [part("p1", "battery", "B1", -300, 0, {"supply": "9v"}), part("p2", "resistor", "R1", -60, -160, {"ohms": 330}), part("p3", "led", "D1", 160, 0)],
        "wires": [wire("w1", "p1.plus", "p2.a"), wire("w2", "p2.b", "p3.anode"), wire("w3", "p3.cathode", "p1.minus")]}
MOTOR = {"version": 1, "nextId": 100, "wires": [], "parts": [part("m", "motor", "M1", 0, 0)]}
# Everything in pixels from the board's own corner.
BOXES = """() => {
  const pane = document.querySelector('.pane-board').getBoundingClientRect();
  const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left - pane.left), Math.round(r.top - pane.top), Math.round(r.right - pane.left), Math.round(r.bottom - pane.top)]; };
  const bar = document.querySelector('.focus-bar');
  return { wide: Math.round(pane.width), bar: bar ? box(bar) : null,
    taken: [...document.querySelectorAll('.zoom, .view-switch > *, .focus-pieces .viewer-pieces, .callout-panel, .focus-labels .viewer-tag, .pace-note')].map((el) => [String(el.className).split(' ').pop(), box(el)]).filter(([, r]) => r[2] > r[0] && r[3] > r[1]),
    note: [...document.querySelectorAll('.pace-note')].map(box)[0] ?? null, dial: document.querySelectorAll('.view-switch .light-panel').length,
    look: [...document.querySelectorAll('.view-switch .segmented')].map(box)[1] ?? null };
}"""
# The note as the board writes it (windows.tsx, PaceNote), put beside the row, where the board puts its own.
STAND_IN = """() => {
  const note = document.createElement('p');
  note.className = 'view-note pace-note';
  note.dataset.standIn = '';
  note.textContent = 'Running at about 40% of full speed: there’s more on the board than can be worked out as fast as it happens. It’s the same circuit, in slow motion.';
  document.querySelector('.focus-bar').parentElement.appendChild(note);
}"""
PIECES = """() => {
  const pane = document.querySelector('.pane-board').getBoundingClientRect();
  const list = document.querySelector('.focus-pieces .viewer-pieces');
  const chips = [...list.querySelectorAll('button')];
  const side = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left - pane.left), Math.round(r.right - pane.left)]; };
  return { wide: Math.round(pane.width), list: side(list), scrolled: Math.round(list.scrollLeft), room: list.scrollWidth - list.clientWidth, count: chips.length, last: side(chips[chips.length - 1]) };
}"""


def on(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def focus(page, pid):
    r = page.locator(f'.part[data-part="{pid}"] .part-hit').first.bounding_box()
    page.mouse.click(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2, button="right")
    page.get_by_role("menuitem", name="Focus on it").click()
    page.wait_for_selector(".focus-bar", timeout=10000)


def aside(page):
    pane = page.locator(".pane-board").first.bounding_box()
    page.mouse.move(pane["x"] + pane["width"] - 30, pane["y"] + pane["height"] - 200)


def apart(page):
    """From a focus in 2D: to 3D with the part taken apart (the board goes there for it)."""
    page.locator(".focus-bar").get_by_role("button", name="Take it apart").click()
    page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0", timeout=120000)
    page.locator(".focus-bar").get_by_role("button", name="Put it together").wait_for(timeout=60000)
    aside(page)
    page.wait_for_timeout(3000)


def placed(page, what, top_row):
    got = page.evaluate(BOXES)
    bar = got["bar"]
    if not bar:
        check(f"{what}: the row is there", False)
        return got
    hits = [name for name, r in got["taken"] if on(bar, r)]
    under_look = (got["look"][3] + 8) if got["look"] else 12
    said = f"row {bar} on a board {got['wide']} wide"
    check(f"{what}: the row is inside the board and on nothing", bar[0] >= 12 and bar[2] <= got["wide"] - 12 and not hits, said + (f", on {hits}" if hits else ""))
    if top_row:
        check("…in the middle of the top row", bar[1] == 12 and abs((bar[0] + bar[2]) / 2 - got["wide"] / 2) <= 1, said)
    else:
        check("…and no further down than just under the Look switch", bar[1] <= under_look + 1, f"{said}, the Look switch ends at {under_look - 8}")
    return got


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    errors = []
    for width in (640, 800, 1050, 1500):
        for pid, name in (("k", "a knob"), ("c", "a capacitor")):
            page = b.new_context(viewport={"width": width, "height": 900}).new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            open_project(page, URL, BOARD)
            page.locator(".pane-board").first.scroll_into_view_if_needed()
            page.wait_for_timeout(400)
            focus(page, pid)
            # Before it has had time to slide anywhere: where it is in the first frames is where it stays.
            early = page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(Math.round(document.querySelector('.focus-bar').getBoundingClientRect().top)))))")
            aside(page)
            page.wait_for_timeout(1300)
            got = placed(page, f"{width} px, {name} in focus in 2D", width == 1500)
            settled = page.evaluate("() => Math.round(document.querySelector('.focus-bar').getBoundingClientRect().top)")
            check("…and it was there from the first frame", early == settled, f"{early} then {settled}")
            apart(page)
            placed(page, f"{width} px, {name} taken apart in 3D", width == 1500)
            if SHOTS and pid == "k":
                pane = page.locator(".pane-board").first.bounding_box()
                page.screenshot(path=str(SHOTS / f"bar-{width}.png"), clip={"x": pane["x"], "y": pane["y"], "width": pane["width"], "height": min(pane["height"], 330)})
            page.locator(".focus-bar").get_by_role("button", name="Put it together").click()
            aside(page)
            page.wait_for_timeout(2200)
            placed(page, f"{width} px, {name} put together", width == 1500)
            page.locator(".view-switch").get_by_role("button", name="Light").click()
            page.wait_for_timeout(700)
            got = placed(page, f"{width} px, {name} with the light dial open", width == 1500)
            check("…and the dial is open", got["dial"] == 1)
            page.context.close()

    for width in (640, 1050):
        page = b.new_context(viewport={"width": width, "height": 900}).new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        open_project(page, URL, LOOP)
        page.locator(".pane-board").first.scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        for where in ("2D", "3D"):
            if where == "3D":
                # Still in focus in 2D: taken apart from there, the board goes to 3D for it.
                apart(page)
                page.locator(".focus-bar").get_by_role("button", name="Put it together").click()
                aside(page)
                page.wait_for_timeout(2200)
            else:
                focus(page, "p3")
                aside(page)
                page.wait_for_timeout(1500)
            placed(page, f"{width} px, a lit LED in focus in {where}", False)
            page.evaluate(STAND_IN)
            page.wait_for_timeout(200)
            got = page.evaluate(BOXES)
            note, bar = got["note"], got["bar"]
            hits = [name for name, r in got["taken"] if name != "pace-note" and note and on(note, r)]
            known = [name for name in hits if name in ("callout-panel", "view-note")]
            check("…a note that the circuit is running slowly would be under the row, and on none of the board's buttons", bool(note) and bool(bar) and note[1] >= bar[3] and len(hits) == len(known),
                  f"note {note}, row {bar}" + (f", on {hits}" if hits else "") + (" (known: not yet)" if known else ""))
            if SHOTS:
                pane = page.locator(".pane-board").first.bounding_box()
                page.screenshot(path=str(SHOTS / f"note-{width}-{where}.png"), clip={"x": pane["x"], "y": pane["y"], "width": pane["width"], "height": min(pane["height"], 420)})
            page.evaluate("() => document.querySelector('.pace-note[data-stand-in]')?.remove()")
        page.context.close()

    for width, fits in ((1050, False), (1500, True)):
        page = b.new_context(viewport={"width": width, "height": 900}).new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        open_project(page, URL, MOTOR)
        focus(page, "m")
        apart(page)
        got = page.evaluate(PIECES)
        said = f"{got['count']} pieces, list {got['list']} on a board {got['wide']} wide, {got['room']} px more than fit"
        check(f"{width} px, the motor's list of pieces is inside the board", got["list"][0] >= 0 and got["list"][1] <= got["wide"], said)
        check("…and it's the case that's meant: " + ("it all fits" if fits else "more pieces than fit"), (got["room"] <= 0) == fits, said)
        box = page.locator(".focus-pieces .viewer-pieces").bounding_box()
        zoom = page.locator(".zoom-level").inner_text()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        for _ in range(4):
            page.mouse.wheel(0, 100)
            page.wait_for_timeout(60)
        page.wait_for_timeout(500)
        after = page.evaluate(PIECES)
        now = page.locator(".zoom-level").inner_text()
        if fits:
            check("…the wheel over it is the board's: the view moves out", after["scrolled"] == 0 and now != zoom, f"{zoom} to {now}")
        else:
            check("…the wheel over it moves it along to the last piece, and the view stays", after["scrolled"] == after["room"] and after["last"][1] <= after["wide"] and now == zoom,
                  f"moved {after['scrolled']} of {after['room']}, the last piece at {after['last']}, {zoom} to {now}")
            last = page.locator(".focus-pieces .viewer-pieces button").last
            last.click()
            page.wait_for_timeout(700)
            check("…and the last piece, pressed, shows its card", page.locator(".focus-pieces .viewer-card").count() == 1)
        page.context.close()
    check("no errors on the page", not errors, "; ".join(errors[:3]))
    b.close()

print("all passed" if not fails else f"{len(fails)} failed: {fails}")
sys.exit(1 if fails else 0)
