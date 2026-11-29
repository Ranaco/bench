"""How does Bench hold up as a board grows? Tiles a real board into a big one and times what you'd do on it.

For each size (the board once, then a grid of copies of it) it reports, in Edge on a served build:

- how long the board takes to open;
- frames a second (frames drawn over the time taken: one long stall counts in full), the slowest frame, and how
  long the page was blocked in all, while: nothing is touched (the circuit running), the pointer moves over the
  board, a part is dragged across it; then the same in 3D, plus turning the view and making the switch itself.

    python tools/probes/scale_perf.py http://127.0.0.1:5197 <project folder> [sizes, e.g. 1 3 5] [--joined] [--heat] [--shots <folder>]

A size of 3 is a 3 x 3 grid: nine copies. With --joined, every copy's ground is wired to the next one's, so the
whole board is one circuit, as a real build is (separate circuits are an easier case). With --heat, everything is
timed with the board looked at for heat (the heat map on, in 2D and 3D); with --xray, the 3D half is timed looked
at through x-ray. It reads the project folder and never writes to it.

The part dragged is the first one in view and not under anything, and after each drag it says how far the part
went: a drag that moved nothing measured nothing, and says so. (The chips' programs run only on the board by
itself, size 1: the copies' chips sit idle. For boards whose chips are all switching pins, time the engine itself.)
"""
import copy
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from common import open_project, read_project

sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
URL = sys.argv[1]
BOARD, PROGRAMS = read_project(sys.argv[2])
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
SIZES = [int(a) for a in sys.argv[3:] if a.isdigit()] or [1, 3, 5]
JOINED = "--joined" in sys.argv
HEAT = "--heat" in sys.argv
XRAY = "--xray" in sys.argv
if SHOTS:
    SHOTS.mkdir(parents=True, exist_ok=True)


def tiled(board, n):
    """The board, n x n times over: each copy its own parts and wires, set out in a grid with room between."""
    xs = [p["x"] for p in board["parts"]]
    ys = [p["y"] for p in board["parts"]]
    step_x = (max(xs) - min(xs)) + 400
    step_y = (max(ys) - min(ys)) + 400
    step_x, step_y = round(step_x / 20) * 20, round(step_y / 20) * 20
    out = {"version": board["version"], "parts": [], "wires": [], "nextId": 1}
    for row in range(n):
        for col in range(n):
            tag = "" if row == 0 and col == 0 else f"c{row}_{col}_"
            for p in board["parts"]:
                q = copy.deepcopy(p)
                q["id"] = tag + p["id"]
                q["label"] = p["label"] if tag == "" else f"{p['label']}{row}{col}"
                q["x"] += col * step_x
                q["y"] += row * step_y
                out["parts"].append(q)
            for w in board["wires"]:
                v = copy.deepcopy(w)
                v["id"] = tag + w["id"]
                v["label"] = w["label"] if tag == "" else f"{w['label']}{row}{col}"
                v["a"]["part"] = tag + w["a"]["part"]
                v["b"]["part"] = tag + w["b"]["part"]
                out["wires"].append(v)
    if JOINED:
        chip = next((p["id"] for p in board["parts"] if p["kind"] == "esp32"), None)
        tags = ["" if (r, c) == (0, 0) else f"c{r}_{c}_" for r in range(n) for c in range(n)]
        for i in range(1, len(tags)):
            if chip:
                out["wires"].append({"id": f"join{i}", "label": f"J{i}", "a": {"part": tags[i - 1] + chip, "pin": "gnd3"}, "b": {"part": tags[i] + chip, "pin": "gnd3"}, "metres": 0.1})
    out["nextId"] = 100000
    return out


# Frame times between start() and stop(), from requestAnimationFrame, and the page's long tasks in between.
METER = """() => {
  window.__meter = { deltas: [], long: [], on: false, last: 0 };
  const m = window.__meter;
  new PerformanceObserver((list) => { if (m.on) for (const e of list.getEntries()) m.long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] });
  const tick = (now) => { if (m.on) { if (m.last) m.deltas.push(now - m.last); m.last = now; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}"""
START = "() => { const m = window.__meter; m.deltas = []; m.long = []; m.last = 0; m.on = true; m.began = performance.now(); }"
STOP = """() => {
  const m = window.__meter; m.on = false;
  const seconds = (performance.now() - m.began) / 1000;
  const worst = m.deltas.length ? Math.round(Math.max(...m.deltas)) : Math.round(seconds * 1000);
  return { fps: Math.round(m.deltas.length / seconds), worst, blocked: Math.round(m.long.reduce((a, b) => a + b, 0)), seconds };
}"""


def timed(page, what, act):
    page.evaluate(START)
    act()
    r = page.evaluate(STOP)
    blocked = f", page blocked {r['blocked']} ms of {round(r['seconds'] * 1000)}" if r["blocked"] else ""
    print(f"    {what:<44} {r['fps']:>3} fps, slowest frame {r['worst']} ms{blocked}")
    return r


# A part to drag: the first one whose middle is well inside the canvas and not under anything else.
PICK = """() => {
  const canvas = document.querySelector('.canvas').getBoundingClientRect();
  for (const part of document.querySelectorAll('.part[data-part]')) {
    const r = part.querySelector('.part-hit')?.getBoundingClientRect();
    if (!r) continue;
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    if (x < canvas.left + 40 || x > canvas.right - 200 || y < canvas.top + 40 || y > canvas.bottom - 120) continue;
    if (document.elementFromPoint(x, y)?.closest('[data-part]') !== part) continue;
    return { id: part.dataset.part, x, y };
  }
  return null;
}"""
# In 3D, a part with a model: its symbol is hidden (so nothing of it is "under the pointer" on the page), and its
# middle on the table is under its model.
PICK_MODEL = """() => {
  const canvas = document.querySelector('.canvas').getBoundingClientRect();
  for (const part of document.querySelectorAll('.part.modelled[data-part]')) {
    const r = part.querySelector('.part-hit')?.getBoundingClientRect();
    if (!r) continue;
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    if (x < canvas.left + 80 || x > canvas.right - 260 || y < canvas.top + 80 || y > canvas.bottom - 160) continue;
    return { id: part.dataset.part, x, y };
  }
  return null;
}"""
WHERE = """(id) => { const r = document.querySelector(`.part[data-part="${id}"] .part-hit`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }"""


def wiggle(page, box, steps=60):
    for i in range(steps):
        page.mouse.move(box["x"] + box["width"] * (0.2 + 0.6 * i / steps), box["y"] + box["height"] * (0.3 + 0.3 * ((i % 10) / 10)))
        page.wait_for_timeout(16)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    for n in SIZES:
        board = tiled(BOARD, n)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        began = page.evaluate("() => performance.now()")
        import time

        t0 = time.perf_counter()
        open_project(page, URL, board, PROGRAMS if n == 1 else {}, wait_ms=0)
        page.wait_for_selector(".part[data-part]", timeout=120000)
        opened = time.perf_counter() - t0
        print(f"\n{n} x {n}{' joined' if JOINED else ''}: {len(board['parts'])} parts, {len(board['wires'])} wires. Opened in {opened:.1f} s.")
        page.evaluate(METER)
        page.wait_for_timeout(500)
        box = page.locator(".canvas").first.bounding_box()
        if HEAT:
            page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            print("  looked at for heat")
            timed(page, "switching the heat map on", lambda: (page.keyboard.press("h"), page.wait_for_selector(".heat-legend", timeout=20000), page.wait_for_timeout(600)))
        if SHOTS:
            page.screenshot(path=str(SHOTS / f"scale-{n}-2d.png"))

        print("  2D")
        timed(page, "left alone, the circuit running", lambda: page.wait_for_timeout(2500))
        timed(page, "the pointer moving over the board", lambda: wiggle(page, box))
        # Drag the first part of the board a few grid steps and back.
        first = page.evaluate(PICK)
        moved = {}

        def drag(at, on_model=False):
            page.mouse.move(at["x"], at["y"])
            # In 3D the page has to see the pointer over the part before a press can take hold of it.
            page.wait_for_timeout(120)
            page.mouse.down()
            for i in range(1, 31):
                page.mouse.move(at["x"] + 4 * i, at["y"] + 2 * i)
                page.wait_for_timeout(16)
            # A drag that moves nothing measures nothing: how far the part has come is part of the result.
            far = page.evaluate(WHERE, at["id"])
            moved["px"] = round(((far["x"] - at["x"]) ** 2 + (far["y"] - at["y"]) ** 2) ** 0.5)
            for i in range(30, 0, -1):
                page.mouse.move(at["x"] + 4 * i, at["y"] + 2 * i)
                page.wait_for_timeout(16)
            page.mouse.move(at["x"], at["y"])
            page.mouse.up()

        if first:
            timed(page, f"dragging {first['id']} across the board", lambda: drag(first))
            print(f"      ({first['id']} moved {moved['px']} px)" if moved["px"] > 20 else f"      THE PART DID NOT MOVE ({moved['px']} px): this drag measured nothing")
        else:
            print("    no part in view to drag")

        print("  3D")
        # A moment for the drop to be taken in: the page times its first tilted frames to decide whether it can
        # show 3D at all, and shouldn't be caught in the middle of something else.
        page.wait_for_timeout(1000)
        t0 = time.perf_counter()
        page.keyboard.press("3")
        page.wait_for_function("() => Number(document.querySelector('canvas.board-3d')?.dataset.frames ?? 0) > 0 || document.querySelector('.view-note')?.textContent?.includes('stays 2D')", timeout=120000)
        page.wait_for_timeout(1500)
        state = page.evaluate("() => ({ tilted: !!document.querySelector('.board.tilted'), note: document.querySelector('.view-note')?.textContent ?? null, wires: document.querySelector('canvas.board-3d')?.dataset.wires ?? null })")
        print(f"    switching to 3D took {time.perf_counter() - t0 - 1.5:.1f} s ({json.dumps(state)})")
        if state["tilted"]:
            if XRAY:
                print("    looked at through x-ray")
                timed(page, "switching x-ray on", lambda: (page.keyboard.press("x"), page.wait_for_timeout(900)))
                on = page.evaluate("() => document.querySelector('[role=radio][aria-keyshortcuts=X]')?.getAttribute('aria-checked')")
                calls = page.evaluate("() => document.querySelector('canvas.board-3d')?.dataset.calls")
                print(f"      (x-ray on: {on}, draw calls {calls})")
            if SHOTS:
                page.screenshot(path=str(SHOTS / f"scale-{n}-3d.png"))
            timed(page, "left alone, the circuit running", lambda: page.wait_for_timeout(2500))
            timed(page, "the pointer moving over the board", lambda: wiggle(page, box))

            # The drag before the view is turned: a part's middle on screen is where it is on the table only from here.
            # And once the hint has gone: it lies over the corner of the table, and a press on it takes hold of nothing.
            page.wait_for_selector(".view-note", state="detached", timeout=60000)
            first = page.evaluate(PICK_MODEL)
            if first:
                timed(page, f"dragging {first['id']} across the table", lambda: drag(first))
                print(f"      ({first['id']} moved {moved['px']} px)" if moved["px"] > 20 else f"      THE PART DID NOT MOVE ({moved['px']} px): this drag measured nothing")
            else:
                print("    no part in view to drag")

            def orbit():
                x0, y0 = box["x"] + box["width"] * 0.9, box["y"] + box["height"] * 0.9
                page.mouse.move(x0, y0)
                page.mouse.down()
                for i in range(1, 41):
                    page.mouse.move(x0 - 8 * i, y0 - 2 * i)
                    page.wait_for_timeout(16)
                page.mouse.up()

            timed(page, "turning the view", orbit)
        print("    page errors:", errors[:2] or "none")
        page.close()
    browser.close()
