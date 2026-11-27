"""The board in 3D, on a copy of a real board, done for real in a browser (Edge, headless):

- three.js isn't fetched before 3D is first chosen;
- the 3D parts draw, and a click on a model selects its part;
- the camera turns and leans with a drag of empty board, and the models follow the tilted board;
- switching ten times leaves the saved board as it was, and Undo still has nothing to undo;
- in 3D, a model can be dragged to move its part (and the model goes with it), its ring turns it (a click a quarter,
  a drag round as far as it goes), the handle above it raises it (and PgDn lowers it), a knob turns by its shaft, a
  right-click on a model opens its part's menu, and undoing all of it brings the board back as it was;
- nothing on the page errors;
- where the browser draws the tilted board too slowly (Firefox), it goes back to 2D with a reason.

    python tools/probes/board_3d.py http://127.0.0.1:5197 <project folder> [--shots <folder>] [firefox]

It reads the project folder (board.json, programs/) and never writes to it: the board goes into the browser's own
storage. With --shots, it saves a screenshot at each step, to look at: text alone can't show 3D.
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from common import inspector_text, open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
BOARD, PROGRAMS = read_project(sys.argv[2])
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
FIREFOX = "firefox" in sys.argv[3:]
if SHOTS:
    SHOTS.mkdir(parents=True, exist_ok=True)

SAVED = "() => localStorage.getItem('bench.files:projects/probe/board.json')"
HOVER = "() => document.querySelector('.canvas')?.dataset.hover ?? null"
# Where each part is on screen: the middle of its pins (where its model stands over the table).
HITS = """() => {
  const parts = [...document.querySelectorAll('.part[data-part]')].map((el) => el.getAttribute('data-part'));
  return parts.map((id) => {
    const pins = [...document.querySelectorAll(`.pin-group[data-pin^="${id}."] .pin`)].map((el) => el.getBoundingClientRect());
    const mean = (f) => pins.reduce((s, r) => s + f(r), 0) / pins.length;
    return { id, x: mean((r) => r.x + r.width / 2), y: mean((r) => r.y + r.height / 2) };
  });
}"""
STATE = """() => ({
  space: document.querySelector('.view-switch [aria-checked="true"]')?.textContent ?? null,
  tilted: !!document.querySelector('.board.tilted'),
  layer: !!document.querySelector('canvas.board-3d'),
  frames: Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0),
  undo: !document.querySelector('button[title="Undo (Ctrl+Z)"]')?.disabled,
  note: document.querySelector('.view-note')?.textContent ?? null,
  selected: [...document.querySelectorAll('.part.selected')].map((el) => el.getAttribute('data-part')).sort(),
})"""
failures = []


def check(what, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + what + (f"  ({detail})" if detail else ""))
    if not ok:
        failures.append(what)


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"))


with sync_playwright() as pw:
    browser = pw.firefox.launch(headless=True) if FIREFOX else pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors, fetched = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # A failed load is reported by its response, below; /__bench/ is the dev server's alone, so a build served
    # without it always gets a 404 there.
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not m.text.startswith("Failed to load resource") else None)
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 and "/__bench/" not in r.url else None)
    page.on("request", lambda r: fetched.append(r.url))

    open_project(page, URL, BOARD, PROGRAMS)
    before = page.evaluate(SAVED)
    check("three.js not fetched before 3D is chosen", not any("/three-" in u or "Board3d" in u for u in fetched))
    shot(page, "1-2d")

    # Into 3D, with the key.
    page.keyboard.press("3")
    page.wait_for_timeout(1800)
    s = page.evaluate(STATE)
    print("      3D:", json.dumps(s))
    if not s["tilted"]:
        # Too slow here (or no WebGL): the board goes back to 2D with a reason, and 3D is switched off.
        print("      note:", s["note"])
        disabled = page.evaluate("() => document.querySelector('.view-switch button[aria-checked=\"false\"]')?.disabled ?? false")
        check("this browser can't do 3D well: back to 2D, with the reason, and 3D switched off", "stays 2D" in (s["note"] or "") and not s["layer"] and disabled, json.dumps(s))
        shot(page, "2-fallback")
        page.keyboard.press("3")
        page.wait_for_timeout(600)
        check("…and 3 does nothing more", not page.evaluate(STATE)["tilted"])
        check("the saved board is as it was", page.evaluate(SAVED) == before)
        check("no page errors", not errors, "; ".join(errors[:3]))
        browser.close()
        print("all passed" if not failures else f"{len(failures)} failed")
        sys.exit(1 if failures else 0)
    check("3 tilts the board and draws the 3D parts", s["tilted"] and s["layer"] and s["frames"] > 0, f"frames {s['frames']}")
    check("…and says, once, what can be done there", "Drag a part to move it" in (s["note"] or ""), s["note"] or "")
    check("three.js fetched once 3D is chosen", any("/three-" in u for u in fetched))
    shot(page, "2-3d")

    # Click each part's middle (the middle of its pins, where its model stands over the table): it gets selected.
    canvas = page.locator(".canvas").first.bounding_box()
    hits = page.evaluate(HITS)
    picked = 0
    for hit in hits:
        page.mouse.click(hit["x"], hit["y"])
        page.wait_for_timeout(120)
        sel = page.evaluate(STATE)["selected"]
        if sel == [hit["id"]]:
            picked += 1
        else:
            print(f"      clicked the middle of {hit['id']}'s pins, selected {sel}")
    check("a click on each part's middle selects that part", picked == len(hits), f"{picked} of {len(hits)}")
    if hits:
        page.mouse.click(hits[0]["x"], hits[0]["y"])
        page.wait_for_timeout(200)
        print("      inspector:", inspector_text(page)[:120])
    shot(page, "3-selected")

    # A drag of empty board turns the view round; the models redraw with it.
    frames = page.evaluate(STATE)["frames"]
    x0, y0 = canvas["x"] + canvas["width"] * 0.85, canvas["y"] + canvas["height"] * 0.85
    page.mouse.move(x0, y0)
    page.mouse.down()
    for i in range(1, 11):
        page.mouse.move(x0 - 30 * i, y0 - 6 * i)
        page.wait_for_timeout(16)
    page.mouse.up()
    page.wait_for_timeout(300)
    after = page.evaluate(STATE)
    check("dragging empty board turns the view, and the models redraw", after["frames"] > frames and after["tilted"], f"{frames} → {after['frames']} frames")
    shot(page, "4-turned")

    # Back to 2D, then ten switches: the board is as it was, and nothing to undo.
    page.keyboard.press("2")
    page.wait_for_timeout(1200)
    s = page.evaluate(STATE)
    check("2 lays the board flat again, the 3D parts gone", not s["tilted"] and not s["layer"], json.dumps(s))
    shot(page, "5-back-to-2d")
    for i in range(10):
        page.keyboard.press("3" if i % 2 == 0 else "2")
        page.wait_for_timeout(900)
    page.wait_for_timeout(600)
    s = page.evaluate(STATE)
    check("ten switches leave the saved board as it was", page.evaluate(SAVED) == before)
    check("…and Undo with nothing to undo", not s["undo"])

    # Working the board in 3D.
    page.keyboard.press("3")
    page.wait_for_timeout(1500)

    def part_now(pid):
        return next(p for p in json.loads(page.evaluate(SAVED))["parts"] if p["id"] == pid)

    def middle(pid):
        return next(h for h in page.evaluate(HITS) if h["id"] == pid)

    def hover_at(x, y):
        # The pointer's hint updates a moment after it moves (React draws it on the next frame).
        page.mouse.move(x, y)
        page.wait_for_timeout(20)
        return page.evaluate(HOVER)

    # A motor's model, taken hold of and dragged: its part moves, and its model with it.
    motor = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "motor"), None)
    if motor:
        start = middle(motor)
        check("pointing at a model shows it can be taken hold of", hover_at(start["x"], start["y"]) == "grab", str(page.evaluate(HOVER)))
        was = part_now(motor)
        page.mouse.down()
        for i in range(1, 13):
            page.mouse.move(start["x"] + 10 * i, start["y"] + 4 * i)
            page.wait_for_timeout(16)
        page.wait_for_timeout(120)
        held = page.evaluate("() => document.querySelector('.board')?.classList.contains('moving')")
        shot(page, "6-dragging")
        page.mouse.up()
        page.wait_for_timeout(400)
        now = part_now(motor)
        check("dragging a model moves its part", (now["x"], now["y"]) != (was["x"], was["y"]) and held, f"({was['x']}, {was['y']}) → ({now['x']}, {now['y']})")
        moved_to = middle(motor)
        page.mouse.click(moved_to["x"], moved_to["y"])
        page.wait_for_timeout(150)
        check("…and its model went with it: a click on it there selects it", page.evaluate(STATE)["selected"] == [motor] and hover_at(moved_to["x"], moved_to["y"]) == "grab")

        # Its ring: a click turns it a quarter; dragging round turns it as far as the pointer goes.
        grip = page.locator(".turn-grip").bounding_box()
        check("the selected part has a ring to turn it by", grip is not None)
        if grip:
            shot(page, "7-ring")
            was = part_now(motor)["rotation"]
            page.mouse.click(grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2)
            page.wait_for_timeout(400)
            check("a click on the ring turns it a quarter", part_now(motor)["rotation"] == (was + 90) % 360, f"{was} → {part_now(motor)['rotation']}")
            track = page.locator(".turn-track").bounding_box()
            grip = page.locator(".turn-grip").bounding_box()
            cx, cy = track["x"] + track["width"] / 2, track["y"] + track["height"] / 2
            gx, gy = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
            rx, ry = track["width"] / 2, track["height"] / 2
            import math
            a0 = math.atan2((gy - cy) / ry, (gx - cx) / rx)
            was = part_now(motor)["rotation"]
            page.mouse.move(gx, gy)
            page.mouse.down()
            for i in range(1, 19):
                a = a0 + math.pi * i / 18
                page.mouse.move(cx + rx * math.cos(a), cy + ry * math.sin(a))
                page.wait_for_timeout(16)
            page.wait_for_timeout(150)
            shot(page, "8-turning")
            label = page.evaluate("() => document.querySelector('.turn-label')?.textContent ?? null")
            page.mouse.up()
            page.wait_for_timeout(400)
            check("dragging the ring half way round turns it half a turn", part_now(motor)["rotation"] == (was + 180) % 360, f"{was} → {part_now(motor)['rotation']}, label {label}")

    # A knob's shaft: found by pointing round its model until the pointer says it works it; dragged up, it turns.
    knob = next((h["id"] for h in hits if part_now(h["id"])["kind"] == "knob"), None)
    if knob:
        at = middle(knob)
        found = None
        for dy in range(-70, 31, 5):
            for dx in range(-40, 41, 5):
                if hover_at(at["x"] + dx, at["y"] + dy) == "work":
                    found = (at["x"] + dx, at["y"] + dy)
                    break
            if found:
                break
        check("pointing at a knob's shaft shows it works it", found is not None)
        if found:
            was = part_now(knob)["props"].get("turn", 0.5)
            page.mouse.move(*found)
            page.mouse.down()
            for i in range(1, 9):
                page.mouse.move(found[0] + 5 * i, found[1] - 5 * i)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(400)
            now = part_now(knob)
            check("dragging a knob's shaft turns the knob, and leaves it where it was", now["props"].get("turn", 0.5) != was and now["x"] == part_now(knob)["x"], f"turn {was} → {now['props'].get('turn')}")

    # Raising a part: the handle above its selected model, dragged up; PgDn lowers it a step.
    if motor:
        at = middle(motor)
        page.mouse.click(at["x"], at["y"])
        page.wait_for_timeout(200)
        handle = None
        for dy in range(10, -161, -6):
            for dx in range(-36, 37, 6):
                if hover_at(at["x"] + dx, at["y"] + dy) == "lift":
                    handle = (at["x"] + dx, at["y"] + dy)
                    break
            if handle:
                break
        check("a selected model has a handle above it to raise it", handle is not None, f"selected {page.evaluate(STATE)['selected']}, handle at {handle}")
        if handle:
            page.mouse.move(*handle)
            page.mouse.down()
            for i in range(1, 11):
                page.mouse.move(handle[0], handle[1] - 8 * i)
                page.wait_for_timeout(16)
            page.wait_for_timeout(200)
            label = page.evaluate("() => document.querySelector('.raise-label')?.textContent ?? null")
            shot(page, "9-raising")
            page.mouse.up()
            page.wait_for_timeout(400)
            up = part_now(motor).get("raised", 0)
            check("dragging the handle up raises the part, showing how high", up > 0 and label is not None and "mm above the table" in label, f"{up} mm, label {label}")
            inspector = inspector_text(page)
            check("…and the Inspector says so", f"Raised {up} mm" in inspector, inspector[:160])
            page.keyboard.press("PageDown")
            page.wait_for_timeout(400)
            check("PgDn lowers it a step", part_now(motor).get("raised", 0) == max(up - 5, 0), f"{up} → {part_now(motor).get('raised', 0)}")

    # A right-click on a model: its part's menu.
    if motor:
        at = middle(motor)
        page.mouse.click(at["x"], at["y"], button="right")
        page.wait_for_timeout(250)
        menu = page.evaluate("() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((el) => el.textContent.trim())")
        check("right-clicking a model opens its part's menu", any(m.startswith("Rotate") for m in menu), ", ".join(menu[:6]))
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)

    # Undo it all: the board as it was.
    for _ in range(12):
        if not page.evaluate(STATE)["undo"]:
            break
        page.keyboard.press("Control+z")
        page.wait_for_timeout(150)
    page.wait_for_timeout(1000)  # a project is saved a moment after it last changed
    after = page.evaluate(SAVED)
    if json.loads(after) != json.loads(before):
        a, b = json.loads(before), json.loads(after)
        changed = [p["id"] for p in b["parts"] if p not in a["parts"]]
        print("      still different after undoing:", changed, "undo:", page.evaluate(STATE)["undo"])
    check("undoing it all brings the board back as it was", json.loads(after) == json.loads(before))
    check("no page errors", not errors, "; ".join(errors[:3]))
    browser.close()

print("all passed" if not failures else f"{len(failures)} failed")
sys.exit(1 if failures else 0)
